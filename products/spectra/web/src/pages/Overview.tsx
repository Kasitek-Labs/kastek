import { Link } from "react-router-dom";
import { Button } from "@kasitek-labs/ui/button";
import { Icon } from "@kasitek-labs/ui/icons";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@kasitek-labs/ui/table";
import { useSpectra } from "../state/session";
import { managedApi } from "../lib/managed";
import { useQuery } from "../lib/useQuery";
import { EmptyState, ErrorBanner, formatDate, formatPercent, formatUsd, Loading, StatusPill } from "../components/ui";

export function newIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `run-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export function OverviewPage() {
  const { activeWorkspace, epoch } = useSpectra();
  const workspaceId = activeWorkspace!.id;
  const usageQuery = useQuery(["overview-usage", workspaceId, epoch], (signal) => managedApi.usage(workspaceId, signal));
  const runsQuery = useQuery(["overview-runs", workspaceId, epoch], (signal) => managedApi.runs(workspaceId, 8, signal));
  const usage = usageQuery.data?.usage;

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>{activeWorkspace!.name}</h1>
        </div>
      </header>

      <ErrorBanner error={usageQuery.error} onRetry={usageQuery.reload} />
      <section className="stat-grid" aria-label="Workspace usage">
        <Link to="/runs" className="stat-card stat-link">
          <span className="stat-label">
            Jobs <Icon name="ArrowUpRight" className="icon" size={17} strokeWidth={1.7} aria-hidden="true" />
          </span>
          <strong>{usage ? usage.runCount : "—"}</strong>
          <small>{usage ? `${usage.runsToday} today` : " "}</small>
        </Link>
        <div className="stat-card">
          <span className="stat-label">Active now</span>
          <strong>{usage ? usage.activeRuns : "—"}</strong>
        </div>
        <div className="stat-card">
          <span className="stat-label">Trials</span>
          <strong>{usage ? usage.trialCount : "—"}</strong>
        </div>
        <Link to="/runs" className="stat-card stat-link">
          <span className="stat-label">
            Cost <Icon name="ArrowUpRight" className="icon" size={17} strokeWidth={1.7} aria-hidden="true" />
          </span>
          <strong>{usage ? new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2 }).format(usage.costUsd) : "—"}</strong>
        </Link>
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2>Recent jobs</h2>
          <Button asChild variant="ghost" size="sm">
            <Link to="/runs">All jobs</Link>
          </Button>
        </div>
        {runsQuery.loading && !runsQuery.data ? (
          <Loading />
        ) : runsQuery.error ? (
          <ErrorBanner error={runsQuery.error} onRetry={runsQuery.reload} />
        ) : (runsQuery.data?.runs.length ?? 0) === 0 ? (
          <EmptyState title="No jobs yet" />
        ) : (
          <div className="table-wrap">
            <Table className="data-table">
              <TableHeader>
                <TableRow>
                  <TableHead>Job</TableHead>
                  <TableHead>Suite</TableHead>
                  <TableHead>Target</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Pass rate</TableHead>
                  <TableHead>Cost</TableHead>
                  <TableHead>Created</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {runsQuery.data!.runs.map((run) => (
                  <TableRow key={run.id}>
                    <TableCell>
                      <Link to={`/runs/${run.id}`} className="mono">
                        {run.id.slice(0, 8)}
                      </Link>
                    </TableCell>
                    <TableCell>
                      {run.suiteSnapshot.name} <span className="muted">v{run.suiteVersion}</span>
                    </TableCell>
                    <TableCell>{run.targetSnapshot.name}</TableCell>
                    <TableCell>
                      <StatusPill status={run.status} />
                    </TableCell>
                    <TableCell>
                      {run.completedCases}/{run.totalCases} passed · {formatPercent(run.passRate)}
                    </TableCell>
                    <TableCell>{formatUsd(run.costUsd)}</TableCell>
                    <TableCell>{formatDate(run.createdAt)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </section>
    </div>
  );
}
