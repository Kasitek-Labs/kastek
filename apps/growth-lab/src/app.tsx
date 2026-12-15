import { Navigate, Route, Routes, useLocation, useParams } from "react-router";

import { WorkStoreProvider } from "@/shared/store/work-store";

import { GrowthShell } from "@/products/growth/growth-shell";
import { UpgradePage } from "@/products/growth/screens/billing/upgrade-page";
import { BookingsPage } from "@/products/growth/screens/bookings/bookings-page";
import { CallsPage } from "@/products/growth/screens/calls/calls-page";
import { GrowthCalendarPage } from "@/products/growth/screens/calendar/calendar-page";
import { CatalogPage } from "@/products/growth/screens/catalog/catalog-page";
import { ConnectionsPage } from "@/products/growth/screens/connections/connections-page";
import { ContactsPage } from "@/products/growth/screens/contacts/contacts-page";
import { DevelopersPage } from "@/products/growth/screens/developers/developers-page";
import { InboxPage } from "@/products/growth/screens/inbox/inbox-page";
import { OverviewPage } from "@/products/growth/screens/overview/overview-page";
import { SettingsPage } from "@/products/growth/screens/settings/settings-page";
import { TeamPage } from "@/products/growth/screens/settings/team-page";
import { TemplatesPage } from "@/products/growth/screens/templates/templates-page";
import { MyWorkPage } from "@/products/growth/screens/work/my-work-page";
import { TasksPage } from "@/products/growth/screens/work/tasks-page";
import { LabPanel } from "@/shared/lab-panel";
import { CampaignsPortfolioView } from "@/shared/marketing/campaigns-portfolio-view";
import { CampaignsWorkspace } from "@/shared/marketing/campaigns-workspace";
import { ContentWorkspace } from "@/shared/marketing/content-workspace";
import { LabContentPage } from "@/shared/marketing/lab-content-page";
import { MarketingAnalyticsView } from "@/shared/marketing/marketing-analytics-view";
import type { MarketingWorkspaceContext } from "@/shared/marketing/marketing-types";
import { growthProduct } from "@/shared/products";
import { PlaceholderPage } from "@/shared/screens/placeholder-page";

const GROWTH_MARKETING_CONTEXT: MarketingWorkspaceContext = {
  product: "growth",
  workspaceName: "Fieldwork Coffee",
  campaignsHref: "/campaigns",
  contentHref: "/content",
  templatesHref: "/templates",
  analyticsHref: "/analytics",
  settingsHref: "/connections",
  overviewHref: "/overview",
};

const IS_DEMO = import.meta.env.VITE_KASITEK_DEMO === "true";
import { featureVisibleInDemo } from "@kasitek-labs/ui/features";
import { isFeatureEnabled } from "@/shared/demo";

// Legacy combined-Lab bookmarks carried /growth or /agency prefixes.
// Strip the prefix and preserve path + query (campaign IDs, client context).
function LegacyPrefixRedirect({ prefix }: { prefix: string }) {
  const { pathname, search } = useLocation();
  const to = pathname.slice(prefix.length) || "/";
  return <Navigate to={`${to}${search}`} replace />;
}

function ContactDetailRedirect() {
  const { id } = useParams();
  return (
    <Navigate to={`/contacts?contact=${encodeURIComponent(id ?? "")}`} replace />
  );
}

function PostDetailRedirect() {
  const { id } = useParams();
  return <Navigate to={`/content?edit=${encodeURIComponent(id ?? "")}`} replace />;
}

export function App() {
  return (
    <WorkStoreProvider>
      <Routes>
        <Route path="/" element={<GrowthShell />}>
          <Route index element={<Navigate to="/campaigns" replace />} />
          <Route path="workspace" element={<OverviewPage />} />
          <Route path="work" element={!isFeatureEnabled("work") ? <Navigate to="/campaigns" replace /> : <MyWorkPage />} />
          <Route path="tasks" element={!isFeatureEnabled("tasks") ? <Navigate to="/campaigns" replace /> : <TasksPage />} />
          <Route path="workspace/settings" element={<SettingsPage />} />
          <Route path="workspace/team" element={<TeamPage />} />
          <Route
            path="workspace/team/new"
            element={<Navigate to="/workspace/team?invite=1" replace />}
          />
          <Route
            path="workspace/notifications"
            element={<Navigate to="/workspace/settings?section=notifications" replace />}
          />
          <Route
            path="workspace/profile"
            element={<Navigate to="/workspace/settings?section=profile" replace />}
          />
          <Route path="upgrade" element={<UpgradePage />} />
          <Route path="upgrade/:planKey" element={<Navigate to="/upgrade" replace />} />
          <Route
            path="billing"
            element={<Navigate to="/workspace/settings?section=billing" replace />}
          />

          {/* Marketing section: Campaigns (2-level) · Content · Templates · Analytics */}
          <Route
            path="campaigns"
            element={<CampaignsPortfolioView context={GROWTH_MARKETING_CONTEXT} />}
          />
          <Route
            path="campaigns/create"
            element={<Navigate to="/campaigns?new=1" replace />}
          />
          <Route
            path="campaigns/:campaignId"
            element={<CampaignsWorkspace context={GROWTH_MARKETING_CONTEXT} />}
          />
          <Route
            path="content"
            element={<LabContentPage context={GROWTH_MARKETING_CONTEXT} />}
          />
          <Route path="content/posts" element={<Navigate to="/content" replace />} />
          <Route path="content/posts/:id" element={<PostDetailRedirect />} />
          <Route path="content-studio" element={<Navigate to="/content" replace />} />
          <Route
            path="content/planning-concept"
            element={<Navigate to="/content" replace />}
          />
          <Route path="content/calendar" element={<Navigate to="/content?view=calendar" replace />} />
          <Route path="content/media" element={<Navigate to="/content?view=library" replace />} />
          <Route path="content/history" element={<Navigate to="/content?view=history" replace />} />
          <Route path="content/templates" element={<Navigate to="/content?view=templates" replace />} />
          <Route
            path="content/analytics"
            element={<MarketingAnalyticsView context={GROWTH_MARKETING_CONTEXT} />}
          />
          <Route
            path="analytics"
            element={<MarketingAnalyticsView context={GROWTH_MARKETING_CONTEXT} />}
          />
          <Route
            path="templates"
            element={<TemplatesPage campaignsHref={GROWTH_MARKETING_CONTEXT.campaignsHref} />}
          />

          {/* Customer */}
          <Route path="inbox" element={<InboxPage />} />
          <Route path="contacts" element={<ContactsPage />} />
          <Route path="contacts/:id" element={<ContactDetailRedirect />} />
          <Route path="calls" element={<CallsPage />} />
          <Route path="bookings" element={<BookingsPage />} />
          <Route path="calendar" element={<GrowthCalendarPage />} />

          {/* Manage & Home */}
          <Route path="developers" element={<DevelopersPage />} />
          <Route path="developers/api-keys" element={<DevelopersPage />} />
          <Route path="developers/api" element={<DevelopersPage />} />
          <Route path="developers/cli" element={<DevelopersPage />} />
          <Route path="developers/mcp" element={<DevelopersPage />} />
          <Route path="developers/resources" element={<DevelopersPage />} />
          <Route path="connections" element={<ConnectionsPage />} />
          <Route path="catalog" element={!isFeatureEnabled("catalog") ? <Navigate to="/campaigns" replace /> : <CatalogPage product={growthProduct} />} />
          <Route path="*" element={<PlaceholderPage product={growthProduct} />} />
        </Route>
        <Route path="/growth/*" element={<LegacyPrefixRedirect prefix="/growth" />} />
        <Route path="*" element={<Navigate to="/campaigns" replace />} />
      </Routes>
      <LabPanel floating={false} />
    </WorkStoreProvider>
  );
}
