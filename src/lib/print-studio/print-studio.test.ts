import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import crypto from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, it, expect } from 'vitest';
import sharp from 'sharp';
import { PDFDocument } from 'pdf-lib';
import { encrypt } from '@/lib/whatsapp/encryption';
import {
  autoPreparePassportPhoto,
  buildMultiCustomerBatchSheetPdf,
  buildPassportPrintSheet,
  calculatePhotoSheetLayout,
  combineBuffersToPdf,
  composeFrontBackDocumentPdf,
  inspectPrintBuffer,
  manipulatePdfPages,
  planMultiCustomerBatchLayout,
  processDocumentBuffer,
  renderPassportSinglePhoto,
  splitPdfToSinglePages,
} from './image-pdf-processor';
import { classifyPrintConfirmationText } from './whatsapp-intake';
import {
  buildWindowsAgentInstallerBat,
  buildWindowsPrintAgentPs1,
} from './windows-agent-bundle';
import {
  executeWithPrintKeyPool,
  isPrintKeyAvailable,
  sortPrintKeyCandidates,
  type PrintKeyCandidate,
} from './central-key-pool';
import {
  calculateCatalogOrderPrice,
  calculatePrintOrderEstimate,
  DEFAULT_A4_SHEET_SETTINGS,
  DEFAULT_4X6_SHEET_SETTINGS,
  DEFAULT_DOCUMENT_LAYOUT_PRESETS,
  DEFAULT_PASSPORT_PACKAGES,
  DEFAULT_SERVICE_CATALOG,
} from './portal-pricing';
import {
  triggerAutoPrintIfEligible,
  verifyRazorpayPaymentSignature,
  verifyRazorpayWebhookSignature,
} from './portal-service';
import { DEFAULT_PASSPORT_PRESETS } from './constants';
import { buildWhatsAppChatLink, formatWhatsAppInternationalDigits } from '@/app/api/whatsapp/qr/route';

async function makeTestImageBuffer(width = 800, height = 1000): Promise<Buffer> {
  return await sharp({
    create: {
      width,
      height,
      channels: 3,
      background: { r: 220, g: 235, b: 250 },
    },
  })
    .composite([
      {
        input: await sharp({
          create: {
            width: Math.round(width * 0.4),
            height: Math.round(height * 0.45),
            channels: 3,
            background: { r: 165, g: 115, b: 95 },
          },
        })
          .png()
          .toBuffer(),
        left: Math.round(width * 0.3),
        top: Math.round(height * 0.2),
      },
    ])
    .jpeg({ quality: 92 })
    .toBuffer();
}

describe('AI Print & Photo Studio Engines', () => {
  it('classifies customer Bengali/English confirmation answers accurately without assuming YES', () => {
    expect(classifyPrintConfirmationText('হ্যাঁ প্রিন্ট করুন')).toBe('yes_all');
    expect(classifyPrintConfirmationText('Yes print all')).toBe('yes_all');
    expect(classifyPrintConfirmationText('না লাগবে না')).toBe('no');
    expect(classifyPrintConfirmationText('No thanks')).toBe('no');
    expect(classifyPrintConfirmationText('দাদা আমার নাম সুমন')).toBe('ambiguous');
  });

  it('inspects image and PDF buffers locally cleanly', async () => {
    const goodImg = await makeTestImageBuffer(900, 1200);
    const imgResult = await inspectPrintBuffer(goodImg, 'image/jpeg', 'scan.jpg');
    expect(imgResult.width).toBe(900);
    expect(imgResult.height).toBe(1200);
    expect(imgResult.pageCount).toBe(1);
    expect(imgResult.qualityStatus).not.toBe('poor_rejected');

    const tinyImg = await makeTestImageBuffer(100, 120);
    const tinyRes = await inspectPrintBuffer(tinyImg, 'image/jpeg', 'blurry.jpg');
    expect(tinyRes.qualityStatus).toBe('poor_rejected');

    const unsupportedRes = await inspectPrintBuffer(Buffer.from('abc'), 'application/zip', 'archive.zip');
    expect(unsupportedRes.detectedKind).toBe('unsupported');
  });

  it('processes documents into A4 PDFs with rotation, grayscale, and OCR layer', async () => {
    const img = await makeTestImageBuffer(800, 1100);
    const out = await processDocumentBuffer(
      img,
      'image/jpeg',
      {
        rotate: 90,
        colorMode: 'grayscale',
        targetPaperSize: 'A4',
        scaleMode: 'fit',
        outputFormat: 'pdf',
      },
      'SUMAN MANDAL VOTER APPLICATION',
    );
    expect(out.mimeType).toBe('application/pdf');
    expect(out.pageCount).toBe(1);
    const loaded = await PDFDocument.load(out.buffer);
    expect(loaded.getPageCount()).toBe(1);
  });

  it('supports PDF multi-page combine, split, reorder, blank insertion, and delete', async () => {
    const img1 = await makeTestImageBuffer(600, 800);
    const img2 = await makeTestImageBuffer(600, 800);
    const combined = await combineBuffersToPdf([
      { buffer: img1, mimeType: 'image/jpeg' },
      { buffer: img2, mimeType: 'image/jpeg' },
    ]);
    expect(combined.pageCount).toBe(2);

    const arranged = await manipulatePdfPages(combined.buffer, [
      { type: 'page', sourceIndex: 1, rotateDeg: 90 },
      { type: 'blank' },
      { type: 'page', sourceIndex: 0 },
    ]);
    expect(arranged.pageCount).toBe(3);

    const split = await splitPdfToSinglePages(arranged.buffer);
    expect(split).toHaveLength(3);
  });

  it('calculates passport print sheets accurately without distortion and renders high-res PDF & JPG', async () => {
    const preset35x45 = { name: 'Indian Passport 35x45mm', width_mm: 35, height_mm: 45 };
    const layout4x6 = calculatePhotoSheetLayout(preset35x45, {
      paperSize: '4x6',
      orientation: 'landscape',
      copies: 8,
      spacingMm: 2,
      marginMm: 2,
      cutGuides: true,
    });
    expect(layout4x6.cols).toBe(4);
    expect(layout4x6.rows).toBe(2);
    expect(layout4x6.placedCount).toBe(8);
    expect(layout4x6.fitsWithoutDistortion).toBe(true);

    const portrait = await makeTestImageBuffer(600, 750);
    const single = await renderPassportSinglePhoto(portrait, {
      crop: { leftPct: 10, topPct: 5, widthPct: 80, heightPct: 90 },
      brightness: 1.05,
      contrast: 1.05,
      backgroundColor: '#ffffff',
      preset: preset35x45,
    });
    expect(single.width).toBeGreaterThan(350);

    const sheet = await buildPassportPrintSheet(single.buffer, preset35x45, {
      paperSize: '4x6',
      orientation: 'landscape',
      copies: 8,
      spacingMm: 2,
      marginMm: 2,
      cutGuides: true,
    });
    expect(sheet.pdfBuffer.length).toBeGreaterThan(1000);
    expect(sheet.jpgBuffer.length).toBeGreaterThan(1000);
  });

  it('ships the compiled one-click Windows Print Agent installer binary and valid bundle metadata', () => {
    const exePath = join(process.cwd(), 'public', 'downloads', 'SRCRM-Print-Agent-Setup.exe');
    expect(existsSync(exePath)).toBe(true);
    expect(statSync(exePath).size).toBeGreaterThan(20000);

    const ps1 = buildWindowsPrintAgentPs1({
      serverBaseUrl: 'https://srcrm-ten.vercel.app',
      deviceId: 'dev-123',
      deviceToken: 'tok-xyz',
    });
    expect(ps1).toContain('/api/print-studio/agent/poll');
    expect(ps1).toContain('Win32_Printer');
    expect(ps1).toContain('Get-PrintJob');

    const bat = buildWindowsAgentInstallerBat();
    expect(bat).toContain('Register-ScheduledTask');
    expect(bat).toContain('srcrm-print-agent.ps1');
  });

  it('enforces Central AI Key Pool priority, daily quota, and automatic multi-provider failover', async () => {
    const now = Date.UTC(2026, 11, 27, 10, 0, 0);

    expect(
      isPrintKeyAvailable(
        { id: 'k1', is_active: true, status: 'active', daily_limit: 5, requests_today: 4, quota_reset_at: new Date(now + 3600_000).toISOString() },
        now,
      ),
    ).toBe(true);

    // Exhausted daily quota before reset -> blocked
    expect(
      isPrintKeyAvailable(
        { id: 'k2', is_active: true, status: 'active', daily_limit: 5, requests_today: 5, quota_reset_at: new Date(now + 3600_000).toISOString() },
        now,
      ),
    ).toBe(false);

    // Daily quota after reset timestamp passes -> allowed again
    expect(
      isPrintKeyAvailable(
        { id: 'k3', is_active: true, status: 'active', daily_limit: 5, requests_today: 5, quota_reset_at: new Date(now - 1000).toISOString() },
        now,
      ),
    ).toBe(true);

    const sorted = sortPrintKeyCandidates([
      { id: 'b2', is_primary: false, priority: 20, created_at: '2026-01-02' },
      { id: 'p1', is_primary: true, priority: 50, created_at: '2026-01-03' },
      { id: 'b1', is_primary: false, priority: 5, created_at: '2026-01-01' },
    ]);
    expect(sorted.map((s) => s.id)).toEqual(['p1', 'b1', 'b2']);

    const mockPool: PrintKeyCandidate[] = [
      {
        id: 'key-1',
        label: 'Primary OpenAI',
        provider: 'openai',
        providerName: 'OpenAI',
        model: 'gpt-4o-mini',
        baseUrl: 'https://api.openai.com/v1',
        apiKey: 'sk-primary-exhausted',
        isPrimary: true,
        priority: 1,
      },
      {
        id: 'key-2',
        label: 'Backup Gemini',
        provider: 'gemini',
        providerName: 'Gemini',
        model: 'gemini-2.5-flash',
        baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
        apiKey: 'AIza-backup-healthy',
        isPrimary: false,
        priority: 2,
      },
    ];

    const failoverRes = await executeWithPrintKeyPool(
      {} as SupabaseClient,
      'acc-1',
      async (candidate) => {
        if (candidate.id === 'key-1') {
          throw new Error('429 insufficient_quota');
        }
        return `ok-via-${candidate.provider}`;
      },
      { overrideCandidates: mockPool, maxAttempts: 3 },
    );

    expect(failoverRes.result).toBe('ok-via-gemini');
    expect(failoverRes.keyUsed.id).toBe('key-2');
    expect(failoverRes.attempts).toBe(2);
  });

  it('calculates customer portal price estimates accurately', () => {
    expect(
      calculatePrintOrderEstimate({
        serviceType: 'document',
        pageCount: 5,
        copies: 2,
        colorMode: 'bw',
        paperSize: 'A4',
        pricing: {},
      }),
    ).toBe(20);

    expect(
      calculatePrintOrderEstimate({
        serviceType: 'document',
        pageCount: 3,
        copies: 2,
        colorMode: 'color',
        paperSize: 'A4',
        pricing: { colorPerPageInr: 12 },
      }),
    ).toBe(72);

    expect(
      calculatePrintOrderEstimate({
        serviceType: 'passport_photo',
        pageCount: 1,
        copies: 2,
        colorMode: 'color',
        paperSize: '4x6',
        pricing: { passportSheetInr: 60 },
      }),
    ).toBe(120);

    expect(
      calculatePrintOrderEstimate({
        serviceType: 'photo',
        pageCount: 2,
        copies: 1,
        colorMode: 'color',
        paperSize: '4x6',
        pricing: { photoPrint4x6Inr: 25 },
      }),
    ).toBe(50);
  });

  it('verifies Razorpay payment & webhook HMAC-SHA256 signatures strictly', () => {
    const rawSecret = 'rzp_test_secret_abc_987';
    const encryptedSecret = encrypt(rawSecret);

    const validOrderSig = crypto
      .createHmac('sha256', rawSecret)
      .update('order_ABC123|pay_XYZ789')
      .digest('hex');

    expect(
      verifyRazorpayPaymentSignature({
        orderId: 'order_ABC123',
        paymentId: 'pay_XYZ789',
        signature: validOrderSig,
        keySecretEncrypted: encryptedSecret,
      }),
    ).toBe(true);

    expect(
      verifyRazorpayPaymentSignature({
        orderId: 'order_ABC123',
        paymentId: 'pay_XYZ789',
        signature: 'tampered_signature_000',
        keySecretEncrypted: encryptedSecret,
      }),
    ).toBe(false);

    const webhookBody = JSON.stringify({ event: 'payment.captured', id: 'evt_1' });
    const validWebhookSig = crypto
      .createHmac('sha256', rawSecret)
      .update(webhookBody)
      .digest('hex');

    expect(
      verifyRazorpayWebhookSignature({
        rawBody: webhookBody,
        signatureHeader: validWebhookSig,
        webhookSecretEncrypted: encryptedSecret,
      }),
    ).toBe(true);

    expect(
      verifyRazorpayWebhookSignature({
        rawBody: `${webhookBody} `,
        signatureHeader: validWebhookSig,
        webhookSecretEncrypted: encryptedSecret,
      }),
    ).toBe(false);
  });

  it('enforces B&W-only Document Xerox, separate Colour Photo Printing, and catalog pricing snapshots', () => {
    const xeroxSvc = DEFAULT_SERVICE_CATALOG.find((s) => s.id === 'xerox_a4_bw')!;
    const photo4x6Svc = DEFAULT_SERVICE_CATALOG.find((s) => s.id === 'photo_4x6')!;

    // Even if someone passes colorMode='color' on Document Xerox, Xerox stays strictly B&W
    const xeroxSingle = calculateCatalogOrderPrice({
      service: xeroxSvc,
      pageCount: 4,
      copies: 2,
      duplexMode: 'single',
      colorMode: 'color',
    });
    expect(xeroxSingle.colorMode).toBe('bw');
    expect(xeroxSingle.totalInr).toBe(16);

    const xeroxDouble = calculateCatalogOrderPrice({
      service: xeroxSvc,
      pageCount: 4,
      copies: 2,
      duplexMode: 'double',
    });
    expect(xeroxDouble.colorMode).toBe('bw');
    expect(xeroxDouble.totalInr).toBe(12);

    const photoOrder = calculateCatalogOrderPrice({
      service: photo4x6Svc,
      pageCount: 1,
      copies: 3,
    });
    expect(photoOrder.colorMode).toBe('color');
    expect(photoOrder.totalInr).toBe(60);
  });

  it('arranges Small Voter vertical & Large Aadhaar side-by-side on A4 and rejects missing Back Side', async () => {
    const front = await makeTestImageBuffer(900, 560);
    const back = await makeTestImageBuffer(900, 560);

    const voterLayout = DEFAULT_DOCUMENT_LAYOUT_PRESETS.find(
      (l) => l.id === 'small_voter_vertical',
    )!;
    const voterRes = await composeFrontBackDocumentPdf({
      frontBuffer: front,
      frontMimeType: 'image/jpeg',
      backBuffer: back,
      backMimeType: 'image/jpeg',
      layout: voterLayout,
    });
    expect(voterRes.pageWidthMm).toBe(210);
    expect(voterRes.pageHeightMm).toBe(297);
    const voterPdf = await PDFDocument.load(voterRes.pdfBuffer);
    expect(voterPdf.getPageCount()).toBe(1);

    const aadhaarLayout = DEFAULT_DOCUMENT_LAYOUT_PRESETS.find(
      (l) => l.id === 'large_aadhaar_side_by_side',
    )!;
    const aadhaarRes = await composeFrontBackDocumentPdf({
      frontBuffer: front,
      frontMimeType: 'image/jpeg',
      backBuffer: back,
      backMimeType: 'image/jpeg',
      layout: aadhaarLayout,
    });
    expect(aadhaarRes.pageWidthMm).toBe(297);
    expect(aadhaarRes.pageHeightMm).toBe(210);
    const aadhaarPdf = await PDFDocument.load(aadhaarRes.pdfBuffer);
    expect(aadhaarPdf.getPageCount()).toBe(1);

    // Missing Back Side MUST throw instead of silently duplicating Front Side
    await expect(
      composeFrontBackDocumentPdf({
        frontBuffer: front,
        frontMimeType: 'image/jpeg',
        backBuffer: Buffer.alloc(0),
        backMimeType: 'image/jpeg',
        layout: voterLayout,
      }),
    ).rejects.toThrow(/Back Side/);
  });

  it('formats 10-digit Indian WhatsApp number 8145586606 cleanly with +91 for wa.me QR generation', () => {
    expect(formatWhatsAppInternationalDigits('8145586606')).toBe('918145586606');
    expect(formatWhatsAppInternationalDigits('08145586606')).toBe('918145586606');
    expect(formatWhatsAppInternationalDigits('+91 81455 86606')).toBe('918145586606');

    const link = buildWhatsAppChatLink('8145586606', 'Hello');
    expect(link.formattedPhone).toBe('+918145586606');
    expect(link.waLink).toBe('https://wa.me/918145586606?text=Hello');
  });

  it('calculates Passport Photo packages (Basic 3/6/12 copies) & prepares identity-preserving output', async () => {
    const basic = DEFAULT_PASSPORT_PACKAGES.find((p) => p.copies === 3)!;
    const standard = DEFAULT_PASSPORT_PACKAGES.find((p) => p.copies === 6)!;
    const premium = DEFAULT_PASSPORT_PACKAGES.find((p) => p.copies === 12)!;

    expect(calculateCatalogOrderPrice({ passportPackage: basic, pageCount: 1, copies: 1 }).totalInr).toBe(20);
    expect(calculateCatalogOrderPrice({ passportPackage: standard, pageCount: 1, copies: 1 }).totalInr).toBe(30);
    expect(calculateCatalogOrderPrice({ passportPackage: premium, pageCount: 1, copies: 1 }).totalInr).toBe(50);

    const portrait = await makeTestImageBuffer(700, 900);
    const prepared = await autoPreparePassportPhoto({
      sourceBuffer: portrait,
      preset: DEFAULT_PASSPORT_PRESETS[0],
      copies: 6,
      sheetPaperSize: '4x6',
    });

    const singleMeta = await sharp(prepared.singlePhotoJpg).metadata();
    expect(singleMeta.width).toBeGreaterThan(350);
    expect(prepared.qualityStatus).toBe('good');

    const sheetPdf = await PDFDocument.load(prepared.sheetPdf);
    expect(sheetPdf.getPageCount()).toBe(1);
  });

  it('combines multiple customers (3+6+12 copies) onto shared A4 & 4x6 batch sheets without overlap', async () => {
    const custImg = await makeTestImageBuffer(450, 580);
    const items = [
      {
        id: 'b1',
        printJobId: 'job-a',
        jobCode: 'PRT-A',
        customerName: 'Customer A',
        presetId: 'indian_passport_35x45',
        widthMm: 35,
        heightMm: 45,
        copies: 3,
        rotateDeg: 0 as const,
        singlePhotoJpgBuffer: custImg,
      },
      {
        id: 'b2',
        printJobId: 'job-b',
        jobCode: 'PRT-B',
        customerName: 'Customer B',
        presetId: 'indian_passport_35x45',
        widthMm: 35,
        heightMm: 45,
        copies: 6,
        rotateDeg: 0 as const,
        singlePhotoJpgBuffer: custImg,
      },
      {
        id: 'b3',
        printJobId: 'job-c',
        jobCode: 'PRT-C',
        customerName: 'Customer C',
        presetId: 'indian_passport_35x45',
        widthMm: 35,
        heightMm: 45,
        copies: 12,
        rotateDeg: 0 as const,
        singlePhotoJpgBuffer: custImg,
      },
    ];

    const a4Plan = planMultiCustomerBatchLayout(items, DEFAULT_A4_SHEET_SETTINGS);
    expect(a4Plan.slots.length).toBe(21);
    expect(a4Plan.sheetsRequired).toBeGreaterThanOrEqual(1);

    // Ensure zero bounding-box overlap on every sheet
    for (let p = 0; p < a4Plan.sheetsRequired; p++) {
      const pageSlots = a4Plan.slots.filter((s) => s.pageIndex === p);
      for (let i = 0; i < pageSlots.length; i++) {
        for (let j = i + 1; j < pageSlots.length; j++) {
          const a = pageSlots[i];
          const b = pageSlots[j];
          const overlaps = !(
            a.xMm + a.widthMm <= b.xMm ||
            b.xMm + b.widthMm <= a.xMm ||
            a.yMm + a.heightMm <= b.yMm ||
            b.yMm + b.heightMm <= a.yMm
          );
          expect(overlaps).toBe(false);
        }
      }
    }

    const built = await buildMultiCustomerBatchSheetPdf({
      items,
      sheetOptions: DEFAULT_A4_SHEET_SETTINGS,
    });
    const pdf = await PDFDocument.load(built.pdfBuffer);
    expect(pdf.getPageCount()).toBe(built.plan.sheetsRequired);
    expect(built.pagePreviewJpgs.length).toBe(built.plan.sheetsRequired);

    // Smaller 4x6 paper must automatically split across multiple sheets when capacity exceeded
    const smallPlan = planMultiCustomerBatchLayout(items, DEFAULT_4X6_SHEET_SETTINGS);
    expect(smallPlan.slots.length).toBe(21);
    expect(smallPlan.sheetsRequired).toBeGreaterThan(2);
  });

  it('blocks physical printing whenever explicit Admin actorUserId approval is missing', async () => {
    const res = await triggerAutoPrintIfEligible({} as SupabaseClient, {
      accountId: 'acc-1',
      printJobId: 'job-1',
      actorUserId: null,
      reason: 'Payment webhook received without admin approval click',
    });
    expect(res).toEqual({ queued: false, status: 'awaiting_admin_approval' });
  });
});
