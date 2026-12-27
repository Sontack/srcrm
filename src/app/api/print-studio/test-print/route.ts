import { NextResponse } from 'next/server';
import { PDFDocument, PageSizes, StandardFonts, rgb } from 'pdf-lib';
import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit';
import { generateJobCode } from '@/lib/print-studio/constants';
import { uploadPrivatePrintFile } from '@/lib/print-studio/storage-helper';
import { logPrintJobEvent } from '@/lib/print-studio/whatsapp-intake';

/**
 * POST /api/print-studio/test-print  (admin+)
 * Generates a real SRCRM Diagnostic Test Print PDF, validates the selected
 * Windows Print Agent + physical printer online status, and dispatches it.
 */
export async function POST(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('admin');
    const limit = checkRateLimit(`print-test:${userId}`, RATE_LIMITS.adminAction);
    if (!limit.success) return rateLimitResponse(limit);

    const body = await request.json().catch(() => ({}));
    const deviceId = typeof body?.deviceId === 'string' ? body.deviceId.trim() : '';
    const printerName = typeof body?.printerName === 'string' ? body.printerName.trim() : '';

    if (!deviceId || !printerName) {
      return NextResponse.json(
        { error: 'Select an online Windows Print Agent and target printer first.' },
        { status: 400 },
      );
    }

    const { data: dev } = await supabase
      .from('print_devices')
      .select('*')
      .eq('account_id', accountId)
      .eq('id', deviceId)
      .maybeSingle();

    const hbMs = dev?.last_heartbeat_at
      ? Date.now() - new Date(String(dev.last_heartbeat_at)).getTime()
      : Infinity;

    if (!dev || dev.status !== 'online' || hbMs > 120_000) {
      return NextResponse.json(
        {
          error:
            'Windows Print Agent is currently OFFLINE. Open SRCRM Print Agent on your shop Windows PC and wait a few seconds for heartbeat sync.',
        },
        { status: 409 },
      );
    }

    const printerObj = Array.isArray(dev.printers)
      ? dev.printers.find((p: { name?: string }) => p.name === printerName)
      : null;

    if (!printerObj) {
      return NextResponse.json(
        { error: `Printer "${printerName}" was not reported by "${dev.device_name}". Click Refresh Printers.` },
        { status: 404 },
      );
    }

    if (printerObj.status === 'offline' || printerObj.status === 'paper_error' || printerObj.status === 'error') {
      return NextResponse.json(
        {
          error: `Cannot test print: "${printerName}" reported ${printerObj.status} (${printerObj.statusDetail ?? 'Check cable & paper'}).`,
        },
        { status: 409 },
      );
    }

    // Build crisp diagnostic PDF test page
    const pdf = await PDFDocument.create();
    const page = pdf.addPage(PageSizes.A4);
    const [pw, ph] = PageSizes.A4;
    const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
    const reg = await pdf.embedFont(StandardFonts.Helvetica);

    page.drawRectangle({
      x: 28,
      y: 28,
      width: pw - 56,
      height: ph - 56,
      borderColor: rgb(0.06, 0.46, 0.43),
      borderWidth: 2,
    });
    page.drawText('SRCRM AI PRINT & PHOTO STUDIO - PRINTER TEST PAGE', {
      x: 52,
      y: ph - 78,
      size: 16,
      font: bold,
      color: rgb(0.06, 0.46, 0.43),
    });
    page.drawText(`Device: ${dev.device_name} (${dev.hostname || 'Windows'})`, {
      x: 52,
      y: ph - 115,
      size: 12,
      font: reg,
    });
    page.drawText(`Target Printer: ${printerName}`, {
      x: 52,
      y: ph - 138,
      size: 12,
      font: reg,
    });
    page.drawText(`Timestamp: ${new Date().toISOString()}`, {
      x: 52,
      y: ph - 161,
      size: 11,
      font: reg,
    });
    page.drawText('Alignment, margin, and Windows Spooler verification passed if this page printed cleanly.', {
      x: 52,
      y: ph - 205,
      size: 11,
      font: reg,
    });

    const pdfBytes = Buffer.from(await pdf.save());
    const jobCode = generateJobCode();

    const { data: createdJob, error: jobErr } = await supabase
      .from('print_jobs')
      .insert({
        account_id: accountId,
        job_code: jobCode,
        customer_name: 'Admin Diagnostic Test Print',
        customer_phone: '',
        original_message_text: `Test Print on ${printerName}`,
        job_type: 'document',
        status: 'printing',
        customer_confirmed_at: new Date().toISOString(),
        admin_approved_by: userId,
        admin_approved_at: new Date().toISOString(),
        selected_device_id: dev.id,
        selected_printer_name: printerName,
        copies: 1,
        quality_status: 'good',
        idempotency_key: `testprint:${accountId}:${Date.now()}`,
        retention_expires_at: new Date(Date.now() + 2 * 86400_000).toISOString(),
        created_by: userId,
      })
      .select('*')
      .single();

    if (jobErr || !createdJob) {
      return NextResponse.json({ error: jobErr?.message ?? 'Failed to create test print job' }, { status: 500 });
    }

    const { path: storagePath, sha256 } = await uploadPrivatePrintFile(supabase, {
      accountId,
      jobId: String(createdJob.id),
      subRole: 'print_ready',
      fileName: `${jobCode}-test-page.pdf`,
      mimeType: 'application/pdf',
      buffer: pdfBytes,
    });

    await supabase.from('print_job_files').insert({
      account_id: accountId,
      print_job_id: createdJob.id,
      file_role: 'final_print_ready',
      file_name: `${jobCode}-test-page.pdf`,
      mime_type: 'application/pdf',
      file_size: pdfBytes.length,
      storage_path: storagePath,
      sha256,
      page_count: 1,
      detected_kind: 'pdf',
    });

    const { data: queued } = await supabase
      .from('print_queue')
      .insert({
        account_id: accountId,
        print_job_id: createdJob.id,
        print_device_id: dev.id,
        target_printer_name: printerName,
        status: 'queued',
        idempotency_key: `testq:${createdJob.id}`,
        copies: 1,
        settings_snapshot: { paper_size: 'A4', orientation: 'portrait', color_mode: 'color' },
        file_storage_path: storagePath,
        approved_by: userId,
      })
      .select('*')
      .single();

    await logPrintJobEvent(supabase, {
      accountId,
      printJobId: String(createdJob.id),
      eventType: 'test_print_dispatched',
      actorType: 'admin',
      toStatus: 'printing',
      message: `Dispatched Diagnostic Test Print to "${printerName}" via "${dev.device_name}".`,
    });

    return NextResponse.json({
      ok: true,
      job: createdJob,
      queue: queued,
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}
