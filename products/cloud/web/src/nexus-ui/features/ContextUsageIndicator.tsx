export function ContextUsageIndicator({ usage }: {
  usage?: { estimatedInputTokens?: number; contextWindow?: number } | null;
}) {
  const used = usage?.estimatedInputTokens;
  const limit = usage?.contextWindow;
  const known = typeof used === "number" && Number.isFinite(used) && used >= 0 &&
    typeof limit === "number" && Number.isFinite(limit) && limit > 0;
  const percent = known ? Math.min(100, Math.round(used / limit * 100)) : null;
  const label = known
    ? `Context: ${percent}% used · ≈${used.toLocaleString()} / ${limit.toLocaleString()} tokens`
    : "Context usage unavailable";
  return (
    <span className="chat-context-meter" tabIndex={0} aria-label={label}
      data-level={percent !== null && percent >= 90 ? "high" : percent !== null && percent >= 75 ? "medium" : "normal"}>
      <svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true">
        <circle className="chat-context-meter-track" cx="10" cy="10" r="7" fill="none" strokeWidth="2" />
        {percent !== null ? <circle cx="10" cy="10" r="7" fill="none" stroke="currentColor" strokeWidth="2"
          pathLength="100" strokeDasharray={`${percent} 100`} transform="rotate(-90 10 10)" /> : null}
      </svg>
      <span>{percent === null ? "—" : `${percent}%`}</span>
      <span className="chat-context-meter-detail" aria-hidden="true">{label}</span>
    </span>
  );
}
