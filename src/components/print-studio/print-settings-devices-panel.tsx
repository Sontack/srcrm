'use client';

import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  Laptop,
  Download,
  Trash2,
  Save,
  ShieldCheck,
  Loader2,
  CheckCircle2,
  WifiOff,
  Sliders,
  Printer,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Camera,
  Lock,
  AlertTriangle,
  Copy,
  Pencil,
  Plus,
  Wrench,
  Bot,
  QrCode,
} from 'lucide-react';
import type {
  PrintCustomPaperPreset,
  PrintDeviceRecord,
  PrintPassportPreset,
  PrintSettingsRecord,
} from '@/types';
import {
  DEFAULT_PRINT_SETTINGS,
  PAPER_SIZES_MM,
  resolvePaperDimensionsMm,
  unitToMm,
} from '@/lib/print-studio/constants';
import { PortalPaymentSettingsPanel } from './portal-payment-settings-panel';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';

interface PrintSettingsDevicesPanelProps {
  canEdit: boolean;
  defaultSettings: PrintSettingsRecord;
  devices: PrintDeviceRecord[];
  latestAgentVersion?: string;
  onRefresh: () => Promise<void>;
  onOpenAiConfig?: () => void;
}

type SettingsSubTab =
  | 'printer_agent'
  | 'defaults_paper'
  | 'photo_presets'
  | 'image_quality'
  | 'privacy_storage'
  | 'portal_payments';

export function PrintSettingsDevicesPanel({
  canEdit,
  defaultSettings,
  devices,
  latestAgentVersion = '2.0.0',
  onRefresh,
  onOpenAiConfig,
}: PrintSettingsDevicesPanelProps) {
  const [subTab, setSubTab] = useState<SettingsSubTab>('printer_agent');
  const [savedSnapshot, setSavedSnapshot] = useState<PrintSettingsRecord>(() => ({
    ...DEFAULT_PRINT_SETTINGS,
    ...defaultSettings,
  }));
  const [settings, setSettings] = useState<PrintSettingsRecord>(() => ({
    ...DEFAULT_PRINT_SETTINGS,
    ...defaultSettings,
  }));

  useEffect(() => {
    const merged: PrintSettingsRecord = {
      ...DEFAULT_PRINT_SETTINGS,
      ...defaultSettings,
      image_defaults: {
        ...DEFAULT_PRINT_SETTINGS.image_defaults!,
        ...(defaultSettings.image_defaults ?? {}),
      },
      privacy_settings: {
        ...DEFAULT_PRINT_SETTINGS.privacy_settings!,
        ...(defaultSettings.privacy_settings ?? {}),
      },
    };
    setSavedSnapshot(merged);
    setSettings(merged);
  }, [defaultSettings]);

  const hasUnsavedChanges = useMemo(
    () => JSON.stringify(settings) !== JSON.stringify(savedSnapshot),
    [settings, savedSnapshot],
  );

  const [saving, setSaving] = useState(false);
  const [purging, setPurging] = useState(false);
  const [refreshingPrinters, setRefreshingPrinters] = useState(false);
  const [testingConnection, setTestingConnection] = useState(false);
  const [testingPrint, setTestingPrint] = useState(false);
  const [showTroubleshoot, setShowTroubleshoot] = useState(false);

  // Custom Paper Size Input
  const [paperUnit, setPaperUnit] = useState<'mm' | 'cm' | 'in'>('mm');
  const [paperPresetName, setPaperPresetName] = useState('');
  const [paperPresetW, setPaperPresetW] = useState(210);
  const [paperPresetH, setPaperPresetH] = useState(297);

  // Passport & Photo Preset Editor State
  const [editingPresetId, setEditingPresetId] = useState<string | null>(null);
  const [presetName, setPresetName] = useState('');
  const [presetW, setPresetW] = useState(35);
  const [presetH, setPresetH] = useState(45);
  const [presetUnit, setPresetUnit] = useState<'mm' | 'cm' | 'in'>('mm');
  const [presetDesc, setPresetDesc] = useState('');

  const primaryDevice = useMemo(
    () => devices.find((d) => d.id === settings.printer_device_id) ?? devices[0] ?? null,
    [devices, settings.printer_device_id],
  );

  const discoveredPrinters = useMemo(() => {
    if (primaryDevice?.printers?.length) return primaryDevice.printers;
    return devices.flatMap((d) => d.printers ?? []);
  }, [primaryDevice, devices]);

  const activePrinterObj = useMemo(
    () =>
      discoveredPrinters.find((p) => p.name === settings.printer_name) ??
      discoveredPrinters.find((p) => p.isDefault) ??
      discoveredPrinters[0] ??
      null,
    [discoveredPrinters, settings.printer_name],
  );

  const livePaperPreview = useMemo(
    () =>
      resolvePaperDimensionsMm(
        settings.paper_size,
        settings.orientation,
        settings.custom_width_mm,
        settings.custom_height_mm,
      ),
    [settings.paper_size, settings.orientation, settings.custom_width_mm, settings.custom_height_mm],
  );

  const validateSettings = (): string | null => {
    if (settings.paper_size === 'custom') {
      const w = Number(settings.custom_width_mm ?? 0);
      const h = Number(settings.custom_height_mm ?? 0);
      if (!Number.isFinite(w) || !Number.isFinite(h) || w < 20 || h < 20 || w > 1200 || h > 1200) {
        return 'Custom paper width and height must be between 20 mm and 1200 mm.';
      }
    }
    if (
      settings.margin_top_mm < 0 ||
      settings.margin_right_mm < 0 ||
      settings.margin_bottom_mm < 0 ||
      settings.margin_left_mm < 0 ||
      settings.margin_top_mm > 50 ||
      settings.margin_left_mm > 50
    ) {
      return 'Page margins must be between 0 mm and 50 mm.';
    }
    if (settings.copies < 1 || settings.copies > 500) {
      return 'Default copies must be between 1 and 500.';
    }
    if (settings.retention_days < 1 || settings.retention_days > 365) {
      return 'File retention period must be between 1 and 365 days.';
    }
    return null;
  };

  const saveAccountDefaults = async () => {
    const err = validateSettings();
    if (err) {
      toast.error(err);
      return;
    }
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
      setSavedSnapshot(data);
      setSettings(data);
      toast.success('All Print Settings saved to database cleanly');
      await onRefresh();
    } catch {
      toast.error('Network error saving Print Settings');
    } finally {
      setSaving(false);
    }
  };

  const resetToFactoryDefaults = () => {
    if (!confirm('Reset local Print Settings back to recommended defaults? (Click Save Changes to persist)')) return;
    setSettings({
      ...settings,
      ...DEFAULT_PRINT_SETTINGS,
      account_id: settings.account_id,
    });
    toast.info('Restored default values — click Save Changes to commit.');
  };

  const handleRefreshPrinters = async () => {
    setRefreshingPrinters(true);
    try {
      await onRefresh();
      toast.success('Synced latest Windows Print Agent & printer list');
    } finally {
      setRefreshingPrinters(false);
    }
  };

  const handleTestConnection = async () => {
    setTestingConnection(true);
    try {
      const res = await fetch('/api/print-studio/devices', { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? 'Could not check Print Agent status');
        return;
      }
      const list = (data.devices ?? []) as PrintDeviceRecord[];
      const online = list.filter((d) => d.status === 'online');
      if (online.length > 0) {
        toast.success(
          `Connected! ${online.length} Windows Print Agent(s) online with ${online[0].printers?.length ?? 0} printer(s).`,
        );
      } else if (list.length > 0) {
        toast.error('Print Agent is installed/registered, but currently OFFLINE. Start SRCRM Print Agent on your PC.');
      } else {
        toast.warning('No Windows Print Agent paired yet. Download and run SRCRM-Print-Agent-Setup.exe above.');
      }
      await onRefresh();
    } finally {
      setTestingConnection(false);
    }
  };

  const handleTestPrint = async () => {
    const devId = primaryDevice?.id;
    const pName = settings.printer_name || activePrinterObj?.name;
    if (!devId || !pName) {
      toast.error('Select a connected Windows device and printer first.');
      return;
    }
    setTestingPrint(true);
    try {
      const res = await fetch('/api/print-studio/test-print', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ deviceId: devId, printerName: pName }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? 'Test Print failed');
        return;
      }
      toast.success(`Sent Diagnostic Test Page (${data.job?.job_code}) to "${pName}"! Check Print Queue for spooler result.`);
      await onRefresh();
    } finally {
      setTestingPrint(false);
    }
  };

  const handleReconnectInBrowser = () => {
    const url = '/print-studio/pair?port=0';
    window.open(url, '_blank');
  };

  const removeDevice = async (id: string, name: string) => {
    if (!confirm(`Disconnect "${name}" from CRM? You can re-pair anytime by running SRCRM-Print-Agent-Setup.exe.`)) return;
    const res = await fetch(`/api/print-studio/devices?id=${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    if (res.ok) {
      toast.success(`Removed "${name}"`);
      await onRefresh();
    }
  };

  const handleSavePhotoPreset = () => {
    if (!presetName.trim()) {
      toast.error('Enter a preset name');
      return;
    }
    const wMm = Number(unitToMm(presetW, presetUnit).toFixed(2));
    const hMm = Number(unitToMm(presetH, presetUnit).toFixed(2));
    if (wMm < 10 || hMm < 10 || wMm > 400 || hMm > 400) {
      toast.error('Photo preset dimensions must convert to between 10 mm and 400 mm.');
      return;
    }

    const existing = [...(settings.passport_presets ?? [])];
    if (editingPresetId) {
      setSettings((s) => ({
        ...s,
        passport_presets: existing.map((p) =>
          p.id === editingPresetId
            ? { ...p, name: presetName.trim(), width_mm: wMm, height_mm: hMm, unit: presetUnit, description: presetDesc.trim() }
            : p,
        ),
      }));
      setEditingPresetId(null);
      toast.success('Photo preset updated (click Save Changes to persist)');
    } else {
      const next: PrintPassportPreset = {
        id: `preset_${Date.now()}`,
        name: presetName.trim(),
        width_mm: wMm,
        height_mm: hMm,
        unit: presetUnit,
        description: presetDesc.trim(),
      };
      setSettings((s) => ({
        ...s,
        passport_presets: [...existing, next],
      }));
      toast.success('Photo preset added (click Save Changes to persist)');
    }
    setPresetName('');
    setPresetDesc('');
  };

  const addCustomPaperPreset = () => {
    if (!paperPresetName.trim()) {
      toast.error('Enter a custom paper name');
      return;
    }
    const wMm = Number(unitToMm(paperPresetW, paperUnit).toFixed(1));
    const hMm = Number(unitToMm(paperPresetH, paperUnit).toFixed(1));
    if (wMm < 20 || hMm < 20 || wMm > 1200 || hMm > 1200) {
      toast.error('Paper size must be between 20 mm and 1200 mm.');
      return;
    }
    const next: PrintCustomPaperPreset = {
      id: `paper_${Date.now()}`,
      name: paperPresetName.trim(),
      width_mm: wMm,
      height_mm: hMm,
      unit: paperUnit,
    };
    setSettings((s) => ({
      ...s,
      custom_paper_presets: [...(s.custom_paper_presets ?? []), next],
    }));
    setPaperPresetName('');
    toast.success('Custom paper preset added');
  };

  const handleRetentionPurge = async () => {
    setPurging(true);
    try {
      const res = await fetch('/api/print-studio/settings', { method: 'POST' });
      const data = await res.json();
      if (res.ok) {
        toast.success(`Purged ${data.deletedFiles ?? 0} expired private file(s) from storage`);
      }
    } finally {
      setPurging(false);
    }
  };

  const imgDefaults = settings.image_defaults ?? DEFAULT_PRINT_SETTINGS.image_defaults!;
  const privacy = settings.privacy_settings ?? DEFAULT_PRINT_SETTINGS.privacy_settings!;

  const updateAvailable =
    Boolean(primaryDevice?.agent_version) &&
    primaryDevice!.agent_version !== latestAgentVersion;

  return (
    <div className="space-y-4 text-xs">
      {/* Unsaved Changes Banner + Global Save/Reset Controls */}
      <div className="rounded-xl border border-border bg-card p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="size-9 rounded-lg bg-primary/10 text-primary flex items-center justify-center">
            <Sliders className="size-4" />
          </div>
          <div>
            <h2 className="text-sm font-bold flex items-center gap-2">
              Print Settings &amp; Windows Printer Setup
              {hasUnsavedChanges && (
                <Badge variant="outline" className="border-amber-500/50 bg-amber-500/15 text-amber-400">
                  Unsaved Changes
                </Badge>
              )}
            </h2>
            <p className="text-[11px] text-muted-foreground">
              Database-backed defaults, single-click Windows Print Agent installer, paper/photo presets &amp; privacy retention.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onOpenAiConfig && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={onOpenAiConfig}
              className="h-8 gap-1.5 text-xs text-muted-foreground"
            >
              <Bot className="size-3.5" />
              AI API Keys →
            </Button>
          )}
          {canEdit && (
            <>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={resetToFactoryDefaults}
                className="h-8 gap-1 text-xs"
              >
                <RotateCcw className="size-3" />
                Reset Defaults
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={saveAccountDefaults}
                disabled={saving}
                className="h-8 gap-1.5 text-xs bg-emerald-600 hover:bg-emerald-700 text-white"
              >
                {saving ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}
                Save Changes
              </Button>
            </>
          )}
        </div>
      </div>

      {/* Professional Horizontal Sub-Navigation Tabs */}
      <div className="flex flex-wrap gap-1.5 rounded-xl border border-border bg-muted/20 p-1.5">
        {[
          { id: 'printer_agent', label: 'A. Printer & Windows Agent', icon: Laptop },
          { id: 'defaults_paper', label: 'B & C. Paper, Defaults & Preview', icon: Printer },
          { id: 'photo_presets', label: 'D. Passport & Visa Presets', icon: Camera },
          { id: 'image_quality', label: 'E. Image & Print Quality', icon: Sparkles },
          { id: 'privacy_storage', label: 'F. File Privacy & Storage', icon: Lock },
          { id: 'portal_payments', label: 'G. Upload Portal & Payments', icon: QrCode },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id as SettingsSubTab)}
              className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                active
                  ? 'bg-primary text-primary-foreground shadow-sm'
                  : 'text-muted-foreground hover:bg-muted hover:text-foreground'
              }`}
            >
              <Icon className="size-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB A: ONE-CLICK WINDOWS INSTALLER & PRINTER MANAGEMENT */}
      {subTab === 'printer_agent' && (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1.2fr_1fr]">
          {/* Single-Click Download & Status Card */}
          <div className="rounded-xl border border-border bg-card p-4 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border/60 pb-3">
              <div className="space-y-1">
                <h3 className="text-sm font-bold flex items-center gap-2">
                  <Download className="size-4 text-primary" />
                  Windows Print Agent (One-Click Installer)
                </h3>
                <p className="text-[11px] text-muted-foreground">
                  Single self-contained Windows application (<code>SRCRM-Print-Agent-Setup.exe</code> v{latestAgentVersion}). No BAT files, no PowerShell commands, and no Administrator password required.
                </p>
              </div>
              <a
                href="/downloads/SRCRM-Print-Agent-Setup.exe"
                download="SRCRM-Print-Agent-Setup.exe"
                className="inline-flex h-9 items-center gap-2 rounded-lg bg-primary px-4 text-xs font-semibold text-primary-foreground shadow hover:bg-primary/90 transition-colors"
              >
                <Download className="size-4" />
                Download Windows Print Agent Installer
              </a>
            </div>

            {/* Live Connection Status Telemetry Grid */}
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              <div className="rounded-lg border border-border/70 bg-muted/20 p-2.5">
                <div className="text-[10px] text-muted-foreground uppercase">Installation Status</div>
                <div className="font-semibold mt-0.5 flex items-center gap-1">
                  {devices.length > 0 ? (
                    <span className="text-emerald-400">Paired ({devices.length} PC)</span>
                  ) : (
                    <span className="text-amber-400">Not Installed Yet</span>
                  )}
                </div>
              </div>

              <div className="rounded-lg border border-border/70 bg-muted/20 p-2.5">
                <div className="text-[10px] text-muted-foreground uppercase">Agent Connection</div>
                <div className="font-semibold mt-0.5">
                  {primaryDevice?.status === 'online' ? (
                    <span className="text-emerald-400 flex items-center gap-1">
                      <CheckCircle2 className="size-3.5" /> Online
                    </span>
                  ) : (
                    <span className="text-rose-400 flex items-center gap-1">
                      <WifiOff className="size-3.5" /> Offline
                    </span>
                  )}
                </div>
              </div>

              <div className="rounded-lg border border-border/70 bg-muted/20 p-2.5">
                <div className="text-[10px] text-muted-foreground uppercase">Installed Version</div>
                <div className="font-semibold mt-0.5 flex items-center gap-1.5">
                  <span>{primaryDevice ? `v${primaryDevice.agent_version}` : '—'}</span>
                  {updateAvailable && (
                    <Badge variant="outline" className="border-amber-500/40 text-amber-400 text-[9px]">
                      Update v{latestAgentVersion}
                    </Badge>
                  )}
                </div>
              </div>

              <div className="rounded-lg border border-border/70 bg-muted/20 p-2.5">
                <div className="text-[10px] text-muted-foreground uppercase">Connected Printer</div>
                <div className="font-semibold mt-0.5 truncate" title={settings.printer_name || activePrinterObj?.name}>
                  {settings.printer_name || activePrinterObj?.name || 'None selected'}
                </div>
              </div>

              <div className="rounded-lg border border-border/70 bg-muted/20 p-2.5">
                <div className="text-[10px] text-muted-foreground uppercase">Printer Hardware Status</div>
                <div className="font-semibold mt-0.5">
                  {activePrinterObj ? (
                    <Badge
                      variant="outline"
                      className={`text-[10px] ${
                        activePrinterObj.status === 'online'
                          ? 'border-emerald-500/40 text-emerald-400'
                          : 'border-amber-500/40 text-amber-400'
                      }`}
                    >
                      {activePrinterObj.status} ({activePrinterObj.statusDetail || 'Verified'})
                    </Badge>
                  ) : (
                    '—'
                  )}
                </div>
              </div>

              <div className="rounded-lg border border-border/70 bg-muted/20 p-2.5">
                <div className="text-[10px] text-muted-foreground uppercase">Last Heartbeat</div>
                <div className="font-semibold mt-0.5 truncate">
                  {primaryDevice?.last_heartbeat_at
                    ? new Date(primaryDevice.last_heartbeat_at).toLocaleTimeString()
                    : 'Never synced'}
                </div>
              </div>
            </div>

            {/* Quick Action Toolbar */}
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={handleRefreshPrinters}
                disabled={refreshingPrinters}
                className="h-8 gap-1 text-xs"
              >
                <RefreshCw className={refreshingPrinters ? 'size-3 animate-spin' : 'size-3'} />
                Refresh Printers
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={handleTestConnection}
                disabled={testingConnection}
                className="h-8 gap-1 text-xs"
              >
                {testingConnection ? <Loader2 className="size-3 animate-spin" /> : <CheckCircle2 className="size-3" />}
                Test Connection
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={handleTestPrint}
                disabled={testingPrint}
                className="h-8 gap-1 text-xs bg-emerald-600 hover:bg-emerald-700 text-white"
              >
                {testingPrint ? <Loader2 className="size-3 animate-spin" /> : <Printer className="size-3" />}
                Test Print
              </Button>
              <a
                href="/downloads/SRCRM-Print-Agent-Setup.exe"
                download="SRCRM-Print-Agent-Setup.exe"
                className="inline-flex h-8 items-center gap-1 rounded-md border border-input px-2.5 text-xs hover:bg-muted"
              >
                <Wrench className="size-3" /> Repair / Update Installer
              </a>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setShowTroubleshoot((v) => !v)}
                className="h-8 text-xs text-muted-foreground"
              >
                {showTroubleshoot ? 'Hide Guide' : 'Install & Uninstall Help'}
              </Button>
            </div>

            {primaryDevice && primaryDevice.status !== 'online' && (
              <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 flex items-start gap-2 text-[11px] text-amber-200">
                <AlertTriangle className="size-4 text-amber-400 shrink-0 mt-0.5" />
                <div>
                  <strong>Agent Installed But Offline:</strong> Start <em>SRCRM Print Agent</em> from your Windows Start Menu (or re-run <code>SRCRM-Print-Agent-Setup.exe</code> and click <em>Re-Pair CRM Account</em>), then click <strong>Refresh Printers</strong>.
                </div>
              </div>
            )}

            {(devices.length === 0 || showTroubleshoot) && (
              <div className="rounded-lg border border-border/70 bg-muted/20 p-3 space-y-2 text-[11px]">
                <div className="font-bold text-foreground">4-Step Installation &amp; Uninstall Guide</div>
                <ol className="list-decimal list-inside space-y-1 text-muted-foreground">
                  <li>Click <strong>Download Windows Print Agent Installer</strong> above (downloads <code>SRCRM-Print-Agent-Setup.exe</code>).</li>
                  <li>Double-click the downloaded installer and click <strong>Install &amp; Connect</strong> (per-user install — no Admin/Scheduled Task permission errors).</li>
                  <li>Your browser briefly confirms pairing with this CRM account and starts automatic printer discovery + Windows login auto-start.</li>
                  <li><strong>To Uninstall anytime:</strong> Open Windows <em>Installed Apps</em> (or <em>Start Menu → SRCRM Print Agent → Uninstall Print Agent</em>) or re-run Setup and click <strong>Uninstall</strong>.</li>
                </ol>
              </div>
            )}
          </div>

          {/* Connected PC & Active Printer Selector Card */}
          <div className="rounded-xl border border-border bg-card p-4 space-y-4">
            <h3 className="text-sm font-bold flex items-center gap-2">
              <Printer className="size-4 text-primary" />
              Active Device &amp; Default Printer Selection
            </h3>

            <div className="space-y-3">
              <div>
                <Label className="text-[11px]">Shop Computer (Print Agent)</Label>
                <select
                  value={settings.printer_device_id ?? ''}
                  onChange={(e) =>
                    setSettings((s) => ({
                      ...s,
                      printer_device_id: e.target.value || null,
                    }))
                  }
                  className="mt-1 h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                >
                  <option value="">Auto-select active online PC</option>
                  {devices.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.device_name} ({d.status})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <Label className="text-[11px]">Default Target Printer</Label>
                <select
                  value={settings.printer_name}
                  onChange={(e) =>
                    setSettings((s) => ({ ...s, printer_name: e.target.value }))
                  }
                  className="mt-1 h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                >
                  <option value="">Use Windows Default Printer</option>
                  {discoveredPrinters.map((p) => (
                    <option key={p.name} value={p.name}>
                      {p.name} — {p.status} {p.isDefault ? '(Windows Default)' : ''}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="border-t border-border/60 pt-3 space-y-2">
              <div className="text-[11px] font-semibold text-muted-foreground">
                Registered Shop Computers ({devices.length})
              </div>
              {devices.length === 0 ? (
                <div className="rounded border border-dashed border-border p-4 text-center text-muted-foreground">
                  Run <code>SRCRM-Print-Agent-Setup.exe</code> once on your shop PC to register it automatically.
                </div>
              ) : (
                devices.map((dev) => (
                  <div
                    key={dev.id}
                    className="rounded-lg border border-border/70 bg-background/50 p-2.5 flex items-start justify-between gap-2"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-bold">{dev.device_name}</span>
                        <Badge variant="outline" className="text-[10px]">
                          v{dev.agent_version}
                        </Badge>
                        {dev.status === 'online' ? (
                          <Badge variant="outline" className="border-emerald-500/40 text-emerald-400 text-[10px]">
                            Online
                          </Badge>
                        ) : (
                          <Badge variant="outline" className="border-rose-500/40 text-rose-400 text-[10px]">
                            Offline
                          </Badge>
                        )}
                      </div>
                      <div className="text-[10px] text-muted-foreground">
                        USB/Network Printers: {dev.printers?.length ?? 0} • Default: {dev.default_printer_name || '—'}
                      </div>
                    </div>
                    {canEdit && (
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        onClick={() => removeDevice(dev.id, dev.device_name)}
                        className="size-7 text-destructive shrink-0"
                        title="Remove Device"
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    )}
                  </div>
                ))
              )}

              {canEdit && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={handleReconnectInBrowser}
                  className="h-7 text-[11px] text-muted-foreground px-0"
                >
                  Open Pairing Diagnostics
                </Button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB B & C: DEFAULT PRINT CONFIGURATION + PAPER MANAGEMENT + LIVE MARGIN PREVIEW */}
      {subTab === 'defaults_paper' && (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1.3fr_1fr]">
          <div className="rounded-xl border border-border bg-card p-4 space-y-4">
            <h3 className="text-sm font-bold">Default Print &amp; Paper Configuration</h3>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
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
                  {Object.entries(PAPER_SIZES_MM).map(([key, val]) => (
                    <option key={key} value={key}>
                      {val.label}
                    </option>
                  ))}
                  <option value="custom">Custom Dimensions</option>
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
                  <option value="plain">Plain A4 / Bond</option>
                  <option value="glossy">Glossy Photo Paper</option>
                  <option value="matte">Matte Paper</option>
                  <option value="photo">Photo Paper</option>
                  <option value="cardstock">Cardstock / Certificate</option>
                </select>
              </div>

              <div>
                <Label className="text-[11px]">Orientation</Label>
                <select
                  value={settings.orientation}
                  onChange={(e) =>
                    setSettings((s) => ({
                      ...s,
                      orientation: e.target.value as 'portrait' | 'landscape',
                    }))
                  }
                  className="mt-1 h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                >
                  <option value="portrait">Portrait</option>
                  <option value="landscape">Landscape</option>
                </select>
              </div>

              {settings.paper_size === 'custom' && (
                <>
                  <div>
                    <Label className="text-[11px]">Custom Width (mm)</Label>
                    <Input
                      type="number"
                      min={20}
                      max={1200}
                      value={settings.custom_width_mm ?? 210}
                      onChange={(e) =>
                        setSettings((s) => ({ ...s, custom_width_mm: Number(e.target.value) }))
                      }
                      className="mt-1 h-8 text-xs"
                    />
                  </div>
                  <div>
                    <Label className="text-[11px]">Custom Height (mm)</Label>
                    <Input
                      type="number"
                      min={20}
                      max={1200}
                      value={settings.custom_height_mm ?? 297}
                      onChange={(e) =>
                        setSettings((s) => ({ ...s, custom_height_mm: Number(e.target.value) }))
                      }
                      className="mt-1 h-8 text-xs"
                    />
                  </div>
                </>
              )}

              <div>
                <Label className="text-[11px]">Default Copies</Label>
                <Input
                  type="number"
                  min={1}
                  max={500}
                  value={settings.copies}
                  onChange={(e) => setSettings((s) => ({ ...s, copies: Number(e.target.value) }))}
                  className="mt-1 h-8 text-xs"
                />
              </div>

              <div>
                <Label className="text-[11px]">Single / Double-sided</Label>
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
                  <option value="long_edge">Double-sided (Flip Long Edge)</option>
                  <option value="short_edge">Double-sided (Flip Short Edge)</option>
                </select>
              </div>

              <div>
                <Label className="text-[11px]">Page Scaling</Label>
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
                  <option value="actual">Actual Size (100%)</option>
                  <option value="custom">Custom Scale %</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 border-t border-border/60 pt-3">
              <div>
                <Label className="text-[11px]">Top Margin (mm)</Label>
                <Input
                  type="number"
                  min={0}
                  max={50}
                  value={settings.margin_top_mm}
                  onChange={(e) =>
                    setSettings((s) => ({ ...s, margin_top_mm: Number(e.target.value) }))
                  }
                  className="mt-1 h-8 text-xs"
                />
              </div>
              <div>
                <Label className="text-[11px]">Right Margin (mm)</Label>
                <Input
                  type="number"
                  min={0}
                  max={50}
                  value={settings.margin_right_mm}
                  onChange={(e) =>
                    setSettings((s) => ({ ...s, margin_right_mm: Number(e.target.value) }))
                  }
                  className="mt-1 h-8 text-xs"
                />
              </div>
              <div>
                <Label className="text-[11px]">Bottom Margin (mm)</Label>
                <Input
                  type="number"
                  min={0}
                  max={50}
                  value={settings.margin_bottom_mm}
                  onChange={(e) =>
                    setSettings((s) => ({ ...s, margin_bottom_mm: Number(e.target.value) }))
                  }
                  className="mt-1 h-8 text-xs"
                />
              </div>
              <div>
                <Label className="text-[11px]">Left Margin (mm)</Label>
                <Input
                  type="number"
                  min={0}
                  max={50}
                  value={settings.margin_left_mm}
                  onChange={(e) =>
                    setSettings((s) => ({ ...s, margin_left_mm: Number(e.target.value) }))
                  }
                  className="mt-1 h-8 text-xs"
                />
              </div>
            </div>

            {/* Custom Paper Presets */}
            <div className="border-t border-border/60 pt-3 space-y-2.5">
              <div className="font-semibold">Saved Custom Paper Presets</div>
              <div className="flex flex-wrap gap-1.5">
                {(settings.custom_paper_presets ?? []).map((cp) => (
                  <Badge key={cp.id} variant="outline" className="gap-1.5 py-1">
                    <button
                      type="button"
                      onClick={() =>
                        setSettings((s) => ({
                          ...s,
                          paper_size: 'custom',
                          custom_width_mm: cp.width_mm,
                          custom_height_mm: cp.height_mm,
                        }))
                      }
                      className="hover:underline"
                    >
                      {cp.name} ({cp.width_mm}×{cp.height_mm} mm)
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setSettings((s) => ({
                          ...s,
                          custom_paper_presets: (s.custom_paper_presets ?? []).filter(
                            (x) => x.id !== cp.id,
                          ),
                        }))
                      }
                      className="text-destructive ml-1"
                    >
                      ×
                    </button>
                  </Badge>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  value={paperPresetName}
                  onChange={(e) => setPaperPresetName(e.target.value)}
                  placeholder="Preset Name (e.g. Stamp Paper)"
                  className="h-7 w-44 text-xs"
                />
                <Input
                  type="number"
                  value={paperPresetW}
                  onChange={(e) => setPaperPresetW(Number(e.target.value))}
                  className="h-7 w-16 text-xs"
                />
                <span>×</span>
                <Input
                  type="number"
                  value={paperPresetH}
                  onChange={(e) => setPaperPresetH(Number(e.target.value))}
                  className="h-7 w-16 text-xs"
                />
                <select
                  value={paperUnit}
                  onChange={(e) => setPaperUnit(e.target.value as 'mm' | 'cm' | 'in')}
                  className="h-7 rounded border border-input bg-background px-1.5 text-xs"
                >
                  <option value="mm">mm</option>
                  <option value="cm">cm</option>
                  <option value="in">in</option>
                </select>
                <Button type="button" size="sm" variant="outline" onClick={addCustomPaperPreset} className="h-7 text-xs">
                  Add Paper Preset
                </Button>
              </div>
            </div>
          </div>

          {/* Live Paper & Margin Preview */}
          <div className="rounded-xl border border-border bg-card p-4 flex flex-col items-center justify-center space-y-3">
            <div className="w-full flex items-center justify-between">
              <span className="font-bold text-sm">Live Default Print Preview</span>
              <Badge variant="outline">
                {livePaperPreview.widthMm} × {livePaperPreview.heightMm} mm
              </Badge>
            </div>
            <div className="w-full flex-1 flex items-center justify-center bg-muted/20 rounded-xl p-6 min-h-[280px]">
              <div
                className="bg-white text-slate-800 shadow-md border border-slate-300 relative flex items-center justify-center transition-all"
                style={{
                  width: `${Math.min(220, Math.max(90, livePaperPreview.widthMm * 0.72))}px`,
                  height: `${Math.min(260, Math.max(90, livePaperPreview.heightMm * 0.72))}px`,
                  padding: `${Math.max(4, settings.margin_top_mm)}px ${Math.max(4, settings.margin_right_mm)}px ${Math.max(4, settings.margin_bottom_mm)}px ${Math.max(4, settings.margin_left_mm)}px`,
                  filter:
                    settings.color_mode === 'grayscale' || settings.color_mode === 'bw'
                      ? 'grayscale(100%)'
                      : 'none',
                }}
              >
                <div className="w-full h-full border border-dashed border-emerald-500/70 bg-emerald-50/40 flex flex-col items-center justify-center p-2 text-center">
                  <span className="text-[11px] font-bold">{settings.paper_size}</span>
                  <span className="text-[10px] text-slate-500">
                    {settings.orientation} • {settings.color_mode.toUpperCase()}
                  </span>
                  <span className="text-[10px] text-slate-500">
                    {settings.scale_mode === 'fit' ? 'Fit to Page' : 'Actual Size'} • {settings.copies} copy
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB D: PASSPORT & VISA PHOTO PRESETS */}
      {subTab === 'photo_presets' && (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1.2fr_1fr]">
          <div className="rounded-xl border border-border bg-card p-4 space-y-3">
            <h3 className="text-sm font-bold">Configured Passport &amp; Visa Photo Presets</h3>
            <p className="text-[11px] text-muted-foreground">
              Add, edit, duplicate, or remove photo size presets. Presets do not assume one fixed rule for every country — edit dimensions to match your customer&apos;s form.
            </p>
            <div className="space-y-2">
              {(settings.passport_presets ?? []).map((p) => (
                <div
                  key={p.id}
                  className="rounded-lg border border-border/80 bg-background/50 p-3 flex flex-wrap items-center justify-between gap-2"
                >
                  <div>
                    <div className="font-bold text-foreground">
                      {p.name}{' '}
                      <Badge variant="outline" className="ml-1 font-mono text-[10px]">
                        {p.width_mm} × {p.height_mm} mm
                      </Badge>
                    </div>
                    {p.description && (
                      <div className="text-[11px] text-muted-foreground mt-0.5">{p.description}</div>
                    )}
                  </div>
                  {canEdit && (
                    <div className="flex gap-1">
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        onClick={() => {
                          setEditingPresetId(p.id);
                          setPresetName(p.name);
                          setPresetW(p.width_mm);
                          setPresetH(p.height_mm);
                          setPresetUnit('mm');
                          setPresetDesc(p.description ?? '');
                        }}
                        className="size-7"
                        title="Edit Preset"
                      >
                        <Pencil className="size-3.5" />
                      </Button>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        onClick={() =>
                          setSettings((s) => ({
                            ...s,
                            passport_presets: [
                              ...(s.passport_presets ?? []),
                              { ...p, id: `dup_${Date.now()}`, name: `${p.name} (Copy)` },
                            ],
                          }))
                        }
                        className="size-7"
                        title="Duplicate Preset"
                      >
                        <Copy className="size-3.5" />
                      </Button>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        onClick={() =>
                          setSettings((s) => ({
                            ...s,
                            passport_presets: (s.passport_presets ?? []).filter((x) => x.id !== p.id),
                          }))
                        }
                        className="size-7 text-destructive"
                        title="Delete Preset"
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-border bg-card p-4 space-y-3 h-fit">
            <h3 className="text-sm font-bold">
              {editingPresetId ? 'Edit Photo Preset' : 'Add Custom Photo Preset'}
            </h3>
            <div className="space-y-3">
              <div>
                <Label className="text-[11px]">Preset Name *</Label>
                <Input
                  value={presetName}
                  onChange={(e) => setPresetName(e.target.value)}
                  placeholder="e.g. Indian Passport (2×2 inch)"
                  className="mt-1 h-8 text-xs"
                />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <Label className="text-[11px]">Width</Label>
                  <Input
                    type="number"
                    step={0.5}
                    value={presetW}
                    onChange={(e) => setPresetW(Number(e.target.value))}
                    className="mt-1 h-8 text-xs"
                  />
                </div>
                <div>
                  <Label className="text-[11px]">Height</Label>
                  <Input
                    type="number"
                    step={0.5}
                    value={presetH}
                    onChange={(e) => setPresetH(Number(e.target.value))}
                    className="mt-1 h-8 text-xs"
                  />
                </div>
                <div>
                  <Label className="text-[11px]">Unit</Label>
                  <select
                    value={presetUnit}
                    onChange={(e) => setPresetUnit(e.target.value as 'mm' | 'cm' | 'in')}
                    className="mt-1 h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                  >
                    <option value="mm">mm</option>
                    <option value="cm">cm</option>
                    <option value="in">inches</option>
                  </select>
                </div>
              </div>
              <div>
                <Label className="text-[11px]">Notes / Requirement Reference</Label>
                <Input
                  value={presetDesc}
                  onChange={(e) => setPresetDesc(e.target.value)}
                  placeholder="Optional guidance note"
                  className="mt-1 h-8 text-xs"
                />
              </div>
              <div className="flex gap-2">
                <Button type="button" size="sm" onClick={handleSavePhotoPreset} className="gap-1 text-xs">
                  <Plus className="size-3.5" />
                  {editingPresetId ? 'Update Preset' : 'Add Preset'}
                </Button>
                {editingPresetId && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setEditingPresetId(null);
                      setPresetName('');
                      setPresetDesc('');
                    }}
                  >
                    Cancel Edit
                  </Button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB E: IMAGE AND PRINT QUALITY DEFAULTS */}
      {subTab === 'image_quality' && (
        <div className="rounded-xl border border-border bg-card p-4 space-y-4">
          <div>
            <h3 className="text-sm font-bold">Image &amp; Print Quality Defaults</h3>
            <p className="text-[11px] text-muted-foreground">
              Actual print output quality and DPI depend on your connected printer driver capabilities and source file resolution.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <Label className="text-[11px]">Default Print Quality</Label>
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
                <option value="draft">Draft (Fast Ink Saver)</option>
                <option value="normal">Normal</option>
                <option value="high">High Document Sharpness</option>
                <option value="photo">Photo Glossy Quality</option>
              </select>
            </div>

            <div>
              <Label className="text-[11px]">Default Color Mode</Label>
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
                <option value="bw">Black &amp; White (Sharp B&amp;W)</option>
              </select>
            </div>

            <div>
              <Label className="text-[11px]">Target Export DPI (Photo Studio / PDF)</Label>
              <select
                value={imgDefaults.targetDpi}
                onChange={(e) =>
                  setSettings((s) => ({
                    ...s,
                    image_defaults: { ...imgDefaults, targetDpi: Number(e.target.value) },
                  }))
                }
                className="mt-1 h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
              >
                <option value={150}>150 DPI (Compact Document)</option>
                <option value={300}>300 DPI (Standard Print / Passport)</option>
                <option value={600}>600 DPI (High Detail — driver dependent)</option>
              </select>
            </div>

            <div>
              <Label className="text-[11px]">Default Brightness ({imgDefaults.brightness})</Label>
              <Input
                type="range"
                min={0.6}
                max={1.6}
                step={0.05}
                value={imgDefaults.brightness}
                onChange={(e) =>
                  setSettings((s) => ({
                    ...s,
                    image_defaults: { ...imgDefaults, brightness: Number(e.target.value) },
                  }))
                }
              />
            </div>

            <div>
              <Label className="text-[11px]">Default Contrast ({imgDefaults.contrast})</Label>
              <Input
                type="range"
                min={0.6}
                max={1.8}
                step={0.05}
                value={imgDefaults.contrast}
                onChange={(e) =>
                  setSettings((s) => ({
                    ...s,
                    image_defaults: { ...imgDefaults, contrast: Number(e.target.value) },
                  }))
                }
              />
            </div>

            <div>
              <Label className="text-[11px]">Default Sharpness ({imgDefaults.sharpness})</Label>
              <Input
                type="range"
                min={0}
                max={3}
                step={0.25}
                value={imgDefaults.sharpness}
                onChange={(e) =>
                  setSettings((s) => ({
                    ...s,
                    image_defaults: { ...imgDefaults, sharpness: Number(e.target.value) },
                  }))
                }
              />
            </div>
          </div>

          <div className="flex items-center justify-between rounded-lg border border-border/70 bg-muted/20 p-3">
            <div>
              <div className="font-medium">Default Background Cleanup on Scanned Documents</div>
              <div className="text-[11px] text-muted-foreground">
                Pre-enables gentle noise cleanup for photographed IDs/documents without touching original uploads.
              </div>
            </div>
            <Switch
              checked={imgDefaults.backgroundCorrection}
              onCheckedChange={(v) =>
                setSettings((s) => ({
                  ...s,
                  image_defaults: { ...imgDefaults, backgroundCorrection: v },
                }))
              }
            />
          </div>
        </div>
      )}

      {/* TAB F: FILE PRIVACY & STORAGE */}
      {subTab === 'privacy_storage' && (
        <div className="rounded-xl border border-border bg-card p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-3">
            <div>
              <h3 className="text-sm font-bold flex items-center gap-2">
                <ShieldCheck className="size-4 text-emerald-500" />
                Sensitive Document Privacy &amp; Storage Retention
              </h3>
              <p className="text-[11px] text-muted-foreground">
                Customer Aadhaar, PAN, and bank documents are stored inside private encrypted Supabase buckets with 10-minute signed URLs — zero public file links.
              </p>
            </div>
            {canEdit && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={handleRetentionPurge}
                disabled={purging}
                className="h-8 gap-1 text-xs"
              >
                {purging ? <Loader2 className="size-3 animate-spin" /> : <Trash2 className="size-3" />}
                Purge Expired Files Now
              </Button>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <Label className="text-[11px]">General Retention Period (Days)</Label>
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
              <span className="text-[10px] text-muted-foreground">
                Auto-deletes completed/cancelled scans after {settings.retention_days} day(s).
              </span>
            </div>

            <div>
              <Label className="text-[11px]">Original Upload Retention (Days)</Label>
              <Input
                type="number"
                min={1}
                max={365}
                value={privacy.originalRetentionDays}
                onChange={(e) =>
                  setSettings((s) => ({
                    ...s,
                    privacy_settings: {
                      ...privacy,
                      originalRetentionDays: Number(e.target.value),
                    },
                  }))
                }
                className="mt-1 h-8 text-xs"
              />
            </div>

            <div>
              <Label className="text-[11px]">Processed File Retention (Days)</Label>
              <Input
                type="number"
                min={1}
                max={365}
                value={privacy.processedRetentionDays}
                onChange={(e) =>
                  setSettings((s) => ({
                    ...s,
                    privacy_settings: {
                      ...privacy,
                      processedRetentionDays: Number(e.target.value),
                    },
                  }))
                }
                className="mt-1 h-8 text-xs"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex items-center justify-between rounded-lg border border-border/70 bg-muted/20 p-3">
              <div>
                <div className="font-medium">Automatic File Deletion</div>
                <div className="text-[11px] text-muted-foreground">
                  Backend cron purges expired scans automatically while preserving non-sensitive print counts.
                </div>
              </div>
              <Switch
                checked={privacy.autoDeleteEnabled}
                onCheckedChange={(v) =>
                  setSettings((s) => ({
                    ...s,
                    privacy_settings: { ...privacy, autoDeleteEnabled: v },
                  }))
                }
              />
            </div>

            <div className="flex items-center justify-between rounded-lg border border-border/70 bg-muted/20 p-3">
              <div>
                <div className="font-medium">Require Final Admin Approval</div>
                <div className="text-[11px] text-muted-foreground">
                  Blocks unattended physical printing unless an admin approves (or verified paid auto-queue is enabled).
                </div>
              </div>
              <Switch
                checked={privacy.requireAdminApproval}
                onCheckedChange={(v) =>
                  setSettings((s) => ({
                    ...s,
                    privacy_settings: { ...privacy, requireAdminApproval: v },
                  }))
                }
              />
            </div>
          </div>
        </div>
      )}

      {/* TAB G: CUSTOMER UPLOAD PORTAL, QR CODE, PACKAGES, PRINTER ROUTING & BATCH RULES */}
      {subTab === 'portal_payments' && (
        <PortalPaymentSettingsPanel canEdit={canEdit} devices={devices} />
      )}
    </div>
  );
}
