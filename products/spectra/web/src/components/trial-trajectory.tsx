import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@kasitek-labs/ui/select";
import { Button } from "@kasitek-labs/ui/button";
import { ExecutionTrace } from "@kasitek-labs/ui/chat";
import { CodeBlock } from "@kasitek-labs/ui/code";
import { Disclosure } from "@kasitek-labs/ui/disclosure";
import { formatJson, trajectoryToExecutionSteps } from "../lib/trajectory";
import { formatElapsed, formatTrialCost } from "../lib/run-metrics";
import { useMemo, useState } from "react";
import type { InspectionTrajectory, InspectionTrajectoryAction, InspectionTrajectoryStep } from "../lib/trajectory";
import { Notice } from "./ui";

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
  return typeof value === "number" && Number.isFinite(value) ? value.toLocaleString() : "—";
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

function renderActionDetails(action: InspectionTrajectoryAction) {
  const hasExtensions = Boolean(action.extensions && Object.keys(action.extensions).length > 0);

  return (
    <div className="stack">
      <span className="muted small mono">{action.actionId}</span>
      {action.output === undefined ? (
        <p className="muted small">No observation captured for this action.</p>
      ) : null}
      {hasExtensions ? (
        <Disclosure className="run-log" summaryClassName="muted small" summary="Source metadata">
          <CodeBlock code={formatJson(action.extensions)} copyable={false} />
        </Disclosure>
      ) : null}
    </div>
  );
}

function renderStepDetails(step: InspectionTrajectoryStep) {
  const longText = (step.text?.length ?? 0) > 600 || (step.reasoning?.length ?? 0) > 600;
  const hasExtensions = Boolean(step.extensions && Object.keys(step.extensions).length > 0);
  if (!step.text && !step.reasoning && step.eventIds.length === 0 && !hasExtensions) {
    return undefined;
  }
  return (
    <div className="stack">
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
      {step.eventIds.length > 0 ? (
        <div className="muted small mono">events: {step.eventIds.join(", ")}</div>
      ) : null}
      {hasExtensions ? (
        <Disclosure className="run-log" summaryClassName="muted small" summary="Step metadata / extensions">
          <CodeBlock code={formatJson(step.extensions)} copyable={false} />
        </Disclosure>
      ) : null}
    </div>
  );
}

export function TrajectoryInspect({
  trajectory,
  onDownloadAtifV2,
  showMetrics = true,
}: {
  trajectory: InspectionTrajectory;
  showMetrics?: boolean;
  onDownloadAtifV2?: () => void;
}) {
  const [filter, setFilter] = useState("all");
  const [showAll, setShowAll] = useState(false);
  const filtered = useMemo(() => trajectory.steps.filter((step) => stepMatches(step, filter)), [trajectory.steps, filter]);
  const visible = useMemo(() => (showAll ? filtered : filtered.slice(0, 50)), [filtered, showAll]);
  const executionSteps = useMemo(
    () => trajectoryToExecutionSteps(visible, { renderStepDetails, renderActionDetails }),
    [visible],
  );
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
  const durationMs =
    typeof metrics.latencyMs === "number"
      ? metrics.latencyMs
      : typeof totalWork.durationMs === "number"
        ? totalWork.durationMs
        : null;
  const lastStepText = trajectory.steps.length > 0 ? trajectory.steps[trajectory.steps.length - 1]?.text?.trim() : undefined;
  const showFinalOutput =
    Boolean(trajectory.finalOutput) && (!lastStepText || lastStepText !== trajectory.finalOutput?.trim());
  const hasProvenance =
    Boolean(trajectory.producer) ||
    Boolean(trajectory.captureMode) ||
    Boolean(trajectory.capturedAt) ||
    Boolean(sessionId) ||
    runIds.length > 0 ||
    coverageEntries.length > 0 ||
    trajectory.documents.length > 0 ||
    trajectory.losses.length > 0 ||
    Boolean(onDownloadAtifV2 && trajectory.documents.some((document) => document.format === "trajectories"));

  return (
    <div className="trajectory-view" data-testid="trajectory-view">
      {!trajectory.available && trajectory.reason ? <Notice tone="warning">{trajectory.reason}</Notice> : null}
      {trajectory.warnings.length > 0 ? (
        <Notice tone="warning">
          <strong>Capture warnings:</strong> {trajectory.warnings.slice(0, 4).join(" ")}
          {trajectory.warnings.length > 4 ? ` (+${trajectory.warnings.length - 4} more)` : ""}
        </Notice>
      ) : null}
      {showMetrics && <div className="trajectory-metrics" aria-label="Trajectory metrics">
        <span><span className="muted">Model attempts</span> <strong>{numberLabel(modelCalls)}</strong></span>
        <span><span className="muted">Tool actions</span> <strong>{toolsUnavailable ? "—" : numberLabel(toolCalls)}</strong></span>
        <span><span className="muted">Tokens</span> <strong>{numberLabel(totalTokens)}</strong></span>
        <span><span className="muted">Cost</span> <strong>{formatTrialCost(typeof costUsd === "number" ? costUsd : null)}</strong></span>
        <span><span className="muted">Duration</span> <strong>{formatElapsed(durationMs)}</strong></span>
      </div>}

      <div className="trace-toolbar">
        <strong>{filtered.length} {filtered.length === 1 ? "step" : "steps"}</strong>
        <Select value={filter} onValueChange={setFilter}>
          <SelectTrigger aria-label="Filter trajectory steps"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All steps</SelectItem>
            <SelectItem value="messages">Messages</SelectItem>
            <SelectItem value="model">Model calls</SelectItem>
            <SelectItem value="tools">Tools</SelectItem>
            <SelectItem value="errors">Errors</SelectItem>
          </SelectContent>
        </Select>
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
          <ExecutionTrace
            label="Trajectory steps"
            steps={executionSteps}
            inputLabel="Arguments"
            outputLabel="Observation / output"
          />
          {!showAll && filtered.length > 50 ? (
            <Button type="button" variant="outline" size="sm" onClick={() => setShowAll(true)}>
              Show all {filtered.length} steps (showing first 50)
            </Button>
          ) : null}
        </>
      )}
      {showFinalOutput && trajectory.finalOutput ? (
        <div className="stack">
          <strong className="small">Final output</strong>
          <CodeBlock code={trajectory.finalOutput} copyable={false} />
        </div>
      ) : null}
      {hasProvenance ? (
        <Disclosure className="run-log trajectory-provenance" summaryClassName="muted small" summary="Trace details">
          <div className="stack">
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
            {trajectory.documents.length > 0 ? (
              <div className="muted small">
                Artifacts: {trajectory.documents.map((document) => `${document.format ?? "?"} · ${document.schemaVersion ?? "?"} · ${document.recordCount ?? "?"} records`).join(" · ")}
              </div>
            ) : null}
            {trajectory.losses.length > 0 ? (
              <div>
                <div className="muted small">Conversion losses ({trajectory.losses.length})</div>
                <ul className="muted small">
                  {trajectory.losses.map((loss, index) => <li key={index}>{loss}</li>)}
                </ul>
              </div>
            ) : null}
          </div>
        </Disclosure>
      ) : null}
    </div>
  );
}
