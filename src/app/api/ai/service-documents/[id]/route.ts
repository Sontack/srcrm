import { NextResponse } from 'next/server';
import { getCurrentAccount, requireRole, toErrorResponse } from '@/lib/auth/account';
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit';
import {
  buildUniqueServiceSlug,
  listAccountServices,
  normalizeDocArray,
  recordKnowledgeAudit,
  resolveAdminName,
} from '@/lib/ai/service-documents-store';
import type { AiServiceRecord } from '@/types';

type Params = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Params) {
  try {
    const { supabase, accountId } = await getCurrentAccount();
    const { id } = await params;

    const { data, error } = await supabase
      .from('ai_service_catalog')
      .select('*')
      .eq('account_id', accountId)
      .eq('id', id)
      .maybeSingle();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
    if (!data) {
      return NextResponse.json({ error: 'Service not found' }, { status: 404 });
    }
    return NextResponse.json(data);
  } catch (err) {
    return toErrorResponse(err);
  }
}

/**
 * PATCH /api/ai/service-documents/[id]  (admin+)
 * Updates any of the 14 service fields or mandatory/additional document lists,
 * OR duplicates an existing service when `{ action: 'duplicate' }` is passed.
 */
export async function PATCH(request: Request, { params }: Params) {
  try {
    const { supabase, accountId, userId } = await requireRole('admin');
    const limit = checkRateLimit(`ai-service-docs:${userId}`, RATE_LIMITS.adminAction);
    if (!limit.success) return rateLimitResponse(limit);

    const { id } = await params;
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
    }

    const { data: existingRow, error: loadErr } = await supabase
      .from('ai_service_catalog')
      .select('*')
      .eq('account_id', accountId)
      .eq('id', id)
      .maybeSingle();

    if (loadErr || !existingRow) {
      return NextResponse.json({ error: 'Service not found' }, { status: 404 });
    }

    const existing = existingRow as AiServiceRecord;
    const adminName = await resolveAdminName(supabase, userId);

    if (body.action === 'duplicate') {
      const { services } = await listAccountServices(supabase, accountId);
      const maxNumber = services.reduce(
        (max, s) =>
          typeof s.service_number === 'number' && s.service_number > max ? s.service_number : max,
        0,
      );
      const nextNum = maxNumber + 1;
      const slug = buildUniqueServiceSlug(
        `${existing.name_en} Copy`,
        services.map((s) => s.slug),
        nextNum,
      );

      const { data: duplicated, error: dupErr } = await supabase
        .from('ai_service_catalog')
        .insert({
          account_id: accountId,
          service_number: nextNum,
          name_bn: `${existing.name_bn} (Copy)`,
          name_en: `${existing.name_en} (Copy)`,
          slug,
          category: existing.category,
          short_description: existing.short_description,
          mandatory_documents: normalizeDocArray(existing.mandatory_documents ?? []),
          additional_documents: normalizeDocArray(existing.additional_documents ?? []),
          special_instructions: existing.special_instructions,
          eligibility: existing.eligibility,
          application_process: existing.application_process,
          official_url: existing.official_url,
          estimated_time: existing.estimated_time,
          service_price: existing.service_price,
          info_source: existing.info_source,
          last_verified_at: new Date().toISOString(),
          needs_review: existing.needs_review,
          is_enabled: false,
          is_archived: false,
          sort_order: nextNum * 10,
          version: 1,
          created_by: userId,
          updated_by: userId,
        })
        .select('*')
        .single();

      if (dupErr || !duplicated) {
        return NextResponse.json(
          { error: dupErr?.message ?? 'Failed to duplicate service' },
          { status: 500 },
        );
      }

      const dupService = duplicated as AiServiceRecord;
      await recordKnowledgeAudit(supabase, {
        accountId,
        entityType: 'service_document',
        entityId: dupService.id,
        entityName: `${dupService.name_bn} (${dupService.name_en})`,
        changedField: 'duplicated_from',
        previousValue: { source_id: existing.id, source_name: existing.name_en },
        newValue: { id: dupService.id, name_en: dupService.name_en },
        previousSnapshot: null,
        newSnapshot: dupService as unknown as Record<string, unknown>,
        changeSource: 'manual_edit',
        adminUserId: userId,
        adminName,
      });

      return NextResponse.json(dupService, { status: 201 });
    }

    const stringFields = [
      'name_bn',
      'name_en',
      'category',
      'short_description',
      'special_instructions',
      'eligibility',
      'application_process',
      'official_url',
      'estimated_time',
      'service_price',
      'info_source',
    ] as const;

    const update: Record<string, unknown> = {
      updated_by: userId,
      updated_at: new Date().toISOString(),
      version: (existing.version ?? 1) + 1,
    };
    const changedFields: string[] = [];

    for (const field of stringFields) {
      if (typeof body[field] === 'string') {
        const val = body[field].trim();
        if (val !== (existing[field] ?? '')) {
          update[field] = val;
          changedFields.push(field);
        }
      }
    }

    if (typeof body.name_bn === 'string' && !body.name_bn.trim() && !(typeof body.name_en === 'string' && body.name_en.trim())) {
      return NextResponse.json({ error: 'Service name cannot be empty' }, { status: 400 });
    }

    if (Array.isArray(body.mandatory_documents)) {
      update.mandatory_documents = normalizeDocArray(body.mandatory_documents);
      changedFields.push('mandatory_documents');
    }

    if (Array.isArray(body.additional_documents)) {
      update.additional_documents = normalizeDocArray(body.additional_documents);
      changedFields.push('additional_documents');
    }

    if (typeof body.is_enabled === 'boolean' && body.is_enabled !== existing.is_enabled) {
      update.is_enabled = body.is_enabled;
      changedFields.push('is_enabled');
    }

    if (typeof body.is_archived === 'boolean' && body.is_archived !== existing.is_archived) {
      update.is_archived = body.is_archived;
      changedFields.push('is_archived');
    }

    if (typeof body.needs_review === 'boolean' && body.needs_review !== existing.needs_review) {
      update.needs_review = body.needs_review;
      changedFields.push('needs_review');
    }

    if (typeof body.service_number === 'number' && Number.isFinite(body.service_number)) {
      update.service_number = body.service_number;
      update.sort_order = body.service_number * 10;
      changedFields.push('service_number');
    }

    if (body.mark_verified !== false) {
      update.last_verified_at = new Date().toISOString();
    }

    if (changedFields.length === 0) {
      return NextResponse.json(existing);
    }

    const { data: updated, error: updateErr } = await supabase
      .from('ai_service_catalog')
      .update(update)
      .eq('account_id', accountId)
      .eq('id', id)
      .select('*')
      .single();

    if (updateErr || !updated) {
      return NextResponse.json(
        { error: updateErr?.message ?? 'Failed to update service' },
        { status: 500 },
      );
    }

    const updatedService = updated as AiServiceRecord;
    await recordKnowledgeAudit(supabase, {
      accountId,
      entityType: 'service_document',
      entityId: updatedService.id,
      entityName: `${updatedService.name_bn} (${updatedService.name_en})`,
      changedField: changedFields.join(', '),
      previousValue: Object.fromEntries(
        changedFields.map((f) => [f, existing[f as keyof AiServiceRecord]]),
      ),
      newValue: Object.fromEntries(
        changedFields.map((f) => [f, updatedService[f as keyof AiServiceRecord]]),
      ),
      previousSnapshot: existing as unknown as Record<string, unknown>,
      newSnapshot: updatedService as unknown as Record<string, unknown>,
      changeSource: 'manual_edit',
      adminUserId: userId,
      adminName,
    });

    return NextResponse.json(updatedService);
  } catch (err) {
    return toErrorResponse(err);
  }
}

/**
 * DELETE /api/ai/service-documents/[id]  (admin+)
 * Soft-archives by default (`?permanent=true` deletes permanently after confirmation).
 */
export async function DELETE(request: Request, { params }: Params) {
  try {
    const { supabase, accountId, userId } = await requireRole('admin');
    const limit = checkRateLimit(`ai-service-docs:${userId}`, RATE_LIMITS.adminAction);
    if (!limit.success) return rateLimitResponse(limit);

    const { id } = await params;
    const url = new URL(request.url);
    const permanent = url.searchParams.get('permanent') === 'true';

    const { data: existingRow, error: loadErr } = await supabase
      .from('ai_service_catalog')
      .select('*')
      .eq('account_id', accountId)
      .eq('id', id)
      .maybeSingle();

    if (loadErr || !existingRow) {
      return NextResponse.json({ error: 'Service not found' }, { status: 404 });
    }

    const existing = existingRow as AiServiceRecord;
    const adminName = await resolveAdminName(supabase, userId);

    if (permanent) {
      const { error: delErr } = await supabase
        .from('ai_service_catalog')
        .delete()
        .eq('account_id', accountId)
        .eq('id', id);

      if (delErr) {
        return NextResponse.json({ error: delErr.message }, { status: 500 });
      }

      await recordKnowledgeAudit(supabase, {
        accountId,
        entityType: 'service_document',
        entityId: existing.id,
        entityName: `${existing.name_bn} (${existing.name_en})`,
        changedField: 'deleted_permanently',
        previousValue: { name_en: existing.name_en },
        newValue: null,
        previousSnapshot: existing as unknown as Record<string, unknown>,
        newSnapshot: null,
        changeSource: 'manual_edit',
        adminUserId: userId,
        adminName,
      });

      return NextResponse.json({ deleted: true, permanent: true, id });
    }

    const { data: archived, error: archErr } = await supabase
      .from('ai_service_catalog')
      .update({
        is_archived: true,
        is_enabled: false,
        updated_by: userId,
        updated_at: new Date().toISOString(),
        version: (existing.version ?? 1) + 1,
      })
      .eq('account_id', accountId)
      .eq('id', id)
      .select('*')
      .single();

    if (archErr || !archived) {
      return NextResponse.json(
        { error: archErr?.message ?? 'Failed to archive service' },
        { status: 500 },
      );
    }

    await recordKnowledgeAudit(supabase, {
      accountId,
      entityType: 'service_document',
      entityId: existing.id,
      entityName: `${existing.name_bn} (${existing.name_en})`,
      changedField: 'is_archived',
      previousValue: false,
      newValue: true,
      previousSnapshot: existing as unknown as Record<string, unknown>,
      newSnapshot: archived as unknown as Record<string, unknown>,
      changeSource: 'manual_edit',
      adminUserId: userId,
      adminName,
    });

    return NextResponse.json({ archived: true, service: archived });
  } catch (err) {
    return toErrorResponse(err);
  }
}
