import { NextResponse } from 'next/server';
import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit';
import { loadAiConfig } from '@/lib/ai/config';
import { executeWithFailover } from '@/lib/ai/key-manager';
import { generateReply } from '@/lib/ai/generate';
import {
  applyApprovedTeachingProposal,
  listAccountServices,
  parseTeachingInstructionDeterministic,
  resolveAdminName,
  type TeachingProposal,
} from '@/lib/ai/service-documents-store';
import type { AiConfig } from '@/lib/ai/types';

function extractJsonObject(raw: string): Record<string, unknown> | null {
  const match = raw.match(/\{[\s\S]*\}/);
  if (!match) return null;
  try {
    const parsed = JSON.parse(match[0]);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/**
 * POST /api/ai/service-documents/teach  (ADMIN ONLY)
 * Natural-language Admin Knowledge Teaching Mode.
 * - action === 'propose': Parses Bengali/English/Banglish admin instruction, checks conflicts &
 *   clarity, and returns a preview proposal WITHOUT modifying the database yet.
 * - action === 'approve': Persists the admin-approved proposal into `ai_service_catalog` and
 *   writes a rollback-ready record to `ai_knowledge_audit_history`.
 */
export async function POST(request: Request) {
  try {
    // STRICT ADMIN GUARD: Ordinary customers or lower-role members can NEVER teach permanent KB.
    const { supabase, accountId, userId } = await requireRole('admin');
    const limit = checkRateLimit(`ai-teach:${userId}`, RATE_LIMITS.adminAction);
    if (!limit.success) return rateLimitResponse(limit);

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
    }

    const action = body.action === 'approve' ? 'approve' : 'propose';

    if (action === 'approve') {
      const rawProposal = body.proposal as TeachingProposal | undefined;
      const instruction =
        typeof body.instruction === 'string' ? body.instruction.trim() : 'Admin approved update';

      if (!rawProposal || typeof rawProposal !== 'object' || !rawProposal.targetServiceId) {
        return NextResponse.json(
          { error: 'Valid targetServiceId and proposal are required before saving.' },
          { status: 400 },
        );
      }
      if (rawProposal.action !== 'remove_doc' && !rawProposal.docCategory) {
        return NextResponse.json(
          { error: 'Please specify whether the document belongs to Mandatory or Additional Documents.' },
          { status: 400 },
        );
      }
      if (!rawProposal.documentNameBn?.trim() && !rawProposal.documentNameEn?.trim()) {
        return NextResponse.json(
          { error: 'Document name cannot be empty.' },
          { status: 400 },
        );
      }

      const adminName = await resolveAdminName(supabase, userId);
      const result = await applyApprovedTeachingProposal(supabase, {
        accountId,
        adminUserId: userId,
        adminName,
        instruction,
        proposal: rawProposal,
      });

      return NextResponse.json({
        saved: true,
        service: result.service,
        message: `"${rawProposal.documentNameBn || rawProposal.documentNameEn}" সফলভাবে ${result.service.name_bn}-এর ${
          rawProposal.action === 'remove_doc'
            ? 'তালিকা থেকে সরানো হয়েছে'
            : rawProposal.docCategory === 'mandatory'
              ? 'Mandatory (✅) Documents-এ সেভ হয়েছে'
              : 'Additional (-) Documents-এ সেভ হয়েছে'
        }।`,
      });
    }

    // action === 'propose'
    const instruction = typeof body.instruction === 'string' ? body.instruction.trim() : '';
    const selectedServiceId =
      typeof body.selectedServiceId === 'string' ? body.selectedServiceId : null;

    if (!instruction) {
      return NextResponse.json(
        { error: 'Please enter an instruction (e.g., "নতুন ভোটার কার্ডের জন্য...").' },
        { status: 400 },
      );
    }

    const { services } = await listAccountServices(supabase, accountId);
    const activeServices = services.filter((s) => !s.is_archived);
    let proposal = parseTeachingInstructionDeterministic(
      instruction,
      activeServices,
      selectedServiceId,
    );

    // Optional LLM refinement when configured so typo-tolerant Banglish / complex phrasing
    // extracts even cleaner Bengali + English document names & target service matching.
    const config = await loadAiConfig(supabase, accountId, { requireActive: false });
    if (config && (proposal.needsClarification || proposal.confidence < 0.9 || proposal.documentNameBn === 'নতুন ডকুমেন্ট')) {
      try {
        const serviceCatalogPrompt = activeServices
          .slice(0, 65)
          .map((s) => `- id: "${s.id}" | bn: "${s.name_bn}" | en: "${s.name_en}"`)
          .join('\n');

        const generation = await executeWithFailover(
          supabase,
          accountId,
          async (activeKey) => {
            const activeConfig: AiConfig = {
              ...config,
              provider: activeKey.provider,
              model: activeKey.model,
              baseUrl: activeKey.baseUrl,
              apiKey: activeKey.apiKey,
            };
            return await generateReply({
              config: activeConfig,
              systemPrompt: `You are an Admin Knowledge Base Parser for Sandhya Enterprise WhatsApp CRM.
Parse the admin's natural-language instruction (Bengali, English, or Banglish) into STRICT JSON only. Do not include markdown or commentary.
Services Catalog:
${serviceCatalogPrompt}

Return JSON shape:
{
  "action": "add_doc" | "move_doc" | "remove_doc",
  "targetServiceId": "uuid-from-catalog-or-null",
  "docCategory": "mandatory" | "additional" | null,
  "documentNameBn": "clean Bengali document name",
  "documentNameEn": "clean English document name",
  "documentNote": "optional short clarification note or empty string",
  "needsClarification": boolean,
  "clarificationQuestion": "question in Bengali if service or mandatory/additional is genuinely unclear, else null"
}`,
              messages: [{ role: 'user', content: instruction }],
              maxTokens: 400,
              temperature: 0.1,
            });
          },
          config,
        );

        const parsed = extractJsonObject(generation.text);
        if (parsed) {
          const matchedSvc =
            typeof parsed.targetServiceId === 'string'
              ? activeServices.find((s) => s.id === parsed.targetServiceId) ?? null
              : null;

          const docCategory =
            parsed.docCategory === 'mandatory' || parsed.docCategory === 'additional'
              ? parsed.docCategory
              : proposal.docCategory;

          const docBn =
            typeof parsed.documentNameBn === 'string' && parsed.documentNameBn.trim()
              ? parsed.documentNameBn.trim()
              : proposal.documentNameBn;
          const docEn =
            typeof parsed.documentNameEn === 'string' && parsed.documentNameEn.trim()
              ? parsed.documentNameEn.trim()
              : proposal.documentNameEn;

          const actionType =
            parsed.action === 'remove_doc' || parsed.action === 'move_doc'
              ? parsed.action
              : 'add_doc';

          // Re-run conflict detection using refined fields
          const refined = parseTeachingInstructionDeterministic(
            instruction,
            activeServices,
            matchedSvc?.id ?? selectedServiceId,
          );

          proposal = {
            ...refined,
            action: actionType,
            targetServiceId: matchedSvc?.id ?? refined.targetServiceId,
            targetServiceName: matchedSvc
              ? `${matchedSvc.name_bn} (${matchedSvc.name_en})`
              : refined.targetServiceName,
            docCategory,
            documentNameBn: docBn,
            documentNameEn: docEn,
            documentNote:
              typeof parsed.documentNote === 'string' ? parsed.documentNote.trim() : '',
            needsClarification:
              !(matchedSvc?.id ?? refined.targetServiceId) ||
              (!docCategory && actionType !== 'remove_doc'),
            clarificationQuestion:
              typeof parsed.clarificationQuestion === 'string' && parsed.clarificationQuestion.trim()
                ? parsed.clarificationQuestion.trim()
                : refined.clarificationQuestion,
          };
        }
      } catch (aiErr) {
        console.warn('[ai teach] AI JSON parser fallback to deterministic parser:', aiErr);
      }
    }

    return NextResponse.json({
      requiresApproval: true,
      proposal,
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}
