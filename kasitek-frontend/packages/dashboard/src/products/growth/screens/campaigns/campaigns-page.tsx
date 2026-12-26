import * as React from "react";
import { ArrowRight, Megaphone, Plus, Search, SearchX } from "@/shared/icons";
import { useNavigate, useSearchParams } from "react-router";

import { Button } from "@kasitek-labs/ui/button";
import { Input } from "@kasitek-labs/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@kasitek-labs/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@kasitek-labs/ui/table";

import type { Campaign, CampaignStatus } from "@/shared/data/types";
import { CampaignStatusBadge } from "@/shared/components/campaign-status-badge";
import {
  campaignStatusLabel,
  formatDate,
  formatNumber,
  remainingCampaign,
} from "@/shared/lib/format";
import { useDemoStore } from "@/shared/store/demo-store";
import { campaignStatuses } from "./campaign-data";
import { CampaignReportDialog } from "./campaign-report-dialog";

type CampaignTab = "ALL" | "DRAFT" | "SCHEDULED" | "SENDING" | "COMPLETED";

const tabs: { label: string; value: CampaignTab }[] = [
  { label: "All campaigns", value: "ALL" },
  { label: "Drafts", value: "DRAFT" },
  { label: "Scheduled", value: "SCHEDULED" },
  { label: "Sending", value: "SENDING" },
  { label: "Completed", value: "COMPLETED" },
];

function isCampaignTab(value: string | null): value is CampaignTab {
  return tabs.some((tab) => tab.value === value);
}

function isCampaignStatus(value: string | null): value is CampaignStatus {
  return Boolean(value && campaignStatuses.includes(value as CampaignStatus));
}

export function CampaignsPage() {
  const { orgCampaigns, activeOrg } = useDemoStore();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();

  const tabParam = searchParams.get("tab");
  const tab: CampaignTab = isCampaignTab(tabParam) ? tabParam : "ALL";
  const statusParam = searchParams.get("status");
  const status: "ALL" | CampaignStatus = isCampaignStatus(statusParam) ? statusParam : "ALL";
  const query = searchParams.get("q") ?? "";
  const reportOpen = searchParams.get("report") === "1";

  React.useEffect(() => {
    const campaignId = searchParams.get("campaign");
    if (campaignId) {
      navigate(`/growth/campaigns/${campaignId}`, { replace: true });
      return;
    }
    if (searchParams.get("new") === "1") {
      navigate("/growth/campaigns/create", { replace: true });
    }
  }, [navigate, searchParams]);

  function updateParams(
    patch: Record<string, string | null>,
    options?: { replace?: boolean },
  ) {
    const next = new URLSearchParams(searchParams);
    for (const [key, value] of Object.entries(patch)) {
      if (!value || value === "ALL") next.delete(key);
      else next.set(key, value);
    }
    setSearchParams(next, { replace: options?.replace ?? true });
  }

  const filtered = React.useMemo(() => {
    const needle = query.trim().toLowerCase();
    return orgCampaigns.filter((campaign) => {
      const matchesTab = tab === "ALL" || campaign.status === tab;
      const matchesStatus = status === "ALL" || campaign.status === status;
      const matchesQuery =
        !needle ||
        [
          campaign.name,
          campaign.templateName,
          campaign.audience,
          campaign.connectionLabel ?? "",
          campaign.description ?? "",
          campaignStatusLabel(campaign.status),
        ]
          .join(" ")
          .toLowerCase()
          .includes(needle);
      return matchesTab && matchesStatus && matchesQuery;
    });
  }, [orgCampaigns, query, status, tab]);

  function countForTab(value: CampaignTab) {
    return value === "ALL"
      ? orgCampaigns.length
      : orgCampaigns.filter((campaign) => campaign.status === value).length;
  }

  function openCampaign(campaign: Campaign) {
    navigate(`/growth/campaigns/${campaign.id}`);
  }

  const hasFilters = Boolean(query.trim() || status !== "ALL" || tab !== "ALL");
  const noCampaigns = orgCampaigns.length === 0;

  return (
    <>
      <div className="flex min-w-0 flex-col gap-3">
        <section className="lab-page-surface" aria-label="Campaigns workspace">
          <header className="lab-page-header">
            <div>
              <h1 className="lab-page-title">Campaigns</h1>
              <p className="lab-page-description">
                {activeOrg.name} · {orgCampaigns.length} campaigns
              </p>
            </div>
            <Button onClick={() => navigate("/growth/campaigns/create")}>
              <Plus className="size-4" />
              New campaign
            </Button>
          </header>

          <nav className="lab-tabs" aria-label="Campaign views">
            {tabs.map((item) => (
              <Button
                key={item.value}
                type="button"
                variant="ghost"
                aria-current={tab === item.value ? "page" : undefined}
                className={`lab-tab h-auto justify-start rounded-none font-normal hover:bg-transparent${tab === item.value ? " is-active" : ""}`}
                onClick={() => updateParams({ tab: item.value, status: null })}
              >
                {item.label}
                <span className="lab-tab-count">{countForTab(item.value)}</span>
              </Button>
            ))}
          </nav>

          <div className="lab-toolbar">
            <div className="lab-search">
              <Search className="size-4 shrink-0" />
              <Input
                className="h-auto min-h-0 rounded-none border-0 bg-transparent p-0 shadow-none focus-visible:ring-0"
                value={query}
                onChange={(event) => updateParams({ q: event.target.value })}
                placeholder="Search campaigns…"
                aria-label="Search campaigns"
              />
            </div>

            <Select
              value={status}
              onValueChange={(value) =>
                updateParams({ status: value, tab: value === "ALL" ? null : "ALL" })
              }
            >
              <SelectTrigger className="lab-select" aria-label="Campaign status">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All statuses</SelectItem>
                {campaignStatuses.map((value) => (
                  <SelectItem key={value} value={value}>
                    {campaignStatusLabel(value)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Button
              variant="ghost"
              className="lab-report-link"
              onClick={() => updateParams({ report: "1" })}
            >
              View reporting
              <ArrowRight className="size-4" />
            </Button>
          </div>
        </section>

        <section className="lab-table-surface" aria-label="Campaign list">
          {filtered.length === 0 ? (
            <div className="lab-empty-state">
              {noCampaigns ? (
                <Megaphone className="size-8 text-muted-foreground" />
              ) : (
                <SearchX className="size-8 text-muted-foreground" />
              )}
              <h2>{noCampaigns ? "No campaigns yet" : "No matching campaigns"}</h2>
              <p>
                {noCampaigns
                  ? `Create the first campaign for ${activeOrg.name}.`
                  : "Try a different search or status."}
              </p>
              {noCampaigns ? (
                <Button onClick={() => navigate("/growth/campaigns/create")}>
                  <Plus className="size-4" />
                  New campaign
                </Button>
              ) : (
                <Button
                  variant="outline"
                  onClick={() => updateParams({ q: null, status: null, tab: null })}
                >
                  Clear filters
                </Button>
              )}
            </div>
          ) : (
            <>
              <div className="lab-table-wrap">
                <Table className="lab-campaigns-table">
                  <TableHeader>
                    <TableRow>
                      <TableHead scope="col">Campaign</TableHead>
                      <TableHead scope="col">Connection</TableHead>
                      <TableHead scope="col">Audience</TableHead>
                      <TableHead scope="col">Status</TableHead>
                      <TableHead scope="col">Recipients</TableHead>
                      <TableHead scope="col">Delivered</TableHead>
                      <TableHead scope="col">Scheduled</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filtered.map((campaign) => (
                      <TableRow key={campaign.id} onClick={() => openCampaign(campaign)}>
                        <TableCell>
                          <Button
                            type="button"
                            variant="ghost"
                            className="lab-campaign-name h-auto justify-start rounded-none bg-transparent p-0 text-[13px] leading-[20px] font-medium hover:bg-transparent"
                            onClick={(event) => {
                              event.stopPropagation();
                              openCampaign(campaign);
                            }}
                          >
                            {campaign.name}
                          </Button>
                          <div className="lab-secondary">{campaign.templateName}</div>
                        </TableCell>
                        <TableCell>
                          <span>{campaign.connectionLabel ?? "—"}</span>
                          <div className="lab-secondary">WhatsApp</div>
                        </TableCell>
                        <TableCell>{campaign.audience}</TableCell>
                        <TableCell>
                          <CampaignStatusBadge status={campaign.status} />
                        </TableCell>
                        <TableCell className="lab-num">{formatNumber(campaign.totalRecipients)}</TableCell>
                        <TableCell className="lab-num">
                          {formatNumber(campaign.deliveredCount)}
                          <div className="lab-secondary">
                            {formatNumber(campaign.sentCount)} sent
                          </div>
                        </TableCell>
                        <TableCell className="lab-date">{formatDate(campaign.scheduledAt)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              <div className="lab-mobile-campaign-list">
                {filtered.map((campaign) => (
                  <Button
                    key={campaign.id}
                    type="button"
                    variant="ghost"
                    className="lab-mobile-campaign-row h-auto w-full justify-start whitespace-normal rounded-none bg-transparent p-0 text-left font-normal hover:bg-transparent"
                    onClick={() => openCampaign(campaign)}
                  >
                    <div className="lab-mobile-campaign-head">
                      <span className="lab-campaign-name">{campaign.name}</span>
                      <CampaignStatusBadge status={campaign.status} />
                    </div>
                    <p className="lab-secondary">
                      {campaign.connectionLabel ?? "WhatsApp"} · {campaign.audience}
                    </p>
                    <dl>
                      <div>
                        <dt>Recipients</dt>
                        <dd>{formatNumber(campaign.totalRecipients)}</dd>
                      </div>
                      <div>
                        <dt>Delivered</dt>
                        <dd>{formatNumber(campaign.deliveredCount)}</dd>
                      </div>
                      <div>
                        <dt>Remaining</dt>
                        <dd>{formatNumber(remainingCampaign(campaign))}</dd>
                      </div>
                    </dl>
                    {campaign.scheduledAt ? (
                      <p className="lab-date">{formatDate(campaign.scheduledAt)}</p>
                    ) : null}
                  </Button>
                ))}
              </div>

              <footer className="lab-list-footer">
                {formatNumber(filtered.length)} {filtered.length === 1 ? "campaign" : "campaigns"}
                {hasFilters ? " · filtered" : ""}
              </footer>
            </>
          )}
        </section>
      </div>

      <CampaignReportDialog
        open={reportOpen}
        onOpenChange={(open) => {
          if (!open) updateParams({ report: null });
        }}
        campaigns={orgCampaigns}
      />
    </>
  );
}
