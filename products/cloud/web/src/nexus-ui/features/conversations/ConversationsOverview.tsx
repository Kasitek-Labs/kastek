import { Tooltip, TooltipContent, TooltipTrigger } from "@kasitek-labs/ui/tooltip";
import { Table, TableHeader, TableBody, TableHead, TableCell, TableRow } from "@kasitek-labs/ui/table";
import { Button } from "@kasitek-labs/ui/button";
import { SocialBrandIcon } from "@kasitek-labs/ui/brand";
import { StatusPill } from "@kasitek-labs/ui/feedback";
import { Icon } from "@kasitek-labs/ui/icons";
import {
  channelKindLabel,
  type ConversationAnalytics,
  type ConversationChannelKind,
  type ConversationFilterState,
  type ConversationSummary,
} from "../conversationsApi";

export function ConversationChannelIcon({
  kind,
  size = 16,
}: {
  kind: ConversationChannelKind;
  size?: number;
}) {
  if (kind === "website") return <Icon name="Globe" size={size} aria-hidden="true" />;
  return (
    <SocialBrandIcon
      brand={kind === "facebook" ? "messenger" : kind}
      size={size}
      aria-hidden="true"
    />
  );
}

export function ConversationAttentionBadges({
  conversation,
  compact = false,
}: {
  conversation: ConversationSummary;
  compact?: boolean;
}) {
  const items: Array<{ label: string; tone: "neutral" | "danger" | "warning" | "info" | "success" }> = [];
  if (conversation.archived) items.push({ label: "Archived", tone: "neutral" });
  if (conversation.unanswered) items.push({ label: "Unanswered", tone: "danger" });
  else if (conversation.awaitingResponse) items.push({ label: "Awaiting", tone: "warning" });
  if (conversation.hasFailedDelivery) items.push({ label: "Delivery failed", tone: "danger" });
  if (conversation.flagged) items.push({ label: "Flagged", tone: "warning" });
  if (conversation.needsReview && !conversation.archived) items.push({ label: "Needs review", tone: "info" });
  if (conversation.reviewed && !conversation.needsReview) items.push({ label: "Reviewed", tone: "success" });
  if (items.length === 0) return null;
  return (
    <span className="conv-badges">
      {items.slice(0, compact ? 2 : items.length).map((item) => (
        <StatusPill key={item.label} status={item.label} tone={item.tone} label={item.label} />
      ))}
    </span>
  );
}

function Metric({ label, value, hint, onOpen }: {
  label: string;
  value: string | number;
  hint: string;
  onOpen?: () => void;
}) {
  const content = (
    <>
      <span className="conv-metric-label">{label}</span>
      <span className="conv-metric-value">{value}</span>
    </>
  );
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        {onOpen ? (
          <button type="button" className="conv-metric" onClick={onOpen}>{content}</button>
        ) : (
          <div className="conv-metric" tabIndex={0}>{content}</div>
        )}
      </TooltipTrigger>
      <TooltipContent sideOffset={6}>{hint}</TooltipContent>
    </Tooltip>
  );
}

function TrendChart({ trend }: { trend: ConversationAnalytics["trend"] }) {
  if (trend.length === 0) {
    return <div className="conv-empty-chart">No activity in this interval.</div>;
  }
  const max = Math.max(1, ...trend.map((point) => Math.max(point.newConversations, point.messages)));
  const hasMessages = trend.some((point) => point.messages > 0);
  if (!hasMessages) {
    return <div className="conv-empty-chart">No messages in this interval.</div>;
  }
  const labelEvery = Math.max(1, Math.ceil(trend.length / 8));
  return (
    <div className="conv-chart-wrap">
      <div className="conv-chart" role="img" aria-label="Conversation volume over time">
        {trend.map((point, index) => {
          const height = point.messages === 0 ? 0 : Math.max(3, Math.round((point.messages / max) * 100));
          const label =
            trend.some((entry) => entry.bucketStart.includes("T") && entry.bucketStart.endsWith(":00.000Z"))
              ? new Date(point.bucketStart).toLocaleString(undefined, {
                  month: "short",
                  day: "numeric",
                  hour: "2-digit",
                  minute: "2-digit",
                  timeZone: "UTC",
                })
              : point.bucketStart.slice(0, 10);
          return (
            <span
              key={point.bucketStart}
              className="conv-chart-col"
              title={`${label} UTC: ${point.messages} message${point.messages === 1 ? "" : "s"}, ${point.newConversations} new conversation${point.newConversations === 1 ? "" : "s"}`}
            >
              <span className="conv-chart-bar" style={{ height: `${height}%` }} />
              {index % labelEvery === 0 ? (
                <span className="conv-chart-tick">
                  {point.bucketStart.endsWith("T00:00:00.000Z")
                    ? point.bucketStart.slice(5, 10)
                    : `${point.bucketStart.slice(11, 13)}:00`}
                </span>
              ) : null}
            </span>
          );
        })}
      </div>
    </div>
  );
}

export function ConversationsOverview({
  analytics,
  loading,
  error,
  onRetry,
  onOpenConversation,
  onDrill,
}: {
  analytics: ConversationAnalytics | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onOpenConversation: (conversationId: string) => void;
  onDrill: (patch: Partial<ConversationFilterState>) => void;
}) {
  if (loading && !analytics) {
    return (
      <div className="conv-card card card-pad" role="status">
        Loading conversation analytics…
      </div>
    );
  }
  if (error && !analytics) {
    return (
      <div className="conv-card card card-pad">
        <div className="conv-error" role="alert">
          <strong>Could not load conversation analytics.</strong> {error}
        </div>
        <button type="button" className="kt-btn kt-secondary kt-sm" onClick={onRetry} style={{ marginTop: 8 }}>
          Retry
        </button>
      </div>
    );
  }
  if (!analytics) return null;
  const { metrics, coverage } = analytics;
  const totalChannelConversations = Math.max(
    1,
    analytics.channels.reduce((sum, entry) => sum + entry.conversations, 0),
  );
  const maxWeekday = Math.max(1, ...analytics.busyPeriods.byWeekday.map((entry) => entry.messages));
  const maxHour = Math.max(1, ...analytics.busyPeriods.byHour.map((entry) => entry.messages));
  const weekdayLabels = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const thresholdMinutes = Math.round(analytics.unansweredThresholdMs / 60_000);
  return (
    <div className="stack" style={{ gap: 14 }}>
      {error ? (
        <div className="conv-error" role="alert">
          <strong>Refresh failed.</strong> {error}
        </div>
      ) : null}
      <div className="conv-metrics">
        <Metric label="Conversations" value={metrics.conversations}
          hint={`${metrics.newConversations} new · ${metrics.knownChannelParticipants} known channel participants`}
          onOpen={() => onDrill({})} />
        <Metric label="Messages" value={metrics.messages.total}
          hint={`${metrics.messages.inbound} received · ${metrics.messages.outbound} sent`}
          onOpen={() => onDrill({})} />
        <Metric label="Median first response"
          value={metrics.medianFirstResponseMs === null ? "—" : formatDurationValue(metrics.medianFirstResponseMs)}
          hint={metrics.firstResponseSamples ? `Based on ${metrics.firstResponseSamples} first replies` : "No first replies recorded"} />
        <Metric label={metrics.cost.complete ? "Recorded cost" : "Recorded cost (partial)"}
          value={formatUsdValue(metrics.cost.recordedUsd)}
          hint={metrics.cost.recordedUsd === null ? "No recorded costs" :
            `${formatUsdValue(metrics.cost.averageUsd)} average across ${metrics.cost.applicableConversations} conversations`} />
      </div>

      <section className="conv-report">
        <h3 className="card-title">Message volume <span className="conv-dist-sub">UTC</span></h3>
        <TrendChart trend={analytics.trend} />
      </section>

      <div className="conv-grid-2">
        {analytics.agents.length > 1 && (
          <section className="conv-report">
            <h3 className="card-title">Agent performance</h3>
            <Table>
              <TableHeader><TableRow>
                <TableHead>Agent</TableHead>
                <TableHead>Conversations</TableHead>
                <TableHead>Messages</TableHead>
                <TableHead>Unanswered</TableHead>
              </TableRow></TableHeader>
              <TableBody>
                {analytics.agents.map((entry) => (
                  <TableRow key={entry.agentId}>
                    <TableCell>
                      <button type="button" className="conv-link-btn" onClick={() => onDrill({ agentId: entry.agentId })}>
                        {entry.agentName}
                      </button>
                    </TableCell>
                    <TableCell>{entry.conversations}</TableCell>
                    <TableCell>{entry.messages}</TableCell>
                    <TableCell>{entry.unanswered}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </section>
        )}
        {analytics.channels.length > 1 && (
          <section className="conv-report">
            <h3 className="card-title">Channels</h3>
            <div className="conv-dist-list">
              {analytics.channels.map((entry) => (
                <button
                  key={entry.channelKind}
                  type="button"
                  className="conv-dist-row"
                  onClick={() =>
                    onDrill({
                      channelKind: entry.channelKind,
                      unanswered: false,
                      awaitingResponse: false,
                      deliveryFailed: false,
                      flagged: false,
                      review: "",
                      archived: "active",
                    })
                  }
                >
                  <span className="conv-channel-icon">
                    <ConversationChannelIcon kind={entry.channelKind} size={15} />
                  </span>
                  <span className="conv-dist-name">{channelKindLabel(entry.channelKind)}</span>
                  <span className="conv-dist-track" aria-hidden="true">
                    <span
                      className="conv-dist-fill"
                      style={{ width: `${Math.max(4, Math.round((entry.conversations / totalChannelConversations) * 100))}%` }}
                    />
                  </span>
                  <span className="conv-dist-count">
                    {entry.conversations}
                    <span className="conv-dist-sub">
                      {" "}
                      · {entry.messages} msg{entry.messages === 1 ? "" : "s"}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          </section>
        )}
      </div>

      {metrics.messages.total > 0 && (
        <details className="conv-report">
          <summary>Busiest periods</summary>
          <div className="conv-busy-grid">
            <div>
              <div className="conv-mini-label">Weekday</div>
              <div className="conv-bars">
                {analytics.busyPeriods.byWeekday.map((entry) => (
                  <div key={entry.weekday} className="conv-hbar" title={`${weekdayLabels[entry.weekday]}: ${entry.messages} messages`}>
                    <span className="conv-hbar-label">{weekdayLabels[entry.weekday]}</span>
                    <span className="conv-hbar-track">
                      <span className="conv-hbar-fill" style={{ width: `${Math.round((entry.messages / maxWeekday) * 100)}%` }} />
                    </span>
                    <span className="conv-hbar-value">{entry.messages}</span>
                  </div>
                ))}
              </div>
            </div>
            <div>
              <div className="conv-mini-label">Hour (UTC)</div>
              <div className="conv-hour-strip" role="img" aria-label="Messages by UTC hour">
                {analytics.busyPeriods.byHour.map((entry) => (
                  <span
                    key={entry.hour}
                    className="conv-hour-cell"
                    title={`${String(entry.hour).padStart(2, "0")}:00 UTC: ${entry.messages} messages`}
                    style={{ opacity: entry.messages === 0 ? 0.18 : 0.3 + 0.7 * (entry.messages / maxHour) }}
                  />
                ))}
              </div>
              <div className="conv-hour-ticks">
                <span>00</span>
                <span>06</span>
                <span>12</span>
                <span>18</span>
                <span>23</span>
              </div>
            </div>
          </div>
        </details>
      )}

      {analytics.attentionConversations.length > 0 && (
        <section className="conv-report">
          <div className="conv-section-head">
            <h3 className="card-title">Needs attention</h3>
            <Button variant="ghost" size="sm" onClick={() => onDrill({})}>View conversations</Button>
          </div>
          <div className="conv-attention-list">
            {analytics.attentionConversations.map((conversation) => (
              <button
                key={conversation.id}
                type="button"
                className="conv-attention-row"
                onClick={() => onOpenConversation(conversation.id)}
              >
                <span className="conv-channel-icon">
                  <ConversationChannelIcon kind={conversation.channelKind} size={15} />
                </span>
                <span className="conv-attention-main">
                  <span className="conv-attention-title">
                    {conversation.agentName} · {conversation.channelName}
                  </span>
                  <span className="conv-attention-preview">
                    {conversation.lastMessagePreview ?? "No customer-visible messages yet."}
                  </span>
                </span>
                <ConversationAttentionBadges conversation={conversation} compact />
              </button>
            ))}
          </div>
        </section>
      )}

      <details className="conv-report">
        <summary>Metric details</summary>
        <div className="conv-coverage">
        <div>
          <strong>Coverage.</strong> {coverage.receipts}
        </div>
        <div>{coverage.cost.note}</div>
        {coverage.firstResponse.unavailableReason ? <div>{coverage.firstResponse.unavailableReason}</div> : null}
        <div>
          Evaluated {new Date(analytics.evaluatedAt).toLocaleString()} · Unanswered threshold{" "}
          {thresholdMinutes} minutes · Times shown in UTC for aggregation.
        </div>
        </div>
      </details>
    </div>
  );
}

function formatDurationValue(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)}s`;
  const seconds = Math.round(ms / 1000);
  return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

function formatUsdValue(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "Unavailable";
  if (value === 0) return "$0.00";
  return Math.abs(value) < 0.01 ? `$${value.toFixed(4)}` : `$${value.toFixed(2)}`;
}
