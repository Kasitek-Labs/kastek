import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Button } from "@kasitek-labs/ui/button";
import { useSpectra } from "../state/session";
import { errorMessage, managedApi } from "../lib/managed";
import { useQuery } from "../lib/useQuery";
import type { Grader } from "../lib/types";
import { EmptyState, ErrorBanner, Loading, Notice, StatusPill } from "../components/ui";
import { TrialInspectCard, inspectionTrialFromManaged } from "../components/run-inspection";

function graderSummary(grader: Grader | undefined): string {
  if (!grader) return "exact match (case-insensitive)";
  const suffix = grader.ignoreCase === false ? " (case-sensitive)" : " (case-insensitive)";
  if (grader.type === "contains") return `contains "${String(grader.value ?? "")}"${suffix}`;
  if (grader.type === "regex") return `matches /${String(grader.value ?? "")}/${grader.ignoreCase === false ? "" : "i"}`;
  return `equals expected${suffix}`;
}

export function TrialDetailPage() {
  const { runId = "", trialId = "" } = useParams();
  const { activeWorkspace, epoch } = useSpectra();
  const workspaceId = activeWorkspace!.id;
  const [tick, setTick] = useState(0);
  const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);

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
  const active = detail?.run.status === "queued" || detail?.run.status === "running";
  const pendingTrial = trial?.status === "queued" || trial?.status === "running";

  useEffect(() => {
    if (!active && !pendingTrial) return;
    const timer = setTimeout(() => setTick((value) => value + 1), 1000);
    return () => clearTimeout(timer);
  }, [active, pendingTrial, tick]);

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
        <EmptyState title="Task not found">This task does not exist in this job.</EmptyState>
      </div>
    );
  }

  const inspection = inspectionTrialFromManaged(trial, graderSummary(trial.grader), detail.trialRuntimes?.[trial.id]);
  const download = async (format: "atif-v2" | "atif-v2-events") => {
    setNotice(null);
    try {
      await managedApi.downloadTrialTrajectory(workspaceId, runId, trial.id, format);
    } catch (caught) {
      setNotice({ tone: "error", text: errorMessage(caught) });
    }
  };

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
          <p className="muted">
            <code>{trial.caseId}</code>
          </p>
        </div>
        <div className="page-actions">
          <Button type="button" variant="outline" size="sm" onClick={() => void download("atif-v2")}>
            Download trajectory
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={() => void download("atif-v2-events")}>
            Download events
          </Button>
        </div>
      </header>
      {notice ? <Notice tone={notice.tone}>{notice.text}</Notice> : null}
      <TrialInspectCard
        trial={inspection}
        onDownloadTrajectory={() => void download("atif-v2")}
        trajectoryDefaultOpen
      />
    </div>
  );
}
