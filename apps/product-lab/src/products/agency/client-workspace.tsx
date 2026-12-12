import * as React from "react";
import { Link, Navigate, useParams } from "react-router";

import { TemplatesPage } from "@/products/growth/screens/templates/templates-page";
import { CampaignsPortfolioView } from "@/shared/marketing/campaigns-portfolio-view";
import { CampaignsWorkspace } from "@/shared/marketing/campaigns-workspace";
import { ContentWorkspace } from "@/shared/marketing/content-workspace";
import { MarketingAnalyticsView } from "@/shared/marketing/marketing-analytics-view";
import type { MarketingWorkspaceContext } from "@/shared/marketing/marketing-types";
import type { ProductConfig } from "@/shared/products";
import {
  AnalyticsIcon,
  BusinessProfileIcon,
  CampaignsIcon,
  ClientsIcon,
  ContentIcon,
  OverviewIcon,
  PortalIcon,
  TeamIcon,
  TemplatesIcon,
  WorkIcon,
} from "@/shared/icons";
import { PlaceholderPage } from "@/shared/screens/placeholder-page";
import { AppShell } from "@/shared/shell/app-shell";

import { ClientMenu } from "./components/client-menu";
import { getAgencyClient, type AgencyClient } from "./data/clients";

type ClientWorkspaceValue = {
  client: AgencyClient;
  product: ProductConfig;
  marketingContext: MarketingWorkspaceContext;
};

const ClientWorkspaceContext = React.createContext<ClientWorkspaceValue | null>(null);

function makeClientProduct(client: AgencyClient): ProductConfig {
  const base = `/agency/clients/${client.id}`;
  return {
    id: "agency",
    name: "Agency",
    tagline: "Partner and client workspaces",
    basePath: base,
    homeHref: `${base}/overview`,
    homeLabel: "Overview",
    settingsHref: `${base}/settings`,
    catalogHref: "/agency/catalog",
    navGroups: [
      {
        label: "Client",
        items: [
          { name: "Overview", href: `${base}/overview`, icon: OverviewIcon },
          { name: "Business profile", href: `${base}/brief`, icon: BusinessProfileIcon },
          { name: "Work", href: `${base}/work`, icon: WorkIcon },
          { name: "Team", href: `${base}/team`, icon: TeamIcon },
          { name: "Portal", href: `${base}/portal`, icon: PortalIcon },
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
  const client = getAgencyClient(clientId);

  if (!client) return <Navigate to="/agency/clients" replace />;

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
  };

  return (
    <ClientWorkspaceContext.Provider value={{ client, product, marketingContext }}>
      <AppShell
        product={product}
        brand={<ClientMenu client={client} />}
        contextLabel={client.name}
        sidebarLeading={
          <Link to="/agency/clients" className="lab-back-link">
            <ClientsIcon className="size-4 shrink-0" />
            Clients
          </Link>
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
  return <ContentWorkspace context={marketingContext} />;
}

export function AgencyTemplatesPage() {
  const { marketingContext } = useClientWorkspace();
  return <TemplatesPage campaignsHref={marketingContext.campaignsHref} />;
}

export function AgencyAnalyticsPage() {
  const { marketingContext } = useClientWorkspace();
  return <MarketingAnalyticsView context={marketingContext} />;
}

export function ClientWorkspacePage() {
  const { product } = useClientWorkspace();
  return <PlaceholderPage product={product} />;
}
