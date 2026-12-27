import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import { createSignedPrintUrl } from '@/lib/print-studio/storage-helper';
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
 * POST /api/print-studio/agent/poll
 * Outbound heartbeat + printer discovery + atomic claim of next queued print job
 * for the authenticated Local Windows Print Agent.
 */
export async function POST(request: Request) {
  const ctx = await authenticatePrintDevice(request);
  if (!ctx) {
    return NextResponse.json({ error: 'Invalid or disabled print device token' }, { status: 401 });
  }

  const { db, device } = ctx;
  const body = await request.json().catch(() => ({}));
  const printers = Array.isArray(body?.printers) ? body.printers : device.printers ?? [];
  const defaultPrinter =
    printers.find((p: { isDefault?: boolean; name?: string }) => p.isDefault)?.name ??
    printers[0]?.name ??
    device.default_printer_name ??
    '';

  const nowIso = new Date().toISOString();

  await db
    .from('print_devices')
    .update({
      hostname: typeof body?.hostname === 'string' ? body.hostname.slice(0, 100) : device.hostname,
      agent_version:
        typeof body?.agentVersion === 'string' ? body.agentVersion.slice(0, 32) : device.agent_version,
      printers,
      default_printer_name: String(defaultPrinter),
      status: 'online',
      last_heartbeat_at: nowIso,
      last_error: null,
      updated_at: nowIso,
    })
    .eq('id', device.id);

  // Look for the oldest queued job assigned to this device (or unassigned within the account)
  const { data: nextQueue } = await db
    .from('print_queue')
    .select('*')
    .eq('account_id', device.account_id)
    .eq('status', 'queued')
    .or(`print_device_id.eq.${device.id},print_device_id.is.null`)
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle();

  if (!nextQueue) {
    return NextResponse.json({ ok: true, job: null });
  }

  // Atomic claim so two polls never claim the same queued row
  const { data: claimed } = await db
    .from('print_queue')
    .update({
      status: 'dispatched',
      print_device_id: device.id,
      attempts: Number(nextQueue.attempts ?? 0) + 1,
      dispatched_at: nowIso,
      updated_at: nowIso,
    })
    .eq('id', nextQueue.id)
    .eq('status', 'queued')
    .select('*')
    .maybeSingle();

  if (!claimed) {
    return NextResponse.json({ ok: true, job: null });
  }

  const downloadUrl = await createSignedPrintUrl(db, String(claimed.file_storage_path), 300);
  if (!downloadUrl) {
    await db
      .from('print_queue')
      .update({
        status: 'failed',
        last_error: 'Could not generate signed download URL for print file.',
        updated_at: new Date().toISOString(),
      })
      .eq('id', claimed.id);
    return NextResponse.json({ ok: true, job: null });
  }

  const ext = String(claimed.file_storage_path).split('.').pop() || 'pdf';

  await logPrintJobEvent(db, {
    accountId: String(device.account_id),
    printJobId: String(claimed.print_job_id),
    eventType: 'dispatched_to_windows_agent',
    actorType: 'print_agent',
    actorName: String(device.device_name),
    toStatus: 'dispatched',
    message: `Dispatched to Windows Print Agent "${device.device_name}" for "${claimed.target_printer_name}".`,
  });

  return NextResponse.json({
    ok: true,
    job: {
      queueId: claimed.id,
      printJobId: claimed.print_job_id,
      printerName: claimed.target_printer_name || defaultPrinter,
      copies: claimed.copies,
      settings: claimed.settings_snapshot,
      downloadUrl,
      fileName: `print-job.${ext}`,
    },
  });
}
