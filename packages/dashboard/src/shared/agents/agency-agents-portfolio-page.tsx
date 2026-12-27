import * as React from "react";
import { Link, useNavigate } from "react-router";

import { Button } from "@kasitek-labs/ui/button";
import {
  LabPage,
  LabPageLayout,
  LabPill,
  LabStatStrip,
} from "@/shared/components/lab-page";
import { useDemoStore } from "@/shared/store/demo-store";
import { useMarketingStore } from "@/shared/marketing/marketing-store";
import {
  AgentAvatar,
  AgentStatusPill,
  RunStatusPill,
} from "./components";
import { useAgentsStore } from "./agents-store";
import { agencyClientAgentHubPath, agencyClientAgentDetailPath } from "./routes";
import { readAgentsScope } from "./persistence";
import { pendingApprovals } from "./selectors";
import { Bot, Building2, ChevronRight, ShieldCheck } from "@/shared/icons";
import type { AgentsState, AgentScopeInfo } from "./types";

type ClientSummary = {
  client: {
    id: string;
    name: string;
    initials: string;
    status: string;
    contactName?: string;
  };
  state: AgentsState;
  active: number;
  drafts: number;
  pending: number;
  runs: number;
  scopeKey: string;
};

function formatDate(at: number) {
  return new Intl.DateTimeFormat("en-ZA", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(at);
}

export function AgencyAgentsPortfolioPage() {
  const store = useAgentsStore();
  const demo = useDemoStore();
  const marketing = useMarketingStore();
  const navigate = useNavigate();
  void marketing.now;

  const clients = demo.sim.clients.filter(
    (client) => client.workspaceId === demo.activeOrg.id,
  );
  const [clientFilter, setClientFilter] = React.useState("all");
  const [runStatusFilter, setRunStatusFilter] = React.useState("all");
  const clientSummaries = React.useMemo<ClientSummary[]>(() => {
    return clients.map((client) => {
      const scopeKey = `kasitek-lab:agents:v1:agency:${demo.activeOrg.id}:client:${client.id}`;
      const state = readAgentsScope(scopeKey);
      const scope: AgentScopeInfo = {
        key: scopeKey,
        product: "agency",
        workspaceId: demo.activeOrg.id,
        clientId: client.id,
        label: client.name,
        timezone: client.timezone ?? demo.activeOrg.timezone ?? "Africa/Johannesburg",
        kind: "agency_client",
        actor: "owner",
        accountName: store.scope.accountName,
        canCreate: true,
        canManage: true,
        canRun: true,
        canApprove: true,
        isReviewer: false,
        isDemoLab: false,
      };
      return {
        client,
        state,
        active: state.agents.filter((agent) => agent.status === "active").length,
        drafts: state.agents.filter((agent) => agent.status === "draft").length,
        pending: pendingApprovals(state.runs, state.agents, scope).length,
        runs: state.runs.length,
        scopeKey,
      };
    });
  }, [clients, demo.activeOrg, store.scope.accountName]);

  const totalAgents = clientSummaries.reduce((sum, item) => sum + item.state.agents.length, 0);
  const activeAgents = clientSummaries.reduce((sum, item) => sum + item.active, 0);
  const totalPending = clientSummaries.reduce((sum, item) => sum + item.pending, 0);
  const allRuns = clientSummaries.flatMap((item) =>
    item.state.runs.map((run) => ({ ...run, _clientId: item.client.id, _clientName: item.client.name })),
  );
  const portfolioRecentRuns = allRuns
    .filter(
      (run) =>
        (clientFilter === "all" || run._clientId === clientFilter) &&
        (runStatusFilter === "all" || run.status === runStatusFilter),
    )
    .sort((left, right) => right.createdAt - left.createdAt)
    .slice(0, 10);
  const allActivity = clientSummaries
    .flatMap((item) =>
      item.state.activity.map((event) => ({
        ...event,
        _clientId: item.client.id,
        _clientName: item.client.name,
      })),
    )
    .sort((left, right) => right.at - left.at)
    .slice(0, 15);
  const portfolioActivity = allActivity
    .filter((event) => clientFilter === "all" || event._clientId === clientFilter)
    .slice(0, 10);

  if (!store.scope.canManage && !store.scope.isReviewer) {
    return (
      <LabPageLayout>
        <LabPage
          title="Agents"
          description="Vessel client agent workspaces"
        >
          <div className="lab-glass-card flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
            <span>
              Portfolio aggregation requires an agency owner or admin. Open a client workspace to
              view its agents.
            </span>
            <Button variant="outline" asChild>
              <Link to="/agency/clients">Clients</Link>
            </Button>
          </div>
        </LabPage>
      </LabPageLayout>
    );
  }

  return (
    <LabPageLayout>
      <LabPage
        title="Agents"
        description={`${demo.activeOrg.name} · cross-client view. Each client workspace keeps its own agents, knowledge and approvals.`}
        actions={
          <Button variant="outline" onClick={() => navigate("/agency/clients")}>
            <Building2 className="size-4" />
            Clients
          </Button>
        }
        summary={
          <LabStatStrip
            items={[
              { label: "Agents", value: totalAgents, hint: `${activeAgents} active` },
              { label: "Clients with agents", value: clientSummaries.filter((item) => item.state.agents.length > 0).length, hint: `${clients.length} clients` },
              { label: "Approvals waiting", value: totalPending, hint: "Across client workspaces" },
              { label: "Client runs", value: allRuns.length, hint: "Separate per client" },
            ]}
          />
        }
      >
        <div className="lab-section-stack">
          <section className="lab-glass-card space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-foreground">Client agent workspaces</h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Client agents stay client-local. Open a client to create, test or review its
                  agents. No agent or record is shared between clients unless explicitly configured
                  per client.
                </p>
              </div>
              <LabPill tone="neutral">Client-isolated</LabPill>
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              {clientSummaries.map((summary) => {
                const base = agencyClientAgentHubPath(summary.client.id);
                const pendingItems = pendingApprovals(
                  summary.state.runs,
                  summary.state.agents,
                  undefined,
                );
                return (
                  <article key={summary.client.id} className="lab-glass-card agent-card" data-client-id={summary.client.id}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2.5">
                        <span className="grid size-9 shrink-0 place-items-center rounded-lg border border-[var(--lab-line)] bg-secondary text-xs font-semibold">
                          {summary.client.initials}
                        </span>
                        <div>
                          <strong className="block text-sm text-foreground">{summary.client.name}</strong>
                          <span className="text-xs text-muted-foreground">
                            {summary.active} active · {summary.drafts} draft · {summary.runs} run
                            {summary.runs === 1 ? "" : "s"}
                          </span>
                        </div>
                      </div>
                      {summary.pending > 0 ? (
                        <LabPill tone="warning">{summary.pending} approval{summary.pending === 1 ? "" : "s"}</LabPill>
                      ) : (
                        <LabPill tone="neutral">Client local</LabPill>
                      )}
                    </div>
                    {summary.state.agents.length ? (
                      <div className="space-y-1.5">
                        {summary.state.agents.slice(0, 3).map((agent) => {
                          const latest = summary.state.runs.find((run) => run.agentId === agent.id);
                          return (
                            <Link
                              key={agent.id}
                              to={`${agencyClientAgentDetailPath(summary.client.id, agent.id)}`}
                              className="flex items-center gap-2 rounded-lg border border-[var(--lab-line)] px-2.5 py-2 text-xs hover:border-[var(--kt-accent)]"
                            >
                              <AgentAvatar name={agent.name} initials={agent.initials} tone={agent.tone} size="sm" />
                              <span className="min-w-0 flex-1">
                                <span className="flex flex-wrap items-center gap-1.5">
                                  <strong className="text-foreground">{agent.name}</strong>
                                  <AgentStatusPill status={agent.status} />
                                </span>
                                <span className="mt-0.5 block truncate text-muted-foreground">
                                  {agent.role} · {latest ? latest.outcome ?? latest.status : "No runs yet"}
                                </span>
                              </span>
                              <ChevronRight className="size-3.5 text-muted-foreground" />
                            </Link>
                          );
                        })}
                        {summary.state.agents.length > 3 ? (
                          <p className="text-[11px] text-muted-foreground">
                            +{summary.state.agents.length - 3} more in this client
                          </p>
                        ) : null}
                      </div>
                    ) : (
                      <p className="flex items-center gap-1.5 rounded-lg border border-dashed border-[var(--lab-line)] px-2.5 py-3 text-xs text-muted-foreground">
                        <Bot className="size-3.5" /> No agents in this client yet.
                      </p>
                    )}
                    {pendingItems.length ? (
                      <p className="text-[11px] text-muted-foreground">
                        Shared review items: {pendingItems.length} pending across {pendingItems.length === 1 ? "1 agent" : "agents"}
                      </p>
                    ) : null}
                    <div className="agent-card-actions">
                      <Button size="sm" variant="outline" asChild>
                        <Link to={base}>Open client agents</Link>
                      </Button>
                      {store.scope.canManage ? (
                        <Button size="sm" asChild>
                          <Link to={`${base}/new`}>Create agent</Link>
                        </Button>
                      ) : null}
                    </div>
                  </article>
                );
              })}
            </div>
          </section>

          <div className="agent-detail-grid">
            <section className="lab-glass-card space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-foreground">Recent client runs</h2>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="Portfolio client filter"
                    className="h-8 rounded-md border bg-background px-2 text-xs"
                    value={clientFilter}
                    onChange={(event) => setClientFilter(event.target.value)}
                  >
                    <option value="all">All clients</option>
                    {clients.map((client) => (
                      <option key={client.id} value={client.id}>
                        {client.name}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Portfolio run status filter"
                    className="h-8 rounded-md border bg-background px-2 text-xs"
                    value={runStatusFilter}
                    onChange={(event) => setRunStatusFilter(event.target.value)}
                  >
                    <option value="all">All statuses</option>
                    {["awaiting_approval", "completed", "blocked", "failed", "handed_over", "cancelled"].map(
                      (status) => (
                        <option key={status} value={status}>
                          {status.replaceAll("_", " ")}
                        </option>
                      ),
                    )}
                  </select>
                </div>
              </div>
              {portfolioRecentRuns.length ? (
                <div className="divide-y text-xs">
                  {portfolioRecentRuns.map((run) => (
                    <div key={`${run._clientId}:${run.id}`} className="flex flex-wrap items-start justify-between gap-2 py-2.5">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <strong className="text-foreground">{run.title}</strong>
                          <RunStatusPill status={run.status} />
                        </div>
                        <p className="mt-0.5 text-muted-foreground">
                          {run.agentName} · {run._clientName} · {formatDate(run.createdAt)}
                        </p>
                        <p className="mt-0.5 text-muted-foreground">{run.outcome ?? run.summary}</p>
                      </div>
                      <Link
                        to={`${agencyClientAgentDetailPath(run._clientId, run.agentId)}?tab=activity&run=${encodeURIComponent(run.id)}`}
                        className="text-primary hover:underline"
                      >
                        Open run →
                      </Link>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">No client agent runs yet.</p>
              )}
            </section>
            <section className="lab-glass-card space-y-3">
              <h2 className="text-sm font-semibold text-foreground">Recent client activity</h2>
              {portfolioActivity.length ? (
                <div className="divide-y text-xs">
                  {portfolioActivity.map((event) => (
                    <div key={`${event._clientId}:${event.id}`} className="py-2.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <strong className="text-foreground">{event.label}</strong>
                        <LabPill tone="neutral">{event._clientName}</LabPill>
                      </div>
                      <p className="mt-0.5 text-muted-foreground">{event.detail}</p>
                      <p className="mt-0.5 text-[11px] text-muted-foreground">
                        {event.actor} · {formatDate(event.at)}
                      </p>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">No client agent activity yet.</p>
              )}
            </section>
          </div>
        </div>
      </LabPage>
    </LabPageLayout>
  );
}
