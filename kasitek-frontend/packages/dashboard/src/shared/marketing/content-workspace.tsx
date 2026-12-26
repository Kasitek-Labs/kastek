import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { toast } from "sonner";
import { Button } from "@kasitek-labs/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@kasitek-labs/ui/dialog";
import { Input } from "@kasitek-labs/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@kasitek-labs/ui/select";
import { useConfirmationDialog } from "@kasitek-labs/ui/confirmation-provider";
import { LabPage, LabPageLayout, LabPill } from "@/shared/components/lab-page";
import { awaitChange, useMarketingStore } from "./marketing-store";
import { useAgentsStore } from "../agents/agents-store";
import { agentDetailPath } from "../agents/routes";
import { CHANNEL_META, STATUS_META } from "./marketing-fixtures";
import { SharedComposer, ChannelFormatIcon } from "./shared-composer";
import { EditorialLibrary } from "./editorial-library";
import { EditorialCalendar } from "./editorial-calendar";
import { ReviewQueue, History } from "./editorial-reviews";
import { assetUrl, canEdit, currentReviewStage, dayLabel, reviewStageLabel } from "./editorial";
import { dayAt, type LabState } from "./lab-state";
import { availableTimeZones, resolveTimeZone } from "../lib/timezone";
import { AgencyCommitmentsSection } from "./agency-commitments";
import { ContentPublishQueue, PUBLISH_FILTER_KEYS } from "./content-publish-queue";
import { ideaKey, VariantComparison, variantsForIdea } from "./content-variants";
import { AddExistingToCampaignDialog } from "./campaign-linking";
import {
  fixtureTimeLabel,
  formatSocialSchedule,
  resolvedSocialTargets,
  socialCanEdit,
  socialCanReview,
  socialMediaPoster,
  socialMediaUrl,
  socialRelativeTime,
  socialReviewNeedsRefresh,
  socialReviewStateLabel,
} from "./social-studio";
import type {
  ChannelFormat,
  MarketingCampaign,
  MarketingDeliverable as Item,
  MarketingWorkspaceContext,
} from "./marketing-types";
import "./social.css";
import "./editorial.css";

export { ReviewQueue };

type Props = {
  campaignId?: string;
  calendar?: boolean;
  brandName?: string;
  onQuickDone?: () => void;
  onOpenPublish?: () => void;
  embedded?: boolean;
};

const SCROLL_KEY = "kasitek-lab:content-scroll";

function contentScrollContainer() {
  if (typeof document === "undefined") return null;
  return document.querySelector<HTMLElement>(".lab-content");
}

function rememberContentScroll() {
  try {
    if (typeof window !== "undefined") {
      const container = contentScrollContainer();
      const y = container ? container.scrollTop : window.scrollY;
      sessionStorage.setItem(SCROLL_KEY, String(y));
    }
  } catch {
    // Scroll restoration is best effort.
  }
}

function restoreContentScroll() {
  try {
    const value = sessionStorage.getItem(SCROLL_KEY);
    if (value === null) return;
    sessionStorage.removeItem(SCROLL_KEY);
    const y = Number(value);
    if (Number.isFinite(y) && y > 0) {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          const container = contentScrollContainer();
          if (container) container.scrollTop = y;
          else window.scrollTo(0, y);
        });
      });
    }
  } catch {
    // Scroll restoration is best effort.
  }
}

function useContentActions() {
  const [params, setParams] = useSearchParams();
  function open(key: string, value: string, extra?: Record<string, string>) {
    if (key === "edit" || key === "variant") rememberContentScroll();
    const next = new URLSearchParams(params);
    for (const k of [
      "edit",
      "create",
      "variant",
      "template",
      "series",
      "compare",
      "format",
    ])
      next.delete(k);
    if (key) next.set(key, value);
    if (extra) {
      for (const [ek, ev] of Object.entries(extra)) {
        if (ev) next.set(ek, ev);
      }
    }
    setParams(next);
  }
  return {
    params,
    setParams,
    open,
    edit: (i: Item) => open("edit", i.id, { selected: i.id }),
    create: (day = "") =>
      open("create", day, day ? { format: "social" } : undefined),
    createSocial: () => open("create", "", { format: "social" }),
    draftSeries: (seriesId: string, day = "") =>
      open("series", seriesId, day ? { create: day } : undefined),
  };
}

const FIXTURE_WORKSPACE_NAMES: Record<string, string> = {
  "ripple-coffee": "Fieldwork Coffee",
  "ripple-empty": "Empty workspace",
  "vessel-harbor": "Harbor & Co",
  "vessel-atelier": "Harbor Atelier",
};

function workspaceDisplayName(state: LabState, context: MarketingWorkspaceContext) {
  const fixture = state.workspaceMeta?.fixtureId;
  return (fixture && FIXTURE_WORKSPACE_NAMES[fixture]) || context.workspaceName;
}

function workspaceProductLabel(state: LabState, context: MarketingWorkspaceContext) {
  if (state.workspaceMeta?.fixtureId?.startsWith("vessel")) return "Vessel";
  if (context.product === "agency") return "Vessel";
  return "Ripple";
}

function workspaceTimezone(state: LabState, fallback: string) {
  return state.workspaceMeta?.timezone ?? fallback ?? "Africa/Johannesburg";
}

function statusPillClass(status: string) {
  if (["published", "live", "preloaded"].includes(status)) return "cs-pill-success";
  if (["approved", "scheduled", "needs_review"].includes(status)) return "cs-pill-info";
  if (["changes_requested", "failed", "unknown", "held"].includes(status))
    return "cs-pill-warning";
  if (["paused", "cancelled"].includes(status)) return "cs-pill-danger";
  return "cs-pill-muted";
}

function StatusPill({ state, item }: { state: LabState; item: Item }) {
  const stale = socialReviewNeedsRefresh(state, item);
  const label =
    item.format === "social"
      ? socialReviewStateLabel(state, item)
      : (STATUS_META[item.status]?.label ?? item.status);
  return (
    <span
      className={
        "cs-pill " +
        (stale && item.status === "approved" ? "cs-pill-warning" : statusPillClass(item.status))
      }
    >
      {label}
    </span>
  );
}

function ContentThumb({ state, item }: { state: LabState; item: Item }) {
  const mediaId = item.editorial?.mediaIds?.[0];
  const meta = mediaId ? state.mediaMeta?.[mediaId] : undefined;
  const url = mediaId ? socialMediaUrl(state, mediaId) : undefined;
  const poster = mediaId ? socialMediaPoster(state, mediaId) : undefined;
  const asset = state.media.find((entry) => entry.id === mediaId);
  const isVideo = meta?.tag === "video" || asset?.kind === "Video";
  if (!url) {
    return (
      <div className="cs-card-thumb">
        <span className="cs-thumb-empty">
          {CHANNEL_META[item.format]?.shortLabel ?? item.format}
        </span>
      </div>
    );
  }
  return (
    <div className="cs-card-thumb">
      <img
        src={isVideo ? (poster ?? url) : url}
        alt={meta?.alt || asset?.name || item.title || "Content media"}
      />
    </div>
  );
}

function ContentEmptyState({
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
        <Button type="button" className="cs-btn cs-btn-primary h-auto" onClick={onAction}>
          {actionLabel}
        </Button>
      ) : null}
    </div>
  );
}

function attentionEntries(state: LabState, item: Item) {
  const entries: string[] = [];
  const stale = socialReviewNeedsRefresh(state, item);
  if (item.status === "changes_requested") entries.push("Changes requested");
  if (item.status === "needs_review") entries.push("Awaiting review");
  if (stale && item.status === "approved") entries.push("Approval expired");
  if (["draft", "needs_review", "changes_requested"].includes(item.status)) {
    for (const entry of resolvedSocialTargets(state, item)) {
      for (const blocker of entry.blockers) {
        if (/expired|reconnect|changed|disconnected|unavailable/i.test(blocker)) {
          entries.push(`${entry.account?.handle ?? entry.target.boundHandle}: ${blocker}`);
        }
      }
    }
  }
  return entries;
}

function ContentCard({
  state,
  item,
  selected,
  onOpen,
  onEdit,
  onVariant,
  onCompare,
  onSaveTemplate,
  onUnlink,
  writable,
  items,
}: {
  state: LabState;
  item: Item;
  selected: boolean;
  onOpen: () => void;
  onEdit: () => void;
  onVariant: () => void;
  onCompare: () => void;
  onSaveTemplate: () => void;
  onUnlink?: () => void;
  writable: boolean;
  items: Item[];
}) {
  const meta = state.itemMeta?.[item.id];
  const resolved = item.format === "social" ? resolvedSocialTargets(state, item) : [];
  const accountBlocked = resolved.some((entry) => entry.blockers.length > 0);
  const parent = state.campaigns.find((campaign) => campaign.id === item.campaignId);
  const parentSeries = state.series.find((series) => series.id === item.seriesId);
  const attempts = state.delivery.attempts.filter((attempt) => attempt.deliverableId === item.id);
  const variants = variantsForIdea(item, items);
  const agents = useAgentsStore();
  const { actor } = useMarketingStore();
  const versions = actor === "client" ? [] : variants.filter((entry) => entry.id !== item.id);
  return (
    <article
      className={"cs-card content-card" + (selected ? " is-selected" : "")}
      data-item-id={item.id}
    >
      <div className="editorial-row">
        <Button
          type="button"
          variant="ghost"
          className="cs-card-open h-auto whitespace-normal"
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
              <span>
                Edited {meta ? socialRelativeTime(state.now, meta.updatedAt) : "—"}
              </span>
              {item.scheduledDate ? (
                <span>
                  {dayLabel(item.scheduledDate)} · {item.scheduledTime}
                </span>
              ) : (
                <span>Unscheduled</span>
              )}
              <span>{item.channelLabel || "No accounts selected"}</span>
              <span>v{item.version}</span>
              <span>
                {parent
                  ? parent.name
                  : parentSeries
                    ? `Series: ${parentSeries.name}`
                    : "Standalone"}
              </span>
              {item.sourceAgent ? (
                <span>AI draft · {item.sourceAgent.agentName}</span>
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
              ) : item.format === "social" ? (
                <span className="cs-account-chip cs-chip-warning">No accounts selected</span>
              ) : (
                <span className="cs-account-chip">{item.channelLabel}</span>
              )}
              {accountBlocked ? (
                <span className="cs-pill cs-pill-warning">Needs attention</span>
              ) : null}
            </div>
          </div>
        </Button>
        <div className="cs-card-actions">
          {variants.length > 1 && (
            <Button size="sm" variant="ghost" onClick={onCompare}>
              Compare variants
            </Button>
          )}
          {writable && (
            <>
              <Button size="sm" variant="ghost" onClick={onVariant}>
                Repurpose
              </Button>
              {item.format !== "whatsapp" && (
                <Button size="sm" variant="ghost" onClick={onSaveTemplate}>
                  Save template
                </Button>
              )}
            </>
          )}
          {writable && onUnlink ? (
            <Button size="sm" variant="ghost" onClick={onUnlink}>
              Unlink
            </Button>
          ) : null}
          <Button size="sm" variant="outline" onClick={onEdit}>
            {writable && canEdit(item) ? "Edit" : "Preview"}
          </Button>
        </div>
      </div>
      <details className="cs-card-details">
        <summary className="cursor-pointer">
          History · {versions.length} variants · {attempts.length} deliveries
        </summary>
        <div className="space-y-2 py-2">
          <History item={item} />
          {item.sourceAgent ? (
            <Link
              to={`${agentDetailPath(agents.scope, item.sourceAgent.agentId)}?tab=activity&run=${encodeURIComponent(item.sourceAgent.runId)}`}
              className="font-medium text-primary hover:underline"
            >
              View agent run →
            </Link>
          ) : null}
          {versions.map((version) => (
            <Button key={version.id} variant="link" size="sm" onClick={() => onEdit()}>
              {version.title}
            </Button>
          ))}
          {attempts.map((attempt) => (
            <p key={attempt.id}>
              {new Date(attempt.at).toLocaleString()} · {attempt.destination} · {attempt.status}
              {attempt.providerRef ? ` · Receipt ${attempt.providerRef}` : ""}
            </p>
          ))}
          {!attempts.length &&
            !versions.length &&
            !item.editorial?.decisions?.length &&
            !item.editorial?.history?.length &&
            "No history yet"}
        </div>
      </details>
    </article>
  );
}

function AllContent({
  campaignId,
  campaign,
  showHome = true,
}: {
  campaignId?: string;
  campaign?: { id: string; name: string } | null;
  showHome?: boolean;
}) {
  const store = useMarketingStore();
  const {
    state,
    actor,
    deliverables,
    series,
    library,
    media,
    mutate,
    workspaceTimeZone,
  } = store;
  const { params, setParams, open, edit, create, createSocial } = useContentActions();
  const { prompt, confirm } = useConfirmationDialog();
  const [addExistingOpen, setAddExistingOpen] = useState(false);
  const [extraFilters, setExtraFilters] = useState<Record<string, string>>(() => ({
    scope: params.get("scope") ?? "",
    campaign: params.get("campaign") ?? "",
    series: params.get("series") ?? "",
    owner: params.get("owner") ?? "",
    channel: params.get("channel") ?? "",
    from: params.get("from") ?? "",
    to: params.get("to") ?? "",
  }));
  useEffect(() => {
    restoreContentScroll();
  }, []);

  const writable = actor === "owner" || actor === "editor";
  const query = params.get("query") ?? "";
  const statusFilter = params.get("status") ?? "all";
  const selectedId = params.get("selected") ?? "";
  const scopedItems = deliverables.filter(
    (item) =>
      (!campaignId || item.campaignId === campaignId) &&
      (actor !== "client" || item.status !== "draft"),
  );
  const matchesQuery = (item: Item) => {
    const needle = query.trim().toLowerCase();
    if (!needle) return true;
    const accounts = (item.editorial?.targets ?? []).flatMap((target) => {
      const account = state.socialAccounts.find((entry) => entry.id === target.accountId);
      return [target.boundHandle, account?.handle ?? "", account?.providerLabel ?? ""];
    });
    return [item.title, item.body, item.headline, item.channelLabel, item.owner, ...accounts]
      .join(" ")
      .toLowerCase()
      .includes(needle);
  };
  const matchesExtra = (item: Item) =>
    (!extraFilters.scope ||
      (extraFilters.scope === "standalone"
        ? !item.campaignId && !item.seriesId
        : extraFilters.scope === "series"
          ? !!item.seriesId
          : !!item.campaignId)) &&
    (!extraFilters.campaign ||
      (extraFilters.campaign === "single"
        ? !item.campaignId
        : extraFilters.campaign === "linked"
          ? !!item.campaignId
          : item.campaignId === extraFilters.campaign)) &&
    (!extraFilters.series || item.seriesId === extraFilters.series) &&
    (!extraFilters.owner || item.owner === extraFilters.owner) &&
    (!extraFilters.channel || item.channelLabel === extraFilters.channel) &&
    (!extraFilters.from || item.scheduledDate >= extraFilters.from) &&
    (!extraFilters.to || (!!item.scheduledDate && item.scheduledDate <= extraFilters.to));

  const filtered = scopedItems
    .filter((item) => {
      const matchStatus = statusFilter === "all" || item.status === statusFilter;
      return matchStatus && matchesQuery(item) && matchesExtra(item);
    })
    .sort(
      (a, b) =>
        (state.itemMeta?.[b.id]?.updatedAt ?? 0) - (state.itemMeta?.[a.id]?.updatedAt ?? 0),
    );
  const hasFilter =
    query.trim().length > 0 ||
    statusFilter !== "all" ||
    Object.values(extraFilters).some(Boolean);

  function setParam(key: string, value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  }
  function clearFilters() {
    const next = new URLSearchParams(params);
    next.delete("query");
    next.delete("status");
    for (const key of ["scope", "campaign", "series", "owner", "channel", "from", "to"])
      next.delete(key);
    setParams(next, { replace: true });
    setExtraFilters({
      scope: "",
      campaign: "",
      series: "",
      owner: "",
      channel: "",
      from: "",
      to: "",
    });
  }
  function openItem(item: Item) {
    rememberContentScroll();
    edit(item);
  }
  async function unlinkItem(item: Item) {
    const attempts = state.delivery.attempts.filter((attempt) => attempt.deliverableId === item.id);
    const activeAttempts = attempts.filter((attempt) =>
      ["queued", "processing", "accepted", "held", "unknown", "failed"].includes(attempt.status),
    );
    if (
      ["scheduled", "preloaded", "live", "published"].includes(item.status) ||
      activeAttempts.length > 0
    ) {
      toast.error(
        "Content has active delivery or scheduling work. Resolve that work before unlinking it.",
      );
      return;
    }
    const ok = await confirm({
      title: "Unlink content from campaign?",
      description:
        (item.title || "Untitled draft") +
        " keeps the same ID, edit history, comments and existing schedule. It becomes standalone and is never deleted. Delivery history is retained.",
      confirmLabel: "Unlink",
    });
    if (!ok) return;
    const result = await awaitChange(store.unlinkItemFromCampaign(item.id));
    if (result.ok) toast.success("Unlinked from campaign");
    else toast.error(result.error ?? "Could not unlink content.");
  }
  async function saveTemplate(item: Item) {
    const name = await prompt({
      title: "Save template",
      label: "Template name",
      defaultValue: item.title,
      confirmLabel: "Save",
    });
    if (
      name?.trim() &&
      mutate("Saved template · " + name, (d) => {
        d.library.templates.unshift({
          id: crypto.randomUUID(),
          name: name.trim(),
          format: item.format,
          body: item.body,
          headline: item.headline,
          mediaIds: item.editorial?.mediaIds,
        });
      })
    )
      toast.success("Template saved");
  }
  function card(item: Item) {
    return (
      <ContentCard
        key={item.id}
        state={state}
        item={item}
        selected={selectedId === item.id}
        items={scopedItems}
        writable={writable}
        onOpen={() => openItem(item)}
        onEdit={() => openItem(item)}
        onVariant={() => open("variant", item.id, { selected: item.id })}
        onCompare={() => open("compare", ideaKey(item))}
        onSaveTemplate={() => void saveTemplate(item)}
        onUnlink={campaignId ? () => void unlinkItem(item) : undefined}
      />
    );
  }

  const drafts = scopedItems
    .filter((item) => ["draft", "changes_requested"].includes(item.status))
    .sort(
      (a, b) =>
        (state.itemMeta?.[b.id]?.updatedAt ?? 0) - (state.itemMeta?.[a.id]?.updatedAt ?? 0),
    );
  const upcoming = scopedItems
    .filter((item) => ["approved", "scheduled"].includes(item.status))
    .sort((a, b) =>
      `${a.scheduledDate}T${a.scheduledTime}`.localeCompare(
        `${b.scheduledDate}T${b.scheduledTime}`,
      ),
    );
  const inReview = scopedItems.filter((item) => item.status === "needs_review");
  const published = scopedItems.filter((item) =>
    ["published", "live", "preloaded"].includes(item.status),
  );
  const attention = scopedItems
    .map((item) => ({ item, entries: attentionEntries(state, item) }))
    .filter((entry) => entry.entries.length > 0);
  const stats = [
    { label: "Drafts", value: drafts.length },
    { label: "In review", value: inReview.length },
    { label: "Upcoming", value: upcoming.length },
    { label: "Published", value: published.length },
  ];
  const timezone = workspaceTimezone(state, workspaceTimeZone);

  return (
    <div className="cs-content-view">
      {showHome ? (
        <>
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
              <span className="cs-muted">
                {attention.length
                  ? `${attention.length} item${attention.length === 1 ? "" : "s"}`
                  : "Clear"}
              </span>
            </div>
            {attention.length ? (
              <div className="cs-attention-list">
                {attention.slice(0, 5).map(({ item, entries }) => (
                  <Button
                    key={item.id}
                    type="button"
                    variant="ghost"
                    className="cs-attention-item h-auto whitespace-normal"
                    onClick={() => openItem(item)}
                  >
                    <span className="cs-attention-title">
                      {item.title || "Untitled draft"}
                    </span>
                    <span className="cs-attention-detail">{entries.join(" · ")}</span>
                  </Button>
                ))}
              </div>
            ) : (
              <p className="cs-muted">No items need attention.</p>
            )}
          </section>
        </>
      ) : null}

      <div className="cs-toolbar">
        <Input
          className="cs-input"
          type="search"
          value={query}
          onChange={(event) => setParam("query", event.target.value)}
          placeholder="Search content"
          aria-label="Search content"
        />
        <Select
          value={statusFilter}
          onValueChange={(value) => setParam("status", value === "all" ? "" : value)}
        >
          <SelectTrigger className="cs-select" aria-label="Filter content by status">
            <SelectValue placeholder="All statuses" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All statuses</SelectItem>
            {(Object.keys(STATUS_META) as Array<keyof typeof STATUS_META>).map((status) => (
              <SelectItem key={status} value={status}>
                {status === "needs_review"
                  ? "In review"
                  : status === "changes_requested"
                    ? "Changes requested"
                    : STATUS_META[status].label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {hasFilter ? (
          <Button type="button" variant="link" className="cs-link-btn h-auto" onClick={clearFilters}>
            Clear filters
          </Button>
        ) : null}
        {writable && scopedItems.length > 0 && campaignId ? (
          <Button size="sm" variant="outline" onClick={() => setAddExistingOpen(true)}>
            Add existing
          </Button>
        ) : null}
        {writable && scopedItems.length > 0 ? (
          <Button size="sm" onClick={() => create()}>
            Create content
          </Button>
        ) : null}
      </div>

      {showHome ? (
        <details className="cs-filter-details">
          <summary className="cursor-pointer text-xs text-muted-foreground">
            Filters · {filtered.length} items
          </summary>
          <div className="editorial-fields mt-3">
            {!campaign && (
              <label>
                Scope
                <Select
                  value={extraFilters.scope || "all"}
                  onValueChange={(value) =>
                    setExtraFilters({
                      ...extraFilters,
                      scope: value === "all" ? "" : value,
                    })
                  }
                >
                  <SelectTrigger aria-label="Scope">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All</SelectItem>
                    <SelectItem value="standalone">Standalone</SelectItem>
                    <SelectItem value="series">Series editions</SelectItem>
                    <SelectItem value="campaign">Campaign content</SelectItem>
                  </SelectContent>
                </Select>
              </label>
            )}
            {!campaign && (
              <label>
                Campaign
                <Select
                  value={extraFilters.campaign || "all"}
                  onValueChange={(value) =>
                    setExtraFilters({
                      ...extraFilters,
                      campaign: value === "all" ? "" : value,
                    })
                  }
                >
                  <SelectTrigger aria-label="Campaign">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All</SelectItem>
                    <SelectItem value="single">Standalone</SelectItem>
                    <SelectItem value="linked">Campaign content</SelectItem>
                    {state.campaigns.map((entry) => (
                      <SelectItem key={entry.id} value={entry.id}>
                        {entry.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </label>
            )}
            <label>
              Editorial series
              <Select
                value={extraFilters.series || "all"}
                onValueChange={(value) =>
                  setExtraFilters({
                    ...extraFilters,
                    series: value === "all" ? "" : value,
                  })
                }
              >
                <SelectTrigger aria-label="Editorial series">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All</SelectItem>
                  {series.map((entry) => (
                    <SelectItem key={entry.id} value={entry.id}>
                      {entry.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>
            <label>
              Channel
              <Select
                value={extraFilters.channel || "all"}
                onValueChange={(value) =>
                  setExtraFilters({
                    ...extraFilters,
                    channel: value === "all" ? "" : value,
                  })
                }
              >
                <SelectTrigger aria-label="Channel">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All</SelectItem>
                  {[...new Set(scopedItems.map((item) => item.channelLabel).filter(Boolean))].map(
                    (value) => (
                      <SelectItem key={value} value={value}>
                        {value}
                      </SelectItem>
                    ),
                  )}
                </SelectContent>
              </Select>
            </label>
            <label>
              Owner
              <Select
                value={extraFilters.owner || "all"}
                onValueChange={(value) =>
                  setExtraFilters({
                    ...extraFilters,
                    owner: value === "all" ? "" : value,
                  })
                }
              >
                <SelectTrigger aria-label="Owner">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All</SelectItem>
                  {[...new Set(scopedItems.map((item) => item.owner).filter(Boolean))].map(
                    (value) => (
                      <SelectItem key={value} value={value}>
                        {value}
                      </SelectItem>
                    ),
                  )}
                </SelectContent>
              </Select>
            </label>
            {(["from", "to"] as const).map((key) => (
              <label key={key} className="capitalize">
                {key}
                <Input
                  type="date"
                  value={extraFilters[key]}
                  onChange={(event) =>
                    setExtraFilters({ ...extraFilters, [key]: event.target.value })
                  }
                />
              </label>
            ))}
          </div>
        </details>
      ) : null}

      {scopedItems.length === 0 && !hasFilter ? (
        campaignId ? (
          <div className="cs-empty">
            <h3>No linked content yet</h3>
            <p>Add an existing draft or create new content.</p>
            {writable ? (
              <div className="flex flex-wrap items-center justify-center gap-2">
                <Button
                  type="button"
                  className="cs-btn h-auto"
                  onClick={() => setAddExistingOpen(true)}
                >
                  Add existing
                </Button>
                <Button type="button" className="cs-btn cs-btn-primary h-auto" onClick={() => create()}>
                  Create new
                </Button>
              </div>
            ) : null}
          </div>
        ) : (
          <ContentEmptyState
            title="No content yet"
            description="Start with a photo and caption. Choose accounts when ready."
            actionLabel={writable ? "Create content" : undefined}
            onAction={writable ? () => create() : undefined}
          />
        )
      ) : hasFilter ? (
        <section aria-label="Filtered content">
          <div className="cs-section-head">
            <h2>Content</h2>
            <span className="cs-muted">
              {filtered.length} result{filtered.length === 1 ? "" : "s"}
            </span>
          </div>
          {filtered.length ? (
            <div className="cs-card-grid">{filtered.map(card)}</div>
          ) : (
            <ContentEmptyState
              title="No matching content"
              description="Try a different search or status filter."
              actionLabel="Clear filters"
              onAction={clearFilters}
            />
          )}
        </section>
      ) : showHome ? (
        <>
          <section aria-label="Recent drafts">
            <div className="cs-section-head">
              <h2>Recent drafts</h2>
              <span className="cs-muted">
                {drafts.length} draft{drafts.length === 1 ? "" : "s"}
              </span>
            </div>
            {drafts.length ? (
              <div className="cs-card-grid">{drafts.map(card)}</div>
            ) : (
              <p className="cs-muted">No drafts yet.</p>
            )}
          </section>

          <section aria-label="Upcoming work">
            <div className="cs-section-head">
              <h2>Upcoming work</h2>
              <span className="cs-muted">
                {upcoming.length} scheduled or approved · {timezone}
              </span>
            </div>
            {upcoming.length ? (
              <div className="cs-upcoming-list">
                {upcoming.map((item) => {
                  const resolved = resolvedSocialTargets(state, item);
                  return (
                    <Button
                      key={item.id}
                      type="button"
                      variant="ghost"
                      className="cs-upcoming-item h-auto whitespace-normal"
                      onClick={() => openItem(item)}
                    >
                      <ContentThumb state={state} item={item} />
                      <span className="min-w-0 flex-1">
                        <span className="cs-card-title">
                          {item.title || "Untitled draft"}
                        </span>
                        <span className="cs-upcoming-meta">
                          {dayLabel(item.scheduledDate)} · {item.scheduledTime} {timezone} ·{" "}
                          {resolved
                            .map(
                              (entry) =>
                                entry.account?.handle ?? entry.target.boundHandle,
                            )
                            .join(", ") || item.channelLabel || "No accounts"}
                        </span>
                      </span>
                      <StatusPill state={state} item={item} />
                    </Button>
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
              <div className="cs-card-grid">{inReview.map(card)}</div>
            </section>
          ) : null}

          {published.length ? (
            <section aria-label="Published">
              <div className="cs-section-head">
                <h2>Published</h2>
                <span className="cs-muted">{published.length}</span>
              </div>
              <div className="cs-card-grid">{published.map(card)}</div>
            </section>
          ) : null}
        </>
      ) : (
        <div className="cs-card-grid">{filtered.map(card)}</div>
      )}

      {store.saveStatus === "failed" || store.saveStatus === "conflict" ? (
        <p className="cs-hint">
          Workspace changes are kept in this tab until storage is available.
        </p>
      ) : null}
      {campaignId && campaign && writable ? (
        <AddExistingToCampaignDialog
          campaign={campaign as MarketingCampaign}
          open={addExistingOpen}
          onClose={() => setAddExistingOpen(false)}
        />
      ) : null}
      {media.length === 0 && library.templates.length === 0 ? null : null}
    </div>
  );
}

function EditorialSeriesPanel({
  brandName,
  onDraftEdition,
}: {
  brandName: string;
  onDraftEdition: (seriesId: string, day?: string) => void;
}) {
  const { series, deliverables, campaigns, actor, now, createSeries, toggleSeries, workspaceTimeZone } =
    useMarketingStore();
  const writable = actor === "owner" || actor === "editor";
  const [openNew, setOpenNew] = useState(false);
  const [name, setName] = useState("");
  const [objective, setObjective] = useState("");
  const [format, setFormat] = useState<ChannelFormat>("social");
  const [channelLabel, setChannelLabel] = useState(CHANNEL_META.social.defaultChannel);
  const [cadenceDays, setCadenceDays] = useState(7);
  const [nextDate, setNextDate] = useState(() => dayAt(now + 3 * 86400000, workspaceTimeZone));
  const [scheduledTime, setScheduledTime] = useState("09:00");
  const [timezone, setTimezone] = useState(workspaceTimeZone);
  const [campaignId, setCampaignId] = useState("");

  function submitSeries() {
    if (!name.trim()) {
      toast.error("Enter a series name.");
      return;
    }
    const ok = createSeries({
      name: name.trim(),
      objective: objective.trim() || `Publish recurring ${name.trim()}`,
      format,
      channelLabel: channelLabel.trim() || CHANNEL_META[format].defaultChannel,
      account: brandName,
      owner: actor,
      cadenceDays: Math.max(1, cadenceDays),
      nextDate,
      scheduledTime,
      timezone: resolveTimeZone(timezone, workspaceTimeZone),
      campaignId: campaignId || null,
      active: true,
    });
    if (ok) {
      toast.success(`Created editorial series · ${name.trim()}`);
      setOpenNew(false);
      setName("");
      setObjective("");
    }
  }

  return (
    <div className="lab-section-stack">
      <div className="lab-glass-card flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-foreground">Editorial series</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Recurring content rhythms live independently of campaigns. Closing a campaign never ends
            an active series.
          </p>
        </div>
        {writable && (
          <Button size="sm" onClick={() => setOpenNew(true)}>
            New series
          </Button>
        )}
      </div>

      <div className="cs-series-grid grid gap-3 md:grid-cols-2">
        {series.map((s) => {
          const editions = deliverables.filter((d) => d.seriesId === s.id);
          const linked = campaigns.find((c) => c.id === s.campaignId);
          return (
            <article key={s.id} className="lab-glass-card cs-series-card flex flex-col justify-between gap-3">
              <div className="space-y-2">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <ChannelFormatIcon format={s.format} className="size-4 shrink-0" />
                    <h2 className="text-sm font-semibold text-foreground">{s.name}</h2>
                  </div>
                  <LabPill tone={s.active ? "success" : "neutral"}>
                    {s.active ? "Active" : "Paused"}
                  </LabPill>
                </div>
                <p className="text-xs text-muted-foreground">{s.objective}</p>
                <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                  <span>{s.channelLabel}</span>
                  <span>Every {s.cadenceDays}d</span>
                  <span>
                    Next: {dayLabel(s.nextDate)} {s.scheduledTime}
                  </span>
                  <span>
                    {editions.length} edition{editions.length === 1 ? "" : "s"}
                  </span>
                </div>
                <div className="text-[11px] text-muted-foreground">
                  {linked ? (
                    <>
                      Linked campaign: <strong className="text-foreground">{linked.name}</strong>{" "}
                      ({linked.status === "completed" ? "Closed · series stays active" : linked.status})
                    </>
                  ) : (
                    "Independent · No campaign required"
                  )}
                </div>
              </div>
              {writable && (
                <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      if (toggleSeries(s.id)) {
                        toast.info(s.active ? `Paused ${s.name}` : `Resumed ${s.name}`);
                      }
                    }}
                  >
                    {s.active ? "Pause" : "Resume"}
                  </Button>
                  <Button size="sm" onClick={() => onDraftEdition(s.id, s.nextDate)}>
                    Draft edition
                  </Button>
                </div>
              )}
            </article>
          );
        })}
        {!series.length && (
          <div className="lab-glass-card text-sm text-muted-foreground">
            No editorial series yet. Create one for recurring content like a weekly menu or
            newsletter.
          </div>
        )}
      </div>

      <Dialog open={openNew} onOpenChange={setOpenNew}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>New editorial series</DialogTitle>
            <DialogDescription>
              Schedule a recurring content rhythm without creating a campaign.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 text-xs sm:grid-cols-2">
            <label className="grid gap-1 sm:col-span-2">
              Series name
              <Input
                placeholder="e.g. Monday Menu"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <label className="grid gap-1 sm:col-span-2">
              Objective
              <Input
                placeholder="e.g. Publish weekly specials to social"
                value={objective}
                onChange={(e) => setObjective(e.target.value)}
              />
            </label>
            <label className="grid gap-1">
              Format
              <Select
                value={format}
                onValueChange={(value) => {
                  const f = value as ChannelFormat;
                  setFormat(f);
                  setChannelLabel(CHANNEL_META[f].defaultChannel);
                }}
              >
                <SelectTrigger
                  className="h-9 rounded-md border bg-background px-2 text-xs"
                  aria-label="Format"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(CHANNEL_META) as ChannelFormat[]).map((f) => (
                    <SelectItem key={f} value={f}>
                      {CHANNEL_META[f].label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>
            <label className="grid gap-1">
              Channels / destinations
              <Input
                value={channelLabel}
                onChange={(e) => setChannelLabel(e.target.value)}
              />
            </label>
            <label className="grid gap-1">
              Cadence (days)
              <Input
                type="number"
                min={1}
                value={cadenceDays}
                onChange={(e) => setCadenceDays(Number(e.target.value) || 7)}
              />
            </label>
            <label className="grid gap-1">
              Next edition date
              <Input
                type="date"
                value={nextDate}
                onChange={(e) => setNextDate(e.target.value)}
              />
            </label>
            <label className="grid gap-1">
              Time ({timezone})
              <Input
                type="time"
                value={scheduledTime}
                onChange={(e) => setScheduledTime(e.target.value)}
              />
            </label>
            <label className="grid gap-1">
              Timezone
              <Select value={timezone} onValueChange={setTimezone}>
                <SelectTrigger
                  className="h-9 rounded-md border bg-background px-2 text-xs"
                  aria-label="Series timezone"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {availableTimeZones(workspaceTimeZone, timezone).map((zone) => (
                    <SelectItem key={zone} value={zone}>
                      {zone}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>
            <label className="grid gap-1">
              Optional campaign link
              <Select
                value={campaignId || "none"}
                onValueChange={(value) => setCampaignId(value === "none" ? "" : value)}
              >
                <SelectTrigger
                  className="h-9 rounded-md border bg-background px-2 text-xs"
                  aria-label="Optional campaign link"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Independent (no campaign)</SelectItem>
                  {campaigns
                    .filter((c) => c.status !== "completed")
                    .map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.name}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </label>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setOpenNew(false)}>
              Cancel
            </Button>
            <Button onClick={submitSeries}>Create series</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function CalendarContent({
  items,
  initialFilters,
  open,
  create,
  draftSeries,
}: {
  items: Item[];
  initialFilters: Record<string, string>;
  open: (item: Item) => void;
  create: (day?: string) => void;
  draftSeries: (seriesId: string, day?: string) => void;
}) {
  const [filters, setFilters] = useState<Record<string, string>>(initialFilters);
  const visible = items.filter(
    (i) =>
      [i.title, i.body, i.headline, i.channelLabel]
        .join(" ")
        .toLowerCase()
        .includes(filters.query?.toLowerCase() ?? "") &&
      (!filters.scope ||
        (filters.scope === "standalone"
          ? !i.campaignId && !i.seriesId
          : filters.scope === "series"
            ? !!i.seriesId
            : !!i.campaignId)) &&
      (!filters.status || filters.status === i.status),
  );
  return (
    <div className="lab-section-stack">
      <div className="lab-glass-card space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <Input
            className="min-w-0 flex-1 basis-44"
            type="search"
            aria-label="Search content"
            placeholder="Search content"
            value={filters.query ?? ""}
            onChange={(e) => setFilters({ ...filters, query: e.target.value })}
          />
          {Object.values(filters).some(Boolean) && (
            <Button size="sm" variant="ghost" onClick={() => setFilters({})}>
              Clear
            </Button>
          )}
        </div>
      </div>
      <EditorialCalendar
        items={visible}
        open={open}
        create={create}
        draftSeries={draftSeries}
      />
    </div>
  );
}

export function ContentList({ campaignId, calendar = false, brandName, onQuickDone, onOpenPublish, embedded = false }: Props) {
  const { campaigns, deliverables, series, actor, library, liveLoading } = useMarketingStore();
  const { params, setParams, open, create, edit, draftSeries } = useContentActions();
  const campaign = campaigns.find((c) => c.id === campaignId);
  const items = deliverables.filter(
    (i) =>
      (!campaignId || i.campaignId === campaignId) && (actor !== "client" || i.status !== "draft"),
  );
  const original = items.find((i) => i.id === params.get("edit"));
  const variant = items.find((i) => i.id === params.get("variant"));
  const draftingSeries = series.find((s) => s.id === params.get("series"));
  const template = params.get("template")
    ? library.templates.find((entry) => entry.id === params.get("template"))
    : undefined;
  const missingEdit = params.has("edit") && !original;
  const missingVariant = params.has("variant") && !variant;
  const missingSeries = params.has("series") && !draftingSeries;
  const missingTemplate = params.has("template") && !template;
  const editing =
    params.has("create") ||
    params.has("series") ||
    !!original ||
    !!variant ||
    params.has("template");
  const sessionRef = useRef<{ active: boolean; key: string }>({ active: false, key: "" });
  if (editing) {
    if (!sessionRef.current.active || !sessionRef.current.key) {
      sessionRef.current = {
        active: true,
        key:
          original?.id
            ? `edit:${original.id}`
            : variant?.id
              ? `variant:${variant.id}`
              : `new:${params.toString()}:${actor}`,
      };
    }
  } else if (sessionRef.current.active) {
    sessionRef.current = { active: false, key: "" };
  }
  const composerKey = sessionRef.current.key;
  const back = () => open("", "");
  function handleDraftCreated(id: string) {
    const next = new URLSearchParams(params);
    next.delete("create");
    next.delete("format");
    next.set("edit", id);
    next.set("selected", id);
    setParams(next, { replace: true });
  }
  const shell = (node: React.ReactNode) =>
    embedded ? <>{node}</> : <div className="cs-page cs-embedded">{node}</div>;

  if (missingEdit || missingVariant || missingSeries || missingTemplate) {
    if (liveLoading) {
      return shell(
        <div className="cs-view">
          <p className="cs-muted" role="status">
            Loading content…
          </p>
        </div>,
      );
    }
    return shell(
      <div className="cs-view">
        <div className="cs-unavailable" role="alert">
          <h2>Content unavailable</h2>
          <p>
            This content is no longer available or belongs to another workspace.
          </p>
          <Button variant="outline" onClick={back}>
            Back
          </Button>
        </div>
      </div>,
    );
  }
  if (
    campaign?.mode === "quick_send" &&
    items.length === 1 &&
    !params.has("edit") &&
    !params.has("create") &&
    !params.has("variant") &&
    !params.has("template") &&
    !params.has("series")
  )
    return shell(
      <SharedComposer
        key={items[0].id}
        brandName={brandName ?? campaign.name}
        campaign={campaign}
        editingDeliverable={items[0]}
        onDone={onQuickDone ?? back}
        onCancel={back}
      />,
    );
  if (editing)
    return shell(
      <SharedComposer
        key={composerKey}
        brandName={brandName ?? campaign?.name ?? "Workspace"}
        campaign={campaign}
        initialFormat={
          params.get("format") === "social" ? "social" : draftingSeries?.format
        }
        initialSeriesId={draftingSeries?.id}
        initialDate={params.get("create") || draftingSeries?.nextDate || undefined}
        variant={variant}
        templateId={template?.id}
        editingDeliverable={original}
        onDone={back}
        onCancel={back}
        onOpenPublish={onOpenPublish}
        onDraftCreated={handleDraftCreated}
      />,
    );
  if (params.has("compare"))
    return shell(
      <VariantComparison
        ideaId={params.get("compare") ?? ""}
        onBack={back}
        onEdit={(item) => edit(item)}
      />,
    );
  if (calendar)
    return shell(
      <CalendarContent
        items={items}
        initialFilters={{
          status: params.get("status") ?? "",
          scope: params.get("scope") ?? "",
        }}
        open={edit}
        create={create}
        draftSeries={(sId, day) => draftSeries(sId, day)}
      />,
    );
  return shell(<AllContent campaignId={campaignId} campaign={campaign} showHome={!campaignId} />);
}

function ViewHead({
  title,
  workspaceName,
  context,
  state,
  timezone,
}: {
  title?: string;
  workspaceName: string;
  context: MarketingWorkspaceContext;
  state: LabState;
  timezone: string;
}) {
  return (
    <div className="cs-view-head">
      <div>
        <h2 className="cs-workspace-name">{title ?? workspaceName}</h2>
        <p className="cs-muted">
          {workspaceProductLabel(state, context)} · Content Studio
          {title ? ` · ${workspaceName}` : ""} · {timezone}
          {" · "}
          <span className="cs-time">{fixtureTimeLabel(state, timezone)}</span>
        </p>
      </div>
    </div>
  );
}

function SimulatedDeliveryQueue({
  state,
  timezone,
  onOpen,
  isLiveMode = false,
}: {
  state: LabState;
  timezone: string;
  onOpen: (item: Item) => void;
  isLiveMode?: boolean;
}) {
  const priority = (status: string) =>
    status === "failed" || status === "unknown"
      ? 0
      : status === "held"
        ? 1
        : status === "processing"
          ? 2
          : status === "queued"
            ? 3
            : 4;
  const attempts = [...state.delivery.attempts].sort(
    (a, b) => priority(a.status) - priority(b.status) || b.due - a.due,
  );
  const upcoming = attempts.filter((attempt) =>
    ["queued", "processing", "held"].includes(attempt.status),
  );
  const history = attempts.filter(
    (attempt) => !["queued", "processing", "held"].includes(attempt.status),
  );
  function renderAttempt(attempt: (typeof attempts)[number]) {
    const item = state.deliverables.find((entry) => entry.id === attempt.deliverableId);
    const lastHistory = attempt.history.at(-1);
    const label =
      attempt.status === "queued"
        ? "Scheduled"
        : attempt.status === "processing"
          ? "Processing"
          : attempt.status === "accepted"
            ? "Accepted"
            : ["published", "delivered", "completed", "exported"].includes(attempt.status)
              ? "Confirmed"
              : attempt.status === "unknown"
                ? "Uncertain"
                : attempt.status;
    return (
      <article key={attempt.id} className="cs-publish-row">
        <div className="min-w-0 flex-1">
          <div className="cs-card-title-row">
            <Button
              type="button"
              variant="ghost"
              className="cs-card-title cs-title-button h-auto whitespace-normal"
              onClick={() => item && onOpen(item)}
            >
              {item?.title || "Untitled draft"}
            </Button>
            <span
              className={
                "cs-pill " +
                (label === "Confirmed"
                  ? "cs-pill-success"
                  : ["Scheduled", "Processing", "Accepted"].includes(label)
                    ? "cs-pill-info"
                    : "cs-pill-warning")
              }
            >
              {label}
            </span>
          </div>
          <div className="cs-card-meta">
            <span>{attempt.destination}</span>
            <span>
              {new Intl.DateTimeFormat("en-GB", {
                timeZone: resolveTimeZone(timezone, "Africa/Johannesburg"),
                weekday: "short",
                day: "numeric",
                month: "short",
                hour: "2-digit",
                minute: "2-digit",
                hourCycle: "h23",
              }).format(attempt.due)}
            </span>
            <span>{timezone}</span>
          </div>
          {lastHistory ? (
            <div className="cs-hint">
              {lastHistory.reason}
              {attempt.providerRef
                ? isLiveMode
                  ? ` · ${attempt.providerRef}`
                  : ` · ${attempt.providerRef} (simulated receipt, not provider-confirmed)`
                : ""}
            </div>
          ) : null}
        </div>
      </article>
    );
  }
  return (
    <>
      <section>
        <div className="cs-section-head">
          <h2>Upcoming</h2>
          <span className="cs-muted">{upcoming.length}</span>
        </div>
        {upcoming.length ? (
          <div className="cs-publish-list">{upcoming.map(renderAttempt)}</div>
        ) : (
          <ContentEmptyState
            title="No scheduled deliveries"
            description="Approve content and schedule it to see it here."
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
          <p className="cs-muted">
            {isLiveMode ? "No deliveries yet." : "No simulated deliveries yet."}
          </p>
        )}
      </section>
    </>
  );
}

export function ContentWorkspace({ context }: { context: MarketingWorkspaceContext }) {
  const store = useMarketingStore();
  const { state, actor, deliverables, series, library, problem, workspaceTimeZone } = store;
  const { params, setParams, open, create, edit, draftSeries, createSocial } = useContentActions();
  const editing = ["edit", "create", "variant", "template", "series"].some((key) =>
    params.has(key),
  );
  const rawRequested = params.get("view") ?? "content";
  const requested =
    rawRequested === "overview" ||
    rawRequested === "studio" ||
    rawRequested === "history"
      ? "content"
      : rawRequested;
  const view = editing
    ? "content"
    : requested === "templates"
      ? "library"
      : requested === "publish"
        ? "publish"
        : requested === "content" ||
            requested === "calendar" ||
            requested === "series" ||
            requested === "reviews" ||
            requested === "library"
          ? requested
          : "content";
  const tabs = [
    "All content",
    "Calendar",
    "Series",
    "Reviews",
    "Library",
    ...(["owner", "editor"].includes(actor) ? ["Publishing"] : []),
  ];
  const pending = deliverables.filter((i) => i.status === "needs_review");
  const activeSeriesCount = series.filter((s) => s.active).length;
  const writable = ["owner", "editor"].includes(actor);
  const timezone = workspaceTimezone(state, workspaceTimeZone);
  const workspaceName = workspaceDisplayName(state, context);
  const incompatible =
    !!problem && /storage unavailable or incompatible/i.test(problem);
  const [viewHeader] = useState(() => ({
    title:
      view === "calendar"
        ? "Calendar"
        : view === "series"
          ? "Series"
          : view === "reviews"
            ? "Reviews"
            : view === "library"
              ? "Library"
              : view === "publish"
                ? "Publishing"
                : undefined,
  }));
  function href(name: string, extra?: Record<string, string>) {
    const next = new URLSearchParams();
    const tabKey =
      name === "all content" || name === "content"
        ? "content"
        : name === "publishing" || name === "publish"
          ? "publish"
          : name;
    next.set("view", tabKey);
    if (["publish", "reviews"].includes(tabKey)) {
      for (const key of PUBLISH_FILTER_KEYS) {
        const value = params.get(key);
        if (value) next.set(key, value);
      }
    }
    if (["content", "calendar"].includes(tabKey)) {
      for (const key of ["query", "scope", "campaign", "series", "owner", "channel", "from", "to", "selected"]) {
        // "series" is also the draft-series editor param; do not carry it out of the editor.
        if (key === "series" && editing) continue;
        const value = params.get(key);
        if (value) next.set(key, value);
      }
      const status = params.get("status");
      if (status && status in STATUS_META) next.set("status", status);
    }
    if (extra) {
      for (const [key, value] of Object.entries(extra)) {
        if (value) next.set(key, value);
      }
    }
    return context.contentHref + "?" + next.toString();
  }
  function openPublishFromComposer() {
    const next = new URLSearchParams();
    next.set("view", "publish");
    setParams(next);
  }
  function openItem(item: Item) {
    rememberContentScroll();
    edit(item);
  }
  const monthLabel = (() => {
    const [year, month] = dayAt(state.now, timezone).split("-").map(Number);
    return new Intl.DateTimeFormat("en-GB", {
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    }).format(new Date(Date.UTC(year, month - 1, 1)));
  })();
  const reviewable = deliverables.some((item) => socialCanReview(state, item));
  const reviewer = state.workspaceMeta?.reviewerName || "Reviewer";
  const clientReviewPolicy =
    state.library.policy === "client" ||
    (state.library.policy === "internal_client" &&
      deliverables.some(
        (item) =>
          item.status === "needs_review" &&
          currentReviewStage(state.library.policy, item) === "client",
      ));
  const reviewContext = clientReviewPolicy
    ? `Client review · ${reviewer}`
    : `Internal review · ${reviewer}`;

  const body = incompatible ? (
    <div className="cs-view">
      <div className="cs-unavailable" role="alert">
        <h2>Workspace data unavailable</h2>
        <p>{problem}</p>
        <Button variant="outline" onClick={() => store.replace(false)}>
          Reload saved data
        </Button>
      </div>
    </div>
  ) : view === "content" && editing ? (
    <ContentList
      embedded
      brandName={workspaceName}
      onOpenPublish={openPublishFromComposer}
    />
  ) : view === "content" ? (
    <div className="cs-view">
      <ViewHead
        workspaceName={workspaceName}
        context={context}
        state={state}
        timezone={timezone}
      />
      {context.product === "agency" ? (
        <AgencyCommitmentsSection state={state} context={context} compact />
      ) : null}
      <ContentList embedded brandName={workspaceName} onOpenPublish={openPublishFromComposer} />
    </div>
  ) : view === "calendar" ? (
    <div className="cs-view">
      <ViewHead
        title="Calendar"
        workspaceName={workspaceName}
        context={context}
        state={state}
        timezone={timezone}
      />
      <p className="cs-muted">
        {monthLabel} · {timezone}
      </p>
      <ContentList
        embedded
        brandName={workspaceName}
        calendar
        onOpenPublish={openPublishFromComposer}
      />
    </div>
  ) : view === "series" ? (
    <div className="cs-view">
      <ViewHead
        title="Series"
        workspaceName={workspaceName}
        context={context}
        state={state}
        timezone={timezone}
      />
      <p className="cs-muted">Recurring content rhythms · {timezone}</p>
      <EditorialSeriesPanel
        brandName={workspaceName}
        onDraftEdition={(sId, day) => draftSeries(sId, day)}
      />
    </div>
  ) : view === "reviews" ? (
    <div className="cs-view">
      <div className="cs-view-head">
        <div>
          <h2 className="cs-workspace-name">Reviews</h2>
          <p className="cs-muted">
            {reviewContext}
            {reviewable ? "" : " · review permission required"}
          </p>
        </div>
      </div>
      <ReviewQueue />
    </div>
  ) : actor === "client" && (view === "library" || view === "publish") ? (
    <div className="cs-view">
      <div className="cs-denied" role="alert">
        <h2>Access denied</h2>
        <p>Client reviewers can preview and approve submitted content only.</p>
        <Button asChild variant="default" size="sm">
          <Link to={href("reviews")}>Go to Reviews</Link>
        </Button>
      </div>
    </div>
  ) : view === "library" ? (
    actor === "client" ? (
      <div className="cs-view">
        <div className="cs-denied" role="alert">
          <h2>Access denied</h2>
          <p>Client reviewers can preview and approve submitted content only.</p>
          <Button asChild variant="default" size="sm">
            <Link to={href("reviews")}>Go to Reviews</Link>
          </Button>
        </div>
      </div>
    ) : (
      <div className="cs-view">
        <ViewHead
          title="Library"
          workspaceName={workspaceName}
          context={context}
          state={state}
          timezone={timezone}
        />
        <EditorialLibrary
          templates={rawRequested === "templates"}
          useTemplate={(id) => open("template", id)}
        />
      </div>
    )
  ) : (
    <div className="cs-view">
      <ViewHead
        title="Publishing"
        workspaceName={workspaceName}
        context={context}
        state={state}
        timezone={timezone}
      />
      <p className="cs-muted">
        {store.isLiveMode
          ? `Live delivery queue · ${timezone}`
          : `Simulated delivery queue · ${timezone} · all receipts are simulated, not provider-confirmed`}
      </p>
      <SimulatedDeliveryQueue
        state={state}
        timezone={timezone}
        onOpen={openItem}
        isLiveMode={store.isLiveMode}
      />
      <ContentPublishQueue context={context} />
    </div>
  );

  return (
    <LabPageLayout>
      <LabPage
        className="cs-content-page"
        title="Content Studio"
        description={
          context.product === "agency" ? `${context.workspaceName} · Retainer content` : undefined
        }
        actions={
          writable && !editing ? (
            <Button size="sm" onClick={() => createSocial()}>
              New content
            </Button>
          ) : null
        }
      >
        <nav className="lab-content-nav" role="tablist">
          {tabs.map((tab) => {
            const active =
              tab === "All content"
                ? view === "content"
                : tab.toLowerCase() === view ||
                  (tab === "Publishing" && view === "publish");
            const key =
              tab === "All content"
                ? "content"
                : tab === "Publishing"
                  ? "publish"
                  : tab.toLowerCase();
            return (
              <Link
                key={tab}
                role="tab"
                aria-selected={active}
                className={active ? "is-active" : ""}
                to={href(key)}
              >
                {tab}
                {tab === "Reviews" && pending.length ? " · " + pending.length : ""}
                {tab === "Series" && activeSeriesCount ? " · " + activeSeriesCount : ""}
              </Link>
            );
          })}
        </nav>
        <div className="cs-page cs-embedded">
          {body}
          {problem && !incompatible ? (
            <div className="cs-alert cs-alert-warning" role="alert">
              {problem}
            </div>
          ) : null}
        </div>
      </LabPage>
    </LabPageLayout>
  );
}
