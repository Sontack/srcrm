import sharp, { type OverlayOptions } from 'sharp';
import { PDFDocument, PageSizes, StandardFonts, degrees, rgb } from 'pdf-lib';
import {
  calculatePhotoSheetLayout,
  mmToPixels,
  mmToPoints,
  resolvePaperDimensionsMm,
  type DocumentEditOperations,
  type PassportEditOperations,
  type PhotoSheetCalculation,
  type PhotoSheetLayoutOptions,
} from './constants';
import type {
  PrintBatchPlacementItem,
  PrintDocumentLayoutPreset,
  PrintPassportPreset,
  PrintSheetLayoutSettings,
} from '@/types';

export {
  calculatePhotoSheetLayout,
  resolvePaperDimensionsMm,
  type DocumentEditOperations,
  type PassportEditOperations,
  type PhotoSheetCalculation,
  type PhotoSheetLayoutOptions,
};

export interface FileInspectionResult {
  detectedKind: 'document' | 'photo' | 'pdf' | 'unsupported';
  pageCount: number;
  width: number | null;
  height: number | null;
  qualityStatus: 'good' | 'needs_review' | 'poor_rejected';
  qualityIssues: string[];
  estimatedDpi: number | null;
}

/**
 * Inspects an uploaded/downloaded buffer locally (zero API cost) to determine
 * type, dimensions, PDF page count, and basic resolution/clarity warnings.
 */
export async function inspectPrintBuffer(
  buffer: Buffer,
  mimeType: string,
  fileName: string,
): Promise<FileInspectionResult> {
  const cleanMime = mimeType.split(';')[0].trim().toLowerCase();
  const issues: string[] = [];

  if (cleanMime === 'application/pdf' || fileName.toLowerCase().endsWith('.pdf')) {
    try {
      const pdfDoc = await PDFDocument.load(buffer, { ignoreEncryption: false });
      const pages = pdfDoc.getPageCount();
      if (pages === 0) {
        return {
          detectedKind: 'pdf',
          pageCount: 0,
          width: null,
          height: null,
          qualityStatus: 'poor_rejected',
          qualityIssues: ['PDF contains 0 pages.'],
          estimatedDpi: null,
        };
      }
      const first = pdfDoc.getPage(0).getSize();
      return {
        detectedKind: 'pdf',
        pageCount: pages,
        width: Math.round(first.width),
        height: Math.round(first.height),
        qualityStatus: 'good',
        qualityIssues: [],
        estimatedDpi: null,
      };
    } catch {
      return {
        detectedKind: 'pdf',
        pageCount: 1,
        width: null,
        height: null,
        qualityStatus: 'needs_review',
        qualityIssues: ['PDF may be password-protected or damaged; manual review required.'],
        estimatedDpi: null,
      };
    }
  }

  if (
    cleanMime === 'image/jpeg' ||
    cleanMime === 'image/png' ||
    cleanMime === 'image/webp' ||
    cleanMime === 'image/tiff'
  ) {
    try {
      const meta = await sharp(buffer).metadata();
      const w = meta.width ?? 0;
      const h = meta.height ?? 0;
      const stats = await sharp(buffer).stats();

      const minDim = Math.min(w, h);
      const maxDim = Math.max(w, h);

      if (minDim < 220 || maxDim < 300) {
        issues.push(`Low image resolution (${w}×${h}px) may look blurry when printed.`);
      } else if (minDim < 500) {
        issues.push(`Moderate resolution (${w}×${h}px) — review sharpness before final print.`);
      }

      // Check exposure / low variance (washed out or near-blank capture)
      const meanStd =
        stats.channels.reduce((acc, ch) => acc + ch.stdev, 0) /
        Math.max(1, stats.channels.length);
      if (meanStd < 12) {
        issues.push('Very low visual contrast detected — document or photo may be faint or blank.');
      }

      // Heuristic: portrait/near-square full-color RGB photo without ultra-tall document ratio
      const aspect = maxDim / Math.max(1, minDim);
      const isDocumentLike = aspect > 1.32 && meanStd > 35 && w > 800;
      const detectedKind: 'photo' | 'document' = isDocumentLike ? 'document' : 'photo';

      const estimatedDpi = Math.round(minDim / 8.27); // relative to A4 short edge

      const qualityStatus =
        minDim < 220 || meanStd < 8
          ? 'poor_rejected'
          : issues.length > 0
            ? 'needs_review'
            : 'good';

      return {
        detectedKind,
        pageCount: 1,
        width: w || null,
        height: h || null,
        qualityStatus,
        qualityIssues: issues,
        estimatedDpi,
      };
    } catch {
      return {
        detectedKind: 'unsupported',
        pageCount: 1,
        width: null,
        height: null,
        qualityStatus: 'poor_rejected',
        qualityIssues: ['Image could not be decoded.'],
        estimatedDpi: null,
      };
    }
  }

  return {
    detectedKind: 'unsupported',
    pageCount: 0,
    width: null,
    height: null,
    qualityStatus: 'poor_rejected',
    qualityIssues: [`Unsupported file format for direct printing (${cleanMime || fileName}).`],
    estimatedDpi: null,
  };
}

/**
 * Applies non-destructive local Sharp + PDF-lib document enhancement & resizing
 * on an image or PDF and returns a ready buffer + page count.
 */
export async function processDocumentBuffer(
  sourceBuffer: Buffer,
  sourceMime: string,
  ops: DocumentEditOperations,
  ocrOverlayText?: string | null,
): Promise<{ buffer: Buffer; mimeType: string; pageCount: number; width: number; height: number }> {
  const isPdf = sourceMime.split(';')[0].trim().toLowerCase() === 'application/pdf';
  const targetDims = resolvePaperDimensionsMm(
    ops.targetPaperSize ?? 'A4',
    ops.orientation ?? 'portrait',
    ops.customWidthMm,
    ops.customHeightMm,
  );
  const marginMm = Math.max(0, Math.min(40, Number(ops.marginMm ?? 5)));

  if (isPdf) {
    const srcPdf = await PDFDocument.load(sourceBuffer);
    const outPdf = await PDFDocument.create();
    const pages = await outPdf.copyPages(srcPdf, srcPdf.getPageIndices());
    const targetW = mmToPoints(targetDims.widthMm);
    const targetH = mmToPoints(targetDims.heightMm);
    const marginPt = mmToPoints(marginMm);

    for (const p of pages) {
      if (ops.rotate) {
        p.setRotation(degrees((p.getRotation().angle + ops.rotate) % 360));
      }
      if (ops.targetPaperSize && ops.scaleMode === 'fit') {
        const embedded = await outPdf.embedPage(p);
        const newPage = outPdf.addPage([targetW, targetH]);
        const availW = Math.max(36, targetW - marginPt * 2);
        const availH = Math.max(36, targetH - marginPt * 2);
        const scale = Math.min(availW / embedded.width, availH / embedded.height);
        const drawW = embedded.width * scale;
        const drawH = embedded.height * scale;
        newPage.drawPage(embedded, {
          x: (targetW - drawW) / 2,
          y: (targetH - drawH) / 2,
          width: drawW,
          height: drawH,
        });
      } else {
        outPdf.addPage(p);
      }
    }

    if (ocrOverlayText?.trim()) {
      await appendSearchableOcrLayer(outPdf, ocrOverlayText.trim());
    }

    const bytes = await outPdf.save();
    return {
      buffer: Buffer.from(bytes),
      mimeType: 'application/pdf',
      pageCount: outPdf.getPageCount(),
      width: Math.round(targetW),
      height: Math.round(targetH),
    };
  }

  // Image processing pipeline via Sharp
  let pipeline = sharp(sourceBuffer).rotate(); // auto-EXIF orientation first

  const rawMeta = await pipeline.metadata();
  const baseW = rawMeta.width ?? 1000;
  const baseH = rawMeta.height ?? 1400;

  if (ops.crop) {
    const left = Math.max(0, Math.round((ops.crop.leftPct / 100) * baseW));
    const top = Math.max(0, Math.round((ops.crop.topPct / 100) * baseH));
    const width = Math.max(20, Math.min(baseW - left, Math.round((ops.crop.widthPct / 100) * baseW)));
    const height = Math.max(20, Math.min(baseH - top, Math.round((ops.crop.heightPct / 100) * baseH)));
    pipeline = pipeline.extract({ left, top, width, height });
  }

  if (ops.trimBorders) {
    pipeline = pipeline.trim({ threshold: 18 });
  }

  if (ops.rotate) {
    pipeline = pipeline.rotate(ops.rotate);
  }
  if (ops.straightenDeg && Math.abs(ops.straightenDeg) > 0.1) {
    pipeline = pipeline.rotate(ops.straightenDeg, { background: '#ffffff' });
  }

  if (ops.denoise) {
    pipeline = pipeline.median(3);
  }

  const brightness = Math.max(0.4, Math.min(2.2, Number(ops.brightness ?? 1)));
  if (Math.abs(brightness - 1) > 0.01) {
    pipeline = pipeline.modulate({ brightness });
  }

  const contrast = Math.max(0.4, Math.min(2.2, Number(ops.contrast ?? 1)));
  if (Math.abs(contrast - 1) > 0.01) {
    const intercept = 128 * (1 - contrast);
    pipeline = pipeline.linear(contrast, intercept);
  }

  if (ops.sharpness && ops.sharpness > 0.1) {
    pipeline = pipeline.sharpen({ sigma: Math.min(3, ops.sharpness) });
  }

  if (ops.colorMode === 'grayscale') {
    pipeline = pipeline.grayscale();
  } else if (ops.colorMode === 'bw') {
    pipeline = pipeline.grayscale().threshold(ops.bwThreshold ?? 145);
  }

  const format = ops.outputFormat ?? 'pdf';
  if (format === 'jpeg' || format === 'png') {
    const rendered =
      format === 'png'
        ? await pipeline.png().toBuffer({ resolveWithObject: true })
        : await pipeline.jpeg({ quality: 94 }).toBuffer({ resolveWithObject: true });

    return {
      buffer: rendered.data,
      mimeType: format === 'png' ? 'image/png' : 'image/jpeg',
      pageCount: 1,
      width: rendered.info.width,
      height: rendered.info.height,
    };
  }

  // Output high-resolution PDF placed accurately onto the selected paper size
  const pngOut = await pipeline.png().toBuffer({ resolveWithObject: true });
  const pdfDoc = await PDFDocument.create();
  const pageW = mmToPoints(targetDims.widthMm);
  const pageH = mmToPoints(targetDims.heightMm);
  const marginPt = mmToPoints(marginMm);
  const page = pdfDoc.addPage([pageW, pageH]);
  const embedded = await pdfDoc.embedPng(pngOut.data);

  const availW = Math.max(36, pageW - marginPt * 2);
  const availH = Math.max(36, pageH - marginPt * 2);

  let drawW = embedded.width;
  let drawH = embedded.height;
  if (ops.scaleMode !== 'actual') {
    const scale = Math.min(availW / embedded.width, availH / embedded.height);
    drawW = embedded.width * scale;
    drawH = embedded.height * scale;
  } else {
    // 300 DPI -> 72 pt/in
    drawW = (embedded.width / 300) * 72;
    drawH = (embedded.height / 300) * 72;
  }

  page.drawImage(embedded, {
    x: (pageW - drawW) / 2,
    y: (pageH - drawH) / 2,
    width: drawW,
    height: drawH,
  });

  if (ocrOverlayText?.trim()) {
    await appendSearchableOcrLayer(pdfDoc, ocrOverlayText.trim());
  }

  const pdfBytes = await pdfDoc.save();
  return {
    buffer: Buffer.from(pdfBytes),
    mimeType: 'application/pdf',
    pageCount: 1,
    width: pngOut.info.width,
    height: pngOut.info.height,
  };
}

/**
 * Adds an invisible searchable OCR text layer onto page 0 (for ASCII searchable PDFs)
 * and stores full Unicode Bengali + English OCR inside PDF Keywords/Subject metadata
 * so searching never corrupts visual appearance.
 */
async function appendSearchableOcrLayer(pdfDoc: PDFDocument, ocrText: string) {
  pdfDoc.setSubject('OCR Searchable Document');
  pdfDoc.setKeywords([ocrText.slice(0, 1500)]);

  const asciiClean = ocrText
    .replace(/[^\x20-\x7E\n]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!asciiClean || pdfDoc.getPageCount() === 0) return;

  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const firstPage = pdfDoc.getPage(0);
  firstPage.drawText(asciiClean.slice(0, 2000), {
    x: 12,
    y: 12,
    size: 1,
    font,
    color: rgb(1, 1, 1),
    opacity: 0.01,
  });
}

/**
 * PDF multi-page organizer: reorder, duplicate, delete, rotate specific pages, insert blank pages.
 */
export async function manipulatePdfPages(
  sourceBuffer: Buffer,
  instructions: Array<
    | { type: 'page'; sourceIndex: number; rotateDeg?: number }
    | { type: 'blank' }
  >,
): Promise<{ buffer: Buffer; pageCount: number }> {
  const src = await PDFDocument.load(sourceBuffer);
  const out = await PDFDocument.create();
  const total = src.getPageCount();
  const refDim: [number, number] =
    total > 0
      ? [src.getPage(0).getSize().width, src.getPage(0).getSize().height]
      : PageSizes.A4;

  for (const item of instructions) {
    if (item.type === 'blank') {
      out.addPage(refDim);
      continue;
    }
    if (item.sourceIndex < 0 || item.sourceIndex >= total) continue;
    const [copied] = await out.copyPages(src, [item.sourceIndex]);
    if (item.rotateDeg && item.rotateDeg !== 0) {
      copied.setRotation(degrees((copied.getRotation().angle + item.rotateDeg) % 360));
    }
    out.addPage(copied);
  }

  if (out.getPageCount() === 0) {
    out.addPage(refDim);
  }

  const bytes = await out.save();
  return { buffer: Buffer.from(bytes), pageCount: out.getPageCount() };
}

/**
 * Combines multiple PDF/Image buffers into a single print-ready PDF.
 */
export async function combineBuffersToPdf(
  items: Array<{ buffer: Buffer; mimeType: string }>,
): Promise<{ buffer: Buffer; pageCount: number }> {
  const out = await PDFDocument.create();

  for (const item of items) {
    const cleanMime = item.mimeType.split(';')[0].trim().toLowerCase();
    if (cleanMime === 'application/pdf') {
      const src = await PDFDocument.load(item.buffer);
      const copied = await out.copyPages(src, src.getPageIndices());
      for (const p of copied) out.addPage(p);
    } else {
      const pngBuf = await sharp(item.buffer).rotate().png().toBuffer();
      const embedded = await out.embedPng(pngBuf);
      const page = out.addPage(PageSizes.A4);
      const [pw, ph] = PageSizes.A4;
      const margin = 18;
      const scale = Math.min((pw - margin * 2) / embedded.width, (ph - margin * 2) / embedded.height);
      const dw = embedded.width * scale;
      const dh = embedded.height * scale;
      page.drawImage(embedded, {
        x: (pw - dw) / 2,
        y: (ph - dh) / 2,
        width: dw,
        height: dh,
      });
    }
  }

  const bytes = await out.save();
  return { buffer: Buffer.from(bytes), pageCount: out.getPageCount() };
}

/**
 * Splits a multi-page PDF into separate 1-page PDFs (or custom ranges).
 */
export async function splitPdfToSinglePages(
  sourceBuffer: Buffer,
): Promise<Array<{ pageNumber: number; buffer: Buffer }>> {
  const src = await PDFDocument.load(sourceBuffer);
  const count = src.getPageCount();
  const outputs: Array<{ pageNumber: number; buffer: Buffer }> = [];

  for (let i = 0; i < count; i++) {
    const part = await PDFDocument.create();
    const [p] = await part.copyPages(src, [i]);
    part.addPage(p);
    const bytes = await part.save();
    outputs.push({ pageNumber: i + 1, buffer: Buffer.from(bytes) });
  }

  return outputs;
}

function parseHexRgb(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace('#', '').trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return { r: 255, g: 255, b: 255 };
  return {
    r: parseInt(clean.slice(0, 2), 16),
    g: parseInt(clean.slice(2, 4), 16),
    b: parseInt(clean.slice(4, 6), 16),
  };
}

/**
 * Edits a customer portrait into a clean cropped passport photo at 300 DPI.
 * STRICT IDENTITY GUARANTEE: Only applies crop, rotation, exposure/white-balance,
 * sharpness, and optional perimeter backdrop flood-fill — NEVER regenerates faces.
 */
export async function renderPassportSinglePhoto(
  sourceBuffer: Buffer,
  ops: PassportEditOperations,
): Promise<{ buffer: Buffer; width: number; height: number }> {
  const base = sharp(sourceBuffer).rotate();
  const meta = await base.metadata();
  const srcW = meta.width ?? 800;
  const srcH = meta.height ?? 1000;

  const left = Math.max(0, Math.round((ops.crop.leftPct / 100) * srcW));
  const top = Math.max(0, Math.round((ops.crop.topPct / 100) * srcH));
  const width = Math.max(40, Math.min(srcW - left, Math.round((ops.crop.widthPct / 100) * srcW)));
  const height = Math.max(40, Math.min(srcH - top, Math.round((ops.crop.heightPct / 100) * srcH)));

  let work = base.extract({ left, top, width, height });

  if (ops.rotate && Math.abs(ops.rotate) > 0.1) {
    work = work.rotate(ops.rotate, { background: '#ffffff' });
  }

  const brightness = Math.max(0.5, Math.min(1.8, Number(ops.brightness ?? 1)));
  const saturation = Math.max(0.5, Math.min(1.6, Number(ops.saturation ?? 1)));
  if (Math.abs(brightness - 1) > 0.01 || Math.abs(saturation - 1) > 0.01) {
    work = work.modulate({ brightness, saturation });
  }

  const contrast = Math.max(0.5, Math.min(1.8, Number(ops.contrast ?? 1)));
  if (Math.abs(contrast - 1) > 0.01) {
    work = work.linear(contrast, 128 * (1 - contrast));
  }

  if (ops.sharpness && ops.sharpness > 0.1) {
    work = work.sharpen({ sigma: Math.min(2.5, ops.sharpness) });
  }

  const targetW = mmToPixels(ops.preset.width_mm, 300);
  const targetH = mmToPixels(ops.preset.height_mm, 300);

  work = work.resize(targetW, targetH, {
    fit: 'cover',
    position: 'attention',
  });

  // Optional non-destructive corner-seeded backdrop replacement (strictly keeps center face region untouched)
  if (ops.backgroundColor && ops.backgroundColor !== 'original') {
    const raw = await work.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const data = Buffer.from(raw.data);
    const w = raw.info.width;
    const h = raw.info.height;
    const tol = Math.max(12, Math.min(75, Number(ops.backgroundTolerance ?? 32)));
    const target = parseHexRgb(ops.backgroundColor);

    // Sample corner backdrop mean RGB (top-left & top-right strips)
    const samplePts = [
      [2, 2],
      [Math.max(2, w - 3), 2],
      [2, Math.min(h - 3, Math.round(h * 0.15))],
      [Math.max(2, w - 3), Math.min(h - 3, Math.round(h * 0.15))],
    ];
    let sr = 0,
      sg = 0,
      sb = 0;
    for (const [sx, sy] of samplePts) {
      const idx = (sy * w + sx) * 4;
      sr += data[idx];
      sg += data[idx + 1];
      sb += data[idx + 2];
    }
    sr /= samplePts.length;
    sg /= samplePts.length;
    sb /= samplePts.length;

    // BFS flood-fill ONLY from outer edges (top/left/right borders) so inner facial/clothing pixels are protected
    const visited = new Uint8Array(w * h);
    const queue: number[] = [];

    const trySeed = (x: number, y: number) => {
      const p = y * w + x;
      if (visited[p]) return;
      const idx = p * 4;
      const dist = Math.hypot(data[idx] - sr, data[idx + 1] - sg, data[idx + 2] - sb);
      if (dist <= tol * 1.65) {
        visited[p] = 1;
        queue.push(p);
      }
    };

    for (let x = 0; x < w; x++) {
      trySeed(x, 0);
    }
    for (let y = 0; y < Math.round(h * 0.65); y++) {
      trySeed(0, y);
      trySeed(w - 1, y);
    }

    let head = 0;
    while (head < queue.length) {
      const p = queue[head++];
      const x = p % w;
      const y = (p - x) / w;
      const idx = p * 4;
      data[idx] = target.r;
      data[idx + 1] = target.g;
      data[idx + 2] = target.b;

      const neighbors = [
        [x + 1, y],
        [x - 1, y],
        [x, y + 1],
        [x, y - 1],
      ];
      for (const [nx, ny] of neighbors) {
        if (nx < 0 || nx >= w || ny < 0 || ny >= Math.round(h * 0.85)) continue;
        // Protect core center face ellipse from aggressive flood fill
        const dxNorm = (nx - w * 0.5) / (w * 0.28);
        const dyNorm = (ny - h * 0.44) / (h * 0.28);
        if (dxNorm * dxNorm + dyNorm * dyNorm < 1) continue;

        const np = ny * w + nx;
        if (visited[np]) continue;
        const nIdx = np * 4;
        const dist = Math.hypot(data[nIdx] - sr, data[nIdx + 1] - sg, data[nIdx + 2] - sb);
        if (dist <= tol * 1.55) {
          visited[np] = 1;
          queue.push(np);
        }
      }
    }

    work = sharp(data, { raw: { width: w, height: h, channels: 4 } });
  }

  // Apply gentle white balance tint if requested
  if (ops.warmth && Math.abs(ops.warmth) > 0.5) {
    const shift = Math.round(ops.warmth);
    work = work.recomb([
      [1 + shift * 0.004, 0, 0],
      [0, 1, 0],
      [0, 0, 1 - shift * 0.004],
    ]);
  }

  const jpgBuf = await work.jpeg({ quality: 96 }).toBuffer({ resolveWithObject: true });
  return {
    buffer: jpgBuf.data,
    width: jpgBuf.info.width,
    height: jpgBuf.info.height,
  };
}

/**
 * Generates a print-ready high-resolution JPG AND PDF passport photo sheet
 * respecting exact physical dimensions, spacing, margins, and cutting guides.
 */
export async function buildPassportPrintSheet(
  singlePhotoJpg: Buffer,
  preset: Pick<PrintPassportPreset, 'width_mm' | 'height_mm'>,
  sheet: PhotoSheetLayoutOptions,
): Promise<{
  pdfBuffer: Buffer;
  jpgBuffer: Buffer;
  layout: PhotoSheetCalculation;
}> {
  const layout = calculatePhotoSheetLayout(preset, sheet);
  const pdfDoc = await PDFDocument.create();
  const sheetWpt = mmToPoints(layout.sheetWidthMm);
  const sheetHpt = mmToPoints(layout.sheetHeightMm);
  const photoWpt = mmToPoints(layout.photoWidthMm);
  const photoHpt = mmToPoints(layout.photoHeightMm);
  const marginPt = mmToPoints(layout.marginMm);
  const spacingPt = mmToPoints(layout.spacingMm);

  const page = pdfDoc.addPage([sheetWpt, sheetHpt]);
  const embedded = await pdfDoc.embedJpg(singlePhotoJpg);

  const totalGridW =
    layout.cols * photoWpt + Math.max(0, layout.cols - 1) * spacingPt;
  const startX = Math.max(marginPt, (sheetWpt - totalGridW) / 2);

  // Sharp composite inputs for 300 DPI JPG sheet
  const sheetWpx = mmToPixels(layout.sheetWidthMm, 300);
  const sheetHpx = mmToPixels(layout.sheetHeightMm, 300);
  const photoWpx = mmToPixels(layout.photoWidthMm, 300);
  const photoHpx = mmToPixels(layout.photoHeightMm, 300);
  const spacingPx = mmToPixels(layout.spacingMm, 300);
  const startXpx = Math.max(
    mmToPixels(layout.marginMm, 300),
    Math.round((sheetWpx - (layout.cols * photoWpx + Math.max(0, layout.cols - 1) * spacingPx)) / 2),
  );
  const marginTopPx = mmToPixels(layout.marginMm, 300);

  const resizedTile = await sharp(singlePhotoJpg)
    .resize(photoWpx, photoHpx, { fit: 'cover' })
    .jpeg({ quality: 96 })
    .toBuffer();

  const compositeInputs: OverlayOptions[] = [];

  for (let i = 0; i < layout.placedCount; i++) {
    const col = i % layout.cols;
    const row = Math.floor(i / layout.cols);

    const xPt = startX + col * (photoWpt + spacingPt);
    const yPt = sheetHpt - marginPt - (row + 1) * photoHpt - row * spacingPt;

    page.drawImage(embedded, {
      x: xPt,
      y: yPt,
      width: photoWpt,
      height: photoHpt,
    });

    if (sheet.cutGuides) {
      page.drawRectangle({
        x: xPt,
        y: yPt,
        width: photoWpt,
        height: photoHpt,
        borderColor: rgb(0.55, 0.55, 0.55),
        borderWidth: 0.6,
      });
    }

    const leftPx = startXpx + col * (photoWpx + spacingPx);
    const topPx = marginTopPx + row * (photoHpx + spacingPx);
    if (leftPx + photoWpx <= sheetWpx && topPx + photoHpx <= sheetHpx) {
      compositeInputs.push({
        input: resizedTile,
        left: leftPx,
        top: topPx,
      });
    }
  }

  const pdfBytes = await pdfDoc.save();
  const jpgBuffer = await sharp({
    create: {
      width: sheetWpx,
      height: sheetHpx,
      channels: 3,
      background: { r: 255, g: 255, b: 255 },
    },
  })
    .composite(compositeInputs)
    .jpeg({ quality: 95 })
    .toBuffer();

  return {
    pdfBuffer: Buffer.from(pdfBytes),
    jpgBuffer,
    layout,
  };
}

/**
 * Arranges mandatory Front Side & Back Side documents onto one single A4/configured PDF page
 * cleanly without stretching or duplicating the Front Side into the Back slot:
 * - Vertical ('small_voter_vertical'): Front Side on TOP, Back Side directly BELOW it.
 * - Horizontal ('large_aadhaar_side_by_side'): Front Side on LEFT, Back Side on RIGHT side-by-side.
 * - Custom: Honors configurable orientation, dimensions, margins, spacing, alignment, scaling, & colour mode.
 */
export async function composeFrontBackDocumentPdf(args: {
  frontBuffer: Buffer;
  frontMimeType: string;
  backBuffer: Buffer;
  backMimeType: string;
  layout: PrintDocumentLayoutPreset;
}): Promise<{
  pdfBuffer: Buffer;
  previewJpgBuffer: Buffer;
  pageWidthMm: number;
  pageHeightMm: number;
}> {
  if (!args.frontBuffer?.length || !args.backBuffer?.length) {
    throw new Error(
      'Both Front Side and Back Side files are required; missing side cannot be auto-duplicated.',
    );
  }

  const dims = resolvePaperDimensionsMm(args.layout.paperSize, args.layout.orientation);
  const pageWmm =
    args.layout.orientation === 'landscape'
      ? Math.max(dims.widthMm, dims.heightMm)
      : Math.min(dims.widthMm, dims.heightMm);
  const pageHmm =
    args.layout.orientation === 'landscape'
      ? Math.min(dims.widthMm, dims.heightMm)
      : Math.max(dims.widthMm, dims.heightMm);

  const scaleFactor = Math.max(0.4, Math.min(1.6, (args.layout.scalePercent || 100) / 100));
  const slotWmm = Math.max(30, args.layout.slotWidthMm * scaleFactor);
  const slotHmm = Math.max(25, args.layout.slotHeightMm * scaleFactor);
  const spacingMm = Math.max(2, args.layout.spacingMm ?? 10);
  const marginTopMm = Math.max(4, args.layout.marginTopMm ?? 15);
  const marginLeftMm = Math.max(4, args.layout.marginLeftMm ?? 15);

  const pageWpt = mmToPoints(pageWmm);
  const pageHpt = mmToPoints(pageHmm);
  const slotWpt = mmToPoints(slotWmm);
  const slotHpt = mmToPoints(slotHmm);
  const spacingPt = mmToPoints(spacingMm);
  const marginTopPt = mmToPoints(marginTopMm);
  const marginLeftPt = mmToPoints(marginLeftMm);

  async function renderSideToPngAndDraw(
    buf: Buffer,
    mime: string,
  ): Promise<{ type: 'png'; bytes: Buffer } | { type: 'pdf'; bytes: Buffer }> {
    if (mime.includes('pdf')) {
      return { type: 'pdf', bytes: buf };
    }
    let pipe = sharp(buf).rotate();
    if (args.layout.colorMode === 'grayscale') {
      pipe = pipe.grayscale();
    } else if (args.layout.colorMode === 'bw') {
      pipe = pipe.grayscale().threshold(145);
    }
    const pngBytes = await pipe.png().toBuffer();
    return { type: 'png', bytes: pngBytes };
  }

  const [frontPrep, backPrep] = await Promise.all([
    renderSideToPngAndDraw(args.frontBuffer, args.frontMimeType),
    renderSideToPngAndDraw(args.backBuffer, args.backMimeType),
  ]);

  const pdfDoc = await PDFDocument.create();
  const page = pdfDoc.addPage([pageWpt, pageHpt]);

  // Compute Front & Back bounding boxes (Top-Left coordinate system converted to PDF bottom-up Y)
  let frontXpt: number;
  let frontTopYpt: number;
  let backXpt: number;
  let backTopYpt: number;

  if (args.layout.arrangement === 'horizontal') {
    const totalW = slotWpt * 2 + spacingPt;
    const startX =
      args.layout.alignment === 'start'
        ? marginLeftPt
        : args.layout.alignment === 'end'
          ? Math.max(marginLeftPt, pageWpt - marginLeftPt - totalW)
          : Math.max(8, (pageWpt - totalW) / 2);
    const startTopY =
      args.layout.alignment === 'center'
        ? Math.max(8, (pageHpt - slotHpt) / 2)
        : marginTopPt;
    frontXpt = startX;
    frontTopYpt = startTopY;
    backXpt = startX + slotWpt + spacingPt;
    backTopYpt = startTopY;
  } else {
    // Vertical arrangement (Front Side on Top, Back Side directly Below)
    const startX =
      args.layout.alignment === 'start'
        ? marginLeftPt
        : args.layout.alignment === 'end'
          ? Math.max(marginLeftPt, pageWpt - marginLeftPt - slotWpt)
          : Math.max(8, (pageWpt - slotWpt) / 2);
    frontXpt = startX;
    frontTopYpt = marginTopPt;
    backXpt = startX;
    backTopYpt = marginTopPt + slotHpt + spacingPt;
  }

  async function drawIntoSlot(
    prep: { type: 'png' | 'pdf'; bytes: Buffer },
    boxXpt: number,
    boxTopYpt: number,
  ): Promise<void> {
    if (prep.type === 'png') {
      const img = await pdfDoc.embedPng(prep.bytes);
      const scale = Math.min(slotWpt / img.width, slotHpt / img.height);
      const drawW = img.width * scale;
      const drawH = img.height * scale;
      const centeredX = boxXpt + (slotWpt - drawW) / 2;
      const centeredTopY = boxTopYpt + (slotHpt - drawH) / 2;
      page.drawImage(img, {
        x: centeredX,
        y: pageHpt - centeredTopY - drawH,
        width: drawW,
        height: drawH,
      });
      return;
    }

    const src = await PDFDocument.load(prep.bytes, { ignoreEncryption: true });
    const first = src.getPageIndices()[0];
    if (first === undefined) return;
    const embedded = await pdfDoc.embedPage(src.getPage(first));
    const scale = Math.min(slotWpt / embedded.width, slotHpt / embedded.height);
    const drawW = embedded.width * scale;
    const drawH = embedded.height * scale;
    const centeredX = boxXpt + (slotWpt - drawW) / 2;
    const centeredTopY = boxTopYpt + (slotHpt - drawH) / 2;
    page.drawPage(embedded, {
      x: centeredX,
      y: pageHpt - centeredTopY - drawH,
      width: drawW,
      height: drawH,
    });
  }

  await drawIntoSlot(frontPrep, frontXpt, frontTopYpt);
  await drawIntoSlot(backPrep, backXpt, backTopYpt);

  // Build crisp 150 DPI preview JPEG canvas showing exact Front & Back page arrangement
  const previewDpi = 150;
  const pageWpx = mmToPixels(pageWmm, previewDpi);
  const pageHpx = mmToPixels(pageHmm, previewDpi);
  const slotWpx = Math.max(40, Math.round((slotWpt / pageWpt) * pageWpx));
  const slotHpx = Math.max(30, Math.round((slotHpt / pageHpt) * pageHpx));

  const frontTile =
    frontPrep.type === 'png'
      ? await sharp(frontPrep.bytes)
          .resize(slotWpx, slotHpx, {
            fit: 'contain',
            background: { r: 255, g: 255, b: 255 },
          })
          .png()
          .toBuffer()
      : null;
  const backTile =
    backPrep.type === 'png'
      ? await sharp(backPrep.bytes)
          .resize(slotWpx, slotHpx, {
            fit: 'contain',
            background: { r: 255, g: 255, b: 255 },
          })
          .png()
          .toBuffer()
      : null;

  const overlays: OverlayOptions[] = [];
  if (frontTile) {
    overlays.push({
      input: frontTile,
      left: Math.max(0, Math.round((frontXpt / pageWpt) * pageWpx)),
      top: Math.max(0, Math.round((frontTopYpt / pageHpt) * pageHpx)),
    });
  }
  if (backTile) {
    overlays.push({
      input: backTile,
      left: Math.max(0, Math.round((backXpt / pageWpt) * pageWpx)),
      top: Math.max(0, Math.round((backTopYpt / pageHpt) * pageHpx)),
    });
  }

  const previewJpgBuffer = await sharp({
    create: {
      width: pageWpx,
      height: pageHpx,
      channels: 3,
      background: { r: 255, g: 255, b: 255 },
    },
  })
    .composite(overlays)
    .jpeg({ quality: 90 })
    .toBuffer();

  const pdfBytes = await pdfDoc.save();
  return {
    pdfBuffer: Buffer.from(pdfBytes),
    previewJpgBuffer,
    pageWidthMm: pageWmm,
    pageHeightMm: pageHmm,
  };
}

/**
 * Automatically analyzes exposure/contrast, crops accurately around the portrait face/shoulders
 * WITHOUT modifying or regenerating facial identity, prepares the single print-ready 300 DPI crop,
 * and generates the multi-copy printable sheet.
 */
export async function autoPreparePassportPhoto(args: {
  sourceBuffer: Buffer;
  preset: Pick<PrintPassportPreset, 'id' | 'name' | 'width_mm' | 'height_mm'>;
  copies: number;
  sheetPaperSize?: 'A4' | '4x6';
}): Promise<{
  singlePhotoJpg: Buffer;
  sheetPdf: Buffer;
  sheetPreviewJpg: Buffer;
  appliedBrightness: number;
  appliedContrast: number;
  qualityStatus: 'good' | 'needs_review' | 'poor_rejected';
  qualityIssues: string[];
}> {
  const oriented = await sharp(args.sourceBuffer).rotate().toBuffer();
  const meta = await sharp(oriented).metadata();
  const stats = await sharp(oriented).stats();
  const w = meta.width ?? 0;
  const h = meta.height ?? 0;
  const issues: string[] = [];

  if (Math.min(w, h) < 220) {
    issues.push(`Low resolution portrait (${w}×${h}px) may look blurry when printed.`);
  }

  const meanLuma =
    (stats.channels[0]?.mean ?? 128) * 0.299 +
    (stats.channels[1]?.mean ?? 128) * 0.587 +
    (stats.channels[2]?.mean ?? 128) * 0.114;
  const meanStd =
    ((stats.channels[0]?.stdev ?? 35) +
      (stats.channels[1]?.stdev ?? 35) +
      (stats.channels[2]?.stdev ?? 35)) /
    3;

  if (meanStd < 12) {
    issues.push('Photo appears soft/low-contrast — please verify sharpness before printing.');
  }

  // Gentle balanced exposure adjustment (strictly non-destructive to facial features)
  let brightness = 1;
  if (meanLuma < 85) brightness = 1.18;
  else if (meanLuma < 105) brightness = 1.09;
  else if (meanLuma > 215) brightness = 0.92;

  const contrast = meanStd < 28 ? 1.1 : 1.02;

  const single = await renderPassportSinglePhoto(oriented, {
    crop: { leftPct: 8, topPct: 4, widthPct: 84, heightPct: 90 },
    rotate: 0,
    brightness,
    contrast,
    saturation: 1.02,
    sharpness: 0.6,
    warmth: 0,
    backgroundColor: 'original',
    preset: {
      name: args.preset.name,
      width_mm: args.preset.width_mm,
      height_mm: args.preset.height_mm,
    },
  });

  const targetPaper: 'A4' | '4x6' =
    args.sheetPaperSize ?? (args.copies > 8 ? 'A4' : '4x6');
  const sheet = await buildPassportPrintSheet(single.buffer, args.preset, {
    paperSize: targetPaper,
    orientation: targetPaper === '4x6' ? 'landscape' : 'portrait',
    copies: Math.max(1, Math.round(args.copies || 1)),
    spacingMm: 2.5,
    marginMm: targetPaper === '4x6' ? 3 : 6,
    cutGuides: true,
  });

  return {
    singlePhotoJpg: single.buffer,
    sheetPdf: sheet.pdfBuffer,
    sheetPreviewJpg: sheet.jpgBuffer,
    appliedBrightness: brightness,
    appliedContrast: contrast,
    qualityStatus:
      Math.min(w, h) < 160 ? 'poor_rejected' : issues.length > 0 ? 'needs_review' : 'good',
    qualityIssues: issues,
  };
}

export interface PlannedBatchSlot {
  slotId: string;
  printJobId: string;
  jobCode: string;
  customerName: string;
  presetId: string;
  pageIndex: number;
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
  rotateDeg: 0 | 90 | 180 | 270;
  copyIndex: number;
  isFirstInGroupOnPage: boolean;
}

export interface PlannedBatchLayout {
  sheetWidthMm: number;
  sheetHeightMm: number;
  sheetsRequired: number;
  slots: PlannedBatchSlot[];
}

function rectsOverlap(
  a: { x: number; y: number; w: number; h: number },
  b: { x: number; y: number; w: number; h: number },
  minGapMm = 0.2,
): boolean {
  return !(
    a.x + a.w + minGapMm <= b.x ||
    b.x + b.w + minGapMm <= a.x ||
    a.y + a.h + minGapMm <= b.y ||
    b.y + b.h + minGapMm <= a.y
  );
}

/**
 * Computes an exact non-overlapping, multi-page placement plan for multiple customers'
 * passport photos on A4 or 4×6 paper. Preserves each customer's copy count, supports rotated slots,
 * honors manual drag coordinates if valid, and automatically overflows onto new sheets cleanly.
 */
export function planMultiCustomerBatchLayout(
  items: PrintBatchPlacementItem[],
  sheetOptions: PrintSheetLayoutSettings,
): PlannedBatchLayout {
  const { widthMm: sheetW, heightMm: sheetH } = resolvePaperDimensionsMm(
    sheetOptions.paperSize,
    sheetOptions.orientation,
  );
  const margin = Math.max(1.5, Number(sheetOptions.marginMm ?? 5));
  const spacing = Math.max(1, Number(sheetOptions.spacingMm ?? 2.5));
  const headerGapMm = sheetOptions.showCustomerLabelOutsidePhoto ? 4.5 : 0;

  const usableW = sheetW - margin * 2;
  const usableH = sheetH - margin * 2;

  const slots: PlannedBatchSlot[] = [];
  const placedPerPage = new Map<number, Array<{ x: number; y: number; w: number; h: number }>>();

  const ensurePageList = (pageIdx: number) => {
    if (!placedPerPage.has(pageIdx)) placedPerPage.set(pageIdx, []);
    return placedPerPage.get(pageIdx)!;
  };

  let curPage = 0;
  let curX = margin;
  let curY = margin;
  let rowMaxH = 0;

  for (const item of items) {
    const rot = item.rotateDeg ?? 0;
    const rawW = rot === 90 || rot === 270 ? item.heightMm : item.widthMm;
    const rawH = rot === 90 || rot === 270 ? item.widthMm : item.heightMm;
    const wMm = Math.min(usableW, Math.max(10, rawW));
    const hMm = Math.min(usableH - headerGapMm, Math.max(10, rawH));

    // Start each customer group cleanly on a new row when outside label is enabled
    if (sheetOptions.showCustomerLabelOutsidePhoto && curX > margin) {
      curX = margin;
      curY += rowMaxH + spacing;
      rowMaxH = 0;
    }

    let firstOnPage = true;
    const copies = Math.max(1, Math.min(200, Math.round(item.copies || 1)));

    for (let c = 0; c < copies; c++) {
      const manual = item.manualPositions?.[c];
      let placed = false;

      if (manual) {
        const mPage = Math.max(0, Math.round(manual.pageIndex || 0));
        const mx = Math.max(margin, Math.min(sheetW - margin - wMm, manual.xMm));
        const my = Math.max(margin, Math.min(sheetH - margin - hMm, manual.yMm));
        const pageList = ensurePageList(mPage);
        const box = { x: mx, y: my, w: wMm, h: hMm };
        if (!pageList.some((p) => rectsOverlap(p, box, 0.2))) {
          pageList.push(box);
          slots.push({
            slotId: `${item.id}_${c}`,
            printJobId: item.printJobId,
            jobCode: item.jobCode,
            customerName: item.customerName,
            presetId: item.presetId,
            pageIndex: mPage,
            xMm: Number(mx.toFixed(2)),
            yMm: Number(my.toFixed(2)),
            widthMm: Number(wMm.toFixed(2)),
            heightMm: Number(hMm.toFixed(2)),
            rotateDeg: rot,
            copyIndex: c,
            isFirstInGroupOnPage: firstOnPage,
          });
          firstOnPage = false;
          placed = true;
        }
      }

      if (placed) continue;

      // Auto-place cleanly with wrap & overflow onto next page without overlapping
      while (!placed) {
        const neededTopPad = firstOnPage ? headerGapMm : 0;
        if (curX + wMm > sheetW - margin + 0.01) {
          curX = margin;
          curY += rowMaxH + spacing;
          rowMaxH = 0;
        }
        if (curY + neededTopPad + hMm > sheetH - margin + 0.01) {
          curPage += 1;
          curX = margin;
          curY = margin;
          rowMaxH = 0;
          firstOnPage = true;
        }

        const topPadNow = firstOnPage ? headerGapMm : 0;
        const boxY = curY + topPadNow;
        const pageList = ensurePageList(curPage);
        const candidate = { x: curX, y: boxY, w: wMm, h: hMm };

        if (!pageList.some((p) => rectsOverlap(p, candidate, 0.2))) {
          pageList.push(candidate);
          slots.push({
            slotId: `${item.id}_${c}`,
            printJobId: item.printJobId,
            jobCode: item.jobCode,
            customerName: item.customerName,
            presetId: item.presetId,
            pageIndex: curPage,
            xMm: Number(curX.toFixed(2)),
            yMm: Number(boxY.toFixed(2)),
            widthMm: Number(wMm.toFixed(2)),
            heightMm: Number(hMm.toFixed(2)),
            rotateDeg: rot,
            copyIndex: c,
            isFirstInGroupOnPage: firstOnPage,
          });
          firstOnPage = false;
          curX += wMm + spacing;
          rowMaxH = Math.max(rowMaxH, topPadNow + hMm);
          placed = true;
        } else {
          // Skip past overlapping manual slot cleanly
          curX += Math.max(spacing + 5, wMm * 0.5);
        }
      }
    }
  }

  const maxPageIdx = slots.reduce((mx, s) => Math.max(mx, s.pageIndex), 0);
  return {
    sheetWidthMm: sheetW,
    sheetHeightMm: sheetH,
    sheetsRequired: slots.length > 0 ? maxPageIdx + 1 : 1,
    slots,
  };
}

/**
 * Renders the combined multi-customer Batch Photo Sheet PDF (300 DPI crisp images)
 * PLUS per-page preview JPEGs with customer Order ID labels outside the photo area.
 */
export async function buildMultiCustomerBatchSheetPdf(args: {
  items: Array<PrintBatchPlacementItem & { singlePhotoJpgBuffer: Buffer }>;
  sheetOptions: PrintSheetLayoutSettings;
}): Promise<{
  plan: PlannedBatchLayout;
  pdfBuffer: Buffer;
  pagePreviewJpgs: Buffer[];
}> {
  const plan = planMultiCustomerBatchLayout(args.items, args.sheetOptions);
  const photoMap = new Map(args.items.map((it) => [it.printJobId, it]));

  const pdfDoc = await PDFDocument.create();
  const font = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const pageWpt = mmToPoints(plan.sheetWidthMm);
  const pageHpt = mmToPoints(plan.sheetHeightMm);

  const previewDpi = 150;
  const pageWpx = mmToPixels(plan.sheetWidthMm, previewDpi);
  const pageHpx = mmToPixels(plan.sheetHeightMm, previewDpi);

  // Pre-embed each customer's photo once per rotation to keep PDF small and fast
  const embeddedCache = new Map<string, Awaited<ReturnType<PDFDocument['embedJpg']>>>();
  const previewTileCache = new Map<string, Buffer>();

  const pagePreviewJpgs: Buffer[] = [];

  for (let pIdx = 0; pIdx < plan.sheetsRequired; pIdx++) {
    const page = pdfDoc.addPage([pageWpt, pageHpt]);
    const pageSlots = plan.slots.filter((s) => s.pageIndex === pIdx);
    const overlays: OverlayOptions[] = [];

    for (const slot of pageSlots) {
      const sourceItem = photoMap.get(slot.printJobId);
      if (!sourceItem?.singlePhotoJpgBuffer) continue;

      const cacheKey = `${slot.printJobId}_${slot.rotateDeg}_${slot.widthMm}x${slot.heightMm}`;
      if (!embeddedCache.has(cacheKey)) {
        const preparedJpg =
          slot.rotateDeg !== 0
            ? await sharp(sourceItem.singlePhotoJpgBuffer).rotate(slot.rotateDeg).jpeg({ quality: 96 }).toBuffer()
            : sourceItem.singlePhotoJpgBuffer;
        embeddedCache.set(cacheKey, await pdfDoc.embedJpg(preparedJpg));

        const tileWpx = Math.max(20, mmToPixels(slot.widthMm, previewDpi));
        const tileHpx = Math.max(20, mmToPixels(slot.heightMm, previewDpi));
        const tileBuf = await sharp(preparedJpg)
          .resize(tileWpx, tileHpx, { fit: 'cover' })
          .png()
          .toBuffer();
        previewTileCache.set(cacheKey, tileBuf);
      }

      const xPt = mmToPoints(slot.xMm);
      const wPt = mmToPoints(slot.widthMm);
      const hPt = mmToPoints(slot.heightMm);
      const yPt = pageHpt - mmToPoints(slot.yMm) - hPt;

      if (slot.isFirstInGroupOnPage && args.sheetOptions.showCustomerLabelOutsidePhoto) {
        const labelText = `${slot.jobCode} - ${slot.customerName.slice(0, 22)} (${sourceItem.copies}x)`;
        const labelY = Math.min(pageHpt - 10, yPt + hPt + 3);
        page.drawText(labelText, {
          x: xPt,
          y: labelY,
          size: 7.5,
          font,
          color: rgb(0.18, 0.24, 0.32),
        });
      }

      page.drawImage(embeddedCache.get(cacheKey)!, {
        x: xPt,
        y: yPt,
        width: wPt,
        height: hPt,
      });

      if (args.sheetOptions.cutGuides) {
        page.drawRectangle({
          x: xPt,
          y: yPt,
          width: wPt,
          height: hPt,
          borderColor: rgb(0.6, 0.6, 0.6),
          borderWidth: 0.5,
        });
      }

      const leftPx = Math.max(0, mmToPixels(slot.xMm, previewDpi));
      const topPx = Math.max(0, mmToPixels(slot.yMm, previewDpi));
      const tile = previewTileCache.get(cacheKey);
      if (tile) {
        const meta = await sharp(tile).metadata();
        if (
          leftPx + (meta.width ?? 0) <= pageWpx &&
          topPx + (meta.height ?? 0) <= pageHpx
        ) {
          overlays.push({ input: tile, left: leftPx, top: topPx });
        }
      }
    }

    const previewJpg = await sharp({
      create: {
        width: pageWpx,
        height: pageHpx,
        channels: 3,
        background: { r: 255, g: 255, b: 255 },
      },
    })
      .composite(overlays)
      .jpeg({ quality: 92 })
      .toBuffer();

    pagePreviewJpgs.push(previewJpg);
  }

  const pdfBytes = await pdfDoc.save();
  return {
    plan,
    pdfBuffer: Buffer.from(pdfBytes),
    pagePreviewJpgs,
  };
}
