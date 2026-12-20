import type { SpectraCoreConfig } from "../config.js";
import { SpectraError } from "../errors.js";
import type { WorkspaceLimits, WorkspaceRole } from "../types.js";
import type { FetchLike } from "./ory.js";

export interface CoreOrganisation {
  orgId: string;
  name: string;
  role: WorkspaceRole;
  limits?: Partial<WorkspaceLimits>;
}

const ROLES: WorkspaceRole[] = ["owner", "editor", "runner", "viewer"];

function parseRole(value: unknown): WorkspaceRole | null {
  return typeof value === "string" && (ROLES as string[]).includes(value) ? (value as WorkspaceRole) : null;
}

function parseLimits(value: unknown): Partial<WorkspaceLimits> | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const raw = value as Record<string, unknown>;
  const limits: Partial<WorkspaceLimits> = {};
  const fields: Array<[keyof WorkspaceLimits, number, number]> = [
    ["maxCasesPerRun", 1, 1000],
    ["maxConcurrentRuns", 1, 100],
    ["maxCostUsd", 0, 1_000_000],
    ["maxRunsPerDay", 1, 100_000],
  ];
  for (const [key, min, max] of fields) {
    const candidate = raw[key];
    if (typeof candidate === "number" && Number.isFinite(candidate) && candidate >= min && candidate <= max) {
      limits[key] = key === "maxCostUsd" ? candidate : Math.floor(candidate);
    }
  }
  return Object.keys(limits).length > 0 ? limits : undefined;
}

/**
 * Parse the Core response contract. Spectra only grants organisation workspace
 * access when Core returns an explicit enabled `spectra` entitlement. Unknown
 * or malformed entitlements fail closed.
 */
export function parseCoreOrganisations(payload: unknown): CoreOrganisation[] {
  if (!payload || typeof payload !== "object" || !Array.isArray((payload as { organisations?: unknown }).organisations)) {
    throw new SpectraError(503, "CORE_RESPONSE_INVALID", "Core organisation response is invalid");
  }
  const out: CoreOrganisation[] = [];
  for (const entry of (payload as { organisations: unknown[] }).organisations) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      throw new SpectraError(503, "CORE_RESPONSE_INVALID", "Core organisation entry is invalid");
    }
    const org = entry as Record<string, unknown>;
    if (typeof org.id !== "string" || !org.id.trim() || typeof org.name !== "string" || !org.name.trim()) {
      throw new SpectraError(503, "CORE_RESPONSE_INVALID", "Core organisation id and name are required");
    }
    const entitlements = org.entitlements && typeof org.entitlements === "object" ? (org.entitlements as Record<string, unknown>) : {};
    const spectraRaw = entitlements.spectra;
    let enabled = false;
    let entitlementRole: WorkspaceRole | null = null;
    let limits: Partial<WorkspaceLimits> | undefined;
    if (spectraRaw === true) enabled = true;
    else if (spectraRaw && typeof spectraRaw === "object" && !Array.isArray(spectraRaw)) {
      const spectra = spectraRaw as Record<string, unknown>;
      enabled = spectra.enabled === true;
      entitlementRole = parseRole(spectra.role);
      limits = parseLimits(spectra.limits);
    }
    if (!enabled) continue;
    const role = entitlementRole ?? parseRole(org.role) ?? "viewer";
    out.push({ orgId: org.id.trim(), name: org.name.trim().slice(0, 80), role, ...(limits ? { limits } : {}) });
  }
  return out.sort((a, b) => a.orgId.localeCompare(b.orgId));
}

export interface CoreClient {
  listOrganisations(input: { issuer: string; subject: string; accessToken?: string | null }): Promise<CoreOrganisation[]>;
}

export function createCoreClient(core: SpectraCoreConfig, fetchImpl: FetchLike, timeoutMs = 5_000): CoreClient {
  return {
    async listOrganisations({ issuer, subject, accessToken }) {
      const token = core.serviceToken ?? accessToken ?? null;
      if (!token) throw new SpectraError(503, "CORE_NOT_CONFIGURED", "Core service token or Ory access token is required");
      const url = `${core.apiUrl}/v1/identities/${encodeURIComponent(issuer)}/${encodeURIComponent(subject)}/organisations`;
      let response: Response;
      try {
        response = await fetchImpl(url, {
          headers: { accept: "application/json", authorization: `Bearer ${token}` },
          redirect: "error",
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch {
        throw new SpectraError(503, "CORE_UNAVAILABLE", "Core organisation service is unavailable");
      }
      if (!response.ok) {
        throw new SpectraError(503, "CORE_UNAVAILABLE", `Core organisation service returned HTTP ${response.status}`);
      }
      let payload: unknown;
      try {
        payload = await response.json();
      } catch {
        throw new SpectraError(503, "CORE_RESPONSE_INVALID", "Core organisation response was not valid JSON");
      }
      return parseCoreOrganisations(payload);
    },
  };
}
