"use client";

import { useRef, useState, type ReactNode } from "react";
import { CornerUpLeft, Copy, Forward, SmilePlus } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { shouldOpenTouchToolbar } from "@/lib/inbox/context-menu";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import type { Message } from "@/types";
import { useTranslations } from "next-intl";

// WhatsApp's quick-reaction bar.
const QUICK_EMOJIS = ["👍", "❤️", "😂", "😮", "😢", "🙏"];

interface MessageActionsProps {
  message: Message;
  onReply: () => void;
  onForward?: () => void;
  onReact: (emoji: string) => void;
  children: ReactNode;
}

/**
 * WhatsApp Web-aligned contextual action bar wrapper around `<MessageBubble>`.
 *
 * Placement rules:
 *  - Incoming customer messages align LEFT (`justify-start`); actions sit cleanly
 *    on the RIGHT SIDE of the bubble (`items-center gap-1.5`), never overlapping text.
 *  - Outgoing business/AI messages align RIGHT (`justify-end`); actions sit
 *    right-aligned cleanly ABOVE the right edge (`bottom-full right-0 mb-1`),
 *    never overlapping message text, timestamps, read receipts, or the composer.
 */
export function MessageActions({
  message,
  onReply,
  onForward,
  onReact,
  children,
}: MessageActionsProps) {
  const t = useTranslations("Inbox.actions");

  const [touchOpen, setTouchOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const lastPointerType = useRef<string | null>(null);

  const isAgent =
    message.sender_type === "agent" || message.sender_type === "bot";

  const handleBubbleTap = (e: React.MouseEvent) => {
    const target = e.target instanceof Element ? e.target : null;
    if (target?.closest("a, button, input, video, audio, [role='button']")) {
      return;
    }
    if (lastPointerType.current === "touch") {
      setTouchOpen((prev) => !prev);
    }
  };

  const handleContextMenu = (e: React.MouseEvent) => {
    const target = e.target instanceof Element ? e.target : null;
    const openToolbar = shouldOpenTouchToolbar({
      pointerType: lastPointerType.current,
      coarsePointer: window.matchMedia("(hover: none) and (pointer: coarse)")
        .matches,
      onLink: Boolean(target?.closest("a[href]")),
    });
    if (!openToolbar) return;
    e.preventDefault();
    setTouchOpen(true);
  };

  const handleCopy = async () => {
    const text = message.content_text ?? "";
    if (!text) {
      toast.error(t("nothingToCopy"));
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      toast.success(t("copied"));
    } catch {
      toast.error(t("copyFailed"));
    }
    setTouchOpen(false);
  };

  const handlePickEmoji = (emoji: string) => {
    onReact(emoji);
    setPickerOpen(false);
    setTouchOpen(false);
  };

  const handleReply = () => {
    onReply();
    setTouchOpen(false);
  };

  const actionToolbar = (
    <div
      data-touch-open={touchOpen || pickerOpen ? "true" : undefined}
      className={cn(
        "z-20 flex h-7 shrink-0 items-center gap-0.5 rounded-full border border-border bg-popover/95 px-1.5 shadow-md backdrop-blur-sm transition-opacity duration-150",
        "opacity-0 pointer-events-none group-hover/actions:opacity-100 group-hover/actions:pointer-events-auto group-focus-within/actions:opacity-100 group-focus-within/actions:pointer-events-auto",
        "data-[touch-open=true]:opacity-100 data-[touch-open=true]:pointer-events-auto",
        // Outgoing messages align right -> anchor cleanly above the right edge so text is never covered.
        // Incoming messages align left -> sit directly to the right side of the bubble on sm+,
        // and cleanly right-aligned above on extra-narrow viewports so long mobile bubbles never clip.
        isAgent
          ? "absolute bottom-full right-0 mb-1"
          : "absolute bottom-full right-0 mb-1 sm:static sm:mb-0 sm:ml-1",
      )}
    >
      <Popover open={pickerOpen} onOpenChange={setPickerOpen}>
        <PopoverTrigger
          className="flex h-5 w-5 items-center justify-center rounded-full text-popover-foreground transition-colors hover:bg-muted hover:text-foreground"
          aria-label={t("react")}
          title={t("react")}
        >
          <SmilePlus className="h-3.5 w-3.5" />
        </PopoverTrigger>
        <PopoverContent
          align={isAgent ? "end" : "start"}
          className="flex w-auto flex-row gap-1 p-1.5"
          sideOffset={6}
        >
          {QUICK_EMOJIS.map((e) => (
            <button
              key={e}
              type="button"
              onClick={() => handlePickEmoji(e)}
              className="flex h-8 w-8 items-center justify-center rounded-full text-lg leading-none transition-transform hover:scale-125 hover:bg-muted"
              aria-label={t("reactWith", { emoji: e })}
            >
              {e}
            </button>
          ))}
        </PopoverContent>
      </Popover>

      <button
        type="button"
        onClick={handleReply}
        className="flex h-5 w-5 items-center justify-center rounded-full text-popover-foreground transition-colors hover:bg-muted hover:text-foreground"
        aria-label={t("reply")}
        title={t("reply")}
      >
        <CornerUpLeft className="h-3.5 w-3.5" />
      </button>

      {onForward && (
        <button
          type="button"
          onClick={() => {
            onForward();
            setTouchOpen(false);
          }}
          className="flex h-5 w-5 items-center justify-center rounded-full text-popover-foreground transition-colors hover:bg-muted hover:text-foreground"
          aria-label={t("forward")}
          title={t("forward")}
        >
          <Forward className="h-3.5 w-3.5" />
        </button>
      )}

      <button
        type="button"
        onClick={handleCopy}
        className="flex h-5 w-5 items-center justify-center rounded-full text-popover-foreground transition-colors hover:bg-muted hover:text-foreground"
        aria-label={t("copyText")}
        title={t("copyText")}
      >
        <Copy className="h-3.5 w-3.5" />
      </button>
    </div>
  );

  return (
    <div
      className={cn(
        "flex w-full",
        isAgent ? "justify-end" : "justify-start",
      )}
      onPointerDown={(e) => {
        lastPointerType.current = e.pointerType;
      }}
      onClick={handleBubbleTap}
      onContextMenu={handleContextMenu}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) {
          setTouchOpen(false);
        }
      }}
    >
      <div
        className={cn(
          "group/actions relative min-w-0 max-w-[90%] sm:max-w-[86%]",
          isAgent
            ? "flex flex-col items-end"
            : "flex flex-col items-start sm:flex-row sm:items-center sm:gap-1.5",
        )}
      >
        <div className="min-w-0 max-w-full">{children}</div>
        {actionToolbar}
      </div>
    </div>
  );
}
