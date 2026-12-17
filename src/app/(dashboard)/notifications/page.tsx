"use client";

import { useCallback, useMemo } from "react";
import { useRouter } from "next/navigation";
import { useNotifications } from "@/hooks/use-notifications";
import type { Notification } from "@/types";
import {
  Bell,
  Check,
  CheckCheck,
  Loader2,
  RotateCcw,
  UserPlus,
} from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { useTranslations } from "next-intl";

// Icon per notification type. Only one type exists today
// (conversation_assigned) but this keeps future types a one-line add.
const TYPE_ICON: Record<Notification["type"], typeof Bell> = {
  conversation_assigned: UserPlus,
};

export default function NotificationsPage() {
  const t = useTranslations("Notifications");
  const router = useRouter();
  const {
    notifications,
    unreadCount,
    error,
    markingAll,
    reload,
    markRead,
    markUnread,
    markConversationRead,
    markAllRead,
  } = useNotifications();

  const handleOpenNotification = useCallback(
    (n: Notification) => {
      if (!n.read_at) {
        void markRead(n.id);
        if (n.conversation_id) {
          void markConversationRead(n.conversation_id);
        }
      }
      if (n.conversation_id) {
        router.push(`/inbox?c=${n.conversation_id}`);
      }
    },
    [markConversationRead, markRead, router],
  );

  const { unreadItems, readItems } = useMemo(() => {
    const list = notifications ?? [];
    return {
      unreadItems: list.filter((n) => !n.read_at),
      readItems: list.filter((n) => Boolean(n.read_at)),
    };
  }, [notifications]);

  if (error) {
    return (
      <div className="flex h-64 flex-col items-center justify-center gap-2">
        <p className="text-sm text-destructive">{error}</p>
        <Button variant="outline" onClick={() => void reload()}>
          {t("retry")}
        </Button>
      </div>
    );
  }

  if (notifications === null) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-primary" />
      </div>
    );
  }

  const renderRow = (n: Notification) => {
    const Icon = TYPE_ICON[n.type] ?? Bell;
    const isUnread = !n.read_at;
    return (
      <li
        key={n.id}
        className={cn(
          "flex w-full items-start gap-2 rounded-xl border p-4 transition-colors",
          isUnread
            ? "border-primary/30 bg-primary/5 hover:border-primary/50"
            : "border-border bg-card hover:border-border/70",
        )}
      >
        <button
          type="button"
          onClick={() => handleOpenNotification(n)}
          className="flex min-w-0 flex-1 items-start gap-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-lg"
        >
          <div
            className={cn(
              "flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-lg",
              isUnread ? "bg-primary/15" : "bg-muted",
            )}
            aria-hidden
          >
            <Icon
              className={cn(
                "h-5 w-5",
                isUnread ? "text-primary" : "text-muted-foreground",
              )}
            />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span
                className={cn(
                  "truncate text-sm font-semibold",
                  isUnread ? "text-foreground" : "text-muted-foreground",
                )}
              >
                {n.title}
              </span>
              {isUnread && (
                <span
                  aria-label={t("unread")}
                  className="h-2 w-2 flex-shrink-0 rounded-full bg-primary"
                />
              )}
            </div>
            {n.body && (
              <p className="mt-0.5 truncate text-xs text-muted-foreground">
                {n.body}
              </p>
            )}
            <p className="mt-1 text-[11px] text-muted-foreground/70">
              {formatDistanceToNow(new Date(n.created_at), {
                addSuffix: true,
              })}
            </p>
          </div>
        </button>

        <div className="flex items-center gap-1 shrink-0 pt-1">
          {isUnread ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground"
              onClick={() => void markRead(n.id)}
              title={t("markOneRead")}
              aria-label={t("markOneRead")}
            >
              <Check className="h-3.5 w-3.5 mr-1" />
              <span className="hidden sm:inline">{t("markOneRead")}</span>
            </Button>
          ) : (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground"
              onClick={() => void markUnread(n.id)}
              title="Mark as unread"
              aria-label="Mark as unread"
            >
              <RotateCcw className="h-3.5 w-3.5 mr-1" />
              <span className="hidden sm:inline">Mark unread</span>
            </Button>
          )}
        </div>
      </li>
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold text-foreground">{t("title")}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {t("description")}
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          disabled={unreadCount === 0 || markingAll}
          onClick={() => void markAllRead()}
        >
          {markingAll ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <CheckCheck className="h-4 w-4" />
          )}
          {t("markAllRead")}
        </Button>
      </div>

      {notifications.length === 0 ? (
        <div className="flex h-48 flex-col items-center justify-center rounded-xl border border-dashed border-border bg-muted/40">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary/10">
            <Bell className="h-6 w-6 text-primary" />
          </div>
          <p className="mt-3 text-sm font-medium text-foreground">
            {t("emptyTitle")}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            {t("emptyDesc")}
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Section 1: Unread notifications — always first, newest first */}
          {unreadItems.length > 0 && (
            <section aria-label={t("unread")} className="space-y-2.5">
              <div className="flex items-center gap-2">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-primary">
                  {t("unread")}
                </h2>
                <Badge className="h-5 px-1.5 text-[11px] bg-primary/15 text-primary border border-primary/30">
                  {unreadItems.length}
                </Badge>
              </div>
              <ul className="space-y-2">{unreadItems.map(renderRow)}</ul>
            </section>
          )}

          {/* Section 2: Read history — newest first */}
          {readItems.length > 0 && (
            <section aria-label="Read notifications" className="space-y-2.5">
              <div className="flex items-center gap-2">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Read History
                </h2>
                <Badge variant="outline" className="h-5 px-1.5 text-[11px]">
                  {readItems.length}
                </Badge>
              </div>
              <ul className="space-y-2">{readItems.map(renderRow)}</ul>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
