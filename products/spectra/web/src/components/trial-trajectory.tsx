import { Button } from "@kasitek-labs/ui/button";
import { CodeBlock } from "@kasitek-labs/ui/code";
import { Disclosure } from "@kasitek-labs/ui/disclosure";
import { budgetMetrics } from "../lib/trajectory";
import { useMemo, useState } from "react";
import type { InspectionTrajectory, InspectionTrajectoryAction, InspectionTrajectoryStep } from "../lib/trajectory";
import { Notice } from "./ui";

function formatJson(value: unknown): string {
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function compactText(value: unknown): string {
  if (value === undefined || value === null) return "—";
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function numberLabel(value: unknown): string {
  return typeof value === "number" && Number.isFinite(value) ? value.toLocaleString() : "unknown";
}

function coverageTone(state: string): string {
  if (state === "reported" || state === "measured") return "cov-ok";
  if (state === "partial" || state === "estimated" || state === "redacted") return "cov-partial";
  return "cov-missing";
}

function stepMatches(step: InspectionTrajectoryStep, filter: string): boolean {
  if (filter === "all") return true;
  if (filter === "messages") return step.source !== "agent" || Boolean(step.text || step.reasoning);
  if (filter === "model") return step.source === "agent" && (Boolean(step.modelName) || Boolean(step.metrics) || Boolean(step.text) || step.actions.length === 0);
  if (filter === "tools") return step.actions.length > 0;
  if (filter === "errors") {
    return Boolean(step.errorMessage) || step.incomplete === true || step.actions.some((action) => action.status === "error" || action.denied);
  }
  return true;
}

function actionSummary(action: InspectionTrajectoryAction): string {
  const bits = [action.name];
  if (action.type && action.type !== "tool") bits.push(`(${action.type})`);
  if (action.denied) bits.push("denied");
  else if (action.status === "error") bits.push("error");
  else if (action.status === "pending") bits.push("pending");
  return bits.join(" ");
}

function TrajectoryActionCard({ action }: { action: InspectionTrajectoryAction }) {
  const otlp = action.extensions && typeof action.extensions["com.evals.otlp"] === "object"
    ? (action.extensions["com.evals.otlp"] as Record<string, unknown>)
    : null;
  const nexus = action.extensions && typeof action.extensions["com.kasitek.nexus.run-event"] === "object"
    ? (action.extensions["com.kasitek.nexus.run-event"] as Record<string, unknown>)
    : null;
  const mcpServer = nexus?.mcpServerName ?? otlp?.mcpServerName;
  return (
    <article className={`trajectory-action ${action.status === "error" || action.denied ? "trajectory-action-error" : ""}`}>
      <header className="trajectory-action-head">
        <div>
          <strong>{action.name}</strong>{" "}
          <code className="muted small">{action.actionId}</code>
          {mcpServer ? <span className="chip">MCP {String(mcpServer)}</span> : null}
          {action.startTime ? <span className="muted small"> · {action.startTime}</span> : null}
          {action.endTime ? <span className="muted small"> → {action.endTime}</span> : null}
        </div>
        <span className={`chip ${action.denied ? "chip-regressed" : action.status === "error" ? "chip-regressed" : action.status === "pending" ? "" : "chip-improved"}`}>
          {actionSummary(action)}
        </span>
      </header>
      {action.errorMessage ? <Notice tone="error">{action.errorMessage}</Notice> : null}
      <Disclosure className="run-log" summaryClassName="muted small" summary="Arguments">
        <CodeBlock code={formatJson(action.arguments)} copyable={false} />
      </Disclosure>
      {action.output !== undefined ? (
        <Disclosure className="run-log" summaryClassName="muted small" summary="Observation / output">
          <CodeBlock code={formatJson(action.output)} copyable={false} />
        </Disclosure>
      ) : (
        <p className="muted small">No observation captured for this action.</p>
      )}
      {action.eventIds.length > 0 ? (
        <div className="muted small mono">events: {action.eventIds.join(", ")}</div>
      ) : null}
      {action.extensions && Object.keys(action.extensions).length > 0 ? (
        <Disclosure className="run-log" summaryClassName="muted small" summary="Source metadata">
          <CodeBlock code={formatJson(action.extensions)} copyable={false} />
        </Disclosure>
      ) : null}
    </article>
  );
}

function TrajectoryStepCard({ step }: { step: InspectionTrajectoryStep }) {
  const metrics = step.metrics ?? {};
  const metricBits = budgetMetrics(step.extensions);
  if (metrics.prompt_tokens !== undefined || metrics.input_tokens !== undefined) {
    metricBits.push(`in ${numberLabel(metrics.prompt_tokens ?? metrics.input_tokens)}`);
  }
  if (metrics.completion_tokens !== undefined || metrics.output_tokens !== undefined) {
    metricBits.push(`out ${numberLabel(metrics.completion_tokens ?? metrics.output_tokens)}`);
  }
  if (metrics.cached_tokens !== undefined || metrics.cache_read_tokens !== undefined) {
    metricBits.push(`cached ${numberLabel(metrics.cached_tokens ?? metrics.cache_read_tokens)}`);
  }
  if (metrics.cost_usd !== undefined) metricBits.push(`$${Number(metrics.cost_usd).toFixed(4)}`);
  if (metrics.duration_ms !== undefined) metricBits.push(`${numberLabel(metrics.duration_ms)}ms`);
  if (metrics.retry_count !== undefined) metricBits.push(`retries ${numberLabel(metrics.retry_count)}`);
  const nexus = step.extensions && typeof step.extensions["com.kasitek.nexus.run-event"] === "object"
    ? (step.extensions["com.kasitek.nexus.run-event"] as Record<string, unknown>)
    : null;
  const otlp = step.extensions && typeof step.extensions["com.evals.otlp"] === "object"
    ? (step.extensions["com.evals.otlp"] as Record<string, unknown>)
    : null;
  const child = step.extensions && typeof step.extensions["com.kasitek.evals.codex.child"] === "object"
    ? (step.extensions["com.kasitek.evals.codex.child"] as Record<string, unknown>)
    : null;
  const longText = (step.text?.length ?? 0) > 600 || (step.reasoning?.length ?? 0) > 600;
  return (
    <article className={`trajectory-step step-source-${step.source} ${step.errorMessage || step.incomplete ? "trajectory-step-error" : ""}`}>
      <header className="trajectory-step-head">
        <div className="trajectory-step-title">
          <span className={`chip step-source-chip`}>{step.source}</span>
          <strong>Step {step.stepId}</strong>
          {step.modelName ? <span className="muted small"> · {step.modelName}{step.modelProvider ? ` (${step.modelProvider})` : ""}</span> : null}
          {step.stopReason ? <span className="muted small"> · stop {step.stopReason}</span> : null}
          {step.incomplete ? <span className="chip chip-regressed">incomplete</span> : null}
          {step.actions.length > 1 ? <span className="chip">parallel · {step.actions.length} actions</span> : null}
          {child?.childSessionId ? <span className="chip">child session {String(child.childSessionId).slice(0, 8)}</span> : null}
          {otlp?.spanId ? <span className="chip">span {String(otlp.spanId).slice(0, 8)}</span> : null}
        </div>
        <div className="muted small">
          {step.timestamp ? <span>{step.timestamp}</span> : null}
          {nexus?.modelProvider ? <span> · provider {String(nexus.modelProvider)}</span> : null}
        </div>
      </header>
      {step.errorMessage ? <Notice tone="error">{step.errorMessage}</Notice> : null}
      {metricBits.length > 0 ? (
        <div className="trajectory-metrics muted small">
          {metricBits.map((bit) => <span key={bit} className="chip">{bit}</span>)}
        </div>
      ) : null}
      {step.text && longText ? (
        <Disclosure
          className="run-log"
          summaryClassName="muted small"
          summary={<>Message ({step.text.length} chars)</>}
        >
          <CodeBlock code={step.text} copyable={false} />
        </Disclosure>
      ) : step.text ? (
        <CodeBlock code={step.text} copyable={false} className="trajectory-message" />
      ) : null}
      {step.reasoning ? (
        <Disclosure
          className="run-log"
          summaryClassName="muted small"
          summary={<>Reasoning ({step.reasoning.length} chars)</>}
        >
          <CodeBlock code={step.reasoning} copyable={false} />
        </Disclosure>
      ) : null}
      {step.actions.length > 0 ? (
        <div className="trajectory-actions">
          {step.actions.map((action) => <TrajectoryActionCard key={`${step.stepId}:${action.actionId}:${action.name}`} action={action} />)}
        </div>
      ) : null}
      {step.eventIds.length > 0 ? (
        <div className="muted small mono">events: {step.eventIds.join(", ")}</div>
      ) : null}
      {step.extensions && Object.keys(step.extensions).length > 0 ? (
        <Disclosure className="run-log" summaryClassName="muted small" summary="Step metadata / extensions">
          <CodeBlock code={formatJson(step.extensions)} copyable={false} />
        </Disclosure>
      ) : null}
    </article>
  );
}

export function TrajectoryInspect({
  trajectory,
  onDownloadAtifV2,
}: {
  trajectory: InspectionTrajectory;
  onDownloadAtifV2?: () => void;
}) {
  const [filter, setFilter] = useState("all");
  const [showAll, setShowAll] = useState(false);
  const filtered = useMemo(() => trajectory.steps.filter((step) => stepMatches(step, filter)), [trajectory.steps, filter]);
  const visible = showAll ? filtered : filtered.slice(0, 50);
  const coverageEntries = Object.entries(trajectory.coverage);
  const metrics = trajectory.metrics ?? {};
  const totalWork = trajectory.totalWork ?? {};
  const sessionId = typeof trajectory.externalExecution?.sessionId === "string" ? trajectory.externalExecution.sessionId : null;
  const runIds = Array.isArray(trajectory.externalExecution?.runIds) ? trajectory.externalExecution.runIds.map(String) : [];
  const modelCalls = metrics.modelCalls ?? totalWork.modelCalls;
  const toolsUnavailable =
    trajectory.toolCallsAvailable === false ||
    (trajectory.coverage.tools !== undefined && trajectory.coverage.tools !== "reported" && trajectory.coverage.tools !== "measured");
  const toolCalls = toolsUnavailable ? undefined : trajectory.toolCallsCount ?? metrics.toolCalls ?? totalWork.toolCalls;
  const totalTokens = metrics.totalTokens ?? totalWork.totalTokens;
  const costUsd = metrics.costUsd ?? totalWork.costUsd;

  return (
    <div className="trajectory-view" data-testid="trajectory-view">
      {!trajectory.available && trajectory.reason ? <Notice tone="warning">{trajectory.reason}</Notice> : null}
      <div className="trajectory-header">
        <div className="trajectory-badges">
          <span className="chip">source {trajectory.sourceFormat}</span>
          <span className="chip">kind {trajectory.sourceKind}</span>
          {trajectory.captureMode ? <span className="chip">capture {trajectory.captureMode}</span> : null}
          {trajectory.producer ? <span className="chip">producer {trajectory.producer}</span> : null}
          {trajectory.capturedAt ? <span className="muted small">{trajectory.capturedAt}</span> : null}
          {onDownloadAtifV2 && trajectory.documents.some((document) => document.format === "trajectories") ? (
            <Button type="button" variant="ghost" size="sm" onClick={onDownloadAtifV2}>
              Download sanitized ATIF v2
            </Button>
          ) : null}
        </div>
        {sessionId || runIds.length > 0 ? (
          <div className="muted small mono">
            {sessionId ? `session ${sessionId}` : ""}
            {runIds.length > 0 ? `${sessionId ? " · " : ""}runs ${runIds.join(", ")}` : ""}
          </div>
        ) : null}
        {coverageEntries.length > 0 ? (
          <div className="coverage-row" aria-label="Trace coverage">
            <span className="muted small">Coverage:</span>
            {coverageEntries.map(([key, value]) => (
              <span key={key} className={`chip coverage-chip ${coverageTone(value)}`}>
                {key.replaceAll("_", " ")}: {value}
              </span>
            ))}
          </div>
        ) : null}
        <div className="trajectory-summary-grid">
          <div><span className="muted small">Model attempts</span><strong>{numberLabel(modelCalls)}</strong></div>
          <div><span className="muted small">Tool actions</span><strong>{toolsUnavailable ? "unavailable" : numberLabel(toolCalls)}</strong></div>
          <div><span className="muted small">Tokens</span><strong>{numberLabel(totalTokens)}</strong></div>
          <div><span className="muted small">Cost</span><strong>{typeof costUsd === "number" ? `$${costUsd.toFixed(4)}` : "unknown"}</strong></div>
          <div><span className="muted small">Duration</span><strong>{metrics.latencyMs !== undefined ? `${numberLabel(metrics.latencyMs)} ms` : totalWork.durationMs !== undefined ? `${numberLabel(totalWork.durationMs)} ms` : "unknown"}</strong></div>
        </div>
        {trajectory.documents.length > 0 ? (
          <div className="muted small">
            Artifacts: {trajectory.documents.map((document) => `${document.format ?? "?"} · ${document.schemaVersion ?? "?"} · ${document.recordCount ?? "?"} records`).join(" · ")}
          </div>
        ) : null}
        {trajectory.warnings.length > 0 ? (
          <Notice tone="warning">
            <strong>Capture warnings:</strong> {trajectory.warnings.slice(0, 4).join(" ")}
            {trajectory.warnings.length > 4 ? ` (+${trajectory.warnings.length - 4} more)` : ""}
          </Notice>
        ) : null}
        {trajectory.losses.length > 0 ? (
          <Disclosure
            className="run-log"
            summaryClassName="muted small"
            summary={<>Conversion losses ({trajectory.losses.length})</>}
          >
            <ul className="muted small">
              {trajectory.losses.map((loss, index) => <li key={index}>{loss}</li>)}
            </ul>
          </Disclosure>
        ) : null}
      </div>

      <div className="case-filter-row trajectory-filters" role="group" aria-label="Filter trajectory steps">
        {[
          ["all", `All (${trajectory.steps.length})`],
          ["messages", "Messages"],
          ["model", "Model calls"],
          ["tools", "Tools"],
          ["errors", "Errors"],
        ].map(([value, label]) => (
          <Button
            key={value}
            type="button"
            variant={filter === value ? "default" : "outline"}
            size="sm"
            className={`case-filter-btn ${filter === value ? "active" : ""}`}
            aria-pressed={filter === value}
            onClick={() => setFilter(value!)}
          >
            {label}
          </Button>
        ))}
      </div>

      {trajectory.steps.length === 0 ? (
        <p className="muted small">
          {trajectory.emptyIsMeaningful
            ? "The trajectory artifact contains zero steps. This is reported as an empty trajectory, not proof that no tools were available."
            : "No trajectory steps are available for this trial."}
        </p>
      ) : filtered.length === 0 ? (
        <p className="muted small">No steps match this filter. Switch back to All to inspect the complete evidence.</p>
      ) : (
        <>
          <div className="trajectory-steps">
            {visible.map((step) => <TrajectoryStepCard key={step.stepId} step={step} />)}
          </div>
          {!showAll && filtered.length > 50 ? (
            <Button type="button" variant="outline" size="sm" onClick={() => setShowAll(true)}>
              Show all {filtered.length} steps (showing first 50)
            </Button>
          ) : null}
        </>
      )}
      {trajectory.finalOutput ? (
        <div className="stack">
          <strong className="small">Final output</strong>
          <CodeBlock code={trajectory.finalOutput} copyable={false} />
        </div>
      ) : null}
    </div>
  );
}
