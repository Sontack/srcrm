import { NextResponse } from 'next/server';
import { getCurrentAccount, requireRole, toErrorResponse } from '@/lib/auth/account';
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit';
import {
  DEFAULT_PRINT_SETTINGS,
  PRINT_STORAGE_BUCKET,
} from '@/lib/print-studio/constants';
import { composeFrontBackDocumentPdf } from '@/lib/print-studio/image-pdf-processor';
import { DEFAULT_DOCUMENT_LAYOUT_PRESETS } from '@/lib/print-studio/portal-pricing';
import {
  createSignedPrintUrl,
  downloadPrivatePrintBuffer,
  uploadPrivatePrintFile,
} from '@/lib/print-studio/storage-helper';
import { logPrintJobEvent } from '@/lib/print-studio/whatsapp-intake';
import type {
  PrintDocumentLayoutPreset,
  PrintJobFileRecord,
  PrintJobVersionRecord,
} from '@/types';

type Params = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Params) {
  try {
    const { supabase, accountId } = await getCurrentAccount();
    const { id } = await params;

    const { data: job, error } = await supabase
      .from('print_jobs')
      .select('*')
      .eq('account_id', accountId)
      .eq('id', id)
      .maybeSingle();

    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    if (!job) return NextResponse.json({ error: 'Print job not found' }, { status: 404 });

    const [filesRes, versionsRes, settingsRes, defaultSettingsRes, eventsRes] =
      await Promise.all([
        supabase
          .from('print_job_files')
          .select('*')
          .eq('print_job_id', id)
          .order('created_at', { ascending: true }),
        supabase
          .from('print_job_versions')
          .select('*')
          .eq('print_job_id', id)
          .order('version_number', { ascending: false }),
        supabase
          .from('print_settings')
          .select('*')
          .eq('print_job_id', id)
          .maybeSingle(),
        supabase
          .from('print_settings')
          .select('*')
          .eq('account_id', accountId)
          .is('print_job_id', null)
          .maybeSingle(),
        supabase
          .from('print_job_events')
          .select('*')
          .eq('print_job_id', id)
          .order('created_at', { ascending: false })
          .limit(50),
      ]);

    const files = (filesRes.data ?? []) as PrintJobFileRecord[];
    await Promise.all(
      files.map(async (f) => {
        f.signed_url = await createSignedPrintUrl(supabase, f.storage_path);
      }),
    );

    const versions = (versionsRes.data ?? []) as PrintJobVersionRecord[];
    await Promise.all(
      versions.map(async (v) => {
        v.signed_url = await createSignedPrintUrl(supabase, v.storage_path);
      }),
    );

    return NextResponse.json({
      job,
      files,
      versions,
      settings: settingsRes.data ??
        defaultSettingsRes.data ?? {
          account_id: accountId,
          ...DEFAULT_PRINT_SETTINGS,
        },
      events: eventsRes.data ?? [],
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function PATCH(request: Request, { params }: Params) {
  try {
    const { supabase, accountId, userId, role } = await requireRole('agent');
    const limit = checkRateLimit(`print-job:${userId}`, RATE_LIMITS.adminAction);
    if (!limit.success) return rateLimitResponse(limit);

    const { id } = await params;
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
    }

    const { data: existing } = await supabase
      .from('print_jobs')
      .select('*')
      .eq('account_id', accountId)
      .eq('id', id)
      .maybeSingle();

    if (!existing) {
      return NextResponse.json({ error: 'Print job not found' }, { status: 404 });
    }

    // Save per-job print settings without altering other jobs
    if (body.settings && typeof body.settings === 'object') {
      const s = body.settings as Record<string, unknown>;
      await supabase.from('print_settings').upsert(
        {
          account_id: accountId,
          print_job_id: id,
          printer_device_id: s.printer_device_id ?? null,
          printer_name: String(s.printer_name ?? existing.selected_printer_name ?? ''),
          paper_size: String(s.paper_size ?? 'A4'),
          custom_width_mm: s.custom_width_mm ? Number(s.custom_width_mm) : null,
          custom_height_mm: s.custom_height_mm ? Number(s.custom_height_mm) : null,
          paper_type: String(s.paper_type ?? 'plain'),
          orientation: s.orientation === 'landscape' ? 'landscape' : 'portrait',
          color_mode:
            s.color_mode === 'grayscale' || s.color_mode === 'bw'
              ? s.color_mode
              : 'color',
          copies: Math.max(1, Math.min(500, Number(s.copies ?? existing.copies ?? 1))),
          page_range: String(s.page_range ?? 'all'),
          duplex_mode:
            s.duplex_mode === 'long_edge' || s.duplex_mode === 'short_edge'
              ? s.duplex_mode
              : 'single',
          print_quality:
            s.print_quality === 'draft' ||
            s.print_quality === 'normal' ||
            s.print_quality === 'photo'
              ? s.print_quality
              : 'high',
          paper_tray: String(s.paper_tray ?? 'auto'),
          scale_mode:
            s.scale_mode === 'actual' || s.scale_mode === 'custom'
              ? s.scale_mode
              : 'fit',
          scale_percent: Math.max(10, Math.min(400, Number(s.scale_percent ?? 100))),
          margin_top_mm: Number(s.margin_top_mm ?? 5),
          margin_right_mm: Number(s.margin_right_mm ?? 5),
          margin_bottom_mm: Number(s.margin_bottom_mm ?? 5),
          margin_left_mm: Number(s.margin_left_mm ?? 5),
          collate_copies: s.collate_copies !== false,
          updated_by: userId,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'print_job_id' },
      );
    }

    const update: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };

    if (typeof body.copies === 'number') {
      update.copies = Math.max(1, Math.min(500, Math.round(body.copies)));
    }
    if (typeof body.selected_device_id === 'string') {
      update.selected_device_id = body.selected_device_id || null;
    }
    if (typeof body.selected_printer_name === 'string') {
      update.selected_printer_name = body.selected_printer_name.trim();
    }
    if (typeof body.job_type === 'string') {
      update.job_type = body.job_type;
    }
    if (typeof body.status === 'string') {
      update.status = body.status;
    }
    if (typeof body.estimated_amount_inr === 'number' && Number.isFinite(body.estimated_amount_inr)) {
      if (role === 'owner' || role === 'admin') {
        update.estimated_amount_inr = Math.max(0, Number(body.estimated_amount_inr.toFixed(2)));
      }
    }
    if (typeof body.document_layout === 'string' && body.document_layout.trim()) {
      update.document_layout = body.document_layout.trim();
    }
    if (body.action === 'cancel') {
      update.status = 'cancelled';
      update.workflow_stage = 'cancelled';
    } else if (body.action === 'retry') {
      update.status = 'ready_to_print';
      update.workflow_stage = 'approved';
      update.failure_reason = null;
    } else if (body.action === 'recompose_layout') {
      const { data: jobFiles } = await supabase
        .from('print_job_files')
        .select('*')
        .eq('print_job_id', id)
        .eq('file_role', 'original');

      const frontFile = (jobFiles ?? []).find((f) => f.side === 'front');
      const backFile = (jobFiles ?? []).find((f) => f.side === 'back');

      if (!frontFile || !backFile) {
        return NextResponse.json(
          { error: 'Both original Front Side and Back Side files are required to re-arrange layout.' },
          { status: 400 },
        );
      }

      const layoutPreset: PrintDocumentLayoutPreset =
        body.layoutPreset && typeof body.layoutPreset === 'object'
          ? (body.layoutPreset as PrintDocumentLayoutPreset)
          : DEFAULT_DOCUMENT_LAYOUT_PRESETS.find((l) => l.id === body.document_layout) ??
            DEFAULT_DOCUMENT_LAYOUT_PRESETS[0];

      const [frontBuf, backBuf] = await Promise.all([
        downloadPrivatePrintBuffer(supabase, String(frontFile.storage_path)),
        downloadPrivatePrintBuffer(supabase, String(backFile.storage_path)),
      ]);

      const composed = await composeFrontBackDocumentPdf({
        frontBuffer: frontBuf,
        frontMimeType: String(frontFile.mime_type),
        backBuffer: backBuf,
        backMimeType: String(backFile.mime_type),
        layout: layoutPreset,
      });

      const readyPdf = await uploadPrivatePrintFile(supabase, {
        accountId,
        jobId: id,
        subRole: 'print_ready',
        fileName: `${existing.job_code}-${layoutPreset.id}-arranged.pdf`,
        mimeType: 'application/pdf',
        buffer: composed.pdfBuffer,
      });

      const previewJpg = await uploadPrivatePrintFile(supabase, {
        accountId,
        jobId: id,
        subRole: 'versions',
        fileName: `${existing.job_code}-${layoutPreset.id}-preview.jpg`,
        mimeType: 'image/jpeg',
        buffer: composed.previewJpgBuffer,
      });

      // Remove old generated combined files cleanly before inserting updated layout
      await supabase
        .from('print_job_files')
        .delete()
        .eq('print_job_id', id)
        .eq('side', 'combined');

      await supabase.from('print_job_files').insert([
        {
          account_id: accountId,
          print_job_id: id,
          file_role: 'final_print_ready',
          side: 'combined',
          file_name: `${existing.job_code}-${layoutPreset.id}-arranged.pdf`,
          mime_type: 'application/pdf',
          file_size: composed.pdfBuffer.length,
          storage_path: readyPdf.path,
          sha256: readyPdf.sha256,
          page_count: 1,
          detected_kind: 'pdf',
          metadata: { layoutPreset },
        },
        {
          account_id: accountId,
          print_job_id: id,
          file_role: 'working',
          side: 'combined',
          file_name: `${existing.job_code}-${layoutPreset.id}-preview.jpg`,
          mime_type: 'image/jpeg',
          file_size: composed.previewJpgBuffer.length,
          storage_path: previewJpg.path,
          sha256: previewJpg.sha256,
          page_count: 1,
          detected_kind: 'document',
          metadata: { layoutPreset },
        },
      ]);

      update.document_layout = layoutPreset.id;
    }

    const { data: updated, error: updErr } = await supabase
      .from('print_jobs')
      .update(update)
      .eq('id', id)
      .eq('account_id', accountId)
      .select('*')
      .single();

    if (updErr) return NextResponse.json({ error: updErr.message }, { status: 500 });

    if (body.action === 'cancel' || body.action === 'retry' || body.settings) {
      await logPrintJobEvent(supabase, {
        accountId,
        printJobId: id,
        eventType: body.action ? `job_${body.action}` : 'settings_updated',
        actorType: 'admin',
        fromStatus: String(existing.status),
        toStatus: String(updated.status),
        message: body.action
          ? `Operator triggered ${body.action}`
          : 'Print settings updated cleanly.',
      });
    }

    return NextResponse.json(updated);
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function DELETE(_request: Request, { params }: Params) {
  try {
    const { supabase, accountId, userId } = await requireRole('admin');
    const limit = checkRateLimit(`print-job-del:${userId}`, RATE_LIMITS.adminAction);
    if (!limit.success) return rateLimitResponse(limit);

    const { id } = await params;

    const { data: job } = await supabase
      .from('print_jobs')
      .select('id, status')
      .eq('account_id', accountId)
      .eq('id', id)
      .maybeSingle();

    if (!job) return NextResponse.json({ error: 'Print job not found' }, { status: 404 });

    if (job.status === 'printing') {
      return NextResponse.json(
        { error: 'Cancel the active print job before deleting it.' },
        { status: 400 },
      );
    }

    const [filesRes, versionsRes] = await Promise.all([
      supabase.from('print_job_files').select('storage_path').eq('print_job_id', id),
      supabase.from('print_job_versions').select('storage_path').eq('print_job_id', id),
    ]);

    const paths = Array.from(
      new Set(
        [
          ...(filesRes.data ?? []).map((r) => String(r.storage_path)),
          ...(versionsRes.data ?? []).map((r) => String(r.storage_path)),
        ].filter(Boolean),
      ),
    );

    if (paths.length > 0) {
      await supabase.storage.from(PRINT_STORAGE_BUCKET).remove(paths);
    }

    const { error: delErr } = await supabase
      .from('print_jobs')
      .delete()
      .eq('account_id', accountId)
      .eq('id', id);

    if (delErr) return NextResponse.json({ error: delErr.message }, { status: 500 });

    return NextResponse.json({ deleted: true, id });
  } catch (err) {
    return toErrorResponse(err);
  }
}
