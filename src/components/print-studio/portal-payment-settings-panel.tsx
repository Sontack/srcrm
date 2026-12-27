'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  CreditCard,
  QrCode,
  Upload,
  Save,
  Loader2,
  ExternalLink,
  Copy,
  Check,
  ShieldCheck,
  Trash2,
  Download,
  Printer,
  Plus,
  Pencil,
  IndianRupee,
  LayoutGrid,
  Camera,
  Layers,
  Bell,
} from 'lucide-react';
import type {
  PrintDeviceRecord,
  PrintDocumentLayoutPreset,
  PrintPassportPackage,
  PrintPortalSettingsRecord,
  PrintServiceCatalogItem,
  PrintServiceCategory,
  PrintServicePrinterProfile,
} from '@/types';
import {
  resolveApprovalNotificationSettings,
  resolveBatchRules,
  resolveDocumentLayouts,
  resolvePassportPackages,
  resolveServiceCatalog,
  resolveServicePrinterConfig,
  resolveSheetLayoutSettings,
} from '@/lib/print-studio/portal-pricing';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';

export function PortalPaymentSettingsPanel({
  canEdit,
  devices = [],
}: {
  canEdit: boolean;
  devices?: PrintDeviceRecord[];
}) {
  const [portal, setPortal] = useState<PrintPortalSettingsRecord | null>(null);
  const [portalUrl, setPortalUrl] = useState('');
  const [qrPngUrl, setQrPngUrl] = useState('');
  const [qrHighResPngUrl, setQrHighResPngUrl] = useState('');
  const [qrSvg, setQrSvg] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingQr, setUploadingQr] = useState(false);
  const [copied, setCopied] = useState(false);

  const [gatewaySecret, setGatewaySecret] = useState('');
  const [webhookSecret, setWebhookSecret] = useState('');
  const qrInputRef = useRef<HTMLInputElement>(null);

  // New / Edit Service Modal state (inline drawer)
  const [editingService, setEditingService] = useState<PrintServiceCatalogItem | null>(null);
  // New / Edit Custom Document Layout state (inline drawer)
  const [editingLayout, setEditingLayout] = useState<PrintDocumentLayoutPreset | null>(null);
  // New / Edit Passport Package state (inline drawer)
  const [editingPkg, setEditingPkg] = useState<PrintPassportPackage | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/print-studio/portal', { cache: 'no-store' });
      const data = await res.json();
      if (res.ok && data.portal) {
        const p = data.portal as PrintPortalSettingsRecord;
        const sheets = resolveSheetLayoutSettings(p.a4_sheet_settings, p.sheet_4x6_settings);
        setPortal({
          ...p,
          service_catalog: resolveServiceCatalog(p.service_catalog, p.pricing_rules),
          document_layout_presets: resolveDocumentLayouts(p.document_layout_presets),
          passport_packages: resolvePassportPackages(p.passport_packages),
          service_printer_config: resolveServicePrinterConfig(p.service_printer_config),
          a4_sheet_settings: sheets.a4,
          sheet_4x6_settings: sheets.s4x6,
          batch_printing_rules: resolveBatchRules(p.batch_printing_rules),
          approval_notification_settings: resolveApprovalNotificationSettings(
            p.approval_notification_settings,
          ),
        });
        setPortalUrl(data.portalUrl || '');
        setQrPngUrl(data.qrPngDataUrl || '');
        setQrHighResPngUrl(data.qrHighResPngDataUrl || data.qrPngDataUrl || '');
        setQrSvg(data.qrSvg || '');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSave = async (overridePortal?: PrintPortalSettingsRecord) => {
    const target = overridePortal ?? portal;
    if (!target) return;
    setSaving(true);
    try {
      const res = await fetch('/api/print-studio/portal', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...target,
          payment_gateway_secret: gatewaySecret.trim() || undefined,
          payment_webhook_secret: webhookSecret.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? 'Failed to save Print Studio Portal, Pricing & QR Settings');
        return;
      }
      setGatewaySecret('');
      setWebhookSecret('');
      toast.success('Saved Upload QR, Payment QR, Pricing Catalog & Document Layouts cleanly');
      await load();
    } finally {
      setSaving(false);
    }
  };

  const handleQrFileUpload = async (file: File | undefined | null) => {
    if (!file) return;
    setUploadingQr(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch('/api/print-studio/portal', {
        method: 'PATCH',
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? 'Payment QR upload failed');
        return;
      }
      toast.success('Uploaded shop Payment QR image securely');
      await load();
    } finally {
      setUploadingQr(false);
    }
  };

  const downloadFile = (href: string, filename: string) => {
    const a = document.createElement('a');
    a.href = href;
    a.download = filename;
    a.click();
  };

  const downloadSvg = (svgText: string, filename: string) => {
    const blob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    downloadFile(url, filename);
    URL.revokeObjectURL(url);
  };

  const printPoster = () => {
    if (!qrSvg || !portal) return;
    const win = window.open('', '_blank', 'width=540,height=700');
    if (!win) {
      toast.error('Please allow pop-ups to print the Upload QR Poster');
      return;
    }
    win.document.write(`
      <html>
        <head>
          <title>${portal.portal_title}</title>
          <style>
            body { font-family: Arial, sans-serif; text-align: center; padding: 36px; color: #111; }
            .card { border: 2px solid #0284c7; border-radius: 16px; padding: 28px; display: inline-block; max-width: 400px; }
            h2 { margin: 0 0 8px; color: #0369a1; }
            p { font-size: 13px; color: #444; margin: 6px 0; }
            .qr { margin: 18px auto; }
            .url { font-size: 12px; font-family: monospace; color: #0f172a; word-break: break-all; }
          </style>
        </head>
        <body>
          <div class="card">
            <h2>${portal.portal_title}</h2>
            <p>Scan QR Code to Upload Documents, ID Cards (Front &amp; Back) or Passport Photos</p>
            <div class="qr">${qrSvg}</div>
            <div class="url">${portalUrl}</div>
          </div>
          <script>window.onload = function(){ window.print(); }</script>
        </body>
      </html>
    `);
    win.document.close();
  };

  if (loading || !portal) {
    return (
      <div className="flex items-center justify-center gap-2 py-12 text-xs text-muted-foreground">
        <Loader2 className="size-4 animate-spin" /> Loading Print Studio QR, Pricing &amp; Layout Settings...
      </div>
    );
  }

  const catalog = portal.service_catalog ?? [];
  const layouts = portal.document_layout_presets ?? [];

  const upsertService = () => {
    if (!editingService || !editingService.name.trim()) {
      toast.error('Enter a service name');
      return;
    }
    const clean: PrintServiceCatalogItem = {
      ...editingService,
      name: editingService.name.trim(),
      pricePerUnitInr: Math.max(0, Number(editingService.pricePerUnitInr || 0)),
      minQuantity: Math.max(1, Math.round(Number(editingService.minQuantity || 1))),
    };
    const exists = catalog.some((c) => c.id === clean.id);
    const nextCatalog = exists
      ? catalog.map((c) => (c.id === clean.id ? clean : c))
      : [...catalog, clean];

    const updated = { ...portal, service_catalog: nextCatalog };
    setPortal(updated);
    setEditingService(null);
    void handleSave(updated);
  };

  const deleteService = (id: string) => {
    if (!confirm('Remove this service from customer upload & pricing list? Previous orders stay unaffected.')) return;
    const updated = {
      ...portal,
      service_catalog: catalog.filter((c) => c.id !== id),
    };
    setPortal(updated);
    void handleSave(updated);
  };

  const upsertLayout = () => {
    if (!editingLayout || !editingLayout.name.trim()) {
      toast.error('Enter a layout preset name');
      return;
    }
    const exists = layouts.some((l) => l.id === editingLayout.id);
    const nextLayouts = exists
      ? layouts.map((l) => (l.id === editingLayout.id ? editingLayout : l))
      : [...layouts, editingLayout];

    const updated = { ...portal, document_layout_presets: nextLayouts };
    setPortal(updated);
    setEditingLayout(null);
    void handleSave(updated);
  };

  return (
    <div className="space-y-6 text-xs">
      {/* Header Save Bar */}
      <div className="rounded-xl border border-border bg-card p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold flex items-center gap-2">
            <QrCode className="size-4 text-primary" />
            Print Studio QR Codes, Service Pricing, Document Layouts &amp; Payments
          </h3>
          <p className="text-[11px] text-muted-foreground">
            Customer Upload QR Code is completely separate from your Payment QR Code. Changing prices never modifies older orders.
          </p>
        </div>
        {canEdit && (
          <Button
            type="button"
            size="sm"
            onClick={() => void handleSave()}
            disabled={saving}
            className="h-8 gap-1.5 text-xs bg-emerald-600 hover:bg-emerald-700 text-white"
          >
            {saving ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}
            Save All Print Studio Settings
          </Button>
        )}
      </div>

      {/* SECTION A & B: TWO SEPARATE QR CODES */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        {/* A. CUSTOMER UPLOAD QR CODE */}
        <div className="rounded-xl border border-border bg-card p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-2.5">
            <div>
              <h4 className="font-bold text-sm flex items-center gap-1.5 text-sky-400">
                <QrCode className="size-4" />
                A. Customer Upload QR Code
              </h4>
              <p className="text-[11px] text-muted-foreground">
                Customers scan this to open the live Print Studio upload website.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Badge
                variant="outline"
                className={
                  portal.portal_enabled
                    ? 'border-emerald-500/40 text-emerald-400'
                    : 'border-amber-500/40 text-amber-400'
                }
              >
                {portal.portal_enabled ? 'Uploads Enabled' : 'Disabled'}
              </Badge>
              <Switch
                checked={portal.portal_enabled}
                disabled={!canEdit}
                onCheckedChange={(v) => setPortal({ ...portal, portal_enabled: v })}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-[1fr_170px] items-start">
            <div className="space-y-2.5">
              <div>
                <Label className="text-[11px]">Shop Portal Heading</Label>
                <Input
                  value={portal.portal_title}
                  disabled={!canEdit}
                  onChange={(e) => setPortal({ ...portal, portal_title: e.target.value })}
                  className="mt-1 h-8 text-xs"
                />
              </div>
              <div>
                <Label className="text-[11px]">Customer Welcome Text</Label>
                <Input
                  value={portal.portal_welcome_text}
                  disabled={!canEdit}
                  onChange={(e) => setPortal({ ...portal, portal_welcome_text: e.target.value })}
                  className="mt-1 h-8 text-xs"
                />
              </div>
              <div>
                <Label className="text-[11px]">Max Upload Size (MB)</Label>
                <Input
                  type="number"
                  min={1}
                  max={50}
                  value={portal.max_file_size_mb}
                  disabled={!canEdit}
                  onChange={(e) => setPortal({ ...portal, max_file_size_mb: Number(e.target.value) })}
                  className="mt-1 h-8 w-28 text-xs"
                />
              </div>

              <div className="space-y-1">
                <Label className="text-[11px]">Live Upload Website Link</Label>
                <div className="flex gap-1.5">
                  <Input readOnly value={portalUrl} className="font-mono text-[11px] h-8" />
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={async () => {
                      await navigator.clipboard.writeText(portalUrl);
                      setCopied(true);
                      toast.success('Upload website link copied');
                      setTimeout(() => setCopied(false), 1800);
                    }}
                    className="h-8"
                  >
                    {copied ? <Check className="size-3.5 text-emerald-500" /> : <Copy className="size-3.5" />}
                  </Button>
                  <a
                    href={portalUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex h-8 items-center justify-center rounded-md border border-input px-2.5 hover:bg-muted"
                    title="Test live upload portal"
                  >
                    <ExternalLink className="size-3.5" />
                  </a>
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-border bg-white p-3 text-center space-y-1.5">
              {qrPngUrl && (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img src={qrPngUrl} alt="Customer Upload QR" className="size-36 mx-auto" />
              )}
              <div className="text-[10px] font-bold text-slate-800">SCAN TO UPLOAD</div>
            </div>
          </div>

          <div className="flex flex-wrap gap-2 pt-1">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => qrPngUrl && downloadFile(qrPngUrl, 'print-upload-qr.png')}
              className="h-7 gap-1 text-[11px]"
            >
              <Download className="size-3" /> PNG (Standard)
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() =>
                qrHighResPngUrl && downloadFile(qrHighResPngUrl, 'print-upload-qr-highres-1200px.png')
              }
              className="h-7 gap-1 text-[11px]"
            >
              <Download className="size-3" /> High-Res PNG (1200px)
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => qrSvg && downloadSvg(qrSvg, 'print-upload-qr-vector.svg')}
              className="h-7 gap-1 text-[11px]"
            >
              <Download className="size-3" /> Vector SVG
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={printPoster}
              className="h-7 gap-1 text-[11px]"
            >
              <Printer className="size-3" /> Print Counter Poster
            </Button>
          </div>
        </div>

        {/* B. PAYMENT QR CODE & TWO-MODE PAYMENTS */}
        <div className="rounded-xl border border-border bg-card p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-2.5">
            <div>
              <h4 className="font-bold text-sm flex items-center gap-1.5 text-emerald-400">
                <CreditCard className="size-4" />
                B. Payment QR Code &amp; Payment Modes
              </h4>
              <p className="text-[11px] text-muted-foreground">
                Shown ONLY when customers pay online. Static QR / Cash stays pending until you verify.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Badge
                variant="outline"
                className={
                  portal.payment_qr_enabled !== false
                    ? 'border-emerald-500/40 text-emerald-400'
                    : 'border-amber-500/40 text-amber-400'
                }
              >
                {portal.payment_qr_enabled !== false ? 'Payment QR Enabled' : 'QR Hidden'}
              </Badge>
              <Switch
                checked={portal.payment_qr_enabled !== false}
                disabled={!canEdit}
                onCheckedChange={(v) => setPortal({ ...portal, payment_qr_enabled: v })}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-[1fr_150px] items-start">
            <div className="space-y-2.5">
              <div className="grid grid-cols-2 gap-2">
                <div className="flex items-center justify-between rounded-lg border border-border/70 bg-muted/20 p-2">
                  <span className="font-medium">Online Payment</span>
                  <Switch
                    checked={portal.online_payment_enabled}
                    disabled={!canEdit}
                    onCheckedChange={(v) => setPortal({ ...portal, online_payment_enabled: v })}
                  />
                </div>
                <div className="flex items-center justify-between rounded-lg border border-border/70 bg-muted/20 p-2">
                  <span className="font-medium">Cash at Shop</span>
                  <Switch
                    checked={portal.cash_payment_enabled}
                    disabled={!canEdit}
                    onCheckedChange={(v) => setPortal({ ...portal, cash_payment_enabled: v })}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <Label className="text-[11px]">Shop UPI ID (Optional Auto QR)</Label>
                  <Input
                    value={portal.upi_id}
                    disabled={!canEdit}
                    onChange={(e) => setPortal({ ...portal, upi_id: e.target.value })}
                    placeholder="shop@upi"
                    className="mt-1 h-8 text-xs"
                  />
                </div>
                <div>
                  <Label className="text-[11px]">UPI Payee Name</Label>
                  <Input
                    value={portal.upi_payee_name}
                    disabled={!canEdit}
                    onChange={(e) => setPortal({ ...portal, upi_payee_name: e.target.value })}
                    placeholder="Sandhya Enterprise"
                    className="mt-1 h-8 text-xs"
                  />
                </div>
              </div>

              <div>
                <Label className="text-[11px]">Customer Payment Instructions</Label>
                <Input
                  value={portal.payment_instructions ?? ''}
                  disabled={!canEdit}
                  onChange={(e) => setPortal({ ...portal, payment_instructions: e.target.value })}
                  placeholder="Scan QR with GPay/PhonePe/Paytm and enter your 12-digit UTR..."
                  className="mt-1 h-8 text-xs"
                />
              </div>

              <div className="flex flex-wrap gap-1.5 pt-1">
                {canEdit && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => qrInputRef.current?.click()}
                    disabled={uploadingQr}
                    className="h-7 gap-1 text-[11px]"
                  >
                    {uploadingQr ? <Loader2 className="size-3 animate-spin" /> : <Upload className="size-3" />}
                    {portal.payment_qr_signed_url ? 'Replace Payment QR' : 'Upload Payment QR'}
                  </Button>
                )}
                {portal.payment_qr_signed_url && (
                  <a
                    href={portal.payment_qr_signed_url}
                    download="shop-payment-qr.png"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex h-7 items-center gap-1 rounded-md border border-input px-2 text-[11px] hover:bg-muted"
                  >
                    <Download className="size-3" /> Download QR
                  </a>
                )}
                {portal.payment_qr_signed_url && canEdit && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      setPortal({
                        ...portal,
                        payment_qr_storage_path: null,
                        payment_qr_signed_url: null,
                      })
                    }
                    className="h-7 px-2 text-destructive"
                  >
                    <Trash2 className="size-3" />
                  </Button>
                )}
                <input
                  ref={qrInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) => {
                    void handleQrFileUpload(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                  className="hidden"
                />
              </div>
            </div>

            <div className="rounded-xl border border-border bg-white p-2.5 text-center space-y-1">
              {portal.payment_qr_signed_url ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={portal.payment_qr_signed_url}
                  alt="Merchant Payment QR"
                  className="size-32 mx-auto object-contain"
                />
              ) : (
                <div className="size-32 mx-auto flex items-center justify-center text-[11px] text-slate-500 border border-dashed border-slate-300 rounded">
                  No static QR image uploaded
                </div>
              )}
              <div className="text-[10px] font-bold text-emerald-700">PAYMENT QR ONLY</div>
            </div>
          </div>

          {/* Razorpay Verification Option */}
          <div className="border-t border-border/60 pt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
            <div>
              <Label className="text-[10px]">Verification Mode</Label>
              <select
                value={portal.payment_gateway_provider}
                disabled={!canEdit}
                onChange={(e) =>
                  setPortal({
                    ...portal,
                    payment_gateway_provider: e.target.value as 'none' | 'static_qr' | 'razorpay',
                  })
                }
                className="mt-1 h-7 w-full rounded-md border border-input bg-background px-1.5 text-[11px]"
              >
                <option value="static_qr">Static QR + Admin Verify</option>
                <option value="razorpay">Razorpay Verified</option>
                <option value="none">Cash Only</option>
              </select>
            </div>
            <div>
              <Label className="text-[10px]">Razorpay Key ID</Label>
              <Input
                value={portal.payment_gateway_key_id}
                disabled={!canEdit}
                onChange={(e) => setPortal({ ...portal, payment_gateway_key_id: e.target.value })}
                placeholder="rzp_live_..."
                className="mt-1 h-7 text-[11px]"
              />
            </div>
            <div>
              <Label className="text-[10px]">
                Key Secret {portal.has_gateway_secret ? '✓' : ''}
              </Label>
              <Input
                type="password"
                disabled={!canEdit}
                value={gatewaySecret}
                onChange={(e) => setGatewaySecret(e.target.value)}
                placeholder="••••"
                className="mt-1 h-7 text-[11px]"
              />
            </div>
            <div>
              <Label className="text-[10px]">
                Webhook Secret {portal.has_webhook_secret ? '✓' : ''}
              </Label>
              <Input
                type="password"
                disabled={!canEdit}
                value={webhookSecret}
                onChange={(e) => setWebhookSecret(e.target.value)}
                placeholder="••••"
                className="mt-1 h-7 text-[11px]"
              />
            </div>
          </div>

          <div className="flex items-center justify-between rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-2">
            <div className="flex items-center gap-1.5">
              <ShieldCheck className="size-3.5 text-emerald-400" />
              <span className="text-[11px]">
                Auto-Queue verified payments (never auto-approves screenshots or cash)
              </span>
            </div>
            <Switch
              checked={portal.auto_print_verified_paid}
              disabled={!canEdit}
              onCheckedChange={(v) => setPortal({ ...portal, auto_print_verified_paid: v })}
            />
          </div>
        </div>
      </div>

      {/* SECTION C: PRICING & SERVICE CATALOG MANAGER */}
      <div className="rounded-xl border border-border bg-card p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 pb-3">
          <div>
            <h4 className="font-bold text-sm flex items-center gap-1.5">
              <IndianRupee className="size-4 text-emerald-400" />
              C. Print Studio Pricing &amp; Service Charges (Live Customer Catalog)
            </h4>
            <p className="text-[11px] text-muted-foreground">
              Decide per-page / per-copy pricing for Xerox, Colour Print, Voter Card, Aadhaar Card, Passport Photo, 4×6 &amp; custom sizes. Old orders keep their frozen price snapshot.
            </p>
          </div>
          {canEdit && (
            <Button
              type="button"
              size="sm"
              onClick={() =>
                setEditingService({
                  id: `svc_${Date.now()}`,
                  name: '',
                  category: 'custom',
                  paperSize: 'A4',
                  colorMode: 'color',
                  allowDoubleSided: false,
                  requiresFrontBack: false,
                  pricePerUnitInr: 10,
                  minQuantity: 1,
                  enabled: true,
                })
              }
              className="h-8 gap-1 text-xs"
            >
              <Plus className="size-3.5" /> Add Custom Service / Size
            </Button>
          )}
        </div>

        {/* Inline Editor Form for Adding/Editing Service Price */}
        {editingService && (
          <div className="rounded-xl border border-primary/40 bg-primary/5 p-3.5 space-y-3">
            <div className="font-bold text-xs">
              {catalog.some((c) => c.id === editingService.id) ? 'Edit Service & Price' : 'New Print Service'}
            </div>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div className="sm:col-span-2">
                <Label className="text-[11px]">Service Name *</Label>
                <Input
                  value={editingService.name}
                  onChange={(e) => setEditingService({ ...editingService, name: e.target.value })}
                  placeholder="e.g. A3 B&W Xerox or 5×7 Glossy Photo"
                  className="mt-1 h-8 text-xs"
                />
              </div>
              <div>
                <Label className="text-[11px]">Category</Label>
                <select
                  value={editingService.category}
                  onChange={(e) => {
                    const cat = e.target.value as PrintServiceCategory;
                    setEditingService({
                      ...editingService,
                      category: cat,
                      colorMode: cat === 'document_xerox' ? 'bw' : editingService.colorMode,
                      requiresFrontBack: cat === 'id_card_layout' ? true : editingService.requiresFrontBack,
                    });
                  }}
                  className="mt-1 h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                >
                  <option value="document_xerox">Document Xerox (B&amp;W Only)</option>
                  <option value="id_card_layout">ID Card / Front &amp; Back</option>
                  <option value="color_document">Colour Document</option>
                  <option value="photo_printing">Photo Printing (Colour)</option>
                  <option value="passport_photo">Passport Photo</option>
                  <option value="custom">Custom Service</option>
                </select>
              </div>
              <div>
                <Label className="text-[11px]">Paper Size</Label>
                <Input
                  value={editingService.paperSize}
                  onChange={(e) => setEditingService({ ...editingService, paperSize: e.target.value })}
                  placeholder="A4, 4x6, 5x7, Legal"
                  className="mt-1 h-8 text-xs"
                />
              </div>
              <div>
                <Label className="text-[11px]">Colour Mode</Label>
                <select
                  value={editingService.category === 'document_xerox' ? 'bw' : editingService.colorMode}
                  disabled={editingService.category === 'document_xerox'}
                  onChange={(e) =>
                    setEditingService({
                      ...editingService,
                      colorMode: e.target.value as 'bw' | 'color' | 'grayscale',
                    })
                  }
                  className="mt-1 h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                >
                  <option value="bw">Black &amp; White</option>
                  <option value="color">Colour</option>
                  <option value="grayscale">Grayscale</option>
                </select>
              </div>
              <div>
                <Label className="text-[11px]">Price / Page or Copy (₹)</Label>
                <Input
                  type="number"
                  min={0}
                  step="0.5"
                  value={editingService.pricePerUnitInr}
                  onChange={(e) =>
                    setEditingService({ ...editingService, pricePerUnitInr: Number(e.target.value) })
                  }
                  className="mt-1 h-8 text-xs"
                />
              </div>
              <div>
                <Label className="text-[11px]">Double-Sided / Page (₹)</Label>
                <Input
                  type="number"
                  min={0}
                  step="0.5"
                  disabled={!editingService.allowDoubleSided}
                  value={editingService.doubleSidedPricePerUnitInr ?? ''}
                  onChange={(e) =>
                    setEditingService({
                      ...editingService,
                      doubleSidedPricePerUnitInr: Number(e.target.value),
                    })
                  }
                  placeholder="Optional"
                  className="mt-1 h-8 text-xs"
                />
              </div>
              <div>
                <Label className="text-[11px]">Min Order Qty</Label>
                <Input
                  type="number"
                  min={1}
                  value={editingService.minQuantity}
                  onChange={(e) =>
                    setEditingService({ ...editingService, minQuantity: Number(e.target.value) })
                  }
                  className="mt-1 h-8 text-xs"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-4 pt-1">
              <label className="flex items-center gap-1.5 cursor-pointer">
                <Switch
                  checked={Boolean(editingService.allowDoubleSided)}
                  onCheckedChange={(v) =>
                    setEditingService({ ...editingService, allowDoubleSided: v })
                  }
                />
                <span>Allow Double-Sided Option</span>
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <Switch
                  checked={editingService.requiresFrontBack}
                  onCheckedChange={(v) =>
                    setEditingService({ ...editingService, requiresFrontBack: v })
                  }
                />
                <span>Mandatory Front &amp; Back Upload</span>
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <Switch
                  checked={editingService.enabled}
                  onCheckedChange={(v) => setEditingService({ ...editingService, enabled: v })}
                />
                <span>Enabled on Customer Portal</span>
              </label>

              <div className="ml-auto flex gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setEditingService(null)}
                  className="h-7 text-xs"
                >
                  Cancel
                </Button>
                <Button type="button" size="sm" onClick={upsertService} className="h-7 text-xs">
                  Save Service Price
                </Button>
              </div>
            </div>
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead className="border-b border-border text-[11px] text-muted-foreground">
              <tr>
                <th className="py-2 pr-3">Service Name</th>
                <th className="py-2 pr-3">Paper Size</th>
                <th className="py-2 pr-3">Colour</th>
                <th className="py-2 pr-3">Single / Copy (₹)</th>
                <th className="py-2 pr-3">Double-Sided (₹)</th>
                <th className="py-2 pr-3">Min Qty</th>
                <th className="py-2 pr-3">Status</th>
                {canEdit && <th className="py-2 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-border/50">
              {catalog.map((svc) => (
                <tr key={svc.id} className={!svc.enabled ? 'opacity-55' : ''}>
                  <td className="py-2 pr-3">
                    <div className="font-semibold">{svc.name}</div>
                    <div className="text-[10px] text-muted-foreground">
                      {svc.requiresFrontBack ? 'Front + Back Mandatory' : 'Single / Multi-page File'}
                      {svc.description ? ` • ${svc.description}` : ''}
                    </div>
                  </td>
                  <td className="py-2 pr-3">{svc.paperSize}</td>
                  <td className="py-2 pr-3">
                    <Badge variant="outline" className="text-[10px]">
                      {svc.colorMode === 'bw' ? 'B&W Only' : svc.colorMode === 'color' ? 'Colour' : 'Grayscale'}
                    </Badge>
                  </td>
                  <td className="py-2 pr-3 font-bold text-emerald-400">
                    ₹{svc.pricePerUnitInr.toFixed(2)}
                  </td>
                  <td className="py-2 pr-3">
                    {svc.allowDoubleSided && svc.doubleSidedPricePerUnitInr
                      ? `₹${svc.doubleSidedPricePerUnitInr.toFixed(2)}`
                      : '—'}
                  </td>
                  <td className="py-2 pr-3">{svc.minQuantity}</td>
                  <td className="py-2 pr-3">
                    <Switch
                      checked={svc.enabled}
                      disabled={!canEdit}
                      onCheckedChange={(v) => {
                        const next = {
                          ...portal,
                          service_catalog: catalog.map((c) =>
                            c.id === svc.id ? { ...c, enabled: v } : c,
                          ),
                        };
                        setPortal(next);
                        void handleSave(next);
                      }}
                    />
                  </td>
                  {canEdit && (
                    <td className="py-2 text-right space-x-1 whitespace-nowrap">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => setEditingService({ ...svc })}
                        className="h-7 px-2"
                        title="Edit price"
                      >
                        <Pencil className="size-3.5" />
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => deleteService(svc.id)}
                        className="h-7 px-2 text-destructive"
                        title="Delete service"
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* SECTION D: DOCUMENT LAYOUT PRESETS (FRONT & BACK ON A4) */}
      <div className="rounded-xl border border-border bg-card p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 pb-3">
          <div>
            <h4 className="font-bold text-sm flex items-center gap-1.5">
              <LayoutGrid className="size-4 text-sky-400" />
              D. Front &amp; Back Document Layout Presets
            </h4>
            <p className="text-[11px] text-muted-foreground">
              Built-in A. Small Voter Card (Top+Bottom on Portrait A4) &amp; B. Large Aadhaar Card (Side-by-Side on A4), plus C. Custom Layout Presets.
            </p>
          </div>
          {canEdit && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() =>
                setEditingLayout({
                  id: `custom_layout_${Date.now()}`,
                  name: 'Custom Front + Back Layout',
                  arrangement: 'vertical',
                  paperSize: 'A4',
                  orientation: 'portrait',
                  slotWidthMm: 100,
                  slotHeightMm: 65,
                  marginTopMm: 20,
                  marginLeftMm: 20,
                  spacingMm: 12,
                  alignment: 'center',
                  scalePercent: 100,
                  colorMode: 'color',
                  isBuiltIn: false,
                  description: 'Custom document arrangement',
                })
              }
              className="h-8 gap-1 text-xs"
            >
              <Plus className="size-3.5" /> Create Custom Layout Preset
            </Button>
          )}
        </div>

        {editingLayout && (
          <div className="rounded-xl border border-sky-500/40 bg-sky-500/5 p-3.5 space-y-3">
            <div className="font-bold text-xs">Customize Document Layout Preset</div>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div className="sm:col-span-2">
                <Label className="text-[11px]">Preset Name</Label>
                <Input
                  value={editingLayout.name}
                  onChange={(e) => setEditingLayout({ ...editingLayout, name: e.target.value })}
                  className="mt-1 h-8 text-xs"
                />
              </div>
              <div>
                <Label className="text-[11px]">Arrangement</Label>
                <select
                  value={editingLayout.arrangement}
                  onChange={(e) =>
                    setEditingLayout({
                      ...editingLayout,
                      arrangement: e.target.value as 'vertical' | 'horizontal',
                    })
                  }
                  className="mt-1 h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                >
                  <option value="vertical">Vertical (Front Top / Back Below)</option>
                  <option value="horizontal">Horizontal (Side by Side)</option>
                </select>
              </div>
              <div>
                <Label className="text-[11px]">Orientation</Label>
                <select
                  value={editingLayout.orientation}
                  onChange={(e) =>
                    setEditingLayout({
                      ...editingLayout,
                      orientation: e.target.value as 'portrait' | 'landscape',
                    })
                  }
                  className="mt-1 h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                >
                  <option value="portrait">Portrait</option>
                  <option value="landscape">Landscape</option>
                </select>
              </div>
              <div>
                <Label className="text-[11px]">Slot Width (mm)</Label>
                <Input
                  type="number"
                  value={editingLayout.slotWidthMm}
                  onChange={(e) =>
                    setEditingLayout({ ...editingLayout, slotWidthMm: Number(e.target.value) })
                  }
                  className="mt-1 h-8 text-xs"
                />
              </div>
              <div>
                <Label className="text-[11px]">Slot Height (mm)</Label>
                <Input
                  type="number"
                  value={editingLayout.slotHeightMm}
                  onChange={(e) =>
                    setEditingLayout({ ...editingLayout, slotHeightMm: Number(e.target.value) })
                  }
                  className="mt-1 h-8 text-xs"
                />
              </div>
              <div>
                <Label className="text-[11px]">Spacing (mm)</Label>
                <Input
                  type="number"
                  value={editingLayout.spacingMm}
                  onChange={(e) =>
                    setEditingLayout({ ...editingLayout, spacingMm: Number(e.target.value) })
                  }
                  className="mt-1 h-8 text-xs"
                />
              </div>
              <div>
                <Label className="text-[11px]">Scale (%)</Label>
                <Input
                  type="number"
                  min={40}
                  max={160}
                  value={editingLayout.scalePercent}
                  onChange={(e) =>
                    setEditingLayout({ ...editingLayout, scalePercent: Number(e.target.value) })
                  }
                  className="mt-1 h-8 text-xs"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setEditingLayout(null)}
                className="h-7 text-xs"
              >
                Cancel
              </Button>
              <Button type="button" size="sm" onClick={upsertLayout} className="h-7 text-xs">
                Save Layout Preset
              </Button>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {layouts.map((l) => (
            <div key={l.id} className="rounded-lg border border-border/80 bg-muted/15 p-3 space-y-1.5">
              <div className="flex items-start justify-between gap-2">
                <div className="font-semibold">{l.name}</div>
                <Badge variant="outline" className="text-[10px] shrink-0">
                  {l.arrangement === 'horizontal' ? 'Left + Right' : 'Top + Bottom'}
                </Badge>
              </div>
              <div className="text-[11px] text-muted-foreground">
                {l.paperSize} ({l.orientation}) • Box: {l.slotWidthMm}×{l.slotHeightMm}mm • Gap: {l.spacingMm}mm • {l.scalePercent}%
              </div>
              {canEdit && (
                <div className="flex gap-2 pt-1">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setEditingLayout({ ...l })}
                    className="h-7 text-[11px]"
                  >
                    Edit Dimensions
                  </Button>
                  {!l.isBuiltIn && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        const next = {
                          ...portal,
                          document_layout_presets: layouts.filter((item) => item.id !== l.id),
                        };
                        setPortal(next);
                        void handleSave(next);
                      }}
                      className="h-7 text-[11px] text-destructive"
                    >
                      Delete
                    </Button>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* SECTION E: CUSTOMER PASSPORT PHOTO PACKAGES & PRICING */}
      {(() => {
        const packages = portal.passport_packages ?? resolvePassportPackages([]);
        const svcPrinters = resolveServicePrinterConfig(portal.service_printer_config);
        const sheets = resolveSheetLayoutSettings(
          portal.a4_sheet_settings,
          portal.sheet_4x6_settings,
        );
        const batchRules = resolveBatchRules(portal.batch_printing_rules);
        const notifCfg = resolveApprovalNotificationSettings(portal.approval_notification_settings);
        const allPrinters = Array.from(
          new Set(
            devices.flatMap((d) => [
              ...(d.printers ?? []).map((p) => p.name),
              ...(d.default_printer_name ? [d.default_printer_name] : []),
            ]),
          ),
        ).filter(Boolean);

        const upsertPkg = () => {
          if (!editingPkg || !editingPkg.name.trim()) {
            toast.error('Enter a package name');
            return;
          }
          const clean: PrintPassportPackage = {
            ...editingPkg,
            name: editingPkg.name.trim(),
            copies: Math.max(1, Math.round(Number(editingPkg.copies || 1))),
            priceInr: Math.max(0, Number(editingPkg.priceInr || 0)),
          };
          const exists = packages.some((x) => x.id === clean.id);
          const next = {
            ...portal,
            passport_packages: exists
              ? packages.map((x) => (x.id === clean.id ? clean : x))
              : [...packages, clean],
          };
          setPortal(next);
          setEditingPkg(null);
          void handleSave(next);
        };

        const updateServicePrinter = (
          key: 'passport_photo' | 'document_xerox' | 'color_photo',
          patch: Partial<PrintServicePrinterProfile>,
        ) => {
          setPortal({
            ...portal,
            service_printer_config: {
              ...svcPrinters,
              [key]: { ...svcPrinters[key], ...patch },
            },
          });
        };

        return (
          <>
            <div className="rounded-xl border border-border bg-card p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 pb-3">
                <div>
                  <h4 className="font-bold text-sm flex items-center gap-1.5">
                    <Camera className="size-4 text-sky-400" />
                    E. Customer Passport Photo Packages &amp; Copy Pricing
                  </h4>
                  <p className="text-[11px] text-muted-foreground">
                    Customers only see enabled copy packages (e.g. Basic 3 copies ₹20, Standard 6 copies ₹30, Premium 12 copies ₹50). Add unlimited packages or edit quantities and prices anytime.
                  </p>
                </div>
                {canEdit && (
                  <Button
                    type="button"
                    size="sm"
                    onClick={() =>
                      setEditingPkg({
                        id: `pkg_${Date.now()}`,
                        name: '',
                        copies: 4,
                        priceInr: 25,
                        paperSize: '4x6',
                        enabled: true,
                        description: '',
                      })
                    }
                    className="h-8 gap-1 text-xs"
                  >
                    <Plus className="size-3.5" /> Add Photo Package
                  </Button>
                )}
              </div>

              {editingPkg && (
                <div className="rounded-xl border border-primary/40 bg-primary/5 p-3.5 space-y-3">
                  <div className="font-bold text-xs">
                    {packages.some((x) => x.id === editingPkg.id) ? 'Edit Photo Package' : 'New Photo Package'}
                  </div>
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                    <div>
                      <Label className="text-[11px]">Package Name *</Label>
                      <Input
                        value={editingPkg.name}
                        onChange={(e) => setEditingPkg({ ...editingPkg, name: e.target.value })}
                        placeholder="e.g. Basic, Jumbo"
                        className="mt-1 h-8 text-xs"
                      />
                    </div>
                    <div>
                      <Label className="text-[11px]">Copies Count *</Label>
                      <Input
                        type="number"
                        min={1}
                        max={200}
                        value={editingPkg.copies}
                        onChange={(e) =>
                          setEditingPkg({ ...editingPkg, copies: Number(e.target.value) })
                        }
                        className="mt-1 h-8 text-xs"
                      />
                    </div>
                    <div>
                      <Label className="text-[11px]">Package Price (₹) *</Label>
                      <Input
                        type="number"
                        min={0}
                        step="1"
                        value={editingPkg.priceInr}
                        onChange={(e) =>
                          setEditingPkg({ ...editingPkg, priceInr: Number(e.target.value) })
                        }
                        className="mt-1 h-8 text-xs"
                      />
                    </div>
                    <div>
                      <Label className="text-[11px]">Short Customer Note</Label>
                      <Input
                        value={editingPkg.description ?? ''}
                        onChange={(e) =>
                          setEditingPkg({ ...editingPkg, description: e.target.value })
                        }
                        placeholder="Most Popular"
                        className="mt-1 h-8 text-xs"
                      />
                    </div>
                  </div>
                  <div className="flex justify-end gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => setEditingPkg(null)}
                      className="h-7 text-xs"
                    >
                      Cancel
                    </Button>
                    <Button type="button" size="sm" onClick={upsertPkg} className="h-7 text-xs">
                      Save Package
                    </Button>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                {packages.map((pkg) => (
                  <div
                    key={pkg.id}
                    className={`rounded-xl border p-3 space-y-2 ${
                      pkg.enabled ? 'border-border bg-background/60' : 'border-border/50 opacity-55'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="font-bold text-sm">{pkg.name}</div>
                      <Badge variant="outline" className="border-emerald-500/40 text-emerald-400 font-bold">
                        {pkg.copies} Copies • ₹{pkg.priceInr}
                      </Badge>
                    </div>
                    {pkg.description && (
                      <div className="text-[11px] text-muted-foreground">{pkg.description}</div>
                    )}
                    {canEdit && (
                      <div className="flex items-center justify-between pt-1">
                        <Switch
                          checked={pkg.enabled}
                          onCheckedChange={(v) => {
                            const next = {
                              ...portal,
                              passport_packages: packages.map((x) =>
                                x.id === pkg.id ? { ...x, enabled: v } : x,
                              ),
                            };
                            setPortal(next);
                            void handleSave(next);
                          }}
                        />
                        <div className="flex gap-1">
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() => setEditingPkg({ ...pkg })}
                            className="h-7 px-2"
                          >
                            <Pencil className="size-3.5" />
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              const next = {
                                ...portal,
                                passport_packages: packages.filter((x) => x.id !== pkg.id),
                              };
                              setPortal(next);
                              void handleSave(next);
                            }}
                            className="h-7 px-2 text-destructive"
                          >
                            <Trash2 className="size-3.5" />
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* SECTION F: ADMIN-ONLY PER-SERVICE PRINTER, PAPER & PRINT QUALITY ROUTING */}
            <div className="rounded-xl border border-border bg-card p-4 space-y-4">
              <div className="border-b border-border/60 pb-3">
                <h4 className="font-bold text-sm flex items-center gap-1.5">
                  <Printer className="size-4 text-primary" />
                  F. Admin-Only Printer, Paper Type &amp; Service Routing
                </h4>
                <p className="text-[11px] text-muted-foreground">
                  Assign different printers, paper sizes &amp; paper types per service. Customers NEVER see or change your printer settings.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                {(
                  [
                    { key: 'passport_photo', title: '1. Passport Photo Printer' },
                    { key: 'document_xerox', title: '2. Document Xerox (B&W Only)' },
                    { key: 'color_photo', title: '3. Colour Photo Printer' },
                  ] as const
                ).map((row) => {
                  const cfg = svcPrinters[row.key];
                  return (
                    <div
                      key={row.key}
                      className="rounded-xl border border-border/80 bg-muted/15 p-3 space-y-2.5"
                    >
                      <div className="font-bold">{row.title}</div>
                      <div>
                        <Label className="text-[10px]">Default Connected Printer</Label>
                        <Input
                          list="service-printer-datalist"
                          value={cfg.printerName}
                          disabled={!canEdit}
                          onChange={(e) =>
                            updateServicePrinter(row.key, { printerName: e.target.value })
                          }
                          placeholder="Leave blank for PC default"
                          className="mt-1 h-8 text-xs"
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <Label className="text-[10px]">Paper Size</Label>
                          <select
                            value={cfg.paperSize}
                            disabled={!canEdit}
                            onChange={(e) =>
                              updateServicePrinter(row.key, {
                                paperSize: e.target.value as PrintServicePrinterProfile['paperSize'],
                              })
                            }
                            className="mt-1 h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                          >
                            <option value="4x6">4×6 inch</option>
                            <option value="A4">A4</option>
                            <option value="5x7">5×7 inch</option>
                            <option value="A3">A3</option>
                            <option value="Legal">Legal</option>
                          </select>
                        </div>
                        <div>
                          <Label className="text-[10px]">Paper Type</Label>
                          <select
                            value={cfg.paperType}
                            disabled={!canEdit}
                            onChange={(e) =>
                              updateServicePrinter(row.key, {
                                paperType: e.target.value as PrintServicePrinterProfile['paperType'],
                              })
                            }
                            className="mt-1 h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                          >
                            <option value="plain">Plain Paper</option>
                            <option value="glossy">Glossy</option>
                            <option value="matte">Matte</option>
                            <option value="photo">Photo Paper</option>
                            <option value="cardstock">Cardstock</option>
                          </select>
                        </div>
                      </div>
                      <div>
                        <Label className="text-[10px]">Print Quality</Label>
                        <select
                          value={cfg.printQuality}
                          disabled={!canEdit}
                          onChange={(e) =>
                            updateServicePrinter(row.key, {
                              printQuality: e.target.value as PrintServicePrinterProfile['printQuality'],
                            })
                          }
                          className="mt-1 h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                        >
                          <option value="draft">Draft</option>
                          <option value="normal">Normal</option>
                          <option value="high">High</option>
                          <option value="photo">Photo Studio Quality</option>
                        </select>
                      </div>
                    </div>
                  );
                })}
              </div>
              <datalist id="service-printer-datalist">
                {allPrinters.map((name) => (
                  <option key={name} value={name} />
                ))}
              </datalist>
            </div>

            {/* SECTION G: A4 & 4x6 SHEET LAYOUTS, BATCH RULES & APPROVAL NOTIFICATIONS */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="rounded-xl border border-border bg-card p-4 space-y-3">
                <h4 className="font-bold text-sm flex items-center gap-1.5">
                  <Layers className="size-4 text-sky-400" />
                  G. A4 &amp; 4×6 Sheet Layout + Batch Printing Rules
                </h4>
                <div className="grid grid-cols-2 gap-3">
                  <div className="rounded-lg border border-border/70 p-2.5 space-y-2">
                    <div className="font-semibold">A4 Batch Sheet Defaults</div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <div>
                        <Label className="text-[10px]">Margin (mm)</Label>
                        <Input
                          type="number"
                          value={sheets.a4.marginMm}
                          disabled={!canEdit}
                          onChange={(e) =>
                            setPortal({
                              ...portal,
                              a4_sheet_settings: {
                                ...sheets.a4,
                                marginMm: Number(e.target.value),
                              },
                            })
                          }
                          className="mt-0.5 h-7 text-xs"
                        />
                      </div>
                      <div>
                        <Label className="text-[10px]">Gap (mm)</Label>
                        <Input
                          type="number"
                          value={sheets.a4.spacingMm}
                          disabled={!canEdit}
                          onChange={(e) =>
                            setPortal({
                              ...portal,
                              a4_sheet_settings: {
                                ...sheets.a4,
                                spacingMm: Number(e.target.value),
                              },
                            })
                          }
                          className="mt-0.5 h-7 text-xs"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="rounded-lg border border-border/70 p-2.5 space-y-2">
                    <div className="font-semibold">4×6 Sheet Defaults</div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <div>
                        <Label className="text-[10px]">Margin (mm)</Label>
                        <Input
                          type="number"
                          value={sheets.s4x6.marginMm}
                          disabled={!canEdit}
                          onChange={(e) =>
                            setPortal({
                              ...portal,
                              sheet_4x6_settings: {
                                ...sheets.s4x6,
                                marginMm: Number(e.target.value),
                              },
                            })
                          }
                          className="mt-0.5 h-7 text-xs"
                        />
                      </div>
                      <div>
                        <Label className="text-[10px]">Gap (mm)</Label>
                        <Input
                          type="number"
                          value={sheets.s4x6.spacingMm}
                          disabled={!canEdit}
                          onChange={(e) =>
                            setPortal({
                              ...portal,
                              sheet_4x6_settings: {
                                ...sheets.s4x6,
                                spacingMm: Number(e.target.value),
                              },
                            })
                          }
                          className="mt-0.5 h-7 text-xs"
                        />
                      </div>
                    </div>
                  </div>
                </div>

                <div className="space-y-2 pt-1">
                  <div className="flex items-center justify-between">
                    <span>Combine multiple customers onto one sheet</span>
                    <Switch
                      checked={batchRules.allowMultiCustomerBatch}
                      disabled={!canEdit}
                      onCheckedChange={(v) =>
                        setPortal({
                          ...portal,
                          batch_printing_rules: { ...batchRules, allowMultiCustomerBatch: v },
                        })
                      }
                    />
                  </div>
                  <div className="flex items-center justify-between">
                    <span>Preserve customer package copy counts automatically</span>
                    <Switch
                      checked={batchRules.preserveCustomerPackageCopies}
                      disabled={!canEdit}
                      onCheckedChange={(v) =>
                        setPortal({
                          ...portal,
                          batch_printing_rules: {
                            ...batchRules,
                            preserveCustomerPackageCopies: v,
                          },
                        })
                      }
                    />
                  </div>
                  <div className="flex items-center justify-between">
                    <span>Auto-create additional pages on sheet overflow</span>
                    <Switch
                      checked={batchRules.autoCreateAdditionalSheets}
                      disabled={!canEdit}
                      onCheckedChange={(v) =>
                        setPortal({
                          ...portal,
                          batch_printing_rules: { ...batchRules, autoCreateAdditionalSheets: v },
                        })
                      }
                    />
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-border bg-card p-4 space-y-3">
                <h4 className="font-bold text-sm flex items-center gap-1.5">
                  <Bell className="size-4 text-amber-400" />
                  H. Print Approval Notifications &amp; Owner Control
                </h4>
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between rounded-lg border border-border/70 p-2.5">
                    <div>
                      <div className="font-semibold">Notify CRM Admins on Verified Paid Order</div>
                      <div className="text-[10px] text-muted-foreground">
                        Sends approval alert with Customer Name, Package, Copies &amp; Order ID.
                      </div>
                    </div>
                    <Switch
                      checked={notifCfg.notifyOnPaidOrder}
                      disabled={!canEdit}
                      onCheckedChange={(v) =>
                        setPortal({
                          ...portal,
                          approval_notification_settings: { ...notifCfg, notifyOnPaidOrder: v },
                        })
                      }
                    />
                  </div>

                  <div className="flex items-center justify-between rounded-lg border border-border/70 p-2.5">
                    <div>
                      <div className="font-semibold">Notify CRM Admins on Cash at Shop Order</div>
                      <div className="text-[10px] text-muted-foreground">
                        Alerts shop operator to collect cash and click Approve &amp; Print.
                      </div>
                    </div>
                    <Switch
                      checked={notifCfg.notifyOnCashOrder}
                      disabled={!canEdit}
                      onCheckedChange={(v) =>
                        setPortal({
                          ...portal,
                          approval_notification_settings: { ...notifCfg, notifyOnCashOrder: v },
                        })
                      }
                    />
                  </div>

                  <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-2.5 text-[11px] text-emerald-300 flex items-center gap-2">
                    <ShieldCheck className="size-4 shrink-0" />
                    <span>
                      <strong>Final Owner Approval Enforced:</strong> Paid or cash orders NEVER print until you explicitly click Approve &amp; Print.
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </>
        );
      })()}
    </div>
  );
}
