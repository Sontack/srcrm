import crypto from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { PrintPortalSettingsRecord } from '@/types';
import { encrypt, decrypt } from '@/lib/whatsapp/encryption';
import { PRINT_STORAGE_BUCKET } from './constants';
import {
  calculatePrintOrderEstimate,
  DEFAULT_PORTAL_PRICING,
  resolveDocumentLayouts,
  resolveServiceCatalog,
} from './portal-pricing';
import { createSignedPrintUrl } from './storage-helper';

export {
  calculatePrintOrderEstimate,
  DEFAULT_PORTAL_PRICING,
  resolveDocumentLayouts,
  resolveServiceCatalog,
};

export function generatePortalSlug(accountId: string): string {
  const short = crypto.createHash('sha256').update(accountId).digest('hex').slice(0, 8);
  return `shop-${short}`;
}

export async function getOrCreatePortalSettings(
  db: SupabaseClient,
  accountId: string,
): Promise<PrintPortalSettingsRecord> {
  const { data: existing } = await db
    .from('print_portal_settings')
    .select('*')
    .eq('account_id', accountId)
    .maybeSingle();

  if (existing) {
    const rec = existing as unknown as PrintPortalSettingsRecord & {
      payment_gateway_secret_encrypted?: string | null;
      payment_webhook_secret_encrypted?: string | null;
    };
    const qrSignedUrl = rec.payment_qr_storage_path
      ? await createSignedPrintUrl(db, rec.payment_qr_storage_path, 600)
      : null;
    return {
      account_id: accountId,
      id: rec.id,
      portal_slug: rec.portal_slug,
      portal_enabled: rec.portal_enabled,
      portal_title: rec.portal_title,
      portal_welcome_text: rec.portal_welcome_text,
      max_file_size_mb: rec.max_file_size_mb,
      allowed_formats: rec.allowed_formats,
      online_payment_enabled: rec.online_payment_enabled,
      cash_payment_enabled: rec.cash_payment_enabled,
      payment_qr_enabled: rec.payment_qr_enabled !== false,
      payment_instructions:
        rec.payment_instructions ||
        'Scan the Payment QR code above with any UPI app and enter your 12-digit UTR / Reference number.',
      payment_qr_storage_path: rec.payment_qr_storage_path ?? null,
      payment_qr_signed_url: qrSignedUrl,
      payment_qr_mime_type: rec.payment_qr_mime_type ?? null,
      upi_id: rec.upi_id ?? '',
      upi_payee_name: rec.upi_payee_name ?? '',
      payment_gateway_provider: rec.payment_gateway_provider ?? 'static_qr',
      payment_gateway_key_id: rec.payment_gateway_key_id ?? '',
      has_gateway_secret: Boolean(rec.payment_gateway_secret_encrypted),
      has_webhook_secret: Boolean(rec.payment_webhook_secret_encrypted),
      auto_print_verified_paid: Boolean(rec.auto_print_verified_paid),
      pricing_rules: { ...DEFAULT_PORTAL_PRICING, ...(rec.pricing_rules ?? {}) },
      service_catalog: resolveServiceCatalog(
        Array.isArray(rec.service_catalog) ? rec.service_catalog : [],
        rec.pricing_rules,
      ),
      document_layout_presets: resolveDocumentLayouts(
        Array.isArray(rec.document_layout_presets) ? rec.document_layout_presets : [],
      ),
      notify_customer_whatsapp: rec.notify_customer_whatsapp !== false,
    };
  }

  const slug = generatePortalSlug(accountId);
  const { data: created, error } = await db
    .from('print_portal_settings')
    .insert({
      account_id: accountId,
      portal_slug: slug,
      pricing_rules: DEFAULT_PORTAL_PRICING,
      service_catalog: resolveServiceCatalog([], DEFAULT_PORTAL_PRICING),
      document_layout_presets: resolveDocumentLayouts([]),
    })
    .select('*')
    .single();

  if (error || !created) {
    throw new Error(error?.message ?? 'Failed to initialize portal settings');
  }

  return {
    ...(created as unknown as PrintPortalSettingsRecord),
    service_catalog: resolveServiceCatalog(
      created.service_catalog,
      created.pricing_rules,
    ),
    document_layout_presets: resolveDocumentLayouts(created.document_layout_presets),
    has_gateway_secret: false,
    has_webhook_secret: false,
    payment_qr_signed_url: null,
  };
}

export async function uploadPaymentQrImage(
  db: SupabaseClient,
  accountId: string,
  fileName: string,
  mimeType: string,
  buffer: Buffer,
): Promise<{ path: string; signedUrl: string | null }> {
  const ext = fileName.split('.').pop()?.toLowerCase() || 'png';
  const path = `account-${accountId}/portal-payment-qr-${Date.now()}.${ext}`;
  const { error } = await db.storage.from(PRINT_STORAGE_BUCKET).upload(path, buffer, {
    contentType: mimeType,
    cacheControl: 'private, max-age=300',
    upsert: true,
  });
  if (error) throw new Error(error.message);
  const signedUrl = await createSignedPrintUrl(db, path, 600);
  return { path, signedUrl };
}

export function verifyRazorpayPaymentSignature(args: {
  orderId: string;
  paymentId: string;
  signature: string;
  keySecretEncrypted: string;
}): boolean {
  try {
    const secret = decrypt(args.keySecretEncrypted);
    const expected = crypto
      .createHmac('sha256', secret)
      .update(`${args.orderId}|${args.paymentId}`)
      .digest('hex');
    const a = Buffer.from(expected);
    const b = Buffer.from(args.signature.trim());
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

export function verifyRazorpayWebhookSignature(args: {
  rawBody: string;
  signatureHeader: string;
  webhookSecretEncrypted: string;
}): boolean {
  try {
    const secret = decrypt(args.webhookSecretEncrypted);
    const expected = crypto
      .createHmac('sha256', secret)
      .update(args.rawBody)
      .digest('hex');
    const a = Buffer.from(expected);
    const b = Buffer.from(args.signatureHeader.trim());
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

/**
 * Safe automatic dispatch after VERIFIED online payment or Admin approval.
 * Enforces unique idempotency key so duplicate webhook/approve calls never double print.
 */
export async function triggerAutoPrintIfEligible(
  db: SupabaseClient,
  args: {
    accountId: string;
    printJobId: string;
    actorUserId?: string | null;
    reason: string;
  },
): Promise<{ queued: boolean; status: string }> {
  const { data: job } = await db
    .from('print_jobs')
    .select('*')
    .eq('account_id', args.accountId)
    .eq('id', args.printJobId)
    .single();

  if (!job) return { queued: false, status: 'missing' };

  const { data: existingQueue } = await db
    .from('print_queue')
    .select('id')
    .eq('print_job_id', args.printJobId)
    .in('status', ['queued', 'dispatched', 'spooling', 'printing'])
    .maybeSingle();

  if (existingQueue) {
    return { queued: false, status: 'already_queued' };
  }

  const { data: files } = await db
    .from('print_job_files')
    .select('*')
    .eq('print_job_id', args.printJobId);
  const printFile =
    (files ?? []).find((f) => f.file_role === 'final_print_ready') ??
    (files ?? []).find((f) => f.file_role === 'original') ??
    files?.[0];

  if (!printFile?.storage_path) return { queued: false, status: 'missing_file' };

  const { data: defaultSettings } = await db
    .from('print_settings')
    .select('*')
    .eq('account_id', args.accountId)
    .is('print_job_id', null)
    .maybeSingle();

  const { data: onlineDevice } = await db
    .from('print_devices')
    .select('*')
    .eq('account_id', args.accountId)
    .eq('is_enabled', true)
    .order('last_heartbeat_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  const targetDeviceId =
    job.selected_device_id ||
    defaultSettings?.printer_device_id ||
    onlineDevice?.id ||
    null;

  const targetPrinterName =
    job.selected_printer_name ||
    defaultSettings?.printer_name ||
    onlineDevice?.default_printer_name ||
    'Default Shop Printer';

  const nowIso = new Date().toISOString();
  const { error: qErr } = await db.from('print_queue').insert({
    account_id: args.accountId,
    print_job_id: args.printJobId,
    print_device_id: targetDeviceId,
    target_printer_name: targetPrinterName,
    status: 'queued',
    idempotency_key: `verified:${args.printJobId}`,
    copies: Math.max(1, Number(job.copies ?? 1)),
    settings_snapshot: job.print_options && Object.keys(job.print_options).length > 0
      ? job.print_options
      : defaultSettings ?? {},
    file_storage_path: String(printFile.storage_path),
    approved_by: args.actorUserId ?? null,
  });

  if (qErr) {
    return { queued: false, status: 'duplicate_blocked' };
  }

  await db
    .from('print_jobs')
    .update({
      status: 'printing',
      workflow_stage: 'print_queue',
      admin_approved_at: nowIso,
      admin_approved_by: args.actorUserId ?? null,
      selected_device_id: targetDeviceId,
      selected_printer_name: targetPrinterName,
      updated_at: nowIso,
    })
    .eq('id', args.printJobId);

  await db.from('print_job_events').insert({
    account_id: args.accountId,
    print_job_id: args.printJobId,
    event_type: 'queued_for_print',
    actor_type: args.actorUserId ? 'admin' : 'system',
    to_status: 'print_queue',
    message: args.reason,
  });

  return { queued: true, status: 'queued' };
}

export function encryptSecretIfProvided(raw?: string | null): string | undefined {
  if (!raw || !raw.trim() || raw.includes('••••')) return undefined;
  return encrypt(raw.trim());
}
