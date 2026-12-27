import { NextResponse } from 'next/server';
import QRCode from 'qrcode';
import { getCurrentAccount, requireRole, toErrorResponse } from '@/lib/auth/account';
import { DEFAULT_PASSPORT_PRESETS } from '@/lib/print-studio/constants';
import {
  encryptSecretIfProvided,
  getOrCreatePortalSettings,
  uploadPaymentQrImage,
} from '@/lib/print-studio/portal-service';

export async function GET(request: Request) {
  try {
    const { supabase, accountId } = await getCurrentAccount();
    const [portal, psRes] = await Promise.all([
      getOrCreatePortalSettings(supabase, accountId),
      supabase
        .from('print_settings')
        .select('passport_presets')
        .eq('account_id', accountId)
        .is('print_job_id', null)
        .maybeSingle(),
    ]);
    const passportPresets =
      Array.isArray(psRes.data?.passport_presets) && psRes.data.passport_presets.length > 0
        ? psRes.data.passport_presets
        : DEFAULT_PASSPORT_PRESETS;

    const origin =
      request.headers.get('origin') ||
      (request.headers.get('host')
        ? `${request.headers.get('x-forwarded-proto') || 'https'}://${request.headers.get('host')}`
        : process.env.NEXT_PUBLIC_APP_URL || 'https://srcrm-ten.vercel.app');

    const portalUrl = `${origin.replace(/\/+$/, '')}/print-portal/${portal.portal_slug}`;

    const [qrSvg, qrPngDataUrl, qrHighResPngDataUrl] = await Promise.all([
      QRCode.toString(portalUrl, { type: 'svg', width: 360, margin: 2, errorCorrectionLevel: 'M' }),
      QRCode.toDataURL(portalUrl, { width: 640, margin: 2, errorCorrectionLevel: 'M' }),
      QRCode.toDataURL(portalUrl, { width: 1200, margin: 3, errorCorrectionLevel: 'H' }),
    ]);

    return NextResponse.json({
      portal,
      passportPresets,
      portalUrl,
      qrSvg,
      qrPngDataUrl,
      qrHighResPngDataUrl,
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function PATCH(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('admin');
    const portal = await getOrCreatePortalSettings(supabase, accountId);

    const contentType = request.headers.get('content-type') || '';

    // Handle Payment QR upload via multipart/form-data
    if (contentType.includes('multipart/form-data')) {
      const form = await request.formData();
      const file = form.get('file');
      if (!(file instanceof File)) {
        return NextResponse.json({ error: 'Please select a Payment QR image (PNG/JPG/WebP).' }, { status: 400 });
      }
      if (!file.type.startsWith('image/')) {
        return NextResponse.json({ error: 'Payment QR must be an image file.' }, { status: 400 });
      }
      if (file.size > 5 * 1024 * 1024) {
        return NextResponse.json({ error: 'Payment QR image must be under 5 MB.' }, { status: 400 });
      }
      const buf = Buffer.from(await file.arrayBuffer());
      const uploaded = await uploadPaymentQrImage(supabase, accountId, file.name, file.type, buf);

      await supabase
        .from('print_portal_settings')
        .update({
          payment_qr_storage_path: uploaded.path,
          payment_qr_mime_type: file.type,
          updated_by: userId,
          updated_at: new Date().toISOString(),
        })
        .eq('account_id', accountId);

      return NextResponse.json({
        ok: true,
        payment_qr_storage_path: uploaded.path,
        payment_qr_signed_url: uploaded.signedUrl,
      });
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Invalid settings body' }, { status: 400 });
    }

    const patch: Record<string, unknown> = {
      updated_by: userId,
      updated_at: new Date().toISOString(),
    };

    if (typeof body.portal_enabled === 'boolean') patch.portal_enabled = body.portal_enabled;
    if (typeof body.portal_title === 'string' && body.portal_title.trim()) {
      patch.portal_title = body.portal_title.trim().slice(0, 120);
    }
    if (typeof body.portal_welcome_text === 'string') {
      patch.portal_welcome_text = body.portal_welcome_text.trim().slice(0, 500);
    }
    if (typeof body.max_file_size_mb === 'number') {
      patch.max_file_size_mb = Math.max(1, Math.min(50, Math.round(body.max_file_size_mb)));
    }
    if (Array.isArray(body.allowed_formats) && body.allowed_formats.length > 0) {
      patch.allowed_formats = body.allowed_formats;
    }
    if (typeof body.online_payment_enabled === 'boolean') {
      patch.online_payment_enabled = body.online_payment_enabled;
    }
    if (typeof body.cash_payment_enabled === 'boolean') {
      patch.cash_payment_enabled = body.cash_payment_enabled;
    }
    if (typeof body.payment_qr_enabled === 'boolean') {
      patch.payment_qr_enabled = body.payment_qr_enabled;
    }
    if (typeof body.payment_instructions === 'string') {
      patch.payment_instructions = body.payment_instructions.trim().slice(0, 600);
    }
    if (typeof body.upi_id === 'string') patch.upi_id = body.upi_id.trim();
    if (typeof body.upi_payee_name === 'string') patch.upi_payee_name = body.upi_payee_name.trim();
    if (['none', 'static_qr', 'razorpay'].includes(String(body.payment_gateway_provider))) {
      patch.payment_gateway_provider = body.payment_gateway_provider;
    }
    if (typeof body.payment_gateway_key_id === 'string') {
      patch.payment_gateway_key_id = body.payment_gateway_key_id.trim();
    }
    if (typeof body.auto_print_verified_paid === 'boolean') {
      patch.auto_print_verified_paid = body.auto_print_verified_paid;
    }
    if (typeof body.notify_customer_whatsapp === 'boolean') {
      patch.notify_customer_whatsapp = body.notify_customer_whatsapp;
    }
    if (body.pricing_rules && typeof body.pricing_rules === 'object') {
      patch.pricing_rules = body.pricing_rules;
    }
    if (Array.isArray(body.service_catalog)) {
      patch.service_catalog = body.service_catalog;
    }
    if (Array.isArray(body.document_layout_presets)) {
      patch.document_layout_presets = body.document_layout_presets;
    }
    if (Array.isArray(body.passport_packages)) {
      patch.passport_packages = body.passport_packages;
    }
    if (typeof body.default_passport_preset_id === 'string' && body.default_passport_preset_id.trim()) {
      patch.default_passport_preset_id = body.default_passport_preset_id.trim();
    }
    if (body.service_printer_config && typeof body.service_printer_config === 'object') {
      patch.service_printer_config = body.service_printer_config;
    }
    if (body.a4_sheet_settings && typeof body.a4_sheet_settings === 'object') {
      patch.a4_sheet_settings = body.a4_sheet_settings;
    }
    if (body.sheet_4x6_settings && typeof body.sheet_4x6_settings === 'object') {
      patch.sheet_4x6_settings = body.sheet_4x6_settings;
    }
    if (body.batch_printing_rules && typeof body.batch_printing_rules === 'object') {
      patch.batch_printing_rules = body.batch_printing_rules;
    }
    if (body.approval_notification_settings && typeof body.approval_notification_settings === 'object') {
      patch.approval_notification_settings = body.approval_notification_settings;
    }

    const encSecret = encryptSecretIfProvided(body.payment_gateway_secret);
    if (encSecret) patch.payment_gateway_secret_encrypted = encSecret;

    const encWebhook = encryptSecretIfProvided(body.payment_webhook_secret);
    if (encWebhook) patch.payment_webhook_secret_encrypted = encWebhook;

    if (body.remove_payment_qr === true) {
      patch.payment_qr_storage_path = null;
      patch.payment_qr_mime_type = null;
    }

    const { error } = await supabase
      .from('print_portal_settings')
      .update(patch)
      .eq('id', portal.id);

    if (error) return NextResponse.json({ error: error.message }, { status: 500 });

    const updated = await getOrCreatePortalSettings(supabase, accountId);
    return NextResponse.json({ portal: updated });
  } catch (err) {
    return toErrorResponse(err);
  }
}
