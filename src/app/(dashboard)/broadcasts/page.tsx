'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  Calendar,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  Clock,
  FileSpreadsheet,
  FilterX,
  Plus,
  Radio,
  RefreshCw,
  Search,
  Send,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';

import { createClient } from '@/lib/supabase/client';
import { useAuth } from '@/hooks/use-auth';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { BroadcastActionsMenu } from '@/components/broadcasts/broadcast-actions-menu';
import {
  getBroadcastStatus,
  resolveEffectiveBroadcastStatus,
} from '@/lib/broadcast-status';
import { Broadcast, EffectiveBroadcastStatus } from '@/types';
import { cn } from '@/lib/utils';

type ArchiveView = 'active' | 'archived';
type StatusFilter = 'all' | EffectiveBroadcastStatus;
type DatePreset = 'all' | 'today' | '7d' | '30d' | 'custom';
type SortOrder = 'newest' | 'oldest' | 'status';

const PAGE_SIZE = 15;

const STATUS_SORT_WEIGHT: Record<EffectiveBroadcastStatus, number> = {
  sending: 1,
  scheduled: 2,
  draft: 3,
  partially_failed: 4,
  failed: 5,
  sent: 6,
};

function RateCell({
  count,
  total,
  barColor,
}: {
  count: number;
  total: number;
  barColor: string;
}) {
  const pct = total > 0 ? Math.min(100, Math.round((count / total) * 100)) : 0;
  return (
    <div className="min-w-[100px] space-y-1">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="font-medium tabular-nums text-foreground">
          {count}/{total}
        </span>
        <span className="tabular-nums text-muted-foreground">{pct}%</span>
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
        <div
          className={cn('h-full rounded-full transition-all duration-300', barColor)}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export default function BroadcastsPage() {
  const router = useRouter();
  const tPage = useTranslations('Broadcasts.page');
  const tStatus = useTranslations('Broadcasts.status');
  const { accountId, user } = useAuth();

  const [broadcasts, setBroadcasts] = useState<Broadcast[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);

  // Filters, sorting, pagination
  const [archiveView, setArchiveView] = useState<ArchiveView>('active');
  const [searchQuery, setSearchQuery] = useState('');
  const [templateFilter, setTemplateFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [datePreset, setDatePreset] = useState<DatePreset>('all');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');
  const [sortOrder, setSortOrder] = useState<SortOrder>('newest');
  const [page, setPage] = useState(1);

  // Multi-select + row/dialog action state
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [busyId, setBusyId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Broadcast | null>(null);
  const [sendNowTarget, setSendNowTarget] = useState<Broadcast | null>(null);
  const [bulkConfirm, setBulkConfirm] = useState<
    'archive' | 'unarchive' | 'delete' | null
  >(null);
  const [bulkSubmitting, setBulkSubmitting] = useState(false);

  const fetchBroadcasts = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      else setRefreshing(true);
      setFetchError(null);

      try {
        const supabase = createClient();
        let query = supabase
          .from('broadcasts')
          .select('*')
          .order('created_at', { ascending: false });

        if (accountId) {
          query = query.eq('account_id', accountId);
        }

        const { data, error } = await query;
        if (error) {
          setFetchError(error.message);
        } else if (data) {
          setBroadcasts(data as Broadcast[]);
        }
      } catch (err) {
        setFetchError(
          err instanceof Error ? err.message : 'Failed to load broadcasts',
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [accountId],
  );

  useEffect(() => {
    if (!user && !accountId) return;
    fetchBroadcasts(false);
  }, [fetchBroadcasts, user, accountId]);

  useEffect(() => {
    const supabase = createClient();
    const channel = supabase
      .channel('broadcasts-realtime')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'broadcasts' },
        () => {
          fetchBroadcasts(true);
        },
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [fetchBroadcasts]);

  // Distinct template names for template filter dropdown
  const availableTemplates = useMemo(() => {
    const set = new Set<string>();
    for (const b of broadcasts) {
      if (b.template_name) set.add(b.template_name);
    }
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [broadcasts]);

  const activeCount = useMemo(
    () => broadcasts.filter((b) => !b.is_archived).length,
    [broadcasts],
  );
  const archivedCount = useMemo(
    () => broadcasts.filter((b) => Boolean(b.is_archived)).length,
    [broadcasts],
  );

  // Aggregate metrics (from non-archived campaigns)
  const kpiStats = useMemo(() => {
    const active = broadcasts.filter((b) => !b.is_archived);
    const inFlight = active.filter(
      (b) => b.status === 'sending' || b.status === 'scheduled',
    ).length;
    const totalSentOrAttempted = active.reduce(
      (sum, b) => sum + (b.sent_count ?? 0),
      0,
    );
    const totalDelivered = active.reduce(
      (sum, b) => sum + (b.delivered_count ?? 0),
      0,
    );
    const totalRead = active.reduce((sum, b) => sum + (b.read_count ?? 0), 0);
    const avgReadRate =
      totalDelivered > 0
        ? Math.round((totalRead / totalDelivered) * 100)
        : 0;

    return {
      totalCampaigns: active.length,
      inFlight,
      totalDelivered,
      totalSentOrAttempted,
      avgReadRate,
    };
  }, [broadcasts]);

  const hasActiveFilters =
    searchQuery.trim().length > 0 ||
    templateFilter !== 'all' ||
    statusFilter !== 'all' ||
    datePreset !== 'all';

  const filteredBroadcasts = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());

    let startThreshold: number | null = null;
    let endThreshold: number | null = null;

    if (datePreset === 'today') {
      startThreshold = todayStart.getTime();
    } else if (datePreset === '7d') {
      startThreshold = now.getTime() - 7 * 24 * 60 * 60 * 1000;
    } else if (datePreset === '30d') {
      startThreshold = now.getTime() - 30 * 24 * 60 * 60 * 1000;
    } else if (datePreset === 'custom') {
      if (customStartDate) {
        startThreshold = new Date(`${customStartDate}T00:00:00`).getTime();
      }
      if (customEndDate) {
        endThreshold = new Date(`${customEndDate}T23:59:59.999`).getTime();
      }
    }

    const filtered = broadcasts.filter((b) => {
      const archived = Boolean(b.is_archived);
      if (archiveView === 'active' && archived) return false;
      if (archiveView === 'archived' && !archived) return false;

      if (query) {
        const matchName = b.name.toLowerCase().includes(query);
        const matchTemplate = b.template_name.toLowerCase().includes(query);
        if (!matchName && !matchTemplate) return false;
      }

      if (templateFilter !== 'all' && b.template_name !== templateFilter) {
        return false;
      }

      const effectiveStatus = resolveEffectiveBroadcastStatus(b);
      if (statusFilter !== 'all' && effectiveStatus !== statusFilter) {
        return false;
      }

      const refDateIso = b.sent_at ?? b.scheduled_at ?? b.created_at;
      const refTime = new Date(refDateIso).getTime();
      if (startThreshold !== null && refTime < startThreshold) return false;
      if (endThreshold !== null && refTime > endThreshold) return false;

      return true;
    });

    filtered.sort((a, b) => {
      if (sortOrder === 'oldest') {
        return (
          new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
        );
      }
      if (sortOrder === 'status') {
        const wa = STATUS_SORT_WEIGHT[resolveEffectiveBroadcastStatus(a)] ?? 99;
        const wb = STATUS_SORT_WEIGHT[resolveEffectiveBroadcastStatus(b)] ?? 99;
        if (wa !== wb) return wa - wb;
      }
      return (
        new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      );
    });

    return filtered;
  }, [
    broadcasts,
    archiveView,
    searchQuery,
    templateFilter,
    statusFilter,
    datePreset,
    customStartDate,
    customEndDate,
    sortOrder,
  ]);

  const totalPages = Math.max(1, Math.ceil(filteredBroadcasts.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginatedBroadcasts = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredBroadcasts.slice(start, start + PAGE_SIZE);
  }, [filteredBroadcasts, safePage]);

  useEffect(() => {
    setPage(1);
  }, [
    archiveView,
    searchQuery,
    templateFilter,
    statusFilter,
    datePreset,
    customStartDate,
    customEndDate,
    sortOrder,
  ]);

  // Clear selection for rows no longer in the active tab
  useEffect(() => {
    const visibleIds = new Set(filteredBroadcasts.map((b) => b.id));
    setSelectedIds((prev) => {
      if (prev.size === 0) return prev;
      const next = new Set<string>();
      for (const id of prev) {
        if (visibleIds.has(id)) next.add(id);
      }
      return next.size === prev.size ? prev : next;
    });
  }, [filteredBroadcasts]);

  const pageAllSelected =
    paginatedBroadcasts.length > 0 &&
    paginatedBroadcasts.every((b) => selectedIds.has(b.id));

  function toggleSelectAllPage() {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (pageAllSelected) {
        for (const b of paginatedBroadcasts) next.delete(b.id);
      } else {
        for (const b of paginatedBroadcasts) next.add(b.id);
      }
      return next;
    });
  }

  function toggleSelectOne(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function clearFilters() {
    setSearchQuery('');
    setTemplateFilter('all');
    setStatusFilter('all');
    setDatePreset('all');
    setCustomStartDate('');
    setCustomEndDate('');
    setSortOrder('newest');
  }

  // Row Actions
  async function handleDuplicate(broadcast: Broadcast) {
    setBusyId(broadcast.id);
    try {
      const res = await fetch(
        `/api/whatsapp/broadcast/${broadcast.id}/duplicate`,
        { method: 'POST' },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || 'Failed to duplicate broadcast');
        return;
      }
      toast.success(`Duplicated "${broadcast.name}" as a Draft`, {
        action: data.broadcast?.id
          ? {
              label: 'Edit Draft',
              onClick: () =>
                router.push(`/broadcasts/${data.broadcast.id}/edit`),
            }
          : undefined,
      });
      await fetchBroadcasts(true);
    } catch {
      toast.error('Network error while duplicating broadcast');
    } finally {
      setBusyId(null);
    }
  }

  async function handleConfirmSendNow() {
    if (!sendNowTarget) return;
    const target = sendNowTarget;
    setBusyId(target.id);
    try {
      const res = await fetch(`/api/whatsapp/broadcast/${target.id}/send`, {
        method: 'POST',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || 'Failed to launch broadcast');
        return;
      }
      toast.success(
        `Broadcast "${target.name}" launched to ${data.total_recipients ?? 0} recipients.`,
      );
      setSendNowTarget(null);
      await fetchBroadcasts(true);
    } catch {
      toast.error('Network error while launching broadcast');
    } finally {
      setBusyId(null);
    }
  }

  async function handleResumeOrRetry(
    broadcast: Broadcast,
    scope: 'failed' | 'pending',
  ) {
    setBusyId(broadcast.id);
    try {
      const res = await fetch(`/api/whatsapp/broadcast/${broadcast.id}/resume`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scope }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || 'Failed to start retry pass');
        return;
      }
      toast.success(
        scope === 'failed'
          ? `Retrying ${data.resuming ?? 0} failed recipients for "${broadcast.name}".`
          : `Resuming ${data.resuming ?? 0} pending recipients for "${broadcast.name}".`,
      );
      await fetchBroadcasts(true);
    } catch {
      toast.error('Network error while retrying broadcast');
    } finally {
      setBusyId(null);
    }
  }

  async function handleArchiveToggle(broadcast: Broadcast) {
    const nextArchived = !broadcast.is_archived;
    setBusyId(broadcast.id);
    try {
      const res = await fetch(`/api/whatsapp/broadcast/${broadcast.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ is_archived: nextArchived }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || 'Failed to update archive status');
        return;
      }
      toast.success(
        nextArchived
          ? `Archived "${broadcast.name}"`
          : `Restored "${broadcast.name}" to Active broadcasts`,
      );
      await fetchBroadcasts(true);
    } catch {
      toast.error('Network error while updating broadcast');
    } finally {
      setBusyId(null);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    const target = deleteTarget;
    setBusyId(target.id);
    try {
      const res = await fetch(`/api/whatsapp/broadcast/${target.id}`, {
        method: 'DELETE',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || 'Failed to delete broadcast');
        return;
      }
      toast.success(`Deleted broadcast "${target.name}"`);
      setDeleteTarget(null);
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(target.id);
        return next;
      });
      await fetchBroadcasts(true);
    } catch {
      toast.error('Network error while deleting broadcast');
    } finally {
      setBusyId(null);
    }
  }

  async function handleConfirmBulkAction() {
    if (!bulkConfirm || selectedIds.size === 0) return;
    setBulkSubmitting(true);
    try {
      const res = await fetch('/api/whatsapp/broadcast/bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: bulkConfirm,
          ids: [...selectedIds],
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || data.message || 'Bulk action failed');
        return;
      }

      const processedCount = Array.isArray(data.processedIds)
        ? data.processedIds.length
        : 0;
      const skippedCount = Array.isArray(data.skippedSendingIds)
        ? data.skippedSendingIds.length
        : 0;

      const verb =
        bulkConfirm === 'archive'
          ? 'Archived'
          : bulkConfirm === 'unarchive'
            ? 'Restored'
            : 'Deleted';
      toast.success(
        `${verb} ${processedCount} broadcast${processedCount === 1 ? '' : 's'}${
          skippedCount > 0
            ? ` (${skippedCount} active sending skipped for safety)`
            : ''
        }.`,
      );
      setBulkConfirm(null);
      setSelectedIds(new Set());
      await fetchBroadcasts(true);
    } catch {
      toast.error('Network error running bulk action');
    } finally {
      setBulkSubmitting(false);
    }
  }

  function statusLabel(effectiveStatus: EffectiveBroadcastStatus): string {
    const cfg = getBroadcastStatus(effectiveStatus);
    if (effectiveStatus === 'partially_failed') return 'Partially Failed';
    return tStatus(cfg.label);
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">
            {tPage('title')}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {tPage('subtitle')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => fetchBroadcasts(true)}
            disabled={refreshing}
            className="gap-2"
          >
            <RefreshCw
              className={cn('h-4 w-4', refreshing && 'animate-spin')}
            />
            <span>Refresh</span>
          </Button>

          <Link href="/broadcasts/new">
            <Button className="gap-2 bg-primary font-semibold text-primary-foreground shadow-sm hover:bg-primary/90">
              <Plus className="h-4 w-4" />
              {tPage('newBroadcast')}
            </Button>
          </Link>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-border bg-card/80 p-4">
          <div className="flex items-center justify-between text-xs font-medium text-muted-foreground">
            <span>Active Campaigns</span>
            <Radio className="h-4 w-4 text-primary" />
          </div>
          <p className="mt-2 text-2xl font-bold tabular-nums text-foreground">
            {kpiStats.totalCampaigns}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {archivedCount} archived
          </p>
        </div>

        <div className="rounded-xl border border-border bg-card/80 p-4">
          <div className="flex items-center justify-between text-xs font-medium text-muted-foreground">
            <span>Processing / Scheduled</span>
            <Clock className="h-4 w-4 text-blue-400" />
          </div>
          <p className="mt-2 text-2xl font-bold tabular-nums text-foreground">
            {kpiStats.inFlight}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Queued or in flight
          </p>
        </div>

        <div className="rounded-xl border border-border bg-card/80 p-4">
          <div className="flex items-center justify-between text-xs font-medium text-muted-foreground">
            <span>Messages Delivered</span>
            <Send className="h-4 w-4 text-emerald-500" />
          </div>
          <p className="mt-2 text-2xl font-bold tabular-nums text-foreground">
            {kpiStats.totalDelivered.toLocaleString()}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            of {kpiStats.totalSentOrAttempted.toLocaleString()} sent
          </p>
        </div>

        <div className="rounded-xl border border-border bg-card/80 p-4">
          <div className="flex items-center justify-between text-xs font-medium text-muted-foreground">
            <span>Average Read Rate</span>
            <CheckCheck className="h-4 w-4 text-sky-400" />
          </div>
          <p className="mt-2 text-2xl font-bold tabular-nums text-foreground">
            {kpiStats.avgReadRate}%
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Meta webhook verified
          </p>
        </div>
      </div>

      {/* Tabs + Search & Filter Toolbar */}
      <div className="space-y-3 rounded-xl border border-border bg-card/80 p-4">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          {/* Active / Archived Tabs */}
          <div className="inline-flex rounded-lg border border-border bg-muted/40 p-1">
            <button
              type="button"
              onClick={() => setArchiveView('active')}
              className={cn(
                'inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-xs font-medium transition-colors',
                archiveView === 'active'
                  ? 'bg-background text-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <span>Active</span>
              <span className="rounded-full bg-muted px-1.5 py-0.5 text-[11px] tabular-nums">
                {activeCount}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setArchiveView('archived')}
              className={cn(
                'inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-xs font-medium transition-colors',
                archiveView === 'archived'
                  ? 'bg-background text-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <span>Archived</span>
              <span className="rounded-full bg-muted px-1.5 py-0.5 text-[11px] tabular-nums">
                {archivedCount}
              </span>
            </button>
          </div>

          {/* Search */}
          <div className="relative w-full md:max-w-xs">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search broadcast or template..."
              aria-label="Search broadcasts"
              className="pl-9"
            />
          </div>
        </div>

        {/* Filter Row */}
        <div className="flex flex-wrap items-center gap-2.5">
          <select
            aria-label="Filter by template"
            value={templateFilter}
            onChange={(e) => setTemplateFilter(e.target.value)}
            className="h-9 rounded-lg border border-border bg-background px-3 text-xs font-medium text-foreground focus:ring-2 focus:ring-primary/30 focus:outline-none"
          >
            <option value="all">All Templates</option>
            {availableTemplates.map((tpl) => (
              <option key={tpl} value={tpl}>
                {tpl}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
            className="h-9 rounded-lg border border-border bg-background px-3 text-xs font-medium text-foreground focus:ring-2 focus:ring-primary/30 focus:outline-none"
          >
            <option value="all">All Statuses</option>
            <option value="draft">Draft</option>
            <option value="scheduled">Scheduled</option>
            <option value="sending">Processing</option>
            <option value="sent">Sent</option>
            <option value="partially_failed">Partially Failed</option>
            <option value="failed">Failed</option>
          </select>

          <select
            aria-label="Filter by date range"
            value={datePreset}
            onChange={(e) => setDatePreset(e.target.value as DatePreset)}
            className="h-9 rounded-lg border border-border bg-background px-3 text-xs font-medium text-foreground focus:ring-2 focus:ring-primary/30 focus:outline-none"
          >
            <option value="all">All Dates</option>
            <option value="today">Today</option>
            <option value="7d">Last 7 Days</option>
            <option value="30d">Last 30 Days</option>
            <option value="custom">Custom Range</option>
          </select>

          {datePreset === 'custom' && (
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="date"
                aria-label="Start date"
                value={customStartDate}
                onChange={(e) => setCustomStartDate(e.target.value)}
                className="h-9 rounded-lg border border-border bg-background px-2.5 text-xs text-foreground"
              />
              <span className="text-xs text-muted-foreground">to</span>
              <input
                type="date"
                aria-label="End date"
                value={customEndDate}
                onChange={(e) => setCustomEndDate(e.target.value)}
                className="h-9 rounded-lg border border-border bg-background px-2.5 text-xs text-foreground"
              />
            </div>
          )}

          <select
            aria-label="Sort broadcasts"
            value={sortOrder}
            onChange={(e) => setSortOrder(e.target.value as SortOrder)}
            className="h-9 rounded-lg border border-border bg-background px-3 text-xs font-medium text-foreground focus:ring-2 focus:ring-primary/30 focus:outline-none"
          >
            <option value="newest">Sort: Newest First</option>
            <option value="oldest">Sort: Oldest First</option>
            <option value="status">Sort: By Status</option>
          </select>

          {hasActiveFilters && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={clearFilters}
              className="h-9 gap-1.5 text-xs text-muted-foreground hover:text-foreground"
            >
              <FilterX className="h-3.5 w-3.5" />
              <span>Clear Filters</span>
            </Button>
          )}
        </div>
      </div>

      {/* Bulk Selection Bar */}
      {selectedIds.size > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/30 bg-primary/5 px-4 py-3">
          <div className="flex items-center gap-2 text-sm font-medium text-foreground">
            <span>{selectedIds.size} selected</span>
            <button
              type="button"
              onClick={() => setSelectedIds(new Set())}
              className="text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
            >
              Clear selection
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {archiveView === 'active' ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setBulkConfirm('archive')}
                className="gap-1.5"
              >
                <Archive className="h-3.5 w-3.5" />
                <span>Archive Selected</span>
              </Button>
            ) : (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setBulkConfirm('unarchive')}
                className="gap-1.5"
              >
                <ArchiveRestore className="h-3.5 w-3.5" />
                <span>Restore Selected</span>
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              variant="destructive"
              onClick={() => setBulkConfirm('delete')}
              className="gap-1.5"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Delete Selected</span>
            </Button>
          </div>
        </div>
      )}

      {/* Main Content */}
      {loading ? (
        <div className="overflow-hidden rounded-xl border border-border bg-card/80">
          <div className="space-y-3 p-5">
            {[1, 2, 3, 4, 5].map((i) => (
              <div
                key={i}
                className="h-14 w-full animate-pulse rounded-lg bg-muted"
              />
            ))}
          </div>
        </div>
      ) : fetchError ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-border bg-card/80 py-16 text-center">
          <AlertTriangle className="mb-3 h-10 w-10 text-red-400" />
          <h3 className="text-base font-medium text-foreground">
            {tPage('errorLoad')}
          </h3>
          <p className="mt-1 max-w-md text-sm text-muted-foreground">
            {fetchError}
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => fetchBroadcasts(false)}
            className="mt-4 gap-2"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            {tPage('retry')}
          </Button>
        </div>
      ) : filteredBroadcasts.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-border bg-card/80 px-4 py-16 text-center">
          <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-muted">
            <Radio className="h-7 w-7 text-muted-foreground" />
          </div>
          <h3 className="text-base font-medium text-foreground">
            {hasActiveFilters
              ? 'No broadcasts match your filters'
              : archiveView === 'archived'
                ? 'No archived broadcasts'
                : tPage('noBroadcastsYet')}
          </h3>
          <p className="mt-1 max-w-md text-sm text-muted-foreground">
            {hasActiveFilters
              ? 'Try adjusting your search query, template, status, or date filters.'
              : archiveView === 'archived'
                ? 'Archived broadcasts are kept safely here for reporting.'
                : tPage('createFirst')}
          </p>
          {hasActiveFilters ? (
            <Button
              type="button"
              variant="outline"
              onClick={clearFilters}
              className="mt-4 gap-2"
            >
              <FilterX className="h-4 w-4" />
              <span>Clear Filters</span>
            </Button>
          ) : archiveView === 'active' ? (
            <Link href="/broadcasts/new" className="mt-4">
              <Button className="gap-2 bg-primary font-semibold text-primary-foreground hover:bg-primary/90">
                <Plus className="h-4 w-4" />
                {tPage('newBroadcast')}
              </Button>
            </Link>
          ) : null}
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-border bg-card/80 shadow-sm">
          <div className="max-h-[680px] overflow-auto">
            <table className="w-full min-w-[980px] border-collapse">
              <thead className="sticky top-0 z-10 border-b border-border bg-muted/85 backdrop-blur-sm">
                <tr className="text-left text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                  <th className="w-11 px-4 py-3">
                    <Checkbox
                      checked={pageAllSelected}
                      onCheckedChange={toggleSelectAllPage}
                      aria-label="Select all broadcasts on current page"
                    />
                  </th>
                  <th className="px-4 py-3">Broadcast Name</th>
                  <th className="px-4 py-3">{tPage('table.template')}</th>
                  <th className="px-4 py-3">{tPage('table.recipients')}</th>
                  <th className="px-4 py-3">{tPage('table.delivery')}</th>
                  <th className="px-4 py-3">{tPage('table.read')}</th>
                  <th className="px-4 py-3">{tPage('table.status')}</th>
                  <th className="px-4 py-3">Created / Sent Date</th>
                  <th className="w-20 px-4 py-3 text-right">
                    {tPage('table.actions')}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/70">
                {paginatedBroadcasts.map((broadcast) => {
                  const effectiveStatus =
                    resolveEffectiveBroadcastStatus(broadcast);
                  const statusDisplay = getBroadcastStatus(effectiveStatus);
                  const isChecked = selectedIds.has(broadcast.id);
                  const displayDate =
                    broadcast.sent_at ??
                    (broadcast.status === 'scheduled'
                      ? broadcast.scheduled_at
                      : null) ??
                    broadcast.created_at;
                  const datePrefix = broadcast.sent_at
                    ? 'Sent'
                    : broadcast.status === 'scheduled' && broadcast.scheduled_at
                      ? 'Scheduled'
                      : 'Created';

                  return (
                    <tr
                      key={broadcast.id}
                      onClick={() => router.push(`/broadcasts/${broadcast.id}`)}
                      className={cn(
                        'cursor-pointer transition-colors hover:bg-muted/40',
                        isChecked && 'bg-primary/5',
                      )}
                    >
                      <td
                        className="px-4 py-3.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <Checkbox
                          checked={isChecked}
                          onCheckedChange={() => toggleSelectOne(broadcast.id)}
                          aria-label={`Select ${broadcast.name}`}
                        />
                      </td>

                      <td className="px-4 py-3.5">
                        <div className="flex flex-col gap-0.5">
                          <Link
                            href={`/broadcasts/${broadcast.id}`}
                            onClick={(e) => e.stopPropagation()}
                            className="font-medium text-foreground hover:text-primary hover:underline"
                          >
                            {broadcast.name}
                          </Link>
                          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                            {broadcast.status === 'scheduled' &&
                              broadcast.scheduled_at && (
                                <span className="inline-flex items-center gap-1 text-blue-400">
                                  <Calendar className="h-3 w-3" />
                                  {formatDateTime(broadcast.scheduled_at)}
                                </span>
                              )}
                            {broadcast.is_archived && (
                              <span className="inline-flex items-center gap-1 rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium">
                                Archived
                              </span>
                            )}
                            {(broadcast.failed_count ?? 0) > 0 && (
                              <span className="text-red-400">
                                {broadcast.failed_count} failed
                              </span>
                            )}
                          </div>
                        </div>
                      </td>

                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-1.5">
                          <FileSpreadsheet className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                          <span className="max-w-[200px] truncate text-sm text-foreground/90">
                            {broadcast.template_name}
                          </span>
                          <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                            {broadcast.template_language}
                          </span>
                        </div>
                      </td>

                      <td className="px-4 py-3.5 text-sm font-medium tabular-nums text-foreground">
                        {broadcast.total_recipients.toLocaleString()}
                      </td>

                      <td className="px-4 py-3.5">
                        <RateCell
                          count={broadcast.delivered_count}
                          total={broadcast.total_recipients}
                          barColor="bg-emerald-500"
                        />
                      </td>

                      <td className="px-4 py-3.5">
                        <RateCell
                          count={broadcast.read_count}
                          total={broadcast.total_recipients}
                          barColor="bg-sky-500"
                        />
                      </td>

                      <td className="px-4 py-3.5">
                        <Badge
                          variant="outline"
                          className={cn(
                            'whitespace-nowrap text-xs font-medium',
                            statusDisplay.classes,
                          )}
                        >
                          {statusDisplay.pulse && (
                            <span className="mr-1.5 inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-current" />
                          )}
                          {statusLabel(effectiveStatus)}
                        </Badge>
                      </td>

                      <td className="px-4 py-3.5 text-xs whitespace-nowrap text-muted-foreground">
                        <div className="font-medium text-foreground/85">
                          {formatShortDate(displayDate)}
                        </div>
                        <div className="text-[11px] text-muted-foreground">
                          {datePrefix} •{' '}
                          {new Date(displayDate).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </div>
                      </td>

                      <td
                        className="px-4 py-3.5 text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <BroadcastActionsMenu
                          broadcast={broadcast}
                          busy={busyId === broadcast.id}
                          onDuplicate={handleDuplicate}
                          onSendNow={setSendNowTarget}
                          onRetryFailed={(b) =>
                            handleResumeOrRetry(b, 'failed')
                          }
                          onResumePending={(b) =>
                            handleResumeOrRetry(b, 'pending')
                          }
                          onArchiveToggle={handleArchiveToggle}
                          onDeleteRequest={setDeleteTarget}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Pagination Footer */}
          <div className="flex flex-col gap-3 border-t border-border bg-muted/20 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs text-muted-foreground">
              Showing{' '}
              <span className="font-medium text-foreground">
                {(safePage - 1) * PAGE_SIZE + 1}
              </span>
              –
              <span className="font-medium text-foreground">
                {Math.min(safePage * PAGE_SIZE, filteredBroadcasts.length)}
              </span>{' '}
              of{' '}
              <span className="font-medium text-foreground">
                {filteredBroadcasts.length}
              </span>{' '}
              broadcasts
            </p>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="h-8 gap-1 px-2.5 text-xs"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                <span>Previous</span>
              </Button>
              <span className="px-2 text-xs tabular-nums text-muted-foreground">
                Page {safePage} of {totalPages}
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="h-8 gap-1 px-2.5 text-xs"
              >
                <span>Next</span>
                <ChevronRight className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Safe Single Delete Dialog */}
      <Dialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete broadcast?</DialogTitle>
            <DialogDescription>
              Are you sure you want to permanently delete{' '}
              <span className="font-semibold text-foreground">
                {deleteTarget?.name}
              </span>
              ? Customer contact records, WhatsApp inbox conversations, and
              unrelated message history will not be deleted.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setDeleteTarget(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={busyId === deleteTarget?.id}
              onClick={handleConfirmDelete}
            >
              {busyId === deleteTarget?.id ? 'Deleting...' : 'Delete Broadcast'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Send Now Confirmation Dialog */}
      <Dialog
        open={Boolean(sendNowTarget)}
        onOpenChange={(open) => !open && setSendNowTarget(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Launch broadcast now?</DialogTitle>
            <DialogDescription>
              This will immediately send{' '}
              <span className="font-semibold text-foreground">
                {sendNowTarget?.name}
              </span>{' '}
              using template{' '}
              <span className="font-mono text-xs text-foreground">
                {sendNowTarget?.template_name}
              </span>{' '}
              to all matching contacts via WhatsApp Business API.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setSendNowTarget(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={busyId === sendNowTarget?.id}
              onClick={handleConfirmSendNow}
              className="gap-2 bg-primary text-primary-foreground hover:bg-primary/90"
            >
              <Send className="h-4 w-4" />
              <span>
                {busyId === sendNowTarget?.id ? 'Launching...' : 'Send Now'}
              </span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Bulk Confirmation Dialog */}
      <Dialog
        open={Boolean(bulkConfirm)}
        onOpenChange={(open) => !open && setBulkConfirm(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {bulkConfirm === 'archive'
                ? `Archive ${selectedIds.size} broadcasts?`
                : bulkConfirm === 'unarchive'
                  ? `Restore ${selectedIds.size} broadcasts?`
                  : `Delete ${selectedIds.size} broadcasts?`}
            </DialogTitle>
            <DialogDescription>
              {bulkConfirm === 'delete'
                ? 'Selected broadcast campaigns will be deleted. Customer contacts and inbox messages are preserved, and any actively sending campaigns will be skipped safely.'
                : bulkConfirm === 'archive'
                  ? 'Archived broadcasts are hidden from your Active tab without deleting historical reports or contacts.'
                  : 'Restored broadcasts will move back into your Active broadcasts list.'}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setBulkConfirm(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant={bulkConfirm === 'delete' ? 'destructive' : 'default'}
              disabled={bulkSubmitting}
              onClick={handleConfirmBulkAction}
            >
              {bulkSubmitting
                ? 'Applying...'
                : bulkConfirm === 'archive'
                  ? 'Archive Selected'
                  : bulkConfirm === 'unarchive'
                    ? 'Restore Selected'
                    : 'Delete Selected'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
