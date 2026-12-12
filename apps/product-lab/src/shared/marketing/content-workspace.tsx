import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { toast } from "sonner";
import { Button } from "@kasitek-labs/ui/button";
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
import { STATUS_META } from "./marketing-fixtures";
import { SharedComposer, ChannelFormatIcon } from "./shared-composer";
import { EditorialLibrary } from "./editorial-library";
import { EditorialCalendar } from "./editorial-calendar";
import { ReviewQueue, History } from "./editorial-reviews";
import { assetUrl, canEdit, dayLabel } from "./editorial";
import { Launch } from "./delivery";
import type { MarketingDeliverable as Item, MarketingWorkspaceContext } from "./marketing-types";
export { ReviewQueue };

type Props = {
  campaignId?: string;
  calendar?: boolean;
  brandName?: string;
  onQuickDone?: () => void;
};
function useContentActions() {
  const [params, set] = useSearchParams();
  function open(key: string, value: string) {
    const next = new URLSearchParams(params);
    for (const k of ["edit", "create", "variant", "template"]) next.delete(k);
    if (key) next.set(key, value);
    set(next);
  }
  return {
    params,
    open,
    edit: (i: Item) => open("edit", i.id),
    create: (day = "") => open("create", day),
  };
}
export function ContentList({ campaignId, calendar = false, brandName, onQuickDone }: Props) {
  const { campaigns, deliverables, library, actor, media, mutate, delivery } = useMarketingStore();
  const { params, open, create, edit } = useContentActions();
  const [filters, setFilters] = useState<Record<string, string>>({});
  const { prompt } = useConfirmationDialog();
  const writable = actor === "owner" || actor === "editor";
  const campaign = campaigns.find((c) => c.id === campaignId);
  const items = deliverables.filter(
    (i) =>
      (!campaignId || i.campaignId === campaignId) && (actor !== "client" || i.status !== "draft"),
  );
  const original = items.find((i) => i.id === params.get("edit"));
  const variant = items.find((i) => i.id === params.get("variant"));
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
    !params.has("template")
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
  if (params.has("create") || original || variant || params.has("template"))
    return (
      <SharedComposer
        key={params.toString() + actor}
        brandName={brandName ?? campaign?.name ?? "Workspace"}
        campaign={campaign}
        initialDate={params.get("create") ?? undefined}
        variant={variant}
        templateId={params.get("template") ?? undefined}
        editingDeliverable={original}
        onDone={back}
        onCancel={back}
      />
    );
  const visible = items.filter(
    (i) =>
      [i.title, i.body, i.headline, i.channelLabel]
        .join(" ")
        .toLowerCase()
        .includes(filters.query?.toLowerCase() ?? "") &&
      (!filters.campaign ||
        (filters.campaign === "single"
          ? !i.campaignId
          : filters.campaign === "linked"
            ? !!i.campaignId
            : i.campaignId === filters.campaign)) &&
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
              filter("campaign", "Campaign", [
                ["single", "Standalone"],
                ["linked", "Campaign content"],
                ...campaigns.map((c) => [c.id, c.name]),
              ])}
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
        <EditorialCalendar items={visible} open={edit} create={create} />
      ) : (
        <div className="lab-glass-card divide-y">
          {!visible.length && <p className="text-sm text-muted-foreground">No matching content</p>}
          {visible.map((i) => {
            const asset = media.find((m) => m.id === i.editorial?.mediaIds?.[0]);
            const url = asset ? assetUrl(asset, library) : i.thumbnail;
            const parent = campaigns.find((c) => c.id === i.campaignId);
            const versions = items.filter(
              (other) =>
                other.id !== i.id &&
                (other.editorial?.ideaId ?? other.id) === (i.editorial?.ideaId ?? i.id),
            );
            const attempts = delivery.attempts.filter((a) => a.deliverableId === i.id);
            return (
              <div key={i.id} className="py-1">
                <div className="editorial-row">
                  {url && !url.startsWith("data:video") ? (
                    <img className="size-11 rounded-lg object-cover" src={url} alt="" />
                  ) : (
                    <span className="grid size-11 place-items-center rounded-lg bg-muted">
                      <ChannelFormatIcon format={i.format} />
                    </span>
                  )}
                  <div className="min-w-0 flex-[1_1_200px]">
                    <button
                      className="text-left text-sm font-semibold hover:text-primary"
                      onClick={() => edit(i)}
                    >
                      {i.title}
                    </button>
                    <p className="text-xs text-muted-foreground">
                      {i.channelLabel} · {parent?.name ?? "Standalone"} · v{i.version}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {dayLabel(i.scheduledDate)} {i.scheduledDate && i.scheduledTime} · {i.owner}
                    </p>
                  </div>
                  <LabPill tone={STATUS_META[i.status].tone}>{STATUS_META[i.status].label}</LabPill>
                  <div className="flex flex-wrap gap-1">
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
                        {new Date(a.at).toLocaleString()} · {a.status}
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
  const { actor, deliverables, delivery, library } = useMarketingStore();
  const { params, create, edit, open } = useContentActions();
  const editing = ["edit", "create", "variant", "template"].some((key) => params.has(key));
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
    "Reviews",
    "Library",
    ...(["owner", "editor"].includes(actor) ? ["Publish"] : []),
  ];
  const pending = deliverables.filter((i) => i.status === "needs_review");
  const drafts = deliverables.filter((i) => i.status === "draft");
  const planned = deliverables
    .filter((i) => i.scheduledDate && i.status !== "published" && i.status !== "live")
    .sort((a, b) =>
      (a.scheduledDate + a.scheduledTime).localeCompare(b.scheduledDate + b.scheduledTime),
    );
  const failed = delivery.attempts.filter((a) => ["failed", "unknown", "held"].includes(a.status));
  const href = (name: string) => context.contentHref + "?view=" + name;
  const writable = ["owner", "editor"].includes(actor);
  return (
    <LabPageLayout>
      <LabPage
        title="Content"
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
            </Link>
          ))}
        </nav>
        {view === "content" || view === "calendar" ? (
          <ContentList brandName={context.workspaceName} calendar={view === "calendar"} />
        ) : view === "reviews" ? (
          <ReviewQueue />
        ) : view === "library" ? (
          <EditorialLibrary
            templates={requested === "templates"}
            useTemplate={(id) => open("template", id)}
          />
        ) : view === "publish" ? (
          <Launch />
        ) : (
          <>
            <LabStatGrid>
              <LabStatCard label="Planned" value={planned.length} href={href("calendar")} />
              {writable && (
                <LabStatCard label="Drafts" value={drafts.length} href={href("content")} />
              )}
              <LabStatCard label="Awaiting review" value={pending.length} href={href("reviews")} />
              <LabStatCard label="Delivery issues" value={failed.length} href={href("publish")} />
            </LabStatGrid>
            <div className="editorial-columns">
              <section className="lab-glass-card divide-y">
                <h2 className="pb-3 font-semibold">On the calendar</h2>
                {planned
                  .filter((i) => actor !== "client" || i.status !== "draft")
                  .slice(0, 6)
                  .map((i) => (
                    <button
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
                    <Link key={i.id} to={href("reviews")} className="editorial-row text-sm">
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
