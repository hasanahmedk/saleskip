"use client";

import { useWhatsappNumbers } from "@/hooks/use-whatsapp-numbers";
import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { createClient } from "@/lib/supabase/client";
import {
  INBOX_LIST_SELECT,
  INBOX_PAGE_SIZE,
  INBOX_RESYNC_MIN_INTERVAL_MS,
  matchesContactFilters,
  mergeConversationPage,
  normalizeConversations,
} from "@/lib/inbox/conversations";
import { applyInboxFilter, isAwaitingReply, type InboxFilter } from "@/lib/inbox/inbox-filters";
import {
  INBOX_QUEUES,
  applyQueue,
  isAiHandling,
  isHandedOff,
  queueCounts,
  type InboxQueue,
} from "@/lib/inbox/queues";
import { useAuth } from "@/hooks/use-auth";
import { fetchAiAgentNames } from "@/lib/ai/account-status-cache";
import { cn } from "@/lib/utils";
import type { Conversation, ConversationStatus, Tag } from "@/types";
import {
  Search,
  ChevronDown,
  X,
  SquarePen,
  Sparkles,
  Hand,
  Inbox as InboxIcon,
  User,
} from "lucide-react";

const QUEUE_ICONS = {
  needs_you: Hand,
  ai: Sparkles,
  mine: User,
  all: InboxIcon,
} as const;
import { formatDistanceToNow } from "date-fns";
import { useLocale, useTranslations } from "next-intl";
import { getDateLocale } from "@/i18n/date-locale";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ScrollArea } from "@/components/ui/scroll-area";
import { GatedButton } from "@/components/ui/gated-button";
import { useCan } from "@/hooks/use-can";
import { FreshEnter } from "./fresh-enter";
import { Skeleton } from "@/components/boardui/base/skeleton/skeleton";

interface ConversationListProps {
  activeConversationId: string | null;
  onSelect: (conversation: Conversation) => void;
  conversations: Conversation[];
  onConversationsLoaded: (conversations: Conversation[]) => void;
  /**
   * Increment to force the fetch effect below to refire. The parent
   * bumps this on realtime reconnect / tab visibility → visible so the
   * list catches up on any events sent while the WS was disconnected
   * or the tab was throttled. Optional so existing callers keep working.
   */
  resyncToken?: number;
  initialFilter?: InboxFilter;
  onNewConversation?: () => void;
}

const STATUS_COLORS: Record<ConversationStatus, string> = {
  open: "bg-primary",
  pending: "bg-status-warning",
  closed: "bg-muted-foreground",
};


export function ConversationList({
  activeConversationId,
  onSelect,
  conversations,
  onConversationsLoaded,
  resyncToken = 0,
  initialFilter = "all",
  onNewConversation,
}: ConversationListProps) {
  const t = useTranslations("Inbox.conversationList");
  const tGate = useTranslations("GatedButton");
  const canSend = useCan("send-messages");
  
  const FILTER_OPTIONS: { label: string; value: InboxFilter }[] = useMemo(() => [
    { label: t("filterAll"), value: "all" },
    { label: t("filterUnread"), value: "unread" },
    { label: t("filterWaiting"), value: "waiting" },
    { label: t("filterUnassigned"), value: "unassigned" },
    { label: t("filterExpiring"), value: "expiring" },
    { label: t("filterOpen"), value: "open" },
    { label: t("filterPending"), value: "pending" },
    { label: t("filterClosed"), value: "closed" },
  ], [t]);

  const [search, setSearch] = useState("");
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const [queue, setQueue] = useState<InboxQueue>("all");
  const [filter, setFilter] = useState<InboxFilter>(initialFilter);
  // Routed AI agents by id, so a row can say who is replying.
  const { accountId } = useAuth();
  const [agentNames, setAgentNames] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!accountId) return;
    let alive = true;
    fetchAiAgentNames(accountId).then((n) => alive && setAgentNames(n));
    return () => {
      alive = false;
    };
  }, [accountId]);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);
  const [loading, setLoading] = useState(true);
  // Contact-based filters (issue #272). Tags use OR logic (a conversation
  // matches if its contact carries any selected tag), consistent with
  // Broadcast audience filtering. Company is an exact match on the field.
  const [tags, setTags] = useState<Tag[]>([]);
  // The account's WhatsApp numbers. The picker and the per-thread badge
  // only show once there is more than one.
  const numbers = useWhatsappNumbers();
  const [numberFilter, setNumberFilter] = useState<string>("all");
  const [selectedTagIds, setSelectedTagIds] = useState<string[]>([]);
  const [selectedCompany, setSelectedCompany] = useState<string | null>(null);

  // Keep the latest callback in a ref so the fetch effect below can
  // have a stable, empty-dep identity. Previously the fetch useCallback
  // depended on `onConversationsLoaded`, which depends on the parent's
  // `deepLinkConvId` — so every URL change (including one the parent
  // triggered via router.replace after a click) caused a fresh
  // conversations fetch. That extra refetch was the trigger for the
  // deep-link auto-select running a second time and wiping the active
  // thread's messages.
  // Mutation lives in an effect (not render) per React 19's refs rule;
  // the fetch runs once on mount so it's fine to read the slightly
  // older value — the very next render updates the ref for any
  // subsequent async completion.
  const onConversationsLoadedRef = useRef(onConversationsLoaded);
  useEffect(() => {
    onConversationsLoadedRef.current = onConversationsLoaded;
  });

  // Latest in-memory list, read by the fetchers so they can merge instead
  // of replacing (older pages the user already scrolled to must survive a
  // first-page resync).
  const conversationsRef = useRef(conversations);
  useEffect(() => {
    conversationsRef.current = conversations;
  });
  const lastFetchAtRef = useRef(0);
  // Rows consumed from the server by paging; used as the next range offset.
  const pagedCountRef = useRef(0);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const loadingMoreRef = useRef(false);

  useEffect(() => {
    // Focus / reconnect resyncs can fire in bursts; skip when we fetched
    // moments ago. The very first run always fetches (lastFetchAt = 0).
    if (
      lastFetchAtRef.current !== 0 &&
      Date.now() - lastFetchAtRef.current < INBOX_RESYNC_MIN_INTERVAL_MS
    ) {
      return;
    }
    lastFetchAtRef.current = Date.now();

    const supabase = createClient();
    let cancelled = false;
    let completed = false;

    (async () => {
      // Only the first page is refetched on resync; realtime keeps the
      // rest current and "load more" appends older pages.
      const { data, error } = await supabase
        .from("conversations")
        .select(INBOX_LIST_SELECT)
        .order("last_message_at", { ascending: false })
        .range(0, INBOX_PAGE_SIZE - 1);

      if (cancelled) return;
      completed = true;

      if (error) {
        // Supabase errors have non-enumerable properties — log fields explicitly
        console.error("Failed to fetch conversations:", {
          message: error.message,
          details: error.details,
          hint: error.hint,
          code: error.code,
        });
        lastFetchAtRef.current = 0;
        setLoading(false);
        return;
      }

      const rows = data ?? [];
      if (pagedCountRef.current === 0) {
        pagedCountRef.current = rows.length;
        setHasMore(rows.length === INBOX_PAGE_SIZE);
      }
      onConversationsLoadedRef.current(
        mergeConversationPage(
          conversationsRef.current,
          normalizeConversations(rows),
        ),
      );
      setLoading(false);
    })();

    return () => {
      cancelled = true;
      // An aborted run (strict-mode double fire) must not block the retry.
      if (!completed) lastFetchAtRef.current = 0;
    };
    // `resyncToken` is included so the parent can force a refetch when
    // the realtime channel reconnects or the tab regains focus — catches
    // up on any events sent while the WS was disconnected or throttled.
  }, [resyncToken]);

  const loadMore = useCallback(async () => {
    if (loadingMoreRef.current) return;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    try {
      const from = pagedCountRef.current;
      const supabase = createClient();
      const { data, error } = await supabase
        .from("conversations")
        .select(INBOX_LIST_SELECT)
        .order("last_message_at", { ascending: false })
        .range(from, from + INBOX_PAGE_SIZE - 1);
      if (error) {
        console.error("Failed to load more conversations:", error.message);
        return;
      }
      const rows = data ?? [];
      pagedCountRef.current = from + rows.length;
      setHasMore(rows.length === INBOX_PAGE_SIZE);
      onConversationsLoadedRef.current(
        mergeConversationPage(
          conversationsRef.current,
          normalizeConversations(rows),
        ),
      );
    } finally {
      loadingMoreRef.current = false;
      setLoadingMore(false);
    }
  }, []);

  // Infinite scroll: load the next page when the sentinel nears the viewport.
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !hasMore) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) void loadMore();
      },
      { rootMargin: "200px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [hasMore, loadMore, loading, conversations.length]);

  // Tag definitions for the filter picker — loaded once so labels/colours
  // stay stable regardless of which conversations happen to be loaded.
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

  const numberNames = useMemo(
    () => new Map(numbers.map((n) => [n.id, n.name])),
    [numbers],
  );

  // Company options are derived from the loaded conversations — there's no
  // separate companies table, and only companies with a live conversation
  // are worth offering as an inbox filter.
  const companies = useMemo(() => {
    const set = new Set<string>();
    for (const c of conversations) {
      const co = c.contact?.company?.trim();
      if (co) set.add(co);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [conversations]);

  const tagsById = useMemo(() => {
    const m = new Map<string, Tag>();
    for (const t of tags) m.set(t.id, t);
    return m;
  }, [tags]);

  const filtered = useMemo(() => {
    let result = applyQueue(
      applyInboxFilter(conversations, filter, now),
      queue,
      userId,
    );

    // Contact-based filters (tags via OR logic, exact company match).
    if (selectedTagIds.length > 0 || selectedCompany !== null) {
      result = result.filter((c) =>
        matchesContactFilters(c, {
          tagIds: selectedTagIds,
          company: selectedCompany,
        })
      );
    }

    if (numberFilter !== "all") {
      result = result.filter((c) => c.whatsapp_config_id === numberFilter);
    }

    if (search.trim()) {
      const q = search.toLowerCase();
      result = result.filter((c) => {
        const name = c.contact?.name?.toLowerCase() ?? "";
        const phone = c.contact?.phone?.toLowerCase() ?? "";
        const lastMsg = c.last_message_text?.toLowerCase() ?? "";
        return name.includes(q) || phone.includes(q) || lastMsg.includes(q);
      });
    }

    return result;
  }, [conversations, filter, now, search, selectedTagIds, selectedCompany, queue, userId, numberFilter]);

  const counts = useMemo(
    () => queueCounts(conversations, userId),
    [conversations, userId],
  );

  const toggleTag = useCallback((id: string) => {
    setSelectedTagIds((prev) =>
      prev.includes(id) ? prev.filter((t) => t !== id) : [...prev, id]
    );
  }, []);

  const clearContactFilters = useCallback(() => {
    setSelectedTagIds([]);
    setSelectedCompany(null);
  }, []);

  const hasContactFilters = selectedTagIds.length > 0 || selectedCompany !== null;

  const handleSearchChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      setSearch(e.target.value);
    },
    []
  );

  const handleSelect = useCallback(
    (conv: Conversation) => {
      onSelect(conv);
    },
    [onSelect]
  );

  const activeFilter = FILTER_OPTIONS.find((o) => o.value === filter);

  return (
    // w-full on mobile so the list occupies the whole viewport when it's
    // the single pane showing; fixed 320px on desktop where it shares the
    // row with the thread + contact sidebar.
    <div className="flex h-full w-full flex-col bg-card lg:w-80">
      {/* Queues: what needs a person, what the AI has, what is mine. */}
      <div
        role="tablist"
        aria-label={t("queuesLabel")}
        className="flex items-center gap-1 px-3 pt-3"
      >
        {INBOX_QUEUES.map((q) => {
          const active = q === queue;
          const n = counts[q];
          return (
            <button
              key={q}
              type="button"
              role="tab"
              aria-selected={active}
              aria-label={t(`queue.${q}`)}
              title={t(`queue.${q}`)}
              onClick={() => setQueue(q)}
              className={cn(
                "inline-flex h-8 min-w-0 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-body-2-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-border-focus-ring",
                active
                  ? "bg-foreground text-background"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              {(() => {
                const Icon = QUEUE_ICONS[q];
                return <Icon className="size-4 shrink-0" aria-hidden />;
              })()}
              {active && <span className="truncate">{t(`queue.${q}`)}</span>}
              {q !== "all" && n > 0 && (
                <span
                  className={cn(
                    "inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-semibold tabular-nums",
                    q === "needs_you"
                      ? "bg-status-warning/20 text-status-warning"
                      : active
                        ? "bg-background/20 text-background"
                        : "bg-muted text-muted-foreground",
                  )}
                >
                  {n > 99 ? "99+" : n}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {numbers.length > 1 && (
        <div className="flex items-center gap-2 px-3 pt-3">
          <label htmlFor="inbox-number-filter" className="sr-only">
            {t("numberFilter")}
          </label>
          <select
            id="inbox-number-filter"
            value={numberFilter}
            onChange={(e) => setNumberFilter(e.target.value)}
            className="h-8 w-full rounded-lg border border-border bg-background px-2 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring"
          >
            <option value="all">{t("numberAll")}</option>
            {numbers.map((n) => (
              <option key={n.id} value={n.id}>
                {n.name}
              </option>
            ))}
          </select>
        </div>
      )}

      {/* Search + Filter */}
      <div className="space-y-2 p-3">
        <div className="flex items-center gap-2">
          <div className="relative min-w-0 flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={handleSearchChange}
              placeholder={t("searchPlaceholder")}
              className="rounded-full border-transparent bg-muted pl-9 text-sm text-foreground placeholder-muted-foreground focus:border-primary/50"
            />
          </div>
          {onNewConversation && (
            <GatedButton
              variant="outline"
              size="icon"
              canAct={canSend}
              gateReason={tGate("reasons.sendMessages")}
              title={t("newMessage")}
              aria-label={t("newMessage")}
              onClick={onNewConversation}
              className="shrink-0"
            >
              <SquarePen className="h-4 w-4" />
            </GatedButton>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1">
          <DropdownMenu>
            <DropdownMenuTrigger className="inline-flex items-center justify-center h-7 gap-1 px-2 text-xs text-muted-foreground hover:text-foreground rounded-md hover:bg-muted">
                {activeFilter?.label ?? t("filterAll")}
                <ChevronDown className="h-3 w-3" />
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="start"
              className="border-border bg-popover"
            >
              {FILTER_OPTIONS.map((opt) => (
                <DropdownMenuItem
                  key={opt.value}
                  onClick={() => setFilter(opt.value)}
                  className={cn(
                    "text-sm",
                    filter === opt.value
                      ? "text-primary"
                      : "text-popover-foreground"
                  )}
                >
                  {opt.label}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>

          {tags.length > 0 && (
            <DropdownMenu>
              <DropdownMenuTrigger
                className={cn(
                  "inline-flex items-center justify-center h-7 gap-1 px-2 text-xs rounded-md hover:bg-muted",
                  selectedTagIds.length > 0
                    ? "text-primary"
                    : "text-muted-foreground hover:text-foreground"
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
                {tags.map((t) => (
                  <DropdownMenuCheckboxItem
                    key={t.id}
                    checked={selectedTagIds.includes(t.id)}
                    onCheckedChange={() => toggleTag(t.id)}
                    className="text-sm text-popover-foreground"
                  >
                    <span className="flex items-center gap-2">
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: t.color }}
                      />
                      <span className="truncate">{t.name}</span>
                    </span>
                  </DropdownMenuCheckboxItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}

          {companies.length > 0 && (
            <DropdownMenu>
              <DropdownMenuTrigger
                className={cn(
                  "inline-flex max-w-40 items-center justify-center h-7 gap-1 px-2 text-xs rounded-md hover:bg-muted",
                  selectedCompany
                    ? "text-primary"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <span className="truncate">{selectedCompany ?? t("company")}</span>
                <ChevronDown className="h-3 w-3 shrink-0" />
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="start"
                className="max-h-64 w-56 border-border bg-popover"
              >
                <DropdownMenuItem
                  onClick={() => setSelectedCompany(null)}
                  className={cn(
                    "text-sm",
                    selectedCompany === null
                      ? "text-primary"
                      : "text-popover-foreground"
                  )}
                >
                  {t("allCompanies")}
                </DropdownMenuItem>
                {companies.map((co) => (
                  <DropdownMenuItem
                    key={co}
                    onClick={() => setSelectedCompany(co)}
                    className={cn(
                      "text-sm",
                      selectedCompany === co
                        ? "text-primary"
                        : "text-popover-foreground"
                    )}
                  >
                    <span className="truncate">{co}</span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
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
            {selectedCompany && (
              <button
                onClick={() => setSelectedCompany(null)}
                className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px] text-foreground hover:bg-muted/70"
              >
                <span className="max-w-24 truncate">{selectedCompany}</span>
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

      {/* Conversation Items.
          `min-h-0` is load-bearing: a flex child defaults to
          min-height:auto, so without it this ScrollArea grows to fit
          every conversation instead of shrinking to the remaining
          space — the list then overflows and gets clipped by the
          parent's overflow-hidden with no scrollbar (issue #229). */}
      <ScrollArea className="min-h-0 flex-1">
        {loading ? (
          // Rows the same height as real ones (avatar 40 + py-3), so the
          // list does not change height when the first page lands.
          <div className="flex flex-col gap-0.5 p-2" aria-busy>
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="flex items-start gap-3 px-3 py-3">
                <Skeleton shape="circle" className="size-10 shrink-0" />
                <div className="min-w-0 flex-1 space-y-2 pt-0.5">
                  <Skeleton shape="text" className="h-4 w-2/5" />
                  <Skeleton shape="text" className="h-3.5 w-3/4" />
                </div>
              </div>
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="px-4 py-12 text-center">
            <p className="text-sm text-muted-foreground">
              {queue === "all" ? t("noConversations") : t(`empty.${queue}`)}
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-0.5 p-2">
            {filtered.map((conv) => (
              <FreshEnter
                key={conv.id}
                at={conv.last_message_at ?? conv.created_at}
              >
                <ConversationItem
                  conversation={conv}
                  isActive={conv.id === activeConversationId}
                  onSelect={handleSelect}
                  t={t}
                  now={now}
                  aiAgentName={
                    conv.ai_agent_id ? (agentNames[conv.ai_agent_id] ?? null) : null
                  }
                  numberName={
                    conv.whatsapp_config_id
                      ? (numberNames.get(conv.whatsapp_config_id) ?? null)
                      : null
                  }
                />
              </FreshEnter>
            ))}
          </div>
        )}
        {hasMore && !loading && (
          <div ref={sentinelRef} className="flex justify-center p-2">
            <button
              onClick={() => void loadMore()}
              disabled={loadingMore}
              className="rounded-md px-3 py-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-60"
            >
              {t("loadMore")}
            </button>
          </div>
        )}
      </ScrollArea>
    </div>
  );
}

interface ConversationItemProps {
  conversation: Conversation;
  isActive: boolean;
  onSelect: (conversation: Conversation) => void;
  t: ReturnType<typeof useTranslations>;
  now: number;
  /** Name of the routed AI agent answering this thread, when known. */
  aiAgentName: string | null;
  /** Which of the account's WhatsApp numbers this thread is on; null with a single number. */
  numberName: string | null;
}

/** First user-perceived character, so an emoji or accented name is not cut mid-glyph. */
function firstGrapheme(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return "?";
  if (typeof Intl !== "undefined" && "Segmenter" in Intl) {
    const seg = new Intl.Segmenter(undefined, { granularity: "grapheme" });
    for (const part of seg.segment(trimmed)) return part.segment;
  }
  return Array.from(trimmed)[0] ?? "?";
}

/** Soft, stable avatar tint per name; light enough to sit on the neutral surface. */
function avatarTint(name: string): string {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) % 360;
  return `hsl(${h} 70% 55% / 0.22)`;
}

function ConversationItem({
  conversation,
  isActive,
  onSelect,
  t,
  now,
  aiAgentName,
  numberName,
}: ConversationItemProps) {
  const dateLocale = getDateLocale(useLocale());
  const contact = conversation.contact;
  const displayName = contact?.name || contact?.phone || t("unknown");
  const initials = firstGrapheme(displayName).toUpperCase();

  const handleClick = useCallback(() => {
    onSelect(conversation);
  }, [onSelect, conversation]);

  const aiHandling = isAiHandling(conversation);
  const handedOff = isHandedOff(conversation);
  const waitingMinutes =
    isAwaitingReply(conversation) && !aiHandling && conversation.last_inbound_at
      ? Math.max(
          0,
          Math.floor((now - new Date(conversation.last_inbound_at).getTime()) / 60_000),
        )
      : null;
  const waitLabel =
    waitingMinutes === null
      ? null
      : waitingMinutes < 60
        ? t("waitMinutes", { n: Math.max(1, waitingMinutes) })
        : waitingMinutes < 1440
          ? t("waitHours", { n: Math.floor(waitingMinutes / 60) })
          : t("waitDays", { n: Math.floor(waitingMinutes / 1440) });

  const timeAgo = conversation.last_message_at
    ? formatDistanceToNow(new Date(conversation.last_message_at), {
        locale: dateLocale,
        addSuffix: false,
      })
    : "";

  return (
    <button
      onClick={handleClick}
      className={cn(
        "flex w-full items-start gap-3 rounded-2xl px-3 py-3 text-start outline-none transition-colors hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-border-focus-ring",
        isActive && "bg-muted hover:bg-muted"
      )}
    >
      {/* Avatar */}
      <div className="relative flex size-11 shrink-0 items-center justify-center rounded-full text-sm font-medium text-foreground"
        style={{ backgroundColor: avatarTint(displayName) }}>
        {contact?.avatar_url ? (
          <img
            src={contact.avatar_url}
            alt={displayName}
            className="size-11 rounded-full object-cover"
          />
        ) : (
          initials
        )}
        {aiHandling && (
          <span
            className="absolute -bottom-0.5 -end-0.5 flex size-4 items-center justify-center rounded-full bg-primary text-primary-foreground ring-2 ring-card"
            aria-hidden
          >
            <Sparkles className="size-2.5" />
          </span>
        )}
      </div>

      {/* Content */}
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <span
            className={cn(
              "truncate text-body-medium text-foreground",
              conversation.unread_count > 0 && "font-semibold",
            )}
          >
            {displayName}
          </span>
          <span className="shrink-0 whitespace-nowrap text-caption-1-regular text-muted-foreground">{timeAgo}</span>
        </div>
        <div className="mt-0.5 flex items-center justify-between gap-2">
          <p
            className={cn(
              "truncate text-body-2-regular",
              conversation.unread_count > 0
                ? "text-foreground"
                : "text-muted-foreground",
            )}
          >
            {conversation.last_message_text || t("noMessagesYet")}
          </p>
          <div className="flex shrink-0 items-center gap-1.5">
            {conversation.unread_count > 0 && (
              <span className="flex size-5 min-w-5 items-center justify-center rounded-full bg-primary px-1 text-[11px] font-medium tabular-nums text-primary-foreground">
                {conversation.unread_count > 99 ? "99+" : conversation.unread_count}
              </span>
            )}
          </div>
        </div>
        {(aiHandling || handedOff || waitLabel || numberName) && (
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            {numberName && (
              <span className="inline-flex max-w-full items-center rounded-full bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                <span className="truncate">{numberName}</span>
              </span>
            )}
            {handedOff && (
              <span className="inline-flex items-center gap-1 rounded-full bg-status-warning/15 px-1.5 py-0.5 text-[11px] font-medium text-status-warning">
                <Hand className="size-3" aria-hidden />
                {t("handedOff")}
              </span>
            )}
            {aiHandling && (
              <span className="inline-flex max-w-full items-center gap-1 rounded-full bg-primary/10 px-1.5 py-0.5 text-[11px] font-medium text-primary">
                <Sparkles className="size-3 shrink-0" aria-hidden />
                <span className="truncate">
                  {aiAgentName ? t("aiNamed", { name: aiAgentName }) : t("aiReplying")}
                </span>
              </span>
            )}
            {waitLabel && !handedOff && (
              <span className="text-[11px] font-medium text-status-warning">
                {waitLabel}
              </span>
            )}
          </div>
        )}
      </div>
    </button>
  );
}
