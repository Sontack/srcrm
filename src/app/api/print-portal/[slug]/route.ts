import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import QRCode from 'qrcode';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit';
import {
  DEFAULT_PRINT_SETTINGS,
  generateJobCode,
} from '@/lib/print-studio/constants';
import {
  calculatePrintOrderEstimate,
  DEFAULT_PORTAL_PRICING,
} from '@/lib/print-studio/portal-service';
import {
  createSignedPrintUrl,
  uploadPrivatePrintFile,
} from '@/lib/print-studio/storage-helper';
import { inspectPrintBuffer } from '@/lib/print-studio/image-pdf-processor';
import { logPrintJobEvent } from '@/lib/print-studio/whatsapp-intake';
import { decrypt } from '@/lib/whatsapp/encryption';

type Params = { params: Promise<{ slug: string }> };

function buildUpiUri(upiId: string, name: string, amount: number, note: string): string {
  const params = new URLSearchParams({
    pa: upiId,
    pn: name || 'Sandhya Enterprise',
    am: amount.toFixed(2),
    cu: 'INR',
    tn: note,
  });
  return `upi://pay?${params.toString()}`;
}

/**
 * GET /api/print-portal/[slug]
 * Public metadata endpoint for customers opening the Print Studio QR URL.
 * Also looks up order status when `?token=<customer_status_token>` is passed.
 */
export async function GET(request: Request, { params }: Params) {
  const { slug } = await params;
  const db = supabaseAdmin();
  const url = new URL(request.url);
  const statusToken = url.searchParams.get('token')?.trim();

  const { data: portal } = await db
    .from('print_portal_settings')
    .select(
      'account_id, portal_slug, portal_enabled, portal_title, portal_welcome_text, max_file_size_mb, allowed_formats, online_payment_enabled, cash_payment_enabled, payment_qr_storage_path, upi_id, upi_payee_name, payment_gateway_provider, payment_gateway_key_id, pricing_rules',
    )
    .eq('portal_slug', slug)
    .maybeSingle();

  if (!portal) {
    return NextResponse.json({ error: 'Print Studio portal not found.' }, { status: 404 });
  }

  // If checking an existing order status
  if (statusToken) {
    const { data: job } = await db
      .from('print_jobs')
      .select(
        'id, job_code, customer_name, job_type, status, workflow_stage, payment_mode, payment_status, estimated_amount_inr, paid_amount_inr, copies, quality_status, quality_issues, failure_reason, created_at, updated_at',
      )
      .eq('account_id', portal.account_id)
      .eq('customer_status_token', statusToken)
      .maybeSingle();

    if (!job) {
      return NextResponse.json({ error: 'Order not found for status token.' }, { status: 404 });
    }
    return NextResponse.json({ order: job });
  }

  if (!portal.portal_enabled) {
    return NextResponse.json(
      {
        enabled: false,
        title: portal.portal_title,
        message: 'Customer upload portal is currently paused by the shop administrator.',
      },
      { status: 200 },
    );
  }

  let uploadedPaymentQrUrl: string | null = null;
  if (portal.payment_qr_storage_path) {
    uploadedPaymentQrUrl = await createSignedPrintUrl(
      db,
      String(portal.payment_qr_storage_path),
      900,
    );
  }

  return NextResponse.json({
    enabled: true,
    slug: portal.portal_slug,
    title: portal.portal_title,
    welcomeText: portal.portal_welcome_text,
    maxFileSizeMb: portal.max_file_size_mb,
    allowedFormats: portal.allowed_formats,
    onlinePaymentEnabled: portal.online_payment_enabled,
    cashPaymentEnabled: portal.cash_payment_enabled,
    paymentGatewayProvider: portal.payment_gateway_provider,
    razorpayKeyId:
      portal.payment_gateway_provider === 'razorpay' ? portal.payment_gateway_key_id : null,
    upiId: portal.upi_id || null,
    upiPayeeName: portal.upi_payee_name || portal.portal_title,
    paymentQrUrl: uploadedPaymentQrUrl,
    pricing: { ...DEFAULT_PORTAL_PRICING, ...(portal.pricing_rules ?? {}) },
  });
}

/**
 * POST /api/print-portal/[slug]
 * Handles customer multipart upload + strict validation, or selects payment mode / initiates Razorpay order.
 * NEVER marks online payment as PAID without verified server/gateway confirmation.
 */
export async function POST(request: Request, { params }: Params) {
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'anon';
  const limit = checkRateLimit(`portal-upload:${ip}`, { limit: 25, windowMs: 60_000 });
  if (!limit.success) return rateLimitResponse(limit);

  const { slug } = await params;
  const db = supabaseAdmin();

  const { data: portal } = await db
    .from('print_portal_settings')
    .select('*')
    .eq('portal_slug', slug)
    .maybeSingle();

  if (!portal || !portal.portal_enabled) {
    return NextResponse.json(
      { error: 'This customer Print Portal is unavailable or disabled.' },
      { status: 403 },
    );
  }

  const contentType = request.headers.get('content-type') || '';

  // 1) JSON Action: Select Payment Method / Submit UPI Ref (Verification Pending) / Create Razorpay Order
  if (contentType.includes('application/json')) {
    const body = await request.json().catch(() => null);
    const token = typeof body?.statusToken === 'string' ? body.statusToken.trim() : '';
    const action = String(body?.action ?? '');

    if (!token) {
      return NextResponse.json({ error: 'Order token is required' }, { status: 400 });
    }

    const { data: job } = await db
      .from('print_jobs')
      .select('*')
      .eq('account_id', portal.account_id)
      .eq('customer_status_token', token)
      .maybeSingle();

    if (!job) {
      return NextResponse.json({ error: 'Print order not found.' }, { status: 404 });
    }

    if (action === 'select_cash') {
      if (!portal.cash_payment_enabled) {
        return NextResponse.json({ error: 'Cash at Shop payment is disabled.' }, { status: 400 });
      }
      await db
        .from('print_jobs')
        .update({
          payment_mode: 'cash',
          payment_status: 'cash_pending',
          workflow_stage: 'approval_pending',
          status: 'waiting_admin_approval',
          updated_at: new Date().toISOString(),
        })
        .eq('id', job.id);

      await db.from('print_payment_events').insert({
        account_id: portal.account_id,
        print_job_id: job.id,
        event_type: 'cash_selected_pending_approval',
        payment_mode: 'cash',
        provider: 'cash',
        amount_inr: job.estimated_amount_inr,
        notes: 'Customer selected Cash at Shop — awaiting admin cash collection & approval.',
      });

      return NextResponse.json({
        ok: true,
        workflowStage: 'approval_pending',
        paymentStatus: 'cash_pending',
        message: 'Order submitted for Cash at Shop! Pay at the counter so the operator can approve printing.',
      });
    }

    if (action === 'submit_upi_reference') {
      if (!portal.online_payment_enabled) {
        return NextResponse.json({ error: 'Online payment is disabled.' }, { status: 400 });
      }
      const ref = String(body?.utrReference ?? '').trim();
      if (ref.length < 4) {
        return NextResponse.json(
          { error: 'Enter the UPI / Transaction Reference number from your payment app.' },
          { status: 400 },
        );
      }

      // IMPORTANT: NEVER mark PAID on customer self-report. Set PAYMENT VERIFICATION PENDING.
      await db
        .from('print_jobs')
        .update({
          payment_mode: 'online',
          payment_status: 'verification_pending',
          payment_reference: ref.slice(0, 120),
          workflow_stage: 'payment_pending',
          status: 'waiting_admin_approval',
          updated_at: new Date().toISOString(),
        })
        .eq('id', job.id);

      await db.from('print_payment_events').insert({
        account_id: portal.account_id,
        print_job_id: job.id,
        event_type: 'static_qr_utr_submitted',
        payment_mode: 'online',
        provider: 'static_qr',
        amount_inr: job.estimated_amount_inr,
        provider_payment_id: ref.slice(0, 120),
        signature_verified: false,
        notes: 'Customer submitted UPI reference on static QR; held in PAYMENT VERIFICATION PENDING until admin verifies.',
      });

      return NextResponse.json({
        ok: true,
        workflowStage: 'payment_pending',
        paymentStatus: 'verification_pending',
        message:
          'Payment reference recorded (Verification Pending). Printing begins only after the shop verifies receipt.',
      });
    }

    if (action === 'create_razorpay_order') {
      if (
        !portal.online_payment_enabled ||
        portal.payment_gateway_provider !== 'razorpay' ||
        !portal.payment_gateway_key_id ||
        !portal.payment_gateway_secret_encrypted
      ) {
        return NextResponse.json(
          { error: 'Verified Razorpay payment gateway is not configured by the shop.' },
          { status: 400 },
        );
      }

      const keyId = String(portal.payment_gateway_key_id);
      const keySecret = decrypt(String(portal.payment_gateway_secret_encrypted));
      const amountPaise = Math.max(100, Math.round(Number(job.estimated_amount_inr || 10) * 100));

      const authHeader = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
      const rzpRes = await fetch('https://api.razorpay.com/v1/orders', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Basic ${authHeader}`,
        },
        body: JSON.stringify({
          amount: amountPaise,
          currency: 'INR',
          receipt: job.job_code,
          notes: {
            print_job_id: job.id,
            account_id: portal.account_id,
          },
        }),
      });
      const orderJson = await rzpRes.json().catch(() => ({}));
      if (!rzpRes.ok || !orderJson?.id) {
        return NextResponse.json(
          { error: orderJson?.error?.description ?? 'Failed to initialize Razorpay payment order.' },
          { status: 502 },
        );
      }

      await db
        .from('print_jobs')
        .update({
          payment_mode: 'online',
          payment_status: 'verification_pending',
          workflow_stage: 'payment_pending',
          payment_reference: String(orderJson.id),
          updated_at: new Date().toISOString(),
        })
        .eq('id', job.id);

      return NextResponse.json({
        orderId: orderJson.id,
        amountPaise,
        currency: 'INR',
        keyId,
      });
    }

    return NextResponse.json({ error: 'Unknown portal action' }, { status: 400 });
  }

  // 2) Multipart Customer File Upload
  const form = await request.formData();
  const file = form.get('file');
  if (!(file instanceof File)) {
    return NextResponse.json({ error: 'Please select a document or photo file to upload.' }, { status: 400 });
  }

  const maxBytes = Number(portal.max_file_size_mb || 20) * 1024 * 1024;
  if (file.size === 0 || file.size > maxBytes) {
    return NextResponse.json(
      { error: `File size must be greater than 0 bytes and at most ${portal.max_file_size_mb} MB.` },
      { status: 400 },
    );
  }

  const mimeType = (file.type || '').split(';')[0].trim().toLowerCase();
  const allowedList: string[] = Array.isArray(portal.allowed_formats)
    ? portal.allowed_formats
    : ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];
  if (!allowedList.includes(mimeType)) {
    return NextResponse.json(
      { error: `Unsupported file type (${mimeType || file.name}). Please upload PDF, JPG, PNG, or WebP.` },
      { status: 400 },
    );
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  const inspection = await inspectPrintBuffer(buffer, mimeType, file.name);
  if (inspection.detectedKind === 'unsupported' || inspection.pageCount === 0) {
    return NextResponse.json(
      { error: inspection.qualityIssues[0] ?? 'Corrupted or unreadable file rejected.' },
      { status: 400 },
    );
  }

  const customerName = String(form.get('customerName') ?? 'Portal Customer').trim().slice(0, 100);
  const customerPhone = String(form.get('customerPhone') ?? '').trim().slice(0, 30);
  if (!customerName || !customerPhone) {
    return NextResponse.json(
      { error: 'Please enter your name and mobile number.' },
      { status: 400 },
    );
  }

  const rawService = String(form.get('serviceType') ?? 'document');
  const serviceType: 'document' | 'passport_photo' | 'photo' =
    rawService === 'passport_photo'
      ? 'passport_photo'
      : rawService === 'photo'
        ? 'photo'
        : 'document';
  const paperSize = String(form.get('paperSize') ?? (serviceType === 'passport_photo' ? '4x6' : 'A4'));
  const colorModeRaw = String(form.get('colorMode') ?? 'color');
  const colorMode: 'color' | 'grayscale' | 'bw' =
    colorModeRaw === 'bw' ? 'bw' : colorModeRaw === 'grayscale' ? 'grayscale' : 'color';
  const copies = Math.max(1, Math.min(200, Number(form.get('copies') ?? 1)));

  const estimatedAmount = calculatePrintOrderEstimate({
    serviceType,
    pageCount: inspection.pageCount,
    copies,
    colorMode,
    paperSize,
    pricing: portal.pricing_rules ?? {},
  });

  const { data: acctSettings } = await db
    .from('print_settings')
    .select('retention_days')
    .eq('account_id', portal.account_id)
    .is('print_job_id', null)
    .maybeSingle();
  const retentionDays = Number(
    acctSettings?.retention_days ?? DEFAULT_PRINT_SETTINGS.retention_days,
  );
  const retentionExpiresAt = new Date(Date.now() + retentionDays * 86400_000).toISOString();

  const statusToken = crypto.randomBytes(18).toString('hex');
  const jobCode = generateJobCode();

  const { data: createdJob, error: jobErr } = await db
    .from('print_jobs')
    .insert({
      account_id: portal.account_id,
      job_code: jobCode,
      customer_name: customerName,
      customer_phone: customerPhone,
      original_message_text: `Customer QR Portal Upload: ${file.name} (${serviceType})`,
      job_type: serviceType,
      status:
        inspection.qualityStatus === 'poor_rejected'
          ? 'needs_manual_review'
          : 'waiting_admin_approval',
      order_source: 'portal',
      workflow_stage:
        inspection.qualityStatus === 'poor_rejected' ? 'processing' : 'preview_ready',
      payment_mode: 'none',
      payment_status: 'unpaid',
      estimated_amount_inr: estimatedAmount,
      copies,
      customer_confirmed_at: new Date().toISOString(),
      customer_status_token: statusToken,
      quality_status: inspection.qualityStatus,
      quality_issues: inspection.qualityIssues,
      print_options: {
        serviceType,
        paper_size: paperSize,
        color_mode: colorMode,
        copies,
      },
      idempotency_key: `portal:${portal.account_id}:${statusToken}`,
      retention_expires_at: retentionExpiresAt,
    })
    .select('*')
    .single();

  if (jobErr || !createdJob) {
    return NextResponse.json(
      { error: jobErr?.message ?? 'Failed to register print order' },
      { status: 500 },
    );
  }

  const { path: storagePath, sha256 } = await uploadPrivatePrintFile(db, {
    accountId: String(portal.account_id),
    jobId: String(createdJob.id),
    subRole: 'originals',
    fileName: file.name,
    mimeType,
    buffer,
  });

  await db.from('print_job_files').insert({
    account_id: portal.account_id,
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
  });

  await logPrintJobEvent(db, {
    accountId: String(portal.account_id),
    printJobId: String(createdJob.id),
    eventType: 'portal_upload_received',
    actorType: 'customer',
    actorName: customerName,
    toStatus: String(createdJob.workflow_stage),
    message: `Customer uploaded ${file.name} (${inspection.pageCount}p, est ₹${estimatedAmount}).`,
  });

  // Generate dynamic UPI QR if merchant configured UPI ID and uploaded QR wasn't provided
  let dynamicUpiQrDataUrl: string | null = null;
  let upiPayLink: string | null = null;
  if (portal.online_payment_enabled && portal.upi_id) {
    upiPayLink = buildUpiUri(
      String(portal.upi_id),
      String(portal.upi_payee_name || portal.portal_title),
      estimatedAmount,
      `Print Order ${jobCode}`,
    );
    dynamicUpiQrDataUrl = await QRCode.toDataURL(upiPayLink, { width: 320, margin: 1 });
  }

  const signedPreviewUrl = await createSignedPrintUrl(db, storagePath, 600);

  return NextResponse.json(
    {
      order: {
        id: createdJob.id,
        jobCode,
        statusToken,
        estimatedAmountInr: estimatedAmount,
        pageCount: inspection.pageCount,
        copies,
        paperSize,
        colorMode,
        qualityStatus: inspection.qualityStatus,
        qualityIssues: inspection.qualityIssues,
        previewUrl: signedPreviewUrl,
        dynamicUpiQrDataUrl,
        upiPayLink,
      },
    },
    { status: 201 },
  );
}
