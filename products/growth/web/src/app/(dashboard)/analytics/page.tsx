import { redirect } from "react-router";

import { AnalyticsCatalogStatus } from "@/components/analytics/analytics-catalog-status";
import { WorkspaceAnalyticsOverview } from "@/components/dashboard/workspace-analytics-overview";
import { Page, PageLayout } from "@kasitek-labs/ui/page";
import "@kasitek-labs/ui/page.css";
import { fetchBillingSummary, planAllowsAnalytics } from "@/lib/billing";
import { getWorkspaceSession } from "@/lib/core-auth";

export function meta() { return [{ title: "Analytics | KasiTek" }, { name: "robots", content: "noindex, nofollow" }]; }

export async function clientLoader({ request }: { request: Request }) {
  const session = await getWorkspaceSession(request);
  if (!session?.user?.id) throw redirect("/login");
  const summary = await fetchBillingSummary().catch(() => null);
  if (!planAllowsAnalytics(summary)) throw redirect("/upgrade");
  return null;
}

export default function AnalyticsPage() {
  return (
    <PageLayout>
      <Page title="Analytics" description="Reporting">
        <AnalyticsCatalogStatus />
        <WorkspaceAnalyticsOverview />
      </Page>
    </PageLayout>
  );
}
