import { NextResponse } from 'next/server';
import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit';
import { DEFAULT_WHATSAPP_REPLY_TEMPLATES } from '@/lib/ai/service-documents-defaults';
import {
  recordKnowledgeAudit,
  resolveAdminName,
} from '@/lib/ai/service-documents-store';
import type { AiReplyTemplateRecord } from '@/types';

type Params = { params: Promise<{ id: string }> };

/**
 * POST /api/ai/reply-templates/[id]/restore  (admin+)
 * Restores either the immediately preceding saved version (`mode: 'previous'`)
 * or the clean factory default (`mode: 'factory'`).
 */
export async function POST(request: Request, { params }: Params) {
  try {
    const { supabase, accountId, userId } = await requireRole('admin');
    const limit = checkRateLimit(`ai-reply-tpl:${userId}`, RATE_LIMITS.adminAction);
    if (!limit.success) return rateLimitResponse(limit);

    const { id } = await params;
    const body = await request.json().catch(() => ({}));
    const mode = body?.mode === 'factory' ? 'factory' : 'previous';

    const { data: existingRow, error: loadErr } = await supabase
      .from('ai_reply_templates')
      .select('*')
      .eq('account_id', accountId)
      .eq('id', id)
      .maybeSingle();

    if (loadErr || !existingRow) {
      return NextResponse.json({ error: 'Reply template not found' }, { status: 404 });
    }

    const existing = existingRow as AiReplyTemplateRecord;
    let nextBodyBn = existing.body_bn;
    let nextBodyEn = existing.body_en;
    let nextFmt = existing.formatting_config;

    if (mode === 'factory') {
      const factoryTpl = DEFAULT_WHATSAPP_REPLY_TEMPLATES.find(
        (t) => t.template_key === existing.template_key,
      );
      if (!factoryTpl) {
        return NextResponse.json(
          { error: 'No factory default exists for custom duplicated templates.' },
          { status: 400 },
        );
      }
      nextBodyBn = factoryTpl.body_bn;
      nextBodyEn = factoryTpl.body_en;
      nextFmt = factoryTpl.formatting_config;
    } else {
      if (!existing.previous_body_bn) {
        return NextResponse.json(
          { error: 'No previous saved version exists yet for this template.' },
          { status: 400 },
        );
      }
      nextBodyBn = existing.previous_body_bn;
      nextBodyEn = existing.previous_body_en ?? existing.body_en;
      nextFmt = existing.previous_formatting_config ?? existing.formatting_config;
    }

    const { data: updated, error: updateErr } = await supabase
      .from('ai_reply_templates')
      .update({
        body_bn: nextBodyBn,
        body_en: nextBodyEn,
        formatting_config: nextFmt,
        previous_body_bn: existing.body_bn,
        previous_body_en: existing.body_en,
        previous_formatting_config: existing.formatting_config,
        version: (existing.version ?? 1) + 1,
        updated_by: userId,
        updated_at: new Date().toISOString(),
      })
      .eq('account_id', accountId)
      .eq('id', id)
      .select('*')
      .single();

    if (updateErr || !updated) {
      return NextResponse.json(
        { error: updateErr?.message ?? 'Failed to restore template' },
        { status: 500 },
      );
    }

    const adminName = await resolveAdminName(supabase, userId);
    await recordKnowledgeAudit(supabase, {
      accountId,
      entityType: 'reply_template',
      entityId: existing.id,
      entityName: existing.name,
      changedField: mode === 'factory' ? 'restored_factory_default' : 'restored_previous_version',
      previousValue: { body_bn: existing.body_bn, body_en: existing.body_en },
      newValue: { body_bn: nextBodyBn, body_en: nextBodyEn },
      previousSnapshot: existing as unknown as Record<string, unknown>,
      newSnapshot: updated as unknown as Record<string, unknown>,
      changeSource: 'rollback',
      adminUserId: userId,
      adminName,
    });

    return NextResponse.json(updated);
  } catch (err) {
    return toErrorResponse(err);
  }
}
