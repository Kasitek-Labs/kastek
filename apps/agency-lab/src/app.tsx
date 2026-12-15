import { Navigate, Route, Routes, useLocation } from "react-router";

import { WorkStoreProvider } from "@/shared/store/work-store";

import { AgencyShell } from "@/products/agency/agency-shell";
import {
  AgencyAnalyticsPage,
  AgencyCampaignsPage,
  AgencyCampaignsPortfolioPage,
  AgencyClientOverviewPage,
  AgencyClientSettingsPage,
  AgencyClientShell,
  AgencyContentPage,
  AgencyTemplatesPage,
  ClientWorkspacePage,
} from "@/products/agency/client-workspace";
import { CatalogPage } from "@/products/agency/screens/catalog-page";
import { AgencyOverviewPage } from "@/products/agency/screens/agency-overview-page";
import { AgencyClientsPage } from "@/products/agency/screens/clients-page";
import { agencyProduct } from "@/shared/products";
import { LabPanel } from "@/shared/lab-panel";
import { PlaceholderPage } from "@/shared/screens/placeholder-page";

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

export function App() {
  return (
    <WorkStoreProvider>
      <Routes>
        <Route path="/" element={<AgencyShell />}>
          <Route index element={<Navigate to="/overview" replace />} />
          <Route path="overview" element={<AgencyOverviewPage />} />
          <Route path="clients" element={<AgencyClientsPage />} />
          <Route path="members" element={!isFeatureEnabled("members") ? <Navigate to="/overview" replace /> : <PlaceholderPage product={agencyProduct} />} />
          <Route path="catalog" element={!isFeatureEnabled("catalog") ? <Navigate to="/overview" replace /> : <CatalogPage product={agencyProduct} />} />
          <Route path="settings" element={!isFeatureEnabled("settings") ? <Navigate to="/overview" replace /> : <PlaceholderPage product={agencyProduct} />} />
          <Route path="*" element={<PlaceholderPage product={agencyProduct} />} />
        </Route>

        {/* Agency client workspace — mirrors Marketing (Campaigns 2-level, Content, Templates, Analytics) */}
        <Route path="/clients/:clientId" element={<AgencyClientShell />}>
          <Route index element={<Navigate to="overview" replace />} />
          <Route path="overview" element={<AgencyClientOverviewPage />} />
          <Route path="campaigns" element={<AgencyCampaignsPortfolioPage />} />
          <Route path="campaigns/:campaignId" element={<AgencyCampaignsPage />} />
          <Route path="content" element={<AgencyContentPage />} />
          <Route path="templates" element={<AgencyTemplatesPage />} />
          <Route path="analytics" element={<AgencyAnalyticsPage />} />
          <Route path="settings" element={<AgencyClientSettingsPage />} />
          <Route path="*" element={<ClientWorkspacePage />} />
        </Route>

        <Route path="/agency/*" element={<LegacyPrefixRedirect prefix="/agency" />} />
        <Route path="*" element={<Navigate to="/overview" replace />} />
      </Routes>
      <LabPanel floating={false} />
    </WorkStoreProvider>
  );
}
