import { z } from "zod";
import type {
  BillingAccessState,
  BillingCheckoutResult,
  BillingCheckoutVerification,
  BillingCreditPackCheckoutResult,
  BillingCreditPackSummary,
  BillingCreditSummary,
  BillingEntitlementSnapshot,
  BillingInvoiceSummary,
  BillingPlanSummary,
  BillingSubscriptionSummary,
} from "./billing.js";

/** KasiTek Cloud control-plane contracts. */
export const cloudHostKinds = ["managed", "external"] as const;
export const cloudHostStatuses = ["pending", "connected", "unreachable", "disabled"] as const;
export const cloudHostRoutingModes = ["direct", "proxy"] as const;
export const cloudHostCheckCategories = [
  "ok",
  "unauthorized",
  "forbidden",
  "incompatible",
  "wrong_service",
  "timeout",
  "unavailable",
  "invalid_config",
] as const;
export const cloudDeploymentStatuses = ["provisioning", "running", "stopped", "failed"] as const;
export const cloudWorkspaceRoles = ["owner", "admin", "member"] as const;

export type CloudHostKind = (typeof cloudHostKinds)[number];
export type CloudHostStatus = (typeof cloudHostStatuses)[number];
export type CloudHostRoutingMode = (typeof cloudHostRoutingModes)[number];
export type CloudHostCheckCategory = (typeof cloudHostCheckCategories)[number];
export type CloudDeploymentStatus = (typeof cloudDeploymentStatuses)[number];
export type CloudWorkspaceRole = (typeof cloudWorkspaceRoles)[number];

export interface CloudAccount {
  id: string;
  email: string;
  displayName: string;
  createdAt: string;
}

export interface CloudWorkspace {
  id: string;
  name: string;
  slug: string;
  role: CloudWorkspaceRole;
  createdAt: string;
}

export interface CloudHostServerIdentity {
  tenantId: string;
  principalId: string;
  role: string;
  serverVersion?: string | null;
}

export interface CloudHostCheckResult {
  ok: boolean;
  category: CloudHostCheckCategory;
  message: string | null;
  checkedAt: string;
}

export interface CloudHost {
  id: string;
  workspaceId: string;
  name: string;
  kind: CloudHostKind;
  endpointUrl: string | null;
  routingMode: CloudHostRoutingMode;
  deviceId: string | null;
  status: CloudHostStatus;
  version: string | null;
  capabilities: string[];
  serverIdentity: CloudHostServerIdentity | null;
  lastCheck: CloudHostCheckResult | null;
  lastCheckedAt: string | null;
  hasCredential: boolean;
  createdAt: string;
  updatedAt: string;
}

/** Browser-reported verification for direct connections. Informational only; never trusted for access. */
export interface ClientHostVerification {
  ok: boolean;
  category: CloudHostCheckCategory;
  message?: string | null;
  version?: string | null;
  capabilities?: string[];
  serverIdentity?: CloudHostServerIdentity | null;
  checkedAt?: string;
}

export interface CloudHostAgent {
  id: string;
  name: string;
  state: string | null;
  latestVersion: number | null;
}

export interface CloudDeployment {
  id: string;
  workspaceId: string;
  hostId: string | null;
  name: string;
  status: CloudDeploymentStatus;
  region: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CloudUsageMetric {
  metric: string;
  total: number;
  unit: string;
}

export interface CloudUsageSummary {
  periodStart: string;
  periodEnd: string;
  metrics: CloudUsageMetric[];
}

export interface CloudEntitlementSummary {
  configured: boolean;
  planKey: string | null;
  planName: string | null;
  /** Enabled feature capability keys (kept as a list for the existing Cloud UI). */
  features: string[];
  limits: Record<string, number | null>;
  linked?: boolean;
  organizationLinkRequired?: boolean;
  access?: BillingAccessState | null;
  revision?: string | null;
  plan?: { key: string; name: string; version: number } | null;
  featureFlags?: Record<string, boolean>;
  meters?: Record<string, { used: string; limit: string | null }>;
  issuedAt?: string | null;
  expiresAt?: string | null;
  /** Verified Billing entitlement snapshot, when billing is configured and linked. */
  snapshot?: BillingEntitlementSnapshot | null;
  /** Signed product snapshot token issued by Billing. */
  token?: string | null;
}

export interface CloudInferenceGrant {
  id: string;
  workspaceId: string;
  label: string;
  tokenPrefix: string;
  scope: "inference:invoke";
  status: "active" | "revoked" | "expired";
  createdAt: string;
  expiresAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
}

export interface CloudInferenceLimits {
  dailyRequestLimit: number;
  dailyTokenLimit: number;
  requestsPerMinute: number;
  maxConcurrent: number;
}

export interface CloudInferencePolicy {
  enabled: boolean;
  overrides: {
    dailyRequestLimit: number | null;
    dailyTokenLimit: number | null;
    requestsPerMinute: number | null;
    maxConcurrent: number | null;
  };
  effective: CloudInferenceLimits;
}

export interface CloudInferenceAllowance {
  day: string;
  windowStart: string;
  windowEnd: string;
  requests: { used: number; limit: number; remaining: number };
  tokens: { used: number; limit: number; remaining: number };
  requestsPerMinute: { used: number; limit: number };
  concurrency: { active: number; limit: number };
}

export interface CloudInferenceRequestSummary {
  id: string;
  status: "completed" | "failed" | "cancelled";
  requestedModel: string;
  actualModel: string | null;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  stream: boolean;
  upstreamStatus: number | null;
  errorCode: string | null;
  durationMs: number | null;
  createdAt: string;
  completedAt: string | null;
}

export type CloudInferenceModelTier = "free" | "free_credit" | "paid";

export interface CloudInferenceModelSummary {
  id: string;
  name: string;
  free: boolean;
  contextLength?: number;
  /** Explicit per-model reasoning effort levels published by the upstream catalogue. */
  reasoningEfforts?: string[];
  tier: CloudInferenceModelTier;
  available: boolean;
  requiresCredits: boolean;
  requiresUpgrade: boolean;
  pricing: {
    inputMicroUsdPerMillion: number;
    outputMicroUsdPerMillion: number;
  };
}

export interface CloudSearchStatus {
  configured: boolean;
  endpoint: string;
}

export interface CloudInferenceBillingStatus {
  configured: boolean;
  linked: boolean;
  planKey: string | null;
  planName: string | null;
  access: BillingAccessState | null;
  canUsePaidModels: boolean;
  canUseManagedSearch: boolean;
  credits: BillingCreditSummary | null;
}

export interface CloudInferenceStatus {
  available: boolean;
  configured: boolean;
  enabled: boolean;
  label: string;
  model: { id: string; label: string; free: true; paidFallback: false };
  endpoint: string;
  entitlement: { plan: "free"; entitled: boolean };
  allowance: CloudInferenceAllowance;
  policy: CloudInferencePolicy;
  grants: CloudInferenceGrant[];
  lastRequest: CloudInferenceRequestSummary | null;
  error: { code: string; message: string } | null;
  billing?: CloudInferenceBillingStatus;
  search?: CloudSearchStatus;
}

export interface CloudBillingOrganization {
  id: string;
  name: string;
}

export interface CloudBillingOverview {
  configured: boolean;
  linked: boolean;
  /** Verified Core organization linked as the paying organization, when applicable. */
  organization?: CloudBillingOrganization | null;
  /** True when Core organization linking is enabled and this workspace is not linked yet. */
  organizationLinkRequired?: boolean;
  accountId: string | null;
  tenantId: string;
  access: BillingAccessState | null;
  revision: string | null;
  plan: { key: string; name: string; version: number } | null;
  subscription: BillingSubscriptionSummary | null;
  features: Record<string, boolean>;
  limits: Record<string, string | number | null>;
  meters: Record<string, { used: string; limit: string | null }>;
  credits: BillingCreditSummary | null;
  usage: Record<string, unknown> | null;
  plans: BillingPlanSummary[];
  creditPacks: BillingCreditPackSummary[];
  invoices: BillingInvoiceSummary[];
  grants: unknown[];
  ledger: unknown[];
}

export interface CloudBillingCheckoutResponse {
  checkout: BillingCheckoutResult;
}

export interface CloudBillingCreditPackCheckoutResponse {
  checkout: BillingCreditPackCheckoutResult;
}

export interface CloudBillingVerificationResponse {
  verification: BillingCheckoutVerification;
}

export interface CloudBillingLedgerResponse {
  credits: BillingCreditSummary;
  grants: unknown[];
  ledger: unknown[];
}

export interface CloudBillingInvoicesResponse {
  invoices: BillingInvoiceSummary[];
}

export interface CloudBillingSubscriptionActionResponse {
  canceled?: boolean;
  cancelAtPeriodEnd?: boolean;
  reactivated?: boolean;
}

export interface CloudWorkspaceOrganizationLink {
  organizationId: string;
  organizationName: string;
  linkedAt: string;
}

export interface CloudOrganizationSummary {
  id: string;
  name: string;
  membershipRole: "OWNER" | "ADMIN" | "MEMBER";
  billingOwner: boolean;
}

export interface CloudWorkspaceOrganizationResponse {
  mode: "core" | "standalone";
  link: CloudWorkspaceOrganizationLink | null;
  organizations: CloudOrganizationSummary[];
  canSelect: boolean;
}

export interface CloudSessionResponse {
  account: CloudAccount;
  workspaces: CloudWorkspace[];
}

export const createWorkspaceSchema = z.object({
  name: z.string().trim().min(1).max(80),
});

const serverIdentitySchema = z.object({
  tenantId: z.string().trim().min(1).max(200),
  principalId: z.string().trim().min(1).max(200),
  role: z.string().trim().min(1).max(80),
  serverVersion: z.string().trim().max(120).nullable().optional(),
});

export const clientHostVerificationSchema = z.object({
  ok: z.boolean(),
  category: z.enum(cloudHostCheckCategories),
  message: z.string().max(300).nullable().optional(),
  version: z.string().max(120).nullable().optional(),
  capabilities: z.array(z.string().max(120)).max(100).optional(),
  serverIdentity: serverIdentitySchema.nullable().optional(),
  checkedAt: z.string().datetime().optional(),
});

export const testExternalHostSchema = z.object({
  endpointUrl: z.string().trim().url(),
  routingMode: z.enum(cloudHostRoutingModes).optional(),
  deviceId: z.string().trim().min(1).max(128).optional(),
  credential: z.string().trim().min(1).max(4096).optional(),
  clientVerification: clientHostVerificationSchema.optional(),
});

export const createExternalHostSchema = z.object({
  name: z.string().trim().min(1).max(80),
  endpointUrl: z.string().trim().url(),
  routingMode: z.enum(cloudHostRoutingModes).optional(),
  deviceId: z.string().trim().min(1).max(128).optional(),
  credential: z.string().trim().min(1).max(4096).optional(),
  clientVerification: clientHostVerificationSchema.optional(),
});

export const updateExternalHostSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  credential: z.string().trim().min(1).max(4096).optional(),
  clientVerification: clientHostVerificationSchema.optional(),
});

export const hostSelectionSchema = z.object({
  hostId: z.string().trim().min(1).max(200).nullable(),
  deviceId: z.string().trim().min(1).max(128).optional(),
});

export const createDeploymentSchema = z.object({
  name: z.string().trim().min(1).max(80),
  region: z.string().trim().min(1).max(64).optional(),
});

export type CreateWorkspaceInput = z.infer<typeof createWorkspaceSchema>;
export type CreateExternalHostInput = z.infer<typeof createExternalHostSchema>;
export type TestExternalHostInput = z.infer<typeof testExternalHostSchema>;
export type HostSelectionInput = z.infer<typeof hostSelectionSchema>;
export type UpdateExternalHostInput = z.infer<typeof updateExternalHostSchema>;
export type CreateDeploymentInput = z.infer<typeof createDeploymentSchema>;
