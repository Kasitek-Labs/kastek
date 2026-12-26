import { DesignPilotBoundary } from "@/shared/design/pilot-boundary";
import { useEffect, useMemo } from "react";
import { useNavigationType, Navigate, Route, Routes, useLocation, useParams } from "react-router";

import { WorkStoreProvider } from "@/shared/store/work-store";
import { useDemoStore } from "@/shared/store/demo-store";
import { useOptionalRealAuth } from "@/shared/auth/real-auth";
import { AgentsReconciler } from "@/shared/agents/agent-reconciler";
import {
  AssistantProvider,
} from "@/shared/agents/contextual-assistant";

import { AgencyShell } from "@/products/agency/agency-shell";
import {
  AgencyAnalyticsPage,
  AgencyCampaignsPage,
  AgencyMarketingOverviewPage,
  AgencyCampaignsPortfolioPage,
  AgencyClientOverviewPage,
  AgencyClientSettingsPage,
  AgencyClientShell,
  AgencyContentPage,
  AgencyTemplatesPage,
  ClientWorkspacePage,
} from "@/products/agency/client-workspace";
import { AgencyOverviewPage } from "@/products/agency/screens/agency-overview-page";
import { AgencyCalendarPage } from "@/products/agency/screens/agency-calendar-page";
import { AgencyClientsPage } from "@/products/agency/screens/clients-page";
import { AgencyEntryPage } from "@/products/agency/screens/public/agency-landing-page";
import { GrowthShell } from "@/products/growth/growth-shell";
import {
  AgentDetailPage,
} from "@/shared/agents/agent-detail-page";
import { AgentsHubPage } from "@/shared/agents/agent-hub-page";
import { AgentEditPage, AgentNewPage } from "@/shared/agents/agent-wizard-page";
import { AgencyAgentsPortfolioPage } from "@/shared/agents/agency-agents-portfolio-page";
import { MyWorkPage } from "@/products/growth/screens/work/my-work-page";
import { TasksPage } from "@/products/growth/screens/work/tasks-page";
import { CheckoutPage, InvoiceReceiptPage } from "@/products/growth/screens/billing/checkout-page";
import { UpgradePage } from "@/products/growth/screens/billing/upgrade-page";
import { BookingsPage } from "@/products/growth/screens/bookings/bookings-page";
import { GrowthCalendarPage } from "@/products/growth/screens/calendar/calendar-page";
import { CatalogPage } from "@/products/growth/screens/catalog/catalog-page";
import { ConnectionsPage } from "@/products/growth/screens/connections/connections-page";
import { ContactsPage } from "@/products/growth/screens/contacts/contacts-page";
import { DevelopersPage } from "@/products/growth/screens/developers/developers-page";
import { InboxPage } from "@/products/growth/screens/inbox/inbox-page";
import { OverviewPage } from "@/products/growth/screens/overview/overview-page";
import { SalesPage } from "@/products/growth/screens/sales/sales-page";
import { SettingsPage } from "@/products/growth/screens/settings/settings-page";
import { TeamPage } from "@/products/growth/screens/settings/team-page";
import { TemplatesPage } from "@/products/growth/screens/templates/templates-page";
import { GrowthEntryPage } from "@/products/growth/screens/public/growth-landing-page";
import { LabPanel } from "@/shared/lab-panel";
import { isDemoLabMode } from "@/shared/lab-mode";
import { CampaignsPortfolioView } from "@/shared/marketing/campaigns-portfolio-view";
import { CampaignsWorkspace } from "@/shared/marketing/campaigns-workspace";
import { ContentWorkspace } from "@/shared/marketing/content-workspace";
import { MarketingAnalyticsView } from "@/shared/marketing/marketing-analytics-view";
import { MarketingOverview } from "@/shared/marketing/marketing-overview";
import type { MarketingWorkspaceContext } from "@/shared/marketing/marketing-types";
import { DemoChooserPage } from "@/shared/public/demo-chooser-page";
import {
  AuthErrorPage,
  ForgotPasswordPage,
  ResetPasswordPage,
  SignInPage,
  SignUpPage,
  VerifyPage,
} from "@/shared/public/auth-pages";
import {
  AgencyAdminSetupPage,
  AgencyClientActivatePage,
  InviteAcceptPage,
  InviteLookupPage,
} from "@/shared/public/invite-pages";
import { OnboardingPage } from "@/shared/public/onboarding-page";
import { PublicPricingPage } from "@/shared/public/public-pricing-page";
import { RequireSession } from "@/shared/public/require-session";
import { agencyProduct, growthProduct } from "@/shared/products";
import { PlaceholderPage } from "@/shared/screens/placeholder-page";

const GROWTH_MARKETING_CONTEXT: MarketingWorkspaceContext = {
  product: "growth",
  workspaceName: "Fieldwork Coffee",
  campaignsHref: "/growth/campaigns",
  contentHref: "/growth/content",
  templatesHref: "/growth/templates",
  analyticsHref: "/growth/analytics",
  settingsHref: "/growth/connections",
  overviewHref: "/growth/workspace",
};

const PUBLIC_PAGES = [
  "pricing",
  "login",
  "signup",
  "register",
  "verify",
  "forgot-password",
  "reset-password",
  "auth-error",
  "invite",
  "onboarding",
  "setup",
  "activate",
] as const;
const PUBLIC_ALIASES = new Set([
  "/pricing",
  "/login",
  "/signup",
  "/register",
  "/verify",
  "/forgot-password",
  "/reset-password",
  "/auth-error",
  "/invite",
  "/onboarding",
  "/setup",
  "/activate",
]);

function isAliasPathname(pathname: string) {
  return PUBLIC_ALIASES.has(pathname) || pathname.startsWith("/invite/");
}

function isPublicPathname(pathname: string) {
  if (pathname === "/" || pathname === "/catalog") return true;
  if (isAliasPathname(pathname)) return true;
  return ["/growth", "/agency"].some(
    (base) =>
      pathname === base ||
      PUBLIC_PAGES.some((page) => pathname === `${base}/${page}`) ||
      pathname.startsWith(`${base}/invite/`),
  );
}

function PageAlias({ product, page }: { product: DashboardProduct; page: string }) {
  const location = useLocation();
  if (product === "demo") return <Navigate to="/" replace />;
  const base = product === "agency" ? "/agency" : "/growth";
  return <Navigate to={`${base}/${page}${location.search}${location.hash}`} replace />;
}

function InviteAlias({ product }: { product: DashboardProduct }) {
  const { id } = useParams();
  const location = useLocation();
  if (product === "demo") return <Navigate to="/" replace />;
  const base = product === "agency" ? "/agency" : "/growth";
  return (
    <Navigate
      to={`${base}/invite/${encodeURIComponent(id ?? "")}${location.search}${location.hash}`}
      replace
    />
  );
}

function ContactDetailRedirect() {
  const { id } = useParams();
  return (
    <Navigate to={`/growth/contacts?contact=${encodeURIComponent(id ?? "")}`} replace />
  );
}

function PostDetailRedirect() {
  const { id } = useParams();
  return <Navigate to={`/growth/content?edit=${encodeURIComponent(id ?? "")}`} replace />;
}

export type DashboardProduct = "growth" | "agency" | "demo";

function SwitchHost({ port }: { port: string }) {
  const { pathname, search, hash } = useLocation();
  useEffect(() => {
    const target = new URL(window.location.origin);
    target.port = port;
    target.pathname = pathname;
    target.search = search;
    target.hash = hash;
    window.location.replace(target.href);
  }, [port, pathname, search, hash]);
  return null;
}

export function App({ product = "demo" }: { product?: DashboardProduct }) {
  const { pathname } = useLocation();
  const navigation = useNavigationType();
  const home = product === "agency" ? agencyProduct : growthProduct;
  const labMode = isDemoLabMode(product);
  const realAuth = useOptionalRealAuth();
  const { activeOrg } = useDemoStore();
  const isRealMode = realAuth?.mode === "real";
  const activeRealWorkspace = isRealMode
    ? realAuth.workspaces.find((w) => w.id === realAuth.activeWorkspaceId)
    : undefined;
  const growthMarketingContext: MarketingWorkspaceContext = useMemo(
    () => ({
      ...GROWTH_MARKETING_CONTEXT,
      workspaceName: isRealMode
        ? activeRealWorkspace?.name || realAuth?.brandName || "Workspace"
        : activeOrg.name || GROWTH_MARKETING_CONTEXT.workspaceName,
    }),
    [isRealMode, activeRealWorkspace?.name, realAuth?.brandName, activeOrg.name],
  );

  const isGrowthConnectionAlias = product === "growth" && pathname === "/connections";
  if (
    product !== "demo" &&
    pathname !== "/" &&
    pathname !== home.basePath &&
    !pathname.startsWith(home.basePath + "/") &&
    !isAliasPathname(pathname) &&
    !isGrowthConnectionAlias
  ) {
    // Preserve the Lab switcher on the local previews while keeping direct entry product-specific.
    const other = product === "agency" ? growthProduct : agencyProduct;
    if (navigation === "PUSH" && pathname.startsWith(other.basePath + "/")) {
      return <SwitchHost port={product === "agency" ? "3030" : "3031"} />;
    }
    return <Navigate to={home.basePath} replace />;
  }

  const floatingLab = labMode && isPublicPathname(pathname);

  return (
    <WorkStoreProvider>
      <AssistantProvider>
      <AgentsReconciler />
      <Routes>
        <Route
          path="/"
          element={
            product === "demo" ? (
              <DemoChooserPage />
            ) : (
              <Navigate to={home.basePath} replace />
            )
          }
        />
        <Route path="/pricing" element={<PageAlias product={product} page="pricing" />} />
        <Route path="/login" element={<PageAlias product={product} page="login" />} />
        <Route path="/signup" element={<PageAlias product={product} page="signup" />} />
        <Route path="/register" element={<PageAlias product={product} page="signup" />} />
        <Route path="/verify" element={<PageAlias product={product} page="verify" />} />
        <Route
          path="/forgot-password"
          element={<PageAlias product={product} page="forgot-password" />}
        />
        <Route
          path="/reset-password"
          element={<PageAlias product={product} page="reset-password" />}
        />
        <Route path="/auth-error" element={<PageAlias product={product} page="auth-error" />} />
        <Route path="/invite" element={<PageAlias product={product} page="invite" />} />
        <Route path="/invite/:id" element={<InviteAlias product={product} />} />
        <Route path="/onboarding" element={<PageAlias product={product} page="onboarding" />} />
        <Route path="/setup" element={<PageAlias product={product} page="setup" />} />
        <Route path="/activate" element={<PageAlias product={product} page="activate" />} />
        <Route
          path="/catalog"
          element={<Navigate to={labMode ? "/growth/catalog" : "/growth/campaigns"} replace />}
        />
        {product === "growth" ? (
          <Route path="/connections" element={<PageAlias product="growth" page="connections" />} />
        ) : null}

        <Route path="/growth">
          <Route index element={<GrowthEntryPage />} />
          <Route path="pricing" element={<PublicPricingPage product="growth" />} />
          <Route path="login" element={<SignInPage product="growth" />} />
          <Route path="signup" element={<SignUpPage product="growth" />} />
          <Route path="verify" element={<VerifyPage product="growth" />} />
          <Route path="forgot-password" element={<ForgotPasswordPage product="growth" />} />
          <Route path="reset-password" element={<ResetPasswordPage product="growth" />} />
          <Route path="auth-error" element={<AuthErrorPage product="growth" />} />
          <Route path="invite" element={<InviteLookupPage product="growth" />} />
          <Route path="invite/:id" element={<InviteAcceptPage product="growth" />} />
          <Route path="onboarding" element={<OnboardingPage product="growth" />} />
          <Route path="register" element={<Navigate to="/growth/signup" replace />} />
          <Route element={<RequireSession host={product} />}>
            <Route element={<GrowthShell />}>
              <Route path="workspace" element={<OverviewPage />} />
              <Route path="overview" element={<Navigate to="/growth/workspace" replace />} />
              <Route
                path="marketing-overview"
                element={<MarketingOverview context={growthMarketingContext} />}
              />
              <Route path="marketing" element={<Navigate to="/growth/marketing-overview" replace />} />
              <Route path="work" element={<MyWorkPage />} />
              <Route path="tasks" element={<TasksPage />} />
              <Route path="agents" element={<AgentsHubPage />} />
              <Route path="agents/new" element={<AgentNewPage />} />
              <Route path="agents/:agentId" element={<AgentDetailPage />} />
              <Route path="agents/:agentId/edit" element={<AgentEditPage />} />
              <Route path="workspace/settings" element={<SettingsPage />} />
              <Route path="workspace/team" element={<TeamPage />} />
              <Route
                path="workspace/team/new"
                element={<Navigate to="/growth/workspace/team?invite=1" replace />}
              />
              <Route
                path="workspace/notifications"
                element={<Navigate to="/growth/workspace/settings?section=notifications" replace />}
              />
              <Route
                path="workspace/profile"
                element={<Navigate to="/growth/workspace/settings?section=profile" replace />}
              />
              <Route path="upgrade" element={<UpgradePage product="growth" />} />
              <Route path="upgrade/:planKey" element={<Navigate to="/growth/upgrade" replace />} />
              <Route path="checkout" element={<CheckoutPage product="growth" />} />
              <Route
                path="billing/invoices/:invoiceId"
                element={<InvoiceReceiptPage product="growth" />}
              />
              <Route
                path="billing"
                element={<Navigate to="/growth/workspace/settings?section=billing" replace />}
              />

              {/* Marketing section: Campaigns (2-level) · Content · Templates · Analytics */}
              <Route
                path="campaigns"
                element={<CampaignsPortfolioView context={growthMarketingContext} />}
              />
              <Route
                path="campaigns/create"
                element={<Navigate to="/growth/campaigns?new=1" replace />}
              />
              <Route
                path="campaigns/:campaignId"
                element={<CampaignsWorkspace context={growthMarketingContext} />}
              />
              <Route
                path="content"
                element={<ContentWorkspace context={growthMarketingContext} />}
              />
              <Route path="content/posts" element={<Navigate to="/growth/content" replace />} />
              <Route path="content/posts/:id" element={<PostDetailRedirect />} />
              <Route path="content-studio" element={<Navigate to="/growth/content" replace />} />
              <Route
                path="content/planning-concept"
                element={<Navigate to="/growth/content" replace />}
              />
              <Route
                path="content/calendar"
                element={<Navigate to="/growth/content?view=calendar" replace />}
              />
              <Route
                path="content/media"
                element={<Navigate to="/growth/content?view=library" replace />}
              />
              <Route
                path="content/history"
                element={<Navigate to="/growth/content?view=history" replace />}
              />
              <Route
                path="content/templates"
                element={<Navigate to="/growth/content?view=templates" replace />}
              />
              <Route
                path="content/analytics"
                element={<MarketingAnalyticsView context={growthMarketingContext} />}
              />
              <Route
                path="analytics"
                element={<MarketingAnalyticsView context={growthMarketingContext} />}
              />
              <Route
                path="templates"
                element={<TemplatesPage campaignsHref={growthMarketingContext.campaignsHref} />}
              />

              {/* Customer */}
              <Route path="inbox" element={<InboxPage />} />
              <Route path="contacts" element={<ContactsPage />} />
              <Route path="contacts/:id" element={<ContactDetailRedirect />} />
              <Route path="calls" element={<Navigate to="/growth/inbox" replace />} />
              <Route path="bookings" element={<BookingsPage />} />
              <Route path="sales" element={<SalesPage />} />
              <Route path="calendar" element={<GrowthCalendarPage />} />

              {/* Manage & Home */}
              <Route path="developers" element={<DevelopersPage />} />
              <Route path="developers/api-keys" element={<DevelopersPage />} />
              <Route path="developers/api" element={<DevelopersPage />} />
              <Route path="developers/cli" element={<DevelopersPage />} />
              <Route path="developers/mcp" element={<DevelopersPage />} />
              <Route path="developers/resources" element={<DevelopersPage />} />
              <Route path="connections" element={<ConnectionsPage />} />
              <Route
                path="catalog"
                element={
                  labMode ? (
                    <CatalogPage product={growthProduct} />
                  ) : (
                    <Navigate to="/growth/campaigns" replace />
                  )
                }
              />
              <Route path="*" element={<PlaceholderPage product={growthProduct} />} />
            </Route>
          </Route>
        </Route>

        {/* Agency client workspace — mirrors Marketing (Campaigns 2-level, Content, Templates, Analytics) */}
        <Route path="/agency/clients/:clientId">
          <Route element={<RequireSession host={product} />}>
            <Route element={<DesignPilotBoundary product="agency"><AgencyClientShell /></DesignPilotBoundary>}>
              <Route index element={<Navigate to="overview" replace />} />
              <Route path="overview" element={<AgencyClientOverviewPage />} />
              <Route path="agents" element={<AgentsHubPage />} />
              <Route path="agents/new" element={<AgentNewPage />} />
              <Route path="agents/:agentId" element={<AgentDetailPage />} />
              <Route path="agents/:agentId/edit" element={<AgentEditPage />} />
              <Route path="marketing-overview" element={<AgencyMarketingOverviewPage />} />
              <Route path="campaigns" element={<AgencyCampaignsPortfolioPage />} />
              <Route path="campaigns/:campaignId" element={<AgencyCampaignsPage />} />
              <Route path="content" element={<AgencyContentPage />} />
              <Route path="templates" element={<AgencyTemplatesPage />} />
              <Route path="analytics" element={<AgencyAnalyticsPage />} />
              <Route path="settings" element={<AgencyClientSettingsPage />} />
              <Route path="*" element={<ClientWorkspacePage />} />
            </Route>
          </Route>
        </Route>

        <Route path="/agency">
          <Route index element={<AgencyEntryPage />} />
          <Route path="pricing" element={<PublicPricingPage product="agency" />} />
          <Route path="login" element={<SignInPage product="agency" />} />
          <Route path="signup" element={<SignUpPage product="agency" />} />
          <Route path="verify" element={<VerifyPage product="agency" />} />
          <Route path="forgot-password" element={<ForgotPasswordPage product="agency" />} />
          <Route path="reset-password" element={<ResetPasswordPage product="agency" />} />
          <Route path="auth-error" element={<AuthErrorPage product="agency" />} />
          <Route path="invite" element={<InviteLookupPage product="agency" />} />
          <Route path="invite/:id" element={<InviteAcceptPage product="agency" />} />
          <Route path="setup" element={<AgencyAdminSetupPage />} />
          <Route path="activate" element={<AgencyClientActivatePage />} />
          <Route path="onboarding" element={<OnboardingPage product="agency" />} />
          <Route path="register" element={<Navigate to="/agency/signup" replace />} />
          <Route element={<RequireSession host={product} />}>
            <Route element={<AgencyShell />}>
              <Route path="overview" element={<AgencyOverviewPage />} />
              <Route path="clients" element={<AgencyClientsPage />} />
              <Route path="agents" element={<AgencyAgentsPortfolioPage />} />
              <Route path="agents/new" element={<Navigate to="/agency/clients" replace />} />
              <Route path="calendar" element={<AgencyCalendarPage />} />
              <Route path="members" element={<TeamPage product="agency" />} />
              <Route path="upgrade" element={<UpgradePage product="agency" />} />
              <Route path="checkout" element={<CheckoutPage product="agency" />} />
              <Route
                path="billing/invoices/:invoiceId"
                element={<InvoiceReceiptPage product="agency" />}
              />
              <Route
                path="catalog"
                element={
                  labMode ? (
                    <CatalogPage product={agencyProduct} />
                  ) : (
                    <Navigate to="/agency/overview" replace />
                  )
                }
              />
              <Route path="settings" element={<SettingsPage product="agency" />} />
              <Route path="*" element={<Navigate to="/agency/overview" replace />} />
            </Route>
          </Route>
        </Route>

        <Route
          path="*"
          element={<Navigate to={product === "demo" ? "/" : home.basePath} replace />}
        />
      </Routes>
      </AssistantProvider>
      {labMode ? <LabPanel product={product} floating={floatingLab} /> : null}
    </WorkStoreProvider>
  );
}
