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
  sortNotifications,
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
  markUnread: (id: string) => Promise<void>;
  markConversationRead: (conversationId: string) => Promise<void>;
  markAllRead: () => Promise<void>;
}

type SyncMessage =
  | { kind: "mark_read"; id: string; readAt: string }
  | { kind: "mark_unread"; id: string }
  | { kind: "mark_conversation_read"; conversationId: string; readAt: string }
  | { kind: "mark_all_read"; readAt: string };

const NotificationsContext = createContext<NotificationsContextValue | null>(
  null,
);

const noopAsync = async () => {};

/**
 * Shared notifications store for the dashboard shell. Keeps the header
 * notification bell popover, the `/notifications` page, and multi-tab sessions
 * in sync over DB-driven ordering (unread newest-first, then read newest-first),
 * Supabase Realtime, and BroadcastChannel cross-tab messaging.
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

  const notificationsRef = useRef<Notification[] | null>(null);
  notificationsRef.current = notifications;

  // Deduplicate optimistic transitions against arriving Realtime payloads and
  // avoid firing duplicate HTTP mutations for the same notification id.
  const pendingOptimisticReadIdsRef = useRef<Set<string>>(new Set());
  const pendingOptimisticUnreadIdsRef = useRef<Set<string>>(new Set());
  const inFlightMutationIdsRef = useRef<Set<string>>(new Set());
  const broadcastRef = useRef<BroadcastChannel | null>(null);

  const broadcastSync = useCallback((msg: SyncMessage) => {
    try {
      broadcastRef.current?.postMessage(msg);
    } catch {
      // Ignore BroadcastChannel errors in restricted environments.
    }
  }, []);

  const fetchAll = useCallback(async () => {
    if (!accountId) return;
    const supabase = createClient();
    const [listRes, countRes] = await Promise.all([
      supabase
        .from("notifications")
        .select("*")
        .eq("account_id", accountId)
        .order("read_at", { ascending: true, nullsFirst: true })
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
    setNotifications(
      sortNotifications((listRes.data ?? []) as Notification[]),
    );
    if (!countRes.error && countRes.count !== null) {
      setUnreadCount(countRes.count);
    }
  }, [accountId]);

  useEffect(() => {
    if (!accountId) return;
    const supabase = createClient();
    let cancelled = false;
    const pendingOptimisticReadIds = pendingOptimisticReadIdsRef.current;
    const pendingOptimisticUnreadIds = pendingOptimisticUnreadIdsRef.current;
    const inFlightMutationIds = inFlightMutationIdsRef.current;
    pendingOptimisticReadIds.clear();
    pendingOptimisticUnreadIds.clear();
    inFlightMutationIds.clear();

    const loadInitial = async () => {
      const [listRes, countRes] = await Promise.all([
        supabase
          .from("notifications")
          .select("*")
          .eq("account_id", accountId)
          .order("read_at", { ascending: true, nullsFirst: true })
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
      setNotifications(
        sortNotifications((listRes.data ?? []) as Notification[]),
      );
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

    // Instant cross-tab synchronization via BroadcastChannel
    let bc: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== "undefined") {
      bc = new BroadcastChannel(`wacrm-notifications:${accountId}`);
      broadcastRef.current = bc;
      bc.onmessage = (event: MessageEvent<SyncMessage>) => {
        const msg = event.data;
        if (!msg) return;
        if (msg.kind === "mark_read") {
          setNotifications((prev) => {
            if (!prev) return prev;
            const target = prev.find((n) => n.id === msg.id);
            if (!target || target.read_at) return prev;
            pendingOptimisticReadIds.add(msg.id);
            setUnreadCount((c) => Math.max(0, c - 1));
            return sortNotifications(
              prev.map((n) =>
                n.id === msg.id ? { ...n, read_at: msg.readAt } : n,
              ),
            );
          });
        } else if (msg.kind === "mark_unread") {
          setNotifications((prev) => {
            if (!prev) return prev;
            const target = prev.find((n) => n.id === msg.id);
            if (!target || !target.read_at) return prev;
            pendingOptimisticUnreadIds.add(msg.id);
            setUnreadCount((c) => c + 1);
            return sortNotifications(
              prev.map((n) =>
                n.id === msg.id ? { ...n, read_at: null } : n,
              ),
            );
          });
        } else if (msg.kind === "mark_conversation_read") {
          setNotifications((prev) => {
            if (!prev) return prev;
            let flipped = 0;
            const next = prev.map((n) => {
              if (n.conversation_id === msg.conversationId && !n.read_at) {
                pendingOptimisticReadIds.add(n.id);
                flipped++;
                return { ...n, read_at: msg.readAt };
              }
              return n;
            });
            if (flipped > 0) {
              setUnreadCount((c) => Math.max(0, c - flipped));
              return sortNotifications(next);
            }
            return prev;
          });
        } else if (msg.kind === "mark_all_read") {
          setNotifications((prev) => {
            if (!prev) return prev;
            for (const n of prev) {
              if (!n.read_at) pendingOptimisticReadIds.add(n.id);
            }
            setUnreadCount(0);
            return sortNotifications(
              prev.map((n) => (n.read_at ? n : { ...n, read_at: msg.readAt })),
            );
          });
        }
      };
    }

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
              return sortNotifications([row, ...prev]);
            });
          } else if (payload.eventType === "UPDATE") {
            const row = payload.new as Notification;
            setNotifications((prev) =>
              prev
                ? sortNotifications(
                    prev.map((n) => (n.id === row.id ? { ...n, ...row } : n)),
                  )
                : prev,
            );
            if (row.read_at && pendingOptimisticReadIds.has(row.id)) {
              pendingOptimisticReadIds.delete(row.id);
              return;
            }
            if (!row.read_at && pendingOptimisticUnreadIds.has(row.id)) {
              pendingOptimisticUnreadIds.delete(row.id);
              return;
            }
          } else if (payload.eventType === "DELETE") {
            const oldRow = payload.old as Partial<Notification>;
            if (oldRow.id) {
              pendingOptimisticReadIds.delete(oldRow.id);
              pendingOptimisticUnreadIds.delete(oldRow.id);
            }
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
      pendingOptimisticUnreadIds.clear();
      inFlightMutationIds.clear();
      broadcastRef.current = null;
      bc?.close();
      supabase.removeChannel(channel);
    };
  }, [accountId]);

  const markRead = useCallback(
    async (id: string) => {
      const target = notificationsRef.current?.find((n) => n.id === id);
      if (!target || target.read_at) return;
      if (inFlightMutationIdsRef.current.has(`read:${id}`)) return;

      const now = new Date().toISOString();
      inFlightMutationIdsRef.current.add(`read:${id}`);
      pendingOptimisticReadIdsRef.current.add(id);
      setNotifications((prev) =>
        prev
          ? sortNotifications(
              prev.map((n) =>
                n.id === id && !n.read_at ? { ...n, read_at: now } : n,
              ),
            )
          : prev,
      );
      setUnreadCount((count) => Math.max(0, count - 1));
      broadcastSync({ kind: "mark_read", id, readAt: now });

      try {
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
      } finally {
        inFlightMutationIdsRef.current.delete(`read:${id}`);
      }
    },
    [broadcastSync, fetchAll, t],
  );

  const markUnread = useCallback(
    async (id: string) => {
      const target = notificationsRef.current?.find((n) => n.id === id);
      if (!target || !target.read_at) return;
      if (inFlightMutationIdsRef.current.has(`unread:${id}`)) return;

      inFlightMutationIdsRef.current.add(`unread:${id}`);
      pendingOptimisticUnreadIdsRef.current.add(id);
      setNotifications((prev) =>
        prev
          ? sortNotifications(
              prev.map((n) =>
                n.id === id && n.read_at ? { ...n, read_at: null } : n,
              ),
            )
          : prev,
      );
      setUnreadCount((count) => count + 1);
      broadcastSync({ kind: "mark_unread", id });

      try {
        const supabase = createClient();
        const { error: updateErr } = await supabase
          .from("notifications")
          .update({ read_at: null })
          .eq("id", id)
          .not("read_at", "is", null);

        if (updateErr) {
          pendingOptimisticUnreadIdsRef.current.delete(id);
          toast.error("Failed to mark notification as unread");
          await fetchAll();
        }
      } finally {
        inFlightMutationIdsRef.current.delete(`unread:${id}`);
      }
    },
    [broadcastSync, fetchAll],
  );

  const markConversationRead = useCallback(
    async (conversationId: string) => {
      if (!accountId || !conversationId) return;
      const mutKey = `conv:${conversationId}`;
      if (inFlightMutationIdsRef.current.has(mutKey)) return;

      const list = notificationsRef.current;
      const matchingUnread = list
        ? list.filter(
            (n) => n.conversation_id === conversationId && !n.read_at,
          )
        : [];

      // Even before `list` is hydrated, query the DB once if unreadCount > 0
      // or no list yet so deep-links into `/inbox?c=<id>` always mark matching rows.
      if (list !== null && matchingUnread.length === 0) return;

      const now = new Date().toISOString();
      inFlightMutationIdsRef.current.add(mutKey);
      for (const item of matchingUnread) {
        pendingOptimisticReadIdsRef.current.add(item.id);
      }

      if (matchingUnread.length > 0) {
        setNotifications((prev) =>
          prev
            ? sortNotifications(
                prev.map((n) =>
                  n.conversation_id === conversationId && !n.read_at
                    ? { ...n, read_at: now }
                    : n,
                ),
              )
            : prev,
        );
        setUnreadCount((c) => Math.max(0, c - matchingUnread.length));
        broadcastSync({
          kind: "mark_conversation_read",
          conversationId,
          readAt: now,
        });
      }

      try {
        const supabase = createClient();
        const { data: updatedRows, error: updateErr } = await supabase
          .from("notifications")
          .update({ read_at: now })
          .eq("account_id", accountId)
          .eq("conversation_id", conversationId)
          .is("read_at", null)
          .select("id");

        if (updateErr) {
          for (const item of matchingUnread) {
            pendingOptimisticReadIdsRef.current.delete(item.id);
          }
          await fetchAll();
        } else if (
          matchingUnread.length === 0 &&
          Array.isArray(updatedRows) &&
          updatedRows.length > 0
        ) {
          broadcastSync({
            kind: "mark_conversation_read",
            conversationId,
            readAt: now,
          });
          await fetchAll();
        }
      } finally {
        inFlightMutationIdsRef.current.delete(mutKey);
      }
    },
    [accountId, broadcastSync, fetchAll],
  );

  const markAllRead = useCallback(async () => {
    if (!accountId || unreadCount === 0) return;
    const unreadIds =
      notificationsRef.current?.filter((n) => !n.read_at).map((n) => n.id) ??
      [];

    setMarkingAll(true);
    const now = new Date().toISOString();
    for (const id of unreadIds) {
      pendingOptimisticReadIdsRef.current.add(id);
    }
    setNotifications((prev) =>
      prev
        ? sortNotifications(
            prev.map((n) => (n.read_at ? n : { ...n, read_at: now })),
          )
        : prev,
    );
    setUnreadCount(0);
    broadcastSync({ kind: "mark_all_read", readAt: now });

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
  }, [accountId, unreadCount, broadcastSync, fetchAll, t]);

  const value = useMemo<NotificationsContextValue>(
    () => ({
      notifications: accountId ? notifications : null,
      unreadCount: accountId ? unreadCount : 0,
      error: accountId ? error : null,
      markingAll,
      reload: fetchAll,
      markRead,
      markUnread,
      markConversationRead,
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
      markUnread,
      markConversationRead,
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
      markUnread: noopAsync,
      markConversationRead: noopAsync,
      markAllRead: noopAsync,
    };
  }
  return ctx;
}
