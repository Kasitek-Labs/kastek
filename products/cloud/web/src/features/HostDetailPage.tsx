import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { AlertTriangle, ArrowLeft, CheckCircle2, RefreshCw, Server, Trash2 } from "lucide-react";
import type { CloudHost, CloudHostAgent } from "@kasitek-labs/contracts";
import { Badge, Button, EmptyState, Modal } from "@kasitek/agents-ui";
import { docsHelpUrl } from "@kasitek-labs/docs-help";
import { cloudApi, errorMessage } from "@/app/api";
import { useCloud } from "@/app/session";
import { formatDate, hostStatusLabel, hostStatusTone } from "./common";

export function HostDetailPage() {
  const { activeWorkspace, refreshVersion } = useCloud();
  const { hostId } = useParams<{ hostId: string }>();
  const navigate = useNavigate();
  const [host, setHost] = useState<CloudHost | null>(null);
  const [agents, setAgents] = useState<CloudHostAgent[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<"check" | "agents" | "delete" | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (!activeWorkspace || !hostId) return;
    setHost(null);
    setAgents(null);
    setError(null);
    cloudApi
      .getHost(activeWorkspace.id, hostId)
      .then((result) => setHost(result.host))
      .catch((cause) => setError(errorMessage(cause)));
  }, [activeWorkspace, hostId, refreshVersion]);

  const check = async () => {
    if (!activeWorkspace || !host) return;
    setBusy("check");
    setError(null);
    setNotice(null);
    try {
      const result = await cloudApi.checkHost(activeWorkspace.id, host.id);
      setHost(result.host);
      setNotice(result.verification.ok ? "Connection healthy" : result.verification.error ?? "Connection unreachable");
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(null);
    }
  };

  const loadAgents = async () => {
    if (!activeWorkspace || !host) return;
    setBusy("agents");
    setError(null);
    try {
      const result = await cloudApi.hostAgents(activeWorkspace.id, host.id);
      setAgents(result.agents);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    if (!activeWorkspace || !host) return;
    setBusy("delete");
    setError(null);
    try {
      await cloudApi.deleteHost(activeWorkspace.id, host.id);
      navigate("/settings/connections");
    } catch (cause) {
      setError(errorMessage(cause));
      setBusy(null);
      setConfirmDelete(false);
    }
  };

  if (error && !host) {
    return (
      <div className="callout callout-danger">
        <AlertTriangle size={16} />
        <div>{error}</div>
      </div>
    );
  }

  if (!host) return <div className="cloud-empty-loading">Loading server…</div>;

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
          <div className="cloud-inline-actions" style={{ marginTop: 8 }}>
            <Badge tone="neutral">{host.kind === "external" ? "External" : "Managed"}</Badge>
            <Badge tone={hostStatusTone(host.status)}>{hostStatusLabel(host.status)}</Badge>
          </div>
        </div>
        <div className="page-actions">
          <Link to="/settings/connections" className="btn btn-ghost">
            <ArrowLeft size={15} />
            Back
          </Link>
          {host.endpointUrl ? (
            <Link to={`/settings/connections/${host.id}/workspace`} className="btn btn-primary">
              Open workspace
            </Link>
          ) : null}
          <Button variant="secondary" onClick={() => void check()} disabled={busy !== null}>
            <RefreshCw size={14} />
            {busy === "check" ? "Checking…" : "Check connection"}
          </Button>
          <a
            href={docsHelpUrl("nexus", "connection-health")}
            target="_blank"
            rel="noreferrer noopener"
            className="btn btn-ghost"
          >
            Connection help
          </a>
          <Button variant="danger" onClick={() => setConfirmDelete(true)} disabled={busy !== null}>
            <Trash2 size={14} />
            Delete
          </Button>
        </div>
      </div>

      {error ? (
        <div className="callout callout-danger">
          <AlertTriangle size={16} />
          <div>{error}</div>
        </div>
      ) : null}
      {notice ? (
        <div className={`callout ${host.status === "connected" ? "callout-success" : "callout-warning"}`}>
          {host.status === "connected" ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />}
          <div>{notice}</div>
        </div>
      ) : null}

      <div className="cloud-detail-grid">
        <div className="cloud-stack">
          <div className="list-panel">
            <div className="list-panel-head row-between">
              <span>Agents on this server</span>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void loadAgents()}
                disabled={busy !== null || !host.endpointUrl}
              >
                {busy === "agents" ? "Loading…" : "Load agents"}
              </Button>
            </div>
            {!host.endpointUrl ? (
              <EmptyState
                icon={<Server size={20} />}
                title="No endpoint assigned"
                description="Managed deployments receive an endpoint when provisioning completes."
              />
            ) : agents === null ? (
              <EmptyState
                icon={<Server size={20} />}
                title="Agents not loaded"
                description="Load agents from the Agent Server's /v1/agents endpoint."
              />
            ) : agents.length === 0 ? (
              <EmptyState icon={<Server size={20} />} title="No agents yet" description="The server returned no agents." />
            ) : (
              agents.map((agent) => (
                <div key={agent.id} className="list-row">
                  <div className="list-row-title">
                    <span>{agent.name}</span>
                    {agent.state ? <Badge tone="neutral">{agent.state}</Badge> : null}
                  </div>
                  <div className="list-row-meta">
                    <span className="mono">{agent.id}</span>
                    {agent.latestVersion !== null ? ` · v${agent.latestVersion}` : ""}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="card card-pad">
          <h2 className="card-title" style={{ marginBottom: 12 }}>
            Connection
          </h2>
          <div className="kv-list">
            <div className="kv-row">
              <span className="kv-key">Endpoint</span>
              <span className="kv-val mono">{host.endpointUrl ?? "Not assigned"}</span>
            </div>
            <div className="kv-row">
              <span className="kv-key">Version</span>
              <span className="kv-val">{host.version ?? "Unknown"}</span>
            </div>
            <div className="kv-row">
              <span className="kv-key">Last checked</span>
              <span className="kv-val">{formatDate(host.lastCheckedAt)}</span>
            </div>
            <div className="kv-row">
              <span className="kv-key">Credential</span>
              <span className="kv-val">{host.hasCredential ? "Stored encrypted" : "None"}</span>
            </div>
            <div className="kv-row">
              <span className="kv-key">Capabilities</span>
              <span className="kv-val">{host.capabilities.length > 0 ? host.capabilities.join(", ") : "None reported"}</span>
            </div>
            <div className="kv-row">
              <span className="kv-key">Added</span>
              <span className="kv-val">{formatDate(host.createdAt)}</span>
            </div>
          </div>
        </div>
      </div>

      <Modal
        open={confirmDelete}
        title={`Delete ${host.name}?`}
        description="Removes this connection from Nexus. It does not stop the Agent Server itself."
        onClose={() => setConfirmDelete(false)}
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmDelete(false)} disabled={busy === "delete"}>
              Cancel
            </Button>
            <Button variant="danger" onClick={() => void remove()} disabled={busy === "delete"}>
              {busy === "delete" ? "Deleting…" : "Delete server"}
            </Button>
          </>
        }
      >
        <p className="muted">The stored credential is removed with this connection record.</p>
      </Modal>
    </div>
  );
}
