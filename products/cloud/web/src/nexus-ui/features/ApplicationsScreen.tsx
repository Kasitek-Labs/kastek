import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ChevronRight,
  Copy,
  KeyRound,
  Plug,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { useAgentsUi } from "../context";
import { apiV1, errorMessage } from "../api";
import type { ApplicationFixture } from "../types";
import { Badge, Button, EmptyState, Field, Modal, PasswordField, cx } from "../primitives";
import { ToolIcon } from "../ToolIcon";
import { endpointHost, useTransportEpoch } from "../providerConnections";
import {
  ALL_TOOL_CATEGORY,
  FALLBACK_MCP_CATALOGUE,
  filterToolCatalogue,
  mcpStatusLabel,
  mcpStatusTone,
  normalizeMcpConnection,
  suggestConnectionName,
  toolCatalogueCategories,
  type McpCatalogueItem,
  type McpConnectionRecord,
} from "../toolBindings";

type ToolsTab = "discover" | "connected" | "http" | "apps";

interface DiscoverySummary {
  added: string[];
  changed: string[];
  removed: string[];
  unchangedCount: number;
  acceptedCount: number;
  hasPending: boolean;
}

function summarizeDiscovery(payload: unknown): DiscoverySummary {
  const root = payload && typeof payload === "object" ? (payload as Record<string, unknown>) : {};
  const pending = root.pending && typeof root.pending === "object" ? (root.pending as Record<string, unknown>) : null;
  const accepted = root.accepted && typeof root.accepted === "object" ? (root.accepted as Record<string, unknown>) : null;
  const diff = (root.diff ?? pending?.diff) as Record<string, unknown> | undefined;
  const names = (value: unknown): string[] =>
    Array.isArray(value)
      ? value
          .map((entry) =>
            entry && typeof entry === "object" && typeof (entry as Record<string, unknown>).name === "string"
              ? String((entry as Record<string, unknown>).name)
              : typeof entry === "string"
                ? entry
                : "",
          )
          .filter(Boolean)
      : [];
  const acceptedTools = accepted && Array.isArray(accepted.tools) ? accepted.tools.length : 0;
  return {
    added: names(diff?.added),
    changed: names(diff?.changed),
    removed: names(diff?.removed),
    unchangedCount: Array.isArray(diff?.unchanged) ? diff.unchanged.length : 0,
    acceptedCount: acceptedTools,
    hasPending: Boolean(pending),
  };
}

function credentialLabel(status: ApplicationFixture["credentialStatus"]): string {
  if (status === "connected") return "Connected";
  if (status === "expired") return "Credential expired";
  return "Needs setup";
}

function credentialTone(status: ApplicationFixture["credentialStatus"]) {
  if (status === "connected") return "success" as const;
  if (status === "expired") return "danger" as const;
  return "warning" as const;
}

function openOAuthTab(url: string): void {
  // `window.open(..., "noopener")` returns null in browsers, which used to
  // trigger the same-tab fallback too and load `/authorize` twice. Two loads
  // race Linear's CSRF cookie/token and fail the consent POST.
  const popup = window.open("", "_blank");
  if (!popup) {
    window.location.href = url;
    return;
  }
  popup.opener = null;
  popup.location.href = url;
}

export function ApplicationsScreen() {
  const { applications, navigate, role, pushToast, fixtureMode, runtimeMode, permissions, refresh } = useAgentsUi();
  const epoch = useTransportEpoch();
  const [tab, setTab] = useState<ToolsTab>("discover");
  const [filter, setFilter] = useState<"all" | "attention" | "connected">("all");
  const canManage = runtimeMode === "fixture" ? role !== "member" : permissions.manageTools;

  // MCP catalogue + connections
  const [catalogue, setCatalogue] = useState<McpCatalogueItem[]>([...FALLBACK_MCP_CATALOGUE]);
  const [mcpConnections, setMcpConnections] = useState<McpConnectionRecord[]>([]);
  const [mcpLoading, setMcpLoading] = useState(runtimeMode === "live");
  const [mcpError, setMcpError] = useState<string | null>(null);
  const [mcpBusyId, setMcpBusyId] = useState<string | null>(null);

  // Inline Discover catalogue state
  const [discoverSearch, setDiscoverSearch] = useState("");
  const [discoverCategory, setDiscoverCategory] = useState(ALL_TOOL_CATEGORY);

  // Picker modal state
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerSearch, setPickerSearch] = useState("");
  const [pickerCategory, setPickerCategory] = useState(ALL_TOOL_CATEGORY);
  const pickerInputRef = useRef<HTMLInputElement>(null);

  // Catalogue connection modal state
  const [selectedCatalogue, setSelectedCatalogue] = useState<McpCatalogueItem | null>(null);
  const [catName, setCatName] = useState("");
  const [catAuthType, setCatAuthType] = useState<"oauth" | "bearer">("oauth");
  const [catToken, setCatToken] = useState("");
  const [catClientId, setCatClientId] = useState("");
  const [catClientSecret, setCatClientSecret] = useState("");
  const [catScope, setCatScope] = useState("");
  const [catRequireApproval, setCatRequireApproval] = useState(false);
  const [catError, setCatError] = useState<string | null>(null);
  const [catSubmitting, setCatSubmitting] = useState(false);

  // Remove connection modal state
  const [removeTarget, setRemoveTarget] = useState<McpConnectionRecord | null>(null);
  const [removeError, setRemoveError] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);

  // Manifests state
  const [manifests, setManifests] = useState<Array<Record<string, unknown>>>([]);
  const [manifestError, setManifestError] = useState<string | null>(null);
  const [registerOpen, setRegisterOpen] = useState(false);
  const [manifestText, setManifestText] = useState("");
  const [manifestValidation, setManifestValidation] = useState<string | null>(null);
  const [manifestErrors, setManifestErrors] = useState<Array<{ path?: string; message?: string; code?: string }>>([]);
  const [manifestBusy, setManifestBusy] = useState(false);

  // Discovery modal state
  const [mcpDiscovery, setMcpDiscovery] = useState<{ id: string; name: string; payload: unknown } | null>(null);
  const [mcpDiscoveryError, setMcpDiscoveryError] = useState<string | null>(null);

  // Custom MCP create modal state
  const [mcpCreateOpen, setMcpCreateOpen] = useState(false);
  const [mcpForm, setMcpForm] = useState({
    name: "",
    description: "",
    serverUrl: "",
    transport: "streamable_http" as "streamable_http" | "sse",
    authType: "none" as "none" | "bearer" | "oauth",
    token: "",
    clientId: "",
    clientSecret: "",
    scope: "",
    requiresApproval: false,
  });
  const [mcpFormError, setMcpFormError] = useState<string | null>(null);
  const [mcpCreating, setMcpCreating] = useState(false);

  // OAuth client modal state
  const [mcpOauthTarget, setMcpOauthTarget] = useState<McpConnectionRecord | null>(null);
  const [mcpOauthClientId, setMcpOauthClientId] = useState("");
  const [mcpOauthClientSecret, setMcpOauthClientSecret] = useState("");
  const [mcpOauthScope, setMcpOauthScope] = useState("");
  const [mcpOauthError, setMcpOauthError] = useState<string | null>(null);
  const [mcpOauthBusy, setMcpOauthBusy] = useState(false);

  // HTTP connection modal state
  const [httpOpen, setHttpOpen] = useState(false);
  const [httpName, setHttpName] = useState("");
  const [httpBaseUrl, setHttpBaseUrl] = useState("");
  const [httpHealthPath, setHttpHealthPath] = useState("/health");
  const [httpSecretRefId, setHttpSecretRefId] = useState("");
  const [httpError, setHttpError] = useState<string | null>(null);
  const [httpBusy, setHttpBusy] = useState(false);

  const loadCatalogue = async () => {
    if (runtimeMode !== "live") {
      setCatalogue([...FALLBACK_MCP_CATALOGUE]);
      return;
    }
    try {
      const payload = await apiV1<{ entries?: McpCatalogueItem[] }>("GET", "/v1/mcp/catalogue");
      if (Array.isArray(payload.entries) && payload.entries.length > 0) {
        setCatalogue(payload.entries);
      } else {
        setCatalogue([...FALLBACK_MCP_CATALOGUE]);
      }
    } catch {
      setCatalogue([...FALLBACK_MCP_CATALOGUE]);
    }
  };

  const loadManifests = async () => {
    if (runtimeMode !== "live") return;
    try {
      const payload = await apiV1<{ applications?: Array<Record<string, unknown>> }>("GET", "/v1/applications?limit=100");
      setManifests(payload.applications ?? []);
      setManifestError(null);
    } catch (error) {
      setManifestError(errorMessage(error));
    }
  };

  const loadMcpConnections = async () => {
    if (runtimeMode !== "live") {
      setMcpLoading(false);
      return;
    }
    try {
      const payload = await apiV1<{ connections?: Array<Record<string, unknown>> }>("GET", "/v1/mcp/connections");
      setMcpConnections((payload.connections ?? []).map(normalizeMcpConnection));
      setMcpError(null);
    } catch (error) {
      setMcpError(errorMessage(error));
    } finally {
      setMcpLoading(false);
    }
  };

  const awaitingOAuthRef = useRef(false);
  const loadMcpConnectionsRef = useRef<() => Promise<void>>(async () => {});
  loadMcpConnectionsRef.current = loadMcpConnections;

  useEffect(() => {
    if (runtimeMode !== "live") return;
    const onReturn = () => {
      if (document.visibilityState !== "visible") return;
      if (!awaitingOAuthRef.current) return;
      awaitingOAuthRef.current = false;
      void loadMcpConnectionsRef.current();
    };
    window.addEventListener("focus", onReturn);
    document.addEventListener("visibilitychange", onReturn);
    return () => {
      window.removeEventListener("focus", onReturn);
      document.removeEventListener("visibilitychange", onReturn);
    };
  }, [runtimeMode]);

  useEffect(() => {
    if (runtimeMode !== "live") {
      setMcpLoading(false);
      return;
    }
    setMcpLoading(true);
    void loadCatalogue();
    void loadManifests();
    void loadMcpConnections();
  }, [runtimeMode, epoch]);

  useEffect(() => {
    if (!pickerOpen) return;
    const id = window.setTimeout(() => pickerInputRef.current?.focus(), 0);
    return () => window.clearTimeout(id);
  }, [pickerOpen]);

  const pickerCategories = useMemo(() => toolCatalogueCategories(catalogue), [catalogue]);
  const discoverCategories = pickerCategories;

  const filteredCatalogue = useMemo(
    () => filterToolCatalogue(catalogue, { search: pickerSearch, category: pickerCategory }),
    [catalogue, pickerSearch, pickerCategory],
  );
  const filteredDiscoverCatalogue = useMemo(
    () => filterToolCatalogue(catalogue, { search: discoverSearch, category: discoverCategory }),
    [catalogue, discoverSearch, discoverCategory],
  );
  const showDiscoverCustomCards = useMemo(() => {
    if (discoverCategory !== ALL_TOOL_CATEGORY) return { mcp: false, http: false };
    const query = discoverSearch.trim().toLowerCase();
    if (!query) return { mcp: true, http: true };
    return {
      mcp: "custom mcp server".includes(query),
      http: "http connection api".includes(query),
    };
  }, [discoverCategory, discoverSearch]);
  const connectionCountsByCatalogue = useMemo(() => {
    const counts = new Map<string, number>();
    for (const connection of mcpConnections) {
      if (!connection.catalogueId) continue;
      counts.set(connection.catalogueId, (counts.get(connection.catalogueId) ?? 0) + 1);
    }
    return counts;
  }, [mcpConnections]);

  const showCustomCards = useMemo(() => {
    if (pickerCategory !== ALL_TOOL_CATEGORY) return { mcp: false, http: false };
    const query = pickerSearch.trim().toLowerCase();
    if (!query) return { mcp: true, http: true };
    return {
      mcp: "custom mcp server".includes(query),
      http: "http connection api".includes(query),
    };
  }, [pickerCategory, pickerSearch]);

  const openConnectPicker = () => {
    if (!canManage) {
      pushToast("Owner or admin access is required to connect a tool.", "info");
      return;
    }
    setPickerSearch("");
    setPickerCategory(ALL_TOOL_CATEGORY);
    setPickerOpen(true);
  };

  const openCatalogueForm = (entry: McpCatalogueItem) => {
    setPickerOpen(false);
    setSelectedCatalogue(entry);
    setCatName(suggestConnectionName(entry.name, mcpConnections.map((item) => item.name)));
    setCatAuthType("oauth");
    setCatToken("");
    setCatClientId("");
    setCatClientSecret("");
    setCatScope(entry.scopes?.join(" ") ?? "");
    setCatRequireApproval(entry.risk === "high");
    setCatError(null);
  };

  const submitCatalogueConnection = async () => {
    if (!selectedCatalogue || catSubmitting) return;
    const name = catName.trim();
    if (!name) {
      setCatError("Connection name is required.");
      return;
    }
    if (catAuthType === "bearer" && !catToken.trim()) {
      setCatError("Bearer token is required.");
      return;
    }
    setCatSubmitting(true);
    setCatError(null);
    try {
      const created = await apiV1<{ connection?: Record<string, unknown> }>("POST", "/v1/mcp/connections", {
        catalogueId: selectedCatalogue.id,
        name,
        serverUrl: selectedCatalogue.serverUrl,
        transport: "streamable_http",
        authType: catAuthType,
        ...(catRequireApproval ? { risk: "high" } : {}),
        ...(catAuthType === "bearer" ? { token: catToken.trim() } : {}),
        ...(catAuthType === "oauth" && catClientId.trim() ? { clientId: catClientId.trim() } : {}),
        ...(catAuthType === "oauth" && catClientSecret ? { clientSecret: catClientSecret } : {}),
        ...(catAuthType === "oauth" && catScope.trim() ? { scope: catScope.trim() } : {}),
      });
      const entry = selectedCatalogue;
      const shouldStartOAuth =
        catAuthType === "oauth" && (entry.registration === "auto" || Boolean(catClientId.trim()));
      const createdRecord = created.connection ? normalizeMcpConnection(created.connection) : null;
      await loadMcpConnections();
      setSelectedCatalogue(null);
      setTab("connected");

      if (shouldStartOAuth && createdRecord?.id) {
        try {
          const result = await apiV1<{ status?: string; authorizationUrl?: string }>(
            "POST",
            `/v1/mcp/connections/${encodeURIComponent(createdRecord.id)}/oauth/start`,
            {},
          );
          if (result.authorizationUrl) {
            awaitingOAuthRef.current = true;
            openOAuthTab(result.authorizationUrl);
            pushToast(`OAuth opened for “${name}”. Complete authorization to discover tools.`);
          } else {
            pushToast(`“${name}” connected.`);
          }
          await loadMcpConnections();
        } catch (oauthError) {
          pushToast(
            `“${name}” saved, but OAuth couldn’t start: ${errorMessage(oauthError)}`,
            "info",
          );
        }
      } else {
        pushToast(
          catAuthType === "oauth"
            ? `“${name}” added. Configure OAuth client or click Connect OAuth.`
            : `“${name}” connected.`,
        );
      }
    } catch (error) {
      setCatError(errorMessage(error));
    } finally {
      setCatSubmitting(false);
    }
  };

  const createMcpConnection = async () => {
    if (mcpCreating) return;
    const name = mcpForm.name.trim();
    const serverUrl = mcpForm.serverUrl.trim();
    if (!name || !serverUrl) {
      setMcpFormError("Name and server URL are required.");
      return;
    }
    setMcpCreating(true);
    setMcpFormError(null);
    try {
      await apiV1("POST", "/v1/mcp/connections", {
        name,
        serverUrl,
        transport: mcpForm.transport,
        authType: mcpForm.authType,
        ...(mcpForm.requiresApproval ? { risk: "high" } : {}),
        ...(mcpForm.description.trim() ? { description: mcpForm.description.trim() } : {}),
        ...(mcpForm.authType === "bearer" && mcpForm.token.trim() ? { token: mcpForm.token.trim() } : {}),
        ...(mcpForm.authType === "oauth" && mcpForm.clientId.trim() ? { clientId: mcpForm.clientId.trim() } : {}),
        ...(mcpForm.authType === "oauth" && mcpForm.clientSecret ? { clientSecret: mcpForm.clientSecret } : {}),
        ...(mcpForm.authType === "oauth" && mcpForm.scope.trim() ? { scope: mcpForm.scope.trim() } : {}),
      });
      await loadMcpConnections();
      setMcpCreateOpen(false);
      setTab("connected");
      setMcpForm({
        name: "",
        description: "",
        serverUrl: "",
        transport: "streamable_http",
        authType: "none",
        token: "",
        clientId: "",
        clientSecret: "",
        scope: "",
        requiresApproval: false,
      });
      pushToast(`“${name}” created. Discover tools to stage its catalog.`);
    } catch (error) {
      setMcpFormError(errorMessage(error));
    } finally {
      setMcpCreating(false);
    }
  };

  const startMcpOAuth = async (connection: McpConnectionRecord) => {
    if (!connection.id || mcpBusyId) return;
    setMcpBusyId(connection.id);
    setMcpError(null);
    try {
      const result = await apiV1<{ status?: string; authorizationUrl?: string }>(
        "POST",
        `/v1/mcp/connections/${encodeURIComponent(connection.id)}/oauth/start`,
        {},
      );
      if (result.authorizationUrl) {
        awaitingOAuthRef.current = true;
        openOAuthTab(result.authorizationUrl);
        pushToast(`OAuth opened for “${connection.name}”.`);
      } else {
        pushToast(`OAuth status: ${result.status ?? "started"}.`);
      }
      await loadMcpConnections();
    } catch (error) {
      setMcpError(errorMessage(error));
      pushToast(errorMessage(error), "danger");
    } finally {
      setMcpBusyId(null);
    }
  };

  const disconnectMcpOAuth = async (connection: McpConnectionRecord) => {
    if (!connection.id || mcpBusyId) return;
    setMcpBusyId(connection.id);
    setMcpError(null);
    try {
      await apiV1("POST", `/v1/mcp/connections/${encodeURIComponent(connection.id)}/oauth/disconnect`, {});
      await loadMcpConnections();
      pushToast(`“${connection.name}” disconnected.`);
    } catch (error) {
      setMcpError(errorMessage(error));
      pushToast(errorMessage(error), "danger");
    } finally {
      setMcpBusyId(null);
    }
  };

  const confirmRemoveMcp = async () => {
    if (!removeTarget || removing) return;
    setRemoving(true);
    setRemoveError(null);
    try {
      await apiV1("DELETE", `/v1/mcp/connections/${encodeURIComponent(removeTarget.id)}`);
      const removedName = removeTarget.name;
      setRemoveTarget(null);
      await loadMcpConnections();
      pushToast(`“${removedName}” removed.`);
    } catch (error) {
      setRemoveError(errorMessage(error));
    } finally {
      setRemoving(false);
    }
  };

  const createHttpConnection = async () => {
    if (httpBusy) return;
    const name = httpName.trim();
    const baseUrl = httpBaseUrl.trim();
    if (!name || !baseUrl) {
      setHttpError("Name and base URL are required.");
      return;
    }
    setHttpBusy(true);
    setHttpError(null);
    try {
      await apiV1("POST", "/v1/http-connections", {
        name,
        baseUrl,
        healthPath: httpHealthPath.trim() || "/health",
        ...(httpSecretRefId.trim() ? { secretRefId: httpSecretRefId.trim() } : {}),
      });
      await refresh();
      setHttpOpen(false);
      setTab("http");
      setHttpName("");
      setHttpBaseUrl("");
      setHttpHealthPath("/health");
      setHttpSecretRefId("");
      pushToast(`HTTP connection “${name}” created.`);
    } catch (error) {
      setHttpError(errorMessage(error));
    } finally {
      setHttpBusy(false);
    }
  };

  const saveMcpOauthClient = async () => {
    if (!mcpOauthTarget || mcpOauthBusy) return;
    if (!mcpOauthClientId.trim() && !mcpOauthClientSecret.trim()) {
      setMcpOauthError("Enter a client ID or a replacement client secret.");
      return;
    }
    setMcpOauthBusy(true);
    setMcpOauthError(null);
    try {
      await apiV1("PATCH", `/v1/mcp/connections/${encodeURIComponent(mcpOauthTarget.id)}/oauth/client`, {
        ...(mcpOauthClientId.trim() ? { clientId: mcpOauthClientId.trim() } : {}),
        ...(mcpOauthClientSecret ? { clientSecret: mcpOauthClientSecret } : {}),
        scope: mcpOauthScope.trim(),
      });
      await loadMcpConnections();
      setMcpOauthTarget(null);
      setMcpOauthClientId("");
      setMcpOauthClientSecret("");
      setMcpOauthScope("");
      pushToast(`OAuth client updated for “${mcpOauthTarget.name}”.`);
    } catch (error) {
      setMcpOauthError(errorMessage(error));
    } finally {
      setMcpOauthBusy(false);
    }
  };

  const discoverMcp = async (connection: McpConnectionRecord) => {
    if (!connection.id || mcpBusyId) return;
    setMcpBusyId(connection.id);
    setMcpDiscoveryError(null);
    try {
      await apiV1("POST", `/v1/mcp/connections/${encodeURIComponent(connection.id)}/discover`, {});
      const state = await apiV1<unknown>("GET", `/v1/mcp/connections/${encodeURIComponent(connection.id)}/discovery`);
      setMcpDiscovery({ id: connection.id, name: connection.name, payload: state });
      await loadMcpConnections();
    } catch (error) {
      setMcpDiscoveryError(errorMessage(error));
      pushToast(errorMessage(error), "danger");
    } finally {
      setMcpBusyId(null);
    }
  };

  const decideMcpDiscovery = async (decision: "accept" | "reject") => {
    if (!mcpDiscovery || mcpBusyId) return;
    setMcpBusyId(mcpDiscovery.id);
    setMcpDiscoveryError(null);
    try {
      if (decision === "accept") {
        await apiV1("POST", `/v1/mcp/connections/${encodeURIComponent(mcpDiscovery.id)}/discovery/accept`, {});
      } else {
        await apiV1("POST", `/v1/mcp/connections/${encodeURIComponent(mcpDiscovery.id)}/discovery/reject`, {});
      }
      const state = await apiV1<unknown>(
        "GET",
        `/v1/mcp/connections/${encodeURIComponent(mcpDiscovery.id)}/discovery`,
      );
      setMcpDiscovery({ ...mcpDiscovery, payload: state });
      await loadMcpConnections();
      pushToast(decision === "accept" ? "Tools accepted and ready to link to agents." : "Pending discovery rejected.");
    } catch (error) {
      setMcpDiscoveryError(errorMessage(error));
    } finally {
      setMcpBusyId(null);
    }
  };

  const runValidateManifest = async (): Promise<boolean> => {
    let manifest: unknown;
    try {
      manifest = JSON.parse(manifestText);
    } catch {
      setManifestErrors([{ path: "/", message: "Manifest is not valid JSON" }]);
      setManifestValidation(null);
      return false;
    }
    setManifestBusy(true);
    try {
      const result = await apiV1<{
        valid?: boolean;
        digest?: string;
        errors?: Array<{ path?: string; message?: string; code?: string }>;
      }>("POST", "/v1/applications/validate", { manifest });
      setManifestErrors(result.errors ?? []);
      setManifestValidation(result.valid ? `Valid manifest · digest ${String(result.digest ?? "").slice(0, 16)}…` : null);
      return Boolean(result.valid);
    } catch (error) {
      setManifestErrors([{ message: errorMessage(error) }]);
      return false;
    } finally {
      setManifestBusy(false);
    }
  };

  const registerManifest = async () => {
    if (manifestBusy) return;
    let manifest: unknown;
    try {
      manifest = JSON.parse(manifestText);
    } catch {
      setManifestErrors([{ path: "/", message: "Manifest is not valid JSON" }]);
      return;
    }
    setManifestBusy(true);
    setManifestErrors([]);
    try {
      await apiV1("POST", "/v1/applications", { manifest });
      await loadManifests();
      setRegisterOpen(false);
      setManifestText("");
      setManifestValidation(null);
      pushToast("Application manifest registered.");
    } catch (error) {
      const details =
        error && typeof error === "object" && "details" in error
          ? (error as { details?: { errors?: Array<{ path?: string; message?: string; code?: string }> } }).details?.errors
          : undefined;
      if (details && details.length > 0) setManifestErrors(details);
      else setManifestErrors([{ message: errorMessage(error) }]);
    } finally {
      setManifestBusy(false);
    }
  };

  const attentionCount = applications.filter((application) => application.credentialStatus !== "connected").length;
  const filteredHttp = useMemo(
    () =>
      applications.filter((application) => {
        if (filter === "attention") return application.credentialStatus !== "connected";
        if (filter === "connected") return application.credentialStatus === "connected";
        return true;
      }),
    [applications, filter],
  );

  const discoverySummary = useMemo(
    () => (mcpDiscovery ? summarizeDiscovery(mcpDiscovery.payload) : null),
    [mcpDiscovery],
  );

  return (
    <>
      <div className="page-head">
        <div className="page-title-block">
          <h1 className="page-title">Tools</h1>
        </div>
        <div className="page-actions">
          <Button
            variant="primary"
            onClick={openConnectPicker}
            disabled={!canManage}
            title={!canManage ? "Owner or admin access is required" : undefined}
          >
            <Plus size={15} /> Connect tool
          </Button>
        </div>
      </div>

      <div className="subtabs" role="tablist" aria-label="Tool sections">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "discover"}
          className={cx("pill-filter", tab === "discover" && "active")}
          onClick={() => setTab("discover")}
        >
          Discover<span className="faint"> {catalogue.length}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "connected"}
          className={cx("pill-filter", tab === "connected" && "active")}
          onClick={() => setTab("connected")}
        >
          Connected{mcpConnections.length > 0 ? <span className="faint"> {mcpConnections.length}</span> : null}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "http"}
          className={cx("pill-filter", tab === "http" && "active")}
          onClick={() => setTab("http")}
        >
          HTTP{applications.length > 0 ? <span className="faint"> {applications.length}</span> : null}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "apps"}
          className={cx("pill-filter", tab === "apps" && "active")}
          onClick={() => setTab("apps")}
        >
          Apps{manifests.length > 0 ? <span className="faint"> {manifests.length}</span> : null}
        </button>
      </div>

      {tab === "discover" ? (
        <div className="stack" style={{ gap: 18 }}>
          {mcpError ? (
            <div className="callout callout-warning" role="alert">
              <AlertTriangle size={16} />
              <div>{mcpError}</div>
            </div>
          ) : null}

          {mcpConnections.length > 0 ? (
            <section className="tool-catalogue-section">
              <div className="tool-catalogue-section-head">
                <h2 className="card-title">
                  Installed <span className="faint">{mcpConnections.length}</span>
                </h2>
                <button
                  type="button"
                  className="chip-btn"
                  onClick={() => setTab("connected")}
                >
                  Manage
                </button>
              </div>
              <div className="tool-installed-grid">
                {mcpConnections.map((connection) => (
                  <button
                    key={connection.id}
                    type="button"
                    className="tool-installed-card"
                    onClick={() => setTab("connected")}
                  >
                    <span className="tool-catalogue-icon" aria-hidden="true">
                      <ToolIcon
                        id={connection.catalogueId}
                        name={connection.name}
                        iconData={connection.iconData}
                        size={22}
                      />
                    </span>
                    <span className="tool-installed-main">
                      <span className="cell-title">{connection.name}</span>
                      <span className="cell-sub">
                        {endpointHost(connection.serverUrl)}
                        {connection.toolCount > 0
                          ? ` · ${connection.toolCount} tool${connection.toolCount === 1 ? "" : "s"}`
                          : ""}
                      </span>
                    </span>
                    <span className="tool-installed-meta">
                      <Badge tone={mcpStatusTone(connection.status)}>
                        {mcpStatusLabel(connection.status)}
                      </Badge>
                      <ChevronRight size={14} color="var(--muted)" aria-hidden="true" />
                    </span>
                  </button>
                ))}
              </div>
            </section>
          ) : null}

          <section className="tool-catalogue-section">
            <div className="tool-catalogue-toolbar">
              <div className="search-field">
                <Search aria-hidden="true" />
                <input
                  className="search-input"
                  type="search"
                  placeholder="Search connectors"
                  aria-label="Search connectors"
                  value={discoverSearch}
                  onChange={(event) => setDiscoverSearch(event.target.value)}
                />
              </div>
              <div className="row wrap" style={{ gap: 6 }}>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={!canManage}
                  onClick={() => {
                    setMcpFormError(null);
                    setMcpCreateOpen(true);
                  }}
                >
                  <Plus size={14} /> Custom MCP
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={!canManage}
                  onClick={() => {
                    setHttpError(null);
                    setHttpOpen(true);
                  }}
                >
                  <Plus size={14} /> HTTP
                </Button>
              </div>
            </div>

            <div
              className="row wrap"
              role="group"
              aria-label="Filter connectors by category"
              style={{ gap: 6 }}
            >
              {discoverCategories.map((category) => (
                <button
                  key={category}
                  type="button"
                  className={cx("pill-filter", discoverCategory === category && "active")}
                  aria-pressed={discoverCategory === category}
                  onClick={() => setDiscoverCategory(category)}
                >
                  {category}
                </button>
              ))}
            </div>

            <div className="tool-catalogue-section-head" style={{ marginTop: 4 }}>
              <h2 className="card-title">
                All connectors{" "}
                <span className="faint">
                  {filteredDiscoverCatalogue.length +
                    (showDiscoverCustomCards.mcp ? 1 : 0) +
                    (showDiscoverCustomCards.http ? 1 : 0)}
                </span>
              </h2>
            </div>

            <div className="tool-catalogue-grid" aria-label="Default tool connectors">
              {filteredDiscoverCatalogue.map((entry) => {
                const installedCount = connectionCountsByCatalogue.get(entry.id) ?? 0;
                return (
                  <button
                    key={entry.id}
                    type="button"
                    className="tool-catalogue-card"
                    disabled={!canManage}
                    title={
                      canManage
                        ? `Connect ${entry.name}`
                        : "Owner or admin access is required to connect a tool"
                    }
                    onClick={() => openCatalogueForm(entry)}
                  >
                    <span className="tool-catalogue-icon" aria-hidden="true">
                      <ToolIcon id={entry.id} name={entry.name} size={24} />
                    </span>
                    <span className="tool-catalogue-main">
                      <span className="tool-catalogue-name">
                        {entry.name}
                        {installedCount > 0 ? (
                          <span className="tool-catalogue-installed">
                            Connected ×{installedCount}
                          </span>
                        ) : null}
                      </span>
                      <span className="tool-catalogue-desc">{entry.description}</span>
                    </span>
                    <span className="tool-catalogue-action" aria-hidden="true">
                      <Plus size={16} />
                    </span>
                  </button>
                );
              })}
              {showDiscoverCustomCards.mcp ? (
                <button
                  type="button"
                  className="tool-catalogue-card"
                  disabled={!canManage}
                  onClick={() => {
                    setMcpFormError(null);
                    setMcpCreateOpen(true);
                  }}
                >
                  <span className="tool-catalogue-icon" aria-hidden="true">
                    <ToolIcon id="custom-mcp" name="Custom MCP" size={24} />
                  </span>
                  <span className="tool-catalogue-main">
                    <span className="tool-catalogue-name">Custom MCP</span>
                    <span className="tool-catalogue-desc">
                      Connect any remote MCP server by URL.
                    </span>
                  </span>
                  <span className="tool-catalogue-action" aria-hidden="true">
                    <Plus size={16} />
                  </span>
                </button>
              ) : null}
              {showDiscoverCustomCards.http ? (
                <button
                  type="button"
                  className="tool-catalogue-card"
                  disabled={!canManage}
                  onClick={() => {
                    setHttpError(null);
                    setHttpOpen(true);
                  }}
                >
                  <span className="tool-catalogue-icon" aria-hidden="true">
                    <ToolIcon id="http" name="HTTP connection" size={24} />
                  </span>
                  <span className="tool-catalogue-main">
                    <span className="tool-catalogue-name">HTTP connection</span>
                    <span className="tool-catalogue-desc">
                      Connect an internal or external HTTP API.
                    </span>
                  </span>
                  <span className="tool-catalogue-action" aria-hidden="true">
                    <Plus size={16} />
                  </span>
                </button>
              ) : null}
              {filteredDiscoverCatalogue.length === 0 &&
              !showDiscoverCustomCards.mcp &&
              !showDiscoverCustomCards.http ? (
                <div className="provider-picker-empty muted" role="status">
                  No matching connectors
                </div>
              ) : null}
            </div>
          </section>
        </div>
      ) : null}

      {tab === "connected" ? (
        <div className="stack">
          {mcpError ? (
            <div className="callout callout-warning" role="alert">
              <AlertTriangle size={16} />
              <div>{mcpError}</div>
            </div>
          ) : null}

          {mcpLoading && mcpConnections.length === 0 ? (
            <div className="empty-state" role="status">
              <h3>Loading tools…</h3>
            </div>
          ) : mcpConnections.length === 0 ? (
            <div className="card">
              <EmptyState
                icon={<Plug size={20} />}
                title="No tools connected"
                description="Connect services like Linear, GitHub, or Slack, then link them to agents."
                action={
                  <Button variant="primary" onClick={openConnectPicker} disabled={!canManage}>
                    <Plus size={15} /> Connect tool
                  </Button>
                }
              />
            </div>
          ) : (
            <div className="provider-connection-grid">
              {mcpConnections.map((connection) => {
                const isBusy = mcpBusyId === connection.id;
                const host = endpointHost(connection.serverUrl);
                const identity = connection.accountEmail || connection.accountLabel;
                const title = identity || connection.name;
                const subParts: string[] = [];
                if (identity && connection.name && connection.name.toLowerCase() !== identity.toLowerCase()) {
                  subParts.push(connection.name);
                }
                subParts.push(host);
                if (connection.toolCount > 0) {
                  subParts.push(`${connection.toolCount} tool${connection.toolCount === 1 ? "" : "s"}`);
                }
                return (
                  <article key={connection.id} className="provider-connection-card">
                    <div className="provider-connection-head">
                      <div className="row" style={{ gap: 10, minWidth: 0 }}>
                        <span className="provider-brand-tile" aria-hidden="true">
                          <ToolIcon
                            id={connection.catalogueId}
                            name={connection.name}
                            iconData={connection.iconData}
                            size={20}
                          />
                        </span>
                        <div style={{ minWidth: 0 }}>
                          <div className="cell-title" title={title}>{title}</div>
                          <div className="cell-sub">{subParts.join(" · ")}</div>
                        </div>
                      </div>
                      <div className="provider-badge-row">
                        <Badge tone={mcpStatusTone(connection.status)}>{mcpStatusLabel(connection.status)}</Badge>
                      </div>
                    </div>

                    {connection.lastError ? (
                      <div className="callout callout-warning" style={{ marginTop: 10 }}>
                        <AlertTriangle size={15} />
                        <div>{connection.lastError}</div>
                      </div>
                    ) : null}

                    {canManage ? (
                      <div className="row wrap provider-connection-actions">
                        {connection.authType === "oauth" ? (
                          <>
                            <Button
                              size="sm"
                              variant={connection.status === "connected" ? "secondary" : "primary"}
                              disabled={Boolean(mcpBusyId)}
                              onClick={() => void startMcpOAuth(connection)}
                            >
                              {connection.status === "connected" ? "Reconnect" : "Connect OAuth"}
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              disabled={Boolean(mcpBusyId)}
                              onClick={() => {
                                setMcpOauthTarget(connection);
                                setMcpOauthClientId("");
                                setMcpOauthClientSecret("");
                                setMcpOauthScope("");
                                setMcpOauthError(null);
                              }}
                            >
                              <KeyRound size={13} /> OAuth client
                            </Button>
                            {connection.status === "connected" ? (
                              <Button
                                size="sm"
                                variant="ghost"
                                disabled={Boolean(mcpBusyId)}
                                onClick={() => void disconnectMcpOAuth(connection)}
                              >
                                Disconnect
                              </Button>
                            ) : null}
                          </>
                        ) : null}
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={Boolean(mcpBusyId)}
                          onClick={() => void discoverMcp(connection)}
                        >
                          <RefreshCw size={13} /> {isBusy ? "Discovering…" : "Discover tools"}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={Boolean(mcpBusyId)}
                          onClick={() => {
                            setRemoveError(null);
                            setRemoveTarget(connection);
                          }}
                        >
                          <Trash2 size={13} /> Remove
                        </Button>
                      </div>
                    ) : null}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      ) : null}

      {tab === "http" ? (
        <div className="stack">
          <div className="row-between wrap">
            <div className="subtabs" style={{ marginBottom: 0 }} aria-label="Filter HTTP connections">
              <button
                type="button"
                className={cx("pill-filter", filter === "all" && "active")}
                onClick={() => setFilter("all")}
              >
                All <span className="faint">{applications.length}</span>
              </button>
              <button
                type="button"
                className={cx("pill-filter", filter === "attention" && "active")}
                onClick={() => setFilter("attention")}
              >
                Needs attention <span className="faint">{attentionCount}</span>
              </button>
              <button
                type="button"
                className={cx("pill-filter", filter === "connected" && "active")}
                onClick={() => setFilter("connected")}
              >
                Connected <span className="faint">{applications.length - attentionCount}</span>
              </button>
            </div>
            {runtimeMode === "live" ? (
              <Button
                size="sm"
                variant="secondary"
                disabled={!canManage}
                title={!canManage ? "Workspace admin access is required to create HTTP connections" : undefined}
                onClick={() => {
                  setHttpError(null);
                  setHttpOpen(true);
                }}
              >
                <Plus size={14} /> New HTTP connection
              </Button>
            ) : null}
          </div>

          {attentionCount > 0 ? (
            <div className="callout callout-warning">
              <AlertTriangle size={16} />
              <div>
                <strong>
                  {attentionCount} connection{attentionCount === 1 ? "" : "s"} need attention.
                </strong>{" "}
                Reconnect to unblock runs and deployments.
              </div>
            </div>
          ) : null}

          {fixtureMode === "empty" || applications.length === 0 ? (
            <div className="card">
              <EmptyState
                icon={<Plug size={20} />}
                title="No HTTP connections"
                description="Connect an internal or external HTTP API for tools to call."
                action={
                  runtimeMode === "live" ? (
                    <Button
                      variant="secondary"
                      disabled={!canManage}
                      onClick={() => {
                        setHttpError(null);
                        setHttpOpen(true);
                      }}
                    >
                      <Plus size={15} /> New HTTP connection
                    </Button>
                  ) : undefined
                }
              />
            </div>
          ) : filteredHttp.length === 0 ? (
            <EmptyState
              icon={<Plug size={20} />}
              title="No connections match this filter"
              description="Try another filter."
              action={
                <Button variant="secondary" onClick={() => setFilter("all")}>
                  Clear filter
                </Button>
              }
            />
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Connection</th>
                    <th className="hide-mobile">Kind</th>
                    <th>Credential</th>
                    <th className="hide-mobile">Used by</th>
                    <th className="hide-mobile">Last checked</th>
                    <th className="hide-mobile" aria-label="Open" />
                  </tr>
                </thead>
                <tbody>
                  {filteredHttp.map((application) => (
                    <tr
                      key={application.id}
                      className="clickable"
                      onClick={() => navigate(`/tools/${application.id}`)}
                    >
                      <td>
                        <div className="agent-name-cell">
                          <span className="agent-icon" aria-hidden="true">
                            <ToolIcon id="http" size={16} />
                          </span>
                          <div>
                            <div className="cell-title">{application.name}</div>
                            <div className="cell-sub">{application.description}</div>
                          </div>
                        </div>
                      </td>
                      <td className="hide-mobile">{application.kind}</td>
                      <td>
                        <Badge tone={credentialTone(application.credentialStatus)}>
                          {credentialLabel(application.credentialStatus)}
                        </Badge>
                      </td>
                      <td className="hide-mobile">
                        {application.usedBy.length === 0 ? (
                          <span className="faint">Unused</span>
                        ) : (
                          <span>
                            {application.usedBy.length} agent{application.usedBy.length === 1 ? "" : "s"}
                          </span>
                        )}
                      </td>
                      <td className="hide-mobile">{application.lastChecked}</td>
                      <td className="hide-mobile" style={{ textAlign: "right" }}>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={(event) => {
                            event.stopPropagation();
                            navigate(`/tools/${application.id}`);
                          }}
                        >
                          Open <ChevronRight size={14} />
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : null}

      {tab === "apps" ? (
        <section className="card card-pad">
          <div className="row-between wrap" style={{ alignItems: "flex-start", marginBottom: 12 }}>
            <h2 className="card-title">Registered applications</h2>
            {runtimeMode === "live" ? (
              <div className="row wrap">
                <Button size="sm" variant="ghost" onClick={() => void loadManifests()}>
                  Refresh
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={!canManage}
                  title={!canManage ? "Workspace admin access is required to register manifests" : undefined}
                  onClick={() => {
                    setManifestText("");
                    setManifestErrors([]);
                    setManifestValidation(null);
                    setRegisterOpen(true);
                  }}
                >
                  Register manifest
                </Button>
              </div>
            ) : null}
          </div>
          {manifestError ? (
            <div className="callout callout-warning" style={{ marginBottom: 12 }}>
              <AlertTriangle size={16} />
              <div>Application manifests could not be loaded: {manifestError}</div>
            </div>
          ) : manifests.length === 0 ? (
            <p className="muted" style={{ fontSize: 12.5, margin: 0 }}>
              No application manifests registered yet.
            </p>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Application</th>
                    <th>Version</th>
                    <th>Tools</th>
                    <th>Status</th>
                    <th aria-label="Actions" />
                  </tr>
                </thead>
                <tbody>
                  {manifests.map((manifest) => {
                    const manifestBody = (manifest.manifest ?? {}) as Record<string, unknown>;
                    const tools = Array.isArray(manifestBody.tools) ? manifestBody.tools.length : 0;
                    const enabled = manifest.enabled !== false;
                    return (
                      <tr key={String(manifest.id)}>
                        <td>
                          <div className="cell-title">
                            {String(manifestBody.title ?? manifestBody.name ?? manifest.name ?? "Application")}
                          </div>
                          <div className="cell-sub">{String(manifestBody.description ?? manifestBody.name ?? "")}</div>
                        </td>
                        <td className="mono">{String(manifest.version ?? manifestBody.version ?? "—")}</td>
                        <td>{tools} tools</td>
                        <td>
                          <Badge tone={enabled ? "success" : "neutral"}>{enabled ? "Enabled" : "Disabled"}</Badge>
                        </td>
                        <td style={{ textAlign: "right" }}>
                          {enabled ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              disabled={!canManage || manifestBusy}
                              onClick={() => {
                                setManifestBusy(true);
                                void apiV1(
                                  "POST",
                                  `/v1/applications/${encodeURIComponent(String(manifest.id))}/disable`,
                                  {},
                                )
                                  .then(async () => {
                                    await loadManifests();
                                    pushToast("Application manifest disabled.");
                                  })
                                  .catch((error) => pushToast(errorMessage(error), "danger"))
                                  .finally(() => setManifestBusy(false));
                              }}
                            >
                              Disable
                            </Button>
                          ) : (
                            <span className="faint" style={{ fontSize: 12 }}>
                              Disabled
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}

      <Modal open={pickerOpen && canManage} title="Connect tool" onClose={() => setPickerOpen(false)} size="lg">
        <div className="provider-picker">
          <div className="search-field">
            <Search aria-hidden="true" />
            <input
              ref={pickerInputRef}
              className="search-input"
              type="search"
              placeholder="Search tools"
              aria-label="Search tools"
              value={pickerSearch}
              onChange={(event) => setPickerSearch(event.target.value)}
            />
          </div>
          <div
            className="row wrap"
            role="group"
            aria-label="Filter tools by category"
            style={{ gap: 6 }}
          >
            {pickerCategories.map((category) => (
              <button
                key={category}
                type="button"
                className={cx("pill-filter", pickerCategory === category && "active")}
                aria-pressed={pickerCategory === category}
                onClick={() => setPickerCategory(category)}
              >
                {category}
              </button>
            ))}
          </div>
          <div className="provider-picker-grid" role="list" aria-label="Tools catalogue">
            {filteredCatalogue.map((entry) => (
              <button
                key={entry.id}
                type="button"
                className="provider-pick-card"
                style={{ width: "100%", textAlign: "left" }}
                onClick={() => openCatalogueForm(entry)}
              >
                <ToolIcon id={entry.id} name={entry.name} size={22} />
                <span className="provider-pick-name">{entry.name}</span>
              </button>
            ))}
            {showCustomCards.mcp ? (
              <button
                type="button"
                className="provider-pick-card"
                style={{ width: "100%", textAlign: "left" }}
                onClick={() => {
                  setPickerOpen(false);
                  setMcpFormError(null);
                  setMcpCreateOpen(true);
                }}
              >
                <ToolIcon id="custom-mcp" size={22} />
                <span className="provider-pick-name">Custom MCP</span>
              </button>
            ) : null}
            {showCustomCards.http ? (
              <button
                type="button"
                className="provider-pick-card"
                style={{ width: "100%", textAlign: "left" }}
                onClick={() => {
                  setPickerOpen(false);
                  setHttpError(null);
                  setHttpOpen(true);
                }}
              >
                <ToolIcon id="http" size={22} />
                <span className="provider-pick-name">HTTP connection</span>
              </button>
            ) : null}
            {filteredCatalogue.length === 0 && !showCustomCards.mcp && !showCustomCards.http ? (
              <div role="status" className="provider-picker-empty muted">
                No matching tools
              </div>
            ) : null}
          </div>
        </div>
      </Modal>

      <Modal
        open={selectedCatalogue !== null}
        title={selectedCatalogue ? `Connect ${selectedCatalogue.name}` : "Connect tool"}
        description={selectedCatalogue?.description}
        onClose={() => {
          if (catSubmitting) return;
          setSelectedCatalogue(null);
        }}
        footer={
          <>
            <Button variant="secondary" onClick={() => setSelectedCatalogue(null)} disabled={catSubmitting}>
              Cancel
            </Button>
            <Button variant="primary" onClick={() => void submitCatalogueConnection()} disabled={catSubmitting}>
              {catSubmitting
                ? "Connecting…"
                : catAuthType === "oauth"
                  ? "Save & connect"
                  : "Connect"}
            </Button>
          </>
        }
      >
        {catError ? (
          <div className="callout callout-danger" role="alert" style={{ marginBottom: 12 }}>
            <AlertTriangle size={16} />
            <div>{catError}</div>
          </div>
        ) : null}
        {selectedCatalogue ? (
          <div className="stack" style={{ gap: 12 }}>
            <Field
              label="Connection name"
              hint="A label to tell connections apart. The authorized account email is shown automatically once connected."
            >
              <input
                className="text-input"
                value={catName}
                onChange={(event) => setCatName(event.target.value)}
                placeholder={`${selectedCatalogue.name} — Workspace`}
                autoFocus
              />
            </Field>
            <Field label="Authentication">
              <select
                className="select-input"
                style={{ width: "100%" }}
                value={catAuthType}
                onChange={(event) => setCatAuthType(event.target.value as "oauth" | "bearer")}
              >
                <option value="oauth">OAuth 2.1</option>
                <option value="bearer">Bearer token</option>
              </select>
            </Field>
            {catAuthType === "oauth" && selectedCatalogue.requiresSetup ? (
              <>
                <div className="callout callout-info">
                  <ShieldCheck size={16} />
                  <div>
                    OAuth app setup required: {selectedCatalogue.setupNote ??
                      "enter the provider OAuth client credentials below."}
                  </div>
                </div>
                <div className="section-grid">
                  <Field label="OAuth client ID" optional>
                    <input
                      className="text-input"
                      value={catClientId}
                      onChange={(event) => setCatClientId(event.target.value)}
                      placeholder="client_id"
                    />
                  </Field>
                  <PasswordField
                    id="catalogue-oauth-secret"
                    label="OAuth client secret"
                    value={catClientSecret}
                    onChange={setCatClientSecret}
                    autoComplete="new-password"
                    placeholder="client secret"
                  />
                </div>
                <Field label="Scope" optional>
                  <input
                    className="text-input"
                    value={catScope}
                    onChange={(event) => setCatScope(event.target.value)}
                    placeholder="e.g. tools:read"
                  />
                </Field>
              </>
            ) : null}
            {catAuthType === "bearer" ? (
              <PasswordField
                id="catalogue-bearer-token"
                label="Bearer token"
                value={catToken}
                onChange={setCatToken}
                autoComplete="off"
                placeholder="Paste token"
              />
            ) : null}
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={catRequireApproval}
                onChange={(event) => setCatRequireApproval(event.target.checked)}
              />
              <span>Require approval for tool calls</span>
            </label>
          </div>
        ) : null}
      </Modal>

      <Modal
        open={removeTarget !== null}
        title={removeTarget ? `Remove ${removeTarget.name}?` : "Remove connection"}
        description="Agents linked to this connection will lose access to its tools."
        onClose={() => {
          if (removing) return;
          setRemoveTarget(null);
        }}
        footer={
          <>
            <Button variant="secondary" onClick={() => setRemoveTarget(null)} disabled={removing}>
              Cancel
            </Button>
            <Button variant="danger" onClick={() => void confirmRemoveMcp()} disabled={removing}>
              {removing ? "Removing…" : "Remove"}
            </Button>
          </>
        }
      >
        {removeError ? (
          <div className="callout callout-danger" role="alert">
            <AlertTriangle size={16} />
            <div>{removeError}</div>
          </div>
        ) : (
          <p className="muted" style={{ fontSize: 13, margin: 0 }}>
            Stored credentials for <strong style={{ color: "var(--ink)" }}>{removeTarget?.name}</strong> will be deleted from this Agent Server.
          </p>
        )}
      </Modal>

      <Modal
        open={mcpCreateOpen}
        title="Custom MCP connection"
        description="Secrets are encrypted on this Agent Server."
        onClose={() => setMcpCreateOpen(false)}
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setMcpCreateOpen(false)} disabled={mcpCreating}>Cancel</Button>
            <Button variant="primary" onClick={() => void createMcpConnection()} disabled={mcpCreating}>
              {mcpCreating ? "Creating…" : "Create connection"}
            </Button>
          </>
        }
      >
        {mcpFormError ? (
          <div className="callout callout-danger" role="alert" style={{ marginBottom: 12 }}>
            <AlertTriangle size={16} />
            <div>{mcpFormError}</div>
          </div>
        ) : null}
        <div className="section-grid">
          <Field label="Name">
            <input
              className="text-input"
              value={mcpForm.name}
              onChange={(event) => setMcpForm({ ...mcpForm, name: event.target.value })}
              placeholder="e.g. Field MCP"
              autoFocus
            />
          </Field>
          <Field label="Server URL">
            <input
              className="text-input"
              value={mcpForm.serverUrl}
              onChange={(event) => setMcpForm({ ...mcpForm, serverUrl: event.target.value })}
              placeholder="https://mcp.example.com/mcp"
            />
          </Field>
          <Field label="Transport">
            <select
              className="select-input"
              style={{ width: "100%" }}
              value={mcpForm.transport}
              onChange={(event) => setMcpForm({ ...mcpForm, transport: event.target.value as "streamable_http" | "sse" })}
            >
              <option value="streamable_http">streamable_http</option>
              <option value="sse">sse</option>
            </select>
          </Field>
          <Field label="Authentication">
            <select
              className="select-input"
              style={{ width: "100%" }}
              value={mcpForm.authType}
              onChange={(event) => setMcpForm({ ...mcpForm, authType: event.target.value as "none" | "bearer" | "oauth" })}
            >
              <option value="none">None</option>
              <option value="bearer">Bearer token</option>
              <option value="oauth">OAuth 2.1</option>
            </select>
          </Field>
        </div>
        <Field label="Description" optional>
          <input
            className="text-input"
            value={mcpForm.description}
            onChange={(event) => setMcpForm({ ...mcpForm, description: event.target.value })}
            placeholder="What this MCP server provides"
          />
        </Field>
        {mcpForm.authType === "bearer" ? (
          <PasswordField
            id="mcp-bearer-token"
            label="Bearer token"
            value={mcpForm.token}
            onChange={(value) => setMcpForm({ ...mcpForm, token: value })}
            autoComplete="off"
            placeholder="Bearer token"
          />
        ) : null}
        {mcpForm.authType === "oauth" ? (
          <div className="section-grid">
            <Field label="OAuth client ID" optional>
              <input
                className="text-input"
                value={mcpForm.clientId}
                onChange={(event) => setMcpForm({ ...mcpForm, clientId: event.target.value })}
                placeholder="client id"
              />
            </Field>
            <Field label="OAuth client secret" optional>
              <input
                className="text-input"
                type="password"
                value={mcpForm.clientSecret}
                onChange={(event) => setMcpForm({ ...mcpForm, clientSecret: event.target.value })}
                autoComplete="new-password"
                placeholder="client secret"
              />
            </Field>
            <Field label="Scope" optional>
              <input
                className="text-input"
                value={mcpForm.scope}
                onChange={(event) => setMcpForm({ ...mcpForm, scope: event.target.value })}
                placeholder="e.g. tools:read"
              />
            </Field>
          </div>
        ) : null}
        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={mcpForm.requiresApproval}
            onChange={(event) => setMcpForm({ ...mcpForm, requiresApproval: event.target.checked })}
          />
          <span>Require approval for tool calls from this connection</span>
        </label>
      </Modal>

      <Modal
        open={mcpOauthTarget !== null}
        title={mcpOauthTarget ? `OAuth client · ${mcpOauthTarget.name}` : "MCP OAuth client"}
        description="Changing the client requires reauthorization."
        onClose={() => {
          if (mcpOauthBusy) return;
          setMcpOauthTarget(null);
          setMcpOauthError(null);
        }}
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setMcpOauthTarget(null)} disabled={mcpOauthBusy}>Cancel</Button>
            <Button variant="primary" onClick={() => void saveMcpOauthClient()} disabled={mcpOauthBusy}>
              {mcpOauthBusy ? "Saving…" : "Save OAuth client"}
            </Button>
          </>
        }
      >
        {mcpOauthError ? (
          <div className="callout callout-danger" role="alert" style={{ marginBottom: 12 }}>
            <AlertTriangle size={16} />
            <div>{mcpOauthError}</div>
          </div>
        ) : null}
        {mcpOauthTarget?.oauthCallbackUrl ? (
          <Field label="Callback URL" hint="Register this redirect URI with your OAuth app.">
            <div className="row" style={{ gap: 8 }}>
              <input className="text-input mono" value={mcpOauthTarget.oauthCallbackUrl} readOnly />
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  void navigator.clipboard
                    ?.writeText(mcpOauthTarget.oauthCallbackUrl!)
                    .then(() => pushToast("Callback URL copied."));
                }}
              >
                <Copy size={13} /> Copy
              </Button>
            </div>
          </Field>
        ) : null}
        <Field label="Client ID" optional>
          <input
            className="text-input"
            value={mcpOauthClientId}
            onChange={(event) => setMcpOauthClientId(event.target.value)}
            placeholder="client_id"
            autoFocus
          />
        </Field>
        <PasswordField
          id="mcp-oauth-client-secret"
          label="Client secret"
          value={mcpOauthClientSecret}
          onChange={setMcpOauthClientSecret}
          autoComplete="new-password"
          placeholder="New secret"
        />
        <Field label="Scope" optional>
          <input
            className="text-input"
            value={mcpOauthScope}
            onChange={(event) => setMcpOauthScope(event.target.value)}
            placeholder="e.g. tools:read"
          />
        </Field>
      </Modal>

      <Modal
        open={mcpDiscovery !== null}
        title={mcpDiscovery ? `Discovery · ${mcpDiscovery.name}` : "MCP discovery"}
        description="Accepting updates the catalog available to agents."
        onClose={() => setMcpDiscovery(null)}
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setMcpDiscovery(null)} disabled={Boolean(mcpBusyId)}>
              Close
            </Button>
            {discoverySummary?.hasPending ? (
              <>
                <Button
                  variant="secondary"
                  onClick={() => void decideMcpDiscovery("reject")}
                  disabled={!canManage || Boolean(mcpBusyId)}
                >
                  Reject pending
                </Button>
                <Button
                  variant="primary"
                  onClick={() => void decideMcpDiscovery("accept")}
                  disabled={!canManage || Boolean(mcpBusyId)}
                >
                  {mcpBusyId ? "Working…" : "Accept all"}
                </Button>
              </>
            ) : null}
          </>
        }
      >
        {mcpDiscoveryError ? (
          <div className="callout callout-danger" role="alert" style={{ marginBottom: 12 }}>
            <AlertTriangle size={16} />
            <div>{mcpDiscoveryError}</div>
          </div>
        ) : null}
        {discoverySummary ? (
          <div className="stack" style={{ gap: 10 }}>
            <div className="provider-capability-row">
              <Badge tone="success">{discoverySummary.added.length} added</Badge>
              <Badge tone="info">{discoverySummary.changed.length} changed</Badge>
              <Badge tone={discoverySummary.removed.length > 0 ? "warning" : "neutral"}>
                {discoverySummary.removed.length} removed
              </Badge>
              <Badge tone="neutral">{discoverySummary.unchangedCount} unchanged</Badge>
              {discoverySummary.acceptedCount > 0 ? (
                <Badge tone="neutral">{discoverySummary.acceptedCount} accepted</Badge>
              ) : null}
            </div>
            {discoverySummary.added.length > 0 ? (
              <div className="cell-sub">
                <strong>Added:</strong> <span className="mono">{discoverySummary.added.join(", ")}</span>
              </div>
            ) : null}
            {discoverySummary.changed.length > 0 ? (
              <div className="cell-sub">
                <strong>Changed:</strong> <span className="mono">{discoverySummary.changed.join(", ")}</span>
              </div>
            ) : null}
            {discoverySummary.removed.length > 0 ? (
              <div className="cell-sub">
                <strong>Removed:</strong> <span className="mono">{discoverySummary.removed.join(", ")}</span>
              </div>
            ) : null}
            <details className="muted-box">
              <summary style={{ cursor: "pointer", fontSize: 12.5, fontWeight: 600 }}>
                Raw discovery JSON
              </summary>
              <pre className="code-block" style={{ marginTop: 8 }}>
                {JSON.stringify(mcpDiscovery?.payload ?? {}, null, 2)}
              </pre>
            </details>
          </div>
        ) : null}
      </Modal>

      <Modal
        open={httpOpen}
        title="New HTTP connection"
        description="Secrets stay server-side."
        onClose={() => setHttpOpen(false)}
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setHttpOpen(false)} disabled={httpBusy}>Cancel</Button>
            <Button variant="primary" onClick={() => void createHttpConnection()} disabled={httpBusy}>
              {httpBusy ? "Creating…" : "Create HTTP connection"}
            </Button>
          </>
        }
      >
        {httpError ? (
          <div className="callout callout-danger" role="alert" style={{ marginBottom: 12 }}>
            <AlertTriangle size={16} />
            <div>{httpError}</div>
          </div>
        ) : null}
        <div className="section-grid">
          <Field label="Name">
            <input className="text-input" value={httpName} onChange={(event) => setHttpName(event.target.value)} placeholder="e.g. Billing service" autoFocus />
          </Field>
          <Field label="Base URL">
            <input className="text-input" value={httpBaseUrl} onChange={(event) => setHttpBaseUrl(event.target.value)} placeholder="https://billing.example.com" />
          </Field>
          <Field label="Health path" optional>
            <input className="text-input" value={httpHealthPath} onChange={(event) => setHttpHealthPath(event.target.value)} placeholder="/health" />
          </Field>
          <Field label="Secret reference ID" optional>
            <input className="text-input" value={httpSecretRefId} onChange={(event) => setHttpSecretRefId(event.target.value)} placeholder="secret ref ID" />
          </Field>
        </div>
      </Modal>

      <Modal
        open={registerOpen}
        title="Register application manifest"
        description="Validate, then register an immutable digest."
        onClose={() => setRegisterOpen(false)}
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setRegisterOpen(false)} disabled={manifestBusy}>Cancel</Button>
            <Button variant="secondary" onClick={() => void runValidateManifest()} disabled={manifestBusy}>
              Validate
            </Button>
            <Button variant="primary" onClick={() => void registerManifest()} disabled={manifestBusy || manifestText.trim() === ""}>
              {manifestBusy ? "Working…" : "Register manifest"}
            </Button>
          </>
        }
      >
        {manifestValidation ? (
          <div className="callout callout-success" role="status" style={{ marginBottom: 12 }}>
            <CheckCircle2 size={16} />
            <div>{manifestValidation}</div>
          </div>
        ) : null}
        {manifestErrors.length > 0 ? (
          <div className="callout callout-danger" role="alert" style={{ marginBottom: 12 }}>
            <AlertTriangle size={16} />
            <div>
              <strong>Validation failed</strong>
              <ul className="plain-list" style={{ marginTop: 6 }}>
                {manifestErrors.slice(0, 8).map((error, index) => (
                  <li key={index} style={{ fontSize: 12.5 }}>
                    <span className="mono">{error.path ?? error.code ?? "error"}</span>: {error.message ?? "invalid"}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        ) : null}
        <Field label="Manifest (JSON)">
          <textarea
            className="textarea-input"
            style={{ minHeight: 320, fontFamily: "var(--font-mono)", fontSize: 12 }}
            value={manifestText}
            onChange={(event) => {
              setManifestText(event.target.value);
              setManifestErrors([]);
              setManifestValidation(null);
            }}
            spellCheck={false}
            placeholder='{ "kind": "Application", "name": "field", "version": "1.0.0", ... }'
          />
        </Field>
      </Modal>
    </>
  );
}

export function ApplicationDetail({ applicationId }: { applicationId: string }) {
  const { applications, allAgents, navigate, role, pushToast, reconnectApplication, runtimeMode, permissions, refresh } = useAgentsUi();
  const application = applications.find((item) => item.id === applicationId);
  const canManage = runtimeMode === "fixture" ? role !== "member" : permissions.manageTools;
  const [credentialDialog, setCredentialDialog] = useState<"reconnect" | "rotate" | null>(null);
  const [credentialBusy, setCredentialBusy] = useState(false);
  const [credentialError, setCredentialError] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<string | null>(null);
  const [liveDetail, setLiveDetail] = useState<Record<string, unknown> | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [rotations, setRotations] = useState<Array<Record<string, unknown>>>([]);
  const [revokeOpen, setRevokeOpen] = useState(false);
  const [revokeReason, setRevokeReason] = useState("");
  const [revokeBusy, setRevokeBusy] = useState(false);
  const [revokeError, setRevokeError] = useState<string | null>(null);
  const [httpDetail, setHttpDetail] = useState<Record<string, unknown> | null>(null);
  const [httpEditOpen, setHttpEditOpen] = useState(false);
  const [httpEditName, setHttpEditName] = useState("");
  const [httpEditBaseUrl, setHttpEditBaseUrl] = useState("");
  const [httpEditHealthPath, setHttpEditHealthPath] = useState("/health");
  const [httpEditSecretRefId, setHttpEditSecretRefId] = useState("");
  const [httpEditError, setHttpEditError] = useState<string | null>(null);
  const [httpEditBusy, setHttpEditBusy] = useState(false);
  const [httpDeleteOpen, setHttpDeleteOpen] = useState(false);
  const [httpDeleteBusy, setHttpDeleteBusy] = useState(false);
  const [httpDeleteError, setHttpDeleteError] = useState<string | null>(null);

  const loadConnection = async () => {
    if (runtimeMode !== "live" || !applicationId) return;
    try {
      const payload = await apiV1<{ connection?: Record<string, unknown> }>(
        "GET",
        `/v1/connections/${encodeURIComponent(applicationId)}`,
      );
      setLiveDetail(payload.connection ?? null);
      setDetailError(null);
      if (applicationId.startsWith("http:")) {
        const nativeId = applicationId.slice("http:".length);
        try {
          const httpPayload = await apiV1<{ connection?: Record<string, unknown> }>(
            "GET",
            `/v1/http-connections/${encodeURIComponent(nativeId)}`,
          );
          setHttpDetail(httpPayload.connection ?? null);
        } catch {
          setHttpDetail(null);
        }
      } else {
        setHttpDetail(null);
      }
      if (canManage) {
        try {
          const history = await apiV1<{ rotations?: Array<Record<string, unknown>> }>(
            "GET",
            `/v1/connections/${encodeURIComponent(applicationId)}/rotations`,
          );
          setRotations(history.rotations ?? []);
        } catch {
          setRotations([]);
        }
      }
    } catch (error) {
      setDetailError(errorMessage(error));
    }
  };

  useEffect(() => {
    void loadConnection();
  }, [applicationId, runtimeMode, canManage]);

  if (!application) {
    return (
      <EmptyState
        icon={<Plug size={20} />}
        title="Application not found"
        description="It may have been disconnected."
        action={
          <Button variant="secondary" onClick={() => navigate("/tools")}>
            <ArrowLeft size={15} /> Back to Tools
          </Button>
        }
      />
    );
  }

  const affectedAgents = application.usedBy
    .map((name) => allAgents.find((agent) => agent.name === name))
    .filter((agent): agent is NonNullable<typeof agent> => Boolean(agent));
  const isConnected = application.credentialStatus === "connected";
  const liveKind = application.id.includes(":") ? application.id.split(":")[0]! : "";
  const credentialVersion =
    typeof liveDetail?.credentialVersion === "number" ? liveDetail.credentialVersion : 0;

  const rotateLiveCredential = async (payload: {
    apiKey?: string;
    token?: string;
    secretRefId?: string;
    reference?: string;
  }) => {
    setCredentialBusy(true);
    setCredentialError(null);
    try {
      const result = await apiV1<{ rotationId?: string; credentialVersion?: number }>(
        "POST",
        `/v1/connections/${encodeURIComponent(application.id)}/rotate`,
        { expectedVersion: credentialVersion, ...payload },
      );
      setCredentialDialog(null);
      await loadConnection();
      await refresh();
      pushToast(
        `${application.name} credential rotated to v${result.credentialVersion ?? credentialVersion + 1}.`,
      );
    } catch (error) {
      setCredentialError(errorMessage(error));
    } finally {
      setCredentialBusy(false);
    }
  };

  const revokeLiveCredential = async () => {
    setRevokeBusy(true);
    setRevokeError(null);
    try {
      await apiV1("POST", `/v1/connections/${encodeURIComponent(application.id)}/revoke`, {
        ...(revokeReason.trim() ? { reason: revokeReason.trim() } : {}),
      });
      setRevokeOpen(false);
      setRevokeReason("");
      await loadConnection();
      await refresh();
      pushToast(`${application.name} credential revoked.`);
    } catch (error) {
      setRevokeError(errorMessage(error));
    } finally {
      setRevokeBusy(false);
    }
  };

  const openHttpEdit = () => {
    if (!httpDetail) return;
    setHttpEditName(String(httpDetail.name ?? ""));
    setHttpEditBaseUrl(String(httpDetail.baseUrl ?? ""));
    setHttpEditHealthPath(String(httpDetail.healthPath ?? "/health"));
    setHttpEditSecretRefId("");
    setHttpEditError(null);
    setHttpEditOpen(true);
  };

  const saveHttpConnection = async () => {
    if (httpEditBusy || liveKind !== "http") return;
    const name = httpEditName.trim();
    const baseUrl = httpEditBaseUrl.trim();
    const healthPath = httpEditHealthPath.trim() || "/health";
    if (!name || !baseUrl) {
      setHttpEditError("Name and base URL are required.");
      return;
    }
    setHttpEditBusy(true);
    setHttpEditError(null);
    try {
      await apiV1("PATCH", `/v1/http-connections/${encodeURIComponent(application.id.slice("http:".length))}`, {
        revision: Number(httpDetail?.revision ?? 1),
        name,
        baseUrl,
        healthPath,
        ...(httpEditSecretRefId.trim() ? { secretRefId: httpEditSecretRefId.trim() } : {}),
      });
      await loadConnection();
      await refresh();
      setHttpEditOpen(false);
      pushToast(`HTTP connection “${name}” updated.`);
    } catch (error) {
      setHttpEditError(errorMessage(error));
    } finally {
      setHttpEditBusy(false);
    }
  };

  const deleteHttpConnection = async () => {
    if (httpDeleteBusy || liveKind !== "http") return;
    setHttpDeleteBusy(true);
    setHttpDeleteError(null);
    try {
      const result = await apiV1<{ deleted?: boolean; disabled?: boolean; references?: number }>(
        "DELETE",
        `/v1/http-connections/${encodeURIComponent(application.id.slice("http:".length))}`,
      );
      setHttpDeleteOpen(false);
      await loadConnection();
      await refresh();
      if (result.deleted) {
        pushToast(`HTTP connection “${application.name}” deleted.`);
        navigate("/tools");
      } else {
        pushToast(
          `HTTP connection disabled (${result.references ?? 0} tools reference it).`,
        );
      }
    } catch (error) {
      setHttpDeleteError(errorMessage(error));
    } finally {
      setHttpDeleteBusy(false);
    }
  };

  return (
    <>
      <div className="breadcrumbs">
        <button type="button" onClick={() => navigate("/tools")}>
          Tools
        </button>
        <ChevronRight size={13} />
        <span>{application.name}</span>
      </div>
      <div className="page-head">
        <div className="page-title-block">
          <div className="row wrap" style={{ gap: 9 }}>
            <h1 className="page-title">{application.name}</h1>
            <Badge tone={credentialTone(application.credentialStatus)}>
              {credentialLabel(application.credentialStatus)}
            </Badge>
            {runtimeMode === "live" && liveKind ? <Badge tone="neutral">{liveKind} connection</Badge> : null}
          </div>
          <p className="page-subtitle">{application.description}</p>
        </div>
        <div className="page-actions">
          {runtimeMode === "live" ? (
            <Button
              variant="secondary"
              disabled={!canManage || testing}
              title={!canManage ? "Owner or admin access is required to test a connection" : undefined}
              onClick={() => {
                setTesting(true);
                setTestResult(null);
                void apiV1<{ result?: { ok?: boolean; status?: string; message?: string } }>(
                  "POST",
                  `/v1/connections/${encodeURIComponent(application.id)}/test`,
                  {},
                )
                  .then((response) => {
                    const result = response.result ?? {};
                    const summary = `${result.ok === false ? "Test failed" : "Test succeeded"}${result.status ? ` · ${result.status}` : ""}${result.message ? ` · ${result.message}` : ""}`;
                    setTestResult(summary);
                    pushToast(summary, result.ok === false ? "danger" : "success");
                  })
                  .catch((error) => {
                    setTestResult(errorMessage(error));
                    pushToast(errorMessage(error), "danger");
                  })
                  .finally(() => setTesting(false));
              }}
            >
              {testing ? "Testing…" : "Test connection"}
            </Button>
          ) : null}
          <Button variant="secondary" onClick={() => navigate("/tools")}>
            <ArrowLeft size={14} /> All tools
          </Button>
        </div>
      </div>

      {testResult ? (
        <div className={`callout ${testResult.startsWith("Test failed") ? "callout-danger" : "callout-info"}`} style={{ marginBottom: 16 }} role="status">
          <Plug size={16} />
          <div>{testResult}</div>
        </div>
      ) : null}
      {detailError ? (
        <div className="callout callout-warning" style={{ marginBottom: 16 }}>
          <AlertTriangle size={16} />
          <div>Connection detail could not be refreshed: {detailError}</div>
        </div>
      ) : null}

      {!isConnected ? (
        <div className="callout callout-danger" style={{ marginBottom: 16 }}>
          <AlertTriangle size={16} />
          <div>
            <strong>Credential needs attention.</strong> Reconnect to restore access.
          </div>
        </div>
      ) : null}

      <div className="section-grid" style={{ marginBottom: 16 }}>
        <section className="card card-pad">
          <div className="card-head">
            <div>
              <h2 className="card-title">Connection details</h2>
            </div>
            <Plug size={18} color="var(--muted)" />
          </div>
          <div className="kv-list">
            <div className="kv-row">
              <span className="kv-key">Connection ID</span>
              <span className="kv-val mono">{application.id}</span>
            </div>
            <div className="kv-row">
              <span className="kv-key">Authentication</span>
              <span className="kv-val">{application.auth}</span>
            </div>
            <div className="kv-row">
              <span className="kv-key">Credential version</span>
              <span className="kv-val">{runtimeMode === "live" ? `v${credentialVersion}` : "v1"}</span>
            </div>
            <div className="kv-row">
              <span className="kv-key">Last checked</span>
              <span className="kv-val">{application.lastChecked}</span>
            </div>
            {runtimeMode === "live" && liveDetail?.status ? (
              <div className="kv-row">
                <span className="kv-key">Server status</span>
                <span className="kv-val">{String(liveDetail.status)}</span>
              </div>
            ) : null}
          </div>
        </section>

        <section className="card card-pad">
          <div className="card-head">
            <div>
              <h2 className="card-title">Credential controls</h2>
            </div>
            <ShieldCheck size={18} color="var(--muted)" />
          </div>
          <div className="stack" style={{ gap: 10 }}>
            <Button
              variant="primary"
              disabled={!canManage || runtimeMode !== "live"}
              title={
                runtimeMode !== "live"
                  ? "Credential rotation is available on live server connections"
                  : !canManage
                    ? "Owner or admin access is required"
                    : undefined
              }
              onClick={() => {
                setCredentialError(null);
                setCredentialDialog("rotate");
              }}
            >
              <KeyRound size={14} /> Rotate credential
            </Button>
            <Button
              variant="secondary"
              disabled={!canManage || runtimeMode !== "live"}
              title={!canManage ? "Owner or admin access is required" : undefined}
              onClick={() => {
                setCredentialError(null);
                setCredentialDialog("reconnect");
              }}
            >
              Reconnect / review permissions
            </Button>
            <Button
              variant="danger"
              disabled={!canManage || runtimeMode !== "live"}
              title={
                runtimeMode !== "live"
                  ? "Credential revocation is available on live server connections"
                  : !canManage
                    ? "Owner or admin access is required"
                    : undefined
              }
              onClick={() => {
                setRevokeReason("");
                setRevokeError(null);
                setRevokeOpen(true);
              }}
            >
              Revoke credential
            </Button>
          </div>
        </section>
      </div>

      {runtimeMode === "live" && liveKind === "http" && canManage && httpDetail ? (
        <section className="card card-pad" style={{ marginBottom: 16 }}>
          <div className="card-head">
            <div>
              <h2 className="card-title">HTTP connection settings</h2>
            </div>
            <div className="row wrap">
              <Button size="sm" variant="secondary" onClick={openHttpEdit}>Edit</Button>
              <Button
                size="sm"
                variant="danger"
                onClick={() => {
                  setHttpDeleteError(null);
                  setHttpDeleteOpen(true);
                }}
              >
                Delete
              </Button>
            </div>
          </div>
          <div className="kv-list">
            <div className="kv-row"><span className="kv-key">Name</span><span className="kv-val">{String(httpDetail.name ?? "—")}</span></div>
            <div className="kv-row"><span className="kv-key">Base URL</span><span className="kv-val mono">{String(httpDetail.baseUrl ?? "—")}</span></div>
            <div className="kv-row"><span className="kv-key">Health path</span><span className="kv-val mono">{String(httpDetail.healthPath ?? "—")}</span></div>
            <div className="kv-row"><span className="kv-key">Revision</span><span className="kv-val">r{String(httpDetail.revision ?? "—")}</span></div>
            <div className="kv-row"><span className="kv-key">Auth</span><span className="kv-val">{httpDetail.hasAuth === true ? "Secret reference bound" : "No auth configured"}</span></div>
          </div>
        </section>
      ) : null}

      <div className="section-grid" style={{ marginBottom: 16 }}>
        <section className="card card-pad">
          <h2 className="card-title" style={{ marginBottom: 10 }}>Permission scopes</h2>
          <ul className="plain-list">
            {application.permissions.map((permission) => (
              <li key={permission} className="row" style={{ fontSize: 12.5 }}>
                <CheckCircle2 size={14} color="var(--success)" />
                <span>{permission}</span>
              </li>
            ))}
          </ul>
        </section>
        <section className="card card-pad">
          <h2 className="card-title" style={{ marginBottom: 10 }}>Affected agents</h2>
          {affectedAgents.length === 0 ? (
            <p className="muted" style={{ fontSize: 12.5 }}>No agents use this connection yet.</p>
          ) : (
            <div className="stack" style={{ gap: 8 }}>
              {affectedAgents.map((agent) => (
                <button
                  key={agent.id}
                  type="button"
                  className="muted-box row-between"
                  style={{ width: "100%", textAlign: "left", cursor: "pointer" }}
                  onClick={() => navigate(`/agents/${agent.id}/chat`)}
                >
                  <span>
                    <span className="cell-title" style={{ display: "block" }}>{agent.name}</span>
                    <span className="cell-sub">{agent.status.replace(/_/g, " ")}</span>
                  </span>
                  <ChevronRight size={14} />
                </button>
              ))}
            </div>
          )}
        </section>
      </div>

      {runtimeMode === "live" && canManage ? (
        <section className="card card-pad">
          <div className="card-head">
            <div>
              <h2 className="card-title">Rotation history</h2>
            </div>
            <Button size="sm" variant="ghost" onClick={() => void loadConnection()}>
              Refresh
            </Button>
          </div>
          {rotations.length === 0 ? (
            <p className="muted" style={{ fontSize: 12.5 }}>No credential rotations recorded yet.</p>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th>Rotation</th><th>Status</th><th>Expected version</th><th>Created</th><th>Completed</th></tr>
                </thead>
                <tbody>
                  {rotations.slice(0, 10).map((rotation) => (
                    <tr key={String(rotation.id)}>
                      <td className="mono">{String(rotation.id ?? "").slice(0, 16)}</td>
                      <td>
                        <Badge tone={rotation.status === "succeeded" ? "success" : rotation.status === "failed" ? "danger" : "warning"}>
                          {String(rotation.status ?? "staged")}
                        </Badge>
                      </td>
                      <td>{String(rotation.expectedVersion ?? rotation.expected_version ?? "—")}</td>
                      <td>{String(rotation.createdAt ?? rotation.created_at ?? "—")}</td>
                      <td>{String(rotation.completedAt ?? rotation.completed_at ?? "—")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}

      <CredentialDialog
        key={application.id}
        application={application}
        mode={credentialDialog}
        submitting={credentialBusy}
        error={credentialError}
        affectedAgents={affectedAgents.map((agent) => agent.name)}
        liveKind={runtimeMode === "live" ? liveKind : undefined}
        credentialVersion={credentialVersion}
        onClose={() => {
          if (credentialBusy) return;
          setCredentialDialog(null);
          setCredentialError(null);
        }}
        onConfirm={(payload) => {
          if (!credentialDialog || credentialBusy) return;
          const mode = credentialDialog;
          if (runtimeMode === "live") {
            if (mode === "reconnect") {
              if (payload && Object.values(payload).some((value) => String(value ?? "").trim() !== "")) {
                void rotateLiveCredential(payload);
              } else {
                setCredentialDialog(null);
                pushToast("Review the credential controls to rotate or revoke this connection.", "info");
              }
              return;
            }
            void rotateLiveCredential(payload ?? {});
            return;
          }
          setCredentialBusy(true);
          setCredentialError(null);
          void reconnectApplication(application.id).then((result) => {
            setCredentialBusy(false);
            if (!result.ok) {
              setCredentialError(result.message);
              return;
            }
            setCredentialDialog(null);
            pushToast(
              application.id === "app_field_manager"
                ? "Field Manager reconnected. Appointment Recovery is ready to review and deploy."
                : `${application.name} credential ${mode === "rotate" ? "rotated" : "reconnected"}. ${
                    affectedAgents.length
                  } affected agent${affectedAgents.length === 1 ? "" : "s"} updated.`,
            );
          });
        }}
      />

      <Modal
        open={httpEditOpen}
        title={`Edit HTTP connection · ${application.name}`}
        description="Changing the base URL requires a health recheck."
        onClose={() => {
          if (!httpEditBusy) setHttpEditOpen(false);
        }}
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setHttpEditOpen(false)} disabled={httpEditBusy}>Cancel</Button>
            <Button variant="primary" onClick={() => void saveHttpConnection()} disabled={httpEditBusy}>
              {httpEditBusy ? "Saving…" : "Save changes"}
            </Button>
          </>
        }
      >
        {httpEditError ? (
          <div className="callout callout-danger" role="alert" style={{ marginBottom: 12 }}>
            <AlertTriangle size={16} />
            <div>{httpEditError}</div>
          </div>
        ) : null}
        <div className="section-grid">
          <Field label="Name">
            <input className="text-input" value={httpEditName} onChange={(event) => setHttpEditName(event.target.value)} disabled={httpEditBusy} />
          </Field>
          <Field label="Base URL">
            <input className="text-input" value={httpEditBaseUrl} onChange={(event) => setHttpEditBaseUrl(event.target.value)} disabled={httpEditBusy} />
          </Field>
          <Field label="Health path">
            <input className="text-input" value={httpEditHealthPath} onChange={(event) => setHttpEditHealthPath(event.target.value)} disabled={httpEditBusy} />
          </Field>
          <Field label="Replace secret reference ID" optional>
            <input className="text-input" value={httpEditSecretRefId} onChange={(event) => setHttpEditSecretRefId(event.target.value)} placeholder="secret ref ID" disabled={httpEditBusy} />
          </Field>
        </div>
      </Modal>

      <Modal
        open={httpDeleteOpen}
        title={`Delete HTTP connection · ${application.name}?`}
        description="Referenced connections are disabled instead of deleted."
        onClose={() => {
          if (!httpDeleteBusy) setHttpDeleteOpen(false);
        }}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setHttpDeleteOpen(false)} disabled={httpDeleteBusy}>Cancel</Button>
            <Button variant="danger" onClick={() => void deleteHttpConnection()} disabled={httpDeleteBusy}>
              {httpDeleteBusy ? "Deleting…" : "Delete connection"}
            </Button>
          </>
        }
      >
        {httpDeleteError ? (
          <div className="callout callout-danger" role="alert" style={{ marginBottom: 12 }}>
            <AlertTriangle size={16} />
            <div>{httpDeleteError}</div>
          </div>
        ) : null}
      </Modal>

      <Modal
        open={revokeOpen}
        title={`Revoke credential for ${application.name}?`}
        description="Stored secrets are cleared. This cannot be undone."
        onClose={() => {
          if (revokeBusy) return;
          setRevokeOpen(false);
          setRevokeError(null);
        }}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setRevokeOpen(false)} disabled={revokeBusy}>
              Cancel
            </Button>
            <Button variant="danger" onClick={() => void revokeLiveCredential()} disabled={revokeBusy}>
              {revokeBusy ? "Revoking…" : "Revoke credential"}
            </Button>
          </>
        }
      >
        {revokeError ? (
          <div className="callout callout-danger" role="alert" style={{ marginBottom: 12 }}>
            <AlertTriangle size={16} />
            <div>{revokeError}</div>
          </div>
        ) : null}
        <div className="callout callout-warning" style={{ marginBottom: 12 }}>
          <AlertTriangle size={16} />
          <div>
            <strong>Live impact.</strong> Bound tools will fail until reconnected.
          </div>
        </div>
        <Field label="Reason" optional>
          <input
            className="text-input"
            value={revokeReason}
            onChange={(event) => setRevokeReason(event.target.value)}
            placeholder="e.g. suspected key exposure"
            disabled={revokeBusy}
          />
        </Field>
      </Modal>
    </>
  );
}

function CredentialDialog({
  application,
  mode,
  submitting,
  error,
  affectedAgents,
  liveKind,
  credentialVersion,
  onClose,
  onConfirm,
}: {
  application: ApplicationFixture;
  mode: "reconnect" | "rotate" | null;
  submitting: boolean;
  error: string | null;
  affectedAgents: string[];
  liveKind?: string;
  credentialVersion?: number;
  onClose: () => void;
  onConfirm: (payload?: { apiKey?: string; token?: string; secretRefId?: string; reference?: string }) => void;
}) {
  const usesToken = application.auth.toLowerCase().includes("api token");
  const [method, setMethod] = useState<"oauth" | "token">(usesToken ? "token" : "oauth");
  const [token, setToken] = useState("");
  const [tokenError, setTokenError] = useState("");
  const [secretField, setSecretField] = useState("");

  const open = mode !== null;
  const isLive = Boolean(liveKind);
  const actionLabel = mode === "rotate" ? "Rotate credential" : "Reconnect credential";
  const kindLabel: Record<string, string> = {
    provider: "Model provider API key",
    "web-search": "Web search provider API key",
    mcp: "MCP bearer token",
    http: "HTTP connection secret reference ID",
    "secret-ref": "Secret reference value",
  };
  const liveFieldLabel = liveKind ? kindLabel[liveKind] ?? "Credential value" : "Credential value";
  const liveFieldId =
    liveKind === "http" ? "connection-secret-ref-id" : liveKind === "secret-ref" ? "connection-reference" : "connection-api-key";

  const submit = () => {
    if (isLive) {
      const trimmed = secretField.trim();
      if (liveKind !== "reconnect" && !trimmed) {
        setTokenError(
          liveKind === "secret-ref"
            ? "Enter the new secret reference value."
            : liveKind === "http"
              ? "Enter the secret reference ID to bind."
              : "Paste the new credential value.",
        );
        return;
      }
      setTokenError("");
      const payload =
        !trimmed
          ? {}
          : liveKind === "http"
            ? { secretRefId: trimmed }
            : liveKind === "secret-ref"
              ? { reference: trimmed }
              : liveKind === "mcp"
                ? { token: trimmed }
                : { apiKey: trimmed };
      setSecretField("");
      onConfirm(payload);
      return;
    }
    if (method === "token" && !token.trim()) {
      setTokenError("Enter the new API token from the provider.");
      return;
    }
    setTokenError("");
    setToken("");
    onConfirm();
  };

  return (
    <Modal
      open={open}
      title={`${actionLabel} for ${application.name}`}
      description={
        isLive
          ? liveKind === "mcp"
            ? "OAuth MCP servers require reauthorization."
            : "Validated before switching."
          : usesToken
            ? "Stored server-side."
            : "Review permissions before reconnecting."
      }
      onClose={() => {
        setToken("");
        setSecretField("");
        setTokenError("");
        onClose();
      }}
      footer={
        <>
          <Button
            variant="secondary"
            disabled={submitting}
            onClick={() => {
              setToken("");
              setSecretField("");
              setTokenError("");
              onClose();
            }}
          >
            Cancel
          </Button>
          <Button variant="primary" onClick={submit} disabled={submitting}>
            {submitting ? "Saving…" : actionLabel}
          </Button>
        </>
      }
    >
      {error ? (
        <div className="callout callout-danger" role="alert" style={{ marginBottom: 12 }}>
          <AlertTriangle size={16} />
          <div>{error}</div>
        </div>
      ) : null}
      {isLive ? (
        <>
          <div className="callout callout-info" style={{ marginBottom: 12 }}>
            <KeyRound size={16} />
            <div>
              <span className="mono">{application.id}</span> · credential <strong>v{credentialVersion ?? 0}</strong>
            </div>
          </div>
          {liveKind === "mcp" ? (
            <div className="callout callout-warning" style={{ marginBottom: 12 }}>
              <AlertTriangle size={16} />
              <div>Bearer tokens can rotate here. OAuth servers require reauthorization.</div>
            </div>
          ) : null}
          <PasswordField
            key={`${application.id}-${liveKind}`}
            id={liveFieldId}
            label={liveFieldLabel}
            value={secretField}
            onChange={(value) => {
              setSecretField(value);
              if (tokenError) setTokenError("");
            }}
            autoComplete="off"
            placeholder={
              liveKind === "http"
                ? "secret_refs.id to bind"
                : liveKind === "secret-ref"
                  ? "New reference (e.g. path or env reference)"
                  : "Paste the new credential"
            }
            error={tokenError || undefined}
          />
          {affectedAgents.length > 0 ? (
            <div className="muted-box">
              <div className="field-label" style={{ marginBottom: 4 }}>Affected agents</div>
              <div className="cell-sub">{affectedAgents.join(", ")}</div>
            </div>
          ) : null}
        </>
      ) : usesToken ? (
        <>
          <div className="subtabs" role="radiogroup" aria-label="Credential method">
            <button
              type="button"
              role="radio"
              aria-checked={method === "token"}
              className={cx("pill-filter", method === "token" && "active")}
              onClick={() => setMethod("token")}
            >
              API token
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={method === "oauth"}
              className={cx("pill-filter", method === "oauth" && "active")}
              onClick={() => setMethod("oauth")}
            >
              OAuth connection
            </button>
          </div>
          {method === "token" ? (
            <PasswordField
              key="token-field"
              id="application-credential-token"
              label="New API token"
              value={token}
              onChange={(value) => {
                setToken(value);
                if (tokenError) setTokenError("");
              }}
              autoComplete="off"
              placeholder="Paste the token from the provider"
              error={tokenError || undefined}
            />
          ) : (
            <div className="callout callout-info">
              <ShieldCheck size={16} />
              <div>You will be sent to the provider to approve access.</div>
            </div>
          )}
          <div className="muted-box" style={{ marginTop: 12 }}>
            <div className="field-label" style={{ marginBottom: 4 }}>Affected agents</div>
            <div className="cell-sub">
              {affectedAgents.length > 0 ? affectedAgents.join(", ") : "No agents currently reference this application."}
            </div>
          </div>
        </>
      ) : (
        <>
          <div className="callout callout-info" style={{ marginBottom: 12 }}>
            <ShieldCheck size={16} />
            <div>You will be sent to the provider to approve access.</div>
          </div>
          <div className="muted-box">
            <div className="field-label" style={{ marginBottom: 4 }}>Affected agents</div>
            <div className="cell-sub">
              {affectedAgents.length > 0 ? affectedAgents.join(", ") : "No agents currently reference this application."}
            </div>
          </div>
        </>
      )}
    </Modal>
  );
}
