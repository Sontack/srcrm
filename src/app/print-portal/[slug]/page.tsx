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
} from 'lucide-react';
import { useParams } from 'next/navigation';
import { calculatePrintOrderEstimate, DEFAULT_PORTAL_PRICING } from '@/lib/print-studio/portal-pricing';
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
  paymentGatewayProvider?: 'none' | 'static_qr' | 'razorpay';
  razorpayKeyId?: string | null;
  upiId?: string | null;
  upiPayeeName?: string | null;
  paymentQrUrl?: string | null;
  pricing?: typeof DEFAULT_PORTAL_PRICING;
}

interface SubmittedOrder {
  id: string;
  jobCode: string;
  statusToken: string;
  estimatedAmountInr: number;
  pageCount: number;
  copies: number;
  paperSize: string;
  colorMode: string;
  qualityStatus: string;
  qualityIssues: string[];
  previewUrl: string | null;
  dynamicUpiQrDataUrl: string | null;
  upiPayLink: string | null;
}

export default function PublicCustomerPrintPortalPage() {
  const params = useParams<{ slug: string }>();
  const slug = params.slug;

  const [meta, setMeta] = useState<PortalMeta | null>(null);
  const [loading, setLoading] = useState(true);

  // Step 1: Upload Form
  const fileRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [localPreview, setLocalPreview] = useState<string | null>(null);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [serviceType, setServiceType] = useState<'document' | 'passport_photo' | 'photo'>('document');
  const [paperSize, setPaperSize] = useState('A4');
  const [colorMode, setColorMode] = useState<'color' | 'grayscale' | 'bw'>('color');
  const [copies, setCopies] = useState(1);
  const [submitting, setSubmitting] = useState(false);

  // Step 2: Created Order & Payment / Status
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

  const estimatedTotal = useMemo(() => {
    return calculatePrintOrderEstimate({
      serviceType,
      pageCount: 1,
      copies,
      colorMode,
      paperSize,
      pricing: meta?.pricing ?? DEFAULT_PORTAL_PRICING,
    });
  }, [serviceType, copies, colorMode, paperSize, meta?.pricing]);

  const onFilePick = (picked: File | null | undefined) => {
    if (!picked) return;
    setFile(picked);
    if (picked.type.startsWith('image/')) {
      setLocalPreview(URL.createObjectURL(picked));
    } else {
      setLocalPreview(null);
    }
  };

  const handleSubmitUpload = async () => {
    if (!file) {
      toast.error('Please upload a PDF or photo file.');
      return;
    }
    if (!customerName.trim() || !customerPhone.trim()) {
      toast.error('Enter your name and WhatsApp / mobile number.');
      return;
    }
    setSubmitting(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('customerName', customerName.trim());
      fd.append('customerPhone', customerPhone.trim());
      fd.append('serviceType', serviceType);
      fd.append('paperSize', paperSize);
      fd.append('colorMode', colorMode);
      fd.append('copies', String(copies));

      const res = await fetch(`/api/print-portal/${encodeURIComponent(slug)}`, {
        method: 'POST',
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) {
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

      // Dynamically load official Razorpay checkout script
      const script = document.createElement('script');
      script.src = 'https://checkout.razorpay.com/v1/checkout.js';
      script.onload = () => {
        const Rzp = (window as unknown as { Razorpay?: new (opts: Record<string, unknown>) => { open: () => void } }).Razorpay;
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
          <p className="text-xs text-slate-400">{meta?.message || 'Portal unavailable right now.'}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 py-8 px-4">
      <div className="max-w-2xl mx-auto space-y-6">
        {/* Header */}
        <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-5 text-center space-y-1.5">
          <Badge variant="outline" className="border-emerald-500/40 text-emerald-400 text-[11px]">
            Direct Customer Upload Portal
          </Badge>
          <h1 className="text-xl font-bold text-white">{meta.title}</h1>
          <p className="text-xs text-slate-400">{meta.welcomeText}</p>
        </div>

        {!order ? (
          /* Upload & Print Options Card */
          <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-5 space-y-4 text-xs">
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

            <div>
              <Label className="text-xs text-slate-300">Select Print Service</Label>
              <div className="grid grid-cols-3 gap-2 mt-1.5">
                {[
                  { id: 'document', label: 'Document Print' },
                  { id: 'passport_photo', label: 'Passport Photo' },
                  { id: 'photo', label: 'Photo Print' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setServiceType(opt.id as 'document' | 'passport_photo' | 'photo');
                      if (opt.id === 'passport_photo') setPaperSize('4x6');
                      else if (opt.id === 'document') setPaperSize('A4');
                    }}
                    className={`rounded-xl border py-2.5 px-2 text-xs font-semibold transition-colors ${
                      serviceType === opt.id
                        ? 'border-emerald-500 bg-emerald-500/15 text-emerald-300'
                        : 'border-slate-700 bg-slate-950 text-slate-300 hover:border-slate-500'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <Label className="text-xs text-slate-300">Paper Size</Label>
                <select
                  value={paperSize}
                  onChange={(e) => setPaperSize(e.target.value)}
                  className="mt-1 h-9 w-full rounded-md border border-slate-700 bg-slate-950 px-2 text-xs"
                >
                  <option value="A4">A4</option>
                  <option value="Legal">Legal</option>
                  <option value="A3">A3</option>
                  <option value="4x6">4×6 Photo Sheet</option>
                  <option value="5x7">5×7 Photo</option>
                </select>
              </div>
              <div>
                <Label className="text-xs text-slate-300">Print Colour</Label>
                <select
                  value={colorMode}
                  onChange={(e) => setColorMode(e.target.value as 'color' | 'grayscale' | 'bw')}
                  className="mt-1 h-9 w-full rounded-md border border-slate-700 bg-slate-950 px-2 text-xs"
                >
                  <option value="color">Colour</option>
                  <option value="bw">Black &amp; White</option>
                  <option value="grayscale">Grayscale</option>
                </select>
              </div>
              <div>
                <Label className="text-xs text-slate-300">
                  {serviceType === 'passport_photo' ? 'Sheets' : 'Copies'}
                </Label>
                <Input
                  type="number"
                  min={1}
                  max={200}
                  value={copies}
                  onChange={(e) => setCopies(Number(e.target.value))}
                  className="mt-1 h-9 bg-slate-950 border-slate-700 text-xs"
                />
              </div>
            </div>

            {/* File Dropzone & Preview */}
            <div
              onClick={() => fileRef.current?.click()}
              className="rounded-xl border-2 border-dashed border-slate-700 bg-slate-950/70 p-6 text-center cursor-pointer hover:border-emerald-500/60 transition-colors space-y-2"
            >
              {file ? (
                <div className="space-y-2">
                  <FileCheck2 className="size-8 text-emerald-400 mx-auto" />
                  <div className="font-semibold text-white">
                    {file.name} ({(file.size / 1024).toFixed(0)} KB)
                  </div>
                  {localPreview && (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      src={localPreview}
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
                    Tap to Upload PDF, Scan, or Photo
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Supported: PDF, JPG, PNG, WebP • Max {meta.maxFileSizeMb ?? 20} MB
                  </div>
                </>
              )}
              <input
                ref={fileRef}
                type="file"
                accept=".pdf,.jpg,.jpeg,.png,.webp"
                onChange={(e) => onFilePick(e.target.files?.[0])}
                className="hidden"
              />
            </div>

            {/* Clear Estimate */}
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 flex items-center justify-between">
              <div>
                <div className="font-semibold text-emerald-300">Estimated Starting Charge</div>
                <div className="text-[11px] text-slate-400">
                  Final total adjusts automatically if a PDF contains multiple pages.
                </div>
              </div>
              <div className="text-lg font-bold text-white">₹{estimatedTotal.toFixed(2)}</div>
            </div>

            <Button
              type="button"
              onClick={handleSubmitUpload}
              disabled={submitting}
              className="w-full h-10 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold"
            >
              {submitting ? (
                <>
                  <Loader2 className="size-4 animate-spin mr-2" /> Uploading &amp; Verifying File...
                </>
              ) : (
                'Upload File & Continue to Payment'
              )}
            </Button>
          </div>
        ) : (
          /* Order Created: Payment Selection & Live Job Tracking */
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
                <div className="text-slate-400">Pages</div>
                <div className="font-semibold">{order.pageCount} page(s)</div>
              </div>
              <div>
                <div className="text-slate-400">Copies</div>
                <div className="font-semibold">{order.copies}× ({order.paperSize})</div>
              </div>
              <div>
                <div className="text-slate-400">Exact Payable</div>
                <div className="font-bold text-emerald-400">₹{order.estimatedAmountInr.toFixed(2)}</div>
              </div>
              <div>
                <div className="text-slate-400">Payment Status</div>
                <div className="font-semibold capitalize">{liveStatus?.payment_status || 'unpaid'}</div>
              </div>
            </div>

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
                  Tell your Order ID <strong>{order.jobCode}</strong> at the counter. Printing starts only after the shop operator verifies payment and approves the job.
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

                      {(order.dynamicUpiQrDataUrl || meta.paymentQrUrl) && (
                        <div className="rounded-xl bg-white p-3 text-center text-slate-900 space-y-1.5">
                          <div className="text-[11px] font-bold flex items-center justify-center gap-1">
                            <QrCode className="size-3.5" /> Scan Shop UPI QR (₹{order.estimatedAmountInr.toFixed(2)})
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

                      <div className="space-y-1.5 pt-1">
                        <Label className="text-[11px] text-slate-400">
                          After scanning QR, enter UPI Ref / UTR Number:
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
                          Submit your file now and pay ₹{order.estimatedAmountInr.toFixed(2)} in cash at the shop counter. Your job stays in Pending Approval until the operator collects payment and starts printing.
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
