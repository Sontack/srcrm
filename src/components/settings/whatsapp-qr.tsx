'use client';

import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import {
  QrCode,
  Download,
  Printer,
  Copy,
  RefreshCw,
  ExternalLink,
  Check,
  Loader2,
  AlertCircle,
  Upload,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { SettingsPanelHead } from './settings-panel-head';
import type { PrintPortalSettingsRecord } from '@/types';

interface WaQrPayload {
  connected: boolean;
  phoneNumber: string | null;
  waLink: string | null;
  svg: string | null;
  pngDataUrl: string | null;
  message?: string;
}

interface PortalQrPayload {
  portal: PrintPortalSettingsRecord;
  portalUrl: string;
  qrSvg: string;
  qrPngDataUrl: string;
}

export function WhatsAppQrPanel() {
  // Section A: WhatsApp QR Code
  const [welcomeMessage, setWelcomeMessage] = useState(
    'নমস্কার! আমি একটি ডকুমেন্ট/ছবি প্রিন্ট করতে চাই।',
  );
  const [waData, setWaData] = useState<WaQrPayload | null>(null);
  const [waLoading, setWaLoading] = useState(true);
  const [waCopied, setWaCopied] = useState(false);

  // Section B: AI Print Studio Customer Upload Portal QR Code
  const [portalData, setPortalData] = useState<PortalQrPayload | null>(null);
  const [portalLoading, setPortalLoading] = useState(true);
  const [portalCopied, setPortalCopied] = useState(false);
  const [togglingPortal, setTogglingPortal] = useState(false);

  const loadWaQr = useCallback(
    async (msgText?: string) => {
      setWaLoading(true);
      try {
        const q = (msgText ?? welcomeMessage).trim();
        const res = await fetch(
          `/api/whatsapp/qr${q ? `?message=${encodeURIComponent(q)}` : ''}`,
          { cache: 'no-store' },
        );
        const json = (await res.json()) as WaQrPayload;
        if (res.ok) setWaData(json);
      } finally {
        setWaLoading(false);
      }
    },
    [welcomeMessage],
  );

  const loadPortalQr = useCallback(async () => {
    setPortalLoading(true);
    try {
      const res = await fetch('/api/print-studio/portal', { cache: 'no-store' });
      const json = await res.json();
      if (res.ok) setPortalData(json as PortalQrPayload);
    } finally {
      setPortalLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadWaQr();
    void loadPortalQr();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const togglePortalEnabled = async (enabled: boolean) => {
    setTogglingPortal(true);
    try {
      const res = await fetch('/api/print-studio/portal', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ portal_enabled: enabled }),
      });
      if (res.ok) {
        toast.success(
          enabled
            ? 'AI Print Studio Customer Portal & QR enabled'
            : 'AI Print Studio Customer Portal paused cleanly',
        );
        await loadPortalQr();
      } else {
        const d = await res.json();
        toast.error(d.error ?? 'Failed to update portal status');
      }
    } finally {
      setTogglingPortal(false);
    }
  };

  const downloadFile = (href: string, filename: string) => {
    const a = document.createElement('a');
    a.href = href;
    a.download = filename;
    a.click();
  };

  const downloadSvg = (svg: string, filename: string) => {
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    downloadFile(url, filename);
    URL.revokeObjectURL(url);
  };

  const printPoster = (title: string, subtitle: string, svg: string, footer: string) => {
    const win = window.open('', '_blank', 'width=540,height=680');
    if (!win) {
      toast.error('Please allow pop-ups to print the QR poster');
      return;
    }
    win.document.write(`
      <html>
        <head>
          <title>${title}</title>
          <style>
            body { font-family: Arial, sans-serif; text-align: center; padding: 36px; color: #111; }
            .card { border: 2px solid #0f766e; border-radius: 16px; padding: 28px; display: inline-block; max-width: 380px; }
            h2 { margin: 0 0 8px; color: #0f766e; }
            p { font-size: 13px; color: #444; margin: 6px 0; }
            .qr { margin: 18px auto; }
            .num { font-size: 16px; font-weight: bold; margin-top: 10px; word-break: break-all; }
          </style>
        </head>
        <body>
          <div class="card">
            <h2>${title}</h2>
            <p>${subtitle}</p>
            <div class="qr">${svg}</div>
            <div class="num">${footer}</div>
          </div>
          <script>window.onload = function(){ window.print(); }</script>
        </body>
      </html>
    `);
    win.document.close();
  };

  return (
    <section className="space-y-8">
      <SettingsPanelHead
        title="QR Code Management"
        description="Manage both your WhatsApp Business Click-to-Chat QR Code and your dedicated AI Print Studio Customer Upload Portal QR Code."
      />

      {/* A. WHATSAPP BUSINESS QR CODE */}
      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <QrCode className="size-4 text-emerald-500" />
              A. WhatsApp Business QR Code
            </CardTitle>
            <CardDescription>
              Linked automatically to your connected CRM WhatsApp Business account — customers scan to chat or send files over WhatsApp.
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-4">
            <div className="rounded-lg border border-border bg-muted/30 p-3 text-xs flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-muted-foreground">Auto-Detected WhatsApp Business Status</div>
                <div className="text-sm font-bold text-foreground mt-0.5">
                  {waLoading
                    ? 'Detecting...'
                    : waData?.connected
                      ? `Connected (${waData.phoneNumber})`
                      : 'Not connected under Settings → WhatsApp'}
                </div>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => loadWaQr()}
                disabled={waLoading}
                className="gap-1.5 text-xs"
              >
                <RefreshCw className={waLoading ? 'size-3.5 animate-spin' : 'size-3.5'} />
                Refresh
              </Button>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="wa-qr-welcome" className="text-xs">
                Pre-filled Welcome Message (Optional)
              </Label>
              <div className="flex gap-2">
                <Input
                  id="wa-qr-welcome"
                  value={welcomeMessage}
                  onChange={(e) => setWelcomeMessage(e.target.value)}
                  className="text-xs"
                />
                <Button type="button" size="sm" onClick={() => loadWaQr(welcomeMessage)} disabled={waLoading}>
                  Apply
                </Button>
              </div>
            </div>

            {waData?.waLink && (
              <div className="flex gap-2">
                <Input readOnly value={waData.waLink} className="font-mono text-[11px]" />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={async () => {
                    await navigator.clipboard.writeText(waData.waLink!);
                    setWaCopied(true);
                    toast.success('WhatsApp link copied');
                    setTimeout(() => setWaCopied(false), 1800);
                  }}
                >
                  {waCopied ? <Check className="size-3.5 text-emerald-500" /> : <Copy className="size-3.5" />}
                </Button>
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                onClick={() =>
                  waData?.pngDataUrl && downloadFile(waData.pngDataUrl, 'whatsapp-business-qr.png')
                }
                disabled={!waData?.pngDataUrl}
                className="gap-1.5 text-xs"
              >
                <Download className="size-3.5" /> Download PNG
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => waData?.svg && downloadSvg(waData.svg, 'whatsapp-business-qr.svg')}
                disabled={!waData?.svg}
                className="gap-1.5 text-xs"
              >
                <Download className="size-3.5" /> Print-Ready SVG
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  waData?.svg &&
                  printPoster(
                    'Chat on WhatsApp',
                    'Scan with your phone camera to message us or send documents on WhatsApp',
                    waData.svg,
                    waData.phoneNumber || '',
                  )
                }
                disabled={!waData?.svg}
                className="gap-1.5 text-xs"
              >
                <Printer className="size-3.5" /> Print Poster
              </Button>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">WhatsApp QR Preview</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col items-center justify-center py-4">
            {waLoading ? (
              <Loader2 className="size-6 animate-spin text-muted-foreground my-16" />
            ) : !waData?.connected || !waData.pngDataUrl ? (
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-5 text-center text-xs space-y-2">
                <AlertCircle className="size-6 mx-auto text-amber-400" />
                <p className="font-semibold">WhatsApp Number Not Configured</p>
                <p className="text-muted-foreground">{waData?.message}</p>
              </div>
            ) : (
              <div className="rounded-2xl border border-border bg-white p-4 text-center shadow-sm">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={waData.pngDataUrl} alt="WhatsApp QR Code" className="mx-auto size-48" />
                <div className="mt-2 font-mono text-xs font-semibold text-emerald-700">
                  {waData.phoneNumber}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* B. AI PRINT STUDIO UPLOAD PORTAL QR CODE */}
      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle className="text-base flex items-center gap-2">
                  <Upload className="size-4 text-sky-400" />
                  B. AI Print Studio Upload QR Code
                </CardTitle>
                <CardDescription>
                  Customers scan this QR to upload PDFs/photos &amp; pay directly via mobile web — no WhatsApp needed.
                </CardDescription>
              </div>
              {portalData?.portal && (
                <div className="flex items-center gap-2">
                  <Badge
                    variant="outline"
                    className={
                      portalData.portal.portal_enabled
                        ? 'border-emerald-500/40 text-emerald-400'
                        : 'border-amber-500/40 text-amber-400'
                    }
                  >
                    {portalData.portal.portal_enabled ? 'Active' : 'Disabled'}
                  </Badge>
                  <Switch
                    checked={portalData.portal.portal_enabled}
                    disabled={togglingPortal}
                    onCheckedChange={togglePortalEnabled}
                  />
                </div>
              )}
            </div>
          </CardHeader>

          <CardContent className="space-y-4">
            {portalData?.portalUrl && (
              <div className="space-y-1.5">
                <Label className="text-xs">Live Customer Print Upload Portal Link</Label>
                <div className="flex gap-2">
                  <Input readOnly value={portalData.portalUrl} className="font-mono text-[11px]" />
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={async () => {
                      await navigator.clipboard.writeText(portalData.portalUrl);
                      setPortalCopied(true);
                      toast.success('Print Studio Upload Portal URL copied');
                      setTimeout(() => setPortalCopied(false), 1800);
                    }}
                  >
                    {portalCopied ? <Check className="size-3.5 text-emerald-500" /> : <Copy className="size-3.5" />}
                  </Button>
                  <a
                    href={portalData.portalUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center justify-center rounded-md border border-input px-2.5 text-xs hover:bg-muted"
                    title="Open customer upload portal"
                  >
                    <ExternalLink className="size-3.5" />
                  </a>
                </div>
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                onClick={() =>
                  portalData?.qrPngDataUrl &&
                  downloadFile(portalData.qrPngDataUrl, 'print-studio-upload-qr.png')
                }
                disabled={!portalData?.qrPngDataUrl}
                className="gap-1.5 text-xs"
              >
                <Download className="size-3.5" /> Download PNG
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  portalData?.qrSvg && downloadSvg(portalData.qrSvg, 'print-studio-upload-qr.svg')
                }
                disabled={!portalData?.qrSvg}
                className="gap-1.5 text-xs"
              >
                <Download className="size-3.5" /> Print-Ready SVG
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  portalData?.qrSvg &&
                  printPoster(
                    portalData.portal.portal_title || 'Print Studio Upload Portal',
                    'Scan with your phone camera to upload PDFs/Passport Photos & pay online or Cash at Shop',
                    portalData.qrSvg,
                    portalData.portalUrl,
                  )
                }
                disabled={!portalData?.qrSvg}
                className="gap-1.5 text-xs"
              >
                <Printer className="size-3.5" /> Print Counter Poster
              </Button>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Print Portal QR Preview</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col items-center justify-center py-4">
            {portalLoading ? (
              <Loader2 className="size-6 animate-spin text-muted-foreground my-16" />
            ) : portalData?.qrPngDataUrl ? (
              <div className="rounded-2xl border border-border bg-white p-4 text-center shadow-sm">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={portalData.qrPngDataUrl} alt="Print Portal QR Code" className="mx-auto size-48" />
                <div className="mt-2 text-[11px] font-bold text-slate-800">
                  Scan to Upload Documents &amp; Photos
                </div>
              </div>
            ) : null}
          </CardContent>
        </Card>
      </div>
    </section>
  );
}
