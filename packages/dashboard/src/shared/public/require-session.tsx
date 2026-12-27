import { Navigate, Outlet, useLocation } from "react-router";

import { useRealAuth } from "@/shared/auth/real-auth";
import { useDashboardHostOptions } from "@/shared/host-options";
import { accessibleWorkspacesForAccount } from "@/shared/simulation/actions";
import { useDemoStore } from "@/shared/store/demo-store";

export function RequireSession({ host }: { host: "growth" | "agency" | "demo" }) {
  const { session, account, sim } = useDemoStore();
  const realAuth = useRealAuth();
  const hostOptions = useDashboardHostOptions();
  const location = useLocation();
  const routeProduct = location.pathname.startsWith("/agency") ? "agency" : "growth";

  if (realAuth.mode === "real" && realAuth.loading) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="kt-public-theme"
        style={{
          minHeight: "100vh",
          display: "grid",
          placeItems: "center",
          background: "var(--auth-bg)",
          color: "var(--auth-muted)",
          fontSize: 13,
        }}
      >
        Loading…
      </div>
    );
  }

  if (session.status === "expired") {
    const returnTo = `${location.pathname}${location.search}`;
    return (
      <Navigate
        to={`/${routeProduct}/login?returnTo=${encodeURIComponent(returnTo)}&expired=1`}
        replace
      />
    );
  }

  if (session.status === "unverified") {
    return (
      <Navigate
        to={`/${routeProduct}/login?returnTo=${encodeURIComponent(
          `${location.pathname}${location.search}`,
        )}&verify=1`}
        replace
      />
    );
  }

  if (session.status !== "signed-in" || !account) {
    const target =
      host === "growth"
        ? (hostOptions.growthEntryRedirect ?? "/growth")
        : host === "agency"
          ? (hostOptions.landingAtRoot ? "/" : "/agency")
          : "/";
    return <Navigate to={target} replace />;
  }

  const clientMatch = location.pathname.match(/^\/agency\/clients\/([^/]+)/);
  if (clientMatch) {
    const clientId = decodeURIComponent(clientMatch[1] ?? "");
    const client = sim.clients.find((item) => item.id === clientId);
    const workspaceId = client?.workspaceId ?? "agency-studio";
    const grants = sim.memberships.filter(
      (membership) => membership.userId === account.id && membership.workspaceId === workspaceId,
    );
    const allowed =
      Boolean(client) &&
      grants.some(
        (membership) => membership.role !== "reviewer" || membership.clientId === clientId,
      );
    if (!allowed) {
      const reviewerGrant = grants.find(
        (membership) =>
          membership.role === "reviewer" &&
          membership.clientId &&
          sim.clients.some((item) => item.id === membership.clientId),
      );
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
      if (location.pathname === "/agency/calendar") return <Outlet />;
      return <Navigate to={`/agency/clients/${reviewerGrant.clientId}/overview`} replace />;
    }
  }
  if (workspaces.length === 0) {
    return <Navigate to={`/${routeProduct}/onboarding`} replace />;
  }
  return <Outlet />;
}
