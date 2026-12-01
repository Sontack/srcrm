import { describe, it, expect, vi, beforeEach } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  _resetAutoHideSweepCacheForTests,
  hideConversations,
  runAutoHideInactiveSweep,
  unhideConversations,
} from "./conversation-management";
import {
  blockTarget,
  getBlockedIndex,
  isRecipientBlocked,
  matchesBlockedIndex,
  unblockTarget,
} from "./blocking";

vi.mock("@/lib/whatsapp/meta-api", () => ({
  blockWhatsAppUsers: vi.fn(async () => ({ synced: true })),
  unblockWhatsAppUsers: vi.fn(async () => ({ synced: true })),
}));

vi.mock("@/lib/whatsapp/encryption", () => ({
  decrypt: (v: string) => v,
}));

type Row = Record<string, unknown>;

function makeMemoryDb(seed?: Partial<Record<string, Row[]>>) {
  const tables: Record<string, Row[]> = {
    conversations: seed?.conversations ? [...seed.conversations] : [],
    contacts: seed?.contacts ? [...seed.contacts] : [],
    blocked_numbers: seed?.blocked_numbers ? [...seed.blocked_numbers] : [],
    conversation_events: seed?.conversation_events ? [...seed.conversation_events] : [],
    whatsapp_config: seed?.whatsapp_config ? [...seed.whatsapp_config] : [],
  };

  const client = {
    async rpc() {
      return { data: null, error: { code: "42883", message: "rpc stub fallback" } };
    },
    from(table: string) {
      let mode: "select" | "update" | "insert" | "upsert" | "delete" = "select";
      let payload: Row = {};
      const filters: ((row: Row) => boolean)[] = [];
      let wantSingle = false;

      const execute = () => {
        const list = tables[table] ?? [];
        const matched = list.filter((r) => filters.every((f) => f(r)));

        if (mode === "update") {
          for (const row of matched) Object.assign(row, payload);
          return { data: wantSingle ? matched[0] ?? null : matched, error: null };
        }
        if (mode === "insert") {
          const inserted = { id: `${table}-${list.length + 1}`, ...payload };
          list.push(inserted);
          return { data: wantSingle ? inserted : [inserted], error: null };
        }
        if (mode === "upsert") {
          const existing = list.find(
            (r) =>
              r.account_id === payload.account_id &&
              r.phone_normalized === payload.phone_normalized,
          );
          if (existing) {
            Object.assign(existing, payload);
            return { data: [existing], error: null };
          }
          const created = { id: `${table}-${list.length + 1}`, ...payload };
          list.push(created);
          return { data: [created], error: null };
        }
        if (mode === "delete") {
          tables[table] = list.filter((r) => !filters.every((f) => f(r)));
          return { data: matched, error: null };
        }
        return { data: wantSingle ? matched[0] ?? null : matched, error: null };
      };

      const builder: Record<string, unknown> = {
        select() {
          return builder;
        },
        update(obj: Row) {
          mode = "update";
          payload = obj;
          return builder;
        },
        insert(obj: Row) {
          mode = "insert";
          payload = obj;
          return builder;
        },
        upsert(obj: Row) {
          mode = "upsert";
          payload = obj;
          return builder;
        },
        delete() {
          mode = "delete";
          return builder;
        },
        eq(col: string, val: unknown) {
          filters.push((r) => r[col] === val);
          return builder;
        },
        in(col: string, vals: unknown[]) {
          const set = new Set(vals);
          filters.push((r) => set.has(r[col]));
          return builder;
        },
        maybeSingle() {
          wantSingle = true;
          return Promise.resolve(execute());
        },
        single() {
          wantSingle = true;
          return Promise.resolve(execute());
        },
        then<T>(resolve: (res: unknown) => T, reject?: (err: unknown) => T) {
          return Promise.resolve(execute()).then(resolve, reject);
        },
      };
      return builder;
    },
  };

  return { db: client as unknown as SupabaseClient, tables };
}

describe("Smart Conversation Management & Blocking", () => {
  beforeEach(() => {
    _resetAutoHideSweepCacheForTests();
  });

  it("auto-hides conversations inactive for 7+ days while keeping recent & blocked chats intact", async () => {
    const now = Date.parse("2026-12-01T12:00:00Z");
    const eightDaysAgo = new Date(now - 8 * 86_400_000).toISOString();
    const twoDaysAgo = new Date(now - 2 * 86_400_000).toISOString();

    const { db, tables } = makeMemoryDb({
      conversations: [
        {
          id: "stale-open",
          account_id: "acc-1",
          status: "open",
          is_hidden: false,
          is_blocked: false,
          last_message_at: eightDaysAgo,
          created_at: eightDaysAgo,
        },
        {
          id: "active-pending",
          account_id: "acc-1",
          status: "pending",
          is_hidden: false,
          is_blocked: false,
          last_message_at: twoDaysAgo,
          created_at: eightDaysAgo,
        },
        {
          id: "stale-blocked",
          account_id: "acc-1",
          status: "open",
          is_hidden: false,
          is_blocked: true,
          last_message_at: eightDaysAgo,
          created_at: eightDaysAgo,
        },
      ],
    });

    const res = await runAutoHideInactiveSweep(db, "acc-1", 7, now);
    expect(res.hiddenConversationIds).toEqual(["stale-open"]);

    const stale = tables.conversations.find((c) => c.id === "stale-open")!;
    expect(stale.is_hidden).toBe(true);
    expect(stale.hidden_type).toBe("auto");
    expect(stale.pre_hide_status).toBe("open");

    const active = tables.conversations.find((c) => c.id === "active-pending")!;
    expect(active.is_hidden).toBe(false);

    const blocked = tables.conversations.find((c) => c.id === "stale-blocked")!;
    expect(blocked.is_hidden).toBe(false);
    expect(blocked.is_blocked).toBe(true);
  });

  it("manually hides a conversation preserving pre_hide_status and restores it on unhide", async () => {
    const { db, tables } = makeMemoryDb({
      conversations: [
        {
          id: "c-pend",
          account_id: "acc-1",
          status: "pending",
          is_hidden: false,
          is_blocked: false,
        },
      ],
    });

    await hideConversations(db, "acc-1", "user-1", ["c-pend"]);
    expect(tables.conversations[0]).toMatchObject({
      is_hidden: true,
      hidden_type: "manual",
      pre_hide_status: "pending",
    });

    await unhideConversations(db, "acc-1", "user-1", ["c-pend"]);
    expect(tables.conversations[0]).toMatchObject({
      is_hidden: false,
      hidden_type: null,
      status: "pending",
      pre_hide_status: null,
    });
  });

  it("blocks contacts, stops AI auto-replies, excludes from broadcasts, and unblocks cleanly", async () => {
    const { db, tables } = makeMemoryDb({
      contacts: [
        { id: "ct-1", account_id: "acc-1", phone: "+14155550199", phone_normalized: "14155550199", is_blocked: false },
        { id: "ct-2", account_id: "acc-1", phone: "+14155550188", phone_normalized: "14155550188", is_blocked: false },
      ],
      conversations: [
        {
          id: "conv-1",
          account_id: "acc-1",
          contact_id: "ct-1",
          status: "open",
          is_blocked: false,
          is_hidden: true,
          ai_autoreply_disabled: false,
          handling_mode: "ai",
        },
      ],
    });

    const blocked = await blockTarget(db, "acc-1", "user-1", {
      conversationId: "conv-1",
      reason: "Spam",
    });
    expect(blocked.blocked).toBe(true);
    expect(tables.conversations[0]).toMatchObject({
      is_blocked: true,
      is_hidden: false,
      ai_autoreply_disabled: true,
      handling_mode: "human",
    });
    expect(tables.contacts[0].is_blocked).toBe(true);
    expect(tables.blocked_numbers).toHaveLength(1);

    expect(
      await isRecipientBlocked(db, "acc-1", { phone: "+1 (415) 555-0199" }),
    ).toBe(true);
    expect(
      await isRecipientBlocked(db, "acc-1", { phone: "+14155550188" }),
    ).toBe(false);

    const index = await getBlockedIndex(db, "acc-1");
    expect(matchesBlockedIndex(index, { phone: "14155550199" })).toBe(true);
    expect(matchesBlockedIndex(index, { phone: "14155550188" })).toBe(false);

    const unblocked = await unblockTarget(db, "acc-1", "user-1", {
      conversationId: "conv-1",
    });
    expect(unblocked.unblocked).toBe(true);
    expect(tables.conversations[0]).toMatchObject({
      is_blocked: false,
      is_hidden: false,
      status: "open",
    });
    expect(tables.contacts[0].is_blocked).toBe(false);
    expect(tables.blocked_numbers).toHaveLength(0);
  });
});
