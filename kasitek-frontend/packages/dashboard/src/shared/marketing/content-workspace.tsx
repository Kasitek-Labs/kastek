import { useState } from "react";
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
import { useConfirmationDialog } from "@kasitek-labs/ui/confirmation-provider";
import { Plus } from "@/shared/icons";
import {
  LabPage,
  LabPageLayout,
  LabPill,
  LabStatGrid,
  LabStatCard,
} from "@/shared/components/lab-page";
import { useMarketingStore } from "./marketing-store";
import { useAgentsStore } from "../agents/agents-store";
import { agentDetailPath } from "../agents/routes";
import { CHANNEL_META, STATUS_META } from "./marketing-fixtures";
import { SharedComposer, ChannelFormatIcon } from "./shared-composer";
import { EditorialLibrary } from "./editorial-library";
import { EditorialCalendar } from "./editorial-calendar";
import { ReviewQueue, History } from "./editorial-reviews";
import { assetUrl, canEdit, dayLabel } from "./editorial";
import { dayAt } from "./lab-state";
import { availableTimeZones, resolveTimeZone } from "../lib/timezone";
import { AgencyCommitmentsSection } from "./agency-commitments";
import {
  ContentNeedsAttention,
  ContentPublishQueue,
  PUBLISH_FILTER_KEYS,
} from "./content-publish-queue";
import { ideaKey, VariantComparison, variantsForIdea } from "./content-variants";
import type {
  ChannelFormat,
  MarketingDeliverable as Item,
  MarketingWorkspaceContext,
} from "./marketing-types";
export { ReviewQueue };

type Props = {
  campaignId?: string;
  calendar?: boolean;
  brandName?: string;
  onQuickDone?: () => void;
};

function useContentActions() {
  const [params, set] = useSearchParams();
  function open(key: string, value: string, extra?: Record<string, string>) {
    const next = new URLSearchParams(params);
    for (const k of ["edit", "create", "variant", "template", "series", "compare"]) next.delete(k);
    if (key) next.set(key, value);
    if (extra) {
      for (const [ek, ev] of Object.entries(extra)) {
        if (ev) next.set(ek, ev);
      }
    }
    set(next);
  }
  return {
    params,
    open,
    edit: (i: Item) => open("edit", i.id),
    create: (day = "") => open("create", day),
    draftSeries: (seriesId: string, day = "") => open("series", seriesId, day ? { create: day } : undefined),
  };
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
            <Plus />
            New series
          </Button>
        )}
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        {series.map((s) => {
          const editions = deliverables.filter((d) => d.seriesId === s.id);
          const linked = campaigns.find((c) => c.id === s.campaignId);
          return (
            <div key={s.id} className="lab-glass-card flex flex-col justify-between gap-3">
              <div className="space-y-2">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <ChannelFormatIcon format={s.format} className="size-4 shrink-0" />
                    <strong className="text-sm text-foreground">{s.name}</strong>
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
                  <span>{editions.length} edition{editions.length === 1 ? "" : "s"}</span>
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
                    Draft next edition
                  </Button>
                </div>
              )}
            </div>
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
              <select
                className="h-9 rounded-md border bg-background px-2 text-xs"
                value={format}
                onChange={(e) => {
                  const f = e.target.value as ChannelFormat;
                  setFormat(f);
                  setChannelLabel(CHANNEL_META[f].defaultChannel);
                }}
              >
                {(Object.keys(CHANNEL_META) as ChannelFormat[]).map((f) => (
                  <option key={f} value={f}>
                    {CHANNEL_META[f].label}
                  </option>
                ))}
              </select>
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
              <select
                className="h-9 rounded-md border bg-background px-2 text-xs"
                aria-label="Series timezone"
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
              >
                {availableTimeZones(workspaceTimeZone, timezone).map((zone) => (
                  <option key={zone} value={zone}>
                    {zone}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1">
              Optional campaign link
              <select
                className="h-9 rounded-md border bg-background px-2 text-xs"
                value={campaignId}
                onChange={(e) => setCampaignId(e.target.value)}
              >
                <option value="">Independent (no campaign)</option>
                {campaigns
                  .filter((c) => c.status !== "completed")
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
              </select>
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

export function ContentList({ campaignId, calendar = false, brandName, onQuickDone }: Props) {
  const { campaigns, deliverables, series, library, actor, media, mutate, delivery } =
    useMarketingStore();
  const agents = useAgentsStore();
  const { params, open, create, edit, draftSeries } = useContentActions();
  const [filters, setFilters] = useState<Record<string, string>>(() => ({
    status: params.get("status") ?? "",
    scope: params.get("scope") ?? "",
  }));
  const { prompt } = useConfirmationDialog();
  const writable = actor === "owner" || actor === "editor";
  const campaign = campaigns.find((c) => c.id === campaignId);
  const items = deliverables.filter(
    (i) =>
      (!campaignId || i.campaignId === campaignId) && (actor !== "client" || i.status !== "draft"),
  );
  const original = items.find((i) => i.id === params.get("edit"));
  const variant = items.find((i) => i.id === params.get("variant"));
  const draftingSeries = series.find((s) => s.id === params.get("series"));
  const back = () => open("", "");
  if ((params.has("edit") && !original) || (params.has("variant") && !variant))
    return (
      <div className="lab-glass-card">
        Content unavailable{" "}
        <Button variant="outline" onClick={back}>
          Back
        </Button>
      </div>
    );
  if (
    campaign?.mode === "quick_send" &&
    items.length === 1 &&
    !params.has("edit") &&
    !params.has("create") &&
    !params.has("variant") &&
    !params.has("template") &&
    !params.has("series")
  )
    return (
      <SharedComposer
        key={items[0].id}
        brandName={brandName ?? campaign.name}
        campaign={campaign}
        editingDeliverable={items[0]}
        onDone={onQuickDone ?? back}
        onCancel={back}
      />
    );
  if (
    params.has("create") ||
    params.has("series") ||
    original ||
    variant ||
    params.has("template")
  )
    return (
      <SharedComposer
        key={params.toString() + actor}
        brandName={brandName ?? campaign?.name ?? "Workspace"}
        campaign={campaign}
        initialFormat={draftingSeries?.format}
        initialSeriesId={draftingSeries?.id}
        initialDate={params.get("create") || draftingSeries?.nextDate || undefined}
        variant={variant}
        templateId={params.get("template") ?? undefined}
        editingDeliverable={original}
        onDone={back}
        onCancel={back}
      />
    );
  if (params.has("compare"))
    return (
      <VariantComparison
        ideaId={params.get("compare") ?? ""}
        onBack={back}
        onEdit={(item) => edit(item)}
      />
    );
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
      (!filters.campaign ||
        (filters.campaign === "single"
          ? !i.campaignId
          : filters.campaign === "linked"
            ? !!i.campaignId
            : i.campaignId === filters.campaign)) &&
      (!filters.series || i.seriesId === filters.series) &&
      (!filters.owner || filters.owner === i.owner) &&
      (!filters.status || filters.status === i.status) &&
      (!filters.channel || i.channelLabel === filters.channel) &&
      (!filters.from || i.scheduledDate >= filters.from) &&
      (!filters.to || (!!i.scheduledDate && i.scheduledDate <= filters.to)),
  );
  function filter(key: string, name: string, options: string[][]) {
    return (
      <label>
        {name}
        <select
          value={filters[key] ?? ""}
          onChange={(e) => setFilters({ ...filters, [key]: e.target.value })}
        >
          <option value="">All</option>
          {options.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
    );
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
          {campaign && writable && (
            <Button size="sm" onClick={() => create()}>
              <Plus />
              Create content
            </Button>
          )}
        </div>
        <details>
          <summary className="cursor-pointer text-sm font-medium">
            Filters · {visible.length} items
          </summary>
          <div className="editorial-fields mt-3">
            {!campaign &&
              filter("scope", "Scope", [
                ["standalone", "Standalone"],
                ["series", "Series editions"],
                ["campaign", "Campaign content"],
              ])}
            {!campaign &&
              filter("campaign", "Campaign", [
                ["single", "Standalone"],
                ["linked", "Campaign content"],
                ...campaigns.map((c) => [c.id, c.name]),
              ])}
            {filter(
              "series",
              "Editorial series",
              series.map((s) => [s.id, s.name]),
            )}
            {filter(
              "status",
              "Status",
              Object.entries(STATUS_META).map(([k, v]) => [k, v.label]),
            )}
            {filter(
              "channel",
              "Channel",
              [...new Set(items.map((i) => i.channelLabel))].map((v) => [v, v]),
            )}
            {filter(
              "owner",
              "Owner",
              [...new Set(items.map((i) => i.owner))].map((v) => [v, v]),
            )}
            {["from", "to"].map((key) => (
              <label key={key} className="capitalize">
                {key}
                <Input
                  type="date"
                  value={filters[key] ?? ""}
                  onChange={(e) => setFilters({ ...filters, [key]: e.target.value })}
                />
              </label>
            ))}
          </div>
        </details>
      </div>
      {calendar ? (
        <EditorialCalendar
          items={visible}
          open={edit}
          create={create}
          draftSeries={(sId, day) => draftSeries(sId, day)}
        />
      ) : !visible.length ? (
        <div className="lab-glass-card space-y-3">
          <p className="text-sm text-muted-foreground">No content matches these filters.</p>
          {writable && (
            <Button size="sm" onClick={() => create()}>
              Create content
            </Button>
          )}
        </div>
      ) : (
        <div className="lab-glass-card divide-y">
          {visible.map((i) => {
            const cover = media.find((m) => m.id === i.editorial?.mediaIds?.[0]);
            const thumb = cover ? assetUrl(cover, library) : i.thumbnail;
            const parent = campaigns.find((c) => c.id === i.campaignId);
            const parentSeries = series.find((s) => s.id === i.seriesId);
            const attempts = delivery.attempts.filter((a) => a.deliverableId === i.id);
            const variants = variantsForIdea(i, items);
            const versions = variants.filter((d) => d.id !== i.id);
            return (
              <div key={i.id}>
                <div className="editorial-row">
                  {thumb && !thumb.startsWith("data:video") ? (
                    <img src={thumb} alt="" className="size-12 shrink-0 rounded-lg object-cover" />
                  ) : (
                    <span className="grid size-12 shrink-0 place-items-center rounded-lg bg-muted">
                      <ChannelFormatIcon format={i.format} />
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <button
                      type="button"
                      className="text-left font-medium hover:underline"
                      onClick={() => edit(i)}
                    >
                      {i.title}
                    </button>
                    <p className="text-xs text-muted-foreground">
                      {i.channelLabel} ·{" "}
                      {parent
                        ? parent.name
                        : parentSeries
                          ? `Series: ${parentSeries.name}`
                          : "Standalone"}{" "}
                      · v{i.version}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {dayLabel(i.scheduledDate)} {i.scheduledDate && i.scheduledTime} · {i.owner}
                    </p>
                    {i.sourceAgent ? (
                      <p className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px]">
                        <LabPill tone="info">AI draft · {i.sourceAgent.agentName}</LabPill>
                        <Link
                          to={`${agentDetailPath(agents.scope, i.sourceAgent.agentId)}?tab=activity&run=${encodeURIComponent(i.sourceAgent.runId)}`}
                          className="font-medium text-primary hover:underline"
                        >
                          View agent run →
                        </Link>
                      </p>
                    ) : null}
                  </div>
                  <LabPill tone={STATUS_META[i.status].tone}>{STATUS_META[i.status].label}</LabPill>
                  <div className="flex flex-wrap gap-1">
                    {variants.length > 1 && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => open("compare", ideaKey(i))}
                      >
                        Compare variants
                      </Button>
                    )}
                    {writable && (
                      <>
                        <Button size="sm" variant="ghost" onClick={() => open("variant", i.id)}>
                          Repurpose
                        </Button>
                        {i.format !== "whatsapp" && (
                          <Button size="sm" variant="ghost" onClick={() => saveTemplate(i)}>
                            Save template
                          </Button>
                        )}
                      </>
                    )}
                    <Button size="sm" variant="outline" onClick={() => edit(i)}>
                      {writable && canEdit(i) ? "Edit" : "Preview"}
                    </Button>
                  </div>
                </div>
                <details className="pb-2 text-xs text-muted-foreground">
                  <summary className="cursor-pointer">
                    History · {versions.length} variants · {attempts.length} deliveries
                  </summary>
                  <div className="space-y-2 py-2">
                    <History item={i} />
                    {versions.map((v) => (
                      <Button key={v.id} variant="link" size="sm" onClick={() => edit(v)}>
                        {v.title}
                      </Button>
                    ))}
                    {attempts.map((a) => (
                      <p key={a.id}>
                        {new Date(a.at).toLocaleString()} · {a.destination} · {a.status}
                        {a.providerRef ? ` · Receipt ${a.providerRef}` : ""}
                      </p>
                    ))}
                    {!attempts.length &&
                      !versions.length &&
                      !i.editorial?.decisions?.length &&
                      !i.editorial?.history?.length &&
                      "No history yet"}
                  </div>
                </details>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function ContentWorkspace({ context }: { context: MarketingWorkspaceContext }) {
  const { state, actor, deliverables, delivery, library, series } = useMarketingStore();
  const { params, create, edit, open, draftSeries } = useContentActions();
  const editing = ["edit", "create", "variant", "template", "series"].some((key) =>
    params.has(key),
  );
  const requested = params.get("view") ?? "overview";
  const view = editing
    ? "content"
    : requested === "templates"
      ? "library"
      : requested === "history"
        ? "content"
        : requested;
  const tabs = [
    "Overview",
    "Calendar",
    "Content",
    "Series",
    "Reviews",
    "Library",
    ...(["owner", "editor"].includes(actor) ? ["Publish"] : []),
  ];
  const pending = deliverables.filter((i) => i.status === "needs_review");
  const drafts = deliverables.filter((i) => i.status === "draft");
  const activeSeriesCount = series.filter((s) => s.active).length;
  const planned = deliverables
    .filter((i) => i.scheduledDate && i.status !== "published" && i.status !== "live")
    .sort((a, b) =>
      (a.scheduledDate + a.scheduledTime).localeCompare(b.scheduledDate + b.scheduledTime),
    );
  const failed = delivery.attempts.filter((a) => ["failed", "unknown", "held"].includes(a.status));
  function href(name: string, extra?: Record<string, string>) {
    const next = new URLSearchParams();
    next.set("view", name);
    if (["publish", "reviews", "overview"].includes(name)) {
      for (const key of PUBLISH_FILTER_KEYS) {
        const value = params.get(key);
        if (value) next.set(key, value);
      }
    }
    if (["content", "calendar"].includes(name)) {
      for (const key of ["query", "scope", "campaign", "series", "owner", "channel", "from", "to"]) {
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
  const writable = ["owner", "editor"].includes(actor);
  return (
    <LabPageLayout>
      <LabPage
        title="Content"
        description={
          context.product === "agency" ? `${context.workspaceName} · Retainer content` : undefined
        }
        actions={
          writable && !editing ? (
            <Button size="sm" onClick={() => create()}>
              <Plus />
              Create content
            </Button>
          ) : null
        }
      >
        <nav className="lab-content-nav">
          {tabs.map((tab) => (
            <Link
              key={tab}
              className={view === tab.toLowerCase() ? "is-active" : ""}
              to={href(tab.toLowerCase())}
            >
              {tab}
              {tab === "Reviews" && pending.length ? " · " + pending.length : ""}
              {tab === "Series" && activeSeriesCount ? " · " + activeSeriesCount : ""}
            </Link>
          ))}
        </nav>
        {view === "content" || view === "calendar" ? (
          <ContentList brandName={context.workspaceName} calendar={view === "calendar"} />
        ) : view === "series" ? (
          <EditorialSeriesPanel
            brandName={context.workspaceName}
            onDraftEdition={(sId, day) => draftSeries(sId, day)}
          />
        ) : view === "reviews" ? (
          <ReviewQueue />
        ) : view === "library" ? (
          <EditorialLibrary
            templates={requested === "templates"}
            useTemplate={(id) => open("template", id)}
          />
        ) : view === "publish" ? (
          <ContentPublishQueue context={context} />
        ) : (
          <>
            {context.product === "agency" && (
              <AgencyCommitmentsSection state={state} context={context} compact />
            )}
            <LabStatGrid>
              <LabStatCard label="Planned" value={planned.length} href={href("calendar")} />
              {writable && (
                <LabStatCard label="Drafts" value={drafts.length} href={href("content")} />
              )}
              <LabStatCard label="Awaiting review" value={pending.length} href={href("reviews")} />
              <LabStatCard
                label="Delivery issues"
                value={failed.length}
                href={href("publish", { status: "failed" })}
              />
            </LabStatGrid>

            <ContentNeedsAttention context={context} />

            {series.length > 0 && (
              <section className="lab-glass-card space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-semibold">Editorial series</h2>
                    <p className="text-xs text-muted-foreground">
                      Draft recurring editions without creating a campaign
                    </p>
                  </div>
                  <Button asChild variant="link" size="sm">
                    <Link to={href("series")}>Manage series ({series.length})</Link>
                  </Button>
                </div>
                <div className="grid gap-2 sm:grid-cols-3">
                  {series.slice(0, 3).map((s) => (
                    <div
                      key={s.id}
                      className="flex flex-col justify-between gap-2 rounded-lg border p-3 text-xs"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-1">
                          <strong className="text-foreground">{s.name}</strong>
                          <LabPill tone={s.active ? "success" : "neutral"}>
                            {s.active ? "Active" : "Paused"}
                          </LabPill>
                        </div>
                        <div className="mt-1 text-muted-foreground">
                          {s.channelLabel} · Next {dayLabel(s.nextDate)} {s.scheduledTime}
                        </div>
                      </div>
                      {writable && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => draftSeries(s.id, s.nextDate)}
                        >
                          Draft next edition
                        </Button>
                      )}
                    </div>
                  ))}
                </div>
              </section>
            )}

            <div className="editorial-columns">
              <section className="lab-glass-card divide-y">
                <h2 className="pb-3 font-semibold">On the calendar</h2>
                {planned
                  .filter((i) => actor !== "client" || i.status !== "draft")
                  .slice(0, 6)
                  .map((i) => (
                    <button
                      type="button"
                      className="editorial-row w-full text-left text-sm"
                      key={i.id}
                      onClick={() => edit(i)}
                    >
                      <ChannelFormatIcon format={i.format} />
                      <span className="flex-1 font-medium">
                        {i.title}
                        <span className="block text-xs text-muted-foreground">
                          {i.channelLabel} · {dayLabel(i.scheduledDate)} {i.scheduledTime}
                        </span>
                      </span>
                      <LabPill tone={STATUS_META[i.status].tone}>
                        {STATUS_META[i.status].label}
                      </LabPill>
                    </button>
                  ))}
                {!planned.length && <p className="py-4 text-sm">Nothing planned</p>}
                <Button asChild variant="link">
                  <Link to={href("calendar")}>Open calendar</Link>
                </Button>
              </section>
              <section className="lab-glass-card divide-y">
                <h2 className="pb-3 font-semibold">Review inbox</h2>
                {[...pending, ...deliverables.filter((i) => i.status === "changes_requested")]
                  .slice(0, 6)
                  .map((i) => (
                    <Link
                      key={i.id}
                      to={href("reviews", { item: i.id })}
                      className="editorial-row text-sm"
                    >
                      <span className="flex-1">
                        {i.title}
                        <span className="block text-xs text-muted-foreground">
                          {i.editorial?.reviewer || library.policy} ·{" "}
                          {i.editorial?.due || "No due date"}
                        </span>
                      </span>
                      <LabPill tone={STATUS_META[i.status].tone}>
                        {STATUS_META[i.status].label}
                      </LabPill>
                    </Link>
                  ))}
                {!pending.length && (
                  <p className="py-3 text-xs text-muted-foreground">No pending reviews</p>
                )}
              </section>
            </div>
          </>
        )}
      </LabPage>
    </LabPageLayout>
  );
}
