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
  activeFilter?: InboxFilter;
  onFilterChange?: (filter: InboxFilter) => void;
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
  activeFilter,
  onFilterChange,
  onManageAction,
  blockedNumbers = [],
  onManualBlockPhone,
  onUnblockRecord,
  onNewMessage,
}: ConversationListProps) {
  const t = useTranslations("Inbox.conversationList");

  const PRIMARY_TABS: { label: string; value: InboxFilter }[] = useMemo(
    () => [
      { label: t("filterAll"), value: "all" },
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
      { label: t("filterUnread"), value: "unread" },
      { label: t("filterWaiting"), value: "waiting" },
      { label: t("filterUnassigned"), value: "unassigned" },
      { label: t("filterExpiring"), value: "expiring" },
    ],
    [t],
  );

  const [search, setSearch] = useState("");
  const [uncontrolledFilter, setUncontrolledFilter] = useState<InboxFilter>("all");
  const filter: InboxFilter = activeFilter ?? uncontrolledFilter;

  const selectFilter = useCallback(
    (nextFilter: InboxFilter) => {
      if (onFilterChange) {
        onFilterChange(nextFilter);
      } else {
        setUncontrolledFilter(nextFilter);
      }
    },
    [onFilterChange],
  );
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
    <div className="flex h-full w-full flex-col border-r border-border bg-card lg:w-[330px] xl:w-[356px] 2xl:w-[380px]">
      {/* WhatsApp-style Chats Top Header */}
      <div className="flex min-h-[60px] shrink-0 items-center justify-between gap-2 border-b border-border px-3.5 py-2">
        <div className="flex items-center gap-2 min-w-0">
          <h1 className="text-base font-semibold tracking-tight text-foreground truncate">
            Chats
          </h1>
          {counts.unread > 0 && (
            <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-primary/15 px-1.5 text-[11px] font-semibold tabular-nums text-primary">
              {counts.unread}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {onManageAction && (
            <button
              type="button"
              onClick={() => {
                setSelectionMode((prev) => !prev);
                setSelectedIds(new Set());
              }}
              className={cn(
                "inline-flex h-8 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition-colors",
                selectionMode
                  ? "border-primary bg-primary/15 text-primary"
                  : "border-transparent text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
              title={t("bulkSelect")}
            >
              <CheckSquare className="h-3.5 w-3.5" />
              <span>{selectionMode ? t("done") : t("select")}</span>
            </button>
          )}
          {onNewMessage && (
            <Button
              type="button"
              size="sm"
              onClick={onNewMessage}
              title={t("newMessage")}
              className="h-8 shrink-0 gap-1.5 rounded-full px-3 text-xs font-semibold shadow-sm"
            >
              <MessageSquarePlus className="h-3.5 w-3.5" />
              <span>{t("newMessage")}</span>
            </Button>
          )}
        </div>
      </div>

      {/* Status Filter Tabs + Search + Secondary Filters */}
      <div className="space-y-2.5 border-b border-border px-3 py-2.5">
        {/* Search Input */}
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={handleSearchChange}
            placeholder={t("searchPlaceholder")}
            className="h-9 rounded-xl border-border/70 bg-muted/70 pl-9 pr-8 text-sm text-foreground placeholder-muted-foreground focus:border-primary/50"
          />
          {search.length > 0 && (
            <button
              type="button"
              onClick={() => setSearch("")}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-0.5 text-muted-foreground hover:bg-background/60 hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {/* Horizontal WhatsApp-style Status Filter Tabs — single active selection */}
        <div
          role="tablist"
          aria-label="Inbox conversation status filters"
          className="flex items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {PRIMARY_TABS.map((tab) => {
            const count =
              tab.value === "blocked" ? blockedTabCount : counts[tab.value];
            const isActiveTab = filter === tab.value;

            const activeClasses =
              tab.value === "blocked"
                ? "border-rose-600 bg-rose-600 text-white shadow-sm ring-2 ring-rose-500/25"
                : tab.value === "hidden"
                  ? "border-orange-600 bg-orange-600 text-white shadow-sm ring-2 ring-orange-500/25"
                  : tab.value === "pending"
                    ? "border-amber-500 bg-amber-500 text-white shadow-sm ring-2 ring-amber-500/25"
                    : tab.value === "closed"
                      ? "border-slate-700 bg-slate-700 text-white dark:border-slate-200 dark:bg-slate-200 dark:text-slate-900 shadow-sm ring-2 ring-slate-500/25"
                      : tab.value === "open"
                        ? "border-emerald-600 bg-emerald-600 text-white shadow-sm ring-2 ring-emerald-500/25"
                        : "border-primary bg-primary text-primary-foreground shadow-sm ring-2 ring-primary/25";

            return (
              <button
                key={tab.value}
                type="button"
                role="tab"
                aria-selected={isActiveTab}
                data-filter-tab={tab.value}
                data-active={isActiveTab ? "true" : "false"}
                onClick={() => selectFilter(tab.value)}
                className={cn(
                  "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-all duration-150",
                  isActiveTab
                    ? activeClasses
                    : "border-border/70 bg-muted/40 text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                <span>{tab.label}</span>
                <span
                  className={cn(
                    "inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-semibold tabular-nums",
                    isActiveTab
                      ? tab.value === "closed"
                        ? "bg-white/20 text-white dark:bg-slate-900/15 dark:text-slate-900"
                        : "bg-white/20 text-white"
                      : "bg-background/80 text-foreground/80",
                  )}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Secondary Smart Views + Tags + Address */}
        <div className="flex flex-wrap items-center justify-between gap-1">
          <div className="flex flex-wrap items-center gap-1">
            <DropdownMenu>
              <DropdownMenuTrigger
                className={cn(
                  "inline-flex h-7 items-center justify-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition-colors",
                  secondaryActive
                    ? "border-primary/40 bg-primary/15 text-primary shadow-xs"
                    : "border-transparent text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                <span>
                  {secondaryActive
                    ? `${secondaryActive.label} (${counts[secondaryActive.value]})`
                    : t("moreFilters")}
                </span>
                <ChevronDown className="h-3 w-3" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-48 border-border bg-popover">
                {SECONDARY_FILTERS.map((opt) => (
                  <DropdownMenuItem
                    key={opt.value}
                    onClick={() => selectFilter(opt.value)}
                    className={cn(
                      "flex items-center justify-between gap-4 text-sm",
                      filter === opt.value
                        ? "font-medium text-primary"
                        : "text-popover-foreground",
                    )}
                  >
                    <span>{opt.label}</span>
                    <span className="text-xs tabular-nums text-muted-foreground">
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
                    "inline-flex h-7 items-center justify-center gap-1 rounded-full px-2.5 text-xs hover:bg-muted",
                    selectedTagIds.length > 0
                      ? "bg-primary/10 font-medium text-primary"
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
                    "inline-flex h-7 max-w-32 items-center justify-center gap-1 rounded-full px-2.5 text-xs hover:bg-muted",
                    selectedAddress
                      ? "bg-primary/10 font-medium text-primary"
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
        <div className="flex items-start gap-2 border-b border-amber-500/25 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-800 dark:text-amber-200">
          <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
          <span>{t("hiddenViewBanner")}</span>
        </div>
      )}

      {/* Dedicated Blocked View Management Strip */}
      {filter === "blocked" && (
        <div className="flex items-center justify-between gap-2 border-b border-rose-500/25 bg-rose-500/10 px-3 py-2 text-[11px] text-rose-800 dark:text-rose-200">
          <span className="flex items-center gap-1.5">
            <Ban className="h-3.5 w-3.5 shrink-0 text-rose-600 dark:text-rose-400" />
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
              className="h-6 shrink-0 gap-1 border-rose-500/40 bg-rose-500/10 px-2 text-[11px] text-rose-700 hover:bg-rose-500/20 dark:text-rose-200"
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
