'use client';

import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { CheckCircle2, Loader2, Printer, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';

function PairAgentInner() {
  const params = useSearchParams();
  const port = params.get('port');
  const deviceName = params.get('device') || 'Shop Counter Windows PC';
  const agentVersion = params.get('ver') || '2.0.0';

  const portNum = Number(port);
  const validPort =
    Boolean(port) && Number.isInteger(portNum) && portNum >= 1024 && portNum <= 65535;

  const [state, setState] = useState<'pairing' | 'success' | 'error'>(
    validPort ? 'pairing' : 'error',
  );
  const [message, setMessage] = useState(
    validPort
      ? 'Connecting your Windows Print Agent cleanly...'
      : 'Missing or invalid loopback pairing port from installer.',
  );

  useEffect(() => {
    if (!validPort) return;

    let cancelled = false;
    const run = async () => {
      try {
        const res = await fetch('/api/print-studio/devices/pair', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            device_name: deviceName,
            agent_version: agentVersion,
          }),
        });
        const data = await res.json();
        if (cancelled) return;

        if (!res.ok || !data?.device?.id || !data?.token) {
          setState('error');
          setMessage(data?.error ?? 'Could not authorize Print Agent device.');
          return;
        }

        const origin = window.location.origin;
        const callbackUrl =
          `http://127.0.0.1:${portNum}/?` +
          `device_id=${encodeURIComponent(data.device.id)}` +
          `&token=${encodeURIComponent(data.token)}` +
          `&server=${encodeURIComponent(origin)}`;

        setState('success');
        setMessage(`Paired "${data.device.device_name}"! Redirecting back to installer...`);
        window.location.href = callbackUrl;
      } catch {
        if (!cancelled) {
          setState('error');
          setMessage('Network error pairing device with CRM.');
        }
      }
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [validPort, portNum, deviceName, agentVersion]);

  return (
    <div className="min-h-[60vh] flex items-center justify-center p-6">
      <div className="max-w-md w-full rounded-2xl border border-border bg-card p-6 text-center space-y-4">
        <div className="mx-auto size-12 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
          <Printer className="size-6" />
        </div>
        <h1 className="text-lg font-bold">SRCRM Windows Print Agent Pairing</h1>

        {state === 'pairing' && (
          <div className="flex items-center justify-center gap-2 text-xs text-muted-foreground py-2">
            <Loader2 className="size-4 animate-spin text-primary" />
            <span>{message}</span>
          </div>
        )}

        {state === 'success' && (
          <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs text-emerald-400 flex items-center justify-center gap-2">
            <CheckCircle2 className="size-4 shrink-0" />
            <span>{message}</span>
          </div>
        )}

        {state === 'error' && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-400 flex items-center justify-center gap-2">
            <XCircle className="size-4 shrink-0" />
            <span>{message}</span>
          </div>
        )}

        <div className="pt-2">
          <Link href="/print-studio">
            <Button variant="outline" size="sm" className="text-xs">
              Return to AI Print &amp; Photo Studio
            </Button>
          </Link>
        </div>
      </div>
    </div>
  );
}

export default function PairPrintAgentPage() {
  return (
    <Suspense fallback={null}>
      <PairAgentInner />
    </Suspense>
  );
}
