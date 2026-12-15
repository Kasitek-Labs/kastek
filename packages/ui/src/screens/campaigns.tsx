import * as React from "react";
import {
  ArrowRightIcon,
  CampaignsIcon,
  PlusIcon,
  RotateCcwIcon,
} from "../shell/icons.js";

import { Button } from "../button.js";
import { EmptyState, Page, PageLayout, PageSearch, Pill, StatStrip, TableSurface } from "../page.js";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../select.js";
import { cn } from "../utils.js";

/**
 * Shared Campaigns screens (Plan 03 C5).
 * One campaigns workspace for Lab/Demo and production: portfolio list,
 * detail stage chrome (Overview/Plan/Audience/Content/Review/Launch/
 * Results), and create-wizard chrome. Adapters supply campaign records
 * and own the deep flows — Lab simulation (brief wizard, delivery,
 * reviews, outcomes) and production WhatsApp sends (templates,
 * preflight, recipients, retries) plug in through slots/callbacks so
 * prod safeguards stay in the real adapter.
 */

export type SharedCampaign = {
  id: string;
  name: string;
  description?: string | null;
  templateName?: string;
  connectionLabel?: string | null;
  audienceLabel?: string | null;
  status: string;
  statusLabel?: string;
  totalRecipients: number;
  sentCount: number;
  deliveredCount: number;
  readCount?: number;
  failedCount?: number;
  blockedCount?: number;
  unsubscribedCount?: number;
  scheduledAt?: string | null;
  launchedAt?: string | null;
  completedAt?: string | null;
  createdAt?: string;
};

export type CampaignTabDef = { value: string; label: string };
export type CampaignStat = { label: string; value: React.ReactNode; hint?: string };

export function campaignStatusLabel(campaign: Pick<SharedCampaign, "status" | "statusLabel">): string {
  if (campaign.statusLabel) return campaign.statusLabel;
  const lower = campaign.status.toLowerCase().replace(/_/g, " ");
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

function statusTone(status: string): "success" | "info" | "warning" | "danger" | "neutral" {
  const upper = status.toUpperCase();
  if (upper === "COMPLETED") return "success";
  if (["SENDING", "ONGOING", "ACTIVE", "SCHEDULED", "PLANNING", "RINGING"].includes(upper)) return "info";
  if (upper === "PAUSED") return "warning";
  if (["FAILED", "MISSED", "REJECTED", "CANCELLED", "CANCELED"].includes(upper)) return "danger";
  return "neutral";
}

function formatCampaignDate(value: string | null | undefined): string {
  if (!value) return "—";
  if (!Number.isFinite(Date.parse(value))) return value;
  return new Date(value).toLocaleString("en-ZA", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

const count = (n: number) => n.toLocaleString("en-ZA");

export type CampaignsScreenProps = {
  campaigns: SharedCampaign[];
  /** Status tabs; derived from data when omitted. */
  tabs?: CampaignTabDef[];
  stats?: CampaignStat[];
  loadError?: string | null;
  onRetry?: () => void;
  onOpenCampaign: (id: string) => void;
  onNewCampaign?: () => void;
  onNavigateItem?: (href: string) => void;
  slots?: {
    /** Create-campaign dialog/wizard owned by the adapter. */
    createDialog?: React.ReactNode;
    /** Reporting panel toggled by the toolbar button (prod analytics). */
    reportPanel?: React.ReactNode;
    /** Extra Lab-only sections rendered below the table. */
    extraSections?: React.ReactNode;
  };
};

export function CampaignsScreen({
  campaigns,
  tabs: tabsProp,
  stats,
  loadError,
  onRetry,
  onOpenCampaign,
  onNewCampaign,
  slots,
}: CampaignsScreenProps) {
  const [query, setQuery] = React.useState("");
  const [view, setView] = React.useState("ALL");
  const [status, setStatus] = React.useState("ALL");
  const [reportOpen, setReportOpen] = React.useState(false);

  const tabs = React.useMemo<CampaignTabDef[]>(() => {
    if (tabsProp) return tabsProp;
    const derived = [...new Set(campaigns.map((c) => c.status))].map((value) => ({
      value,
      label: campaignStatusLabel({ status: value }),
    }));
    return [{ value: "ALL", label: "All campaigns" }, ...derived];
  }, [campaigns, tabsProp]);

  const statusOptions = React.useMemo(
    () => [...new Set([...tabs.map((t) => t.value).filter((v) => v !== "ALL"), ...campaigns.map((c) => c.status)])],
    [campaigns, tabs],
  );

  const filtered = React.useMemo(() => {
    const needle = query.trim().toLowerCase();
    return campaigns.filter((campaign) => {
      if (view !== "ALL" && campaign.status !== view) return false;
      if (status !== "ALL" && campaign.status !== status) return false;
      if (!needle) return true;
      return [
        campaign.name,
        campaign.templateName ?? "",
        campaign.statusLabel ?? campaign.status,
        campaign.connectionLabel ?? "",
        campaign.description ?? "",
        campaign.audienceLabel ?? "",
      ]
        .join(" ")
        .toLowerCase()
        .includes(needle);
    });
  }, [campaigns, query, status, view]);

  const computedStats: CampaignStat[] = [
    { label: "Total campaigns", value: campaigns.length },
    {
      label: "Active",
      value: campaigns.filter((c) => ["SENDING", "ONGOING", "ACTIVE"].includes(c.status.toUpperCase())).length,
    },
    {
      label: "Scheduled",
      value: campaigns.filter((c) => ["SCHEDULED", "PLANNING"].includes(c.status.toUpperCase())).length,
    },
    {
      label: "Completed",
      value: campaigns.filter((c) => c.status.toUpperCase() === "COMPLETED").length,
    },
  ];

  return (
    <PageLayout>
      <Page
        title="Campaigns"
        description="WhatsApp and multi-channel campaigns across your workspace."
        actions={
          onNewCampaign ? (
            <Button onClick={onNewCampaign}>
              <PlusIcon className="size-4" />
              New campaign
            </Button>
          ) : undefined
        }
        toolbar={
          <>
            <nav className="lab-tabs" aria-label="Campaign views">
              {tabs.map((tab) => (
                <button
                  key={tab.value}
                  type="button"
                  className={cn("lab-tab", view === tab.value && "is-active")}
                  aria-current={view === tab.value ? "page" : undefined}
                  aria-pressed={view === tab.value}
                  onClick={() => {
                    setView(tab.value);
                    setStatus("ALL");
                  }}
                >
                  {tab.label}
                  <span className="lab-tab-count">
                    {tab.value === "ALL"
                      ? campaigns.length
                      : campaigns.filter((c) => c.status === tab.value).length}
                  </span>
                </button>
              ))}
            </nav>
            <div className="lab-toolbar">
              <PageSearch value={query} onChange={setQuery} placeholder="Search campaigns…" ariaLabel="Search campaigns" />
              <Select
                value={status}
                onValueChange={(value) => {
                  setStatus(value);
                  setView("ALL");
                }}
              >
                <SelectTrigger className="lab-select" aria-label="Campaign status">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All statuses</SelectItem>
                  {statusOptions.map((value) => (
                    <SelectItem key={value} value={value}>
                      {campaignStatusLabel({ status: value })}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {slots?.reportPanel ? (
                <Button
                  variant="ghost"
                  size="sm"
                  className="ml-auto"
                  aria-expanded={reportOpen}
                  onClick={() => setReportOpen((open) => !open)}
                >
                  View reporting
                  <ArrowRightIcon className="size-4" />
                </Button>
              ) : (
                <span className="ml-auto text-[11px] text-muted-foreground">{filtered.length} shown</span>
              )}
            </div>
          </>
        }
        summary={<StatStrip items={stats ?? computedStats} />}
      >
        {loadError ? (
          <EmptyState
            icon={CampaignsIcon}
            title={loadError}
            action={
              onRetry ? (
                <Button variant="outline" onClick={onRetry}>
                  <RotateCcwIcon className="size-4" />
                  Try again
                </Button>
              ) : undefined
            }
          />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={CampaignsIcon}
            title={campaigns.length ? "No matching campaigns" : "No campaigns yet"}
            action={
              campaigns.length ? (
                <Button
                  variant="outline"
                  onClick={() => {
                    setQuery("");
                    setStatus("ALL");
                    setView("ALL");
                  }}
                >
                  Clear filters
                </Button>
              ) : onNewCampaign ? (
                <Button onClick={onNewCampaign}>
                  <PlusIcon className="size-4" />
                  New campaign
                </Button>
              ) : undefined
            }
          />
        ) : (
          <TableSurface footer={`${count(filtered.length)} ${filtered.length === 1 ? "campaign" : "campaigns"}`}>
            <div className="lab-data-table-wrap">
              <table className="lab-data-table">
                <thead>
                  <tr>
                    <th>Campaign</th>
                    <th>Connection</th>
                    <th>Audience</th>
                    <th>Status</th>
                    <th>Recipients</th>
                    <th>Delivered</th>
                    <th>Scheduled</th>
                    <th aria-label="Open" />
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((campaign) => (
                    <tr key={campaign.id} className="is-clickable" onClick={() => onOpenCampaign(campaign.id)}>
                      <td>
                        <button
                          type="button"
                          className="lab-cell-title text-left hover:text-[var(--brand)]"
                          onClick={(event) => {
                            event.stopPropagation();
                            onOpenCampaign(campaign.id);
                          }}
                        >
                          {campaign.name}
                        </button>
                        {campaign.templateName ? <div className="lab-secondary">{campaign.templateName}</div> : null}
                        {!campaign.templateName && campaign.description ? (
                          <div className="lab-secondary">{campaign.description}</div>
                        ) : null}
                      </td>
                      <td>
                        <span>{campaign.connectionLabel || "—"}</span>
                        <div className="lab-secondary">WhatsApp</div>
                      </td>
                      <td>{campaign.audienceLabel || "—"}</td>
                      <td>
                        <Pill tone={statusTone(campaign.status)}>{campaignStatusLabel(campaign)}</Pill>
                      </td>
                      <td className="lab-cell-num">{count(campaign.totalRecipients)}</td>
                      <td>
                        <span className="tabular-nums">{count(campaign.deliveredCount)}</span>
                        <div className="lab-secondary">{count(campaign.sentCount)} sent</div>
                      </td>
                      <td className="whitespace-nowrap text-xs text-muted-foreground">
                        {formatCampaignDate(campaign.scheduledAt)}
                      </td>
                      <td className="lab-cell-actions text-muted-foreground">→</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </TableSurface>
        )}
        {reportOpen && slots?.reportPanel ? <div className="mt-4">{slots.reportPanel}</div> : null}
        {slots?.extraSections}
      </Page>
      {slots?.createDialog}
    </PageLayout>
  );
}

export type CampaignDetailScreenProps = {
  title: string;
  description?: string;
  backHref?: string;
  backLabel?: string;
  onNavigateItem?: (href: string) => void;
  statusLabel?: string;
  statusTone?: "success" | "info" | "warning" | "danger" | "neutral";
  /** Stage values in display order. */
  stages: string[];
  stage: string;
  onStageChange: (stage: string) => void;
  stageLabels?: Record<string, string>;
  stageBadges?: Record<string, React.ReactNode>;
  headerActions?: React.ReactNode;
  /** Rendered above stage content (alerts, banners). */
  topSlot?: React.ReactNode;
  children?: React.ReactNode;
};

export function CampaignDetailScreen({
  title,
  description,
  backHref,
  backLabel,
  onNavigateItem,
  statusLabel,
  statusTone: tone,
  stages,
  stage,
  onStageChange,
  stageLabels,
  stageBadges,
  headerActions,
  topSlot,
  children,
}: CampaignDetailScreenProps) {
  return (
    <PageLayout>
      <Page
        title={title}
        description={description}
        backHref={backHref}
        backLabel={backLabel}
        onNavigateItem={onNavigateItem}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {statusLabel ? <Pill tone={tone ?? "neutral"}>{statusLabel}</Pill> : null}
            {headerActions}
          </div>
        }
      >
        <nav className="lab-content-nav" aria-label="Campaign workspace stages">
          {stages.map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => onStageChange(value)}
              aria-current={stage === value ? "page" : undefined}
              className={stage === value ? "is-active" : ""}
            >
              {stageLabels?.[value] ?? value}
              {stageBadges?.[value] ? ` (${stageBadges[value]})` : ""}
            </button>
          ))}
        </nav>
        {topSlot}
        {children}
      </Page>
    </PageLayout>
  );
}

export type CampaignCreateScreenProps = {
  title?: string;
  description?: string;
  backHref?: string;
  backLabel?: string;
  onNavigateItem?: (href: string) => void;
  children?: React.ReactNode;
};

/**
 * Create-wizard chrome. The wizard bodies differ per environment (Lab
 * brief simulation vs production template sends with preflight), so the
 * adapter renders its builder inside this shared page/stepper shell.
 */
export function CampaignCreateScreen({
  title = "Create campaign",
  description,
  backHref,
  backLabel,
  onNavigateItem,
  children,
}: CampaignCreateScreenProps) {
  return (
    <PageLayout>
      <Page
        title={title}
        description={description}
        backHref={backHref}
        backLabel={backLabel ?? "Campaigns"}
        onNavigateItem={onNavigateItem}
        className="lab-inbox-surface"
      >
        {children}
      </Page>
    </PageLayout>
  );
}

