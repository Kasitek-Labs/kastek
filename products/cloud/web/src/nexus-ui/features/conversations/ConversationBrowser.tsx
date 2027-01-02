import type { ReactNode, RefObject } from "react";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@kasitek-labs/ui/select";
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from "@kasitek-labs/ui/dropdown-menu";
import { Button } from "@kasitek-labs/ui/button";
import { Icon } from "@kasitek-labs/ui/icons";
import { DescriptionList, DescriptionListItem } from "@kasitek-labs/ui/description-list";
import { MarkdownContent } from "../MarkdownContent";
import { Input } from "@kasitek-labs/ui/input";
import {
  channelKindLabel,
  deliveryStatusLabel,
  formatConversationDateTime,
  formatConversationTime,
  formatUsd,
  type ConversationAnalytics,
  type ConversationAttachment,
  type ConversationCapabilities,
  type ConversationDetail,
  type ConversationFilterState,
  type ConversationMessage,
  type ConversationSummary,
} from "../conversationsApi";
import {
  ConversationChannelIcon,
} from "./ConversationsOverview";

export interface ConversationListUiState {
  items: ConversationSummary[];
  nextCursor: string | null;
  loading: boolean;
  loadingMore: boolean;
  error: string | null;
  updatedAt: number | null;
}

function ConversationListItem({
  conversation,
  active,
  onSelect,
}: {
  conversation: ConversationSummary;
  active: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      className={`conv-list-item${active ? " active" : ""}`}
      aria-current={active ? "true" : undefined}
      onClick={onSelect}
    >
      <span className="conv-list-item-top">
        <span className="conv-channel-icon">
          <ConversationChannelIcon kind={conversation.channelKind} size={14} />
        </span>
        <span className="conv-list-participant">{conversation.participantLabel}</span>
        <span className="conv-list-time" title={formatConversationDateTime(conversation.lastActivityAt)}>{conversation.lastActivityAt ? new Date(conversation.lastActivityAt).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : ""}</span>
      </span>
      <span className="conv-list-preview">
        {conversation.lastMessagePreview ?? "No customer-visible messages yet."}
      </span>
      {(conversation.hasFailedDelivery || conversation.unanswered || conversation.flagged) && (
        <span className="conv-list-alert">{conversation.hasFailedDelivery ? "Delivery failed" : conversation.unanswered ? "Unanswered" : "Flagged"}</span>
      )}
    </button>
  );
}

function AttachmentRow({ attachment }: { attachment: ConversationAttachment }) {
  const label = attachment.fileName ?? `${attachment.kind} attachment`;
  return (
    <span className="conv-attachment">
      <Icon name="Paperclip" size={12} aria-hidden="true" />
      {attachment.url ? (
        <a href={attachment.url} target="_blank" rel="noopener noreferrer">
          {label}
        </a>
      ) : (
        <span>
          {label}
          {attachment.supported ? " (preview unavailable)" : " (unsupported attachment)"}
        </span>
      )}
      {attachment.mimeType ? <span className="conv-attachment-meta">{attachment.mimeType}</span> : null}
    </span>
  );
}

function DeliveryLine({
  message,
  canInspectRuns,
  onInspectRun,
}: {
  message: ConversationMessage;
  canInspectRuns: boolean;
  onInspectRun: (runId: string) => void;
}) {
  if (message.role !== "assistant") return null;
  const delivery = message.delivery;
  const status = delivery?.status ?? "unknown";
  const label = deliveryStatusLabel(status);
  const tone =
    status === "failed"
      ? "danger"
      : status === "partial"
        ? "warning"
        : status === "delivered" || status === "read" || status === "sent"
          ? "success"
          : "neutral";
  return (
    <details className="conv-msg-foot"><summary>{status === "failed" ? "Delivery failed" : status === "partial" ? "Partial delivery" : "Message details"}</summary>
      <span className="conv-delivery" data-tone={tone}>
        <span className="conv-delivery-dot" aria-hidden="true" />
        {label}
      </span>
      {message.agentVersion !== null ? (
        <span className="conv-msg-meta">v{message.agentVersion}</span>
      ) : null}
      {delivery?.status === "failed" && delivery.errorCode ? (
        <span className="conv-msg-meta">{delivery.errorCode}</span>
      ) : null}
      {canInspectRuns && message.runId ? (
        <button
          type="button"
          className="conv-link-btn"
          onClick={() => onInspectRun(message.runId!)}
        >
          Inspect run <Icon name="ArrowUpRight" size={11} aria-hidden="true" />
        </button>
      ) : null}
    </details>
  );
}

function MessageBubble({
  message,
  canInspectRuns,
  onInspectRun,
}: {
  message: ConversationMessage;
  canInspectRuns: boolean;
  onInspectRun: (runId: string) => void;
}) {
  const customer = message.role === "user";
  return (
    <div className={`conv-msg${customer ? " is-customer" : " is-assistant"}`}>
      <div className="conv-msg-head">
        <span className="conv-msg-author">{customer ? "Customer" : "Agent"}</span>
        <span className="conv-msg-time" title={formatConversationDateTime(message.createdAt)}>
          {formatConversationTime(message.createdAt)}
        </span>
      </div>
      {message.content ? (
        <div className={`conv-msg-body${customer ? "" : " conv-msg-markdown"}`}>
          {customer ? message.content : <MarkdownContent content={message.content} />}
        </div>
      ) : null}
      {message.attachments.length > 0 ? (
        <div className="conv-msg-attachments">
          {message.attachments.map((attachment, index) => (
            <AttachmentRow key={`${message.id}-att-${index}`} attachment={attachment} />
          ))}
        </div>
      ) : null}
      <DeliveryLine
        message={message}
        canInspectRuns={canInspectRuns}
        onInspectRun={onInspectRun}
      />
    </div>
  );
}

function DetailsPanel({
  detail,
  onInspectRun,
  onClose,
}: {
  detail: ConversationDetail;
  onInspectRun: (runId: string) => void;
  onClose: () => void;
}) {
  const rows: Array<[string, ReactNode]> = [
    ["Agent", detail.agentName],
    [
      "Channel",
      <span key="channel" className="conv-inline">
        <ConversationChannelIcon kind={detail.channelKind} size={13} />
        {channelKindLabel(detail.channelKind)}
      </span>,
    ],
    ["Connection", detail.channelName],
    ["Participant", detail.participantLabel],
    ["Automation", detail.status === "paused_handoff" ? "Paused for handoff" : "Active"],
    ["Messages", String(detail.messageCount)],
    ["First customer message", formatConversationDateTime(detail.firstCustomerMessageAt)],
    ["Last activity", formatConversationDateTime(detail.lastActivityAt)],
    ["Review state", detail.needsReview ? "Needs review" : detail.reviewed ? "Reviewed" : "Not reviewed"],
    ...(detail.flagged ? [["Flagged", "Yes"] as [string, ReactNode]] : []),
    ...(detail.archived ? [["Archived", "Yes"] as [string, ReactNode]] : []),
    [
      "Failed deliveries",
      detail.hasFailedDelivery ? `${detail.failedDeliveryCount} in interval` : "None",
    ],
  ];
  return (
    <div className="conv-details">
      <div className="conv-details-head">
        <h3 className="card-title">Details</h3>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="conv-icon-btn"
          aria-label="Close details"
          onClick={onClose}
        >
          <Icon name="X" size={14} />
        </Button>
      </div>
      <DescriptionList className="conv-detail-list">
        {rows.map(([label, value]) => (
          <DescriptionListItem key={label} term={label} className="conv-detail-row">
            {value}
          </DescriptionListItem>
        ))}
      </DescriptionList>
      <div className="conv-cost-box">
        <div className="conv-detail-label">Recorded cost</div>
        <div className="conv-cost-value">{formatUsd(detail.cost.recordedUsd)}</div>
        <div className="conv-detail-hint">
          {detail.cost.periodLabel}
          {detail.cost.runCount > 0
            ? ` · ${detail.cost.runsWithCost} of ${detail.cost.runCount} run${detail.cost.runCount === 1 ? "" : "s"} have cost records`
            : " · no runs recorded"}
          {detail.cost.complete ? "" : " · incomplete coverage"}
        </div>
      </div>
      {detail.cost.recordedUsd === null && detail.cost.runCount > 0 ? (
        <div className="conv-detail-hint" style={{ marginTop: 6 }}>
          Unknown provider cost is not treated as zero.
        </div>
      ) : null}
      {detail.latestRunId ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          style={{ marginTop: 12 }}
          onClick={() => onInspectRun(detail.latestRunId!)}
        >
          <Icon name="Activity" size={13} /> Inspect latest run
        </Button>
      ) : null}
    </div>
  );
}

export function ConversationBrowser({
  list,
  metrics,
  filters,
  searchValue,
  selectedId,
  detail,
  detailLoading,
  detailError,
  messages,
  messagesLoading,
  messagesError,
  hasOlder,
  loadingOlder,
  newMessages,
  capabilities,
  detailsOpen,
  busyAction,
  scrollRef,
  onSearchChange,
  onSelectConversation,
  onBackToList,
  onLoadMore,
  onLoadOlder,
  onMessagesScroll,
  onScrollToNew,
  onFilterPatch,
  onClearFilters,
  onDetailsOpenChange,
  onFlag,
  onMarkReviewed,
  onArchive,
  onRestore,
  onInspectRun,
  onRetryDetail,
  onRetryList,
}: {
  list: ConversationListUiState;
  metrics: ConversationAnalytics["metrics"] | undefined;
  filters: ConversationFilterState;
  searchValue: string;
  selectedId: string | null;
  detail: ConversationDetail | null;
  detailLoading: boolean;
  detailError: string | null;
  messages: ConversationMessage[];
  messagesLoading: boolean;
  messagesError: string | null;
  hasOlder: boolean;
  loadingOlder: boolean;
  newMessages: boolean;
  capabilities: ConversationCapabilities | null;
  detailsOpen: boolean;
  busyAction: string | null;
  scrollRef: RefObject<HTMLDivElement | null>;
  onSearchChange: (value: string) => void;
  onSelectConversation: (id: string) => void;
  onBackToList: () => void;
  onLoadMore: () => void;
  onLoadOlder: () => void;
  onMessagesScroll: () => void;
  onScrollToNew: () => void;
  onFilterPatch: (patch: Partial<ConversationFilterState>) => void;
  onClearFilters: () => void;
  onDetailsOpenChange: (open: boolean) => void;
  onFlag: (flagged: boolean) => void;
  onMarkReviewed: () => void;
  onArchive: () => void;
  onRestore: () => void;
  onInspectRun: (runId: string) => void;
  onRetryDetail: () => void;
  onRetryList: () => void;
}) {
  const allActive =
    !filters.unanswered &&
    !filters.awaitingResponse &&
    !filters.deliveryFailed &&
    !filters.flagged &&
    !filters.review &&
    filters.archived === "active";
  const hasActiveFilters = Boolean(
    !allActive || filters.channelKind || filters.channelId || filters.status || filters.search.trim()
  );
  const activeCapabilities = detail?.capabilities ?? capabilities;
  const canManage = activeCapabilities?.canManage ?? false;
  const canInspectRuns = activeCapabilities?.canInspectRuns ?? false;

  return (
    <div
      className="conv-browser"
      data-selected={selectedId ? "true" : "false"}
      data-details={detailsOpen ? "open" : "closed"}
    >
      <section className="conv-list-pane" aria-label="Conversations">
        <div className="conv-list-head">
          <div className="conv-search">
            <Icon name="Search" size={14} aria-hidden="true" />
            <Input
              type="search"
              aria-label="Search conversations"
              placeholder="Search conversations"
              value={searchValue}
              onChange={(event) => onSearchChange(event.target.value)}
            />
          </div>
          <Select value={filters.archived === "archived" ? "archived" : filters.flagged ? "flagged" : filters.deliveryFailed ? "failed" : filters.unanswered ? "unanswered" : filters.awaitingResponse ? "awaiting" : filters.review || "all"}
            onValueChange={(value) => onFilterPatch({
              review: value === "needs_review" ? "needs_review" : "",
              flagged: value === "flagged", deliveryFailed: value === "failed",
              unanswered: value === "unanswered", awaitingResponse: value === "awaiting",
              archived: value === "archived" ? "archived" : "active",
            })}>
            <SelectTrigger aria-label="Conversation status"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All conversations</SelectItem>
              <SelectItem value="needs_review">Needs review{metrics?.needsReview ? ` (${metrics.needsReview})` : ""}</SelectItem>
              <SelectItem value="awaiting">Awaiting response</SelectItem>
              <SelectItem value="unanswered">Unanswered</SelectItem>
              <SelectItem value="failed">Delivery failed</SelectItem>
              <SelectItem value="flagged">Flagged</SelectItem>
              <SelectItem value="archived">Archived</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="conv-list-scroll">
          {list.loading && list.items.length === 0 ? (
            <div className="conv-pane-state" role="status">
              Loading conversations…
            </div>
          ) : list.error && list.items.length === 0 ? (
            <div className="conv-pane-state" role="alert">
              <div>{list.error}</div>
              <Button type="button" variant="outline" size="sm" onClick={onRetryList}>
                Retry
              </Button>
            </div>
          ) : list.items.length === 0 ? (
            <div className="conv-pane-state">
              <Icon name="MessagesSquare" size={20} />
              <strong>No conversations found</strong>
              <span>
                {hasActiveFilters
                  ? "No customer conversations match these filters in the selected interval."
                  : "Customer conversations from connected channels will appear here."}
              </span>
              {hasActiveFilters ? (
                <Button type="button" variant="outline" size="sm" onClick={onClearFilters}>
                  Clear filters
                </Button>
              ) : null}
            </div>
          ) : (
            <>
              {list.error ? (
                <div className="conv-list-inline-error" role="alert">
                  Refresh failed: {list.error}
                </div>
              ) : null}
              {list.items.map((conversation) => (
                <ConversationListItem
                  key={conversation.id}
                  conversation={conversation}
                  active={conversation.id === selectedId}
                  onSelect={() => onSelectConversation(conversation.id)}
                />
              ))}
              {list.nextCursor ? (
                <div className="conv-load-more">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={list.loadingMore}
                    onClick={onLoadMore}
                  >
                    {list.loadingMore ? "Loading…" : "Load more"}
                  </Button>
                </div>
              ) : null}
            </>
          )}
        </div>
      </section>

      <section className="conv-thread-pane" aria-label="Conversation transcript">
        {!selectedId ? (
          <div className="conv-pane-state conv-thread-empty">
            <Icon name="MessagesSquare" size={22} />
            <strong>Select a conversation</strong>
          </div>
        ) : (
          <>
            <div className="conv-thread-head">
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="conv-icon-btn conv-mobile-back"
                aria-label="Back to conversations"
                onClick={onBackToList}
              >
                <Icon name="ArrowLeft" size={15} />
              </Button>
              <div className="conv-thread-title">
                <div className="conv-thread-name">
                  {detail ? (
                    <>
                      <span className="conv-channel-icon">
                        <ConversationChannelIcon kind={detail.channelKind} size={15} />
                      </span>
                      {detail.participantLabel}
                    </>
                  ) : (
                    "Conversation"
                  )}
                </div>
                {detail ? (
                  <div className="conv-thread-sub">
                    {detail.agentName} · {detail.channelName}
                  </div>
                ) : null}
              </div>
              <div className="conv-thread-actions">
                {detail && canManage ? (
                  <>
                    <Button type="button" variant="ghost" size="sm"
                      disabled={busyAction !== null || (detail.reviewed && !detail.needsReview)}
                      onClick={onMarkReviewed}>{detail.reviewed && !detail.needsReview ? "Reviewed" : "Mark reviewed"}</Button>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon-sm" aria-label="Conversation actions"><Icon name="Ellipsis" size={16} /></Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem disabled={busyAction !== null} onSelect={() => onFlag(!detail.flagged)}>{detail.flagged ? "Remove flag" : "Flag"}</DropdownMenuItem>
                        <DropdownMenuItem disabled={busyAction !== null} onSelect={detail.archived ? onRestore : onArchive}>{detail.archived ? "Restore" : "Archive"}</DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </>
                ) : null}
                {detail ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    className="conv-icon-btn"
                    aria-label={detailsOpen ? "Hide details" : "Show details"}
                    title={detailsOpen ? "Hide details" : "Show details"}
                    onClick={() => onDetailsOpenChange(!detailsOpen)}
                  >
                    <Icon name="Info" size={16} />
                  </Button>
                ) : null}
              </div>
            </div>
            {detail && !canManage ? (
              <div className="conv-readonly-note">
                Read-only access. Ask a workspace administrator for permission to manage conversations.
              </div>
            ) : null}
            {detailLoading && !detail ? (
              <div className="conv-pane-state" role="status">
                Loading conversation…
              </div>
            ) : detailError && !detail ? (
              <div className="conv-pane-state" role="alert">
                <div>{detailError}</div>
                <div className="row" style={{ gap: 8 }}>
                  <Button type="button" variant="outline" size="sm" onClick={onRetryDetail}>
                    Retry
                  </Button>
                  <Button type="button" variant="ghost" size="sm" onClick={onBackToList}>
                    Back to list
                  </Button>
                </div>
              </div>
            ) : (
              <div className="conv-thread-body-wrap">
                {messagesError ? (
                  <div className="conv-list-inline-error" role="alert">
                    Could not refresh messages: {messagesError}
                  </div>
                ) : null}
                <div
                  className="conv-thread-scroll"
                  ref={scrollRef}
                  onScroll={onMessagesScroll}
                >
                  {hasOlder ? (
                    <div className="conv-load-older">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={loadingOlder}
                        onClick={onLoadOlder}
                      >
                        {loadingOlder ? "Loading…" : "Load older messages"}
                      </Button>
                    </div>
                  ) : null}
                  {messagesLoading && messages.length === 0 ? (
                    <div className="conv-pane-state" role="status">
                      Loading transcript…
                    </div>
                  ) : messages.length === 0 ? (
                    <div className="conv-pane-state">
                      <span>No customer-visible messages in this conversation.</span>
                    </div>
                  ) : (
                    messages.map((message) => (
                      <MessageBubble
                        key={`${message.id}-${message.sequence}`}
                        message={message}
                        canInspectRuns={canInspectRuns}
                        onInspectRun={onInspectRun}
                      />
                    ))
                  )}
                </div>
                {newMessages ? (
                  <button type="button" className="conv-new-messages" onClick={onScrollToNew}>
                    New messages <Icon name="ArrowDown" size={12} aria-hidden="true" />
                  </button>
                ) : null}
              </div>
            )}
          </>
        )}
      </section>

      <aside className="conv-detail-pane" aria-label="Conversation details">
        {detail ? (
          <DetailsPanel
            detail={detail}
            onInspectRun={onInspectRun}
            onClose={() => onDetailsOpenChange(false)}
          />
        ) : (
          <div className="conv-details">
            <div className="conv-details-head">
              <h3 className="card-title">Details</h3>
            </div>
            <div className="conv-detail-hint">Select a conversation to see source, cost and review context.</div>
          </div>
        )}
      </aside>
    </div>
  );
}
