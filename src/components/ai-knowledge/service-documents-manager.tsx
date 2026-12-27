'use client';

import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  Plus,
  Search,
  CheckCircle2,
  FileText,
  Pencil,
  Trash2,
  Copy,
  Archive,
  RotateCcw,
  ArrowUp,
  ArrowDown,
  ArrowLeftRight,
  ExternalLink,
  AlertCircle,
  Loader2,
  Play,
  ShieldCheck,
  Clock,
  IndianRupee,
} from 'lucide-react';
import type { AiServiceRecord, ServiceDocumentItem } from '@/types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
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

interface ServiceDocumentsManagerProps {
  canEdit: boolean;
  services: AiServiceRecord[];
  loading: boolean;
  onRefresh: (includeArchived?: boolean) => Promise<void>;
  onTestInPlayground: (serviceId: string) => void;
}

type DocTargetList = 'mandatory_documents' | 'additional_documents';

const DEFAULT_FORM: Partial<AiServiceRecord> = {
  service_number: undefined,
  name_bn: '',
  name_en: '',
  category: 'Identity & Government Docs',
  short_description: '',
  mandatory_documents: [],
  additional_documents: [],
  special_instructions: '',
  eligibility: '',
  application_process: '',
  official_url: '',
  estimated_time: '',
  service_price: '',
  info_source: 'Admin Verified',
  needs_review: false,
  is_enabled: true,
};

export function ServiceDocumentsManager({
  canEdit,
  services,
  loading,
  onRefresh,
  onTestInPlayground,
}: ServiceDocumentsManagerProps) {
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'active' | 'disabled' | 'review' | 'archived' | 'all'>('active');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);

  // Full Service Create/Edit Modal
  const [serviceModalOpen, setServiceModalOpen] = useState(false);
  const [editingService, setEditingService] = useState<AiServiceRecord | null>(null);
  const [formState, setFormState] = useState<Partial<AiServiceRecord>>(DEFAULT_FORM);
  const [modalSaving, setModalSaving] = useState(false);

  // Single Document Add/Edit Modal
  const [docModalOpen, setDocModalOpen] = useState(false);
  const [docTargetList, setDocTargetList] = useState<DocTargetList>('mandatory_documents');
  const [editingDocIndex, setEditingDocIndex] = useState<number | null>(null);
  const [docForm, setDocForm] = useState<ServiceDocumentItem>({
    id: '',
    name_bn: '',
    name_en: '',
    note: '',
    needs_review: false,
    sort_order: 0,
  });

  // Delete Confirmation Modal
  const [confirmState, setConfirmState] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    onConfirm: () => Promise<void>;
  } | null>(null);
  const [confirmRunning, setConfirmRunning] = useState(false);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const s of services) {
      if (s.category?.trim()) set.add(s.category.trim());
    }
    return ['all', ...Array.from(set).sort()];
  }, [services]);

  const filteredServices = useMemo(() => {
    const q = search.trim().toLowerCase();
    return services.filter((s) => {
      if (statusFilter === 'active' && (s.is_archived || !s.is_enabled)) return false;
      if (statusFilter === 'disabled' && (s.is_archived || s.is_enabled)) return false;
      if (statusFilter === 'review' && (s.is_archived || !s.needs_review)) return false;
      if (statusFilter === 'archived' && !s.is_archived) return false;
      if (statusFilter === 'all' && s.is_archived) return false;

      if (categoryFilter !== 'all' && s.category !== categoryFilter) return false;
      if (!q) return true;

      const docText = [
        ...(s.mandatory_documents ?? []),
        ...(s.additional_documents ?? []),
      ]
        .map((d) => `${d.name_bn} ${d.name_en} ${d.note ?? ''}`)
        .join(' ');

      return `${s.service_number ?? ''} ${s.name_bn} ${s.name_en} ${s.category} ${s.short_description} ${docText}`
        .toLowerCase()
        .includes(q);
  });
  }, [services, search, categoryFilter, statusFilter]);

  const selectedService = useMemo(() => {
    if (selectedId) {
      const found = services.find((s) => s.id === selectedId);
      if (found) return found;
    }
    return filteredServices[0] ?? services[0] ?? null;
  }, [selectedId, services, filteredServices]);

  const handleStatusChange = async (
    next: 'active' | 'disabled' | 'review' | 'archived' | 'all',
  ) => {
    setStatusFilter(next);
    await onRefresh(next === 'archived');
  };

  const patchService = async (
    serviceId: string,
    payload: Record<string, unknown>,
    successMsg?: string,
  ) => {
    setSavingId(serviceId);
    try {
      const res = await fetch(`/api/ai/service-documents/${serviceId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? 'Failed to update service');
        return null;
      }
      if (successMsg) toast.success(successMsg);
      await onRefresh(statusFilter === 'archived');
      return data as AiServiceRecord;
    } catch {
      toast.error('Network error while saving service');
      return null;
    } finally {
      setSavingId(null);
    }
  };

  const openCreateModal = () => {
    setEditingService(null);
    setFormState({
      ...DEFAULT_FORM,
      service_number:
        services.reduce((m, s) => Math.max(m, s.service_number ?? 0), 0) + 1,
    });
    setServiceModalOpen(true);
  };

  const openEditModal = (svc: AiServiceRecord) => {
    setEditingService(svc);
    setFormState({ ...svc });
    setServiceModalOpen(true);
  };

  const saveServiceModal = async () => {
    if (!formState.name_bn?.trim() && !formState.name_en?.trim()) {
      toast.error('Service Name (Bengali or English) is required');
      return;
    }
    setModalSaving(true);
    try {
      const isEdit = Boolean(editingService);
      const res = await fetch(
        isEdit
          ? `/api/ai/service-documents/${editingService!.id}`
          : '/api/ai/service-documents',
        {
          method: isEdit ? 'PATCH' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(formState),
        },
      );
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? 'Failed to save service');
        return;
      }
      toast.success(isEdit ? 'Service updated cleanly' : 'New service added to Knowledge Base');
      setServiceModalOpen(false);
      setSelectedId(data.id);
      await onRefresh(statusFilter === 'archived');
    } catch {
      toast.error('Error saving service');
    } finally {
      setModalSaving(false);
    }
  };

  const handleDuplicate = async (svc: AiServiceRecord) => {
    const duplicated = await patchService(
      svc.id,
      { action: 'duplicate' },
      `Duplicated "${svc.name_bn}" as a new service draft`,
    );
    if (duplicated) setSelectedId(duplicated.id);
  };

  // Document-level quick operations
  const openAddDoc = (list: DocTargetList) => {
    setDocTargetList(list);
    setEditingDocIndex(null);
    setDocForm({
      id: `doc-${Date.now()}`,
      name_bn: '',
      name_en: '',
      note: '',
      needs_review: false,
      sort_order: 0,
    });
    setDocModalOpen(true);
  };

  const openEditDoc = (list: DocTargetList, idx: number, item: ServiceDocumentItem) => {
    setDocTargetList(list);
    setEditingDocIndex(idx);
    setDocForm({ ...item });
    setDocModalOpen(true);
  };

  const saveDocModal = async () => {
    if (!selectedService) return;
    if (!docForm.name_bn.trim() && !docForm.name_en.trim()) {
      toast.error('Enter document name in Bengali or English');
      return;
    }
    const cleanDoc: ServiceDocumentItem = {
      ...docForm,
      id: docForm.id || `doc-${Date.now()}`,
      name_bn: (docForm.name_bn || docForm.name_en).trim(),
      name_en: (docForm.name_en || docForm.name_bn).trim(),
      note: (docForm.note ?? '').trim(),
    };
    const currentList = [...(selectedService[docTargetList] ?? [])];
    if (editingDocIndex !== null && currentList[editingDocIndex]) {
      currentList[editingDocIndex] = cleanDoc;
    } else {
      currentList.push(cleanDoc);
    }
    const ok = await patchService(
      selectedService.id,
      { [docTargetList]: currentList },
      editingDocIndex !== null ? 'Document updated' : 'Document added',
    );
    if (ok) setDocModalOpen(false);
  };

  const moveDocOrder = async (
    list: DocTargetList,
    idx: number,
    direction: -1 | 1,
  ) => {
    if (!selectedService) return;
    const arr = [...(selectedService[list] ?? [])];
    const target = idx + direction;
    if (target < 0 || target >= arr.length) return;
    [arr[idx], arr[target]] = [arr[target], arr[idx]];
    await patchService(selectedService.id, { [list]: arr });
  };

  const moveDocBetweenLists = async (
    fromList: DocTargetList,
    idx: number,
  ) => {
    if (!selectedService) return;
    const toList: DocTargetList =
      fromList === 'mandatory_documents'
        ? 'additional_documents'
        : 'mandatory_documents';
    const source = [...(selectedService[fromList] ?? [])];
    const dest = [...(selectedService[toList] ?? [])];
    const [moved] = source.splice(idx, 1);
    if (!moved) return;
    dest.push(moved);
    await patchService(
      selectedService.id,
      {
        [fromList]: source,
        [toList]: dest,
      },
      `Moved "${moved.name_bn}" to ${
        toList === 'mandatory_documents' ? 'Mandatory (✅)' : 'Additional (-)'
      }`,
    );
  };

  const requestDeleteDoc = (list: DocTargetList, idx: number, item: ServiceDocumentItem) => {
    if (!selectedService) return;
    setConfirmState({
      title: 'Remove Document Requirement?',
      description: `Are you sure you want to remove "${item.name_bn} (${item.name_en})" from ${selectedService.name_bn}? You can restore previous versions later from Version History.`,
      confirmLabel: 'Remove Document',
      onConfirm: async () => {
        const nextArr = (selectedService[list] ?? []).filter((_, i) => i !== idx);
        await patchService(
          selectedService.id,
          { [list]: nextArr },
          `Removed "${item.name_bn}"`,
        );
      },
    });
  };

  const requestArchiveOrDeleteService = (svc: AiServiceRecord, permanent: boolean) => {
    setConfirmState({
      title: permanent ? 'Permanently Delete Service?' : 'Archive Service?',
      description: permanent
        ? `Permanently delete "${svc.name_bn} (${svc.name_en})"? Audit history snapshots will still allow rollback.`
        : `Archive "${svc.name_bn} (${svc.name_en})"? Archived services stop appearing to customers but stay recoverable.`,
      confirmLabel: permanent ? 'Delete Permanently' : 'Archive Service',
      onConfirm: async () => {
        const res = await fetch(
          `/api/ai/service-documents/${svc.id}${permanent ? '?permanent=true' : ''}`,
          { method: 'DELETE' },
        );
        const data = await res.json();
        if (!res.ok) {
          toast.error(data.error ?? 'Operation failed');
          return;
        }
        toast.success(permanent ? 'Service deleted' : 'Service archived');
        if (selectedId === svc.id) setSelectedId(null);
        await onRefresh(statusFilter === 'archived');
      },
    });
  };

  return (
    <div className="space-y-4">
      {/* Filter & Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search className="absolute left-2.5 top-2.5 size-3.5 text-muted-foreground" />
            <Input
              placeholder="Search services or documents (e.g. Voter, আধার, PAN)..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-8 h-8 text-xs"
            />
          </div>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="h-8 rounded-md border border-input bg-background px-2.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
          >
            {categories.map((c) => (
              <option key={c} value={c}>
                {c === 'all' ? 'All Categories' : c}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) =>
              handleStatusChange(
                e.target.value as 'active' | 'disabled' | 'review' | 'archived' | 'all',
              )
            }
            className="h-8 rounded-md border border-input bg-background px-2.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
          >
            <option value="active">Enabled Services</option>
            <option value="all">All Active + Disabled</option>
            <option value="review">Needs Review</option>
            <option value="disabled">Disabled Only</option>
            <option value="archived">Archived</option>
          </select>
        </div>

        {canEdit && (
          <Button
            type="button"
            size="sm"
            onClick={openCreateModal}
            className="gap-1.5 text-xs bg-primary text-primary-foreground hover:bg-primary/90"
          >
            <Plus className="size-3.5" />
            Add New Service
          </Button>
        )}
      </div>

      {loading ? (
        <div className="flex items-center justify-center gap-2 py-12 text-xs text-muted-foreground">
          <Loader2 className="size-4 animate-spin" />
          Loading Service Documents catalog...
        </div>
      ) : services.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border p-8 text-center text-xs text-muted-foreground">
          No service records found. Click &quot;Add New Service&quot; to create one.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[330px_1fr]">
          {/* Left Master List */}
          <div className="rounded-xl border border-border/80 bg-background/50 overflow-hidden flex flex-col max-h-[760px]">
            <div className="border-b border-border/60 bg-muted/30 px-3 py-2 flex items-center justify-between text-[11px] text-muted-foreground">
              <span className="font-medium">
                Showing {filteredServices.length} service{filteredServices.length === 1 ? '' : 's'}
              </span>
              <span>DB-Synced</span>
            </div>
            <div className="divide-y divide-border/50 overflow-y-auto flex-1">
              {filteredServices.length === 0 ? (
                <div className="p-6 text-center text-xs text-muted-foreground">
                  No services match your filter.
                </div>
              ) : (
                filteredServices.map((svc) => {
                  const isSelected = selectedService?.id === svc.id;
                  const mandCount = svc.mandatory_documents?.length ?? 0;
                  const addCount = svc.additional_documents?.length ?? 0;
                  return (
                    <button
                      key={svc.id}
                      type="button"
                      onClick={() => setSelectedId(svc.id)}
                      className={`w-full text-left px-3 py-2.5 transition-colors hover:bg-muted/40 ${
                        isSelected
                          ? 'bg-primary/10 border-l-2 border-l-primary'
                          : ''
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {svc.service_number !== null && (
                              <span className="inline-flex h-4 min-w-[22px] items-center justify-center rounded bg-muted px-1 font-mono text-[10px] font-semibold text-foreground">
                                {String(svc.service_number).padStart(2, '0')}
                              </span>
                            )}
                            <span className="text-xs font-semibold text-foreground truncate">
                              {svc.name_bn}
                            </span>
                          </div>
                          {svc.name_en && svc.name_en !== svc.name_bn && (
                            <p className="text-[11px] text-muted-foreground truncate mt-0.5">
                              {svc.name_en}
                            </p>
                          )}
                        </div>
                        <div className="flex flex-col items-end gap-1 shrink-0">
                          {!svc.is_enabled && (
                            <Badge variant="outline" className="text-[9px] px-1.5 py-0 border-muted-foreground/40 text-muted-foreground">
                              Off
                            </Badge>
                          )}
                          {svc.needs_review && (
                            <Badge variant="outline" className="text-[9px] px-1.5 py-0 border-amber-500/40 bg-amber-500/10 text-amber-400">
                              Review
                            </Badge>
                          )}
                        </div>
                      </div>
                      <div className="mt-1.5 flex items-center gap-2 text-[10px]">
                        <span className="text-emerald-500 font-medium">✅ {mandCount} Mandatory</span>
                        <span className="text-muted-foreground">•</span>
                        <span className="text-sky-400 font-medium">📄 {addCount} Additional</span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Right Detail & Editor */}
          {selectedService ? (
            <div className="rounded-xl border border-border/80 bg-background/40 p-4 space-y-5">
              {/* Header + Action Buttons */}
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border/60 pb-3.5">
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    {selectedService.service_number !== null && (
                      <Badge className="font-mono text-[11px] bg-primary/15 text-primary border-primary/30" variant="outline">
                        #{String(selectedService.service_number).padStart(2, '0')}
                      </Badge>
                    )}
                    <h3 className="text-base font-bold text-foreground">
                      {selectedService.name_bn}
                    </h3>
                    {selectedService.name_en !== selectedService.name_bn && (
                      <span className="text-xs text-muted-foreground">
                        ({selectedService.name_en})
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                    <Badge variant="outline" className="text-[10px]">
                      {selectedService.category}
                    </Badge>
                    <span>v{selectedService.version}</span>
                    {selectedService.last_verified_at && (
                      <span>
                        • Verified{' '}
                        {new Date(selectedService.last_verified_at).toLocaleDateString()}
                      </span>
                    )}
                    {selectedService.info_source && (
                      <span>• Source: {selectedService.info_source}</span>
                    )}
                  </div>
                  {selectedService.short_description && (
                    <p className="text-xs text-muted-foreground pt-1">
                      {selectedService.short_description}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => onTestInPlayground(selectedService.id)}
                    className="h-7 gap-1 text-[11px] border-purple-500/40 text-purple-400 hover:bg-purple-500/10"
                  >
                    <Play className="size-3" />
                    Test in Playground
                  </Button>

                  {canEdit && (
                    <>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => openEditModal(selectedService)}
                        className="h-7 gap-1 text-[11px]"
                      >
                        <Pencil className="size-3" />
                        Edit All Fields
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => handleDuplicate(selectedService)}
                        disabled={savingId === selectedService.id}
                        className="h-7 gap-1 text-[11px]"
                      >
                        <Copy className="size-3" />
                        Duplicate
                      </Button>
                      {selectedService.is_archived ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            patchService(
                              selectedService.id,
                              { is_archived: false, is_enabled: true },
                              'Service restored cleanly',
                            )
                          }
                          className="h-7 gap-1 text-[11px] text-emerald-400 border-emerald-500/40"
                        >
                          <RotateCcw className="size-3" />
                          Restore
                        </Button>
                      ) : (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => requestArchiveOrDeleteService(selectedService, false)}
                          className="h-7 gap-1 text-[11px] text-amber-400 border-amber-500/30"
                        >
                          <Archive className="size-3" />
                          Archive
                        </Button>
                      )}
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => requestArchiveOrDeleteService(selectedService, true)}
                        className="h-7 px-2 text-destructive hover:bg-destructive/10"
                        title="Delete Permanently"
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </>
                  )}
                </div>
              </div>

              {/* Quick Enable / Review Toggles */}
              {canEdit && !selectedService.is_archived && (
                <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-border/60 bg-muted/20 px-3 py-2 text-xs">
                  <div className="flex items-center gap-2">
                    <Switch
                      checked={selectedService.is_enabled}
                      onCheckedChange={(val) =>
                        patchService(
                          selectedService.id,
                          { is_enabled: val },
                          val ? 'Service enabled for AI' : 'Service paused',
                        )
                      }
                    />
                    <span className="font-medium">
                      {selectedService.is_enabled
                        ? 'Enabled (AI uses this record live)'
                        : 'Disabled (Hidden from customer AI replies)'}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Switch
                      checked={selectedService.needs_review}
                      onCheckedChange={(val) =>
                        patchService(selectedService.id, { needs_review: val })
                      }
                    />
                    <span className="text-[11px] text-muted-foreground">
                      Mark for Verification Review
                    </span>
                  </div>
                </div>
              )}

              {/* TWO SEPARATED DOCUMENT CATEGORIES */}
              <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
                {/* A. Mandatory Documents */}
                <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/[0.04] p-3.5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h4 className="text-xs font-bold text-emerald-500 flex items-center gap-1.5">
                        <CheckCircle2 className="size-4" />
                        📌 জরুরি ডকুমেন্ট (Mandatory Documents)
                      </h4>
                      <p className="text-[11px] text-muted-foreground">
                        Strictly required for every application. Shown with ✅ checkmarks.
                      </p>
                    </div>
                    {canEdit && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => openAddDoc('mandatory_documents')}
                        className="h-7 gap-1 text-[11px] border-emerald-500/40 text-emerald-500 hover:bg-emerald-500/10"
                      >
                        <Plus className="size-3" />
                        Add Mandatory
                      </Button>
                    )}
                  </div>

                  <div className="space-y-2">
                    {(selectedService.mandatory_documents ?? []).length === 0 ? (
                      <div className="rounded-lg border border-dashed border-emerald-500/30 p-4 text-center text-[11px] text-muted-foreground">
                        No mandatory documents configured yet.
                      </div>
                    ) : (
                      (selectedService.mandatory_documents ?? []).map((item, idx, arr) => (
                        <div
                          key={item.id || idx}
                          className="rounded-lg border border-border/70 bg-background/80 p-2.5 flex items-start justify-between gap-2"
                        >
                          <div className="flex items-start gap-2 min-w-0">
                            <span className="text-sm leading-tight shrink-0" aria-hidden>
                              ✅
                            </span>
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-foreground">
                                {item.name_bn}
                              </div>
                              {item.name_en && item.name_en !== item.name_bn && (
                                <div className="text-[11px] text-muted-foreground">
                                  {item.name_en}
                                </div>
                              )}
                              {item.note && (
                                <div className="text-[10px] text-muted-foreground mt-0.5">
                                  {item.note}
                                </div>
                              )}
                              {item.needs_review && (
                                <Badge variant="outline" className="mt-1 text-[9px] border-amber-500/40 text-amber-400">
                                  Needs Verification
                                </Badge>
                              )}
                            </div>
                          </div>

                          {canEdit && (
                            <div className="flex items-center gap-0.5 shrink-0">
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                className="size-6"
                                disabled={idx === 0 || savingId === selectedService.id}
                                onClick={() => moveDocOrder('mandatory_documents', idx, -1)}
                                title="Move Up"
                              >
                                <ArrowUp className="size-3" />
                              </Button>
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                className="size-6"
                                disabled={idx === arr.length - 1 || savingId === selectedService.id}
                                onClick={() => moveDocOrder('mandatory_documents', idx, 1)}
                                title="Move Down"
                              >
                                <ArrowDown className="size-3" />
                              </Button>
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                className="size-6 text-sky-400"
                                disabled={savingId === selectedService.id}
                                onClick={() => moveDocBetweenLists('mandatory_documents', idx)}
                                title="Move to Additional Documents"
                              >
                                <ArrowLeftRight className="size-3" />
                              </Button>
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                className="size-6"
                                onClick={() => openEditDoc('mandatory_documents', idx, item)}
                                title="Edit Document"
                              >
                                <Pencil className="size-3" />
                              </Button>
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                className="size-6 text-destructive"
                                onClick={() => requestDeleteDoc('mandatory_documents', idx, item)}
                                title="Delete Document"
                              >
                                <Trash2 className="size-3" />
                              </Button>
                            </div>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </div>

                {/* B. Additional / Conditional Documents */}
                <div className="rounded-xl border border-sky-500/30 bg-sky-500/[0.04] p-3.5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h4 className="text-xs font-bold text-sky-400 flex items-center gap-1.5">
                        <FileText className="size-4" />
                        📄 অতিরিক্ত ডকুমেন্ট (প্রয়োজন অনুযায়ী)
                      </h4>
                      <p className="text-[11px] text-muted-foreground">
                        Optional / case-dependent documents. Never presented as compulsory.
                      </p>
                    </div>
                    {canEdit && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => openAddDoc('additional_documents')}
                        className="h-7 gap-1 text-[11px] border-sky-500/40 text-sky-400 hover:bg-sky-500/10"
                      >
                        <Plus className="size-3" />
                        Add Additional
                      </Button>
                    )}
                  </div>

                  <div className="space-y-2">
                    {(selectedService.additional_documents ?? []).length === 0 ? (
                      <div className="rounded-lg border border-dashed border-sky-500/30 p-4 text-center text-[11px] text-muted-foreground">
                        No additional/conditional documents listed.
                      </div>
                    ) : (
                      (selectedService.additional_documents ?? []).map((item, idx, arr) => (
                        <div
                          key={item.id || idx}
                          className="rounded-lg border border-border/70 bg-background/80 p-2.5 flex items-start justify-between gap-2"
                        >
                          <div className="flex items-start gap-2 min-w-0">
                            <span className="text-sm font-bold text-sky-400 leading-tight shrink-0 px-1">
                              -
                            </span>
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-foreground">
                                {item.name_bn}
                              </div>
                              {item.name_en && item.name_en !== item.name_bn && (
                                <div className="text-[11px] text-muted-foreground">
                                  {item.name_en}
                                </div>
                              )}
                              {item.note && (
                                <div className="text-[10px] text-muted-foreground mt-0.5">
                                  {item.note}
                                </div>
                              )}
                              {item.needs_review && (
                                <Badge variant="outline" className="mt-1 text-[9px] border-amber-500/40 text-amber-400">
                                  Conditional / Review
                                </Badge>
                              )}
                            </div>
                          </div>

                          {canEdit && (
                            <div className="flex items-center gap-0.5 shrink-0">
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                className="size-6"
                                disabled={idx === 0 || savingId === selectedService.id}
                                onClick={() => moveDocOrder('additional_documents', idx, -1)}
                                title="Move Up"
                              >
                                <ArrowUp className="size-3" />
                              </Button>
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                className="size-6"
                                disabled={idx === arr.length - 1 || savingId === selectedService.id}
                                onClick={() => moveDocOrder('additional_documents', idx, 1)}
                                title="Move Down"
                              >
                                <ArrowDown className="size-3" />
                              </Button>
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                className="size-6 text-emerald-500"
                                disabled={savingId === selectedService.id}
                                onClick={() => moveDocBetweenLists('additional_documents', idx)}
                                title="Promote to Mandatory Documents (✅)"
                              >
                                <ArrowLeftRight className="size-3" />
                              </Button>
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                className="size-6"
                                onClick={() => openEditDoc('additional_documents', idx, item)}
                                title="Edit Document"
                              >
                                <Pencil className="size-3" />
                              </Button>
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                className="size-6 text-destructive"
                                onClick={() => requestDeleteDoc('additional_documents', idx, item)}
                                title="Delete Document"
                              >
                                <Trash2 className="size-3" />
                              </Button>
                            </div>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>

              {/* Service Metadata & Process Details */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 rounded-xl border border-border/70 bg-muted/20 p-3.5 text-xs">
                <div className="space-y-1">
                  <div className="text-[11px] font-semibold text-muted-foreground flex items-center gap-1">
                    <AlertCircle className="size-3 text-amber-400" />
                    Special Instructions
                  </div>
                  <p className="text-foreground/90 whitespace-pre-wrap">
                    {selectedService.special_instructions || '—'}
                  </p>
                </div>

                <div className="space-y-1">
                  <div className="text-[11px] font-semibold text-muted-foreground flex items-center gap-1">
                    <ShieldCheck className="size-3 text-emerald-400" />
                    Eligibility Requirements
                  </div>
                  <p className="text-foreground/90 whitespace-pre-wrap">
                    {selectedService.eligibility || '—'}
                  </p>
                </div>

                <div className="space-y-1">
                  <div className="text-[11px] font-semibold text-muted-foreground">
                    Application Process
                  </div>
                  <p className="text-foreground/90 whitespace-pre-wrap">
                    {selectedService.application_process || '—'}
                  </p>
                </div>

                <div className="space-y-2">
                  <div className="flex flex-wrap gap-3">
                    <div>
                      <div className="text-[11px] font-semibold text-muted-foreground flex items-center gap-1">
                        <IndianRupee className="size-3" /> Service Price
                      </div>
                      <p className="font-medium">
                        {selectedService.service_price || 'Not configured (AI will not guess)'}
                      </p>
                    </div>
                    <div>
                      <div className="text-[11px] font-semibold text-muted-foreground flex items-center gap-1">
                        <Clock className="size-3" /> Estimated Time
                      </div>
                      <p className="font-medium">
                        {selectedService.estimated_time || 'Not set'}
                      </p>
                    </div>
                  </div>
                  {selectedService.official_url && (
                    <a
                      href={selectedService.official_url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline"
                    >
                      <ExternalLink className="size-3" />
                      {selectedService.official_url}
                    </a>
                  )}
                </div>
              </div>
            </div>
          ) : null}
        </div>
      )}

      {/* Full Service Add/Edit Dialog */}
      <Dialog open={serviceModalOpen} onOpenChange={setServiceModalOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {editingService ? `Edit Service: ${editingService.name_bn}` : 'Add New Service'}
            </DialogTitle>
            <DialogDescription>
              All fields save dynamically to the database and sync immediately with AI Playground & WhatsApp Priya.
            </DialogDescription>
          </DialogHeader>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 py-2 text-xs">
            <div>
              <Label className="text-xs">Service Name (Bengali) *</Label>
              <Input
                value={formState.name_bn ?? ''}
                onChange={(e) => setFormState((f) => ({ ...f, name_bn: e.target.value }))}
                placeholder="যেমন: নতুন ভোটার কার্ড"
                className="mt-1 text-xs"
              />
            </div>
            <div>
              <Label className="text-xs">Service Name (English) *</Label>
              <Input
                value={formState.name_en ?? ''}
                onChange={(e) => setFormState((f) => ({ ...f, name_en: e.target.value }))}
                placeholder="e.g. New Voter Card"
                className="mt-1 text-xs"
              />
            </div>
            <div>
              <Label className="text-xs">Service Category</Label>
              <Input
                value={formState.category ?? ''}
                onChange={(e) => setFormState((f) => ({ ...f, category: e.target.value }))}
                placeholder="e.g. Identity & Government Docs"
                className="mt-1 text-xs"
              />
            </div>
            <div>
              <Label className="text-xs">Service Menu Number</Label>
              <Input
                type="number"
                value={formState.service_number ?? ''}
                onChange={(e) =>
                  setFormState((f) => ({
                    ...f,
                    service_number: e.target.value ? Number(e.target.value) : null,
                  }))
                }
                className="mt-1 text-xs"
              />
            </div>
            <div className="sm:col-span-2">
              <Label className="text-xs">Short Description</Label>
              <Textarea
                rows={2}
                value={formState.short_description ?? ''}
                onChange={(e) =>
                  setFormState((f) => ({ ...f, short_description: e.target.value }))
                }
                className="mt-1 text-xs"
              />
            </div>
            <div className="sm:col-span-2">
              <Label className="text-xs">Special Instructions</Label>
              <Textarea
                rows={2}
                value={formState.special_instructions ?? ''}
                onChange={(e) =>
                  setFormState((f) => ({ ...f, special_instructions: e.target.value }))
                }
                className="mt-1 text-xs"
              />
            </div>
            <div>
              <Label className="text-xs">Eligibility Requirements</Label>
              <Textarea
                rows={2}
                value={formState.eligibility ?? ''}
                onChange={(e) =>
                  setFormState((f) => ({ ...f, eligibility: e.target.value }))
                }
                className="mt-1 text-xs"
              />
            </div>
            <div>
              <Label className="text-xs">Application Process</Label>
              <Textarea
                rows={2}
                value={formState.application_process ?? ''}
                onChange={(e) =>
                  setFormState((f) => ({ ...f, application_process: e.target.value }))
                }
                className="mt-1 text-xs"
              />
            </div>
            <div>
              <Label className="text-xs">Official Portal URL</Label>
              <Input
                value={formState.official_url ?? ''}
                onChange={(e) => setFormState((f) => ({ ...f, official_url: e.target.value }))}
                placeholder="https://..."
                className="mt-1 text-xs"
              />
            </div>
            <div>
              <Label className="text-xs">Information Source / Reference</Label>
              <Input
                value={formState.info_source ?? ''}
                onChange={(e) => setFormState((f) => ({ ...f, info_source: e.target.value }))}
                placeholder="e.g. Official Portal Guidelines"
                className="mt-1 text-xs"
              />
            </div>
            <div>
              <Label className="text-xs">Verified Service Price (Leave blank if variable)</Label>
              <Input
                value={formState.service_price ?? ''}
                onChange={(e) => setFormState((f) => ({ ...f, service_price: e.target.value }))}
                placeholder="e.g. ₹150 (or leave empty)"
                className="mt-1 text-xs"
              />
            </div>
            <div>
              <Label className="text-xs">Estimated Processing Time (Only if verified)</Label>
              <Input
                value={formState.estimated_time ?? ''}
                onChange={(e) => setFormState((f) => ({ ...f, estimated_time: e.target.value }))}
                placeholder="Leave blank if portal-dependent"
                className="mt-1 text-xs"
              />
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setServiceModalOpen(false)}>
              Cancel
            </Button>
            <Button size="sm" onClick={saveServiceModal} disabled={modalSaving}>
              {modalSaving && <Loader2 className="size-3.5 animate-spin mr-1.5" />}
              Save Service
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Document Add/Edit Dialog */}
      <Dialog open={docModalOpen} onOpenChange={setDocModalOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {editingDocIndex !== null ? 'Edit Document' : 'Add Document'}{' '}
              ({docTargetList === 'mandatory_documents' ? 'Mandatory ✅' : 'Additional -'})
            </DialogTitle>
            <DialogDescription>
              Provide clear Bengali & English names plus an optional helpful note for customers.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-2 text-xs">
            <div>
              <Label className="text-xs">Document Name (Bengali) *</Label>
              <Input
                value={docForm.name_bn}
                onChange={(e) => setDocForm((d) => ({ ...d, name_bn: e.target.value }))}
                placeholder="যেমন: শিক্ষাগত যোগ্যতার প্রমাণপত্র"
                className="mt-1 text-xs"
              />
            </div>
            <div>
              <Label className="text-xs">Document Name (English)</Label>
              <Input
                value={docForm.name_en}
                onChange={(e) => setDocForm((d) => ({ ...d, name_en: e.target.value }))}
                placeholder="e.g. Educational Qualification Proof"
                className="mt-1 text-xs"
              />
            </div>
            <div>
              <Label className="text-xs">Explanation / Condition Note</Label>
              <Input
                value={docForm.note ?? ''}
                onChange={(e) => setDocForm((d) => ({ ...d, note: e.target.value }))}
                placeholder="যেমন: প্রযোজ্য ক্ষেত্রে / মূল কপি সাথে রাখবেন"
                className="mt-1 text-xs"
              />
            </div>
            <div className="flex items-center justify-between rounded-lg border border-border p-2.5">
              <div>
                <div className="font-medium">Mark as Needs Review / Uncertain</div>
                <div className="text-[11px] text-muted-foreground">
                  Flags AI to mention portal-dependent verification.
                </div>
              </div>
              <Switch
                checked={Boolean(docForm.needs_review)}
                onCheckedChange={(v) => setDocForm((d) => ({ ...d, needs_review: v }))}
              />
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setDocModalOpen(false)}>
              Cancel
            </Button>
            <Button size="sm" onClick={saveDocModal}>
              Save Document
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Confirmation Dialog */}
      <Dialog open={Boolean(confirmState)} onOpenChange={(o) => !o && setConfirmState(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{confirmState?.title}</DialogTitle>
            <DialogDescription>{confirmState?.description}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setConfirmState(null)}
              disabled={confirmRunning}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              size="sm"
              disabled={confirmRunning}
              onClick={async () => {
                if (!confirmState) return;
                setConfirmRunning(true);
                try {
                  await confirmState.onConfirm();
                } finally {
                  setConfirmRunning(false);
                  setConfirmState(null);
                }
              }}
            >
              {confirmRunning && <Loader2 className="size-3.5 animate-spin mr-1.5" />}
              {confirmState?.confirmLabel}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
