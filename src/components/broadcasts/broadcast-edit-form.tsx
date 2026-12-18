'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  ArrowLeft,
  Calendar,
  Copy,
  Eye,
  ImageIcon,
  Info,
  Loader2,
  Save,
  Send,
} from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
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
import { Step2SelectAudience } from '@/components/broadcasts/step2-select-audience';
import { type AudienceConfig } from '@/lib/broadcast-audience';
import {
  getBroadcastStatus,
  resolveEffectiveBroadcastStatus,
} from '@/lib/broadcast-status';
import {
  buildDuplicateBroadcastName,
  getBroadcastEditCapabilities,
  validateScheduleTimestamp,
} from '@/lib/whatsapp/broadcast-management-rules';
import { type VariableMapping } from '@/lib/whatsapp/broadcast-variables';
import { extractTemplateVariables } from '@/lib/whatsapp/template-validators';
import type { Broadcast, CustomField, MessageTemplate } from '@/types';
import { cn } from '@/lib/utils';

interface BroadcastEditFormProps {
  initialBroadcast: Broadcast;
  approvedTemplates: MessageTemplate[];
  customFields: CustomField[];
}

const CONTACT_FIELD_OPTIONS = [
  { value: 'name', label: 'Contact Name' },
  { value: 'phone', label: 'Phone Number' },
  { value: 'email', label: 'Email Address' },
  { value: 'address', label: 'Address' },
];

function toLocalDatetimeInputValue(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const tzOffsetMs = d.getTimezoneOffset() * 60_000;
  return new Date(d.getTime() - tzOffsetMs).toISOString().slice(0, 16);
}

export function BroadcastEditForm({
  initialBroadcast,
  approvedTemplates,
  customFields,
}: BroadcastEditFormProps) {
  const router = useRouter();
  const capabilities = useMemo(
    () => getBroadcastEditCapabilities(initialBroadcast),
    [initialBroadcast],
  );
  const effectiveStatus = resolveEffectiveBroadcastStatus(initialBroadcast);
  const statusDisplay = getBroadcastStatus(effectiveStatus);

  const [name, setName] = useState(initialBroadcast.name);

  // Match selected template by name + language, falling back to first matching name
  const [selectedTemplateKey, setSelectedTemplateKey] = useState(() => {
    const exact = approvedTemplates.find(
      (t) =>
        t.name === initialBroadcast.template_name &&
        t.language === initialBroadcast.template_language,
    );
    const byName = approvedTemplates.find(
      (t) => t.name === initialBroadcast.template_name,
    );
    const found = exact ?? byName;
    return found ? `${found.name}::${found.language}` : '';
  });

  const selectedTemplate = useMemo(() => {
    if (!selectedTemplateKey) return null;
    const [tplName, tplLang] = selectedTemplateKey.split('::');
    return (
      approvedTemplates.find(
        (t) => t.name === tplName && t.language === tplLang,
      ) ?? null
    );
  }, [approvedTemplates, selectedTemplateKey]);

  const [variables, setVariables] = useState<Record<string, VariableMapping>>(
    () =>
      (initialBroadcast.template_variables ?? {}) as Record<
        string,
        VariableMapping
      >,
  );

  const [headerMediaUrl, setHeaderMediaUrl] = useState(
    initialBroadcast.header_media_url ?? '',
  );

  const [audience, setAudience] = useState<AudienceConfig>(() => {
    const raw = initialBroadcast.audience_filter as
      | Partial<AudienceConfig>
      | undefined;
    if (raw && typeof raw === 'object' && raw.type) {
      return {
        type: raw.type,
        tagIds: Array.isArray(raw.tagIds) ? raw.tagIds : [],
        tagMatchMode: raw.tagMatchMode,
        customField: raw.customField,
        customFields: raw.customFields,
        customFieldMatchMode: raw.customFieldMatchMode,
        excludeTagIds: Array.isArray(raw.excludeTagIds)
          ? raw.excludeTagIds
          : [],
        csvContacts: Array.isArray(raw.csvContacts) ? raw.csvContacts : [],
        manualContacts: Array.isArray(raw.manualContacts)
          ? raw.manualContacts
          : [],
      };
    }
    return { type: 'all' };
  });

  const [scheduleMode, setScheduleMode] = useState<'draft' | 'scheduled'>(
    initialBroadcast.status === 'scheduled' ? 'scheduled' : 'draft',
  );
  const [scheduledLocal, setScheduledLocal] = useState(() =>
    toLocalDatetimeInputValue(initialBroadcast.scheduled_at),
  );

  const [saving, setSaving] = useState(false);
  const [copying, setCopying] = useState(false);
  const [launching, setLaunching] = useState(false);
  const [confirmLaunchOpen, setConfirmLaunchOpen] = useState(false);

  const templateVariableKeys = useMemo(() => {
    if (!selectedTemplate) {
      return Object.keys(variables).sort((a, b) => Number(a) - Number(b));
    }
    const keys = extractTemplateVariables(selectedTemplate.body_text);
    const headerKeys =
      selectedTemplate.header_type === 'text' && selectedTemplate.header_content
        ? extractTemplateVariables(selectedTemplate.header_content)
        : [];
    return [...new Set([...keys, ...headerKeys])].sort(
      (a, b) => Number(a) - Number(b),
    );
  }, [selectedTemplate, variables]);

  const needsMediaHeader = Boolean(
    selectedTemplate &&
      ['image', 'video', 'document'].includes(
        selectedTemplate.header_type ?? '',
      ),
  );

  const previewBody = useMemo(() => {
    const bodyText = selectedTemplate?.body_text ?? '';
    if (!bodyText) return '';
    return bodyText.replace(/\{\{([^}]+)\}\}/g, (_match, rawKey) => {
      const key = String(rawKey).trim();
      const mapping = variables[key];
      if (!mapping) return `{{${key}}}`;
      if (mapping.type === 'static') {
        return mapping.value || `{{${key}}}`;
      }
      if (mapping.type === 'field') {
        const sampleByField: Record<string, string> = {
          name: 'Suman Mandal',
          phone: '+91 98765 43210',
          email: 'customer@example.com',
          address: 'Satyanarayanpur Bazar',
        };
        return sampleByField[mapping.value] ?? `[${mapping.value}]`;
      }
      const cf = customFields.find((f) => f.id === mapping.value);
      return cf ? `[${cf.field_name}]` : `[Custom Field]`;
    });
  }, [selectedTemplate, variables, customFields]);

  function updateVariableMapping(key: string, next: VariableMapping) {
    setVariables((prev) => ({
      ...prev,
      [key]: next,
    }));
  }

  async function saveChanges(redirectToDetails = false): Promise<boolean> {
    if (!name.trim()) {
      toast.error('Broadcast name cannot be empty.');
      return false;
    }

    if (capabilities.canEditCampaignContent && scheduleMode === 'scheduled') {
      const check = validateScheduleTimestamp(scheduledLocal);
      if (!check.valid || !check.iso) {
        toast.error(
          check.valid
            ? 'Select a valid future schedule date and time.'
            : check.error,
        );
        return false;
      }
    }

    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        name: name.trim(),
      };

      if (capabilities.canEditCampaignContent) {
        if (!selectedTemplate) {
          toast.error('Please select an approved WhatsApp template.');
          return false;
        }
        payload.template_name = selectedTemplate.name;
        payload.template_language = selectedTemplate.language;
        payload.template_variables = variables;
        payload.header_media_url = headerMediaUrl.trim() || null;
        payload.audience_filter = audience;
        payload.status = scheduleMode;
        payload.scheduled_at =
          scheduleMode === 'scheduled'
            ? new Date(scheduledLocal).toISOString()
            : null;
      }

      const res = await fetch(
        `/api/whatsapp/broadcast/${initialBroadcast.id}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || 'Failed to save broadcast changes');
        return false;
      }

      toast.success(
        capabilities.canEditCampaignContent
          ? 'Broadcast updated successfully.'
          : 'Campaign name updated.',
      );
      if (redirectToDetails) {
        router.push(`/broadcasts/${initialBroadcast.id}`);
        router.refresh();
      }
      return true;
    } catch {
      toast.error('Network error while saving broadcast');
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveAsModifiedCopy() {
    setCopying(true);
    try {
      const payload: Record<string, unknown> = {
        save_as_copy: true,
        name:
          name.trim() && name.trim() !== initialBroadcast.name.trim()
            ? name.trim()
            : buildDuplicateBroadcastName(initialBroadcast.name),
        template_name:
          selectedTemplate?.name ?? initialBroadcast.template_name,
        template_language:
          selectedTemplate?.language ?? initialBroadcast.template_language,
        template_variables: variables,
        header_media_url: headerMediaUrl.trim() || null,
        audience_filter: audience,
      };

      const res = await fetch(
        `/api/whatsapp/broadcast/${initialBroadcast.id}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || 'Failed to create modified draft copy');
        return;
      }

      toast.success('Created Modified Draft Copy ready to edit or send.');
      router.push(`/broadcasts/${data.broadcast.id}/edit`);
      router.refresh();
    } catch {
      toast.error('Network error creating modified copy');
    } finally {
      setCopying(false);
    }
  }

  async function handleSaveAndSendNow() {
    setLaunching(true);
    try {
      // Save draft edits first (keep as draft during pre-flight save so /send claims cleanly)
      const savePayload = {
        name: name.trim(),
        template_name:
          selectedTemplate?.name ?? initialBroadcast.template_name,
        template_language:
          selectedTemplate?.language ?? initialBroadcast.template_language,
        template_variables: variables,
        header_media_url: headerMediaUrl.trim() || null,
        audience_filter: audience,
        status: 'draft',
        scheduled_at: null,
      };
      const saveRes = await fetch(
        `/api/whatsapp/broadcast/${initialBroadcast.id}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(savePayload),
        },
      );
      const saveData = await saveRes.json().catch(() => ({}));
      if (!saveRes.ok) {
        toast.error(saveData.error || 'Failed to save changes before sending');
        return;
      }

      const sendRes = await fetch(
        `/api/whatsapp/broadcast/${initialBroadcast.id}/send`,
        { method: 'POST' },
      );
      const sendData = await sendRes.json().catch(() => ({}));
      if (!sendRes.ok) {
        toast.error(sendData.error || 'Failed to launch broadcast');
        return;
      }

      toast.success(
        `Broadcast launched to ${sendData.total_recipients ?? 0} recipients.`,
      );
      setConfirmLaunchOpen(false);
      router.push(`/broadcasts/${initialBroadcast.id}`);
      router.refresh();
    } catch {
      toast.error('Network error launching broadcast');
    } finally {
      setLaunching(false);
    }
  }

  const contentEditable = capabilities.canEditCampaignContent;

  return (
    <div className="mx-auto max-w-5xl space-y-6 pb-12">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link href={`/broadcasts/${initialBroadcast.id}`}>
            <Button type="button" variant="outline" size="icon">
              <ArrowLeft className="h-4 w-4" />
            </Button>
          </Link>
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl font-bold text-foreground">
                {contentEditable ? 'Edit Broadcast' : 'Modify Broadcast'}
              </h1>
              <Badge
                variant="outline"
                className={cn('text-xs font-medium', statusDisplay.classes)}
              >
                {effectiveStatus === 'partially_failed'
                  ? 'Partially Failed'
                  : effectiveStatus === 'sending'
                    ? 'Processing'
                    : statusDisplay.label}
              </Badge>
            </div>
            <p className="mt-0.5 text-sm text-muted-foreground">
              {initialBroadcast.name}
            </p>
          </div>
        </div>

        <Link href="/broadcasts">
          <Button type="button" variant="ghost" size="sm">
            Back to Broadcasts
          </Button>
        </Link>
      </div>

      {/* Status-based Notice Banner */}
      {capabilities.lockReason ? (
        <div className="flex items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
          <div className="space-y-1">
            <p className="font-semibold text-foreground">
              {initialBroadcast.status === 'sending'
                ? 'Broadcast is currently processing'
                : 'Original WhatsApp messages cannot be altered'}
            </p>
            <p className="text-xs leading-relaxed text-muted-foreground">
              {capabilities.lockReason} You can freely adjust settings below and
              click{' '}
              <span className="font-semibold text-foreground">
                Save as Modified Draft Copy
              </span>{' '}
              to prepare an updated campaign without overwriting historical records.
            </p>
          </div>
        </div>
      ) : (
        <div className="flex items-start gap-3 rounded-xl border border-primary/25 bg-primary/5 p-4 text-sm">
          <Info className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
          <p className="text-xs leading-relaxed text-muted-foreground">
            This broadcast is in{' '}
            <span className="font-semibold text-foreground capitalize">
              {initialBroadcast.status}
            </span>{' '}
            status. You can modify its name, approved WhatsApp template, dynamic
            variables, audience recipients, and schedule before sending.
          </p>
        </div>
      )}

      {/* 1. Campaign Name */}
      <section className="rounded-xl border border-border bg-card/80 p-5 space-y-3">
        <h2 className="text-base font-semibold text-foreground">
          1. Campaign Name
        </h2>
        <div className="max-w-lg space-y-1.5">
          <label
            htmlFor="broadcast-edit-name"
            className="text-xs font-medium text-muted-foreground"
          >
            Broadcast Name
          </label>
          <Input
            id="broadcast-edit-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Festival Offer - Nov"
          />
        </div>
      </section>

      {/* 2. Template, Variables & Preview */}
      <section className="rounded-xl border border-border bg-card/80 p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-foreground">
              2. Approved WhatsApp Template & Variables
            </h2>
            <p className="text-xs text-muted-foreground">
              Only Meta-approved, non-archived templates can be dispatched.
            </p>
          </div>
          {!contentEditable && (
            <span className="rounded-md border border-border bg-muted px-2.5 py-1 text-[11px] text-muted-foreground">
              Editing applies to Modified Draft Copy
            </span>
          )}
        </div>

        <div className="grid gap-6 lg:grid-cols-2">
          <div className="space-y-4">
            <div className="space-y-1.5">
              <label
                htmlFor="broadcast-template-select"
                className="text-xs font-medium text-muted-foreground"
              >
                WhatsApp Template
              </label>
              <select
                id="broadcast-template-select"
                value={selectedTemplateKey}
                onChange={(e) => setSelectedTemplateKey(e.target.value)}
                className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground focus:ring-2 focus:ring-primary/30 focus:outline-none"
              >
                {!selectedTemplate && (
                  <option value="">
                    {initialBroadcast.template_name} (
                    {initialBroadcast.template_language}) — Unavailable /
                    Archived
                  </option>
                )}
                {approvedTemplates.map((tpl) => (
                  <option
                    key={tpl.id}
                    value={`${tpl.name}::${tpl.language}`}
                  >
                    {tpl.name} ({tpl.language}) — {tpl.category}
                  </option>
                ))}
              </select>
            </div>

            {needsMediaHeader && (
              <div className="space-y-1.5">
                <label className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                  <ImageIcon className="h-3.5 w-3.5 text-primary" />
                  Header Media URL ({selectedTemplate?.header_type?.toUpperCase()})
                </label>
                <Input
                  value={headerMediaUrl}
                  onChange={(e) => setHeaderMediaUrl(e.target.value)}
                  placeholder="https://example.com/banner.jpg"
                />
              </div>
            )}

            {templateVariableKeys.length > 0 && (
              <div className="space-y-3 pt-1">
                <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                  Template Variables
                </p>
                {templateVariableKeys.map((key) => {
                  const current: VariableMapping = variables[key] ?? {
                    type: 'static',
                    value: '',
                  };
                  return (
                    <div
                      key={key}
                      className="rounded-lg border border-border bg-background/60 p-3 space-y-2"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-xs font-semibold text-primary">
                          {`{{${key}}}`}
                        </span>
                        <select
                          aria-label={`Source type for variable ${key}`}
                          value={current.type}
                          onChange={(e) => {
                            const nextType = e.target
                              .value as VariableMapping['type'];
                            updateVariableMapping(key, {
                              type: nextType,
                              value:
                                nextType === 'field'
                                  ? 'name'
                                  : nextType === 'custom_field'
                                    ? customFields[0]?.id ?? ''
                                    : '',
                            });
                          }}
                          className="h-8 rounded-md border border-border bg-card px-2 text-xs text-foreground"
                        >
                          <option value="static">Fixed Text</option>
                          <option value="field">Contact Field</option>
                          {customFields.length > 0 && (
                            <option value="custom_field">Custom Field</option>
                          )}
                        </select>
                      </div>

                      {current.type === 'static' ? (
                        <Input
                          value={current.value}
                          onChange={(e) =>
                            updateVariableMapping(key, {
                              type: 'static',
                              value: e.target.value,
                            })
                          }
                          placeholder={`Enter value for {{${key}}}`}
                          className="h-8 text-xs"
                        />
                      ) : current.type === 'field' ? (
                        <select
                          aria-label={`Contact field for variable ${key}`}
                          value={current.value}
                          onChange={(e) =>
                            updateVariableMapping(key, {
                              type: 'field',
                              value: e.target.value,
                            })
                          }
                          className="h-8 w-full rounded-md border border-border bg-card px-2.5 text-xs text-foreground"
                        >
                          {CONTACT_FIELD_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <select
                          aria-label={`Custom field for variable ${key}`}
                          value={current.value}
                          onChange={(e) =>
                            updateVariableMapping(key, {
                              type: 'custom_field',
                              value: e.target.value,
                            })
                          }
                          className="h-8 w-full rounded-md border border-border bg-card px-2.5 text-xs text-foreground"
                        >
                          {customFields.map((cf) => (
                            <option key={cf.id} value={cf.id}>
                              {cf.field_name}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Live WhatsApp Message Preview */}
          <div className="rounded-xl border border-border bg-background/60 p-4 space-y-3">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span className="flex items-center gap-1.5 font-medium text-foreground">
                <Eye className="h-3.5 w-3.5 text-primary" />
                Live WhatsApp Preview
              </span>
              <span className="font-mono">
                {selectedTemplate?.language ?? initialBroadcast.template_language}
              </span>
            </div>

            {selectedTemplate ? (
              <div className="rounded-xl border border-border bg-card p-4 space-y-2 shadow-sm">
                {selectedTemplate.header_type === 'text' &&
                  selectedTemplate.header_content && (
                    <p className="text-xs font-semibold text-foreground">
                      {selectedTemplate.header_content}
                    </p>
                  )}
                {needsMediaHeader && (
                  <div className="rounded-lg border border-dashed border-border bg-muted/40 px-3 py-2 text-[11px] text-muted-foreground">
                    {selectedTemplate.header_type?.toUpperCase()} Header:{' '}
                    {headerMediaUrl ? headerMediaUrl : 'No media URL set'}
                  </div>
                )}
                <p className="whitespace-pre-wrap text-sm leading-relaxed text-foreground">
                  {previewBody}
                </p>
                {selectedTemplate.footer_text && (
                  <p className="text-[11px] text-muted-foreground">
                    {selectedTemplate.footer_text}
                  </p>
                )}
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                Select an approved template to preview its rendered WhatsApp
                body.
              </p>
            )}
          </div>
        </div>
      </section>

      {/* 3. Audience & Recipients */}
      <section className="rounded-xl border border-border bg-card/80 p-5 space-y-4">
        <div>
          <h2 className="text-base font-semibold text-foreground">
            3. Recipients & Audience Groups
          </h2>
          <p className="text-xs text-muted-foreground">
            Target all contacts, tags, custom fields, Excel/CSV imports, or
            manual WhatsApp numbers.
          </p>
        </div>

        <Step2SelectAudience
          audience={audience}
          onUpdate={setAudience}
          onNext={() => {}}
          onBack={() => {}}
          hideFooter
        />
      </section>

      {/* 4. Schedule Settings (editable when Draft or Scheduled) */}
      {contentEditable && (
        <section className="rounded-xl border border-border bg-card/80 p-5 space-y-4">
          <h2 className="text-base font-semibold text-foreground">
            4. Delivery Timing & Schedule
          </h2>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => setScheduleMode('draft')}
              className={cn(
                'flex items-center gap-2 rounded-lg border px-4 py-2.5 text-sm font-medium transition-colors',
                scheduleMode === 'draft'
                  ? 'border-primary bg-primary/10 text-primary'
                  : 'border-border bg-background text-muted-foreground hover:text-foreground',
              )}
            >
              <Save className="h-4 w-4" />
              <span>Save as Draft</span>
            </button>
            <button
              type="button"
              onClick={() => setScheduleMode('scheduled')}
              className={cn(
                'flex items-center gap-2 rounded-lg border px-4 py-2.5 text-sm font-medium transition-colors',
                scheduleMode === 'scheduled'
                  ? 'border-primary bg-primary/10 text-primary'
                  : 'border-border bg-background text-muted-foreground hover:text-foreground',
              )}
            >
              <Calendar className="h-4 w-4" />
              <span>Schedule for Later</span>
            </button>
          </div>

          {scheduleMode === 'scheduled' && (
            <div className="max-w-sm space-y-1.5">
              <label
                htmlFor="broadcast-schedule-datetime"
                className="text-xs font-medium text-muted-foreground"
              >
                Scheduled Date & Time (Local Time)
              </label>
              <Input
                id="broadcast-schedule-datetime"
                type="datetime-local"
                value={scheduledLocal}
                onChange={(e) => setScheduledLocal(e.target.value)}
              />
            </div>
          )}
        </section>
      )}

      {/* Action Footer */}
      <div className="sticky bottom-4 z-20 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card/95 p-4 shadow-lg backdrop-blur">
        <Link href={`/broadcasts/${initialBroadcast.id}`}>
          <Button type="button" variant="outline">
            Cancel
          </Button>
        </Link>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            type="button"
            variant="outline"
            disabled={copying || saving || launching}
            onClick={handleSaveAsModifiedCopy}
            className="gap-2"
          >
            {copying ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Copy className="h-4 w-4" />
            )}
            <span>Save as Modified Draft Copy</span>
          </Button>

          <Button
            type="button"
            variant={contentEditable ? 'secondary' : 'default'}
            disabled={saving || copying || launching}
            onClick={() => saveChanges(true)}
            className="gap-2"
          >
            {saving ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Save className="h-4 w-4" />
            )}
            <span>
              {contentEditable ? 'Save Changes' : 'Update Campaign Name'}
            </span>
          </Button>

          {capabilities.canSendNow && !initialBroadcast.is_archived && (
            <Button
              type="button"
              disabled={saving || copying || launching || !selectedTemplate}
              onClick={() => setConfirmLaunchOpen(true)}
              className="gap-2 bg-primary font-semibold text-primary-foreground hover:bg-primary/90"
            >
              <Send className="h-4 w-4" />
              <span>Save & Send Now</span>
            </Button>
          )}
        </div>
      </div>

      {/* Confirm Send Now Dialog */}
      <Dialog open={confirmLaunchOpen} onOpenChange={setConfirmLaunchOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Save and launch broadcast now?</DialogTitle>
            <DialogDescription>
              Your latest edits to{' '}
              <span className="font-semibold text-foreground">{name}</span> will
              be saved and immediately sent to matching recipients through your
              WhatsApp Business API.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={launching}
              onClick={() => setConfirmLaunchOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={launching}
              onClick={handleSaveAndSendNow}
              className="gap-2 bg-primary text-primary-foreground hover:bg-primary/90"
            >
              {launching ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Send className="h-4 w-4" />
              )}
              <span>{launching ? 'Launching...' : 'Confirm & Send'}</span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
