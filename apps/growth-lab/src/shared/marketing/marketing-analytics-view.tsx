import { Page, PageLayout } from "@kasitek-labs/ui/page";
import type { MarketingWorkspaceContext } from "./marketing-types";
import { Results } from "./results";

/**
 * Lab Analytics adapter (Plan 03 C11): shared Page chrome around the
 * marketing Results view (demo adapter data) — same chrome production
 * renders via its analytics overview adapter.
 */
export function MarketingAnalyticsView({ context }: { context: MarketingWorkspaceContext }) {
  return (
    <PageLayout>
      <Page title="Analytics" description={context.workspaceName}>
        <Results />
      </Page>
    </PageLayout>
  );
}
