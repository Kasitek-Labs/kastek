import type { McpDiscoveryState } from "./types";

/** Complete initial connection setup using the full paginated discovery snapshot. */
export async function finishToolConnection(
  discover: () => Promise<McpDiscoveryState>,
  accept: (snapshotId: string, names: string[]) => Promise<void>,
  isCurrent: () => boolean,
): Promise<number | null> {
  const state = await discover();
  if (!isCurrent()) return null;
  if (state.pending) {
    const names = [...new Set(state.pending.tools.map((tool) => tool.name))];
    await accept(state.pending.id, names);
    return isCurrent() ? names.length : null;
  }
  return state.accepted
    ? (state.accepted.acceptedNames ?? state.accepted.tools.map((tool) => tool.name)).length
    : 0;
}
