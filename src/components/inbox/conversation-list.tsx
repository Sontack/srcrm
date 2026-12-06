"use client";

import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { createClient } from "@/lib/supabase/client";
import {
  CONVERSATION_SELECT,
  matchesContactFilters,
  normalizeConversations,
} from "@/lib/inbox/conversations";
import {
  applyInboxFilter,
  computeInboxFilterCounts,
  sortInboxConversations,
  type InboxFilter,
} from "@/lib/inbox/inbox-filters";
import { cn } from "@/lib/utils";
import type {
  BlockedNumber,
  Conversation,
  ConversationStatus,
  Tag,
} from "@/types";
import {
  Search,
  ChevronDown,
  X,
  EyeOff,
  Eye,
  Ban,
  CheckSquare,
  Square,
  MoreVertical,
  ShieldCheck,
  CheckCircle2,
  FolderOpen,
  Plus,
  Clock,
  MessageSquarePlus,
} from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { useTranslations } from "next-intl";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ScrollArea } from "@/components/ui/scroll-area";

interface ConversationListProps {
  activeConversationId: string | null;
  onSelect: (conversation: Conversation) => void;
  conversations: Conversation[];
  onConversationsLoaded: (conversations: Conversation[]) => void;
  resyncToken?: number;
  initialFilter?: InboxFilter;
  onManageAction?: (
    conversationIds: string[],
    action: "hide" | "unhide" | "block" | "unblock" | "set_status",
    opts?: { status?: ConversationStatus; reason?: string },
  ) => Promise<void>;
  blockedNumbers?: BlockedNumber[];
  onManualBlockPhone?: (phone: string, reason?: string) => Promise<boolean>;
  onUnblockRecord?: (target: {
    blockId?: string;
    phone?: string;
    contactId?: string | null;
    conversationId?: string | null;
  }) => Promise<void>;
  onNewMessage?: () => void;
}

const STATUS_COLORS: Record<ConversationStatus, string> = {
  open: "bg-primary",
  pending: "bg-amber-500",
  closed: "bg-muted-foreground",
};

export function ConversationList({
  activeConversationId,
  onSelect,
  conversations,
  onConversationsLoaded,
  resyncToken = 0,
  initialFilter = "all",
  onManageAction,
  blockedNumbers = [],
  onManualBlockPhone,
  onUnblockRecord,
  onNewMessage,
}: ConversationListProps) {
  const t = useTranslations("Inbox.conversationList");

  const PRIMARY_TABS: { label: string; value: InboxFilter }[] = useMemo(
    () => [
      { label: t("filterOpen"), value: "open" },
      { label: t("filterPending"), value: "pending" },
      { label: t("filterClosed"), value: "closed" },
      { label: t("filterHidden"), value: "hidden" },
      { label: t("filterBlocked"), value: "blocked" },
    ],
    [t],
  );

  const SECONDARY_FILTERS: { label: string; value: InboxFilter }[] = useMemo(
    () => [
      { label: t("filterAll"), value: "all" },
      { label: t("filterUnread"), value: "unread" },
      { label: t("filterWaiting"), value: "waiting" },
      { label: t("filterUnassigned"), value: "unassigned" },
      { label: t("filterExpiring"), value: "expiring" },
    ],
    [t],
  );

  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<InboxFilter>(initialFilter);

  useEffect(() => {
    setFilter(initialFilter);
  }, [initialFilter]);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  const [loading, setLoading] = useState(true);
  const [tags, setTags] = useState<Tag[]>([]);
  const [selectedTagIds, setSelectedTagIds] = useState<string[]>([]);
  const [selectedAddress, setSelectedAddress] = useState<string | null>(null);

  // Bulk selection & confirmation state
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [confirmBlockIds, setConfirmBlockIds] = useState<string[] | null>(null);
  const [confirmBlockReason, setConfirmBlockReason] = useState("");

  // Manual phone block dialog (in Blocked tab)
  const [manualBlockOpen, setManualBlockOpen] = useState(false);
  const [manualBlockPhone, setManualBlockPhone] = useState("");
  const [manualBlockReason, setManualBlockReason] = useState("");
  const [manualBlockBusy, setManualBlockBusy] = useState(false);

  const onConversationsLoadedRef = useRef(onConversationsLoaded);
  useEffect(() => {
    onConversationsLoadedRef.current = onConversationsLoaded;
  });

  useEffect(() => {
    const supabase = createClient();
    let cancelled = false;

    (async () => {
      const { data, error } = await supabase
        .from("conversations")
        .select(CONVERSATION_SELECT)
        .order("last_message_at", { ascending: false });

      if (cancelled) return;

      if (error) {
        console.error("Failed to fetch conversations:", {
          message: error.message,
          details: error.details,
          hint: error.hint,
          code: error.code,
        });
        setLoading(false);
        return;
      }

      onConversationsLoadedRef.current(normalizeConversations(data ?? []));
      setLoading(false);
    })();

    return () => {
      cancelled = true;
    };
  }, [resyncToken]);

  useEffect(() => {
    const supabase = createClient();
    let cancelled = false;
    (async () => {
      const { data } = await supabase.from("tags").select("*").order("name");
      if (!cancelled && data) setTags(data as Tag[]);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Clear selection when switching view tabs
  useEffect(() => {
    setSelectedIds(new Set());
  }, [filter]);

  const addresses = useMemo(() => {
    const set = new Set<string>();
    for (const c of conversations) {
      const addr = c.contact?.address?.trim();
      if (addr) set.add(addr);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [conversations]);

  const tagsById = useMemo(() => {
    const m = new Map<string, Tag>();
    for (const t of tags) m.set(t.id, t);
    return m;
  }, [tags]);

  const counts = useMemo(
    () => computeInboxFilterCounts(conversations, now),
    [conversations, now],
  );

  const blockedTabCount = useMemo(() => {
    const convContactIds = new Set(
      conversations
        .filter((c) => c.is_blocked || c.contact?.is_blocked)
        .map((c) => c.contact_id),
    );
    const extraManualBlocks = blockedNumbers.filter(
      (b) => !b.contact_id || !convContactIds.has(b.contact_id),
    ).length;
    return counts.blocked + extraManualBlocks;
  }, [conversations, blockedNumbers, counts.blocked]);

  const filtered = useMemo(() => {
    let result = applyInboxFilter(conversations, filter, now);

    // Enforce Open -> Pending -> Closed ordering in normal views (waiting/expiring preserve oldest-inbound sort)
    if (
      filter === "all" ||
      filter === "unread" ||
      filter === "unassigned" ||
      filter === "open" ||
      filter === "pending" ||
      filter === "closed"
    ) {
      result = sortInboxConversations(result);
    }

    if (selectedTagIds.length > 0 || selectedAddress !== null) {
      result = result.filter((c) =>
        matchesContactFilters(c, {
          tagIds: selectedTagIds,
          address: selectedAddress,
        }),
      );
    }

    if (search.trim()) {
      const q = search.toLowerCase();
      result = result.filter((c) => {
        const name = c.contact?.name?.toLowerCase() ?? "";
        const phone = c.contact?.phone?.toLowerCase() ?? "";
        const addr = c.contact?.address?.toLowerCase() ?? "";
        const lastMsg = c.last_message_text?.toLowerCase() ?? "";
        return (
          name.includes(q) ||
          phone.includes(q) ||
          addr.includes(q) ||
          lastMsg.includes(q)
        );
      });
    }

    return result;
  }, [conversations, filter, now, search, selectedTagIds, selectedAddress]);

  // Manual phone-only blocks (not currently represented by a conversation item in `filtered`)
  const standaloneBlockedNumbers = useMemo(() => {
    if (filter !== "blocked") return [];
    const shownConvIds = new Set(filtered.map((c) => c.id));
    const shownContactIds = new Set(filtered.map((c) => c.contact_id));
    const q = search.trim().toLowerCase();

    return blockedNumbers.filter((b) => {
      if (b.conversation_id && shownConvIds.has(b.conversation_id)) return false;
      if (b.contact_id && shownContactIds.has(b.contact_id)) return false;
      if (!q) return true;
      return (
        b.phone.toLowerCase().includes(q) ||
        (b.contact?.name?.toLowerCase() ?? "").includes(q) ||
        (b.reason?.toLowerCase() ?? "").includes(q)
      );
    });
  }, [filter, filtered, blockedNumbers, search]);

  const toggleTag = useCallback((id: string) => {
    setSelectedTagIds((prev) =>
      prev.includes(id) ? prev.filter((tagId) => tagId !== id) : [...prev, id],
    );
  }, []);

  const clearContactFilters = useCallback(() => {
    setSelectedTagIds([]);
    setSelectedAddress(null);
  }, []);

  const hasContactFilters = selectedTagIds.length > 0 || selectedAddress !== null;

  const handleSearchChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      setSearch(e.target.value);
    },
    [],
  );

  const handleSelect = useCallback(
    (conv: Conversation) => {
      if (selectionMode) {
        setSelectedIds((prev) => {
          const next = new Set(prev);
          if (next.has(conv.id)) next.delete(conv.id);
          else next.add(conv.id);
          return next;
        });
        return;
      }
      onSelect(conv);
    },
    [onSelect, selectionMode],
  );

  const toggleSelectItem = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const toggleSelectAllVisible = useCallback(() => {
    setSelectedIds((prev) => {
      if (prev.size === filtered.length && filtered.length > 0) {
        return new Set();
      }
      return new Set(filtered.map((c) => c.id));
    });
  }, [filtered]);

  const runBulkAction = useCallback(
    async (
      action: "hide" | "unhide" | "block" | "unblock" | "set_status",
      opts?: { status?: ConversationStatus; reason?: string; ids?: string[] },
    ) => {
      const ids = opts?.ids ?? Array.from(selectedIds);
      if (!onManageAction || ids.length === 0) return;
      setBulkBusy(true);
      try {
        await onManageAction(ids, action, { status: opts?.status, reason: opts?.reason });
        setSelectedIds(new Set());
        setSelectionMode(false);
      } finally {
        setBulkBusy(false);
      }
    },
    [onManageAction, selectedIds],
  );

  const secondaryActive = SECONDARY_FILTERS.find((o) => o.value === filter);
  const selectedIdArray = Array.from(selectedIds);

  return (
    <div className="flex h-full w-full flex-col border-r border-border bg-card lg:w-80 xl:w-[21rem] 2xl:w-96">
      {/* Top Status Filter Tabs + Search + Secondary Filters */}
      <div className="space-y-2.5 border-b border-border p-3">
        {/* Primary WhatsApp Business Status Tabs (Open -> Pending -> Closed -> Hidden -> Blocked) */}
        <div
          role="tablist"
          aria-label="Inbox conversation status filters"
          className="grid grid-cols-5 gap-1"
        >
          {PRIMARY_TABS.map((tab) => {
            const count =
              tab.value === "blocked" ? blockedTabCount : counts[tab.value];
            const isActiveTab = filter === tab.value;
            return (
              <button
                key={tab.value}
                type="button"
                role="tab"
                aria-selected={isActiveTab}
                onClick={() => setFilter(tab.value)}
                className={cn(
                  "flex flex-col items-center justify-center gap-0.5 rounded-lg border px-1 py-1.5 text-[10px] xl:text-[11px] font-medium transition-colors",
                  isActiveTab
                    ? tab.value === "blocked"
                      ? "border-rose-500 bg-rose-500/20 text-rose-200 ring-1 ring-rose-500/40"
                      : tab.value === "hidden"
                        ? "border-amber-500 bg-amber-500/20 text-amber-200 ring-1 ring-amber-500/40"
                        : "border-primary bg-primary text-primary-foreground shadow-sm"
                    : "border-border/70 bg-muted/40 text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                <span className="truncate max-w-full">{tab.label}</span>
                <span
                  className={cn(
                    "rounded-full px-1.5 py-0 text-[10px] font-semibold",
                    isActiveTab && tab.value !== "blocked" && tab.value !== "hidden"
                      ? "bg-primary-foreground/20 text-primary-foreground"
                      : "bg-background/60 text-foreground",
                  )}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Search Input + New Message shortcut */}
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={handleSearchChange}
              placeholder={t("searchPlaceholder")}
              className="border-border bg-muted pl-9 text-sm text-foreground placeholder-muted-foreground focus:border-primary/50"
            />
          </div>
          {onNewMessage && (
            <Button
              type="button"
              size="sm"
              onClick={onNewMessage}
              title={t("newMessage")}
              className="h-9 shrink-0 gap-1.5 px-2.5 text-xs"
            >
              <MessageSquarePlus className="h-4 w-4" />
              <span className="hidden sm:inline">{t("newMessage")}</span>
            </Button>
          )}
        </div>

        {/* Secondary Views + Tags + Company + Bulk Select Toggle */}
        <div className="flex flex-wrap items-center justify-between gap-1">
          <div className="flex flex-wrap items-center gap-1">
            <DropdownMenu>
              <DropdownMenuTrigger
                className={cn(
                  "inline-flex h-7 items-center justify-center gap-1 rounded-md px-2 text-xs hover:bg-muted",
                  secondaryActive
                    ? "bg-primary/10 text-primary"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <span>{secondaryActive?.label ?? t("moreFilters")}</span>
                <ChevronDown className="h-3 w-3" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="border-border bg-popover">
                {SECONDARY_FILTERS.map((opt) => (
                  <DropdownMenuItem
                    key={opt.value}
                    onClick={() => setFilter(opt.value)}
                    className={cn(
                      "flex items-center justify-between gap-4 text-sm",
                      filter === opt.value
                        ? "text-primary"
                        : "text-popover-foreground",
                    )}
                  >
                    <span>{opt.label}</span>
                    <span className="text-xs text-muted-foreground">
                      {counts[opt.value]}
                    </span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>

            {tags.length > 0 && (
              <DropdownMenu>
                <DropdownMenuTrigger
                  className={cn(
                    "inline-flex h-7 items-center justify-center gap-1 rounded-md px-2 text-xs hover:bg-muted",
                    selectedTagIds.length > 0
                      ? "text-primary"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {t("tags")}
                  {selectedTagIds.length > 0 && (
                    <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold text-primary-foreground">
                      {selectedTagIds.length}
                    </span>
                  )}
                  <ChevronDown className="h-3 w-3" />
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="start"
                  className="max-h-64 w-56 border-border bg-popover"
                >
                  {tags.map((tag) => (
                    <DropdownMenuCheckboxItem
                      key={tag.id}
                      checked={selectedTagIds.includes(tag.id)}
                      onCheckedChange={() => toggleTag(tag.id)}
                      className="text-sm text-popover-foreground"
                    >
                      <span className="flex items-center gap-2">
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: tag.color }}
                        />
                        <span className="truncate">{tag.name}</span>
                      </span>
                    </DropdownMenuCheckboxItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            )}

            {addresses.length > 0 && (
              <DropdownMenu>
                <DropdownMenuTrigger
                  className={cn(
                    "inline-flex h-7 max-w-32 items-center justify-center gap-1 rounded-md px-2 text-xs hover:bg-muted",
                    selectedAddress
                      ? "text-primary"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <span className="truncate">{selectedAddress ?? t("address")}</span>
                  <ChevronDown className="h-3 w-3 shrink-0" />
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="start"
                  className="max-h-64 w-56 border-border bg-popover"
                >
                  <DropdownMenuItem
                    onClick={() => setSelectedAddress(null)}
                    className={cn(
                      "text-sm",
                      selectedAddress === null
                        ? "text-primary"
                        : "text-popover-foreground",
                    )}
                  >
                    {t("allAddresses")}
                  </DropdownMenuItem>
                  {addresses.map((addr) => (
                    <DropdownMenuItem
                      key={addr}
                      onClick={() => setSelectedAddress(addr)}
                      className={cn(
                        "text-sm",
                        selectedAddress === addr
                          ? "text-primary"
                          : "text-popover-foreground",
                      )}
                    >
                      <span className="truncate">{addr}</span>
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>

          {onManageAction && (
            <button
              type="button"
              onClick={() => {
                setSelectionMode((prev) => !prev);
                setSelectedIds(new Set());
              }}
              className={cn(
                "inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs transition-colors",
                selectionMode
                  ? "bg-primary/15 text-primary"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
              title={t("bulkSelect")}
            >
              <CheckSquare className="h-3.5 w-3.5" />
              <span>{selectionMode ? t("done") : t("select")}</span>
            </button>
          )}
        </div>

        {hasContactFilters && (
          <div className="flex flex-wrap items-center gap-1">
            {selectedTagIds.map((id) => {
              const tag = tagsById.get(id);
              return (
                <button
                  key={id}
                  onClick={() => toggleTag(id)}
                  className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px] text-foreground hover:bg-muted/70"
                >
                  <span
                    className="h-1.5 w-1.5 shrink-0 rounded-full"
                    style={{ backgroundColor: tag?.color ?? "var(--muted-foreground)" }}
                  />
                  <span className="max-w-24 truncate">{tag?.name ?? t("tags")}</span>
                  <X className="h-3 w-3" />
                </button>
              );
            })}
            {selectedAddress && (
              <button
                onClick={() => setSelectedAddress(null)}
                className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px] text-foreground hover:bg-muted/70"
              >
                <span className="max-w-24 truncate">{selectedAddress}</span>
                <X className="h-3 w-3" />
              </button>
            )}
            <button
              onClick={clearContactFilters}
              className="px-1 text-[11px] text-muted-foreground hover:text-foreground"
            >
              {t("clearAll")}
            </button>
          </div>
        )}
      </div>

      {/* Dedicated Hidden View Info Strip */}
      {filter === "hidden" && (
        <div className="flex items-start gap-2 border-b border-amber-500/25 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
          <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
          <span>{t("hiddenViewBanner")}</span>
        </div>
      )}

      {/* Dedicated Blocked View Management Strip */}
      {filter === "blocked" && (
        <div className="flex items-center justify-between gap-2 border-b border-rose-500/25 bg-rose-500/10 px-3 py-2 text-[11px] text-rose-200">
          <span className="flex items-center gap-1.5">
            <Ban className="h-3.5 w-3.5 shrink-0 text-rose-400" />
            {t("blockedViewBanner")}
          </span>
          {onManualBlockPhone && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                setManualBlockPhone("");
                setManualBlockReason("");
                setManualBlockOpen(true);
              }}
              className="h-6 shrink-0 gap-1 border-rose-500/40 bg-rose-500/10 px-2 text-[11px] text-rose-200 hover:bg-rose-500/20"
            >
              <Plus className="h-3 w-3" />
              {t("blockNumber")}
            </Button>
          )}
        </div>
      )}

      {/* Bulk Action Bar */}
      {selectionMode && onManageAction && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/60 px-3 py-2 text-xs">
          <button
            type="button"
            onClick={toggleSelectAllVisible}
            className="inline-flex items-center gap-1.5 font-medium text-foreground hover:text-primary"
          >
            {selectedIds.size === filtered.length && filtered.length > 0 ? (
              <CheckSquare className="h-3.5 w-3.5 text-primary" />
            ) : (
              <Square className="h-3.5 w-3.5" />
            )}
            <span>{t("selectedCount", { count: selectedIds.size })}</span>
          </button>

          {selectedIds.size > 0 && (
            <div className="flex flex-wrap items-center gap-1">
              {filter !== "blocked" && (
                <>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={bulkBusy}
                    onClick={() =>
                      void runBulkAction("set_status", { status: "closed" })
                    }
                    className="h-6 px-2 text-[11px]"
                  >
                    {t("bulkClose")}
                  </Button>
                  {filter === "hidden" ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={bulkBusy}
                      onClick={() => void runBulkAction("unhide")}
                      className="h-6 px-2 text-[11px]"
                    >
                      {t("bulkUnhide")}
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={bulkBusy}
                      onClick={() => void runBulkAction("hide")}
                      className="h-6 px-2 text-[11px]"
                    >
                      {t("bulkHide")}
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    variant="destructive"
                    disabled={bulkBusy}
                    onClick={() => {
                      setConfirmBlockReason("");
                      setConfirmBlockIds(selectedIdArray);
                    }}
                    className="h-6 px-2 text-[11px]"
                  >
                    {t("bulkBlock")}
                  </Button>
                </>
              )}
              {filter === "blocked" && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={bulkBusy}
                  onClick={() => void runBulkAction("unblock")}
                  className="h-6 border-emerald-500/40 bg-emerald-500/10 px-2 text-[11px] text-emerald-300"
                >
                  {t("bulkUnblock")}
                </Button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Conversation List */}
      <ScrollArea className="min-h-0 flex-1">
        {loading ? (
          <div className="flex items-center justify-center py-12">
            <div className="h-5 w-5 animate-spin rounded-full border-2 border-primary border-t-transparent" />
          </div>
        ) : filtered.length === 0 && standaloneBlockedNumbers.length === 0 ? (
          <div className="px-4 py-12 text-center">
            <p className="text-sm text-muted-foreground">
              {filter === "hidden"
                ? t("noHiddenConversations")
                : filter === "blocked"
                  ? t("noBlockedConversations")
                  : t("noConversations")}
            </p>
          </div>
        ) : (
          <div className="flex flex-col divide-y divide-border/40">
            {filtered.map((conv) => (
              <ConversationItem
                key={conv.id}
                conversation={conv}
                isActive={conv.id === activeConversationId}
                selectionMode={selectionMode}
                isSelected={selectedIds.has(conv.id)}
                onToggleSelect={toggleSelectItem}
                onSelect={handleSelect}
                onQuickAction={
                  onManageAction
                    ? async (action, opts) => {
                        if (action === "block") {
                          setConfirmBlockReason("");
                          setConfirmBlockIds([conv.id]);
                          return;
                        }
                        await onManageAction([conv.id], action, opts);
                      }
                    : undefined
                }
                t={t}
              />
            ))}

            {/* Manually blocked phone numbers that don't have a conversation row */}
            {standaloneBlockedNumbers.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-2 px-3 py-3 text-left"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <Ban className="h-3.5 w-3.5 shrink-0 text-rose-400" />
                    <span className="truncate text-sm font-medium text-foreground">
                      {item.contact?.name || item.phone}
                    </span>
                  </div>
                  <p className="truncate text-xs text-muted-foreground">
                    {item.phone}
                    {item.reason ? ` • ${item.reason}` : ""}
                  </p>
                </div>
                {onUnblockRecord && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      void onUnblockRecord({
                        blockId: item.id,
                        phone: item.phone,
                        contactId: item.contact_id,
                        conversationId: item.conversation_id,
                      })
                    }
                    className="h-7 shrink-0 border-emerald-500/40 bg-emerald-500/10 px-2 text-xs text-emerald-300 hover:bg-emerald-500/20"
                  >
                    {t("unblock")}
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}
      </ScrollArea>

      {/* Bulk / Quick Block Confirmation Dialog */}
      <Dialog
        open={Boolean(confirmBlockIds)}
        onOpenChange={(open) => {
          if (!open) setConfirmBlockIds(null);
        }}
      >
        <DialogContent className="max-w-md border-border bg-card">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base text-rose-400">
              <Ban className="h-4 w-4" />
              {t("blockConfirmTitle")}
            </DialogTitle>
            <DialogDescription>
              {t("blockConfirmDesc", { count: confirmBlockIds?.length ?? 1 })}
            </DialogDescription>
          </DialogHeader>
          <Input
            value={confirmBlockReason}
            onChange={(e) => setConfirmBlockReason(e.target.value)}
            placeholder={t("blockReasonPlaceholder")}
            className="text-sm"
          />
          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setConfirmBlockIds(null)}
              disabled={bulkBusy}
            >
              {t("cancel")}
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={bulkBusy}
              onClick={async () => {
                const ids = confirmBlockIds;
                if (!ids) return;
                await runBulkAction("block", {
                  ids,
                  reason: confirmBlockReason.trim() || undefined,
                });
                setConfirmBlockIds(null);
              }}
            >
              {t("confirmBlock")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Block Manual Phone Number Dialog */}
      <Dialog open={manualBlockOpen} onOpenChange={setManualBlockOpen}>
        <DialogContent className="max-w-md border-border bg-card">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base text-rose-400">
              <Ban className="h-4 w-4" />
              {t("blockNumberTitle")}
            </DialogTitle>
            <DialogDescription>{t("blockNumberDesc")}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-1">
            <Input
              value={manualBlockPhone}
              onChange={(e) => setManualBlockPhone(e.target.value)}
              placeholder="+14155550123"
              className="text-sm"
            />
            <Input
              value={manualBlockReason}
              onChange={(e) => setManualBlockReason(e.target.value)}
              placeholder={t("blockReasonPlaceholder")}
              className="text-sm"
            />
          </div>
          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setManualBlockOpen(false)}
              disabled={manualBlockBusy}
            >
              {t("cancel")}
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={manualBlockBusy || manualBlockPhone.trim().length < 7}
              onClick={async () => {
                if (!onManualBlockPhone) return;
                setManualBlockBusy(true);
                try {
                  const ok = await onManualBlockPhone(
                    manualBlockPhone.trim(),
                    manualBlockReason.trim() || undefined,
                  );
                  if (ok) setManualBlockOpen(false);
                } finally {
                  setManualBlockBusy(false);
                }
              }}
            >
              {t("confirmBlock")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

interface ConversationItemProps {
  conversation: Conversation;
  isActive: boolean;
  selectionMode: boolean;
  isSelected: boolean;
  onToggleSelect: (id: string) => void;
  onSelect: (conversation: Conversation) => void;
  onQuickAction?: (
    action: "hide" | "unhide" | "block" | "unblock" | "set_status",
    opts?: { status?: ConversationStatus },
  ) => Promise<void>;
  t: ReturnType<typeof useTranslations>;
}

function ConversationItem({
  conversation,
  isActive,
  selectionMode,
  isSelected,
  onToggleSelect,
  onSelect,
  onQuickAction,
  t,
}: ConversationItemProps) {
  const contact = conversation.contact;
  const displayName = contact?.name || contact?.phone || t("unknown");
  const phoneDisplay = contact?.name && contact?.phone ? contact.phone : null;
  const initials = displayName.charAt(0).toUpperCase();
  const isBlocked = Boolean(conversation.is_blocked || contact?.is_blocked);
  const isHidden = Boolean(conversation.is_hidden) && !isBlocked;

  const handleClick = useCallback(() => {
    onSelect(conversation);
  }, [onSelect, conversation]);

  const timeRef =
    conversation.last_message_at ||
    conversation.last_activity_at ||
    conversation.updated_at;
  const timeAgo = timeRef
    ? formatDistanceToNow(new Date(timeRef), { addSuffix: false })
    : "";

  return (
    <div
      className={cn(
        "group relative flex w-full items-start gap-2.5 px-3 py-3 transition-colors hover:bg-muted/50",
        isActive && "border-l-2 border-primary bg-muted/70",
      )}
    >
      {selectionMode && (
        <button
          type="button"
          onClick={() => onToggleSelect(conversation.id)}
          className="mt-2.5 shrink-0 text-muted-foreground hover:text-primary"
          aria-label="Select conversation"
        >
          {isSelected ? (
            <CheckSquare className="h-4 w-4 text-primary" />
          ) : (
            <Square className="h-4 w-4" />
          )}
        </button>
      )}

      <button
        type="button"
        onClick={handleClick}
        className="flex min-w-0 flex-1 items-start gap-2.5 text-left"
      >
        {/* Avatar */}
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-muted text-sm font-medium text-foreground">
          {contact?.avatar_url ? (
            <img
              src={contact.avatar_url}
              alt={displayName}
              className="h-10 w-10 rounded-full object-cover"
            />
          ) : (
            initials
          )}
        </div>

        {/* Content */}
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1.5">
              <span className="truncate text-sm font-medium text-foreground">
                {displayName}
              </span>
              {isBlocked ? (
                <Badge variant="destructive" className="px-1 py-0 text-[9px]">
                  {t("blockedBadge")}
                </Badge>
              ) : isHidden ? (
                <Badge
                  variant="outline"
                  className="border-amber-500/40 bg-amber-500/15 px-1 py-0 text-[9px] text-amber-300"
                >
                  {conversation.hidden_type === "auto"
                    ? t("autoHiddenBadge")
                    : t("manualHiddenBadge")}
                </Badge>
              ) : conversation.ai_handoff_summary &&
                !conversation.ai_autoreply_disabled &&
                !conversation.assigned_agent_id ? (
                <span
                  className="flex shrink-0 animate-pulse items-center gap-1 rounded border border-amber-500/35 bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-semibold text-amber-300"
                  title="Customer requested human takeover — Click to open and take over"
                >
                  Takeover
                </span>
              ) : !conversation.ai_autoreply_disabled &&
                !conversation.assigned_agent_id ? (
                <span
                  className="flex shrink-0 items-center gap-0.5 rounded border border-purple-500/25 bg-purple-500/15 px-1.5 py-0.5 text-[9px] font-medium text-purple-400"
                  title="Handled by AI Assistant"
                >
                  AI
                </span>
              ) : (
                <span
                  className="flex shrink-0 items-center gap-0.5 rounded border border-emerald-500/20 bg-emerald-500/10 px-1.5 py-0.5 text-[9px] font-medium text-emerald-400"
                  title="Handled by Human Operator"
                >
                  Human
                </span>
              )}
            </div>
            <span className="shrink-0 text-[10px] text-muted-foreground">
              {timeAgo}
            </span>
          </div>

          {phoneDisplay && (
            <div className="truncate text-[11px] text-muted-foreground/80">
              {phoneDisplay}
            </div>
          )}

          <div className="mt-0.5 flex items-center justify-between gap-2">
            <p className="truncate text-xs text-muted-foreground">
              {conversation.last_message_text || t("noMessagesYet")}
            </p>
            <div className="flex shrink-0 items-center gap-1.5">
              {conversation.unread_count > 0 && (
                <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold text-primary-foreground">
                  {conversation.unread_count}
                </span>
              )}
              <span
                className={cn(
                  "h-2 w-2 rounded-full",
                  isBlocked ? "bg-rose-500" : STATUS_COLORS[conversation.status],
                )}
                title={isBlocked ? "blocked" : conversation.status}
              />
            </div>
          </div>
        </div>
      </button>

      {/* Quick Conversation Actions Menu */}
      {onQuickAction && !selectionMode && (
        <DropdownMenu>
          <DropdownMenuTrigger
            className="mt-1 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-muted-foreground opacity-100 transition-opacity hover:bg-muted hover:text-foreground lg:opacity-0 lg:group-hover:opacity-100 lg:focus:opacity-100"
            aria-label={t("quickActions")}
          >
            <MoreVertical className="h-3.5 w-3.5" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="border-border bg-popover text-xs">
            {!isBlocked && (
              <>
                {conversation.status !== "open" && (
                  <DropdownMenuItem
                    onClick={() => void onQuickAction("set_status", { status: "open" })}
                    className="gap-2"
                  >
                    <FolderOpen className="h-3.5 w-3.5 text-primary" />
                    {t("markOpen")}
                  </DropdownMenuItem>
                )}
                {conversation.status !== "pending" && (
                  <DropdownMenuItem
                    onClick={() => void onQuickAction("set_status", { status: "pending" })}
                    className="gap-2"
                  >
                    <Clock className="h-3.5 w-3.5 text-amber-400" />
                    {t("markPending")}
                  </DropdownMenuItem>
                )}
                {conversation.status !== "closed" && (
                  <DropdownMenuItem
                    onClick={() => void onQuickAction("set_status", { status: "closed" })}
                    className="gap-2"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5 text-muted-foreground" />
                    {t("closeConversation")}
                  </DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
                {isHidden ? (
                  <DropdownMenuItem
                    onClick={() => void onQuickAction("unhide")}
                    className="gap-2"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    {t("unhideConversation")}
                  </DropdownMenuItem>
                ) : (
                  <DropdownMenuItem
                    onClick={() => void onQuickAction("hide")}
                    className="gap-2"
                  >
                    <EyeOff className="h-3.5 w-3.5" />
                    {t("hideConversation")}
                  </DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={() => void onQuickAction("block")}
                  className="gap-2 text-rose-400 focus:text-rose-400"
                >
                  <Ban className="h-3.5 w-3.5" />
                  {t("blockNumber")}
                </DropdownMenuItem>
              </>
            )}
            {isBlocked && (
              <DropdownMenuItem
                onClick={() => void onQuickAction("unblock")}
                className="gap-2 text-emerald-400 focus:text-emerald-400"
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                {t("unblockNumber")}
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}
