import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Badge } from "@kasitek-labs/ui/badge";
import { BrandLockup } from "@kasitek-labs/ui/brand";
import { Button } from "@kasitek-labs/ui/button";
import { Card } from "@kasitek-labs/ui/card";
import { CodeBlock } from "@kasitek-labs/ui/code";
import { Disclosure } from "@kasitek-labs/ui/disclosure";
import { Input } from "@kasitek-labs/ui/input";
import { Label } from "@kasitek-labs/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@kasitek-labs/ui/tabs";
import { useSpectra } from "../state/session";
import { CopyField, EmptyState, errorText, formatDate, Modal, Notice, StatusPill } from "../components/ui";
import { ConfirmDialog } from "../components/workflow";
import { DirectError, normalizeServerUrl, probeDirectServerIdentity } from "../lib/direct";
import { ApiError, managedApi } from "../lib/managed";
import type {
  DirectConnection,
  DirectServerIdentity,
  PairingPermission,
  ServerEnrollment,
  ServerEnrollmentCommands,
  WorkspaceRole,
} from "../lib/types";

export const ServersEmbeddedContext = createContext(false);

const ALL_PERMISSIONS: readonly PairingPermission[] = ["read", "run", "write", "manage"];

const ROLE_PERMISSION_CEILING: Record<WorkspaceRole, PairingPermission[]> = {
  viewer: ["read"],
  runner: ["read", "run"],
  editor: ["read", "run", "write"],
  owner: ["read", "run", "write", "manage"],
};

function permissionLabel(permissions: string[]): string {
  if (permissions.includes("manage")) return "manage";
  if (permissions.includes("write")) return "write";
  if (permissions.includes("run")) return "run";
  return "read";
}

function formatCountdown(expiresAt: string, nowMs: number): string {
  const remainingSec = Math.max(0, Math.ceil((Date.parse(expiresAt) - nowMs) / 1000));
  const mins = Math.floor(remainingSec / 60);
  const secs = remainingSec % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

function CopyCommandBlock({ label, code }: { label: string; code: string }) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="stack">
      <div className="flex items-center justify-between gap-2">
        <span className="muted small">{label}</span>
        <Button type="button" variant="outline" size="sm" onClick={() => void copy()}>
          {copied ? "Copied" : "Copy"}
        </Button>
      </div>
      <CodeBlock code={code} copyable={false} />
    </div>
  );
}

function SavedConnectionRow({ connection }: { connection: DirectConnection }) {
  const { activeDirect, activeDirectToken, reconnectDirect, forgetDirect, disconnectDirect, revokePairing } = useSpectra();
  const navigate = useNavigate();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmRevoke, setConfirmRevoke] = useState(false);
  const [confirmForget, setConfirmForget] = useState(false);
  const isActive = activeDirect?.id === connection.id && Boolean(activeDirectToken);

  const reconnect = async () => {
    setBusy("connect");
    setError(null);
    setNotice(null);
    try {
      await reconnectDirect(connection);
      navigate("/direct");
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(null);
    }
  };

  const revoke = async () => {
    setBusy("revoke");
    setError(null);
    setNotice(null);
    try {
      const result = await revokePairing(connection.id);
      setConfirmRevoke(false);
      if (!result.serverRevoked || !result.spectraRevoked) {
        setError(result.errors[0] ?? "Pairing was removed from this browser but one endpoint did not confirm revocation.");
      } else {
        setNotice("Pairing revoked on both sides.");
      }
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(null);
    }
  };

  return (
    <li>
      <Card className="connection-row flex min-w-0 flex-col gap-3 p-3">
        <div className="connection-main flex flex-wrap justify-between gap-3">
          <div>
            <strong>{connection.name}</strong>{" "}
            {isActive ? (
              <Badge variant="secondary" className="sample-badge">
                Connected
              </Badge>
            ) : null}
            <div>
              <code className="direct-url">{connection.baseUrl}</code>
            </div>
            <div className="muted small">
              {connection.workspaceName} · permissions {permissionLabel(connection.permissions)} · last connected {formatDate(connection.lastConnectedAt)}
            </div>
            <Disclosure summaryClassName="muted small" summary="Details">
              <div className="muted small">
                server <code>{connection.serverId}</code> · key <code>{connection.serverKeyThumbprint.slice(0, 12)}…</code>
              </div>
            </Disclosure>
          </div>
          <div className="page-actions">
            {isActive ? (
              <>
                <Button type="button" size="sm" onClick={() => navigate("/direct")}>
                  Open workspace
                </Button>
                <Button type="button" variant="outline" size="sm" onClick={() => disconnectDirect()}>
                  Disconnect
                </Button>
              </>
            ) : (
              <Button type="button" size="sm" onClick={() => void reconnect()} disabled={busy === "connect"}>
                {busy === "connect" ? "Connecting…" : "Connect"}
              </Button>
            )}
            <Button type="button" variant="destructive" size="sm" onClick={() => setConfirmRevoke(true)} disabled={busy !== null}>
              Revoke pairing
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => setConfirmForget(true)} disabled={busy !== null}>
              Forget
            </Button>
          </div>
        </div>
        {error ? <Notice tone="error">{error}</Notice> : null}
        {notice ? <Notice tone="success">{notice}</Notice> : null}
      </Card>
      {confirmRevoke ? (
        <ConfirmDialog
          title={`Revoke pairing "${connection.name}"?`}
          confirmLabel="Revoke pairing"
          danger
          busy={busy === "revoke"}
          onCancel={() => setConfirmRevoke(false)}
          onConfirm={() => void revoke()}
        >
          This removes the pairing on the evaluation server and in this Spectra workspace. The saved connection and browser key are deleted; pair again with a new one-time code.
        </ConfirmDialog>
      ) : null}
      {confirmForget ? (
        <ConfirmDialog
          title={`Forget "${connection.name}"?`}
          confirmLabel="Forget"
          danger
          onCancel={() => setConfirmForget(false)}
          onConfirm={() => {
            setConfirmForget(false);
            forgetDirect(connection.id);
          }}
        >
          Removes this browser’s saved pairing metadata and key. The pairing on the evaluation server is not revoked.
        </ConfirmDialog>
      ) : null}
    </li>
  );
}

export function ServersPage() {
  const {
    directConnections,
    activeDirect,
    activeDirectToken,
    activeWorkspace,
    connectDirect,
    connectEnrollment,
    disconnectDirect,
    unauthenticated,
    directRevoked,
    directNotice,
  } = useSpectra();
  const navigate = useNavigate();
  const embedded = useContext(ServersEmbeddedContext);
  const [params] = useSearchParams();
  const revoked = params.get("revoked") === "1" || directRevoked;
  const pairingRevoked = params.get("revoked") === "2" || directNotice?.tone === "success";
  const enrollmentParam = params.get("enrollment")?.trim() || null;

  const [name, setName] = useState("");
  const [baseUrl, setBaseUrl] = useState("http://127.0.0.1:4320");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [connectOpen, setConnectOpen] = useState(false);
  const [connectTab, setConnectTab] = useState<"enrollment" | "existing" | "pairing">("enrollment");

  const [issuerUrl, setIssuerUrl] = useState<string>(() =>
    typeof window !== "undefined" ? window.location.origin : "https://spectra.example",
  );
  const [requestedPermissions, setRequestedPermissions] = useState<PairingPermission[]>(["read", "run"]);
  const [activeEnrollment, setActiveEnrollment] = useState<ServerEnrollment | null>(null);
  const [enrollmentToken, setEnrollmentToken] = useState<string | null>(null);
  const [enrollmentCommands, setEnrollmentCommands] = useState<ServerEnrollmentCommands | null>(null);
  const [enrollmentBusy, setEnrollmentBusy] = useState(false);
  const [enrollmentError, setEnrollmentError] = useState<string | null>(null);
  const [enrollmentNotice, setEnrollmentNotice] = useState<string | null>(null);
  const [confirmPermissions, setConfirmPermissions] = useState<PairingPermission[]>([]);
  const [confirmDisplayName, setConfirmDisplayName] = useState("");
  const [nowMs, setNowMs] = useState(() => Date.now());

  const [probeUrl, setProbeUrl] = useState("http://127.0.0.1:4320");
  const [probeBusy, setProbeBusy] = useState(false);
  const [probeError, setProbeError] = useState<string | null>(null);
  const [probedIdentity, setProbedIdentity] = useState<DirectServerIdentity | null>(null);
  const [probedServerUrl, setProbedServerUrl] = useState<string | null>(null);

  const handledEnrollmentParamRef = useRef<string | null>(null);
  const directActive = Boolean(activeDirect && activeDirectToken);
  const workspaceId = activeWorkspace?.id ?? "<workspace-id>";
  const workspaceRole = activeWorkspace?.role;
  const canEnroll = Boolean(activeWorkspace && (workspaceRole === "owner" || workspaceRole === "editor"));
  const roleCeiling = useMemo<PairingPermission[]>(
    () => (workspaceRole ? ROLE_PERMISSION_CEILING[workspaceRole] : ["read"]),
    [workspaceRole],
  );

  // Load configured pairing issuer when modal opens.
  useEffect(() => {
    if (!connectOpen) return;
    const controller = new AbortController();
    managedApi
      .pairingConfig(controller.signal)
      .then((cfg) => {
        if (cfg?.issuer) setIssuerUrl(cfg.issuer);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [connectOpen]);

  const applyEnrollmentUpdate = useCallback(
    (enrollment: ServerEnrollment) => {
      setActiveEnrollment(enrollment);
      if (enrollment.status !== "pending") {
        setEnrollmentToken(null);
      }
      if (enrollment.status === "awaiting_confirmation") {
        const approved = enrollment.approvedPermissions ?? [];
        const requested = enrollment.requestedPermissions ?? [];
        const ceiling = approved.filter((perm) => roleCeiling.includes(perm));
        const defaults = ceiling.filter((perm) => requested.includes(perm));
        setConfirmPermissions((prev) => {
          const stillValid = prev.filter((perm) => ceiling.includes(perm));
          if (stillValid.length > 0) return stillValid;
          return defaults.length > 0 ? defaults : ceiling;
        });
        setConfirmDisplayName((prev) => prev || enrollment.claimedServerName || enrollment.name || "");
      }
    },
    [roleCeiling],
  );

  const openEnrollmentById = useCallback(
    async (enrollmentId: string) => {
      if (!activeWorkspace) return;
      setConnectTab("enrollment");
      setConnectOpen(true);
      setEnrollmentBusy(true);
      setEnrollmentError(null);
      setEnrollmentNotice(null);
      setEnrollmentToken(null);
      setEnrollmentCommands(null);
      try {
        const { enrollment } = await managedApi.getServerEnrollment(activeWorkspace.id, enrollmentId);
        applyEnrollmentUpdate(enrollment);
      } catch (caught) {
        setEnrollmentError(errorText(caught));
      } finally {
        setEnrollmentBusy(false);
      }
    },
    [activeWorkspace, applyEnrollmentUpdate],
  );

  // Support /servers?enrollment=<id> approval links from local CLI output.
  useEffect(() => {
    if (!enrollmentParam || !activeWorkspace) return;
    if (handledEnrollmentParamRef.current === enrollmentParam) return;
    handledEnrollmentParamRef.current = enrollmentParam;
    void openEnrollmentById(enrollmentParam);
  }, [enrollmentParam, activeWorkspace, openEnrollmentById]);

  const enrollmentExpiresMs = activeEnrollment ? Date.parse(activeEnrollment.expiresAt) : NaN;

  // Live 1s countdown while enrollment is active inside the open modal.
  useEffect(() => {
    if (!connectOpen || !activeEnrollment) return;
    if (activeEnrollment.status !== "pending" && activeEnrollment.status !== "awaiting_confirmation") return;
    if (!Number.isFinite(enrollmentExpiresMs) || enrollmentExpiresMs <= Date.now()) return;
    setNowMs(Date.now());
    const timer = setInterval(() => {
      const current = Date.now();
      setNowMs(current);
      if (current >= enrollmentExpiresMs) {
        clearInterval(timer);
        setActiveEnrollment((prev) =>
          prev && (prev.status === "pending" || prev.status === "awaiting_confirmation")
            ? { ...prev, status: "expired" }
            : prev,
        );
        setEnrollmentToken(null);
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [connectOpen, activeEnrollment?.id, activeEnrollment?.status, enrollmentExpiresMs]);

  // Poll enrollment status every 2s while modal is open and active.
  useEffect(() => {
    if (!connectOpen || !activeWorkspace || !activeEnrollment) return;
    if (activeEnrollment.status !== "pending" && activeEnrollment.status !== "awaiting_confirmation") return;
    if (Number.isFinite(enrollmentExpiresMs) && enrollmentExpiresMs <= Date.now()) return;
    const workspaceIdValue = activeWorkspace.id;
    const enrollmentIdValue = activeEnrollment.id;
    let stopped = false;
    const controller = new AbortController();
    const timer = setInterval(() => {
      if (stopped) return;
      if (Number.isFinite(enrollmentExpiresMs) && Date.now() >= enrollmentExpiresMs) {
        stopped = true;
        clearInterval(timer);
        setActiveEnrollment((prev) =>
          prev && (prev.status === "pending" || prev.status === "awaiting_confirmation")
            ? { ...prev, status: "expired" }
            : prev,
        );
        setEnrollmentToken(null);
        return;
      }
      managedApi
        .getServerEnrollment(workspaceIdValue, enrollmentIdValue, controller.signal)
        .then(({ enrollment }) => {
          if (stopped) return;
          applyEnrollmentUpdate(enrollment);
          if (["connected", "cancelled", "expired"].includes(enrollment.status)) {
            stopped = true;
            clearInterval(timer);
          }
        })
        .catch((caught) => {
          if (stopped || (caught instanceof DOMException && caught.name === "AbortError")) return;
          if (caught instanceof ApiError && caught.status >= 400 && caught.status < 500) {
            stopped = true;
            clearInterval(timer);
            setEnrollmentError(caught.message);
          }
        });
    }, 2000);
    return () => {
      stopped = true;
      clearInterval(timer);
      controller.abort();
    };
  }, [connectOpen, activeWorkspace?.id, activeEnrollment?.id, activeEnrollment?.status, enrollmentExpiresMs, applyEnrollmentUpdate]);

  const resetEnrollmentView = () => {
    setActiveEnrollment(null);
    setEnrollmentToken(null);
    setEnrollmentCommands(null);
    setEnrollmentError(null);
    setEnrollmentNotice(null);
    setConfirmPermissions([]);
    setConfirmDisplayName("");
  };

  const openConnect = () => {
    setError(null);
    setEnrollmentError(null);
    setEnrollmentNotice(null);
    setProbeError(null);
    setConnectTab("enrollment");
    setConnectOpen(true);
  };

  const closeConnect = () => {
    if (busy || enrollmentBusy) return;
    setConnectOpen(false);
    setEnrollmentToken(null);
  };

  const toggleRequestedPermission = (permission: PairingPermission) => {
    if (!roleCeiling.includes(permission)) return;
    setRequestedPermissions((current) => {
      if (current.includes(permission)) {
        const next = current.filter((item) => item !== permission);
        return next.length > 0 ? next : current;
      }
      return ALL_PERMISSIONS.filter((item) => item === permission || current.includes(item));
    });
  };

  const toggleConfirmPermission = (permission: PairingPermission) => {
    const allowed = activeEnrollment
      ? activeEnrollment.approvedPermissions.filter((item) => roleCeiling.includes(item))
      : roleCeiling;
    if (!allowed.includes(permission)) return;
    setConfirmPermissions((current) => {
      if (current.includes(permission)) {
        const next = current.filter((item) => item !== permission);
        return next.length > 0 ? next : current;
      }
      return ALL_PERMISSIONS.filter((item) => item === permission || current.includes(item));
    });
  };

  const startEnrollment = async (options: { expectedServerUrl?: string | null; displayName?: string } = {}) => {
    if (!activeWorkspace) return;
    setEnrollmentBusy(true);
    setEnrollmentError(null);
    setEnrollmentNotice(null);
    try {
      const permissions = requestedPermissions.filter((item) => roleCeiling.includes(item));
      if (permissions.length === 0) {
        throw new Error("Select at least one permission to request.");
      }
      const normalizedExpected = options.expectedServerUrl ? normalizeServerUrl(options.expectedServerUrl) : null;
      const result = await managedApi.createServerEnrollment(activeWorkspace.id, {
        ...(options.displayName?.trim() ? { name: options.displayName.trim().slice(0, 120) } : name.trim() ? { name: name.trim().slice(0, 120) } : {}),
        ...(normalizedExpected ? { expectedServerUrl: normalizedExpected } : {}),
        requestedPermissions: permissions,
      });
      setNowMs(Date.now());
      setActiveEnrollment(result.enrollment);
      setEnrollmentToken(result.token);
      setEnrollmentCommands(result.commands);
      setConfirmDisplayName(result.enrollment.name);
      setConfirmPermissions([]);
      setConnectTab("enrollment");
    } catch (caught) {
      setEnrollmentError(errorText(caught));
    } finally {
      setEnrollmentBusy(false);
    }
  };

  const regenerateEnrollment = async () => {
    const previous = activeEnrollment;
    if (!activeWorkspace) return;
    if (previous && (previous.status === "pending" || previous.status === "awaiting_confirmation")) {
      await managedApi.cancelServerEnrollment(activeWorkspace.id, previous.id).catch(() => undefined);
    }
    await startEnrollment({
      expectedServerUrl: previous?.expectedServerUrl ?? null,
      displayName: previous?.name,
    });
  };

  const cancelEnrollment = async () => {
    if (!activeWorkspace || !activeEnrollment) return;
    setEnrollmentBusy(true);
    setEnrollmentError(null);
    try {
      const { enrollment } = await managedApi.cancelServerEnrollment(activeWorkspace.id, activeEnrollment.id);
      setActiveEnrollment(enrollment);
      setEnrollmentToken(null);
      setEnrollmentCommands(null);
      setEnrollmentNotice("Enrollment cancelled.");
    } catch (caught) {
      setEnrollmentError(errorText(caught));
    } finally {
      setEnrollmentBusy(false);
    }
  };

  const confirmEnrollmentConnection = async () => {
    if (!activeEnrollment) return;
    setEnrollmentBusy(true);
    setEnrollmentError(null);
    setEnrollmentNotice(null);
    try {
      const allowed = activeEnrollment.approvedPermissions.filter((item) => roleCeiling.includes(item));
      const selected = confirmPermissions.filter((item) => allowed.includes(item));
      const permissions = selected.length > 0 ? selected : allowed;
      await connectEnrollment({
        enrollmentId: activeEnrollment.id,
        name: confirmDisplayName.trim() || activeEnrollment.claimedServerName || activeEnrollment.name,
        permissions,
        expectedServerUrl: activeEnrollment.expectedServerUrl,
      });
      setEnrollmentToken(null);
      setConnectOpen(false);
      navigate("/direct");
    } catch (caught) {
      setEnrollmentError(caught instanceof DirectError || caught instanceof Error ? caught.message : String(caught));
    } finally {
      setEnrollmentBusy(false);
    }
  };

  const probeExistingServer = async (event: FormEvent) => {
    event.preventDefault();
    setProbeBusy(true);
    setProbeError(null);
    setProbedIdentity(null);
    setProbedServerUrl(null);
    try {
      const normalized = normalizeServerUrl(probeUrl);
      const identity = await probeDirectServerIdentity(normalized);
      setProbedIdentity(identity);
      setProbedServerUrl(normalized);
      setBaseUrl(normalized);
    } catch (caught) {
      setProbeError(caught instanceof DirectError || caught instanceof Error ? caught.message : String(caught));
    } finally {
      setProbeBusy(false);
    }
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      normalizeServerUrl(baseUrl);
      await connectDirect({ name: name.trim() || undefined, baseUrl, code });
      setConnectOpen(false);
      navigate("/direct");
    } catch (caught) {
      setError(caught instanceof DirectError || caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  };

  const renderEnrollmentStatus = () => {
    if (!activeEnrollment) return null;
    const isExpired =
      activeEnrollment.status === "expired"
      || ((activeEnrollment.status === "pending" || activeEnrollment.status === "awaiting_confirmation")
        && Number.isFinite(enrollmentExpiresMs)
        && enrollmentExpiresMs <= nowMs);
    const displayStatus = isExpired ? "expired" : activeEnrollment.status;
    const countdown = formatCountdown(activeEnrollment.expiresAt, nowMs);
    const allowedConfirmPermissions = activeEnrollment.approvedPermissions.filter((item) => roleCeiling.includes(item));

    if (displayStatus === "connected") {
      return (
        <div className="stack">
          <Notice tone="success">
            This enrollment is connected{activeEnrollment.claimedServerName ? ` to ${activeEnrollment.claimedServerName}` : ""}.
          </Notice>
          <div className="modal-actions">
            <Button type="button" variant="outline" onClick={resetEnrollmentView}>
              Connect another server
            </Button>
            <Button type="button" onClick={closeConnect}>
              Close
            </Button>
          </div>
        </div>
      );
    }

    if (displayStatus === "cancelled" || displayStatus === "expired") {
      return (
        <div className="stack">
          <Notice tone={displayStatus === "cancelled" ? "info" : "warning"}>
            {displayStatus === "cancelled"
              ? "This enrollment was cancelled. Generate a new setup command to connect a server."
              : "This enrollment token has expired (5-minute limit). Generate a new setup command to try again."}
          </Notice>
          <div className="modal-actions">
            <Button type="button" variant="outline" onClick={closeConnect}>
              Close
            </Button>
            {canEnroll ? (
              <Button type="button" onClick={() => void startEnrollment({ expectedServerUrl: activeEnrollment.expectedServerUrl })} disabled={enrollmentBusy}>
                Generate new setup command
              </Button>
            ) : null}
          </div>
        </div>
      );
    }

    if (displayStatus === "awaiting_confirmation") {
      return (
        <div className="stack">
          <Notice tone="success">
            A server claimed this enrollment. Verify its identity below before granting access.
          </Notice>
          <Card className="p-3">
            <dl className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div>
                <dt className="muted small">Server URL</dt>
                <dd><code className="direct-url">{activeEnrollment.claimedServerUrl ?? "—"}</code></dd>
              </div>
              <div>
                <dt className="muted small">Server ID</dt>
                <dd><code>{activeEnrollment.claimedServerId ?? "—"}</code></dd>
              </div>
              <div>
                <dt className="muted small">Server name</dt>
                <dd><strong>{activeEnrollment.claimedServerName ?? activeEnrollment.name}</strong></dd>
              </div>
              <div>
                <dt className="muted small">Key thumbprint</dt>
                <dd><code>{activeEnrollment.claimedServerKeyThumbprint ?? "—"}</code></dd>
              </div>
              <div>
                <dt className="muted small">Product</dt>
                <dd><Badge variant="secondary">Spectra</Badge></dd>
              </div>
              <div>
                <dt className="muted small">Workspace</dt>
                <dd>{activeWorkspace?.name ?? activeEnrollment.workspaceId}</dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="muted small">Expires in</dt>
                <dd>{countdown}</dd>
              </div>
            </dl>
          </Card>
          <div className="field">
            <Label htmlFor="enroll-confirm-name">Connection display name</Label>
            <Input
              id="enroll-confirm-name"
              type="text"
              value={confirmDisplayName}
              onChange={(event) => setConfirmDisplayName(event.target.value)}
              maxLength={80}
            />
          </div>
          <div className="field">
            <Label>Granted permissions</Label>
            <div className="flex flex-wrap gap-3">
              {ALL_PERMISSIONS.map((permission) => {
                const allowed = allowedConfirmPermissions.includes(permission);
                const checked = confirmPermissions.includes(permission);
                return (
                  <label key={permission} className={`flex items-center gap-1.5 text-sm ${allowed ? "" : "muted"}`}>
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={!allowed || enrollmentBusy}
                      onChange={() => toggleConfirmPermission(permission)}
                    />
                    <span>{permission}</span>
                  </label>
                );
              })}
            </div>
            <small className="muted">
              Limited to both the server-approved ceiling ({activeEnrollment.approvedPermissions.join(", ")}) and your {workspaceRole ?? "workspace"} role.
            </small>
          </div>
          <div className="modal-actions">
            <Button type="button" variant="outline" onClick={() => void cancelEnrollment()} disabled={enrollmentBusy}>
              Cancel
            </Button>
            <Button
              type="button"
              onClick={() => void confirmEnrollmentConnection()}
              disabled={enrollmentBusy || allowedConfirmPermissions.length === 0}
            >
              {enrollmentBusy ? "Connecting…" : "Confirm connection"}
            </Button>
          </div>
        </div>
      );
    }

    return (
      <div className="stack">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <StatusPill status={displayStatus} />
            <span className="small muted">Waiting for server claim…</span>
          </div>
          <span className="small">
            Expires in <strong>{countdown}</strong>
          </span>
        </div>
        {enrollmentToken ? (
          <>
            <CopyField label="enrollment token (one-time, 5 min TTL)" value={enrollmentToken} />
            {enrollmentCommands ? (
              <div className="stack">
                <CopyCommandBlock label="1. Export token without putting it in CLI arguments or history:" code={enrollmentCommands.env} />
                <CopyCommandBlock label="2a. Run via CLI (stdin):" code={enrollmentCommands.cli} />
                <CopyCommandBlock label="2b. Run via Docker (stdin):" code={enrollmentCommands.docker} />
              </div>
            ) : null}
          </>
        ) : (
          <Notice tone="info">
            The one-time enrollment token is only displayed immediately after generation. Regenerate the setup command if you need a fresh token.
          </Notice>
        )}
        <p className="muted small">
          Issuer: <code>{activeEnrollment.issuer}</code> · Workspace: <strong>{activeWorkspace?.name ?? activeEnrollment.workspaceId}</strong> · Requested permissions: <code>{activeEnrollment.requestedPermissions.join(", ")}</code>
          {activeEnrollment.expectedServerUrl ? (
            <>
              {" "}· Bound URL: <code>{activeEnrollment.expectedServerUrl}</code>
            </>
          ) : null}
        </p>
        <div className="modal-actions">
          <Button type="button" variant="outline" onClick={() => void cancelEnrollment()} disabled={enrollmentBusy}>
            Cancel enrollment
          </Button>
          <Button type="button" variant="outline" onClick={() => void regenerateEnrollment()} disabled={enrollmentBusy}>
            Regenerate command
          </Button>
          <Button type="button" variant="ghost" onClick={closeConnect} disabled={enrollmentBusy}>
            Close
          </Button>
        </div>
      </div>
    );
  };

  const content = (
    <>
      <header className="page-head">
        <div>
          <h1>Servers</h1>
          <p className="muted">Connect self-hosted evaluation servers.</p>
        </div>
        {directConnections.length > 0 ? (
          <div className="page-actions">
            <Button type="button" size="sm" onClick={openConnect}>
              Connect server
            </Button>
          </div>
        ) : null}
      </header>

      {enrollmentParam && unauthenticated ? (
        <Notice tone="warning">
          Sign in to your Spectra workspace to review and approve enrollment <code>{enrollmentParam}</code>.{" "}
          <Link to="/login">Sign in</Link>
        </Notice>
      ) : null}
      {revoked ? (
        <Notice tone="warning">
          {directRevoked
            ? "This pairing was revoked or is no longer valid. Pair the server again with a new one-time code."
            : "Your Spectra session needs sign-in to renew the paired server. Sign in and connect the saved pairing again."}
        </Notice>
      ) : null}
      {pairingRevoked ? <Notice tone="success">{directNotice?.text ?? "Pairing revoked on both sides."}</Notice> : null}
      {directNotice && directNotice.tone !== "success" ? <Notice tone={directNotice.tone}>{directNotice.text}</Notice> : null}
      {directActive && activeDirect ? (
        <Notice tone="success">
          Direct workspace active: <strong>{activeDirect.name}</strong> at <code>{activeDirect.baseUrl}</code>.{" "}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              disconnectDirect();
            }}
          >
            Disconnect
          </Button>
        </Notice>
      ) : null}

      {directConnections.length === 0 ? (
        <EmptyState title="No servers connected">
          <div className="empty-actions">
            <Button type="button" onClick={openConnect}>
              Connect server
            </Button>
          </div>
        </EmptyState>
      ) : (
        <ul className="connection-list">
          {directConnections.map((connection) => (
            <SavedConnectionRow key={connection.id} connection={connection} />
          ))}
        </ul>
      )}

      {connectOpen ? (
        <Modal title="Connect server" onClose={closeConnect} wide>
          <Tabs value={connectTab} onValueChange={(value) => setConnectTab(value as "enrollment" | "existing" | "pairing")}>
            <TabsList aria-label="Connection mode">
              <TabsTrigger value="enrollment">Setup command</TabsTrigger>
              <TabsTrigger value="existing">Existing server</TabsTrigger>
              <TabsTrigger value="pairing">Pairing code</TabsTrigger>
            </TabsList>

            <TabsContent value="enrollment">
              <div className="stack">
                {enrollmentError ? <Notice tone="error">{enrollmentError}</Notice> : null}
                {enrollmentNotice ? <Notice tone="info">{enrollmentNotice}</Notice> : null}
                {!canEnroll ? (
                  <Notice tone="warning">
                    {unauthenticated
                      ? "Sign in with an editor or owner account to generate an enrollment command, or use a one-time pairing code."
                      : `Your workspace role (${workspaceRole ?? "viewer"}) cannot enroll servers. Ask an editor or owner, or use the Pairing code tab.`}
                  </Notice>
                ) : activeEnrollment ? (
                  renderEnrollmentStatus()
                ) : (
                  <form
                    className="form-stack"
                    onSubmit={(event) => {
                      event.preventDefault();
                      void startEnrollment();
                    }}
                  >
                    <div className="field">
                      <Label htmlFor="enroll-display-name">Display name (optional)</Label>
                      <Input
                        id="enroll-display-name"
                        type="text"
                        value={name}
                        onChange={(event) => setName(event.target.value)}
                        placeholder="Lab evals server"
                        maxLength={80}
                      />
                    </div>
                    <Card className="p-3">
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <div>
                          <div className="muted small">Workspace</div>
                          <strong>{activeWorkspace?.name ?? "—"}</strong>{" "}
                          <code className="muted small">{workspaceId}</code>
                        </div>
                        <div>
                          <div className="muted small">Issuer</div>
                          <code>{issuerUrl}</code>
                        </div>
                      </div>
                    </Card>
                    <div className="field">
                      <Label>Requested permissions</Label>
                      <div className="flex flex-wrap gap-3">
                        {ALL_PERMISSIONS.map((permission) => {
                          const allowed = roleCeiling.includes(permission);
                          return (
                            <label key={permission} className={`flex items-center gap-1.5 text-sm ${allowed ? "" : "muted"}`}>
                              <input
                                type="checkbox"
                                checked={requestedPermissions.includes(permission)}
                                disabled={!allowed || enrollmentBusy}
                                onChange={() => toggleRequestedPermission(permission)}
                              />
                              <span>{permission}</span>
                            </label>
                          );
                        })}
                      </div>
                      <small className="muted">
                        Generates a 5-minute single-use enrollment token (<code>spe_…</code>). Effective access is capped by both the server and your role.
                      </small>
                    </div>
                    <div className="modal-actions">
                      <Button type="button" variant="outline" onClick={closeConnect} disabled={enrollmentBusy}>
                        Cancel
                      </Button>
                      <Button type="submit" disabled={enrollmentBusy || requestedPermissions.length === 0}>
                        {enrollmentBusy ? "Generating…" : "Generate setup command"}
                      </Button>
                    </div>
                  </form>
                )}
              </div>
            </TabsContent>

            <TabsContent value="existing">
              <div className="stack">
                {probeError ? <Notice tone="error">{probeError}</Notice> : null}
                {enrollmentError ? <Notice tone="error">{enrollmentError}</Notice> : null}
                <form className="form-stack" onSubmit={(event) => void probeExistingServer(event)}>
                  <div className="field">
                    <Label htmlFor="existing-server-url">Server URL</Label>
                    <Input
                      id="existing-server-url"
                      type="url"
                      className="mono"
                      value={probeUrl}
                      onChange={(event) => setProbeUrl(event.target.value)}
                      required
                      placeholder="http://127.0.0.1:4320"
                    />
                    <small className="muted">
                      Your browser probes <code>GET /api/pairing/identity</code> directly on this URL.
                    </small>
                  </div>
                  <div className="modal-actions">
                    <Button type="button" variant="outline" onClick={closeConnect} disabled={probeBusy || enrollmentBusy}>
                      Cancel
                    </Button>
                    <Button type="submit" disabled={probeBusy || !probeUrl.trim()}>
                      {probeBusy ? "Probing…" : "Probe server"}
                    </Button>
                  </div>
                </form>

                {probedIdentity ? (
                  <div className="stack">
                    <Card className="p-3">
                      <div className="stack">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <strong>{probedIdentity.serverName || probedIdentity.serverId || "Spectra evaluation server"}</strong>
                          <Badge variant={probedIdentity.enrollmentSupported ? "secondary" : "outline"}>
                            {probedIdentity.enrollmentSupported ? "Enrollment supported" : "Pairing code only"}
                          </Badge>
                        </div>
                        <dl className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          <div>
                            <dt className="muted small">Server ID</dt>
                            <dd><code>{probedIdentity.serverId ?? "Created on first enroll"}</code></dd>
                          </div>
                          <div>
                            <dt className="muted small">Server URL</dt>
                            <dd><code className="direct-url">{probedServerUrl ?? probedIdentity.serverUrl ?? "—"}</code></dd>
                          </div>
                          <div>
                            <dt className="muted small">Key thumbprint</dt>
                            <dd><code>{probedIdentity.keyThumbprint ? `${probedIdentity.keyThumbprint.slice(0, 16)}…` : "—"}</code></dd>
                          </div>
                          <div>
                            <dt className="muted small">Enrollment protocol</dt>
                            <dd>{probedIdentity.enrollmentProtocolVersion ?? "Not supported"}</dd>
                          </div>
                          {Array.isArray(probedIdentity.modes) && probedIdentity.modes.length > 0 ? (
                            <div>
                              <dt className="muted small">Modes</dt>
                              <dd>{probedIdentity.modes.join(", ")}</dd>
                            </div>
                          ) : null}
                          {Array.isArray(probedIdentity.permissions) && probedIdentity.permissions.length > 0 ? (
                            <div>
                              <dt className="muted small">Permissions</dt>
                              <dd>{probedIdentity.permissions.join(", ")}</dd>
                            </div>
                          ) : null}
                        </dl>
                      </div>
                    </Card>
                    {probedIdentity.enrollmentSupported ? (
                      canEnroll ? (
                        <div className="modal-actions">
                          <Button
                            type="button"
                            onClick={() =>
                              void startEnrollment({
                                expectedServerUrl: probedServerUrl ?? probedIdentity.serverUrl ?? probeUrl,
                                displayName: probedIdentity.serverName,
                              })
                            }
                            disabled={enrollmentBusy}
                          >
                            {enrollmentBusy ? "Generating…" : "Generate bound setup command"}
                          </Button>
                        </div>
                      ) : (
                        <Notice tone="warning">
                          Editor or owner access is required to generate an enrollment command.
                        </Notice>
                      )
                    ) : (
                      <div className="stack">
                        <Notice tone="warning">
                          This server does not advertise cloud-initiated enrollment support. Use a one-time pairing code instead.
                        </Notice>
                        <div className="modal-actions">
                          <Button
                            type="button"
                            onClick={() => {
                              if (probedServerUrl) setBaseUrl(probedServerUrl);
                              setConnectTab("pairing");
                            }}
                          >
                            Use Pairing code
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                ) : null}
              </div>
            </TabsContent>

            <TabsContent value="pairing">
              <div className="stack">
                {error ? <Notice tone="error">{error}</Notice> : null}
                <form className="form-stack" onSubmit={submit}>
                  <div className="field">
                    <Label htmlFor="server-display-name">Display name (optional)</Label>
                    <Input
                      id="server-display-name"
                      type="text"
                      value={name}
                      onChange={(event) => setName(event.target.value)}
                      placeholder="Lab evals server"
                      maxLength={80}
                    />
                  </div>
                  <div className="field">
                    <Label htmlFor="server-url">Server URL</Label>
                    <Input
                      id="server-url"
                      type="url"
                      className="mono"
                      value={baseUrl}
                      onChange={(event) => setBaseUrl(event.target.value)}
                      required
                      placeholder="http://127.0.0.1:4320"
                    />
                    <small className="muted">Use HTTPS for remote servers. Loopback HTTP is allowed for local development.</small>
                  </div>
                  <div className="field">
                    <Label htmlFor="server-pairing-code">Pairing code</Label>
                    <Input
                      id="server-pairing-code"
                      type="password"
                      autoComplete="off"
                      value={code}
                      onChange={(event) => setCode(event.target.value)}
                      required
                      placeholder="spc_…"
                    />
                    <small className="muted">
                      One-time code from <code>evals pairing init</code>.
                    </small>
                  </div>
                  <Disclosure className="min-w-0" summary={<strong>Setup help</strong>}>
                    <div className="stack gap-3.5">
                      <CodeBlock
                        copyable={false}
                        code={`# Evaluation server data root: ./spectra-workspace
EVALS_CORS_ORIGINS=${issuerUrl} \\
node packages/cli/dist/cli.js serve --data-dir ./spectra-workspace --port 4320

# In another terminal: approve the exact issuer, workspace and local ceiling
node packages/cli/dist/cli.js pairing init \\
  --issuer ${issuerUrl} \\
  --workspace ${workspaceId} \\
  --permissions read,run \\
  --data-dir ./spectra-workspace`}
                      />
                      <p className="muted small">The command prints a one-time code. The server needs no tunnel and no static console token.</p>
                      <div className="help-grid">
                        <div>
                          <h3>Pairing</h3>
                          <p className="muted small">
                            Each code expires and works once. The evaluation server verifies Spectra&apos;s short-lived ES256 tokens against its pinned issuer, exact workspace and server identity, then enforces the local permission ceiling.
                          </p>
                        </div>
                        <div>
                          <h3>DPoP &amp; storage</h3>
                          <p className="muted small">
                            Requests carry a per-request DPoP proof signed by a non-extractable browser key. Refreshing or signing back in renews access without pasting a key; logout and server switches clear memory. Pairings are revoked on both sides manually or from <code>evals pairing revoke</code>.
                          </p>
                        </div>
                        <div>
                          <h3>CORS</h3>
                          <p className="muted small">
                            Add this page&apos;s origin to <code>EVALS_CORS_ORIGINS</code> (comma-separated). A CORS failure is reported as “could not reach the server”.
                          </p>
                        </div>
                        <div>
                          <h3>SDK keys</h3>
                          <p className="muted small">
                            <code>EVALS_API_TOKEN</code> remains for standalone SDK and CLI clients. The browser console no longer accepts static server API tokens; legacy saved console metadata is purged and requires pairing.
                          </p>
                        </div>
                      </div>
                    </div>
                  </Disclosure>
                  <div className="modal-actions">
                    <Button type="button" variant="outline" onClick={closeConnect} disabled={busy}>
                      Cancel
                    </Button>
                    <Button type="submit" disabled={busy}>
                      {busy ? "Connecting…" : "Connect server"}
                    </Button>
                  </div>
                </form>
              </div>
            </TabsContent>
          </Tabs>
        </Modal>
      ) : null}
    </>
  );

  if (embedded) {
    return <div className="page">{content}</div>;
  }

  return (
    <div className="servers-page">
      <header className="servers-nav">
        <Link to={directActive ? "/direct" : unauthenticated ? "/" : "/overview"} className="sidebar-brand">
          <BrandLockup
            product="spectra"
            size={24}
            byline="by KasiTek"
            className="brand"
            markClassName="spectra-mark"
            nameClassName="brand-name"
            bylineClassName="brand-by"
          />
        </Link>
        <nav className="landing-nav-actions" aria-label="Spectra navigation">
          {directActive ? (
            <Button asChild size="sm">
              <Link to="/direct">Open direct workspace</Link>
            </Button>
          ) : null}
          {unauthenticated ? (
            <Button asChild variant="ghost">
              <Link to="/login">Hosted sign in</Link>
            </Button>
          ) : (
            <Button asChild variant="ghost">
              <Link to="/overview">Hosted workspace</Link>
            </Button>
          )}
        </nav>
      </header>

      <main className="servers-main">
        <div className="page">{content}</div>
      </main>
    </div>
  );
}
