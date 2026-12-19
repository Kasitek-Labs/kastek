import * as React from "react";
import { Link, useSearchParams } from "react-router";
import { useConfirmationDialog } from "@kasitek-labs/ui/confirmation-provider";

import { dayLabel } from "../editorial";
import type { MarketingDeliverable as Item } from "../marketing-types";
import {
  PROTOTYPE_FIXTURES,
  accountFor,
  canEditRole,
  canReviewRole,
  fixtureDay,
  fixtureMeta,
  fixtureTimeLabel,
  mediaUsage,
  prototypeMediaPoster,
  prototypeMediaUrl,
  resolvedTargets,
  reviewNeedsRefresh,
  reviewStateLabel,
} from "./logic";
import type {
  PrototypeFixtureId,
  PrototypeRole,
  PrototypeState,
} from "./types";
import {
  usePrototypeStore,
  type PrototypeStore,
} from "./store";
import { ContentStudioComposer } from "./composer";
import "./prototype.css";

const FIXTURE_IDS: PrototypeFixtureId[] = [
  "ripple-coffee",
  "ripple-empty",
  "vessel-harbor",
  "vessel-atelier",
];
const ROLES: PrototypeRole[] = ["owner", "editor", "client"];
const VIEWS = ["studio", "calendar", "series", "campaigns", "reviews", "library", "publish"] as const;
type View = (typeof VIEWS)[number];
const STATUS_FILTERS = [
  "all",
  "draft",
  "needs_review",
  "changes_requested",
  "approved",
  "scheduled",
  "published",
] as const;

function asFixture(value: string | null): PrototypeFixtureId {
  return FIXTURE_IDS.includes(value as PrototypeFixtureId) ? (value as PrototypeFixtureId) : "ripple-coffee";
}
function asRole(value: string | null): PrototypeRole {
  return ROLES.includes(value as PrototypeRole) ? (value as PrototypeRole) : "owner";
}
function asView(value: string | null): View {
  return VIEWS.includes(value as View) ? (value as View) : "studio";
}

function relativeTime(state: PrototypeState, at: number) {
  const diff = Math.max(0, state.now - at);
  if (diff < 60_000) return "Just now";
  if (diff < 3_600_000) return `${Math.round(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.round(diff / 3_600_000)}h ago`;
  return `${Math.round(diff / 86_400_000)}d ago`;
}

function localTime(state: PrototypeState, at: number) {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: state.prototype.workspace.timezone,
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZoneName: "short",
  }).format(at);
}

function statusTone(status: string) {
  if (status === "published" || status === "live") return "cs-pill-success";
  if (status === "scheduled" || status === "approved") return "cs-pill-info";
  if (status === "needs_review") return "cs-pill-warning";
  if (status === "changes_requested") return "cs-pill-danger";
  return "cs-pill-muted";
}

function ContentThumb({ state, item, large = false }: { state: PrototypeState; item: Item; large?: boolean }) {
  const mediaId =
    item.editorial?.targets?.[0]?.overrides.mediaIds?.[0] ??
    item.editorial?.mediaIds?.[0];
  const meta = mediaId ? state.prototype.mediaMeta[mediaId] : undefined;
  const poster = mediaId ? prototypeMediaPoster(state, mediaId) : undefined;
  const url = mediaId ? prototypeMediaUrl(state, mediaId) : undefined;
  const isVideo = meta?.tag === "video";
  return (
    <div className={`cs-card-thumb${large ? " cs-card-thumb-lg" : ""}`}>
      {poster || url ? (
        <img src={isVideo ? poster : url} alt={meta?.alt || item.title || "Content thumbnail"} />
      ) : (
        <span className="cs-thumb-empty">No media</span>
      )}
      {isVideo ? <span className="cs-media-video">▶ Video</span> : null}
    </div>
  );
}

function StatusPill({ state, item }: { state: PrototypeState; item: Item }) {
  const stale = reviewNeedsRefresh(state, item);
  const label = reviewStateLabel(state, item);
  return (
    <span className={`cs-pill ${stale && item.status === "approved" ? "cs-pill-warning" : statusTone(item.status)}`}>
      {label}
    </span>
  );
}

function ContentCard({
  state,
  item,
  selected,
  onOpen,
}: {
  state: PrototypeState;
  item: Item;
  selected: boolean;
  onOpen: () => void;
}) {
  const meta = state.prototype.itemMeta[item.id];
  const resolved = resolvedTargets(state, item);
  const accountBlocked = resolved.some((entry) => entry.blockers.length > 0);
  return (
    <button
      type="button"
      className={"cs-card" + (selected ? " is-selected" : "")}
      aria-label={`Open ${item.title || "Untitled draft"}`}
      onClick={onOpen}
    >
      <ContentThumb state={state} item={item} />
      <div className="cs-card-body">
        <div className="cs-card-title-row">
          <span className="cs-card-title">{item.title || "Untitled draft"}</span>
          <StatusPill state={state} item={item} />
        </div>
        <p className="cs-card-caption">{item.body || "No caption yet"}</p>
        <div className="cs-card-meta">
          <span>Owner · {meta?.updatedBy ?? item.owner}</span>
          <span>Edited {meta ? relativeTime(state, meta.updatedAt) : "—"}</span>
          {item.scheduledDate ? (
            <span>
              {dayLabel(item.scheduledDate)} · {item.scheduledTime}
            </span>
          ) : null}
        </div>
        <div className="cs-card-tags">
          {resolved.length ? (
            resolved.map((entry) => (
              <span key={entry.target.accountId} className="cs-account-chip">
                {entry.account?.providerLabel ?? entry.target.provider} ·{" "}
                {entry.account?.handle ?? entry.target.boundHandle}
              </span>
            ))
          ) : (
            <span className="cs-account-chip cs-chip-warning">No accounts selected</span>
          )}
          {accountBlocked ? <span className="cs-pill cs-pill-warning">Needs attention</span> : null}
        </div>
      </div>
    </button>
  );
}

function EmptyState({
  title,
  description,
  actionLabel,
  onAction,
}: {
  title: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="cs-empty">
      <h3>{title}</h3>
      {description ? <p>{description}</p> : null}
      {actionLabel && onAction ? (
        <button type="button" className="cs-btn cs-btn-primary" onClick={onAction}>
          {actionLabel}
        </button>
      ) : null}
    </div>
  );
}

function attentionEntries(state: PrototypeState, item: Item) {
  const entries: string[] = [];
  const stale = reviewNeedsRefresh(state, item);
  if (item.status === "changes_requested") entries.push("Changes requested");
  if (item.status === "needs_review") entries.push("Awaiting review");
  if (stale && item.status === "approved") entries.push("Approval expired");
  if (["draft", "needs_review", "changes_requested"].includes(item.status)) {
    for (const entry of resolvedTargets(state, item)) {
      for (const blocker of entry.blockers) {
        if (/expired|reconnect|changed|disconnected|unavailable/i.test(blocker)) {
          entries.push(`${entry.account?.handle ?? entry.target.boundHandle}: ${blocker}`);
        }
      }
    }
  }
  return entries;
}

function StudioView({
  store,
  state,
  role,
  q,
  filter,
  selected,
  onSearch,
  onFilter,
  onOpenItem,
  onNew,
  onClearFilters,
  onGoReviews,
}: {
  store: PrototypeStore;
  state: PrototypeState;
  role: PrototypeRole;
  q: string;
  filter: string;
  selected: string;
  onSearch: (value: string) => void;
  onFilter: (value: string) => void;
  onOpenItem: (id: string) => void;
  onNew: () => void;
  onClearFilters: () => void;
  onGoReviews: () => void;
}) {
  const editable = canEditRole(role);
  const query = q.trim().toLowerCase();
  const filtered = state.deliverables
    .filter((item) => {
      const matchStatus = filter === "all" || item.status === filter;
      const matchQuery =
        !query ||
        item.title.toLowerCase().includes(query) ||
        item.body.toLowerCase().includes(query) ||
        (item.editorial?.targets ?? []).some((target) => {
          const account = accountFor(state, target.accountId);
          return (account?.handle ?? target.boundHandle).toLowerCase().includes(query);
        });
      return matchStatus && matchQuery;
    })
    .sort((a, b) => {
      const aMeta = state.prototype.itemMeta[a.id]?.updatedAt ?? 0;
      const bMeta = state.prototype.itemMeta[b.id]?.updatedAt ?? 0;
      return bMeta - aMeta;
    });
  const hasFilter = query.length > 0 || filter !== "all";
  const drafts = state.deliverables
    .filter((item) => ["draft", "changes_requested"].includes(item.status))
    .sort(
      (a, b) =>
        (state.prototype.itemMeta[b.id]?.updatedAt ?? 0) -
        (state.prototype.itemMeta[a.id]?.updatedAt ?? 0),
    );
  const upcoming = state.deliverables
    .filter((item) => ["approved", "scheduled"].includes(item.status))
    .sort((a, b) =>
      `${a.scheduledDate}T${a.scheduledTime}`.localeCompare(
        `${b.scheduledDate}T${b.scheduledTime}`,
      ),
    );
  const inReview = state.deliverables.filter((item) => item.status === "needs_review");
  const published = state.deliverables.filter((item) =>
    ["published", "live", "preloaded"].includes(item.status),
  );
  const attention = state.deliverables
    .map((item) => ({ item, entries: attentionEntries(state, item) }))
    .filter((entry) => entry.entries.length > 0);

  const stats = [
    { label: "Drafts", value: drafts.length },
    { label: "In review", value: inReview.length },
    { label: "Upcoming", value: upcoming.length },
    { label: "Published", value: published.length },
  ];

  return (
    <div className="cs-view">
      <div className="cs-view-head">
        <div>
          <h1>{state.prototype.workspace.name}</h1>
          <p className="cs-muted">
            {state.prototype.workspace.product === "vessel" ? "Vessel" : "Ripple"} · Content Studio
            prototype
            {state.prototype.workspace.clientName ? ` · ${state.prototype.workspace.clientName}` : ""}
          </p>
        </div>
        {editable ? (
          <button type="button" className="cs-btn cs-btn-primary" onClick={onNew}>
            New content
          </button>
        ) : (
          <button type="button" className="cs-btn cs-btn-primary" onClick={onGoReviews}>
            Open reviews
          </button>
        )}
      </div>

      <div className="cs-stats" aria-label="Content summary">
        {stats.map((stat) => (
          <div key={stat.label} className="cs-stat">
            <span>{stat.label}</span>
            <strong>{stat.value}</strong>
          </div>
        ))}
      </div>

      <section className="cs-attention" aria-label="Needs attention">
        <div className="cs-section-head">
          <h2>Needs attention</h2>
          <span className="cs-muted">{attention.length ? `${attention.length} item${attention.length === 1 ? "" : "s"}` : "Clear"}</span>
        </div>
        {attention.length ? (
          <div className="cs-attention-list">
            {attention.slice(0, 5).map(({ item, entries }) => (
              <button
                key={item.id}
                type="button"
                className="cs-attention-item"
                onClick={() => onOpenItem(item.id)}
              >
                <span className="cs-attention-title">{item.title || "Untitled draft"}</span>
                <span className="cs-attention-detail">{entries.join(" · ")}</span>
              </button>
            ))}
          </div>
        ) : (
          <p className="cs-muted">No items need attention.</p>
        )}
      </section>

      <div className="cs-toolbar">
        <input
          className="cs-input"
          value={q}
          onChange={(event) => onSearch(event.target.value)}
          placeholder="Search content"
          aria-label="Search content"
        />
        <select
          className="cs-select"
          value={filter}
          aria-label="Filter content by status"
          onChange={(event) => onFilter(event.target.value)}
        >
          {STATUS_FILTERS.map((status) => (
            <option key={status} value={status}>
              {status === "all"
                ? "All statuses"
                : status === "needs_review"
                  ? "In review"
                  : status === "changes_requested"
                    ? "Changes requested"
                    : status[0].toUpperCase() + status.slice(1)}
            </option>
          ))}
        </select>
        {hasFilter ? (
          <button type="button" className="cs-link-btn" onClick={onClearFilters}>
            Clear filters
          </button>
        ) : null}
      </div>

      {state.deliverables.length === 0 ? (
        <EmptyState
          title="No content yet"
          description="Start with a photo and caption. Choose accounts when ready."
          actionLabel={editable ? "Create content" : undefined}
          onAction={editable ? onNew : undefined}
        />
      ) : hasFilter ? (
        <section aria-label="Filtered content">
          <div className="cs-section-head">
            <h2>Content</h2>
            <span className="cs-muted">{filtered.length} result{filtered.length === 1 ? "" : "s"}</span>
          </div>
          {filtered.length ? (
            <div className="cs-card-grid">
              {filtered.map((item) => (
                <ContentCard
                  key={item.id}
                  state={state}
                  item={item}
                  selected={selected === item.id}
                  onOpen={() => onOpenItem(item.id)}
                />
              ))}
            </div>
          ) : (
            <EmptyState
              title="No matching content"
              description="Try a different search or status filter."
              actionLabel="Clear filters"
              onAction={onClearFilters}
            />
          )}
        </section>
      ) : (
        <>
          <section aria-label="Recent drafts">
            <div className="cs-section-head">
              <h2>Recent drafts</h2>
              <span className="cs-muted">{drafts.length} draft{drafts.length === 1 ? "" : "s"}</span>
            </div>
            {drafts.length ? (
              <div className="cs-card-grid">
                {drafts.map((item) => (
                  <ContentCard
                    key={item.id}
                    state={state}
                    item={item}
                    selected={selected === item.id}
                    onOpen={() => onOpenItem(item.id)}
                  />
                ))}
              </div>
            ) : (
              <p className="cs-muted">No drafts yet.</p>
            )}
          </section>

          <section aria-label="Upcoming work">
            <div className="cs-section-head">
              <h2>Upcoming work</h2>
              <span className="cs-muted">
                {upcoming.length} scheduled or approved · {state.prototype.workspace.timezone}
              </span>
            </div>
            {upcoming.length ? (
              <div className="cs-upcoming-list">
                {upcoming.map((item) => {
                  const resolved = resolvedTargets(state, item);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      className="cs-upcoming-item"
                      onClick={() => onOpenItem(item.id)}
                    >
                      <ContentThumb state={state} item={item} />
                      <span className="min-w-0 flex-1">
                        <span className="cs-card-title">{item.title || "Untitled draft"}</span>
                        <span className="cs-upcoming-meta">
                          {dayLabel(item.scheduledDate)} · {item.scheduledTime}{" "}
                          {state.prototype.workspace.timezone} ·{" "}
                          {resolved.map((entry) => entry.account?.handle ?? entry.target.boundHandle).join(", ") || "No accounts"}
                        </span>
                      </span>
                      <StatusPill state={state} item={item} />
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="cs-muted">No upcoming work.</p>
            )}
          </section>

          {inReview.length ? (
            <section aria-label="In review">
              <div className="cs-section-head">
                <h2>In review</h2>
                <span className="cs-muted">{inReview.length}</span>
              </div>
              <div className="cs-card-grid">
                {inReview.map((item) => (
                  <ContentCard
                    key={item.id}
                    state={state}
                    item={item}
                    selected={selected === item.id}
                    onOpen={() => onOpenItem(item.id)}
                  />
                ))}
              </div>
            </section>
          ) : null}

          {published.length ? (
            <section aria-label="Published">
              <div className="cs-section-head">
                <h2>Published</h2>
                <span className="cs-muted">{published.length}</span>
              </div>
              <div className="cs-card-grid">
                {published.map((item) => (
                  <ContentCard
                    key={item.id}
                    state={state}
                    item={item}
                    selected={selected === item.id}
                    onOpen={() => onOpenItem(item.id)}
                  />
                ))}
              </div>
            </section>
          ) : null}
        </>
      )}
      {store.saveStatus === "failed" || store.saveStatus === "conflict" ? (
        <p className="cs-hint">Workspace changes are kept in this tab until storage is available.</p>
      ) : null}
    </div>
  );
}

function CalendarView({
  state,
  role,
  onOpenItem,
  onNewForDate,
}: {
  state: PrototypeState;
  role: PrototypeRole;
  onOpenItem: (id: string) => void;
  onNewForDate: (date: string) => void;
}) {
  const editable = canEditRole(role);
  const today = fixtureDay(state);
  const [year, month] = today.split("-").map(Number);
  const first = new Date(Date.UTC(year, month - 1, 1));
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const offset = (first.getUTCDay() + 6) % 7;
  const cells: Array<string | null> = [
    ...Array.from({ length: offset }, () => null),
    ...Array.from({ length: daysInMonth }, (_, index) => {
      const day = String(index + 1).padStart(2, "0");
      return `${year}-${String(month).padStart(2, "0")}-${day}`;
    }),
  ];
  const monthLabel = new Intl.DateTimeFormat("en-GB", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(first);
  const unscheduled = state.deliverables.filter((item) => !item.scheduledDate);
  return (
    <div className="cs-view">
      <div className="cs-view-head">
        <div>
          <h1>Calendar</h1>
          <p className="cs-muted">
            {monthLabel} · {state.prototype.workspace.timezone}
          </p>
        </div>
      </div>
      <div className="cs-calendar" role="grid" aria-label="Content calendar">
        {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((day) => (
          <div key={day} className="cs-calendar-head" role="columnheader">
            {day}
          </div>
        ))}
        {cells.map((date, index) => {
          if (!date) return <div key={`blank-${index}`} className="cs-calendar-day cs-calendar-blank" />;
          const items = state.deliverables.filter((item) => item.scheduledDate === date);
          return (
            <div
              key={date}
              className={"cs-calendar-day" + (date === today ? " is-today" : "")}
              role="gridcell"
            >
              <div className="cs-calendar-date">{Number(date.slice(8))}</div>
              {items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className="cs-calendar-item"
                  onClick={() => onOpenItem(item.id)}
                >
                  {item.title || "Untitled draft"}
                </button>
              ))}
              {editable ? (
                <button
                  type="button"
                  className="cs-calendar-add"
                  aria-label={`Add content on ${date}`}
                  onClick={() => onNewForDate(date)}
                >
                  + Add
                </button>
              ) : null}
            </div>
          );
        })}
      </div>
      <section>
        <div className="cs-section-head">
          <h2>Unscheduled</h2>
          <span className="cs-muted">{unscheduled.length}</span>
        </div>
        {unscheduled.length ? (
          <div className="cs-upcoming-list">
            {unscheduled.map((item) => (
              <button
                key={item.id}
                type="button"
                className="cs-upcoming-item"
                onClick={() => onOpenItem(item.id)}
              >
                <ContentThumb state={state} item={item} />
                <span className="min-w-0 flex-1">
                  <span className="cs-card-title">{item.title || "Untitled draft"}</span>
                  <span className="cs-upcoming-meta">No date yet</span>
                </span>
                <StatusPill state={state} item={item} />
              </button>
            ))}
          </div>
        ) : (
          <p className="cs-muted">All content has a date.</p>
        )}
      </section>
    </div>
  );
}

function SeriesView({
  state,
  role,
  onDraftEdition,
}: {
  state: PrototypeState;
  role: PrototypeRole;
  onDraftEdition: (seriesId: string, date: string, campaignId?: string | null) => void;
}) {
  const editable = canEditRole(role);
  return (
    <div className="cs-view">
      <div className="cs-view-head">
        <div>
          <h1>Series</h1>
          <p className="cs-muted">Recurring content rhythms · {state.prototype.workspace.timezone}</p>
        </div>
      </div>
      {state.series.length ? (
        <div className="cs-series-grid">
          {state.series.map((series) => (
            <article key={series.id} className="cs-series-card">
              <div className="cs-card-title-row">
                <h2>{series.name}</h2>
                <span className={"cs-pill " + (series.active ? "cs-pill-success" : "cs-pill-muted")}>
                  {series.active ? "Active" : "Paused"}
                </span>
              </div>
              <p>{series.objective}</p>
              <dl className="cs-series-meta">
                <div>
                  <dt>Next</dt>
                  <dd>
                    {dayLabel(series.nextDate)} · {series.scheduledTime}
                  </dd>
                </div>
                <div>
                  <dt>Cadence</dt>
                  <dd>Every {series.cadenceDays} days</dd>
                </div>
                <div>
                  <dt>Owner</dt>
                  <dd>{series.owner}</dd>
                </div>
                <div>
                  <dt>Account</dt>
                  <dd>{series.account}</dd>
                </div>
              </dl>
              {editable ? (
                <button
                  type="button"
                  className="cs-btn cs-btn-primary"
                  onClick={() => onDraftEdition(series.id, series.nextDate, series.campaignId)}
                >
                  Draft edition
                </button>
              ) : null}
            </article>
          ))}
        </div>
      ) : (
        <EmptyState
          title="No series yet"
          description="Series live independently from campaigns."
        />
      )}
    </div>
  );
}

function CampaignsView({
  state,
  role,
  onNewForCampaign,
  onOpenItem,
}: {
  state: PrototypeState;
  role: PrototypeRole;
  onNewForCampaign: (campaignId: string) => void;
  onOpenItem: (id: string) => void;
}) {
  const editable = canEditRole(role);
  return (
    <div className="cs-view">
      <div className="cs-view-head">
        <div>
          <h1>Campaigns</h1>
          <p className="cs-muted">
            Shared composer carries campaign context · {state.prototype.workspace.timezone}
          </p>
        </div>
      </div>
      {state.campaigns.length ? (
        <div className="cs-series-grid">
          {state.campaigns.map((campaign) => {
            const linked = state.deliverables.filter((item) => item.campaignId === campaign.id);
            return (
              <article key={campaign.id} className="cs-series-card">
                <div className="cs-card-title-row">
                  <h2>{campaign.name}</h2>
                  <span className={"cs-pill " + (campaign.status === "ongoing" ? "cs-pill-success" : "cs-pill-info")}>
                    {campaign.status}
                  </span>
                </div>
                <p>{campaign.brief.goal || campaign.subtitle}</p>
                <dl className="cs-series-meta">
                  <div>
                    <dt>Window</dt>
                    <dd>{campaign.brief.windowLabel || campaign.dateRange}</dd>
                  </div>
                  <div>
                    <dt>Content</dt>
                    <dd>{linked.length} item{linked.length === 1 ? "" : "s"}</dd>
                  </div>
                  <div>
                    <dt>Landing</dt>
                    <dd>{campaign.brief.landingUrl || "Not set"}</dd>
                  </div>
                  <div>
                    <dt>Phases</dt>
                    <dd>{campaign.phases.map((phase) => phase.title).join(" → ")}</dd>
                  </div>
                </dl>
                {linked.length ? (
                  <div className="cs-row">
                    {linked.slice(0, 3).map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        className="cs-account-chip cs-title-button"
                        onClick={() => onOpenItem(item.id)}
                      >
                        {item.title || "Untitled draft"}
                      </button>
                    ))}
                  </div>
                ) : null}
                {editable ? (
                  <button
                    type="button"
                    className="cs-btn cs-btn-primary"
                    onClick={() => onNewForCampaign(campaign.id)}
                  >
                    New content for campaign
                  </button>
                ) : null}
              </article>
            );
          })}
        </div>
      ) : (
        <EmptyState title="No campaigns yet" />
      )}
    </div>
  );
}

function ReviewsView({
  state,
  role,
  onOpenItem,
}: {
  state: PrototypeState;
  role: PrototypeRole;
  onOpenItem: (id: string) => void;
}) {
  const reviewable = canReviewRole(state);
  const queue = state.deliverables.filter((item) => item.status === "needs_review");
  const staleApproved = state.deliverables.filter(
    (item) => item.status === "approved" && reviewNeedsRefresh(state, item),
  );
  const changes = state.deliverables.filter((item) => item.status === "changes_requested");
  return (
    <div className="cs-view">
      <div className="cs-view-head">
        <div>
          <h1>Reviews</h1>
          <p className="cs-muted">
            {state.prototype.workspace.policy === "client"
              ? `Client review · ${state.prototype.workspace.reviewerName}`
              : `Internal review · ${state.prototype.workspace.reviewerName}`}
            {reviewable ? "" : " · review permission required"}
          </p>
        </div>
      </div>
      {queue.length ? (
        <div className="cs-review-list">
          {queue.map((item) => {
            const resolved = resolvedTargets(state, item);
            return (
              <article key={item.id} className="cs-review-card">
                <ContentThumb state={state} item={item} />
                <div className="min-w-0 flex-1">
                  <div className="cs-card-title-row">
                    <h2>{item.title || "Untitled draft"}</h2>
                    <StatusPill state={state} item={item} />
                  </div>
                  <p className="cs-card-caption">{item.body}</p>
                  <div className="cs-card-meta">
                    <span>Submitted by {item.owner}</span>
                    <span>v{item.version}</span>
                    {item.editorial?.due ? <span>Due {dayLabel(item.editorial.due)}</span> : null}
                    <span>{item.scheduledDate ? dayLabel(item.scheduledDate) : "No date"}</span>
                  </div>
                  <div className="cs-card-tags">
                    {resolved.map((entry) => (
                      <span key={entry.target.accountId} className="cs-account-chip">
                        {entry.account?.handle ?? entry.target.boundHandle} · {entry.format}
                      </span>
                    ))}
                    {resolved.some((entry) => entry.blockers.length) ? (
                      <span className="cs-pill cs-pill-warning">Has blockers</span>
                    ) : null}
                  </div>
                </div>
                <button type="button" className="cs-btn" onClick={() => onOpenItem(item.id)}>
                  {reviewable ? "Open review" : "View content"}
                </button>
              </article>
            );
          })}
        </div>
      ) : (
        <EmptyState title="No content awaiting review" />
      )}
      {staleApproved.length ? (
        <section>
          <div className="cs-section-head">
            <h2>Approval expired</h2>
            <span className="cs-muted">{staleApproved.length}</span>
          </div>
          <div className="cs-card-grid">
            {staleApproved.map((item) => (
              <ContentCard
                key={item.id}
                state={state}
                item={item}
                selected={false}
                onOpen={() => onOpenItem(item.id)}
              />
            ))}
          </div>
        </section>
      ) : null}
      {changes.length ? (
        <section>
          <div className="cs-section-head">
            <h2>Changes requested</h2>
            <span className="cs-muted">{changes.length}</span>
          </div>
          <div className="cs-card-grid">
            {changes.map((item) => (
              <ContentCard
                key={item.id}
                state={state}
                item={item}
                selected={false}
                onOpen={() => onOpenItem(item.id)}
              />
            ))}
          </div>
        </section>
      ) : null}
      {role === "client" && state.prototype.workspace.policy === "client" && !reviewable ? (
        <p className="cs-hint">Client reviewer access is required for this workspace.</p>
      ) : null}
    </div>
  );
}

function LibraryView({
  store,
  state,
  role,
  q,
  onSearch,
  onNew,
  onGoReviews,
}: {
  store: PrototypeStore;
  state: PrototypeState;
  role: PrototypeRole;
  q: string;
  onSearch: (value: string) => void;
  onNew: () => void;
  onGoReviews: () => void;
}) {
  const [tab, setTab] = React.useState<"all" | "photo" | "video" | "brand" | "archived">("all");
  const [archiveCandidate, setArchiveCandidate] = React.useState<string | null>(null);
  const editable = canEditRole(role);
  if (role === "client") {
    return (
      <div className="cs-view">
        <div className="cs-denied" role="alert">
          <h1>Access denied</h1>
          <p>Client reviewers can preview and approve submitted content only.</p>
          <button type="button" className="cs-btn cs-btn-primary" onClick={onGoReviews}>
            Go to Reviews
          </button>
        </div>
      </div>
    );
  }
  const query = q.trim().toLowerCase();
  const assets = state.media
    .filter((asset) => {
      const meta = state.prototype.mediaMeta[asset.id];
      const archived = state.library.archived.includes(asset.id);
      if (tab === "archived") return archived;
      if (archived) return false;
      if (tab === "photo") return meta?.tag !== "video" && meta?.tag !== "brand";
      if (tab === "video") return meta?.tag === "video" || asset.kind === "Video";
      if (tab === "brand") return meta?.tag === "brand";
      return true;
    })
    .filter((asset) => {
      if (!query) return true;
      const meta = state.prototype.mediaMeta[asset.id];
      return (
        asset.name.toLowerCase().includes(query) ||
        (meta?.alt ?? "").toLowerCase().includes(query)
      );
    });
  return (
    <div className="cs-view">
      <div className="cs-view-head">
        <div>
          <h1>Library</h1>
          <p className="cs-muted">
            {state.media.length} asset{state.media.length === 1 ? "" : "s"} ·{" "}
            {state.library.templates.length} template{state.library.templates.length === 1 ? "" : "s"}
          </p>
        </div>
        {editable ? (
          <button type="button" className="cs-btn cs-btn-primary" onClick={onNew}>
            New content
          </button>
        ) : null}
      </div>
      <div className="cs-toolbar">
        <input
          className="cs-input"
          value={q}
          onChange={(event) => onSearch(event.target.value)}
          placeholder="Search media"
          aria-label="Search media library"
        />
        <div className="cs-media-tabs" role="tablist" aria-label="Library media type">
          {(["all", "photo", "video", "brand", "archived"] as const).map((entry) => (
            <button
              key={entry}
              type="button"
              role="tab"
              aria-selected={tab === entry}
              className={tab === entry ? "is-active" : ""}
              onClick={() => setTab(entry)}
            >
              {entry === "all"
                ? "All"
                : entry === "photo"
                  ? "Photos"
                  : entry === "video"
                    ? "Videos"
                    : entry === "brand"
                      ? "Brand"
                      : "Archived"}
            </button>
          ))}
        </div>
      </div>
      {state.media.length === 0 ? (
        <EmptyState
          title="No media yet"
          description="Upload photos and video from the composer."
          actionLabel={editable ? "New content" : undefined}
          onAction={editable ? onNew : undefined}
        />
      ) : assets.length === 0 ? (
        <EmptyState
          title="No media matches this view"
          description="Try another search or media type."
          actionLabel="Clear search"
          onAction={() => {
            onSearch("");
            setTab("all");
          }}
        />
      ) : (
        <div className="cs-media-grid cs-library-grid">
          {assets.map((asset) => {
            const meta = state.prototype.mediaMeta[asset.id];
            const archived = state.library.archived.includes(asset.id);
            const usage = mediaUsage(state, asset.id);
            const isVideo = meta?.tag === "video" || asset.kind === "Video";
            return (
              <article key={asset.id} className={"cs-media-card" + (archived ? " is-archived" : "")}>
                <div className="cs-media-thumb">
                  {prototypeMediaPoster(state, asset.id) ? (
                    <img
                      src={isVideo ? prototypeMediaPoster(state, asset.id) : prototypeMediaUrl(state, asset.id)}
                      alt={meta?.alt || asset.name}
                    />
                  ) : (
                    <span className="cs-media-placeholder">{asset.kind}</span>
                  )}
                  {isVideo ? <span className="cs-media-video">▶ {meta?.duration ?? "Video"}</span> : null}
                  {meta?.tag === "brand" ? <span className="cs-media-brand">Brand</span> : null}
                </div>
                <div className="cs-media-name">{asset.name}</div>
                <div className="cs-media-meta">
                  {asset.dimensions} · {archived ? "Archived" : asset.kind} · Used in {usage.total} item
                  {usage.total === 1 ? "" : "s"}
                </div>
                {!archived ? (
                  <button
                    type="button"
                    className="cs-link-btn"
                    onClick={() => setArchiveCandidate(asset.id)}
                  >
                    Archive
                  </button>
                ) : (
                  <button
                    type="button"
                    className="cs-link-btn"
                    onClick={() => store.archiveMedia(asset.id, false)}
                  >
                    Restore
                  </button>
                )}
                {archiveCandidate === asset.id ? (
                  <div className="cs-archive-confirm" role="dialog" aria-label="Archive media">
                    <p>
                      Used in {usage.total} item{usage.total === 1 ? "" : "s"} ({usage.drafts} draft
                      {usage.drafts === 1 ? "" : "s"}, {usage.scheduled} scheduled, {usage.published}{" "}
                      published). Existing content keeps this asset.
                    </p>
                    <div className="cs-row">
                      <button
                        type="button"
                        className="cs-btn cs-btn-danger cs-btn-sm"
                        onClick={() => {
                          store.archiveMedia(asset.id, true);
                          setArchiveCandidate(null);
                        }}
                      >
                        Archive
                      </button>
                      <button
                        type="button"
                        className="cs-btn cs-btn-ghost cs-btn-sm"
                        onClick={() => setArchiveCandidate(null)}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : null}
              </article>
            );
          })}
        </div>
      )}
      {state.library.templates.length ? (
        <section>
          <div className="cs-section-head">
            <h2>Templates</h2>
            <span className="cs-muted">{state.library.templates.length}</span>
          </div>
          <div className="cs-series-grid">
            {state.library.templates.map((template) => (
              <article key={template.id} className="cs-series-card">
                <h3>{template.name}</h3>
                <p>{template.body}</p>
              </article>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}

function PublishView({
  state,
  role,
  onOpenItem,
  onNew,
}: {
  state: PrototypeState;
  role: PrototypeRole;
  onOpenItem: (id: string) => void;
  onNew: () => void;
}) {
  const editable = canEditRole(role);
  const attempts = [...state.delivery.attempts].sort((a, b) => b.due - a.due);
  const upcoming = attempts.filter((attempt) => ["queued", "processing", "held"].includes(attempt.status));
  const history = attempts.filter((attempt) => !["queued", "processing", "held"].includes(attempt.status));
  function renderAttempt(attempt: (typeof attempts)[number]) {
    const item = state.deliverables.find((entry) => entry.id === attempt.deliverableId);
    const lastHistory = attempt.history.at(-1);
    return (
      <article key={attempt.id} className="cs-publish-row">
        <div className="min-w-0 flex-1">
          <div className="cs-card-title-row">
            <button
              type="button"
              className="cs-card-title cs-title-button"
              onClick={() => item && onOpenItem(item.id)}
            >
              {item?.title || "Untitled draft"}
            </button>
            <span className={"cs-pill " + (attempt.status === "published" ? "cs-pill-success" : attempt.status === "queued" || attempt.status === "processing" ? "cs-pill-info" : "cs-pill-warning")}>
              {attempt.status === "queued"
                ? "Queued"
                : attempt.status === "processing"
                  ? "Processing"
                  : attempt.status === "published"
                    ? "Published"
                    : attempt.status}
            </span>
          </div>
          <div className="cs-card-meta">
            <span>{attempt.destination}</span>
            <span>{localTime(state, attempt.due)}</span>
            <span>{state.prototype.workspace.timezone}</span>
          </div>
          {lastHistory ? (
            <div className="cs-hint">
              {lastHistory.reason}
              {attempt.providerRef ? ` · ${attempt.providerRef} (simulated receipt, not provider-confirmed)` : ""}
            </div>
          ) : null}
        </div>
      </article>
    );
  }
  return (
    <div className="cs-view">
      <div className="cs-view-head">
        <div>
          <h1>Publish</h1>
          <p className="cs-muted">
            Simulated delivery queue · {state.prototype.workspace.timezone} · all receipts are
            simulated, not provider-confirmed
          </p>
        </div>
        {editable ? (
          <button type="button" className="cs-btn cs-btn-primary" onClick={onNew}>
            New content
          </button>
        ) : null}
      </div>
      <section>
        <div className="cs-section-head">
          <h2>Upcoming</h2>
          <span className="cs-muted">{upcoming.length}</span>
        </div>
        {upcoming.length ? (
          <div className="cs-publish-list">{upcoming.map(renderAttempt)}</div>
        ) : (
          <EmptyState
            title="No scheduled deliveries"
            description="Approve content and schedule it to see it here."
            actionLabel={editable ? "New content" : undefined}
            onAction={editable ? onNew : undefined}
          />
        )}
      </section>
      <section>
        <div className="cs-section-head">
          <h2>History</h2>
          <span className="cs-muted">{history.length}</span>
        </div>
        {history.length ? (
          <div className="cs-publish-list">{history.map(renderAttempt)}</div>
        ) : (
          <p className="cs-muted">No simulated deliveries yet.</p>
        )}
      </section>
    </div>
  );
}

function LoadingState() {
  return (
    <div className="cs-loading" role="status" aria-live="polite">
      <span className="sr-only">Loading workspace…</span>
      <div className="cs-skeleton cs-skeleton-title" />
      <div className="cs-skeleton-row">
        <div className="cs-skeleton" />
        <div className="cs-skeleton" />
        <div className="cs-skeleton" />
      </div>
      <div className="cs-skeleton cs-skeleton-card" />
      <p className="cs-muted">Loading workspace…</p>
    </div>
  );
}

export function ContentStudioPrototypePage() {
  const [params, setParams] = useSearchParams();
  const fixtureId = asFixture(params.get("fixture"));
  const role = asRole(params.get("role"));
  const view = asView(params.get("view"));
  const editId = params.get("edit") ?? undefined;
  const isNew = params.get("new") === "1";
  const q = params.get("q") ?? "";
  const filter = params.get("filter") ?? "all";
  const selected = params.get("selected") ?? "";
  const store = usePrototypeStore(fixtureId, role);
  const state = store.state;
  const { confirm } = useConfirmationDialog();
  const composerOpen = Boolean(editId || isNew);
  const wasOpen = React.useRef(false);
  const [scrollRestoreKey, setScrollRestoreKey] = React.useState(0);

  function updateParams(mutator: (next: URLSearchParams) => void) {
    // Read the live URL so a navigation queued right after closing the composer
    // cannot restore parameters from the previous render.
    const next = new URLSearchParams(window.location.search);
    mutator(next);
    setParams(next, { replace: false });
  }

  function setView(nextView: View) {
    updateParams((next) => {
      next.set("view", nextView);
      next.delete("edit");
      next.delete("new");
      next.delete("date");
      next.delete("series");
      next.delete("campaign");
    });
  }

  function openItem(id: string) {
    try {
      sessionStorage.setItem(
        `cs:scroll:${fixtureId}:${view}`,
        String(window.scrollY),
      );
    } catch {
      // Ignore storage limits for scroll restoration.
    }
    updateParams((next) => {
      next.set("selected", id);
      next.set("edit", id);
      next.delete("new");
    });
  }

  function openNew(context?: { date?: string; seriesId?: string; campaignId?: string }) {
    try {
      sessionStorage.setItem(
        `cs:scroll:${fixtureId}:${view}`,
        String(window.scrollY),
      );
    } catch {
      // Ignore.
    }
    updateParams((next) => {
      next.set("new", "1");
      next.delete("edit");
      if (context?.date) next.set("date", context.date);
      else next.delete("date");
      if (context?.seriesId) next.set("series", context.seriesId);
      else next.delete("series");
      if (context?.campaignId) next.set("campaign", context.campaignId);
      else next.delete("campaign");
    });
  }

  function closeComposer() {
    updateParams((next) => {
      next.delete("edit");
      next.delete("new");
      next.delete("date");
      next.delete("series");
      next.delete("campaign");
    });
  }

  React.useEffect(() => {
    if (wasOpen.current && !composerOpen) {
      const key = `cs:scroll:${fixtureId}:${view}`;
      let saved = "0";
      try {
        saved = sessionStorage.getItem(key) ?? "0";
      } catch {
        saved = "0";
      }
      window.requestAnimationFrame(() => window.scrollTo({ top: Number(saved) || 0 }));
      setScrollRestoreKey((value) => value + 1);
    }
    wasOpen.current = composerOpen;
  }, [composerOpen, fixtureId, view]);

  React.useEffect(() => {
    document.title = "Content Studio prototype · KasiTek Demo Lab";
  }, []);

  async function resetFixture() {
    const meta = fixtureMeta(fixtureId);
    const ok = await confirm({
      title: "Reset this fixture?",
      description: `Restore ${meta.label} to its original prototype data. Other fixtures are unchanged.`,
      confirmLabel: "Reset fixture",
      variant: "destructive",
    });
    if (!ok) return;
    const reset = store.resetFixture();
    if (reset) {
      updateParams((next) => {
        next.delete("edit");
        next.delete("new");
        next.delete("selected");
        next.delete("date");
        next.delete("series");
        next.delete("campaign");
        next.delete("q");
        next.delete("filter");
      });
    }
  }

  const meta = fixtureMeta(fixtureId);
  const productHref = meta.product === "vessel" ? "/agency/overview" : "/growth/content";
  const productLabel = meta.product === "vessel" ? "Vessel" : "Ripple";
  const tabs: { view: View; label: string }[] = [
    { view: "studio", label: "Studio" },
    { view: "calendar", label: "Calendar" },
    { view: "series", label: "Series" },
    { view: "campaigns", label: "Campaigns" },
    { view: "reviews", label: "Reviews" },
    { view: "library", label: "Library" },
    { view: "publish", label: "Publish" },
  ];

  return (
    <div className="cs-page">
      <header className="cs-topbar">
        <div className="cs-topbar-row">
          <Link to={productHref} className="cs-brand-link">
            <span className="cs-brand-mark" aria-hidden="true">
              {productLabel.slice(0, 1)}
            </span>
            <span>
              <strong>{productLabel} Content Studio</strong>
              <span className="cs-muted">Demo Lab prototype · isolated</span>
            </span>
          </Link>
          <div className="cs-topbar-controls">
            <label className="cs-control">
              <span>Fixture</span>
              <select
                aria-label="Prototype fixture"
                value={fixtureId}
                onChange={(event) =>
                  updateParams((next) => {
                    next.set("fixture", event.target.value);
                    next.delete("edit");
                    next.delete("new");
                    next.delete("selected");
                    next.delete("q");
                    next.delete("filter");
                    next.delete("date");
                    next.delete("series");
                    next.delete("campaign");
                  })
                }
              >
                {PROTOTYPE_FIXTURES.map((fixture) => (
                  <option key={fixture.id} value={fixture.id}>
                    {fixture.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="cs-control">
              <span>Role</span>
              <select
                aria-label="Prototype role"
                value={role}
                onChange={(event) =>
                  updateParams((next) => {
                    next.set("role", event.target.value);
                  })
                }
              >
                <option value="owner">Owner</option>
                <option value="editor">Editor</option>
                <option value="client">Client reviewer</option>
              </select>
            </label>
            {state ? (
              <>
                <span className="cs-time" title="Deterministic fixture time">
                  {fixtureTimeLabel(state)}
                </span>
                <button
                  type="button"
                  className="cs-btn cs-btn-sm"
                  onClick={() => store.advanceTime(3_600_000)}
                >
                  +1 hour
                </button>
                <button
                  type="button"
                  className="cs-btn cs-btn-sm"
                  onClick={() => store.advanceTime(86_400_000)}
                >
                  +1 day
                </button>
              </>
            ) : null}
            <button type="button" className="cs-btn cs-btn-sm" onClick={resetFixture}>
              Reset fixture
            </button>
          </div>
        </div>
        {state ? (
          <details className="cs-prototype-tools">
            <summary>Prototype tools</summary>
            <div className="cs-tools-body">
              <span className="cs-muted">
                Simulate account changes without leaving this fixture.
              </span>
              {state.prototype.accounts.map((account) => (
                <div key={account.id} className="cs-tool-row">
                  <span>
                    {account.providerLabel} · {account.handle} ({account.status})
                  </span>
                  <button
                    type="button"
                    className="cs-btn cs-btn-sm"
                    aria-label={`Rename ${account.handle} externally`}
                    onClick={() => store.simulateExternalRename(account.id)}
                  >
                    Rename externally
                  </button>
                  <button
                    type="button"
                    className="cs-btn cs-btn-sm"
                    aria-label={`Reconnect ${account.handle}`}
                    onClick={() => store.reconnectAccount(account.id)}
                  >
                    Reconnect
                  </button>
                </div>
              ))}
            </div>
          </details>
        ) : null}
      </header>

      {store.loadStatus === "loading" ? <LoadingState /> : null}

      {store.loadStatus === "unavailable" ? (
        <div className="cs-view">
          <div className="cs-empty cs-unavailable" role="alert">
            <h1>Workspace data unavailable</h1>
            <p>{store.loadError || "Saved prototype data could not be read."}</p>
            <div className="cs-row">
              <button type="button" className="cs-btn cs-btn-primary" onClick={resetFixture}>
                Reset this fixture
              </button>
              <button type="button" className="cs-btn" onClick={store.reloadLatest}>
                Retry loading
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {store.loadStatus === "ready" && state ? (
        composerOpen ? (
          <ContentStudioComposer
            key={`${fixtureId}:${params.get("date") ?? ""}:${params.get("series") ?? ""}:${params.get("campaign") ?? ""}`}
            store={store}
            itemId={editId}
            newContext={{
              date: params.get("date") ?? undefined,
              seriesId: params.get("series") ?? undefined,
              campaignId: params.get("campaign") ?? undefined,
            }}
            onClose={closeComposer}
            onOpenPublish={() => setView("publish")}
            onDraftCreated={(id) =>
              updateParams((next) => {
                next.delete("new");
                next.set("edit", id);
                next.set("selected", id);
              })
            }
          />
        ) : (
          <>
            <nav className="cs-tabs" role="tablist" aria-label="Content Studio views">
              {tabs.map((tab) => (
                <button
                  key={tab.view}
                  type="button"
                  role="tab"
                  aria-selected={view === tab.view}
                  className={view === tab.view ? "is-active" : ""}
                  aria-current={view === tab.view ? "page" : undefined}
                  onClick={() => setView(tab.view)}
                >
                  {tab.label}
                  {tab.view === "reviews"
                    ? ` (${state.deliverables.filter((item) => item.status === "needs_review").length})`
                    : ""}
                </button>
              ))}
            </nav>
            <main>
              {view === "studio" ? (
                <StudioView
                  store={store}
                  state={state}
                  role={role}
                  q={q}
                  filter={filter}
                  selected={selected}
                  onSearch={(value) =>
                    updateParams((next) => {
                      if (value) next.set("q", value);
                      else next.delete("q");
                    })
                  }
                  onFilter={(value) =>
                    updateParams((next) => {
                      if (value === "all") next.delete("filter");
                      else next.set("filter", value);
                    })
                  }
                  onOpenItem={openItem}
                  onNew={() => openNew()}
                  onClearFilters={() =>
                    updateParams((next) => {
                      next.delete("q");
                      next.delete("filter");
                    })
                  }
                  onGoReviews={() => setView("reviews")}
                />
              ) : null}
              {view === "calendar" ? (
                <CalendarView
                  state={state}
                  role={role}
                  onOpenItem={openItem}
                  onNewForDate={(date) => openNew({ date })}
                />
              ) : null}
              {view === "series" ? (
                <SeriesView
                  state={state}
                  role={role}
                  onDraftEdition={(seriesId, date, campaignId) =>
                    openNew({
                      seriesId,
                      date,
                      campaignId: campaignId ?? undefined,
                    })
                  }
                />
              ) : null}
              {view === "campaigns" ? (
                <CampaignsView
                  state={state}
                  role={role}
                  onOpenItem={openItem}
                  onNewForCampaign={(campaignId) => openNew({ campaignId })}
                />
              ) : null}
              {view === "reviews" ? (
                <ReviewsView state={state} role={role} onOpenItem={openItem} />
              ) : null}
              {view === "library" ? (
                <LibraryView
                  store={store}
                  state={state}
                  role={role}
                  q={q}
                  onSearch={(value) =>
                    updateParams((next) => {
                      if (value) next.set("q", value);
                      else next.delete("q");
                    })
                  }
                  onNew={() => openNew()}
                  onGoReviews={() => setView("reviews")}
                />
              ) : null}
              {view === "publish" ? (
                <PublishView
                  state={state}
                  role={role}
                  onOpenItem={openItem}
                  onNew={() => openNew()}
                />
              ) : null}
            </main>
          </>
        )
      ) : null}
    </div>
  );
}

export function prototypeFixtures() {
  return PROTOTYPE_FIXTURES;
}
