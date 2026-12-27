import type { PrintPortalPricingRules } from '@/types';

export const DEFAULT_PORTAL_PRICING: PrintPortalPricingRules = {
  bwPerPageInr: 2,
  colorPerPageInr: 10,
  passportSheetInr: 50,
  photoPrint4x6Inr: 20,
  photoPrintA4Inr: 40,
};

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
