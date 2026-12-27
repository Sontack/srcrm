import { NextResponse } from 'next/server';
import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit';
import {
  listPrintAgentConfigs,
  savePrintAgentConfig,
  testPrintAgentConnection,
} from '@/lib/print-studio/print-agents-runner';
import type { PrintAgentRole } from '@/types';

const VALID_ROLES = new Set<PrintAgentRole>([
  'document_processing',
  'ocr_recognition',
  'image_enhancement',
  'passport_photo',
  'quality_check',
]);

export async function GET() {
  try {
    const { supabase, accountId } = await requireRole('admin');
    const [agents, usageRes] = await Promise.all([
      listPrintAgentConfigs(supabase, accountId),
      supabase
        .from('print_agent_usage')
        .select('*')
        .eq('account_id', accountId)
        .order('created_at', { ascending: false })
        .limit(40),
    ]);

    return NextResponse.json({
      agents,
      usageLogs: usageRes.data ?? [],
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function PATCH(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('admin');
    const limit = checkRateLimit(`print-agents:${userId}`, RATE_LIMITS.adminAction);
    if (!limit.success) return rateLimitResponse(limit);

    const body = await request.json().catch(() => null);
    const role = body?.agent_role as PrintAgentRole;
    if (!VALID_ROLES.has(role)) {
      return NextResponse.json({ error: 'Invalid Print Agent role' }, { status: 400 });
    }

    const saved = await savePrintAgentConfig(supabase, {
      accountId,
      userId,
      agentRole: role,
      provider: String(body.provider ?? 'openai'),
      model: String(body.model ?? 'gpt-4o-mini'),
      baseUrl: typeof body.base_url === 'string' ? body.base_url : null,
      apiKey: typeof body.api_key === 'string' ? body.api_key : null,
      isEnabled: Boolean(body.is_enabled),
      fallbackProvider: typeof body.fallback_provider === 'string' ? body.fallback_provider : null,
      fallbackModel: typeof body.fallback_model === 'string' ? body.fallback_model : null,
      fallbackBaseUrl: typeof body.fallback_base_url === 'string' ? body.fallback_base_url : null,
    });

    return NextResponse.json(saved);
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function POST(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('admin');
    const limit = checkRateLimit(`print-agent-test:${userId}`, RATE_LIMITS.adminAction);
    if (!limit.success) return rateLimitResponse(limit);

    const body = await request.json().catch(() => null);
    const role = body?.agent_role as PrintAgentRole;
    if (!VALID_ROLES.has(role)) {
      return NextResponse.json({ error: 'Invalid Print Agent role' }, { status: 400 });
    }

    const result = await testPrintAgentConnection(supabase, {
      accountId,
      agentRole: role,
      overrideKey: typeof body.api_key === 'string' ? body.api_key : null,
      provider: typeof body.provider === 'string' ? body.provider : undefined,
      model: typeof body.model === 'string' ? body.model : undefined,
      baseUrl: typeof body.base_url === 'string' ? body.base_url : undefined,
    });

    return NextResponse.json(result);
  } catch (err) {
    return toErrorResponse(err);
  }
}
