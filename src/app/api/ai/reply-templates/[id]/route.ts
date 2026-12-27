import { NextResponse } from 'next/server';
import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit';
import {
  recordKnowledgeAudit,
  resolveAdminName,
} from '@/lib/ai/service-documents-store';
import type { AiReplyTemplateRecord } from '@/types';

type Params = { params: Promise<{ id: string }> };

/**
 * PATCH /api/ai/reply-templates/[id]  (admin+)
 * Updates template copy, formatting options, enable toggle, or Save as Default,
 * storing the previous version snapshot for one-click Restore Previous Version.
 */
export async function PATCH(request: Request, { params }: Params) {
  try {
    const { supabase, accountId, userId } = await requireRole('admin');
    const limit = checkRateLimit(`ai-reply-tpl:${userId}`, RATE_LIMITS.adminAction);
    if (!limit.success) return rateLimitResponse(limit);

    const { id } = await params;
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
    }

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

    const update: Record<string, unknown> = {
      previous_body_bn: existing.body_bn,
      previous_body_en: existing.body_en,
      previous_formatting_config: existing.formatting_config,
      version: (existing.version ?? 1) + 1,
      updated_by: userId,
      updated_at: new Date().toISOString(),
    };
    const changedFields: string[] = [];

    if (typeof body.name === 'string' && body.name.trim()) {
      update.name = body.name.trim();
      changedFields.push('name');
    }
    if (typeof body.description === 'string') {
      update.description = body.description.trim();
      changedFields.push('description');
    }
    if (body.language === 'bn' || body.language === 'en' || body.language === 'bilingual') {
      update.language = body.language;
      changedFields.push('language');
    }
    if (typeof body.body_bn === 'string') {
      if (!body.body_bn.trim()) {
        return NextResponse.json({ error: 'Bengali body cannot be empty' }, { status: 400 });
      }
      update.body_bn = body.body_bn;
      changedFields.push('body_bn');
    }
    if (typeof body.body_en === 'string') {
      update.body_en = body.body_en;
      changedFields.push('body_en');
    }
    if (body.formatting_config && typeof body.formatting_config === 'object') {
      update.formatting_config = {
        ...existing.formatting_config,
        ...body.formatting_config,
      };
      changedFields.push('formatting_config');
    }
    if (typeof body.is_enabled === 'boolean') {
      update.is_enabled = body.is_enabled;
      changedFields.push('is_enabled');
    }
    if (typeof body.is_default === 'boolean') {
      update.is_default = body.is_default;
      changedFields.push('is_default');
    }

    if (changedFields.length === 0) {
      return NextResponse.json(existing);
    }

    const { data: updated, error: updateErr } = await supabase
      .from('ai_reply_templates')
      .update(update)
      .eq('account_id', accountId)
      .eq('id', id)
      .select('*')
      .single();

    if (updateErr || !updated) {
      return NextResponse.json(
        { error: updateErr?.message ?? 'Failed to update reply template' },
        { status: 500 },
      );
    }

    const updatedTpl = updated as AiReplyTemplateRecord;
    const adminName = await resolveAdminName(supabase, userId);

    await recordKnowledgeAudit(supabase, {
      accountId,
      entityType: 'reply_template',
      entityId: updatedTpl.id,
      entityName: updatedTpl.name,
      changedField: changedFields.join(', '),
      previousValue: {
        body_bn: existing.body_bn,
        body_en: existing.body_en,
        formatting_config: existing.formatting_config,
        is_enabled: existing.is_enabled,
      },
      newValue: {
        body_bn: updatedTpl.body_bn,
        body_en: updatedTpl.body_en,
        formatting_config: updatedTpl.formatting_config,
        is_enabled: updatedTpl.is_enabled,
      },
      previousSnapshot: existing as unknown as Record<string, unknown>,
      newSnapshot: updatedTpl as unknown as Record<string, unknown>,
      changeSource: 'manual_edit',
      adminUserId: userId,
      adminName,
    });

    return NextResponse.json(updatedTpl);
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function DELETE(_request: Request, { params }: Params) {
  try {
    const { supabase, accountId, userId } = await requireRole('admin');
    const limit = checkRateLimit(`ai-reply-tpl:${userId}`, RATE_LIMITS.adminAction);
    if (!limit.success) return rateLimitResponse(limit);

    const { id } = await params;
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
    if (existing.is_default) {
      return NextResponse.json(
        { error: 'Core default templates cannot be deleted; you can disable or edit them instead.' },
        { status: 400 },
      );
    }

    const { error: delErr } = await supabase
      .from('ai_reply_templates')
      .delete()
      .eq('account_id', accountId)
      .eq('id', id);

    if (delErr) {
      return NextResponse.json({ error: delErr.message }, { status: 500 });
    }

    const adminName = await resolveAdminName(supabase, userId);
    await recordKnowledgeAudit(supabase, {
      accountId,
      entityType: 'reply_template',
      entityId: existing.id,
      entityName: existing.name,
      changedField: 'deleted',
      previousValue: { name: existing.name },
      newValue: null,
      previousSnapshot: existing as unknown as Record<string, unknown>,
      newSnapshot: null,
      changeSource: 'manual_edit',
      adminUserId: userId,
      adminName,
    });

    return NextResponse.json({ deleted: true, id });
  } catch (err) {
    return toErrorResponse(err);
  }
}
