import type {
  PrintAgentRole,
  PrintPassportPreset,
  PrintSettingsRecord,
} from '@/types';

export const PRINT_STORAGE_BUCKET = 'print-studio-files';
export const PRINT_SIGNED_URL_TTL_SECONDS = 600; // 10 minutes short-lived URL

export const PAPER_SIZES_MM: Record<
  Exclude<PrintSettingsRecord['paper_size'], 'custom'>,
  { label: string; width_mm: number; height_mm: number }
> = {
  A4: { label: 'A4 (210 × 297 mm)', width_mm: 210, height_mm: 297 },
  A5: { label: 'A5 (148 × 210 mm)', width_mm: 148, height_mm: 210 },
  A3: { label: 'A3 (297 × 420 mm)', width_mm: 297, height_mm: 420 },
  Legal: { label: 'Legal (215.9 × 355.6 mm)', width_mm: 215.9, height_mm: 355.6 },
  Letter: { label: 'Letter (215.9 × 279.4 mm)', width_mm: 215.9, height_mm: 279.4 },
  '4x6': { label: '4×6 inch / 10×15 cm', width_mm: 101.6, height_mm: 152.4 },
  '5x7': { label: '5×7 inch (127 × 177.8 mm)', width_mm: 127, height_mm: 177.8 },
};

export function mmToPoints(mm: number): number {
  return (mm * 72) / 25.4;
}

export function mmToPixels(mm: number, dpi = 300): number {
  return Math.max(1, Math.round((mm * dpi) / 25.4));
}

export function unitToMm(value: number, unit: 'mm' | 'cm' | 'in'): number {
  if (unit === 'cm') return value * 10;
  if (unit === 'in') return value * 25.4;
  return value;
}

export const DEFAULT_PASSPORT_PRESETS: PrintPassportPreset[] = [
  {
    id: 'indian_passport_35x45',
    name: 'Indian Passport / Standard 35 × 45 mm',
    width_mm: 35,
    height_mm: 45,
    unit: 'mm',
    description: 'Editable preset — verify current embassy/Seva Kendra spec before final submission.',
  },
  {
    id: 'indian_passport_2x2',
    name: '2 × 2 inch (51 × 51 mm) Square Passport',
    width_mm: 50.8,
    height_mm: 50.8,
    unit: 'in',
    description: 'Used for OCI, US Visa, and configurable Indian Passport applications.',
  },
  {
    id: 'pan_card_25x35',
    name: 'PAN Card Photo (25 × 35 mm)',
    width_mm: 25,
    height_mm: 35,
    unit: 'mm',
    description: 'Standard NSDL / UTIITSL PAN application size (configurable).',
  },
  {
    id: 'stamp_size_20x25',
    name: 'Stamp Size Photo (20 × 25 mm)',
    width_mm: 20,
    height_mm: 25,
    unit: 'mm',
    description: 'Mini ID / form photo preset.',
  },
  {
    id: 'visa_35x45',
    name: 'Schengen / UK Visa (35 × 45 mm)',
    width_mm: 35,
    height_mm: 45,
    unit: 'mm',
    description: 'Editable visa preset — check country-specific background rules.',
  },
];

export const DEFAULT_PRINT_SETTINGS: Omit<PrintSettingsRecord, 'account_id'> = {
  printer_device_id: null,
  printer_name: '',
  paper_size: 'A4',
  custom_width_mm: null,
  custom_height_mm: null,
  paper_type: 'plain',
  orientation: 'portrait',
  color_mode: 'color',
  copies: 1,
  page_range: 'all',
  duplex_mode: 'single',
  print_quality: 'high',
  paper_tray: 'auto',
  scale_mode: 'fit',
  scale_percent: 100,
  margin_top_mm: 5,
  margin_right_mm: 5,
  margin_bottom_mm: 5,
  margin_left_mm: 5,
  collate_copies: true,
  retention_days: 7,
  passport_presets: DEFAULT_PASSPORT_PRESETS,
  custom_paper_presets: [],
  image_defaults: {
    brightness: 1,
    contrast: 1,
    sharpness: 0.5,
    backgroundCorrection: false,
    targetDpi: 300,
  },
  privacy_settings: {
    autoDeleteEnabled: true,
    originalRetentionDays: 7,
    processedRetentionDays: 3,
    allowedDownloadRoles: ['owner', 'admin', 'agent'],
    requireAdminApproval: true,
  },
};

export const PRINT_AGENT_ROLE_META: Record<
  PrintAgentRole,
  {
    title: string;
    description: string;
    defaultProvider: string;
    defaultModel: string;
    costNote: string;
  }
> = {
  document_processing: {
    title: 'Document Processing Agent',
    description:
      'Detects page orientation, document borders, skew angle, and recommends safe enhancement settings without inventing text.',
    defaultProvider: 'openai',
    defaultModel: 'gpt-4o-mini',
    costNote: 'Local Sharp/PDF-lib runs standard resize/rotate/PDF ops free; AI used only when smart scan analysis is triggered.',
  },
  ocr_recognition: {
    title: 'OCR & Text Recognition Agent',
    description:
      'Extracts verbatim Bengali & English text from scanned Aadhaar/PAN/certificates with confidence & uncertain-region flags.',
    defaultProvider: 'gemini',
    defaultModel: 'gemini-2.5-flash',
    costNote: 'Cached by SHA-256 hash so the same document is never charged twice.',
  },
  image_enhancement: {
    title: 'Image Enhancement Agent',
    description:
      'Suggests optimal exposure/contrast/noise cleanup parameters for faint photocopies and mobile-captured scans.',
    defaultProvider: 'openai',
    defaultModel: 'gpt-4o-mini',
    costNote: 'Pixel enhancement runs locally via Sharp at zero API cost.',
  },
  passport_photo: {
    title: 'Passport Photo Agent',
    description:
      'Inspects face centering, head lighting, blur, and eyes-open readiness while strictly preserving facial identity.',
    defaultProvider: 'gemini',
    defaultModel: 'gemini-2.5-flash',
    costNote: 'Never modifies or regenerates faces; photo cropping & sheet rendering run locally via Sharp/PDF-lib.',
  },
  quality_check: {
    title: 'Print Quality Checking Agent',
    description:
      'Pre-screens incoming WhatsApp files and flags blurry or unreadable uploads back to the WhatsApp Chatting Agent.',
    defaultProvider: 'openai',
    defaultModel: 'gpt-4o-mini',
    costNote: 'Runs local resolution/sharpness triage first; AI vision runs only on borderline scans.',
  },
};

export function generateJobCode(): string {
  const now = new Date();
  const yymmdd = now.toISOString().slice(2, 10).replace(/-/g, '');
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `PRT-${yymmdd}-${rand}`;
}

export interface DocumentEditOperations {
  rotate?: 0 | 90 | 180 | 270;
  straightenDeg?: number;
  crop?: { leftPct: number; topPct: number; widthPct: number; heightPct: number } | null;
  trimBorders?: boolean;
  brightness?: number;
  contrast?: number;
  sharpness?: number;
  colorMode?: 'color' | 'grayscale' | 'bw';
  bwThreshold?: number;
  denoise?: boolean;
  targetPaperSize?: PrintSettingsRecord['paper_size'];
  customWidthMm?: number | null;
  customHeightMm?: number | null;
  orientation?: 'portrait' | 'landscape';
  scaleMode?: 'fit' | 'actual' | 'custom';
  marginMm?: number;
  outputFormat?: 'pdf' | 'jpeg' | 'png';
}

export interface PassportEditOperations {
  crop: { leftPct: number; topPct: number; widthPct: number; heightPct: number };
  rotate?: number;
  brightness?: number;
  contrast?: number;
  saturation?: number;
  warmth?: number;
  sharpness?: number;
  backgroundColor?: 'original' | '#ffffff' | '#d8ecff' | '#1e66c8' | string;
  backgroundTolerance?: number;
  preset: Pick<PrintPassportPreset, 'width_mm' | 'height_mm' | 'name'>;
}

export interface PhotoSheetLayoutOptions {
  paperSize: 'A4' | '4x6' | '5x7' | 'custom';
  customWidthMm?: number | null;
  customHeightMm?: number | null;
  orientation: 'portrait' | 'landscape';
  copies: number;
  rows?: number | null;
  cols?: number | null;
  spacingMm: number;
  marginMm: number;
  cutGuides: boolean;
  borderColorHex?: string;
}

export interface PhotoSheetCalculation {
  sheetWidthMm: number;
  sheetHeightMm: number;
  photoWidthMm: number;
  photoHeightMm: number;
  cols: number;
  rows: number;
  maxCapacity: number;
  placedCount: number;
  spacingMm: number;
  marginMm: number;
  fitsWithoutDistortion: boolean;
  overflowCount: number;
}

export function resolvePaperDimensionsMm(
  paperSize: PrintSettingsRecord['paper_size'],
  orientation: 'portrait' | 'landscape',
  customWidthMm?: number | null,
  customHeightMm?: number | null,
): { widthMm: number; heightMm: number } {
  const base =
    paperSize === 'custom'
      ? {
          width_mm: Math.max(40, Math.min(1200, Number(customWidthMm) || 210)),
          height_mm: Math.max(40, Math.min(1200, Number(customHeightMm) || 297)),
        }
      : PAPER_SIZES_MM[paperSize] ?? PAPER_SIZES_MM.A4;

  const isLandscape = orientation === 'landscape';
  const w = isLandscape
    ? Math.max(base.width_mm, base.height_mm)
    : Math.min(base.width_mm, base.height_mm);
  const h = isLandscape
    ? Math.min(base.width_mm, base.height_mm)
    : Math.max(base.width_mm, base.height_mm);
  return { widthMm: w, heightMm: h };
}

export function calculatePhotoSheetLayout(
  preset: Pick<PrintPassportPreset, 'width_mm' | 'height_mm'>,
  sheet: PhotoSheetLayoutOptions,
): PhotoSheetCalculation {
  const { widthMm: sheetW, heightMm: sheetH } = resolvePaperDimensionsMm(
    sheet.paperSize,
    sheet.orientation,
    sheet.customWidthMm,
    sheet.customHeightMm,
  );
  const marginMm = Math.max(0, Number(sheet.marginMm ?? 4));
  const spacingMm = Math.max(0, Number(sheet.spacingMm ?? 2.5));
  const usableW = Math.max(10, sheetW - marginMm * 2);
  const usableH = Math.max(10, sheetH - marginMm * 2);

  const autoCols = Math.max(
    1,
    Math.floor((usableW + spacingMm) / (preset.width_mm + spacingMm)),
  );
  const autoRows = Math.max(
    1,
    Math.floor((usableH + spacingMm) / (preset.height_mm + spacingMm)),
  );

  const cols =
    sheet.cols && sheet.cols > 0 ? Math.min(sheet.cols, autoCols) : autoCols;
  const rows =
    sheet.rows && sheet.rows > 0 ? Math.min(sheet.rows, autoRows) : autoRows;

  const maxCapacity = Math.max(1, cols * rows);
  const requested = Math.max(1, Number(sheet.copies || maxCapacity));
  const placedCount = Math.min(requested, maxCapacity);
  const overflowCount = Math.max(0, requested - maxCapacity);

  const fitsWithoutDistortion =
    cols * preset.width_mm + Math.max(0, cols - 1) * spacingMm <= usableW + 0.01 &&
    rows * preset.height_mm + Math.max(0, rows - 1) * spacingMm <= usableH + 0.01;

  return {
    sheetWidthMm: sheetW,
    sheetHeightMm: sheetH,
    photoWidthMm: preset.width_mm,
    photoHeightMm: preset.height_mm,
    cols,
    rows,
    maxCapacity,
    placedCount,
    spacingMm,
    marginMm,
    fitsWithoutDistortion,
    overflowCount,
  };
}
