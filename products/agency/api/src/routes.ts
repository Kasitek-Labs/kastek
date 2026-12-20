import type { RouteRegistrar } from "./app.js";
import { registerAdminCustomerRoutes } from "./controllers/admin-customers.js";
import { registerAdminInvitesRoutes } from "./controllers/admin-invites.js";
import { registerAdminReportingRoutes } from "./controllers/admin-reporting.js";
import { registerAdminRoutes } from "./controllers/admin.js";
import { registerAgentExecutionRoutes } from "./controllers/agent-execution.js";
import { registerAgentsRoutes } from "./controllers/agents.js";
import { registerAnalyticsRoutes } from "./controllers/analytics.js";
import { registerAuthRoutes } from "./controllers/auth.js";
import { registerBillingRoutes } from "./controllers/billing.js";
import { registerClientAuthRoutes } from "./controllers/client-auth.js";
import { registerClientPortalRoutes } from "./controllers/client-portal.js";
import { registerClientsRoutes } from "./controllers/clients.js";
import { registerConversationsRoutes } from "./controllers/conversations.js";
import { registerDashboardRoutes } from "./controllers/dashboard.js";
import { registerEmailSettingsRoutes } from "./controllers/email-settings.js";
import { registerLeadsRoutes } from "./controllers/leads.js";
import { registerMarketingUnavailableRoutes } from "./controllers/marketing-unavailable.js";
import { registerPartnerAuthRoutes } from "./controllers/partner-auth.js";
import { registerPartnerBusinessRoutes } from "./controllers/partner-businesses.js";
import { registerProductCapabilityRoutes } from "./controllers/product-capabilities.js";
import { registerSessionRoutes } from "./controllers/session.js";
import { registerUsageRoutes } from "./controllers/usage.js";
import { registerWorkspaceRoutes } from "./controllers/workspace.js";

export const AUTH_ROUTES: RouteRegistrar[] = [
  registerAuthRoutes,
  registerSessionRoutes,
  registerPartnerAuthRoutes,
  registerClientAuthRoutes,
];

export const CLIENT_ROUTES: RouteRegistrar[] = [
  registerClientsRoutes,
  registerPartnerBusinessRoutes,
  registerLeadsRoutes,
  registerConversationsRoutes,
];

export const PORTAL_ROUTES: RouteRegistrar[] = [
  registerClientPortalRoutes,
  registerDashboardRoutes,
  registerWorkspaceRoutes,
  registerEmailSettingsRoutes,
  registerBillingRoutes,
  registerUsageRoutes,
  registerAnalyticsRoutes,
];

export const OPERATIONS_ROUTES: RouteRegistrar[] = [
  registerMarketingUnavailableRoutes,
  registerProductCapabilityRoutes,
  registerAgentExecutionRoutes,
  registerAgentsRoutes,
];

export const ADMIN_ROUTES: RouteRegistrar[] = [
  registerAdminRoutes,
  registerAdminReportingRoutes,
  registerAdminCustomerRoutes,
  registerAdminInvitesRoutes,
];

export const routes: RouteRegistrar[] = [
  ...AUTH_ROUTES,
  ...CLIENT_ROUTES,
  ...PORTAL_ROUTES,
  ...OPERATIONS_ROUTES,
  ...ADMIN_ROUTES,
];
