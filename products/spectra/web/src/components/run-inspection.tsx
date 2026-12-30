import { useState, type ReactNode } from "react";
import { ChatMessageContent, Conversation } from "@kasitek-labs/ui/chat";
import { CodeBlock } from "@kasitek-labs/ui/code";
import { Disclosure } from "@kasitek-labs/ui/disclosure";
import type { Grade, RunComparison, Trial } from "../lib/types";
import { toolCallAvailability, trajectoryFromExecution, type InspectionTrajectory } from "../lib/trajectory";
import { normalizeVerifications } from "../lib/verification";
import type { VerifierAssertionResult } from "../lib/types";
import { TrajectoryInspect } from "./trial-trajectory";
import { TrialVerificationList } from "./trial-verification";
import { Notice, StatusPill } from "./ui";

function rec(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function arr(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function str(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function errorMessage(value: unknown): string {
  if (!value) return "";
  if (typeof value === "string") return value;
  const source = rec(value);
  return str(source.message ?? source.code ?? JSON.stringify(value), String(value));
}

function formatTraceValue(value: unknown): string {
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

export interface InspectionTrial {
  id: string;
  caseId: string;
  title: string;
  input?: string | null;
  expected?: string | null;
  actual?: string | null;
  status: string;
  passed?: boolean | null;
  grades: Array<{
    passed: boolean;
    message: string;
    status?: string;
    graderType?: string;
    label?: string;
    weight?: number;
    hardGate?: boolean;
    evidence?: Record<string, unknown>;
    blocker?: { code: string; message: string };
  }>;
  error?: string | null;
  errorKind?: string | null;
  setupError?: string | null;
  attempt?: string | number | null;
  latencyMs?: number | null;
  costUsd?: number | null;
  grader?: string | null;
  messages: Array<{ role: string; content: string; name?: string }>;
  toolCalls: Array<Record<string, unknown>>;
  toolCallsAvailable: boolean;
  toolCallsCount: number | null;
  trajectory: InspectionTrajectory;
  verifications: VerifierAssertionResult[];
  runtimeInfo?: Record<string, unknown>;
  raw: Record<string, unknown>;
}

export function inspectionTrialFromManaged(trial: Trial, graderLabel?: string, runtimeInfo?: Record<string, unknown>): InspectionTrial {
  const canonical = rec(trial.canonical);
  const canonicalTrial = rec(canonical.trial);
  const execution = canonicalTrial.execution ? rec(canonicalTrial.execution) : null;
  const transcript = execution ? arr(execution.transcript).map(rec) : [];
  const toolCalls = execution ? arr(execution.toolCalls).map(rec) : [];
  const explicitEvidence = rec(trial.toolEvidence);
  const explicitAvailable =
    typeof trial.toolCallsAvailable === "boolean"
      ? trial.toolCallsAvailable
      : typeof explicitEvidence.available === "boolean"
        ? explicitEvidence.available
        : undefined;
  const explicitCount =
    typeof trial.toolCallsCount === "number" || trial.toolCallsCount === null
      ? trial.toolCallsCount
      : typeof explicitEvidence.count === "number" || explicitEvidence.count === null
        ? explicitEvidence.count
        : undefined;
  const availability =
    explicitAvailable !== undefined
      ? { available: explicitAvailable, count: explicitCount ?? null }
      : toolCallAvailability(execution ?? {});
  const trajectory = trajectoryFromExecution(execution ?? {}, execution ? str(execution.finalOutput) || trial.actual : trial.actual);
  const messages = transcript.map((message, position) => ({
    role: str(message.role ?? message.type, `Message ${position + 1}`),
    content: formatTraceValue(message.content ?? message.text ?? message),
    ...(message.name ? { name: str(message.name) } : {}),
  }));
  const executionMetrics = execution ? rec(execution.metrics) : {};
  const runtimeEvidence = rec(execution?.runtimeEvidence);
  const mergedRuntime: Record<string, unknown> = {
    ...(runtimeInfo ?? {}),
    ...(Object.keys(runtimeEvidence).length > 0 ? { runtimeEvidence } : {}),
    ...(Array.isArray(runtimeEvidence.filesystemDiff)
      ? {
          workspaceDiff: (runtimeEvidence.filesystemDiff as Array<Record<string, unknown>>).map(
            (entry) => `${String(entry.change ?? "changed")}:${String(entry.path ?? "")}`,
          ),
        }
      : {}),
    ...(Array.isArray(runtimeEvidence.testResults) && !Array.isArray(runtimeInfo?.verifierResults)
      ? { verifierResults: runtimeEvidence.testResults }
      : {}),
  };
  const latency = executionMetrics.latencyMs ?? trial.latencyMs;
  const cost = executionMetrics.costUsd ?? trial.costUsd;
  return {
    id: trial.id,
    caseId: trial.caseId,
    title: trial.caseTitle,
    input: trial.input,
    expected: trial.expected,
    actual: execution && typeof execution.finalOutput === "string" && execution.finalOutput.length > 0 ? execution.finalOutput : trial.actual,
    status: trial.status,
    passed: trial.passed,
    grades: trial.grades.map((grade: Grade) => ({
      passed: grade.passed,
      message: grade.message,
      ...(grade.graderType ? { graderType: grade.graderType } : {}),
      ...(grade.label ? { label: grade.label } : {}),
      ...(typeof grade.weight === "number" ? { weight: grade.weight } : {}),
      ...(grade.hardGate !== undefined ? { hardGate: grade.hardGate } : {}),
      ...(grade.evidence ? { evidence: grade.evidence } : {}),
      ...(grade.blocker ? { blocker: grade.blocker } : {}),
    })),
    error: trial.error,
    errorKind: trial.errorKind ?? (trial.setupError ? "setup" : null),
    setupError: trial.setupError ?? null,
    attempt: trial.attempt,
    latencyMs: typeof latency === "number" ? latency : null,
    costUsd: typeof cost === "number" ? cost : null,
    ...(graderLabel ? { grader: graderLabel } : {}),
    messages,
    toolCalls,
    toolCallsAvailable: availability.available,
    toolCallsCount: availability.count,
    trajectory,
    verifications: normalizeVerifications(canonicalTrial.verifications ?? execution?.verifications),
    ...(Object.keys(mergedRuntime).length > 0 ? { runtimeInfo: mergedRuntime } : {}),
    raw: { ...(trial as unknown as Record<string, unknown>), canonicalExecution: execution },
  };
}

export function inspectionTrialFromRaw(raw: Record<string, unknown>, index: number): InspectionTrial {
  const execution = rec(raw.execution);
  const metrics = { ...rec(raw.metrics), ...rec(execution.metrics) };
  const grades = arr(raw.grades).map((item) => {
    const grade = rec(item);
    const blocker = rec(grade.blocker);
    return {
      passed: grade.passed === true,
      message: str(grade.message ?? grade.reason ?? grade.label ?? grade.type, "grade"),
      ...(grade.status ? { status: str(grade.status) } : {}),
      ...(grade.graderType || grade.type ? { graderType: str(grade.graderType ?? grade.type) } : {}),
      ...(grade.label ? { label: str(grade.label) } : {}),
      ...(typeof grade.weight === "number" ? { weight: grade.weight } : {}),
      ...(typeof grade.hardGate === "boolean" ? { hardGate: grade.hardGate } : {}),
      ...(grade.evidence && typeof grade.evidence === "object" && !Array.isArray(grade.evidence)
        ? { evidence: grade.evidence as Record<string, unknown> }
        : {}),
      ...(blocker.message || blocker.code
        ? { blocker: { code: str(blocker.code, "grader_blocked"), message: str(blocker.message ?? blocker.code) } }
        : {}),
    };
  });
  const messagesRaw = Array.isArray(execution.transcript)
    ? execution.transcript
    : Array.isArray(raw.transcript)
      ? raw.transcript
      : Array.isArray(raw.turns)
        ? raw.turns
        : Array.isArray(raw.messages)
          ? raw.messages
          : [];
  const messages = messagesRaw.map((item, position) => {
    const message = rec(item);
    if (typeof item === "string") return { role: "message", content: item };
    return {
      role: str(message.role ?? message.type, `Message ${position + 1}`),
      content: formatTraceValue(message.content ?? message.text ?? message),
      ...(message.name ? { name: str(message.name) } : {}),
    };
  });
  const toolCalls = arr(execution.toolCalls ?? raw.toolCalls).map(rec);
  const rawEvidence = rec(raw.toolEvidence);
  const explicitAvailable =
    typeof raw.toolCallsAvailable === "boolean"
      ? raw.toolCallsAvailable
      : typeof rawEvidence.available === "boolean"
        ? rawEvidence.available
        : Array.isArray(execution.toolCalls) || Array.isArray(raw.toolCalls)
          ? toolCallAvailability(Object.keys(execution).length > 0 ? execution : { toolCalls }).available
          : false;
  const explicitCount =
    typeof raw.toolCallsCount === "number" || raw.toolCallsCount === null
      ? raw.toolCallsCount
      : typeof rawEvidence.count === "number" || rawEvidence.count === null
        ? rawEvidence.count
        : explicitAvailable
          ? toolCalls.length
          : null;
  let actual: string | null = null;
  for (const candidate of [execution.finalOutput, raw.actual, raw.finalOutput, raw.output, raw.reply]) {
    if (typeof candidate === "string" && candidate.length > 0) {
      actual = candidate;
      break;
    }
  }
  const latency = metrics.latencyMs ?? metrics.latency ?? raw.latencyMs ?? raw.durationMs;
  const cost = metrics.costUsd ?? raw.costUsd;
  const turned = messages.length > 0 ? messages.length : metrics.turns ?? (Array.isArray(raw.turns) ? raw.turns.length : undefined);
  return {
    id: str(raw.trialId ?? raw.id, `trial-${index + 1}`),
    caseId: str(raw.taskId ?? raw.caseId, str(raw.id)),
    title: str(raw.taskTitle ?? raw.title ?? raw.taskId ?? raw.caseId, `Trial ${index + 1}`),
    input: typeof raw.input === "string" ? raw.input : null,
    expected: typeof raw.expected === "string" ? raw.expected : null,
    actual,
    status: str(raw.status, raw.passed === true ? "passed" : "failed"),
    passed: raw.passed === true,
    grades,
    error: raw.error || execution.error ? errorMessage(raw.error || execution.error) : null,
    errorKind: raw.errorKind !== undefined ? str(raw.errorKind) : raw.setupError ? "setup" : null,
    setupError: typeof raw.setupError === "string" ? raw.setupError : null,
    attempt: (() => {
      const candidate = raw.attempts ?? raw.attempt ?? raw.trial ?? 1;
      return typeof candidate === "number" || typeof candidate === "string" ? candidate : 1;
    })(),
    latencyMs: typeof latency === "number" ? latency : latency !== undefined ? Number(latency) || null : null,
    costUsd: typeof cost === "number" ? cost : cost !== undefined ? Number(cost) || null : null,
    messages,
    toolCalls,
    toolCallsAvailable: explicitAvailable,
    toolCallsCount: explicitCount,
    trajectory: trajectoryFromExecution(execution, actual),
    verifications: normalizeVerifications(raw.verifications ?? execution.verifications ?? trajectoryFromExecution(execution, actual).verifications),
    raw: { ...raw, ...(turned !== undefined ? { turns: raw.turns ?? turned } : {}) },
  };
}

export function TrialInspectCard({
  trial,
  classification,
  onDownloadTrajectory,
  trajectoryDefaultOpen,
}: {
  trial: InspectionTrial;
  classification?: string;
  onDownloadTrajectory?: () => void;
  trajectoryDefaultOpen?: boolean;
}) {
  const [trajectoryOpen, setTrajectoryOpen] = useState(trajectoryDefaultOpen === true);
  const failed = trial.status === "failed" || trial.status === "error" || trial.passed === false;
  const passed = trial.status === "passed" || trial.passed === true;
  return (
    <article className={`trial-card ${failed ? "trial-failed" : passed ? "trial-passed" : ""}`} data-trial-id={trial.id}>
      <header className="trial-head">
        <div>
          <strong>{trial.title}</strong> <code className="muted">{trial.caseId}</code>
        </div>
        <div className="trial-pills">
          {classification === "regressed" ? <span className="classification cmp-regressed">regressed</span> : null}
          {classification === "improved" ? <span className="classification cmp-improved">improved</span> : null}
          <StatusPill status={trial.status} />
        </div>
      </header>
      <dl className="trial-fields">
        {trial.input ? (
          <div>
            <dt>Input</dt>
            <dd>{trial.input}</dd>
          </div>
        ) : null}
        {trial.expected ? (
          <div>
            <dt>Expected</dt>
            <dd>{trial.expected}</dd>
          </div>
        ) : null}
        <div>
          <dt>Actual</dt>
          <dd>{trial.actual !== null && trial.actual !== undefined ? trial.actual : trial.status === "error" ? "(execution error)" : "(no reply yet)"}</dd>
        </div>
      </dl>
      <section className="trial-verification" aria-label="Verification and grading">
        <div className="section-kicker muted small">Verification · independent of agent activity</div>
        {trial.grades.length > 0 ? (
          <ul className="grade-list">
            {trial.grades.map((grade, index) => (
              <li key={index} className={grade.passed ? "grade pass" : "grade fail"}>
                <div className="chip-row" style={{ margin: "0 0 4px" }}>
                  <span>{grade.passed ? "Pass" : "Fail"}</span>
                  {grade.label ? <strong>{grade.label}</strong> : null}
                  {grade.graderType ? <span className="chip">{grade.graderType.replaceAll("_", " ")}</span> : null}
                  {grade.hardGate ? <span className="chip">hard gate</span> : null}
                  {typeof grade.weight === "number" && grade.weight !== 1 ? <span className="chip">weight {grade.weight}</span> : null}
                  {grade.status && !grade.passed ? <span className="chip">{grade.status}</span> : null}
                </div>
                <div>{grade.message}</div>
                {grade.blocker ? (
                  <Notice tone="warning">
                    Blocked ({grade.blocker.code}): {grade.blocker.message}
                  </Notice>
                ) : null}
                {grade.evidence && Object.keys(grade.evidence).length > 0 ? (
                  <Disclosure className="run-log" summaryClassName="muted small" summary="Grader evidence">
                    <CodeBlock code={formatTraceValue(grade.evidence)} language="json" copyable={false} />
                  </Disclosure>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted small">No grader result recorded yet.</p>
        )}
        <TrialVerificationList verifications={trial.verifications} />
      </section>
      {trial.setupError ? (
        <Notice tone="error">
          <strong>Setup error:</strong> {trial.setupError}
        </Notice>
      ) : null}
      {trial.error ? (
        <Notice tone="error">
          {trial.errorKind ? <strong>{trial.errorKind === "setup" ? "Setup error" : trial.errorKind.replaceAll("_", " ")}: </strong> : null}
          {trial.error}
        </Notice>
      ) : null}
      {trial.runtimeInfo ? (() => {
        const info = rec(trial.runtimeInfo);
        const evidence = rec(info.runtimeEvidence);
        const diff = Array.isArray(info.workspaceDiff)
          ? info.workspaceDiff.map(String)
          : Array.isArray(evidence.filesystemDiff)
            ? (evidence.filesystemDiff as Array<Record<string, unknown>>).map((entry) => `${String(entry.change ?? "changed")}:${String(entry.path ?? "")}`)
            : [];
        const verifier = Array.isArray(info.verifierResults)
          ? info.verifierResults
          : Array.isArray(evidence.testResults)
            ? (evidence.testResults as unknown[])
            : [];
        const exitStatus = info.exitStatus ?? evidence.exitStatus;
        return (
          <section className="trial-verification" aria-label="Runtime workspace and verifier evidence">
            <div className="section-kicker muted small">Runtime evidence · isolated workspace</div>
            <div className="chip-row" style={{ margin: "4px 0" }}>
              {info.kind ? <span className="chip">{String(info.kind)}</span> : null}
              {info.command ? <span className="chip mono">{String(info.command)}</span> : null}
              {info.version ? <span className="chip">version {String(info.version)}</span> : null}
              {exitStatus !== undefined ? <span className="chip">exit {String(exitStatus)}</span> : null}
              {info.verifierExitCode !== undefined ? <span className="chip">verifier exit {String(info.verifierExitCode)}</span> : null}
              {info.cleanupStatus ? <span className="chip">cleanup {String(info.cleanupStatus)}</span> : null}
            </div>
            {diff.length > 0 ? (
              <div className="small">
                <strong>Workspace diff:</strong> <span className="mono">{diff.join(", ")}</span>
              </div>
            ) : (
              <p className="muted small">No workspace changes recorded.</p>
            )}
            {verifier.length > 0 ? (
              <ul className="simple-list">
                {verifier.map((entry, index) => {
                  const test = rec(entry);
                  return (
                    <li key={index} className="small">
                      <StatusPill status={String(test.status ?? "unknown")} /> {String(test.name ?? "verifier")}
                      {test.detail ? <span className="muted"> · {String(test.detail)}</span> : null}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="muted small">No independent verifier/test output reported.</p>
            )}
          </section>
        );
      })() : null}
      <footer className="trial-meta muted small">
        {trial.grader ? <span>Grader: {trial.grader}</span> : null}
        {trial.attempt !== null && trial.attempt !== undefined ? <span>Attempt {String(trial.attempt)}</span> : null}
        {trial.messages.length > 0 ? <span>Turns {trial.messages.length}</span> : null}
        {trial.latencyMs !== null && trial.latencyMs !== undefined ? <span>Latency {trial.latencyMs} ms</span> : null}
        {trial.costUsd !== null && trial.costUsd !== undefined ? <span>Cost ${Number(trial.costUsd).toFixed(4)}</span> : null}
        {trial.toolCallsAvailable ? (
          <span>Tool calls {trial.toolCallsCount ?? trial.toolCalls.length}</span>
        ) : (
          <span title="The runtime did not expose tool-call evidence for this trial.">Tool calls unavailable</span>
        )}
      </footer>
      <Disclosure
        className="run-log trajectory-details"
        data-testid="trial-trajectory-details"
        summaryClassName="muted small"
        open={trajectoryOpen}
        onToggle={(event) => setTrajectoryOpen(event.currentTarget.open)}
        summary={
          <>
            Trajectory · {trial.trajectory.steps.length} step{trial.trajectory.steps.length === 1 ? "" : "s"} ·{" "}
            {trial.trajectory.metrics?.modelCalls !== undefined ? String(trial.trajectory.metrics.modelCalls) : "unknown"} model ·{" "}
            {trial.toolCallsAvailable && trial.trajectory.metrics?.toolCalls !== undefined
              ? String(trial.trajectory.metrics.toolCalls)
              : trial.toolCallsAvailable && trial.toolCallsCount !== null
                ? String(trial.toolCallsCount)
                : "unavailable"} tools ·{" "}
            {trial.trajectory.sourceFormat}
            {!trial.trajectory.available ? " (partial)" : ""}
          </>
        }
      >
        <TrajectoryInspect trajectory={trial.trajectory} onDownloadAtifV2={onDownloadTrajectory} />
      </Disclosure>
      {trial.messages.length > 0 ? (
        <Disclosure
          className="run-log"
          summaryClassName="muted small"
          summary={<>Transcript / turns ({trial.messages.length})</>}
        >
          <Conversation
            variant="plain"
            header={false}
            branches={[
              {
                id: "transcript",
                label: "Transcript",
                messages: trial.messages.map((message, index) => ({
                  id: `${trial.id}-turn-${index}`,
                  role: message.role === "user" ? "user" : "assistant",
                  author: message.name ? `${message.role} · ${message.name}` : message.role,
                  content: <ChatMessageContent content={message.content} format="plain" />,
                })),
              },
            ]}
            activeBranch="transcript"
            messagesLabel="Transcript turns"
          />
        </Disclosure>
      ) : null}
      {!trial.toolCallsAvailable ? (
        <p className="muted small" data-testid="trial-tool-evidence-unavailable">
          Tool-call evidence unavailable for this trial.
        </p>
      ) : trial.toolCalls.length > 0 ? (
        <Disclosure
          className="run-log"
          summaryClassName="muted small"
          summary={<>Tool calls ({trial.toolCalls.length})</>}
        >
          <CodeBlock code={formatTraceValue(trial.toolCalls)} copyable={false} />
        </Disclosure>
      ) : null}
      <Disclosure className="run-log" summaryClassName="muted small" summary="Trial record">
        <CodeBlock code={JSON.stringify(trial.raw, null, 2)} language="json" copyable={false} />
      </Disclosure>
    </article>
  );
}

export function RunCoveragePanel({
  coverage,
  skippedTasks,
  admission,
  executionRecheck,
}: {
  coverage?: unknown;
  skippedTasks?: unknown;
  admission?: unknown;
  executionRecheck?: unknown;
}) {
  const cov = rec(coverage);
  const hasCoverage = Object.keys(cov).length > 0;
  const selected = typeof cov.selected === "number" ? cov.selected : null;
  const executed = typeof cov.executed === "number" ? cov.executed : null;
  const skipped = typeof cov.skipped === "number" ? cov.skipped : 0;
  const complete = cov.complete === true;
  const tasks = arr(skippedTasks).map(rec).filter((entry) => entry.taskId || entry.title);
  const admissionRec = rec(admission);
  const recheck = rec(executionRecheck);
  const admissionBlockers = arr(admissionRec.blockers).map(rec);
  const recheckReasons = [...arr(recheck.blockers), ...arr(recheck.reasons)].map((reason) => {
    if (typeof reason === "string") return reason;
    const entry = rec(reason);
    return [entry.code, entry.message ?? entry.reason].filter(Boolean).join(": ") || JSON.stringify(reason);
  });
  if (!hasCoverage && tasks.length === 0 && Object.keys(admissionRec).length === 0 && Object.keys(recheck).length === 0) return null;
  const incomplete = hasCoverage && (!complete || skipped > 0);
  return (
    <section className="panel stack-sm" aria-label="Run coverage and admission">
      <div className="panel-head">
        <h2>Coverage &amp; admission</h2>
        {hasCoverage ? <StatusPill status={incomplete ? "partial" : "complete"} /> : null}
      </div>
      {hasCoverage ? (
        <div className="chip-row" style={{ margin: 0 }}>
          {selected !== null ? <span className="chip">{selected} selected</span> : null}
          {executed !== null ? <span className="chip">{executed} executed</span> : null}
          <span className={`chip ${skipped > 0 ? "chip-regressed" : ""}`}>{skipped} skipped</span>
          <span className="chip">{complete ? "complete" : "incomplete"}</span>
        </div>
      ) : null}
      {incomplete ? (
        <Notice tone="warning">
          <strong>Incomplete coverage.</strong> {executed ?? "Some"} of {selected ?? "the selected"} task(s) executed; {skipped} skipped. The
          pass rate covers executed tasks only.
        </Notice>
      ) : null}
      {tasks.length > 0 ? (
        <div>
          <h3>Skipped tasks</h3>
          <ul className="simple-list">
            {tasks.map((task, index) => {
              const reasons = arr(task.reasons).map((reason) => {
                if (typeof reason === "string") return reason;
                const entry = rec(reason);
                return [entry.code, entry.message].filter(Boolean).join(": ");
              }).filter(Boolean);
              return (
                <li key={`${String(task.taskId ?? index)}-${index}`} className="small">
                  <StatusPill status={String(task.status ?? "skipped")} /> <strong>{str(task.title ?? task.taskId, "Task")}</strong>{" "}
                  <code className="muted">{str(task.taskId)}</code>
                  {reasons.length > 0 ? <span className="muted"> · {reasons.join("; ")}</span> : null}
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
      {Object.keys(admissionRec).length > 0 ? (
        <Disclosure className="run-log" summaryClassName="muted small" summary={`Submission admission · ${str(admissionRec.status, "recorded")}`}>
          <div className="stack-sm">
            {admissionBlockers.length > 0 ? (
              <ul className="simple-list">
                {admissionBlockers.map((blocker, index) => (
                  <li key={index} className="small">
                    <strong>{str(blocker.code, "blocked")}</strong>: {str(blocker.message)}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted small">Admission recorded no blockers.</p>
            )}
            <Disclosure className="run-log" summaryClassName="muted small" summary="Admission record">
              <CodeBlock code={formatTraceValue(admission)} language="json" copyable={false} />
            </Disclosure>
          </div>
        </Disclosure>
      ) : null}
      {Object.keys(recheck).length > 0 ? (
        <Disclosure className="run-log" summaryClassName="muted small" summary="Execution recheck">
          <div className="stack-sm">
            {recheckReasons.length > 0 ? (
              <ul className="simple-list">
                {recheckReasons.map((reason, index) => (
                  <li key={index} className="small">
                    {reason}
                  </li>
                ))}
              </ul>
            ) : null}
            <Disclosure className="run-log" summaryClassName="muted small" summary="Execution recheck record">
              <CodeBlock code={formatTraceValue(executionRecheck)} language="json" copyable={false} />
            </Disclosure>
          </div>
        </Disclosure>
      ) : null}
    </section>
  );
}

export interface InspectionComparisonCase {
  caseId: string;
  title: string;
  expected?: string;
  classification: string;
  explanation?: string;
  baselineActual?: string | null;
  candidateActual?: string | null;
  baselineStatus?: string;
  candidateStatus?: string;
  baselinePassed?: number;
  baselineAttempts?: number;
  candidatePassed?: number;
  candidateAttempts?: number;
  deltaPp?: number;
}

export interface InspectionComparison {
  compatible: boolean;
  reasons: string[];
  counts: Array<{ label: string; count: number; tone?: string }>;
  cases: InspectionComparisonCase[];
}

function comparisonTone(classification: string): string {
  if (classification === "regressed") return "cmp-regressed";
  if (classification === "improved") return "cmp-improved";
  if (classification === "unchanged_pass") return "cmp-pass";
  if (classification === "unchanged_fail") return "cmp-fail";
  return "cmp-neutral";
}

function comparisonToneClass(classification: string): string {
  if (classification.includes("regress") || classification === "regressed") return "chip-regressed";
  if (classification === "improved") return "chip-improved";
  return "";
}

export function inspectionComparisonFromManaged(comparison: RunComparison): InspectionComparison {
  return {
    compatible: comparison.compatible,
    reasons: comparison.reasons,
    counts: [
      { label: "total", count: comparison.summary.total },
      { label: "regressed", count: comparison.summary.regressed, tone: "regressed" },
      { label: "improved", count: comparison.summary.improved, tone: "improved" },
      { label: "unchanged pass", count: comparison.summary.unchangedPass },
      { label: "unchanged fail", count: comparison.summary.unchangedFail },
      ...(comparison.summary.added > 0 ? [{ label: "added", count: comparison.summary.added }] : []),
      ...(comparison.summary.removed > 0 ? [{ label: "removed", count: comparison.summary.removed }] : []),
    ],
    cases: comparison.cases.map((entry) => ({
      caseId: entry.caseId,
      title: entry.title,
      expected: entry.expected,
      classification: entry.classification,
      explanation: entry.explanation,
      baselineActual: entry.baselineActual,
      candidateActual: entry.candidateActual,
      baselineStatus: entry.baselineStatus,
      candidateStatus: entry.candidateStatus,
    })),
  };
}

function directActualFor(trials: Array<Record<string, unknown>>, taskId: string): string | null {
  const match = trials.find((trial) => str(trial.taskId ?? trial.id) === taskId);
  if (!match) return null;
  const execution = rec(match.execution);
  for (const candidate of [execution.finalOutput, match.actual, match.finalOutput, match.output, match.reply]) {
    if (typeof candidate === "string" && candidate.length > 0) return candidate;
  }
  return null;
}

export function inspectionComparisonFromDirect(
  report: Record<string, unknown> | null,
  baselineTrials: Array<Record<string, unknown>>,
  candidateTrials: Array<Record<string, unknown>>,
): InspectionComparison | null {
  if (!report) return null;
  const controlled = rec(report.controlled);
  const counts = Object.entries(rec(report.counts))
    .filter(([, count]) => Number(count) > 0)
    .map(([label, count]) => ({
      label: label.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replaceAll("_", " ").toLowerCase(),
      count: Number(count),
    }));
  return {
    compatible: controlled.controlled !== false,
    reasons: [
      ...arr(controlled.blockers).map((item) => String(item)),
      ...arr(report.comparabilityWarnings).map((item) => String(item)),
    ],
    counts,
    cases: arr(report.transitions).map((item) => {
      const transition = rec(item);
      const taskId = str(transition.taskId);
      return {
        caseId: taskId,
        title: str(transition.title, taskId),
        classification: str(transition.classification, "unchanged_pass"),
        ...(transition.baselineActual ? { baselineActual: str(transition.baselineActual) } : { baselineActual: directActualFor(baselineTrials, taskId) }),
        ...(transition.candidateActual ? { candidateActual: str(transition.candidateActual) } : { candidateActual: directActualFor(candidateTrials, taskId) }),
        ...(typeof transition.baselinePassed === "number" ? { baselinePassed: transition.baselinePassed } : {}),
        ...(typeof transition.baselineAttempts === "number" ? { baselineAttempts: transition.baselineAttempts } : {}),
        ...(typeof transition.candidatePassed === "number" ? { candidatePassed: transition.candidatePassed } : {}),
        ...(typeof transition.candidateAttempts === "number" ? { candidateAttempts: transition.candidateAttempts } : {}),
        ...(typeof transition.deltaPp === "number" ? { deltaPp: transition.deltaPp } : {}),
      };
    }),
  };
}

export function ComparisonInspect({
  comparison,
  actions,
  children,
}: {
  comparison: InspectionComparison;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="comparison">
      <div className="comparison-summary">
        {comparison.counts
          .filter((entry) => entry.count > 0 || entry.label === "total")
          .map((entry) => (
            <span key={entry.label} className={`chip ${entry.tone ? comparisonToneClass(entry.tone) : ""}`}>
              {entry.count} {entry.label}
            </span>
          ))}
      </div>
      {!comparison.compatible ? (
        <Notice tone="warning">
          <strong>Incompatible comparison.</strong> {comparison.reasons.join(" ")}
        </Notice>
      ) : comparison.reasons.length > 0 ? (
        <p className="muted small">Notes: {comparison.reasons.join(" ")}</p>
      ) : null}
      <div className="comparison-cases">
        {comparison.cases.map((entry) => (
          <article key={entry.caseId} className={`compare-case ${comparisonTone(entry.classification)}`}>
            <header>
              <div>
                <strong>{entry.title}</strong> <code className="muted">{entry.caseId}</code>
              </div>
              <span className={`classification ${comparisonTone(entry.classification)}`}>{entry.classification.replaceAll("_", " ")}</span>
            </header>
            {entry.explanation ? <p className="compare-explanation">{entry.explanation}</p> : null}
            {entry.baselineActual !== undefined || entry.candidateActual !== undefined ? (
              <div className="actual-grid">
                <div>
                  <small>
                    baseline reply{entry.baselineStatus ? ` (${entry.baselineStatus})` : ""}
                  </small>
                  <CodeBlock code={entry.baselineActual ?? "(no reply)"} copyable={false} />
                </div>
                <div>
                  <small>
                    candidate reply{entry.candidateStatus ? ` (${entry.candidateStatus})` : ""}
                  </small>
                  <CodeBlock code={entry.candidateActual ?? "(no reply)"} copyable={false} />
                </div>
              </div>
            ) : null}
            <footer className="compare-footer">
              {entry.expected ? <span className="muted small">expected: {entry.expected}</span> : null}
              {entry.baselinePassed !== undefined && entry.baselineAttempts !== undefined ? (
                <span className="muted small">
                  baseline {entry.baselinePassed}/{entry.baselineAttempts}
                  {entry.candidatePassed !== undefined && entry.candidateAttempts !== undefined
                    ? ` · candidate ${entry.candidatePassed}/${entry.candidateAttempts}`
                    : ""}
                  {entry.deltaPp !== undefined ? ` · delta ${entry.deltaPp}pp` : ""}
                </span>
              ) : null}
            </footer>
          </article>
        ))}
      </div>
      {children}
      {actions ? <div className="page-actions">{actions}</div> : null}
    </div>
  );
}

export function TrialInspectList({
  trials,
  classificationsByCase,
  onDownloadTrajectory,
}: {
  trials: InspectionTrial[];
  classificationsByCase?: Map<string, string>;
  onDownloadTrajectory?: (trial: InspectionTrial) => void;
}) {
  if (trials.length === 0) return <p className="muted small">No trial evidence recorded yet.</p>;
  return (
    <div className="trial-list">
      {trials.map((trial) => (
        <TrialInspectCard
          key={trial.id}
          trial={trial}
          classification={classificationsByCase?.get(trial.caseId)}
          {...(onDownloadTrajectory ? { onDownloadTrajectory: () => onDownloadTrajectory(trial) } : {})}
        />
      ))}
    </div>
  );
}
