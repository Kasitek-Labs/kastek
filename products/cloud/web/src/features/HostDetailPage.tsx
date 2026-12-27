import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import type { CloudHostAgent } from "@kasitek-labs/contracts";
import { Badge } from "@kasitek-labs/ui/badge";
import { Button } from "@kasitek-labs/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
} from "@kasitek-labs/ui/card";
import { ConfirmDialog } from "@kasitek-labs/ui/confirm-dialog";
import {
  DescriptionList,
  DescriptionListItem,
} from "@kasitek-labs/ui/description-list";
import {
  EmptyState,
  ErrorBanner,
  Loading,
  Notice,
  StatusPill,
} from "@kasitek-labs/ui/feedback";
import { TextField } from "@kasitek-labs/ui/fields";
import { Icon } from "@kasitek-labs/ui/icons";
import {
  PageHeader,
  PageHeaderActions,
  PageHeaderContent,
  PageHeaderTitle,
} from "@kasitek-labs/ui/page-header";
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
  const [renameError, setRenameError] = useState<string | null>(null);

  useEffect(() => {
    if (!activeWorkspace || !hostId) return;
    setHost(null);
    setAgents(null);
    setError(null);
    setNotice(null);
    setRenameError(null);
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
      setRenameError("Connection name is required.");
      return;
    }
    setBusy("rename");
    setError(null);
    setNotice(null);
    setRenameError(null);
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
      <div className="cloud-stack">
        <ErrorBanner error={error} />
      </div>
    );
  }

  if (!host) {
    return (
      <div className="cloud-stack">
        <div className="cloud-loading">
          <Loading label="Loading server…" />
        </div>
      </div>
    );
  }

  const repAirPath = `/settings/connections/connect?endpoint=${encodeURIComponent(host.endpointUrl ?? "")}&name=${encodeURIComponent(host.name)}`;

  return (
    <div className="cloud-stack">
      <PageHeader>
        <PageHeaderContent>
          <nav className="cloud-breadcrumbs" aria-label="Breadcrumb">
            <Link to="/settings">Settings</Link>
            <span aria-hidden="true">/</span>
            <Link to="/settings/connections">Connections</Link>
          </nav>
          <PageHeaderTitle>{host.name}</PageHeaderTitle>
          <div className="cloud-row-title">
            <Badge variant="secondary">
              {host.kind === "external" ? "External" : "Managed"}
            </Badge>
            <Badge variant="secondary">{routingLabel(host.routingMode)}</Badge>
            <StatusPill
              status={host.status}
              tone={hostStatusTone(host.status)}
              label={hostStatusLabel(host.status)}
            />
            {host.kind === "external" && !paired ? (
              <StatusPill status="warning" tone="warning" label="Re-pair required" />
            ) : null}
          </div>
        </PageHeaderContent>
        <PageHeaderActions>
          <Button variant="ghost" asChild>
            <Link to="/settings/connections">
              <Icon name="ArrowLeft" size={15} />
              Back
            </Link>
          </Button>
          {host.endpointUrl && paired ? (
            <Button asChild>
              <Link to={`/settings/connections/${host.id}/workspace/overview`}>
                Open workspace
              </Link>
            </Button>
          ) : null}
          <Button
            type="button"
            variant="outline"
            onClick={() => void check()}
            disabled={busy !== null}
            loading={busy === "check"}
            loadingLabel="Checking…"
          >
            <Icon name="RefreshCw" size={14} />
            Check connection
          </Button>
          <Button variant="ghost" asChild>
            <a
              href={docsHelpUrl("nexus", "connection-health")}
              target="_blank"
              rel="noreferrer noopener"
            >
              Connection help
            </a>
          </Button>
          <Button
            type="button"
            variant="destructive"
            onClick={() => setConfirmDelete(true)}
            disabled={busy !== null}
          >
            <Icon name="Trash2" size={14} />
            Disconnect
          </Button>
        </PageHeaderActions>
      </PageHeader>

      {error ? (
        <Notice tone="error" role="alert">
          {error}
        </Notice>
      ) : null}
      {notice ? (
        <Notice tone={host.status === "connected" ? "success" : "warning"}>
          {notice}
        </Notice>
      ) : null}
      {host.kind === "external" && !paired ? (
        <Notice tone="warning" role="alert">
          <div>
            This legacy link stored a static credential and is disabled. Re-pair the server with a single-use code to reconnect.
          </div>
          <div>
            <Button variant="outline" size="sm" asChild>
              <Link to={repAirPath}>Re-pair server</Link>
            </Button>
          </div>
        </Notice>
      ) : null}

      <div className="cloud-detail-grid">
        <div className="cloud-stack">
          <Card>
            <CardHeader>
              <CardTitle role="heading" aria-level={2}>
                Agents on this server
              </CardTitle>
              <CardAction>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void loadAgents()}
                  disabled={busy !== null || !host.endpointUrl || !paired}
                  loading={busy === "agents"}
                  loadingLabel="Loading…"
                >
                  Load agents
                </Button>
              </CardAction>
            </CardHeader>
            <CardContent>
              {!host.endpointUrl ? (
                <EmptyState
                  icon={<Icon name="Server" size={20} />}
                  title="No endpoint assigned"
                  description="Provisioning not complete."
                />
              ) : agents === null ? (
                <EmptyState
                  icon={<Icon name="Server" size={20} />}
                  title="Agents not loaded"
                  description="Click Load agents."
                />
              ) : agents.length === 0 ? (
                <EmptyState
                  icon={<Icon name="Server" size={20} />}
                  title="No agents yet"
                  description="Nothing returned."
                />
              ) : (
                <div className="cloud-list">
                  {agents.map((agent) => (
                    <div key={agent.id} className="cloud-list-row">
                      <div className="cloud-list-main">
                        <div className="cloud-row-title">
                          <span className="cloud-row-name">{agent.name}</span>
                          {agent.state ? (
                            <Badge variant="secondary">{agent.state}</Badge>
                          ) : null}
                        </div>
                        <span className="cloud-row-meta">
                          <span className="font-mono">{agent.id}</span>
                          {agent.latestVersion !== null
                            ? ` · v${agent.latestVersion}`
                            : ""}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle role="heading" aria-level={2}>
                Pairing
              </CardTitle>
            </CardHeader>
            <CardContent className="cloud-form">
              <p className="cloud-muted">
                {paired
                  ? host.routingMode === "direct"
                    ? "Short-lived DPoP tokens are renewed through your Nexus session in this browser."
                    : "Requests use your own short-lived delegated identity through the Nexus gateway."
                  : "Disconnect or re-pair this server with a new single-use code."}
              </p>
              <DescriptionList>
                <DescriptionListItem term="Pairing">
                  <span className="font-mono">{host.pairingId ?? "Not paired"}</span>
                </DescriptionListItem>
                <DescriptionListItem term="Server identity">
                  <span className="font-mono">{host.serverId ?? "Not paired"}</span>
                </DescriptionListItem>
                <DescriptionListItem term="Cloud issuer">
                  <span className="font-mono">{host.cloudIssuer ?? "—"}</span>
                </DescriptionListItem>
                <DescriptionListItem term="Local ceiling">
                  {host.permissionCeiling && host.permissionCeiling.length > 0
                    ? host.permissionCeiling.join(", ")
                    : "None"}
                </DescriptionListItem>
              </DescriptionList>
              <div className="cloud-inline-actions">
                <Button variant="outline" asChild>
                  <Link to={repAirPath}>
                    <Icon name="KeyRound" size={14} />
                    {paired ? "Rotate pairing" : "Pair server"}
                  </Link>
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>

        <div className="cloud-stack">
          <Card>
            <CardHeader>
              <CardTitle role="heading" aria-level={2}>
                Connection
              </CardTitle>
            </CardHeader>
            <CardContent>
              <DescriptionList>
                <DescriptionListItem term="Endpoint">
                  <span className="font-mono">
                    {host.endpointUrl ?? "Not assigned"}
                  </span>
                </DescriptionListItem>
                <DescriptionListItem term="Routing">
                  {routingLabel(host.routingMode)}
                </DescriptionListItem>
                {host.routingMode === "direct" ? (
                  <DescriptionListItem term="Device scope">
                    <span className="font-mono">
                      {host.deviceId ?? "This device"}
                    </span>
                  </DescriptionListItem>
                ) : null}
                <DescriptionListItem term="Version">
                  {host.version ?? "Unknown"}
                </DescriptionListItem>
                <DescriptionListItem term="Last check">
                  {host.lastCheck
                    ? `${host.lastCheck.ok ? "OK" : "Failed"} · ${host.lastCheck.category}${host.lastCheck.message ? ` · ${host.lastCheck.message}` : ""}`
                    : "No checks yet"}
                </DescriptionListItem>
                <DescriptionListItem term="Last checked">
                  {formatDate(host.lastCheckedAt)}
                </DescriptionListItem>
                <DescriptionListItem term="Stored credential">
                  {host.hasCredential ? "Legacy credential present" : "None"}
                </DescriptionListItem>
                <DescriptionListItem term="Server identity">
                  {host.serverIdentity
                    ? `${host.serverIdentity.tenantId} · ${host.serverIdentity.principalId} (${host.serverIdentity.role})`
                    : "Not reported"}
                </DescriptionListItem>
                <DescriptionListItem term="Capabilities">
                  {host.capabilities.length > 0
                    ? host.capabilities.join(", ")
                    : "None reported"}
                </DescriptionListItem>
                <DescriptionListItem term="Added">
                  {formatDate(host.createdAt)}
                </DescriptionListItem>
              </DescriptionList>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle role="heading" aria-level={2}>
                Rename connection
              </CardTitle>
            </CardHeader>
            <CardContent className="cloud-form">
              <TextField
                id="host-rename-name"
                label="Name"
                value={renameValue}
                onChange={(event) => {
                  setRenameValue(event.target.value);
                  if (renameError) setRenameError(null);
                }}
                maxLength={80}
                error={renameError ?? undefined}
              />
              <div className="cloud-row-between">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void rename()}
                  disabled={
                    busy !== null ||
                    !renameValue.trim() ||
                    renameValue.trim() === host.name
                  }
                  loading={busy === "rename"}
                  loadingLabel="Saving…"
                >
                  <Icon name="Save" size={14} />
                  Save name
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setConfirmDelete(true)}
                  disabled={busy !== null}
                >
                  <Icon name="Plug" size={14} />
                  Disconnect server
                </Button>
              </div>
              <p className="cloud-muted">
                Revokes the pairing on both sides. Server data is unchanged.
              </p>
            </CardContent>
          </Card>
        </div>
      </div>

      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={(next) => {
          if (!next && busy === "delete") return;
          if (!next) setConfirmDelete(false);
        }}
        title={`Disconnect ${host.name}?`}
        description={
          paired
            ? "Revokes this pairing on Nexus and the Agent Server. Server data is unchanged."
            : "Removes this link from Nexus. Server data is unchanged."
        }
        confirmLabel="Disconnect"
        cancelLabel="Cancel"
        busyLabel="Disconnecting…"
        busy={busy === "delete"}
        danger
        closeOnConfirm={false}
        onConfirm={() => {
          void disconnect();
        }}
      >
        <p className="cloud-muted">
          {paired
            ? "Existing short-lived tokens stop working immediately. Server data is unchanged."
            : "Server data is unchanged."}
        </p>
      </ConfirmDialog>
    </div>
  );
}
