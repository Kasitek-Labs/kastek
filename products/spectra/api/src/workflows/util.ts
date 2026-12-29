import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { SpectraConfig } from "../config.js";
import type { WorkspaceContext } from "../accounts/session.js";
import type { EvidenceStore } from "../evidence.js";
import type { FetchLike, LookupLike } from "../engine.js";
import type { SpectraStore } from "../store/types.js";
import { badRequest } from "../errors.js";



export interface WorkflowDeps {
  config: SpectraConfig;
  store: SpectraStore;
  evidenceStore: EvidenceStore;
  secretKey: Buffer | null;
  policy: { allowHttpTargets: boolean; allowPrivateTargets: boolean; timeoutMs: number };
  fetchImpl?: FetchLike;
  lookupImpl?: LookupLike;
  audit: (
    ctx: WorkspaceContext,
    action: string,
    targetType: string,
    targetId?: string | null,
    metadata?: Record<string, unknown>,
  ) => Promise<void>;
  canRead: (request: FastifyRequest, workspaceId: string) => Promise<WorkspaceContext>;
  canRun: (request: FastifyRequest, workspaceId: string) => Promise<WorkspaceContext>;
  canEdit: (request: FastifyRequest, workspaceId: string) => Promise<WorkspaceContext>;
  isOwner: (request: FastifyRequest, workspaceId: string) => Promise<WorkspaceContext>;
}

export const nowIso = () => new Date().toISOString();
export const newId = () => randomUUID();

export function bodyOf(request: FastifyRequest): Record<string, unknown> {
  const value = request.body;
  if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
  return {};
}

export function str(value: unknown, field: string, opts: { min?: number; max?: number; optional?: boolean } = {}): string | undefined {
  if (value === undefined || value === null) {
    if (opts.optional) return undefined;
    throw badRequest(`${field} is required`);
  }
  if (typeof value !== "string") throw badRequest(`${field} must be a string`);
  const trimmed = value.trim();
  if (trimmed.length < (opts.min ?? 1)) throw badRequest(`${field} must not be empty`);
  if (trimmed.length > (opts.max ?? 4000)) throw badRequest(`${field} is too long`);
  return trimmed;
}

export function arrayOfStrings(value: unknown, field: string, opts: { optional?: boolean; max?: number } = {}): string[] | undefined {
  if (value === undefined || value === null) {
    if (opts.optional) return undefined;
    throw badRequest(`${field} is required`);
  }
  if (!Array.isArray(value)) throw badRequest(`${field} must be an array`);
  if (value.length > (opts.max ?? 200)) throw badRequest(`${field} has too many entries`);
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== "string" || !item.trim()) throw badRequest(`${field} must contain non-empty strings`);
    out.push(item.trim());
  }
  return [...new Set(out)];
}

export function getParams(request: FastifyRequest): Record<string, unknown> {
  return (request.params ?? {}) as Record<string, unknown>;
}

export function getQuery(request: FastifyRequest): Record<string, unknown> {
  return (request.query ?? {}) as Record<string, unknown>;
}

export function workspaceParam(request: FastifyRequest): string {
  const value = getParams(request).workspaceId;
  return typeof value === "string" ? value : "";
}

export function workspacePrefix(workspaceId: string): string {
  return `/api/workspaces/${workspaceId}`;
}

export function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

export function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export type ApiCollection =
  | "profiles"
  | "profile_revisions"
  | "plans"
  | "plan_revisions"
  | "plan_executions"
  | "datasets"
  | "graders"
  | "regressions"
  | "captures"
  | "connections"
  | "agent_connections"
  | "oauth_sessions"
  | "runners"
  | "targets_meta"
  | "suite_revisions"
  | "tool_configs"
  | "web_search_credentials"
  | "mcp_connections"
  | "mcp_oauth_sessions"
  | "environments"
  | "environment_revisions"
  | "environment_leases"
  | "environment_quarantines"
  | "run_environments"
  | "trial_environments"
  | "chat_sessions";

export async function listData(deps: WorkflowDeps, workspaceId: string, collection: ApiCollection): Promise<Array<Record<string, unknown>>> {
  const records = await deps.store.listWorkflow(workspaceId, collection);
  return records.map((record) => ({ ...record.data, id: record.id }));
}

export async function getData(deps: WorkflowDeps, workspaceId: string, collection: ApiCollection, id: string): Promise<Record<string, unknown> | null> {
  const record = await deps.store.getWorkflow(workspaceId, collection, id);
  return record ? { ...record.data, id: record.id } : null;
}

export async function putData(
  deps: WorkflowDeps,
  workspaceId: string,
  collection: ApiCollection,
  id: string,
  data: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const record = await deps.store.putWorkflow(workspaceId, collection, id, { ...data, id });
  return { ...record.data, id: record.id };
}

export async function delData(deps: WorkflowDeps, workspaceId: string, collection: ApiCollection, id: string): Promise<boolean> {
  return deps.store.deleteWorkflow(workspaceId, collection, id);
}

export function registerWorkflowModule(app: FastifyInstance, deps: WorkflowDeps, register: (app: FastifyInstance, deps: WorkflowDeps) => void): void {
  register(app, deps);
}
