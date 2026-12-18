import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Cloud,
  Plus,
  Rocket,
  Server,
} from "lucide-react";
import type {
  CloudDeployment,
  CloudEntitlementSummary,
  CloudHost,
  CloudUsageSummary,
} from "@kasitek-labs/contracts";
import { Badge, Button, EmptyState } from "@kasitek/agents-ui";
import { cloudApi, errorMessage } from "@/app/api";
import { useCloud } from "@/app/session";
import {
  deploymentStatusTone,
  formatDate,
  hostStatusLabel,
  hostStatusTone,
} from "./common";

interface OverviewData {
  hosts: CloudHost[];
  deployments: CloudDeployment[];
  usage: CloudUsageSummary;
  entitlements: CloudEntitlementSummary;
}

export function OverviewPage() {
  const { activeWorkspace, refreshVersion } = useCloud();
  const navigate = useNavigate();
  const [data, setData] = useState<OverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!activeWorkspace) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    Promise.all([
      cloudApi.listHosts(activeWorkspace.id),
      cloudApi.listDeployments(activeWorkspace.id),
      cloudApi.usage(activeWorkspace.id),
      cloudApi.entitlements(activeWorkspace.id),
    ])
      .then(([hosts, deployments, usage, entitlements]) => {
        if (cancelled) return;
        setData({
          hosts: hosts.hosts,
          deployments: deployments.deployments,
          usage: usage.usage,
          entitlements: entitlements.entitlements,
        });
      })
      .catch((cause) => {
        if (!cancelled) setError(errorMessage(cause));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeWorkspace, refreshVersion]);

  if (loading && !data) {
    return <div className="cloud-empty-loading">Loading overview…</div>;
  }

  if (error && !data) {
    return (
      <div className="callout callout-danger">
        <AlertTriangle size={16} />
        <div>{error}</div>
      </div>
    );
  }

  if (!data) return null;

  const connected = data.hosts.filter((host) => host.status === "connected").length;
  const running = data.deployments.filter((deployment) => deployment.status === "running").length;

  return (
    <div className="cloud-stack">
      <div className="page-head">
        <div className="page-title-block">
          <h1 className="page-title">Overview</h1>
          <p className="page-subtitle">
            {activeWorkspace?.name} · {data.hosts.length} server{data.hosts.length === 1 ? "" : "s"} ·{" "}
            {data.deployments.length} deployment{data.deployments.length === 1 ? "" : "s"}
          </p>
        </div>
        <div className="page-actions">
          <Link to="/deployments" className="btn btn-secondary">
            <Rocket size={15} />
            New deployment
          </Link>
          <Link to="/settings/connections/connect" className="btn btn-primary">
            <Plus size={15} />
            Connect Agent Server
          </Link>
        </div>
      </div>

      <div className="stat-row-4">
        <div className="stat-card">
          <div className="stat-label">Connections</div>
          <div className="stat-value">{data.hosts.length}</div>
          <div className="stat-sub">{connected} connected</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Deployments</div>
          <div className="stat-value">{data.deployments.length}</div>
          <div className="stat-sub">{running} running</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Usage metrics</div>
          <div className="stat-value">{data.usage.metrics.length}</div>
          <div className="stat-sub">This billing period</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Plan</div>
          <div className="stat-value">{data.entitlements.configured ? (data.entitlements.planName ?? "Connected") : "Not connected"}</div>
          <div className="stat-sub">Billing service</div>
        </div>
      </div>

      {data.hosts.length === 0 && data.deployments.length === 0 ? (
        <div className="cloud-actions-grid">
          <button
            type="button"
            className="cloud-action-card"
            onClick={() => navigate("/settings/connections/connect")}
          >
            <Server size={20} />
            <h3>Connect your Agent Server</h3>
            <p>Point KasiTek Cloud at a self-hosted KasiTek Agent Server endpoint and manage it from one workspace.</p>
            <span className="btn btn-primary btn-sm">
              <Plus size={14} />
              Connect server
            </span>
          </button>
          <button type="button" className="cloud-action-card" onClick={() => navigate("/deployments")}>
            <Cloud size={20} />
            <h3>Create a managed deployment</h3>
            <p>Record a KasiTek-hosted Agent Server deployment. Provisioning automation is the next control-plane step.</p>
            <span className="btn btn-secondary btn-sm">
              <Rocket size={14} />
              New deployment
            </span>
          </button>
        </div>
      ) : null}

      <div className="section-grid">
        <div className="list-panel">
          <div className="list-panel-head row-between">
            <span>Connections</span>
            <Link to="/settings/connections" className="btn btn-quiet btn-sm">
              View all
              <ArrowRight size={13} />
            </Link>
          </div>
          {data.hosts.length === 0 ? (
            <EmptyState
              icon={<Server size={20} />}
              title="No connections yet"
              description="Connect a self-hosted server in Settings → Connections."
              action={
                <Link to="/settings/connections/connect" className="btn btn-primary btn-sm">
                  Connect Agent Server
                </Link>
              }
            />
          ) : (
            data.hosts.slice(0, 5).map((host) => (
              <Link key={host.id} to={`/settings/connections/${host.id}`} className="list-row cloud-list-link">
                <div className="list-row-title">
                  <span>{host.name}</span>
                  <Badge tone={hostStatusTone(host.status)}>{hostStatusLabel(host.status)}</Badge>
                </div>
                <div className="list-row-meta">
                  {host.kind === "external" ? "External Agent Server" : "Managed by KasiTek"}
                  {host.endpointUrl ? ` · ${host.endpointUrl}` : ""}
                </div>
              </Link>
            ))
          )}
        </div>

        <div className="list-panel">
          <div className="list-panel-head row-between">
            <span>Deployments</span>
            <Link to="/deployments" className="btn btn-quiet btn-sm">
              View all
              <ArrowRight size={13} />
            </Link>
          </div>
          {data.deployments.length === 0 ? (
            <EmptyState
              icon={<Rocket size={20} />}
              title="No deployments yet"
              description="Managed Agent Server deployments appear here."
              action={
                <Link to="/deployments" className="btn btn-primary btn-sm">
                  New deployment
                </Link>
              }
            />
          ) : (
            data.deployments.slice(0, 5).map((deployment) => (
              <div key={deployment.id} className="list-row">
                <div className="list-row-title">
                  <span>{deployment.name}</span>
                  <Badge tone={deploymentStatusTone(deployment.status)}>{deployment.status}</Badge>
                </div>
                <div className="list-row-meta">
                  {deployment.region ?? "No region"} · created {formatDate(deployment.createdAt)}
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {connected > 0 ? (
        <div className="callout callout-success">
          <CheckCircle2 size={16} />
          <div>{connected} Agent Server{connected === 1 ? "" : "s"} connected and healthy.</div>
        </div>
      ) : null}
    </div>
  );
}
