'use client';

import { useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  GripVertical,
  Loader2,
  MapPin,
  Plus,
  Save,
  Send,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  uploadAccountMedia,
  MEDIA_MAX_BYTES_BY_KIND,
} from '@/lib/storage/upload-media';
import {
  MEDIA_HEADER_SPECS,
  isMediaHeaderKind,
  type MediaHeaderKind,
} from '@/lib/whatsapp/media-header-types';
import {
  TEMPLATE_LIMITS,
  extractVariableIndices,
} from '@/lib/whatsapp/template-validators';
import {
  WHATSAPP_TEMPLATE_BLUEPRINTS,
  type TemplateBlueprint,
} from '@/lib/whatsapp/template-presets';
import { WHATSAPP_LIBRARY_CATEGORIES } from '@/lib/whatsapp/template-library-types';
import { WhatsAppPreviewCard } from './whatsapp-preview-card';
import type {
  MessageTemplate,
  TemplateButton,
  TemplateHeaderLocation,
  WhatsAppTemplateKind,
} from '@/types';

export interface MetaReadinessStatus {
  hasConfig: boolean;
  isConnected: boolean;
  hasWabaId: boolean;
  hasPhoneNumberId: boolean;
  wabaIdMasked: string | null;
  hasMetaAppId: boolean;
  dryRun: boolean;
  webhookPath: string;
}

interface WhatsAppTemplateBuilderProps {
  initialTemplate?: MessageTemplate | null;
  metaReadiness?: MetaReadinessStatus | null;
  onSaved: (template: MessageTemplate, mode: 'draft' | 'submitted') => void;
  onCancel: () => void;
}

type HeaderChoice = 'none' | 'text' | 'image' | 'video' | 'document' | 'location';

const COMMON_LANGUAGES = [
  { code: 'en_US', label: 'English (US) · en_US' },
  { code: 'en', label: 'English · en' },
  { code: 'bn', label: 'Bengali · bn' },
  { code: 'hi', label: 'Hindi · hi' },
  { code: 'es', label: 'Spanish · es' },
  { code: 'pt_BR', label: 'Portuguese (BR) · pt_BR' },
];

function emptyButtonForType(type: TemplateButton['type']): TemplateButton {
  switch (type) {
    case 'QUICK_REPLY':
      return { type: 'QUICK_REPLY', text: '' };
    case 'URL':
      return { type: 'URL', text: '', url: '' };
    case 'PHONE_NUMBER':
      return { type: 'PHONE_NUMBER', text: '', phone_number: '' };
    case 'COPY_CODE':
      return { type: 'COPY_CODE', text: 'Copy Offer Code', example: '' };
  }
}

export function WhatsAppTemplateBuilder({
  initialTemplate,
  metaReadiness,
  onSaved,
  onCancel,
}: WhatsAppTemplateBuilderProps) {
  const isEditing = Boolean(initialTemplate?.id);
  const hasMetaId = Boolean(initialTemplate?.meta_template_id);
  const metaStatus = initialTemplate?.status ?? 'DRAFT';
  const categoryLocked = hasMetaId && metaStatus === 'APPROVED';

  const [templateKind, setTemplateKind] = useState<WhatsAppTemplateKind>(
    (initialTemplate?.template_kind as WhatsAppTemplateKind) || 'standard',
  );
  const [libraryCategory, setLibraryCategory] = useState<string>(
    initialTemplate?.library_category ?? '',
  );
  const [description, setDescription] = useState<string>(
    initialTemplate?.description ?? '',
  );
  const [name, setName] = useState(initialTemplate?.name ?? '');
  const [category, setCategory] = useState<MessageTemplate['category']>(
    initialTemplate?.category ?? 'Utility',
  );
  const [language, setLanguage] = useState(initialTemplate?.language ?? 'en_US');
  const [headerType, setHeaderType] = useState<HeaderChoice>(
    initialTemplate?.header_type ?? 'none',
  );
  const [headerContent, setHeaderContent] = useState(
    initialTemplate?.header_content ?? '',
  );
  const [headerMediaUrl, setHeaderMediaUrl] = useState(
    initialTemplate?.header_media_url ?? '',
  );
  const [headerLocation, setHeaderLocation] = useState<TemplateHeaderLocation>(
    initialTemplate?.header_location ?? {
      latitude: 22.5726,
      longitude: 88.3639,
      name: '',
      address: '',
    },
  );
  const [headerSample, setHeaderSample] = useState(
    initialTemplate?.sample_values?.header?.[0] ?? '',
  );
  const [bodyText, setBodyText] = useState(initialTemplate?.body_text ?? '');
  const [bodySamples, setBodySamples] = useState<string[]>(
    initialTemplate?.sample_values?.body ?? [],
  );
  const [footerText, setFooterText] = useState(initialTemplate?.footer_text ?? '');
  const [buttons, setButtons] = useState<TemplateButton[]>(
    initialTemplate?.buttons ?? [],
  );
  const [changeNote, setChangeNote] = useState('');

  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);

  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const mediaInputRef = useRef<HTMLInputElement>(null);

  const bodyVarIndices = useMemo(() => extractVariableIndices(bodyText), [bodyText]);
  const headerVarCount =
    headerType === 'text' ? extractVariableIndices(headerContent).length : 0;

  const normalizedBodySamples = useMemo(() => {
    const count = bodyVarIndices.length;
    return Array.from({ length: count }, (_, idx) => bodySamples[idx] ?? '');
  }, [bodyVarIndices.length, bodySamples]);

  const hasQuickReplyOrderingIssue = useMemo(() => {
    let sawCta = false;
    for (const btn of buttons) {
      if (btn.type === 'QUICK_REPLY') {
        if (sawCta) return true;
      } else {
        sawCta = true;
      }
    }
    return false;
  }, [buttons]);

  function applyBlueprint(bp: TemplateBlueprint) {
    setTemplateKind(bp.kind);
    if (!hasMetaId) {
      setName(bp.suggestedName);
      setCategory(bp.suggestedCategory);
    }
    setHeaderType(bp.header_type ?? 'none');
    setHeaderContent(bp.header_content ?? '');
    setHeaderMediaUrl('');
    if (bp.header_location) {
      setHeaderLocation(bp.header_location);
    }
    setHeaderSample(bp.sample_values.header?.[0] ?? '');
    setBodyText(bp.body_text);
    setBodySamples(bp.sample_values.body ?? []);
    setFooterText(bp.footer_text ?? '');
    setButtons(bp.buttons.map((b) => ({ ...b })));
    toast.success(`Loaded "${bp.label}" blueprint`);
  }

  function insertBodyVariable(varNumber?: number) {
    const nextIdx =
      varNumber ??
      (bodyVarIndices.length > 0
        ? bodyVarIndices[bodyVarIndices.length - 1] + 1
        : 1);
    const token = `{{${nextIdx}}}`;
    const el = bodyRef.current;
    if (!el) {
      setBodyText((prev) => `${prev}${token}`);
      return;
    }
    const start = el.selectionStart ?? bodyText.length;
    const end = el.selectionEnd ?? bodyText.length;
    const updated = bodyText.slice(0, start) + token + bodyText.slice(end);
    setBodyText(updated);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + token.length, start + token.length);
    });
  }

  function addButton(type: TemplateButton['type']) {
    if (buttons.length >= TEMPLATE_LIMITS.maxButtonsTotal) {
      toast.error(`Maximum ${TEMPLATE_LIMITS.maxButtonsTotal} buttons allowed.`);
      return;
    }
    setButtons((prev) => [...prev, emptyButtonForType(type)]);
  }

  function moveButton(from: number, to: number) {
    if (to < 0 || to >= buttons.length || from === to) return;
    setButtons((prev) => {
      const next = [...prev];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return next;
    });
  }

  function sortQuickRepliesFirst() {
    setButtons((prev) => [
      ...prev.filter((b) => b.type === 'QUICK_REPLY'),
      ...prev.filter((b) => b.type !== 'QUICK_REPLY'),
    ]);
    toast.success('Quick Reply buttons moved before CTA buttons');
  }

  async function handleHeaderFileUpload(file: File, kind: MediaHeaderKind) {
    if (!MEDIA_HEADER_SPECS[kind].mimeTypes.includes(file.type)) {
      toast.error(`Invalid file format. Accepted: ${MEDIA_HEADER_SPECS[kind].formats}`);
      return;
    }
    const maxBytes = MEDIA_MAX_BYTES_BY_KIND[kind];
    if (file.size > maxBytes) {
      toast.error(
        `File exceeds ${Math.round(maxBytes / 1024 / 1024)} MB upload limit.`,
      );
      return;
    }
    setUploadingMedia(true);
    try {
      const { publicUrl } = await uploadAccountMedia('chat-media', file);
      setHeaderMediaUrl(publicUrl);
      toast.success('Media header uploaded');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploadingMedia(false);
    }
  }

  function buildRequestBody() {
    const sampleValues: { body?: string[]; header?: string[] } = {};
    if (normalizedBodySamples.length > 0) {
      sampleValues.body = normalizedBodySamples;
    }
    if (headerType === 'text' && headerVarCount > 0) {
      sampleValues.header = [headerSample];
    }

    return {
      id: initialTemplate?.id ?? undefined,
      name: name.trim(),
      category,
      language: language.trim() || 'en_US',
      template_kind: templateKind,
      library_category: libraryCategory || undefined,
      description: description.trim() || undefined,
      header_type: headerType === 'none' ? undefined : headerType,
      header_content: headerType === 'text' ? headerContent : undefined,
      header_media_url:
        headerType === 'image' || headerType === 'video' || headerType === 'document'
          ? headerMediaUrl.trim() || undefined
          : undefined,
      header_location: headerType === 'location' ? headerLocation : null,
      body_text: bodyText,
      footer_text: footerText.trim() || undefined,
      buttons,
      sample_values: sampleValues,
      variables_meta: bodyVarIndices.map((idx, pos) => ({
        key: String(idx),
        label: `Variable {{${idx}}}`,
        sample: normalizedBodySamples[pos] ?? '',
        target: 'body' as const,
      })),
      change_note: changeNote.trim() || undefined,
    };
  }

  async function handleSaveDraft(): Promise<MessageTemplate | null> {
    if (!name.trim()) {
      toast.error('Template name is required (lowercase letters, digits, underscores).');
      return null;
    }
    if (!bodyText.trim()) {
      toast.error('Body text is required.');
      return null;
    }

    setSavingDraft(true);
    try {
      const res = await fetch('/api/whatsapp/templates/drafts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildRequestBody()),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || `Failed to save draft (HTTP ${res.status})`);
        return null;
      }
      toast.success('Saved template draft (status: DRAFT)');
      onSaved(data.template as MessageTemplate, 'draft');
      return data.template as MessageTemplate;
    } catch {
      toast.error('Failed to save template draft');
      return null;
    } finally {
      setSavingDraft(false);
    }
  }

  async function handleSubmitForApproval() {
    if (!name.trim() || !bodyText.trim()) {
      toast.error('Template name and body text are required before submission.');
      return;
    }
    if (category === 'Authentication') {
      toast.error(
        'Authentication templates must be created in Meta Business Manager and synced.',
      );
      return;
    }

    setSubmitting(true);
    try {
      let targetId = initialTemplate?.id;

      // Save local draft first if new or currently in local DRAFT state so
      // full version history is preserved cleanly before hitting Meta.
      if (!targetId || (!hasMetaId && metaStatus === 'DRAFT')) {
        const draftRes = await fetch('/api/whatsapp/templates/drafts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(buildRequestBody()),
        });
        const draftJson = await draftRes.json();
        if (!draftRes.ok) {
          toast.error(draftJson.error || 'Could not validate draft');
          return;
        }
        targetId = draftJson.template.id;
      }

      const submitRes = await fetch(
        `/api/whatsapp/templates/manage/${targetId}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...buildRequestBody(),
            action: hasMetaId ? 'resubmit' : 'submit',
          }),
        },
      );
      const submitJson = await submitRes.json();
      if (!submitRes.ok) {
        toast.error(
          submitJson.error || `Meta submission failed (HTTP ${submitRes.status})`,
        );
        return;
      }

      toast.success(
        submitJson.dryRun
          ? 'Saved in dry-run mode (status: PENDING — no real Meta call).'
          : 'Submitted to Meta for approval! Status is now PENDING until Meta approves.',
      );
      onSaved(submitJson.template as MessageTemplate, 'submitted');
    } catch {
      toast.error('Failed to submit template for Meta approval');
    } finally {
      setSubmitting(false);
    }
  }

  const headerMediaKind: MediaHeaderKind | null = isMediaHeaderKind(headerType)
    ? headerType
    : null;

  return (
    <div className="space-y-5">
      {/* Meta configuration alerts (honest readiness reporting) */}
      {metaReadiness && (!metaReadiness.hasConfig || !metaReadiness.hasWabaId) && !metaReadiness.dryRun && (
        <div className="flex items-start gap-2.5 rounded-lg border border-amber-500/40 bg-amber-950/25 px-3.5 py-2.5 text-xs text-amber-200">
          <AlertCircle className="size-4 mt-0.5 shrink-0 text-amber-400" />
          <div>
            <p className="font-medium">Meta WhatsApp Business Account not connected yet</p>
            <p className="text-amber-300/90 mt-0.5">
              You can design and save drafts freely. Submitting for live Meta approval requires configuring your WABA ID and Access Token in Settings -&gt; WhatsApp.
            </p>
          </div>
        </div>
      )}

      {headerMediaKind && metaReadiness && !metaReadiness.hasMetaAppId && !metaReadiness.dryRun && (
        <div className="flex items-start gap-2.5 rounded-lg border border-amber-500/40 bg-amber-950/25 px-3.5 py-2.5 text-xs text-amber-200">
          <AlertCircle className="size-4 mt-0.5 shrink-0 text-amber-400" />
          <div>
            <p className="font-medium">META_APP_ID environment variable is required for media header submission</p>
            <p className="text-amber-300/90 mt-0.5">
              Meta requires a Resumable Upload handle for image/video/document headers using META_APP_ID on the server.
            </p>
          </div>
        </div>
      )}

      {/* Starter Blueprint Strip */}
      <Card className="border-border bg-card/60">
        <CardHeader className="pb-2.5 pt-3.5">
          <CardTitle className="text-sm font-medium flex items-center gap-2">
            <Sparkles className="size-4 text-primary" />
            Quick-Start WhatsApp Template Blueprints
          </CardTitle>
        </CardHeader>
        <CardContent className="pb-3.5">
          <div className="flex flex-wrap gap-1.5">
            {WHATSAPP_TEMPLATE_BLUEPRINTS.map((bp) => (
              <Button
                key={bp.kind}
                type="button"
                variant={templateKind === bp.kind ? 'default' : 'outline'}
                size="sm"
                className="h-7 text-xs"
                onClick={() => applyBlueprint(bp)}
                title={bp.description}
              >
                {bp.label}
              </Button>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Main Split Builder + Live WhatsApp Preview */}
      <div className="grid gap-5 lg:grid-cols-[1.35fr_0.95fr] items-start">
        <div className="space-y-4">
          {/* Identity & Classification */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-semibold">
                1. Template Identity & Category
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3.5">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>Template Name (Meta Key)</Label>
                  <Input
                    value={name}
                    onChange={(e) =>
                      setName(e.target.value.toLowerCase().replace(/\s+/g, '_'))
                    }
                    placeholder="e.g. appointment_confirmation_v1"
                    disabled={hasMetaId}
                  />
                  <p className="text-[11px] text-muted-foreground">
                    {hasMetaId
                      ? 'Name is locked once registered with Meta.'
                      : 'Lowercase letters, digits, underscores only.'}
                  </p>
                </div>

                <div className="space-y-1.5">
                  <Label>Template Type / Use Case</Label>
                  <Select
                    value={templateKind}
                    onValueChange={(val) =>
                      setTemplateKind((val || 'standard') as WhatsAppTemplateKind)
                    }
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {WHATSAPP_TEMPLATE_BLUEPRINTS.map((bp) => (
                        <SelectItem key={bp.kind} value={bp.kind}>
                          {bp.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>Meta Category</Label>
                  <Select
                    value={category}
                    onValueChange={(val) =>
                      setCategory((val || 'Utility') as MessageTemplate['category'])
                    }
                    disabled={categoryLocked}
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Utility">Utility</SelectItem>
                      <SelectItem value="Marketing">Marketing</SelectItem>
                      <SelectItem value="Authentication">Authentication</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label>Language</Label>
                  <Select
                    value={
                      COMMON_LANGUAGES.some((l) => l.code === language)
                        ? language
                        : '__custom'
                    }
                    onValueChange={(val) => {
                      if (val && val !== '__custom') setLanguage(val);
                    }}
                    disabled={hasMetaId}
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {COMMON_LANGUAGES.map((l) => (
                        <SelectItem key={l.code} value={l.code}>
                          {l.label}
                        </SelectItem>
                      ))}
                      <SelectItem value="__custom">Custom code ({language})</SelectItem>
                    </SelectContent>
                  </Select>
                  <Input
                    value={language}
                    onChange={(e) => setLanguage(e.target.value)}
                    disabled={hasMetaId}
                    placeholder="en_US or bn"
                    className="h-8 text-xs mt-1"
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>Business Library Group</Label>
                  <Select
                    value={libraryCategory || '__none'}
                    onValueChange={(val) =>
                      setLibraryCategory(!val || val === '__none' ? '' : val)
                    }
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue placeholder="Custom / Uncategorized" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none">Custom / General</SelectItem>
                      {WHATSAPP_LIBRARY_CATEGORIES.map((grp) => (
                        <SelectItem key={grp.id} value={grp.id}>
                          {grp.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label>Template Description</Label>
                  <Input
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Brief description of when to use this template"
                  />
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Header Component */}
          <Card>
            <CardHeader className="pb-3 flex flex-row items-center justify-between">
              <CardTitle className="text-sm font-semibold">
                2. Header Component (Optional)
              </CardTitle>
              <Badge variant="outline" className="text-[10px]">
                {headerType.toUpperCase()}
              </Badge>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex flex-wrap gap-1.5">
                {(['none', 'text', 'image', 'video', 'document', 'location'] as HeaderChoice[]).map(
                  (choice) => (
                    <Button
                      key={choice}
                      type="button"
                      size="sm"
                      variant={headerType === choice ? 'default' : 'outline'}
                      className="h-7 text-xs capitalize"
                      onClick={() => setHeaderType(choice)}
                    >
                      {choice === 'location' && <MapPin className="size-3 mr-1" />}
                      {choice}
                    </Button>
                  ),
                )}
              </div>

              {headerType === 'text' && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <Label className="text-xs">Header Text (max 60 chars)</Label>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-6 text-xs"
                      onClick={() => {
                        if (!headerContent.includes('{{1}}')) {
                          setHeaderContent((prev) => `${prev} {{1}}`.trim());
                        }
                      }}
                    >
                      + Insert {'{{1}}'}
                    </Button>
                  </div>
                  <Input
                    value={headerContent}
                    onChange={(e) => setHeaderContent(e.target.value)}
                    maxLength={TEMPLATE_LIMITS.headerTextMaxLength}
                    placeholder="e.g. Order Update #{{1}}"
                  />
                  {headerVarCount > 0 && (
                    <Input
                      value={headerSample}
                      onChange={(e) => setHeaderSample(e.target.value)}
                      placeholder="Sample value for header {{1}} (required for Meta review)"
                      className="h-8 text-xs"
                    />
                  )}
                </div>
              )}

              {headerMediaKind && (
                <div className="space-y-2">
                  <input
                    ref={mediaInputRef}
                    type="file"
                    accept={MEDIA_HEADER_SPECS[headerMediaKind].mimeTypes.join(',')}
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) void handleHeaderFileUpload(file, headerMediaKind);
                      e.target.value = '';
                    }}
                  />
                  <div className="flex items-center gap-2 flex-wrap">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={uploadingMedia}
                      onClick={() => mediaInputRef.current?.click()}
                    >
                      {uploadingMedia ? (
                        <Loader2 className="size-3.5 animate-spin mr-1.5" />
                      ) : (
                        <Upload className="size-3.5 mr-1.5" />
                      )}
                      Upload {headerMediaKind}
                    </Button>
                    <span className="text-[11px] text-muted-foreground">
                      {MEDIA_HEADER_SPECS[headerMediaKind].formats}
                    </span>
                  </div>
                  <Input
                    value={headerMediaUrl}
                    onChange={(e) => setHeaderMediaUrl(e.target.value)}
                    placeholder={`https://... public ${headerMediaKind} URL`}
                  />
                </div>
              )}

              {headerType === 'location' && (
                <div className="grid gap-2.5 sm:grid-cols-2 rounded-lg border border-border bg-muted/30 p-3">
                  <div className="space-y-1">
                    <Label className="text-xs">Location Name</Label>
                    <Input
                      value={headerLocation.name ?? ''}
                      onChange={(e) =>
                        setHeaderLocation((prev) => ({ ...prev, name: e.target.value }))
                      }
                      placeholder="e.g. Main Office / Branch"
                      className="h-8 text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Street / Area Address</Label>
                    <Input
                      value={headerLocation.address ?? ''}
                      onChange={(e) =>
                        setHeaderLocation((prev) => ({
                          ...prev,
                          address: e.target.value,
                        }))
                      }
                      placeholder="Satyanarayanpur Bazar, WB"
                      className="h-8 text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Latitude (-90 to 90)</Label>
                    <Input
                      type="number"
                      step="any"
                      value={headerLocation.latitude ?? 0}
                      onChange={(e) =>
                        setHeaderLocation((prev) => ({
                          ...prev,
                          latitude: Number(e.target.value),
                        }))
                      }
                      className="h-8 text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Longitude (-180 to 180)</Label>
                    <Input
                      type="number"
                      step="any"
                      value={headerLocation.longitude ?? 0}
                      onChange={(e) =>
                        setHeaderLocation((prev) => ({
                          ...prev,
                          longitude: Number(e.target.value),
                        }))
                      }
                      className="h-8 text-xs"
                    />
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Body & Dynamic Variables */}
          <Card>
            <CardHeader className="pb-3 flex flex-row items-center justify-between gap-2">
              <CardTitle className="text-sm font-semibold">
                3. Body Text & Dynamic Variables
              </CardTitle>
              <span className="text-[11px] text-muted-foreground">
                {bodyText.length}/{TEMPLATE_LIMITS.bodyMaxLength}
              </span>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 text-xs"
                  onClick={() => insertBodyVariable(1)}
                >
                  + {'{{1}}'}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 text-xs"
                  onClick={() => insertBodyVariable(2)}
                >
                  + {'{{2}}'}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 text-xs"
                  onClick={() => insertBodyVariable(3)}
                >
                  + {'{{3}}'}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  className="h-7 text-xs"
                  onClick={() => insertBodyVariable()}
                >
                  + Next Variable
                </Button>
              </div>

              <Textarea
                ref={bodyRef}
                value={bodyText}
                onChange={(e) => setBodyText(e.target.value)}
                rows={5}
                maxLength={TEMPLATE_LIMITS.bodyMaxLength}
                placeholder="Hello {{1}}, your request {{2}} has been updated. Thank you for contacting {{3}}."
              />
              <p className="text-[11px] text-muted-foreground">
                Supports English & Bengali text. Use sequential placeholders starting from{' '}
                <code>{'{{1}}'}</code>.
              </p>

              {bodyVarIndices.length > 0 && (
                <div className="space-y-2 rounded-lg border border-border bg-muted/30 p-3">
                  <Label className="text-xs font-medium">
                    Sample Values (shown in Live Preview & required for Meta review)
                  </Label>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {bodyVarIndices.map((varNum, idx) => (
                      <div key={varNum} className="space-y-1">
                        <Label className="text-[11px] text-muted-foreground">
                          Sample for {'{{'}{varNum}{'}}'}
                        </Label>
                        <Input
                          value={normalizedBodySamples[idx] ?? ''}
                          onChange={(e) => {
                            const next = [...normalizedBodySamples];
                            next[idx] = e.target.value;
                            setBodySamples(next);
                          }}
                          placeholder={`Example for {{${varNum}}}`}
                          className="h-8 text-xs"
                        />
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Footer Component */}
          <Card>
            <CardHeader className="pb-2.5 flex flex-row items-center justify-between">
              <CardTitle className="text-sm font-semibold">4. Footer (Optional)</CardTitle>
              <span className="text-[11px] text-muted-foreground">
                {footerText.length}/{TEMPLATE_LIMITS.footerMaxLength}
              </span>
            </CardHeader>
            <CardContent>
              <Input
                value={footerText}
                onChange={(e) => setFooterText(e.target.value)}
                maxLength={TEMPLATE_LIMITS.footerMaxLength}
                placeholder="e.g. Reply STOP to unsubscribe"
              />
            </CardContent>
          </Card>

          {/* Interactive Buttons (Drag & Drop Reorderable) */}
          <Card>
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <CardTitle className="text-sm font-semibold">
                  5. Interactive Buttons (Drag to Reorder)
                </CardTitle>
                <span className="text-[11px] text-muted-foreground">
                  {buttons.length}/{TEMPLATE_LIMITS.maxButtonsTotal}
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5 pt-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 text-xs"
                  onClick={() => addButton('QUICK_REPLY')}
                >
                  <Plus className="size-3 mr-1" /> Quick Reply
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 text-xs"
                  onClick={() => addButton('URL')}
                >
                  <Plus className="size-3 mr-1" /> Website URL
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 text-xs"
                  onClick={() => addButton('PHONE_NUMBER')}
                >
                  <Plus className="size-3 mr-1" /> Call Phone
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 text-xs"
                  onClick={() => addButton('COPY_CODE')}
                >
                  <Plus className="size-3 mr-1" /> Copy Code
                </Button>
              </div>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {hasQuickReplyOrderingIssue && (
                <div className="flex items-center justify-between gap-2 rounded border border-amber-500/40 bg-amber-950/25 px-3 py-2 text-xs text-amber-200">
                  <span>
                    Meta requires all Quick Reply buttons to appear before URL/Phone/Code buttons.
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    className="h-6 text-[11px] shrink-0"
                    onClick={sortQuickRepliesFirst}
                  >
                    Auto-Sort
                  </Button>
                </div>
              )}

              {buttons.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  No buttons attached. Add Quick Reply or Call-To-Action buttons above.
                </p>
              ) : (
                <div className="space-y-2">
                  {buttons.map((btn, idx) => (
                    <div
                      key={idx}
                      draggable
                      onDragStart={() => setDragIndex(idx)}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={() => {
                        if (dragIndex !== null) moveButton(dragIndex, idx);
                        setDragIndex(null);
                      }}
                      className="rounded-lg border border-border bg-muted/40 p-2.5 space-y-2"
                    >
                      <div className="flex items-center gap-2">
                        <span
                          className="cursor-grab text-muted-foreground hover:text-foreground"
                          title="Drag to reorder"
                        >
                          <GripVertical className="size-4" />
                        </span>
                        <Badge variant="outline" className="text-[10px] shrink-0">
                          {btn.type}
                        </Badge>
                        <Input
                          value={btn.text}
                          maxLength={TEMPLATE_LIMITS.buttonTextMaxLength}
                          placeholder="Button label (max 25 chars)"
                          onChange={(e) =>
                            setButtons((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, text: e.target.value } : item,
                              ),
                            )
                          }
                          className="h-8 text-xs flex-1"
                        />
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="size-7"
                          disabled={idx === 0}
                          onClick={() => moveButton(idx, idx - 1)}
                          aria-label="Move button up"
                        >
                          <ArrowUp className="size-3.5" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="size-7"
                          disabled={idx === buttons.length - 1}
                          onClick={() => moveButton(idx, idx + 1)}
                          aria-label="Move button down"
                        >
                          <ArrowDown className="size-3.5" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="size-7 text-muted-foreground hover:text-red-400"
                          onClick={() =>
                            setButtons((prev) => prev.filter((_, i) => i !== idx))
                          }
                          aria-label="Remove button"
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </div>

                      {btn.type === 'URL' && (
                        <div className="grid gap-2 sm:grid-cols-2 pl-6">
                          <Input
                            value={btn.url}
                            placeholder="https://example.com/order/{{1}}"
                            onChange={(e) =>
                              setButtons((prev) =>
                                prev.map((item, i) =>
                                  i === idx && item.type === 'URL'
                                    ? { ...item, url: e.target.value }
                                    : item,
                                ),
                              )
                            }
                            className="h-8 text-xs"
                          />
                          {extractVariableIndices(btn.url).length > 0 && (
                            <Input
                              value={btn.example ?? ''}
                              placeholder="Sample value for URL {{1}}"
                              onChange={(e) =>
                                setButtons((prev) =>
                                  prev.map((item, i) =>
                                    i === idx && item.type === 'URL'
                                      ? { ...item, example: e.target.value }
                                      : item,
                                  ),
                                )
                              }
                              className="h-8 text-xs"
                            />
                          )}
                        </div>
                      )}

                      {btn.type === 'PHONE_NUMBER' && (
                        <div className="pl-6">
                          <Input
                            value={btn.phone_number}
                            placeholder="+919800000000"
                            onChange={(e) =>
                              setButtons((prev) =>
                                prev.map((item, i) =>
                                  i === idx && item.type === 'PHONE_NUMBER'
                                    ? { ...item, phone_number: e.target.value }
                                    : item,
                                ),
                              )
                            }
                            className="h-8 text-xs"
                          />
                        </div>
                      )}

                      {btn.type === 'COPY_CODE' && (
                        <div className="pl-6">
                          <Input
                            value={btn.example}
                            placeholder="Example promo code (e.g. SAVE20)"
                            onChange={(e) =>
                              setButtons((prev) =>
                                prev.map((item, i) =>
                                  i === idx && item.type === 'COPY_CODE'
                                    ? { ...item, example: e.target.value }
                                    : item,
                                ),
                              )
                            }
                            className="h-8 text-xs"
                          />
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Version Note + Action Bar */}
          <Card>
            <CardContent className="pt-4 space-y-3">
              <div className="space-y-1.5">
                <Label className="text-xs">Version Change Note (Optional)</Label>
                <Input
                  value={changeNote}
                  onChange={(e) => setChangeNote(e.target.value)}
                  placeholder="e.g. Updated holiday discount percentage and CTA URL"
                  className="h-8 text-xs"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <Button type="button" variant="ghost" onClick={onCancel}>
                  Cancel
                </Button>
                <div className="flex flex-wrap items-center gap-2">
                  {(!hasMetaId || metaStatus === 'DRAFT') && (
                    <Button
                      type="button"
                      variant="outline"
                      disabled={savingDraft || submitting}
                      onClick={() => void handleSaveDraft()}
                    >
                      {savingDraft ? (
                        <Loader2 className="size-4 animate-spin mr-1.5" />
                      ) : (
                        <Save className="size-4 mr-1.5" />
                      )}
                      Save as Draft
                    </Button>
                  )}

                  <Button
                    type="button"
                    disabled={savingDraft || submitting || category === 'Authentication'}
                    onClick={() => void handleSubmitForApproval()}
                  >
                    {submitting ? (
                      <Loader2 className="size-4 animate-spin mr-1.5" />
                    ) : (
                      <Send className="size-4 mr-1.5" />
                    )}
                    {hasMetaId
                      ? 'Save & Resubmit to Meta'
                      : isEditing
                        ? 'Submit Draft for Approval'
                        : 'Submit for Approval'}
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Sticky Live Preview Column */}
        <div className="lg:sticky lg:top-4 space-y-3">
          <div className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
            Live WhatsApp Preview
          </div>
          <WhatsAppPreviewCard
            name={name}
            category={category}
            language={language}
            headerType={headerType}
            headerContent={headerContent}
            headerMediaUrl={headerMediaUrl}
            headerLocation={headerLocation}
            bodyText={bodyText}
            footerText={footerText}
            buttons={buttons}
            sampleValues={{
              header: headerSample ? [headerSample] : undefined,
              body: normalizedBodySamples,
            }}
            status={initialTemplate?.status ?? 'DRAFT'}
            metaTemplateId={initialTemplate?.meta_template_id}
            isArchived={initialTemplate?.is_archived}
            version={initialTemplate?.version ?? 1}
          />
          <p className="text-[11px] text-muted-foreground leading-relaxed px-1">
            Templates remain in <strong>DRAFT</strong> or <strong>PENDING</strong> until Meta officially approves them. Only Meta-confirmed <strong>APPROVED</strong> templates appear in Broadcasts &amp; Inbox template pickers.
          </p>
        </div>
      </div>
    </div>
  );
}
