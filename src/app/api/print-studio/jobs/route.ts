import { NextResponse } from 'next/server';
import { getCurrentAccount, requireRole, toErrorResponse } from '@/lib/auth/account';
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit';
import {
  DEFAULT_PRINT_SETTINGS,
  generateJobCode,
} from '@/lib/print-studio/constants';
import { WINDOWS_PRINT_AGENT_VERSION } from '@/lib/print-studio/windows-agent-bundle';
import { inspectPrintBuffer } from '@/lib/print-studio/image-pdf-processor';
import {
  createSignedPrintUrl,
  runPrintRetentionCleanup,
  uploadPrivatePrintFile,
} from '@/lib/print-studio/storage-helper';
import { logPrintJobEvent } from '@/lib/print-studio/whatsapp-intake';
import type { PrintJobFileRecord, PrintJobRecord } from '@/types';

/**
 * GET /api/print-studio/jobs
 * Lists print jobs with short-lived signed URLs (never public), devices, and settings.
 */
export async function GET(request: Request) {
  try {
    const { supabase, accountId } = await getCurrentAccount();
    const url = new URL(request.url);
    const statusFilter = url.searchParams.get('status') ?? 'all';
    const limit = Math.min(100, Math.max(10, Number(url.searchParams.get('limit') ?? '50')));

    // Lazy retention cleanup (non-blocking)
    void runPrintRetentionCleanup(supabase, accountId).catch(() => undefined);

    let jobsQuery = supabase
      .from('print_jobs')
      .select('*')
      .eq('account_id', accountId)
      .order('created_at', { ascending: false })
      .limit(limit);

    if (statusFilter === 'new') {
      jobsQuery = jobsQuery.in('status', ['received', 'waiting_customer_confirmation', 'confirmed', 'downloading']);
    } else if (statusFilter === 'processing') {
      jobsQuery = jobsQuery.in('status', ['processing', 'printing']);
    } else if (statusFilter === 'ready') {
      jobsQuery = jobsQuery.in('status', ['ready_to_print', 'waiting_admin_approval']);
    } else if (statusFilter === 'review') {
      jobsQuery = jobsQuery.eq('status', 'needs_manual_review');
    } else if (statusFilter === 'printed') {
      jobsQuery = jobsQuery.eq('status', 'printed');
    } else if (statusFilter === 'failed') {
      jobsQuery = jobsQuery.in('status', ['failed', 'cancelled']);
    }

    const [jobsRes, devicesRes, settingsRes] = await Promise.all([
      jobsQuery,
      supabase
        .from('print_devices')
        .select('id, account_id, device_name, hostname, os_platform, agent_version, device_token_hint, printers, default_printer_name, status, last_heartbeat_at, last_error, is_enabled, created_at, updated_at')
        .eq('account_id', accountId)
        .order('created_at', { ascending: false }),
      supabase
        .from('print_settings')
        .select('*')
        .eq('account_id', accountId)
        .is('print_job_id', null)
        .maybeSingle(),
    ]);

    const jobs = (jobsRes.data ?? []) as PrintJobRecord[];
    const jobIds = jobs.map((j) => j.id);

    const filesByJob = new Map<string, PrintJobFileRecord[]>();
    if (jobIds.length > 0) {
      const { data: filesData } = await supabase
        .from('print_job_files')
        .select('*')
        .in('print_job_id', jobIds)
        .order('created_at', { ascending: true });

      const rows = (filesData ?? []) as PrintJobFileRecord[];
      await Promise.all(
        rows.map(async (f) => {
          f.signed_url = await createSignedPrintUrl(supabase, f.storage_path);
          const list = filesByJob.get(f.print_job_id) ?? [];
          list.push(f);
          filesByJob.set(f.print_job_id, list);
        }),
      );
    }

    for (const j of jobs) {
      j.files = filesByJob.get(j.id) ?? [];
    }

    const now = Date.now();
    const normalizedDevices = (devicesRes.data ?? []).map((d) => {
      const hb = d.last_heartbeat_at ? new Date(String(d.last_heartbeat_at)).getTime() : 0;
      return {
        ...d,
        status: hb > 0 && now - hb <= 120_000 && d.status === 'online' ? 'online' : 'offline',
      };
    });

    return NextResponse.json({
      jobs,
      devices: normalizedDevices,
      latestAgentVersion: WINDOWS_PRINT_AGENT_VERSION,
      defaultSettings: settingsRes.data ?? {
        account_id: accountId,
        ...DEFAULT_PRINT_SETTINGS,
      },
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}

/**
 * POST /api/print-studio/jobs  (agent+)
 * Manual upload of PDF / JPG / PNG / WebP directly into Print Studio.
 */
export async function POST(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('agent');
    const limit = checkRateLimit(`print-upload:${userId}`, RATE_LIMITS.adminAction);
    if (!limit.success) return rateLimitResponse(limit);

    const formData = await request.formData();
    const file = formData.get('file');
    if (!(file instanceof File)) {
      return NextResponse.json({ error: 'Please select a PDF or image file.' }, { status: 400 });
    }

    if (file.size > 25 * 1024 * 1024) {
      return NextResponse.json({ error: 'File exceeds 25 MB Print Studio cap.' }, { status: 400 });
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const mimeType = file.type || 'application/octet-stream';
    const inspection = await inspectPrintBuffer(buffer, mimeType, file.name);

    const customerName = String(formData.get('customerName') ?? 'Walk-in Customer').trim();
    const customerPhone = String(formData.get('customerPhone') ?? '').trim();
    const requestedType = String(formData.get('jobType') ?? '').trim();
    const jobType =
      requestedType === 'passport_photo'
        ? 'passport_photo'
        : inspection.detectedKind === 'photo'
          ? 'photo'
          : inspection.detectedKind === 'unsupported'
            ? 'unsupported'
            : 'document';

    const { data: acctSettings } = await supabase
      .from('print_settings')
      .select('retention_days')
      .eq('account_id', accountId)
      .is('print_job_id', null)
      .maybeSingle();
    const retentionDays = Number(acctSettings?.retention_days ?? DEFAULT_PRINT_SETTINGS.retention_days);
    const retentionExpiresAt = new Date(Date.now() + retentionDays * 86400_000).toISOString();

    const { data: createdJob, error: jobErr } = await supabase
      .from('print_jobs')
      .insert({
        account_id: accountId,
        job_code: generateJobCode(),
        customer_name: customerName,
        customer_phone: customerPhone,
        original_message_text: `Uploaded directly: ${file.name}`,
        job_type: jobType,
        status:
          inspection.qualityStatus === 'poor_rejected' || inspection.qualityStatus === 'needs_review'
            ? 'needs_manual_review'
            : 'ready_to_print',
        customer_confirmed_at: new Date().toISOString(),
        quality_status: inspection.qualityStatus,
        quality_issues: inspection.qualityIssues,
        idempotency_key: `manual:${accountId}:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`,
        retention_expires_at: retentionExpiresAt,
        created_by: userId,
      })
      .select('*')
      .single();

    if (jobErr || !createdJob) {
      return NextResponse.json({ error: jobErr?.message ?? 'Failed to create print job' }, { status: 500 });
    }

    const { path: storagePath, sha256 } = await uploadPrivatePrintFile(supabase, {
      accountId,
      jobId: createdJob.id as string,
      subRole: 'originals',
      fileName: file.name,
      mimeType,
      buffer,
    });

    const { data: fileRow } = await supabase
      .from('print_job_files')
      .insert({
        account_id: accountId,
        print_job_id: createdJob.id,
        file_role: 'original',
        file_name: file.name,
        mime_type: mimeType,
        file_size: buffer.length,
        storage_path: storagePath,
        sha256,
        page_count: inspection.pageCount,
        image_width: inspection.width,
        image_height: inspection.height,
        detected_kind: inspection.detectedKind,
        metadata: {
          estimatedDpi: inspection.estimatedDpi,
          qualityIssues: inspection.qualityIssues,
        },
      })
      .select('*')
      .single();

    if (fileRow) {
      (fileRow as PrintJobFileRecord).signed_url = await createSignedPrintUrl(
        supabase,
        storagePath,
      );
    }

    await logPrintJobEvent(supabase, {
      accountId,
      printJobId: createdJob.id as string,
      eventType: 'manual_upload_created',
      actorType: 'admin',
      toStatus: String(createdJob.status),
      message: `Uploaded ${file.name} (${inspection.pageCount} page(s), ${inspection.qualityStatus}).`,
    });

    return NextResponse.json(
      {
        ...createdJob,
        files: fileRow ? [fileRow] : [],
      },
      { status: 201 },
    );
  } catch (err) {
    return toErrorResponse(err);
  }
}
