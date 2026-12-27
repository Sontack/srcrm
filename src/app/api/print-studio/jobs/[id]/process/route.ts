import sharp from 'sharp';
import { NextResponse } from 'next/server';
import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit';
import {
  buildPassportPrintSheet,
  combineBuffersToPdf,
  manipulatePdfPages,
  processDocumentBuffer,
  renderPassportSinglePhoto,
  splitPdfToSinglePages,
  type DocumentEditOperations,
  type PassportEditOperations,
  type PhotoSheetLayoutOptions,
} from '@/lib/print-studio/image-pdf-processor';
import { runDedicatedOcrAgent } from '@/lib/print-studio/print-agents-runner';
import {
  createSignedPrintUrl,
  downloadPrivatePrintBuffer,
  sha256Buffer,
  uploadPrivatePrintFile,
} from '@/lib/print-studio/storage-helper';
import { logPrintJobEvent } from '@/lib/print-studio/whatsapp-intake';
import type { PrintJobFileRecord, PrintJobVersionRecord } from '@/types';

type Params = { params: Promise<{ id: string }> };

async function saveEditedArtifact(
  supabase: Parameters<typeof logPrintJobEvent>[0],
  args: {
    accountId: string;
    userId: string;
    jobId: string;
    fileName: string;
    mimeType: string;
    buffer: Buffer;
    pageCount: number;
    width?: number | null;
    height?: number | null;
    versionLabel: string;
    operations: Record<string, unknown>;
    ocrText?: string | null;
    ocrConfidence?: number | null;
    ocrUncertainAreas?: Array<{ area: string; text: string; reason: string }>;
  },
) {
  const { path: storagePath, sha256 } = await uploadPrivatePrintFile(supabase, {
    accountId: args.accountId,
    jobId: args.jobId,
    subRole: 'print_ready',
    fileName: args.fileName,
    mimeType: args.mimeType,
    buffer: args.buffer,
  });

  // Fetch current max version number
  const { data: prevVersions } = await supabase
    .from('print_job_versions')
    .select('version_number')
    .eq('print_job_id', args.jobId)
    .order('version_number', { ascending: false })
    .limit(1);
  const nextVersion = Number(prevVersions?.[0]?.version_number ?? 0) + 1;

  const { data: versionRow } = await supabase
    .from('print_job_versions')
    .insert({
      account_id: args.accountId,
      print_job_id: args.jobId,
      version_number: nextVersion,
      version_label: args.versionLabel,
      storage_path: storagePath,
      mime_type: args.mimeType,
      page_count: args.pageCount,
      operations: args.operations,
      ocr_text: args.ocrText ?? null,
      ocr_confidence: args.ocrConfidence ?? null,
      created_by: args.userId,
    })
    .select('*')
    .single();

  // Upsert the active final_print_ready file slot (keeps original file intact)
  await supabase
    .from('print_job_files')
    .delete()
    .eq('print_job_id', args.jobId)
    .eq('file_role', 'final_print_ready');

  const { data: fileRow } = await supabase
    .from('print_job_files')
    .insert({
      account_id: args.accountId,
      print_job_id: args.jobId,
      file_role: 'final_print_ready',
      file_name: args.fileName,
      mime_type: args.mimeType,
      file_size: args.buffer.length,
      storage_path: storagePath,
      sha256,
      page_count: args.pageCount,
      image_width: args.width ?? null,
      image_height: args.height ?? null,
      detected_kind: args.mimeType === 'application/pdf' ? 'pdf' : 'document',
      ocr_text: args.ocrText ?? null,
      ocr_confidence: args.ocrConfidence ?? null,
      ocr_uncertain_areas: args.ocrUncertainAreas ?? [],
    })
    .select('*')
    .single();

  const signedUrl = await createSignedPrintUrl(supabase, storagePath);
  if (fileRow) (fileRow as PrintJobFileRecord).signed_url = signedUrl;
  if (versionRow) (versionRow as PrintJobVersionRecord).signed_url = signedUrl;

  return { fileRow, versionRow, signedUrl };
}

/**
 * POST /api/print-studio/jobs/[id]/process  (agent+)
 * Handles Document AI Studio, PDF Organizer, Combine/Split, OCR, Passport Photo Studio,
 * and Reset to Original / Version Restore.
 */
export async function POST(request: Request, { params }: Params) {
  try {
    const { supabase, accountId, userId } = await requireRole('agent');
    const limit = checkRateLimit(`print-process:${userId}`, RATE_LIMITS.adminAction);
    if (!limit.success) return rateLimitResponse(limit);

    const { id } = await params;
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
    }

    const { data: job } = await supabase
      .from('print_jobs')
      .select('*')
      .eq('account_id', accountId)
      .eq('id', id)
      .maybeSingle();
    if (!job) return NextResponse.json({ error: 'Print job not found' }, { status: 404 });

    const { data: files } = await supabase
      .from('print_job_files')
      .select('*')
      .eq('print_job_id', id)
      .order('created_at', { ascending: true });

    const originalFile =
      (files ?? []).find((f) => f.file_role === 'original') ?? files?.[0];
    if (!originalFile) {
      return NextResponse.json({ error: 'Original file missing from job' }, { status: 404 });
    }

    const action = String(body.action ?? 'edit_document');

    if (action === 'reset_original') {
      await supabase
        .from('print_job_files')
        .delete()
        .eq('print_job_id', id)
        .eq('file_role', 'final_print_ready');

      await supabase
        .from('print_jobs')
        .update({ status: 'ready_to_print', updated_at: new Date().toISOString() })
        .eq('id', id);

      await logPrintJobEvent(supabase, {
        accountId,
        printJobId: id,
        eventType: 'reset_to_original',
        actorType: 'admin',
        message: 'Reset active working output back to untouched original upload.',
      });

      return NextResponse.json({ reset: true });
    }

    if (action === 'restore_version' && typeof body.versionId === 'string') {
      const { data: ver } = await supabase
        .from('print_job_versions')
        .select('*')
        .eq('print_job_id', id)
        .eq('id', body.versionId)
        .maybeSingle();

      if (!ver) return NextResponse.json({ error: 'Version not found' }, { status: 404 });

      await supabase
        .from('print_job_files')
        .delete()
        .eq('print_job_id', id)
        .eq('file_role', 'final_print_ready');

      await supabase.from('print_job_files').insert({
        account_id: accountId,
        print_job_id: id,
        file_role: 'final_print_ready',
        file_name: `${job.job_code}-v${ver.version_number}.${ver.mime_type === 'application/pdf' ? 'pdf' : 'jpg'}`,
        mime_type: ver.mime_type,
        file_size: 0,
        storage_path: ver.storage_path,
        page_count: ver.page_count,
        ocr_text: ver.ocr_text ?? null,
        ocr_confidence: ver.ocr_confidence ?? null,
      });

      const signedUrl = await createSignedPrintUrl(supabase, String(ver.storage_path));
      return NextResponse.json({ restored: true, signedUrl });
    }

    const originalBuffer = await downloadPrivatePrintBuffer(
      supabase,
      String(originalFile.storage_path),
    );

    if (action === 'edit_document') {
      const ops = (body.operations ?? {}) as DocumentEditOperations;
      const result = await processDocumentBuffer(
        originalBuffer,
        String(originalFile.mime_type),
        ops,
        typeof body.ocrOverlayText === 'string' ? body.ocrOverlayText : null,
      );

      const ext = result.mimeType === 'application/pdf' ? 'pdf' : result.mimeType === 'image/png' ? 'png' : 'jpg';
      const saved = await saveEditedArtifact(supabase, {
        accountId,
        userId,
        jobId: id,
        fileName: `${job.job_code}-edited.${ext}`,
        mimeType: result.mimeType,
        buffer: result.buffer,
        pageCount: result.pageCount,
        width: result.width,
        height: result.height,
        versionLabel: String(body.versionLabel ?? 'Document Adjustment'),
        operations: ops as Record<string, unknown>,
      });

      await supabase
        .from('print_jobs')
        .update({ status: 'ready_to_print', updated_at: new Date().toISOString() })
        .eq('id', id);

      await logPrintJobEvent(supabase, {
        accountId,
        printJobId: id,
        eventType: 'document_processed',
        actorType: 'document_agent',
        toStatus: 'ready_to_print',
        message: `Processed document cleanly (${ext.toUpperCase()}, ${result.pageCount} page(s)). Original preserved separately.`,
      });

      return NextResponse.json(saved);
    }

    if (action === 'pdf_pages') {
      const targetFile =
        (files ?? []).find((f) => f.file_role === 'final_print_ready' && f.mime_type === 'application/pdf') ??
        originalFile;
      const srcBuf =
        targetFile.id === originalFile.id
          ? originalBuffer
          : await downloadPrivatePrintBuffer(supabase, String(targetFile.storage_path));

      const instructions = Array.isArray(body.instructions) ? body.instructions : [];
      const result = await manipulatePdfPages(srcBuf, instructions);

      const saved = await saveEditedArtifact(supabase, {
        accountId,
        userId,
        jobId: id,
        fileName: `${job.job_code}-pages.pdf`,
        mimeType: 'application/pdf',
        buffer: result.buffer,
        pageCount: result.pageCount,
        versionLabel: 'PDF Page Reorder / Edit',
        operations: { instructions },
      });

      return NextResponse.json(saved);
    }

    if (action === 'split_pdf') {
      const parts = await splitPdfToSinglePages(originalBuffer);
      const urls: Array<{ pageNumber: number; signedUrl: string | null }> = [];
      for (const part of parts) {
        const { path } = await uploadPrivatePrintFile(supabase, {
          accountId,
          jobId: id,
          subRole: 'versions',
          fileName: `${job.job_code}-page-${part.pageNumber}.pdf`,
          mimeType: 'application/pdf',
          buffer: part.buffer,
        });
        urls.push({
          pageNumber: part.pageNumber,
          signedUrl: await createSignedPrintUrl(supabase, path),
        });
      }
      return NextResponse.json({ splitPages: urls });
    }

    if (action === 'combine_pdfs' && Array.isArray(body.jobIds)) {
      const { data: sourceFiles } = await supabase
        .from('print_job_files')
        .select('*')
        .eq('account_id', accountId)
        .in('print_job_id', body.jobIds)
        .eq('file_role', 'original');

      const buffers = await Promise.all(
        (sourceFiles ?? []).map(async (f) => ({
          buffer: await downloadPrivatePrintBuffer(supabase, String(f.storage_path)),
          mimeType: String(f.mime_type),
        })),
      );
      if (buffers.length === 0) {
        return NextResponse.json({ error: 'No source files selected to combine' }, { status: 400 });
      }
      const combined = await combineBuffersToPdf(buffers);
      const saved = await saveEditedArtifact(supabase, {
        accountId,
        userId,
        jobId: id,
        fileName: `${job.job_code}-combined.pdf`,
        mimeType: 'application/pdf',
        buffer: combined.buffer,
        pageCount: combined.pageCount,
        versionLabel: `Combined ${buffers.length} Files`,
        operations: { combinedJobIds: body.jobIds },
      });
      return NextResponse.json(saved);
    }

    if (action === 'run_ocr') {
      // Convert image/document to JPEG for clean OCR inspection (never hallucinates fields)
      if (String(originalFile.mime_type) === 'application/pdf') {
        return NextResponse.json({
          text: originalFile.ocr_text ?? '',
          confidence: originalFile.ocr_confidence ?? 0,
          uncertainAreas: [
            {
              area: 'Multi-page PDF OCR',
              text: '[EXPORT IMAGE PAGE FIRST]',
              reason: 'Convert or snapshot the scanned PDF page as an image in Document Editor before running vision OCR.',
            },
          ],
          cacheHit: false,
        });
      }

      const jpgForOcr = await sharp(originalBuffer)
        .rotate()
        .resize({ width: 1800, withoutEnlargement: true })
        .jpeg({ quality: 90 })
        .toBuffer();
      const sha = String(originalFile.sha256 || sha256Buffer(originalBuffer));
      const ocr = await runDedicatedOcrAgent(supabase, {
        accountId,
        printJobId: id,
        fileSha256: sha,
        imageBase64DataUrl: `data:image/jpeg;base64,${jpgForOcr.toString('base64')}`,
      });

      await supabase
        .from('print_job_files')
        .update({
          ocr_text: ocr.text,
          ocr_confidence: ocr.confidence,
          ocr_uncertain_areas: ocr.uncertainAreas,
        })
        .eq('id', originalFile.id);

      await logPrintJobEvent(supabase, {
        accountId,
        printJobId: id,
        eventType: 'ocr_completed',
        actorType: 'ocr_agent',
        message: `OCR completed (${ocr.confidence}% confidence, ${ocr.uncertainAreas.length} uncertain area(s), cache=${ocr.cacheHit}).`,
      });

      return NextResponse.json(ocr);
    }

    if (action === 'passport_edit') {
      const photoOps = body.passportOps as PassportEditOperations;
      const sheetOps = body.sheetOps as PhotoSheetLayoutOptions;

      const single = await renderPassportSinglePhoto(originalBuffer, photoOps);
      const sheet = await buildPassportPrintSheet(
        single.buffer,
        photoOps.preset,
        sheetOps,
      );

      // Upload single photo JPG preview + full print-sheet PDF & JPG
      const { path: singlePath } = await uploadPrivatePrintFile(supabase, {
        accountId,
        jobId: id,
        subRole: 'passports',
        fileName: `${job.job_code}-single.jpg`,
        mimeType: 'image/jpeg',
        buffer: single.buffer,
      });
      const { path: sheetJpgPath } = await uploadPrivatePrintFile(supabase, {
        accountId,
        jobId: id,
        subRole: 'passports',
        fileName: `${job.job_code}-sheet.jpg`,
        mimeType: 'image/jpeg',
        buffer: sheet.jpgBuffer,
      });

      const savedPdf = await saveEditedArtifact(supabase, {
        accountId,
        userId,
        jobId: id,
        fileName: `${job.job_code}-passport-sheet.pdf`,
        mimeType: 'application/pdf',
        buffer: sheet.pdfBuffer,
        pageCount: 1,
        width: sheet.layout.sheetWidthMm,
        height: sheet.layout.sheetHeightMm,
        versionLabel: `Passport Sheet (${sheet.layout.placedCount}× ${photoOps.preset.name})`,
        operations: { photoOps, sheetOps, layout: sheet.layout },
      });

      await supabase
        .from('print_jobs')
        .update({
          job_type: 'passport_photo',
          status: 'ready_to_print',
          updated_at: new Date().toISOString(),
        })
        .eq('id', id);

      const [singleUrl, sheetJpgUrl] = await Promise.all([
        createSignedPrintUrl(supabase, singlePath),
        createSignedPrintUrl(supabase, sheetJpgPath),
      ]);

      await logPrintJobEvent(supabase, {
        accountId,
        printJobId: id,
        eventType: 'passport_sheet_generated',
        actorType: 'photo_agent',
        toStatus: 'ready_to_print',
        message: `Generated ${sheet.layout.cols}×${sheet.layout.rows} (${sheet.layout.placedCount} photos) sheet on ${sheetOps.paperSize} without facial distortion.`,
      });

      return NextResponse.json({
        ...savedPdf,
        singlePhotoUrl: singleUrl,
        sheetJpgUrl,
        layout: sheet.layout,
      });
    }

    return NextResponse.json({ error: `Unknown process action: ${action}` }, { status: 400 });
  } catch (err) {
    return toErrorResponse(err);
  }
}
