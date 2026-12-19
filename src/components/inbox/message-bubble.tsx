"use client";

import { cn } from "@/lib/utils";
import type {
  Message,
  MessageReaction,
  MessageTemplate,
  TemplateButton,
} from "@/types";
import {
  Clock,
  Check,
  CheckCheck,
  XCircle,
  MapPin,
  LayoutTemplate,
  CornerDownLeft,
  Sparkles,
  Reply,
  ExternalLink,
  Forward,
  Phone,
  Copy,
  Ban,
  History,
  ShoppingBag,
  UserRound,
  Info,
  AlertCircle,
  type LucideIcon,
} from "lucide-react";
import { format } from "date-fns";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { ReplyQuote } from "./reply-quote";
import { MessageReactions } from "./message-reactions";
import { LinkifyText } from "@/lib/inbox/linkify-text";
import {
  describeUnsupportedMessage,
  formatFileSize,
} from "@/lib/whatsapp/inbound-message-parser";
import {
  MediaAudioBubble,
  MediaDocumentBubble,
  MediaImageBubble,
  MediaUnavailable,
  MediaVideoBubble,
} from "./message-media";
import { InteractivePreview } from "@/components/interactive/interactive-preview";
import {
  templateMessageView,
  type TemplateMessageHeader,
} from "@/lib/whatsapp/template-message-view";
import { useTranslations } from "next-intl";

interface MessageBubbleProps {
  message: Message;
  template?: MessageTemplate | null;
  /** Pre-computed quote info for messages that reply to another. */
  reply?: { authorLabel: string; preview: string } | null;
  reactions?: MessageReaction[];
  onToggleReaction?: (emoji: string) => void;
  /**
   * Opens the thread's media viewer on this message. Only images and videos
   * call it; omitted when the parent renders no viewer, in which case media
   * stays inline and non-clickable.
   */
  onOpenMedia?: (messageId: string) => void;
}

/**
 * "[title] — [details]" for a failed message, or null when the row
 * predates migration 042 / Meta sent no reason. Shared by the status
 * icon's tooltip and the line under the bubble.
 */
/** InteractivePreview with the empty-state labels in the UI language. */
function LocalizedInteractivePreview({
  payload,
}: {
  payload: NonNullable<Message["interactive_payload"]>;
}) {
  const t = useTranslations("Interactive");
  return (
    <InteractivePreview
      payload={payload}
      labels={{
        body: t("previewBody"),
        button: t("previewButton"),
        menu: t("previewMenu"),
      }}
    />
  );
}

const TEMPLATE_BUTTON_ICONS: Record<TemplateButton["type"], LucideIcon> = {
  QUICK_REPLY: Reply,
  URL: ExternalLink,
  PHONE_NUMBER: Phone,
  COPY_CODE: Copy,
};

function TemplateHeader({
  header,
  message,
  t,
}: {
  header: TemplateMessageHeader;
  message: Message;
  t: ReturnType<typeof useTranslations>;
}) {
  if (header.type === "text") {
    return (
      <p className="mt-1 break-words text-sm font-semibold">{header.text}</p>
    );
  }
  if (header.type === "location") {
    return (
      <div className="mt-1 rounded-md border border-border/60 bg-background/30 px-2.5 py-2 text-xs">
        <p className="font-semibold">
          {header.location?.name || "Location Pin"}
        </p>
        {header.location?.address && (
          <p className="text-[11px] opacity-80">{header.location.address}</p>
        )}
      </div>
    );
  }
  if (!header.url) {
    const label =
      header.type === "image"
        ? t("photo")
        : header.type === "video"
          ? t("video")
          : t("document");
    return (
      <div className="mt-1">
        <MediaUnavailable label={label} t={t} />
      </div>
    );
  }
  const media = { ...message, media_url: header.url };
  return (
    <div className="mt-1">
      {header.type === "image" ? (
        <MediaImageBubble message={media} t={t} />
      ) : header.type === "video" ? (
        <MediaVideoBubble message={media} t={t} />
      ) : (
        <MediaDocumentBubble message={media} t={t} />
      )}
    </div>
  );
}

function failureReason(message: Message): string | null {
  if (message.status !== "failed" || !message.error_title) return null;
  return message.error_details
    ? `${message.error_title} — ${message.error_details}`
    : message.error_title;
}

function StatusIcon({
  status,
  title,
}: {
  status: Message["status"];
  /** Tooltip for the failed state — Meta's reason, when we have one. */
  title?: string | null;
}) {
  switch (status) {
    case "sending":
      return <Clock className="h-3 w-3 text-muted-foreground" />;
    case "sent":
      return <Check className="h-3 w-3 text-muted-foreground" />;
    case "delivered":
      return <CheckCheck className="h-3 w-3 text-muted-foreground" />;
    case "read":
      return <CheckCheck className="h-3 w-3 text-blue-400" />;
    case "failed":
      return (
        <span className="inline-flex" title={title ?? undefined}>
          <XCircle className="h-3 w-3 text-red-400" />
        </span>
      );
    default:
      return null;
  }
}

function MessageContent({
  message,
  template,
  t,
  isAgent,
  onOpenMedia,
}: {
  message: Message;
  template: MessageTemplate | null;
  t: ReturnType<typeof useTranslations>;
  /** Outbound bubbles sit on the primary fill — badges must invert. */
  isAgent: boolean;
  onOpenMedia?: (messageId: string) => void;
}) {
  // Passed to the media bubbles as a no-arg callback; `undefined` when the
  // parent wired up no viewer, which is what makes them non-clickable.
  const openMedia = onOpenMedia ? () => onOpenMedia(message.id) : undefined;
  const meta = message.message_metadata;

  if (message.is_deleted) {
    return (
      <div
        className={cn(
          "flex items-center gap-2 text-sm italic",
          isAgent ? "text-primary-foreground/80" : "text-muted-foreground",
        )}
      >
        <Ban className="h-3.5 w-3.5 shrink-0" />
        <span>
          {message.deleted_by === "customer"
            ? "🚫 This message was deleted by the customer."
            : "🚫 This message was deleted."}
        </span>
      </div>
    );
  }

  switch (message.content_type) {
    case "text":
      return (
        <div className="space-y-1.5">
          {meta?.referral?.headline && (
            <div className="rounded-md border border-border/60 bg-background/25 px-2.5 py-1.5 text-xs">
              <p className="font-semibold">{meta.referral.headline}</p>
              {meta.referral.body && (
                <p className="text-[11px] opacity-80">{meta.referral.body}</p>
              )}
            </div>
          )}
          <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-sm leading-relaxed">
            <LinkifyText text={message.content_text ?? ""} isAgent={isAgent} />
          </p>
        </div>
      );

    case "image":
      return (
        <div>
          {message.media_url ? (
            <MediaImageBubble message={message} onOpen={openMedia} t={t} />
          ) : (
            <MediaUnavailable label={t("photo")} t={t} />
          )}
          {message.content_text && (
            <p className="mt-1.5 whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-sm">
              <LinkifyText text={message.content_text} isAgent={isAgent} />
            </p>
          )}
        </div>
      );

    case "sticker":
      return (
        <div className="space-y-1">
          {message.media_url ? (
            <MediaImageBubble message={message} onOpen={openMedia} t={t} />
          ) : (
            <MediaUnavailable label="Sticker" t={t} />
          )}
          {meta?.animated && (
            <span className="inline-block text-[10px] opacity-70">
              Animated sticker
            </span>
          )}
        </div>
      );

    case "video":
      return (
        <div>
          {message.media_url ? (
            <MediaVideoBubble message={message} onOpen={openMedia} t={t} />
          ) : (
            <MediaUnavailable label={t("video")} t={t} />
          )}
          {message.content_text && (
            <p className="mt-1.5 whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-sm">
              <LinkifyText text={message.content_text} isAgent={isAgent} />
            </p>
          )}
        </div>
      );

    case "audio":
    case "voice":
      return (
        <div>
          {message.media_url ? (
            <MediaAudioBubble
              message={message}
              t={t}
              isVoiceNote={
                message.content_type === "voice" || Boolean(meta?.voice)
              }
            />
          ) : (
            <MediaUnavailable
              label={
                message.content_type === "voice" || meta?.voice
                  ? "Voice message"
                  : t("audio")
              }
              t={t}
            />
          )}
        </div>
      );

    case "document":
      if (!message.media_url) {
        const sizeLabel = formatFileSize(meta?.fileSize);
        return (
          <MediaUnavailable
            label={
              [meta?.fileName || message.content_text || t("document"), sizeLabel]
                .filter(Boolean)
                .join(" — ")
            }
            t={t}
          />
        );
      }
      return <MediaDocumentBubble message={message} t={t} />;

    case "template": {
      // Templates are almost always outbound, where the bubble fill IS
      // `primary` — so the old `bg-primary/20 text-primary` chip was
      // primary-on-primary and invisible. Paired with a null
      // content_text (issue #483) that rendered a bubble with nothing
      // in it at all. Invert on the primary fill, and fall back to the
      // template's name when we have no stored body (legacy rows sent
      // before the fix).
      const view = templateMessageView(message, template);
      return (
        <div>
          <span
            className={cn(
              "mb-1 inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium",
              isAgent
                ? "bg-primary-foreground/20 text-primary-foreground"
                : "bg-primary/20 text-primary",
            )}
          >
            <LayoutTemplate className="h-3 w-3" />
            {t("template")}
          </span>
          {view.header && (
            <TemplateHeader header={view.header} message={message} t={t} />
          )}
          {message.content_text ? (
            <p className="mt-1 whitespace-pre-wrap break-words text-sm">
              <LinkifyText text={message.content_text} isAgent={isAgent} />
            </p>
          ) : (
            message.template_name && (
              <p className="mt-1 break-words text-sm italic opacity-80">
                {message.template_name}
              </p>
            )
          )}
          {view.footer && (
            <p
              className={cn(
                "mt-1 break-words text-[11px]",
                isAgent ? "text-primary-foreground/70" : "text-muted-foreground",
              )}
            >
              {view.footer}
            </p>
          )}
          {view.buttons.length > 0 && (
            <div
              className={cn(
                "mt-2 flex flex-col border-t",
                isAgent ? "border-primary-foreground/20" : "border-border",
              )}
            >
              {view.buttons.map((button, i) => {
                const Icon = TEMPLATE_BUTTON_ICONS[button.type];
                return (
                  <span
                    key={i}
                    className={cn(
                      "flex items-center justify-center gap-1.5 border-t py-1.5 text-sm font-medium first:border-t-0",
                      isAgent
                        ? "border-primary-foreground/20 text-primary-foreground"
                        : "border-border text-primary",
                    )}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{button.text}</span>
                  </span>
                );
              })}
            </div>
          )}
        </div>
      );
    }

    case "location": {
      const loc = meta?.location;
      const mapsUrl =
        loc?.url ??
        (typeof loc?.latitude === "number" && typeof loc?.longitude === "number"
          ? `https://www.google.com/maps?q=${loc.latitude},${loc.longitude}`
          : null);
      return (
        <div className="space-y-1.5 text-sm">
          <div className="flex items-start gap-2">
            <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
            <div className="min-w-0 flex-1">
              <p className="font-medium">
                {loc?.name || message.content_text || t("locationShared")}
              </p>
              {loc?.address && (
                <p className="text-xs opacity-80">{loc.address}</p>
              )}
              {typeof loc?.latitude === "number" &&
                typeof loc?.longitude === "number" && (
                  <p className="font-mono text-[11px] opacity-70">
                    {loc.latitude.toFixed(5)}, {loc.longitude.toFixed(5)}
                  </p>
                )}
            </div>
          </div>
          {mapsUrl && (
            <a
              href={mapsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={cn(
                "inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium underline underline-offset-2",
                isAgent
                  ? "bg-primary-foreground/15 text-primary-foreground"
                  : "bg-background/40 text-primary",
              )}
            >
              <ExternalLink className="h-3 w-3" />
              <span>Open in Google Maps</span>
            </a>
          )}
        </div>
      );
    }

    case "contacts": {
      const sharedContacts = meta?.contacts ?? [];
      if (sharedContacts.length === 0) {
        return (
          <div className="flex items-center gap-2 text-sm">
            <UserRound className="h-4 w-4 shrink-0 opacity-75" />
            <span>{message.content_text || "Shared Contact"}</span>
          </div>
        );
      }
      return (
        <div className="space-y-2">
          {sharedContacts.map((sc, idx) => {
            const fullName =
              sc.name?.formatted_name ||
              [sc.name?.first_name, sc.name?.last_name]
                .filter(Boolean)
                .join(" ")
                .trim() ||
              "Shared Contact";
            return (
              <div
                key={idx}
                className="rounded-lg border border-border/60 bg-background/25 px-3 py-2 text-xs space-y-1"
              >
                <div className="flex items-center gap-1.5 font-semibold text-sm">
                  <UserRound className="h-3.5 w-3.5 shrink-0 text-primary" />
                  <span>{fullName}</span>
                </div>
                {sc.org?.company && (
                  <p className="opacity-80">
                    {sc.org.company}
                    {sc.org.title ? ` • ${sc.org.title}` : ""}
                  </p>
                )}
                {sc.phones?.map((p, pi) => (
                  <p key={pi} className="font-mono text-[11px] opacity-90">
                    {p.phone || p.wa_id}
                    {p.type ? ` (${p.type})` : ""}
                  </p>
                ))}
                {sc.emails?.map((em, ei) => (
                  <p key={ei} className="text-[11px] opacity-80">
                    {em.email}
                  </p>
                ))}
              </div>
            );
          })}
        </div>
      );
    }

    case "order": {
      const order = meta?.order;
      const items = order?.product_items ?? [];
      return (
        <div className="space-y-2 text-xs">
          <div className="flex items-center gap-1.5 font-semibold text-sm">
            <ShoppingBag className="h-4 w-4 shrink-0 text-primary" />
            <span>WhatsApp Catalog Order</span>
          </div>
          {items.length > 0 ? (
            <div className="space-y-1 rounded-lg border border-border/60 bg-background/25 p-2">
              {items.map((item, idx) => (
                <div
                  key={idx}
                  className="flex items-center justify-between gap-3"
                >
                  <span className="font-medium">
                    {item.quantity}x {item.product_retailer_id}
                  </span>
                  {typeof item.item_price === "number" && (
                    <span className="font-mono opacity-80">
                      {item.currency ?? ""} {item.item_price}
                    </span>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm">{message.content_text}</p>
          )}
          {order?.text && <p className="text-sm">{order.text}</p>}
        </div>
      );
    }

    case "system":
      return (
        <div className="flex items-center gap-2 text-xs opacity-85">
          <Info className="h-3.5 w-3.5 shrink-0" />
          <span>{message.content_text || "WhatsApp system notice"}</span>
        </div>
      );

    case "interactive": {
      // Three cases share content_type='interactive':
      //  - OUTBOUND with payload (composer / automation / Flow send after
      //    migration 035): render the buttons/list as they appear on the phone.
      //  - INBOUND tap (customer chose an option, sender_type='customer'):
      //    no payload; show the tapped option's title with a reply affordance
      //    so agents can tell it's a tap, not the customer typing.
      //  - OUTBOUND with NO payload (legacy bot/Flow sends from before
      //    migration 035 backfilled the column): show the body text plainly —
      //    it is our own message, NOT a customer tap.
      if (message.interactive_payload) {
        return <LocalizedInteractivePreview payload={message.interactive_payload} />;
      }
      if (message.sender_type === "customer") {
        return (
          <div className="flex flex-col gap-0.5">
            <span className="inline-flex items-center gap-1 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
              <CornerDownLeft className="h-3 w-3" />
              {t("buttonReply")}
            </span>
            <p className="whitespace-pre-wrap break-words text-sm">
              <LinkifyText
                text={message.content_text || t("interactiveReply")}
                isAgent={isAgent}
              />
            </p>
          </div>
        );
      }
      return (
        <p className="whitespace-pre-wrap break-words text-sm">
          <LinkifyText
            text={message.content_text || t("interactiveReply")}
            isAgent={isAgent}
          />
        </p>
      );
    }

    case "unsupported":
    default: {
      const legacyMatch = message.content_text?.match(
        /^\[Unsupported message type:\s*(.*?)\]$/,
      );
      const rawSubType =
        meta?.unsupportedType ??
        (legacyMatch?.[1] && legacyMatch[1] !== "unsupported"
          ? legacyMatch[1]
          : null);
      const described = describeUnsupportedMessage(rawSubType, {
        code: meta?.providerErrorCode ?? undefined,
        title: meta?.providerErrorTitle ?? undefined,
        error_data: meta?.providerErrorDetails
          ? { details: meta.providerErrorDetails }
          : undefined,
      });
      const heading =
        message.content_type === "unsupported" &&
        message.content_text &&
        !legacyMatch
          ? message.content_text
          : described.title;

      return (
        <div className="space-y-1 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-2 text-xs">
          <div className="flex items-center gap-1.5 font-medium text-amber-800 dark:text-amber-200">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            <span>{heading}</span>
          </div>
          {described.detail && (
            <p className="text-[11px] leading-snug text-amber-900/80 dark:text-amber-100/80">
              {described.detail}
            </p>
          )}
          {(meta?.providerErrorCode || rawSubType) && (
            <p className="font-mono text-[10px] text-amber-900/60 dark:text-amber-200/60">
              {[
                rawSubType ? `type: ${rawSubType}` : null,
                meta?.providerErrorCode ? `Meta code: ${meta.providerErrorCode}` : null,
              ]
                .filter(Boolean)
                .join(" • ")}
            </p>
          )}
        </div>
      );
    }
  }
}

export function MessageBubble({
  message,
  template = null,
  reply,
  reactions,
  onToggleReaction,
  onOpenMedia,
}: MessageBubbleProps) {
  const t = useTranslations("Inbox.bubble");

  const isAgent = message.sender_type === "agent" || message.sender_type === "bot";
  const time = format(new Date(message.created_at), "HH:mm");
  const failure = isAgent ? failureReason(message) : null;

  // Row alignment + width cap are owned by <MessageActions> so its hover
  // group matches the bubble's content area, not the full row.
  return (
    <div
      className={cn(
        "flex flex-col",
        isAgent ? "items-end" : "items-start",
      )}
    >
      <div
        className={cn(
          "relative rounded-2xl px-3 py-2",
          isAgent
            ? "rounded-br-md bg-primary text-primary-foreground"
            : "rounded-bl-md bg-muted text-foreground",
        )}
      >
        {message.is_forwarded && (
          <div
            className={cn(
              "mb-1 flex items-center gap-1 text-[10px] italic",
              isAgent ? "text-primary-foreground/80" : "text-muted-foreground",
            )}
          >
            <Forward className="h-3 w-3 shrink-0" />
            <span>
              {message.forwarded_from_sender
                ? t("forwardedFrom", { sender: message.forwarded_from_sender })
                : t("forwarded")}
            </span>
          </div>
        )}
        {reply && (
          <ReplyQuote
            authorLabel={reply.authorLabel}
            preview={reply.preview}
            onPrimary={isAgent}
          />
        )}
        <MessageContent
          message={message}
          template={template}
          t={t}
          isAgent={isAgent}
          onOpenMedia={onOpenMedia}
        />
        <div
          className={cn(
            "mt-1.5 flex items-center gap-1.5",
            isAgent ? "justify-end" : "justify-end",
          )}
        >
          {/* Sender identity indicator: AI vs Human Operator */}
          {message.ai_generated ? (
            <span
              className="inline-flex items-center gap-0.5 rounded-full bg-primary-foreground/20 px-1.5 py-px text-[9px] font-semibold uppercase leading-none tracking-wide text-primary-foreground"
              title={t("aiBadgeTitle")}
            >
              <Sparkles className="h-2.5 w-2.5" />
              {t("aiBadge")}
            </span>
          ) : isAgent ? (
            <span className="text-[9px] font-medium uppercase tracking-wide text-primary-foreground/75">
              You
            </span>
          ) : null}
          {/* Verified Edited indicator + version history popover */}
          {message.is_edited && !message.is_deleted && (
            <Popover>
              <PopoverTrigger
                type="button"
                title={
                  message.edited_at
                    ? `Edited at ${format(new Date(message.edited_at), "PPp")} — click to view history`
                    : "Edited — click to view history"
                }
                className={cn(
                  "inline-flex items-center gap-0.5 rounded px-1 py-px text-[9px] font-medium hover:underline",
                  isAgent
                    ? "text-primary-foreground/85"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <History className="h-2.5 w-2.5" />
                <span>Edited</span>
              </PopoverTrigger>
              <PopoverContent
                align={isAgent ? "end" : "start"}
                className="w-72 border-border bg-popover p-3 text-xs space-y-2"
              >
                <div className="font-semibold text-foreground">
                  Message Edit History
                </div>
                {message.edited_at && (
                  <p className="text-[11px] text-muted-foreground">
                    Last edited: {format(new Date(message.edited_at), "PPp")}
                  </p>
                )}
                {Array.isArray(message.edit_history) &&
                message.edit_history.length > 0 ? (
                  <div className="max-h-48 space-y-1.5 overflow-y-auto border-t border-border pt-2">
                    {message.edit_history.map((v, idx) => (
                      <div
                        key={idx}
                        className="rounded-md bg-muted/60 px-2 py-1.5 space-y-0.5"
                      >
                        <p className="text-[10px] text-muted-foreground">
                          {idx === 0 ? "Original" : `Version ${idx + 1}`} •{" "}
                          {format(new Date(v.edited_at), "PPp")}
                        </p>
                        <p className="whitespace-pre-wrap break-words text-foreground">
                          {v.text || "(empty)"}
                        </p>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-[11px] text-muted-foreground">
                    No previous text snapshots recorded.
                  </p>
                )}
              </PopoverContent>
            </Popover>
          )}
          <span
            className={cn(
              "text-[10px]",
              isAgent ? "text-primary-foreground/75" : "text-muted-foreground",
            )}
          >
            {time}
          </span>
          {isAgent && <StatusIcon status={message.status} title={failure} />}
        </div>
      </div>
      {failure && (
        <p
          className="mt-0.5 px-1 text-[10px] leading-tight text-muted-foreground"
          title={failure}
        >
          {t("notDelivered")}: {failure}
        </p>
      )}
      {reactions && reactions.length > 0 && onToggleReaction && (
        <MessageReactions
          reactions={reactions}
          onToggle={onToggleReaction}
        />
      )}
    </div>
  );
}
