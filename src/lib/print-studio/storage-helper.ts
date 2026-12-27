import crypto from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  PRINT_SIGNED_URL_TTL_SECONDS,
  PRINT_STORAGE_BUCKET,
} from './constants';

export function sha256Buffer(buf: Buffer): string {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

export function buildPrivatePrintPath(
  accountId: string,
  jobId: string,
  subRole: 'originals' | 'versions' | 'print_ready' | 'passports',
  fileName: string,
): string {
  const cleanName = fileName
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .slice(0, 64) || `file-${Date.now()}`;
  return `account-${accountId}/jobs/${jobId}/${subRole}/${Date.now()}-${cleanName}`;
}

export async function uploadPrivatePrintFile(
  db: SupabaseClient,
  args: {
    accountId: string;
    jobId: string;
    subRole: 'originals' | 'versions' | 'print_ready' | 'passports';
    fileName: string;
    mimeType: string;
    buffer: Buffer;
  },
): Promise<{ path: string; sha256: string }> {
  const storagePath = buildPrivatePrintPath(
    args.accountId,
    args.jobId,
    args.subRole,
    args.fileName,
  );
  const sha = sha256Buffer(args.buffer);

  const { error } = await db.storage
    .from(PRINT_STORAGE_BUCKET)
    .upload(storagePath, args.buffer, {
      contentType: args.mimeType,
      cacheControl: 'private, max-age=300',
      upsert: false,
    });

  if (error) {
    throw new Error(`Failed to store private print file: ${error.message}`);
  }

  return { path: storagePath, sha256: sha };
}

export async function createSignedPrintUrl(
  db: SupabaseClient,
  storagePath: string,
  ttlSeconds = PRINT_SIGNED_URL_TTL_SECONDS,
): Promise<string | null> {
  if (!storagePath) return null;
  const { data, error } = await db.storage
    .from(PRINT_STORAGE_BUCKET)
    .createSignedUrl(storagePath, ttlSeconds);
  if (error || !data?.signedUrl) return null;
  return data.signedUrl;
}

export async function downloadPrivatePrintBuffer(
  db: SupabaseClient,
  storagePath: string,
): Promise<Buffer> {
  const { data, error } = await db.storage
    .from(PRINT_STORAGE_BUCKET)
    .download(storagePath);
  if (error || !data) {
    throw new Error(error?.message ?? `Could not download print file at ${storagePath}`);
  }
  const ab = await data.arrayBuffer();
  return Buffer.from(ab);
}

/**
 * Deletes expired print job files & marks/cleans records beyond each job's
 * configured retention period (`retention_expires_at < now()`), while leaving
 * `print_history` audit summary rows intact.
 */
export async function runPrintRetentionCleanup(
  db: SupabaseClient,
  accountId?: string | null,
): Promise<{ deletedFiles: number; purgedJobs: number }> {
  const nowIso = new Date().toISOString();
  let query = db
    .from('print_jobs')
    .select('id, account_id')
    .lt('retention_expires_at', nowIso)
    .in('status', ['printed', 'cancelled', 'failed'])
    .limit(100);

  if (accountId) {
    query = query.eq('account_id', accountId);
  }

  const { data: expiredJobs, error } = await query;
  if (error || !expiredJobs || expiredJobs.length === 0) {
    return { deletedFiles: 0, purgedJobs: 0 };
  }

  let deletedFiles = 0;
  let purgedJobs = 0;

  for (const job of expiredJobs) {
    const jobId = job.id as string;
    const [filesRes, versionsRes] = await Promise.all([
      db.from('print_job_files').select('storage_path').eq('print_job_id', jobId),
      db.from('print_job_versions').select('storage_path').eq('print_job_id', jobId),
    ]);

    const paths = Array.from(
      new Set([
        ...(filesRes.data ?? []).map((r) => String(r.storage_path)),
        ...(versionsRes.data ?? []).map((r) => String(r.storage_path)),
      ].filter(Boolean)),
    );

    if (paths.length > 0) {
      const { error: rmErr } = await db.storage
        .from(PRINT_STORAGE_BUCKET)
        .remove(paths);
      if (!rmErr) deletedFiles += paths.length;
    }

    // Delete file & version rows so private scans are purged, while print_history remains.
    await Promise.all([
      db.from('print_job_files').delete().eq('print_job_id', jobId),
      db.from('print_job_versions').delete().eq('print_job_id', jobId),
      db
        .from('print_jobs')
        .update({
          retention_expires_at: null,
          updated_at: nowIso,
        })
        .eq('id', jobId),
    ]);

    purgedJobs++;
  }

  return { deletedFiles, purgedJobs };
}
