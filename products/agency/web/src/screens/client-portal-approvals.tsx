import { useNavigate } from "react-router-dom";
import { useListWorkspaceDeliverables } from "@workspace/api-client-react";
import { formatDate, PageHeader } from "@/components/engagement-ui";
import { ClientPortalPage } from "@/components/client-portal-shell";
import { ReviewsScreen } from "@kasitek-labs/ui/screens/reviews";
import "@kasitek-labs/ui/page.css";

/**
 * Client portal approvals adapter (Plan 03 C14): pending deliverables
 * mapped onto the shared @kasitek-labs/ui ReviewsScreen (bare mode
 * inside the portal shell; same list the agency workspace renders).
 */
export default function ClientPortalApprovals() {
  const navigate = useNavigate();
  const { data, isLoading, error } = useListWorkspaceDeliverables();
  const pending = (data ?? [])
    .filter((item) => item.status === "client_review")
    .sort((left, right) => {
      const leftDue = left.dueAt ? new Date(left.dueAt).getTime() : Number.POSITIVE_INFINITY;
      const rightDue = right.dueAt ? new Date(right.dueAt).getTime() : Number.POSITIVE_INFINITY;
      return leftDue - rightDue;
    });

  return (
    <ClientPortalPage>
      <PageHeader
        title="Approvals"
        description="Work waiting for your decision."
      />
      <ReviewsScreen
        bare
        items={pending.map((item) => ({
          id: item.id,
          title: item.title,
          metaLabel: `${item.campaignName || "No campaign"}${item.channel ? ` · ${item.channel}` : ""}`,
          dueLabel: formatDate(item.dueAt),
          status: item.status,
          statusLabel: item.status.replaceAll("_", " ").replace(/\b\w/g, (c) => c.toUpperCase()),
        }))}
        tabs={[{ value: "client_review", label: "Awaiting approval" }]}
        defaultEmpty={{ title: "Nothing waiting for you", description: "New work will appear here." }}
        loading={isLoading}
        error={error ? (error instanceof Error ? error.message : "Could not load your approvals.") : null}
        onOpenItem={(id) => navigate(`/approvals/${id}`)}
      />
    </ClientPortalPage>
  );
}
