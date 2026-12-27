import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import type {
  CloudDeployment,
  CloudEntitlementSummary,
  CloudHost,
  CloudUsageSummary,
} from "@kasitek-labs/contracts";
import { Button } from "@kasitek-labs/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@kasitek-labs/ui/card";
import { EmptyState, ErrorBanner, Notice, StatusPill } from "@kasitek-labs/ui/feedback";
import { Icon } from "@kasitek-labs/ui/icons";
import {
  PageHeader,
  PageHeaderActions,
  PageHeaderContent,
  PageHeaderTitle,
} from "@kasitek-labs/ui/page-header";
import { Skeleton } from "@kasitek-labs/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@kasitek-labs/ui/table";
import {
  OverviewDashboard,
  type OverviewAgentView,
  type OverviewRunView,
  type OverviewUsageView,
} from "@/nexus-ui";
import { docsHelpUrl } from "@kasitek-labs/docs-help";
import { cloudApi, errorMessage } from "@/app/api";
import { fetchHostJson, isDirectHostPaired } from "@/app/hostVerification";
import type { CloudHostView } from "@/app/pairingTypes";
import { hostDescription, pickOverviewHost } from "@/app/nav";
import { useCloud } from "@/app/session";
import {
  deploymentStatusTone,
  formatShortDate,
  hostStatusLabel,
  hostStatusTone,
} from "./common";

interface HostOverview {
  host: CloudHost;
  agents: OverviewAgentView[];
  runs: OverviewRunView[];
  pendingApprovals: number;
  usage: OverviewUsageView | null;
  warning: string | null;
}

interface OverviewData {
  hosts: CloudHost[];
  deployments: CloudDeployment[];
  usage: CloudUsageSummary;
  entitlements: CloudEntitlementSummary;
  hostOverview: HostOverview | null;
}

function asObject(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function asFiniteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function parseTimestamp(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value < 1e12 ? value * 1000 : value;
  }
  if (typeof value === "string" && value.trim()) {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? null : parsed;
  }
  return null;
}

function parseAgents(payload: unknown): OverviewAgentView[] {
  const root = asObject(payload);
  const rawAgents = Array.isArray(payload)
    ? payload
    : Array.isArray(root.agents)
      ? root.agents
      : [];
  const agents: OverviewAgentView[] = [];
  for (const entry of rawAgents) {
    const raw = asObject(entry);
    const id = asString(raw.id);
    if (!id) continue;
    const draft = asObject(raw.draft);
    const config = asObject(draft.config);
    const modelValue = config.model;
    const model =
      typeof modelValue === "string"
        ? modelValue
        : asString(asObject(modelValue).model) || asString(raw.model) || "";
    const changeStatus = asString(raw.changeStatus);
    const paused = Boolean(raw.paused ?? asObject(raw.live).paused);
    let status = "live";
    if (paused) status = "paused";
    else if (changeStatus === "draft_only" || raw.live === null) status = "draft";
    else if (changeStatus === "pending_changes") status = "live_with_changes";
    else if (changeStatus === "blocked" || raw.status === "blocked") status = "blocked";
    agents.push({
      id,
      name: asString(raw.name) || "Untitled agent",
      model: model || null,
      status,
    });
  }
  return agents;
}

function formatDurationMs(ms: number): string {
  if (ms < 1000) return `${Math.max(0, Math.round(ms))}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  const minutes = Math.floor(ms / 60_000);
  const seconds = Math.round((ms % 60_000) / 1000);
  return `${minutes}m ${seconds}s`;
}

function formatRunStarted(ms: number, now = new Date()): string {
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return "—";
  const dayStart = (value: Date) => new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
  const diffDays = Math.round((dayStart(now) - dayStart(date)) / 86_400_000);
  const clock = date.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: false });
  if (diffDays === 0) return `Today, ${clock}`;
  if (diffDays === 1) return `Yesterday, ${clock}`;
  const sameYear = date.getFullYear() === now.getFullYear();
  const day = date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    ...(sameYear ? {} : { year: "numeric" }),
  });
  return `${day}, ${clock}`;
}

function parseRuns(payload: unknown, agents: OverviewAgentView[]): OverviewRunView[] {
  const root = asObject(payload);
  const rawEvents = Array.isArray(payload)
    ? payload
    : Array.isArray(root.events)
      ? root.events
      : Array.isArray(root.items)
        ? root.items
        : [];
  const eventsByRun = new Map<string, Array<Record<string, unknown>>>();
  for (const entry of rawEvents) {
    const event = asObject(entry);
    const runId = asString(event.runId);
    if (!runId) continue;
    const list = eventsByRun.get(runId) ?? [];
    list.push(event);
    eventsByRun.set(runId, list);
  }
  const agentLookup = new Map(agents.map((agent) => [agent.id, agent]));
  const runs: OverviewRunView[] = [];
  const now = new Date();
  for (const [runId, runEvents] of eventsByRun) {
    const ordered = [...runEvents].sort(
      (a, b) =>
        (parseTimestamp(a.createdAt ?? a.timestamp) ?? 0) -
        (parseTimestamp(b.createdAt ?? b.timestamp) ?? 0),
    );
    const first = ordered[0];
    if (!first) continue;
    const types = ordered.map((event) => asString(event.type).toLowerCase());
    const failed = types.some((type) => /(failed|fail|error|cancelled|canceled|aborted)/.test(type));
    const completed = types.some((type) =>
      /(run\.completed|run\.succeeded|run\.finished|run\.done)/.test(type),
    );
    const awaiting = types.some((type) =>
      /(awaiting|approval\.requested|pending_approval)/.test(type),
    );
    const status = failed ? "failed" : completed ? "completed" : awaiting ? "awaiting" : "pending";
    const startedMs =
      parseTimestamp(first.createdAt ?? first.timestamp) ?? now.getTime();
    const terminal = ordered.find((event) =>
      /(run\.completed|run\.succeeded|run\.finished|run\.done|run\.failed|run\.cancelled|run\.canceled|run\.errored)/.test(
        asString(event.type).toLowerCase(),
      ),
    );
    const endedMs = terminal ? parseTimestamp(terminal.createdAt ?? terminal.timestamp) : null;
    const durationMs =
      endedMs !== null && endedMs > startedMs ? endedMs - startedMs : null;
    const agentId =
      asString(first.agentId) ||
      ordered.map((event) => asString(event.agentId)).find(Boolean) ||
      "unknown";
    const titleEvent = ordered.find((event) => {
      const type = asString(event.type);
      return !/^run\./i.test(type) && Boolean(asString(event.summary));
    });
    runs.push({
      id: runId,
      agentId,
      agentName: agentLookup.get(agentId)?.name ?? (agentId === "unknown" ? "Unknown agent" : agentId),
      title: titleEvent ? asString(titleEvent.summary) : undefined,
      status,
      statusLabel:
        status === "failed"
          ? "Failed"
          : status === "completed"
            ? "Completed"
            : status === "awaiting"
              ? "Awaiting approval"
              : "Running",
      model: agentLookup.get(agentId)?.model ?? null,
      duration: durationMs === null ? null : formatDurationMs(durationMs),
      startedAt: formatRunStarted(startedMs, now),
      timestamp: startedMs,
    });
  }
  return runs.sort((a, b) => (b.timestamp ?? 0) - (a.timestamp ?? 0));
}

function parsePendingApprovals(payload: unknown): number {
  const root = asObject(payload);
  const list = Array.isArray(payload)
    ? payload
    : Array.isArray(root.approvals)
      ? root.approvals
      : Array.isArray(root.interactions)
        ? root.interactions
        : [];
  return list.filter((entry) => asString(asObject(entry).status) === "pending").length;
}

function parseGatewayUsage(payload: unknown): OverviewUsageView | null {
  const raw = asObject(payload);
  const next: OverviewUsageView = {
    runs: asFiniteNumber(raw.runs),
    sessions: asFiniteNumber(raw.sessions),
    tokens: asFiniteNumber(raw.tokens),
    costUsd: asFiniteNumber(raw.costUsd ?? raw.cost_usd),
  };
  if (
    next.runs === null &&
    next.sessions === null &&
    next.tokens === null &&
    next.costUsd === null
  ) {
    return null;
  }
  return next;
}

async function fetchHostOverview(host: CloudHost): Promise<HostOverview> {
  if (host.routingMode === "direct" && !isDirectHostPaired(host as CloudHostView)) {
    return { host, agents: [], runs: [], pendingApprovals: 0, usage: null, warning: null };
  }
  const [agentsResult, activityResult, approvalsResult, usageResult] = await Promise.allSettled([
    fetchHostJson(host, "/v1/workspace/agents"),
    fetchHostJson(host, "/v1/activity"),
    fetchHostJson(host, "/v1/workflow-approvals"),
    fetchHostJson(host, "/v1/usage"),
  ]);
  const agents = agentsResult.status === "fulfilled" ? parseAgents(agentsResult.value) : [];
  const runs =
    activityResult.status === "fulfilled" ? parseRuns(activityResult.value, agents) : [];
  const pendingApprovals =
    approvalsResult.status === "fulfilled" ? parsePendingApprovals(approvalsResult.value) : 0;
  const usage = usageResult.status === "fulfilled" ? parseGatewayUsage(usageResult.value) : null;
  const missing: string[] = [];
  if (agentsResult.status === "rejected") missing.push("agents");
  if (activityResult.status === "rejected") missing.push("activity");
  return {
    host,
    agents,
    runs,
    pendingApprovals,
    usage,
    warning: missing.length > 0 ? `Couldn’t load ${missing.join(" or ")}.` : null,
  };
}

function updatedLabelFor(date: Date | null): string {
  if (!date) return "Updated just now";
  const diff = Date.now() - date.getTime();
  if (diff < 45_000) return "Updated just now";
  const clock = date.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: false });
  return `Updated ${clock}`;
}

export function OverviewPage({ selectedHostId }: { selectedHostId?: string | null } = {}) {
  const { activeWorkspace, refreshVersion } = useCloud();
  const navigate = useNavigate();
  const workspaceId = activeWorkspace?.id;
  const [data, setData] = useState<OverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);

  useEffect(() => {
    if (!workspaceId) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    (async () => {
      try {
        const [hostsResult, deploymentsResult, usageResult, entitlementsResult] = await Promise.all([
          cloudApi.listHosts(workspaceId),
          cloudApi.listDeployments(workspaceId),
          cloudApi.usage(workspaceId),
          cloudApi.entitlements(workspaceId),
        ]);
        const overviewHost = pickOverviewHost(hostsResult.hosts, selectedHostId);
        const hostOverview = overviewHost
          ? await fetchHostOverview(overviewHost)
          : null;
        if (cancelled) return;
        setData({
          hosts: hostsResult.hosts,
          deployments: deploymentsResult.deployments,
          usage: usageResult.usage,
          entitlements: entitlementsResult.entitlements,
          hostOverview,
        });
        setUpdatedAt(new Date());
      } catch (cause) {
        if (!cancelled) setError(errorMessage(cause));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [workspaceId, refreshVersion, reloadKey, selectedHostId]);

  const refreshOverview = () => setReloadKey((value) => value + 1);
  const updatedLabel = updatedLabelFor(updatedAt);

  if (loading && !data) {
    return (
      <div className="cloud-stack" aria-busy="true">
        <PageHeader>
          <PageHeaderContent>
            <PageHeaderTitle>Overview</PageHeaderTitle>
          </PageHeaderContent>
        </PageHeader>
        <div className="cloud-kpis" aria-hidden="true">
          {[0, 1, 2, 3].map((index) => (
            <Card key={index} className="cloud-kpi">
              <CardContent className="cloud-kpi-skeleton">
                <Skeleton width="32%" height={10} />
                <Skeleton width="26%" height={24} />
                <Skeleton width="48%" height={8} />
              </CardContent>
            </Card>
          ))}
        </div>
        <div className="cloud-detail-grid" aria-hidden="true">
          <Card>
            <CardContent className="cloud-kpi-skeleton">
              <Skeleton width="32%" height={10} />
              <Skeleton width="100%" height={12} />
              <Skeleton width="100%" height={12} />
            </CardContent>
          </Card>
          <Card>
            <CardContent className="cloud-kpi-skeleton">
              <Skeleton width="32%" height={10} />
              <Skeleton width="100%" height={12} />
              <Skeleton width="100%" height={12} />
            </CardContent>
          </Card>
        </div>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="cloud-stack">
        <ErrorBanner error={error} onRetry={refreshOverview} />
      </div>
    );
  }

  if (!data) return null;

  if (data.hostOverview) {
    const { host, agents, runs, pendingApprovals, usage, warning } = data.hostOverview;
    const hostBase = `/settings/connections/${host.id}/workspace`;
    if (host.routingMode === "direct" && !isDirectHostPaired(host as CloudHostView)) {
      return (
        <div className="cloud-credential-shell">
          <Card>
            <CardHeader>
              <CardTitle role="heading" aria-level={1}>
                {host.name}
              </CardTitle>
              <CardDescription className="font-mono">{host.endpointUrl}</CardDescription>
            </CardHeader>
            <CardContent>
              <Button asChild>
                <Link
                  to={`/settings/connections/connect?endpoint=${encodeURIComponent(host.endpointUrl ?? "")}&name=${encodeURIComponent(host.name)}`}
                >
                  Re-pair server
                </Link>
              </Button>
            </CardContent>
          </Card>
        </div>
      );
    }
    const endpoint = host.endpointUrl?.replace(/^https?:\/\//, "");
    const scope = (
      <span className="cloud-scope-inner">
        <Icon name="Server" size={12} />
        <span>{host.name}</span>
        {endpoint ? (
          <>
            <span className="cloud-scope-sep" aria-hidden="true">
              ·
            </span>
            <span className="font-mono">{endpoint}</span>
          </>
        ) : null}
        <Link to={`/settings/connections/${host.id}`} className="cloud-scope-link">
          Connection
        </Link>
        <span className="cloud-scope-sep" aria-hidden="true">
          ·
        </span>
        <a
          href={docsHelpUrl("nexus", "failed-run")}
          target="_blank"
          rel="noreferrer noopener"
          className="cloud-scope-link"
        >
          Run help
        </a>
      </span>
    );
    return (
      <div className="cloud-stack">
        {warning || error ? (
          <Notice tone="warning">
            <div className="cloud-inline-actions">
              <span>{warning ?? error}</span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={refreshOverview}
                disabled={loading}
              >
                Retry
              </Button>
            </div>
          </Notice>
        ) : null}
        <OverviewDashboard
          title="Overview"
          scope={scope}
          agents={agents}
          runs={runs}
          pendingApprovals={pendingApprovals}
          usage={usage}
          onOpenAgents={() => navigate(`${hostBase}/agents`)}
          onOpenActivity={() => navigate(`${hostBase}/activity`)}
          onOpenRun={(runId) => navigate(`${hostBase}/activity/${encodeURIComponent(runId)}`)}
          onOpenAgent={(agentId) =>
            navigate(`${hostBase}/agents/${encodeURIComponent(agentId)}/overview`)
          }
          onOpenApprovals={() => navigate(`${hostBase}/approvals`)}
          onRefresh={refreshOverview}
          refreshBusy={loading}
          updatedLabel={updatedLabel}
        />
      </div>
    );
  }

  return (
    <CompactCloudOverview
      hosts={data.hosts}
      deployments={data.deployments}
      usage={data.usage}
      entitlements={data.entitlements}
      workspaceName={activeWorkspace?.name ?? "Workspace"}
      updatedLabel={updatedLabel}
      loading={loading}
      onRefresh={refreshOverview}
    />
  );
}

function CompactCloudOverview({
  hosts,
  deployments,
  usage,
  entitlements,
  workspaceName,
  updatedLabel,
  loading,
  onRefresh,
}: {
  hosts: CloudHost[];
  deployments: CloudDeployment[];
  usage: CloudUsageSummary;
  entitlements: CloudEntitlementSummary;
  workspaceName: string;
  updatedLabel: string;
  loading: boolean;
  onRefresh: () => void;
}) {
  const navigate = useNavigate();
  const connected = hosts.filter((host) => host.status === "connected").length;
  const running = deployments.filter((deployment) => deployment.status === "running").length;
  const primaryMetric = usage.metrics[0];
  const planLabel = entitlements.configured ? (entitlements.planName ?? "Configured") : "—";

  const serverSub =
    hosts.length === 0
      ? "None connected"
      : connected === hosts.length
        ? "All connected"
        : `${connected} of ${hosts.length} connected`;
  const serverTone =
    hosts.length === 0 ? "is-muted" : connected === hosts.length ? "is-good" : "is-warn";

  const deploymentSub =
    deployments.length === 0
      ? "No deployments"
      : running > 0
        ? `${running} running`
        : "None running";
  const deploymentTone =
    deployments.length === 0 ? "is-muted" : running > 0 ? "is-good" : "is-warn";

  return (
    <div className="cloud-stack">
      <PageHeader>
        <PageHeaderContent>
          <div className="cloud-scope">
            {workspaceName} · Nexus management
          </div>
          <PageHeaderTitle>Overview</PageHeaderTitle>
        </PageHeaderContent>
        <PageHeaderActions>
          <span className="cloud-updated">{updatedLabel}</span>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onRefresh}
            disabled={loading}
            aria-label="Refresh overview"
            title="Refresh"
          >
            <Icon
              name="RefreshCw"
              size={15}
              className={loading ? "animate-spin motion-reduce:animate-none" : undefined}
            />
          </Button>
        </PageHeaderActions>
      </PageHeader>

      <div className="cloud-kpis">
        <Card className="cloud-kpi">
          <CardHeader>
            <CardDescription className="cloud-kpi-label">
              <Icon name="Server" size={15} />
              Agent Servers
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="cloud-kpi-value">{hosts.length}</div>
            <span className={`cloud-kpi-sub ${serverTone}`}>{serverSub}</span>
          </CardContent>
        </Card>

        <Card className="cloud-kpi">
          <CardHeader>
            <CardDescription className="cloud-kpi-label">
              <Icon name="Rocket" size={15} />
              Deployments
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="cloud-kpi-value">{deployments.length}</div>
            <span className={`cloud-kpi-sub ${deploymentTone}`}>{deploymentSub}</span>
          </CardContent>
        </Card>

        <Card className="cloud-kpi">
          <CardHeader>
            <CardDescription className="cloud-kpi-label">
              <Icon name="ChartNoAxesColumn" size={15} />
              Usage
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="cloud-kpi-value">
              {primaryMetric ? primaryMetric.total.toLocaleString() : "—"}
            </div>
            <span className="cloud-kpi-sub is-muted">
              {primaryMetric
                ? `${primaryMetric.metric} · ${primaryMetric.unit}`
                : "No usage this period"}
            </span>
          </CardContent>
        </Card>

        <Card className="cloud-kpi">
          <CardHeader>
            <CardDescription className="cloud-kpi-label">
              <Icon name="ShieldCheck" size={15} />
              Plan
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="cloud-kpi-value">{planLabel}</div>
            <span
              className={`cloud-kpi-sub ${entitlements.configured ? "is-good" : "is-muted"}`}
            >
              {entitlements.configured
                ? entitlements.features.length > 0
                  ? `${entitlements.features.length} feature${entitlements.features.length === 1 ? "" : "s"}`
                  : "No features listed"
                : "Billing inactive"}
            </span>
          </CardContent>
        </Card>
      </div>

      {hosts.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Icon name="Server" size={20} />}
            title="No Agent Servers"
            description="Connect an Agent Server to see agents and runs."
            actions={
              <Button asChild>
                <Link to="/settings/connections/connect">
                  <Icon name="Plus" size={14} />
                  Connect Agent Server
                </Link>
              </Button>
            }
          />
        </Card>
      ) : (
        <Card role="region" aria-label="Agent Servers">
          <CardHeader>
            <CardTitle role="heading" aria-level={2}>
              Agent Servers
            </CardTitle>
            <CardAction>
              <Button variant="ghost" size="sm" asChild>
                <Link to="/settings/connections">
                  Manage <Icon name="ArrowUpRight" size={15} />
                </Link>
              </Button>
            </CardAction>
          </CardHeader>
          <CardContent>
            <div className="cloud-mini-list">
              {hosts.map((host) => (
                <Link
                  key={host.id}
                  to={`/settings/connections/${host.id}`}
                  className="cloud-mini-row"
                >
                  <span
                    className={`cloud-mini-icon ${
                      host.status === "connected"
                        ? "is-good"
                        : host.status === "unreachable"
                          ? "is-danger"
                          : "is-warn"
                    }`}
                  >
                    <Icon name="Server" size={15} />
                  </span>
                  <span className="cloud-mini-copy">
                    <span className="cloud-mini-title">{host.name}</span>
                    <span className="cloud-mini-sub">
                      {host.endpointUrl
                        ? host.endpointUrl.replace(/^https?:\/\//, "")
                        : hostDescription(host)}
                    </span>
                  </span>
                  <StatusPill
                    status={host.status}
                    tone={hostStatusTone(host.status)}
                    label={hostStatusLabel(host.status)}
                  />
                  <Icon name="ArrowUpRight" size={14} className="cloud-mini-arrow" />
                </Link>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {deployments.length > 0 ? (
        <Card role="region" aria-label="Deployments">
          <CardHeader>
            <CardTitle role="heading" aria-level={2}>
              Deployments
            </CardTitle>
            <CardAction>
              <Button variant="ghost" size="sm" asChild>
                <Link to="/deployments">
                  View all <Icon name="ArrowUpRight" size={15} />
                </Link>
              </Button>
            </CardAction>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Deployment</TableHead>
                  <TableHead>Region</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Updated</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {deployments.slice(0, 5).map((deployment) => (
                  <TableRow
                    key={deployment.id}
                    className="cloud-clickable-row"
                    tabIndex={0}
                    onClick={() => navigate("/deployments")}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        navigate("/deployments");
                      }
                    }}
                  >
                    <TableCell>
                      <span className="cloud-deployment-cell">
                        <span className="cloud-mini-icon is-good">
                          <Icon name="Rocket" size={15} />
                        </span>
                        <span>{deployment.name}</span>
                      </span>
                    </TableCell>
                    <TableCell>{deployment.region ?? "No region"}</TableCell>
                    <TableCell>
                      <StatusPill
                        status={deployment.status}
                        tone={deploymentStatusTone(deployment.status)}
                        label={deployment.status}
                      />
                    </TableCell>
                    <TableCell>{formatShortDate(deployment.updatedAt)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
