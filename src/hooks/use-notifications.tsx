"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import {
  notificationsAccountFilter,
  unreadCountChange,
} from "@/lib/notifications/unread-count";
import type { Notification } from "@/types";

interface NotificationsContextValue {
  notifications: Notification[] | null;
  unreadCount: number;
  error: string | null;
  markingAll: boolean;
  reload: () => Promise<void>;
  markRead: (id: string) => Promise<void>;
  markAllRead: () => Promise<void>;
}

const NotificationsContext = createContext<NotificationsContextValue | null>(
  null,
);

const noopAsync = async () => {};

/**
 * Shared notifications store for the dashboard shell. Keeps the header
 * notification bell popover and the `/notifications` page in sync over
 * a single Supabase query + Realtime subscription.
 */
export function NotificationsProvider({ children }: { children: ReactNode }) {
  const t = useTranslations("Notifications");
  const { accountId } = useAuth();
  const [notifications, setNotifications] = useState<Notification[] | null>(
    null,
  );
  const [unreadCount, setUnreadCount] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [markingAll, setMarkingAll] = useState(false);

  // Track notification ids that were already decremented optimistically so
  // the incoming Realtime UPDATE payload doesn't subtract them a second time.
  const pendingOptimisticReadIdsRef = useRef<Set<string>>(new Set());

  const fetchAll = useCallback(async () => {
    if (!accountId) return;
    const supabase = createClient();
    const [listRes, countRes] = await Promise.all([
      supabase
        .from("notifications")
        .select("*")
        .eq("account_id", accountId)
        .order("created_at", { ascending: false })
        .limit(100),
      supabase
        .from("notifications")
        .select("*", { count: "exact", head: true })
        .eq("account_id", accountId)
        .is("read_at", null),
    ]);

    if (listRes.error) {
      setError(listRes.error.message);
      return;
    }
    setError(null);
    setNotifications((listRes.data ?? []) as Notification[]);
    if (!countRes.error && countRes.count !== null) {
      setUnreadCount(countRes.count);
    }
  }, [accountId]);

  useEffect(() => {
    if (!accountId) return;
    const supabase = createClient();
    let cancelled = false;
    const pendingOptimisticReadIds = pendingOptimisticReadIdsRef.current;
    pendingOptimisticReadIds.clear();

    const loadInitial = async () => {
      const [listRes, countRes] = await Promise.all([
        supabase
          .from("notifications")
          .select("*")
          .eq("account_id", accountId)
          .order("created_at", { ascending: false })
          .limit(100),
        supabase
          .from("notifications")
          .select("*", { count: "exact", head: true })
          .eq("account_id", accountId)
          .is("read_at", null),
      ]);
      if (cancelled) return;
      if (listRes.error) {
        setError(listRes.error.message);
        return;
      }
      setError(null);
      setNotifications((listRes.data ?? []) as Notification[]);
      if (!countRes.error && countRes.count !== null) {
        setUnreadCount(countRes.count);
      }
    };

    const loadCountOnly = async () => {
      const { count, error: countErr } = await supabase
        .from("notifications")
        .select("*", { count: "exact", head: true })
        .eq("account_id", accountId)
        .is("read_at", null);
      if (cancelled || countErr || count === null) return;
      setUnreadCount(count);
    };

    void loadInitial();

    const channel = supabase
      .channel(`notifications-shared:${accountId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "notifications",
          filter: notificationsAccountFilter(accountId),
        },
        (payload) => {
          if (payload.eventType === "INSERT") {
            const row = payload.new as Notification;
            setNotifications((prev) => {
              if (!prev) return [row];
              if (prev.some((n) => n.id === row.id)) return prev;
              return [row, ...prev];
            });
          } else if (payload.eventType === "UPDATE") {
            const row = payload.new as Notification;
            setNotifications(
              (prev) =>
                prev?.map((n) => (n.id === row.id ? { ...n, ...row } : n)) ??
                prev,
            );
            if (row.read_at && pendingOptimisticReadIds.has(row.id)) {
              pendingOptimisticReadIds.delete(row.id);
              return;
            }
          } else if (payload.eventType === "DELETE") {
            const oldRow = payload.old as Partial<Notification>;
            if (oldRow.id) pendingOptimisticReadIds.delete(oldRow.id);
            setNotifications(
              (prev) => prev?.filter((n) => n.id !== oldRow.id) ?? prev,
            );
          }

          const change = unreadCountChange(
            {
              eventType: payload.eventType,
              new: payload.new as Partial<Notification>,
              old: payload.old as Partial<Notification>,
            },
            accountId,
          );
          if (change.kind === "refetch") {
            void loadCountOnly();
          } else if (change.delta !== 0) {
            setUnreadCount((n) => Math.max(0, n + change.delta));
          }
        },
      )
      .subscribe();

    return () => {
      cancelled = true;
      pendingOptimisticReadIds.clear();
      supabase.removeChannel(channel);
    };
  }, [accountId]);

  const markRead = useCallback(
    async (id: string) => {
      const target = notifications?.find((n) => n.id === id);
      if (!target || target.read_at) return;

      const now = new Date().toISOString();
      pendingOptimisticReadIdsRef.current.add(id);
      setNotifications(
        (prev) =>
          prev?.map((n) =>
            n.id === id && !n.read_at ? { ...n, read_at: now } : n,
          ) ?? prev,
      );
      setUnreadCount((count) => Math.max(0, count - 1));

      const supabase = createClient();
      const { error: updateErr } = await supabase
        .from("notifications")
        .update({ read_at: now })
        .eq("id", id)
        .is("read_at", null);

      if (updateErr) {
        pendingOptimisticReadIdsRef.current.delete(id);
        toast.error(t("markReadFailed"));
        await fetchAll();
      }
    },
    [notifications, fetchAll, t],
  );

  const markAllRead = useCallback(async () => {
    if (!accountId || unreadCount === 0) return;
    const unreadIds =
      notifications?.filter((n) => !n.read_at).map((n) => n.id) ?? [];

    setMarkingAll(true);
    const now = new Date().toISOString();
    for (const id of unreadIds) {
      pendingOptimisticReadIdsRef.current.add(id);
    }
    setNotifications(
      (prev) =>
        prev?.map((n) => (n.read_at ? n : { ...n, read_at: now })) ?? prev,
    );
    setUnreadCount(0);

    const supabase = createClient();
    const { error: updateErr } = await supabase
      .from("notifications")
      .update({ read_at: now })
      .eq("account_id", accountId)
      .is("read_at", null);
    setMarkingAll(false);

    if (updateErr) {
      for (const id of unreadIds) {
        pendingOptimisticReadIdsRef.current.delete(id);
      }
      toast.error(t("markAllFailed"));
      await fetchAll();
    }
  }, [accountId, unreadCount, notifications, fetchAll, t]);

  const value = useMemo<NotificationsContextValue>(
    () => ({
      notifications: accountId ? notifications : null,
      unreadCount: accountId ? unreadCount : 0,
      error: accountId ? error : null,
      markingAll,
      reload: fetchAll,
      markRead,
      markAllRead,
    }),
    [
      accountId,
      notifications,
      unreadCount,
      error,
      markingAll,
      fetchAll,
      markRead,
      markAllRead,
    ],
  );

  return (
    <NotificationsContext.Provider value={value}>
      {children}
    </NotificationsContext.Provider>
  );
}

export function useNotifications(): NotificationsContextValue {
  const ctx = useContext(NotificationsContext);
  if (!ctx) {
    return {
      notifications: null,
      unreadCount: 0,
      error: null,
      markingAll: false,
      reload: noopAsync,
      markRead: noopAsync,
      markAllRead: noopAsync,
    };
  }
  return ctx;
}
