import { useEffect, useRef, useState } from "react";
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
import { Disclosure } from "@kasitek-labs/ui/disclosure";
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
import { docsHelpUrl } from "@kasitek-labs/docs-help";
import { CloudApiError, cloudApi, errorMessage } from "@/app/api";
import { grantedPermissions, validatedBrowserApprovalUrl } from "@/app/connectFlow";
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

type FlowMode = "browser" | "manual";
type PopupStatus = "none" | "open" | "blocked" | "closed";
type BusyAction = "connect" | "code" | "manual" | "confirm" | "cancel" | "restart" | null;

const POLL_INTERVAL_MS = 2_000;
const POPUP_FEATURES = "popup=yes,width=540,height=760";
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

function permissionInputId(permission: string): string {
  return `connect-permission-${permission.replace(/[^a-zA-Z0-9_-]/g, "-")}`;
}

function friendlyEnrollmentError(cause: unknown): string {
  if (cause instanceof CloudApiError) {
    switch (cause.code) {
      case "ENROLLMENT_EXPIRED":
        return "This connection request expired. Try again.";
      case "ENROLLMENT_CANCELLED":
        return "This connection request was cancelled. Try again.";
      case "ENROLLMENT_ALREADY_COMPLETED":
        return "This connection has already completed.";
      case "ENROLLMENT_ALREADY_CLAIMED":
        return "This connection request was already claimed. Try again.";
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

function validateServerInput(raw: string): { normalized: string; routingMode: "direct" | "proxy" } {
  const normalized = normalizeEndpointInput(raw);
  const routingMode = routingModeForEndpoint(normalized);
  validateEndpointForRouting(normalized, routingMode);
  return { normalized, routingMode };
}

export function ConnectHostPage() {
  const { activeWorkspace } = useCloud();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryEnrollmentId = searchParams.get("enrollment");

  const [name, setName] = useState(() => searchParams.get("name") ?? "");
  const [endpointUrl, setEndpointUrl] = useState(
    () => searchParams.get("endpoint") ?? (queryEnrollmentId ? "" : "http://127.0.0.1:4301"),
  );
  const [preset, setPreset] = useState<HostEnrollmentPreset>("operator");
  const [pairingCode, setPairingCode] = useState("");

  const [enrollment, setEnrollment] = useState<HostEnrollmentView | null>(null);
  const [commands, setCommands] = useState<{ docker: string; cli: string; env: string } | null>(null);
  const [selectedPermissions, setSelectedPermissions] = useState<string[]>([]);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [discovery, setDiscovery] = useState<DiscoverHostResponse | null>(null);
  const [handoffUrl, setHandoffUrl] = useState<string | null>(null);
  const [popupStatus, setPopupStatus] = useState<PopupStatus>("none");
  const [flowMode, setFlowMode] = useState<FlowMode>("browser");
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [manualSetupOpen, setManualSetupOpen] = useState(false);

  const [loadingEnrollment, setLoadingEnrollment] = useState(false);
  const [busyAction, setBusyAction] = useState<BusyAction>(null);
  const [error, setError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const submitting = busyAction !== null;

  const pollStopRef = useRef(false);
  const syncedEnrollmentRef = useRef<string | null>(null);
  const createdEnrollmentRef = useRef<string | null>(null);
  const popupRef = useRef<Window | null>(null);
  const autoConfirmRef = useRef<string | null>(null);
  const autoConfirmStartedRef = useRef<string | null>(null);

  const closeApprovalPopup = () => {
    const popup = popupRef.current;
    popupRef.current = null;
    if (popup && !popup.closed) {
      try {
        popup.close();
      } catch {
        // The popup may already be closed by the browser.
      }
    }
  };

  const reserveApprovalPopup = (): Window | null => {
    if (typeof window === "undefined") {
      setPopupStatus("blocked");
      return null;
    }
    closeApprovalPopup();
    let popup: Window | null = null;
    try {
      popup = window.open("", "nexus-server-approval", POPUP_FEATURES);
    } catch {
      popup = null;
    }
    if (!popup) {
      setPopupStatus("blocked");
      return null;
    }
    try {
      popup.opener = null;
      popup.document.title = "Connecting";
      popup.document.body.textContent = "Connecting...";
    } catch {
      // Cross-origin restrictions do not apply to the initial blank document.
    }
    popupRef.current = popup;
    setPopupStatus("open");
    return popup;
  };

  const clearEnrollmentQuery = () => {
    if (!searchParams.has("enrollment")) return;
    const next = new URLSearchParams(searchParams);
    next.delete("enrollment");
    setSearchParams(next, { replace: true });
  };

  const resetEnrollmentView = () => {
    pollStopRef.current = true;
    syncedEnrollmentRef.current = null;
    createdEnrollmentRef.current = null;
    autoConfirmRef.current = null;
    autoConfirmStartedRef.current = null;
    closeApprovalPopup();
    setPopupStatus("none");
    setHandoffUrl(null);
    setEnrollment(null);
    setCommands(null);
    setSelectedPermissions([]);
    setCopiedKey(null);
    setDiscovery(null);
    setError(null);
    setManualSetupOpen(false);
    clearEnrollmentQuery();
  };

  const handleConfirmEnrollment = async (
    target: HostEnrollmentView,
    permissions: string[],
  ) => {
    if (!activeWorkspace) return;
    setBusyAction("confirm");
    setError(null);
    try {
      const payload = {
        name: name.trim() || target.name,
        selectedPermissions: permissions,
        deviceId: getDeviceId(),
      };
      if (target.routingMode === "direct") {
        const key = await createDpopKey();
        const confirmPath = `/api/v1/workspaces/${encodeURIComponent(activeWorkspace.id)}/hosts/enrollments/${encodeURIComponent(target.id)}/confirm`;
        const confirmProof = await createDpopProof(key, {
          method: "POST",
          url: cloudAbsoluteUrl(confirmPath),
        });
        const confirmed = await cloudApi.confirmHostEnrollment(
          activeWorkspace.id,
          target.id,
          payload,
          confirmProof,
        );
        if (confirmed.mode !== "direct") {
          autoConfirmRef.current = null;
          pollStopRef.current = true;
          closeApprovalPopup();
          setPopupStatus("none");
          setHandoffUrl(null);
          setCommands(null);
          setEnrollment(confirmed.enrollment);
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
        const finalizePath = `/api/v1/workspaces/${encodeURIComponent(activeWorkspace.id)}/hosts/enrollments/${encodeURIComponent(target.id)}/finalize`;
        const finalizeProof = await createDpopProof(key, {
          method: "POST",
          url: cloudAbsoluteUrl(finalizePath),
        });
        const finalized = await cloudApi.finalizeHostEnrollment(
          activeWorkspace.id,
          target.id,
          { receipt: activated.receipt },
          finalizeProof,
        );
        autoConfirmRef.current = null;
        pollStopRef.current = true;
        closeApprovalPopup();
        setPopupStatus("none");
        setHandoffUrl(null);
        setCommands(null);
        setEnrollment(finalized.enrollment);
        navigate(`/settings/connections/${finalized.host.id}/workspace/overview`);
        return;
      }
      const confirmed = await cloudApi.confirmHostEnrollment(activeWorkspace.id, target.id, payload);
      if (confirmed.mode === "proxy") {
        autoConfirmRef.current = null;
        pollStopRef.current = true;
        closeApprovalPopup();
        setPopupStatus("none");
        setHandoffUrl(null);
        setCommands(null);
        setEnrollment(confirmed.enrollment);
        navigate(`/settings/connections/${confirmed.host.id}/workspace/overview`);
        return;
      }
      setError("Server switched to direct browser routing. Retry to complete enrollment.");
    } catch (cause) {
      if (autoConfirmRef.current === target.id) autoConfirmRef.current = null;
      setError(friendlyEnrollmentError(cause));
    } finally {
      setBusyAction((current) => (current === "confirm" ? null : current));
    }
  };

  const createEnrollment = async (input: {
    mode: FlowMode;
    normalized?: string;
    routingMode?: "direct" | "proxy";
    popup?: Window | null;
    popupAttempted?: boolean;
    autoConfirm: boolean;
  }) => {
    if (!activeWorkspace) return;
    const created = await cloudApi.createHostEnrollment(activeWorkspace.id, {
      name: name.trim() || "Nexus server",
      ...(input.normalized
        ? { expectedServerUrl: input.normalized, routingMode: input.routingMode }
        : {}),
      preset,
      deviceId: getDeviceId(),
    });
    pollStopRef.current = false;
    syncedEnrollmentRef.current = null;
    createdEnrollmentRef.current = created.enrollment.id;
    autoConfirmStartedRef.current = null;
    autoConfirmRef.current = input.autoConfirm ? created.enrollment.id : null;
    setEnrollment(created.enrollment);
    setCommands(created.commands);
    setSelectedPermissions([]);
    setNowMs(Date.now());
    setFlowMode(input.mode);
    setManualSetupOpen(input.mode === "manual");
    const next = new URLSearchParams(searchParams);
    next.set("enrollment", created.enrollment.id);
    setSearchParams(next, { replace: true });

    if (input.mode === "browser") {
      const approvalUrl = validatedBrowserApprovalUrl(created.browserApproval, input.normalized);
      if (!approvalUrl) {
        closeApprovalPopup();
        setPopupStatus("none");
        setHandoffUrl(null);
        setManualSetupOpen(true);
        return;
      }
      setHandoffUrl(approvalUrl);
      setManualSetupOpen(false);
      const popup = input.popup ?? null;
      if (popup && !popup.closed) {
        try {
          popup.location.replace(approvalUrl);
          setPopupStatus("open");
          return;
        } catch {
          try {
            popup.close();
          } catch {
            // Ignore a popup the browser already closed.
          }
          popupRef.current = null;
          setPopupStatus("blocked");
          return;
        }
      }
      popupRef.current = null;
      setPopupStatus(input.popupAttempted ? (popup ? "closed" : "blocked") : "blocked");
      return;
    }
    closeApprovalPopup();
    setPopupStatus("none");
    setHandoffUrl(null);
  };

  const runBrowserConnect = async (input: {
    rawUrl: string;
    popup: Window | null;
    popupAttempted: boolean;
  }) => {
    if (!activeWorkspace) return;
    const raw = input.rawUrl.trim();
    if (!raw) {
      closeApprovalPopup();
      setPopupStatus("none");
      setError("Enter a server URL.");
      return;
    }
    let normalized: string;
    let routingMode: "direct" | "proxy";
    try {
      ({ normalized, routingMode } = validateServerInput(raw));
    } catch (cause) {
      closeApprovalPopup();
      setPopupStatus("none");
      setError(friendlyEnrollmentError(cause));
      return;
    }
    setDiscovery(null);
    try {
      const result =
        routingMode === "direct"
          ? await discoverLocalAgentServer(normalized)
          : await cloudApi.discoverHost(activeWorkspace.id, normalized);
      setDiscovery(result);
      if (!result.reachable) {
        closeApprovalPopup();
        setPopupStatus("none");
        setError("Could not reach the server at that URL. Check that it is running and retry.");
        return;
      }
      if (!result.enrollmentSupported) {
        closeApprovalPopup();
        setPopupStatus("none");
        if (result.legacyCodeSupported) {
          setAdvancedOpen(true);
          setError("This server needs a pairing code. Open Advanced to connect with one.");
        } else {
          setError("This server does not support Nexus connections.");
        }
        return;
      }
      if (!result.interactiveApprovalSupported) {
        closeApprovalPopup();
        setPopupStatus("none");
        await createEnrollment({
          mode: "manual",
          normalized: result.serverOrigin,
          routingMode,
          autoConfirm: true,
        });
        return;
      }
      await createEnrollment({
        mode: "browser",
        normalized: result.serverOrigin,
        routingMode,
        popup: input.popup,
        popupAttempted: input.popupAttempted,
        autoConfirm: true,
      });
    } catch (cause) {
      closeApprovalPopup();
      setPopupStatus("none");
      setError(friendlyEnrollmentError(cause));
    }
  };

  const handleConnect = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!activeWorkspace || submitting) return;
    if (!endpointUrl.trim()) {
      setError("Enter a server URL.");
      return;
    }
    try {
      validateServerInput(endpointUrl);
    } catch (cause) {
      setError(friendlyEnrollmentError(cause));
      return;
    }
    const popup = reserveApprovalPopup();
    setBusyAction("connect");
    setError(null);
    try {
      await runBrowserConnect({ rawUrl: endpointUrl, popup, popupAttempted: true });
    } finally {
      setBusyAction((current) => (current === "connect" ? null : current));
    }
  };

  const handleRestartFlow = async () => {
    if (!activeWorkspace || submitting) return;
    const previous = enrollment;
    const raw = (previous?.expectedServerUrl ?? endpointUrl).trim();
    if (!raw) {
      resetEnrollmentView();
      return;
    }
    try {
      validateServerInput(raw);
    } catch (cause) {
      setError(friendlyEnrollmentError(cause));
      return;
    }
    const popup = reserveApprovalPopup();
    setBusyAction("restart");
    setError(null);
    try {
      if (previous && !isTerminalStatus(previous.status)) {
        pollStopRef.current = true;
        autoConfirmRef.current = null;
        autoConfirmStartedRef.current = null;
        setHandoffUrl(null);
        setCommands(null);
        await cloudApi.cancelHostEnrollment(activeWorkspace.id, previous.id).catch(() => undefined);
      }
      autoConfirmStartedRef.current = null;
      await runBrowserConnect({ rawUrl: raw, popup, popupAttempted: true });
    } finally {
      setBusyAction((current) => (current === "restart" ? null : current));
    }
  };

  const handleManualSetup = async () => {
    if (!activeWorkspace || submitting) return;
    let normalized: string | undefined;
    let routingMode: "direct" | "proxy" | undefined;
    const raw = endpointUrl.trim();
    if (raw) {
      try {
        ({ normalized, routingMode } = validateServerInput(raw));
      } catch (cause) {
        setError(friendlyEnrollmentError(cause));
        return;
      }
    }
    setBusyAction("manual");
    setError(null);
    try {
      await createEnrollment({
        mode: "manual",
        normalized,
        routingMode,
        autoConfirm: false,
      });
    } catch (cause) {
      setError(friendlyEnrollmentError(cause));
    } finally {
      setBusyAction((current) => (current === "manual" ? null : current));
    }
  };

  const handleCancelFlow = async () => {
    if (!activeWorkspace || !enrollment || submitting) return;
    setBusyAction("cancel");
    setError(null);
    try {
      const latest = (await cloudApi.getHostEnrollment(activeWorkspace.id, enrollment.id)).enrollment;
      setEnrollment(latest);
      if (latest.status === "connected") {
        pollStopRef.current = true;
        autoConfirmRef.current = null;
        closeApprovalPopup();
        setPopupStatus("none");
        setHandoffUrl(null);
        setCommands(null);
        return;
      }
      if (latest.status === "awaiting_confirmation") {
        closeApprovalPopup();
        setPopupStatus("none");
        setHandoffUrl(null);
        setCommands(null);
        if (autoConfirmRef.current === latest.id) {
          // The server already approved this active connection request.
          return;
        }
      }
      if (isTerminalStatus(latest.status)) {
        closeApprovalPopup();
        setPopupStatus("none");
        setHandoffUrl(null);
        setCommands(null);
        return;
      }
      const result = await cloudApi.cancelHostEnrollment(activeWorkspace.id, latest.id);
      pollStopRef.current = true;
      autoConfirmRef.current = null;
      autoConfirmStartedRef.current = null;
      syncedEnrollmentRef.current = null;
      closeApprovalPopup();
      setPopupStatus("none");
      setHandoffUrl(null);
      setCommands(null);
      setEnrollment(result.enrollment);
    } catch (cause) {
      if (
        cause instanceof CloudApiError &&
        cause.code === "ENROLLMENT_ALREADY_COMPLETED"
      ) {
        try {
          const latest = (await cloudApi.getHostEnrollment(activeWorkspace.id, enrollment.id)).enrollment;
          pollStopRef.current = true;
          closeApprovalPopup();
          setPopupStatus("none");
          setHandoffUrl(null);
          setCommands(null);
          setEnrollment(latest);
          return;
        } catch {
          // Fall through to the original cancellation error.
        }
      }
      setError(friendlyEnrollmentError(cause));
    } finally {
      setBusyAction((current) => (current === "cancel" ? null : current));
    }
  };

  const handleOpenApproval = () => {
    if (!handoffUrl || submitting) return;
    const existing = popupRef.current;
    if (existing && !existing.closed) {
      try {
        existing.focus();
      } catch {
        // Focus can be denied; the window is still open.
      }
      setPopupStatus("open");
      return;
    }
    let popup: Window | null = null;
    try {
      popup = window.open(handoffUrl, "nexus-server-approval", POPUP_FEATURES);
    } catch {
      popup = null;
    }
    if (!popup) {
      setPopupStatus("blocked");
      setError("Popup blocked. Allow popups and select Open approval.");
      return;
    }
    try {
      popup.opener = null;
    } catch {
      // Ignore opener restrictions.
    }
    popupRef.current = popup;
    setPopupStatus("open");
    setError(null);
  };

  const connectWithCode = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!activeWorkspace || submitting) return;
    if (!name.trim() || !endpointUrl.trim() || !pairingCode.trim()) {
      setError("Name, server URL and pairing code are required.");
      return;
    }
    setBusyAction("code");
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
      setBusyAction((current) => (current === "code" ? null : current));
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

  useEffect(() => {
    setError(null);
  }, [endpointUrl, pairingCode, name, preset]);

  // Load enrollment referenced by ?enrollment=<id>.
  useEffect(() => {
    if (!activeWorkspace || !queryEnrollmentId) return;
    if (enrollment?.id === queryEnrollmentId) return;
    if (createdEnrollmentRef.current === queryEnrollmentId) return;
    let cancelled = false;
    setLoadingEnrollment(true);
    setError(null);
    setDiscovery(null);
    setHandoffUrl(null);
    setCommands(null);
    setFlowMode("browser");
    autoConfirmRef.current = null;
    autoConfirmStartedRef.current = null;
    cloudApi
      .getHostEnrollment(activeWorkspace.id, queryEnrollmentId)
      .then((result) => {
        if (cancelled) return;
        const loaded = result.enrollment;
        setEnrollment(loaded);
        setName(loaded.name);
        if (loaded.expectedServerUrl) setEndpointUrl(loaded.expectedServerUrl);
        setCommands(null);
        setHandoffUrl(null);
        setSelectedPermissions([]);
        pollStopRef.current = isTerminalStatus(loaded.status);
        syncedEnrollmentRef.current =
          loaded.status === "awaiting_confirmation" ? loaded.id : null;
        if (loaded.status === "awaiting_confirmation") {
          setSelectedPermissions(grantedPermissions(loaded));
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
            setSelectedPermissions(grantedPermissions(next));
          }
          if (isTerminalStatus(next.status)) {
            pollStopRef.current = true;
            window.clearInterval(interval);
            closeApprovalPopup();
            setPopupStatus("none");
            setHandoffUrl(null);
            setCommands(null);
            if (next.status === "connected") autoConfirmRef.current = null;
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

  // Detect a popup closed by the user while waiting for server approval.
  useEffect(() => {
    if (!enrollment || enrollment.status !== "pending") return;
    const timer = window.setInterval(() => {
      const popup = popupRef.current;
      if (popup && popup.closed) {
        popupRef.current = null;
        setPopupStatus((current) => (current === "open" ? "closed" : current));
      }
    }, 500);
    return () => window.clearInterval(timer);
  }, [enrollment?.id, enrollment?.status]);

  // Auto-confirm only an active Connect flow after the server explicitly approved it.
  useEffect(() => {
    if (!activeWorkspace || !enrollment || busyAction !== null) return;
    if (enrollment.status !== "awaiting_confirmation") return;
    const activeId = autoConfirmRef.current;
    if (!activeId || activeId !== enrollment.id) return;
    if (autoConfirmStartedRef.current === enrollment.id) return;
    const granted = grantedPermissions(enrollment);
    setSelectedPermissions(granted);
    autoConfirmStartedRef.current = enrollment.id;
    if (granted.length === 0) {
      autoConfirmRef.current = null;
      setError("The server did not grant any requested permissions.");
      return;
    }
    void handleConfirmEnrollment(enrollment, granted);
    // handleConfirmEnrollment changes with the form values; this effect runs once per approval state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeWorkspace, enrollment, busyAction]);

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

  const renderDetails = (current: HostEnrollmentView) => {
    const serverOrigin =
      current.claimedServerOrigin ?? discovery?.serverOrigin ?? current.expectedServerUrl ?? "—";
    const serverId = current.claimedServerId ?? discovery?.serverId ?? "—";
    const keyThumbprint = current.claimedServerKeyThumbprint ?? discovery?.keyThumbprint ?? "—";
    return (
      <Disclosure summary="Details" className="connect-details">
        <div className="cloud-top-gap">
          <DescriptionList>
            <DescriptionListItem term="Server URL">{serverOrigin}</DescriptionListItem>
            <DescriptionListItem term="Server ID">{serverId}</DescriptionListItem>
            <DescriptionListItem term="Key thumbprint">{keyThumbprint}</DescriptionListItem>
            {current.claimedServerVersion ? (
              <DescriptionListItem term="Version">{current.claimedServerVersion}</DescriptionListItem>
            ) : null}
            <DescriptionListItem term="Product">Nexus</DescriptionListItem>
            <DescriptionListItem term="Workspace">{current.workspaceName}</DescriptionListItem>
            <DescriptionListItem term="Routing mode">
              {current.routingMode === "direct"
                ? "Direct (browser DPoP)"
                : current.routingMode === "proxy"
                  ? "Proxy (Cloud gateway)"
                  : "Auto"}
            </DescriptionListItem>
          </DescriptionList>
        </div>
      </Disclosure>
    );
  };

  const renderManualSetup = () => (
    <Disclosure
      summary="Manual setup"
      open={manualSetupOpen}
      onToggle={(event) => setManualSetupOpen(event.currentTarget.open)}
      className="connect-details"
    >
      {manualSetupOpen && commands ? (
        <div className="cloud-form cloud-top-gap">
          {renderCommandBox("env", "1. Token (shown once)", commands.env)}
          {renderCommandBox("docker", "2a. Docker", commands.docker)}
          {renderCommandBox("cli", "2b. CLI", commands.cli)}
          <p className="cloud-muted">
            Token is passed through NEXUS_ENROLL_TOKEN and stdin, never in command arguments.
          </p>
        </div>
      ) : null}
    </Disclosure>
  );

  const renderEnrollmentState = (current: HostEnrollmentView) => {
    if (current.status === "pending") {
      const hasHandoff = Boolean(handoffUrl);
      const manualPending = !hasHandoff && Boolean(commands);
      const stalePending = !hasHandoff && !commands;
      return (
        <div className="cloud-form">
          <div className="connect-status-row">
            <StatusPill
              status={hasHandoff ? "pending" : "warning"}
              tone={hasHandoff ? "info" : "warning"}
              label={
                hasHandoff
                  ? "Waiting for approval"
                  : manualPending
                    ? "Manual approval"
                    : "Approval unavailable"
              }
            />
            <span>Expires in {formatRemaining(current.expiresAt, nowMs)}</span>
          </div>
          {hasHandoff && popupStatus === "blocked" ? (
            <Notice tone="warning" role="status">
              Popup blocked. Open the approval window to continue.
            </Notice>
          ) : hasHandoff && popupStatus === "closed" ? (
            <Notice tone="warning" role="status">
              Approval window closed. Open it to continue.
            </Notice>
          ) : null}
          {manualPending ? (
            <Notice
              tone="info"
              role="status"
              title={flowMode === "manual" ? "Manual approval required" : "Browser approval unavailable"}
            />
          ) : null}
          {stalePending ? (
            <Notice tone="warning" role="status" title="Approval window unavailable" />
          ) : null}
          {!stalePending && commands ? renderManualSetup() : null}
          {renderDetails(current)}
          {error ? (
            <Notice tone="error" role="alert">
              {error}
            </Notice>
          ) : null}
          <div className={`connect-actions${manualPending ? " is-single" : ""}`}>
            <Button
              variant="outline"
              type="button"
              onClick={() => void handleCancelFlow()}
              disabled={submitting}
              loading={busyAction === "cancel"}
              loadingLabel="Cancel"
            >
              Cancel
            </Button>
            {hasHandoff ? (
              <Button
                variant={popupStatus === "open" ? "outline" : "default"}
                type="button"
                onClick={handleOpenApproval}
                disabled={submitting}
              >
                Open approval
              </Button>
            ) : stalePending ? (
              <Button
                variant="default"
                type="button"
                onClick={() => void handleRestartFlow()}
                disabled={submitting}
                loading={busyAction === "restart"}
                loadingLabel="Connecting"
              >
                Restart
              </Button>
            ) : null}
          </div>
        </div>
      );
    }

    if (current.status === "awaiting_confirmation") {
      const selectablePermissions = grantedPermissions(current);
      return (
        <div className="cloud-form">
          <div className="connect-status-row">
            <StatusPill status="approved" tone="info" label="Server approved" />
            <span>Expires in {formatRemaining(current.expiresAt, nowMs)}</span>
          </div>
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
                    disabled={submitting}
                    onCheckedChange={() => togglePermission(permission)}
                  />
                  <Label htmlFor={inputId}>{permission}</Label>
                </div>
              );
            })}
          </FieldGroup>
          {renderDetails(current)}
          {error ? (
            <Notice tone="error" role="alert">
              {error}
            </Notice>
          ) : null}
          <div className="connect-actions">
            <Button
              variant="outline"
              type="button"
              onClick={() => void handleCancelFlow()}
              disabled={submitting}
              loading={busyAction === "cancel"}
              loadingLabel="Cancel"
            >
              Cancel
            </Button>
            <Button
              variant="default"
              type="button"
              onClick={() => void handleConfirmEnrollment(current, selectedPermissions)}
              disabled={submitting || selectedPermissions.length === 0}
              loading={busyAction === "confirm"}
              loadingLabel="Connecting"
            >
              Connect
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
                Connect again
              </Button>
            )}
          </div>
        </div>
      );
    }

    const message =
      current.status === "expired"
        ? "This connection request expired."
        : current.status === "cancelled"
          ? "This connection was cancelled."
          : current.errorMessage || "This connection could not be completed.";
    return (
      <div className="cloud-form">
        <Notice tone="warning" role="alert">
          {message}
        </Notice>
        {error ? (
          <Notice tone="error" role="alert">
            {error}
          </Notice>
        ) : null}
        <div className="connect-actions">
          <Button variant="outline" asChild>
            <Link to="/settings/connections">Back to connections</Link>
          </Button>
          <Button variant="default" type="button" onClick={resetEnrollmentView}>
            Connect again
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
          {loadingEnrollment ? (
            <div className="cloud-loading">
              <Loading label="Loading enrollment…" />
            </div>
          ) : enrollment ? (
            renderEnrollmentState(enrollment)
          ) : (
            <>
              <form className="cloud-form" onSubmit={handleConnect}>
                <TextField
                  id="connect-name"
                  label="Name"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="Production Nexus"
                  maxLength={80}
                  autoFocus
                />
                <TextField
                  id="connect-server-url"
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
                    disabled={submitting || !activeWorkspace || !endpointUrl.trim()}
                    loading={busyAction === "connect"}
                    loadingLabel="Connecting"
                  >
                    Connect
                  </Button>
                </div>
              </form>
              <Disclosure
                summary="Advanced"
                open={advancedOpen}
                onToggle={(event) => setAdvancedOpen(event.currentTarget.open)}
                className="connect-secondary"
              >
                <div className="cloud-form connect-advanced">
                  <form className="cloud-form" onSubmit={connectWithCode}>
                    <PasswordField
                      id="connect-pairing-code"
                      label="Pairing code"
                      hint="Single-use code from the server administrator."
                      value={pairingCode}
                      onChange={(event) => setPairingCode(event.target.value)}
                      placeholder="nxp_…"
                      autoComplete="off"
                    />
                    <Button
                      variant="outline"
                      type="submit"
                      className="w-full"
                      disabled={
                        submitting ||
                        !name.trim() ||
                        !endpointUrl.trim() ||
                        !pairingCode.trim()
                      }
                      loading={busyAction === "code"}
                      loadingLabel="Connecting"
                    >
                      Connect with code
                    </Button>
                  </form>
                  <Button
                    variant="outline"
                    type="button"
                    className="w-full"
                    onClick={() => void handleManualSetup()}
                    disabled={submitting}
                    loading={busyAction === "manual"}
                    loadingLabel="Connecting"
                  >
                    Manual setup
                  </Button>
                </div>
              </Disclosure>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
