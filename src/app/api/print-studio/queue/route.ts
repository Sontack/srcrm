import { NextResponse } from 'next/server';
import { getCurrentAccount, requireRole, toErrorResponse } from '@/lib/auth/account';
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit';
import { logPrintJobEvent } from '@/lib/print-studio/whatsapp-intake';

export async function GET() {
  try {
    const { supabase, accountId } = await getCurrentAccount();

    const [queueRes, historyRes] = await Promise.all([
      supabase
        .from('print_queue')
        .select('*, job:print_jobs(id, job_code, customer_name, customer_phone, job_type, status)')
        .eq('account_id', accountId)
        .order('created_at', { ascending: false })
        .limit(80),
      supabase
        .from('print_history')
        .select('*')
        .eq('account_id', accountId)
        .order('printed_at', { ascending: false })
        .limit(100),
    ]);

    return NextResponse.json({
      queue: queueRes.data ?? [],
      history: historyRes.data ?? [],
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}

/**
 * PATCH /api/print-studio/queue  (admin+)
 * Controls active queue items: pause, resume, retry, cancel.
 */
export async function PATCH(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('admin');
    const limit = checkRateLimit(`print-queue:${userId}`, RATE_LIMITS.adminAction);
    if (!limit.success) return rateLimitResponse(limit);

    const body = await request.json().catch(() => null);
    const queueId = typeof body?.queueId === 'string' ? body.queueId : '';
    const action = String(body?.action ?? '');

    if (!queueId || !['pause', 'resume', 'retry', 'cancel'].includes(action)) {
      return NextResponse.json({ error: 'Valid queueId and action are required' }, { status: 400 });
    }

    const { data: qItem } = await supabase
      .from('print_queue')
      .select('*')
      .eq('account_id', accountId)
      .eq('id', queueId)
      .maybeSingle();

    if (!qItem) return NextResponse.json({ error: 'Queue item not found' }, { status: 404 });

    const nextQueueStatus =
      action === 'pause'
        ? 'paused'
        : action === 'cancel'
          ? 'cancelled'
          : 'queued';

    const { data: updated, error } = await supabase
      .from('print_queue')
      .update({
        status: nextQueueStatus,
        last_error: action === 'retry' ? null : qItem.last_error,
        updated_at: new Date().toISOString(),
      })
      .eq('id', queueId)
      .select('*')
      .single();

    if (error) return NextResponse.json({ error: error.message }, { status: 500 });

    if (action === 'cancel' || action === 'retry') {
      await supabase
        .from('print_jobs')
        .update({
          status: action === 'cancel' ? 'cancelled' : 'printing',
          failure_reason: null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', qItem.print_job_id);
    }

    await logPrintJobEvent(supabase, {
      accountId,
      printJobId: String(qItem.print_job_id),
      eventType: `queue_${action}`,
      actorType: 'admin',
      toStatus: nextQueueStatus,
      message: `Admin changed queue item status to ${nextQueueStatus}.`,
    });

    return NextResponse.json(updated);
  } catch (err) {
    return toErrorResponse(err);
  }
}
