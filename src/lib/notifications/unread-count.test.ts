import { describe, expect, it } from "vitest";
import {
  notificationsAccountFilter,
  sortNotifications,
  unreadCountChange,
} from "./unread-count";

const ACCOUNT = "acc-current";
const OTHER = "acc-previous";

describe("notificationsAccountFilter", () => {
  it("scopes realtime changes to the current account", () => {
    expect(notificationsAccountFilter(ACCOUNT)).toBe("account_id=eq.acc-current");
  });
});

describe("unreadCountChange", () => {
  it("counts an unread insert for the current account", () => {
    expect(
      unreadCountChange({ eventType: "INSERT", new: { account_id: ACCOUNT }, old: {} }, ACCOUNT),
    ).toEqual({ kind: "delta", delta: 1 });
  });

  it("ignores an insert that belongs to another account", () => {
    expect(
      unreadCountChange({ eventType: "INSERT", new: { account_id: OTHER }, old: {} }, ACCOUNT),
    ).toEqual({ kind: "delta", delta: 0 });
  });

  it("ignores an insert that is already read", () => {
    expect(
      unreadCountChange(
        { eventType: "INSERT", new: { account_id: ACCOUNT, read_at: "2026-10-16T00:00:00Z" }, old: {} },
        ACCOUNT,
      ),
    ).toEqual({ kind: "delta", delta: 0 });
  });

  it("decrements when a current-account notification is marked read", () => {
    expect(
      unreadCountChange(
        { eventType: "UPDATE", new: { account_id: ACCOUNT, read_at: "2026-10-16T00:00:00Z" }, old: {} },
        ACCOUNT,
      ),
    ).toEqual({ kind: "delta", delta: -1 });
  });

  it("ignores a read update from another account", () => {
    expect(
      unreadCountChange(
        { eventType: "UPDATE", new: { account_id: OTHER, read_at: "2026-10-16T00:00:00Z" }, old: {} },
        ACCOUNT,
      ),
    ).toEqual({ kind: "delta", delta: 0 });
  });

  it("refetches on delete because the old row only carries its primary key", () => {
    expect(
      unreadCountChange({ eventType: "DELETE", new: {}, old: { id: "n1" } }, ACCOUNT),
    ).toEqual({ kind: "refetch" });
  });

  it("increments when a read notification is marked unread again and ignores duplicate read updates", () => {
    expect(
      unreadCountChange(
        {
          eventType: "UPDATE",
          new: { account_id: ACCOUNT, read_at: null },
          old: { read_at: "2026-10-16T00:00:00Z" },
        },
        ACCOUNT,
      ),
    ).toEqual({ kind: "delta", delta: 1 });

    expect(
      unreadCountChange(
        {
          eventType: "UPDATE",
          new: { account_id: ACCOUNT, read_at: "2026-10-16T00:05:00Z" },
          old: { read_at: "2026-10-16T00:00:00Z" },
        },
        ACCOUNT,
      ),
    ).toEqual({ kind: "delta", delta: 0 });
  });
});

describe("sortNotifications", () => {
  it("places all unread notifications first (newest first), then read notifications (newest first)", () => {
    const items = [
      { id: "r-old", read_at: "2026-12-17T08:00:00Z", created_at: "2026-12-17T07:00:00Z" },
      { id: "u-older", read_at: null, created_at: "2026-12-17T06:00:00Z" },
      { id: "r-new", read_at: "2026-12-17T09:30:00Z", created_at: "2026-12-17T09:00:00Z" },
      { id: "u-newest", read_at: null, created_at: "2026-12-17T10:00:00Z" },
    ];

    expect(sortNotifications(items).map((i) => i.id)).toEqual([
      "u-newest",
      "u-older",
      "r-new",
      "r-old",
    ]);
  });
});
