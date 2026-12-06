"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import type { Contact, MessageTemplate } from "@/types";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  AlertCircle,
  Ban,
  Check,
  Clock,
  FileText,
  Image as ImageIcon,
  LayoutTemplate,
  Loader2,
  MessageSquarePlus,
  Mic,
  Paperclip,
  Phone,
  Search,
  Send,
  UserCheck,
  Video,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import { parseInternationalPhone } from "@/lib/whatsapp/phone-utils";
import { extractTemplateVariables } from "@/lib/whatsapp/template-validators";
import {
  uploadAccountMedia,
  deleteAccountMedia,
  MEDIA_MAX_BYTES_BY_KIND,
} from "@/lib/storage/upload-media";
import { CHAT_MEDIA_BUCKET, type ComposerMediaKind } from "./message-composer";

export interface StartNewChatDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialContact?: Contact | null;
  initialPhone?: string;
  onChatStarted?: (result: { conversationId: string; contactId: string }) => void;
}

type TargetMode = "new_phone" | "existing_contact";
type ComposerMode = "text" | "template";

interface RecipientInspection {
  loading: boolean;
  validPhone: boolean;
  normalizedPhone: string;
  blocked: boolean;
  windowOpen: boolean;
  whatsappConnected: boolean;
  conversationId: string | null;
  contactName?: string | null;
}

const COUNTRY_CODES = [
  { label: "+91 (IN)", code: "+91" },
  { label: "+1 (US/CA)", code: "+1" },
  { label: "+44 (UK)", code: "+44" },
  { label: "+971 (UAE)", code: "+971" },
  { label: "+65 (SG)", code: "+65" },
  { label: "+55 (BR)", code: "+55" },
  { label: "+82 (KR)", code: "+82" },
];

export function StartNewChatDialog({
  open,
  onOpenChange,
  initialContact = null,
  initialPhone = "",
  onChatStarted,
}: StartNewChatDialogProps) {
  const t = useTranslations("Inbox.startChat");
  const { accountId } = useAuth();

  const [targetMode, setTargetMode] = useState<TargetMode>("new_phone");
  const [phoneInput, setPhoneInput] = useState("");
  const [customerName, setCustomerName] = useState("");

  const [contactSearch, setContactSearch] = useState("");
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [loadingContacts, setLoadingContacts] = useState(false);
  const [selectedContact, setSelectedContact] = useState<Contact | null>(null);

  const [composerMode, setComposerMode] = useState<ComposerMode>("template");
  const [messageText, setMessageText] = useState("");
  const [attachment, setAttachment] = useState<{
    kind: ComposerMediaKind;
    mediaUrl: string;
    path: string;
    filename: string;
  } | null>(null);
  const [uploadingMedia, setUploadingMedia] = useState(false);

  const [templates, setTemplates] = useState<MessageTemplate[]>([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState("");
  const [templateParams, setTemplateParams] = useState<string[]>([]);

  const [inspection, setInspection] = useState<RecipientInspection>({
    loading: false,
    validPhone: false,
    normalizedPhone: "",
    blocked: false,
    windowOpen: false,
    whatsappConnected: true,
    conversationId: null,
  });

  const [sending, setSending] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [pendingMediaKind, setPendingMediaKind] = useState<ComposerMediaKind>("image");

  // Reset modal whenever opened
  useEffect(() => {
    if (!open) return;
    setSubmitError(null);
    setMessageText("");
    setAttachment(null);
    setContactSearch("");
    setSelectedTemplateId("");
    setTemplateParams([]);

    if (initialContact) {
      setTargetMode("existing_contact");
      setSelectedContact(initialContact);
      setPhoneInput("");
      setCustomerName(initialContact.name ?? "");
    } else {
      setTargetMode("new_phone");
      setSelectedContact(null);
      setPhoneInput(initialPhone || "");
      setCustomerName("");
    }

    const supabase = createClient();
    let cancelled = false;
    setLoadingContacts(true);

    Promise.all([
      supabase.from("contacts").select("*").order("updated_at", { ascending: false }).limit(200),
      supabase
        .from("message_templates")
        .select("*")
        .eq("status", "APPROVED")
        .eq("is_archived", false)
        .order("name"),
    ]).then(([cRes, tplRes]) => {
      if (cancelled) return;
      setContacts((cRes.data as Contact[]) ?? []);
      setTemplates((tplRes.data as MessageTemplate[]) ?? []);
      setLoadingContacts(false);
    });

    return () => {
      cancelled = true;
    };
  }, [open, initialContact, initialPhone]);

  // Live phone & contact check (block status + 24h session window + WhatsApp status)
  useEffect(() => {
    if (!open) return;

    const contactId = targetMode === "existing_contact" ? selectedContact?.id : undefined;
    const rawPhone = targetMode === "new_phone" ? phoneInput.trim() : undefined;

    if (targetMode === "new_phone" && !rawPhone) {
      setInspection({
        loading: false,
        validPhone: false,
        normalizedPhone: "",
        blocked: false,
        windowOpen: false,
        whatsappConnected: true,
        conversationId: null,
      });
      setComposerMode("template");
      return;
    }

    if (targetMode === "existing_contact" && !contactId) {
      setInspection({
        loading: false,
        validPhone: false,
        normalizedPhone: "",
        blocked: false,
        windowOpen: false,
        whatsappConnected: true,
        conversationId: null,
      });
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setInspection((prev) => ({ ...prev, loading: true }));
      try {
        const qs = new URLSearchParams();
        if (contactId) qs.set("contactId", contactId);
        if (rawPhone) qs.set("phone", rawPhone);
        const res = await fetch(`/api/inbox/start-chat?${qs.toString()}`);
        const data = await res.json().catch(() => ({}));
        if (cancelled) return;

        const windowOpen = Boolean(data.windowOpen);
        setInspection({
          loading: false,
          validPhone: Boolean(data.validPhone),
          normalizedPhone: data.normalizedPhone || "",
          blocked: Boolean(data.blocked),
          windowOpen,
          whatsappConnected: data.whatsappConnected !== false,
          conversationId: data.conversationId ?? null,
          contactName: data.contact?.name ?? null,
        });
        setComposerMode(windowOpen ? "text" : "template");
      } catch {
        if (!cancelled) {
          setInspection((prev) => ({ ...prev, loading: false }));
        }
      }
    }, 250);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, targetMode, phoneInput, selectedContact]);

  const filteredContacts = useMemo(() => {
    const q = contactSearch.trim().toLowerCase();
    if (!q) return contacts.slice(0, 50);
    return contacts
      .filter((c) => {
        const name = c.name?.toLowerCase() ?? "";
        const phone = c.phone?.toLowerCase() ?? "";
        const addr = c.address?.toLowerCase() ?? "";
        return name.includes(q) || phone.includes(q) || addr.includes(q);
      })
      .slice(0, 50);
  }, [contacts, contactSearch]);

  const selectedTemplate = useMemo(
    () => templates.find((tpl) => tpl.id === selectedTemplateId) ?? null,
    [templates, selectedTemplateId],
  );

  useEffect(() => {
    if (!selectedTemplate) {
      setTemplateParams([]);
      return;
    }
    const vars = extractTemplateVariables(selectedTemplate.body_text || "");
    const fallbackName =
      (targetMode === "existing_contact"
        ? selectedContact?.name
        : customerName.trim() || inspection.contactName) || "";
    setTemplateParams(vars.map((_, idx) => (idx === 0 && fallbackName ? fallbackName : "")));
  }, [selectedTemplate, targetMode, selectedContact, customerName, inspection.contactName]);

  const renderedTemplatePreview = useMemo(() => {
    if (!selectedTemplate) return "";
    const vars = extractTemplateVariables(selectedTemplate.body_text || "");
    return (selectedTemplate.body_text || "").replace(
      /\{\{([A-Za-z0-9_]+)\}\}/g,
      (match, key: string) => {
        const val = templateParams[vars.indexOf(key)];
        return val && val.trim().length > 0 ? val : match;
      },
    );
  }, [selectedTemplate, templateParams]);

  const localPhoneParsed =
    targetMode === "new_phone" && phoneInput.trim().length > 0
      ? parseInternationalPhone(phoneInput.trim())
      : null;

  async function handleFilePicked(file: File) {
    if (!accountId) {
      toast.error(t("missingAccount"));
      return;
    }
    const maxBytes = MEDIA_MAX_BYTES_BY_KIND[pendingMediaKind];
    if (file.size > maxBytes) {
      toast.error(
        t("fileTooLarge", {
          size: (file.size / (1024 * 1024)).toFixed(1),
          max: Math.round(maxBytes / (1024 * 1024)),
        }),
      );
      return;
    }

    setUploadingMedia(true);
    try {
      const uploaded = await uploadAccountMedia(CHAT_MEDIA_BUCKET, file);
      setAttachment({
        kind: pendingMediaKind,
        mediaUrl: uploaded.publicUrl,
        path: uploaded.path,
        filename: file.name,
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("uploadFailed"));
    } finally {
      setUploadingMedia(false);
    }
  }

  async function clearAttachment() {
    const prev = attachment;
    setAttachment(null);
    if (prev?.path) {
      await deleteAccountMedia(CHAT_MEDIA_BUCKET, prev.path).catch(() => undefined);
    }
  }

  const targetReady =
    targetMode === "existing_contact"
      ? Boolean(selectedContact)
      : Boolean(localPhoneParsed);

  const hasSendableContent =
    composerMode === "template"
      ? Boolean(selectedTemplate)
      : Boolean(attachment || messageText.trim());

  const canSend =
    targetReady &&
    !inspection.loading &&
    !inspection.blocked &&
    inspection.whatsappConnected &&
    (composerMode === "template" || inspection.windowOpen) &&
    hasSendableContent &&
    !uploadingMedia &&
    !sending;

  async function handleSend() {
    if (!canSend) return;
    setSubmitError(null);
    setSending(true);
    try {
      const payload =
        composerMode === "template" && selectedTemplate
          ? {
              ...(targetMode === "existing_contact"
                ? { contactId: selectedContact!.id }
                : {
                    phone: phoneInput.trim(),
                    name: customerName.trim() || undefined,
                  }),
              messageType: "template",
              templateName: selectedTemplate.name,
              templateLanguage: selectedTemplate.language || "en",
              templateParams,
              contentText: renderedTemplatePreview,
            }
          : {
              ...(targetMode === "existing_contact"
                ? { contactId: selectedContact!.id }
                : {
                    phone: phoneInput.trim(),
                    name: customerName.trim() || undefined,
                  }),
              messageType: attachment ? attachment.kind : "text",
              contentText:
                attachment?.kind === "document"
                  ? messageText.trim() || attachment.filename
                  : messageText.trim() || null,
              mediaUrl: attachment?.mediaUrl || null,
              filename: attachment?.filename || null,
            };

      const res = await fetch("/api/inbox/start-chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = data?.error || t("sendFailed");
        setSubmitError(msg);
        toast.error(msg);
        return;
      }

      toast.success(t("sendSuccess"));
      onOpenChange(false);
      onChatStarted?.({
        conversationId: data.conversationId,
        contactId: data.contactId,
      });
    } catch {
      const msg = t("networkError");
      setSubmitError(msg);
      toast.error(msg);
    } finally {
      setSending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl border-border bg-card">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <MessageSquarePlus className="h-4 w-4 text-primary" />
            {t("title")}
          </DialogTitle>
          <DialogDescription>{t("description")}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {/* Recipient Mode Tabs */}
          <div className="grid grid-cols-2 gap-2">
            <Button
              type="button"
              variant={targetMode === "new_phone" ? "default" : "outline"}
              size="sm"
              onClick={() => {
                setTargetMode("new_phone");
                setSubmitError(null);
              }}
              className="gap-1.5"
            >
              <Phone className="h-3.5 w-3.5" />
              {t("newPhoneTab")}
            </Button>
            <Button
              type="button"
              variant={targetMode === "existing_contact" ? "default" : "outline"}
              size="sm"
              onClick={() => {
                setTargetMode("existing_contact");
                setSubmitError(null);
              }}
              className="gap-1.5"
            >
              <UserCheck className="h-3.5 w-3.5" />
              {t("existingContactTab")}
            </Button>
          </div>

          {targetMode === "new_phone" ? (
            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="start-chat-phone" className="text-xs">
                  {t("phoneLabel")}
                </Label>
                <div className="flex gap-2">
                  <select
                    aria-label="Country code prefix"
                    onChange={(e) => {
                      const code = e.target.value;
                      if (!code) return;
                      if (!phoneInput.trim()) {
                        setPhoneInput(code);
                      } else if (!phoneInput.trim().startsWith("+")) {
                        setPhoneInput(`${code}${phoneInput.trim()}`);
                      }
                    }}
                    className="w-28 shrink-0 rounded-md border border-border bg-background px-2 text-xs text-foreground"
                    defaultValue=""
                  >
                    <option value="">{t("codePrefix")}</option>
                    {COUNTRY_CODES.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                  <Input
                    id="start-chat-phone"
                    value={phoneInput}
                    onChange={(e) => setPhoneInput(e.target.value)}
                    placeholder="+919876543210"
                    className="flex-1 text-sm"
                  />
                </div>
                {phoneInput.trim().length > 0 && !localPhoneParsed && (
                  <p className="text-[11px] text-rose-400">{t("invalidPhoneHint")}</p>
                )}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="start-chat-name" className="text-xs">
                  {t("customerNameLabel")}
                </Label>
                <Input
                  id="start-chat-name"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder={t("customerNamePlaceholder")}
                  className="text-sm"
                />
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="relative">
                <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={contactSearch}
                  onChange={(e) => setContactSearch(e.target.value)}
                  placeholder={t("searchContactPlaceholder")}
                  className="pl-8 text-sm"
                />
              </div>
              <ScrollArea className="h-36 rounded-md border border-border">
                {loadingContacts ? (
                  <div className="flex items-center justify-center py-6 text-xs text-muted-foreground">
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    {t("loadingContacts")}
                  </div>
                ) : filteredContacts.length === 0 ? (
                  <div className="py-6 text-center text-xs text-muted-foreground">
                    {t("noContactsFound")}
                  </div>
                ) : (
                  <div className="divide-y divide-border/60">
                    {filteredContacts.map((c) => {
                      const selected = selectedContact?.id === c.id;
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => setSelectedContact(c)}
                          className={cn(
                            "flex w-full items-center justify-between px-3 py-2 text-left text-xs transition-colors hover:bg-muted/60",
                            selected && "bg-primary/10",
                          )}
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 font-medium text-foreground">
                              <span className="truncate">{c.name || c.phone}</span>
                              {c.is_blocked && (
                                <Badge variant="destructive" className="px-1 py-0 text-[10px]">
                                  {t("blockedBadge")}
                                </Badge>
                              )}
                            </div>
                            <div className="text-[11px] text-muted-foreground truncate">
                              {c.phone}
                              {c.address ? ` • ${c.address}` : ""}
                            </div>
                          </div>
                          {selected && <Check className="h-4 w-4 shrink-0 text-primary" />}
                        </button>
                      );
                    })}
                  </div>
                )}
              </ScrollArea>
            </div>
          )}

          {/* Recipient & Session Window Status */}
          {!inspection.whatsappConnected && (
            <div className="flex items-center gap-2 rounded-md border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{t("whatsappDisconnected")}</span>
            </div>
          )}

          {targetReady && inspection.whatsappConnected && (
            <div>
              {inspection.loading ? (
                <div className="flex items-center gap-2 rounded-md border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  {t("checkingRecipient")}
                </div>
              ) : inspection.blocked ? (
                <div className="flex items-center gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                  <Ban className="h-4 w-4 shrink-0" />
                  <span>{t("recipientBlocked")}</span>
                </div>
              ) : inspection.windowOpen ? (
                <div className="flex items-center justify-between gap-2 rounded-md border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-300">
                  <span className="flex items-center gap-2">
                    <Check className="h-3.5 w-3.5 shrink-0" />
                    {t("sessionOpenInfo")}
                  </span>
                  <div className="flex gap-1">
                    <Button
                      type="button"
                      size="sm"
                      variant={composerMode === "text" ? "default" : "outline"}
                      onClick={() => setComposerMode("text")}
                      className="h-6 px-2 text-[11px]"
                    >
                      {t("freeMessageTab")}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant={composerMode === "template" ? "default" : "outline"}
                      onClick={() => setComposerMode("template")}
                      className="h-6 px-2 text-[11px]"
                    >
                      {t("templateTab")}
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                  <Clock className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                  <span>{t("templateRequiredInfo")}</span>
                </div>
              )}
            </div>
          )}

          {/* Composer Section */}
          {composerMode === "template" || !inspection.windowOpen ? (
            <div className="space-y-3 rounded-lg border border-border bg-muted/30 p-3">
              <div className="flex items-center justify-between">
                <Label className="flex items-center gap-1.5 text-xs font-medium">
                  <LayoutTemplate className="h-3.5 w-3.5 text-primary" />
                  {t("approvedTemplateLabel")}
                </Label>
                <span className="text-[11px] text-muted-foreground">
                  {t("templatesCount", { count: templates.length })}
                </span>
              </div>

              {templates.length === 0 ? (
                <p className="rounded-md border border-dashed border-border px-3 py-4 text-center text-xs text-muted-foreground">
                  {t("noApprovedTemplates")}
                </p>
              ) : (
                <>
                  <select
                    value={selectedTemplateId}
                    onChange={(e) => setSelectedTemplateId(e.target.value)}
                    className="w-full rounded-md border border-border bg-background px-3 py-2 text-xs text-foreground"
                  >
                    <option value="">{t("chooseTemplatePlaceholder")}</option>
                    {templates.map((tpl) => (
                      <option key={tpl.id} value={tpl.id}>
                        {tpl.name} ({tpl.language || "en"}) • {tpl.category}
                      </option>
                    ))}
                  </select>

                  {selectedTemplate && templateParams.length > 0 && (
                    <div className="space-y-1.5">
                      <Label className="text-[11px] text-muted-foreground">
                        {t("templateVariablesLabel")}
                      </Label>
                      {templateParams.map((val, idx) => (
                        <Input
                          key={idx}
                          value={val}
                          onChange={(e) => {
                            const next = [...templateParams];
                            next[idx] = e.target.value;
                            setTemplateParams(next);
                          }}
                          placeholder={`Value for {{${idx + 1}}}`}
                          className="h-8 text-xs"
                        />
                      ))}
                    </div>
                  )}

                  {selectedTemplate && (
                    <div className="rounded-md border border-border bg-background/60 p-2.5 text-xs">
                      <div className="mb-1 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                        {t("messagePreviewLabel")}
                      </div>
                      <p className="whitespace-pre-wrap text-foreground">
                        {renderedTemplatePreview}
                      </p>
                    </div>
                  )}
                </>
              )}
            </div>
          ) : (
            <div className="space-y-2.5 rounded-lg border border-border bg-muted/30 p-3">
              <Textarea
                value={messageText}
                onChange={(e) => setMessageText(e.target.value)}
                rows={3}
                placeholder={
                  attachment ? t("captionPlaceholder") : t("messagePlaceholder")
                }
                className="bg-background text-sm"
              />

              {/* Media Upload Controls (within 24h window) */}
              <input
                ref={fileInputRef}
                type="file"
                className="hidden"
                accept={
                  pendingMediaKind === "image"
                    ? "image/jpeg,image/png,image/webp"
                    : pendingMediaKind === "video"
                      ? "video/mp4,video/3gpp"
                      : pendingMediaKind === "audio"
                        ? "audio/*"
                        : ".pdf,.doc,.docx,.xls,.xlsx,.txt"
                }
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (f) void handleFilePicked(f);
                }}
              />

              {attachment ? (
                <div className="flex items-center justify-between rounded-md border border-border bg-background px-2.5 py-1.5 text-xs">
                  <div className="flex items-center gap-2 truncate">
                    <Paperclip className="h-3.5 w-3.5 shrink-0 text-primary" />
                    <span className="truncate font-medium">{attachment.filename}</span>
                    <Badge variant="outline" className="text-[10px] uppercase">
                      {attachment.kind}
                    </Badge>
                  </div>
                  <button
                    type="button"
                    onClick={() => void clearAttachment()}
                    className="ml-2 text-muted-foreground hover:text-foreground"
                    aria-label="Remove attachment"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="mr-1 text-[11px] text-muted-foreground">
                    {t("attachLabel")}:
                  </span>
                  {(
                    [
                      ["image", ImageIcon, t("mediaImage")],
                      ["video", Video, t("mediaVideo")],
                      ["document", FileText, t("mediaDocument")],
                      ["audio", Mic, t("mediaAudio")],
                    ] as const
                  ).map(([kind, Icon, label]) => (
                    <Button
                      key={kind}
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={uploadingMedia}
                      onClick={() => {
                        setPendingMediaKind(kind);
                        window.setTimeout(() => fileInputRef.current?.click(), 0);
                      }}
                      className="h-7 gap-1 px-2 text-[11px]"
                    >
                      <Icon className="h-3 w-3" />
                      {label}
                    </Button>
                  ))}
                  {uploadingMedia && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
                  )}
                </div>
              )}
            </div>
          )}

          {submitError && (
            <div className="flex items-start gap-2 rounded-md border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{submitError}</span>
            </div>
          )}
        </div>

        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            {t("cancel")}
          </Button>
          <Button
            type="button"
            disabled={!canSend}
            onClick={() => void handleSend()}
            className="gap-1.5"
          >
            {sending ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Send className="h-3.5 w-3.5" />
            )}
            {sending ? t("sending") : t("sendMessageBtn")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
