import * as React from "react";
import { Link, Navigate, useParams } from "react-router";

import { TemplatesPage } from "@/products/growth/screens/templates/templates-page";
import { useDemoStore } from "@/shared/store/demo-store";
import { effectiveInvitationStatus } from "@/shared/simulation/actions";
import { isValidEmail, normalizeEmail } from "@/shared/simulation/auth";
import { Button } from "@kasitek-labs/ui/button";
import { Input } from "@kasitek-labs/ui/input";
import { Label } from "@kasitek-labs/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@kasitek-labs/ui/select";
import { toast } from "sonner";
import { availableTimeZones, resolveTimeZone } from "@/shared/lib/timezone";
import { LabPage, LabPageLayout, LabPill } from "@/shared/components/lab-page";
import { CampaignsPortfolioView } from "@/shared/marketing/campaigns-portfolio-view";
import { CampaignsWorkspace } from "@/shared/marketing/campaigns-workspace";
import {
  MarketingConnectionsList,
  type MarketingConnectionFilter,
} from "@/shared/marketing/connections-workspace";
import { AgencyCommitmentsSection, evaluateDeliveryExceptions } from "@/shared/marketing/agency-commitments";
import { ContentWorkspace } from "@/shared/marketing/content-workspace";
import { MarketingAnalyticsView } from "@/shared/marketing/marketing-analytics-view";
import { MarketingOverview } from "@/shared/marketing/marketing-overview";
import { AgencyMarketingUnavailable } from "@/shared/marketing/agency-marketing-unavailable";
import { useOptionalRealAuth } from "@/shared/auth/real-auth";
import { useMarketingStore } from "@/shared/marketing/marketing-store";
import { useAgentsStore } from "@/shared/agents/agents-store";
import { pendingApprovals } from "@/shared/agents/selectors";
import { agentHubPath, agentDetailPath } from "@/shared/agents/routes";
import { AgentStatusPill, AiTeamPill } from "@/shared/agents/components";
import type { MarketingWorkspaceContext } from "@/shared/marketing/marketing-types";
import type { ProductConfig } from "@/shared/products";
import {
  AgentsIcon,
  AnalyticsIcon,
  BusinessProfileIcon,
  CampaignsIcon,
  ClientsIcon,
  ConnectionsIcon,
  ContentIcon,
  OverviewIcon,
  PortalIcon,
  TeamIcon,
  TemplatesIcon,
  WorkIcon,
} from "@/shared/icons";
import { PlaceholderPage } from "@/shared/screens/placeholder-page";
import { AppShell } from "@/shared/shell/app-shell";
import { resolveClientReviewerSession } from "@/shared/shell/account-menu-model";

import { ClientMenu } from "./components/client-menu";
import type { AgencyClient } from "./data/clients";
import { agencyTeam, teamForClient } from "./data/workspace";

type ClientWorkspaceValue = {
  client: AgencyClient & { workspaceId?: string; timezone?: string };
  product: ProductConfig;
  marketingContext: MarketingWorkspaceContext;
};

const ClientWorkspaceContext = React.createContext<ClientWorkspaceValue | null>(null);

function makeClientProduct(client: AgencyClient): ProductConfig {
  const base = `/agency/clients/${client.id}`;
  return {
    id: "agency",
    name: "Vessel",
    tagline: "Partner and client workspaces",
    basePath: base,
    homeHref: `${base}/overview`,
    homeLabel: "Overview",
    settingsHref: `${base}/settings`,
    catalogHref: "/agency/catalog",
    navGroups: [
      {
        id: "client",
        label: "Client",
        items: [
          { name: "Overview", href: `${base}/overview`, icon: OverviewIcon },
          { name: "Agents", href: `${base}/agents`, icon: AgentsIcon },
          { name: "Connections", href: `${base}/settings`, icon: ConnectionsIcon },
        ],
      },
      {
        id: "marketing",
        label: "Marketing",
        items: [
          { name: "Overview", href: `${base}/marketing-overview`, icon: OverviewIcon },
          { name: "Campaigns", href: `${base}/campaigns`, icon: CampaignsIcon },
          { name: "Content", href: `${base}/content`, icon: ContentIcon },
          { name: "Templates", href: `${base}/templates`, icon: TemplatesIcon },
          { name: "Analytics", href: `${base}/analytics`, icon: AnalyticsIcon },
        ],
      },
    ],
  };
}

export function AgencyClientShell() {
  const { clientId } = useParams();
  const store = useDemoStore();
  const realAuth = useOptionalRealAuth();
  const client = store.sim.clients.find((item) => item.id === clientId);

  if (!client) return <Navigate to="/agency/clients" replace />;

  const { isClientReviewer } = resolveClientReviewerSession({
    realAuthMode: realAuth?.mode,
    realUser: realAuth?.user,
    memberships: store.sim.memberships,
    accountId: store.account?.id,
  });

  const product = makeClientProduct(client);
  const base = `/agency/clients/${client.id}`;
  const marketingContext: MarketingWorkspaceContext = {
    product: "agency",
    workspaceName: client.name,
    clientContact: client.contactName,
    campaignsHref: `${base}/campaigns`,
    contentHref: `${base}/content`,
    templatesHref: `${base}/templates`,
    analyticsHref: `${base}/analytics`,
    settingsHref: `${base}/settings`,
    overviewHref: `${base}/overview`,
  };

  return (
    <ClientWorkspaceContext.Provider value={{ client, product, marketingContext }}>
      <AppShell
        product={product}
        brand={<ClientMenu client={client} />}
        contextLabel={client.name}
        workspaceId={`${client.workspaceId ?? store.activeOrg.id}:client:${client.id}`}
        sidebarLeading={
          isClientReviewer ? undefined : (
            <Link to="/agency/clients" className="lab-back-link">
              <ClientsIcon className="size-4 shrink-0" />
              Clients
            </Link>
          )
        }
      />
    </ClientWorkspaceContext.Provider>
  );
}

export function useClientWorkspace() {
  const value = React.useContext(ClientWorkspaceContext);
  if (!value) throw new Error("useClientWorkspace must be used inside AgencyClientShell");
  return value;
}

function useAgencyMarketingBlocked() {
  const realAuth = useOptionalRealAuth();
  return realAuth?.mode === "real";
}

export function AgencyMarketingOverviewPage() {
  const { marketingContext } = useClientWorkspace();
  const blocked = useAgencyMarketingBlocked();
  if (blocked) return <AgencyMarketingUnavailable />;
  return <MarketingOverview context={marketingContext} />;
}

export function AgencyCampaignsPortfolioPage() {
  const { marketingContext } = useClientWorkspace();
  const blocked = useAgencyMarketingBlocked();
  if (blocked) return <AgencyMarketingUnavailable />;
  return <CampaignsPortfolioView context={marketingContext} />;
}

export function AgencyCampaignsPage() {
  const { marketingContext } = useClientWorkspace();
  const blocked = useAgencyMarketingBlocked();
  if (blocked) return <AgencyMarketingUnavailable />;
  return <CampaignsWorkspace context={marketingContext} />;
}

export function AgencyContentPage() {
  const { marketingContext } = useClientWorkspace();
  const blocked = useAgencyMarketingBlocked();
  if (blocked) return <AgencyMarketingUnavailable />;
  return <ContentWorkspace context={marketingContext} />;
}

export function AgencyTemplatesPage() {
  const { marketingContext } = useClientWorkspace();
  const blocked = useAgencyMarketingBlocked();
  if (blocked) return <AgencyMarketingUnavailable />;
  return <TemplatesPage campaignsHref={marketingContext.campaignsHref} />;
}

export function AgencyAnalyticsPage() {
  const { marketingContext } = useClientWorkspace();
  const blocked = useAgencyMarketingBlocked();
  if (blocked) return <AgencyMarketingUnavailable />;
  return <MarketingAnalyticsView context={marketingContext} />;
}

const connectionFilters: { value: MarketingConnectionFilter; label: string }[] = [
  { value: "ALL", label: "All accounts" },
  { value: "connected", label: "Connected" },
  { value: "expired", label: "Expired access" },
  { value: "disconnected", label: "Disconnected" },
];

export function AgencyClientSettingsPage() {
  const { client } = useClientWorkspace();
  const store = useDemoStore();
  const realAuth = useOptionalRealAuth();
  const isRealMode = realAuth?.mode === "real";
  const { connections } = useMarketingStore();
  const [filter, setFilter] = React.useState<MarketingConnectionFilter>("ALL");
  const [reviewerEmail, setReviewerEmail] = React.useState("");
  const [reviewerError, setReviewerError] = React.useState("");
  const [reviewerNotice, setReviewerNotice] = React.useState("");
  const canManageTeam = store.activePermissions.manageTeam;
  const canManageSettings = store.activePermissions.manageSettings;
  const canEditTimezone = !isRealMode && canManageSettings;
  const clientWorkspaceId = client.workspaceId ?? store.activeOrg.id;
  const savedClientTimezone = resolveTimeZone(client.timezone ?? store.activeOrg.timezone);
  const [clientTimezone, setClientTimezone] = React.useState(savedClientTimezone);
  const clientTimeZones = React.useMemo(
    () => availableTimeZones(store.activeOrg.timezone, client.timezone, clientTimezone),
    [store.activeOrg.timezone, client.timezone, clientTimezone],
  );
  React.useEffect(() => {
    setClientTimezone(resolveTimeZone(client.timezone ?? store.activeOrg.timezone));
  }, [client.id, client.timezone, store.activeOrg.timezone]);
  function saveClientTimezone() {
    const result = store.updateAgencyClient(clientWorkspaceId, client.id, {
      timezone: clientTimezone,
    });
    if (result.error) {
      toast.error("Could not save client timezone.");
      return;
    }
    toast.success("Client timezone saved.");
  }
  const reviewerInvites = store.sim.invitations.filter(
    (invitation) =>
      invitation.workspaceId === clientWorkspaceId &&
      invitation.clientId === client.id &&
      invitation.role === "reviewer" &&
      effectiveInvitationStatus(invitation, store.now) === "pending",
  );

  const connected = connections.filter((c) => c.status === "connected").length;
  const expired = connections.filter((c) => c.status === "expired").length;
  const disconnected = connections.filter((c) => c.status === "disconnected").length;

  function inviteReviewer(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setReviewerError("");
    setReviewerNotice("");
    const email = normalizeEmail(reviewerEmail);
    if (!isValidEmail(email)) {
      setReviewerError("Enter a valid email address.");
      return;
    }
    const result = store.inviteMember(clientWorkspaceId, {
      email,
      role: "reviewer",
      clientId: client.id,
    });
    if (result.error === "duplicate_invite") {
      setReviewerError("A reviewer invitation is already pending for that email.");
      return;
    }
    if (result.error === "already_member") {
      setReviewerError("That person already has access to this agency.");
      return;
    }
    if (result.error) {
      setReviewerError("Could not create the reviewer invitation.");
      return;
    }
    if (result.invitation) {
      setReviewerNotice(`Invitation link: /agency/invite/${result.invitation.id}`);
      setReviewerEmail("");
      toast.success("Reviewer invitation ready.");
    }
  }

  return (
    <LabPageLayout>
      <LabPage
        title={`${client.name} · Settings & Connections`}
        description="Manage this client's social pages, messaging accounts, and workspace profile."
        toolbar={
          <nav className="lab-tabs" aria-label="Client connection views">
            {connectionFilters.map((item) => (
              <Button
                key={item.value}
                type="button"
                variant="ghost"
                className={`lab-tab h-auto rounded-none px-1 hover:bg-transparent${filter === item.value ? " is-active" : ""}`}
                aria-current={filter === item.value ? "page" : undefined}
                onClick={() => setFilter(item.value)}
              >
                {item.label}
                <span className="lab-tab-count">
                  {item.value === "ALL"
                    ? connections.length
                    : item.value === "connected"
                      ? connected
                      : item.value === "expired"
                        ? expired
                        : disconnected}
                </span>
              </Button>
            ))}
          </nav>
        }
      >
        <section className="lab-section mb-5 rounded-xl border bg-card p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-medium text-foreground">{client.name}</h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Client contact: {client.contactName || "—"} · {client.website} · Isolated workspace scope
              </p>
            </div>
            <LabPill tone="neutral">Client workspace isolated</LabPill>
          </div>
          <div className="mt-4 flex flex-wrap items-end gap-3 border-t pt-4">
            <div className="grid min-w-0 w-full gap-1.5 sm:w-64">
              <Label htmlFor="client-timezone">Reporting timezone</Label>
              <Select
                value={clientTimezone}
                onValueChange={setClientTimezone}
                disabled={!canEditTimezone}
              >
                <SelectTrigger id="client-timezone" className="w-full" aria-label="Client timezone">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {clientTimeZones.map((zone) => (
                    <SelectItem key={zone} value={zone}>
                      {zone}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {canEditTimezone ? (
              <Button
                size="sm"
                onClick={saveClientTimezone}
                disabled={clientTimezone === savedClientTimezone}
              >
                Save timezone
              </Button>
            ) : null}
          </div>
        </section>

        {canManageTeam ? (
          <section className="lab-section mb-5 rounded-xl border bg-card p-4">
            <h2 className="text-sm font-semibold text-foreground">Client reviewers</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Reviewers can approve work for {client.name} only and never see agency billing or other
              clients.
            </p>
            {reviewerInvites.length > 0 ? (
              <ul className="mt-3 space-y-2 text-xs">
                {reviewerInvites.map((invitation) => (
                  <li
                    key={invitation.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-secondary/30 px-3 py-2"
                  >
                    <span>
                      <strong className="font-medium">{invitation.email}</strong> · pending
                    </span>
                    <code className="text-[11px]">/agency/invite/{invitation.id}</code>
                  </li>
                ))}
              </ul>
            ) : null}
            <form onSubmit={inviteReviewer} className="mt-3 flex flex-wrap items-end gap-2" noValidate>
              <div className="min-w-[220px] flex-1 space-y-1.5">
                <Label htmlFor="client-reviewer-email">Reviewer email</Label>
                <Input
                  id="client-reviewer-email"
                  type="email"
                  placeholder="reviewer@example.com"
                  value={reviewerEmail}
                  aria-invalid={reviewerError ? true : undefined}
                  onChange={(event) => {
                    setReviewerEmail(event.target.value);
                    setReviewerError("");
                    setReviewerNotice("");
                  }}
                />
              </div>
              <Button type="submit" size="sm">
                Invite reviewer
              </Button>
            </form>
            {reviewerError ? (
              <p className="mt-2 text-xs text-destructive" role="alert">
                {reviewerError}
              </p>
            ) : null}
            {reviewerNotice ? (
              <p className="mt-2 text-xs text-muted-foreground" role="status">
                {reviewerNotice}
              </p>
            ) : null}
          </section>
        ) : null}

        <MarketingConnectionsList
          filter={filter}
          workspaceLabel={client.name}
          isAgencyClient
          onClearFilter={() => setFilter("ALL")}
        />
      </LabPage>
    </LabPageLayout>
  );
}

export function AgencyClientOverviewPage() {
  const { client, marketingContext } = useClientWorkspace();
  const store = useDemoStore();
  const { state, campaigns, connections, mutate, actor } = useMarketingStore();
  const agentsStore = useAgentsStore();
  const agentPending = pendingApprovals(
    agentsStore.runs,
    agentsStore.agents,
    agentsStore.scope,
  );
  const activeAgents = agentsStore.agents.filter((agent) => agent.status === "active");
  const assignedTeamIds = state.assignedTeam ?? teamForClient(client.id).map((member) => member.id);
  const canManageClientTeam = ["owner", "editor"].includes(actor);
  const exceptions = evaluateDeliveryExceptions(
    state,
    resolveTimeZone(client.timezone ?? store.activeOrg.timezone),
  );
  const activeCampaigns = campaigns.filter((c) => c.status === "ongoing" || c.status === "scheduled");

  return (
    <LabPageLayout>
      <LabPage
        title={`${client.name} · Overview`}
        description={`Retainer commitments, client approvals, connections, and active campaigns for ${client.name}`}
      >
        <AgencyCommitmentsSection state={state} context={marketingContext} />

        <div className="grid gap-4 md:grid-cols-2">
          <section className="lab-glass-card space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-foreground">
                Client approvals ({exceptions.pendingReviews.length} pending)
              </h2>
              <Link
                to={`${marketingContext.contentHref}?view=reviews`}
                className="text-xs font-medium text-primary hover:underline"
              >
                Review queue →
              </Link>
            </div>
            {exceptions.pendingReviews.length ? (
              <div className="divide-y text-xs">
                {exceptions.pendingReviews.slice(0, 5).map((item) => (
                  <Link
                    key={item.id}
                    to={`${marketingContext.contentHref}?view=reviews`}
                    className="flex items-center justify-between gap-2 py-2.5 hover:underline"
                  >
                    <span>
                      <strong className="text-foreground">{item.title}</strong> · v{item.version}
                      <span className="block text-muted-foreground">
                        {item.channelLabel} · {item.scheduledDayLabel}
                      </span>
                    </span>
                    <LabPill tone="warning">Needs review</LabPill>
                  </Link>
                ))}
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">No items waiting on review.</p>
            )}
          </section>

          <section className="lab-glass-card space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-foreground">Account connections</h2>
              <Link
                to={marketingContext.settingsHref ?? `${marketingContext.contentHref}`}
                className="text-xs font-medium text-primary hover:underline"
              >
                Manage accounts →
              </Link>
            </div>
            <div className="divide-y text-xs">
              {connections.map((conn) => (
                <div key={conn.id} className="flex items-center justify-between gap-2 py-2">
                  <div>
                    <strong className="text-foreground">{conn.name}</strong>
                    <span className="ml-2 text-muted-foreground">
                      {conn.status === "disconnected" ? "Not connected" : conn.selectedAccount}
                    </span>
                  </div>
                  <LabPill
                    tone={
                      conn.status === "connected"
                        ? "success"
                        : conn.status === "expired"
                          ? "warning"
                          : "neutral"
                    }
                  >
                    {conn.status === "connected"
                      ? "Connected"
                      : conn.status === "expired"
                        ? "Expired"
                        : "Disconnected"}
                  </LabPill>
                </div>
              ))}
            </div>
          </section>
        </div>

        <section className="lab-glass-card space-y-3" aria-label="Client agents">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-foreground">Agents</h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {activeAgents.length} active · {agentPending.length} pending approval
                {agentPending.length === 1 ? "" : "s"} · client-local only
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="outline" asChild>
                <Link to={agentHubPath(agentsStore.scope)}>Open agents</Link>
              </Button>
              {agentsStore.scope.canCreate && !agentsStore.scope.isReviewer ? (
                <Button size="sm" asChild>
                  <Link to={`${agentHubPath(agentsStore.scope)}/new`}>Create agent</Link>
                </Button>
              ) : null}
            </div>
          </div>
          {agentsStore.agents.length ? (
            <div className="grid gap-2 sm:grid-cols-2">
              {agentsStore.agents.slice(0, 4).map((agent) => (
                <Link
                  key={agent.id}
                  to={agentDetailPath(agentsStore.scope, agent.id)}
                  className="flex items-center justify-between gap-2 rounded-lg border border-[var(--lab-line)] px-2.5 py-2 text-xs hover:border-[var(--kt-accent)]"
                >
                  <span className="min-w-0">
                    <span className="flex flex-wrap items-center gap-1.5">
                      <strong className="text-foreground">{agent.name}</strong>
                      <AiTeamPill />
                      <AgentStatusPill status={agent.status} />
                    </span>
                    <span className="mt-0.5 block truncate text-muted-foreground">{agent.role}</span>
                  </span>
                  <span className="text-primary">Open →</span>
                </Link>
              ))}
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">
              No agents in this client workspace yet. Work can stay fully manual.
            </p>
          )}
        </section>

        <section className="lab-glass-card space-y-3" aria-label="Client team assignment">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-foreground">Client team</h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {assignedTeamIds.length} assigned · scoped to {client.name}
              </p>
            </div>
            {!canManageClientTeam && <LabPill tone="neutral">Read only</LabPill>}
          </div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {agencyTeam.map((member) => {
              const assigned = assignedTeamIds.includes(member.id);
              return (
                <div
                  key={member.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-2.5 text-xs"
                >
                  <div className="min-w-0">
                    <strong className="block text-foreground">{member.name}</strong>
                    <span className="text-muted-foreground">
                      {member.role} · {member.access}
                    </span>
                  </div>
                  {canManageClientTeam ? (
                    <Button
                      size="sm"
                      variant={assigned ? "outline" : "default"}
                      aria-pressed={assigned}
                      onClick={() => {
                        mutate("Updated client team · " + member.name, (d) => {
                          const current =
                            d.assignedTeam ?? teamForClient(client.id).map((entry) => entry.id);
                          d.assignedTeam = assigned
                            ? current.filter((id) => id !== member.id)
                            : [...new Set([...current, member.id])];
                        });
                      }}
                    >
                      {assigned ? "Remove" : "Assign"}
                    </Button>
                  ) : (
                    <LabPill tone={assigned ? "success" : "neutral"}>
                      {assigned ? "Assigned" : "Unassigned"}
                    </LabPill>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        <section className="lab-glass-card space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-foreground">
              Active & upcoming campaigns ({activeCampaigns.length})
            </h2>
            <Link
              to={marketingContext.campaignsHref}
              className="text-xs font-medium text-primary hover:underline"
            >
              All campaigns →
            </Link>
          </div>
          {activeCampaigns.length ? (
            <div className="divide-y text-xs">
              {activeCampaigns.slice(0, 4).map((c) => (
                <Link
                  key={c.id}
                  to={`${marketingContext.campaignsHref}/${c.id}`}
                  className="flex flex-wrap items-center justify-between gap-2 py-2.5 hover:underline"
                >
                  <span>
                    <strong className="text-foreground">{c.name}</strong>
                    <span className="ml-2 text-muted-foreground">{c.dateRange}</span>
                  </span>
                  <LabPill tone={c.status === "ongoing" ? "success" : "info"}>
                    {c.status === "ongoing" ? "Active" : "Scheduled"}
                  </LabPill>
                </Link>
              ))}
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">No active campaigns right now.</p>
          )}
        </section>
      </LabPage>
    </LabPageLayout>
  );
}

export function ClientWorkspacePage() {
  const { product } = useClientWorkspace();
  return <PlaceholderPage product={product} />;
}
