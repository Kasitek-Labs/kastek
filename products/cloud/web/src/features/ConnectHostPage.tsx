import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Button } from "@kasitek-labs/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
} from "@kasitek-labs/ui/card";
import { Checkbox } from "@kasitek-labs/ui/checkbox";
import { CodeBlock } from "@kasitek-labs/ui/code";
import {
  DescriptionList,
  DescriptionListItem,
} from "@kasitek-labs/ui/description-list";
import { Field, FieldGroup, PasswordField, TextField } from "@kasitek-labs/ui/fields";
import { Loading, Notice, StatusPill } from "@kasitek-labs/ui/feedback";
import { Icon } from "@kasitek-labs/ui/icons";
import { Label } from "@kasitek-labs/ui/label";
import {
  PageHeader,
  PageHeaderActions,
  PageHeaderContent,
  PageHeaderTitle,
} from "@kasitek-labs/ui/page-header";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@kasitek-labs/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@kasitek-labs/ui/tabs";
import { docsHelpUrl } from "@kasitek-labs/docs-help";
import { CloudApiError, cloudApi, errorMessage } from "@/app/api";
import { getDeviceId } from "@/app/nexusTransport";
import {
  normalizeEndpointInput,
  routingModeForEndpoint,
  validateEndpointForRouting,
} from "@/app/hostVerification";
import {
  activateAgentServerEnrollment,
  cloudAbsoluteUrl,
  completeAgentServerPairing,
  createDpopKey,
  createDpopProof,
  discoverLocalAgentServer,
  errorMessageForPairing,
  inspectAgentServerPairing,
} from "@/app/nexusPairing";
import type {
  DiscoverHostResponse,
  HostEnrollmentPreset,
  HostEnrollmentView,
} from "@/app/pairingTypes";
import { useCloud } from "@/app/session";

type ConnectMode = "setup" | "existing" | "code";

const POLL_INTERVAL_MS = 2_000;
const PRESET_OPTIONS: Array<{ value: HostEnrollmentPreset; label: string; hint: string }> = [
  { value: "readonly", label: "Read-only", hint: "Inspect agents, sessions, runs, tools, knowledge and memory." },
  { value: "operator", label: "Operator", hint: "Run and manage sessions, approvals, knowledge and memory." },
  { value: "full", label: "Full", hint: "All supported Nexus permissions including authoring and provider management." },
];

function isTerminalStatus(status: HostEnrollmentView["status"]): boolean {
  return status === "connected" || status === "cancelled" || status === "expired" || status === "failed";
}

function formatRemaining(expiresAt: string, nowMs: number): string {
  const remainingMs = Math.max(0, Date.parse(expiresAt) - nowMs);
  const totalSeconds = Math.ceil(remainingMs / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

function defaultSelectedPermissions(enrollment: HostEnrollmentView): string[] {
  const approved = new Set(enrollment.approvedPermissions);
  return enrollment.requestedPermissions.filter((entry) => approved.has(entry));
}

function permissionInputId(permission: string): string {
  return `connect-permission-${permission.replace(/[^a-zA-Z0-9_-]/g, "-")}`;
}

function friendlyEnrollmentError(cause: unknown): string {
  if (cause instanceof CloudApiError) {
    switch (cause.code) {
      case "ENROLLMENT_EXPIRED":
        return "This enrollment token expired. Generate a new setup command to try again.";
      case "ENROLLMENT_CANCELLED":
        return "This enrollment was cancelled. Generate a new setup command to continue.";
      case "ENROLLMENT_ALREADY_COMPLETED":
        return "This enrollment has already been completed.";
      case "ENROLLMENT_ALREADY_CLAIMED":
        return "This enrollment token was already claimed by another server. Generate a new setup command.";
      case "PERMISSION_CEILING_EXCEEDED":
        return "Selected permissions exceed what the server approved locally.";
      case "NO_PAIRING_PERMISSIONS":
        return "No permissions remain after applying the server ceiling and workspace role.";
      case "INVALID_HOST_CONFIG":
        return cause.message || "Enter a valid server URL (HTTPS for remote servers, loopback for local).";
      case "PRODUCT_MISMATCH":
        return "That endpoint is not a Nexus Agent Server.";
      case "HOST_UNREACHABLE":
      case "SERVER_UNREACHABLE":
        return "Could not reach the server. Check that it is running and reachable, then retry.";
      default:
        return cause.message;
    }
  }
  return errorMessageForPairing(cause) || errorMessage(cause);
}

export function ConnectHostPage() {
  const { activeWorkspace } = useCloud();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryEnrollmentId = searchParams.get("enrollment");

  const [mode, setMode] = useState<ConnectMode>(() => (queryEnrollmentId ? "setup" : "setup"));
  const [name, setName] = useState(() => searchParams.get("name") ?? "");
  const [endpointUrl, setEndpointUrl] = useState(
    () => searchParams.get("endpoint") ?? (queryEnrollmentId ? "" : "http://127.0.0.1:4301"),
  );
  const [expectedServerUrl, setExpectedServerUrl] = useState(() => searchParams.get("endpoint") ?? "");
  const [preset, setPreset] = useState<HostEnrollmentPreset>("operator");
  const [pairingCode, setPairingCode] = useState("");

  const [enrollment, setEnrollment] = useState<HostEnrollmentView | null>(null);
  const [commands, setCommands] = useState<{ docker: string; cli: string; env: string } | null>(null);
  const [selectedPermissions, setSelectedPermissions] = useState<string[]>([]);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [discovery, setDiscovery] = useState<DiscoverHostResponse | null>(null);

  const [loadingEnrollment, setLoadingEnrollment] = useState(false);
  const [discovering, setDiscovering] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const pollStopRef = useRef(false);
  const syncedEnrollmentRef = useRef<string | null>(null);

  const issuerLabel = useMemo(() => {
    if (enrollment?.issuer) return enrollment.issuer;
    if (typeof window !== "undefined") return window.location.origin;
    return "";
  }, [enrollment?.issuer]);

  useEffect(() => {
    setError(null);
  }, [mode, endpointUrl, pairingCode, name, expectedServerUrl, preset]);

  // Load enrollment referenced by ?enrollment=<id>.
  useEffect(() => {
    if (!activeWorkspace || !queryEnrollmentId) return;
    if (enrollment?.id === queryEnrollmentId) return;
    let cancelled = false;
    setMode("setup");
    setLoadingEnrollment(true);
    setError(null);
    cloudApi
      .getHostEnrollment(activeWorkspace.id, queryEnrollmentId)
      .then((result) => {
        if (cancelled) return;
        setEnrollment(result.enrollment);
        setName(result.enrollment.name);
        setCommands(null);
        pollStopRef.current = isTerminalStatus(result.enrollment.status);
        if (result.enrollment.status === "awaiting_confirmation") {
          setSelectedPermissions(defaultSelectedPermissions(result.enrollment));
          syncedEnrollmentRef.current = result.enrollment.id;
        }
      })
      .catch((cause) => {
        if (cancelled) return;
        setError(friendlyEnrollmentError(cause));
      })
      .finally(() => {
        if (!cancelled) setLoadingEnrollment(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeWorkspace, queryEnrollmentId, enrollment?.id]);

  // Countdown tick while enrollment is active.
  useEffect(() => {
    if (!enrollment || isTerminalStatus(enrollment.status)) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, [enrollment]);

  // Poll every 2s while enrollment is pending or awaiting_confirmation; stop immediately on terminal status or unmount.
  useEffect(() => {
    if (!activeWorkspace || !enrollment || isTerminalStatus(enrollment.status)) return;
    pollStopRef.current = false;
    let cancelled = false;
    const interval = window.setInterval(() => {
      if (cancelled || pollStopRef.current) {
        window.clearInterval(interval);
        return;
      }
      void cloudApi
        .getHostEnrollment(activeWorkspace.id, enrollment.id)
        .then((result) => {
          if (cancelled) return;
          const next = result.enrollment;
          setEnrollment(next);
          if (next.status === "awaiting_confirmation" && syncedEnrollmentRef.current !== next.id) {
            syncedEnrollmentRef.current = next.id;
            setSelectedPermissions(defaultSelectedPermissions(next));
          }
          if (isTerminalStatus(next.status)) {
            pollStopRef.current = true;
            window.clearInterval(interval);
          }
        })
        .catch((cause) => {
          if (cancelled) return;
          if (cause instanceof CloudApiError && [401, 403, 404, 409, 410].includes(cause.status)) {
            pollStopRef.current = true;
            window.clearInterval(interval);
          }
          setError(friendlyEnrollmentError(cause));
        });
    }, POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [activeWorkspace, enrollment?.id, enrollment?.status]);

  const clearEnrollmentQuery = () => {
    if (!searchParams.has("enrollment")) return;
    const next = new URLSearchParams(searchParams);
    next.delete("enrollment");
    setSearchParams(next, { replace: true });
  };

  const resetEnrollmentView = () => {
    pollStopRef.current = true;
    syncedEnrollmentRef.current = null;
    setEnrollment(null);
    setCommands(null);
    setSelectedPermissions([]);
    setCopiedKey(null);
    setError(null);
    clearEnrollmentQuery();
  };

  const startEnrollment = async (options?: { serverUrl?: string }) => {
    if (!activeWorkspace) return;
    setSubmitting(true);
    setError(null);
    try {
      let normalizedExpected: string | undefined;
      let routingMode: "direct" | "proxy" | undefined;
      const rawServer = (options?.serverUrl ?? expectedServerUrl).trim();
      if (rawServer) {
        normalizedExpected = normalizeEndpointInput(rawServer);
        routingMode = routingModeForEndpoint(normalizedExpected);
        validateEndpointForRouting(normalizedExpected, routingMode);
      }
      const created = await cloudApi.createHostEnrollment(activeWorkspace.id, {
        name: name.trim() || "Nexus server",
        ...(normalizedExpected ? { expectedServerUrl: normalizedExpected, routingMode } : {}),
        preset,
        deviceId: getDeviceId(),
      });
      pollStopRef.current = false;
      syncedEnrollmentRef.current = null;
      setEnrollment(created.enrollment);
      setCommands(created.commands);
      setSelectedPermissions([]);
      setNowMs(Date.now());
      setMode("setup");
      const next = new URLSearchParams(searchParams);
      next.set("enrollment", created.enrollment.id);
      setSearchParams(next, { replace: true });
    } catch (cause) {
      setError(friendlyEnrollmentError(cause));
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegenerate = async () => {
    if (!activeWorkspace) return;
    const previousUrl = enrollment?.expectedServerUrl ?? expectedServerUrl;
    if (enrollment && !isTerminalStatus(enrollment.status)) {
      await cloudApi.cancelHostEnrollment(activeWorkspace.id, enrollment.id).catch(() => undefined);
    }
    await startEnrollment({ serverUrl: previousUrl });
  };

  const handleCancelEnrollment = async () => {
    if (!activeWorkspace || !enrollment) return;
    setSubmitting(true);
    setError(null);
    try {
      const result = await cloudApi.cancelHostEnrollment(activeWorkspace.id, enrollment.id);
      pollStopRef.current = true;
      setEnrollment(result.enrollment);
      setCommands(null);
    } catch (cause) {
      setError(friendlyEnrollmentError(cause));
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmEnrollment = async () => {
    if (!activeWorkspace || !enrollment) return;
    setSubmitting(true);
    setError(null);
    try {
      const payload = {
        name: name.trim() || enrollment.name,
        selectedPermissions,
        deviceId: getDeviceId(),
      };
      if (enrollment.routingMode === "direct") {
        const key = await createDpopKey();
        const confirmPath = `/api/v1/workspaces/${encodeURIComponent(activeWorkspace.id)}/hosts/enrollments/${encodeURIComponent(enrollment.id)}/confirm`;
        const confirmProof = await createDpopProof(key, {
          method: "POST",
          url: cloudAbsoluteUrl(confirmPath),
        });
        const confirmed = await cloudApi.confirmHostEnrollment(
          activeWorkspace.id,
          enrollment.id,
          payload,
          confirmProof,
        );
        if (confirmed.mode !== "direct") {
          setEnrollment(confirmed.enrollment);
          pollStopRef.current = true;
          navigate(`/settings/connections/${confirmed.host.id}/workspace/overview`);
          return;
        }
        const activated = await activateAgentServerEnrollment({
          activateUrl: confirmed.activateUrl,
          enrollmentId: confirmed.enrollmentId,
          pairingId: confirmed.pairingId,
          grantToken: confirmed.grantToken,
          key,
        });
        const finalizePath = `/api/v1/workspaces/${encodeURIComponent(activeWorkspace.id)}/hosts/enrollments/${encodeURIComponent(enrollment.id)}/finalize`;
        const finalizeProof = await createDpopProof(key, {
          method: "POST",
          url: cloudAbsoluteUrl(finalizePath),
        });
        const finalized = await cloudApi.finalizeHostEnrollment(
          activeWorkspace.id,
          enrollment.id,
          { receipt: activated.receipt },
          finalizeProof,
        );
        pollStopRef.current = true;
        setEnrollment(finalized.enrollment);
        navigate(`/settings/connections/${finalized.host.id}/workspace/overview`);
        return;
      }
      const confirmed = await cloudApi.confirmHostEnrollment(activeWorkspace.id, enrollment.id, payload);
      if (confirmed.mode === "proxy") {
        pollStopRef.current = true;
        setEnrollment(confirmed.enrollment);
        navigate(`/settings/connections/${confirmed.host.id}/workspace/overview`);
        return;
      }
      setError("Server switched to direct browser routing. Retry confirmation to complete enrollment.");
    } catch (cause) {
      setError(friendlyEnrollmentError(cause));
    } finally {
      setSubmitting(false);
    }
  };

  const handleDiscover = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!activeWorkspace) return;
    if (!endpointUrl.trim()) {
      setError("Enter a server URL to check.");
      return;
    }
    setDiscovering(true);
    setDiscovery(null);
    setError(null);
    try {
      const normalized = normalizeEndpointInput(endpointUrl);
      const routingMode = routingModeForEndpoint(normalized);
      validateEndpointForRouting(normalized, routingMode);
      const result =
        routingMode === "direct"
          ? await discoverLocalAgentServer(normalized)
          : await cloudApi.discoverHost(activeWorkspace.id, normalized);
      setDiscovery(result);
      if (!result.reachable) {
        setError("Could not reach the server at that URL. Check that it is running and retry.");
      }
    } catch (cause) {
      setError(friendlyEnrollmentError(cause));
    } finally {
      setDiscovering(false);
    }
  };

  const connectWithCode = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!activeWorkspace) return;
    if (!name.trim() || !endpointUrl.trim() || !pairingCode.trim()) {
      setError("Name, server URL and pairing code are required.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const normalized = normalizeEndpointInput(endpointUrl);
      const routingMode = routingModeForEndpoint(normalized);
      validateEndpointForRouting(normalized, routingMode);
      const code = pairingCode.trim();
      let hostId: string | null = null;
      if (routingMode === "direct") {
        const key = await createDpopKey();
        const inspected = await inspectAgentServerPairing(normalized, code);
        const startPath = `/api/v1/workspaces/${encodeURIComponent(activeWorkspace.id)}/hosts/pairing/start`;
        const proof = await createDpopProof(key, {
          method: "POST",
          url: cloudAbsoluteUrl(startPath),
        });
        const started = await cloudApi.startHostPairing(
          activeWorkspace.id,
          {
            name: name.trim(),
            endpointUrl: normalized,
            routingMode: "direct",
            code,
            deviceId: getDeviceId(),
            serverInfo: inspected.serverInfo,
          },
          proof,
        );
        if (!started.pendingId || !started.grantToken) {
          throw new Error("Nexus did not return a pairing grant.");
        }
        const completed = await completeAgentServerPairing({
          endpointUrl: normalized,
          code,
          grantToken: started.grantToken,
          key,
        });
        const finalized = await cloudApi.finalizeHostPairing(activeWorkspace.id, {
          pendingId: started.pendingId,
          receipt: completed.receipt,
        });
        hostId = finalized.host.id;
      } else {
        const started = await cloudApi.startHostPairing(activeWorkspace.id, {
          name: name.trim(),
          endpointUrl: normalized,
          routingMode: "proxy",
          code,
          deviceId: getDeviceId(),
        });
        hostId = started.host?.id ?? null;
      }
      if (!hostId) throw new Error("Nexus did not return the paired server.");
      navigate(`/settings/connections/${hostId}/workspace/overview`);
    } catch (cause) {
      setError(friendlyEnrollmentError(cause));
    } finally {
      setSubmitting(false);
    }
  };

  const copyText = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((current) => (current === key ? null : current));
      }, 1_800);
    } catch {
      setError("Could not copy to clipboard. Copy the command manually.");
    }
  };

  const togglePermission = (permission: string) => {
    setSelectedPermissions((current) =>
      current.includes(permission)
        ? current.filter((entry) => entry !== permission)
        : [...current, permission],
    );
  };

  const activePresetHint = PRESET_OPTIONS.find((item) => item.value === preset)?.hint;

  const renderCommandBox = (key: string, label: string, value: string) => (
    <div className="connect-code-box">
      <div className="connect-code-head">
        <span>{label}</span>
        <Button
          variant="ghost"
          type="button"
          size="sm"
          onClick={() => void copyText(key, value)}
        >
          <Icon name={copiedKey === key ? "Check" : "Copy"} size={13} />
          {copiedKey === key ? "Copied" : "Copy"}
        </Button>
      </div>
      <CodeBlock code={value} language="bash" />
    </div>
  );

  const renderEnrollmentState = (current: HostEnrollmentView) => {
    if (current.status === "pending") {
      return (
        <div className="cloud-form">
          <div className="connect-status-row">
            <StatusPill status="pending" tone="info" label="Waiting for server" />
            <span>Expires in {formatRemaining(current.expiresAt, nowMs)}</span>
          </div>
          {commands ? (
            <>
              {renderCommandBox("env", "1. Set token (shown once)", commands.env)}
              {renderCommandBox("docker", "2a. Docker", commands.docker)}
              {renderCommandBox("cli", "2b. CLI", commands.cli)}
              <p className="cloud-muted">
                The token is passed through{" "}
                <code className="font-mono">NEXUS_ENROLL_TOKEN</code> and stdin — it is never
                placed in URLs or command arguments.
              </p>
            </>
          ) : (
            <Notice tone="info">
              Enrollment <code className="font-mono">{current.id}</code> is waiting for your
              Nexus server to claim it. For security, the one-time token is shown only when first
              generated.
            </Notice>
          )}
          {error ? (
            <Notice tone="error" role="alert">
              {error}
            </Notice>
          ) : null}
          <div className="connect-actions">
            <Button
              variant="outline"
              type="button"
              onClick={() => void handleCancelEnrollment()}
              disabled={submitting}
            >
              Cancel
            </Button>
            <Button
              variant="default"
              type="button"
              onClick={() => void handleRegenerate()}
              disabled={submitting}
            >
              <Icon name="RefreshCw" size={14} />
              Regenerate
            </Button>
          </div>
        </div>
      );
    }

    if (current.status === "awaiting_confirmation") {
      const selectablePermissions = current.approvedPermissions.filter((permission) =>
        current.requestedPermissions.includes(permission),
      );
      return (
        <div className="cloud-form">
          <div className="connect-status-row">
            <StatusPill status="warning" tone="warning" label="Confirm server" />
            <span>Expires in {formatRemaining(current.expiresAt, nowMs)}</span>
          </div>
          <TextField
            id="enrollment-connection-name"
            label="Connection name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder={current.name}
            maxLength={80}
          />
          <DescriptionList>
            <DescriptionListItem term="Server URL">
              {current.claimedServerOrigin ?? "—"}
            </DescriptionListItem>
            <DescriptionListItem term="Server ID">
              {current.claimedServerId ?? "—"}
            </DescriptionListItem>
            <DescriptionListItem term="Key thumbprint">
              {current.claimedServerKeyThumbprint ?? "—"}
            </DescriptionListItem>
            <DescriptionListItem term="Product">Nexus</DescriptionListItem>
            <DescriptionListItem term="Workspace">
              {current.workspaceName}
            </DescriptionListItem>
            <DescriptionListItem term="Routing mode">
              {current.routingMode === "direct"
                ? "Direct (browser DPoP)"
                : "Proxy (Cloud gateway)"}
            </DescriptionListItem>
          </DescriptionList>
          <FieldGroup
            label="Granted permissions"
            hint="Only permissions approved by both this workspace and the server can be enabled."
            columns={2}
          >
            {selectablePermissions.map((permission) => {
              const inputId = permissionInputId(permission);
              return (
                <div key={permission} className="connect-permission-item">
                  <Checkbox
                    id={inputId}
                    checked={selectedPermissions.includes(permission)}
                    onCheckedChange={() => togglePermission(permission)}
                  />
                  <Label htmlFor={inputId}>{permission}</Label>
                </div>
              );
            })}
          </FieldGroup>
          {error ? (
            <Notice tone="error" role="alert">
              {error}
            </Notice>
          ) : null}
          <div className="connect-actions">
            <Button
              variant="outline"
              type="button"
              onClick={() => void handleCancelEnrollment()}
              disabled={submitting}
            >
              Cancel
            </Button>
            <Button
              variant="default"
              type="button"
              onClick={() => void handleConfirmEnrollment()}
              disabled={submitting || selectedPermissions.length === 0}
              loading={submitting}
              loadingLabel="Connecting…"
            >
              Confirm &amp; connect
            </Button>
          </div>
        </div>
      );
    }

    if (current.status === "connected") {
      return (
        <div className="cloud-form">
          <Notice tone="success">
            {current.name} is connected to {current.workspaceName}.
          </Notice>
          <div className="connect-actions">
            <Button variant="outline" asChild>
              <Link to="/settings/connections">Back to connections</Link>
            </Button>
            {current.hostId ? (
              <Button asChild>
                <Link to={`/settings/connections/${current.hostId}/workspace/overview`}>
                  Open workspace
                </Link>
              </Button>
            ) : (
              <Button variant="default" type="button" onClick={resetEnrollmentView}>
                Connect another
              </Button>
            )}
          </div>
        </div>
      );
    }

    const message =
      current.status === "expired"
        ? "This enrollment token expired before completion."
        : current.status === "cancelled"
          ? "This enrollment was cancelled."
          : current.errorMessage || "This enrollment could not be completed.";
    return (
      <div className="cloud-form">
        <Notice tone="warning" role="alert">
          {message}
        </Notice>
        <div className="connect-actions">
          <Button variant="outline" asChild>
            <Link to="/settings/connections">Back to connections</Link>
          </Button>
          <Button
            variant="default"
            type="button"
            onClick={() => void startEnrollment({ serverUrl: current.expectedServerUrl ?? "" })}
            disabled={submitting}
          >
            Generate new command
          </Button>
        </div>
      </div>
    );
  };

  return (
    <div className="connect-page">
      <Card className="connect-panel">
        <CardHeader>
          <PageHeader>
            <PageHeaderContent>
              <PageHeaderTitle>Connect Nexus server</PageHeaderTitle>
            </PageHeaderContent>
            <PageHeaderActions>
              <Button variant="ghost" size="icon" asChild>
                <a
                  href={docsHelpUrl("nexus", "connect-server")}
                  target="_blank"
                  rel="noreferrer noopener"
                  aria-label="Connection guide"
                  title="Connection guide"
                >
                  <Icon name="CircleHelp" size={17} />
                </a>
              </Button>
              <Button variant="ghost" size="icon" asChild>
                <Link
                  to="/settings/connections"
                  aria-label="Back to connections"
                  title="Back to connections"
                >
                  <Icon name="X" size={17} />
                </Link>
              </Button>
            </PageHeaderActions>
          </PageHeader>
        </CardHeader>
        <CardContent>
          <Tabs
            value={mode}
            onValueChange={(value) => {
              const next = value as ConnectMode;
              setMode(next);
              if (next === "existing") setDiscovery(null);
            }}
          >
            <TabsList aria-label="Connection method" className="connect-mode-tabs">
              <TabsTrigger value="setup">Setup command</TabsTrigger>
              <TabsTrigger value="existing">Existing server</TabsTrigger>
              <TabsTrigger value="code">Pairing code</TabsTrigger>
            </TabsList>

            <TabsContent value="setup">
            {mode === "setup" ? (
              loadingEnrollment ? (
                <div className="cloud-loading">
                  <Loading label="Loading enrollment…" />
                </div>
              ) : enrollment ? (
                renderEnrollmentState(enrollment)
              ) : (
                <form
                  className="cloud-form"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void startEnrollment();
                  }}
                >
                  <TextField
                    id="connect-name"
                    label="Name"
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    placeholder="My Nexus server"
                    maxLength={80}
                    autoFocus
                  />
                  <TextField
                    id="connect-expected-server-url"
                    label="Server URL (optional)"
                    hint="Lock this command to a specific server origin, or leave blank to detect automatically."
                    value={expectedServerUrl}
                    onChange={(event) => setExpectedServerUrl(event.target.value)}
                    placeholder="https://agents.example.com"
                    inputMode="url"
                  />
                  <Field label="Permissions" hint={activePresetHint} htmlFor="connect-preset">
                    <Select
                      value={preset}
                      onValueChange={(value) => setPreset(value as HostEnrollmentPreset)}
                    >
                      <SelectTrigger id="connect-preset" className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {PRESET_OPTIONS.map((option) => (
                          <SelectItem key={option.value} value={option.value}>
                            {option.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                  <DescriptionList>
                    <DescriptionListItem term="Workspace">
                      {activeWorkspace?.name ?? "—"}
                    </DescriptionListItem>
                    <DescriptionListItem term="Issuer">
                      {issuerLabel || "—"}
                    </DescriptionListItem>
                  </DescriptionList>
                  {error ? (
                    <Notice tone="error" role="alert">
                      {error}
                    </Notice>
                  ) : null}
                  <div className="connect-actions">
                    <Button variant="outline" asChild>
                      <Link to="/settings/connections">Cancel</Link>
                    </Button>
                    <Button
                      variant="default"
                      type="submit"
                      disabled={submitting || !activeWorkspace}
                      loading={submitting}
                      loadingLabel="Generating…"
                    >
                      Generate command
                    </Button>
                  </div>
                </form>
              )
            ) : null}
            </TabsContent>

            <TabsContent value="existing">
            {mode === "existing" ? (
              <form className="cloud-form" onSubmit={handleDiscover}>
                <TextField
                  id="existing-name"
                  label="Name"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="Production Nexus"
                  maxLength={80}
                  autoFocus
                />
                <TextField
                  id="existing-server-url"
                  label="Server URL"
                  hint="Remote HTTPS servers are checked by Nexus Cloud; localhost servers are checked directly from this browser."
                  value={endpointUrl}
                  onChange={(event) => {
                    setEndpointUrl(event.target.value);
                    setDiscovery(null);
                  }}
                  placeholder="https://agents.example.com"
                  inputMode="url"
                />
                <Field label="Permissions" hint={activePresetHint} htmlFor="existing-preset">
                  <Select
                    value={preset}
                    onValueChange={(value) => setPreset(value as HostEnrollmentPreset)}
                  >
                    <SelectTrigger id="existing-preset" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {PRESET_OPTIONS.map((option) => (
                        <SelectItem key={option.value} value={option.value}>
                          {option.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                {discovery?.reachable ? (
                  discovery.enrollmentSupported ? (
                    <Notice tone="success" title="Enrollment supported">
                      <DescriptionList>
                        <DescriptionListItem term="Origin">
                          {discovery.serverOrigin}
                        </DescriptionListItem>
                        <DescriptionListItem term="Server ID">
                          {discovery.serverId ?? "Reported on claim"}
                        </DescriptionListItem>
                        {discovery.keyThumbprint ? (
                          <DescriptionListItem term="Key thumbprint">
                            {discovery.keyThumbprint}
                          </DescriptionListItem>
                        ) : null}
                      </DescriptionList>
                    </Notice>
                  ) : (
                    <Notice tone="warning">
                      This server is reachable but does not support enrollment yet. Use a
                      single-use pairing code to connect it.
                    </Notice>
                  )
                ) : null}
                {error ? (
                  <Notice tone="error" role="alert">
                    {error}
                  </Notice>
                ) : null}
                <div className="connect-actions">
                  <Button
                    variant="outline"
                    type="submit"
                    disabled={discovering || !endpointUrl.trim()}
                    loading={discovering}
                    loadingLabel="Checking…"
                  >
                    Check server
                  </Button>
                  {discovery?.reachable && discovery.enrollmentSupported ? (
                    <Button
                      variant="default"
                      type="button"
                      disabled={submitting}
                      loading={submitting}
                      loadingLabel="Starting…"
                      onClick={() => void startEnrollment({ serverUrl: discovery.serverOrigin })}
                    >
                      Start enrollment
                    </Button>
                  ) : discovery?.reachable ? (
                    <Button
                      variant="default"
                      type="button"
                      onClick={() => setMode("code")}
                    >
                      Use pairing code
                    </Button>
                  ) : (
                    <Button variant="outline" asChild>
                      <Link to="/settings/connections">Cancel</Link>
                    </Button>
                  )}
                </div>
              </form>
            ) : null}
            </TabsContent>

            <TabsContent value="code">
            {mode === "code" ? (
              <form className="cloud-form" onSubmit={connectWithCode}>
                <TextField
                  id="code-name"
                  label="Name"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="Local Nexus"
                  maxLength={80}
                  autoFocus
                />
                <TextField
                  id="code-server-url"
                  label="Server URL"
                  value={endpointUrl}
                  onChange={(event) => setEndpointUrl(event.target.value)}
                  placeholder="http://127.0.0.1:4301"
                  inputMode="url"
                />
                <PasswordField
                  id="connect-pairing-code"
                  label="Pairing code"
                  hint="Single-use code from the server administrator."
                  required
                  value={pairingCode}
                  onChange={(event) => setPairingCode(event.target.value)}
                  placeholder="nxp_…"
                  autoComplete="off"
                />

                {error ? (
                  <Notice tone="error" role="alert">
                    {error}
                  </Notice>
                ) : null}
                <div className="connect-actions">
                  <Button variant="outline" asChild>
                    <Link to="/settings/connections">Cancel</Link>
                  </Button>
                  <Button
                    variant="default"
                    type="submit"
                    disabled={
                      submitting ||
                      !name.trim() ||
                      !endpointUrl.trim() ||
                      !pairingCode.trim()
                    }
                    loading={submitting}
                    loadingLabel="Connecting…"
                  >
                    Connect
                  </Button>
                </div>
              </form>
            ) : null}
            </TabsContent>
          </Tabs>
        </CardContent>
      </Card>
    </div>
  );
}
