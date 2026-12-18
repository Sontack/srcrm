'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import {
  AlertCircle,
  Archive,
  ArchiveRestore,
  ArrowLeft,
  Calendar,
  CheckCheck,
  ChevronDown,
  Copy,
  Download,
  Eye,
  Filter,
  Loader2,
  MessageCircle,
  Pencil,
  PlayCircle,
  RotateCcw,
  Search,
  Send,
  Trash2,
  Users,
} from 'lucide-react';

import { createClient } from '@/lib/supabase/client';
import { fetchAllPages } from '@/lib/supabase/paged-query';
import { Broadcast, BroadcastRecipient, RecipientStatus } from '@/types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  getBroadcastStatus,
  getRecipientStatus,
  resolveEffectiveBroadcastStatus,
} from '@/lib/broadcast-status';
import { isBroadcastDeliveryInFlight } from '@/lib/whatsapp/broadcast-delivery-lease';
import { cn } from '@/lib/utils';

type ReportTab = 'all' | 'delivery' | 'read' | 'failed';

interface StatCardProps {
  label: string;
  value: number;
  total: number;
  icon: React.ReactNode;
  color: string;
}

function StatCard({ label, value, total, icon, color }: StatCardProps) {
  const pct = total > 0 ? Math.round((value / total) * 100) : 0;
  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <div className="flex items-center justify-between">
        <div
          className={`flex h-8 w-8 items-center justify-center rounded-lg ${color}`}
        >
          {icon}
        </div>
        <span className="text-xs font-medium tabular-nums text-muted-foreground">
          {pct}%
        </span>
      </div>
      <p className="mt-3 text-2xl font-bold tabular-nums text-foreground">
        {value.toLocaleString()}
      </p>
      <p className="text-xs text-muted-foreground">{label}</p>
    </div>
  );
}

interface FunnelStep {
  label: string;
  value: number;
  color: string;
}

function FunnelChart({ steps }: { steps: FunnelStep[] }) {
  const t = useTranslations('Broadcasts.detail');
  const max = Math.max(...steps.map((s) => s.value), 1);
  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <h3 className="mb-4 text-sm font-medium text-foreground">
        {t('funnel')}
      </h3>
      <div className="space-y-2">
        {steps.map((step) => {
          const pctOfMax = Math.max(5, Math.round((step.value / max) * 100));
          const pctOfSent =
            steps[0].value > 0
              ? Math.round((step.value / steps[0].value) * 100)
              : 0;
          return (
            <div key={step.label} className="flex items-center gap-3">
              <span className="w-20 shrink-0 text-xs text-muted-foreground">
                {step.label}
              </span>
              <div className="relative h-7 flex-1 rounded-full bg-muted">
                <div
                  className={`h-7 rounded-full ${step.color} transition-[width] duration-500`}
                  style={{ width: `${pctOfMax}%` }}
                />
                <span className="absolute inset-0 flex items-center px-3 text-xs font-medium text-foreground">
                  {step.value.toLocaleString()}
                  <span className="ml-2 text-muted-foreground/80">
                    ({pctOfSent}%)
                  </span>
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

const RECIPIENT_STATUSES: readonly RecipientStatus[] = [
  'pending',
  'sent',
  'delivered',
  'read',
  'replied',
  'failed',
];

function toCsv(rows: string[][]): string {
  const escape = (v: string) => `"${v.replace(/"/g, '""')}"`;
  return rows.map((r) => r.map(escape).join(',')).join('\n');
}

function downloadBlob(filename: string, content: string) {
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString();
}

export default function BroadcastDetailPage() {
  const params = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();
  const t = useTranslations('Broadcasts.detail');
  const tStatus = useTranslations('Broadcasts.status');
  const broadcastId = params.id as string;

  const tabParam = searchParams.get('tab');
  const initialTab: ReportTab =
    tabParam === 'delivery' ||
    tabParam === 'read' ||
    tabParam === 'failed'
      ? tabParam
      : 'all';

  const [broadcast, setBroadcast] = useState<Broadcast | null>(null);
  const [recipients, setRecipients] = useState<BroadcastRecipient[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [reportTab, setReportTab] = useState<ReportTab>(initialTab);
  const [statusFilter, setStatusFilter] = useState<RecipientStatus | 'all'>(
    'all',
  );
  const [recipientSearch, setRecipientSearch] = useState('');

  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [confirmSendOpen, setConfirmSendOpen] = useState(false);
  const [actionBusy, setActionBusy] = useState<
    'duplicate' | 'send' | 'archive' | 'delete' | null
  >(null);
  const [deliveryInFlight, setDeliveryInFlight] = useState(false);
  const [resumingScope, setResumingScope] = useState<
    'pending' | 'failed' | null
  >(null);

  useEffect(() => {
    setReportTab(initialTab);
  }, [initialTab]);

  const fetchData = useCallback(async () => {
    try {
      const supabase = createClient();

      const { data: bc, error: bcError } = await supabase
        .from('broadcasts')
        .select('*')
        .eq('id', broadcastId)
        .single();

      if (bcError) throw bcError;
      setBroadcast(bc as Broadcast);
      setDeliveryInFlight(
        await isBroadcastDeliveryInFlight(supabase, broadcastId),
      );

      const recs = await fetchAllPages<BroadcastRecipient>((from, to) =>
        supabase
          .from('broadcast_recipients')
          .select('*, contact:contacts(*)')
          .eq('broadcast_id', broadcastId)
          .order('created_at', { ascending: false })
          .order('id')
          .range(from, to),
      );
      setRecipients(recs);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('notFound'));
    } finally {
      setLoading(false);
    }
  }, [broadcastId, t]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const filteredRecipients = useMemo(() => {
    const query = recipientSearch.trim().toLowerCase();
    return recipients.filter((r) => {
      if (reportTab === 'delivery') {
        const isDelivered =
          Boolean(r.delivered_at) ||
          r.status === 'delivered' ||
          r.status === 'read' ||
          r.status === 'replied';
        if (!isDelivered) return false;
      } else if (reportTab === 'read') {
        const isRead =
          Boolean(r.read_at) || r.status === 'read' || r.status === 'replied';
        if (!isRead) return false;
      } else if (reportTab === 'failed') {
        if (r.status !== 'failed') return false;
      }

      if (statusFilter !== 'all' && r.status !== statusFilter) {
        return false;
      }

      if (query) {
        const nameMatch = (r.contact?.name ?? '')
          .toLowerCase()
          .includes(query);
        const phoneMatch = (r.contact?.phone ?? '')
          .toLowerCase()
          .includes(query);
        if (!nameMatch && !phoneMatch) return false;
      }

      return true;
    });
  }, [recipients, reportTab, statusFilter, recipientSearch]);

  function handleExport() {
    if (!broadcast) return;
    const header = [
      t('table.contact'),
      t('table.phone'),
      t('table.status'),
      t('table.sent'),
      t('table.delivered'),
      t('table.read'),
      t('table.error'),
    ];
    const exportSource =
      filteredRecipients.length > 0 ? filteredRecipients : recipients;
    const rows = exportSource.map((r) => [
      r.contact?.name ?? '',
      r.contact?.phone ?? '',
      r.status,
      r.sent_at ?? '',
      r.delivered_at ?? '',
      r.read_at ?? '',
      r.error_message ?? '',
    ]);
    const csv = toCsv([header, ...rows]);
    const safeName = broadcast.name.replace(/[^a-z0-9-_]+/gi, '-').toLowerCase();
    downloadBlob(`broadcast-${safeName}-${broadcastId.slice(0, 8)}.csv`, csv);
  }

  async function handleResume(scope: 'pending' | 'failed') {
    setResumingScope(scope);
    try {
      const res = await fetch(`/api/whatsapp/broadcast/${broadcastId}/resume`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scope }),
      });
      const payload = await res.json().catch(() => ({}));

      if (!res.ok) {
        toast.error(
          t('toastResumeFailed', {
            error: payload?.error || `HTTP ${res.status}`,
          }),
        );
        return;
      }

      toast.success(
        payload.remaining > 0
          ? t('toastResumeStartedCapped', {
              count: payload.resuming,
              remaining: payload.remaining,
            })
          : t('toastResumeStarted', { count: payload.resuming }),
      );
      await fetchData();
    } catch (err) {
      toast.error(
        t('toastResumeFailed', {
          error: err instanceof Error ? err.message : t('unknownError'),
        }),
      );
    } finally {
      setResumingScope(null);
    }
  }

  async function handleDuplicate() {
    setActionBusy('duplicate');
    try {
      const res = await fetch(
        `/api/whatsapp/broadcast/${broadcastId}/duplicate`,
        { method: 'POST' },
      );
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(payload.error || 'Failed to duplicate broadcast');
        return;
      }
      toast.success('Duplicated broadcast as a Draft.');
      if (payload.broadcast?.id) {
        router.push(`/broadcasts/${payload.broadcast.id}/edit`);
      }
    } catch {
      toast.error('Network error while duplicating broadcast');
    } finally {
      setActionBusy(null);
    }
  }

  async function handleSendNow() {
    setActionBusy('send');
    try {
      const res = await fetch(`/api/whatsapp/broadcast/${broadcastId}/send`, {
        method: 'POST',
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(payload.error || 'Failed to launch broadcast');
        return;
      }
      toast.success(
        `Broadcast launched to ${payload.total_recipients ?? 0} recipients.`,
      );
      setConfirmSendOpen(false);
      await fetchData();
    } catch {
      toast.error('Network error launching broadcast');
    } finally {
      setActionBusy(null);
    }
  }

  async function handleArchiveToggle() {
    if (!broadcast) return;
    setActionBusy('archive');
    const nextArchived = !broadcast.is_archived;
    try {
      const res = await fetch(`/api/whatsapp/broadcast/${broadcastId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ is_archived: nextArchived }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(payload.error || 'Failed to update archive state');
        return;
      }
      toast.success(
        nextArchived ? 'Broadcast archived.' : 'Broadcast restored.',
      );
      await fetchData();
    } catch {
      toast.error('Network error updating archive status');
    } finally {
      setActionBusy(null);
    }
  }

  async function handleDelete() {
    setActionBusy('delete');
    try {
      const res = await fetch(`/api/whatsapp/broadcast/${broadcastId}`, {
        method: 'DELETE',
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(
          payload.error ||
            t('toastFailedDelete', { error: `HTTP ${res.status}` }),
        );
        return;
      }
      toast.success(t('toastDeleted'));
      router.push('/broadcasts');
    } catch (err) {
      toast.error(
        t('toastFailedDelete', {
          error: err instanceof Error ? err.message : t('unknownError'),
        }),
      );
    } finally {
      setActionBusy(null);
    }
  }

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-primary" />
      </div>
    );
  }

  if (error || !broadcast) {
    return (
      <div className="flex h-64 flex-col items-center justify-center gap-2">
        <p className="text-sm text-red-400">{error ?? t('notFound')}</p>
        <Button variant="outline" onClick={() => router.push('/broadcasts')}>
          {t('backToBroadcasts')}
        </Button>
      </div>
    );
  }

  const effectiveStatus = resolveEffectiveBroadcastStatus(broadcast);
  const status = getBroadcastStatus(effectiveStatus);
  const pendingCount = recipients.filter((r) => r.status === 'pending').length;
  const retryableCount = recipients.filter((r) => r.status === 'failed').length;
  const isStalled = broadcast.status === 'sending' && pendingCount > 0;
  const canLaunch =
    (broadcast.status === 'draft' || broadcast.status === 'scheduled') &&
    !broadcast.is_archived;
  const blockUnsafeMutation =
    broadcast.status === 'sending' || deliveryInFlight;

  const funnelSteps: FunnelStep[] = [
    {
      label: t('stats.sent'),
      value: broadcast.sent_count,
      color: 'bg-primary',
    },
    {
      label: t('stats.delivered'),
      value: broadcast.delivered_count,
      color: 'bg-teal-500',
    },
    {
      label: t('stats.read'),
      value: broadcast.read_count,
      color: 'bg-blue-500',
    },
    {
      label: t('stats.replied'),
      value: broadcast.replied_count,
      color: 'bg-indigo-500',
    },
  ];

  const deliveryRate =
    broadcast.total_recipients > 0
      ? Math.round((broadcast.delivered_count / broadcast.total_recipients) * 100)
      : 0;
  const readRate =
    broadcast.total_recipients > 0
      ? Math.round((broadcast.read_count / broadcast.total_recipients) * 100)
      : 0;

  return (
    <div className="space-y-6">
      {/* Header + Management Actions */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-4">
          <Button
            variant="outline"
            size="icon"
            onClick={() => router.push('/broadcasts')}
            className="mt-0.5 border-border"
          >
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl font-bold text-foreground">
                {broadcast.name}
              </h1>
              <span
                className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${status.classes}`}
              >
                {effectiveStatus === 'partially_failed'
                  ? 'Partially Failed'
                  : effectiveStatus === 'sending'
                    ? 'Processing'
                    : tStatus(status.label)}
              </span>
              {broadcast.is_archived && (
                <span className="inline-flex items-center rounded-full border border-border bg-muted px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
                  Archived
                </span>
              )}
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
              <span>
                {t('template', { name: broadcast.template_name })} (
                {broadcast.template_language})
              </span>
              <span>Created: {formatDateTime(broadcast.created_at)}</span>
              {broadcast.sent_at && (
                <span>Sent: {formatDateTime(broadcast.sent_at)}</span>
              )}
              {broadcast.scheduled_at && broadcast.status === 'scheduled' && (
                <span className="inline-flex items-center gap-1 text-blue-400">
                  <Calendar className="h-3.5 w-3.5" />
                  Scheduled: {formatDateTime(broadcast.scheduled_at)}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Action Toolbar */}
        <div className="flex flex-wrap items-center gap-2">
          <Link href={`/broadcasts/${broadcastId}/edit`}>
            <Button type="button" variant="outline" size="sm" className="gap-1.5">
              <Pencil className="h-3.5 w-3.5" />
              <span>
                {broadcast.status === 'draft' ||
                broadcast.status === 'scheduled'
                  ? 'Edit'
                  : 'Modify / Save Copy'}
              </span>
            </Button>
          </Link>

          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={actionBusy !== null}
            onClick={handleDuplicate}
            className="gap-1.5"
          >
            <Copy className="h-3.5 w-3.5" />
            <span>
              {actionBusy === 'duplicate' ? 'Duplicating...' : 'Duplicate'}
            </span>
          </Button>

          {canLaunch && (
            <Button
              type="button"
              size="sm"
              disabled={actionBusy !== null}
              onClick={() => setConfirmSendOpen(true)}
              className="gap-1.5 bg-primary font-semibold text-primary-foreground hover:bg-primary/90"
            >
              <Send className="h-3.5 w-3.5" />
              <span>Send Now</span>
            </Button>
          )}

          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={blockUnsafeMutation || actionBusy !== null}
            onClick={handleArchiveToggle}
            className="gap-1.5"
          >
            {broadcast.is_archived ? (
              <>
                <ArchiveRestore className="h-3.5 w-3.5" />
                <span>Restore</span>
              </>
            ) : (
              <>
                <Archive className="h-3.5 w-3.5" />
                <span>Archive</span>
              </>
            )}
          </Button>

          <Button
            variant="outline"
            size="sm"
            disabled={blockUnsafeMutation || actionBusy !== null}
            onClick={() => setConfirmDeleteOpen(true)}
            title={
              blockUnsafeMutation ? t('cannotDeleteSending') : t('deleteHover')
            }
            className="gap-1.5 border-red-500/30 bg-transparent text-red-400 hover:bg-red-500/10 disabled:opacity-40"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>{t('delete')}</span>
          </Button>
        </div>
      </div>

      {/* Campaign Summary Card */}
      <div className="grid grid-cols-2 gap-3 rounded-xl border border-border bg-card/60 p-4 text-xs sm:grid-cols-5">
        <div>
          <p className="text-muted-foreground">Template</p>
          <p className="mt-1 font-semibold text-foreground">
            {broadcast.template_name}
          </p>
        </div>
        <div>
          <p className="text-muted-foreground">Language</p>
          <p className="mt-1 font-mono font-medium text-foreground">
            {broadcast.template_language}
          </p>
        </div>
        <div>
          <p className="text-muted-foreground">Total Recipients</p>
          <p className="mt-1 font-semibold tabular-nums text-foreground">
            {broadcast.total_recipients.toLocaleString()}
          </p>
        </div>
        <div>
          <p className="text-muted-foreground">Delivery Rate</p>
          <p className="mt-1 font-semibold tabular-nums text-emerald-500">
            {deliveryRate}%
          </p>
        </div>
        <div>
          <p className="text-muted-foreground">Read Rate</p>
          <p className="mt-1 font-semibold tabular-nums text-sky-500">
            {readRate}%
          </p>
        </div>
      </div>

      {/* Resume / Retry Banner */}
      {!deliveryInFlight && (pendingCount > 0 || retryableCount > 0) && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4">
          <div className="text-sm">
            <p className="font-medium text-foreground">
              {isStalled ? t('resumeStalledTitle') : t('resumeTitle')}
            </p>
            <p className="mt-0.5 text-muted-foreground">
              {isStalled
                ? t('resumeStalledHint', { count: pendingCount })
                : t('resumeHint', { count: retryableCount })}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {pendingCount > 0 && (
              <Button
                size="sm"
                onClick={() => handleResume('pending')}
                disabled={resumingScope !== null}
              >
                {resumingScope === 'pending' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <PlayCircle className="h-3.5 w-3.5" />
                )}
                {t('resumePending', { count: pendingCount })}
              </Button>
            )}
            {retryableCount > 0 && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => handleResume('failed')}
                disabled={resumingScope !== null}
                className="border-border text-muted-foreground hover:bg-muted"
              >
                {resumingScope === 'failed' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RotateCcw className="h-3.5 w-3.5" />
                )}
                {t('retryFailed', { count: retryableCount })}
              </Button>
            )}
          </div>
        </div>
      )}

      {/* 6 KPI Stat Cards */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <StatCard
          label={t('stats.totalRecipients')}
          value={broadcast.total_recipients}
          total={broadcast.total_recipients}
          icon={<Users className="h-4 w-4" />}
          color="bg-muted text-muted-foreground"
        />
        <StatCard
          label={t('stats.sent')}
          value={broadcast.sent_count}
          total={broadcast.total_recipients}
          icon={<Send className="h-4 w-4" />}
          color="bg-primary/10 text-primary"
        />
        <StatCard
          label={t('stats.delivered')}
          value={broadcast.delivered_count}
          total={broadcast.total_recipients}
          icon={<CheckCheck className="h-4 w-4" />}
          color="bg-teal-500/10 text-teal-400"
        />
        <StatCard
          label={t('stats.read')}
          value={broadcast.read_count}
          total={broadcast.total_recipients}
          icon={<Eye className="h-4 w-4" />}
          color="bg-blue-500/10 text-blue-400"
        />
        <StatCard
          label={t('stats.replied')}
          value={broadcast.replied_count}
          total={broadcast.total_recipients}
          icon={<MessageCircle className="h-4 w-4" />}
          color="bg-indigo-500/10 text-indigo-400"
        />
        <StatCard
          label={t('stats.failed')}
          value={broadcast.failed_count}
          total={broadcast.total_recipients}
          icon={<AlertCircle className="h-4 w-4" />}
          color="bg-red-500/10 text-red-400"
        />
      </div>

      <FunnelChart steps={funnelSteps} />

      {/* Recipients & Delivery/Read Reports Table */}
      <div id="recipients" className="rounded-xl border border-border bg-card">
        <div className="space-y-3 border-b border-border px-4 py-3.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            {/* Report Mode Tabs */}
            <div className="inline-flex flex-wrap rounded-lg border border-border bg-muted/40 p-1">
              {(
                [
                  { id: 'all', label: `All Recipients (${recipients.length})` },
                  {
                    id: 'delivery',
                    label: `Delivery Report (${broadcast.delivered_count})`,
                  },
                  {
                    id: 'read',
                    label: `Read Report (${broadcast.read_count})`,
                  },
                  {
                    id: 'failed',
                    label: `Failed (${broadcast.failed_count})`,
                  },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setReportTab(tab.id);
                    setStatusFilter('all');
                  }}
                  className={cn(
                    'rounded-md px-3 py-1 text-xs font-medium transition-colors',
                    reportTab === tab.id
                      ? 'bg-background text-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-52">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={recipientSearch}
                  onChange={(e) => setRecipientSearch(e.target.value)}
                  placeholder="Search name or phone..."
                  className="h-8 pl-8 text-xs"
                />
              </div>

              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-8 gap-1.5 border-border text-xs text-muted-foreground hover:bg-muted"
                    />
                  }
                >
                  <Filter className="h-3.5 w-3.5" />
                  {statusFilter === 'all'
                    ? t('allStatuses')
                    : tStatus(getRecipientStatus(statusFilter).label)}
                  <ChevronDown className="h-3 w-3" />
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="end"
                  className="w-44 border-border bg-popover"
                >
                  <DropdownMenuItem
                    onClick={() => setStatusFilter('all')}
                    className={
                      statusFilter === 'all'
                        ? 'text-primary'
                        : 'text-popover-foreground'
                    }
                  >
                    {t('allStatuses')}
                  </DropdownMenuItem>
                  {RECIPIENT_STATUSES.map((s) => (
                    <DropdownMenuItem
                      key={s}
                      onClick={() => setStatusFilter(s)}
                      className={
                        statusFilter === s
                          ? 'text-primary'
                          : 'text-popover-foreground'
                      }
                    >
                      {tStatus(getRecipientStatus(s).label)}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>

              <Button
                variant="outline"
                size="sm"
                onClick={handleExport}
                disabled={recipients.length === 0}
                className="h-8 gap-1.5 border-border text-xs text-muted-foreground hover:bg-muted"
              >
                <Download className="h-3.5 w-3.5" />
                {t('exportCsv')}
              </Button>
            </div>
          </div>
        </div>

        {filteredRecipients.length === 0 ? (
          <div className="flex h-36 items-center justify-center">
            <p className="text-sm text-muted-foreground">
              {recipients.length === 0
                ? t('noRecipients')
                : t('noRecipientsFilter')}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="border-border hover:bg-transparent">
                  <TableHead className="text-muted-foreground">
                    {t('table.contact')}
                  </TableHead>
                  <TableHead className="text-muted-foreground">
                    {t('table.phone')}
                  </TableHead>
                  <TableHead className="text-muted-foreground">
                    {t('table.status')}
                  </TableHead>
                  <TableHead className="text-muted-foreground">
                    {t('table.sent')}
                  </TableHead>
                  <TableHead className="text-muted-foreground">
                    {t('table.delivered')}
                  </TableHead>
                  <TableHead className="text-muted-foreground">
                    {t('table.read')}
                  </TableHead>
                  <TableHead className="text-muted-foreground">
                    {t('table.error')}
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredRecipients.map((recipient) => {
                  const rStatus = getRecipientStatus(recipient.status);
                  return (
                    <TableRow key={recipient.id} className="border-border">
                      <TableCell className="font-medium text-foreground">
                        {recipient.contact?.name ?? t('unknownContact')}
                      </TableCell>
                      <TableCell className="font-mono text-xs text-muted-foreground">
                        {recipient.contact?.phone ?? '-'}
                      </TableCell>
                      <TableCell>
                        <span
                          className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium ${rStatus.classes}`}
                        >
                          {tStatus(rStatus.label)}
                        </span>
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {recipient.sent_at
                          ? new Date(recipient.sent_at).toLocaleString()
                          : '-'}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {recipient.delivered_at
                          ? new Date(recipient.delivered_at).toLocaleString()
                          : '-'}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {recipient.read_at
                          ? new Date(recipient.read_at).toLocaleString()
                          : '-'}
                      </TableCell>
                      <TableCell className="max-w-xs truncate text-xs text-red-400">
                        {recipient.error_message ?? '-'}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </div>

      {/* Delete Confirmation Dialog */}
      <Dialog open={confirmDeleteOpen} onOpenChange={setConfirmDeleteOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete broadcast?</DialogTitle>
            <DialogDescription>
              Are you sure you want to delete{' '}
              <span className="font-semibold text-foreground">
                {broadcast.name}
              </span>
              ? Customer contacts and inbox messages will remain untouched.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={actionBusy === 'delete'}
              onClick={() => setConfirmDeleteOpen(false)}
            >
              {t('cancel')}
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={actionBusy === 'delete'}
              onClick={handleDelete}
            >
              {actionBusy === 'delete' ? t('deleting') : t('confirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Send Now Confirmation Dialog */}
      <Dialog open={confirmSendOpen} onOpenChange={setConfirmSendOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Launch broadcast now?</DialogTitle>
            <DialogDescription>
              Send{' '}
              <span className="font-semibold text-foreground">
                {broadcast.name}
              </span>{' '}
              immediately using template{' '}
              <span className="font-mono text-xs text-foreground">
                {broadcast.template_name}
              </span>
              ?
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={actionBusy === 'send'}
              onClick={() => setConfirmSendOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={actionBusy === 'send'}
              onClick={handleSendNow}
              className="gap-1.5 bg-primary text-primary-foreground hover:bg-primary/90"
            >
              <Send className="h-3.5 w-3.5" />
              <span>{actionBusy === 'send' ? 'Launching...' : 'Send Now'}</span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
