import { Link, useParams, useSearchParams } from "react-router";
import { Button } from "@kasitek-labs/ui/button";
import {
  LabPage,
  LabPageLayout,
  LabStatGrid,
  LabStatCard,
  LabPill,
} from "@/shared/components/lab-page";
import { CampaignsPlanView } from "./campaigns-plan-view";
import {
  CAMPAIGN_MODE_LABEL,
  CAMPAIGN_STATUS_META,
  CHANNEL_META,
  STATUS_META,
} from "./marketing-fixtures";
import { useMarketingStore } from "./marketing-store";
import { Audience, Launch } from "./delivery";
import { ContentList, ReviewQueue } from "./content-workspace";
import { Results } from "./results";
import { campaignSummary, planFor } from "./campaign-planning";
import type { CampaignDetailStage, MarketingWorkspaceContext } from "./marketing-types";

const stages: CampaignDetailStage[] = [
  "Overview",
  "Plan",
  "Audience",
  "Content",
  "Review",
  "Launch",
  "Results",
];
export function CampaignsWorkspace({ context }: { context: MarketingWorkspaceContext }) {
  const { campaignId } = useParams();
  const [params, setParams] = useSearchParams();
  const { campaigns, deliverables, gates, state, actor } = useMarketingStore();
  const campaign = campaigns.find((c) => c.id === campaignId);
  const backParams = new URLSearchParams(params);
  backParams.delete("stage");
  const back = context.campaignsHref + (backParams.size ? "?" + backParams : "");
  if (!campaign)
    return (
      <LabPageLayout>
        <LabPage title="Campaign unavailable" backHref={back} backLabel="Campaigns" />
      </LabPageLayout>
    );
  const canEdit = actor === "owner" || actor === "editor";
  const stage =
    stages.find((s) => s.toLowerCase() === params.get("stage")?.toLowerCase()) ??
    (campaign.status === "planning" ? "Plan" : "Overview");
  const setStage = (next: CampaignDetailStage) => {
    const query = new URLSearchParams(params);
    query.set("stage", next);
    setParams(query);
  };
  const plan = planFor(campaign);
  const quick = campaign.mode === "quick_send";
  const items = deliverables.filter((item) => item.campaignId === campaign.id);
  const tasks = gates.filter((g) => g.campaignId === campaign.id);
  const summary = campaignSummary(campaign, items, tasks);
  const attempts = state.delivery.attempts.filter((a) => a.campaignId === campaign.id);
  const needsHelp = attempts.filter((a) => ["held", "failed", "unknown"].includes(a.status));
  const status = CAMPAIGN_STATUS_META[campaign.status];
  const upcoming = items
    .filter((i) => i.scheduledDate && !["published", "live"].includes(i.status))
    .sort((a, b) =>
      (a.scheduledDate + a.scheduledTime).localeCompare(b.scheduledDate + b.scheduledTime),
    );
  const next = stages[stages.indexOf(stage) + 1];
  const stageName = (s: CampaignDetailStage) =>
    quick && s === "Content" ? "Message" : quick && s === "Plan" ? "Details" : s;
  return (
    <LabPageLayout>
      <LabPage
        title={campaign.name}
        backHref={back}
        backLabel="Campaigns"
        description={[
          CAMPAIGN_MODE_LABEL[campaign.mode],
          plan.objective,
          plan.owner,
          campaign.dateRange,
        ].join(" · ")}
        actions={
          <div className="flex flex-wrap items-center gap-3">
            <span className="lab-status-dot" data-tone={status.tone}>
              {campaign.cancelled ? "Cancelled" : status.label}
            </span>
            {canEdit && (
              <Button variant="outline" size="sm" asChild>
                <Link to={context.campaignsHref + "?duplicate=" + campaign.id}>Duplicate</Link>
              </Button>
            )}
            {next && (
              <Button size="sm" onClick={() => setStage(next)}>
                {stage === "Overview" ? "View plan" : "Next · " + stageName(next)}
              </Button>
            )}
          </div>
        }
      >
        <nav className="lab-content-nav" aria-label="Campaign workspace stages">
          {stages.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setStage(s)}
              aria-current={stage === s ? "page" : undefined}
              className={s === stage ? "is-active" : ""}
            >
              {stageName(s)}
              {s === "Review" && summary.reviews > 0 ? " (" + summary.reviews + ")" : ""}
            </button>
          ))}
        </nav>
        {stage === "Overview" && (
          <>
            <div className="lab-glass-card flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-sm font-semibold">{summary.next}</div>
                <div className="mt-1 text-xs text-muted-foreground">
                  {campaign.brief.goal || plan.metric} {plan.target} ·{" "}
                  {campaign.channels.map((f) => CHANNEL_META[f].shortLabel).join(" · ")}
                </div>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  setStage(
                    campaign.status === "completed"
                      ? "Results"
                      : needsHelp.length
                        ? "Launch"
                        : summary.blocking
                          ? "Plan"
                          : summary.reviews
                            ? "Review"
                            : summary.approved < items.length || !items.length
                              ? "Content"
                              : "Launch",
                  )
                }
              >
                {campaign.status === "completed"
                  ? "View results"
                  : needsHelp.length
                    ? "Resolve issues"
                    : summary.blocking
                      ? "Check tasks"
                      : summary.reviews
                        ? "Review content"
                        : summary.approved < items.length || !items.length
                          ? "Manage content"
                          : "View launch"}
              </Button>
            </div>
            <LabStatGrid>
              <LabStatCard
                label="Content ready"
                value={summary.approved + " / " + items.length}
                hint={summary.completed + " live or published"}
              />
              <LabStatCard
                label="Open checks"
                value={summary.blocking}
                hint={tasks.filter((g) => !g.done).length + " outstanding tasks"}
              />
              <LabStatCard
                label="Delivery issues"
                value={needsHelp.length}
                hint={attempts.length + " attempts"}
              />
              <LabStatCard
                label="Spend cap"
                value={campaign.brief.budgetTotal}
                hint={campaign.brief.targetRevenue || "No target"}
              />
            </LabStatGrid>
            <section className="lab-section divide-y">
              <h2 className="p-4 text-sm font-semibold">Upcoming content</h2>
              {upcoming.length ? (
                upcoming.map((i) => (
                  <button
                    key={i.id}
                    className="flex w-full flex-wrap items-center justify-between gap-3 p-4 text-left text-sm hover:bg-muted/40"
                    onClick={() => setStage("Content")}
                  >
                    <span>{i.title}</span>
                    <span>
                      {i.scheduledDate} · {i.scheduledTime}
                    </span>
                    <LabPill tone={STATUS_META[i.status].tone}>
                      {STATUS_META[i.status].label}
                    </LabPill>
                  </button>
                ))
              ) : (
                <p className="p-4 text-sm text-muted-foreground">Nothing scheduled</p>
              )}
            </section>
            {campaign.status === "completed" && <Results campaignId={campaign.id} />}
          </>
        )}
        {stage === "Plan" && (
          <CampaignsPlanView
            key={campaign.id}
            campaign={campaign}
            onJumpToStage={setStage}
            context={context}
          />
        )}
        {stage === "Audience" && <Audience campaignId={campaign.id} />}
        {stage === "Content" && (
          <ContentList
            campaignId={campaign.id}
            onQuickDone={quick ? () => setStage("Review") : undefined}
          />
        )}
        {stage === "Review" && <ReviewQueue campaignId={campaign.id} />}
        {stage === "Launch" && <Launch campaignId={campaign.id} />}
        {stage === "Results" && <Results campaignId={campaign.id} />}
      </LabPage>
    </LabPageLayout>
  );
}
