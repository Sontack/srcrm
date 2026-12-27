import { NextResponse } from 'next/server';
import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit';
import { loadAiConfig } from '@/lib/ai/config';
import { executeAiSkillPipeline } from '@/lib/ai/skill-engine';
import { detectLanguage } from '@/lib/ai/intent-analyzer';
import {
  listAccountReplyTemplates,
  listAccountServices,
  matchServiceForTeaching,
} from '@/lib/ai/service-documents-store';
import {
  DEFAULT_DOCUMENT_FORMATTING,
  renderServiceDocumentChecklist,
} from '@/lib/ai/service-documents-defaults';
import { AiError, type ChatMessage } from '@/lib/ai/types';

/**
 * POST /api/ai/service-documents/playground  (agent+)
 * Interactive Service Documents Playground.
 * - Multi-turn customer test chat scoped safely inside CRM (NEVER sends WhatsApp messages).
 * - Returns generated reply, mandatory/additional documents, active message design,
 *   any missing/conflicting warnings, and Knowledge Base records used.
 */
export async function POST(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('agent');
    const limit = checkRateLimit(`ai-service-pg:${userId}`, RATE_LIMITS.aiDraft);
    if (!limit.success) return rateLimitResponse(limit);

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
    }

    const serviceId = typeof body.serviceId === 'string' ? body.serviceId : null;
    const rawMessages = Array.isArray(body.messages) ? body.messages : null;
    const singleMessage = typeof body.message === 'string' ? body.message.trim() : '';

    const messages: ChatMessage[] = rawMessages
      ? rawMessages
          .filter(
            (m: unknown): m is ChatMessage =>
              !!m &&
              typeof m === 'object' &&
              ((m as ChatMessage).role === 'user' ||
                (m as ChatMessage).role === 'assistant') &&
              typeof (m as ChatMessage).content === 'string' &&
              (m as ChatMessage).content.trim().length > 0,
          )
          .slice(-20)
      : singleMessage
        ? [{ role: 'user', content: singleMessage }]
        : [];

    if (messages.length === 0) {
      return NextResponse.json(
        { error: 'Please enter a customer test question.' },
        { status: 400 },
      );
    }

    const lastUserMessage =
      [...messages].reverse().find((m) => m.role === 'user')?.content ?? '';

    const [{ services }, { templates }] = await Promise.all([
      listAccountServices(supabase, accountId),
      listAccountReplyTemplates(supabase, accountId),
    ]);

    const selectedService =
      (serviceId ? services.find((s) => s.id === serviceId) : null) ??
      matchServiceForTeaching(lastUserMessage, services, serviceId);

    const docDesignTemplate = templates.find(
      (t) => t.template_key === 'service_selection' && t.is_enabled,
    );
    const activeFormatting = {
      ...DEFAULT_DOCUMENT_FORMATTING,
      ...(docDesignTemplate?.formatting_config ?? {}),
    };

    const lang = detectLanguage(lastUserMessage) === 'en' ? 'en' : 'bn';
    const checklistPreview = selectedService
      ? renderServiceDocumentChecklist(selectedService, lang, activeFormatting)
      : '';

    // Check missing / conflicting KB flags
    const warnings: string[] = [];
    if (selectedService) {
      if ((selectedService.mandatory_documents ?? []).length === 0) {
        warnings.push('No mandatory documents configured yet for this service.');
      }
      if (selectedService.needs_review) {
        warnings.push('Service or document notes are marked as Needs Review.');
      }
      if (!selectedService.service_price?.trim()) {
        warnings.push('Service price is intentionally blank/unconfigured (AI will not invent fees).');
      }
      const mSet = new Set(
        (selectedService.mandatory_documents ?? []).map((d) => d.name_bn.trim().toLowerCase()),
      );
      for (const addDoc of selectedService.additional_documents ?? []) {
        if (mSet.has(addDoc.name_bn.trim().toLowerCase())) {
          warnings.push(
            `Duplicate document across Mandatory and Additional lists: "${addDoc.name_bn}".`,
          );
        }
      }
    }

    const extraContextHints: string[] = [];
    if (selectedService) {
      extraContextHints.push(
        `Playground Selected Service: ${selectedService.name_bn} (${selectedService.name_en}). Answer customer document & follow-up questions strictly from this service's verified Mandatory (✅) and Additional (-) lists.`,
      );
    }

    const config = await loadAiConfig(supabase, accountId, { requireActive: false });
    if (config) {
      const pipeline = await executeAiSkillPipeline({
        db: supabase,
        accountId,
        config,
        messages,
        mode: 'auto_reply',
        source: 'playground',
        recordExecution: false,
        extraContextHints,
      });

      if (!pipeline.error && pipeline.replyText) {
        return NextResponse.json({
          reply: pipeline.replyText,
          usedDeterministicFallback: false,
          service: selectedService,
          mandatoryDocuments: selectedService?.mandatory_documents ?? [],
          additionalDocuments: selectedService?.additional_documents ?? [],
          activeTemplateDesign: {
            name: docDesignTemplate?.name ?? 'Default Document Checklist',
            formatting: activeFormatting,
            formattedPreview: checklistPreview,
          },
          warnings,
          knowledgeDocsUsed: pipeline.trace.knowledgeDocsUsed,
          trace: pipeline.trace,
        });
      }
    }

    // Deterministic verified KB fallback when AI key is not yet configured or unreachable
    const fallbackReply = selectedService
      ? checklistPreview
      : lang === 'en'
        ? 'Please select a service or mention the service name (for example: New Voter Card, PAN Card, Aadhaar Update) so I can show its verified document checklist.'
        : 'অনুগ্রহ করে পরিষেবার নাম উল্লেখ করুন অথবা বাম দিক থেকে একটি সার্ভিস বেছে নিন (যেমন: নতুন ভোটার কার্ড, প্যান কার্ড, আধার আপডেট), তাহলে আমি সঠিক ডকুমেন্ট তালিকা দেখিয়ে দেব।';

    return NextResponse.json({
      reply: fallbackReply,
      usedDeterministicFallback: true,
      service: selectedService,
      mandatoryDocuments: selectedService?.mandatory_documents ?? [],
      additionalDocuments: selectedService?.additional_documents ?? [],
      activeTemplateDesign: {
        name: docDesignTemplate?.name ?? 'Default Document Checklist',
        formatting: activeFormatting,
        formattedPreview: checklistPreview,
      },
      warnings: config
        ? [...warnings, 'Used deterministic Knowledge Base preview fallback.']
        : [...warnings, 'AI API key not configured — showing verified KB template response.'],
      knowledgeDocsUsed: ['Service Documents Manager', 'WhatsApp Reply Templates'],
      trace: null,
    });
  } catch (err) {
    if (err instanceof AiError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.status });
    }
    return toErrorResponse(err);
  }
}
