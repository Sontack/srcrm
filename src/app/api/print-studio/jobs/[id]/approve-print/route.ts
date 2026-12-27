import { NextResponse } from 'next/server';
import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit';
import { logPrintJobEvent } from '@/lib/print-studio/whatsapp-intake';

type Params = { params: Promise<{ id: string }> };

/**
 * POST /api/print-studio/jobs/[id]/approve-print  (ADMIN ONLY)
 * Physical printing strictly requires Admin approval + an explicit confirmation payload.
 * Enforces unique idempotency so a job is never double-sent accidentally.
 */
export async function POST(request: Request, { params }: Params) {
  try {
    const { supabase, accountId, userId } = await requireRole('admin');
    const limit = checkRateLimit(`print-approve:${userId}`, RATE_LIMITS.adminAction);
    if (!limit.success) return rateLimitResponse(limit);

    const { id } = await params;
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Invalid approval payload' }, { status: 400 });
    }

    if (body.confirmedAdminPrint !== true) {
      return NextResponse.json(
        { error: 'Explicit admin confirmation (customer, file, printer, copies) is required.' },
        { status: 400 },
      );
    }

    const { data: job } = await supabase
      .from('print_jobs')
      .select('*')
      .eq('account_id', accountId)
      .eq('id', id)
      .maybeSingle();

    if (!job) return NextResponse.json({ error: 'Print job not found' }, { status: 404 });

    if (job.status === 'cancelled') {
      return NextResponse.json(
        { error: 'Cancelled jobs cannot be printed without retrying first.' },
        { status: 400 },
      );
    }

    // Prevent duplicate active queue entries for the same print job unless queueOnly is forced on retry
    const { data: existingQueue } = await supabase
      .from('print_queue')
      .select('id, status')
      .eq('account_id', accountId)
      .eq('print_job_id', id)
      .in('status', ['queued', 'dispatched', 'spooling', 'printing'])
      .maybeSingle();

    if (existingQueue) {
      return NextResponse.json(
        { error: `This job is already in the active print queue (status: ${existingQueue.status}). Duplicate printing blocked.` },
        { status: 409 },
      );
    }

    const { data: files } = await supabase
      .from('print_job_files')
      .select('*')
      .eq('print_job_id', id);

    const printFile =
      (files ?? []).find((f) => f.file_role === 'final_print_ready') ??
      (files ?? []).find((f) => f.file_role === 'original') ??
      files?.[0];

    if (!printFile?.storage_path) {
      return NextResponse.json({ error: 'No print-ready or original file attached to job.' }, { status: 400 });
    }

    const printerName = String(body.printerName ?? job.selected_printer_name ?? '').trim();
    const deviceId =
      typeof body.deviceId === 'string' && body.deviceId.trim()
        ? body.deviceId.trim()
        : job.selected_device_id ?? null;

    if (!printerName) {
      return NextResponse.json(
        { error: 'Please select a target Windows printer device first.' },
        { status: 400 },
      );
    }

    // Check online printer status if device is specified
    if (deviceId) {
      const { data: dev } = await supabase
        .from('print_devices')
        .select('status, printers, last_heartbeat_at')
        .eq('account_id', accountId)
        .eq('id', deviceId)
        .maybeSingle();

      const heartbeatAgeMs = dev?.last_heartbeat_at
        ? Date.now() - new Date(String(dev.last_heartbeat_at)).getTime()
        : Infinity;

      if (!dev || dev.status !== 'online' || heartbeatAgeMs > 120_000) {
        return NextResponse.json(
          {
            error:
              'Selected Windows Print Agent appears OFFLINE. Start or reconnect the Local Windows Print Agent on your shop PC and refresh printers.',
          },
          { status: 409 },
        );
      }

      const matchedPrinter = Array.isArray(dev.printers)
        ? dev.printers.find((p: { name?: string; status?: string }) => p.name === printerName)
        : null;
      if (matchedPrinter && (matchedPrinter.status === 'offline' || matchedPrinter.status === 'paper_error')) {
        return NextResponse.json(
          {
            error: `Printer "${printerName}" reported ${matchedPrinter.status}: ${matchedPrinter.statusDetail ?? 'Check paper & cable'}.`,
          },
          { status: 409 },
        );
      }
    }

    const copies = Math.max(1, Math.min(500, Number(body.copies ?? job.copies ?? 1)));
    const { data: perJobSettings } = await supabase
      .from('print_settings')
      .select('*')
      .eq('print_job_id', id)
      .maybeSingle();

    const mode = body.mode === 'queue_only' ? 'queue_only' : 'print_now';
    const queueStatus = mode === 'queue_only' ? 'paused' : 'queued';
    const nowIso = new Date().toISOString();

    const queueIdempKey = `print:${id}:${Date.now()}:${Math.random().toString(36).slice(2, 6)}`;
    const { data: queued, error: qErr } = await supabase
      .from('print_queue')
      .insert({
        account_id: accountId,
        print_job_id: id,
        print_device_id: deviceId,
        target_printer_name: printerName,
        status: queueStatus,
        idempotency_key: queueIdempKey,
        copies,
        settings_snapshot: body.settingsSnapshot ?? perJobSettings ?? {},
        file_storage_path: String(printFile.storage_path),
        approved_by: userId,
      })
      .select('*')
      .single();

    if (qErr || !queued) {
      return NextResponse.json({ error: qErr?.message ?? 'Failed to queue print job' }, { status: 500 });
    }

    await supabase
      .from('print_jobs')
      .update({
        status: mode === 'queue_only' ? 'waiting_admin_approval' : 'printing',
        admin_approved_by: userId,
        admin_approved_at: nowIso,
        selected_device_id: deviceId,
        selected_printer_name: printerName,
        copies,
        updated_at: nowIso,
      })
      .eq('id', id);

    await logPrintJobEvent(supabase, {
      accountId,
      printJobId: id,
      eventType: mode === 'queue_only' ? 'added_to_print_queue' : 'admin_approved_print',
      actorType: 'admin',
      fromStatus: String(job.status),
      toStatus: mode === 'queue_only' ? 'waiting_admin_approval' : 'printing',
      message: `Admin approved ${copies} cop(ies) on "${printerName}" (${mode}).`,
    });

    return NextResponse.json({ queued, mode });
  } catch (err) {
    return toErrorResponse(err);
  }
}
