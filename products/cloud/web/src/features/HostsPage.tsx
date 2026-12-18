import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { AlertTriangle, Plus, Server } from "lucide-react";
import type { CloudHost } from "@kasitek-labs/contracts";
import { Badge, Button, EmptyState } from "@kasitek/agents-ui";
import { cloudApi, errorMessage } from "@/app/api";
import { useCloud } from "@/app/session";
import { formatDate, hostStatusLabel, hostStatusTone } from "./common";
import { SettingsTabs } from "./SettingsTabs";

export function HostsPage() {
  const { activeWorkspace, refreshVersion } = useCloud();
  const navigate = useNavigate();
  const [hosts, setHosts] = useState<CloudHost[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = () => {
    if (!activeWorkspace) return;
    setError(null);
    cloudApi
      .listHosts(activeWorkspace.id)
      .then((result) => setHosts(result.hosts))
      .catch((cause) => setError(errorMessage(cause)));
  };

  useEffect(() => {
    setHosts(null);
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeWorkspace?.id, refreshVersion]);

  if (error) {
    return (
      <div className="callout callout-danger">
        <AlertTriangle size={16} />
        <div>{error}</div>
      </div>
    );
  }

  return (
    <div className="cloud-stack">
      <div className="page-head">
        <div className="page-title-block">
          <h1 className="page-title">Settings</h1>
          <p className="page-subtitle">Agent Server connections for this workspace.</p>
        </div>
        <div className="page-actions">
          <Button variant="secondary" onClick={load}>
            Refresh
          </Button>
          <Link to="/settings/connections/connect" className="btn btn-primary">
            <Plus size={15} />
            Connect Agent Server
          </Link>
        </div>
      </div>

      <SettingsTabs />

      {hosts === null ? (
        <div className="cloud-empty-loading">Loading connections…</div>
      ) : hosts.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={<Server size={22} />}
            title="No connections yet"
            description="Connect a self-hosted KasiTek Agent Server endpoint to manage it from this workspace."
            action={
              <Link to="/settings/connections/connect" className="btn btn-primary">
                <Plus size={15} />
                Connect Agent Server
              </Link>
            }
          />
        </div>
      ) : (
        <div className="list-panel">
          <div className="list-panel-head">Connections</div>
          {hosts.map((host) => (
            <button
              key={host.id}
              type="button"
              className="list-row"
              onClick={() => navigate(`/settings/connections/${host.id}`)}
            >
              <div className="list-row-title">
                <span>{host.name}</span>
                <span className="cloud-inline-actions">
                  <Badge tone="neutral">{host.kind === "external" ? "External" : "Managed"}</Badge>
                  <Badge tone={hostStatusTone(host.status)}>{hostStatusLabel(host.status)}</Badge>
                </span>
              </div>
              <div className="list-row-meta">
                {host.endpointUrl ?? "No endpoint assigned"}
                {host.version ? ` · v${host.version}` : ""}
              </div>
              <div className="list-row-desc">Last checked {formatDate(host.lastCheckedAt)}</div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
