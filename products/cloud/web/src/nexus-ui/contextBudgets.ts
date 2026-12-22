export function contextBudgets(events: Array<Record<string, unknown>>) {
  return events.flatMap(event => {
    if (event.type !== "context.budget" || !event.data || typeof event.data !== "object") return [];
    const data = event.data as Record<string, unknown>;
    if (data.version !== 1 || data.auxiliary) return [];
    const { turn, limit, estimatedInputTokens, toolTokens, activeTools, evictedTools } = data;
    if (![turn, limit, estimatedInputTokens, toolTokens, activeTools, evictedTools]
      .every(value => typeof value === "number" && Number.isSafeInteger(value) && value >= 0)) return [];
    return [`Turn ${turn} · ${estimatedInputTokens} / ${limit} estimated input tokens · ${activeTools} tools (${toolTokens} tokens) · ${evictedTools} evicted`];
  });
}
