import { LabPage, LabPageLayout } from "../components/lab-page";

export function AgencyMarketingUnavailable() {
  return (
    <LabPageLayout>
      <LabPage title="Marketing unavailable">
        <section className="lab-glass-card space-y-2 text-sm" role="status">
          <p className="font-medium text-foreground">Marketing is not available in Agency yet.</p>
          <p className="text-muted-foreground">
            Agency workspaces do not include marketing campaigns, content or analytics.
          </p>
        </section>
      </LabPage>
    </LabPageLayout>
  );
}
