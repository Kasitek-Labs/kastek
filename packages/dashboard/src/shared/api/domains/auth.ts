import { agencyApiRequest, growthApiRequest } from "../http";
import { agencyApiRoutes, growthApiRoutes } from "../routes";

export type GrowthUserDto = {
  id: string;
  name: string | null;
  email: string;
  phone?: string | null;
  image?: string | null;
  emailVerified?: string | boolean | null;
  createdAt?: string | null;
  updatedAt?: string | null;
};

export type GrowthOrgDto = {
  id: string;
  name: string;
  slug: string;
  logo: string | null;
  ownerId: string;
  reportingTimezone?: string | null;
  role?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
};

export type GrowthInvitationPreviewDto = {
  id: string;
  orgId: string;
  orgName: string;
  orgLogo: string | null;
  email: string;
  role: string;
  expiresAt: string;
  acceptedAt: string | null;
  invitedByName: string | null;
};

export type TenantUserDto = {
  id: string;
  workspaceId: string;
  workspaceSlug: string;
  email: string;
  name?: string | null;
  roles: string[];
  agencyPartner: boolean;
  partnerId?: string | null;
};

export type ClientUserDto = {
  id: string;
  workspaceId: string;
  workspaceSlug: string;
  tenantClientId: string;
  tenantClientName: string;
  email: string;
  name?: string | null;
  roles: string[];
};

export type AgencySessionDto =
  | { audience: "tenant"; user: TenantUserDto }
  | { audience: "client"; clientUser: ClientUserDto };

export type AgencyContinueDto = {
  audience?: "tenant" | "client" | "partner";
  availableAudiences?: Array<"tenant" | "client" | "partner">;
  nextStep:
    | "password"
    | "setup_link_sent"
    | "partner_login"
    | "choose_audience"
    | "not_found";
  email?: string;
  activationUrl?: string;
  portalUrl?: string;
  expiresAt?: string;
};

export type AgencyAdminInvitePreviewDto = {
  email: string;
  name: string | null;
  workspaceDisplayName: string;
  workspaceSlug: string;
  isValid: boolean;
  expiresAt: string;
};

export type AgencyClientInvitePreviewDto = {
  workspaceId: string;
  workspaceSlug: string;
  workspaceDisplayName: string;
  tenantClientId: string;
  tenantClientName: string;
  tenantClientUserId: string;
  email: string;
  name: string | null;
  expiresAt: string;
  isValid: boolean;
  acceptedAt: string | null;
  revokedAt: string | null;
};

export const authApi = {
  growth: {
    me: (signal?: AbortSignal) =>
      growthApiRequest<{ user: GrowthUserDto }>(growthApiRoutes.auth.me, {
        method: "GET",
        signal,
      }),
    activity: () =>
      growthApiRequest<Record<string, unknown>>(growthApiRoutes.auth.activity, {
        method: "POST",
        body: {},
      }),
    logout: (allDevices = false) =>
      growthApiRequest<{ redirectUrl?: string }>(
        allDevices ? growthApiRoutes.auth.logoutAll : growthApiRoutes.auth.logout,
        { method: "POST", body: {} },
      ),
    listOrgs: (signal?: AbortSignal) =>
      growthApiRequest<{ orgs: GrowthOrgDto[]; activeOrgId: string | null }>(
        growthApiRoutes.orgs.list,
        { method: "GET", signal },
      ),
    createOrg: (input: { name: string; logo?: string | null }) => {
      const body: Record<string, unknown> = { name: input.name };
      if (input.logo !== undefined) body.logo = input.logo;
      return growthApiRequest<{ org: GrowthOrgDto }>(growthApiRoutes.orgs.create, {
        method: "POST",
        body,
      });
    },
    updateOrg: (id: string, input: { name?: string | null; logo?: string | null }) => {
      const body: Record<string, unknown> = {};
      if (input.name !== undefined) body.name = input.name;
      if (input.logo !== undefined) body.logo = input.logo;
      return growthApiRequest<{ org: GrowthOrgDto }>(growthApiRoutes.orgs.update(id), {
        method: "PATCH",
        body,
      });
    },
    updateProfile: (input: { name?: string | null; image?: string | null }) => {
      const body: Record<string, unknown> = {};
      if (input.name !== undefined) body.name = input.name;
      if (input.image !== undefined) body.image = input.image;
      return growthApiRequest<{ user: GrowthUserDto }>(growthApiRoutes.profile.update, {
        method: "PATCH",
        body,
      });
    },
    setActiveOrg: (orgId: string) =>
      growthApiRequest<{ ok: boolean }>(growthApiRoutes.orgs.setActive, {
        method: "POST",
        body: { orgId },
      }),
    getInvitation: (token: string) =>
      growthApiRequest<{ invitation: GrowthInvitationPreviewDto }>(
        growthApiRoutes.invitations.get(token),
        { method: "GET" },
      ),
    acceptInvitation: (token: string) =>
      growthApiRequest<{ org: GrowthOrgDto }>(
        growthApiRoutes.invitations.accept(token),
        { method: "POST", body: {} },
      ),
    loginUrl: (opts?: { signup?: boolean; returnTo?: string | null; safeReturnTo?: string }) => {
      const params = new URLSearchParams({ returnTo: opts?.safeReturnTo ?? "/growth/campaigns" });
      if (opts?.signup) params.set("screen", "signup");
      return growthApiRoutes.auth.login(params);
    },
  },
  agency: {
    tenantContext: (signal?: AbortSignal) =>
      agencyApiRequest<unknown>(agencyApiRoutes.public.tenantContext, {
        method: "GET",
        signal,
      }),
    session: (signal?: AbortSignal) =>
      agencyApiRequest<AgencySessionDto>(agencyApiRoutes.auth.session, {
        method: "GET",
        signal,
      }),
    continue: (input: { email: string; audience?: "tenant" | "client" | "partner" }) => {
      const body: Record<string, unknown> = { email: input.email };
      if (input.audience) body.audience = input.audience;
      return agencyApiRequest<AgencyContinueDto>(agencyApiRoutes.auth.continue, {
        method: "POST",
        body,
      });
    },
    login: (email: string, password: string) =>
      agencyApiRequest<AgencySessionDto>(agencyApiRoutes.auth.login, {
        method: "POST",
        body: { email, password },
      }),
    logout: () =>
      agencyApiRequest<{ message: string }>(agencyApiRoutes.auth.logout, {
        method: "POST",
      }),
    clientLogout: () =>
      agencyApiRequest<{ message: string }>(agencyApiRoutes.clientAuth.logout, {
        method: "POST",
      }),
    partnerLogout: () =>
      agencyApiRequest<{ logoutUrl: string }>(agencyApiRoutes.partner.logout, {
        method: "POST",
      }),
    partnerStartUrl: (opts?: {
      intent?: "login" | "register";
      provider?: "google";
      returnTo?: string | null;
    }) => {
      const params = new URLSearchParams();
      if (opts?.intent === "register") params.set("intent", "register");
      if (opts?.provider === "google") params.set("provider", "google");
      if (opts?.returnTo) params.set("returnTo", opts.returnTo);
      return agencyApiRoutes.partner.start(params);
    },
    getAdminInvite: (token: string) =>
      agencyApiRequest<{ invite: AgencyAdminInvitePreviewDto }>(
        agencyApiRoutes.auth.adminInvite(token),
        { method: "GET" },
      ),
    acceptAdminInvite: (token: string, input: { password: string; name?: string | null }) =>
      agencyApiRequest<void>(agencyApiRoutes.auth.acceptAdminInvite, {
        method: "POST",
        body: {
          token,
          password: input.password,
          ...(input.name ? { name: input.name } : {}),
        },
      }),
    getClientInvite: (token: string) =>
      agencyApiRequest<{ invite: AgencyClientInvitePreviewDto }>(
        agencyApiRoutes.clientAuth.invite(token),
        { method: "GET" },
      ),
    acceptClientInvite: (token: string, input: { password: string; name?: string | null }) =>
      agencyApiRequest<void>(agencyApiRoutes.clientAuth.acceptInvite, {
        method: "POST",
        body: {
          token,
          password: input.password,
          ...(input.name ? { name: input.name } : {}),
        },
      }),
  },
};
