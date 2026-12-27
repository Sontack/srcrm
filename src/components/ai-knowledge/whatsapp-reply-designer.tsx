'use client';

import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  Palette,
  Copy,
  RotateCcw,
  Save,
  Star,
  CheckCheck,
  Loader2,
  Trash2,
  RefreshCw,
} from 'lucide-react';
import type {
  AiReplyFormattingConfig,
  AiReplyTemplateRecord,
  AiServiceRecord,
} from '@/types';
import {
  DEFAULT_DOCUMENT_FORMATTING,
  renderServiceDocumentChecklist,
} from '@/lib/ai/service-documents-defaults';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';

interface WhatsAppReplyDesignerProps {
  canEdit: boolean;
  services: AiServiceRecord[];
}

function renderWhatsAppBoldLines(text: string) {
  return text.split('\n').map((line, lineIdx) => {
    const tokens = line.split(/(\*[^*\n]+\*)/g);
    return (
      <Fragment key={lineIdx}>
        {tokens.map((tok, tokIdx) =>
          tok.startsWith('*') && tok.endsWith('*') && tok.length > 2 ? (
            <strong key={tokIdx} className="font-semibold">
              {tok.slice(1, -1)}
            </strong>
          ) : (
            <Fragment key={tokIdx}>{tok}</Fragment>
          ),
        )}
        {lineIdx < text.split('\n').length - 1 ? <br /> : null}
      </Fragment>
    );
  });
}

const SAMPLE_CUSTOMER_PROMPT: Record<string, { bn: string; en: string }> = {
  welcome: { bn: 'হ্যালো', en: 'Hello' },
  service_list: { bn: 'কী কী কাজ হয় আপনাদের?', en: 'What services do you provide?' },
  complete_service_list: { bn: 'কী কী কাজ হয় আপনাদের?', en: 'What services do you provide?' },
  service_selection: { bn: 'নতুন ভোটার কার্ডের জন্য কী কী ডকুমেন্ট লাগবে?', en: 'What documents are required for New Voter Card?' },
  mandatory_documents: { bn: 'সব ডকুমেন্ট কি অবশ্যই লাগবে?', en: 'Which documents are mandatory?' },
  additional_documents: { bn: 'অতিরিক্ত কী কী ডকুমেন্ট লাগতে পারে?', en: 'Any additional documents needed?' },
  application_instructions: { bn: 'কীভাবে আবেদন করব?', en: 'How do I apply?' },
  status_check_menu: { bn: 'আমার আবেদনের স্ট্যাটাস চেক করতে চাই', en: 'I want to check my application status' },
  application_status_info: { bn: 'আমার ভোটার কার্ডের অবস্থা কী?', en: 'What is my Voter Card status?' },
  appointment_booking: { bn: 'আমি দোকানে আসতে চাই, অ্যাপয়েন্টমেন্ট পাব?', en: 'Can I book a visit slot?' },
  shop_visit_invitation: { bn: 'কখন দোকানে আসব?', en: 'When should I visit the shop?' },
  price_information: { bn: 'এর খরচ কত পড়বে?', en: 'How much will this cost?' },
  customer_followup: { bn: 'কাল ডকুমেন্ট আনব', en: 'I will bring the documents tomorrow' },
  closing_thank_you: { bn: 'ধন্যবাদ', en: 'Thank you' },
  human_support: { bn: 'আমি একজন মানুষের সাথে কথা বলতে চাই', en: 'I want to talk to a human agent' },
};

export function WhatsAppReplyDesigner({
  canEdit,
  services,
}: WhatsAppReplyDesignerProps) {
  const [templates, setTemplates] = useState<AiReplyTemplateRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<string>('');
  const [previewLang, setPreviewLang] = useState<'bn' | 'en'>('bn');
  const [previewServiceId, setPreviewServiceId] = useState<string>(services[0]?.id ?? '');

  // Editable Draft State
  const [draftName, setDraftName] = useState('');
  const [draftBodyBn, setDraftBodyBn] = useState('');
  const [draftBodyEn, setDraftBodyEn] = useState('');
  const [draftLangMode, setDraftLangMode] = useState<'bn' | 'en' | 'bilingual'>('bilingual');
  const [draftEnabled, setDraftEnabled] = useState(true);
  const [draftFmt, setDraftFmt] = useState<AiReplyFormattingConfig>(DEFAULT_DOCUMENT_FORMATTING);
  const [saving, setSaving] = useState(false);

  const loadTemplates = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/ai/reply-templates', { cache: 'no-store' });
      const data = await res.json();
      if (res.ok && Array.isArray(data.templates)) {
        setTemplates(data.templates);
        if (!selectedId && data.templates[0]) {
          setSelectedId(data.templates[0].id);
        }
      }
    } catch {
      toast.error('Failed to load WhatsApp reply templates');
    } finally {
      setLoading(false);
    }
  }, [selectedId]);

  useEffect(() => {
    loadTemplates();
  }, [loadTemplates]);

  useEffect(() => {
    if (!previewServiceId && services[0]) {
      setPreviewServiceId(services[0].id);
    }
  }, [services, previewServiceId]);

  const selectedTemplate = useMemo(
    () => templates.find((t) => t.id === selectedId) ?? templates[0] ?? null,
    [templates, selectedId],
  );

  useEffect(() => {
    if (!selectedTemplate) return;
    setDraftName(selectedTemplate.name);
    setDraftBodyBn(selectedTemplate.body_bn);
    setDraftBodyEn(selectedTemplate.body_en);
    setDraftLangMode(selectedTemplate.language);
    setDraftEnabled(selectedTemplate.is_enabled);
    setDraftFmt({
      ...DEFAULT_DOCUMENT_FORMATTING,
      ...(selectedTemplate.formatting_config ?? {}),
    });
  }, [selectedTemplate]);

  const sampleService = useMemo(
    () => services.find((s) => s.id === previewServiceId) ?? services[0] ?? null,
    [services, previewServiceId],
  );

  // Build real-time WhatsApp message text reflecting edits immediately
  const livePreviewText = useMemo(() => {
    if (!selectedTemplate) return '';
    const rawBody =
      previewLang === 'en' && draftBodyEn.trim() ? draftBodyEn : draftBodyBn;

    if (
      selectedTemplate.template_key === 'service_selection' &&
      sampleService
    ) {
      return renderServiceDocumentChecklist(sampleService, previewLang, draftFmt);
    }

    const mandSym = draftFmt.mandatorySymbol || '✅';
    const addSym = draftFmt.additionalSymbol || '-';
    const svcName =
      sampleService
        ? previewLang === 'en'
          ? sampleService.name_en
          : sampleService.name_bn
        : 'নতুন ভোটার কার্ড';

    const mandatoryLines = (sampleService?.mandatory_documents ?? [])
      .map(
        (d) =>
          `${mandSym} ${previewLang === 'en' ? d.name_en : d.name_bn}`,
      )
      .join('\n') || `${mandSym} আধার কার্ড\n${mandSym} পাসপোর্ট সাইজ ছবি`;

    const additionalLines = (sampleService?.additional_documents ?? [])
      .map(
        (d) =>
          `${addSym} ${previewLang === 'en' ? d.name_en : d.name_bn}`,
      )
      .join('\n') || `${addSym} রেশন কার্ড\n${addSym} ঠিকানার প্রমাণপত্র`;

    const serviceListStr = services
      .filter((s) => s.is_enabled && !s.is_archived)
      .slice(0, 12)
      .map(
        (s, idx) =>
          `${String(s.service_number ?? idx + 1).padStart(2, '0')}. ${
            previewLang === 'en' ? s.name_en : s.name_bn
          }`,
      )
      .join('\n');

    const mandHeading = `${draftFmt.headingEmoji || '📌'} ${
      previewLang === 'en'
        ? draftFmt.headingTextEn || 'Mandatory Documents'
        : draftFmt.headingTextBn || 'জরুরি ডকুমেন্ট'
    }`;
    const addHeading =
      previewLang === 'en'
        ? draftFmt.additionalHeadingEn || '📄 Additional Documents (If Required)'
        : draftFmt.additionalHeadingBn || '📄 অতিরিক্ত ডকুমেন্ট (প্রয়োজন হলে)';
    const specialNote =
      sampleService?.special_instructions ||
      (previewLang === 'en'
        ? 'Additional documents may be requested depending on the application type and portal rules.'
        : 'আবেদনের ধরন ও সরকারি পোর্টালের নিয়ম অনুযায়ী অতিরিক্ত ডকুমেন্ট প্রয়োজন হতে পারে।');

    return rawBody
      .replace(/\{\{service_name\}\}/g, svcName)
      .replace(/\{\{short_description\}\}/g, sampleService?.short_description || '')
      .replace(/\{\{mandatory_block\}\}/g, `${mandHeading}\n\n${mandatoryLines}`)
      .replace(/\{\{additional_block\}\}/g, `${addHeading}\n\n${additionalLines}`)
      .replace(/\{\{mandatory_documents\}\}/g, mandatoryLines)
      .replace(/\{\{additional_documents\}\}/g, additionalLines)
      .replace(/\{\{special_note\}\}/g, `${draftFmt.specialNotePrefix || 'ℹ️ বিশেষ তথ্য:'}\n${specialNote}`)
      .replace(/\{\{special_instructions\}\}/g, specialNote)
      .replace(/\{\{service_menu_items\}\}/g, serviceListStr || '01. নতুন ভোটার কার্ড\n02. প্যান কার্ড')
      .replace(/\{\{service_list\}\}/g, serviceListStr || '01. নতুন ভোটার কার্ড\n02. প্যান কার্ড')
      .replace(
        /\{\{application_process\}\}/g,
        sampleService?.application_process ||
          'প্রয়োজনীয় ডকুমেন্ট নিয়ে দোকানে যোগাযোগ করুন বা হোয়াটসঅ্যাপে পাঠান।',
      )
      .replace(/\{\{service_price\}\}/g, sampleService?.service_price || 'দোকানে নিশ্চিত করা হবে')
      .replace(/\{\{shop_name\}\}/g, draftFmt.footerShopName || 'সন্ধ্যা এন্টারপ্রাইজ')
      .replace(/\{\{shop_phone\}\}/g, draftFmt.footerPhone || '8145586606');
  }, [selectedTemplate, previewLang, draftBodyBn, draftBodyEn, draftFmt, sampleService, services]);

  const handleSave = async (makeDefault?: boolean) => {
    if (!selectedTemplate) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/ai/reply-templates/${selectedTemplate.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: draftName.trim(),
          language: draftLangMode,
          body_bn: draftBodyBn,
          body_en: draftBodyEn,
          formatting_config: draftFmt,
          is_enabled: draftEnabled,
          ...(makeDefault !== undefined ? { is_default: makeDefault } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? 'Failed to save template');
        return;
      }
      toast.success(
        makeDefault ? 'Saved as active default template' : 'Reply template saved cleanly',
      );
      await loadTemplates();
    } catch {
      toast.error('Error saving template');
    } finally {
      setSaving(false);
    }
  };

  const handleDuplicate = async () => {
    if (!selectedTemplate) return;
    setSaving(true);
    try {
      const res = await fetch('/api/ai/reply-templates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          duplicateFromId: selectedTemplate.id,
          name: `${draftName} (Custom Copy)`,
          body_bn: draftBodyBn,
          body_en: draftBodyEn,
          formatting_config: draftFmt,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? 'Failed to duplicate template');
        return;
      }
      toast.success('Template duplicated cleanly');
      await loadTemplates();
      setSelectedId(data.id);
    } catch {
      toast.error('Network error duplicating template');
    } finally {
      setSaving(false);
    }
  };

  const handleRestore = async (mode: 'previous' | 'factory') => {
    if (!selectedTemplate) return;
    setSaving(true);
    try {
      const res = await fetch(
        `/api/ai/reply-templates/${selectedTemplate.id}/restore`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ mode }),
        },
      );
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? 'Could not restore template');
        return;
      }
      toast.success(
        mode === 'factory'
          ? 'Restored clean default template'
          : 'Restored previous saved version',
      );
      await loadTemplates();
    } catch {
      toast.error('Error restoring template');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!selectedTemplate) return;
    if (!confirm(`Delete custom template "${selectedTemplate.name}"?`)) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/ai/reply-templates/${selectedTemplate.id}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? 'Could not delete template');
        return;
      }
      toast.success('Custom template deleted');
      setSelectedId('');
      await loadTemplates();
    } catch {
      toast.error('Error deleting template');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2 py-12 text-xs text-muted-foreground">
        <Loader2 className="size-4 animate-spin" />
        Loading WhatsApp Reply Templates...
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-[260px_1fr_360px]">
      {/* Column 1: 14 Template List */}
      <div className="rounded-xl border border-border/80 bg-background/50 overflow-hidden flex flex-col max-h-[760px]">
        <div className="border-b border-border/60 bg-muted/30 px-3 py-2 flex items-center justify-between">
          <span className="text-xs font-bold flex items-center gap-1.5">
            <Palette className="size-3.5 text-primary" />
            Reply Templates ({templates.length})
          </span>
        </div>
        <div className="divide-y divide-border/50 overflow-y-auto flex-1">
          {templates.map((tpl) => {
            const active = selectedTemplate?.id === tpl.id;
            return (
              <button
                key={tpl.id}
                type="button"
                onClick={() => setSelectedId(tpl.id)}
                className={`w-full text-left px-3 py-2.5 transition-colors hover:bg-muted/40 ${
                  active ? 'bg-primary/10 border-l-2 border-l-primary' : ''
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-foreground truncate">
                    {tpl.name}
                  </span>
                  {!tpl.is_enabled && (
                    <Badge variant="outline" className="text-[9px] px-1 py-0 text-muted-foreground">
                      Off
                    </Badge>
                  )}
                </div>
                <div className="text-[10px] text-muted-foreground truncate mt-0.5">
                  {tpl.description || tpl.template_key}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Column 2: Design & Copy Editor */}
      {selectedTemplate ? (
        <div className="rounded-xl border border-border/80 bg-background/50 p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-3">
            <div>
              <h4 className="text-sm font-bold">{selectedTemplate.name}</h4>
              <p className="text-[11px] text-muted-foreground">
                Key: <code className="text-[10px]">{selectedTemplate.template_key}</code> • v
                {selectedTemplate.version}
              </p>
            </div>
            {canEdit && (
              <div className="flex items-center gap-2">
                <Switch checked={draftEnabled} onCheckedChange={setDraftEnabled} />
                <span className="text-xs">{draftEnabled ? 'Enabled' : 'Disabled'}</span>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-xs">
            <div>
              <Label className="text-xs">Template Name</Label>
              <Input
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                disabled={!canEdit}
                className="mt-1 h-8 text-xs"
              />
            </div>
            <div>
              <Label className="text-xs">Language Support</Label>
              <select
                value={draftLangMode}
                disabled={!canEdit}
                onChange={(e) =>
                  setDraftLangMode(e.target.value as 'bn' | 'en' | 'bilingual')
                }
                className="mt-1 h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
              >
                <option value="bilingual">Bilingual (Bengali + English)</option>
                <option value="bn">Bengali Primary</option>
                <option value="en">English Primary</option>
              </select>
            </div>
          </div>

          {/* Formatting & Design Controls */}
          <div className="rounded-lg border border-border/60 bg-muted/20 p-3 space-y-3 text-xs">
            <div className="font-semibold text-foreground">
              Document Layout & Symbol Design Controls
            </div>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div>
                <Label className="text-[11px]">Heading Emoji</Label>
                <Input
                  value={draftFmt.headingEmoji ?? '📌'}
                  disabled={!canEdit}
                  onChange={(e) =>
                    setDraftFmt((f) => ({ ...f, headingEmoji: e.target.value }))
                  }
                  className="mt-1 h-7 text-xs"
                />
              </div>
              <div>
                <Label className="text-[11px]">Mandatory Symbol</Label>
                <Input
                  value={draftFmt.mandatorySymbol ?? '✅'}
                  disabled={!canEdit}
                  onChange={(e) =>
                    setDraftFmt((f) => ({ ...f, mandatorySymbol: e.target.value }))
                  }
                  className="mt-1 h-7 text-xs"
                />
              </div>
              <div>
                <Label className="text-[11px]">Additional Symbol</Label>
                <Input
                  value={draftFmt.additionalSymbol ?? '-'}
                  disabled={!canEdit}
                  onChange={(e) =>
                    setDraftFmt((f) => ({ ...f, additionalSymbol: e.target.value }))
                  }
                  className="mt-1 h-7 text-xs"
                />
              </div>
              <div>
                <Label className="text-[11px]">Line Spacing</Label>
                <select
                  value={draftFmt.lineSpacing ?? 'normal'}
                  disabled={!canEdit}
                  onChange={(e) =>
                    setDraftFmt((f) => ({
                      ...f,
                      lineSpacing: e.target.value as 'compact' | 'normal' | 'relaxed',
                    }))
                  }
                  className="mt-1 h-7 w-full rounded-md border border-input bg-background px-1.5 text-xs"
                >
                  <option value="compact">Compact</option>
                  <option value="normal">Normal</option>
                  <option value="relaxed">Relaxed</option>
                </select>
              </div>
              <div className="col-span-2">
                <Label className="text-[11px]">Mandatory Section Heading (BN)</Label>
                <Input
                  value={draftFmt.headingTextBn ?? 'জরুরি ডকুমেন্ট'}
                  disabled={!canEdit}
                  onChange={(e) =>
                    setDraftFmt((f) => ({ ...f, headingTextBn: e.target.value }))
                  }
                  className="mt-1 h-7 text-xs"
                />
              </div>
              <div className="col-span-2">
                <Label className="text-[11px]">Additional Section Heading (BN)</Label>
                <Input
                  value={
                    draftFmt.additionalHeadingBn ?? '📄 অতিরিক্ত ডকুমেন্ট (প্রয়োজন হলে)'
                  }
                  disabled={!canEdit}
                  onChange={(e) =>
                    setDraftFmt((f) => ({ ...f, additionalHeadingBn: e.target.value }))
                  }
                  className="mt-1 h-7 text-xs"
                />
              </div>
              <div className="col-span-2">
                <Label className="text-[11px]">Footer Shop Name</Label>
                <Input
                  value={draftFmt.footerShopName ?? 'সন্ধ্যা এন্টারপ্রাইজ'}
                  disabled={!canEdit}
                  onChange={(e) =>
                    setDraftFmt((f) => ({ ...f, footerShopName: e.target.value }))
                  }
                  className="mt-1 h-7 text-xs"
                />
              </div>
              <div className="col-span-2">
                <Label className="text-[11px]">Footer Phone</Label>
                <Input
                  value={draftFmt.footerPhone ?? '8145586606'}
                  disabled={!canEdit}
                  onChange={(e) =>
                    setDraftFmt((f) => ({ ...f, footerPhone: e.target.value }))
                  }
                  className="mt-1 h-7 text-xs"
                />
              </div>
            </div>
          </div>

          <div className="space-y-3 text-xs">
            <div>
              <Label className="text-xs">Bengali WhatsApp Message Design *</Label>
              <Textarea
                rows={7}
                value={draftBodyBn}
                disabled={!canEdit}
                onChange={(e) => setDraftBodyBn(e.target.value)}
                className="mt-1 font-mono text-xs"
              />
            </div>

            <div>
              <Label className="text-xs">English WhatsApp Message Design</Label>
              <Textarea
                rows={5}
                value={draftBodyEn}
                disabled={!canEdit}
                onChange={(e) => setDraftBodyEn(e.target.value)}
                className="mt-1 font-mono text-xs"
              />
            </div>
            <p className="text-[11px] text-muted-foreground">
              Placeholders supported: <code>{'{{service_name}}'}</code>,{' '}
              <code>{'{{mandatory_documents}}'}</code>,{' '}
              <code>{'{{additional_documents}}'}</code>,{' '}
              <code>{'{{service_list}}'}</code>, <code>{'{{shop_name}}'}</code>,{' '}
              <code>{'{{shop_phone}}'}</code>. Use <code>*bold*</code> for WhatsApp bold formatting.
            </p>
          </div>

          {canEdit && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border/60">
              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={handleDuplicate}
                  disabled={saving}
                  className="h-7 gap-1 text-[11px]"
                >
                  <Copy className="size-3" />
                  Duplicate
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => handleRestore('previous')}
                  disabled={saving || !selectedTemplate.previous_body_bn}
                  className="h-7 gap-1 text-[11px]"
                >
                  <RotateCcw className="size-3" />
                  Undo Last Save
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => handleRestore('factory')}
                  disabled={saving}
                  className="h-7 gap-1 text-[11px]"
                >
                  <RefreshCw className="size-3" />
                  Reset Default
                </Button>
                {!selectedTemplate.is_default && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={handleDelete}
                    disabled={saving}
                    className="h-7 px-2 text-destructive"
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => handleSave(true)}
                  disabled={saving}
                  className="h-7 gap-1 text-[11px]"
                >
                  <Star className="size-3" />
                  Save as Default
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => handleSave()}
                  disabled={saving}
                  className="h-7 gap-1.5 text-xs bg-primary text-primary-foreground"
                >
                  {saving ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <Save className="size-3.5" />
                  )}
                  Save Design
                </Button>
              </div>
            </div>
          )}
        </div>
      ) : null}

      {/* Column 3: LIVE WHATSAPP CONVERSATION PREVIEW */}
      <div className="rounded-xl border border-border/80 overflow-hidden flex flex-col bg-background/60">
        <div className="bg-[#075e54] text-white px-3.5 py-2.5 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-xs font-bold truncate">
              {draftFmt.footerShopName || 'সন্ধ্যা এন্টারপ্রাইজ'} (Priya AI)
            </div>
            <div className="text-[10px] text-emerald-100">
              Live WhatsApp Text Preview (Real Platform Formatting)
            </div>
          </div>
          <div className="flex items-center gap-1 bg-black/20 rounded-md p-0.5 text-[10px]">
            <button
              type="button"
              onClick={() => setPreviewLang('bn')}
              className={`px-2 py-0.5 rounded ${
                previewLang === 'bn' ? 'bg-white text-[#075e54] font-semibold' : 'text-white/80'
              }`}
            >
              BN
            </button>
            <button
              type="button"
              onClick={() => setPreviewLang('en')}
              className={`px-2 py-0.5 rounded ${
                previewLang === 'en' ? 'bg-white text-[#075e54] font-semibold' : 'text-white/80'
              }`}
            >
              EN
            </button>
          </div>
        </div>

        {/* Service selector for document preview */}
        {services.length > 0 && (
          <div className="border-b border-border/50 bg-muted/30 px-3 py-1.5 flex items-center gap-2 text-[11px]">
            <span className="text-muted-foreground shrink-0">Preview Data:</span>
            <select
              value={previewServiceId}
              onChange={(e) => setPreviewServiceId(e.target.value)}
              className="h-6 flex-1 rounded border border-input bg-background px-1.5 text-[11px]"
            >
              {services
                .filter((s) => !s.is_archived)
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name_bn} ({s.name_en})
                  </option>
                ))}
            </select>
          </div>
        )}

        {/* Authentic WhatsApp Bubble Area */}
        <div className="flex-1 p-3.5 space-y-3 bg-[#efeae2] dark:bg-[#0b141a] min-h-[420px] max-h-[640px] overflow-y-auto">
          {/* Incoming Customer Bubble on Left */}
          <div className="flex justify-start">
            <div className="max-w-[82%] rounded-xl rounded-tl-none bg-white dark:bg-[#202c33] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 shadow-sm">
              <div>
                {selectedTemplate
                  ? (SAMPLE_CUSTOMER_PROMPT[selectedTemplate.template_key]?.[previewLang] ??
                    SAMPLE_CUSTOMER_PROMPT.service_selection[previewLang])
                  : '...'}
              </div>
              <div className="text-[10px] text-slate-400 text-right mt-1">10:30 AM</div>
            </div>
          </div>

          {/* Outgoing Sandhya Enterprise / Priya Bubble on Right */}
          <div className="flex justify-end">
            <div className="max-w-[90%] rounded-xl rounded-tr-none bg-[#d9fdd3] dark:bg-[#005c4b] px-3.5 py-2.5 text-xs text-slate-900 dark:text-slate-50 shadow-sm leading-relaxed break-words">
              {renderWhatsAppBoldLines(livePreviewText)}
              <div className="flex items-center justify-end gap-1 text-[10px] text-slate-500 dark:text-emerald-200/80 mt-1.5">
                <span>10:30 AM</span>
                <CheckCheck className="size-3 text-sky-500 dark:text-sky-300" />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
