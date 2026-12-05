import { lazy, Suspense } from "react";
import { Navigate, Routes, Route, useParams, useSearchParams } from "react-router-dom";
import { useTenantContext } from "@/lib/tenant-context-provider";
import { useAgencyContext } from "@/lib/agency-context-provider";
const screens = import.meta.glob<{ default: React.ComponentType<any> }>(
  "./screens/*.tsx",
);
function screen(name: string) {
  return lazy(screens[`./screens/${name}.tsx`]);
}
const Home = screen("tenant-home"),
  Login = screen("login"),
  AgencyLogin = screen("agency-login"),
  AgencySignup = screen("agency-signup"),
  AgencyVerifyEmail = screen("agency-verify-email"),
  AgencyMagicLink = screen("agency-magic-link"),
  AgencyOnboarding = screen("agency-onboarding"),
  AgencyBusinesses = screen("agency-businesses"),
  AgencyOverview = screen("agency-overview"),
  AgencyClientLayout = screen("agency-client-layout"),
  AgencyClientOverview = screen("agency-client-overview"),
  AgencyClientTeam = screen("agency-client-team"),
  AgencyClientPortal = screen("agency-client-portal"),
  AgencyBusinessSettings = screen("agency-business-settings"),
  WorkspaceBrief = screen("workspace-brief"),
  WorkspaceCampaigns = screen("workspace-campaigns"),
  WorkspaceCampaignDetail = screen("workspace-campaign-detail"),
  WorkspaceWork = screen("workspace-work"),
  WorkspaceAssets = screen("workspace-assets"),
  WorkspaceDeliverable = screen("workspace-deliverable"),
  WorkspaceApprovals = screen("workspace-approvals"),
  WorkspaceReports = screen("workspace-reports"),
  WorkspaceReportDetail = screen("workspace-report-detail"),
  AgencySettings = screen("agency-settings"),
  AgencyMembers = screen("agency-members"),
  AgencyAcceptInvite = screen("agency-accept-invite"),
  Portal = screen("portal-entry"),
  ClientDetail = screen("client-detail"),
  ClientAgent = screen("client-agent"),
  Conversation = screen("client-conversation-detail");
function SignIn() {
  const [query] = useSearchParams();
  const { context, isLoading } = useTenantContext();
  const { context: agencyContext, isLoading: agencyLoading } = useAgencyContext();
  if (isLoading || agencyLoading) return <RouteLoading />;
  if (query.get("audience") === "tenant" && (context.workspace || context.branding)) return <Login />;
  if (agencyContext.agency) return <AgencyLogin />;
  if (!context.workspace && !context.branding) return <AgencyLogin />;
  return <Login />;
}
function BusinessSettings() {
  const params = useParams();
  return <AgencyBusinessSettings key={params.id} businessId={params.id!} />;
}
function Detail({
  kind,
}: {
  kind: "client" | "conversation" | "portal" | "client-agent";
}) {
  const params = useParams();
  const [query] = useSearchParams();
  if (kind === "portal") return <Portal key={params.slug} slug={params.slug!} />;
  if (kind === "conversation")
    return <Conversation key={params.id} conversationId={params.id!} />;
  if (kind === "client-agent") return <ClientAgent key={params.id} clientId={params.id!} />;
  return (
    <ClientDetail
      key={params.id}
      clientId={params.id!}
      initialAdminInviteEmail={query.get("adminInviteEmail")}
      initialAdminInviteSent={query.get("adminInviteSent") === "1"}
      initialAdminInviteUrl={query.get("adminInviteUrl")}
    />
  );
}
function TenantEngagementRoute({ children }: { children: React.ReactNode }) {
  const { engagementEnabled, isLoading } = useTenantContext();
  if (isLoading) return <RouteLoading />;
  if (!engagementEnabled) return <Navigate to="/" replace />;
  return <>{children}</>;
}

function AgencyEngagementRoute({ children }: { children: React.ReactNode }) {
  const { context, isLoading } = useAgencyContext();
  if (isLoading) return <RouteLoading />;
  if (!context.features.engagement) return <Navigate to="/app/businesses" replace />;
  return <>{children}</>;
}

export function RouteLoading() {
  return (
    <div
      role="status"
      className="grid min-h-[40vh] place-items-center text-sm text-muted-foreground"
    >
      Loading…
    </div>
  );
}
const others = [
  ["/setup", "admin-setup"],
  ["/activate", "accept-invite"],
  ["/clients", "clients"],
  ["/leads", "leads"],
  ["/content", "content"],
  ["/reporting", "reporting"],
  ["/nurturing", "nurturing"],
  ["/aeo", "aeo"],
  ["/voice", "voice"],
  ["/reviews", "reviews"],
  ["/adcreative", "adcreative"],
  ["/settings", "settings"],
  ["/billing", "billing"],
  ["/client", "client-home"],
  ["/client/leads", "client-leads"],
  ["/client/conversations", "client-conversations"],
  ["/client/work", "client-work"],
  ["/client/reports", "client-reports"],
  ["/client/account", "client-account"],
  ["*", "not-found"],
].map(([path, name]) => ({ path, Component: screen(name) }));
export function AgencyRoutes() {
  return (
    <Suspense fallback={<RouteLoading />}>
      <Routes>
        <Route path="/app/appearance" element={<Navigate to="/app/settings?tab=appearance" replace />} />
        <Route path="/" element={<Home />} />
        <Route path="/brief" element={<TenantEngagementRoute><WorkspaceBrief /></TenantEngagementRoute>} />
        <Route path="/campaigns" element={<TenantEngagementRoute><WorkspaceCampaigns /></TenantEngagementRoute>} />
        <Route path="/campaigns/:id" element={<TenantEngagementRoute><WorkspaceCampaignDetail /></TenantEngagementRoute>} />
        <Route path="/work" element={<TenantEngagementRoute><WorkspaceWork /></TenantEngagementRoute>} />
        <Route path="/assets" element={<TenantEngagementRoute><WorkspaceAssets /></TenantEngagementRoute>} />
        <Route path="/work/:id" element={<TenantEngagementRoute><WorkspaceDeliverable /></TenantEngagementRoute>} />
        <Route path="/approvals" element={<TenantEngagementRoute><WorkspaceApprovals /></TenantEngagementRoute>} />
        <Route path="/reports" element={<TenantEngagementRoute><WorkspaceReports /></TenantEngagementRoute>} />
        <Route path="/reports/:id" element={<TenantEngagementRoute><WorkspaceReportDetail /></TenantEngagementRoute>} />
        <Route path="/login" element={<SignIn />} />
        <Route path="/register" element={<AgencySignup />} />
        <Route path="/verify-email" element={<AgencyVerifyEmail />} />
        <Route path="/auth/magic" element={<AgencyMagicLink />} />
        <Route path="/onboarding" element={<AgencyOnboarding />} />
        <Route path="/app" element={<AgencyEngagementRoute><AgencyOverview /></AgencyEngagementRoute>} />
        <Route path="/app/businesses" element={<AgencyBusinesses />} />
        <Route path="/app/businesses/:id" element={<AgencyEngagementRoute><AgencyClientLayout /></AgencyEngagementRoute>}>
          <Route index element={<AgencyClientOverview />} />
          <Route path="brief" element={<WorkspaceBrief />} />
          <Route path="campaigns" element={<WorkspaceCampaigns />} />
          <Route path="campaigns/:campaignId" element={<WorkspaceCampaignDetail />} />
          <Route path="work" element={<WorkspaceWork />} />
          <Route path="work/:deliverableId" element={<WorkspaceDeliverable />} />
          <Route path="approvals" element={<WorkspaceApprovals />} />
          <Route path="reports" element={<WorkspaceReports />} />
          <Route path="reports/:reportId" element={<WorkspaceReportDetail />} />
          <Route path="team" element={<AgencyClientTeam />} />
          <Route path="portal" element={<AgencyClientPortal />} />
        </Route>
        <Route path="/app/businesses/:id/settings" element={<BusinessSettings />} />
        <Route path="/app/settings" element={<AgencySettings />} />
        <Route path="/app/members" element={<AgencyMembers />} />
        <Route path="/accept-invite" element={<AgencyAcceptInvite />} />
        <Route path="/portal/:slug" element={<Detail kind="portal" />} />
        <Route path="/clients/:id" element={<Detail kind="client" />} />
        <Route path="/clients/:id/agent" element={<Detail kind="client-agent" />} />
        <Route
          path="/client/conversations/:id"
          element={<Detail kind="conversation" />}
        />
        {others.map(({ path, Component }) => (
          <Route key={path} path={path} element={<Component />} />
        ))}
      </Routes>
    </Suspense>
  );
}
