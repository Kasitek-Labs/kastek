import type { CloudConfig } from "../config.js";
import { CloudHttpError } from "../http/errors.js";
import type { WorkspaceOrganizationLink } from "../store/types.js";

/**
 * Explicit Nexus/Nexus-Cloud membership policy bridge.
 *
 * - Core-derived: a workspace linked to a verified Core organization is covered
 *   by Core organization seat admission (Growth owns the Core member seats).
 * - Standalone/self-hosted: without the Core organization bridge, local
 *   workspace memberships stay independent and workspace-scoped billing keeps
 *   working.
 * - Managed independent local membership: Nexus exposes no supported route for
 *   adding or removing workspace members outside Core organization linking
 *   (workspace creation only bootstraps the owner shell required to link).
 *   Managed billing and paid feature admission therefore fail closed until the
 *   workspace has a canonical Core organization link.
 */
export type NexusMembershipPolicy =
  | "standalone_independent"
  | "core_derived"
  | "managed_independent_link_required";

export function nexusMembershipPolicy(
  config: Pick<CloudConfig, "core">,
  link: WorkspaceOrganizationLink | null,
): NexusMembershipPolicy {
  if (!config.core) return "standalone_independent";
  return link ? "core_derived" : "managed_independent_link_required";
}

export function assertNexusManagedAdmission(
  config: Pick<CloudConfig, "core">,
  link: WorkspaceOrganizationLink | null,
): void {
  if (nexusMembershipPolicy(config, link) === "managed_independent_link_required")
    throw new CloudHttpError(
      409,
      "ORGANIZATION_LINK_REQUIRED",
      "Link this workspace to an organization before billing activation",
    );
}
