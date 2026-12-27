import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import { logPrintJobEvent } from '@/lib/print-studio/whatsapp-intake';

async function authenticatePrintDevice(request: Request) {
  const auth = request.headers.get('authorization') ?? '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (!token) return null;

  const hash = crypto.createHash('sha256').update(token).digest('hex');
  const db = supabaseAdmin();
  const { data: device } = await db
    .from('print_devices')
    .select('*')
    .eq('device_token_hash', hash)
    .eq('is_enabled', true)
    .maybeSingle();

  return device ? { db, device } : null;
}

/**
 * POST /api/print-studio/agent/status
 * Receives verified Windows spooler status (`printing`, `printed`, `failed`) from the shop PC.
 * Never marks `printed` unless the Windows spooler actually completed without error.
 */
export async function POST(request: Request) {
  const ctx = await authenticatePrintDevice(request);
  if (!ctx) {
    return NextResponse.json({ error: 'Unauthorized print device' }, { status: 401 });
  }

  const { db, device } = ctx;
  const body = await request.json().catch(() => null);
  const queueId = typeof body?.queueId === 'string' ? body.queueId : '';
  const reportedStatus = String(body?.status ?? '');
  const errorMsg = typeof body?.error === 'string' ? body.error.slice(0, 500) : null;

  if (!queueId || !['spooling', 'printing', 'printed', 'failed'].includes(reportedStatus)) {
    return NextResponse.json({ error: 'Valid queueId and spooler status are required' }, { status: 400 });
  }

  const { data: qItem } = await db
    .from('print_queue')
    .select('*')
    .eq('id', queueId)
    .eq('account_id', device.account_id)
    .maybeSingle();

  if (!qItem) {
    return NextResponse.json({ error: 'Queue item not found' }, { status: 404 });
  }

  const nowIso = new Date().toISOString();

  await db
    .from('print_queue')
    .update({
      status: reportedStatus,
      last_error: reportedStatus === 'failed' ? errorMsg : null,
      started_at: reportedStatus === 'printing' ? nowIso : qItem.started_at,
      completed_at:
        reportedStatus === 'printed' || reportedStatus === 'failed' ? nowIso : null,
      updated_at: nowIso,
    })
    .eq('id', queueId);

  if (reportedStatus === 'printed' || reportedStatus === 'failed') {
    const { data: jobRow } = await db
      .from('print_jobs')
      .select('job_code, customer_name, customer_phone, job_type, copies, payment_status, admin_approved_by')
      .eq('id', qItem.print_job_id)
      .maybeSingle();

    const { data: fileRow } = await db
      .from('print_job_files')
      .select('file_name, page_count')
      .eq('print_job_id', qItem.print_job_id)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    await db
      .from('print_jobs')
      .update({
        status: reportedStatus === 'printed' ? 'printed' : 'failed',
        workflow_stage: reportedStatus === 'printed' ? 'completed' : 'failed',
        failure_reason: reportedStatus === 'failed' ? errorMsg : null,
        updated_at: nowIso,
      })
      .eq('id', qItem.print_job_id);

    // Sync any batch print linked to this print_queue row
    await db
      .from('print_batches')
      .update({
        status: reportedStatus === 'printed' ? 'printed' : 'failed',
        updated_at: nowIso,
      })
      .eq('print_queue_id', qItem.id);

    const snapshot = (qItem.settings_snapshot ?? {}) as {
      paper_size?: string;
      paper_type?: string;
      color_mode?: string;
    };

    await db.from('print_history').insert({
      account_id: device.account_id,
      print_job_id: qItem.print_job_id,
      print_queue_id: qItem.id,
      print_device_id: device.id,
      printer_name: String(qItem.target_printer_name),
      order_code: String(jobRow?.job_code ?? ''),
      customer_name: String(jobRow?.customer_name ?? ''),
      customer_phone: String(jobRow?.customer_phone ?? ''),
      file_name: String(fileRow?.file_name ?? 'document.pdf'),
      job_type: String(jobRow?.job_type ?? 'document'),
      paper_size: String(snapshot.paper_size ?? 'A4'),
      paper_type: String(snapshot.paper_type ?? 'plain'),
      color_mode: String(snapshot.color_mode ?? 'color'),
      copies_ordered: Number(jobRow?.copies ?? qItem.copies ?? 1),
      copies: Number(qItem.copies ?? 1),
      pages_printed: Number(fileRow?.page_count ?? 1) * Number(qItem.copies ?? 1),
      payment_status: String(jobRow?.payment_status ?? 'unpaid'),
      outcome: reportedStatus === 'printed' ? 'printed' : 'failed',
      failure_reason: reportedStatus === 'failed' ? errorMsg : null,
      approved_by: jobRow?.admin_approved_by ?? null,
      printed_at: nowIso,
    });

    await logPrintJobEvent(db, {
      accountId: String(device.account_id),
      printJobId: String(qItem.print_job_id),
      eventType:
        reportedStatus === 'printed' ? 'spooler_verified_printed' : 'spooler_failed',
      actorType: 'print_agent',
      actorName: String(device.device_name),
      toStatus: reportedStatus,
      message:
        reportedStatus === 'printed'
          ? `Windows Spooler verified completion on "${qItem.target_printer_name}".`
          : `Windows Spooler failure on "${qItem.target_printer_name}": ${errorMsg ?? 'Unknown printer error'}`,
    });
  }

  return NextResponse.json({ ok: true, status: reportedStatus });
}
