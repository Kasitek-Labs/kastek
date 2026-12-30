import { Link, useNavigate } from "react-router-dom";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@kasitek-labs/ui/table";
import type { InspectionTrial } from "./run-inspection";
import { StatusPill, formatUsd } from "./ui";

function numberValue(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function gradePercent(trial: InspectionTrial): string {
  if (trial.grades.length === 0) return "—";
  let total = 0;
  let passed = 0;
  for (const grade of trial.grades) {
    const weight = typeof grade.weight === "number" && grade.weight > 0 ? grade.weight : 1;
    total += weight;
    if (grade.passed) passed += weight;
  }
  return total > 0 ? `${Math.round((passed / total) * 100)}%` : "—";
}

function isPending(trial: InspectionTrial): boolean {
  return trial.status === "queued" || trial.status === "running";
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
            <TableHead>Tool calls</TableHead>
            <TableHead>Model calls</TableHead>
            <TableHead>Turns</TableHead>
            <TableHead>Cost</TableHead>
            <TableHead>Grade</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {trials.map((trial) => {
            const pending = isPending(trial);
            const classification = classificationsByCase?.get(trial.caseId);
            const toolCalls = trial.toolCallsAvailable ? trial.toolCallsCount ?? trial.toolCalls.length : null;
            const modelCalls =
              numberValue(trial.trajectory.metrics?.modelCalls) ??
              numberValue(trial.trajectory.totalWork?.modelCalls);
            const turns = trial.messages.length > 0 ? trial.messages.length : null;
            const cost = numberValue(trial.costUsd);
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
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    open();
                  }
                }}
              >
                <TableCell>
                  <div className="stack" style={{ gap: 2, minWidth: 0 }}>
                    <span className="chip-row" style={{ margin: 0, gap: 6 }}>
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
                <TableCell>{pending || toolCalls === null ? "—" : toolCalls}</TableCell>
                <TableCell>{pending || modelCalls === null ? "—" : modelCalls}</TableCell>
                <TableCell>{pending || turns === null ? "—" : turns}</TableCell>
                <TableCell>{pending || cost === null ? "—" : formatUsd(cost)}</TableCell>
                <TableCell>{pending ? "—" : gradePercent(trial)}</TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}
