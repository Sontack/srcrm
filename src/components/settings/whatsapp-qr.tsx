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
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { SettingsPanelHead } from './settings-panel-head';

interface QrPayload {
  connected: boolean;
  phoneNumber: string | null;
  waLink: string | null;
  svg: string | null;
  pngDataUrl: string | null;
  message?: string;
}

export function WhatsAppQrPanel() {
  const [welcomeMessage, setWelcomeMessage] = useState(
    'নমস্কার! আমি একটি ডকুমেন্ট/ছবি প্রিন্ট করতে চাই।',
  );
  const [data, setData] = useState<QrPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);

  const loadQr = useCallback(async (msgText?: string) => {
    setLoading(true);
    try {
      const q = (msgText ?? welcomeMessage).trim();
      const res = await fetch(
        `/api/whatsapp/qr${q ? `?message=${encodeURIComponent(q)}` : ''}`,
        { cache: 'no-store' },
      );
      const json = (await res.json()) as QrPayload;
      if (!res.ok) {
        toast.error(json.message ?? 'Failed to generate WhatsApp QR code');
        return;
      }
      setData(json);
    } catch {
      toast.error('Network error loading WhatsApp QR code');
    } finally {
      setLoading(false);
    }
  }, [welcomeMessage]);

  useEffect(() => {
    void loadQr();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const copyLink = async () => {
    if (!data?.waLink) return;
    await navigator.clipboard.writeText(data.waLink);
    setCopied(true);
    toast.success('WhatsApp Click-to-Chat link copied');
    setTimeout(() => setCopied(false), 1800);
  };

  const downloadPng = () => {
    if (!data?.pngDataUrl) return;
    const a = document.createElement('a');
    a.href = data.pngDataUrl;
    a.download = `whatsapp-qr-${data.phoneNumber?.replace(/[^\d]/g, '') || 'business'}.png`;
    a.click();
  };

  const downloadSvg = () => {
    if (!data?.svg) return;
    const blob = new Blob([data.svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `whatsapp-qr-${data.phoneNumber?.replace(/[^\d]/g, '') || 'business'}.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const printQr = () => {
    if (!data?.svg || !data.phoneNumber) return;
    const win = window.open('', '_blank', 'width=520,height=660');
    if (!win) {
      toast.error('Please allow pop-ups to print the QR poster');
      return;
    }
    win.document.write(`
      <html>
        <head>
          <title>WhatsApp QR Code — ${data.phoneNumber}</title>
          <style>
            body { font-family: Arial, sans-serif; text-align: center; padding: 36px; color: #111; }
            .card { border: 2px solid #0f766e; border-radius: 16px; padding: 28px; display: inline-block; max-width: 360px; }
            h2 { margin: 0 0 8px; color: #0f766e; }
            p { font-size: 13px; color: #444; margin: 6px 0; }
            .qr { margin: 18px auto; }
            .num { font-size: 18px; font-weight: bold; margin-top: 10px; }
          </style>
        </head>
        <body>
          <div class="card">
            <h2>Send Document on WhatsApp</h2>
            <p>Scan with your camera to send PDF, photo or document directly for printing</p>
            <div class="qr">${data.svg}</div>
            <div class="num">${data.phoneNumber}</div>
            <p style="font-size:11px;color:#666">${data.waLink}</p>
          </div>
          <script>window.onload = function(){ window.print(); }</script>
        </body>
      </html>
    `);
    win.document.close();
  };

  return (
    <section>
      <SettingsPanelHead
        title="WhatsApp QR Code"
        description="Display this QR code at your counter so walk-in customers scan and send documents or passport photos straight to your CRM & Print Studio."
      />

      <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <QrCode className="size-4 text-primary" />
              Click-to-Chat QR Generator
            </CardTitle>
            <CardDescription>
              Automatically uses your connected WhatsApp Business phone number (no credentials are ever included in the QR code).
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-4">
            <div className="rounded-lg border border-border bg-muted/30 p-3 text-xs flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-muted-foreground">Connected WhatsApp Number</div>
                <div className="text-sm font-bold text-foreground mt-0.5">
                  {loading ? 'Detecting...' : data?.phoneNumber ?? 'Not detected'}
                </div>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => loadQr()}
                disabled={loading}
                className="gap-1.5 text-xs"
              >
                <RefreshCw className={loading ? 'size-3.5 animate-spin' : 'size-3.5'} />
                Regenerate QR
              </Button>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="wa-qr-welcome" className="text-xs">
                Pre-filled Customer Welcome Message (Optional)
              </Label>
              <div className="flex gap-2">
                <Input
                  id="wa-qr-welcome"
                  value={welcomeMessage}
                  onChange={(e) => setWelcomeMessage(e.target.value)}
                  placeholder="Optional text that pre-fills in the customer's WhatsApp chat"
                  className="text-xs"
                />
                <Button
                  type="button"
                  size="sm"
                  onClick={() => loadQr(welcomeMessage)}
                  disabled={loading}
                >
                  Apply
                </Button>
              </div>
            </div>

            {data?.waLink && (
              <div className="space-y-1.5">
                <Label className="text-xs">Official WhatsApp Link (wa.me)</Label>
                <div className="flex gap-2">
                  <Input
                    readOnly
                    value={data.waLink}
                    className="font-mono text-[11px]"
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={copyLink}
                    className="gap-1 shrink-0"
                  >
                    {copied ? <Check className="size-3.5 text-emerald-500" /> : <Copy className="size-3.5" />}
                    Copy
                  </Button>
                  <a
                    href={data.waLink}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center justify-center rounded-md border border-input bg-background px-2.5 text-xs hover:bg-muted"
                    title="Open wa.me link"
                  >
                    <ExternalLink className="size-3.5" />
                  </a>
                </div>
              </div>
            )}

            <div className="flex flex-wrap gap-2 pt-2">
              <Button
                type="button"
                size="sm"
                onClick={downloadPng}
                disabled={!data?.pngDataUrl}
                className="gap-1.5 text-xs"
              >
                <Download className="size-3.5" />
                Download PNG
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={downloadSvg}
                disabled={!data?.svg}
                className="gap-1.5 text-xs"
              >
                <Download className="size-3.5" />
                Download SVG
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={printQr}
                disabled={!data?.svg}
                className="gap-1.5 text-xs"
              >
                <Printer className="size-3.5" />
                Print QR Poster
              </Button>
            </div>
          </CardContent>
        </Card>

        {/* Live QR Preview Card */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Counter QR Preview</CardTitle>
            <CardDescription>Ready for customer camera scan</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col items-center justify-center py-4">
            {loading ? (
              <div className="flex items-center gap-2 py-16 text-xs text-muted-foreground">
                <Loader2 className="size-4 animate-spin" />
                Generating QR code...
              </div>
            ) : !data?.connected || !data.pngDataUrl ? (
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-5 text-center text-xs space-y-2">
                <AlertCircle className="size-6 mx-auto text-amber-400" />
                <p className="font-semibold">WhatsApp Number Unavailable</p>
                <p className="text-muted-foreground">
                  {data?.message ?? 'Configure your WhatsApp Business number under Settings → WhatsApp first.'}
                </p>
              </div>
            ) : (
              <div className="rounded-2xl border border-border bg-white p-5 text-center shadow-sm">
                <div className="text-xs font-bold text-slate-900 mb-2">
                  Scan to Send Files on WhatsApp
                </div>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={data.pngDataUrl}
                  alt="WhatsApp Business QR Code"
                  className="mx-auto size-56"
                />
                <div className="mt-2 font-mono text-xs font-semibold text-emerald-700">
                  {data.phoneNumber}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </section>
  );
}
