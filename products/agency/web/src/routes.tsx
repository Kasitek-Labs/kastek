import { lazy, Suspense } from "react";
import { Navigate, Routes, Route, useLocation, useParams, useSearchParams } from "react-router-dom";
import { useTenantContext } from "@/lib/tenant-context-provider";
import { useAgencyContext } from "@/lib/agency-context-provider";
import { ClientPortalLayout } from "@/components/client-portal-shell";
import { ProtectedRoute } from "@/lib/auth";
import { TENANT_ROUTE_ACCESS } from "@/lib/tenant-access";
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
  AgencyContent = screen("agency-content"),
  AgencyClientLayout = screen("agency-client-layout"),
  AgencyClientOverview = screen("agency-client-overview"),
  AgencyClientTeam = screen("agency-client-team"),
  AgencyClientPortal = screen("agency-client-portal"),
  AgencyBusinessSettings = screen("agency-business-settings"),
  WorkspaceBrief = screen("workspace-brief"),
  WorkspaceContent = screen("workspace-content"),
  WorkspaceCampaigns = screen("workspace-campaigns"),
  WorkspaceCampaignDetail = screen("workspace-campaign-detail"),
  WorkspaceWork = screen("workspace-work"),
  WorkspaceAssets = screen("workspace-assets"),
  WorkspaceDeliverable = screen("workspace-deliverable"),
  WorkspaceApprovals = screen("workspace-approvals"),
  WorkspaceReports = screen("workspace-reports"),
  WorkspaceReportDetail = screen("workspace-report-detail"),
  ClientPortalContent = screen("client-portal-content"),
  ClientPortalApprovals = screen("client-portal-approvals"),
  ClientPortalApprovalDetail = screen("client-portal-approval-detail"),
  ClientPortalAccount = screen("client-portal-account"),
  AgencySettings = screen("agency-settings"),
  AgencyMembers = screen("agency-members"),
  AgencyAcceptInvite = screen("agency-accept-invite"),
  Portal = screen("portal-entry"),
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
function Detail({ kind }: { kind: "conversation" | "portal" }) {
  const params = useParams();
  if (kind === "portal") return <Portal key={params.slug} slug={params.slug!} />;
  return <Conversation key={params.id} conversationId={params.id!} />;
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
  if (!context.features.engagement) return <Navigate to="/clients" replace />;
  return <>{children}</>;
}

function LegacyClientRedirect() {
  const params = useParams();
  const location = useLocation();
  const id = params.id ?? "";
  const suffix = location.pathname.replace(/^\/app\/businesses\/[^/]+/, "");
  return <Navigate to={`/clients/${encodeURIComponent(id)}${suffix}${location.search}`} replace />;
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
  ["/client", "client-home"],
  ["/client/content", "client-content"],
  ["/client/leads", "client-leads"],
  ["/client/conversations", "client-conversations"],
  ["/client/work", "client-work"],
  ["/client/reports", "client-reports"],
  ["/client/account", "client-account"],
  ["*", "not-found"],
].map(([path, name]) => ({ path, Component: screen(name) }));

const legacyWorkspacePaths = [
  "brief",
  "campaigns",
  "campaigns/:id",
  "work",
  "work/:id",
  "assets",
  "reports",
  "reports/:id",
  "leads",
  "reporting",
  "nurturing",
  "aeo",
  "voice",
  "reviews",
];

export function AgencyRoutes() {
  return (
    <Suspense fallback={<RouteLoading />}>
      <Routes>
        <Route path="/app/appearance" element={<Navigate to="/app/settings?tab=appearance" replace />} />
        <Route path="/" element={<Home />} />
        <Route path="/content" element={<TenantEngagementRoute><ClientPortalLayout><ProtectedRoute allowedRoles={TENANT_ROUTE_ACCESS.content}><ClientPortalContent /></ProtectedRoute></ClientPortalLayout></TenantEngagementRoute>} />
        <Route path="/adcreative" element={<Navigate to="/content" replace />} />
        <Route path="/approvals" element={<TenantEngagementRoute><ClientPortalLayout><ProtectedRoute allowedRoles={TENANT_ROUTE_ACCESS.approvals}><ClientPortalApprovals /></ProtectedRoute></ClientPortalLayout></TenantEngagementRoute>} />
        <Route path="/approvals/:id" element={<TenantEngagementRoute><ClientPortalLayout><ProtectedRoute allowedRoles={TENANT_ROUTE_ACCESS.approvals}><ClientPortalApprovalDetail /></ProtectedRoute></ClientPortalLayout></TenantEngagementRoute>} />
        <Route path="/account" element={<ClientPortalLayout><ClientPortalAccount /></ClientPortalLayout>} />
        <Route path="/settings" element={<Navigate to="/account" replace />} />
        <Route path="/billing" element={<Navigate to="/account" replace />} />
        {legacyWorkspacePaths.map((path) => (
          <Route key={path} path={`/${path}`} element={<Navigate to="/" replace />} />
        ))}
        <Route path="/login" element={<SignIn />} />
        <Route path="/register" element={<AgencySignup />} />
        <Route path="/verify-email" element={<AgencyVerifyEmail />} />
        <Route path="/auth/magic" element={<AgencyMagicLink />} />
        <Route path="/onboarding" element={<AgencyOnboarding />} />
        <Route path="/app" element={<AgencyEngagementRoute><AgencyOverview /></AgencyEngagementRoute>} />
        <Route path="/app/content" element={<AgencyEngagementRoute><AgencyContent /></AgencyEngagementRoute>} />
        <Route path="/app/businesses" element={<Navigate to="/clients" replace />} />
        <Route path="/app/businesses/:id/*" element={<LegacyClientRedirect />} />
        <Route path="/clients" element={<AgencyBusinesses />} />
        <Route path="/clients/:id" element={<AgencyEngagementRoute><AgencyClientLayout /></AgencyEngagementRoute>}>
          <Route index element={<AgencyClientOverview />} />
          <Route path="brief" element={<WorkspaceBrief />} />
          <Route path="content" element={<WorkspaceContent />} />
          <Route path="campaigns" element={<WorkspaceCampaigns />} />
          <Route path="campaigns/:campaignId" element={<WorkspaceCampaignDetail />} />
          <Route path="work" element={<WorkspaceWork />} />
          <Route path="work/:deliverableId" element={<WorkspaceDeliverable />} />
          <Route path="approvals" element={<WorkspaceApprovals />} />
          <Route path="reports" element={<WorkspaceReports />} />
          <Route path="reports/:reportId" element={<WorkspaceReportDetail />} />
          <Route path="team" element={<AgencyClientTeam />} />
          <Route path="portal" element={<AgencyClientPortal />} />
          <Route path="settings" element={<BusinessSettings />} />
        </Route>
        <Route path="/app/settings/channels" element={<Navigate to="/app/settings?tab=channels" replace />} />
        <Route path="/settings/channels" element={<Navigate to="/app/settings?tab=channels" replace />} />
        <Route path="/app/settings" element={<AgencySettings />} />
        <Route path="/app/members" element={<AgencyMembers />} />
        <Route path="/accept-invite" element={<AgencyAcceptInvite />} />
        <Route path="/portal/:slug" element={<Detail kind="portal" />} />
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
