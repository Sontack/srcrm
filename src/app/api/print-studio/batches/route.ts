import { NextResponse } from 'next/server';
import { getCurrentAccount, requireRole, toErrorResponse } from '@/lib/auth/account';
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit';
import {
  buildMultiCustomerBatchSheetPdf,
  planMultiCustomerBatchLayout,
} from '@/lib/print-studio/image-pdf-processor';
import {
  createSignedPrintUrl,
  downloadPrivatePrintBuffer,
  uploadPrivatePrintFile,
} from '@/lib/print-studio/storage-helper';
import { resolvePrinterForPrintJob } from '@/lib/print-studio/portal-service';
import type {
  PrintBatchPlacementItem,
  PrintBatchRecord,
  PrintJobFileRecord,
  PrintJobRecord,
  PrintSheetLayoutSettings,
} from '@/types';

function generateBatchCode(): string {
  const d = new Date();
  const yymmdd = d.toISOString().slice(2, 10).replace(/-/g, '');
  const rnd = Math.floor(1000 + Math.random() * 9000);
  return `BATCH-${yymmdd}-${rnd}`;
}

/**
 * GET /api/print-studio/batches
 * Returns eligible unprinted passport photo orders (with single cropped preview URLs)
 * and existing multi-customer batch print sheets.
 */
export async function GET() {
  try {
    const { supabase, accountId } = await getCurrentAccount();

    const [jobsRes, batchesRes] = await Promise.all([
      supabase
        .from('print_jobs')
        .select('*')
        .eq('account_id', accountId)
        .eq('job_type', 'passport_photo')
        .not('status', 'in', '("cancelled","printed")')
        .order('created_at', { ascending: false })
        .limit(80),
      supabase
        .from('print_batches')
        .select('*')
        .eq('account_id', accountId)
        .order('created_at', { ascending: false })
        .limit(40),
    ]);

    const jobs = (jobsRes.data ?? []) as PrintJobRecord[];
    const jobIds = jobs.map((j) => j.id);

    const filesByJob = new Map<string, PrintJobFileRecord[]>();
    if (jobIds.length > 0) {
      const { data: files } = await supabase
        .from('print_job_files')
        .select('*')
        .in('print_job_id', jobIds)
        .order('created_at', { ascending: true });

      await Promise.all(
        ((files ?? []) as PrintJobFileRecord[]).map(async (f) => {
          f.signed_url = await createSignedPrintUrl(supabase, f.storage_path);
          const list = filesByJob.get(f.print_job_id) ?? [];
          list.push(f);
          filesByJob.set(f.print_job_id, list);
        }),
      );
    }

    const enrichedJobs = jobs.map((j) => ({
      ...j,
      files: filesByJob.get(j.id) ?? [],
    }));

    const batches = (batchesRes.data ?? []) as PrintBatchRecord[];
    await Promise.all(
      batches.map(async (b) => {
        if (b.final_storage_path) {
          b.final_signed_url = await createSignedPrintUrl(supabase, b.final_storage_path);
        }
        if (Array.isArray(b.preview_storage_paths) && b.preview_storage_paths.length > 0) {
          b.preview_signed_urls = (
            await Promise.all(
              b.preview_storage_paths.map((p) => createSignedPrintUrl(supabase, String(p))),
            )
          ).filter((u): u is string => Boolean(u));
        }
      }),
    );

    return NextResponse.json({
      eligibleOrders: enrichedJobs,
      batches,
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}

/**
 * POST /api/print-studio/batches
 * Builds/renders a multi-customer A4 or 4×6 batch sheet PDF & preview JPEGs cleanly
 * without overlap, preserving each customer's package copies by default.
 */
export async function POST(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('admin');
    const limit = checkRateLimit(`print-batch:${userId}`, RATE_LIMITS.adminAction);
    if (!limit.success) return rateLimitResponse(limit);

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Invalid batch payload' }, { status: 400 });
    }

    const items = (Array.isArray(body.items) ? body.items : []) as PrintBatchPlacementItem[];
    if (items.length === 0) {
      return NextResponse.json(
        { error: 'Select at least one passport photo order to compose a batch sheet.' },
        { status: 400 },
      );
    }

    const sheetOptions: PrintSheetLayoutSettings = {
      paperSize: body.sheetOptions?.paperSize === '4x6' ? '4x6' : 'A4',
      orientation: body.sheetOptions?.orientation === 'landscape' ? 'landscape' : 'portrait',
      marginMm: Math.max(1.5, Math.min(25, Number(body.sheetOptions?.marginMm ?? 5))),
      spacingMm: Math.max(1, Math.min(20, Number(body.sheetOptions?.spacingMm ?? 2.5))),
      cutGuides: body.sheetOptions?.cutGuides !== false,
      showCustomerLabelOutsidePhoto: body.sheetOptions?.showCustomerLabelOutsidePhoto !== false,
    };

    const action = String(body.action ?? 'build_and_save');

    // Pure geometry check option for instant client drag/sheet-count previews
    if (action === 'plan_only') {
      const plan = planMultiCustomerBatchLayout(items, sheetOptions);
      return NextResponse.json({ plan });
    }

    const jobIds = Array.from(new Set(items.map((it) => it.printJobId)));
    const { data: files } = await supabase
      .from('print_job_files')
      .select('*')
      .eq('account_id', accountId)
      .in('print_job_id', jobIds)
      .order('created_at', { ascending: true });

    const renderInputs: Array<PrintBatchPlacementItem & { singlePhotoJpgBuffer: Buffer }> = [];

    for (const item of items) {
      const jobFiles = (files ?? []).filter((f) => f.print_job_id === item.printJobId);
      const singleFile =
        jobFiles.find(
          (f) =>
            (f.metadata as { singlePassportCrop?: boolean } | null)?.singlePassportCrop === true,
        ) ??
        jobFiles.find((f) => f.file_role === 'original') ??
        jobFiles[0];

      if (!singleFile?.storage_path) {
        return NextResponse.json(
          { error: `Prepared passport photo missing for order ${item.jobCode}.` },
          { status: 400 },
        );
      }

      const buf = await downloadPrivatePrintBuffer(supabase, String(singleFile.storage_path));
      renderInputs.push({
        ...item,
        singlePhotoJpgBuffer: buf,
      });
    }

    const rendered = await buildMultiCustomerBatchSheetPdf({
      items: renderInputs,
      sheetOptions,
    });

    const batchCode = generateBatchCode();
    const resolvedPrinter = await resolvePrinterForPrintJob(dbOrSupa(supabase), accountId, 'passport_photo');

    // Upload composite PDF + per-page preview JPEGs into private storage under first job namespace cleanly
    const hostJobId = jobIds[0];
    const pdfUpload = await uploadPrivatePrintFile(supabase, {
      accountId,
      jobId: hostJobId,
      subRole: 'print_ready',
      fileName: `${batchCode}-${sheetOptions.paperSize}.pdf`,
      mimeType: 'application/pdf',
      buffer: rendered.pdfBuffer,
    });

    const previewPaths: string[] = [];
    for (let i = 0; i < rendered.pagePreviewJpgs.length; i++) {
      const pUp = await uploadPrivatePrintFile(supabase, {
        accountId,
        jobId: hostJobId,
        subRole: 'passports',
        fileName: `${batchCode}-sheet-${i + 1}.jpg`,
        mimeType: 'image/jpeg',
        buffer: rendered.pagePreviewJpgs[i],
      });
      previewPaths.push(pUp.path);
    }

    const { data: batchRow, error: insErr } = await supabase
      .from('print_batches')
      .insert({
        account_id: accountId,
        batch_code: batchCode,
        paper_size: sheetOptions.paperSize,
        orientation: sheetOptions.orientation,
        sheets_required: rendered.plan.sheetsRequired,
        items,
        sheet_options: sheetOptions,
        final_storage_path: pdfUpload.path,
        preview_storage_paths: previewPaths,
        status: 'draft',
        target_device_id: body.deviceId || resolvedPrinter.deviceId,
        target_printer_name: body.printerName || resolvedPrinter.printerName,
        created_by: userId,
      })
      .select('*')
      .single();

    if (insErr || !batchRow) {
      return NextResponse.json({ error: insErr?.message ?? 'Failed to save batch sheet' }, { status: 500 });
    }

    // Link member orders to batch for traceability (still requires explicit Admin print approval!)
    await supabase
      .from('print_jobs')
      .update({ batch_id: batchRow.id, updated_at: new Date().toISOString() })
      .in('id', jobIds)
      .eq('account_id', accountId);

    const finalSignedUrl = await createSignedPrintUrl(supabase, pdfUpload.path);
    const previewSignedUrls = (
      await Promise.all(previewPaths.map((p) => createSignedPrintUrl(supabase, p)))
    ).filter((u): u is string => Boolean(u));

    return NextResponse.json(
      {
        batch: {
          ...batchRow,
          final_signed_url: finalSignedUrl,
          preview_signed_urls: previewSignedUrls,
        },
        plan: rendered.plan,
      },
      { status: 201 },
    );
  } catch (err) {
    return toErrorResponse(err);
  }
}

function dbOrSupa<T>(x: T): T {
  return x;
}

/**
 * PATCH /api/print-studio/batches
 * Admin explicit 1-click Approve & Print Batch -> pushes composite PDF directly to selected Windows Printer.
 */
export async function PATCH(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('admin');
    const body = await request.json().catch(() => null);
    const batchId = String(body?.batchId ?? '');
    if (!batchId) {
      return NextResponse.json({ error: 'batchId is required' }, { status: 400 });
    }

    const { data: batch } = await supabase
      .from('print_batches')
      .select('*')
      .eq('account_id', accountId)
      .eq('id', batchId)
      .maybeSingle();

    if (!batch) return NextResponse.json({ error: 'Batch not found' }, { status: 404 });

    if (body?.confirmedAdminPrint !== true) {
      return NextResponse.json(
        { error: 'Explicit Admin Print confirmation is required before batch printing.' },
        { status: 400 },
      );
    }

    if (!batch.final_storage_path) {
      return NextResponse.json({ error: 'Batch PDF file has not been generated.' }, { status: 400 });
    }

    if (batch.print_queue_id) {
      const { data: activeQ } = await supabase
        .from('print_queue')
        .select('id, status')
        .eq('id', batch.print_queue_id)
        .in('status', ['queued', 'dispatched', 'spooling', 'printing'])
        .maybeSingle();
      if (activeQ) {
        return NextResponse.json(
          { error: `Batch ${batch.batch_code} is already active in Print Queue (${activeQ.status}). Duplicate printing prevented.` },
          { status: 409 },
        );
      }
    }

    const printerName = String(body.printerName || batch.target_printer_name || '').trim();
    const deviceId = body.deviceId || batch.target_device_id || null;
    if (!printerName) {
      return NextResponse.json(
        { error: 'Select a target Windows printer device for batch printing.' },
        { status: 400 },
      );
    }

    const items = (Array.isArray(batch.items) ? batch.items : []) as PrintBatchPlacementItem[];
    const anchorJobId = items[0]?.printJobId;
    if (!anchorJobId) {
      return NextResponse.json({ error: 'Batch contains no member orders.' }, { status: 400 });
    }

    const nowIso = new Date().toISOString();
    const { data: qRow, error: qErr } = await supabase
      .from('print_queue')
      .insert({
        account_id: accountId,
        print_job_id: anchorJobId,
        print_device_id: deviceId,
        target_printer_name: printerName,
        status: 'queued',
        idempotency_key: `batch:${batch.id}:${Date.now()}`,
        copies: 1,
        settings_snapshot: {
          paper_size: batch.paper_size,
          orientation: batch.orientation,
          paper_type: batch.paper_size === '4x6' ? 'photo' : 'glossy',
          print_quality: 'photo',
          color_mode: 'color',
          batch_code: batch.batch_code,
          sheets_required: batch.sheets_required,
        },
        file_storage_path: String(batch.final_storage_path),
        approved_by: userId,
      })
      .select('*')
      .single();

    if (qErr || !qRow) {
      return NextResponse.json({ error: qErr?.message ?? 'Failed to queue batch print' }, { status: 500 });
    }

    await supabase
      .from('print_batches')
      .update({
        status: 'queued',
        target_device_id: deviceId,
        target_printer_name: printerName,
        print_queue_id: qRow.id,
        approved_by: userId,
        approved_at: nowIso,
        updated_at: nowIso,
      })
      .eq('id', batch.id);

    const jobIds = Array.from(new Set(items.map((it) => it.printJobId)));
    await supabase
      .from('print_jobs')
      .update({
        status: 'printing',
        workflow_stage: 'printing',
        admin_approved_by: userId,
        admin_approved_at: nowIso,
        selected_device_id: deviceId,
        selected_printer_name: printerName,
        updated_at: nowIso,
      })
      .in('id', jobIds)
      .eq('account_id', accountId);

    return NextResponse.json({ queued: true, queue: qRow, batchCode: batch.batch_code });
  } catch (err) {
    return toErrorResponse(err);
  }
}
