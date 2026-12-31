import { Button } from "@kasitek-labs/ui/button";
import { CodeBlock } from "@kasitek-labs/ui/code";
import { Disclosure } from "@kasitek-labs/ui/disclosure";
import type { ReadinessResult, RequirementReadiness } from "../lib/types";
import { ErrorBanner, Loading, Notice, StatusPill } from "./ui";

function requirementAction(requirement: RequirementReadiness): string | null {
  if (requirement.status === "ready") return null;
  const verify = requirement.status === "unverified";
  const verb = verify ? "Verify" : "Configure";
  switch (requirement.kind) {
    case "tool":
      return `${verb} the configured tool binding and permissions on the deployed agent, then recheck.`;
    case "knowledge":
      return `${verb} the knowledge collection binding and ready index revision on the deployed agent, then recheck.`;
    case "approval_policy":
      return `${verb} the approval policy for this operation on the deployed agent, then recheck.`;
    case "evidence_capability":
      return `${verb} that the deployment exposes the required evidence capability, then recheck.`;
    default:
      return `${verb} this requirement on the deployed agent, then recheck.`;
  }
}

function deploymentLabel(readiness: ReadinessResult): string | null {
  const deployment = readiness.deployment;
  if (!deployment) return null;
  const parts = [
    deployment.agentName ?? deployment.agentId,
    deployment.agentVersion !== undefined ? `revision v${deployment.agentVersion}` : deployment.versionId ? `revision ${deployment.versionId.slice(0, 8)}` : null,
    deployment.deploymentId ? `deployment ${deployment.deploymentId.slice(0, 8)}` : null,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(" · ") : null;
}

export function ReadinessPanel({
  readiness,
  loading,
  error,
  onRetry,
  taskTitles,
  compact,
  title = "Target readiness",
}: {
  readiness: ReadinessResult | null;
  loading?: boolean;
  error?: unknown;
  onRetry?: () => void;
  taskTitles?: Record<string, string>;
  compact?: boolean;
  title?: string;
}) {
  if (loading && !readiness) return <Loading label="Checking target readiness…" />;
  if (error && !readiness) return <ErrorBanner error={error} onRetry={onRetry} />;
  if (!readiness) return null;
  const ready = readiness.status === "ready";
  const missing = readiness.requirements.filter((entry) => entry.status === "missing").length;
  const unverified = readiness.requirements.filter((entry) => entry.status === "unverified").length;
  const readyRequirements = readiness.requirements.filter((entry) => entry.status === "ready").length;
  const deployment = deploymentLabel(readiness);
  const titleFor = (taskId: string) => taskTitles?.[taskId] ?? taskId;
  if (!ready) {
    const messages = [...readiness.blockers, ...readiness.unverified, ...readiness.warnings].map((entry) => entry.message).join(" ");
    const busy = /too many concurrent requests|too many requests|\b429\b|rate.limit/i.test(messages);
    const unreachable = /could not be inspected|deployment could not be resolved|fetch failed|ECONNREFUSED|timed? ?out/i.test(messages);
    const summary = busy
      ? "The agent server is busy. Wait a moment, then retry."
      : unreachable
        ? "Couldn’t check the agent server. Check the connection, then retry."
        : "Some tasks need changes to the agent configuration.";
    const requirements = readiness.requirements.filter((entry) => entry.status !== "ready");
    return (
      <section className="stack-sm" aria-label={title} data-testid="readiness-panel">
        <div className="panel-head"><h3>{title}</h3><StatusPill status="blocked" /></div>
        <Notice tone={busy ? "warning" : "error"}>{summary}</Notice>
        {!busy && !unreachable && requirements.length > 0 ? (
          <ul className="simple-list readiness-list">
            {requirements.map((entry) => <li key={entry.requirementId}><strong>{entry.label || entry.kind.replaceAll("_", " ")}</strong><p className="muted small">{requirementAction(entry)}</p></li>)}
          </ul>
        ) : null}
        {onRetry ? <div><Button type="button" variant="outline" size="sm" disabled={loading} onClick={onRetry}>{loading ? "Checking…" : "Retry check"}</Button></div> : null}
        <Disclosure summary="Technical details" summaryClassName="muted small" className="run-log">
          <CodeBlock code={JSON.stringify({ deployment: readiness.deployment, checkedAt: readiness.observedAt, blockers: readiness.blockers, unverified: readiness.unverified, warnings: readiness.warnings, requirements: readiness.requirements, tasks: readiness.tasks }, null, 2)} language="json" copyable />
        </Disclosure>
      </section>
    );
  }
  return (
    <section className="stack-sm" aria-label={title} data-testid="readiness-panel">
      <div className="panel-head">
        <h3>{title}</h3>
        <StatusPill status={ready ? "ready" : "blocked"} />
      </div>
      {deployment ? (
        <p className="muted small">
          {deployment}
          {readiness.observedAt ? ` · checked ${new Date(readiness.observedAt).toLocaleString()}` : ""}
        </p>
      ) : null}
      <div className="chip-row" style={{ margin: 0 }}>
        <span className="chip">{readiness.eligibleTaskIds.length} eligible task{readiness.eligibleTaskIds.length === 1 ? "" : "s"}</span>
        <span className="chip">{readiness.blockedTaskIds.length} blocked</span>
        {readiness.requirements.length > 0 ? (
          <>
            <span className="chip">{readyRequirements} ready requirement{readyRequirements === 1 ? "" : "s"}</span>
            {missing > 0 ? <span className="chip chip-regressed">{missing} missing</span> : null}
            {unverified > 0 ? <span className="chip">{unverified} unverified</span> : null}
          </>
        ) : null}
      </div>
      <Notice tone="success">All selected tasks match the deployed agent configuration.</Notice>
      {readiness.unverified.length > 0 && !readiness.blockers.some((blocker) => /unverified/i.test(blocker.message)) ? (
        <Notice tone="warning">
          Unverified: {readiness.unverified.map((entry) => entry.message).join(" ")}
        </Notice>
      ) : null}
      {readiness.requirements.length > 0 ? (
        <ul className="simple-list readiness-list">
          {readiness.requirements.map((requirement) => {
            const action = requirementAction(requirement);
            const affected = requirement.taskIds.map(titleFor);
            return (
              <li key={requirement.requirementId} className="stack-sm">
                <div>
                  <strong>{requirement.label || requirement.requirementId}</strong>{" "}
                  <code className="muted small">{requirement.requirementId}</code>{" "}
                  <span className="chip">{requirement.kind.replaceAll("_", " ")}</span>{" "}
                  <StatusPill status={requirement.status} />
                </div>
                <span className="muted small">
                  {requirement.reason}
                  {affected.length > 0 ? ` · affects ${affected.join(", ")}` : ""}
                </span>
                {action ? <span className="small">{action}</span> : null}
              </li>
            );
          })}
        </ul>
      ) : null}
      {!compact && readiness.tasks.length > 0 ? (
        <Disclosure
          className="readiness-tasks"
          summary={
            <>
              <h4>Task compatibility</h4>
              <span className="muted small">{readiness.tasks.length} task{readiness.tasks.length === 1 ? "" : "s"}</span>
            </>
          }
        >
          <ul className="simple-list readiness-list readiness-task-list">
            {readiness.tasks.map((task) => (
              <li key={task.taskId} className="small">
                <StatusPill status={task.status} /> <strong>{task.title || titleFor(task.taskId)}</strong>{" "}
                <code className="muted">{task.taskId}</code>
                {task.blockers.length > 0 ? (
                  <span className="muted"> · {task.blockers.map((blocker) => blocker.message).join("; ")}</span>
                ) : (
                  <span className="muted"> · no blockers</span>
                )}
              </li>
            ))}
          </ul>
        </Disclosure>
      ) : null}
      {readiness.warnings.length > 0 ? (
        <Notice tone="warning">
          {readiness.warnings.map((warning) => warning.message).join(" ")}
        </Notice>
      ) : null}
    </section>
  );
}
