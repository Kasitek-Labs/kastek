import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  BookOpen,
  Bot,
  CheckCircle2,
  Database,
  FlaskConical,
  Info,
  KeyRound,
  Plug,
  RefreshCw,
  Settings,
  ShieldCheck,
  Workflow,
  X,
} from "lucide-react";
import type { CloudHost } from "@kasitek-labs/contracts";
import { Badge, Button, EmptyState, cx } from "@kasitek/agents-ui";
import { configureAgentsUiApi } from "@kasitek/agents-ui/api";
import { useAgentsUi } from "@kasitek/agents-ui/context";
import { AgentsRouteView } from "@kasitek/agents-ui/routes";
import { AgentsUiRuntimeProvider } from "@kasitek/agents-ui/store";
import { cloudApi, errorMessage } from "@/app/api";
import { useCloud } from "@/app/session";
import { hostStatusLabel, hostStatusTone } from "./common";

const workspaceTabs = [
  { path: "/agents", label: "Agents", icon: Bot, match: (path: string) => path === "/agents" || path.startsWith("/agents/") },
  { path: "/activity", label: "Activity", icon: Activity, match: (path: string) => path === "/activity" || path.startsWith("/activity/") || path === "/operations" },
  { path: "/approvals", label: "Approvals", icon: ShieldCheck, match: (path: string) => path === "/approvals" },
  { path: "/applications", label: "Applications", icon: Plug, match: (path: string) => path === "/applications" || path.startsWith("/applications/") },
  { path: "/knowledge", label: "Knowledge", icon: BookOpen, match: (path: string) => path.startsWith("/knowledge") },
  { path: "/workflows", label: "Workflows", icon: Workflow, match: (path: string) => path.startsWith("/workflows") },
  { path: "/evaluations", label: "Evaluations", icon: FlaskConical, match: (path: string) => path.startsWith("/evaluations") },
  { path: "/memory/records", label: "Memory", icon: Database, match: (path: string) => path === "/memory" || path.startsWith("/memory/") },
  { path: "/usage", label: "Usage", icon: BarChart3, match: (path: string) => path.startsWith("/usage") },
  { path: "/developers/quickstart", label: "Developers", icon: KeyRound, match: (path: string) => path.startsWith("/developers") },
  { path: "/settings/account", label: "Settings", icon: Settings, match: (path: string) => path.startsWith("/settings") },
];

export function HostWorkspacePage() {
  const { activeWorkspace, account } = useCloud();
  const { hostId } = useParams<{ hostId: string }>();
  const [host, setHost] = useState<CloudHost | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!activeWorkspace || !hostId) return;
    setError(null);
    cloudApi
      .getHost(activeWorkspace.id, hostId)
      .then((result) => setHost(result.host))
      .catch((cause) => setError(errorMessage(cause)));
  }, [activeWorkspace, hostId]);

  if (error) {
    return (
      <div className="callout callout-danger">
        <AlertTriangle size={16} />
        <div>{error}</div>
      </div>
    );
  }

  if (!host || !activeWorkspace) {
    return <div className="cloud-empty-loading">Loading workspace…</div>;
  }

  if (!host.endpointUrl) {
    return (
      <div className="cloud-stack">
        <div className="page-head">
          <div className="page-title-block">
            <div className="breadcrumbs">
              <Link to="/settings">Settings</Link>
              <span>/</span>
              <Link to="/settings/connections">Connections</Link>
            </div>
            <h1 className="page-title">{host.name}</h1>
          </div>
          <div className="page-actions">
            <Link to={`/settings/connections/${host.id}`} className="btn btn-ghost">
              <ArrowLeft size={15} />
              Back
            </Link>
          </div>
        </div>
        <div className="card">
          <EmptyState
            icon={<Bot size={22} />}
            title="Workspace not ready"
            description="This managed deployment has no endpoint yet. Open the workspace once provisioning completes."
          />
        </div>
      </div>
    );
  }

  const apiBase = `/api/v1/workspaces/${encodeURIComponent(activeWorkspace.id)}/hosts/${encodeURIComponent(host.id)}/server`;
  configureAgentsUiApi({
    apiBase,
    uiBase: `${apiBase}/ui`,
    credentials: "same-origin",
    fetchImpl: (input, init) => {
      const headers = new Headers(init?.headers);
      if (account?.email) headers.set("x-cloud-account-email", account.email);
      if (account?.displayName) headers.set("x-cloud-account-name", account.displayName);
      return fetch(input, { ...init, headers, credentials: "include" });
    },
  });

  return (
    <AgentsUiRuntimeProvider
      key={`${host.id}:${attempt}`}
      mode="live"
      authMode="host"
      routeMode="memory"
      initialRoute="/agents"
      themeKey="kasitek-cloud:theme"
    >
      <HostWorkspaceBody host={host} onRetry={() => setAttempt((value) => value + 1)} />
    </AgentsUiRuntimeProvider>
  );
}

function HostWorkspaceBody({ host, onRetry }: { host: CloudHost; onRetry: () => void }) {
  const { route, navigate, connectionState, loadError, dataLoading, session, toast, dismissToast, refresh } = useAgentsUi();
  const path = (route.split("?")[0] ?? "/agents").replace(/\/+$/, "") || "/agents";

  useEffect(() => {
    document.title = `${host.name} — KasiTek Cloud`;
  }, [host.name]);

  return (
    <div className="cloud-workspace">
      <div className="cloud-workspace-head">
        <div className="page-title-block">
          <div className="breadcrumbs">
            <Link to="/settings">Settings</Link>
            <span>/</span>
            <Link to="/settings/connections">Connections</Link>
            <span>/</span>
            <Link to={`/settings/connections/${host.id}`}>{host.name}</Link>
          </div>
          <div className="cloud-inline-actions">
            <h1 className="page-title">{host.name}</h1>
            <Badge tone={hostStatusTone(host.status)}>{hostStatusLabel(host.status)}</Badge>
            {session ? <Badge tone="neutral">{session.role === "admin" ? "Admin" : "Member"}</Badge> : null}
          </div>
        </div>
        <div className="page-actions">
          <Link to={`/settings/connections/${host.id}`} className="btn btn-ghost">
            <ArrowLeft size={15} />
            Connection
          </Link>
          <Button variant="secondary" onClick={() => void refresh()} disabled={dataLoading}>
            <RefreshCw size={14} />
            Refresh
          </Button>
        </div>
      </div>

      <div className="tabs cloud-workspace-tabs" role="tablist" aria-label="Agent Server workspace">
        {workspaceTabs.map((tab) => {
          const Icon = tab.icon;
          const active = tab.match(path);
          return (
            <button
              key={tab.path}
              type="button"
              role="tab"
              aria-selected={active}
              className={cx("tab", active && "active")}
              onClick={() => navigate(tab.path)}
            >
              <Icon size={14} aria-hidden="true" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {connectionState === "loading" ? (
        <div className="cloud-empty-loading">Connecting to Agent Server…</div>
      ) : connectionState === "offline" ? (
        <div className="card card-pad">
          <div className="callout callout-danger" style={{ marginBottom: 14 }}>
            <AlertTriangle size={16} />
            <div>
              <strong>Agent Server unavailable</strong>
              <div>{loadError ?? "Could not authenticate against this Agent Server."}</div>
            </div>
          </div>
          <Button variant="primary" onClick={onRetry}>
            Retry
          </Button>
        </div>
      ) : (
        <AgentsRouteView route={route} />
      )}

      {toast ? (
        <div className="toast-region" role="status" aria-live="polite">
          <div className={cx("toast", toast.tone === "danger" ? "toast-danger" : "toast-success")}>
            {toast.tone === "danger" ? (
              <AlertTriangle size={16} aria-hidden="true" />
            ) : toast.tone === "info" ? (
              <Info size={16} aria-hidden="true" />
            ) : (
              <CheckCircle2 size={16} aria-hidden="true" />
            )}
            <span>{toast.message}</span>
            <button type="button" onClick={dismissToast} aria-label="Dismiss notification">
              <X size={15} />
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
