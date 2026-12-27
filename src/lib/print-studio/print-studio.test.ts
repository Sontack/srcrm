import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';
import sharp from 'sharp';
import { PDFDocument } from 'pdf-lib';
import {
  buildPassportPrintSheet,
  calculatePhotoSheetLayout,
  combineBuffersToPdf,
  inspectPrintBuffer,
  manipulatePdfPages,
  processDocumentBuffer,
  renderPassportSinglePhoto,
  splitPdfToSinglePages,
} from './image-pdf-processor';
import { classifyPrintConfirmationText } from './whatsapp-intake';
import {
  buildWindowsAgentInstallerBat,
  buildWindowsPrintAgentPs1,
} from './windows-agent-bundle';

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
});
