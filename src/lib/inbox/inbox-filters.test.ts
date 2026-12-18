import { describe, expect, it } from "vitest";
import type { Conversation } from "@/types";
import {
  applyInboxFilter,
  buildInboxUrl,
  computeInboxFilterCounts,
  isAwaitingReply,
  isWindowClosing,
  parseInboxFilter,
  sortInboxConversations,
} from "./inbox-filters";

const NOW = Date.parse("2026-10-16T12:00:00Z");
const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();

function conv(id: string, patch: Partial<Conversation> = {}): Conversation {
  return {
    id,
    user_id: "u",
    contact_id: `c-${id}`,
    status: "open",
    unread_count: 0,
    created_at: ago(2000),
    updated_at: ago(1),
    ...patch,
  };
}

describe("parseInboxFilter", () => {
  it("accepts every known filter and falls back to all", () => {
    expect(parseInboxFilter("waiting")).toBe("waiting");
    expect(parseInboxFilter("expiring")).toBe("expiring");
    expect(parseInboxFilter("bogus")).toBe("all");
    expect(parseInboxFilter(null)).toBe("all");
  });
});

describe("isAwaitingReply", () => {
  it("is true when the customer spoke last", () => {
    expect(isAwaitingReply(conv("a", { last_inbound_at: ago(10) }))).toBe(true);
    expect(isAwaitingReply(conv("b", { last_inbound_at: ago(10), last_reply_at: ago(20) }))).toBe(true);
  });

  it("is false once someone replied, or the chat is closed", () => {
    expect(isAwaitingReply(conv("a", { last_inbound_at: ago(20), last_reply_at: ago(10) }))).toBe(false);
    expect(isAwaitingReply(conv("b", { status: "closed", last_inbound_at: ago(10) }))).toBe(false);
    expect(isAwaitingReply(conv("c"))).toBe(false);
  });

  it("does not use unread_count, which resets when anyone opens the chat", () => {
    expect(isAwaitingReply(conv("a", { unread_count: 3 }))).toBe(false);
    expect(isAwaitingReply(conv("b", { unread_count: 0, last_inbound_at: ago(5) }))).toBe(true);
  });
});

describe("isWindowClosing", () => {
  it("flags waiting chats whose 24 h window ends within 2 h", () => {
    expect(isWindowClosing(conv("a", { last_inbound_at: ago(23 * 60) }), NOW)).toBe(true);
    expect(isWindowClosing(conv("b", { last_inbound_at: ago(20 * 60) }), NOW)).toBe(false);
    expect(isWindowClosing(conv("c", { last_inbound_at: ago(25 * 60) }), NOW)).toBe(false);
  });

  it("ignores chats that already got a reply", () => {
    expect(
      isWindowClosing(conv("a", { last_inbound_at: ago(23 * 60), last_reply_at: ago(60) }), NOW),
    ).toBe(false);
  });
});

describe("applyInboxFilter", () => {
  const list = [
    conv("recent", { last_inbound_at: ago(5) }),
    conv("old", { last_inbound_at: ago(90), assigned_agent_id: "agent-1" }),
    conv("answered", { last_inbound_at: ago(60), last_reply_at: ago(30) }),
    conv("pending", { status: "pending", assigned_agent_id: "agent-1" }),
    conv("unread", { unread_count: 2, assigned_agent_id: "agent-1" }),
  ];

  it("lists waiting chats oldest first", () => {
    expect(applyInboxFilter(list, "waiting", NOW).map((c) => c.id)).toEqual(["old", "recent"]);
  });

  it("lists open chats nobody is assigned to", () => {
    expect(applyInboxFilter(list, "unassigned", NOW).map((c) => c.id)).toEqual(["recent", "answered"]);
  });

  it("keeps the existing unread and status filters", () => {
    expect(applyInboxFilter(list, "unread", NOW).map((c) => c.id)).toEqual(["unread"]);
    expect(applyInboxFilter(list, "pending", NOW).map((c) => c.id)).toEqual(["pending"]);
    expect(applyInboxFilter(list, "all", NOW)).toBe(list);
  });

  it("does not reorder the caller's array", () => {
    const before = list.map((c) => c.id);
    applyInboxFilter(list, "waiting", NOW);
    expect(list.map((c) => c.id)).toEqual(before);
  });
});

describe("Smart Inbox filters, counts, and ordering", () => {
  const sample: Conversation[] = [
    conv("c-closed", { status: "closed", last_message_at: ago(5) }),
    conv("c-pending", { status: "pending", last_message_at: ago(10), unread_count: 2 }),
    conv("c-open-older", { status: "open", last_message_at: ago(60) }),
    conv("c-open-newest", { status: "open", last_message_at: ago(2), unread_count: 1 }),
    conv("c-hidden-manual", { status: "open", is_hidden: true, hidden_type: "manual", unread_count: 3 }),
    conv("c-hidden-auto", { status: "pending", is_hidden: true, hidden_type: "auto" }),
    conv("c-blocked", { status: "open", is_blocked: true, unread_count: 4 }),
  ];

  it("orders Open first, Pending second, Closed third by recent activity", () => {
    const visible = applyInboxFilter(sample, "all", NOW);
    const ordered = sortInboxConversations(visible);
    expect(ordered.map((c) => c.id)).toEqual([
      "c-open-newest",
      "c-open-older",
      "c-pending",
      "c-closed",
    ]);
  });

  it("isolates hidden and blocked conversations into dedicated views", () => {
    expect(applyInboxFilter(sample, "hidden", NOW).map((c) => c.id).sort()).toEqual([
      "c-hidden-auto",
      "c-hidden-manual",
    ]);
    expect(applyInboxFilter(sample, "blocked", NOW).map((c) => c.id)).toEqual([
      "c-blocked",
    ]);
    expect(applyInboxFilter(sample, "open", NOW).map((c) => c.id).sort()).toEqual([
      "c-open-newest",
      "c-open-older",
    ]);
  });

  it("computes accurate badge counts excluding hidden and blocked from main tabs", () => {
    const counts = computeInboxFilterCounts(sample, NOW);
    expect(counts.all).toBe(4);
    expect(counts.open).toBe(2);
    expect(counts.pending).toBe(1);
    expect(counts.closed).toBe(1);
    expect(counts.hidden).toBe(2);
    expect(counts.blocked).toBe(1);
    expect(counts.unread).toBe(2);
  });

  it("filters Closed conversations cleanly and preserves active filter in URL", () => {
    expect(applyInboxFilter(sample, "closed", NOW).map((c) => c.id)).toEqual([
      "c-closed",
    ]);
    expect(applyInboxFilter(sample, "pending", NOW).map((c) => c.id)).toEqual([
      "c-pending",
    ]);

    expect(buildInboxUrl({ filter: "pending", conversationId: "conv-1" })).toBe(
      "/inbox?filter=pending&c=conv-1",
    );
    expect(buildInboxUrl({ filter: "closed" })).toBe("/inbox?filter=closed");
    expect(buildInboxUrl({ filter: "hidden", conversationId: null })).toBe(
      "/inbox?filter=hidden",
    );
    expect(buildInboxUrl({ filter: "blocked", conversationId: "conv-2" })).toBe(
      "/inbox?filter=blocked&c=conv-2",
    );
    expect(buildInboxUrl({ conversationId: "conv-3" })).toBe("/inbox?c=conv-3");
    expect(buildInboxUrl({})).toBe("/inbox");
  });
});
