"use client";

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { Contact, Conversation, Message, MessageForward, MessageTemplate } from "@/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  AlertTriangle,
  Ban,
  Check,
  Clock,
  Forward,
  LayoutTemplate,
  Loader2,
  Phone,
  Search,
  UserCheck,
} from "lucide-react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { extractTemplateVariables } from "@/lib/whatsapp/template-validators";
import { cn } from "@/lib/utils";

interface ForwardMessageDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  message: Message | null;
  conversations: Conversation[];
  sourceContactName?: string;
  onForwarded?: (targetConversationId: string) => void;
}

type TargetMode = "contact" | "phone";

interface TargetCheckState {
  loading: boolean;
  blocked: boolean;
  windowOpen: boolean;
  contactId?: string | null;
  conversationId?: string | null;
}

export function ForwardMessageDialog({
  open,
  onOpenChange,
  message,
  conversations,
  sourceContactName,
  onForwarded,
}: ForwardMessageDialogProps) {
  const t = useTranslations("Inbox.forward");

  const [mode, setMode] = useState<TargetMode>("contact");
  const [contactSearch, setContactSearch] = useState("");
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [loadingContacts, setLoadingContacts] = useState(false);

  const [selectedContact, setSelectedContact] = useState<Contact | null>(null);
  const [manualPhone, setManualPhone] = useState("");
  const [note, setNote] = useState("");

  const [targetCheck, setTargetCheck] = useState<TargetCheckState>({
    loading: false,
    blocked: false,
    windowOpen: true,
  });

  const [templates, setTemplates] = useState<MessageTemplate[]>([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>("");
  const [templateParams, setTemplateParams] = useState<string[]>([]);

  const [history, setHistory] = useState<MessageForward[]>([]);
  const [confirmStep, setConfirmStep] = useState(false);
  const [sending, setSending] = useState(false);

  // Reset form when dialog opens for a message
  useEffect(() => {
    if (!open || !message) return;
    setMode("contact");
    setContactSearch("");
    setSelectedContact(null);
    setManualPhone("");
    setNote("");
    setConfirmStep(false);
    setSelectedTemplateId("");
    setTemplateParams([]);
    setTargetCheck({ loading: false, blocked: false, windowOpen: true });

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
      fetch(`/api/inbox/messages/${message.id}/forward`)
        .then((r) => (r.ok ? r.json() : { forwards: [] }))
        .catch(() => ({ forwards: [] })),
    ]).then(([contactsRes, tplRes, fwdRes]) => {
      if (cancelled) return;
      setContacts((contactsRes.data as Contact[]) ?? []);
      setTemplates((tplRes.data as MessageTemplate[]) ?? []);
      setHistory((fwdRes.forwards as MessageForward[]) ?? []);
      setLoadingContacts(false);
    });

    return () => {
      cancelled = true;
    };
  }, [open, message]);

  // Check block + 24h session status whenever target selection changes
  useEffect(() => {
    if (!open || !message) return;
    const contactId = mode === "contact" ? selectedContact?.id : undefined;
    const phone = mode === "phone" ? manualPhone.trim() : undefined;

    if (!contactId && (!phone || phone.length < 7)) {
      setTargetCheck({ loading: false, blocked: false, windowOpen: true });
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setTargetCheck((prev) => ({ ...prev, loading: true }));
      try {
        const qs = new URLSearchParams();
        if (contactId) qs.set("targetContactId", contactId);
        if (phone) qs.set("targetPhone", phone);
        const res = await fetch(`/api/inbox/messages/${message.id}/forward?${qs.toString()}`);
        const data = await res.json().catch(() => ({}));
        if (cancelled) return;
        const st = data.targetStatus;
        setTargetCheck({
          loading: false,
          blocked: Boolean(st?.blocked),
          windowOpen: st ? Boolean(st.windowOpen) : false,
          contactId: st?.contactId ?? null,
          conversationId: st?.conversationId ?? null,
        });
      } catch {
        if (!cancelled) {
          setTargetCheck({ loading: false, blocked: false, windowOpen: false });
        }
      }
    }, 250);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, message, mode, selectedContact, manualPhone]);

  const conversationByContactId = useMemo(() => {
    const map = new Map<string, Conversation>();
    for (const c of conversations) {
      if (c.contact_id) map.set(c.contact_id, c);
    }
    return map;
  }, [conversations]);

  const filteredContacts = useMemo(() => {
    const q = contactSearch.trim().toLowerCase();
    const sourceList = contacts.length > 0
      ? contacts
      : conversations
          .map((c) => c.contact)
          .filter((c): c is Contact => Boolean(c));

    if (!q) return sourceList.slice(0, 50);
    return sourceList
      .filter((c) => {
        const name = c.name?.toLowerCase() ?? "";
        const phone = c.phone?.toLowerCase() ?? "";
        const addr = c.address?.toLowerCase() ?? "";
        return name.includes(q) || phone.includes(q) || addr.includes(q);
      })
      .slice(0, 50);
  }, [contacts, conversations, contactSearch]);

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
    const forwardedSummary =
      message?.content_text ||
      (message?.media_url ? `[${message.content_type}] ${message.media_url}` : `[${message?.content_type ?? "message"}]`);
    setTemplateParams(
      vars.map((_, idx) => (idx === 0 ? forwardedSummary.slice(0, 500) : "")),
    );
  }, [selectedTemplate, message]);

  const targetReady =
    mode === "contact"
      ? Boolean(selectedContact)
      : manualPhone.trim().length >= 7;

  const needsTemplate = targetReady && !targetCheck.loading && !targetCheck.windowOpen;
  const blockedTarget = targetReady && (targetCheck.blocked || Boolean(selectedContact?.is_blocked));
  const templateMissing = needsTemplate && !selectedTemplate;

  const canContinue =
    Boolean(message) &&
    targetReady &&
    !targetCheck.loading &&
    !blockedTarget &&
    !templateMissing;

  const targetDisplayLabel =
    mode === "contact"
      ? selectedContact?.name || selectedContact?.phone || ""
      : manualPhone.trim();

  async function handleSubmitForward() {
    if (!message || !canContinue) return;
    setSending(true);
    try {
      const res = await fetch(`/api/inbox/messages/${message.id}/forward`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(mode === "contact"
            ? { targetContactId: selectedContact!.id }
            : { targetPhone: manualPhone.trim() }),
          ...(note.trim() ? { note: note.trim() } : {}),
          ...(needsTemplate && selectedTemplate
            ? {
                templateName: selectedTemplate.name,
                templateLanguage: selectedTemplate.language || "en",
                templateParams,
              }
            : {}),
        }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(payload?.error || t("forwardFailed"));
        return;
      }
      toast.success(t("forwardSuccess", { target: targetDisplayLabel }));
      if (payload?.targetConversationId) {
        onForwarded?.(payload.targetConversationId);
      }
      onOpenChange(false);
    } catch {
      toast.error(t("forwardFailed"));
    } finally {
      setSending(false);
    }
  }

  const previewText = message
    ? message.content_text ||
      (message.content_type === "image"
        ? "Photo attachment"
        : message.content_type === "document"
          ? "Document attachment"
          : message.content_type === "video"
            ? "Video attachment"
            : message.content_type === "audio"
              ? "Audio attachment"
              : `[${message.content_type}]`)
    : "";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg border-border bg-card">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <Forward className="h-4 w-4 text-primary" />
            {t("title")}
          </DialogTitle>
          <DialogDescription>{t("description")}</DialogDescription>
        </DialogHeader>

        {message && (
          <div className="space-y-4">
            {/* Source message preview */}
            <div className="rounded-lg border border-border bg-muted/40 p-3 text-xs">
              <div className="mb-1 flex items-center justify-between text-[11px] text-muted-foreground">
                <span>
                  {t("originalSender")}:{" "}
                  <strong className="text-foreground">
                    {message.sender_type === "customer"
                      ? sourceContactName || "Customer"
                      : message.sender_type === "bot"
                        ? "AI Assistant"
                        : "Team Agent"}
                  </strong>
                </span>
                <Badge variant="outline" className="text-[10px] uppercase">
                  {message.content_type}
                </Badge>
              </div>
              <p className="line-clamp-3 whitespace-pre-wrap text-foreground">{previewText}</p>
            </div>

            {!confirmStep ? (
              <>
                {/* Mode switcher */}
                <div className="grid grid-cols-2 gap-2">
                  <Button
                    type="button"
                    variant={mode === "contact" ? "default" : "outline"}
                    size="sm"
                    onClick={() => setMode("contact")}
                    className="gap-1.5"
                  >
                    <UserCheck className="h-3.5 w-3.5" />
                    {t("selectContactTab")}
                  </Button>
                  <Button
                    type="button"
                    variant={mode === "phone" ? "default" : "outline"}
                    size="sm"
                    onClick={() => setMode("phone")}
                    className="gap-1.5"
                  >
                    <Phone className="h-3.5 w-3.5" />
                    {t("manualPhoneTab")}
                  </Button>
                </div>

                {mode === "contact" ? (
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
                    <ScrollArea className="h-44 rounded-md border border-border">
                      {loadingContacts ? (
                        <div className="flex items-center justify-center py-8 text-xs text-muted-foreground">
                          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                          {t("loadingContacts")}
                        </div>
                      ) : filteredContacts.length === 0 ? (
                        <div className="py-8 text-center text-xs text-muted-foreground">
                          {t("noContactsFound")}
                        </div>
                      ) : (
                        <div className="divide-y divide-border/60">
                          {filteredContacts.map((c) => {
                            const conv = conversationByContactId.get(c.id);
                            const isBlocked = Boolean(c.is_blocked || conv?.is_blocked);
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
                                    {isBlocked && (
                                      <Badge variant="destructive" className="px-1.5 py-0 text-[10px]">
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
                ) : (
                  <div className="space-y-1.5">
                    <Label htmlFor="forward-manual-phone" className="text-xs">
                      {t("manualPhoneLabel")}
                    </Label>
                    <Input
                      id="forward-manual-phone"
                      value={manualPhone}
                      onChange={(e) => setManualPhone(e.target.value)}
                      placeholder="+14155550123"
                      className="text-sm"
                    />
                    <p className="text-[11px] text-muted-foreground">{t("manualPhoneHint")}</p>
                  </div>
                )}

                {/* Target inspection warnings */}
                {targetReady && (
                  <div className="space-y-2">
                    {targetCheck.loading ? (
                      <div className="flex items-center gap-2 rounded-md border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        {t("checkingRecipient")}
                      </div>
                    ) : blockedTarget ? (
                      <div className="flex items-center gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                        <Ban className="h-4 w-4 shrink-0" />
                        <span>{t("recipientBlockedWarning")}</span>
                      </div>
                    ) : !targetCheck.windowOpen ? (
                      <div className="space-y-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-xs">
                        <div className="flex items-start gap-2 text-amber-300">
                          <Clock className="mt-0.5 h-4 w-4 shrink-0" />
                          <span>{t("sessionExpiredWarning")}</span>
                        </div>
                        <div className="space-y-1.5">
                          <Label className="text-[11px] text-foreground">
                            {t("selectTemplateLabel")}
                          </Label>
                          <select
                            value={selectedTemplateId}
                            onChange={(e) => setSelectedTemplateId(e.target.value)}
                            className="w-full rounded-md border border-border bg-background px-2.5 py-1.5 text-xs text-foreground"
                          >
                            <option value="">{t("chooseTemplatePlaceholder")}</option>
                            {templates.map((tpl) => (
                              <option key={tpl.id} value={tpl.id}>
                                {tpl.name} ({tpl.language})
                              </option>
                            ))}
                          </select>
                          {selectedTemplate && templateParams.length > 0 && (
                            <div className="space-y-1 pt-1">
                              {templateParams.map((val, idx) => (
                                <Input
                                  key={idx}
                                  value={val}
                                  onChange={(e) => {
                                    const next = [...templateParams];
                                    next[idx] = e.target.value;
                                    setTemplateParams(next);
                                  }}
                                  placeholder={`{{${idx + 1}}}`}
                                  className="h-8 text-xs"
                                />
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-400">
                        <Check className="h-3.5 w-3.5 shrink-0" />
                        <span>{t("sessionOpenReady")}</span>
                      </div>
                    )}
                  </div>
                )}

                {!needsTemplate && (
                  <div className="space-y-1.5">
                    <Label htmlFor="forward-note" className="text-xs">
                      {t("optionalNote")}
                    </Label>
                    <Textarea
                      id="forward-note"
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      rows={2}
                      placeholder={t("optionalNotePlaceholder")}
                      className="text-xs"
                    />
                  </div>
                )}

                {history.length > 0 && (
                  <div className="rounded-md border border-border/70 bg-muted/30 p-2.5 text-[11px]">
                    <div className="mb-1 font-medium text-muted-foreground">
                      {t("recentForwards")} ({history.length})
                    </div>
                    <div className="space-y-0.5 text-muted-foreground">
                      {history.slice(0, 3).map((item) => (
                        <div key={item.id} className="flex items-center justify-between">
                          <span>→ {item.target_phone}</span>
                          <span>{new Date(item.created_at).toLocaleDateString()}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            ) : (
              <div className="space-y-2 rounded-lg border border-amber-500/35 bg-amber-500/10 p-3 text-xs">
                <div className="flex items-center gap-2 font-semibold text-amber-300">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  {t("confirmTitle")}
                </div>
                <p className="text-foreground">
                  {t("confirmBody", { target: targetDisplayLabel })}
                </p>
                {needsTemplate && selectedTemplate && (
                  <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                    <LayoutTemplate className="h-3.5 w-3.5" />
                    Template: {selectedTemplate.name}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        <DialogFooter className="gap-2">
          {confirmStep ? (
            <>
              <Button
                type="button"
                variant="outline"
                onClick={() => setConfirmStep(false)}
                disabled={sending}
              >
                {t("back")}
              </Button>
              <Button
                type="button"
                onClick={() => void handleSubmitForward()}
                disabled={sending}
                className="gap-1.5"
              >
                {sending ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Forward className="h-3.5 w-3.5" />
                )}
                {sending ? t("forwarding") : t("confirmSend")}
              </Button>
            </>
          ) : (
            <>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                {t("cancel")}
              </Button>
              <Button
                type="button"
                onClick={() => setConfirmStep(true)}
                disabled={!canContinue}
                className="gap-1.5"
              >
                <Forward className="h-3.5 w-3.5" />
                {t("reviewForward")}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
