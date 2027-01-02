import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Button } from "@kasitek-labs/ui/button";
import { Icon } from "@kasitek-labs/ui/icons";
import {
  PageHeader,
  PageHeaderContent,
  PageHeaderTitle,
} from "@kasitek-labs/ui/page-header";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@kasitek-labs/ui/select";
import { Notice } from "@kasitek-labs/ui/feedback";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@kasitek-labs/ui/tabs";
import { useAgentsUi } from "../../context";
import { useTransportEpoch } from "../../providerConnections";
import { ConversationBrowser, type ConversationListUiState } from "./ConversationBrowser";
import { ConversationsOverview } from "./ConversationsOverview";
import {
  EMPTY_CONVERSATION_FILTERS,
  archiveConversation,
  channelKindLabel,
  conversationErrorMessage,
  conversationFilterQuery,
  fetchConversation,
  fetchConversationAnalytics,
  fetchConversationMessages,
  fetchConversations,
  conversationQueueScope,
  parseConversationFilters,
  patchConversationReview,
  restoreConversation,
  type ConversationAnalytics,
  type ConversationCapabilities,
  type ConversationDetail,
  type ConversationFilterState,
  type ConversationMessage,
  type ConversationRangePreset,
} from "../conversationsApi";

type ConversationView = "overview" | "all";

const EMPTY_LIST: ConversationListUiState = {
  items: [],
  nextCursor: null,
  loading: false,
  loadingMore: false,
  error: null,
  updatedAt: null,
};

const POLL_INTERVAL_MS = 15_000;

export function ConversationsScreen({
  agentScope,
}: {
  agentScope?: { id: string; name: string };
}) {
  const {
    route,
    navigate,
    runtimeMode,
    allAgents,
    session,
    pushToast,
  } = useAgentsUi();
  const epoch = useTransportEpoch();

  const basePath = agentScope
    ? `/agents/${encodeURIComponent(agentScope.id)}/conversations`
    : "/conversations";
  const queryString = route.includes("?") ? route.slice(route.indexOf("?") + 1) : "";
  const routeSearch = useMemo(() => new URLSearchParams(queryString), [queryString]);
  const view: ConversationView = routeSearch.get("tab") === "overview" ? "overview" : "all";
  const selectedId = routeSearch.get("thread");
  const filterKey = useMemo(() => {
    const params = new URLSearchParams(queryString);
    params.delete("thread");
    params.delete("tab");
    return params.toString();
  }, [queryString]);
  const filters = useMemo(
    () =>
      parseConversationFilters(new URLSearchParams(filterKey), {
        ...(agentScope ? { fixedAgentId: agentScope.id } : {}),
      }),
    [filterKey, agentScope],
  );

  const [analytics, setAnalytics] = useState<ConversationAnalytics | null>(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);
  const [analyticsError, setAnalyticsError] = useState<string | null>(null);
  const [list, setList] = useState<ConversationListUiState>(EMPTY_LIST);
  const [detail, setDetail] = useState<ConversationDetail | null>(null);
  const [detailCapabilities, setDetailCapabilities] = useState<ConversationCapabilities | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [messages, setMessages] = useState<ConversationMessage[]>([]);
  const [hasOlder, setHasOlder] = useState(false);
  const [olderCursor, setOlderCursor] = useState<string | null>(null);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [messagesError, setMessagesError] = useState<string | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [newMessages, setNewMessages] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [searchInput, setSearchInput] = useState(filters.search);
  const [refreshTick, setRefreshTick] = useState(0);

  const scrollRef = useRef<HTMLDivElement>(null);
  const atBottomRef = useRef(true);
  const pendingScrollBottomRef = useRef(false);
  const olderScrollSnapshotRef = useRef<{ height: number; top: number } | null>(null);
  const listRef = useRef(list);
  listRef.current = list;
  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  const detailRef = useRef(detail);
  detailRef.current = detail;
  const filtersRef = useRef(filters);
  filtersRef.current = filters;
  const selectedIdRef = useRef(selectedId);
  selectedIdRef.current = selectedId;
  const viewRef = useRef(view);
  viewRef.current = view;
  const scopeKey = `${epoch}:${runtimeMode}:${session?.tenantId ?? "anon"}:${session?.principalId ?? "anon"}`;
  const scopeKeyRef = useRef(scopeKey);
  scopeKeyRef.current = scopeKey;
  const previousScopeRef = useRef(scopeKey);

  useEffect(() => {
    setSearchInput(filters.search);
  }, [filters.search]);

  const navigateWith = useCallback(
    (
      nextFilters: ConversationFilterState,
      options: { view?: ConversationView; conversationId?: string | null } = {},
    ) => {
      const query = conversationFilterQuery(nextFilters, {
        ...(agentScope ? { fixedAgentId: agentScope.id } : {}),
        tab: options.view ?? viewRef.current,
        ...(options.conversationId !== undefined && options.conversationId !== null
          ? { conversationId: options.conversationId }
          : {}),
      });
      navigate(`${basePath}${query}`);
    },
    [agentScope, basePath, navigate],
  );

  const applyFilters = useCallback(
    (patch: Partial<ConversationFilterState>, options: { view?: ConversationView } = {}) => {
      const next = { ...filtersRef.current, ...patch };
      navigateWith(next, {
        ...(options.view ? { view: options.view } : {}),
        conversationId: selectedIdRef.current,
      });
    },
    [navigateWith],
  );

  useEffect(() => {
    const trimmed = searchInput.trim();
    if (trimmed === filtersRef.current.search.trim()) return;
    const timer = window.setTimeout(() => {
      applyFilters({ search: trimmed });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [applyFilters, searchInput]);

  // Drop scoped data when the transport, server or workspace identity changes.
  useEffect(() => {
    if (previousScopeRef.current === scopeKey) return;
    previousScopeRef.current = scopeKey;
    setAnalytics(null);
    setAnalyticsError(null);
    setAnalyticsLoading(false);
    setList(EMPTY_LIST);
    setDetail(null);
    setDetailCapabilities(null);
    setDetailError(null);
    setDetailLoading(false);
    setMessages([]);
    setHasOlder(false);
    setOlderCursor(null);
    setMessagesError(null);
    setMessagesLoading(false);
    setLoadingOlder(false);
    setNewMessages(false);
    if (selectedIdRef.current) {
      navigateWith(filtersRef.current, { conversationId: null });
    }
  }, [navigateWith, scopeKey]);

  const live = runtimeMode === "live";

  // Share the same scope for analytics and quick-filter counts.
  useEffect(() => {
    if (!live) return;
    const controller = new AbortController();
    setAnalytics(null);
    setAnalyticsError(null);
    setAnalyticsLoading(true);
    void fetchConversationAnalytics(conversationQueueScope(filters), {
      ...(agentScope ? { fixedAgentId: agentScope.id } : {}),
      signal: controller.signal,
    })
      .then((data) => {
        if (controller.signal.aborted) return;
        setAnalytics(data);
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        if (error instanceof DOMException && error.name === "AbortError") return;
        setAnalyticsError(conversationErrorMessage(error));
      })
      .finally(() => {
        if (!controller.signal.aborted) setAnalyticsLoading(false);
      });
    return () => controller.abort();
  }, [agentScope, filters, live, refreshTick, scopeKey, view]);

  // Conversation list load.
  useEffect(() => {
    if (!live || view !== "all") return;
    const controller = new AbortController();
    setList({ ...EMPTY_LIST, loading: true });
    void fetchConversations(filters, {
      ...(agentScope ? { fixedAgentId: agentScope.id } : {}),
      limit: 25,
      signal: controller.signal,
    })
      .then((result) => {
        if (controller.signal.aborted) return;
        setList({
          items: result.conversations,
          nextCursor: result.nextCursor,
          loading: false,
          loadingMore: false,
          error: null,
          updatedAt: Date.now(),
        });
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        if (error instanceof DOMException && error.name === "AbortError") return;
        setList({
          items: [],
          nextCursor: null,
          loading: false,
          loadingMore: false,
          error: conversationErrorMessage(error),
          updatedAt: null,
        });
      });
    return () => controller.abort();
  }, [agentScope, filters, live, refreshTick, scopeKey, view]);

  // Selected conversation detail and transcript load.
  useEffect(() => {
    if (!live || !selectedId) {
      setDetail(null);
      setDetailCapabilities(null);
      setDetailError(null);
      setDetailLoading(false);
      setMessages([]);
      setHasOlder(false);
      setOlderCursor(null);
      setMessagesError(null);
      setMessagesLoading(false);
      setLoadingOlder(false);
      setNewMessages(false);
      return;
    }
    const controller = new AbortController();
    setDetail(null);
    setDetailCapabilities(null);
    setDetailError(null);
    setDetailLoading(true);
    setMessages([]);
    setMessagesError(null);
    setMessagesLoading(true);
    setHasOlder(false);
    setOlderCursor(null);
    setLoadingOlder(false);
    setNewMessages(false);
    pendingScrollBottomRef.current = true;
    atBottomRef.current = true;
    olderScrollSnapshotRef.current = null;
    void Promise.all([
      fetchConversation(selectedId, controller.signal),
      fetchConversationMessages(selectedId, { limit: 50, signal: controller.signal }),
    ])
      .then(([detailResult, messageResult]) => {
        if (controller.signal.aborted) return;
        setDetail(detailResult.conversation);
        setDetailCapabilities(detailResult.capabilities);
        setMessages(messageResult.messages);
        setHasOlder(messageResult.hasMore);
        setOlderCursor(messageResult.nextCursor);
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        if (error instanceof DOMException && error.name === "AbortError") return;
        const message = conversationErrorMessage(error);
        setDetailError(message);
        setMessagesError(message);
      })
      .finally(() => {
        if (controller.signal.aborted) return;
        setDetailLoading(false);
        setMessagesLoading(false);
      });
    return () => controller.abort();
  }, [live, refreshTick, scopeKey, selectedId]);

  // Preserve reading position when older messages are prepended; scroll to bottom on initial load.
  useLayoutEffect(() => {
    const container = scrollRef.current;
    if (!container) return;
    const snapshot = olderScrollSnapshotRef.current;
    if (snapshot) {
      olderScrollSnapshotRef.current = null;
      container.scrollTop = container.scrollHeight - snapshot.height + snapshot.top;
      return;
    }
    if (pendingScrollBottomRef.current) {
      pendingScrollBottomRef.current = false;
      container.scrollTop = container.scrollHeight;
      atBottomRef.current = true;
    }
  }, [messages]);

  const refreshListSilently = useCallback(async () => {
    const requestScope = scopeKeyRef.current;
    const requestFilters = filtersRef.current;
    if (runtimeMode !== "live") return;
    try {
      const result = await fetchConversations(requestFilters, {
        ...(agentScope ? { fixedAgentId: agentScope.id } : {}),
        limit: 25,
      });
      if (scopeKeyRef.current !== requestScope || filtersRef.current !== requestFilters) return;
      setList((previous) => {
        const pageIds = new Set(result.conversations.map((item) => item.id));
        const carried = previous.items.filter((item) => !pageIds.has(item.id));
        const merged = [...result.conversations, ...carried].sort((a, b) => {
          const byTime = new Date(b.lastActivityAt).getTime() - new Date(a.lastActivityAt).getTime();
          return byTime !== 0 ? byTime : b.id.localeCompare(a.id);
        });
        const nextCursor =
          previous.items.length > result.conversations.length
            ? previous.nextCursor
            : result.nextCursor;
        return {
          ...previous,
          items: merged,
          nextCursor,
          loading: false,
          loadingMore: false,
          error: null,
          updatedAt: Date.now(),
        };
      });
    } catch (error) {
      if (scopeKeyRef.current !== requestScope || filtersRef.current !== requestFilters) return;
      setList((previous) => ({ ...previous, error: conversationErrorMessage(error) }));
    }
  }, [agentScope, runtimeMode]);

  const refreshSelectedSilently = useCallback(async () => {
    const id = selectedIdRef.current;
    if (!id || runtimeMode !== "live") return;
    const requestScope = scopeKeyRef.current;
    try {
      const [detailResult, messageResult] = await Promise.all([
        fetchConversation(id),
        fetchConversationMessages(id, { limit: 50 }),
      ]);
      if (scopeKeyRef.current !== requestScope || selectedIdRef.current !== id) return;
      setDetail(detailResult.conversation);
      setDetailCapabilities(detailResult.capabilities);
      setDetailError(null);
      const current = messagesRef.current;
      const currentIds = new Set(current.map((message) => message.id));
      const latest = messageResult.messages;
      const hasNew = latest.some((message) => !currentIds.has(message.id));
      if (latest.length > 0) {
        const oldestLatest = latest[0]!.sequence;
        const older = current.filter((message) => message.sequence < oldestLatest);
        const merged = [...older, ...latest];
        const mergedIds = new Set<string>();
        const deduped = merged.filter((message) => {
          if (mergedIds.has(message.id)) return false;
          mergedIds.add(message.id);
          return true;
        });
        setMessages(deduped);
        if (older.length > 0) {
          setHasOlder(true);
        } else {
          setHasOlder(messageResult.hasMore);
          setOlderCursor(messageResult.nextCursor);
        }
      }
      if (hasNew) {
        if (atBottomRef.current) {
          pendingScrollBottomRef.current = true;
          setMessages((currentMessages) => [...currentMessages]);
        } else {
          setNewMessages(true);
        }
      }
    } catch (error) {
      if (scopeKeyRef.current !== requestScope || selectedIdRef.current !== id) return;
      if (error instanceof DOMException && error.name === "AbortError") return;
      setMessagesError(conversationErrorMessage(error));
    }
  }, [runtimeMode]);

  const refreshAnalyticsSilently = useCallback(async () => {
    const requestScope = scopeKeyRef.current;
    const requestFilters = filtersRef.current;
    if (runtimeMode !== "live") return;
    try {
      const data = await fetchConversationAnalytics(conversationQueueScope(requestFilters), {
        ...(agentScope ? { fixedAgentId: agentScope.id } : {}),
      });
      if (scopeKeyRef.current !== requestScope || filtersRef.current !== requestFilters) return;
      setAnalytics(data);
      setAnalyticsError(null);
    } catch (error) {
      if (scopeKeyRef.current !== requestScope || filtersRef.current !== requestFilters) return;
      if (error instanceof DOMException && error.name === "AbortError") return;
      setAnalyticsError(conversationErrorMessage(error));
    }
  }, [agentScope, runtimeMode]);

  const refreshRef = useRef<() => void>(() => {});
  refreshRef.current = () => {
    if (runtimeMode !== "live") return;
    void refreshAnalyticsSilently();
    if (viewRef.current === "all") {
      void refreshListSilently();
      if (selectedIdRef.current) void refreshSelectedSilently();
    }
  };

  useEffect(() => {
    if (runtimeMode !== "live") return;
    const timer = window.setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
      refreshRef.current();
    }, POLL_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [runtimeMode]);

  const manualRefresh = () => {
    setRefreshTick((value) => value + 1);
  };

  const loadMore = async () => {
    const cursor = listRef.current.nextCursor;
    if (!cursor || listRef.current.loadingMore) return;
    const requestScope = scopeKeyRef.current;
    const requestFilters = filtersRef.current;
    setList((previous) => ({ ...previous, loadingMore: true, error: null }));
    try {
      const result = await fetchConversations(requestFilters, {
        ...(agentScope ? { fixedAgentId: agentScope.id } : {}),
        limit: 25,
        cursor,
      });
      if (scopeKeyRef.current !== requestScope || filtersRef.current !== requestFilters) return;
      setList((previous) => {
        const seen = new Set(previous.items.map((item) => item.id));
        const added = result.conversations.filter((item) => !seen.has(item.id));
        return {
          ...previous,
          items: [...previous.items, ...added],
          nextCursor: result.nextCursor,
          loadingMore: false,
          error: null,
          updatedAt: Date.now(),
        };
      });
    } catch (error) {
      if (scopeKeyRef.current !== requestScope || filtersRef.current !== requestFilters) return;
      setList((previous) => ({
        ...previous,
        loadingMore: false,
        error: conversationErrorMessage(error),
      }));
    }
  };

  const loadOlder = async () => {
    const id = selectedIdRef.current;
    const oldest = messagesRef.current[0]?.sequence;
    if (!id || oldest === undefined || loadingOlder) return;
    const container = scrollRef.current;
    if (container) {
      olderScrollSnapshotRef.current = {
        height: container.scrollHeight,
        top: container.scrollTop,
      };
    }
    setLoadingOlder(true);
    const requestScope = scopeKeyRef.current;
    try {
      const result = await fetchConversationMessages(id, {
        before: String(oldest),
        limit: 50,
      });
      if (scopeKeyRef.current !== requestScope || selectedIdRef.current !== id) return;
      if (result.messages.length === 0) {
        olderScrollSnapshotRef.current = null;
        setHasOlder(false);
        return;
      }
      setMessages((previous) => {
        const seen = new Set(previous.map((message) => message.id));
        const older = result.messages.filter((message) => !seen.has(message.id));
        return [...older, ...previous];
      });
      setHasOlder(result.hasMore);
      setOlderCursor(result.nextCursor);
      setMessagesError(null);
    } catch (error) {
      olderScrollSnapshotRef.current = null;
      setMessagesError(conversationErrorMessage(error));
    } finally {
      setLoadingOlder(false);
    }
  };

  const onMessagesScroll = () => {
    const container = scrollRef.current;
    if (!container) return;
    const atBottom = container.scrollHeight - container.scrollTop - container.clientHeight < 48;
    atBottomRef.current = atBottom;
    if (atBottom && newMessages) setNewMessages(false);
  };

  const scrollToNew = () => {
    const container = scrollRef.current;
    if (container) container.scrollTop = container.scrollHeight;
    atBottomRef.current = true;
    setNewMessages(false);
  };

  const selectConversation = (id: string) => {
    if (typeof window !== "undefined" && window.matchMedia("(max-width: 960px)").matches) {
      setDetailsOpen(false);
    }
    navigateWith(filtersRef.current, { view: "all", conversationId: id });
  };

  const openFromOverview = (id: string) => {
    if (typeof window !== "undefined" && window.matchMedia("(max-width: 960px)").matches) {
      setDetailsOpen(false);
    }
    navigateWith(filtersRef.current, { view: "all", conversationId: id });
  };

  const backToList = () => {
    setDetailsOpen(false);
    navigateWith(filtersRef.current, { view: "all", conversationId: null });
  };

  const runMutation = async (
    key: string,
    action: (id: string) => Promise<{ conversation: ConversationDetail; capabilities: ConversationCapabilities }>,
    successMessage: string,
  ) => {
    const id = selectedIdRef.current;
    if (!id || busyAction) return;
    setBusyAction(key);
    try {
      const result = await action(id);
      if (scopeKeyRef.current !== scopeKey) return;
      setDetail(result.conversation);
      setDetailCapabilities(result.capabilities);
      setList((previous) => ({
        ...previous,
        items: previous.items.map((item) =>
          item.id === id ? { ...item, ...result.conversation } : item,
        ),
      }));
      pushToast(successMessage);
      void refreshAnalyticsSilently();
      if (viewRef.current === "all") void refreshListSilently();
    } catch (error) {
      pushToast(conversationErrorMessage(error), "danger");
    } finally {
      setBusyAction(null);
    }
  };

  const hasAttentionFilters =
    filters.deliveryFailed ||
    filters.awaitingResponse ||
    filters.unanswered ||
    filters.flagged ||
    filters.review !== "" ||
    filters.archived !== "active";

  const clearFilters = () => {
    navigateWith(
      {
        ...EMPTY_CONVERSATION_FILTERS,
        agentId: agentScope ? agentScope.id : "",
        range: filters.range,
      },
      { view },
    );
  };

  const channelOptions: Array<"website" | "whatsapp" | "facebook" | "instagram" | "telegram"> = [
    "website",
    "whatsapp",
    "facebook",
    "instagram",
    "telegram",
  ];

  const tabs: Array<{ id: ConversationView; label: string }> = [
    { id: "all", label: "Conversations" },
    { id: "overview", label: "Analytics" },
  ];

  const toolbar = (
    <div className="conv-toolbar">
      {!agentScope ? (
        <Select
          value={filters.agentId || "__all__"}
          onValueChange={(value) => applyFilters({ agentId: value === "__all__" ? "" : value })}
        >
          <SelectTrigger className="select-input" aria-label="Filter conversations by agent">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="__all__">All agents</SelectItem>
            {allAgents.map((agent) => (
              <SelectItem key={agent.id} value={agent.id}>
                {agent.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : null}
      <Select
        value={filters.channelKind || "__all__"}
        onValueChange={(value) =>
          applyFilters({
            channelKind:
              value === "__all__"
                ? ""
                : (value as ConversationFilterState["channelKind"]),
            channelId: "",
          })
        }
      >
        <SelectTrigger className="select-input" aria-label="Filter conversations by channel">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="__all__">All channels</SelectItem>
          {channelOptions.map((kind) => (
            <SelectItem key={kind} value={kind}>
              {channelKindLabel(kind)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Select
        value={filters.range}
        onValueChange={(value) => applyFilters({ range: value as ConversationRangePreset })}
      >
        <SelectTrigger className="select-input" aria-label="Date range">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="24h">Last 24 hours</SelectItem>
          <SelectItem value="7d">Last 7 days</SelectItem>
          <SelectItem value="30d">Last 30 days</SelectItem>
        </SelectContent>
      </Select>
      {view === "all" ? (
        <Select
          value={filters.status || "__all__"}
          onValueChange={(value) =>
            applyFilters({
              status: value === "__all__" ? "" : (value as ConversationFilterState["status"]),
            })
          }
        >
          <SelectTrigger className="select-input" aria-label="Filter conversations by automation status">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="__all__">Any automation status</SelectItem>
            <SelectItem value="active">Active</SelectItem>
            <SelectItem value="paused_handoff">Paused for handoff</SelectItem>
          </SelectContent>
        </Select>
      ) : null}
      <div className="conv-toolbar-spacer" />
      <Button type="button" size="sm" variant="outline" onClick={manualRefresh}>
        <Icon name="RefreshCw" size={13} /> Refresh
      </Button>
    </div>
  );

  return (
    <div className="conv-page">
      {!agentScope ? (
        <PageHeader>
          <PageHeaderContent>
            <PageHeaderTitle>Conversations</PageHeaderTitle>
          </PageHeaderContent>
        </PageHeader>
      ) : null}

      {!live ? (
        <Notice tone="info">Conversations require a live Agent Server connection.</Notice>
      ) : (
        <Tabs value={view} onValueChange={(value) =>
          navigateWith(filtersRef.current, {
            view: value === "overview" ? "overview" : "all",
            conversationId: selectedIdRef.current,
          })
        }>
          <TabsList aria-label="Conversation views">
            {tabs.map((tab) => (
              <TabsTrigger key={tab.id} value={tab.id}>{tab.label}</TabsTrigger>
            ))}
          </TabsList>
          {toolbar}
          {view === "overview" && (filters.search || filters.status) && (
            <div className="conv-filter-note">
              {[filters.search, filters.status && (filters.status === "active" ? "Active" : "Paused for handoff")].filter(Boolean).join(" · ")}{" "}
              <button className="conv-link-btn" onClick={() => applyFilters({ search: "", status: "" })}>Clear</button>
            </div>
          )}
          <TabsContent value="overview">
            <ConversationsOverview
              analytics={analytics}
              loading={analyticsLoading}
              error={analyticsError}
              onRetry={manualRefresh}
              onOpenConversation={openFromOverview}
              onDrill={(patch) => navigateWith({ ...conversationQueueScope(filters), ...patch }, { view: "all" })}
            />
          </TabsContent>
          <TabsContent value="all">
            <ConversationBrowser
              metrics={analyticsError ? undefined : analytics?.metrics}
              list={list}
              filters={filters}
              searchValue={searchInput}
              selectedId={selectedId}
              detail={detail}
              detailLoading={detailLoading}
              detailError={detailError}
              messages={messages}
              messagesLoading={messagesLoading}
              messagesError={messagesError}
              hasOlder={hasOlder}
              loadingOlder={loadingOlder}
              newMessages={newMessages}
              capabilities={detailCapabilities}
              detailsOpen={detailsOpen}
              busyAction={busyAction}
              scrollRef={scrollRef}
              onSearchChange={setSearchInput}
              onSelectConversation={selectConversation}
              onBackToList={backToList}
              onLoadMore={() => void loadMore()}
              onLoadOlder={() => void loadOlder()}
              onMessagesScroll={onMessagesScroll}
              onScrollToNew={scrollToNew}
              onFilterPatch={(patch) => applyFilters(patch)}
              onClearFilters={clearFilters}
              onDetailsOpenChange={setDetailsOpen}
              onFlag={(flagged) =>
                void runMutation(
                  "flag",
                  (id) => patchConversationReview(id, { flagged }),
                  flagged ? "Conversation flagged." : "Flag removed.",
                )
              }
              onMarkReviewed={() =>
                void runMutation(
                  "review",
                  (id) => patchConversationReview(id, { reviewed: true }),
                  "Conversation marked reviewed.",
                )
              }
              onArchive={() =>
                void runMutation("archive", (id) => archiveConversation(id), "Conversation archived.")
              }
              onRestore={() =>
                void runMutation("restore", (id) => restoreConversation(id), "Conversation restored.")
              }
              onInspectRun={(runId) => navigate(`/activity/${encodeURIComponent(runId)}`)}
              onRetryDetail={manualRefresh}
              onRetryList={manualRefresh}
            />
          </TabsContent>
          {hasAttentionFilters && view === "all" ? (
            <div className="conv-filter-note">
              Attention filters are active.{" "}
              <button type="button" className="conv-link-btn" onClick={clearFilters}>
                Clear filters
              </button>
            </div>
          ) : null}
        </Tabs>
      )}
    </div>
  );
}
