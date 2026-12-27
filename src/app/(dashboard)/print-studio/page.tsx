'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  LayoutDashboard,
  Inbox,
  FileEdit,
  Camera,
  ListOrdered,
  CheckCircle2,
  AlertTriangle,
  History,
  Settings,
  Bot,
  Upload,
  Printer,
  Trash2,
  RefreshCw,
  Pause,
  Play,
  XCircle,
  Loader2,
  Download,
  Save,
  ShieldCheck,
  Search,
  CreditCard,
  QrCode,
  ExternalLink,
  Eye,
  LayoutGrid,
  Layers,
  Bell,
} from 'lucide-react';
import { useAuth } from '@/hooks/use-auth';
import { DEFAULT_PRINT_SETTINGS } from '@/lib/print-studio/constants';
import { DEFAULT_DOCUMENT_LAYOUT_PRESETS } from '@/lib/print-studio/portal-pricing';
import type {
  PrintDeviceRecord,
  PrintDocumentLayoutPreset,
  PrintHistoryRecord,
  PrintJobRecord,
  PrintQueueRecord,
  PrintSettingsRecord,
} from '@/types';
import { DocumentEditorPanel } from '@/components/print-studio/document-editor-panel';
import { PassportStudioPanel } from '@/components/print-studio/passport-studio-panel';
import { BatchPhotoSheetPanel } from '@/components/print-studio/batch-photo-sheet-panel';
import { PrintSettingsDevicesPanel } from '@/components/print-studio/print-settings-devices-panel';
import { AiAgentsConfigPanel } from '@/components/print-studio/ai-agents-config-panel';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

type StudioSection =
  | 'dashboard'
  | 'incoming'
  | 'document_editor'
  | 'passport_studio'
  | 'batch_builder'
  | 'queue'
  | 'completed'
  | 'failed'
  | 'history'
  | 'settings'
  | 'ai_config';

const STUDIO_NAV: Array<{
  id: StudioSection;
  label: string;
  icon: typeof LayoutDashboard;
}> = [
  { id: 'dashboard', label: '1. Print Dashboard', icon: LayoutDashboard },
  { id: 'incoming', label: '2. Incoming Print Requests', icon: Inbox },
  { id: 'document_editor', label: '3. Document Editor', icon: FileEdit },
  { id: 'passport_studio', label: '4. Passport Photo Studio', icon: Camera },
  { id: 'batch_builder', label: '5. A4 / 4×6 Batch Builder', icon: Layers },
  { id: 'queue', label: '6. Print Queue', icon: ListOrdered },
  { id: 'completed', label: '7. Completed Jobs', icon: CheckCircle2 },
  { id: 'failed', label: '8. Failed Jobs', icon: AlertTriangle },
  { id: 'history', label: '9. Print History', icon: History },
  { id: 'settings', label: '10. Print Settings', icon: Settings },
  { id: 'ai_config', label: '11. AI API Configuration', icon: Bot },
];

const STATUS_BADGE: Record<string, string> = {
  received: 'border-slate-500/40 text-slate-300',
  waiting_customer_confirmation: 'border-amber-500/40 bg-amber-500/10 text-amber-400',
  confirmed: 'border-sky-500/40 bg-sky-500/10 text-sky-400',
  downloading: 'border-sky-500/40 text-sky-400',
  processing: 'border-purple-500/40 bg-purple-500/10 text-purple-400',
  needs_manual_review: 'border-amber-500/50 bg-amber-500/15 text-amber-300',
  ready_to_print: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400',
  waiting_admin_approval: 'border-indigo-500/40 bg-indigo-500/10 text-indigo-400',
  printing: 'border-blue-500/40 bg-blue-500/10 text-blue-400',
  printed: 'border-emerald-600/50 bg-emerald-600/15 text-emerald-400',
  failed: 'border-rose-500/40 bg-rose-500/10 text-rose-400',
  cancelled: 'border-muted-foreground/30 text-muted-foreground',
};

export default function PrintStudioPage() {
  const { accountId, accountRole } = useAuth();
  const canEditAdmin = accountRole === 'owner' || accountRole === 'admin';

  const [section, setSection] = useState<StudioSection>('dashboard');
  const [jobs, setJobs] = useState<PrintJobRecord[]>([]);
  const [devices, setDevices] = useState<PrintDeviceRecord[]>([]);
  const [latestAgentVersion, setLatestAgentVersion] = useState<string>('2.0.0');
  const [defaultSettings, setDefaultSettings] = useState<PrintSettingsRecord>({
    account_id: accountId ?? '',
    ...DEFAULT_PRINT_SETTINGS,
  });
  const [queueItems, setQueueItems] = useState<PrintQueueRecord[]>([]);
  const [historyItems, setHistoryItems] = useState<PrintHistoryRecord[]>([]);
  const [aiKeySummary, setAiKeySummary] = useState<{ total: number; healthy: number } | null>(null);
  const [portalSlug, setPortalSlug] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const [jobFilter, setJobFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [activeJobId, setActiveJobId] = useState<string | null>(null);

  // Drag & Drop Upload State
  const uploadRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadCustomerName, setUploadCustomerName] = useState('Walk-in Customer');
  const [uploadType, setUploadType] = useState<'document' | 'passport_photo'>('document');

  // Print Settings + Admin Confirmation Modal State
  const [printModalJob, setPrintModalJob] = useState<PrintJobRecord | null>(null);
  const [modalSettings, setModalSettings] = useState<PrintSettingsRecord>(defaultSettings);
  const [adminConfirmed, setAdminConfirmed] = useState(false);
  const [submittingPrint, setSubmittingPrint] = useState(false);

  // Order Inspector / Front+Back Layout & Price Editor Modal
  const [inspectJob, setInspectJob] = useState<PrintJobRecord | null>(null);
  const [layoutPresets, setLayoutPresets] = useState<PrintDocumentLayoutPreset[]>(
    DEFAULT_DOCUMENT_LAYOUT_PRESETS,
  );
  const [editPriceInr, setEditPriceInr] = useState('');
  const [editCopiesCount, setEditCopiesCount] = useState(1);
  const [editLayoutPreset, setEditLayoutPreset] = useState<PrintDocumentLayoutPreset>(
    DEFAULT_DOCUMENT_LAYOUT_PRESETS[0],
  );
  const [savingOrderEdit, setSavingOrderEdit] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [jobsRes, queueRes] = await Promise.all([
        fetch('/api/print-studio/jobs?limit=80', { cache: 'no-store' }),
        fetch('/api/print-studio/queue', { cache: 'no-store' }),
      ]);
      const jobsJson = await jobsRes.json();
      const queueJson = await queueRes.json();

      if (jobsRes.ok) {
        setJobs(jobsJson.jobs ?? []);
        setDevices(jobsJson.devices ?? []);
        if (jobsJson.latestAgentVersion) setLatestAgentVersion(jobsJson.latestAgentVersion);
        if (jobsJson.defaultSettings) setDefaultSettings(jobsJson.defaultSettings);
      }
      if (queueRes.ok) {
        setQueueItems(queueJson.queue ?? []);
        setHistoryItems(queueJson.history ?? []);
      }

      if (canEditAdmin) {
        const [keysRes, portalRes] = await Promise.all([
          fetch('/api/print-studio/keys', { cache: 'no-store' }),
          fetch('/api/print-studio/portal', { cache: 'no-store' }),
        ]);
        if (keysRes.ok) {
          const kJson = await keysRes.json();
          const list = Array.isArray(kJson.keys) ? kJson.keys : [];
          const healthy = list.filter((k: { is_enabled?: boolean; disabled_reason?: string | null }) => k.is_enabled && !k.disabled_reason).length;
          setAiKeySummary({ total: list.length, healthy });
        }
        if (portalRes.ok) {
          const pJson = await portalRes.json();
          if (pJson.portal?.document_layout_presets) {
            setLayoutPresets(pJson.portal.document_layout_presets);
          }
          if (pJson.portal?.portal_slug && pJson.portal?.portal_enabled) {
            setPortalSlug(String(pJson.portal.portal_slug));
          } else {
            setPortalSlug(null);
          }
        }
      }
    } finally {
      setLoading(false);
    }
  }, [canEditAdmin]);

  useEffect(() => {
    if (!accountId) return;
    void loadAll();
  }, [accountId, loadAll]);

  const activeJob = useMemo(
    () => jobs.find((j) => j.id === activeJobId) ?? jobs[0] ?? null,
    [jobs, activeJobId],
  );

  const filteredJobs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return jobs.filter((j) => {
      if (
        jobFilter === 'new' &&
        !['received', 'waiting_customer_confirmation', 'confirmed'].includes(j.status) &&
        j.workflow_stage !== 'uploaded' &&
        j.workflow_stage !== 'preview_ready'
      )
        return false;
      if (
        jobFilter === 'processing' &&
        !['downloading', 'processing'].includes(j.status) &&
        j.workflow_stage !== 'processing'
      )
        return false;
      if (
        jobFilter === 'payment_pending' &&
        j.workflow_stage !== 'payment_pending' &&
        !['unpaid', 'verification_pending'].includes(j.payment_status ?? '')
      )
        return false;
      if (
        jobFilter === 'approval_pending' &&
        j.workflow_stage !== 'approval_pending' &&
        j.payment_status !== 'cash_pending' &&
        j.status !== 'waiting_admin_approval'
      )
        return false;
      if (
        jobFilter === 'approved' &&
        j.workflow_stage !== 'approved' &&
        j.status !== 'ready_to_print'
      )
        return false;
      if (
        jobFilter === 'print_queue' &&
        j.workflow_stage !== 'print_queue' &&
        !queueItems.some((qi) => qi.print_job_id === j.id && ['queued', 'paused', 'dispatched', 'spooling'].includes(qi.status))
      )
        return false;
      if (jobFilter === 'printing' && j.status !== 'printing' && j.workflow_stage !== 'printing')
        return false;
      if (jobFilter === 'printed' && j.status !== 'printed' && j.workflow_stage !== 'completed')
        return false;
      if (
        jobFilter === 'failed' &&
        !['failed', 'cancelled'].includes(j.status) &&
        !['failed', 'rejected', 'cancelled'].includes(j.workflow_stage ?? '')
      )
        return false;
      if (jobFilter === 'review' && j.status !== 'needs_manual_review') return false;

      if (!q) return true;
      return `${j.job_code} ${j.customer_name} ${j.customer_phone} ${j.service_name ?? ''} ${j.original_message_text}`
        .toLowerCase()
        .includes(q);
    });
  }, [jobs, queueItems, jobFilter, searchQuery]);

  const openInspectOrderModal = (job: PrintJobRecord) => {
    setInspectJob(job);
    setEditPriceInr(String(job.estimated_amount_inr ?? 0));
    setEditCopiesCount(job.copies || 1);
    const matched =
      layoutPresets.find((l) => l.id === job.document_layout) ??
      layoutPresets[0] ??
      DEFAULT_DOCUMENT_LAYOUT_PRESETS[0];
    setEditLayoutPreset({ ...matched });
  };

  const handleSaveOrderEdits = async (recomposeLayout: boolean) => {
    if (!inspectJob) return;
    setSavingOrderEdit(true);
    try {
      const payload: Record<string, unknown> = {
        copies: Math.max(1, editCopiesCount),
      };
      if (canEditAdmin && editPriceInr.trim() !== '') {
        const parsed = Number(editPriceInr);
        if (Number.isFinite(parsed) && parsed >= 0) {
          payload.estimated_amount_inr = parsed;
        }
      }
      if (recomposeLayout) {
        payload.action = 'recompose_layout';
        payload.document_layout = editLayoutPreset.id;
        payload.layoutPreset = editLayoutPreset;
      }
      const res = await fetch(`/api/print-studio/jobs/${inspectJob.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? 'Could not update order');
        return;
      }
      toast.success(
        recomposeLayout
          ? 'Re-arranged Front & Back layout PDF cleanly!'
          : 'Saved order copies & price cleanly',
      );
      await loadAll();
      // Refresh inspected order copy with latest files
      const detailRes = await fetch(`/api/print-studio/jobs/${inspectJob.id}`, { cache: 'no-store' });
      if (detailRes.ok) {
        const det = await detailRes.json();
        setInspectJob({ ...(det.job ?? inspectJob), files: det.files ?? inspectJob.files });
      }
    } finally {
      setSavingOrderEdit(false);
    }
  };

  const handleFileUpload = async (file: File | undefined | null) => {
    if (!file) return;
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('customerName', uploadCustomerName.trim() || 'Walk-in Customer');
      fd.append('jobType', uploadType);

      const res = await fetch('/api/print-studio/jobs', {
        method: 'POST',
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? 'Upload failed');
        return;
      }
      toast.success(`Added ${data.job_code} cleanly`);
      setActiveJobId(data.id);
      await loadAll();
      setSection(uploadType === 'passport_photo' ? 'passport_studio' : 'document_editor');
    } finally {
      setUploading(false);
    }
  };

  const openPrintSettingsModal = (job: PrintJobRecord) => {
    setPrintModalJob(job);
    const firstOnlineDev = devices.find((d) => d.status === 'online') ?? devices[0];
    setModalSettings({
      ...defaultSettings,
      print_job_id: job.id,
      copies: job.copies || defaultSettings.copies || 1,
      printer_device_id: job.selected_device_id || firstOnlineDev?.id || null,
      printer_name:
        job.selected_printer_name ||
        firstOnlineDev?.default_printer_name ||
        defaultSettings.printer_name ||
        '',
    });
    setAdminConfirmed(false);
  };

  const availablePrintersForModal = useMemo(() => {
    const dev = devices.find((d) => d.id === modalSettings.printer_device_id);
    if (dev?.printers?.length) return dev.printers;
    return devices.flatMap((d) => d.printers ?? []);
  }, [devices, modalSettings.printer_device_id]);

  const handleSaveModalSettingsOnly = async () => {
    if (!printModalJob) return;
    setSubmittingPrint(true);
    try {
      const res = await fetch(`/api/print-studio/jobs/${printModalJob.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          copies: modalSettings.copies,
          selected_device_id: modalSettings.printer_device_id,
          selected_printer_name: modalSettings.printer_name,
          settings: modalSettings,
        }),
      });
      if (!res.ok) {
        toast.error('Failed to save print settings');
        return;
      }
      toast.success('Print settings saved cleanly');
      await loadAll();
    } finally {
      setSubmittingPrint(false);
    }
  };

  const handleApproveAndSend = async (mode: 'print_now' | 'queue_only') => {
    if (!printModalJob) return;
    if (!canEditAdmin) {
      toast.error('Only Admins/Owners can approve physical printing.');
      return;
    }
    if (!adminConfirmed) {
      toast.error('Tick the Admin Print Confirmation box before printing.');
      return;
    }
    setSubmittingPrint(true);
    try {
      // Save exact settings first (never silently alters selected options)
      await fetch(`/api/print-studio/jobs/${printModalJob.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          copies: modalSettings.copies,
          selected_device_id: modalSettings.printer_device_id,
          selected_printer_name: modalSettings.printer_name,
          settings: modalSettings,
        }),
      });

      const res = await fetch(`/api/print-studio/jobs/${printModalJob.id}/approve-print`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          confirmedAdminPrint: true,
          mode,
          deviceId: modalSettings.printer_device_id,
          printerName: modalSettings.printer_name,
          copies: modalSettings.copies,
          settingsSnapshot: modalSettings,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? 'Print dispatch blocked');
        return;
      }
      toast.success(
        mode === 'queue_only'
          ? 'Added cleanly to Print Queue'
          : 'Approved & dispatched to Local Windows Print Agent',
      );
      setPrintModalJob(null);
      await loadAll();
    } finally {
      setSubmittingPrint(false);
    }
  };

  const handleJobAction = async (jobId: string, action: 'cancel' | 'retry') => {
    const res = await fetch(`/api/print-studio/jobs/${jobId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action }),
    });
    if (res.ok) {
      toast.success(action === 'retry' ? 'Job moved back to Ready to Print' : 'Job cancelled');
      await loadAll();
    }
  };

  const handleDeleteJob = async (job: PrintJobRecord) => {
    if (!confirm(`Delete print job ${job.job_code} (${job.customer_name})? Files will be permanently removed.`)) return;
    const res = await fetch(`/api/print-studio/jobs/${job.id}`, { method: 'DELETE' });
    const data = await res.json();
    if (!res.ok) {
      toast.error(data.error ?? 'Delete failed');
      return;
    }
    toast.success(`Deleted ${job.job_code}`);
    await loadAll();
  };

  const handleQueueAction = async (queueId: string, action: 'pause' | 'resume' | 'retry' | 'cancel') => {
    const res = await fetch('/api/print-studio/queue', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ queueId, action }),
    });
    const data = await res.json();
    if (!res.ok) {
      toast.error(data.error ?? 'Queue update failed');
      return;
    }
    toast.success(`Queue job ${action}d`);
    await loadAll();
  };

  const handlePaymentDecision = async (
    job: PrintJobRecord,
    decision: 'approve_paid_and_queue' | 'approve_paid_only' | 'hold' | 'reject',
  ) => {
    const res = await fetch('/api/print-studio/payments/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        printJobId: job.id,
        decision,
        paidAmountInr: job.estimated_amount_inr ?? 0,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      toast.error(data.error ?? 'Failed to update payment & approval decision');
      return;
    }
    toast.success(
      decision === 'approve_paid_and_queue'
        ? `${job.job_code} verified & added to Print Queue`
        : decision === 'approve_paid_only'
          ? `${job.job_code} marked Paid & Ready`
          : decision === 'hold'
            ? `${job.job_code} placed on Hold`
            : `${job.job_code} rejected`,
    );
    await loadAll();
  };

  const onlinePrintersCount = devices.filter((d) => d.status === 'online').length;
  const readyCount = jobs.filter((j) =>
    ['ready_to_print', 'waiting_admin_approval'].includes(j.status),
  ).length;
  const waitingCustomerCount = jobs.filter(
    (j) => j.status === 'waiting_customer_confirmation',
  ).length;
  const paymentPendingCount = jobs.filter((j) =>
    ['unpaid', 'gateway_pending', 'verification_pending', 'cash_pending'].includes(
      j.payment_status ?? '',
    ),
  ).length;
  const approvalPendingCount = jobs.filter((j) =>
    ['payment_pending', 'approval_pending', 'preview_ready'].includes(
      j.workflow_stage ?? '',
    ),
  ).length;
  const processingCount = jobs.filter((j) =>
    ['downloading', 'processing', 'printing'].includes(j.status),
  ).length;
  const completedCount = jobs.filter((j) => j.status === 'printed').length;
  const failedCount = jobs.filter((j) => j.status === 'failed').length;
  const reviewCount = jobs.filter((j) => j.status === 'needs_manual_review').length;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <Printer className="size-6 text-primary" />
            AI Print &amp; Photo Studio
          </h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            WhatsApp Document Receiving, Document &amp; OCR Studio, Passport Photo Sheet Builder, and Local Windows Printer Integration.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => void loadAll()}
            disabled={loading}
            className="gap-1.5 text-xs"
          >
            <RefreshCw className={loading ? 'size-3.5 animate-spin' : 'size-3.5'} />
            Refresh
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={() => uploadRef.current?.click()}
            disabled={uploading}
            className="gap-1.5 text-xs"
          >
            {uploading ? <Loader2 className="size-3.5 animate-spin" /> : <Upload className="size-3.5" />}
            Upload File
          </Button>
          <input
            ref={uploadRef}
            type="file"
            accept=".pdf,.jpg,.jpeg,.png,.webp,.tif,.tiff"
            onChange={(e) => {
              void handleFileUpload(e.target.files?.[0]);
              e.target.value = '';
            }}
            className="hidden"
          />
        </div>
      </div>

      {/* 10-Section Responsive Studio Layout */}
      <div className="grid gap-5 lg:grid-cols-[235px_minmax(0,1fr)] lg:items-start">
        {/* Sub-menu Navigation */}
        <nav className="rounded-xl border border-border bg-card p-2 space-y-1">
          {STUDIO_NAV.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSection(item.id)}
                className={`w-full flex items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium transition-colors ${
                  active
                    ? 'bg-primary text-primary-foreground shadow-sm'
                    : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground'
                }`}
              >
                <Icon className="size-3.5 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Active Section Workspace */}
        <div className="min-w-0 space-y-4">
          {section === 'dashboard' && (
            <div className="space-y-4">
              {/* Summary Metrics */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
                <div className="rounded-xl border border-border bg-card p-3.5">
                  <div className="text-[11px] text-muted-foreground">Total Incoming Orders</div>
                  <div className="text-2xl font-bold mt-1">{jobs.length}</div>
                  <div className="text-[10px] text-muted-foreground mt-0.5">
                    {waitingCustomerCount} awaiting WhatsApp reply
                  </div>
                </div>
                <div className="rounded-xl border border-border bg-card p-3.5">
                  <div className="text-[11px] text-muted-foreground">Payment / Approval Pending</div>
                  <div className="text-2xl font-bold mt-1 text-amber-400">
                    {paymentPendingCount}
                  </div>
                  <div className="text-[10px] text-muted-foreground mt-0.5">
                    {approvalPendingCount} awaiting approval
                  </div>
                </div>
                <div className="rounded-xl border border-border bg-card p-3.5">
                  <div className="text-[11px] text-muted-foreground">Processing / Ready / Queue</div>
                  <div className="text-2xl font-bold mt-1 text-emerald-400">
                    {readyCount}
                  </div>
                  <div className="text-[10px] text-muted-foreground mt-0.5">
                    {processingCount} processing • {queueItems.length} in queue
                  </div>
                </div>
                <div className="rounded-xl border border-border bg-card p-3.5">
                  <div className="text-[11px] text-muted-foreground">Completed / Failed / Review</div>
                  <div className="text-2xl font-bold mt-1 text-sky-400">
                    {completedCount}
                  </div>
                  <div className="text-[10px] text-muted-foreground mt-0.5">
                    {failedCount} failed • {reviewCount} review
                  </div>
                </div>
                <div className="rounded-xl border border-border bg-card p-3.5 col-span-2 sm:col-span-1">
                  <div className="text-[11px] text-muted-foreground">Printers &amp; Central AI Pool</div>
                  <div className="text-2xl font-bold mt-1 text-primary">
                    {onlinePrintersCount}/{devices.length} PCs
                  </div>
                  <div className="text-[10px] text-muted-foreground mt-0.5">
                    AI Keys: {aiKeySummary ? `${aiKeySummary.healthy}/${aiKeySummary.total} active` : 'Admin view'}
                  </div>
                </div>
              </div>

              {portalSlug && (
                <div className="rounded-xl border border-primary/30 bg-primary/5 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2">
                    <QrCode className="size-4 text-primary" />
                    <span>
                      Customer QR Upload Portal is <strong>LIVE</strong> at{' '}
                      <code className="text-[11px]">/print-portal/{portalSlug}</code>
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <a
                      href={`/print-portal/${portalSlug}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-md border border-primary/40 px-2.5 py-1 text-[11px] font-medium text-primary hover:bg-primary/10"
                    >
                      <ExternalLink className="size-3" /> Open Customer Portal
                    </a>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setSection('batch_builder')}
                      className="h-7 text-[11px]"
                    >
                      <Layers className="size-3 mr-1" /> Batch A4 Sheet Builder
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setSection('settings')}
                      className="h-7 text-[11px]"
                    >
                      Portal &amp; Payment Settings
                    </Button>
                  </div>
                </div>
              )}

              {/* CRM Paid / Approval-Ready Orders Notification Queue */}
              {(() => {
                const approvalQueue = jobs.filter(
                  (j) =>
                    !['printed', 'cancelled', 'failed', 'printing'].includes(j.status) &&
                    (j.payment_status === 'paid' ||
                      j.payment_status === 'verification_pending' ||
                      j.payment_status === 'cash_pending'),
                );
                if (approvalQueue.length === 0) return null;
                return (
                  <div className="rounded-xl border border-amber-500/40 bg-amber-500/5 p-4 space-y-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-bold flex items-center gap-2 text-amber-300">
                        <Bell className="size-4" />
                        Print Approval Requests ({approvalQueue.length}) — Final Owner Print Control
                      </h3>
                      <span className="text-[11px] text-muted-foreground">
                        Physical printing only begins after your explicit approval click.
                      </span>
                    </div>
                    <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                      {approvalQueue.slice(0, 6).map((job) => {
                        const thumb =
                          job.files?.find((f) => f.file_role === 'working') ??
                          job.files?.find((f) => f.file_role === 'original') ??
                          job.files?.[0];
                        return (
                          <div
                            key={job.id}
                            className="rounded-lg border border-border bg-card p-3 flex items-center justify-between gap-3"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              {thumb?.signed_url && thumb.mime_type.startsWith('image/') && (
                                /* eslint-disable-next-line @next/next/no-img-element */
                                <img
                                  src={thumb.signed_url}
                                  alt={job.customer_name}
                                  className="size-12 rounded border object-cover bg-white shrink-0"
                                />
                              )}
                              <div className="min-w-0">
                                <div className="font-bold truncate">
                                  {job.job_code} • {job.customer_name || 'Customer'}
                                </div>
                                <div className="text-[11px] text-muted-foreground truncate">
                                  {job.package_name || job.service_name || job.job_type} •{' '}
                                  <strong>{job.copies} copies</strong> • ₹
                                  {Number(job.estimated_amount_inr ?? 0).toFixed(2)}
                                </div>
                                <div className="mt-1 flex flex-wrap gap-1">
                                  <Badge
                                    variant="outline"
                                    className={
                                      job.payment_status === 'paid'
                                        ? 'border-emerald-500/40 text-emerald-400 text-[10px]'
                                        : 'border-amber-500/40 text-amber-400 text-[10px]'
                                    }
                                  >
                                    {(job.payment_status || 'unpaid').replace(/_/g, ' ')}
                                  </Badge>
                                  <Badge variant="outline" className="text-[10px]">
                                    {(job.workflow_stage || job.status).replace(/_/g, ' ')}
                                  </Badge>
                                </div>
                              </div>
                            </div>

                            <div className="flex flex-col gap-1 shrink-0">
                              {canEditAdmin && (
                                <Button
                                  type="button"
                                  size="sm"
                                  onClick={() => openPrintSettingsModal(job)}
                                  className="h-7 gap-1 text-[11px] bg-emerald-600 hover:bg-emerald-700 text-white"
                                >
                                  <Printer className="size-3" /> Approve &amp; Print
                                </Button>
                              )}
                              <div className="flex gap-1">
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  onClick={() => openInspectOrderModal(job)}
                                  className="h-6 px-2 text-[10px]"
                                >
                                  Edit
                                </Button>
                                {canEditAdmin && (
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    onClick={() => void handlePaymentDecision(job, 'reject')}
                                    className="h-6 px-2 text-[10px] text-rose-400"
                                  >
                                    Reject
                                  </Button>
                                )}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}

              {/* Drag & Drop Quick Intake */}
              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  void handleFileUpload(e.dataTransfer.files?.[0]);
                }}
                className="rounded-xl border-2 border-dashed border-border bg-card/60 p-6 text-center space-y-3"
              >
                <Upload className="size-8 mx-auto text-primary/70" />
                <div>
                  <h3 className="text-sm font-bold">Drag &amp; Drop Walk-in PDF, Scan, or Portrait Photo</h3>
                  <p className="text-xs text-muted-foreground">
                    Supports PDF, JPG, PNG, WebP (private storage + automatic retention purge)
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2 max-w-lg mx-auto">
                  <Input
                    value={uploadCustomerName}
                    onChange={(e) => setUploadCustomerName(e.target.value)}
                    placeholder="Customer Name"
                    className="h-8 w-44 text-xs"
                  />
                  <select
                    value={uploadType}
                    onChange={(e) =>
                      setUploadType(e.target.value as 'document' | 'passport_photo')
                    }
                    className="h-8 rounded-md border border-input bg-background px-2 text-xs"
                  >
                    <option value="document">Document / PDF</option>
                    <option value="passport_photo">Passport Photo</option>
                  </select>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => uploadRef.current?.click()}
                    disabled={uploading}
                    className="h-8 text-xs"
                  >
                    {uploading ? 'Uploading...' : 'Choose File'}
                  </Button>
                </div>
              </div>

              {/* Recent Incoming Jobs Preview */}
              <div className="rounded-xl border border-border bg-card p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold">Recent Print Jobs</h3>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => setSection('incoming')}
                    className="text-xs"
                  >
                    View All Requests →
                  </Button>
                </div>
                <div className="space-y-2">
                  {jobs.slice(0, 6).map((job) => {
                    const orig = job.files?.find((f) => f.file_role === 'original') ?? job.files?.[0];
                    return (
                      <div
                        key={job.id}
                        className="rounded-lg border border-border/70 bg-background/50 p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <Badge variant="outline" className="font-mono text-[10px]">
                            {job.job_code}
                          </Badge>
                          <div className="min-w-0">
                            <div className="font-semibold truncate">
                              {job.customer_name || 'WhatsApp Customer'}{' '}
                              {job.customer_phone && `(${job.customer_phone})`}
                            </div>
                            <div className="text-[11px] text-muted-foreground truncate">
                              {orig?.file_name ?? job.original_message_text} • {orig?.page_count ?? 1}p
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <Badge variant="outline" className={`text-[10px] ${STATUS_BADGE[job.status] ?? ''}`}>
                            {job.status.replace(/_/g, ' ')}
                          </Badge>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setActiveJobId(job.id);
                              setSection(job.job_type === 'passport_photo' ? 'passport_studio' : 'document_editor');
                            }}
                            className="h-7 text-[11px]"
                          >
                            Edit
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            onClick={() => openPrintSettingsModal(job)}
                            className="h-7 text-[11px]"
                          >
                            Print
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {(section === 'incoming' || section === 'completed' || section === 'failed') && (
            <div className="rounded-xl border border-border bg-card p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap gap-1">
                  {[
                    { id: 'all', label: 'All Orders' },
                    { id: 'new', label: 'New Orders' },
                    { id: 'processing', label: 'Processing' },
                    { id: 'payment_pending', label: 'Payment Pending' },
                    { id: 'approval_pending', label: 'Approval Pending' },
                    { id: 'approved', label: 'Approved' },
                    { id: 'print_queue', label: 'Print Queue' },
                    { id: 'printing', label: 'Printing' },
                    { id: 'printed', label: 'Completed' },
                    { id: 'failed', label: 'Failed / Rejected' },
                  ].map((f) => {
                    const effective =
                      section === 'completed'
                        ? 'printed'
                        : section === 'failed'
                          ? 'failed'
                          : jobFilter;
                    return (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => {
                          if (section !== 'incoming') setSection('incoming');
                          setJobFilter(f.id);
                        }}
                        className={`rounded-lg px-2.5 py-1 text-xs font-medium ${
                          effective === f.id
                            ? 'bg-primary text-primary-foreground'
                            : 'text-muted-foreground hover:bg-muted'
                        }`}
                      >
                        {f.label}
                      </button>
                    );
                  })}
                </div>

                <div className="relative w-56">
                  <Search className="absolute left-2.5 top-2 size-3.5 text-muted-foreground" />
                  <Input
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search customer or job..."
                    className="h-7 pl-8 text-xs"
                  />
                </div>
              </div>

              <div className="space-y-3">
                {filteredJobs
                  .filter((j) =>
                    section === 'completed'
                      ? j.status === 'printed'
                      : section === 'failed'
                        ? ['failed', 'cancelled'].includes(j.status)
                        : true,
                  )
                  .map((job) => {
                    const orig = job.files?.find((f) => f.file_role === 'original') ?? job.files?.[0];
                    const readyFile = job.files?.find((f) => f.file_role === 'final_print_ready');
                    return (
                      <div
                        key={job.id}
                        className="rounded-xl border border-border/80 bg-background/50 p-3.5 text-xs space-y-2.5"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <Badge variant="outline" className="font-mono">{job.job_code}</Badge>
                              <span className="font-bold text-sm">{job.customer_name || 'Customer'}</span>
                              {job.customer_phone && (
                                <span className="text-muted-foreground">{job.customer_phone}</span>
                              )}
                              <Badge variant="outline" className={STATUS_BADGE[job.status] ?? ''}>
                                {job.status.replace(/_/g, ' ')}
                              </Badge>
                              {job.order_source === 'portal' && (
                                <Badge variant="outline" className="border-primary/40 text-primary">
                                  QR Portal
                                </Badge>
                              )}
                              {job.payment_mode && (
                                <Badge
                                  variant="outline"
                                  className={
                                    job.payment_status === 'paid'
                                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400'
                                      : 'border-amber-500/40 bg-amber-500/10 text-amber-400'
                                  }
                                >
                                  {job.payment_mode.toUpperCase()} • {(job.payment_status ?? 'unpaid').replace(/_/g, ' ')}
                                  {typeof job.estimated_amount_inr === 'number' && job.estimated_amount_inr > 0
                                    ? ` • ₹${job.estimated_amount_inr}`
                                    : ''}
                                </Badge>
                              )}
                              {job.customer_confirmed_at && (
                                <Badge variant="outline" className="border-emerald-500/40 text-emerald-400">
                                  Customer Confirmed
                                </Badge>
                              )}
                            </div>
                            <div className="text-[11px] text-muted-foreground">
                              Received: {new Date(job.created_at).toLocaleString()} • Type: {job.job_type} • File: {orig?.file_name ?? '-'} ({orig?.page_count ?? 1} page(s))
                              {job.payment_reference ? ` • Ref/UTR: ${job.payment_reference}` : ''}
                            </div>
                            {job.original_message_text && (
                              <div className="text-[11px] bg-muted/30 rounded px-2 py-1 inline-block">
                                Message: {job.original_message_text}
                              </div>
                            )}
                            {job.failure_reason && (
                              <div className="text-[11px] text-rose-400">
                                Error: {job.failure_reason}
                              </div>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => openInspectOrderModal(job)}
                              className="h-7 gap-1 text-[11px] border-sky-500/40 text-sky-400 hover:bg-sky-500/10"
                            >
                              <Eye className="size-3" /> Order &amp; Layout
                            </Button>
                            {orig?.signed_url && (
                              <a
                                href={orig.signed_url}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex h-7 items-center gap-1 rounded-md border border-input px-2 text-[11px] hover:bg-muted"
                              >
                                Original
                              </a>
                            )}
                            {readyFile?.signed_url && (
                              <a
                                href={readyFile.signed_url}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex h-7 items-center gap-1 rounded-md border border-emerald-500/40 text-emerald-400 px-2 text-[11px] hover:bg-emerald-500/10"
                              >
                                <Download className="size-3" /> Print-Ready
                              </a>
                            )}
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                setActiveJobId(job.id);
                                setSection('document_editor');
                              }}
                              className="h-7 text-[11px]"
                            >
                              Doc Editor
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                setActiveJobId(job.id);
                                setSection('passport_studio');
                              }}
                              className="h-7 text-[11px]"
                            >
                              Passport Photo
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              onClick={() => openPrintSettingsModal(job)}
                              className="h-7 gap-1 text-[11px] bg-emerald-600 hover:bg-emerald-700 text-white"
                            >
                              <Printer className="size-3" /> Approve &amp; Print
                            </Button>
                            {canEditAdmin &&
                              job.payment_status !== 'paid' &&
                              job.status !== 'printed' &&
                              job.status !== 'cancelled' && (
                                <>
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    onClick={() => void handlePaymentDecision(job, 'approve_paid_and_queue')}
                                    className="h-7 gap-1 text-[11px] border-emerald-500/50 text-emerald-400 hover:bg-emerald-500/10"
                                  >
                                    <CreditCard className="size-3" />
                                    {job.payment_mode === 'cash' ? 'Collect Cash & Queue' : 'Verify Paid & Queue'}
                                  </Button>
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    onClick={() => void handlePaymentDecision(job, 'hold')}
                                    className="h-7 text-[11px]"
                                  >
                                    Hold
                                  </Button>
                                </>
                              )}
                            {(job.status === 'failed' || job.status === 'cancelled') && (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => handleJobAction(job.id, 'retry')}
                                className="h-7 text-[11px]"
                              >
                                Retry
                              </Button>
                            )}
                            {job.status !== 'cancelled' && job.status !== 'printed' && (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => handleJobAction(job.id, 'cancel')}
                                className="h-7 text-[11px] text-amber-400"
                              >
                                Cancel
                              </Button>
                            )}
                            {canEditAdmin && (
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                onClick={() => handleDeleteJob(job)}
                                className="h-7 px-2 text-destructive"
                              >
                                <Trash2 className="size-3.5" />
                              </Button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
              </div>
            </div>
          )}

          {section === 'document_editor' && (
            <DocumentEditorPanel
              job={activeJob}
              allJobs={jobs}
              onRefreshJob={() => loadAll()}
              onOpenPrintDialog={openPrintSettingsModal}
            />
          )}

          {section === 'passport_studio' && (
            <PassportStudioPanel
              job={activeJob}
              defaultSettings={defaultSettings}
              onRefreshJob={() => loadAll()}
              onOpenPrintDialog={openPrintSettingsModal}
            />
          )}

          {section === 'batch_builder' && (
            <BatchPhotoSheetPanel
              canEdit={canEditAdmin}
              devices={devices}
              defaultPrinterName={defaultSettings.printer_name}
              onRefreshParent={() => loadAll()}
            />
          )}

          {section === 'queue' && (
            <div className="rounded-xl border border-border bg-card p-4 space-y-3 text-xs">
              <h3 className="text-sm font-bold">Active Print Queue (Local Windows Spooler)</h3>
              {queueItems.length === 0 ? (
                <div className="py-8 text-center text-muted-foreground">
                  Print queue is currently empty.
                </div>
              ) : (
                <div className="space-y-2">
                  {queueItems.map((q) => (
                    <div
                      key={q.id}
                      className="rounded-lg border border-border/80 bg-background/50 p-3 flex flex-wrap items-center justify-between gap-2"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <Badge variant="outline" className="font-mono">
                            {q.job?.job_code ?? q.print_job_id.slice(0, 8)}
                          </Badge>
                          <span className="font-semibold">
                            {q.job?.customer_name || 'Customer'}
                          </span>
                          <Badge variant="outline">{q.status}</Badge>
                        </div>
                        <div className="text-[11px] text-muted-foreground mt-0.5">
                          Printer: {q.target_printer_name} • Copies: {q.copies} • Attempts: {q.attempts}
                          {q.last_error && ` • Error: ${q.last_error}`}
                        </div>
                      </div>
                      {canEditAdmin && (
                        <div className="flex gap-1.5">
                          {q.status === 'queued' && (
                            <Button size="sm" variant="outline" onClick={() => handleQueueAction(q.id, 'pause')} className="h-7 gap-1 text-[11px]">
                              <Pause className="size-3" /> Pause
                            </Button>
                          )}
                          {q.status === 'paused' && (
                            <Button size="sm" variant="outline" onClick={() => handleQueueAction(q.id, 'resume')} className="h-7 gap-1 text-[11px]">
                              <Play className="size-3" /> Resume
                            </Button>
                          )}
                          {q.status === 'failed' && (
                            <Button size="sm" variant="outline" onClick={() => handleQueueAction(q.id, 'retry')} className="h-7 gap-1 text-[11px]">
                              <RefreshCw className="size-3" /> Retry
                            </Button>
                          )}
                          {['queued', 'paused', 'dispatched'].includes(q.status) && (
                            <Button size="sm" variant="ghost" onClick={() => handleQueueAction(q.id, 'cancel')} className="h-7 gap-1 text-[11px] text-destructive">
                              <XCircle className="size-3" /> Cancel
                            </Button>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {section === 'history' && (
            <div className="rounded-xl border border-border bg-card p-4 space-y-3 text-xs">
              <h3 className="text-sm font-bold">Verified Print History</h3>
              {historyItems.length === 0 ? (
                <div className="py-8 text-center text-muted-foreground">
                  No completed or failed spooler history yet.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left">
                    <thead className="border-b border-border text-muted-foreground">
                      <tr>
                        <th className="py-2 pr-3">Order ID</th>
                        <th className="py-2 pr-3">Customer</th>
                        <th className="py-2 pr-3">File</th>
                        <th className="py-2 pr-3">Printer Used</th>
                        <th className="py-2 pr-3">Paper / Specs</th>
                        <th className="py-2 pr-3">Ordered / Printed</th>
                        <th className="py-2 pr-3">Payment</th>
                        <th className="py-2 pr-3">Result</th>
                        <th className="py-2 pr-3">Print Date</th>
                        <th className="py-2 text-right">Reprint</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/50">
                      {historyItems.map((h) => {
                        const linkedJob = jobs.find((j) => j.id === h.print_job_id);
                        return (
                          <tr key={h.id}>
                            <td className="py-2 pr-3 font-mono font-semibold">
                              {h.order_code || linkedJob?.job_code || '—'}
                            </td>
                            <td className="py-2 pr-3 font-medium">
                              {h.customer_name} {h.customer_phone && `(${h.customer_phone})`}
                            </td>
                            <td className="py-2 pr-3">{h.file_name}</td>
                            <td className="py-2 pr-3">{h.printer_name}</td>
                            <td className="py-2 pr-3">
                              {h.paper_size} ({h.paper_type || 'plain'}) • {h.color_mode}
                            </td>
                            <td className="py-2 pr-3">
                              {h.copies_ordered ?? h.copies} ord / {h.copies} prt ({h.pages_printed}p)
                            </td>
                            <td className="py-2 pr-3 capitalize">
                              {(h.payment_status || linkedJob?.payment_status || 'unpaid').replace(/_/g, ' ')}
                            </td>
                            <td className="py-2 pr-3">
                              <Badge
                                variant="outline"
                                className={
                                  h.outcome === 'printed'
                                    ? 'border-emerald-500/40 text-emerald-400'
                                    : 'border-rose-500/40 text-rose-400'
                                }
                              >
                                {h.outcome}
                              </Badge>
                              {h.failure_reason && (
                                <span className="text-rose-400 ml-1">{h.failure_reason}</span>
                              )}
                            </td>
                            <td className="py-2 pr-3">{new Date(h.printed_at).toLocaleString()}</td>
                            <td className="py-2 text-right">
                              {linkedJob && (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  onClick={() => openPrintSettingsModal(linkedJob)}
                                  className="h-7 gap-1 text-[11px]"
                                >
                                  <RefreshCw className="size-3" /> Reprint
                                </Button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {section === 'settings' && (
            <PrintSettingsDevicesPanel
              canEdit={canEditAdmin}
              defaultSettings={defaultSettings}
              devices={devices}
              latestAgentVersion={latestAgentVersion}
              onRefresh={() => loadAll()}
              onOpenAiConfig={() => setSection('ai_config')}
            />
          )}

          {section === 'ai_config' && <AiAgentsConfigPanel canEdit={canEditAdmin} />}
        </div>
      </div>

      {/* Order Inspector: Original Front/Back, Arranged Preview, Layout Editor & Price Override */}
      <Dialog open={Boolean(inspectJob)} onOpenChange={(o) => !o && setInspectJob(null)}>
        <DialogContent className="max-w-3xl max-h-[92vh] overflow-y-auto text-xs">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <LayoutGrid className="size-4 text-sky-400" />
              Order Details, Front &amp; Back Arrangement &amp; Price ({inspectJob?.job_code})
            </DialogTitle>
            <DialogDescription>
              Inspect original uploaded files, switch or customize Front &amp; Back layout, adjust price/copies, and approve printing.
            </DialogDescription>
          </DialogHeader>

          {inspectJob && (() => {
            const frontOrig =
              inspectJob.files?.find((f) => f.file_role === 'original' && f.side === 'front') ??
              inspectJob.files?.find((f) => f.file_role === 'original');
            const backOrig = inspectJob.files?.find(
              (f) => f.file_role === 'original' && f.side === 'back',
            );
            const arrangedPreview = inspectJob.files?.find(
              (f) => f.file_role === 'working' && f.side === 'combined',
            );
            const printReadyPdf = inspectJob.files?.find(
              (f) => f.file_role === 'final_print_ready',
            );

            return (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 rounded-xl border border-border bg-muted/20 p-3">
                  <div>
                    <div className="text-[10px] text-muted-foreground">Customer</div>
                    <div className="font-semibold">{inspectJob.customer_name || 'Walk-in'}</div>
                    <div className="text-[10px] text-muted-foreground">{inspectJob.customer_phone}</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-muted-foreground">Service</div>
                    <div className="font-semibold">{inspectJob.service_name || inspectJob.job_type}</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-muted-foreground">Workflow &amp; Payment</div>
                    <div className="font-semibold capitalize">
                      {(inspectJob.workflow_stage || inspectJob.status).replace(/_/g, ' ')} • {(inspectJob.payment_status || 'unpaid').replace(/_/g, ' ')}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-muted-foreground">Charge (INR)</div>
                    <div className="font-bold text-emerald-400">
                      ₹{Number(inspectJob.estimated_amount_inr ?? 0).toFixed(2)}
                    </div>
                  </div>
                </div>

                {/* Original Front & Back + Arranged Print Output */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="rounded-lg border border-border bg-card p-2.5 text-center space-y-1.5">
                    <div className="font-semibold text-[11px]">
                      {backOrig ? 'Front Side Original' : 'Original Uploaded File'}
                    </div>
                    {frontOrig?.signed_url && frontOrig.mime_type.startsWith('image/') ? (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img
                        src={frontOrig.signed_url}
                        alt="Front Side Original"
                        className="h-36 mx-auto rounded object-contain bg-white"
                      />
                    ) : (
                      <div className="h-36 flex items-center justify-center text-muted-foreground">
                        {frontOrig?.file_name || 'PDF File'}
                      </div>
                    )}
                    {frontOrig?.signed_url && (
                      <a
                        href={frontOrig.signed_url}
                        target="_blank"
                        rel="noreferrer"
                        className="text-[11px] text-primary underline block"
                      >
                        Open Original
                      </a>
                    )}
                  </div>

                  {backOrig && (
                    <div className="rounded-lg border border-border bg-card p-2.5 text-center space-y-1.5">
                      <div className="font-semibold text-[11px]">Back Side Original</div>
                      {backOrig.signed_url && backOrig.mime_type.startsWith('image/') ? (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img
                          src={backOrig.signed_url}
                          alt="Back Side Original"
                          className="h-36 mx-auto rounded object-contain bg-white"
                        />
                      ) : (
                        <div className="h-36 flex items-center justify-center text-muted-foreground">
                          {backOrig.file_name}
                        </div>
                      )}
                      {backOrig.signed_url && (
                        <a
                          href={backOrig.signed_url}
                          target="_blank"
                          rel="noreferrer"
                          className="text-[11px] text-primary underline block"
                        >
                          Open Back Original
                        </a>
                      )}
                    </div>
                  )}

                  <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-2.5 text-center space-y-1.5">
                    <div className="font-semibold text-[11px] text-emerald-400">
                      Arranged Print Preview
                    </div>
                    {arrangedPreview?.signed_url ? (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img
                        src={arrangedPreview.signed_url}
                        alt="Arranged A4 Preview"
                        className="h-36 mx-auto rounded object-contain bg-white border"
                      />
                    ) : (
                      <div className="h-36 flex items-center justify-center text-muted-foreground">
                        {printReadyPdf ? 'Print-Ready PDF Generated' : 'Standard Single Page'}
                      </div>
                    )}
                    {printReadyPdf?.signed_url && (
                      <a
                        href={printReadyPdf.signed_url}
                        target="_blank"
                        rel="noreferrer"
                        className="text-[11px] text-emerald-400 underline block"
                      >
                        Download Arranged PDF
                      </a>
                    )}
                  </div>
                </div>

                {/* Layout Switcher & Positioning Controls (when Front & Back exist) */}
                {frontOrig && backOrig && (
                  <div className="rounded-xl border border-sky-500/30 bg-sky-500/5 p-3 space-y-2.5">
                    <div className="font-bold text-sky-400">
                      Switch Document Layout or Resize / Reposition
                    </div>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                      <div className="sm:col-span-2">
                        <Label className="text-[10px]">Layout Preset</Label>
                        <select
                          value={editLayoutPreset.id}
                          onChange={(e) => {
                            const found = layoutPresets.find((l) => l.id === e.target.value);
                            if (found) setEditLayoutPreset({ ...found });
                          }}
                          className="mt-1 h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                        >
                          {layoutPresets.map((l) => (
                            <option key={l.id} value={l.id}>
                              {l.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <Label className="text-[10px]">Arrangement</Label>
                        <select
                          value={editLayoutPreset.arrangement}
                          onChange={(e) =>
                            setEditLayoutPreset((p) => ({
                              ...p,
                              arrangement: e.target.value as 'vertical' | 'horizontal',
                              orientation: e.target.value === 'horizontal' ? 'landscape' : 'portrait',
                            }))
                          }
                          className="mt-1 h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                        >
                          <option value="vertical">Vertical (Top + Below)</option>
                          <option value="horizontal">Horizontal (Left + Right)</option>
                        </select>
                      </div>
                      <div>
                        <Label className="text-[10px]">Scale (%)</Label>
                        <Input
                          type="number"
                          min={40}
                          max={160}
                          value={editLayoutPreset.scalePercent}
                          onChange={(e) =>
                            setEditLayoutPreset((p) => ({
                              ...p,
                              scalePercent: Number(e.target.value),
                            }))
                          }
                          className="mt-1 h-8 text-xs"
                        />
                      </div>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => void handleSaveOrderEdits(true)}
                      disabled={savingOrderEdit}
                      className="h-7 gap-1 text-[11px]"
                    >
                      {savingOrderEdit ? (
                        <Loader2 className="size-3 animate-spin" />
                      ) : (
                        <RefreshCw className="size-3" />
                      )}
                      Re-Render Arranged PDF Preview
                    </Button>
                  </div>
                )}

                {/* Edit Copies & Authorized Price Override */}
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 rounded-xl border border-border p-3">
                  <div>
                    <Label className="text-[10px]">Copies</Label>
                    <Input
                      type="number"
                      min={1}
                      max={500}
                      value={editCopiesCount}
                      onChange={(e) => setEditCopiesCount(Number(e.target.value))}
                      className="mt-1 h-8 text-xs"
                    />
                  </div>
                  <div>
                    <Label className="text-[10px]">Authorized Total Charge (₹)</Label>
                    <Input
                      type="number"
                      min={0}
                      step="0.5"
                      disabled={!canEditAdmin}
                      value={editPriceInr}
                      onChange={(e) => setEditPriceInr(e.target.value)}
                      className="mt-1 h-8 text-xs"
                    />
                  </div>
                  <div className="flex items-end">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => void handleSaveOrderEdits(false)}
                      disabled={savingOrderEdit}
                      className="h-8 gap-1 text-xs w-full"
                    >
                      <Save className="size-3.5" /> Save Copies &amp; Price
                    </Button>
                  </div>
                </div>
              </div>
            );
          })()}

          <DialogFooter className="flex flex-wrap gap-1.5 sm:justify-between">
            <div className="flex flex-wrap gap-1.5">
              {canEditAdmin && inspectJob && inspectJob.payment_status !== 'paid' && (
                <Button
                  type="button"
                  size="sm"
                  onClick={async () => {
                    await handlePaymentDecision(inspectJob, 'approve_paid_and_queue');
                    setInspectJob(null);
                  }}
                  className="h-8 gap-1 text-xs bg-emerald-600 hover:bg-emerald-700 text-white"
                >
                  <CreditCard className="size-3.5" /> Verify &amp; Queue Print
                </Button>
              )}
              {canEditAdmin && inspectJob && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={async () => {
                    await handlePaymentDecision(inspectJob, 'reject');
                    setInspectJob(null);
                  }}
                  className="h-8 text-xs text-rose-400"
                >
                  Reject Order
                </Button>
              )}
            </div>
            {inspectJob && (
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  const j = inspectJob;
                  setInspectJob(null);
                  openPrintSettingsModal(j);
                }}
                className="h-8 gap-1 text-xs"
              >
                <Printer className="size-3.5" /> Open Print Dialog
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Professional Print Settings & Admin Confirmation Dialog */}
      <Dialog open={Boolean(printModalJob)} onOpenChange={(o) => !o && setPrintModalJob(null)}>
        <DialogContent className="max-w-2xl max-h-[92vh] overflow-y-auto text-xs">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Printer className="size-4 text-primary" />
              Print Settings &amp; Final Admin Approval ({printModalJob?.job_code})
            </DialogTitle>
            <DialogDescription>
              Inspect exact paper, color, tray, scaling, and printer options. Physical printing only begins after explicit Admin approval.
            </DialogDescription>
          </DialogHeader>

          {printModalJob && (
            <div className="space-y-4 py-1">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <div>
                  <Label className="text-[11px]">Shop Computer (Print Agent)</Label>
                  <select
                    value={modalSettings.printer_device_id ?? ''}
                    onChange={(e) =>
                      setModalSettings((s) => ({
                        ...s,
                        printer_device_id: e.target.value || null,
                      }))
                    }
                    className="mt-1 h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                  >
                    <option value="">Any Online Agent</option>
                    {devices.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.device_name} ({d.status})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <Label className="text-[11px]">Target Printer Device *</Label>
                  <Input
                    list="discovered-printers-list"
                    value={modalSettings.printer_name}
                    onChange={(e) =>
                      setModalSettings((s) => ({ ...s, printer_name: e.target.value }))
                    }
                    placeholder="Select or type Windows Printer Name"
                    className="mt-1 h-8 text-xs"
                  />
                  <datalist id="discovered-printers-list">
                    {availablePrintersForModal.map((p) => (
                      <option key={p.name} value={p.name}>
                        {p.name} ({p.status})
                      </option>
                    ))}
                  </datalist>
                </div>

                <div>
                  <Label className="text-[11px]">Copies</Label>
                  <Input
                    type="number"
                    min={1}
                    max={500}
                    value={modalSettings.copies}
                    onChange={(e) =>
                      setModalSettings((s) => ({ ...s, copies: Number(e.target.value) }))
                    }
                    className="mt-1 h-8 text-xs"
                  />
                </div>

                <div>
                  <Label className="text-[11px]">Paper Size</Label>
                  <select
                    value={modalSettings.paper_size}
                    onChange={(e) =>
                      setModalSettings((s) => ({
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
                    <option value="custom">Custom</option>
                  </select>
                </div>

                <div>
                  <Label className="text-[11px]">Paper Type</Label>
                  <select
                    value={modalSettings.paper_type}
                    onChange={(e) =>
                      setModalSettings((s) => ({
                        ...s,
                        paper_type: e.target.value as PrintSettingsRecord['paper_type'],
                      }))
                    }
                    className="mt-1 h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                  >
                    <option value="plain">Plain</option>
                    <option value="glossy">Glossy</option>
                    <option value="matte">Matte</option>
                    <option value="photo">Photo</option>
                    <option value="cardstock">Cardstock</option>
                  </select>
                </div>

                <div>
                  <Label className="text-[11px]">Orientation</Label>
                  <select
                    value={modalSettings.orientation}
                    onChange={(e) =>
                      setModalSettings((s) => ({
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

                <div>
                  <Label className="text-[11px]">Color Mode</Label>
                  <select
                    value={modalSettings.color_mode}
                    onChange={(e) =>
                      setModalSettings((s) => ({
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
                  <Label className="text-[11px]">Page Range</Label>
                  <Input
                    value={modalSettings.page_range}
                    onChange={(e) =>
                      setModalSettings((s) => ({ ...s, page_range: e.target.value }))
                    }
                    placeholder="all or 1-3,5"
                    className="mt-1 h-8 text-xs"
                  />
                </div>

                <div>
                  <Label className="text-[11px]">Single / Double-sided</Label>
                  <select
                    value={modalSettings.duplex_mode}
                    onChange={(e) =>
                      setModalSettings((s) => ({
                        ...s,
                        duplex_mode: e.target.value as 'single' | 'long_edge' | 'short_edge',
                      }))
                    }
                    className="mt-1 h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                  >
                    <option value="single">Single-sided</option>
                    <option value="long_edge">Double-sided (Long)</option>
                    <option value="short_edge">Double-sided (Short)</option>
                  </select>
                </div>

                <div>
                  <Label className="text-[11px]">Print Quality</Label>
                  <select
                    value={modalSettings.print_quality}
                    onChange={(e) =>
                      setModalSettings((s) => ({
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
                  <Label className="text-[11px]">Paper Tray</Label>
                  <Input
                    value={modalSettings.paper_tray}
                    onChange={(e) =>
                      setModalSettings((s) => ({ ...s, paper_tray: e.target.value }))
                    }
                    placeholder="auto / tray1"
                    className="mt-1 h-8 text-xs"
                  />
                </div>

                <div>
                  <Label className="text-[11px]">Scaling &amp; Fit</Label>
                  <select
                    value={modalSettings.scale_mode}
                    onChange={(e) =>
                      setModalSettings((s) => ({
                        ...s,
                        scale_mode: e.target.value as 'fit' | 'actual' | 'custom',
                      }))
                    }
                    className="mt-1 h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                  >
                    <option value="fit">Fit to Page</option>
                    <option value="actual">Actual Size (100%)</option>
                    <option value="custom">Custom %</option>
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/70 bg-muted/20 px-3 py-2">
                <span>Collate Copies</span>
                <Switch
                  checked={modalSettings.collate_copies}
                  onCheckedChange={(v) =>
                    setModalSettings((s) => ({ ...s, collate_copies: v }))
                  }
                />
              </div>

              {/* Mandatory Explicit Admin Print Confirmation */}
              <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 space-y-2">
                <div className="font-bold text-emerald-400 flex items-center gap-1.5">
                  <ShieldCheck className="size-4" />
                  Admin Confirmation Required Before Physical Printing
                </div>
                <div className="text-[11px] space-y-0.5">
                  <div>
                    <strong>Customer:</strong> {printModalJob.customer_name} ({printModalJob.customer_phone || 'Walk-in'})
                  </div>
                  <div>
                    <strong>File:</strong>{' '}
                    {(
                      printModalJob.files?.find((f) => f.file_role === 'final_print_ready') ??
                      printModalJob.files?.[0]
                    )?.file_name ?? '-'}
                  </div>
                  <div>
                    <strong>Printer:</strong> {modalSettings.printer_name || '(Select a printer)'} •{' '}
                    <strong>Copies:</strong> {modalSettings.copies} •{' '}
                    <strong>Size/Color:</strong> {modalSettings.paper_size} / {modalSettings.color_mode}
                  </div>
                </div>
                <label className="flex items-center gap-2 pt-1 cursor-pointer font-medium">
                  <input
                    type="checkbox"
                    checked={adminConfirmed}
                    onChange={(e) => setAdminConfirmed(e.target.checked)}
                    className="size-4 accent-emerald-500"
                  />
                  I confirm customer identity, file quality, printer &amp; copies are verified for printing.
                </label>
              </div>
            </div>
          )}

          <DialogFooter className="flex flex-wrap gap-1.5 sm:justify-between">
            <div className="flex flex-wrap gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleSaveModalSettingsOnly}
                disabled={submittingPrint}
                className="gap-1 text-xs"
              >
                <Save className="size-3" /> Save Changes
              </Button>
              {printModalJob && (
                <a
                  href={
                    (
                      printModalJob.files?.find((f) => f.file_role === 'final_print_ready') ??
                      printModalJob.files?.[0]
                    )?.signed_url ?? '#'
                  }
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex h-8 items-center gap-1 rounded-md border border-input px-2.5 text-xs hover:bg-muted"
                >
                  <Download className="size-3" /> Download PDF
                </a>
              )}
              {printModalJob && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={async () => {
                    await handleJobAction(printModalJob.id, 'cancel');
                    setPrintModalJob(null);
                  }}
                  className="text-xs text-rose-400"
                >
                  Cancel Job
                </Button>
              )}
            </div>

            <div className="flex flex-wrap gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={submittingPrint || !adminConfirmed}
                onClick={() => handleApproveAndSend('queue_only')}
                className="text-xs"
              >
                Add to Print Queue
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={submittingPrint || !adminConfirmed || !modalSettings.printer_name}
                onClick={() => handleApproveAndSend('print_now')}
                className="gap-1 text-xs bg-emerald-600 hover:bg-emerald-700 text-white"
              >
                {submittingPrint ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <Printer className="size-3.5" />
                )}
                Print Now
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
