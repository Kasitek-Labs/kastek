import * as React from "react";
import { Link, Navigate, Outlet, useLocation, useNavigate, useParams } from "react-router";

import { TemplatesPage } from "@/products/agency/screens/templates-page";
import { LabPage, LabPageLayout, LabPill } from "@/shared/components/lab-page";
import { CampaignsPortfolioView } from "@/shared/marketing/campaigns-portfolio-view";
import { CampaignsWorkspace } from "@/shared/marketing/campaigns-workspace";
import {
  MarketingConnectionsList,
  type MarketingConnectionFilter,
} from "@/shared/marketing/connections-workspace";
import { AgencyCommitmentsSection, evaluateDeliveryExceptions } from "@/shared/marketing/agency-commitments";
import { ContentWorkspace } from "@/shared/marketing/content-workspace";
import { LabContentPage } from "@/shared/marketing/lab-content-page";
import { MarketingAnalyticsView } from "@/shared/marketing/marketing-analytics-view";
import { useMarketingStore } from "@/shared/marketing/marketing-store";
import { MarketingTools } from "@/shared/marketing/marketing-tools";
import type { MarketingWorkspaceContext } from "@/shared/marketing/marketing-types";
import { getActiveNavItem, getSectionLabel, type ProductConfig } from "@/shared/products";
import {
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
import { AppShell } from "@kasitek-labs/ui/shell/app-shell";
import { ProductSwitcher } from "@/shared/shell/product-switcher";
import {
  buildShellCommands,
  LabAccountMenu,
  LabNotificationsMenu,
  LabSidebarAccountButton,
} from "@/shared/shell-adapter";
import { useDemoStore } from "@/shared/store/demo-store";
import { useTheme } from "@/shared/theme";

import { ClientMenu } from "./components/client-menu";
import { getAgencyClient, type AgencyClient } from "./data/clients";

type ClientWorkspaceValue = {
  client: AgencyClient;
  product: ProductConfig;
  marketingContext: MarketingWorkspaceContext;
};

const ClientWorkspaceContext = React.createContext<ClientWorkspaceValue | null>(null);

function makeClientProduct(client: AgencyClient): ProductConfig {
  const base = `/clients/${client.id}`;
  return {
    id: "agency",
    name: "Agency",
    tagline: "Partner and client workspaces",
    basePath: base,
    homeHref: `${base}/overview`,
    homeLabel: "Overview",
    settingsHref: `${base}/settings`,
    catalogHref: "/catalog",
    navGroups: [
      {
        label: "Client",
        items: [
          { name: "Overview", href: `${base}/overview`, icon: OverviewIcon },
          { name: "Business profile", href: `${base}/brief`, icon: BusinessProfileIcon },
          { name: "Work", href: `${base}/work`, icon: WorkIcon },
          { name: "Team", href: `${base}/team`, icon: TeamIcon },
          { name: "Portal", href: `${base}/portal`, icon: PortalIcon },
          { name: "Connections", href: `${base}/settings`, icon: ConnectionsIcon },
        ],
      },
      {
        label: "Marketing",
        items: [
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
  const location = useLocation();
  const navigate = useNavigate();
  const { state, reset, unreadCount } = useDemoStore();
  const { theme, toggleTheme } = useTheme();
  const client = getAgencyClient(clientId);

  if (!client) return <Navigate to="/clients" replace />;

  const product = makeClientProduct(client);
  const base = `/clients/${client.id}`;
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

  const commands = buildShellCommands({
    product,
    navigate,
    toggleTheme,
    onResetDemo: reset,
  });

  return (
    <ClientWorkspaceContext.Provider value={{ client, product, marketingContext }}>
      <AppShell
        product={product}
        brand={<ClientMenu client={client} />}
        contextLabel={client.name}
        sidebarLeading={
          <Link to="/clients" className="lab-back-link">
            <ClientsIcon className="size-4 shrink-0" />
            Clients
          </Link>
        }
        pathname={location.pathname}
        sectionLabel={getSectionLabel(product, location.pathname)}
        activeHref={getActiveNavItem(product, location.pathname)?.href ?? null}
        unreadCount={unreadCount}
        theme={theme}
        onToggleTheme={toggleTheme}
        onNavigateItem={(href) => navigate(href)}
        onOpenLab={() => window.dispatchEvent(new Event("kasitek:open-lab"))}
        commands={commands}
        productSwitcher={<ProductSwitcher current={product} />}
        accountButton={<LabSidebarAccountButton />}
        notifications={<LabNotificationsMenu />}
        contentTop={<MarketingTools />}
        account={
          <LabAccountMenu>
            <button type="button" aria-label="Account" className="lab-avatar-button">
              {state.user.initials}
            </button>
          </LabAccountMenu>
        }
      >
        <Outlet />
      </AppShell>
    </ClientWorkspaceContext.Provider>
  );
}

export function useClientWorkspace() {
  const value = React.useContext(ClientWorkspaceContext);
  if (!value) throw new Error("useClientWorkspace must be used inside AgencyClientShell");
  return value;
}

export function AgencyCampaignsPortfolioPage() {
  const { marketingContext } = useClientWorkspace();
  return <CampaignsPortfolioView context={marketingContext} />;
}

export function AgencyCampaignsPage() {
  const { marketingContext } = useClientWorkspace();
  return <CampaignsWorkspace context={marketingContext} />;
}

export function AgencyContentPage() {
  const { marketingContext } = useClientWorkspace();
  return <LabContentPage context={marketingContext} />;
}

export function AgencyTemplatesPage() {
  const { marketingContext } = useClientWorkspace();
  return <TemplatesPage campaignsHref={marketingContext.campaignsHref} />;
}

export function AgencyAnalyticsPage() {
  const { marketingContext } = useClientWorkspace();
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
  const { connections } = useMarketingStore();
  const [filter, setFilter] = React.useState<MarketingConnectionFilter>("ALL");

  const connected = connections.filter((c) => c.status === "connected").length;
  const expired = connections.filter((c) => c.status === "expired").length;
  const disconnected = connections.filter((c) => c.status === "disconnected").length;

  return (
    <LabPageLayout>
      <LabPage
        title={`${client.name} · Settings & Connections`}
        description="Manage this client's social pages, messaging accounts, and workspace profile."
        toolbar={
          <nav className="lab-tabs" aria-label="Client connection views">
            {connectionFilters.map((item) => (
              <button
                key={item.value}
                type="button"
                className={`lab-tab${filter === item.value ? " is-active" : ""}`}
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
              </button>
            ))}
          </nav>
        }
      >
        <section className="lab-section mb-5 rounded-xl border bg-card p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-medium text-foreground">{client.name}</h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Client contact: {client.contactName} · {client.website} · Isolated workspace scope
              </p>
            </div>
            <LabPill tone="neutral">Client workspace isolated</LabPill>
          </div>
        </section>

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
  const { state, campaigns, connections } = useMarketingStore();
  const exceptions = evaluateDeliveryExceptions(state);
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
