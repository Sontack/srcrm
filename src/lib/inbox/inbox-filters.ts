import type { Conversation, ConversationStatus } from "@/types";

export const INBOX_FILTERS = [
  "all",
  "unread",
  "waiting",
  "unassigned",
  "expiring",
  "open",
  "pending",
  "closed",
  "hidden",
  "blocked",
] as const;

export type InboxFilter = (typeof INBOX_FILTERS)[number];

const FILTER_SET = new Set<string>(INBOX_FILTERS);

export const INBOX_FILTER_STORAGE_KEY = "wacrm:inbox:active-filter";

export function parseInboxFilter(raw: string | null | undefined): InboxFilter {
  return raw && FILTER_SET.has(raw) ? (raw as InboxFilter) : "all";
}

export function buildInboxUrl(options: {
  filter?: InboxFilter | null;
  conversationId?: string | null;
}): string {
  const params = new URLSearchParams();
  if (options.filter && FILTER_SET.has(options.filter)) {
    params.set("filter", options.filter);
  }
  if (options.conversationId) {
    params.set("c", options.conversationId);
  }
  const qs = params.toString();
  return qs ? `/inbox?${qs}` : "/inbox";
}

const WINDOW_MS = 24 * 60 * 60 * 1000;
const CLOSING_WITHIN_MS = 2 * 60 * 60 * 1000;

function toMs(iso: string | null | undefined): number {
  if (!iso) return 0;
  const n = new Date(iso).getTime();
  return Number.isFinite(n) ? n : 0;
}

export function isConversationBlocked(c: Conversation): boolean {
  return Boolean(c.is_blocked || c.contact?.is_blocked);
}

export function isConversationHidden(c: Conversation): boolean {
  return Boolean(c.is_hidden) && !isConversationBlocked(c);
}

export function isConversationVisibleInInbox(c: Conversation): boolean {
  return !c.is_hidden && !isConversationBlocked(c);
}

export function isAwaitingReply(c: Conversation): boolean {
  if (c.status === "closed" || c.is_hidden || isConversationBlocked(c)) return false;
  const inbound = toMs(c.last_inbound_at);
  if (!inbound) return false;
  return inbound > toMs(c.last_reply_at);
}

export function isWindowClosing(c: Conversation, now: number): boolean {
  if (!isAwaitingReply(c)) return false;
  const inbound = toMs(c.last_inbound_at);
  if (!inbound) return false;
  const remaining = inbound + WINDOW_MS - now;
  return remaining > 0 && remaining <= CLOSING_WITHIN_MS;
}

const byOldestInbound = (a: Conversation, b: Conversation) =>
  toMs(a.last_inbound_at) - toMs(b.last_inbound_at);

const STATUS_RANK: Record<ConversationStatus, number> = {
  open: 0,
  pending: 1,
  closed: 2,
};

export function getConversationActivityTimestamp(c: Conversation): number {
  return (
    toMs(c.last_message_at) ||
    toMs(c.last_activity_at) ||
    toMs(c.updated_at) ||
    toMs(c.created_at)
  );
}

/**
 * Default WhatsApp Business CRM inbox ordering:
 * Open first -> Pending second -> Closed third, and within each status,
 * most recent message/activity timestamp first.
 */
export function sortInboxConversations(conversations: Conversation[]): Conversation[] {
  return [...conversations].sort((a, b) => {
    const rankDiff = (STATUS_RANK[a.status] ?? 9) - (STATUS_RANK[b.status] ?? 9);
    if (rankDiff !== 0) return rankDiff;
    return getConversationActivityTimestamp(b) - getConversationActivityTimestamp(a);
  });
}

export function applyInboxFilter(
  conversations: Conversation[],
  filter: InboxFilter,
  now: number,
): Conversation[] {
  switch (filter) {
    case "hidden":
      return conversations
        .filter((c) => Boolean(c.is_hidden) && !isConversationBlocked(c))
        .sort((a, b) => (toMs(b.hidden_at) || getConversationActivityTimestamp(b)) - (toMs(a.hidden_at) || getConversationActivityTimestamp(a)));
    case "blocked":
      return conversations
        .filter((c) => isConversationBlocked(c))
        .sort((a, b) => (toMs(b.blocked_at) || getConversationActivityTimestamp(b)) - (toMs(a.blocked_at) || getConversationActivityTimestamp(a)));
    case "all": {
      if (conversations.every(isConversationVisibleInInbox)) {
        return conversations;
      }
      return conversations.filter(isConversationVisibleInInbox);
    }
    case "unread":
      return conversations.filter((c) => isConversationVisibleInInbox(c) && c.unread_count > 0);
    case "waiting":
      return conversations.filter(isAwaitingReply).sort(byOldestInbound);
    case "expiring":
      return conversations.filter((c) => isWindowClosing(c, now)).sort(byOldestInbound);
    case "unassigned":
      return conversations.filter(
        (c) => isConversationVisibleInInbox(c) && c.status === "open" && !c.assigned_agent_id,
      );
    default:
      return conversations.filter(
        (c) => isConversationVisibleInInbox(c) && c.status === (filter as ConversationStatus),
      );
  }
}

export type InboxFilterCounts = Record<InboxFilter, number>;

export function computeInboxFilterCounts(
  conversations: Conversation[],
  now: number,
): InboxFilterCounts {
  const counts: InboxFilterCounts = {
    all: 0,
    unread: 0,
    waiting: 0,
    unassigned: 0,
    expiring: 0,
    open: 0,
    pending: 0,
    closed: 0,
    hidden: 0,
    blocked: 0,
  };

  for (const c of conversations) {
    if (isConversationBlocked(c)) {
      counts.blocked += 1;
      continue;
    }
    if (c.is_hidden) {
      counts.hidden += 1;
      continue;
    }
    counts.all += 1;
    if (c.status === "open") counts.open += 1;
    else if (c.status === "pending") counts.pending += 1;
    else if (c.status === "closed") counts.closed += 1;

    if (c.unread_count > 0) counts.unread += 1;
    if (isAwaitingReply(c)) counts.waiting += 1;
    if (c.status === "open" && !c.assigned_agent_id) counts.unassigned += 1;
    if (isWindowClosing(c, now)) counts.expiring += 1;
  }

  return counts;
}
