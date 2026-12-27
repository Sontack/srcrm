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
  Save,
  CheckCircle2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { SettingsPanelHead } from './settings-panel-head';

interface WaQrPayload {
  connected: boolean;
  phoneNumber: string | null;
  digitsOnly?: string | null;
  waLink: string | null;
  svg: string | null;
  pngDataUrl: string | null;
  message?: string;
}

export function WhatsAppQrPanel() {
  const [welcomeMessage, setWelcomeMessage] = useState(
    'নমস্কার! আমি আপনাদের সাথে কথা বলতে চাই।',
  );
  const [phoneInput, setPhoneInput] = useState('');
  const [savingPhone, setSavingPhone] = useState(false);
  const [waData, setWaData] = useState<WaQrPayload | null>(null);
  const [waLoading, setWaLoading] = useState(true);
  const [waCopied, setWaCopied] = useState(false);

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
        if (res.ok) {
          setWaData(json);
          if (json.phoneNumber) {
            setPhoneInput(json.phoneNumber);
          }
        } else {
          toast.error((json as { error?: string }).error ?? 'Failed to load WhatsApp QR');
        }
      } finally {
        setWaLoading(false);
      }
    },
    [welcomeMessage],
  );

  useEffect(() => {
    void loadWaQr();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSavePhone = async () => {
    if (!phoneInput.trim()) {
      toast.error('Enter your WhatsApp Business number (e.g. 8145586606)');
      return;
    }
    setSavingPhone(true);
    try {
      const res = await fetch('/api/whatsapp/qr', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phoneNumber: phoneInput.trim() }),
      });
      const json = await res.json();
      if (!res.ok) {
        toast.error(json.error ?? 'Failed to update WhatsApp number');
        return;
      }
      toast.success(`Saved WhatsApp QR number (${json.phoneNumber})`);
      await loadWaQr();
    } finally {
      setSavingPhone(false);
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
    <section className="space-y-6">
      <SettingsPanelHead
        title="WhatsApp QR Code"
        description="Generate, preview, download, and test your WhatsApp Business Click-to-Chat QR code. (Customer Print Upload QR & Payment QR are inside AI Print & Photo Studio → Settings.)"
      />

      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="text-base flex items-center gap-2">
                <QrCode className="size-4 text-emerald-500" />
                WhatsApp Business Chat QR Code
              </CardTitle>
              {waData?.connected && (
                <Badge variant="outline" className="border-emerald-500/40 text-emerald-400 gap-1">
                  <CheckCircle2 className="size-3" /> Active (+91 Ready)
                </Badge>
              )}
            </div>
            <CardDescription>
              Customers scan this QR code to open an instant WhatsApp chat with your business number.
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="wa-business-phone" className="text-xs">
                WhatsApp Business Mobile Number (10-digit Indian number auto-adds +91)
              </Label>
              <div className="flex gap-2">
                <Input
                  id="wa-business-phone"
                  value={phoneInput}
                  onChange={(e) => setPhoneInput(e.target.value)}
                  placeholder="e.g. 8145586606 or +918145586606"
                  className="text-xs font-mono"
                />
                <Button
                  type="button"
                  size="sm"
                  onClick={handleSavePhone}
                  disabled={savingPhone}
                  className="gap-1.5 text-xs shrink-0"
                >
                  {savingPhone ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <Save className="size-3.5" />
                  )}
                  Save &amp; Regenerate
                </Button>
              </div>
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
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => loadWaQr(welcomeMessage)}
                  disabled={waLoading}
                  className="gap-1.5 text-xs shrink-0"
                >
                  <RefreshCw className={waLoading ? 'size-3.5 animate-spin' : 'size-3.5'} />
                  Regenerate
                </Button>
              </div>
            </div>

            {waData?.waLink && (
              <div className="space-y-1.5">
                <Label className="text-xs">Verified International WhatsApp Chat Link</Label>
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
                    title="Copy WhatsApp link"
                  >
                    {waCopied ? (
                      <Check className="size-3.5 text-emerald-500" />
                    ) : (
                      <Copy className="size-3.5" />
                    )}
                  </Button>
                  <a
                    href={waData.waLink}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-md border border-input px-2.5 text-xs font-medium hover:bg-muted"
                    title="Test WhatsApp chat link"
                  >
                    <ExternalLink className="size-3.5" /> Test Link
                  </a>
                </div>
              </div>
            )}

            <div className="flex flex-wrap gap-2 pt-1">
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
                    'Scan with your phone camera to message our business on WhatsApp',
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
                <p className="font-semibold">WhatsApp Number Required</p>
                <p className="text-muted-foreground">{waData?.message}</p>
              </div>
            ) : (
              <div className="rounded-2xl border border-border bg-white p-4 text-center shadow-sm">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={waData.pngDataUrl} alt="WhatsApp QR Code" className="mx-auto size-52" />
                <div className="mt-2 font-mono text-xs font-bold text-emerald-700">
                  {waData.phoneNumber}
                </div>
                <div className="text-[10px] text-slate-500 mt-0.5">
                  wa.me/{waData.digitsOnly}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </section>
  );
}
