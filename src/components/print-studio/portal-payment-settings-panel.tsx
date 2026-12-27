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
} from 'lucide-react';
import type { PrintPortalSettingsRecord } from '@/types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';

export function PortalPaymentSettingsPanel({ canEdit }: { canEdit: boolean }) {
  const [portal, setPortal] = useState<PrintPortalSettingsRecord | null>(null);
  const [portalUrl, setPortalUrl] = useState('');
  const [qrPngUrl, setQrPngUrl] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingQr, setUploadingQr] = useState(false);
  const [copied, setCopied] = useState(false);

  const [gatewaySecret, setGatewaySecret] = useState('');
  const [webhookSecret, setWebhookSecret] = useState('');
  const qrInputRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/print-studio/portal', { cache: 'no-store' });
      const data = await res.json();
      if (res.ok && data.portal) {
        setPortal(data.portal);
        setPortalUrl(data.portalUrl || '');
        setQrPngUrl(data.qrPngDataUrl || '');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSave = async () => {
    if (!portal) return;
    setSaving(true);
    try {
      const res = await fetch('/api/print-studio/portal', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...portal,
          payment_gateway_secret: gatewaySecret.trim() || undefined,
          payment_webhook_secret: webhookSecret.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? 'Failed to save Portal & Payment Settings');
        return;
      }
      setGatewaySecret('');
      setWebhookSecret('');
      toast.success('Portal QR, Pricing & Payment settings saved cleanly');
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

  if (loading || !portal) {
    return (
      <div className="flex items-center justify-center gap-2 py-12 text-xs text-muted-foreground">
        <Loader2 className="size-4 animate-spin" /> Loading Portal &amp; Payment Configuration...
      </div>
    );
  }

  return (
    <div className="space-y-6 text-xs">
      {/* Header Save Bar */}
      <div className="rounded-xl border border-border bg-card p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold flex items-center gap-2">
            <CreditCard className="size-4 text-primary" />
            Customer Upload Portal QR &amp; Two-Mode Payment Configuration
          </h3>
          <p className="text-[11px] text-muted-foreground">
            Online Payment (Static QR / Verified Razorpay Gateway) + Cash at Shop controls, per-page pricing &amp; auto-print after verified payment.
          </p>
        </div>
        {canEdit && (
          <Button
            type="button"
            size="sm"
            onClick={handleSave}
            disabled={saving}
            className="h-8 gap-1.5 text-xs bg-emerald-600 hover:bg-emerald-700 text-white"
          >
            {saving ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}
            Save Portal &amp; Payment Settings
          </Button>
        )}
      </div>

      {/* 1. Customer Upload Portal QR */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1.3fr_1fr]">
        <div className="rounded-xl border border-border bg-card p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="font-bold text-sm flex items-center gap-1.5">
              <QrCode className="size-4 text-sky-400" />
              Customer Print Upload Portal Settings
            </h4>
            <div className="flex items-center gap-2">
              <Switch
                checked={portal.portal_enabled}
                disabled={!canEdit}
                onCheckedChange={(v) => setPortal({ ...portal, portal_enabled: v })}
              />
              <span>{portal.portal_enabled ? 'Enabled' : 'Disabled'}</span>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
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
              <Label className="text-[11px]">Max Upload File Size (MB)</Label>
              <Input
                type="number"
                min={1}
                max={50}
                value={portal.max_file_size_mb}
                disabled={!canEdit}
                onChange={(e) => setPortal({ ...portal, max_file_size_mb: Number(e.target.value) })}
                className="mt-1 h-8 text-xs"
              />
            </div>
            <div className="sm:col-span-2">
              <Label className="text-[11px]">Customer Welcome Note</Label>
              <Input
                value={portal.portal_welcome_text}
                disabled={!canEdit}
                onChange={(e) => setPortal({ ...portal, portal_welcome_text: e.target.value })}
                className="mt-1 h-8 text-xs"
              />
            </div>
          </div>

          <div className="space-y-1.5 pt-1">
            <Label className="text-[11px]">Public Upload Portal URL</Label>
            <div className="flex gap-1.5">
              <Input readOnly value={portalUrl} className="font-mono text-[11px] h-8" />
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={async () => {
                  await navigator.clipboard.writeText(portalUrl);
                  setCopied(true);
                  toast.success('Copied Portal Link');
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
              >
                <ExternalLink className="size-3.5" />
              </a>
            </div>
          </div>
        </div>

        {/* Live Portal QR Thumbnail */}
        <div className="rounded-xl border border-border bg-card p-4 flex flex-col items-center justify-center gap-2">
          {qrPngUrl && (
            <div className="rounded-xl bg-white p-3 text-center">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={qrPngUrl} alt="Upload Portal QR" className="size-36 mx-auto" />
            </div>
          )}
          <div className="text-[11px] text-muted-foreground text-center">
            Also available under <strong>CRM Settings → QR Code Management</strong> for poster printing.
          </div>
        </div>
      </div>

      {/* 2. TWO-MODE PAYMENT CONTROLS + PRICING */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Payment Modes & Uploaded Merchant QR */}
        <div className="rounded-xl border border-border bg-card p-4 space-y-3">
          <h4 className="font-bold text-sm">Payment Modes &amp; Merchant QR</h4>

          <div className="flex items-center justify-between rounded-lg border border-border/70 bg-muted/20 p-2.5">
            <div>
              <div className="font-semibold">A. Online Payment (UPI QR / Razorpay)</div>
              <div className="text-[10px] text-muted-foreground">
                Static QR orders stay in Payment Verification Pending until you approve them.
              </div>
            </div>
            <Switch
              checked={portal.online_payment_enabled}
              disabled={!canEdit}
              onCheckedChange={(v) => setPortal({ ...portal, online_payment_enabled: v })}
            />
          </div>

          <div className="flex items-center justify-between rounded-lg border border-border/70 bg-muted/20 p-2.5">
            <div>
              <div className="font-semibold">B. Cash Payment / Cash at Shop</div>
              <div className="text-[10px] text-muted-foreground">
                Cash orders stay in Approval Pending until cash is collected at the counter.
              </div>
            </div>
            <Switch
              checked={portal.cash_payment_enabled}
              disabled={!canEdit}
              onCheckedChange={(v) => setPortal({ ...portal, cash_payment_enabled: v })}
            />
          </div>

          <div className="flex items-center justify-between rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-2.5">
            <div>
              <div className="font-semibold text-emerald-400">Auto-Queue Paid Orders After Verification</div>
              <div className="text-[10px] text-muted-foreground">
                Only cryptographically verified gateway payments or Admin-verified payments trigger auto-print.
              </div>
            </div>
            <Switch
              checked={portal.auto_print_verified_paid}
              disabled={!canEdit}
              onCheckedChange={(v) => setPortal({ ...portal, auto_print_verified_paid: v })}
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5 pt-1">
            <div>
              <Label className="text-[11px]">Shop UPI ID (Dynamic Amount QR)</Label>
              <Input
                value={portal.upi_id}
                disabled={!canEdit}
                onChange={(e) => setPortal({ ...portal, upi_id: e.target.value })}
                placeholder="e.g. yourshop@upi"
                className="mt-1 h-8 text-xs"
              />
            </div>
            <div>
              <Label className="text-[11px]">UPI Payee / Business Name</Label>
              <Input
                value={portal.upi_payee_name}
                disabled={!canEdit}
                onChange={(e) => setPortal({ ...portal, upi_payee_name: e.target.value })}
                placeholder="Sandhya Enterprise"
                className="mt-1 h-8 text-xs"
              />
            </div>
          </div>

          {/* Static Payment QR Upload */}
          <div className="border-t border-border/60 pt-3 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="font-semibold">Custom Uploaded Payment QR Image</div>
              <div className="flex gap-1.5">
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
                    Upload Shop Payment QR
                  </Button>
                )}
                {portal.payment_qr_signed_url && canEdit && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      setPortal({ ...portal, payment_qr_storage_path: null, payment_qr_signed_url: null })
                    }
                    className="h-7 px-2 text-destructive"
                  >
                    <Trash2 className="size-3.5" />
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
            {portal.payment_qr_signed_url && (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img
                src={portal.payment_qr_signed_url}
                alt="Uploaded Payment QR"
                className="size-20 rounded border border-border bg-white object-contain p-1"
              />
            )}
          </div>
        </div>

        {/* Verified Payment Gateway + Pricing Rules */}
        <div className="rounded-xl border border-border bg-card p-4 space-y-4">
          <div className="space-y-3">
            <h4 className="font-bold text-sm flex items-center gap-1.5">
              <ShieldCheck className="size-4 text-emerald-500" />
              Verified Payment Gateway (Razorpay)
            </h4>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <Label className="text-[11px]">Online Verification Mode</Label>
                <select
                  value={portal.payment_gateway_provider}
                  disabled={!canEdit}
                  onChange={(e) =>
                    setPortal({
                      ...portal,
                      payment_gateway_provider: e.target.value as 'none' | 'static_qr' | 'razorpay',
                    })
                  }
                  className="mt-1 h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                >
                  <option value="static_qr">Static UPI QR + Admin Verification</option>
                  <option value="razorpay">Razorpay Verified Gateway + Webhook</option>
                  <option value="none">Disabled</option>
                </select>
              </div>
              <div>
                <Label className="text-[11px]">Razorpay Key ID</Label>
                <Input
                  value={portal.payment_gateway_key_id}
                  disabled={!canEdit}
                  onChange={(e) =>
                    setPortal({ ...portal, payment_gateway_key_id: e.target.value })
                  }
                  placeholder="rzp_live_..."
                  className="mt-1 h-8 text-xs"
                />
              </div>
              <div>
                <Label className="text-[11px]">
                  Razorpay Key Secret {portal.has_gateway_secret ? <Badge variant="outline" className="ml-1 text-[9px]">Saved</Badge> : ''}
                </Label>
                <Input
                  type="password"
                  disabled={!canEdit}
                  value={gatewaySecret}
                  onChange={(e) => setGatewaySecret(e.target.value)}
                  placeholder={portal.has_gateway_secret ? '•••• (leave blank to keep)' : 'Enter Key Secret'}
                  className="mt-1 h-8 text-xs"
                />
              </div>
              <div>
                <Label className="text-[11px]">
                  Webhook Secret {portal.has_webhook_secret ? <Badge variant="outline" className="ml-1 text-[9px]">Saved</Badge> : ''}
                </Label>
                <Input
                  type="password"
                  disabled={!canEdit}
                  value={webhookSecret}
                  onChange={(e) => setWebhookSecret(e.target.value)}
                  placeholder={portal.has_webhook_secret ? '•••• (leave blank to keep)' : 'Enter Webhook Secret'}
                  className="mt-1 h-8 text-xs"
                />
              </div>
            </div>
          </div>

          <div className="border-t border-border/60 pt-3 space-y-2.5">
            <h4 className="font-bold text-sm">Automatic Print Pricing Rules (INR ₹)</h4>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              <div>
                <Label className="text-[11px]">B&amp;W / Page (₹)</Label>
                <Input
                  type="number"
                  value={portal.pricing_rules.bwPerPageInr}
                  disabled={!canEdit}
                  onChange={(e) =>
                    setPortal({
                      ...portal,
                      pricing_rules: { ...portal.pricing_rules, bwPerPageInr: Number(e.target.value) },
                    })
                  }
                  className="mt-1 h-8 text-xs"
                />
              </div>
              <div>
                <Label className="text-[11px]">Colour / Page (₹)</Label>
                <Input
                  type="number"
                  value={portal.pricing_rules.colorPerPageInr}
                  disabled={!canEdit}
                  onChange={(e) =>
                    setPortal({
                      ...portal,
                      pricing_rules: { ...portal.pricing_rules, colorPerPageInr: Number(e.target.value) },
                    })
                  }
                  className="mt-1 h-8 text-xs"
                />
              </div>
              <div>
                <Label className="text-[11px]">Passport Sheet (₹)</Label>
                <Input
                  type="number"
                  value={portal.pricing_rules.passportSheetInr}
                  disabled={!canEdit}
                  onChange={(e) =>
                    setPortal({
                      ...portal,
                      pricing_rules: { ...portal.pricing_rules, passportSheetInr: Number(e.target.value) },
                    })
                  }
                  className="mt-1 h-8 text-xs"
                />
              </div>
              <div>
                <Label className="text-[11px]">4×6 Photo (₹)</Label>
                <Input
                  type="number"
                  value={portal.pricing_rules.photoPrint4x6Inr}
                  disabled={!canEdit}
                  onChange={(e) =>
                    setPortal({
                      ...portal,
                      pricing_rules: { ...portal.pricing_rules, photoPrint4x6Inr: Number(e.target.value) },
                    })
                  }
                  className="mt-1 h-8 text-xs"
                />
              </div>
              <div>
                <Label className="text-[11px]">A4 Photo (₹)</Label>
                <Input
                  type="number"
                  value={portal.pricing_rules.photoPrintA4Inr}
                  disabled={!canEdit}
                  onChange={(e) =>
                    setPortal({
                      ...portal,
                      pricing_rules: { ...portal.pricing_rules, photoPrintA4Inr: Number(e.target.value) },
                    })
                  }
                  className="mt-1 h-8 text-xs"
                />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
