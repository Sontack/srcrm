import type {
  PrintApprovalNotificationSettings,
  PrintBatchPrintingRules,
  PrintDocumentLayoutPreset,
  PrintPassportPackage,
  PrintPortalPricingRules,
  PrintServiceCatalogItem,
  PrintServicePrinterConfig,
  PrintSheetLayoutSettings,
} from '@/types';

export const DEFAULT_PASSPORT_PACKAGES: PrintPassportPackage[] = [
  {
    id: 'pkg_basic_3',
    name: 'Basic',
    copies: 3,
    priceInr: 20,
    paperSize: '4x6',
    enabled: true,
    description: '3 Passport Photos (Studio Processed)',
  },
  {
    id: 'pkg_standard_6',
    name: 'Standard',
    copies: 6,
    priceInr: 30,
    paperSize: '4x6',
    enabled: true,
    description: '6 Passport Photos (Most Popular)',
  },
  {
    id: 'pkg_premium_12',
    name: 'Premium',
    copies: 12,
    priceInr: 50,
    paperSize: 'A4',
    enabled: true,
    description: '12 Passport Photos (Family / Value Pack)',
  },
];

export const DEFAULT_SERVICE_PRINTER_CONFIG: PrintServicePrinterConfig = {
  passport_photo: {
    deviceId: null,
    printerName: '',
    paperSize: '4x6',
    paperType: 'photo',
    printQuality: 'photo',
    colorMode: 'color',
  },
  document_xerox: {
    deviceId: null,
    printerName: '',
    paperSize: 'A4',
    paperType: 'plain',
    printQuality: 'high',
    colorMode: 'bw',
  },
  color_photo: {
    deviceId: null,
    printerName: '',
    paperSize: '4x6',
    paperType: 'glossy',
    printQuality: 'photo',
    colorMode: 'color',
  },
};

export const DEFAULT_A4_SHEET_SETTINGS: PrintSheetLayoutSettings = {
  paperSize: 'A4',
  orientation: 'portrait',
  marginMm: 6,
  spacingMm: 3,
  cutGuides: true,
  showCustomerLabelOutsidePhoto: true,
};

export const DEFAULT_4X6_SHEET_SETTINGS: PrintSheetLayoutSettings = {
  paperSize: '4x6',
  orientation: 'landscape',
  marginMm: 3,
  spacingMm: 2,
  cutGuides: true,
  showCustomerLabelOutsidePhoto: true,
};

export const DEFAULT_BATCH_PRINTING_RULES: PrintBatchPrintingRules = {
  allowMultiCustomerBatch: true,
  preserveCustomerPackageCopies: true,
  preventOverlappingPlacement: true,
  maxOrdersPerBatch: 12,
  autoCreateAdditionalSheets: true,
};

export const DEFAULT_APPROVAL_NOTIFICATION_SETTINGS: PrintApprovalNotificationSettings = {
  notifyOnPaidOrder: true,
  notifyOnCashOrder: true,
  notifyOnBatchReady: true,
  requireExplicitAdminApproval: true,
};

export function resolvePassportPackages(
  saved?: PrintPassportPackage[] | null,
): PrintPassportPackage[] {
  if (Array.isArray(saved) && saved.length > 0) {
    return saved.map((pkg) => ({
      ...pkg,
      copies: Math.max(1, Math.round(Number(pkg.copies || 1))),
      priceInr: Math.max(0, Number(pkg.priceInr || 0)),
      enabled: pkg.enabled !== false,
    }));
  }
  return DEFAULT_PASSPORT_PACKAGES.map((p) => ({ ...p }));
}

export function resolveServicePrinterConfig(
  saved?: Partial<PrintServicePrinterConfig> | null,
): PrintServicePrinterConfig {
  return {
    passport_photo: {
      ...DEFAULT_SERVICE_PRINTER_CONFIG.passport_photo,
      ...(saved?.passport_photo ?? {}),
    },
    document_xerox: {
      ...DEFAULT_SERVICE_PRINTER_CONFIG.document_xerox,
      ...(saved?.document_xerox ?? {}),
      colorMode: 'bw',
    },
    color_photo: {
      ...DEFAULT_SERVICE_PRINTER_CONFIG.color_photo,
      ...(saved?.color_photo ?? {}),
    },
  };
}

export function resolveSheetLayoutSettings(
  savedA4?: Partial<PrintSheetLayoutSettings> | null,
  saved4x6?: Partial<PrintSheetLayoutSettings> | null,
): { a4: PrintSheetLayoutSettings; s4x6: PrintSheetLayoutSettings } {
  return {
    a4: { ...DEFAULT_A4_SHEET_SETTINGS, ...(savedA4 ?? {}), paperSize: 'A4' },
    s4x6: { ...DEFAULT_4X6_SHEET_SETTINGS, ...(saved4x6 ?? {}), paperSize: '4x6' },
  };
}

export function resolveBatchRules(
  saved?: Partial<PrintBatchPrintingRules> | null,
): PrintBatchPrintingRules {
  return { ...DEFAULT_BATCH_PRINTING_RULES, ...(saved ?? {}) };
}

export function resolveApprovalNotificationSettings(
  saved?: Partial<PrintApprovalNotificationSettings> | null,
): PrintApprovalNotificationSettings {
  return {
    ...DEFAULT_APPROVAL_NOTIFICATION_SETTINGS,
    ...(saved ?? {}),
    requireExplicitAdminApproval: true, // Always enforce owner/admin final approval
  };
}

export const DEFAULT_PORTAL_PRICING: PrintPortalPricingRules = {
  bwPerPageInr: 2,
  doubleSidedBwPerPageInr: 1.5,
  colorPerPageInr: 10,
  passportSheetInr: 50,
  photoPrint4x6Inr: 20,
  photoPrintA4Inr: 40,
  voterCardA4Inr: 10,
  aadhaarCardA4Inr: 20,
};

export const DEFAULT_DOCUMENT_LAYOUT_PRESETS: PrintDocumentLayoutPreset[] = [
  {
    id: 'small_voter_vertical',
    name: 'A. Small Voter Card (Front Top + Back Below on A4)',
    arrangement: 'vertical',
    paperSize: 'A4',
    orientation: 'portrait',
    slotWidthMm: 86,
    slotHeightMm: 54,
    marginTopMm: 22,
    marginLeftMm: 62,
    spacingMm: 14,
    alignment: 'center',
    scalePercent: 100,
    colorMode: 'bw',
    isBuiltIn: true,
    description:
      'Front Side at the top of portrait A4, Back Side directly below with maintained proportions.',
  },
  {
    id: 'large_aadhaar_side_by_side',
    name: 'B. Large Aadhaar Card (Front Left + Back Right on A4)',
    arrangement: 'horizontal',
    paperSize: 'A4',
    orientation: 'landscape',
    slotWidthMm: 122,
    slotHeightMm: 80,
    marginTopMm: 28,
    marginLeftMm: 20,
    spacingMm: 12,
    alignment: 'center',
    scalePercent: 100,
    colorMode: 'color',
    isBuiltIn: true,
    description:
      'Front Side on the left and Back Side on the right side-by-side on one A4 sheet.',
  },
];

export const DEFAULT_SERVICE_CATALOG: PrintServiceCatalogItem[] = [
  {
    id: 'xerox_a4_bw',
    name: 'Document Xerox / Photocopy (B&W)',
    category: 'document_xerox',
    paperSize: 'A4',
    allowedPaperSizes: ['A4', 'Legal', 'A3', 'A5'],
    colorMode: 'bw',
    allowDoubleSided: true,
    requiresFrontBack: false,
    pricePerUnitInr: 2,
    doubleSidedPricePerUnitInr: 1.5,
    minQuantity: 1,
    enabled: true,
    description: 'Black & White photocopy on A4/Legal/A3 (Single-sided or Double-sided).',
  },
  {
    id: 'voter_card_small',
    name: 'Small Voter Card / Small Document (Front & Back on A4)',
    category: 'id_card_layout',
    paperSize: 'A4',
    allowedPaperSizes: ['A4'],
    colorMode: 'bw',
    allowDoubleSided: false,
    requiresFrontBack: true,
    defaultLayoutId: 'small_voter_vertical',
    pricePerUnitInr: 10,
    minQuantity: 1,
    enabled: true,
    description: 'Mandatory Front & Back uploads printed vertically (Top + Bottom) on A4.',
  },
  {
    id: 'aadhaar_card_large',
    name: 'Large Aadhaar Card (Front & Back Side-by-Side on A4)',
    category: 'id_card_layout',
    paperSize: 'A4',
    allowedPaperSizes: ['A4'],
    colorMode: 'color',
    allowDoubleSided: false,
    requiresFrontBack: true,
    defaultLayoutId: 'large_aadhaar_side_by_side',
    pricePerUnitInr: 20,
    minQuantity: 1,
    enabled: true,
    description: 'Mandatory Front & Back uploads printed side-by-side (Left + Right) on A4.',
  },
  {
    id: 'color_doc_a4',
    name: 'Colour Document Print (A4)',
    category: 'color_document',
    paperSize: 'A4',
    allowedPaperSizes: ['A4', 'Legal', 'A3'],
    colorMode: 'color',
    allowDoubleSided: true,
    requiresFrontBack: false,
    pricePerUnitInr: 10,
    doubleSidedPricePerUnitInr: 9,
    minQuantity: 1,
    enabled: true,
    description: 'Full-colour crisp document printing on A4 / Legal / A3.',
  },
  {
    id: 'photo_4x6',
    name: '4×6 Colour Photo Print',
    category: 'photo_printing',
    paperSize: '4x6',
    allowedPaperSizes: ['4x6'],
    colorMode: 'color',
    allowDoubleSided: false,
    requiresFrontBack: false,
    pricePerUnitInr: 20,
    minQuantity: 1,
    enabled: true,
    description: 'Glossy 4×6 inch colour photo printing.',
  },
  {
    id: 'photo_5x7',
    name: '5×7 Colour Photo Print',
    category: 'photo_printing',
    paperSize: '5x7',
    allowedPaperSizes: ['5x7'],
    colorMode: 'color',
    allowDoubleSided: false,
    requiresFrontBack: false,
    pricePerUnitInr: 30,
    minQuantity: 1,
    enabled: true,
    description: '5×7 inch portrait/frame colour photo printing.',
  },
  {
    id: 'photo_a4',
    name: 'A4 Full-Sheet Colour Photo Print',
    category: 'photo_printing',
    paperSize: 'A4',
    allowedPaperSizes: ['A4'],
    colorMode: 'color',
    allowDoubleSided: false,
    requiresFrontBack: false,
    pricePerUnitInr: 40,
    minQuantity: 1,
    enabled: true,
    description: 'Large A4 borderless/framed glossy colour photo print.',
  },
  {
    id: 'passport_photo_sheet',
    name: 'Passport-Size Photo Sheet (4×6 / A4)',
    category: 'passport_photo',
    paperSize: '4x6',
    allowedPaperSizes: ['4x6', 'A4'],
    colorMode: 'color',
    allowDoubleSided: false,
    requiresFrontBack: false,
    pricePerUnitInr: 50,
    minQuantity: 1,
    enabled: true,
    description: 'Studio passport photos auto-cropped & tiled neatly per sheet.',
  },
];

export function resolveDocumentLayouts(
  saved?: PrintDocumentLayoutPreset[] | null,
): PrintDocumentLayoutPreset[] {
  if (!Array.isArray(saved) || saved.length === 0) {
    return DEFAULT_DOCUMENT_LAYOUT_PRESETS.map((l) => ({ ...l }));
  }
  const byId = new Map(saved.map((item) => [item.id, item]));
  const merged = DEFAULT_DOCUMENT_LAYOUT_PRESETS.map((d) => ({
    ...d,
    ...(byId.get(d.id) ?? {}),
  }));
  const custom = saved.filter(
    (s) => !DEFAULT_DOCUMENT_LAYOUT_PRESETS.some((d) => d.id === s.id),
  );
  return [...merged, ...custom];
}

export function resolveServiceCatalog(
  saved?: PrintServiceCatalogItem[] | null,
  pricing?: Partial<PrintPortalPricingRules>,
): PrintServiceCatalogItem[] {
  const p = { ...DEFAULT_PORTAL_PRICING, ...(pricing ?? {}) };
  if (Array.isArray(saved) && saved.length > 0) {
    return saved;
  }
  return DEFAULT_SERVICE_CATALOG.map((item) => {
    if (item.id === 'xerox_a4_bw') {
      return {
        ...item,
        pricePerUnitInr: p.bwPerPageInr,
        doubleSidedPricePerUnitInr:
          p.doubleSidedBwPerPageInr ?? Number((p.bwPerPageInr * 0.75).toFixed(2)),
      };
    }
    if (item.id === 'color_doc_a4') {
      return { ...item, pricePerUnitInr: p.colorPerPageInr };
    }
    if (item.id === 'voter_card_small') {
      return { ...item, pricePerUnitInr: p.voterCardA4Inr ?? 10 };
    }
    if (item.id === 'aadhaar_card_large') {
      return { ...item, pricePerUnitInr: p.aadhaarCardA4Inr ?? 20 };
    }
    if (item.id === 'photo_4x6') {
      return { ...item, pricePerUnitInr: p.photoPrint4x6Inr };
    }
    if (item.id === 'photo_a4') {
      return { ...item, pricePerUnitInr: p.photoPrintA4Inr };
    }
    if (item.id === 'passport_photo_sheet') {
      return { ...item, pricePerUnitInr: p.passportSheetInr };
    }
    return { ...item };
  });
}

export function calculateCatalogOrderPrice(args: {
  service?: PrintServiceCatalogItem | null;
  passportPackage?: PrintPassportPackage | null;
  serviceType?: 'document' | 'passport_photo' | 'photo';
  pageCount: number;
  copies: number;
  duplexMode?: 'single' | 'double';
  colorMode?: 'color' | 'grayscale' | 'bw';
  paperSize?: string;
  pricing?: Partial<PrintPortalPricingRules>;
}): {
  unitPriceInr: number;
  pageCount: number;
  copies: number;
  totalInr: number;
  colorMode: 'color' | 'grayscale' | 'bw';
  duplexMode: 'single' | 'double';
  breakdownLabel: string;
} {
  if (args.passportPackage) {
    const pkg = args.passportPackage;
    const pkgCopies = Math.max(1, Math.round(pkg.copies || 1));
    const pkgTotal = Number(Math.max(0, pkg.priceInr || 0).toFixed(2));
    return {
      unitPriceInr: Number((pkgTotal / pkgCopies).toFixed(2)),
      pageCount: 1,
      copies: pkgCopies,
      totalInr: pkgTotal,
      colorMode: 'color',
      duplexMode: 'single',
      breakdownLabel: `${pkg.name} Package (${pkgCopies} passport copies) = ₹${pkgTotal.toFixed(2)}`,
    };
  }

  const svc = args.service;
  const pages = Math.max(1, Math.round(args.pageCount || 1));
  const requestedCopies = Math.max(1, Math.round(args.copies || 1));
  const minQty = svc?.minQuantity ? Math.max(1, svc.minQuantity) : 1;
  const copies = Math.max(minQty, requestedCopies);

  if (svc) {
    // Document Xerox is strictly B&W unless service is explicitly a colour service
    const effectiveColor: 'color' | 'grayscale' | 'bw' =
      svc.category === 'document_xerox' ? 'bw' : svc.colorMode;
    const duplex: 'single' | 'double' =
      svc.allowDoubleSided && args.duplexMode === 'double' ? 'double' : 'single';
    const unit =
      duplex === 'double' && typeof svc.doubleSidedPricePerUnitInr === 'number' && svc.doubleSidedPricePerUnitInr > 0
        ? svc.doubleSidedPricePerUnitInr
        : svc.pricePerUnitInr;

    // For card layouts (Small Voter / Large Aadhaar), Front + Back are arranged onto ONE sheet per copy
    const billablePages = svc.requiresFrontBack ? 1 : pages;
    const totalInr = Number((unit * billablePages * copies).toFixed(2));
    return {
      unitPriceInr: unit,
      pageCount: billablePages,
      copies,
      totalInr,
      colorMode: effectiveColor,
      duplexMode: duplex,
      breakdownLabel: `₹${unit} × ${billablePages} page(s)/sheet × ${copies} cop${copies === 1 ? 'y' : 'ies'} = ₹${totalInr.toFixed(2)}`,
    };
  }

  // Fallback compatibility with legacy callers
  const totalInr = calculatePrintOrderEstimate({
    serviceType: args.serviceType ?? 'document',
    pageCount: pages,
    copies,
    colorMode: args.colorMode ?? 'bw',
    paperSize: args.paperSize ?? 'A4',
    pricing: args.pricing ?? {},
  });
  const unitPriceInr = Number((totalInr / (pages * copies)).toFixed(2));
  return {
    unitPriceInr,
    pageCount: pages,
    copies,
    totalInr,
    colorMode: args.colorMode ?? 'bw',
    duplexMode: args.duplexMode ?? 'single',
    breakdownLabel: `₹${unitPriceInr} × ${pages} page(s) × ${copies} = ₹${totalInr.toFixed(2)}`,
  };
}

export function calculatePrintOrderEstimate(args: {
  serviceType: 'document' | 'passport_photo' | 'photo';
  pageCount: number;
  copies: number;
  colorMode: 'color' | 'grayscale' | 'bw';
  paperSize: string;
  pricing: Partial<PrintPortalPricingRules>;
}): number {
  const p = { ...DEFAULT_PORTAL_PRICING, ...args.pricing };
  const pages = Math.max(1, Math.round(args.pageCount || 1));
  const copies = Math.max(1, Math.round(args.copies || 1));

  if (args.serviceType === 'passport_photo') {
    return Number((copies * p.passportSheetInr).toFixed(2));
  }

  if (args.serviceType === 'photo') {
    const unit = args.paperSize === 'A4' ? p.photoPrintA4Inr : p.photoPrint4x6Inr;
    return Number((pages * copies * unit).toFixed(2));
  }

  const perPage = args.colorMode === 'color' ? p.colorPerPageInr : p.bwPerPageInr;
  return Number((pages * copies * perPage).toFixed(2));
}
