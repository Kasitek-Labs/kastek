import type { CloudCoreConfig } from "../config.js";
import { CloudHttpError } from "../http/errors.js";
import type { FetchLike } from "../hosts/verify.js";

export type CoreMembershipRole = "OWNER" | "ADMIN" | "MEMBER";

export interface CoreOrganization {
  id: string;
  name: string;
  membershipRole: CoreMembershipRole;
  billingOwner: boolean;
}

const MEMBERSHIP_ROLES = new Set<CoreMembershipRole>(["OWNER", "ADMIN", "MEMBER"]);

function invalid(message = "Core organization response is invalid"): CloudHttpError {
  return new CloudHttpError(503, "CORE_RESPONSE_INVALID", message);
}

/**
 * Parse the shared Core identity-to-organisation contract. Nexus requires the
 * explicit Core membership role so billing-owner authority never depends on a
 * product entitlement role or a client-supplied organization id.
 */
export function parseCoreOrganizations(payload: unknown): CoreOrganization[] {
  if (!payload || typeof payload !== "object" || !Array.isArray((payload as { organisations?: unknown }).organisations)) {
    throw invalid();
  }
  const seen = new Set<string>();
  const organizations: CoreOrganization[] = [];
  for (const entry of (payload as { organisations: unknown[] }).organisations) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) throw invalid("Core organization entry is invalid");
    const raw = entry as Record<string, unknown>;
    const id = typeof raw.id === "string" ? raw.id.trim() : "";
    const name = typeof raw.name === "string" ? raw.name.trim() : "";
    const membershipRole = raw.membershipRole;
    if (!id || id.length > 256) throw invalid("Core organization id is required");
    if (!name || name.length > 200) throw invalid("Core organization name is required");
    if (typeof membershipRole !== "string" || !MEMBERSHIP_ROLES.has(membershipRole as CoreMembershipRole)) {
      throw invalid("Core organization membership role is required");
    }
    if (seen.has(id)) throw invalid("Core organization response contains duplicate organizations");
    seen.add(id);
    organizations.push({
      id,
      name,
      membershipRole: membershipRole as CoreMembershipRole,
      billingOwner: membershipRole === "OWNER",
    });
  }
  return organizations.sort((a, b) => a.id.localeCompare(b.id));
}

export interface CoreOrganizationClient {
  listOrganizations(input: { issuer: string; subject: string }): Promise<CoreOrganization[]>;
}

export function createCoreOrganizationClient(
  core: CloudCoreConfig,
  fetchImpl: FetchLike,
  timeoutMs = 5_000,
): CoreOrganizationClient {
  return {
    async listOrganizations({ issuer, subject }) {
      const url = `${core.apiUrl}/v1/identities/${encodeURIComponent(issuer)}/${encodeURIComponent(subject)}/organisations`;
      let response: Response;
      try {
        response = await fetchImpl(url, {
          method: "GET",
          headers: {
            accept: "application/json",
            authorization: `Bearer ${core.serviceToken}`,
          },
          redirect: "error",
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch {
        throw new CloudHttpError(503, "CORE_UNAVAILABLE", "Core organization service is unavailable");
      }
      if (!response.ok) {
        throw new CloudHttpError(
          503,
          "CORE_UNAVAILABLE",
          `Core organization service returned HTTP ${response.status}`,
        );
      }
      let payload: unknown;
      try {
        payload = await response.json();
      } catch {
        throw invalid("Core organization response was not valid JSON");
      }
      return parseCoreOrganizations(payload);
    },
  };
}
