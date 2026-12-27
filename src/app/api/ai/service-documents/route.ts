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

/**
 * GET /api/ai/service-documents
 * Lists all dynamically managed services (auto-seeding from existing KB on first access).
 */
export async function GET(request: Request) {
  try {
    const { supabase, accountId } = await getCurrentAccount();
    const url = new URL(request.url);
    const includeArchived = url.searchParams.get('includeArchived') === 'true';

    const { services, tableAvailable } = await listAccountServices(supabase, accountId);
    const filtered = includeArchived
      ? services
      : services.filter((s) => !s.is_archived);

    return NextResponse.json({
      services: filtered,
      totalActive: services.filter((s) => !s.is_archived).length,
      totalArchived: services.filter((s) => s.is_archived).length,
      tableAvailable,
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}

/**
 * POST /api/ai/service-documents  (admin+)
 * Creates a brand-new service record dynamically in `ai_service_catalog`.
 */
export async function POST(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('admin');
    const limit = checkRateLimit(`ai-service-docs:${userId}`, RATE_LIMITS.adminAction);
    if (!limit.success) return rateLimitResponse(limit);

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
    }

    const nameBn = typeof body.name_bn === 'string' ? body.name_bn.trim() : '';
    const nameEn = typeof body.name_en === 'string' ? body.name_en.trim() : '';
    if (!nameBn && !nameEn) {
      return NextResponse.json(
        { error: 'Service Name (Bengali or English) is required.' },
        { status: 400 },
      );
    }

    const { services } = await listAccountServices(supabase, accountId);
    const maxNumber = services.reduce(
      (max, s) => (typeof s.service_number === 'number' && s.service_number > max ? s.service_number : max),
      0,
    );
    const requestedNum =
      typeof body.service_number === 'number' && Number.isFinite(body.service_number)
        ? body.service_number
        : maxNumber + 1;

    const existingSlugs = services.map((s) => s.slug);
    const slug = buildUniqueServiceSlug(nameEn || nameBn, existingSlugs, requestedNum);

    const mandatoryDocs = Array.isArray(body.mandatory_documents)
      ? normalizeDocArray(body.mandatory_documents)
      : [];
    const additionalDocs = Array.isArray(body.additional_documents)
      ? normalizeDocArray(body.additional_documents)
      : [];

    const nowIso = new Date().toISOString();
    const { data: created, error } = await supabase
      .from('ai_service_catalog')
      .insert({
        account_id: accountId,
        service_number: requestedNum,
        name_bn: nameBn || nameEn,
        name_en: nameEn || nameBn,
        slug,
        category:
          typeof body.category === 'string' && body.category.trim()
            ? body.category.trim()
            : 'General Services',
        short_description:
          typeof body.short_description === 'string' ? body.short_description.trim() : '',
        mandatory_documents: mandatoryDocs,
        additional_documents: additionalDocs,
        special_instructions:
          typeof body.special_instructions === 'string' ? body.special_instructions.trim() : '',
        eligibility:
          typeof body.eligibility === 'string' ? body.eligibility.trim() : '',
        application_process:
          typeof body.application_process === 'string' ? body.application_process.trim() : '',
        official_url:
          typeof body.official_url === 'string' ? body.official_url.trim() : '',
        estimated_time:
          typeof body.estimated_time === 'string' ? body.estimated_time.trim() : '',
        service_price:
          typeof body.service_price === 'string' ? body.service_price.trim() : '',
        info_source:
          typeof body.info_source === 'string' ? body.info_source.trim() : 'Admin Manual Entry',
        last_verified_at: nowIso,
        needs_review: Boolean(body.needs_review),
        is_enabled: body.is_enabled !== false,
        is_archived: false,
        sort_order: requestedNum * 10,
        version: 1,
        created_by: userId,
        updated_by: userId,
      })
      .select('*')
      .single();

    if (error || !created) {
      return NextResponse.json(
        { error: error?.message ?? 'Failed to create service' },
        { status: 500 },
      );
    }

    const adminName = await resolveAdminName(supabase, userId);
    const service = created as AiServiceRecord;

    await recordKnowledgeAudit(supabase, {
      accountId,
      entityType: 'service_document',
      entityId: service.id,
      entityName: `${service.name_bn} (${service.name_en})`,
      changedField: 'created',
      previousValue: null,
      newValue: { name_bn: service.name_bn, name_en: service.name_en, category: service.category },
      previousSnapshot: null,
      newSnapshot: service as unknown as Record<string, unknown>,
      changeSource: 'manual_edit',
      adminUserId: userId,
      adminName,
    });

    return NextResponse.json(service, { status: 201 });
  } catch (err) {
    return toErrorResponse(err);
  }
}
