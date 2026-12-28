import type { WorkflowDeps } from "./util.js";

/**
 * Server-resolved installation snapshot pinned by a regression plan or run.
 * Client input only supplies the opaque installation id (plus a revision when
 * needed to disambiguate a historical deployment); connection, destination,
 * tenant, agent and deployment identity always come from stored workspace
 * records and deployment history.
 */
export interface InstallationRunSnapshot {
  id: string;
  workspaceId?: string;
  profileId: string;
  profileRevision: number;
  contentHash?: string;
  connectionId: string;
  destinationId?: string;
  tenantId?: string;
  agentId: string;
  agentName?: string;
  versionId?: string;
  version?: number;
  deploymentId?: string;
}

export interface InstallationResolution {
  snapshot: InstallationRunSnapshot | null;
  blockers: string[];
  installation?: Record<string, unknown>;
  deployment?: Record<string, unknown> | null;
}

export interface ResolveInstallationOptions {
  profileId?: string;
  profileRevision?: number;
  target?: { id?: string; name?: string; kind: string; config?: unknown } | null;
  environment?: { id?: string; lifecycle?: string; connectionRef?: string } | null;
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function firstText(...values: unknown[]): string {
  for (const value of values) {
    const trimmed = text(value);
    if (trimmed) return trimmed;
  }
  return "";
}

function optionalInt(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isInteger(value) && value > 0) return value;
  if (typeof value === "string" && /^[1-9][0-9]*$/.test(value.trim())) {
    const parsed = Number(value.trim());
    if (Number.isSafeInteger(parsed) && parsed > 0) return parsed;
  }
  return undefined;
}

function normalizeBaseUrl(value: string): string {
  return value.replace(/\/+$/, "");
}

function pushUnique(list: string[], message: string): void {
  if (!list.includes(message)) list.push(message);
}

function claimMismatch(label: string, claimed: string, actual: string): string | null {
  if (!claimed) return null;
  if (!actual) return `Installation linkage ${label} cannot be verified because the stored installation has no ${label}.`;
  if (claimed !== actual) return `Installation linkage ${label} ${claimed} does not match stored workspace value ${actual}.`;
  return null;
}

function snapshotFromInstallation(
  installation: Record<string, unknown>,
  references: Record<string, unknown>,
  requestedRevision: number,
): InstallationRunSnapshot | null {
  const profileId = firstText(installation.profileId, installation.profile_id, references.profileId, references.profile_id);
  const profileRevision = Number(installation.profileRevision ?? installation.profile_revision ?? references.profileRevision ?? references.profile_revision ?? 0);
  if (!profileId || !Number.isInteger(profileRevision) || profileRevision < 1 || profileRevision !== requestedRevision) return null;
  const versionId = firstText(installation.versionId, installation.version_id, references.versionId, references.version_id);
  const version = optionalInt(installation.version ?? references.version);
  const deploymentId = firstText(installation.deploymentId, installation.deployment_id, references.deploymentId, references.deployment_id);
  const agentName = firstText(installation.deployedAgentName, installation.agentName, references.agentName, references.agent_name);
  return {
    id: firstText(installation.id, installation.installationId, installation.installation_id),
    profileId,
    profileRevision,
    ...(firstText(installation.contentHash, installation.content_hash, references.contentHash, references.content_hash)
      ? { contentHash: firstText(installation.contentHash, installation.content_hash, references.contentHash, references.content_hash) }
      : {}),
    connectionId: firstText(installation.connectionId, installation.connection_id, references.connectionId, references.connection_id),
    ...(firstText(installation.destinationId, installation.destination_id, references.destinationId, references.destination_id)
      ? { destinationId: firstText(installation.destinationId, installation.destination_id, references.destinationId, references.destination_id) }
      : {}),
    ...(firstText(installation.tenantId, installation.tenant_id, references.tenantId, references.tenant_id)
      ? { tenantId: firstText(installation.tenantId, installation.tenant_id, references.tenantId, references.tenant_id) }
      : {}),
    agentId: firstText(installation.agentId, installation.agent_id, references.agentId, references.agent_id),
    ...(agentName ? { agentName } : {}),
    ...(versionId ? { versionId } : {}),
    ...(version !== undefined ? { version } : {}),
    ...(deploymentId ? { deploymentId } : {}),
  };
}

function snapshotFromDeployment(
  deployment: Record<string, unknown>,
  installation: Record<string, unknown>,
  references: Record<string, unknown>,
  requestedRevision: number,
): InstallationRunSnapshot | null {
  const profileId = firstText(deployment.profileId, deployment.profile_id, installation.profileId, installation.profile_id, references.profileId, references.profile_id);
  const revision = Number(deployment.revision ?? deployment.profileRevision ?? 0);
  if (!profileId || revision !== requestedRevision) return null;
  const versionId = firstText(deployment.versionId, deployment.version_id);
  const version = optionalInt(deployment.version);
  const deploymentId = firstText(deployment.deploymentId, deployment.deployment_id);
  return {
    id: firstText(installation.id, installation.installationId, installation.installation_id),
    profileId,
    profileRevision: revision,
    ...(firstText(deployment.contentHash, deployment.content_hash, installation.contentHash, installation.content_hash)
      ? { contentHash: firstText(deployment.contentHash, deployment.content_hash, installation.contentHash, installation.content_hash) }
      : {}),
    connectionId: firstText(installation.connectionId, installation.connection_id, references.connectionId, references.connection_id),
    ...(firstText(installation.destinationId, installation.destination_id, references.destinationId, references.destination_id)
      ? { destinationId: firstText(installation.destinationId, installation.destination_id, references.destinationId, references.destination_id) }
      : {}),
    ...(firstText(installation.tenantId, installation.tenant_id, references.tenantId, references.tenant_id)
      ? { tenantId: firstText(installation.tenantId, installation.tenant_id, references.tenantId, references.tenant_id) }
      : {}),
    agentId: firstText(deployment.agentId, deployment.agent_id, installation.agentId, installation.agent_id, references.agentId, references.agent_id),
    ...(firstText(installation.deployedAgentName, installation.agentName, references.agentName, references.agent_name)
      ? { agentName: firstText(installation.deployedAgentName, installation.agentName, references.agentName, references.agent_name) }
      : {}),
    ...(versionId ? { versionId } : {}),
    ...(version !== undefined ? { version } : {}),
    ...(deploymentId ? { deploymentId } : {}),
  };
}

function isExecutable(snapshot: InstallationRunSnapshot): boolean {
  return Boolean(snapshot.connectionId && snapshot.agentId && snapshot.versionId && snapshot.deploymentId);
}

export function installationSnapshotMatchesTarget(
  snapshot: InstallationRunSnapshot,
  target: { id?: string; name?: string; kind: string; config?: unknown } | null | undefined,
): string[] {
  if (!target) return ["Select a target for the pinned installation."];
  if (target.kind !== "nexus") {
    return [
      `Installation ${snapshot.id} pins Nexus agent ${snapshot.agentId} on connection ${snapshot.connectionId}; select a Nexus target bound to that installed agent and deployment instead of ${target.kind}.`,
    ];
  }
  const config = record(target.config);
  const blockers: string[] = [];
  const checks: Array<[string, string, string]> = [
    ["connection", firstText(config.connectionId, config.connection_id), snapshot.connectionId],
    ["agent", firstText(config.agentId, config.agent_id), snapshot.agentId],
    ["published version", firstText(config.versionId, config.version_id), snapshot.versionId ?? ""],
    ["deployment", firstText(config.deploymentId, config.deployment_id), snapshot.deploymentId ?? ""],
  ];
  for (const [label, actual, expected] of checks) {
    if (!actual || actual !== expected) {
      blockers.push(
        `Target ${target.name ?? target.id ?? "(selected)"} uses ${label} ${actual || "(missing)"}, but installation ${snapshot.id} pins ${label} ${expected || "(missing)"}. Select or create a Nexus target for the installed agent snapshot.`,
      );
    }
  }
  return blockers;
}

export async function resolveInstallationRunLink(
  deps: WorkflowDeps,
  workspaceId: string,
  rawInput: unknown,
  options: ResolveInstallationOptions = {},
): Promise<InstallationResolution> {
  const blockers: string[] = [];
  const input = record(rawInput);
  if (Object.keys(input).length === 0) {
    return { snapshot: null, blockers: ["Installation reference must be an object with an installation id."] };
  }
  const id = firstText(input.id);
  if (!id) return { snapshot: null, blockers: ["Installation reference must include an installation id."] };
  if (id.length > 200) return { snapshot: null, blockers: ["Installation id is too long."] };

  const claimedProfileId = firstText(input.profileId, input.profile_id);
  const claimedRevisionRaw = input.profileRevision ?? input.profile_revision;
  const claimedRevision = claimedRevisionRaw === undefined || claimedRevisionRaw === null || claimedRevisionRaw === ""
    ? undefined
    : optionalInt(claimedRevisionRaw);
  if (claimedRevisionRaw !== undefined && claimedRevisionRaw !== null && claimedRevisionRaw !== "" && claimedRevision === undefined) {
    blockers.push("Installation profileRevision must be a positive integer.");
  }
  const claimedConnectionId = firstText(input.connectionId, input.connection_id);
  const claimedDestinationId = firstText(input.destinationId, input.destination_id);
  const claimedTenantId = firstText(input.tenantId, input.tenant_id);
  const claimedAgentId = firstText(input.agentId, input.agent_id);
  const claimedVersionId = firstText(input.versionId, input.version_id);
  const claimedDeploymentId = firstText(input.deploymentId, input.deployment_id);
  const claimedVersionRaw = input.version;
  const claimedVersion = claimedVersionRaw === undefined || claimedVersionRaw === null || claimedVersionRaw === ""
    ? undefined
    : optionalInt(claimedVersionRaw);
  if (claimedVersionRaw !== undefined && claimedVersionRaw !== null && claimedVersionRaw !== "" && claimedVersion === undefined) {
    blockers.push("Installation version must be a positive integer.");
  }

  const recordEntry = await deps.store.getWorkflow(workspaceId, "profile_installations", id);
  if (!recordEntry) {
    return { snapshot: null, blockers: [`Installation ${id} was not found in this workspace.`] };
  }
  const installation: Record<string, unknown> = { ...recordEntry.data, id: firstText(recordEntry.data.id) || recordEntry.id };
  if (text(installation.workspaceId) && text(installation.workspaceId) !== workspaceId) {
    blockers.push(`Installation ${id} belongs to another workspace.`);
  }
  if (text(installation.status) && text(installation.status) !== "installed") {
    blockers.push(`Installation ${id} is ${text(installation.status)} and cannot be evaluated; repair or reinstall it on the server.`);
  }
  const references = record(installation.references);
  const storedProfileId = firstText(installation.profileId, installation.profile_id, references.profileId, references.profile_id);
  const storedConnectionId = firstText(installation.connectionId, installation.connection_id, references.connectionId, references.connection_id);
  const storedDestinationId = firstText(installation.destinationId, installation.destination_id, references.destinationId, references.destination_id);
  const storedTenantId = firstText(installation.tenantId, installation.tenant_id, references.tenantId, references.tenant_id);
  const storedAgentId = firstText(installation.agentId, installation.agent_id, references.agentId, references.agent_id);
  const currentRevision = Number(installation.profileRevision ?? installation.profile_revision ?? references.profileRevision ?? references.profile_revision ?? 0);

  if (!storedProfileId || !storedConnectionId || !storedAgentId || !Number.isInteger(currentRevision) || currentRevision < 1) {
    blockers.push(`Installation ${id} is missing its stored profile, connection or agent references; reinstall the profile on the server.`);
  }

  if (options.profileId && storedProfileId && options.profileId !== storedProfileId) {
    blockers.push(`Installation ${id} belongs to profile ${storedProfileId}, not ${options.profileId}.`);
  }
  for (const mismatch of [
    claimMismatch("profileId", claimedProfileId, storedProfileId),
    claimMismatch("connectionId", claimedConnectionId, storedConnectionId),
    claimMismatch("destinationId", claimedDestinationId, storedDestinationId),
    claimMismatch("tenantId", claimedTenantId, storedTenantId),
    claimMismatch("agentId", claimedAgentId, storedAgentId),
  ]) {
    if (mismatch) blockers.push(mismatch);
  }

  const optionRevision = options.profileRevision !== undefined ? optionalInt(options.profileRevision) : undefined;
  if (options.profileRevision !== undefined && optionRevision === undefined) {
    blockers.push("Pinned installation profile revision must be a positive integer.");
  }
  if (optionRevision !== undefined && claimedRevision !== undefined && optionRevision !== claimedRevision) {
    blockers.push(`Installation revision r${claimedRevision} does not match the plan profile revision r${optionRevision}.`);
  }
  const requestedRevision = optionRevision ?? claimedRevision;
  if (requestedRevision === undefined) {
    blockers.push(`Pin an explicit profile revision when linking installation ${id}; refusing to advance a run to the installation's latest revision implicitly.`);
  }

  let snapshot: InstallationRunSnapshot | null = null;
  let chosenDeployment: Record<string, unknown> | null = null;
  if (requestedRevision !== undefined && storedProfileId && storedConnectionId && storedAgentId) {
    const deploymentRows = await deps.store.listWorkflow(workspaceId, "profile_deployments");
    const matchingDeployments = deploymentRows
      .map((entry): Record<string, unknown> => ({ ...record(entry.data), id: firstText(record(entry.data).id) || entry.id }))
      .filter((deployment) => {
        if (text(deployment.status) !== "deployed") return false;
        if (firstText(deployment.profileId, deployment.profile_id) !== storedProfileId) return false;
        const deploymentConnectionId = firstText(deployment.connectionId, deployment.connection_id);
        if (deploymentConnectionId !== storedConnectionId && (!storedDestinationId || deploymentConnectionId !== storedDestinationId)) return false;
        if (firstText(deployment.agentId, deployment.agent_id) !== storedAgentId) return false;
        return Number(deployment.revision ?? deployment.profileRevision ?? 0) === requestedRevision;
      })
      .sort((a, b) => String(b.deployedAt ?? b.createdAt ?? "").localeCompare(String(a.deployedAt ?? a.createdAt ?? "")));

    const candidates: Array<{ snapshot: InstallationRunSnapshot; deployment: Record<string, unknown> | null }> = [];
    for (const deployment of matchingDeployments) {
      const candidate = snapshotFromDeployment(deployment, installation, references, requestedRevision);
      if (candidate) candidates.push({ snapshot: candidate, deployment });
    }
    if (currentRevision === requestedRevision) {
      const current = snapshotFromInstallation(installation, references, requestedRevision);
      if (current) {
        const duplicate = candidates.some(
          (entry) =>
            entry.snapshot.agentId === current.agentId &&
            entry.snapshot.versionId === current.versionId &&
            entry.snapshot.deploymentId === current.deploymentId,
        );
        if (!duplicate) candidates.push({ snapshot: current, deployment: null });
      }
    }

    const claimedSnapshots = candidates.filter(({ snapshot: candidate }) => {
      if (claimedVersionId && candidate.versionId !== claimedVersionId) return false;
      if (claimedDeploymentId && candidate.deploymentId !== claimedDeploymentId) return false;
      if (claimedVersion !== undefined && candidate.version !== claimedVersion) return false;
      return true;
    });
    const executable = claimedSnapshots.find(({ snapshot: candidate }) => isExecutable(candidate));
    if (executable) {
      snapshot = { ...executable.snapshot, workspaceId };
      chosenDeployment = executable.deployment;
    } else if (claimedVersionId || claimedDeploymentId || claimedVersion !== undefined) {
      blockers.push(
        `Installation ${id} revision r${requestedRevision} has no executable deployment snapshot matching the pinned version/deployment on connection ${storedConnectionId}. Reinstall or redeploy the pinned revision, or create a new plan from the current installation.`,
      );
    } else if (claimedSnapshots.length > 0) {
      blockers.push(
        `Installation ${id} revision r${requestedRevision} has a deployment snapshot without an executable agent, version and deployment identity. Reinstall or redeploy revision r${requestedRevision} before running.`,
      );
    } else if (currentRevision !== requestedRevision) {
      blockers.push(
        `Installation ${id} is now at revision r${currentRevision}; its pinned revision r${requestedRevision} has no remaining executable deployment snapshot. Create a new plan from the current installation or redeploy revision r${requestedRevision}.`,
      );
    } else {
      blockers.push(
        `Installation ${id} revision r${requestedRevision} has no executable deployment snapshot on connection ${storedConnectionId}. Reinstall or redeploy the profile before running.`,
      );
    }

    if (snapshot) {
      for (const [label, claimed, actual] of [
        ["versionId", claimedVersionId, snapshot.versionId ?? ""],
        ["deploymentId", claimedDeploymentId, snapshot.deploymentId ?? ""],
      ] as Array<[string, string, string]>) {
        const mismatch = claimMismatch(label, claimed, actual);
        if (mismatch) blockers.push(mismatch);
      }
      if (claimedVersion !== undefined && snapshot.version !== claimedVersion) {
        blockers.push(`Installation linkage version v${claimedVersion} does not match stored deployment version v${String(snapshot.version ?? "unknown")}.`);
      }
    }
  }

  if (storedConnectionId) {
    const connectionRecord = await deps.store.getWorkflow(workspaceId, "agent_connections", storedConnectionId);
    if (!connectionRecord) {
      blockers.push(
        `Connection ${storedConnectionId} for installation ${id} was not found in this workspace. Reconnect the agent server or rebind the installation before running.`,
      );
    } else {
      const connection = record(connectionRecord.data);
      const connectionBaseUrl = normalizeBaseUrl(firstText(connection.baseUrl));
      const installationBaseUrl = normalizeBaseUrl(firstText(installation.baseUrl, references.baseUrl));
      if (!connectionBaseUrl) {
        blockers.push(`Connection ${storedConnectionId} has no server URL; reconnect it before running installation ${id}.`);
      } else if (installationBaseUrl && connectionBaseUrl !== installationBaseUrl) {
        blockers.push(
          `Connection ${storedConnectionId} endpoint changed since installation ${id} was created. Verify the destination and rebind the installation before running.`,
        );
      }
      if (!firstText(connection.encryptedApiKey, connection.apiKey)) {
        blockers.push(`Connection ${storedConnectionId} has no stored credential. Reconnect the agent server before running installation ${id}.`);
      }
    }
  }

  if (options.target) {
    if (snapshot) {
      blockers.push(...installationSnapshotMatchesTarget(snapshot, options.target));
    }
  }
  if (options.environment) {
    const lifecycle = text(options.environment.lifecycle);
    if (lifecycle && lifecycle !== "connected") {
      blockers.push(
        `Installation ${id} evaluates an existing server agent; environment ${options.environment.id ?? "(selected)"} is ${lifecycle}. Select a connected environment bound to connection ${storedConnectionId} or no environment.`,
      );
    } else if (lifecycle === "connected" && text(options.environment.connectionRef) !== storedConnectionId) {
      blockers.push(
        `Connected environment ${options.environment.id ?? "(selected)"} uses connection ${text(options.environment.connectionRef) || "(missing)"}, but installation ${id} is on connection ${storedConnectionId || "(missing)"}.`,
      );
    }
  }

  if (blockers.length > 0 || !snapshot) {
    return { snapshot: null, blockers, installation, deployment: chosenDeployment };
  }
  return { snapshot, blockers: [], installation, deployment: chosenDeployment };
}
