import { NextResponse } from 'next/server';
import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit';
import {
  recordKnowledgeAudit,
  resolveAdminName,
} from '@/lib/ai/service-documents-store';
import type { AiKnowledgeAuditRecord } from '@/types';

type Params = { params: Promise<{ id: string }> };

/**
 * POST /api/ai/knowledge-audit-history/[id]/rollback  (admin+)
 * Restores the exact `previous_snapshot` stored inside an audit record.
 */
export async function POST(_request: Request, { params }: Params) {
  try {
    const { supabase, accountId, userId } = await requireRole('admin');
    const limit = checkRateLimit(`ai-kb-rollback:${userId}`, RATE_LIMITS.adminAction);
    if (!limit.success) return rateLimitResponse(limit);

    const { id } = await params;

    const { data: entryRow, error: loadErr } = await supabase
      .from('ai_knowledge_audit_history')
      .select('*')
      .eq('account_id', accountId)
      .eq('id', id)
      .maybeSingle();

    if (loadErr || !entryRow) {
      return NextResponse.json({ error: 'Audit record not found' }, { status: 404 });
    }

    const entry = entryRow as AiKnowledgeAuditRecord;
    const prev = entry.previous_snapshot;
    if (!prev || typeof prev !== 'object') {
      return NextResponse.json(
        { error: 'This history entry does not have a restorable previous snapshot (it may be an initial creation).' },
        { status: 400 },
      );
    }

    const nowIso = new Date().toISOString();
    const adminName = await resolveAdminName(supabase, userId);

    if (entry.entity_type === 'service_document') {
      const { data: currentRow } = await supabase
        .from('ai_service_catalog')
        .select('*')
        .eq('account_id', accountId)
        .eq('id', entry.entity_id)
        .maybeSingle();

      const restorePayload = {
        service_number: prev.service_number ?? null,
        name_bn: prev.name_bn,
        name_en: prev.name_en,
        category: prev.category,
        short_description: prev.short_description ?? '',
        mandatory_documents: prev.mandatory_documents ?? [],
        additional_documents: prev.additional_documents ?? [],
        special_instructions: prev.special_instructions ?? '',
        eligibility: prev.eligibility ?? '',
        application_process: prev.application_process ?? '',
        official_url: prev.official_url ?? '',
        estimated_time: prev.estimated_time ?? '',
        service_price: prev.service_price ?? '',
        info_source: prev.info_source ?? '',
        needs_review: Boolean(prev.needs_review),
        is_enabled: prev.is_enabled !== false,
        is_archived: Boolean(prev.is_archived),
        version: Number(currentRow?.version ?? prev.version ?? 1) + 1,
        updated_by: userId,
        updated_at: nowIso,
      };

      const { data: restored, error: upsertErr } = await supabase
        .from('ai_service_catalog')
        .upsert(
          {
            id: entry.entity_id,
            account_id: accountId,
            slug: String(prev.slug ?? `restored-${entry.entity_id.slice(0, 8)}`),
            sort_order: Number(prev.sort_order ?? 100),
            ...restorePayload,
          },
          { onConflict: 'id' },
        )
        .select('*')
        .single();

      if (upsertErr || !restored) {
        return NextResponse.json(
          { error: upsertErr?.message ?? 'Failed to restore service snapshot' },
          { status: 500 },
        );
      }

      await supabase
        .from('ai_knowledge_audit_history')
        .update({ approval_status: 'rolled_back' })
        .eq('id', entry.id)
        .eq('account_id', accountId);

      await recordKnowledgeAudit(supabase, {
        accountId,
        entityType: 'service_document',
        entityId: entry.entity_id,
        entityName: entry.entity_name,
        changedField: `rollback:${entry.changed_field}`,
        previousValue: currentRow ?? entry.new_value,
        newValue: prev,
        previousSnapshot: (currentRow as Record<string, unknown> | null) ?? entry.new_snapshot,
        newSnapshot: restored as Record<string, unknown>,
        changeSource: 'rollback',
        adminUserId: userId,
        adminName,
      });

      return NextResponse.json({ restored: true, entity: restored });
    }

    if (entry.entity_type === 'reply_template') {
      const { data: currentRow } = await supabase
        .from('ai_reply_templates')
        .select('*')
        .eq('account_id', accountId)
        .eq('id', entry.entity_id)
        .maybeSingle();

      const { data: restored, error: updateErr } = await supabase
        .from('ai_reply_templates')
        .update({
          name: prev.name,
          description: prev.description ?? '',
          language: prev.language ?? 'bn',
          body_bn: prev.body_bn,
          body_en: prev.body_en ?? '',
          formatting_config: prev.formatting_config ?? {},
          is_enabled: prev.is_enabled !== false,
          version: Number(currentRow?.version ?? prev.version ?? 1) + 1,
          updated_by: userId,
          updated_at: nowIso,
        })
        .eq('account_id', accountId)
        .eq('id', entry.entity_id)
        .select('*')
        .single();

      if (updateErr || !restored) {
        return NextResponse.json(
          { error: updateErr?.message ?? 'Failed to restore template snapshot' },
          { status: 500 },
        );
      }

      await supabase
        .from('ai_knowledge_audit_history')
        .update({ approval_status: 'rolled_back' })
        .eq('id', entry.id)
        .eq('account_id', accountId);

      await recordKnowledgeAudit(supabase, {
        accountId,
        entityType: 'reply_template',
        entityId: entry.entity_id,
        entityName: entry.entity_name,
        changedField: `rollback:${entry.changed_field}`,
        previousValue: currentRow ?? entry.new_value,
        newValue: prev,
        previousSnapshot: (currentRow as Record<string, unknown> | null) ?? entry.new_snapshot,
        newSnapshot: restored as Record<string, unknown>,
        changeSource: 'rollback',
        adminUserId: userId,
        adminName,
      });

      return NextResponse.json({ restored: true, entity: restored });
    }

    return NextResponse.json(
      { error: `Rollback is not supported for entity type: ${entry.entity_type}` },
      { status: 400 },
    );
  } catch (err) {
    return toErrorResponse(err);
  }
}
