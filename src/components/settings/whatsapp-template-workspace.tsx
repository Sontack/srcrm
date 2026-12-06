'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  AlertCircle,
  Archive,
  ArchiveRestore,
  CheckCircle2,
  Clock,
  Copy,
  Eye,
  FilePlus2,
  History,
  Languages,
  Library,
  Loader2,
  Megaphone,
  Pencil,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { templateStatusConfig } from '@/lib/template-status';
import { WHATSAPP_TEMPLATE_KIND_META } from '@/lib/whatsapp/template-presets';
import { WHATSAPP_LIBRARY_CATEGORIES } from '@/lib/whatsapp/template-library-types';
import {
  WhatsAppTemplateBuilder,
  type MetaReadinessStatus,
} from './whatsapp-template-builder';
import { WhatsAppPreviewCard } from './whatsapp-preview-card';
import type {
  MessageTemplate,
  WhatsAppTemplateKind,
  WhatsAppTemplateSubmission,
  WhatsAppTemplateVersion,
} from '@/types';

type WorkspaceTab =
  | 'all'
  | 'create'
  | 'draft'
  | 'pending'
  | 'approved'
  | 'rejected'
  | 'archived';

const TAB_ITEMS: { id: WorkspaceTab; label: string }[] = [
  { id: 'all', label: 'All WhatsApp Templates' },
  { id: 'create', label: 'Create New Template' },
  { id: 'draft', label: 'Draft Templates' },
  { id: 'pending', label: 'Pending Approval' },
  { id: 'approved', label: 'Approved Templates' },
  { id: 'rejected', label: 'Rejected Templates' },
  { id: 'archived', label: 'Archived Templates' },
];

export function WhatsAppTemplateWorkspace() {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('all');
  const [loading, setLoading] = useState(true);
  const [templates, setTemplates] = useState<MessageTemplate[]>([]);
  const [metaReadiness, setMetaReadiness] =
    useState<MetaReadinessStatus | null>(null);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [libraryFilter, setLibraryFilter] = useState<string>('all');
  const [languageFilter, setLanguageFilter] = useState<string>('all');
  const [syncingAll, setSyncingAll] = useState(false);
  const [seedingLibrary, setSeedingLibrary] = useState(false);
  const autoSeedAttempted = useRef(false);

  const [editingTemplate, setEditingTemplate] =
    useState<MessageTemplate | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<MessageTemplate | null>(
    null,
  );
  const [deleting, setDeleting] = useState(false);

  // Preview & Audit Trail modal state
  const [inspectTarget, setInspectTarget] = useState<MessageTemplate | null>(
    null,
  );
  const [inspectLoading, setInspectLoading] = useState(false);
  const [versions, setVersions] = useState<WhatsAppTemplateVersion[]>([]);
  const [submissions, setSubmissions] = useState<WhatsAppTemplateSubmission[]>(
    [],
  );

  const fetchTemplatesAndStatus = useCallback(async () => {
    setLoading(true);
    try {
      const supabase = createClient();
      const [tplRes, statusRes] = await Promise.all([
        supabase
          .from('message_templates')
          .select('*')
          .order('updated_at', { ascending: false, nullsFirst: false })
          .order('created_at', { ascending: false }),
        fetch('/api/whatsapp/templates/status', { cache: 'no-store' })
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null),
      ]);

      if (tplRes.error) {
        toast.error('Failed to load WhatsApp templates');
      } else {
        const rows = (tplRes.data as MessageTemplate[]) ?? [];
        setTemplates(rows);

        // If this account has never been seeded with the ready-made library yet,
        // automatically populate it in the background on first visit.
        if (
          !autoSeedAttempted.current &&
          !rows.some((r) => Boolean(r.is_library_template))
        ) {
          autoSeedAttempted.current = true;
          try {
            const seedRes = await fetch('/api/whatsapp/templates/library/seed', {
              method: 'POST',
            });
            if (seedRes.ok) {
              const seedJson = await seedRes.json();
              if ((seedJson.inserted ?? 0) > 0) {
                const { data: refreshed } = await supabase
                  .from('message_templates')
                  .select('*')
                  .order('updated_at', { ascending: false, nullsFirst: false })
                  .order('created_at', { ascending: false });
                if (refreshed) {
                  setTemplates(refreshed as MessageTemplate[]);
                }
              }
            }
          } catch {
            // Silently ignore auto-seed failure for non-admin viewers.
          }
        }
      }

      if (statusRes) {
        setMetaReadiness(statusRes as MetaReadinessStatus);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchTemplatesAndStatus();
  }, [fetchTemplatesAndStatus]);

  const counts = useMemo(() => {
    const active = templates.filter((t) => !t.is_archived);
    return {
      all: active.length,
      draft: active.filter((t) => (t.status ?? 'DRAFT') === 'DRAFT').length,
      pending: active.filter(
        (t) => t.status === 'PENDING' || t.status === 'IN_APPEAL',
      ).length,
      approved: active.filter((t) => t.status === 'APPROVED').length,
      rejected: active.filter(
        (t) =>
          t.status === 'REJECTED' ||
          t.status === 'PAUSED' ||
          t.status === 'DISABLED',
      ).length,
      archived: templates.filter((t) => Boolean(t.is_archived)).length,
    };
  }, [templates]);

  const libraryCounts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const tpl of templates) {
      if (tpl.is_archived || !tpl.library_category) continue;
      if (languageFilter !== 'all' && (tpl.language ?? 'en_US') !== languageFilter) {
        continue;
      }
      map[tpl.library_category] = (map[tpl.library_category] ?? 0) + 1;
    }
    return map;
  }, [languageFilter, templates]);

  const filteredTemplates = useMemo(() => {
    if (activeTab === 'create') return [];
    const q = search.trim().toLowerCase();

    return templates.filter((tpl) => {
      const isArchived = Boolean(tpl.is_archived);
      const st = tpl.status ?? 'DRAFT';

      if (activeTab === 'archived') {
        if (!isArchived) return false;
      } else {
        if (isArchived) return false;
        if (activeTab === 'draft' && st !== 'DRAFT') return false;
        if (activeTab === 'pending' && st !== 'PENDING' && st !== 'IN_APPEAL') {
          return false;
        }
        if (activeTab === 'approved' && st !== 'APPROVED') return false;
        if (
          activeTab === 'rejected' &&
          st !== 'REJECTED' &&
          st !== 'PAUSED' &&
          st !== 'DISABLED'
        ) {
          return false;
        }
      }

      if (categoryFilter !== 'all' && tpl.category !== categoryFilter) {
        return false;
      }

      if (libraryFilter !== 'all' && tpl.library_category !== libraryFilter) {
        return false;
      }

      if (languageFilter !== 'all' && (tpl.language ?? 'en_US') !== languageFilter) {
        return false;
      }

      if (q) {
        const hay = [
          tpl.name,
          tpl.description ?? '',
          tpl.body_text,
          tpl.footer_text ?? '',
          tpl.category,
          tpl.library_category ?? '',
          tpl.meta_template_id ?? '',
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });
  }, [
    activeTab,
    categoryFilter,
    languageFilter,
    libraryFilter,
    search,
    templates,
  ]);

  async function handleSeedLibrary() {
    setSeedingLibrary(true);
    try {
      const res = await fetch('/api/whatsapp/templates/library/seed', {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Failed to load library templates');
        return;
      }
      toast.success(
        data.inserted > 0
          ? `Added ${data.inserted} ready-made templates to your library`
          : 'All ready-made templates are already present in your library',
      );
      await fetchTemplatesAndStatus();
    } catch {
      toast.error('Failed to populate template library');
    } finally {
      setSeedingLibrary(false);
    }
  }

  async function handleSyncAll() {
    setSyncingAll(true);
    try {
      const res = await fetch('/api/whatsapp/templates/sync', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Failed to sync from Meta');
        return;
      }
      toast.success(
        `Synced ${data.synced ?? 0} templates from Meta (${data.inserted ?? 0} new, ${data.updated ?? 0} updated)`,
      );
      await fetchTemplatesAndStatus();
    } catch {
      toast.error('Failed to sync from Meta');
    } finally {
      setSyncingAll(false);
    }
  }

  async function runManageAction(
    template: MessageTemplate,
    action:
      | 'archive'
      | 'unarchive'
      | 'duplicate'
      | 'submit'
      | 'refresh_status',
    extraBody?: Record<string, unknown>,
  ) {
    setBusyId(template.id);
    try {
      const res = await fetch(`/api/whatsapp/templates/manage/${template.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, ...extraBody }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || `Action "${action}" failed`);
        return;
      }

      if (action === 'archive') toast.success(`Archived "${template.name}"`);
      if (action === 'unarchive') toast.success(`Restored "${template.name}" from Archive`);
      if (action === 'duplicate') {
        toast.success(`Created duplicate draft "${data.template?.name}"`);
        setEditingTemplate(data.template as MessageTemplate);
        setActiveTab('create');
      }
      if (action === 'submit') {
        toast.success('Submitted to Meta for approval (status: PENDING)');
      }
      if (action === 'refresh_status') {
        toast.success(`Meta status refreshed: ${data.template?.status}`);
      }

      await fetchTemplatesAndStatus();
    } catch {
      toast.error(`Action "${action}" failed`);
    } finally {
      setBusyId(null);
    }
  }

  async function openInspectModal(template: MessageTemplate) {
    setInspectTarget(template);
    setInspectLoading(true);
    setVersions([]);
    setSubmissions([]);
    try {
      const res = await fetch(`/api/whatsapp/templates/manage/${template.id}`, {
        cache: 'no-store',
      });
      const data = await res.json();
      if (res.ok) {
        if (data.template) setInspectTarget(data.template as MessageTemplate);
        setVersions((data.versions as WhatsAppTemplateVersion[]) ?? []);
        setSubmissions((data.submissions as WhatsAppTemplateSubmission[]) ?? []);
      }
    } finally {
      setInspectLoading(false);
    }
  }

  async function handleRestoreVersion(
    template: MessageTemplate,
    versionNumber: number,
  ) {
    setBusyId(template.id);
    try {
      const res = await fetch(`/api/whatsapp/templates/manage/${template.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'restore_version',
          version_number: versionNumber,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Failed to restore version');
        return;
      }
      toast.success(
        data.clonedAsDraft
          ? `Restored v${versionNumber} into new Draft "${data.template?.name}"`
          : `Restored draft to v${versionNumber}`,
      );
      setInspectTarget(null);
      setEditingTemplate(data.template as MessageTemplate);
      setActiveTab('create');
      await fetchTemplatesAndStatus();
    } finally {
      setBusyId(null);
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/whatsapp/templates/${deleteTarget.id}`, {
        method: 'DELETE',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || 'Failed to delete template');
        return;
      }
      toast.success(`Deleted "${deleteTarget.name}"`);
      setDeleteTarget(null);
      await fetchTemplatesAndStatus();
    } finally {
      setDeleting(false);
    }
  }

  if (loading && templates.length === 0) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="size-6 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Top Action & Meta Sync Header */}
      <div className="flex flex-col gap-3 rounded-xl border border-border bg-card/70 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="text-base font-semibold text-foreground">
              WhatsApp Business Templates &amp; Meta Approval
            </h3>
            {metaReadiness?.isConnected && metaReadiness.wabaIdMasked ? (
              <Badge className="text-[10px] border border-emerald-500/30 bg-emerald-500/10 text-emerald-400">
                <CheckCircle2 className="size-3 mr-1" />
                WABA {metaReadiness.wabaIdMasked} Connected
              </Badge>
            ) : metaReadiness?.dryRun ? (
              <Badge className="text-[10px] border border-amber-500/30 bg-amber-500/10 text-amber-300">
                Dry-Run Mode
              </Badge>
            ) : (
              <Badge variant="outline" className="text-[10px] text-amber-300 border-amber-500/40">
                <AlertCircle className="size-3 mr-1" />
                Meta WABA Setup Needed
              </Badge>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            Design drafts, manage versions, submit to Meta WhatsApp Business API, and track real approval status via webhooks (<code>/api/whatsapp/webhook</code>) or manual sync.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          <Button
            variant="outline"
            size="sm"
            disabled={seedingLibrary}
            onClick={() => void handleSeedLibrary()}
            title="Ensure all ready-made English & Bengali library templates exist without overwriting edits"
          >
            <Library className={`size-3.5 mr-1.5 ${seedingLibrary ? 'animate-pulse' : ''}`} />
            {seedingLibrary ? 'Loading Library…' : 'Sync Ready-Made Library'}
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={syncingAll}
            onClick={() => void handleSyncAll()}
          >
            <RefreshCw className={`size-3.5 mr-1.5 ${syncingAll ? 'animate-spin' : ''}`} />
            {syncingAll ? 'Syncing…' : 'Sync Status from Meta'}
          </Button>
          <Button
            size="sm"
            onClick={() => {
              setEditingTemplate(null);
              setActiveTab('create');
            }}
          >
            <FilePlus2 className="size-3.5 mr-1.5" />
            Create New Template
          </Button>
        </div>
      </div>

      {/* Category Navigation Strip (All 7 Requested Sections) */}
      <div className="flex flex-wrap gap-1.5 border-b border-border pb-3">
        {TAB_ITEMS.map((item) => {
          const isCurrent = activeTab === item.id;
          const badgeCount =
            item.id === 'create' ? null : counts[item.id as keyof typeof counts];
          return (
            <Button
              key={item.id}
              type="button"
              size="sm"
              variant={isCurrent ? 'default' : 'outline'}
              className="h-8 text-xs gap-1.5"
              onClick={() => {
                if (item.id !== 'create') setEditingTemplate(null);
                setActiveTab(item.id);
              }}
            >
              <span>{item.label}</span>
              {badgeCount !== null && (
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] leading-none ${
                    isCurrent
                      ? 'bg-primary-foreground/20 text-primary-foreground'
                      : 'bg-muted text-muted-foreground'
                  }`}
                >
                  {badgeCount}
                </span>
              )}
            </Button>
          );
        })}
      </div>

      {/* Builder View */}
      {activeTab === 'create' ? (
        <WhatsAppTemplateBuilder
          key={editingTemplate?.id ?? 'new-template'}
          initialTemplate={editingTemplate}
          metaReadiness={metaReadiness}
          onSaved={(_tpl, mode) => {
            setEditingTemplate(null);
            setActiveTab(mode === 'submitted' ? 'pending' : 'draft');
            void fetchTemplatesAndStatus();
          }}
          onCancel={() => {
            setEditingTemplate(null);
            setActiveTab('all');
          }}
        />
      ) : (
        <>
          {/* Business Library Category Strip */}
          <div className="flex flex-wrap gap-1.5 rounded-lg border border-border/70 bg-muted/20 p-2">
            <Button
              type="button"
              size="sm"
              variant={libraryFilter === 'all' ? 'secondary' : 'ghost'}
              className="h-7 text-xs"
              onClick={() => setLibraryFilter('all')}
            >
              All Library Categories
            </Button>
            {WHATSAPP_LIBRARY_CATEGORIES.map((grp) => (
              <Button
                key={grp.id}
                type="button"
                size="sm"
                variant={libraryFilter === grp.id ? 'secondary' : 'ghost'}
                className="h-7 text-xs gap-1.5"
                title={grp.description}
                onClick={() => setLibraryFilter(grp.id)}
              >
                <span>{grp.label}</span>
                <span className="rounded-full bg-background/80 px-1.5 py-0.5 text-[10px] leading-none text-muted-foreground">
                  {libraryCounts[grp.id] ?? 0}
                </span>
              </Button>
            ))}
          </div>

          {/* Filter Bar */}
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative flex-1 max-w-md">
              <Search className="size-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search template name, description, body text, or Meta ID…"
                className="pl-8 h-8 text-xs"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Select value={languageFilter} onValueChange={(v) => setLanguageFilter(v || 'all')}>
                <SelectTrigger className="w-40 h-8 text-xs">
                  <Languages className="size-3.5 mr-1.5 text-muted-foreground" />
                  <SelectValue placeholder="All Languages" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Languages</SelectItem>
                  <SelectItem value="en_US">English (en_US)</SelectItem>
                  <SelectItem value="bn">Bengali (bn)</SelectItem>
                  <SelectItem value="en">English (en)</SelectItem>
                  <SelectItem value="hi">Hindi (hi)</SelectItem>
                </SelectContent>
              </Select>

              <Select value={categoryFilter} onValueChange={(v) => setCategoryFilter(v || 'all')}>
                <SelectTrigger className="w-40 h-8 text-xs">
                  <SelectValue placeholder="All Meta Categories" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Meta Categories</SelectItem>
                  <SelectItem value="Utility">Utility</SelectItem>
                  <SelectItem value="Marketing">Marketing</SelectItem>
                  <SelectItem value="Authentication">Authentication</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* Template Cards Grid */}
          {filteredTemplates.length === 0 ? (
            <Card>
              <CardContent className="py-12 text-center space-y-2">
                <p className="text-sm font-medium text-foreground">
                  No templates in this section
                </p>
                <p className="text-xs text-muted-foreground">
                  Create a new WhatsApp template or sync existing approved templates from Meta.
                </p>
                <div className="pt-2">
                  <Button
                    size="sm"
                    onClick={() => {
                      setEditingTemplate(null);
                      setActiveTab('create');
                    }}
                  >
                    <FilePlus2 className="size-3.5 mr-1.5" />
                    Create WhatsApp Template
                  </Button>
                </div>
              </CardContent>
            </Card>
          ) : (
            <div className="grid gap-3 xl:grid-cols-2">
              {filteredTemplates.map((tpl) => {
                const statusKey = tpl.status ?? 'DRAFT';
                const statusInfo = templateStatusConfig[statusKey];
                const kindKey = (tpl.template_kind || 'standard') as WhatsAppTemplateKind;
                const kindInfo =
                  WHATSAPP_TEMPLATE_KIND_META[kindKey] ??
                  WHATSAPP_TEMPLATE_KIND_META.standard;
                const isBusy = busyId === tpl.id;
                const isEditable =
                  !tpl.meta_template_id ||
                  statusKey === 'DRAFT' ||
                  statusKey === 'APPROVED' ||
                  statusKey === 'REJECTED' ||
                  statusKey === 'PAUSED';

                return (
                  <Card key={tpl.id} className="overflow-hidden">
                    <CardContent className="p-4 space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 space-y-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <h4 className="font-semibold text-sm text-foreground truncate">
                              {tpl.name}
                            </h4>
                            <Badge className={`text-[10px] border ${statusInfo.classes}`}>
                              {statusInfo.label}
                            </Badge>
                            <Badge
                              variant="outline"
                              className={`text-[10px] ${
                                tpl.language === 'bn'
                                  ? 'border-emerald-500/30 text-emerald-300 bg-emerald-500/10'
                                  : 'border-sky-500/30 text-sky-300 bg-sky-500/10'
                              }`}
                            >
                              {tpl.language === 'bn'
                                ? 'বাংলা (BN)'
                                : tpl.language || 'en_US'}
                            </Badge>
                            <Badge variant="outline" className={`text-[10px] border ${kindInfo.badgeClass}`}>
                              {kindInfo.label}
                            </Badge>
                            {tpl.library_category && (
                              <Badge variant="outline" className="text-[10px] border-primary/30 text-primary bg-primary/5">
                                {WHATSAPP_LIBRARY_CATEGORIES.find(
                                  (c) => c.id === tpl.library_category,
                                )?.shortLabel ?? tpl.library_category}
                              </Badge>
                            )}
                            {typeof tpl.version === 'number' && (
                              <Badge variant="outline" className="text-[10px]">
                                v{tpl.version}
                              </Badge>
                            )}
                            {tpl.is_archived && (
                              <Badge variant="outline" className="text-[10px] text-amber-300 border-amber-500/30">
                                Archived
                              </Badge>
                            )}
                          </div>

                          <p className="text-[11px] text-muted-foreground">
                            {tpl.category} · {tpl.language || 'en_US'}
                            {tpl.header_type ? ` · ${tpl.header_type.toUpperCase()} header` : ''}
                            {Array.isArray(tpl.buttons) && tpl.buttons.length > 0
                              ? ` · ${tpl.buttons.length} button${tpl.buttons.length === 1 ? '' : 's'}`
                              : ''}
                            {tpl.meta_template_id ? ` · Meta #${tpl.meta_template_id}` : ''}
                            {tpl.quality_score ? ` · Quality: ${tpl.quality_score}` : ''}
                          </p>
                          {tpl.description && (
                            <p className="text-[11px] text-foreground/80">
                              {tpl.description}
                            </p>
                          )}
                        </div>
                      </div>

                      <p className="text-xs text-muted-foreground line-clamp-3 whitespace-pre-wrap">
                        {tpl.body_text}
                      </p>

                      {(tpl.rejection_reason || tpl.submission_error) && (
                        <div className="flex items-start gap-1.5 text-xs text-red-300 bg-red-950/30 border border-red-900/50 rounded-md px-2.5 py-2">
                          <AlertCircle className="size-3.5 mt-0.5 shrink-0 text-red-400" />
                          <span>{tpl.rejection_reason || tpl.submission_error}</span>
                        </div>
                      )}

                      {/* Action Row */}
                      <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-border/60">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-7 text-xs px-2"
                          onClick={() => void openInspectModal(tpl)}
                        >
                          <Eye className="size-3.5 mr-1" />
                          Preview &amp; History
                        </Button>

                        {isEditable && !tpl.is_archived && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-7 text-xs px-2"
                            onClick={() => {
                              setEditingTemplate(tpl);
                              setActiveTab('create');
                            }}
                          >
                            <Pencil className="size-3.5 mr-1" />
                            {tpl.meta_template_id ? 'Edit / Resubmit' : 'Edit'}
                          </Button>
                        )}

                        {statusKey === 'DRAFT' && !tpl.is_archived && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-7 text-xs px-2 text-primary border-primary/40"
                            disabled={isBusy}
                            onClick={() => void runManageAction(tpl, 'submit')}
                          >
                            <Send className="size-3 mr-1" />
                            Submit for Approval
                          </Button>
                        )}

                        {tpl.meta_template_id && !tpl.is_archived && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-7 text-xs px-2"
                            disabled={isBusy}
                            onClick={() => void runManageAction(tpl, 'refresh_status')}
                          >
                            <RefreshCw className={`size-3 mr-1 ${isBusy ? 'animate-spin' : ''}`} />
                            Refresh Status
                          </Button>
                        )}

                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-7 text-xs px-2"
                          disabled={isBusy}
                          onClick={() => void runManageAction(tpl, 'duplicate')}
                        >
                          <Copy className="size-3 mr-1" />
                          Duplicate
                        </Button>

                        {tpl.is_archived ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-7 text-xs px-2"
                            disabled={isBusy}
                            onClick={() => void runManageAction(tpl, 'unarchive')}
                          >
                            <ArchiveRestore className="size-3.5 mr-1" />
                            Restore
                          </Button>
                        ) : (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-7 text-xs px-2"
                            disabled={isBusy}
                            onClick={() => void runManageAction(tpl, 'archive')}
                          >
                            <Archive className="size-3.5 mr-1" />
                            Archive
                          </Button>
                        )}

                        {statusKey === 'APPROVED' && !tpl.is_archived && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-7 text-xs px-2 ml-auto"
                            onClick={() => {
                              router.push('/broadcasts/new');
                            }}
                          >
                            <Megaphone className="size-3 mr-1" />
                            Broadcast
                          </Button>
                        )}

                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-muted-foreground hover:text-red-400"
                          onClick={() => setDeleteTarget(tpl)}
                          aria-label="Delete template"
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* Preview + Versions + Submission History Modal */}
      <Dialog
        open={inspectTarget !== null}
        onOpenChange={(open) => {
          if (!open) setInspectTarget(null);
        }}
      >
        <DialogContent className="sm:max-w-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              Template Preview &amp; Lifecycle History: {inspectTarget?.name}
            </DialogTitle>
            <DialogDescription>
              Live WhatsApp preview, saved versions, and official Meta submission / webhook log.
            </DialogDescription>
          </DialogHeader>

          {inspectTarget && (
            <div className="grid gap-4 md:grid-cols-2">
              <div>
                <WhatsAppPreviewCard
                  name={inspectTarget.name}
                  category={inspectTarget.category}
                  language={inspectTarget.language}
                  headerType={inspectTarget.header_type ?? 'none'}
                  headerContent={inspectTarget.header_content}
                  headerMediaUrl={inspectTarget.header_media_url}
                  headerLocation={inspectTarget.header_location}
                  bodyText={inspectTarget.body_text}
                  footerText={inspectTarget.footer_text}
                  buttons={inspectTarget.buttons ?? []}
                  sampleValues={inspectTarget.sample_values}
                  status={inspectTarget.status ?? 'DRAFT'}
                  metaTemplateId={inspectTarget.meta_template_id}
                  isArchived={inspectTarget.is_archived}
                  version={inspectTarget.version}
                />
              </div>

              <div className="space-y-4">
                <div className="space-y-2">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                    <History className="size-3.5" /> Version History ({versions.length})
                  </h4>
                  {inspectLoading ? (
                    <div className="flex items-center gap-2 text-xs text-muted-foreground py-3">
                      <Loader2 className="size-3.5 animate-spin" /> Loading history…
                    </div>
                  ) : versions.length === 0 ? (
                    <p className="text-xs text-muted-foreground">
                      No version snapshots recorded yet for this legacy template. Save a draft or submit an update to start tracking versions.
                    </p>
                  ) : (
                    <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                      {versions.map((ver) => (
                        <div
                          key={ver.id}
                          className="flex items-center justify-between gap-2 rounded-md border border-border bg-muted/30 px-2.5 py-2 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="font-medium text-foreground">
                              v{ver.version_number} · {ver.status}
                            </p>
                            <p className="text-[11px] text-muted-foreground truncate">
                              {ver.change_note || new Date(ver.created_at).toLocaleString()}
                            </p>
                          </div>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-6 text-[11px] shrink-0"
                            onClick={() =>
                              void handleRestoreVersion(
                                inspectTarget,
                                ver.version_number,
                              )
                            }
                          >
                            <RotateCcw className="size-3 mr-1" />
                            Restore
                          </Button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="space-y-2">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                    <Clock className="size-3.5" /> Meta Submission &amp; Webhook Log ({submissions.length})
                  </h4>
                  {submissions.length === 0 ? (
                    <p className="text-xs text-muted-foreground">
                      No Meta submission events recorded yet.
                    </p>
                  ) : (
                    <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                      {submissions.map((sub) => (
                        <div
                          key={sub.id}
                          className="rounded-md border border-border bg-muted/20 px-2.5 py-2 text-xs space-y-0.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-medium capitalize">
                              {sub.action.replace('_', ' ')} -&gt; {sub.status}
                            </span>
                            <span className="text-[10px] text-muted-foreground">
                              {new Date(sub.created_at).toLocaleString()}
                            </span>
                          </div>
                          {(sub.rejection_reason || sub.error_message) && (
                            <p className="text-[11px] text-red-400">
                              {sub.rejection_reason || sub.error_message}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => setInspectTarget(null)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <Dialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      >
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Delete template?</DialogTitle>
            <DialogDescription>
              {deleteTarget?.meta_template_id
                ? `"${deleteTarget.name}" will be deleted from Meta and from the CRM. This cannot be undone.`
                : `"${deleteTarget?.name}" will be deleted permanently from local drafts.`}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setDeleteTarget(null)}
              disabled={deleting}
            >
              Cancel
            </Button>
            <Button
              className="bg-red-600 hover:bg-red-700 text-white"
              disabled={deleting}
              onClick={() => void confirmDelete()}
            >
              {deleting ? (
                <>
                  <Loader2 className="size-3.5 animate-spin mr-1.5" /> Deleting…
                </>
              ) : (
                'Delete'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
