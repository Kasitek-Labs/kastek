import { useMemo, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Button } from "@kasitek-labs/ui/button";
import { Icon } from "@kasitek-labs/ui/icons";
import { Label } from "@kasitek-labs/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@kasitek-labs/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@kasitek-labs/ui/table";
import { useSpectra } from "../state/session";
import { managedApi, errorMessage, hasRole } from "../lib/managed";
import { useQuery } from "../lib/useQuery";
import { EmptyState, ErrorBanner, formatDate, formatPercent, formatUsd, Loading, Notice, StatusPill } from "../components/ui";
import { defaultSuite, defaultTarget, targetOptionLabel } from "../lib/targets";

export function newIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `run-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export function OverviewPage() {
  const { activeWorkspace, epoch } = useSpectra();
  const workspaceId = activeWorkspace!.id;
  const navigate = useNavigate();

  const usageQuery = useQuery(["overview-usage", workspaceId, epoch], (signal) => managedApi.usage(workspaceId, signal));
  const runsQuery = useQuery(["overview-runs", workspaceId, epoch], (signal) => managedApi.runs(workspaceId, 8, signal));
  const suitesQuery = useQuery(["overview-suites", workspaceId, epoch], (signal) => managedApi.suites(workspaceId, signal));
  const targetsQuery = useQuery(["overview-targets", workspaceId, epoch], (signal) => managedApi.targets(workspaceId, signal));

  const suites = suitesQuery.data?.suites ?? [];
  const targets = targetsQuery.data?.targets ?? [];
  const defaultSuiteChoice = useMemo(() => defaultSuite(suites), [suites]);
  const defaultTargetChoice = useMemo(() => defaultTarget(targets), [targets]);

  const [suiteId, setSuiteId] = useState("");
  const [targetId, setTargetId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const chosenSuite = suites.find((suite) => suite.id === suiteId) ?? defaultSuiteChoice;
  const chosenTarget = targets.find((target) => target.id === targetId) ?? defaultTargetChoice;
  const usage = usageQuery.data?.usage;
  const canRun = hasRole(activeWorkspace!.role, "runner");

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!chosenSuite || !chosenTarget) return;
    setBusy(true);
    setError(null);
    try {
      const result = await managedApi.submitRun(workspaceId, chosenSuite.id, chosenTarget.id, newIdempotencyKey());
      navigate(`/runs/${result.run.id}`);
    } catch (caught) {
      setError(errorMessage(caught));
      setBusy(false);
    }
  };

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>{activeWorkspace!.name}</h1>
          <p className="muted">Workspace health across recent runs, baselines and regressions.</p>
        </div>
        <div className="page-actions">
          <Button asChild variant="ghost" size="sm">
            <Link to="/runs">View all runs</Link>
          </Button>
        </div>
      </header>

      {error ? <Notice tone="error">{error}</Notice> : null}

      <section className="hero-panel overview-run">
        <div className="panel-head">
          <h2>Run an evaluation</h2>
          <span className="muted small">
            {chosenSuite
              ? `${chosenSuite.name} · ${chosenSuite.cases.length} case${chosenSuite.cases.length === 1 ? "" : "s"}`
              : "No suite yet"}
          </span>
        </div>
        <form className="run-form" onSubmit={submit}>
          <div className="field">
            <Label htmlFor="overview-suite">Suite</Label>
            <Select value={chosenSuite?.id ?? ""} onValueChange={setSuiteId} disabled={suites.length === 0}>
              <SelectTrigger id="overview-suite" aria-label="Suite" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {suites.map((suite) => (
                  <SelectItem key={suite.id} value={suite.id}>
                    {suite.name} · v{suite.version} · {suite.cases.length} case{suite.cases.length === 1 ? "" : "s"}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="field">
            <Label htmlFor="overview-target">Target</Label>
            <Select value={chosenTarget?.id ?? ""} onValueChange={setTargetId} disabled={targets.length === 0}>
              <SelectTrigger id="overview-target" aria-label="Target" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {targets.map((target) => (
                  <SelectItem key={target.id} value={target.id}>
                    {targetOptionLabel(target)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button type="submit" disabled={busy || !chosenSuite || !chosenTarget || !canRun}>
            {busy ? "Submitting…" : "Run evaluation"}
          </Button>
          {!canRun ? <span className="muted small">Your {activeWorkspace!.role} role can read results but cannot start runs.</span> : null}
        </form>
        {chosenTarget?.kind === "fixture" ? (
          <p className="muted small">Sample fixture — no live model or tool calls.</p>
        ) : null}
        <div className="hero-panel-links">
          <Link to="/targets/new">Connect an agent</Link>
          <span aria-hidden="true">·</span>
          <Link to="/suites">Edit the suite</Link>
          <span aria-hidden="true">·</span>
          <Link to="/servers">Run on a self-hosted server</Link>
        </div>
      </section>

      <ErrorBanner error={usageQuery.error} onRetry={usageQuery.reload} />
      <section className="stat-grid" aria-label="Workspace usage">
        <Link to="/runs" className="stat-card stat-link">
          <span className="stat-label">
            Runs <Icon name="ArrowUpRight" className="icon" size={17} strokeWidth={1.7} aria-hidden="true" />
          </span>
          <strong>{usage ? usage.runCount : "—"}</strong>
          <small>{usage ? `${usage.runsToday} today` : " "}</small>
        </Link>
        <div className="stat-card">
          <span className="stat-label">Active now</span>
          <strong>{usage ? usage.activeRuns : "—"}</strong>
          <small>{usage ? `limit ${usage.limits.maxConcurrentRuns} concurrent` : " "}</small>
        </div>
        <div className="stat-card">
          <span className="stat-label">Trials executed</span>
          <strong>{usage ? usage.trialCount : "—"}</strong>
          <small>{usage ? `limit ${usage.limits.maxRunsPerDay} runs / day` : " "}</small>
        </div>
        <Link to="/runs" className="stat-card stat-link">
          <span className="stat-label">
            Cost <Icon name="ArrowUpRight" className="icon" size={17} strokeWidth={1.7} aria-hidden="true" />
          </span>
          <strong>{usage ? formatUsd(usage.costUsd) : "—"}</strong>
          <small>{usage ? `${formatUsd(usage.reservedCostUsd)} reserved · limit ${formatUsd(usage.limits.maxCostUsd)}` : " "}</small>
        </Link>
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2>Recent runs</h2>
          <Button asChild variant="ghost" size="sm">
            <Link to="/runs">All runs</Link>
          </Button>
        </div>
        {runsQuery.loading && !runsQuery.data ? (
          <Loading />
        ) : runsQuery.error ? (
          <ErrorBanner error={runsQuery.error} onRetry={runsQuery.reload} />
        ) : (runsQuery.data?.runs.length ?? 0) === 0 ? (
          <EmptyState title="No runs yet">Pick a suite and target above to start your first evaluation.</EmptyState>
        ) : (
          <div className="table-wrap">
            <Table className="data-table">
              <TableHeader>
                <TableRow>
                  <TableHead>Run</TableHead>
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
