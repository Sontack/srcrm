import { NextResponse } from 'next/server';
import { getCurrentAccount, requireRole, toErrorResponse } from '@/lib/auth/account';
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit';
import {
  listAccountReplyTemplates,
  recordKnowledgeAudit,
  resolveAdminName,
} from '@/lib/ai/service-documents-store';
import { DEFAULT_DOCUMENT_FORMATTING } from '@/lib/ai/service-documents-defaults';
import type { AiReplyTemplateRecord } from '@/types';

/**
 * GET /api/ai/reply-templates
 * Lists all 14+ WhatsApp customer-facing reply design templates (auto-seeding defaults).
 */
export async function GET() {
  try {
    const { supabase, accountId } = await getCurrentAccount();
    const { templates, tableAvailable } = await listAccountReplyTemplates(supabase, accountId);
    return NextResponse.json({ templates, tableAvailable });
  } catch (err) {
    return toErrorResponse(err);
  }
}

/**
 * POST /api/ai/reply-templates  (admin+)
 * Creates or duplicates a custom WhatsApp Reply Design template.
 */
export async function POST(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('admin');
    const limit = checkRateLimit(`ai-reply-tpl:${userId}`, RATE_LIMITS.adminAction);
    if (!limit.success) return rateLimitResponse(limit);

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
    }

    const { templates } = await listAccountReplyTemplates(supabase, accountId);
    const sourceId = typeof body.duplicateFromId === 'string' ? body.duplicateFromId : null;
    const source = sourceId ? templates.find((t) => t.id === sourceId) : null;

    const name =
      typeof body.name === 'string' && body.name.trim()
        ? body.name.trim()
        : source
          ? `${source.name} (Copy)`
          : '';

    if (!name) {
      return NextResponse.json({ error: 'Template name is required' }, { status: 400 });
    }

    const bodyBn =
      typeof body.body_bn === 'string'
        ? body.body_bn
        : source?.body_bn ?? '';
    if (!bodyBn.trim()) {
      return NextResponse.json({ error: 'Bengali template text is required' }, { status: 400 });
    }

    const baseKey =
      (typeof body.template_key === 'string' && body.template_key.trim()) ||
      name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '') ||
      `custom_template_${Date.now()}`;

    const existingKeys = new Set(templates.map((t) => t.template_key));
    let uniqueKey = baseKey;
    let counter = 2;
    while (existingKeys.has(uniqueKey)) {
      uniqueKey = `${baseKey}_${counter++}`;
    }

    const maxSort = templates.reduce((m, t) => Math.max(m, t.sort_order ?? 0), 0);

    const { data: created, error } = await supabase
      .from('ai_reply_templates')
      .insert({
        account_id: accountId,
        template_key: uniqueKey,
        name,
        description:
          typeof body.description === 'string'
            ? body.description.trim()
            : source?.description ?? '',
        category:
          typeof body.category === 'string' && body.category.trim()
            ? body.category.trim()
            : source?.category ?? 'custom',
        language:
          body.language === 'en' || body.language === 'bilingual'
            ? body.language
            : source?.language ?? 'bn',
        body_bn: bodyBn,
        body_en:
          typeof body.body_en === 'string'
            ? body.body_en
            : source?.body_en ?? '',
        formatting_config:
          body.formatting_config && typeof body.formatting_config === 'object'
            ? { ...DEFAULT_DOCUMENT_FORMATTING, ...body.formatting_config }
            : source?.formatting_config ?? DEFAULT_DOCUMENT_FORMATTING,
        is_enabled: body.is_enabled !== false,
        is_default: Boolean(body.is_default),
        sort_order: maxSort + 1,
        version: 1,
        updated_by: userId,
      })
      .select('*')
      .single();

    if (error || !created) {
      return NextResponse.json(
        { error: error?.message ?? 'Failed to save template' },
        { status: 500 },
      );
    }

    const tpl = created as AiReplyTemplateRecord;
    const adminName = await resolveAdminName(supabase, userId);

    await recordKnowledgeAudit(supabase, {
      accountId,
      entityType: 'reply_template',
      entityId: tpl.id,
      entityName: tpl.name,
      changedField: source ? 'duplicated' : 'created',
      previousValue: source ? { source_id: source.id, name: source.name } : null,
      newValue: { name: tpl.name, template_key: tpl.template_key },
      previousSnapshot: null,
      newSnapshot: tpl as unknown as Record<string, unknown>,
      changeSource: 'manual_edit',
      adminUserId: userId,
      adminName,
    });

    return NextResponse.json(tpl, { status: 201 });
  } catch (err) {
    return toErrorResponse(err);
  }
}
