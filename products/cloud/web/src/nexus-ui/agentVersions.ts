import type { AgentFixture, AgentStatus } from "./types";

/**
 * Compute the publishable draft version label (matching the backend's
 * max(published version) + 1) independently of the internal draft autosave
 * revision counter.
 */
export function computeDraftVersion(
  liveVersion: number | null,
  versions: ReadonlyArray<{ version: number }>,
  status: AgentStatus,
): number {
  let maxPublished = typeof liveVersion === "number" && liveVersion > 0 ? liveVersion : 0;
  for (const entry of versions) {
    if (typeof entry.version === "number" && entry.version > maxPublished) {
      maxPublished = entry.version;
    }
  }
  if (maxPublished === 0) return 1;
  if (status === "live_with_changes") return maxPublished + 1;
  return liveVersion ?? maxPublished;
}

export interface ChatVersionSource {
  effectiveVersion?: number | null;
  deploymentVersion?: number | null;
  deploymentPinned?: boolean;
  activeVersion?: number | null;
}

/** Version the Chat header should show for the next message. */
export function chatHeaderVersion(
  chat: ChatVersionSource | null | undefined,
  latestRunAgentVersion: number | null | undefined,
  agentLiveVersion: number | null | undefined,
): number | null {
  if (!chat) return latestRunAgentVersion ?? agentLiveVersion ?? null;
  if (typeof chat.effectiveVersion === "number") return chat.effectiveVersion;
  if (typeof chat.deploymentVersion === "number") return chat.deploymentVersion;
  if (typeof latestRunAgentVersion === "number") return latestRunAgentVersion;
  return agentLiveVersion ?? null;
}

export interface ChatVersionTransition {
  version: number | null;
  change: "updated" | "rolled_back" | null;
}

/**
 * Map a transcript to per-message version transitions. A transition is only
 * emitted when the executing version actually changes between turns.
 */
export function chatVersionTransitions(
  messages: ReadonlyArray<{ version?: number | null }>,
): ChatVersionTransition[] {
  let previous: number | null = null;
  return messages.map((message) => {
    const version = typeof message.version === "number" ? message.version : null;
    let change: ChatVersionTransition["change"] = null;
    if (version !== null && previous !== null && version !== previous) {
      change = version > previous ? "updated" : "rolled_back";
    }
    if (version !== null) previous = version;
    return { version, change };
  });
}

/**
 * Merge a freshly fetched workspace agent summary with any previously hydrated
 * detail record so list refreshes never clobber detail-only fields (such as
 * `liveModel`, `liveConnectionId`, `versions`, or `history`) while still
 * clearing stale live bindings when `liveVersion` changes.
 */
export function mergeAgentSummaryWithExisting(
  incoming: AgentFixture,
  existing: AgentFixture | undefined,
): AgentFixture {
  if (!existing) return incoming;
  const sameLiveVersion =
    incoming.liveVersion !== null && incoming.liveVersion === existing.liveVersion;
  const sameConfig =
    incoming.configHash !== null &&
    incoming.configHash !== undefined &&
    incoming.configHash === existing.configHash;
  const versions =
    sameLiveVersion && sameConfig && incoming.versions.length === 0
      ? existing.versions
      : incoming.versions;
  const versionIds =
    sameLiveVersion &&
    sameConfig &&
    Object.keys(incoming.versionIds ?? {}).length === 0
      ? existing.versionIds
      : incoming.versionIds;
  const history =
    sameLiveVersion && sameConfig && (incoming.history?.length ?? 0) === 0
      ? existing.history
      : incoming.history;
  const preserveLastTest = !incoming.lastTestRun && sameConfig;
  return {
    ...incoming,
    liveModel: incoming.liveModel ?? (sameLiveVersion ? existing.liveModel ?? null : null),
    liveConnectionId:
      incoming.liveConnectionId ?? (sameLiveVersion ? existing.liveConnectionId ?? null : null),
    versions,
    versionIds,
    history,
    draftVersion:
      sameLiveVersion && sameConfig
        ? computeDraftVersion(incoming.liveVersion, versions, incoming.status)
        : incoming.draftVersion,
    ...(preserveLastTest
      ? {
          lastTestRun: existing.lastTestRun ?? null,
          testStale: existing.testStale,
        }
      : {}),
  };
}
