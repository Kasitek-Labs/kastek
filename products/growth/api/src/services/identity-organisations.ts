import { timingSafeEqual } from "node:crypto";
import type { BillingEntitlementSnapshot } from "@kasitek-labs/contracts";
import type { Pool } from "pg";
import { growthMemberAccessSql } from "./seat-admission.js";

/**
 * Internal identity-to-organisation contract consumed by KasiTek products
 * (Spectra first) that delegate organisation membership and product
 * entitlement resolution to Core.
 *
 * Core remains the source of truth for memberships and org roles. Central
 * billing owns entitlement state, so Core maps the signed billing snapshot
 * for each organisation into a product entitlement. A product only grants
 * organisation access when Core returns an explicit enabled entitlement;
 * missing, revoked or malformed entitlements are omitted so callers fail
 * closed.
 */

const SPECTRA_FEATURE_KEY = "feature.spectra.access";

const SPECTRA_ROLES = new Set(["owner", "editor", "runner", "viewer"]);

type SpectraRole = "owner" | "editor" | "runner" | "viewer";

export type CoreMembershipRole = "OWNER" | "ADMIN" | "MEMBER";

const ROLE_MAP: Record<string, SpectraRole> = {
  OWNER: "owner",
  ADMIN: "editor",
  MEMBER: "viewer",
};

const SPECTRA_LIMIT_KEYS: ReadonlyArray<[string, string]> = [
  ["limit.spectra.max_cases_per_run", "maxCasesPerRun"],
  ["limit.spectra.max_concurrent_runs", "maxConcurrentRuns"],
  ["limit.spectra.max_cost_usd", "maxCostUsd"],
  ["limit.spectra.max_runs_per_day", "maxRunsPerDay"],
];

export interface CoreIdentityOrganisation {
  id: string;
  name: string;
  /** Product-facing role derived from the product entitlement or Core membership. */
  role: SpectraRole;
  /** Authoritative Core organization membership role used for billing ownership. */
  membershipRole: CoreMembershipRole;
  /** True only when the verified identity is the Core organization owner. */
  billingOwner: boolean;
  entitlements: { spectra?: boolean | Record<string, unknown> };
}

export type SpectraEntitlementResolver = (orgId: string) => Promise<Record<string, unknown> | undefined>;

export function identityServiceTokenMatches(provided: string | undefined, expected: string | undefined): boolean {
  if (!provided || !expected) return false;
  const left = Buffer.from(provided);
  const right = Buffer.from(expected);
  return left.length === right.length && timingSafeEqual(left, right);
}

export function bearerToken(header: string | string[] | undefined): string | undefined {
  const value = Array.isArray(header) ? header[0] : header;
  if (typeof value !== "string") return undefined;
  const match = /^Bearer\s+(.+)$/i.exec(value.trim());
  return match?.[1]?.trim() || undefined;
}

/**
 * Derive the Spectra entitlement from a verified central billing snapshot.
 * Active, trialing and grace accounts with the explicit feature flag receive access.
 * Numeric limits are mapped to the Spectra contract and bounds are enforced
 * again by the calling product.
 */
export function spectraEntitlementFromSnapshot(
  snapshot: Pick<BillingEntitlementSnapshot, "access" | "features" | "limits"> | null | undefined,
): Record<string, unknown> | undefined {
  if (!snapshot) return undefined;
  if (snapshot.access !== "active" && snapshot.access !== "trialing" && snapshot.access !== "grace") return undefined;
  if (snapshot.features?.[SPECTRA_FEATURE_KEY] !== true) return undefined;
  const limits: Record<string, number> = {};
  for (const [key, field] of SPECTRA_LIMIT_KEYS) {
    const raw = snapshot.limits?.[key];
    if (typeof raw === "number" && Number.isFinite(raw)) limits[field] = raw;
    else if (typeof raw === "string" && raw.trim() !== "") {
      const parsed = Number(raw);
      if (Number.isFinite(parsed)) limits[field] = parsed;
    }
  }
  return { enabled: true, ...(Object.keys(limits).length > 0 ? { limits } : {}) };
}

/** Validate a Spectra grant shape when products or tests supply one directly. */
export function sanitizeSpectraGrant(value: unknown): boolean | Record<string, unknown> | undefined {
  if (value === true) return true;
  if (value === false || value == null) return undefined;
  if (typeof value !== "object" || Array.isArray(value)) return undefined;
  const raw = value as Record<string, unknown>;
  if (raw.enabled !== true) return undefined;
  const out: Record<string, unknown> = { enabled: true };
  if (typeof raw.role === "string" && SPECTRA_ROLES.has(raw.role)) out.role = raw.role;
  if (raw.limits && typeof raw.limits === "object" && !Array.isArray(raw.limits)) out.limits = raw.limits;
  return out;
}

export async function listIdentitiesOrganisations(
  pool: Pool,
  issuer: string,
  subject: string,
  resolveSpectraEntitlement?: SpectraEntitlementResolver,
): Promise<CoreIdentityOrganisation[]> {
  const identity = await pool.query<{ userId: string }>(
    'SELECT "userId" FROM "ExternalIdentity" WHERE issuer=$1 AND subject=$2',
    [issuer, subject],
  );
  const userId = identity.rows[0]?.userId;
  if (!userId) return [];
  const access = await growthMemberAccessSql(pool, 'm."orgId"', 'm."userId"');
  const rows = await pool.query<{ id: string; name: string; role: string }>(
    `SELECT o.id, o.name, m.role::text AS role
       FROM "Organization" o
       JOIN "OrganizationMember" m ON m."orgId" = o.id
      WHERE m."userId" = $1 AND ${access}
      ORDER BY o.id`,
    [userId],
  );
  const organisations: CoreIdentityOrganisation[] = [];
  for (const row of rows.rows) {
    const entitlement = resolveSpectraEntitlement ? await resolveSpectraEntitlement(row.id) : undefined;
    const grant = sanitizeSpectraGrant(entitlement);
    const entitlementRole = grant && typeof grant === "object" && typeof grant.role === "string" ? grant.role : undefined;
    const role = (entitlementRole as SpectraRole | undefined) ?? ROLE_MAP[row.role] ?? "viewer";
    const membershipRole: CoreMembershipRole =
      row.role === "OWNER" || row.role === "ADMIN" || row.role === "MEMBER"
        ? row.role
        : "MEMBER";
    organisations.push({
      id: row.id,
      name: row.name,
      role,
      membershipRole,
      billingOwner: membershipRole === "OWNER",
      entitlements: grant === undefined ? {} : { spectra: grant },
    });
  }
  return organisations;
}
