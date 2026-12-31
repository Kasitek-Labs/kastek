import { Link, useNavigate } from "react-router-dom";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@kasitek-labs/ui/table";
import type { InspectionTrial } from "./run-inspection";
import { trialMetricValues, formatElapsed, formatTrialCost } from "../lib/run-metrics";
import { StatusPill, formatPercent } from "./ui";

function metricCount(value: number | null): string {
  return value === null ? "—" : value.toLocaleString();
}

export function TrialTable({
  trials,
  runId,
  classificationsByCase,
}: {
  trials: InspectionTrial[];
  runId: string;
  classificationsByCase?: Map<string, string>;
}) {
  const navigate = useNavigate();
  return (
    <div className="table-wrap">
      <Table className="data-table trial-table">
        <TableHeader>
          <TableRow>
            <TableHead>Task</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>Steps</TableHead>
            <TableHead>Tool calls</TableHead>
            <TableHead>Model calls</TableHead>
            <TableHead>Duration</TableHead>
            <TableHead>Tokens</TableHead>
            <TableHead>Cost</TableHead>
            <TableHead>Score</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {trials.map((trial) => {
            const metrics = trialMetricValues(trial);
            const classification = classificationsByCase?.get(trial.caseId);
            const to = `/runs/${encodeURIComponent(runId)}/tasks/${encodeURIComponent(trial.id)}`;
            const open = () => navigate(to);
            return (
              <TableRow
                key={trial.id}
                data-trial-id={trial.id}
                className="task-row"
                tabIndex={0}
                onClick={open}
                onKeyDown={(event) => {
                  if (event.target !== event.currentTarget) return;
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    open();
                  }
                }}
              >
                <TableCell>
                  <div className="task-title">
                    <span className="task-title-line">
                      <Link to={to} onClick={(event) => event.stopPropagation()}>
                        <strong>{trial.title}</strong>
                      </Link>
                      {classification === "regressed" ? <span className="classification cmp-regressed">regressed</span> : null}
                      {classification === "improved" ? <span className="classification cmp-improved">improved</span> : null}
                    </span>
                    <code className="muted small">{trial.caseId}</code>
                  </div>
                </TableCell>
                <TableCell>
                  <StatusPill status={trial.status} />
                </TableCell>
                <TableCell>{metricCount(metrics.steps)}</TableCell>
                <TableCell>{metricCount(metrics.tools)}</TableCell>
                <TableCell>{metricCount(metrics.modelCalls)}</TableCell>
                <TableCell>{formatElapsed(metrics.durationMs)}</TableCell>
                <TableCell>{metricCount(metrics.tokens)}</TableCell>
                <TableCell>{formatTrialCost(metrics.costUsd)}</TableCell>
                <TableCell>{formatPercent(metrics.score)}</TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}
