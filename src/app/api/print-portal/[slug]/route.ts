import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import QRCode from 'qrcode';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit';
import {
  DEFAULT_PASSPORT_PRESETS,
  DEFAULT_PRINT_SETTINGS,
  generateJobCode,
} from '@/lib/print-studio/constants';
import {
  calculateCatalogOrderPrice,
  DEFAULT_PORTAL_PRICING,
  notifyAdminsPrintApprovalReady,
  resolveApprovalNotificationSettings,
  resolveDocumentLayouts,
  resolvePassportPackages,
  resolvePrinterForPrintJob,
  resolveServiceCatalog,
} from '@/lib/print-studio/portal-service';
import {
  createSignedPrintUrl,
  uploadPrivatePrintFile,
} from '@/lib/print-studio/storage-helper';
import {
  autoPreparePassportPhoto,
  composeFrontBackDocumentPdf,
  inspectPrintBuffer,
} from '@/lib/print-studio/image-pdf-processor';
import { logPrintJobEvent } from '@/lib/print-studio/whatsapp-intake';
import { decrypt } from '@/lib/whatsapp/encryption';
import type {
  PrintDocumentLayoutPreset,
  PrintPassportPackage,
  PrintPassportPreset,
} from '@/types';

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
      'account_id, portal_slug, portal_enabled, portal_title, portal_welcome_text, max_file_size_mb, allowed_formats, online_payment_enabled, cash_payment_enabled, payment_qr_enabled, payment_instructions, payment_qr_storage_path, upi_id, upi_payee_name, payment_gateway_provider, payment_gateway_key_id, pricing_rules, service_catalog, document_layout_presets, passport_packages, default_passport_preset_id',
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
        'id, job_code, customer_name, job_type, service_id, service_name, package_id, package_name, passport_preset_id, document_layout, front_back_required, pricing_snapshot, status, workflow_stage, payment_mode, payment_status, estimated_amount_inr, paid_amount_inr, copies, quality_status, quality_issues, failure_reason, created_at, updated_at',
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
  if (portal.payment_qr_enabled !== false && portal.payment_qr_storage_path) {
    uploadedPaymentQrUrl = await createSignedPrintUrl(
      db,
      String(portal.payment_qr_storage_path),
      900,
    );
  }

  const catalog = resolveServiceCatalog(
    Array.isArray(portal.service_catalog) ? portal.service_catalog : [],
    portal.pricing_rules ?? {},
  ).filter((s) => s.enabled);
  const layouts = resolveDocumentLayouts(
    Array.isArray(portal.document_layout_presets) ? portal.document_layout_presets : [],
  );
  const passportPackages = resolvePassportPackages(
    Array.isArray(portal.passport_packages) ? portal.passport_packages : [],
  ).filter((p) => p.enabled);

  const { data: acctPrintSettings } = await db
    .from('print_settings')
    .select('passport_presets')
    .eq('account_id', portal.account_id)
    .is('print_job_id', null)
    .maybeSingle();
  const passportPresets: PrintPassportPreset[] =
    Array.isArray(acctPrintSettings?.passport_presets) &&
    acctPrintSettings.passport_presets.length > 0
      ? acctPrintSettings.passport_presets
      : DEFAULT_PASSPORT_PRESETS;

  // Note: NEVER return shop printer names, printer devices, or tray settings to public customers
  return NextResponse.json({
    enabled: true,
    slug: portal.portal_slug,
    title: portal.portal_title,
    welcomeText: portal.portal_welcome_text,
    maxFileSizeMb: portal.max_file_size_mb,
    allowedFormats: portal.allowed_formats,
    onlinePaymentEnabled: portal.online_payment_enabled,
    cashPaymentEnabled: portal.cash_payment_enabled,
    paymentQrEnabled: portal.payment_qr_enabled !== false,
    paymentInstructions:
      portal.payment_instructions ||
      'Scan the Payment QR code above with any UPI app and enter your 12-digit UTR / Reference number.',
    paymentGatewayProvider: portal.payment_gateway_provider,
    razorpayKeyId:
      portal.payment_gateway_provider === 'razorpay' ? portal.payment_gateway_key_id : null,
    upiId: portal.upi_id || null,
    upiPayeeName: portal.upi_payee_name || portal.portal_title,
    paymentQrUrl: uploadedPaymentQrUrl,
    pricing: { ...DEFAULT_PORTAL_PRICING, ...(portal.pricing_rules ?? {}) },
    serviceCatalog: catalog,
    documentLayoutPresets: layouts,
    passportPackages,
    passportPresets,
    defaultPassportPresetId: portal.default_passport_preset_id || passportPresets[0]?.id || 'indian_passport_35x45',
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

      const notifSettings = resolveApprovalNotificationSettings(portal.approval_notification_settings);
      if (notifSettings.notifyOnCashOrder) {
        await notifyAdminsPrintApprovalReady(db, {
          accountId: String(portal.account_id),
          jobId: String(job.id),
          jobCode: String(job.job_code),
          customerName: String(job.customer_name || 'Customer'),
          packageLabel: String(job.package_name || job.service_name || job.job_type),
          copies: Number(job.copies || 1),
          paymentStatus: 'cash_pending',
          estimatedAmountInr: Number(job.estimated_amount_inr || 0),
        });
      }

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

  // 2) Multipart Customer File Upload (Single OR Mandatory Front Side + Back Side)
  const form = await request.formData();
  const frontOrSingleFile = form.get('frontFile') instanceof File ? form.get('frontFile') : form.get('file');
  if (!(frontOrSingleFile instanceof File)) {
    return NextResponse.json(
      { error: 'Please upload the required document/Front Side or photo file.' },
      { status: 400 },
    );
  }

  const maxBytes = Number(portal.max_file_size_mb || 20) * 1024 * 1024;
  const allowedList: string[] = Array.isArray(portal.allowed_formats)
    ? portal.allowed_formats
    : ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];

  const validateUploadedFile = async (f: File, label: string) => {
    if (f.size === 0 || f.size > maxBytes) {
      throw new Error(
        `${label} size must be greater than 0 bytes and at most ${portal.max_file_size_mb} MB.`,
      );
    }
    const mime = (f.type || '').split(';')[0].trim().toLowerCase();
    if (!allowedList.includes(mime)) {
      throw new Error(
        `${label} has unsupported file type (${mime || f.name}). Supported: PDF, JPG, PNG, WebP.`,
      );
    }
    const buf = Buffer.from(await f.arrayBuffer());
    const insp = await inspectPrintBuffer(buf, mime, f.name);
    if (insp.detectedKind === 'unsupported' || insp.pageCount === 0) {
      throw new Error(`${label}: ${insp.qualityIssues[0] ?? 'Corrupted or unreadable file.'}`);
    }
    return { buffer: buf, mimeType: mime, inspection: insp, name: f.name };
  };

  const customerName = String(form.get('customerName') ?? 'Portal Customer').trim().slice(0, 100);
  const customerPhone = String(form.get('customerPhone') ?? '').trim().slice(0, 30);
  if (!customerName || !customerPhone) {
    return NextResponse.json(
      { error: 'Please enter your name and mobile number.' },
      { status: 400 },
    );
  }

  const catalog = resolveServiceCatalog(
    Array.isArray(portal.service_catalog) ? portal.service_catalog : [],
    portal.pricing_rules ?? {},
  ).filter((s) => s.enabled);
  const layouts = resolveDocumentLayouts(
    Array.isArray(portal.document_layout_presets) ? portal.document_layout_presets : [],
  );

  const serviceId = String(form.get('serviceId') ?? '').trim();
  const matchedService = catalog.find((s) => s.id === serviceId) ?? null;

  const layoutId = String(
    form.get('documentLayout') ??
      matchedService?.defaultLayoutId ??
      (matchedService?.requiresFrontBack ? 'small_voter_vertical' : 'single_page'),
  ).trim();
  const matchedLayout: PrintDocumentLayoutPreset | null =
    layouts.find((l) => l.id === layoutId) ?? null;

  const frontBackRequired = Boolean(
    matchedService?.requiresFrontBack ||
      form.get('frontBackRequired') === 'true' ||
      matchedLayout !== null,
  );

  const rawBackFile = form.get('backFile');
  if (frontBackRequired && !(rawBackFile instanceof File)) {
    return NextResponse.json(
      {
        error:
          'Back Side upload is required for this document layout. Please upload the Back Side separately.',
      },
      { status: 400 },
    );
  }

  let frontAsset: Awaited<ReturnType<typeof validateUploadedFile>>;
  let backAsset: Awaited<ReturnType<typeof validateUploadedFile>> | null = null;
  try {
    frontAsset = await validateUploadedFile(
      frontOrSingleFile,
      frontBackRequired ? 'Front Side' : 'File',
    );
    if (rawBackFile instanceof File) {
      backAsset = await validateUploadedFile(rawBackFile, 'Back Side');
    }
  } catch (valErr) {
    return NextResponse.json(
      { error: valErr instanceof Error ? valErr.message : 'File validation failed' },
      { status: 400 },
    );
  }

  const { data: acctSettings } = await db
    .from('print_settings')
    .select('retention_days, passport_presets')
    .eq('account_id', portal.account_id)
    .is('print_job_id', null)
    .maybeSingle();

  const passportPackages = resolvePassportPackages(
    Array.isArray(portal.passport_packages) ? portal.passport_packages : [],
  ).filter((p) => p.enabled);
  const passportPresets: PrintPassportPreset[] =
    Array.isArray(acctSettings?.passport_presets) && acctSettings.passport_presets.length > 0
      ? acctSettings.passport_presets
      : DEFAULT_PASSPORT_PRESETS;

  const packageId = String(form.get('packageId') ?? '').trim();
  const matchedPackage: PrintPassportPackage | null =
    passportPackages.find((p) => p.id === packageId) ?? null;

  const rawService = String(form.get('serviceType') ?? 'document');
  const serviceType: 'document' | 'passport_photo' | 'photo' =
    matchedPackage || matchedService?.category === 'passport_photo' || rawService === 'passport_photo'
      ? 'passport_photo'
      : matchedService?.category === 'photo_printing' || rawService === 'photo'
        ? 'photo'
        : 'document';

  const presetId = String(
    form.get('passportPresetId') ?? portal.default_passport_preset_id ?? passportPresets[0]?.id ?? 'indian_passport_35x45',
  );
  const matchedPreset: PrintPassportPreset =
    passportPresets.find((p) => p.id === presetId) ?? passportPresets[0] ?? DEFAULT_PASSPORT_PRESETS[0];

  if (serviceType === 'passport_photo' && !frontAsset.mimeType.startsWith('image/')) {
    return NextResponse.json(
      { error: 'Please upload a portrait JPG, PNG, or WebP photo for Passport Photo processing.' },
      { status: 400 },
    );
  }

  // Server resolves Shop-configured paper/printer defaults (never controlled by customer)
  const adminPrinterProfile = await resolvePrinterForPrintJob(
    db,
    String(portal.account_id),
    serviceType,
  );

  const paperSize =
    serviceType === 'passport_photo'
      ? matchedPackage?.paperSize || adminPrinterProfile.paperSize || '4x6'
      : String(
          form.get('paperSize') ??
            matchedLayout?.paperSize ??
            matchedService?.paperSize ??
            adminPrinterProfile.paperSize ??
            'A4',
        );
  const duplexMode = String(form.get('duplexMode') ?? 'single') === 'double' ? 'double' : 'single';
  const colorModeRaw = String(
    form.get('colorMode') ?? matchedLayout?.colorMode ?? matchedService?.colorMode ?? 'bw',
  );
  // Enforce: Document Xerox / Photocopy MUST be Black & White only
  const enforcedColorMode: 'color' | 'grayscale' | 'bw' =
    matchedService?.category === 'document_xerox'
      ? 'bw'
      : serviceType === 'passport_photo' || serviceType === 'photo'
        ? 'color'
        : colorModeRaw === 'bw'
          ? 'bw'
          : colorModeRaw === 'grayscale'
            ? 'grayscale'
            : 'color';

  const requestedCopies = Math.max(1, Math.min(200, Number(form.get('copies') ?? 1)));

  const priceCalc = calculateCatalogOrderPrice({
    service: matchedService,
    passportPackage: matchedPackage,
    serviceType,
    pageCount: frontBackRequired ? 1 : frontAsset.inspection.pageCount,
    copies: requestedCopies,
    duplexMode,
    colorMode: enforcedColorMode,
    paperSize,
    pricing: portal.pricing_rules ?? {},
  });

  // Auto-process Passport Photo (identity-preserving AI crop + lighting/exposure + print-ready sheet preview)
  let autoPassport: Awaited<ReturnType<typeof autoPreparePassportPhoto>> | null = null;
  if (serviceType === 'passport_photo') {
    autoPassport = await autoPreparePassportPhoto({
      sourceBuffer: frontAsset.buffer,
      preset: matchedPreset,
      copies: priceCalc.copies,
      sheetPaperSize: paperSize === 'A4' ? 'A4' : '4x6',
    });
  }

  const allQualityIssues = Array.from(
    new Set([
      ...frontAsset.inspection.qualityIssues,
      ...(backAsset?.inspection.qualityIssues ?? []),
      ...(autoPassport?.qualityIssues ?? []),
    ]),
  );
  const combinedQualityStatus =
    frontAsset.inspection.qualityStatus === 'poor_rejected' ||
    backAsset?.inspection.qualityStatus === 'poor_rejected' ||
    autoPassport?.qualityStatus === 'poor_rejected'
      ? 'poor_rejected'
      : allQualityIssues.length > 0
        ? 'needs_review'
        : 'good';

  const retentionDays = Number(
    acctSettings?.retention_days ?? DEFAULT_PRINT_SETTINGS.retention_days,
  );
  const retentionExpiresAt = new Date(Date.now() + retentionDays * 86400_000).toISOString();

  const statusToken = crypto.randomBytes(18).toString('hex');
  const jobCode = generateJobCode();

  // Optional custom Front/Back arrangement overrides from customer/studio
  let effectiveLayout = matchedLayout;
  const customArrange = String(form.get('customArrangement') ?? '');
  if (!effectiveLayout && frontBackRequired) {
    effectiveLayout = layouts[0];
  }
  if (effectiveLayout && (customArrange === 'vertical' || customArrange === 'horizontal')) {
    effectiveLayout = {
      ...effectiveLayout,
      arrangement: customArrange,
      orientation: customArrange === 'horizontal' ? 'landscape' : 'portrait',
    };
  }

  const { data: createdJob, error: jobErr } = await db
    .from('print_jobs')
    .insert({
      account_id: portal.account_id,
      job_code: jobCode,
      customer_name: customerName,
      customer_phone: customerPhone,
      original_message_text: matchedPackage
        ? `Passport Photo: ${matchedPackage.name} (${matchedPackage.copies} copies, ${matchedPreset.name})`
        : matchedService
          ? `${matchedService.name} — ${frontAsset.name}${backAsset ? ` + ${backAsset.name}` : ''}`
          : `Customer QR Portal Upload: ${frontAsset.name} (${serviceType})`,
      job_type: serviceType,
      service_id: matchedService?.id ?? (serviceType === 'passport_photo' ? 'passport_photo_sheet' : null),
      service_name: matchedService?.name ?? (serviceType === 'passport_photo' ? 'Passport Photo' : serviceType),
      package_id: matchedPackage?.id ?? null,
      package_name: matchedPackage ? `${matchedPackage.name} (${matchedPackage.copies} copies)` : '',
      passport_preset_id: serviceType === 'passport_photo' ? matchedPreset.id : null,
      document_layout: effectiveLayout?.id ?? (serviceType === 'passport_photo' ? 'passport_sheet' : 'single_page'),
      front_back_required: frontBackRequired,
      selected_device_id: adminPrinterProfile.deviceId,
      selected_printer_name: adminPrinterProfile.printerName,
      pricing_snapshot: {
        serviceId: matchedService?.id ?? null,
        serviceName: matchedService?.name ?? serviceType,
        packageId: matchedPackage?.id ?? null,
        packageName: matchedPackage?.name ?? null,
        unitPriceInr: priceCalc.unitPriceInr,
        pageCount: priceCalc.pageCount,
        copies: priceCalc.copies,
        duplexMode: priceCalc.duplexMode,
        paperSize,
        colorMode: priceCalc.colorMode,
        totalInr: priceCalc.totalInr,
        breakdownLabel: priceCalc.breakdownLabel,
        frozenAt: new Date().toISOString(),
      },
      status:
        combinedQualityStatus === 'poor_rejected'
          ? 'needs_manual_review'
          : 'waiting_admin_approval',
      order_source: 'portal',
      workflow_stage:
        combinedQualityStatus === 'poor_rejected' ? 'processing' : 'preview_ready',
      payment_mode: 'none',
      payment_status: 'unpaid',
      estimated_amount_inr: priceCalc.totalInr,
      copies: priceCalc.copies,
      customer_confirmed_at: new Date().toISOString(),
      customer_status_token: statusToken,
      quality_status: combinedQualityStatus,
      quality_issues: allQualityIssues,
      print_options: {
        serviceId: matchedService?.id ?? null,
        packageId: matchedPackage?.id ?? null,
        passportPresetId: serviceType === 'passport_photo' ? matchedPreset.id : null,
        serviceType,
        documentLayout: effectiveLayout?.id ?? 'single_page',
        paper_size: paperSize,
        paper_type: adminPrinterProfile.paperType,
        print_quality: adminPrinterProfile.printQuality,
        color_mode: priceCalc.colorMode,
        duplex_mode: priceCalc.duplexMode,
        copies: priceCalc.copies,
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

  // Save Front Side (or Single Document) Original File
  const frontStored = await uploadPrivatePrintFile(db, {
    accountId: String(portal.account_id),
    jobId: String(createdJob.id),
    subRole: 'originals',
    fileName: frontBackRequired ? `FRONT_${frontAsset.name}` : frontAsset.name,
    mimeType: frontAsset.mimeType,
    buffer: frontAsset.buffer,
  });

  await db.from('print_job_files').insert({
    account_id: portal.account_id,
    print_job_id: createdJob.id,
    file_role: 'original',
    side: frontBackRequired ? 'front' : 'single',
    file_name: frontAsset.name,
    mime_type: frontAsset.mimeType,
    file_size: frontAsset.buffer.length,
    storage_path: frontStored.path,
    sha256: frontStored.sha256,
    page_count: frontAsset.inspection.pageCount,
    image_width: frontAsset.inspection.width,
    image_height: frontAsset.inspection.height,
    detected_kind: frontAsset.inspection.detectedKind,
    metadata: {
      estimatedDpi: frontAsset.inspection.estimatedDpi,
      qualityIssues: frontAsset.inspection.qualityIssues,
    },
  });

  let backPreviewUrl: string | null = null;
  let arrangedPreviewUrl: string | null = null;

  // Save Back Side Original + Arrange Front & Back onto Configured A4 Layout
  if (backAsset && effectiveLayout) {
    const backStored = await uploadPrivatePrintFile(db, {
      accountId: String(portal.account_id),
      jobId: String(createdJob.id),
      subRole: 'originals',
      fileName: `BACK_${backAsset.name}`,
      mimeType: backAsset.mimeType,
      buffer: backAsset.buffer,
    });

    await db.from('print_job_files').insert({
      account_id: portal.account_id,
      print_job_id: createdJob.id,
      file_role: 'original',
      side: 'back',
      file_name: backAsset.name,
      mime_type: backAsset.mimeType,
      file_size: backAsset.buffer.length,
      storage_path: backStored.path,
      sha256: backStored.sha256,
      page_count: backAsset.inspection.pageCount,
      image_width: backAsset.inspection.width,
      image_height: backAsset.inspection.height,
      detected_kind: backAsset.inspection.detectedKind,
      metadata: {
        estimatedDpi: backAsset.inspection.estimatedDpi,
        qualityIssues: backAsset.inspection.qualityIssues,
      },
    });

    const composed = await composeFrontBackDocumentPdf({
      frontBuffer: frontAsset.buffer,
      frontMimeType: frontAsset.mimeType,
      backBuffer: backAsset.buffer,
      backMimeType: backAsset.mimeType,
      layout: effectiveLayout,
    });

    const readyPdfStored = await uploadPrivatePrintFile(db, {
      accountId: String(portal.account_id),
      jobId: String(createdJob.id),
      subRole: 'print_ready',
      fileName: `${jobCode}-${effectiveLayout.id}-arranged.pdf`,
      mimeType: 'application/pdf',
      buffer: composed.pdfBuffer,
    });

    const previewJpgStored = await uploadPrivatePrintFile(db, {
      accountId: String(portal.account_id),
      jobId: String(createdJob.id),
      subRole: 'versions',
      fileName: `${jobCode}-${effectiveLayout.id}-preview.jpg`,
      mimeType: 'image/jpeg',
      buffer: composed.previewJpgBuffer,
    });

    await db.from('print_job_files').insert([
      {
        account_id: portal.account_id,
        print_job_id: createdJob.id,
        file_role: 'final_print_ready',
        side: 'combined',
        file_name: `${jobCode}-${effectiveLayout.id}-arranged.pdf`,
        mime_type: 'application/pdf',
        file_size: composed.pdfBuffer.length,
        storage_path: readyPdfStored.path,
        sha256: readyPdfStored.sha256,
        page_count: 1,
        detected_kind: 'pdf',
        metadata: { layoutPreset: effectiveLayout },
      },
      {
        account_id: portal.account_id,
        print_job_id: createdJob.id,
        file_role: 'working',
        side: 'combined',
        file_name: `${jobCode}-${effectiveLayout.id}-preview.jpg`,
        mime_type: 'image/jpeg',
        file_size: composed.previewJpgBuffer.length,
        storage_path: previewJpgStored.path,
        sha256: previewJpgStored.sha256,
        page_count: 1,
        detected_kind: 'document',
        metadata: { layoutPreset: effectiveLayout },
      },
    ]);

    [backPreviewUrl, arrangedPreviewUrl] = await Promise.all([
      createSignedPrintUrl(db, backStored.path, 600),
      createSignedPrintUrl(db, previewJpgStored.path, 600),
    ]);
  }

  // Save AI-Prepared Passport Single Crop (for Batch Builder) + Multi-Copy Print-Ready Sheet
  let singlePassportPreviewUrl: string | null = null;
  if (autoPassport && serviceType === 'passport_photo') {
    const [singleCropStored, sheetPdfStored, sheetJpgStored] = await Promise.all([
      uploadPrivatePrintFile(db, {
        accountId: String(portal.account_id),
        jobId: String(createdJob.id),
        subRole: 'passports',
        fileName: `${jobCode}-single-${matchedPreset.id}.jpg`,
        mimeType: 'image/jpeg',
        buffer: autoPassport.singlePhotoJpg,
      }),
      uploadPrivatePrintFile(db, {
        accountId: String(portal.account_id),
        jobId: String(createdJob.id),
        subRole: 'print_ready',
        fileName: `${jobCode}-passport-sheet-${priceCalc.copies}copies.pdf`,
        mimeType: 'application/pdf',
        buffer: autoPassport.sheetPdf,
      }),
      uploadPrivatePrintFile(db, {
        accountId: String(portal.account_id),
        jobId: String(createdJob.id),
        subRole: 'versions',
        fileName: `${jobCode}-passport-sheet-preview.jpg`,
        mimeType: 'image/jpeg',
        buffer: autoPassport.sheetPreviewJpg,
      }),
    ]);

    await db.from('print_job_files').insert([
      {
        account_id: portal.account_id,
        print_job_id: createdJob.id,
        file_role: 'working',
        side: 'single',
        file_name: `${jobCode}-single-${matchedPreset.id}.jpg`,
        mime_type: 'image/jpeg',
        file_size: autoPassport.singlePhotoJpg.length,
        storage_path: singleCropStored.path,
        sha256: singleCropStored.sha256,
        page_count: 1,
        detected_kind: 'photo',
        metadata: {
          presetId: matchedPreset.id,
          presetName: matchedPreset.name,
          widthMm: matchedPreset.width_mm,
          heightMm: matchedPreset.height_mm,
          singlePassportCrop: true,
        },
      },
      {
        account_id: portal.account_id,
        print_job_id: createdJob.id,
        file_role: 'final_print_ready',
        side: 'combined',
        file_name: `${jobCode}-passport-sheet-${priceCalc.copies}copies.pdf`,
        mime_type: 'application/pdf',
        file_size: autoPassport.sheetPdf.length,
        storage_path: sheetPdfStored.path,
        sha256: sheetPdfStored.sha256,
        page_count: 1,
        detected_kind: 'pdf',
        metadata: {
          presetId: matchedPreset.id,
          copies: priceCalc.copies,
        },
      },
    ]);

    [singlePassportPreviewUrl, arrangedPreviewUrl] = await Promise.all([
      createSignedPrintUrl(db, singleCropStored.path, 600),
      createSignedPrintUrl(db, sheetJpgStored.path, 600),
    ]);
  }

  // Save per-job print settings respecting Admin service profile (locked B&W for Xerox)
  await db.from('print_settings').upsert(
    {
      account_id: portal.account_id,
      print_job_id: createdJob.id,
      printer_device_id: adminPrinterProfile.deviceId,
      printer_name: adminPrinterProfile.printerName,
      paper_size: paperSize,
      paper_type: adminPrinterProfile.paperType,
      print_quality: adminPrinterProfile.printQuality,
      orientation:
        serviceType === 'passport_photo' && paperSize === '4x6'
          ? 'landscape'
          : effectiveLayout?.orientation ?? 'portrait',
      color_mode: priceCalc.colorMode,
      duplex_mode: priceCalc.duplexMode === 'double' ? 'long_edge' : 'single',
      copies: priceCalc.copies,
    },
    { onConflict: 'print_job_id' },
  );

  await logPrintJobEvent(db, {
    accountId: String(portal.account_id),
    printJobId: String(createdJob.id),
    eventType: 'portal_upload_received',
    actorType: 'customer',
    actorName: customerName,
    toStatus: String(createdJob.workflow_stage),
    message: `Customer uploaded ${matchedService?.name ?? serviceType} (${priceCalc.breakdownLabel}).`,
  });

  // Generate dynamic UPI QR if merchant enabled Payment QR & configured UPI ID
  let dynamicUpiQrDataUrl: string | null = null;
  let upiPayLink: string | null = null;
  if (portal.online_payment_enabled && portal.payment_qr_enabled !== false && portal.upi_id) {
    upiPayLink = buildUpiUri(
      String(portal.upi_id),
      String(portal.upi_payee_name || portal.portal_title),
      priceCalc.totalInr,
      `Print Order ${jobCode}`,
    );
    dynamicUpiQrDataUrl = await QRCode.toDataURL(upiPayLink, { width: 320, margin: 1 });
  }

  const frontPreviewUrl = await createSignedPrintUrl(db, frontStored.path, 600);

  return NextResponse.json(
    {
      order: {
        id: createdJob.id,
        jobCode,
        statusToken,
        serviceName: matchedService?.name ?? serviceType,
        packageName: matchedPackage ? `${matchedPackage.name} (${matchedPackage.copies} copies)` : null,
        passportPresetName: serviceType === 'passport_photo' ? matchedPreset.name : null,
        documentLayout: effectiveLayout?.id ?? (serviceType === 'passport_photo' ? 'passport_sheet' : 'single_page'),
        frontBackRequired,
        estimatedAmountInr: priceCalc.totalInr,
        breakdownLabel: priceCalc.breakdownLabel,
        pageCount: priceCalc.pageCount,
        copies: priceCalc.copies,
        paperSize,
        colorMode: priceCalc.colorMode,
        duplexMode: priceCalc.duplexMode,
        qualityStatus: combinedQualityStatus,
        qualityIssues: allQualityIssues,
        previewUrl: arrangedPreviewUrl || singlePassportPreviewUrl || frontPreviewUrl,
        singlePassportPreviewUrl,
        frontPreviewUrl,
        backPreviewUrl,
        arrangedPreviewUrl,
        dynamicUpiQrDataUrl,
        upiPayLink,
      },
    },
    { status: 201 },
  );
}
