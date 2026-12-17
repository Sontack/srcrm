import type { Notification } from "@/types";

export type UnreadCountChange = { kind: "delta"; delta: number } | { kind: "refetch" };

type NotificationChange = {
  eventType: "INSERT" | "UPDATE" | "DELETE";
  new: Partial<Notification>;
  old: Partial<Notification>;
};

const NO_CHANGE: UnreadCountChange = { kind: "delta", delta: 0 };

export function notificationsAccountFilter(accountId: string): string {
  return `account_id=eq.${accountId}`;
}

/**
 * Mirrors the database ORDER BY (`read_at ASC NULLS FIRST, created_at DESC`):
 *   1. Unread notifications (`read_at == null`), newest first
 *   2. Read notifications (`read_at != null`), newest first
 */
export function sortNotifications<
  T extends { id: string; read_at?: string | null; created_at: string },
>(items: T[]): T[] {
  return [...items].sort((a, b) => {
    const aUnread = a.read_at == null ? 0 : 1;
    const bUnread = b.read_at == null ? 0 : 1;
    if (aUnread !== bUnread) return aUnread - bUnread;

    const aTime = Date.parse(a.created_at) || 0;
    const bTime = Date.parse(b.created_at) || 0;
    if (aTime !== bTime) return bTime - aTime;

    return b.id.localeCompare(a.id);
  });
}

export function unreadCountChange(
  change: NotificationChange,
  accountId: string,
): UnreadCountChange {
  if (change.eventType === "DELETE") return { kind: "refetch" };
  if (change.new.account_id !== accountId) return NO_CHANGE;
  if (change.eventType === "INSERT") {
    return change.new.read_at ? NO_CHANGE : { kind: "delta", delta: 1 };
  }

  const wasRead = Boolean(change.old.read_at);
  const isRead = Boolean(change.new.read_at);

  // Guard against duplicate updates where read_at did not actually flip state.
  if (!wasRead && isRead) return { kind: "delta", delta: -1 };
  if (wasRead && !isRead) return { kind: "delta", delta: 1 };
  return NO_CHANGE;
}
