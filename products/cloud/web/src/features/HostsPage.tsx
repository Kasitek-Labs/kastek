import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { AlertTriangle, ArrowUpRight, Plus, RefreshCw, Server } from "lucide-react";
import type { CloudHostView } from "@/app/pairingTypes";
import { Badge, Button, EmptyState } from "@/nexus-ui";
import { cloudApi, errorMessage } from "@/app/api";
import { routingLabel } from "@/app/nav";
import { useCloud } from "@/app/session";
import { formatDate, hostStatusLabel, hostStatusTone } from "./common";
import { SettingsTabs } from "./SettingsTabs";

export function HostsPage() {
  const { activeWorkspace, refreshVersion } = useCloud();
  const navigate = useNavigate();
  const [hosts, setHosts] = useState<CloudHostView[] | null>(null);
  const [selectedHostId, setSelectedHostId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = () => {
    if (!activeWorkspace) return;
    setError(null);
    cloudApi
      .listHosts(activeWorkspace.id)
      .then((result) => setHosts(result.hosts))
      .catch((cause) => setError(errorMessage(cause)));
    cloudApi
      .getSelection(activeWorkspace.id)
      .then((result) => setSelectedHostId(result.hostId))
      .catch(() => setSelectedHostId(null));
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

  const connected = hosts?.filter((host) => host.status === "connected").length ?? 0;

  return (
    <div className="cloud-stack">
      <div className="page-head">
        <div className="page-title-block">
          <h1 className="page-title">Settings</h1>
        </div>
        <div className="page-actions">
          <Button variant="secondary" onClick={load}>
            <RefreshCw size={14} />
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
            description="Connect an Agent Server."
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
          <div className="list-panel-head row-between">
            <span>Connections</span>
            <span className="cloud-panel-meta">
              {connected} connected · {hosts.length} total
            </span>
          </div>
          {hosts.map((host) => (
            <div key={host.id} className="list-row cloud-host-row">
              <button
                type="button"
                className="cloud-row-main"
                onClick={() => navigate(`/settings/connections/${host.id}`)}
              >
                <span className="list-row-title">
                  <span className="cloud-row-name">{host.name}</span>
                  {selectedHostId === host.id ? <Badge tone="info">Last used on this device</Badge> : null}
                </span>
                <span className="list-row-meta">
                  {host.endpointUrl ?? "No endpoint assigned"}
                  {host.version ? ` · v${host.version}` : ""}
                </span>
                <span className="list-row-desc">
                  Last checked {formatDate(host.lastCheckedAt)}
                  {host.lastCheck ? ` · ${host.lastCheck.ok ? "OK" : host.lastCheck.category}` : ""}
                </span>
              </button>
              <div className="cloud-row-side">
                <Badge tone="neutral">{host.kind === "external" ? "External" : "Managed"}</Badge>
                <Badge tone="neutral">{routingLabel(host.routingMode)}</Badge>
                <Badge tone={hostStatusTone(host.status)}>{hostStatusLabel(host.status)}</Badge>
                {host.kind === "external" && host.pairingStatus !== "active" ? (
                  <Badge tone="warning">Re-pair required</Badge>
                ) : null}
                {host.endpointUrl ? (
                  <Link
                    to={
                      host.kind === "external" && host.pairingStatus !== "active"
                        ? `/settings/connections/connect?endpoint=${encodeURIComponent(host.endpointUrl)}&name=${encodeURIComponent(host.name)}`
                        : `/settings/connections/${host.id}/workspace`
                    }
                    className="btn btn-secondary btn-sm"
                  >
                    {host.kind === "external" && host.pairingStatus !== "active" ? "Re-pair" : "Open workspace"}
                    <ArrowUpRight size={13} />
                  </Link>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
