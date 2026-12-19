import { z } from "zod";

/** KasiTek Cloud control-plane contracts. */
export const cloudHostKinds = ["managed", "external"] as const;
export const cloudHostStatuses = ["pending", "connected", "unreachable", "disabled"] as const;
export const cloudDeploymentStatuses = ["provisioning", "running", "stopped", "failed"] as const;
export const cloudWorkspaceRoles = ["owner", "admin", "member"] as const;

export type CloudHostKind = (typeof cloudHostKinds)[number];
export type CloudHostStatus = (typeof cloudHostStatuses)[number];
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

export interface CloudHost {
  id: string;
  workspaceId: string;
  name: string;
  kind: CloudHostKind;
  endpointUrl: string | null;
  status: CloudHostStatus;
  version: string | null;
  capabilities: string[];
  lastCheckedAt: string | null;
  hasCredential: boolean;
  createdAt: string;
  updatedAt: string;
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
  features: string[];
  limits: Record<string, number | null>;
}

export interface CloudSessionResponse {
  account: CloudAccount;
  workspaces: CloudWorkspace[];
}

export const createWorkspaceSchema = z.object({
  name: z.string().trim().min(1).max(80),
});

export const createExternalHostSchema = z.object({
  name: z.string().trim().min(1).max(80),
  endpointUrl: z.string().trim().url(),
  credential: z.string().trim().min(1).max(4096).optional(),
});

export const createDeploymentSchema = z.object({
  name: z.string().trim().min(1).max(80),
  region: z.string().trim().min(1).max(64).optional(),
});

export type CreateWorkspaceInput = z.infer<typeof createWorkspaceSchema>;
export type CreateExternalHostInput = z.infer<typeof createExternalHostSchema>;
export type CreateDeploymentInput = z.infer<typeof createDeploymentSchema>;
