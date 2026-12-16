import { Navigate, Outlet, useLocation } from "react-router";

import { accessibleWorkspacesForAccount } from "@/shared/simulation/actions";
import { useDemoStore } from "@/shared/store/demo-store";

export function RequireSession({ host }: { host: "growth" | "agency" | "demo" }) {
  const { session, account, sim } = useDemoStore();
  const location = useLocation();
  const routeProduct = location.pathname.startsWith("/agency") ? "agency" : "growth";

  if (session.status === "expired") {
    const returnTo = `${location.pathname}${location.search}`;
    return (
      <Navigate
        to={`/${routeProduct}/login?returnTo=${encodeURIComponent(returnTo)}&expired=1`}
        replace
      />
    );
  }

  if (session.status !== "signed-in" || !account) {
    const target = host === "growth" ? "/growth" : host === "agency" ? "/agency" : "/";
    return <Navigate to={target} replace />;
  }

  const clientMatch = location.pathname.match(/^\/agency\/clients\/([^/]+)/);
  if (clientMatch) {
    const clientId = decodeURIComponent(clientMatch[1] ?? "");
    const grants = sim.memberships.filter(
      (membership) => membership.userId === account.id && membership.workspaceId === "agency-studio",
    );
    const allowed = grants.some(
      (membership) => membership.role !== "reviewer" || membership.clientId === clientId,
    );
    if (!allowed) {
      const reviewerGrant = grants.find((membership) => membership.role === "reviewer");
      if (reviewerGrant?.clientId) {
        return <Navigate to={`/agency/clients/${reviewerGrant.clientId}/overview`} replace />;
      }
      const hasAgencyWorkspace = accessibleWorkspacesForAccount(sim, account.id, "agency").length > 0;
      return <Navigate to={hasAgencyWorkspace ? "/agency/overview" : "/agency/onboarding"} replace />;
    }
    return <Outlet />;
  }

  const workspaces = accessibleWorkspacesForAccount(sim, account.id, routeProduct);
  if (routeProduct === "agency") {
    const reviewerGrant = sim.memberships.find(
      (membership) =>
        membership.userId === account.id && membership.role === "reviewer" && membership.clientId,
    );
    if (reviewerGrant?.clientId) {
      return <Navigate to={`/agency/clients/${reviewerGrant.clientId}/overview`} replace />;
    }
  }
  if (workspaces.length === 0) {
    return <Navigate to={`/${routeProduct}/onboarding`} replace />;
  }
  return <Outlet />;
}
