import { useEffect, useMemo, useState, useRef } from "react";
import { Link, useParams } from "react-router-dom";
import { Button } from "@kasitek-labs/ui/button";
import { ChatMessageContent } from "@kasitek-labs/ui/chat";
import { formatElapsed, formatTrialCost, trialMetricValues } from "../lib/run-metrics";
import { CodeBlock } from "@kasitek-labs/ui/code";
import { DescriptionList, DescriptionListItem } from "@kasitek-labs/ui/description-list";
import { Disclosure } from "@kasitek-labs/ui/disclosure";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@kasitek-labs/ui/tabs";
import { useSpectra } from "../state/session";
import { errorMessage, managedApi } from "../lib/managed";
import { useQuery } from "../lib/useQuery";
import { trajectoryFromResponse } from "../lib/trajectory";
import type { Grader } from "../lib/types";
import { EmptyState, ErrorBanner, formatDate, Loading, Notice, StatusPill } from "../components/ui";
import { inspectionTrialFromManaged } from "../components/run-inspection";
import { TrajectoryInspect } from "../components/trial-trajectory";
import { TrialVerificationList } from "../components/trial-verification";

type TaskTab = "trajectory" | "grading" | "files" | "raw";

function rec(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function formatValue(value: unknown): string {
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function graderSummary(grader: Grader | undefined): string {
  if (!grader) return "exact match (case-insensitive)";
  const suffix = grader.ignoreCase === false ? " (case-sensitive)" : " (case-insensitive)";
  if (grader.type === "contains") return `contains "${String(grader.value ?? "")}"${suffix}`;
  if (grader.type === "regex") return `matches /${String(grader.value ?? "")}/${grader.ignoreCase === false ? "" : "i"}`;
  return `equals expected${suffix}`;
}

function TaskOutput({ text }: { text: string }) {
  const [expanded, setExpanded] = useState(false);
  const [overflow, setOverflow] = useState(false);
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = body.current;
    if (!element) return;
    const measure = () => setOverflow(element.scrollHeight > 176);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [text]);
  return (
    <div className="task-output">
      <div id="task-output-body" ref={body} className={expanded ? "task-output-body expanded" : "task-output-body"}>
        <ChatMessageContent content={text} format="markdown" />
      </div>
      {overflow ? <Button type="button" variant="ghost" size="sm" aria-expanded={expanded} aria-controls="task-output-body" onClick={() => setExpanded(!expanded)}>{expanded ? "Show less" : "Show more"}</Button> : null}
    </div>
  );
}

function RuntimeEvidencePanel({ info }: { info: Record<string, unknown> }) {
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
    <section className="panel stack-sm" aria-label="Runtime evidence">
      <div className="panel-head">
        <h2>Runtime evidence</h2>
      </div>
      <div className="chip-row" style={{ margin: 0 }}>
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
}

export function TrialDetailPage() {
  const { runId = "", trialId = "" } = useParams();
  const { activeWorkspace, epoch } = useSpectra();
  const workspaceId = activeWorkspace!.id;
  const [tick, setTick] = useState(0);
  const [tab, setTab] = useState<TaskTab>("trajectory");
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const runQuery = useQuery(
    ["run-trial-detail", workspaceId, epoch, runId, tick],
    (signal) => managedApi.run(workspaceId, runId, signal),
    Boolean(runId),
  );
  const detail = runQuery.data ?? null;
  const trial = useMemo(
    () => detail?.trials.find((entry) => entry.id === trialId || entry.caseId === trialId) ?? null,
    [detail, trialId],
  );
  const pendingTrial = trial?.status === "queued" || trial?.status === "running";

  const trajectoryQuery = useQuery(
    ["trial-trajectory", workspaceId, epoch, runId, trial?.id ?? "", trial?.status ?? "", tick],
    (signal) => managedApi.trialTrajectory(workspaceId, runId, trial!.id, signal),
    Boolean(runId && trial?.id),
  );
  const artifactsQuery = useQuery(
    ["run-artifacts", workspaceId, epoch, runId, tick],
    (signal) => managedApi.artifacts(workspaceId, runId, signal),
    Boolean(runId),
  );

  const queriesBusy = runQuery.loading || trajectoryQuery.loading || artifactsQuery.loading;
  useEffect(() => {
    if (!pendingTrial || queriesBusy) return;
    const timer = window.setTimeout(() => setTick((value) => value + 1), 3000);
    return () => window.clearTimeout(timer);
  }, [pendingTrial, queriesBusy, tick]);

  if (runQuery.loading && !detail) return <Loading label="Loading task…" />;
  if (runQuery.error && !detail) {
    return (
      <div className="page">
        <ErrorBanner error={runQuery.error} onRetry={runQuery.reload} />
        <Link to="/runs">Back to jobs</Link>
      </div>
    );
  }
  if (!detail || !trial) {
    return (
      <div className="page">
        <EmptyState
          title="Task not found"
          actions={
            <Button asChild variant="outline" size="sm">
              <Link to={`/runs/${encodeURIComponent(runId)}`}>Back to job</Link>
            </Button>
          }
        />
      </div>
    );
  }

  const inspection = inspectionTrialFromManaged(trial, graderSummary(trial.grader), detail.trialRuntimes?.[trial.id]);
  const trajectory = trajectoryQuery.data ? trajectoryFromResponse(trajectoryQuery.data) : inspection.trajectory;
  const documents = trajectoryQuery.data ? (trajectoryQuery.data.atifV2?.documents ?? []) : trajectory.documents;
  const canDownloadTrajectory = Boolean(
    trajectoryQuery.data?.available && documents.some((document) => document.format === "trajectories"),
  );
  const canDownloadEvents = Boolean(
    trajectoryQuery.data?.available && documents.some((document) => document.format === "events"),
  );
  const verifications = trajectory.verifications.length > 0 ? trajectory.verifications : inspection.verifications;
  const artifacts = artifactsQuery.data?.artifacts ?? [];
  const runtime = inspection.runtimeInfo ? rec(inspection.runtimeInfo) : null;
  const metrics = trialMetricValues({ ...inspection, trajectory });
  const outputText =
    inspection.actual !== null && inspection.actual !== undefined
      ? inspection.actual
      : inspection.status === "error"
        ? "(execution error)"
        : pendingTrial
          ? "(pending)"
          : "(no reply)";

  const runDownload = async (key: string, action: () => Promise<void>) => {
    setBusy(key);
    setNotice(null);
    try {
      await action();
    } catch (caught) {
      setNotice(errorMessage(caught));
    } finally {
      setBusy(null);
    }
  };

  const downloadTrajectory = (format: "atif-v2" | "atif-v2-events") =>
    runDownload(format === "atif-v2" ? "trajectory" : "events", () =>
      managedApi.downloadTrialTrajectory(workspaceId, runId, trial.id, format),
    );

  return (
    <div className="page">
      <div className="breadcrumb">
        <Link to={`/runs/${encodeURIComponent(runId)}`}>← Job {runId.slice(0, 8)}</Link>
      </div>
      <header className="page-head">
        <div>
          <h1>
            {trial.caseTitle} <StatusPill status={trial.status} />
          </h1>
          <div className="trial-meta muted small">
            <span>{formatElapsed(metrics.durationMs)}</span>
            <span>{metrics.tokens === null ? "—" : metrics.tokens.toLocaleString()} tokens</span>
            <span>{formatTrialCost(metrics.costUsd)}</span>
            <span>{metrics.modelCalls ?? "—"} model calls</span>
            <span>{metrics.tools ?? "—"} tool calls</span>
          </div>
        </div>
      </header>
      {notice ? <Notice tone="error">{notice}</Notice> : null}

      <section className="panel stack-sm" aria-label="Task input and output">
        <div className="task-prompt">
          <span className="muted small">Input</span>
          <div style={{ whiteSpace: "pre-wrap" }}>{trial.input || "—"}</div>
        </div>
        <div className="stack-sm">
          <span className="muted small">Output</span>
          <TaskOutput key={trial.id} text={outputText} />
        </div>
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

      </section>

      <Tabs value={tab} onValueChange={(value) => setTab(value as TaskTab)}>
        <div className="run-tabs-bar">
          <TabsList aria-label="Task details">
            <TabsTrigger value="trajectory">Trajectory</TabsTrigger>
            <TabsTrigger value="grading">Grading</TabsTrigger>
            <TabsTrigger value="files">Files</TabsTrigger>
            <TabsTrigger value="raw">Raw data</TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value="trajectory" aria-label="Trajectory">
          <section aria-label="Task trajectory">
            <ErrorBanner error={trajectoryQuery.error} onRetry={trajectoryQuery.reload} />
            {trajectoryQuery.loading && !trajectoryQuery.data ? (
              <Loading label="Loading trajectory…" />
            ) : (
              <TrajectoryInspect trajectory={trajectory} />
            )}
          </section>
        </TabsContent>

        <TabsContent value="grading" aria-label="Grading">
          <div className="stack">
            <section className="panel">
              <div className="panel-head">
                <h2>Grading</h2>
              </div>
              <DescriptionList>
                <DescriptionListItem term="Expected">{trial.expected || "—"}</DescriptionListItem>
                <DescriptionListItem term="Grader">{inspection.grader || "—"}</DescriptionListItem>
              </DescriptionList>
              {inspection.grades.length > 0 ? (
                <ul className="grade-list">
                  {inspection.grades.map((grade, index) => (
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
                          <CodeBlock code={formatValue(grade.evidence)} language="json" copyable={false} />
                        </Disclosure>
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="muted small">No grader result recorded yet.</p>
              )}
              <TrialVerificationList verifications={verifications} />
            </section>
            {runtime ? <RuntimeEvidencePanel info={runtime} /> : null}
          </div>
        </TabsContent>

        <TabsContent value="files" aria-label="Files">
          <div className="stack">
            <section className="panel">
              <div className="panel-head">
                <h2>Trajectory files</h2>
              </div>
              <ErrorBanner error={trajectoryQuery.error} onRetry={trajectoryQuery.reload} />
              {trajectoryQuery.loading && !trajectoryQuery.data ? (
                <Loading label="Loading trajectory files…" />
              ) : documents.length === 0 ? (
                <p className="muted small">No trajectory files available.</p>
              ) : (
                <div className="artifact-list">
                  {documents.map((document, index) => {
                    const format = document.format ?? "document";
                    const downloadable =
                      (format === "trajectories" && canDownloadTrajectory) || (format === "events" && canDownloadEvents);
                    const downloadKey = format === "trajectories" ? "trajectory" : format === "events" ? "events" : null;
                    return (
                      <div key={`${format}-${index}`} className="artifact-row">
                        <div>
                          <strong>{format === "trajectories" ? "Trajectory" : format === "events" ? "Events" : format}</strong>
                          <small className="muted">
                            {document.schemaVersion ?? "schema unknown"}
                            {typeof document.recordCount === "number" ? ` · ${document.recordCount} records` : ""}
                          </small>
                        </div>
                        {downloadable && downloadKey ? (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={busy === downloadKey}
                            onClick={() => void downloadTrajectory(downloadKey === "trajectory" ? "atif-v2" : "atif-v2-events")}
                          >
                            {busy === downloadKey ? "Downloading…" : "Download"}
                          </Button>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            <section className="panel">
              <div className="panel-head">
                <h2>Job artifacts</h2>
              </div>
              <ErrorBanner error={artifactsQuery.error} onRetry={artifactsQuery.reload} />
              {artifactsQuery.loading && !artifactsQuery.data ? (
                <Loading label="Loading artifacts…" />
              ) : artifacts.length === 0 ? (
                <p className="muted small">No stored artifacts.</p>
              ) : (
                <div className="artifact-list">
                  {artifacts.map((artifact) => {
                    const key = `artifact:${artifact.id}`;
                    return (
                      <div key={artifact.id} className="artifact-row">
                        <div>
                          <strong>{artifact.name}</strong>
                          <small className="muted">
                            {artifact.sizeBytes} bytes · sha256 <span className="mono">{artifact.sha256.slice(0, 16)}…</span> ·{" "}
                            {formatDate(artifact.createdAt)}
                          </small>
                        </div>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={busy === key}
                          onClick={() =>
                            void runDownload(key, () => managedApi.downloadArtifact(workspaceId, artifact.id, artifact.name))
                          }
                        >
                          {busy === key ? "Downloading…" : "Download"}
                        </Button>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            <section className="panel">
              <div className="panel-head">
                <h2>Job evidence</h2>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busy === "evidence"}
                  onClick={() => void runDownload("evidence", () => managedApi.downloadEvidence(workspaceId, runId))}
                >
                  {busy === "evidence" ? "Downloading…" : "Download evidence"}
                </Button>
              </div>
              <p className="muted small">JSON report for all tasks in this job.</p>
            </section>
          </div>
        </TabsContent>

        <TabsContent value="raw" aria-label="Raw data">
          <div className="stack">
            <section className="panel">
              <div className="panel-head">
                <h2>Trial record</h2>
              </div>
              <CodeBlock code={JSON.stringify(trial, null, 2)} language="json" copyable={false} />
            </section>
            <section className="panel">
              <div className="panel-head">
                <h2>Trajectory response</h2>
              </div>
              <ErrorBanner error={trajectoryQuery.error} onRetry={trajectoryQuery.reload} />
              {trajectoryQuery.data ? (
                <CodeBlock code={JSON.stringify(trajectoryQuery.data, null, 2)} language="json" copyable={false} />
              ) : trajectoryQuery.loading ? (
                <Loading label="Loading trajectory…" />
              ) : (
                <p className="muted small">No trajectory response.</p>
              )}
            </section>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
