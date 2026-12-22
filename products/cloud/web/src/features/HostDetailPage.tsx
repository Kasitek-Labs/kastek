import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { AlertTriangle, ArrowLeft, CheckCircle2, KeyRound, RefreshCw, Save, Server, ShieldCheck, Trash2, Unplug } from "lucide-react";
import type { CloudHostAgent } from "@kasitek-labs/contracts";
import { Badge, Button, EmptyState, Field, Modal } from "@/nexus-ui";
import { docsHelpUrl } from "@kasitek-labs/docs-help";
import { cloudApi, errorMessage } from "@/app/api";
import { clearDirectCredential } from "@/app/nexusTransport";
import { fetchDirectJson, verifyDirectHost } from "@/app/hostVerification";
import {
  cloudAbsoluteUrl,
  createDpopKey,
  createDpopProof,
  revokeAgentServerPairing,
} from "@/app/nexusPairing";
import type { CloudHostView } from "@/app/pairingTypes";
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
  const [host, setHost] = useState<CloudHostView | null>(null);
  const [agents, setAgents] = useState<CloudHostAgent[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<"check" | "agents" | "delete" | "rename" | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [renameValue, setRenameValue] = useState("");

  useEffect(() => {
    if (!activeWorkspace || !hostId) return;
    setHost(null);
    setAgents(null);
    setError(null);
    setNotice(null);
    cloudApi
      .getHost(activeWorkspace.id, hostId)
      .then((result) => {
        const next = result.host as CloudHostView;
        setHost(next);
        setRenameValue(next.name);
      })
      .catch((cause) => setError(errorMessage(cause)));
  }, [activeWorkspace, hostId, refreshVersion]);

  const paired = host?.pairingStatus === "active";

  const check = async () => {
    if (!activeWorkspace || !host) return;
    setBusy("check");
    setError(null);
    setNotice(null);
    try {
      if (host.routingMode === "direct") {
        if (!paired) throw new Error("Re-pair this server with a new single-use code to reconnect.");
        const verification = await verifyDirectHost(activeWorkspace.id, host);
        const result = await cloudApi.checkHost(activeWorkspace.id, host.id, verification);
        setHost(result.host as CloudHostView);
        setNotice(
          result.verification.ok
            ? "Connection healthy"
            : result.verification.message ?? result.verification.error ?? "Connection unreachable",
        );
      } else {
        const result = await cloudApi.checkHost(activeWorkspace.id, host.id);
        setHost(result.host as CloudHostView);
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
      setHost(result.host as CloudHostView);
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
        const payload = await fetchDirectJson<unknown>(activeWorkspace.id, host, "/v1/workspace/agents?limit=250");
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

  const disconnect = async () => {
    if (!activeWorkspace || !host) return;
    setBusy("delete");
    setError(null);
    try {
      if (host.routingMode === "direct" && paired && host.endpointUrl) {
        // Revoke on both sides: short-lived Cloud revocation grant -> Agent
        // Server pairing revoke, then remove the Cloud link.
        const key = await createDpopKey();
        const revokePath = `/api/v1/workspaces/${encodeURIComponent(activeWorkspace.id)}/hosts/${encodeURIComponent(host.id)}/revoke-token`;
        const proof = await createDpopProof(key, {
          method: "POST",
          url: cloudAbsoluteUrl(revokePath),
        });
        const grant = await cloudApi.hostRevokeToken(activeWorkspace.id, host.id, proof);
        await revokeAgentServerPairing({
          endpointUrl: host.endpointUrl,
          token: grant.token,
          key,
        });
      }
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

  const repAirPath = `/settings/connections/connect?endpoint=${encodeURIComponent(host.endpointUrl ?? "")}&name=${encodeURIComponent(host.name)}`;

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
            {host.kind === "external" && !paired ? <Badge tone="warning">Re-pair required</Badge> : null}
          </div>
        </div>
        <div className="page-actions">
          <Link to="/settings/connections" className="btn btn-ghost">
            <ArrowLeft size={15} />
            Back
          </Link>
          {host.endpointUrl && paired ? (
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
            Disconnect
          </Button>
        </div>
      </div>

      {error ? (
        <div className="callout callout-danger" role="alert">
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
      {host.kind === "external" && !paired ? (
        <div className="callout callout-warning" role="alert">
          <AlertTriangle size={16} />
          <div>
            This legacy link stored a static credential and is disabled. Re-pair the server with a single-use code to reconnect.
          </div>
          <Link className="btn btn-secondary btn-sm" to={repAirPath}>
            Re-pair server
          </Link>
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
                disabled={busy !== null || !host.endpointUrl || !paired}
              >
                {busy === "agents" ? "Loading…" : "Load agents"}
              </Button>
            </div>
            {!host.endpointUrl ? (
              <EmptyState
                icon={<Server size={20} />}
                title="No endpoint assigned"
                description="Provisioning not complete."
              />
            ) : agents === null ? (
              <EmptyState
                icon={<Server size={20} />}
                title="Agents not loaded"
                description="Click Load agents."
              />
            ) : agents.length === 0 ? (
              <EmptyState icon={<Server size={20} />} title="No agents yet" description="Nothing returned." />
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
              <ShieldCheck size={15} style={{ verticalAlign: "-2px", marginRight: 6 }} />
              Pairing
            </h2>
            <p className="muted" style={{ marginTop: 0, fontSize: 12.5 }}>
              {paired
                ? host.routingMode === "direct"
                  ? "Short-lived DPoP tokens are renewed through your Nexus session in this browser."
                  : "Requests use your own short-lived delegated identity through the Nexus gateway."
                : "Disconnect or re-pair this server with a new single-use code."}
            </p>
            <div className="kv-list">
              <div className="kv-row">
                <span className="kv-key">Pairing</span>
                <span className="kv-val mono">{host.pairingId ?? "Not paired"}</span>
              </div>
              <div className="kv-row">
                <span className="kv-key">Server identity</span>
                <span className="kv-val mono">{host.serverId ?? "Not paired"}</span>
              </div>
              <div className="kv-row">
                <span className="kv-key">Cloud issuer</span>
                <span className="kv-val mono">{host.cloudIssuer ?? "—"}</span>
              </div>
              <div className="kv-row">
                <span className="kv-key">Local ceiling</span>
                <span className="kv-val">
                  {host.permissionCeiling && host.permissionCeiling.length > 0
                    ? host.permissionCeiling.join(", ")
                    : "None"}
                </span>
              </div>
            </div>
            <div className="cloud-inline-actions" style={{ marginTop: 12 }}>
              <Link className="btn btn-secondary" to={repAirPath}>
                <KeyRound size={14} />
                {paired ? "Rotate pairing" : "Pair server"}
              </Link>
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
                <span className="kv-key">Stored credential</span>
                <span className="kv-val">{host.hasCredential ? "Legacy credential present" : "None"}</span>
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
                <Button variant="ghost" onClick={() => setConfirmDelete(true)} disabled={busy !== null}>
                  <Unplug size={14} />
                  Disconnect server
                </Button>
              </div>
            </div>
            <p className="muted" style={{ marginBottom: 0, fontSize: 12 }}>
              Revokes the pairing on both sides. Server data is unchanged.
            </p>
          </div>
        </div>
      </div>

      <Modal
        open={confirmDelete}
        title={`Disconnect ${host.name}?`}
        description={
          paired
            ? "Revokes this pairing on Nexus and the Agent Server. Server data is unchanged."
            : "Removes this link from Nexus. Server data is unchanged."
        }
        onClose={() => setConfirmDelete(false)}
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmDelete(false)} disabled={busy === "delete"}>
              Cancel
            </Button>
            <Button variant="danger" onClick={() => void disconnect()} disabled={busy === "delete"}>
              {busy === "delete" ? "Disconnecting…" : "Disconnect"}
            </Button>
          </>
        }
      >
        <p className="muted">
          {paired
            ? "Existing short-lived tokens stop working immediately. Server data is unchanged."
            : "Server data is unchanged."}
        </p>
      </Modal>
    </div>
  );
}
