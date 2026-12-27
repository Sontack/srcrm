import { NextResponse } from 'next/server';
import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit';
import {
  listCentralPrintKeys,
  saveCentralPrintKey,
  testCentralPrintKey,
} from '@/lib/print-studio/central-key-pool';

/**
 * GET /api/print-studio/keys  (admin+)
 * Lists all central Print Studio AI API keys (masked hints only — never raw secrets).
 */
export async function GET() {
  try {
    const { supabase, accountId } = await requireRole('admin');
    const keys = await listCentralPrintKeys(supabase, accountId);
    return NextResponse.json({ keys });
  } catch (err) {
    return toErrorResponse(err);
  }
}

/**
 * POST /api/print-studio/keys  (admin+)
 * Adds or updates a key in the Central Print Studio AI Key Pool with automatic
 * provider & model detection + validation.
 */
export async function POST(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('admin');
    const limit = checkRateLimit(`print-keys:${userId}`, RATE_LIMITS.adminAction);
    if (!limit.success) return rateLimitResponse(limit);

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
    }

    if (body.action === 'test' && typeof body.id === 'string') {
      const result = await testCentralPrintKey(supabase, accountId, body.id);
      return NextResponse.json(result);
    }

    const saved = await saveCentralPrintKey(supabase, {
      accountId,
      userId,
      id: typeof body.id === 'string' ? body.id : undefined,
      label: typeof body.label === 'string' ? body.label : undefined,
      apiKey: typeof body.api_key === 'string' ? body.api_key : undefined,
      provider: typeof body.provider === 'string' ? body.provider : undefined,
      model: typeof body.model === 'string' ? body.model : undefined,
      baseUrl: typeof body.base_url === 'string' ? body.base_url : undefined,
      isPrimary: typeof body.is_primary === 'boolean' ? body.is_primary : undefined,
      isActive: typeof body.is_active === 'boolean' ? body.is_active : undefined,
      priority: typeof body.priority === 'number' ? body.priority : undefined,
      dailyLimit:
        body.daily_limit === null
          ? null
          : typeof body.daily_limit === 'number'
            ? body.daily_limit
            : undefined,
    });

    return NextResponse.json({ key: saved }, { status: body.id ? 200 : 201 });
  } catch (err) {
    if (err instanceof Error && !('status' in err)) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    return toErrorResponse(err);
  }
}

export async function DELETE(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('admin');
    const limit = checkRateLimit(`print-keys-del:${userId}`, RATE_LIMITS.adminAction);
    if (!limit.success) return rateLimitResponse(limit);

    const url = new URL(request.url);
    const id = url.searchParams.get('id');
    if (!id) return NextResponse.json({ error: 'Key id is required' }, { status: 400 });

    const { error } = await supabase
      .from('print_ai_keys')
      .delete()
      .eq('account_id', accountId)
      .eq('id', id);

    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ deleted: true, id });
  } catch (err) {
    return toErrorResponse(err);
  }
}
