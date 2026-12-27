'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  Upload,
  FileCheck2,
  CreditCard,
  Banknote,
  QrCode,
  Loader2,
  CheckCircle2,
  Clock,
  AlertTriangle,
  RefreshCw,
  FileText,
  Image as ImageIcon,
  IdCard,
  Camera,
} from 'lucide-react';
import { useParams } from 'next/navigation';
import type {
  PrintDocumentLayoutPreset,
  PrintPassportPackage,
  PrintPassportPreset,
  PrintServiceCatalogItem,
} from '@/types';
import {
  calculateCatalogOrderPrice,
  DEFAULT_DOCUMENT_LAYOUT_PRESETS,
  DEFAULT_PASSPORT_PACKAGES,
  DEFAULT_PORTAL_PRICING,
  DEFAULT_SERVICE_CATALOG,
} from '@/lib/print-studio/portal-pricing';
import { DEFAULT_PASSPORT_PRESETS } from '@/lib/print-studio/constants';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';

interface PortalMeta {
  enabled: boolean;
  slug?: string;
  title?: string;
  welcomeText?: string;
  message?: string;
  maxFileSizeMb?: number;
  allowedFormats?: string[];
  onlinePaymentEnabled?: boolean;
  cashPaymentEnabled?: boolean;
  paymentQrEnabled?: boolean;
  paymentInstructions?: string;
  paymentGatewayProvider?: 'none' | 'static_qr' | 'razorpay';
  razorpayKeyId?: string | null;
  upiId?: string | null;
  upiPayeeName?: string | null;
  paymentQrUrl?: string | null;
  pricing?: typeof DEFAULT_PORTAL_PRICING;
  serviceCatalog?: PrintServiceCatalogItem[];
  documentLayoutPresets?: PrintDocumentLayoutPreset[];
  passportPackages?: PrintPassportPackage[];
  passportPresets?: PrintPassportPreset[];
  defaultPassportPresetId?: string;
}

interface SubmittedOrder {
  id: string;
  jobCode: string;
  statusToken: string;
  serviceName?: string;
  packageName?: string | null;
  passportPresetName?: string | null;
  documentLayout?: string;
  frontBackRequired?: boolean;
  estimatedAmountInr: number;
  breakdownLabel?: string;
  pageCount: number;
  copies: number;
  paperSize: string;
  colorMode: string;
  duplexMode?: string;
  qualityStatus: string;
  qualityIssues: string[];
  previewUrl: string | null;
  singlePassportPreviewUrl?: string | null;
  frontPreviewUrl?: string | null;
  backPreviewUrl?: string | null;
  arrangedPreviewUrl?: string | null;
  dynamicUpiQrDataUrl: string | null;
  upiPayLink: string | null;
}

type PortalServiceGroup = 'xerox' | 'id_front_back' | 'photo' | 'passport' | 'color_doc';

export default function PublicCustomerPrintPortalPage() {
  const params = useParams<{ slug: string }>();
  const slug = params.slug;

  const [meta, setMeta] = useState<PortalMeta | null>(null);
  const [loading, setLoading] = useState(true);

  const frontRef = useRef<HTMLInputElement>(null);
  const backRef = useRef<HTMLInputElement>(null);

  const [serviceGroup, setServiceGroup] = useState<PortalServiceGroup>('xerox');
  const [selectedServiceId, setSelectedServiceId] = useState<string>('xerox_a4_bw');
  const [selectedPackageId, setSelectedPackageId] = useState<string>('pkg_standard_6');
  const [selectedPassportPresetId, setSelectedPassportPresetId] = useState<string>('indian_passport_35x45');
  const [selectedLayoutId, setSelectedLayoutId] = useState<string>('small_voter_vertical');
  const [customArrange, setCustomArrange] = useState<'preset' | 'vertical' | 'horizontal'>('preset');

  const [frontFile, setFrontFile] = useState<File | null>(null);
  const [frontPreview, setFrontPreview] = useState<string | null>(null);
  const [backFile, setBackFile] = useState<File | null>(null);
  const [backPreview, setBackPreview] = useState<string | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);

  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [paperSize, setPaperSize] = useState('A4');
  const [duplexMode, setDuplexMode] = useState<'single' | 'double'>('single');
  const [copies, setCopies] = useState(1);
  const [submitting, setSubmitting] = useState(false);

  const [order, setOrder] = useState<SubmittedOrder | null>(null);
  const [utrReference, setUtrReference] = useState('');
  const [paying, setPaying] = useState(false);
  const [liveStatus, setLiveStatus] = useState<{
    workflow_stage?: string;
    payment_status?: string;
    status?: string;
    failure_reason?: string | null;
  } | null>(null);

  const loadPortal = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/print-portal/${encodeURIComponent(slug)}`, { cache: 'no-store' });
      const data = await res.json();
      if (res.ok) setMeta(data);
      else setMeta({ enabled: false, message: data.error ?? 'Portal unavailable' });
    } finally {
      setLoading(false);
    }
  }, [slug]);

  useEffect(() => {
    void loadPortal();
  }, [loadPortal]);

  const catalog = useMemo(
    () =>
      meta?.serviceCatalog && meta.serviceCatalog.length > 0
        ? meta.serviceCatalog
        : DEFAULT_SERVICE_CATALOG,
    [meta?.serviceCatalog],
  );

  const layouts = useMemo(
    () =>
      meta?.documentLayoutPresets && meta.documentLayoutPresets.length > 0
        ? meta.documentLayoutPresets
        : DEFAULT_DOCUMENT_LAYOUT_PRESETS,
    [meta?.documentLayoutPresets],
  );

  const passportPackages = useMemo(
    () =>
      meta?.passportPackages && meta.passportPackages.length > 0
        ? meta.passportPackages
        : DEFAULT_PASSPORT_PACKAGES,
    [meta?.passportPackages],
  );

  const passportPresets = useMemo(
    () =>
      meta?.passportPresets && meta.passportPresets.length > 0
        ? meta.passportPresets
        : DEFAULT_PASSPORT_PRESETS,
    [meta?.passportPresets],
  );

  const activePackage = useMemo(
    () => passportPackages.find((p) => p.id === selectedPackageId) ?? passportPackages[0] ?? null,
    [passportPackages, selectedPackageId],
  );

  const activePassportPreset = useMemo(
    () =>
      passportPresets.find((p) => p.id === selectedPassportPresetId) ??
      passportPresets[0] ??
      DEFAULT_PASSPORT_PRESETS[0],
    [passportPresets, selectedPassportPresetId],
  );

  // Filter catalog cleanly by separated service group
  const servicesInGroup = useMemo(() => {
    if (serviceGroup === 'xerox') {
      return catalog.filter((s) => s.category === 'document_xerox');
    }
    if (serviceGroup === 'id_front_back') {
      return catalog.filter((s) => s.category === 'id_card_layout' || s.requiresFrontBack);
    }
    if (serviceGroup === 'photo') {
      return catalog.filter((s) => s.category === 'photo_printing');
    }
    if (serviceGroup === 'passport') {
      return catalog.filter((s) => s.category === 'passport_photo');
    }
    return catalog.filter((s) => s.category === 'color_document' || s.category === 'custom');
  }, [catalog, serviceGroup]);

  const activeService = useMemo(
    () =>
      servicesInGroup.find((s) => s.id === selectedServiceId) ??
      servicesInGroup[0] ??
      catalog[0],
    [servicesInGroup, selectedServiceId, catalog],
  );

  const activeLayout = useMemo(() => {
    const chosen =
      layouts.find((l) => l.id === selectedLayoutId) ??
      layouts.find((l) => l.id === activeService?.defaultLayoutId) ??
      layouts[0];
    if (!chosen) return null;
    if (customArrange === 'vertical' || customArrange === 'horizontal') {
      return {
        ...chosen,
        arrangement: customArrange,
        orientation: customArrange === 'horizontal' ? ('landscape' as const) : ('portrait' as const),
      };
    }
    return chosen;
  }, [layouts, selectedLayoutId, activeService?.defaultLayoutId, customArrange]);

  const switchServiceGroup = (group: PortalServiceGroup) => {
    setServiceGroup(group);
    setValidationError(null);
    const matching = catalog.filter((s) => {
      if (group === 'xerox') return s.category === 'document_xerox';
      if (group === 'id_front_back') return s.category === 'id_card_layout' || s.requiresFrontBack;
      if (group === 'photo') return s.category === 'photo_printing';
      if (group === 'passport') return s.category === 'passport_photo';
      return s.category === 'color_document' || s.category === 'custom';
    });
    if (matching[0]) {
      setSelectedServiceId(matching[0].id);
      setPaperSize(matching[0].paperSize);
      setCopies(Math.max(1, matching[0].minQuantity || 1));
      if (matching[0].defaultLayoutId) setSelectedLayoutId(matching[0].defaultLayoutId);
    }
    if (group !== 'id_front_back') {
      setBackFile(null);
      setBackPreview(null);
    }
  };

  const priceCalc = useMemo(() => {
    const st: 'document' | 'passport_photo' | 'photo' =
      serviceGroup === 'passport'
        ? 'passport_photo'
        : serviceGroup === 'photo'
          ? 'photo'
          : 'document';
    return calculateCatalogOrderPrice({
      service: activeService,
      passportPackage: serviceGroup === 'passport' ? activePackage : null,
      serviceType: st,
      pageCount: 1,
      copies,
      duplexMode,
      colorMode: serviceGroup === 'xerox' ? 'bw' : activeService?.colorMode ?? 'color',
      paperSize,
      pricing: meta?.pricing ?? DEFAULT_PORTAL_PRICING,
    });
  }, [activeService, activePackage, serviceGroup, copies, duplexMode, paperSize, meta?.pricing]);

  const pickSideFile = (side: 'front' | 'back', picked: File | null | undefined) => {
    if (!picked) return;
    setValidationError(null);
    const previewUrl = picked.type.startsWith('image/') ? URL.createObjectURL(picked) : null;
    if (side === 'front') {
      setFrontFile(picked);
      setFrontPreview(previewUrl);
    } else {
      setBackFile(picked);
      setBackPreview(previewUrl);
    }
  };

  const handleSubmitUpload = async () => {
    const frontBackRequired = Boolean(
      serviceGroup === 'id_front_back' || activeService?.requiresFrontBack,
    );

    if (!frontFile) {
      const msg = frontBackRequired
        ? 'Please upload the Front Side image or PDF first.'
        : 'Please upload a PDF or image file.';
      setValidationError(msg);
      toast.error(msg);
      return;
    }

    if (frontBackRequired && !backFile) {
      const msg =
        'Back Side upload is mandatory for this Front & Back document layout. Please upload the Back Side image/PDF separately.';
      setValidationError(msg);
      toast.error(msg);
      return;
    }

    if (!customerName.trim() || !customerPhone.trim()) {
      const msg = 'Enter your Full Name and Mobile / WhatsApp Number.';
      setValidationError(msg);
      toast.error(msg);
      return;
    }

    setValidationError(null);
    setSubmitting(true);
    try {
      const fd = new FormData();
      fd.append('frontFile', frontFile);
      if (backFile) fd.append('backFile', backFile);
      fd.append('customerName', customerName.trim());
      fd.append('customerPhone', customerPhone.trim());
      fd.append('serviceId', activeService?.id || '');
      if (serviceGroup === 'passport' && activePackage) {
        fd.append('packageId', activePackage.id);
        fd.append('passportPresetId', activePassportPreset.id);
      }
      fd.append(
        'serviceType',
        serviceGroup === 'passport'
          ? 'passport_photo'
          : serviceGroup === 'photo'
            ? 'photo'
            : 'document',
      );
      fd.append('paperSize', paperSize);
      fd.append('colorMode', serviceGroup === 'xerox' ? 'bw' : activeService?.colorMode || 'color');
      fd.append('duplexMode', duplexMode);
      fd.append(
        'copies',
        serviceGroup === 'passport' && activePackage
          ? String(activePackage.copies)
          : String(Math.max(copies, activeService?.minQuantity || 1)),
      );
      if (frontBackRequired && activeLayout) {
        fd.append('frontBackRequired', 'true');
        fd.append('documentLayout', activeLayout.id);
        if (customArrange !== 'preset') {
          fd.append('customArrangement', customArrange);
        }
      }

      const res = await fetch(`/api/print-portal/${encodeURIComponent(slug)}`, {
        method: 'POST',
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) {
        setValidationError(data.error ?? 'Upload failed');
        toast.error(data.error ?? 'Upload failed');
        return;
      }
      setOrder(data.order);
      setLiveStatus({ workflow_stage: 'preview_ready', payment_status: 'unpaid' });
      toast.success(`Order ${data.order.jobCode} uploaded cleanly!`);
    } finally {
      setSubmitting(false);
    }
  };

  const refreshOrderStatus = useCallback(async () => {
    if (!order?.statusToken) return;
    const res = await fetch(
      `/api/print-portal/${encodeURIComponent(slug)}?token=${encodeURIComponent(order.statusToken)}`,
      { cache: 'no-store' },
    );
    const data = await res.json();
    if (res.ok && data.order) {
      setLiveStatus(data.order);
    }
  }, [order?.statusToken, slug]);

  const handleSelectCash = async () => {
    if (!order) return;
    setPaying(true);
    try {
      const res = await fetch(`/api/print-portal/${encodeURIComponent(slug)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'select_cash',
          statusToken: order.statusToken,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? 'Could not submit Cash payment selection');
        return;
      }
      toast.success(data.message);
      await refreshOrderStatus();
    } finally {
      setPaying(false);
    }
  };

  const handleSubmitUtr = async () => {
    if (!order || !utrReference.trim()) {
      toast.error('Enter your UPI transaction / UTR reference number.');
      return;
    }
    setPaying(true);
    try {
      const res = await fetch(`/api/print-portal/${encodeURIComponent(slug)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'submit_upi_reference',
          statusToken: order.statusToken,
          utrReference: utrReference.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? 'Could not submit payment reference');
        return;
      }
      toast.success(data.message);
      await refreshOrderStatus();
    } finally {
      setPaying(false);
    }
  };

  const handleRazorpayPay = async () => {
    if (!order) return;
    setPaying(true);
    try {
      const res = await fetch(`/api/print-portal/${encodeURIComponent(slug)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'create_razorpay_order',
          statusToken: order.statusToken,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.orderId) {
        toast.error(data.error ?? 'Payment gateway unavailable');
        return;
      }

      const script = document.createElement('script');
      script.src = 'https://checkout.razorpay.com/v1/checkout.js';
      script.onload = () => {
        const Rzp = (
          window as unknown as {
            Razorpay?: new (opts: Record<string, unknown>) => { open: () => void };
          }
        ).Razorpay;
        if (!Rzp) {
          toast.error('Could not load Razorpay Checkout');
          return;
        }
        const instance = new Rzp({
          key: data.keyId,
          amount: data.amountPaise,
          currency: data.currency,
          name: meta?.title || 'Print Studio',
          description: `Print Order ${order.jobCode}`,
          order_id: data.orderId,
          handler: async (resp: {
            razorpay_order_id: string;
            razorpay_payment_id: string;
            razorpay_signature: string;
          }) => {
            const vRes = await fetch('/api/print-studio/payments/verify', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                action: 'verify_razorpay_callback',
                printJobId: order.id,
                razorpayOrderId: resp.razorpay_order_id,
                razorpayPaymentId: resp.razorpay_payment_id,
                razorpaySignature: resp.razorpay_signature,
              }),
            });
            const vJson = await vRes.json();
            if (vRes.ok && vJson.verified) {
              toast.success('Online payment verified! Order approved cleanly.');
              await refreshOrderStatus();
            } else {
              toast.error(vJson.error ?? 'Payment verification pending.');
            }
          },
        });
        instance.open();
      };
      document.body.appendChild(script);
    } finally {
      setPaying(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-950 text-slate-100 p-4">
        <Loader2 className="size-6 animate-spin text-emerald-400 mr-2" />
        <span className="text-sm">Loading Print &amp; Photo Studio Portal...</span>
      </div>
    );
  }

  if (!meta?.enabled) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-950 text-slate-100 p-6">
        <div className="max-w-md w-full rounded-2xl border border-slate-800 bg-slate-900 p-6 text-center space-y-3">
          <AlertTriangle className="size-8 text-amber-400 mx-auto" />
          <h1 className="text-lg font-bold">{meta?.title || 'Print Studio Portal'}</h1>
          <p className="text-xs text-slate-400">
            {meta?.message || 'Portal unavailable right now.'}
          </p>
        </div>
      </div>
    );
  }

  const hasColorDocs = catalog.some((s) => s.category === 'color_document' || s.category === 'custom');
  const hasPassport = catalog.some((s) => s.category === 'passport_photo');
  const hasIdLayout = catalog.some((s) => s.category === 'id_card_layout' || s.requiresFrontBack);
  const frontBackRequired = Boolean(
    serviceGroup === 'id_front_back' || activeService?.requiresFrontBack,
  );

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 py-8 px-4">
      <div className="max-w-2xl mx-auto space-y-6">
        {/* Header */}
        <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-5 text-center space-y-1.5">
          <Badge variant="outline" className="border-emerald-500/40 text-emerald-400 text-[11px]">
            Customer Print &amp; Photo Upload Portal
          </Badge>
          <h1 className="text-xl font-bold text-white">{meta.title}</h1>
          <p className="text-xs text-slate-400">{meta.welcomeText}</p>
        </div>

        {!order ? (
          /* Upload & Print Options Card */
          <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-5 space-y-5 text-xs">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <Label className="text-xs text-slate-300">Your Full Name *</Label>
                <Input
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="যেমন: সুমন মণ্ডল / Suman Mandal"
                  className="mt-1 bg-slate-950 border-slate-700 text-xs"
                />
              </div>
              <div>
                <Label className="text-xs text-slate-300">Mobile / WhatsApp Number *</Label>
                <Input
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  placeholder="e.g. 9876543210"
                  className="mt-1 bg-slate-950 border-slate-700 text-xs"
                />
              </div>
            </div>

            {/* Clearly Separated Service Categories */}
            <div>
              <Label className="text-xs text-slate-300">1. Choose Service Category</Label>
              <div className="grid grid-cols-2 gap-2 mt-1.5 sm:grid-cols-3">
                <button
                  type="button"
                  onClick={() => switchServiceGroup('xerox')}
                  className={`rounded-xl border p-2.5 text-left transition-colors ${
                    serviceGroup === 'xerox'
                      ? 'border-emerald-500 bg-emerald-500/15 text-emerald-300'
                      : 'border-slate-700 bg-slate-950 text-slate-300 hover:border-slate-500'
                  }`}
                >
                  <div className="font-semibold flex items-center gap-1.5">
                    <FileText className="size-3.5" /> A. Document Xerox
                  </div>
                  <div className="text-[10px] text-slate-400 mt-0.5">Black &amp; White Only</div>
                </button>

                <button
                  type="button"
                  onClick={() => switchServiceGroup('photo')}
                  className={`rounded-xl border p-2.5 text-left transition-colors ${
                    serviceGroup === 'photo'
                      ? 'border-emerald-500 bg-emerald-500/15 text-emerald-300'
                      : 'border-slate-700 bg-slate-950 text-slate-300 hover:border-slate-500'
                  }`}
                >
                  <div className="font-semibold flex items-center gap-1.5">
                    <ImageIcon className="size-3.5" /> B. Photo Printing
                  </div>
                  <div className="text-[10px] text-slate-400 mt-0.5">Colour 4×6, 5×7, A4</div>
                </button>

                {hasIdLayout && (
                  <button
                    type="button"
                    onClick={() => switchServiceGroup('id_front_back')}
                    className={`rounded-xl border p-2.5 text-left transition-colors ${
                      serviceGroup === 'id_front_back'
                        ? 'border-emerald-500 bg-emerald-500/15 text-emerald-300'
                        : 'border-slate-700 bg-slate-950 text-slate-300 hover:border-slate-500'
                    }`}
                  >
                    <div className="font-semibold flex items-center gap-1.5">
                      <IdCard className="size-3.5" /> Front &amp; Back Card
                    </div>
                    <div className="text-[10px] text-slate-400 mt-0.5">Voter / Aadhaar on A4</div>
                  </button>
                )}

                {hasPassport && (
                  <button
                    type="button"
                    onClick={() => switchServiceGroup('passport')}
                    className={`rounded-xl border p-2.5 text-left transition-colors ${
                      serviceGroup === 'passport'
                        ? 'border-emerald-500 bg-emerald-500/15 text-emerald-300'
                        : 'border-slate-700 bg-slate-950 text-slate-300 hover:border-slate-500'
                    }`}
                  >
                    <div className="font-semibold flex items-center gap-1.5">
                      <Camera className="size-3.5" /> Passport Photo
                    </div>
                    <div className="text-[10px] text-slate-400 mt-0.5">4×6 / A4 Sheet</div>
                  </button>
                )}

                {hasColorDocs && (
                  <button
                    type="button"
                    onClick={() => switchServiceGroup('color_doc')}
                    className={`rounded-xl border p-2.5 text-left transition-colors ${
                      serviceGroup === 'color_doc'
                        ? 'border-emerald-500 bg-emerald-500/15 text-emerald-300'
                        : 'border-slate-700 bg-slate-950 text-slate-300 hover:border-slate-500'
                    }`}
                  >
                    <div className="font-semibold">Colour Document</div>
                    <div className="text-[10px] text-slate-400 mt-0.5">Full Colour Print</div>
                  </button>
                )}
              </div>
            </div>

            {/* Service-Specific Options: Passport Photo uses Presets + Packages ONLY (no shop printer/paper exposure) */}
            {serviceGroup === 'passport' ? (
              <div className="space-y-4">
                <div>
                  <Label className="text-xs text-slate-300">2. Choose Passport / ID Photo Size</Label>
                  <select
                    value={selectedPassportPresetId}
                    onChange={(e) => setSelectedPassportPresetId(e.target.value)}
                    className="mt-1.5 h-9 w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 text-xs"
                  >
                    {passportPresets.map((pr) => (
                      <option key={pr.id} value={pr.id}>
                        {pr.name} ({pr.width_mm} × {pr.height_mm} mm)
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <Label className="text-xs text-slate-300">3. Select Photo Copy Package *</Label>
                  <div className="grid grid-cols-1 gap-2 mt-1.5 sm:grid-cols-3">
                    {passportPackages.map((pkg) => (
                      <button
                        key={pkg.id}
                        type="button"
                        onClick={() => setSelectedPackageId(pkg.id)}
                        className={`rounded-xl border p-3 text-left transition-colors space-y-1 ${
                          activePackage?.id === pkg.id
                            ? 'border-emerald-500 bg-emerald-500/15 text-white'
                            : 'border-slate-700 bg-slate-950 text-slate-300 hover:border-slate-500'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-sm">{pkg.name}</span>
                          <Badge
                            variant="outline"
                            className="border-emerald-500/50 text-emerald-300 font-bold"
                          >
                            ₹{pkg.priceInr}
                          </Badge>
                        </div>
                        <div className="text-[11px] font-semibold text-sky-300">
                          {pkg.copies} Copies
                        </div>
                        {pkg.description && (
                          <div className="text-[10px] text-slate-400">{pkg.description}</div>
                        )}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              <>
                {servicesInGroup.length > 0 && (
                  <div>
                    <Label className="text-xs text-slate-300">2. Select Specific Size / Plan</Label>
                    <div className="grid grid-cols-1 gap-2 mt-1.5 sm:grid-cols-2">
                      {servicesInGroup.map((svc) => (
                        <button
                          key={svc.id}
                          type="button"
                          onClick={() => {
                            setSelectedServiceId(svc.id);
                            setPaperSize(svc.paperSize);
                            setCopies(Math.max(1, svc.minQuantity || 1));
                            if (svc.defaultLayoutId) setSelectedLayoutId(svc.defaultLayoutId);
                          }}
                          className={`rounded-xl border p-2.5 text-left transition-colors flex items-center justify-between gap-2 ${
                            activeService?.id === svc.id
                              ? 'border-sky-400 bg-sky-500/15 text-white'
                              : 'border-slate-700 bg-slate-950 text-slate-300'
                          }`}
                        >
                          <div>
                            <div className="font-semibold">{svc.name}</div>
                            <div className="text-[10px] text-slate-400">
                              {svc.paperSize} • {svc.colorMode === 'bw' ? 'B&W Only' : 'Colour'}
                              {svc.minQuantity > 1 ? ` • Min ${svc.minQuantity}` : ''}
                            </div>
                          </div>
                          <Badge variant="outline" className="border-emerald-500/40 text-emerald-300 shrink-0">
                            ₹{svc.pricePerUnitInr}
                          </Badge>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  <div>
                    <Label className="text-xs text-slate-300">Requested Output Size</Label>
                    <select
                      value={paperSize}
                      onChange={(e) => setPaperSize(e.target.value)}
                      className="mt-1 h-9 w-full rounded-md border border-slate-700 bg-slate-950 px-2 text-xs"
                    >
                      {(activeService?.allowedPaperSizes?.length
                        ? activeService.allowedPaperSizes
                        : [activeService?.paperSize || 'A4']
                      ).map((sz) => (
                        <option key={sz} value={sz}>
                          {sz}
                        </option>
                      ))}
                    </select>
                  </div>

                  {serviceGroup === 'xerox' ? (
                    <div>
                      <Label className="text-xs text-slate-300">Print Sides (B&amp;W Only)</Label>
                      <select
                        value={duplexMode}
                        onChange={(e) =>
                          setDuplexMode(e.target.value === 'double' ? 'double' : 'single')
                        }
                        className="mt-1 h-9 w-full rounded-md border border-slate-700 bg-slate-950 px-2 text-xs"
                      >
                        <option value="single">Single-Sided (B&amp;W)</option>
                        {activeService?.allowDoubleSided && (
                          <option value="double">Double-Sided (B&amp;W)</option>
                        )}
                      </select>
                    </div>
                  ) : (
                    <div>
                      <Label className="text-xs text-slate-300">Colour Mode</Label>
                      <div className="mt-1 h-9 flex items-center rounded-md border border-slate-800 bg-slate-950/60 px-2.5 text-slate-300">
                        {activeService?.colorMode === 'bw'
                          ? 'Black & White'
                          : 'Full Colour Printing'}
                      </div>
                    </div>
                  )}

                  <div>
                    <Label className="text-xs text-slate-300">Copies</Label>
                    <Input
                      type="number"
                      min={activeService?.minQuantity || 1}
                      max={200}
                      value={copies}
                      onChange={(e) => setCopies(Number(e.target.value))}
                      className="mt-1 h-9 bg-slate-950 border-slate-700 text-xs"
                    />
                  </div>
                </div>
              </>
            )}

            {/* Front & Back Document Layout Preset Selector */}
            {frontBackRequired && (
              <div className="rounded-xl border border-sky-500/30 bg-sky-500/5 p-3.5 space-y-3">
                <div className="font-semibold text-sky-300">
                  Front &amp; Back A4 Page Layout Preset
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {layouts.map((l) => (
                    <button
                      key={l.id}
                      type="button"
                      onClick={() => {
                        setSelectedLayoutId(l.id);
                        setCustomArrange('preset');
                      }}
                      className={`rounded-lg border p-2 text-left text-[11px] ${
                        selectedLayoutId === l.id
                          ? 'border-sky-400 bg-sky-500/15 text-white'
                          : 'border-slate-700 bg-slate-950 text-slate-300'
                      }`}
                    >
                      <div className="font-semibold">{l.name}</div>
                      <div className="text-[10px] text-slate-400 mt-0.5">{l.description}</div>
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                  <span className="text-slate-400">Custom Arrangement Override:</span>
                  {[
                    { id: 'preset', label: 'Use Preset Default' },
                    { id: 'vertical', label: 'Vertical (Top + Bottom)' },
                    { id: 'horizontal', label: 'Horizontal (Left + Right)' },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() =>
                        setCustomArrange(opt.id as 'preset' | 'vertical' | 'horizontal')
                      }
                      className={`rounded-md border px-2 py-1 ${
                        customArrange === opt.id
                          ? 'border-emerald-400 bg-emerald-500/15 text-emerald-300'
                          : 'border-slate-700 text-slate-300'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* File Upload(s): Mandatory Split Front + Back OR Single Upload */}
            {frontBackRequired ? (
              <div className="space-y-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {/* Mandatory Front Side */}
                  <div
                    onClick={() => frontRef.current?.click()}
                    className={`rounded-xl border-2 border-dashed p-4 text-center cursor-pointer transition-colors space-y-2 ${
                      frontFile
                        ? 'border-emerald-500/60 bg-emerald-500/5'
                        : 'border-slate-700 bg-slate-950/70 hover:border-sky-400'
                    }`}
                  >
                    <Badge variant="outline" className="text-[10px] border-sky-500/40 text-sky-300">
                      1. FRONT SIDE (Required) *
                    </Badge>
                    {frontFile ? (
                      <>
                        {frontPreview && (
                          /* eslint-disable-next-line @next/next/no-img-element */
                          <img
                            src={frontPreview}
                            alt="Front Side"
                            className="h-28 mx-auto rounded border border-slate-700 object-contain"
                          />
                        )}
                        <div className="font-semibold text-white truncate">{frontFile.name}</div>
                        <div className="text-[10px] text-slate-400">Tap to replace Front Side</div>
                      </>
                    ) : (
                      <>
                        <Upload className="size-6 text-sky-400 mx-auto" />
                        <div className="font-semibold text-white">Upload Front Side</div>
                        <div className="text-[10px] text-slate-400">JPG, PNG, WebP or PDF</div>
                      </>
                    )}
                    <input
                      ref={frontRef}
                      type="file"
                      accept=".pdf,.jpg,.jpeg,.png,.webp"
                      onChange={(e) => pickSideFile('front', e.target.files?.[0])}
                      className="hidden"
                    />
                  </div>

                  {/* Mandatory Back Side */}
                  <div
                    onClick={() => backRef.current?.click()}
                    className={`rounded-xl border-2 border-dashed p-4 text-center cursor-pointer transition-colors space-y-2 ${
                      backFile
                        ? 'border-emerald-500/60 bg-emerald-500/5'
                        : frontFile
                          ? 'border-amber-500/70 bg-amber-500/5 hover:border-amber-400'
                          : 'border-slate-700 bg-slate-950/70 hover:border-sky-400'
                    }`}
                  >
                    <Badge variant="outline" className="text-[10px] border-amber-500/40 text-amber-300">
                      2. BACK SIDE (Mandatory) *
                    </Badge>
                    {backFile ? (
                      <>
                        {backPreview && (
                          /* eslint-disable-next-line @next/next/no-img-element */
                          <img
                            src={backPreview}
                            alt="Back Side"
                            className="h-28 mx-auto rounded border border-slate-700 object-contain"
                          />
                        )}
                        <div className="font-semibold text-white truncate">{backFile.name}</div>
                        <div className="text-[10px] text-slate-400">Tap to replace Back Side</div>
                      </>
                    ) : (
                      <>
                        <Upload className="size-6 text-amber-400 mx-auto" />
                        <div className="font-semibold text-white">Upload Back Side</div>
                        <div className="text-[10px] text-amber-300/90">
                          Required separately (never duplicated from Front)
                        </div>
                      </>
                    )}
                    <input
                      ref={backRef}
                      type="file"
                      accept=".pdf,.jpg,.jpeg,.png,.webp"
                      onChange={(e) => pickSideFile('back', e.target.files?.[0])}
                      className="hidden"
                    />
                  </div>
                </div>

                {/* Live Pre-Submission A4 Print Arrangement Preview */}
                {activeLayout && (
                  <div className="rounded-xl border border-slate-700 bg-slate-950 p-3 space-y-2">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-semibold text-slate-200">
                        Live {activeLayout.paperSize} Arrangement Preview (
                        {activeLayout.arrangement === 'horizontal'
                          ? 'Left + Right Side-by-Side'
                          : 'Top + Bottom Vertical'}
                        )
                      </span>
                      <Badge variant="outline" className="text-[10px]">
                        No Stretch • Exact Proportions
                      </Badge>
                    </div>
                    <div
                      className={`mx-auto rounded-lg bg-white p-3 border border-slate-300 text-slate-800 ${
                        activeLayout.arrangement === 'horizontal'
                          ? 'max-w-md grid grid-cols-2 gap-3 aspect-[297/210] items-center'
                          : 'max-w-[230px] flex flex-col justify-start gap-3 aspect-[210/297]'
                      }`}
                    >
                      <div className="rounded border border-slate-300 bg-slate-50 p-1.5 flex flex-col items-center justify-center min-h-[78px]">
                        {frontPreview ? (
                          /* eslint-disable-next-line @next/next/no-img-element */
                          <img
                            src={frontPreview}
                            alt="Arranged Front Preview"
                            className="max-h-20 w-full object-contain"
                          />
                        ) : (
                          <span className="text-[10px] text-slate-400">
                            {frontFile ? frontFile.name : 'Front Side Slot'}
                          </span>
                        )}
                      </div>
                      <div className="rounded border border-slate-300 bg-slate-50 p-1.5 flex flex-col items-center justify-center min-h-[78px]">
                        {backPreview ? (
                          /* eslint-disable-next-line @next/next/no-img-element */
                          <img
                            src={backPreview}
                            alt="Arranged Back Preview"
                            className="max-h-20 w-full object-contain"
                          />
                        ) : (
                          <span className="text-[10px] text-amber-600">
                            {backFile ? backFile.name : 'Back Side Slot (Required)'}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              /* Standard Single File Upload */
              <div
                onClick={() => frontRef.current?.click()}
                className="rounded-xl border-2 border-dashed border-slate-700 bg-slate-950/70 p-6 text-center cursor-pointer hover:border-emerald-500/60 transition-colors space-y-2"
              >
                {frontFile ? (
                  <div className="space-y-2">
                    <FileCheck2 className="size-8 text-emerald-400 mx-auto" />
                    <div className="font-semibold text-white">
                      {frontFile.name} ({(frontFile.size / 1024).toFixed(0)} KB)
                    </div>
                    {frontPreview && (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img
                        src={frontPreview}
                        alt="Uploaded Preview"
                        className="max-h-48 mx-auto rounded-lg border border-slate-700 object-contain"
                      />
                    )}
                    <div className="text-[11px] text-slate-400">Tap to choose a different file</div>
                  </div>
                ) : (
                  <>
                    <Upload className="size-8 text-emerald-400 mx-auto" />
                    <div className="font-semibold text-white">
                      Tap to Upload {serviceGroup === 'photo' || serviceGroup === 'passport' ? 'Photo Image' : 'PDF or Scanned Document'}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      Supported: PDF, JPG, PNG, WebP • Max {meta.maxFileSizeMb ?? 20} MB
                    </div>
                  </>
                )}
                <input
                  ref={frontRef}
                  type="file"
                  accept=".pdf,.jpg,.jpeg,.png,.webp"
                  onChange={(e) => pickSideFile('front', e.target.files?.[0])}
                  className="hidden"
                />
              </div>
            )}

            {validationError && (
              <div className="rounded-xl border border-rose-500/50 bg-rose-500/10 px-3.5 py-2.5 text-rose-200 flex items-center gap-2">
                <AlertTriangle className="size-4 shrink-0 text-rose-400" />
                <span>{validationError}</span>
              </div>
            )}

            {/* Clear Calculated Total Charge */}
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 flex items-center justify-between gap-2">
              <div>
                <div className="font-semibold text-emerald-300">Estimated Printable Charge</div>
                <div className="text-[11px] text-slate-300">{priceCalc.breakdownLabel}</div>
                {!frontBackRequired && (
                  <div className="text-[10px] text-slate-400">
                    Multi-page PDFs adjust total automatically from exact PDF page count.
                  </div>
                )}
              </div>
              <div className="text-xl font-bold text-white shrink-0">
                ₹{priceCalc.totalInr.toFixed(2)}
              </div>
            </div>

            <Button
              type="button"
              onClick={handleSubmitUpload}
              disabled={submitting}
              className="w-full h-10 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold"
            >
              {submitting ? (
                <>
                  <Loader2 className="size-4 animate-spin mr-2" /> Preparing Print Layout &amp; Preview...
                </>
              ) : (
                'Preview & Continue to Payment'
              )}
            </Button>
          </div>
        ) : (
          /* Order Created: Server-Composed Preview, Payment Selection & Live Tracking */
          <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-5 space-y-5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
              <div>
                <div className="text-[11px] text-slate-400">Your Unique Print Order ID</div>
                <div className="text-lg font-mono font-bold text-emerald-400">{order.jobCode}</div>
              </div>
              <div className="flex items-center gap-2">
                <Badge variant="outline" className="border-sky-500/40 text-sky-300">
                  Stage: {liveStatus?.workflow_stage || 'preview_ready'}
                </Badge>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={refreshOrderStatus}
                  className="h-7 gap-1 border-slate-700"
                >
                  <RefreshCw className="size-3" /> Status
                </Button>
              </div>
            </div>

            <div className="rounded-xl bg-slate-950 border border-slate-800 p-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
              <div>
                <div className="text-slate-400">Service / Package</div>
                <div className="font-semibold truncate">
                  {order.packageName || order.serviceName || 'Print'}
                </div>
              </div>
              <div>
                <div className="text-slate-400">Ordered Copies</div>
                <div className="font-semibold">
                  {order.copies}× ({order.colorMode.toUpperCase()})
                </div>
              </div>
              <div>
                <div className="text-slate-400">Exact Payable</div>
                <div className="font-bold text-emerald-400">
                  ₹{order.estimatedAmountInr.toFixed(2)}
                </div>
              </div>
              <div>
                <div className="text-slate-400">Payment Status</div>
                <div className="font-semibold capitalize">
                  {(liveStatus?.payment_status || 'unpaid').replace(/_/g, ' ')}
                </div>
              </div>
            </div>

            {/* AI Identity-Preserved Passport Photo Crop + Print Sheet Preview */}
            {(order.singlePassportPreviewUrl || order.arrangedPreviewUrl) && (
              <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 space-y-3">
                <div className="font-semibold text-sky-300 text-center">
                  AI-Prepared Print Preview ({order.passportPresetName || order.documentLayout})
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 items-center">
                  {order.singlePassportPreviewUrl && (
                    <div className="rounded-lg border border-slate-800 bg-slate-900 p-2 text-center space-y-1">
                      <div className="text-[10px] text-emerald-400 font-semibold">
                        Identity-Preserved Studio Crop
                      </div>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={order.singlePassportPreviewUrl}
                        alt="AI Cropped Passport Photo"
                        className="max-h-44 mx-auto rounded border border-slate-700 bg-white object-contain"
                      />
                    </div>
                  )}
                  {order.arrangedPreviewUrl && (
                    <div className="rounded-lg border border-slate-800 bg-slate-900 p-2 text-center space-y-1">
                      <div className="text-[10px] text-sky-300 font-semibold">
                        Ready Output Preview ({order.copies} copies)
                      </div>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={order.arrangedPreviewUrl}
                        alt="Arranged Print Output Preview"
                        className="max-h-56 mx-auto rounded border border-slate-700 bg-white object-contain"
                      />
                    </div>
                  )}
                </div>
              </div>
            )}

            {order.qualityIssues.length > 0 && (
              <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-amber-200 space-y-1">
                <div className="font-semibold flex items-center gap-1">
                  <AlertTriangle className="size-4" /> Quality Notice
                </div>
                {order.qualityIssues.map((q, i) => (
                  <div key={i}>• {q}</div>
                ))}
              </div>
            )}

            {liveStatus?.payment_status === 'paid' ? (
              <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-4 text-center space-y-1">
                <CheckCircle2 className="size-7 text-emerald-400 mx-auto" />
                <div className="font-bold text-emerald-300">Payment Verified!</div>
                <p className="text-slate-300">
                  Order {order.jobCode} is confirmed ({liveStatus.workflow_stage || 'approved'}). Collect your prints at the counter.
                </p>
              </div>
            ) : liveStatus?.payment_status === 'verification_pending' ||
              liveStatus?.payment_status === 'cash_pending' ? (
              <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-center space-y-1.5">
                <Clock className="size-7 text-amber-400 mx-auto" />
                <div className="font-bold text-amber-300">
                  {liveStatus.payment_status === 'cash_pending'
                    ? 'Pending Shop Cash Approval'
                    : 'Payment Verification Pending'}
                </div>
                <p className="text-slate-300">
                  Show Order ID <strong>{order.jobCode}</strong> at the counter. Printing starts only after shop verification and approval.
                </p>
              </div>
            ) : (
              /* Two Payment Modes */
              <div className="space-y-4">
                <div className="font-bold text-sm text-white">Choose Payment Method</div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  {meta.onlinePaymentEnabled && (
                    <div className="rounded-xl border border-slate-700 bg-slate-950 p-4 space-y-3">
                      <div className="font-bold flex items-center gap-1.5 text-emerald-400">
                        <CreditCard className="size-4" /> Option A: Online / UPI Payment
                      </div>

                      {meta.paymentGatewayProvider === 'razorpay' && meta.razorpayKeyId && (
                        <Button
                          type="button"
                          onClick={handleRazorpayPay}
                          disabled={paying}
                          className="w-full h-9 bg-emerald-600 hover:bg-emerald-700 text-white text-xs"
                        >
                          Pay ₹{order.estimatedAmountInr.toFixed(2)} Online (Instant Verified)
                        </Button>
                      )}

                      {meta.paymentQrEnabled !== false &&
                        (meta.paymentQrUrl || order.dynamicUpiQrDataUrl) && (
                          <div className="rounded-xl bg-white p-3 text-center text-slate-900 space-y-1.5">
                            <div className="text-[11px] font-bold flex items-center justify-center gap-1">
                              <QrCode className="size-3.5" /> Scan Payment QR (₹{order.estimatedAmountInr.toFixed(2)})
                            </div>
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={meta.paymentQrUrl || order.dynamicUpiQrDataUrl || ''}
                              alt="Shop Payment QR Code"
                              className="size-44 mx-auto object-contain"
                            />
                            {meta.upiId && (
                              <div className="text-[11px] font-mono font-semibold text-emerald-700">
                                {meta.upiId}
                              </div>
                            )}
                          </div>
                        )}

                      {meta.paymentInstructions && (
                        <p className="text-[11px] text-slate-400 leading-relaxed">
                          {meta.paymentInstructions}
                        </p>
                      )}

                      <div className="space-y-1.5 pt-1">
                        <Label className="text-[11px] text-slate-400">
                          After payment, enter UPI Ref / UTR Number:
                        </Label>
                        <div className="flex gap-1.5">
                          <Input
                            value={utrReference}
                            onChange={(e) => setUtrReference(e.target.value)}
                            placeholder="12-digit UTR / Ref ID"
                            className="h-8 bg-slate-900 border-slate-700 text-xs"
                          />
                          <Button
                            type="button"
                            size="sm"
                            onClick={handleSubmitUtr}
                            disabled={paying}
                            className="h-8 shrink-0"
                          >
                            Submit Ref
                          </Button>
                        </div>
                      </div>
                    </div>
                  )}

                  {meta.cashPaymentEnabled && (
                    <div className="rounded-xl border border-slate-700 bg-slate-950 p-4 flex flex-col justify-between space-y-3">
                      <div className="space-y-2">
                        <div className="font-bold flex items-center gap-1.5 text-amber-400">
                          <Banknote className="size-4" /> Option B: Cash at Shop
                        </div>
                        <p className="text-slate-400 leading-relaxed">
                          Pay ₹{order.estimatedAmountInr.toFixed(2)} in cash at the shop counter. Your job stays in Pending Approval until the operator collects cash and approves printing.
                        </p>
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        onClick={handleSelectCash}
                        disabled={paying}
                        className="w-full h-9 border-amber-500/40 text-amber-300 hover:bg-amber-500/10"
                      >
                        Select Cash at Shop
                      </Button>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
