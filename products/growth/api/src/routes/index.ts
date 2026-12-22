import type { FastifyInstance } from "fastify";
import type { RouteRegistrar } from "../app.js";
import type { CoreContext } from "../context.js";
import { registerAdminAuthRoutes } from "./admin-auth.js";
import { registerAdminCustomerRoutes } from "./admin-customers.js";
import { registerAdminLaunchAccessRoutes } from "./admin-launch-access.js";
import { registerAdminOperationsRoutes } from "./admin-operations.js";
import { registerAdminReportingRoutes } from "./admin-reporting.js";
import { registerAnalyticsRoutes } from "./analytics.js";
import { registerAssistantChannelRoutes } from "./assistant-channels.js";
import { registerAuthRoutes } from "./auth.js";
import { registerBillingRoutes } from "./billing.js";
import { registerBookingRoutes } from "./bookings.js";
import { registerCaptionAssistRoutes } from "./caption-assist.js";
import { registerCommunicationsRoutes } from "./communications.js";
import { registerConnectionRoutes } from "./connections.js";
import { registerCustomerRoutes } from "./customers.js";
import { registerDeveloperRoutes } from "./developers.js";
import { registerEarlyAccessRoutes } from "./early-access.js";
import { registerEmailRoutes } from "./email.js";
import { registerIdentityEmailRoutes } from "./identity-email.js";
import { registerInboxRoutes } from "./inbox.js";
import { registerLeadRoutes } from "./leads.js";
import { registerMarketingRoutes } from "./marketing.js";
import { registerNotificationRoutes } from "./notifications.js";
import { registerOrganizationRoutes } from "./orgs.js";
import { registerProfileRoutes } from "./profile.js";
import { registerPublicV1Routes } from "./public-v1.js";
import { registerRealtimeRoutes } from "./realtime.js";
import { registerSocialRoutes } from "./social.js";
import { registerTelegramConnectionRoutes } from "./telegram-connections.js";
import { registerWhatsappCallRoutes } from "./whatsapp-calls.js";
import { registerWhatsappConnectionRoutes } from "./whatsapp-connections.js";
import { registerWhatsappInboxRoutes } from "./whatsapp-inbox.js";
import { registerWhatsappWebhookRoutes } from "./whatsapp-webhooks.js";
import { registerWhatsappMarketingRoutes } from "./whatsapp.js";
import { registerWorkspaceRoutes } from "./workspace.js";
import { registerGrowthOAuthRoutes } from "../oauth/index.js";
import { registerGrowthOperationRoutes } from "../operations/routes.js";
import { registerGrowthMcpRoutes } from "../operations/mcp.js";
import { registerGrowthMediaTransferRoutes } from "../operations/media-transfers.js";
import {
  createPublicDomainAdapter,
  createPublicReadPorts,
} from "../capabilities/public-adapter.js";
import { registerGrowthAgentRoutes } from "../agents/routes.js";
import { registerGrowthAgentProvisioningRoutes } from "../agents/provisioning-routes.js";
import { registerGrowthAgentChannelRoutes } from "../agents/channel-links.js";
import { registerGrowthAgentActionRoutes } from "../agents/action-routes.js";
import { routeGrowthManagedWhatsAppValue } from "../agents/channel-events.js";
import { createWhatsappInboxPorts } from "../services/whatsapp/inbox.js";
import { ingestWebhookCalls } from "../services/whatsapp/calls.js";
import { publishInboxEvent } from "../services/realtime.js";

export interface CoreRegistrarHelpers {
  registerUnifiedInboxRoutes: RouteRegistrar;
  registerPublicRoutes: RouteRegistrar;
  registerWhatsappCallbacks: RouteRegistrar;
}

export function defaultRegisterUnifiedInboxRoutes(
  app: FastifyInstance,
  context: CoreContext,
): void {
  registerInboxRoutes(app, context, {
    config: context.config,
    whatsapp: createWhatsappInboxPorts(context),
    publishEvent: (orgId, event) => publishInboxEvent(context, orgId, event),
  });
}

export function defaultRegisterPublicRoutes(
  app: FastifyInstance,
  context: CoreContext,
): void {
  registerPublicV1Routes(
    app,
    context,
    createPublicDomainAdapter(context.pool, createPublicReadPorts(context)),
  );
}

export async function defaultRegisterWhatsappCallbacks(
  app: FastifyInstance,
  context: CoreContext,
): Promise<void> {
  await registerWhatsappWebhookRoutes(app, context, {
    config: context.config,
    publishEvent: (orgId, event) => publishInboxEvent(context, orgId, event),
    ingestCalls: ingestWebhookCalls,
    routeToAgents: (value, logger) =>
      routeGrowthManagedWhatsAppValue(context.pool, value, logger),
  });
}

export const IDENTITY_ROUTES: RouteRegistrar[] = [
  registerAuthRoutes,
  registerProfileRoutes,
  registerOrganizationRoutes,
  registerIdentityEmailRoutes,
  registerEarlyAccessRoutes,
];

export const CORE_WORKSPACE_ROUTES: RouteRegistrar[] = [
  registerWorkspaceRoutes,
  registerBookingRoutes,
  registerCustomerRoutes,
  registerBillingRoutes,
  registerNotificationRoutes,
  registerRealtimeRoutes,
  registerAnalyticsRoutes,
  registerLeadRoutes,
  registerConnectionRoutes,
];

export const MESSAGING_ROUTES: RouteRegistrar[] = [
  registerWhatsappConnectionRoutes,
  registerTelegramConnectionRoutes,
  registerAssistantChannelRoutes,
  defaultRegisterUnifiedInboxRoutes,
  registerWhatsappInboxRoutes,
  registerWhatsappCallRoutes,
  defaultRegisterWhatsappCallbacks,
  registerCommunicationsRoutes,
];

export const MARKETING_CONTENT_ROUTES: RouteRegistrar[] = [
  registerWhatsappMarketingRoutes,
  registerSocialRoutes,
  registerMarketingRoutes,
  registerCaptionAssistRoutes,
  registerEmailRoutes,
];

export const ADMIN_ROUTES: RouteRegistrar[] = [
  registerAdminAuthRoutes,
  registerAdminOperationsRoutes,
  registerAdminReportingRoutes,
  registerAdminCustomerRoutes,
  registerAdminLaunchAccessRoutes,
];

export const PUBLIC_AND_OPERATIONS_ROUTES: RouteRegistrar[] = [
  registerDeveloperRoutes,
  registerGrowthOAuthRoutes,
  registerGrowthOperationRoutes,
  registerGrowthMediaTransferRoutes,
  registerGrowthMcpRoutes,
  defaultRegisterPublicRoutes,
  registerGrowthAgentRoutes,
  registerGrowthAgentActionRoutes,
  registerGrowthAgentProvisioningRoutes,
  registerGrowthAgentChannelRoutes,
];

export function createCoreRegistrars(
  helpers: Partial<CoreRegistrarHelpers> = {},
): RouteRegistrar[] {
  const unifiedInbox =
    helpers.registerUnifiedInboxRoutes ?? defaultRegisterUnifiedInboxRoutes;
  const whatsappCallbacks =
    helpers.registerWhatsappCallbacks ?? defaultRegisterWhatsappCallbacks;
  const publicRoutes =
    helpers.registerPublicRoutes ?? defaultRegisterPublicRoutes;

  return [
    ...IDENTITY_ROUTES,
    ...CORE_WORKSPACE_ROUTES,
    registerWhatsappConnectionRoutes,
    registerTelegramConnectionRoutes,
    registerAssistantChannelRoutes,
    unifiedInbox,
    registerWhatsappInboxRoutes,
    registerWhatsappCallRoutes,
    whatsappCallbacks,
    registerCommunicationsRoutes,
    ...MARKETING_CONTENT_ROUTES,
    ...ADMIN_ROUTES,
    registerDeveloperRoutes,
    registerGrowthOAuthRoutes,
    registerGrowthOperationRoutes,
    registerGrowthMediaTransferRoutes,
    registerGrowthMcpRoutes,
    publicRoutes,
    registerGrowthAgentRoutes,
    registerGrowthAgentActionRoutes,
    registerGrowthAgentProvisioningRoutes,
    registerGrowthAgentChannelRoutes,
  ];
}

export const CORE_REGISTRARS: RouteRegistrar[] = createCoreRegistrars();
