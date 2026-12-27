import { NextResponse } from 'next/server';
import { getCurrentAccount, toErrorResponse } from '@/lib/auth/account';
import { listKnowledgeAuditHistory } from '@/lib/ai/service-documents-store';

/**
 * GET /api/ai/knowledge-audit-history
 * Returns recent Knowledge Base version changes and AI Teaching history.
 */
export async function GET(request: Request) {
  try {
    const { supabase, accountId } = await getCurrentAccount();
    const url = new URL(request.url);
    const limitParam = Number(url.searchParams.get('limit') ?? '60');
    const limit = Number.isFinite(limitParam)
      ? Math.min(Math.max(limitParam, 10), 200)
      : 60;

    const history = await listKnowledgeAuditHistory(supabase, accountId, limit);
    return NextResponse.json({ history });
  } catch (err) {
    return toErrorResponse(err);
  }
}
