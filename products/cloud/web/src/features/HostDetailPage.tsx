import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { AlertTriangle, ArrowLeft, CheckCircle2, KeyRound, RefreshCw, Save, Server, Trash2, Unplug } from "lucide-react";
import type { CloudHost, CloudHostAgent } from "@kasitek-labs/contracts";
import { Badge, Button, EmptyState, Field, Modal } from "@/nexus-ui";
import { docsHelpUrl } from "@kasitek-labs/docs-help";
import { cloudApi, errorMessage } from "@/app/api";
import {
  clearDirectCredential,
  getDirectCredential,
  setDirectCredential,
} from "@/app/nexusTransport";
import { fetchDirectJson, verifyDirectHost } from "@/app/hostVerification";
import { routingLabel } from "@/app/nav";
import { useCloud } from "@/app/session";
import { formatDate, hostStatusLabel, hostStatusTone } from "./common";

function parseAgents(payload: unknown): CloudHostAgent[] {
  const root = payload && typeof payload === "object" ? (payload as { agents?: unknown }) : {};
  const entries = Array.isArray(root.agents) ? root.agents : [];
  return entries
    .filter((entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === "object")
    .map((entry) => ({
      id: typeof entry.id === "string" ? entry.id : "",
      name: typeof entry.name === "string" ? entry.name : "Unnamed agent",
      state: typeof entry.state === "string" ? entry.state : null,
      latestVersion: typeof entry.latestVersion === "number" ? entry.latestVersion : null,
    }))
    .filter((entry) => entry.id.length > 0)
    .slice(0, 250);
}

export function HostDetailPage() {
  const { activeWorkspace, refreshVersion, refresh } = useCloud();
  const { hostId } = useParams<{ hostId: string }>();
  const navigate = useNavigate();
  const [host, setHost] = useState<CloudHost | null>(null);
  const [agents, setAgents] = useState<CloudHostAgent[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<"check" | "agents" | "delete" | "save" | "reauthorise" | "rename" | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [renameValue, setRenameValue] = useState("");
  const [credentialInput, setCredentialInput] = useState("");
  const [credentialVersion, setCredentialVersion] = useState(0);

  useEffect(() => {
    if (!activeWorkspace || !hostId) return;
    setHost(null);
    setAgents(null);
    setError(null);
    setNotice(null);
    cloudApi
      .getHost(activeWorkspace.id, hostId)
      .then((result) => {
        setHost(result.host);
        setRenameValue(result.host.name);
      })
      .catch((cause) => setError(errorMessage(cause)));
  }, [activeWorkspace, hostId, refreshVersion]);

  const directCredential =
    activeWorkspace && host ? getDirectCredential(activeWorkspace.id, host.id) : null;
  // Reference credentialVersion so credential changes re-render the status.
  void credentialVersion;

  const check = async () => {
    if (!activeWorkspace || !host) return;
    setBusy("check");
    setError(null);
    setNotice(null);
    try {
      if (host.routingMode === "direct") {
        if (!host.endpointUrl) throw new Error("Host has no endpoint URL.");
        if (!directCredential) {
          throw new Error("Re-enter the server API credential below before testing this browser-direct connection.");
        }
        const verification = await verifyDirectHost(host.endpointUrl, directCredential);
        const result = await cloudApi.checkHost(activeWorkspace.id, host.id, verification);
        setHost(result.host);
        setNotice(
          result.verification.ok
            ? "Connection healthy"
            : result.verification.message ?? result.verification.error ?? "Connection unreachable",
        );
      } else {
        const result = await cloudApi.checkHost(activeWorkspace.id, host.id);
        setHost(result.host);
        setNotice(
          result.verification.ok
            ? "Connection healthy"
            : result.verification.message ?? result.verification.error ?? "Connection unreachable",
        );
      }
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(null);
    }
  };

  const reauthorise = async () => {
    if (!activeWorkspace || !host) return;
    const credential = credentialInput.trim();
    if (!credential) {
      setError("Enter the server API credential.");
      return;
    }
    setBusy("reauthorise");
    setError(null);
    setNotice(null);
    try {
      if (host.routingMode === "direct") {
        if (!host.endpointUrl) throw new Error("Host has no endpoint URL.");
        const verification = await verifyDirectHost(host.endpointUrl, credential);
        if (!verification.ok) {
          throw new Error(verification.message ?? "Server rejected the credential.");
        }
        setDirectCredential(activeWorkspace.id, host.id, credential);
        setCredentialVersion((value) => value + 1);
        const result = await cloudApi.checkHost(activeWorkspace.id, host.id, verification);
        setHost(result.host);
        setCredentialInput("");
        setNotice("Credential updated in this browser tab. It will be requested again after reload.");
      } else {
        const result = await cloudApi.updateHost(activeWorkspace.id, host.id, { credential });
        setHost(result.host);
        setCredentialInput("");
        setNotice("Credential verified and stored encrypted by hosted Nexus.");
      }
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(null);
    }
  };

  const rename = async () => {
    if (!activeWorkspace || !host) return;
    const name = renameValue.trim();
    if (!name) {
      setError("Connection name is required.");
      return;
    }
    setBusy("rename");
    setError(null);
    setNotice(null);
    try {
      const result = await cloudApi.updateHost(activeWorkspace.id, host.id, { name });
      setHost(result.host);
      setNotice("Connection renamed.");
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
      if (host.routingMode === "direct") {
        if (!host.endpointUrl) throw new Error("Host has no endpoint URL.");
        const credential = getDirectCredential(activeWorkspace.id, host.id);
        if (!credential) throw new Error("Re-enter the server API credential to load agents from this browser.");
        const payload = await fetchDirectJson<unknown>(
          host.endpointUrl,
          credential,
          "/v1/workspace/agents?limit=250",
        );
        setAgents(parseAgents(payload));
      } else {
        const result = await cloudApi.hostAgents(activeWorkspace.id, host.id);
        setAgents(result.agents);
      }
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(null);
    }
  };

  const disconnectBrowser = async () => {
    if (!activeWorkspace || !host) return;
    setBusy("delete");
    setError(null);
    try {
      clearDirectCredential(activeWorkspace.id, host.id);
      await cloudApi.setSelection(activeWorkspace.id, null);
      setConfirmDisconnect(false);
      navigate("/settings/connections");
    } catch (cause) {
      setError(errorMessage(cause));
      setBusy(null);
    }
  };

  const remove = async () => {
    if (!activeWorkspace || !host) return;
    setBusy("delete");
    setError(null);
    try {
      clearDirectCredential(activeWorkspace.id, host.id);
      await cloudApi.deleteHost(activeWorkspace.id, host.id);
      await cloudApi.setSelection(activeWorkspace.id, null).catch(() => undefined);
      await refresh();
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
            <Badge tone="neutral">{routingLabel(host.routingMode)}</Badge>
            <Badge tone={hostStatusTone(host.status)}>{hostStatusLabel(host.status)}</Badge>
          </div>
        </div>
        <div className="page-actions">
          <Link to="/settings/connections" className="btn btn-ghost">
            <ArrowLeft size={15} />
            Back
          </Link>
          {host.endpointUrl ? (
            <Link to={`/settings/connections/${host.id}/workspace/overview`} className="btn btn-primary">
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
            Remove link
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
      {host.routingMode === "direct" && !directCredential ? (
        <div className="callout callout-warning">
          <AlertTriangle size={16} />
          <div>
            This browser-direct connection needs its server API credential again. Credentials stay in memory only
            and are never stored by hosted Nexus.
          </div>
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
                description="Load agents from the Agent Server's /v1/workspace/agents endpoint."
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

          <div className="card card-pad">
            <h2 className="card-title" style={{ marginBottom: 12 }}>
              <KeyRound size={15} style={{ verticalAlign: "-2px", marginRight: 6 }} />
              {host.routingMode === "direct" ? "Reauthorise this browser" : "Rotate stored credential"}
            </h2>
            <p className="muted" style={{ marginTop: 0, fontSize: 12.5 }}>
              {host.routingMode === "direct"
                ? "The API credential is held only in this tab's memory and is never sent to hosted Nexus. Re-enter it after reload or to reconnect."
                : "The credential is verified against this server URL, then stored encrypted for this workspace."}
            </p>
            <div className="cloud-form">
              <Field label="Server API credential">
                <input
                  type="password"
                  value={credentialInput}
                  onChange={(event) => setCredentialInput(event.target.value)}
                  placeholder="Bearer API key or login token"
                  autoComplete="off"
                />
              </Field>
              <div>
                <Button
                  variant="secondary"
                  onClick={() => void reauthorise()}
                  disabled={busy !== null || !credentialInput.trim()}
                >
                  {busy === "reauthorise"
                    ? "Checking…"
                    : host.routingMode === "direct"
                      ? "Save in this browser"
                      : "Verify and store"}
                </Button>
              </div>
            </div>
          </div>
        </div>

        <div className="cloud-stack">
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
                <span className="kv-key">Routing</span>
                <span className="kv-val">{routingLabel(host.routingMode)}</span>
              </div>
              {host.routingMode === "direct" ? (
                <div className="kv-row">
                  <span className="kv-key">Device scope</span>
                  <span className="kv-val mono">{host.deviceId ?? "This device"}</span>
                </div>
              ) : null}
              <div className="kv-row">
                <span className="kv-key">Version</span>
                <span className="kv-val">{host.version ?? "Unknown"}</span>
              </div>
              <div className="kv-row">
                <span className="kv-key">Last check</span>
                <span className="kv-val">
                  {host.lastCheck
                    ? `${host.lastCheck.ok ? "OK" : "Failed"} · ${host.lastCheck.category}${host.lastCheck.message ? ` · ${host.lastCheck.message}` : ""}`
                    : "No checks yet"}
                </span>
              </div>
              <div className="kv-row">
                <span className="kv-key">Last checked</span>
                <span className="kv-val">{formatDate(host.lastCheckedAt)}</span>
              </div>
              <div className="kv-row">
                <span className="kv-key">Credential</span>
                <span className="kv-val">
                  {host.routingMode === "direct"
                    ? directCredential
                      ? "In this browser tab's memory"
                      : "Not loaded in this tab"
                    : host.hasCredential
                      ? "Stored encrypted"
                      : "None"}
                </span>
              </div>
              <div className="kv-row">
                <span className="kv-key">Server identity</span>
                <span className="kv-val">
                  {host.serverIdentity
                    ? `${host.serverIdentity.tenantId} · ${host.serverIdentity.principalId} (${host.serverIdentity.role})`
                    : "Not reported"}
                </span>
              </div>
              <div className="kv-row">
                <span className="kv-key">Capabilities</span>
                <span className="kv-val">
                  {host.capabilities.length > 0 ? host.capabilities.join(", ") : "None reported"}
                </span>
              </div>
              <div className="kv-row">
                <span className="kv-key">Added</span>
                <span className="kv-val">{formatDate(host.createdAt)}</span>
              </div>
            </div>
          </div>

          <div className="card card-pad">
            <h2 className="card-title" style={{ marginBottom: 12 }}>
              Rename connection
            </h2>
            <div className="cloud-form">
              <Field label="Name">
                <input
                  value={renameValue}
                  onChange={(event) => setRenameValue(event.target.value)}
                  maxLength={80}
                />
              </Field>
              <div className="row-between">
                <Button
                  variant="secondary"
                  onClick={() => void rename()}
                  disabled={busy !== null || !renameValue.trim() || renameValue.trim() === host.name}
                >
                  <Save size={14} />
                  {busy === "rename" ? "Saving…" : "Save name"}
                </Button>
                <Button variant="ghost" onClick={() => setConfirmDisconnect(true)} disabled={busy !== null}>
                  <Unplug size={14} />
                  Disconnect this browser
                </Button>
              </div>
            </div>
            <p className="muted" style={{ marginBottom: 0, fontSize: 12 }}>
              Disconnecting forgets this browser's credential and last selection. The saved link and server data
              remain intact.
            </p>
          </div>
        </div>
      </div>

      <Modal
        open={confirmDisconnect}
        title={`Disconnect ${host.name} from this browser?`}
        description="Clears this browser's credential and saved selection. The connection stays saved for you to reconnect later."
        onClose={() => setConfirmDisconnect(false)}
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmDisconnect(false)} disabled={busy === "delete"}>
              Cancel
            </Button>
            <Button variant="secondary" onClick={() => void disconnectBrowser()} disabled={busy === "delete"}>
              {busy === "delete" ? "Disconnecting…" : "Disconnect browser"}
            </Button>
          </>
        }
      >
        <p className="muted">Agents, conversations and data on the Agent Server are not changed.</p>
      </Modal>

      <Modal
        open={confirmDelete}
        title={`Remove ${host.name}?`}
        description="Removes this saved connection from Nexus. It does not stop or delete the Agent Server, its agents or data."
        onClose={() => setConfirmDelete(false)}
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmDelete(false)} disabled={busy === "delete"}>
              Cancel
            </Button>
            <Button variant="danger" onClick={() => void remove()} disabled={busy === "delete"}>
              {busy === "delete" ? "Removing…" : "Remove saved link"}
            </Button>
          </>
        }
      >
        <p className="muted">
          Any credential stored by hosted Nexus for this link is removed with this connection record. Browser-direct
          credentials are forgotten from this tab.
        </p>
      </Modal>
    </div>
  );
}
