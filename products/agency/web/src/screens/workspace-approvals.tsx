"use client";

import { useNavigate } from "react-router-dom";
import { useListWorkspaceDeliverables } from "@workspace/api-client-react";
import { Layout } from "@/components/layout";
import { ProtectedRoute } from "@/lib/auth";
import { TENANT_ROUTE_ACCESS } from "@/lib/tenant-access";
import { formatDate, WorkspacePage } from "@/components/engagement-ui";
import { useWorkspaceHref } from "@/lib/embedded-workspace";
import { ReviewsScreen } from "@kasitek-labs/ui/screens/reviews";
import "@kasitek-labs/ui/page.css";

const FILTERS = [
  ["client_review", "Awaiting approval"],
  ["changes_requested", "Changes requested"],
  ["approved", "Approved"],
] as const;

const EMPTY = {
  client_review: {
    title: "Nothing awaiting approval",
    description: "Submitted work will appear here.",
  },
  changes_requested: {
    title: "No changes requested",
    description: "Work the client sends back will appear here.",
  },
  approved: {
    title: "No approved work yet",
    description: "Approved work will appear here.",
  },
} as const;

/**
 * Agency workspace approvals adapter (Plan 03 C14): deliverables from
 * the workspace API mapped onto the shared @kasitek-labs/ui
 * ReviewsScreen (same list the client portal renders).
 */
export default function WorkspaceApprovalsScreen() {
  const navigate = useNavigate();
  const workspaceHref = useWorkspaceHref();
  const { data, isLoading, error } = useListWorkspaceDeliverables();

  return (
    <ProtectedRoute allowedRoles={TENANT_ROUTE_ACCESS.approvals}>
      <Layout>
        <WorkspacePage>
          <ReviewsScreen
            title="Approvals"
            description="Work waiting on a decision."
            items={(data ?? []).map((deliverable) => ({
              id: deliverable.id,
              title: deliverable.title,
              metaLabel: `${deliverable.campaignName || "No campaign"}${deliverable.channel ? ` · ${deliverable.channel}` : ""}`,
              dueLabel: formatDate(deliverable.dueAt),
              status: deliverable.status,
              statusLabel: deliverable.status.replaceAll("_", " ").replace(/\b\w/g, (c) => c.toUpperCase()),
            }))}
            tabs={FILTERS.map(([value, label]) => ({ value, label }))}
            initialTab="client_review"
            emptyByTab={EMPTY}
            loading={isLoading}
            error={error ? (error instanceof Error ? error.message : "Could not load approvals.") : null}
            onOpenItem={(id) => navigate(workspaceHref(`/work/${id}`))}
          />
        </WorkspacePage>
      </Layout>
    </ProtectedRoute>
  );
}
