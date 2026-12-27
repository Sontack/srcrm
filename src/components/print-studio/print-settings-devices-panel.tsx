'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import {
  Laptop,
  Plus,
  Download,
  Trash2,
  Save,
  ShieldCheck,
  Loader2,
  Copy,
  CheckCircle2,
  WifiOff,
  Sliders,
} from 'lucide-react';
import type {
  PrintDeviceRecord,
  PrintPassportPreset,
  PrintSettingsRecord,
} from '@/types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';

interface PrintSettingsDevicesPanelProps {
  canEdit: boolean;
  defaultSettings: PrintSettingsRecord;
  devices: PrintDeviceRecord[];
  onRefresh: () => Promise<void>;
}

export function PrintSettingsDevicesPanel({
  canEdit,
  defaultSettings,
  devices,
  onRefresh,
}: PrintSettingsDevicesPanelProps) {
  const [settings, setSettings] = useState<PrintSettingsRecord>(defaultSettings);
  const [saving, setSaving] = useState(false);
  const [purging, setPurging] = useState(false);

  // Local Windows Agent Registration
  const [newDeviceName, setNewDeviceName] = useState('Shop Counter Windows PC');
  const [registering, setRegistering] = useState(false);
  const [bundle, setBundle] = useState<{
    deviceName: string;
    agentScriptPs1: string;
    installerBat: string;
  } | null>(null);

  // Add editable passport preset
  const [presetName, setPresetName] = useState('');
  const [presetW, setPresetW] = useState(35);
  const [presetH, setPresetH] = useState(45);

  const saveAccountDefaults = async () => {
    setSaving(true);
    try {
      const res = await fetch('/api/print-studio/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(settings),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? 'Failed to save Print Settings');
        return;
      }
      setSettings(data);
      toast.success('Default Print Settings & Privacy Retention saved');
      await onRefresh();
    } finally {
      setSaving(false);
    }
  };

  const handleRetentionPurge = async () => {
    setPurging(true);
    try {
      const res = await fetch('/api/print-studio/settings', { method: 'POST' });
      const data = await res.json();
      if (res.ok) {
        toast.success(`Cleaned ${data.deletedFiles ?? 0} expired private file(s)`);
      }
    } finally {
      setPurging(false);
    }
  };

  const handleRegisterDevice = async () => {
    if (!newDeviceName.trim()) return;
    setRegistering(true);
    try {
      const res = await fetch('/api/print-studio/devices', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ device_name: newDeviceName.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? 'Failed to register Windows device');
        return;
      }
      setBundle({
        deviceName: data.device.device_name,
        agentScriptPs1: data.agentScriptPs1,
        installerBat: data.installerBat,
      });
      toast.success('Windows Print Agent registered! Download both installer files below.');
      await onRefresh();
    } finally {
      setRegistering(false);
    }
  };

  const downloadTextFile = (filename: string, content: string) => {
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const removeDevice = async (id: string) => {
    if (!confirm('Remove this Windows Print Agent device?')) return;
    const res = await fetch(`/api/print-studio/devices?id=${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    if (res.ok) {
      toast.success('Print device removed');
      await onRefresh();
    }
  };

  const addPreset = () => {
    if (!presetName.trim()) return;
    const next: PrintPassportPreset = {
      id: `custom_${Date.now()}`,
      name: presetName.trim(),
      width_mm: presetW,
      height_mm: presetH,
      unit: 'mm',
    };
    setSettings((s) => ({
      ...s,
      passport_presets: [...(s.passport_presets ?? []), next],
    }));
    setPresetName('');
  };

  return (
    <div className="space-y-6 text-xs">
      {/* 1. Local Windows Print Agent Devices */}
      <div className="rounded-xl border border-border bg-card p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 pb-3">
          <div>
            <h3 className="text-sm font-bold flex items-center gap-2">
              <Laptop className="size-4 text-primary" />
              Local Windows Print Agent &amp; Shop Printers
            </h3>
            <p className="text-xs text-muted-foreground">
              Connects your cloud CRM securely to your USB &amp; network printers via outbound HTTPS polling — zero public ports exposed.
            </p>
          </div>
          {canEdit && (
            <div className="flex items-center gap-2">
              <Input
                value={newDeviceName}
                onChange={(e) => setNewDeviceName(e.target.value)}
                placeholder="Shop Counter PC"
                className="h-8 w-48 text-xs"
              />
              <Button
                type="button"
                size="sm"
                onClick={handleRegisterDevice}
                disabled={registering}
                className="h-8 gap-1 text-xs"
              >
                {registering ? <Loader2 className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />}
                Register Windows PC
              </Button>
            </div>
          )}
        </div>

        {bundle && (
          <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3.5 space-y-2.5">
            <div className="font-bold text-emerald-400">
              One-Time Installer Ready for &ldquo;{bundle.deviceName}&rdquo;
            </div>
            <p className="text-xs text-foreground/90">
              Save both files into the same folder on your shop&apos;s Windows PC, then double-click <code>install-srcrm-print-agent.bat</code>. It installs to <code>%LOCALAPPDATA%\SrcrmPrintAgent</code>, registers Windows Startup auto-launch, and immediately discovers your printers.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                onClick={() => downloadTextFile('srcrm-print-agent.ps1', bundle.agentScriptPs1)}
                className="h-7 gap-1 text-xs"
              >
                <Download className="size-3" /> 1. Download srcrm-print-agent.ps1
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => downloadTextFile('install-srcrm-print-agent.bat', bundle.installerBat)}
                className="h-7 gap-1 text-xs"
              >
                <Download className="size-3" /> 2. Download install-srcrm-print-agent.bat
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={async () => {
                  await navigator.clipboard.writeText(bundle.agentScriptPs1);
                  toast.success('Agent script copied');
                }}
                className="h-7 gap-1 text-xs"
              >
                <Copy className="size-3" /> Copy Script
              </Button>
            </div>
          </div>
        )}

        {devices.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border p-6 text-center text-muted-foreground">
            No Windows Print Agent registered yet. Register your shop computer above to sync USB/network printers.
          </div>
        ) : (
          <div className="space-y-2.5">
            {devices.map((dev) => (
              <div
                key={dev.id}
                className="rounded-lg border border-border/80 bg-background/50 p-3 flex flex-wrap items-start justify-between gap-3"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-sm">{dev.device_name}</span>
                    {dev.status === 'online' ? (
                      <Badge variant="outline" className="border-emerald-500/40 bg-emerald-500/10 text-emerald-400 gap-1">
                        <CheckCircle2 className="size-3" /> Online
                      </Badge>
                    ) : (
                      <Badge variant="outline" className="border-rose-500/40 bg-rose-500/10 text-rose-400 gap-1">
                        <WifiOff className="size-3" /> Offline
                      </Badge>
                    )}
                    <Badge variant="outline">v{dev.agent_version}</Badge>
                    {dev.hostname && <span className="text-muted-foreground">({dev.hostname})</span>}
                  </div>
                  <div className="text-[11px] text-muted-foreground">
                    Token: <code>{dev.device_token_hint}</code> • Last heartbeat:{' '}
                    {dev.last_heartbeat_at
                      ? new Date(dev.last_heartbeat_at).toLocaleString()
                      : 'Never connected yet'}
                  </div>

                  {Array.isArray(dev.printers) && dev.printers.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {dev.printers.map((p) => (
                        <Badge
                          key={p.name}
                          variant="outline"
                          className={`text-[10px] ${
                            p.status === 'online'
                              ? 'border-emerald-500/40 text-emerald-400'
                              : 'border-amber-500/40 text-amber-400'
                          }`}
                        >
                          {p.name} ({p.status})
                        </Badge>
                      ))}
                    </div>
                  )}
                </div>

                {canEdit && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => removeDevice(dev.id)}
                    className="h-7 px-2 text-destructive"
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 2. Default Print Settings, Photo Presets & Privacy Retention */}
      <div className="rounded-xl border border-border bg-card p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-3">
          <div>
            <h3 className="text-sm font-bold flex items-center gap-2">
              <Sliders className="size-4 text-primary" />
              Default Print Settings, Presets &amp; Privacy Retention
            </h3>
            <p className="text-xs text-muted-foreground">
              Private files use short-lived signed URLs (10-min TTL) and automatically purge after your retention period.
            </p>
          </div>
          <div className="flex gap-2">
            {canEdit && (
              <>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={handleRetentionPurge}
                  disabled={purging}
                  className="h-8 gap-1 text-xs"
                >
                  <ShieldCheck className="size-3.5" />
                  Purge Expired Scans Now
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={saveAccountDefaults}
                  disabled={saving}
                  className="h-8 gap-1 text-xs"
                >
                  {saving ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}
                  Save Defaults
                </Button>
              </>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div>
            <Label className="text-[11px]">Default Paper Size</Label>
            <select
              value={settings.paper_size}
              onChange={(e) =>
                setSettings((s) => ({
                  ...s,
                  paper_size: e.target.value as PrintSettingsRecord['paper_size'],
                }))
              }
              className="mt-1 h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
            >
              <option value="A4">A4</option>
              <option value="A5">A5</option>
              <option value="A3">A3</option>
              <option value="Legal">Legal</option>
              <option value="Letter">Letter</option>
              <option value="4x6">4×6 Photo</option>
              <option value="5x7">5×7 Photo</option>
            </select>
          </div>
          <div>
            <Label className="text-[11px]">Default Paper Type</Label>
            <select
              value={settings.paper_type}
              onChange={(e) =>
                setSettings((s) => ({
                  ...s,
                  paper_type: e.target.value as PrintSettingsRecord['paper_type'],
                }))
              }
              className="mt-1 h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
            >
              <option value="plain">Plain Paper</option>
              <option value="glossy">Glossy Photo Paper</option>
              <option value="matte">Matte Paper</option>
              <option value="photo">Photo Paper</option>
              <option value="cardstock">Cardstock</option>
            </select>
          </div>
          <div>
            <Label className="text-[11px]">Color Mode</Label>
            <select
              value={settings.color_mode}
              onChange={(e) =>
                setSettings((s) => ({
                  ...s,
                  color_mode: e.target.value as 'color' | 'grayscale' | 'bw',
                }))
              }
              className="mt-1 h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
            >
              <option value="color">Colour</option>
              <option value="grayscale">Grayscale</option>
              <option value="bw">Black &amp; White</option>
            </select>
          </div>
          <div>
            <Label className="text-[11px]">Print Quality</Label>
            <select
              value={settings.print_quality}
              onChange={(e) =>
                setSettings((s) => ({
                  ...s,
                  print_quality: e.target.value as 'draft' | 'normal' | 'high' | 'photo',
                }))
              }
              className="mt-1 h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
            >
              <option value="draft">Draft</option>
              <option value="normal">Normal</option>
              <option value="high">High</option>
              <option value="photo">Photo</option>
            </select>
          </div>
          <div>
            <Label className="text-[11px]">Duplex (2-Sided)</Label>
            <select
              value={settings.duplex_mode}
              onChange={(e) =>
                setSettings((s) => ({
                  ...s,
                  duplex_mode: e.target.value as 'single' | 'long_edge' | 'short_edge',
                }))
              }
              className="mt-1 h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
            >
              <option value="single">Single-sided</option>
              <option value="long_edge">Double-sided (Long Edge)</option>
              <option value="short_edge">Double-sided (Short Edge)</option>
            </select>
          </div>
          <div>
            <Label className="text-[11px]">Scaling</Label>
            <select
              value={settings.scale_mode}
              onChange={(e) =>
                setSettings((s) => ({
                  ...s,
                  scale_mode: e.target.value as 'fit' | 'actual' | 'custom',
                }))
              }
              className="mt-1 h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
            >
              <option value="fit">Fit to Page</option>
              <option value="actual">Actual Size</option>
            </select>
          </div>
          <div>
            <Label className="text-[11px]">File Retention Period (Days)</Label>
            <Input
              type="number"
              min={1}
              max={365}
              value={settings.retention_days}
              onChange={(e) =>
                setSettings((s) => ({ ...s, retention_days: Number(e.target.value) }))
              }
              className="mt-1 h-8 text-xs"
            />
          </div>
          <div className="flex items-end pb-1 gap-2">
            <Switch
              checked={settings.collate_copies}
              onCheckedChange={(v) => setSettings((s) => ({ ...s, collate_copies: v }))}
            />
            <span>Collate Copies</span>
          </div>
        </div>

        {/* Configurable Passport Presets */}
        <div className="border-t border-border/60 pt-3 space-y-2.5">
          <div className="font-semibold">Configurable Passport &amp; Visa Photo Presets</div>
          <div className="flex flex-wrap gap-2">
            {(settings.passport_presets ?? []).map((p) => (
              <Badge key={p.id} variant="outline" className="gap-1.5 py-1 text-[11px]">
                {p.name} ({p.width_mm}×{p.height_mm} mm)
                {canEdit && (
                  <button
                    type="button"
                    onClick={() =>
                      setSettings((s) => ({
                        ...s,
                        passport_presets: s.passport_presets.filter((x) => x.id !== p.id),
                      }))
                    }
                    className="text-destructive ml-1"
                  >
                    ×
                  </button>
                )}
              </Badge>
            ))}
          </div>
          {canEdit && (
            <div className="flex flex-wrap items-center gap-2">
              <Input
                value={presetName}
                onChange={(e) => setPresetName(e.target.value)}
                placeholder="Preset Name (e.g. Custom 45×45 mm)"
                className="h-7 w-56 text-xs"
              />
              <Input
                type="number"
                value={presetW}
                onChange={(e) => setPresetW(Number(e.target.value))}
                className="h-7 w-20 text-xs"
                placeholder="W mm"
              />
              <Input
                type="number"
                value={presetH}
                onChange={(e) => setPresetH(Number(e.target.value))}
                className="h-7 w-20 text-xs"
                placeholder="H mm"
              />
              <Button type="button" size="sm" variant="outline" onClick={addPreset} className="h-7 text-xs">
                Add Preset
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
