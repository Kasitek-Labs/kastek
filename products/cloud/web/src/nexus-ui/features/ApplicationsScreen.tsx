import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@kasitek-labs/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@kasitek-labs/ui/card";
import { Checkbox } from "@kasitek-labs/ui/checkbox";
import { CodeBlock } from "@kasitek-labs/ui/code";
import {
  DescriptionList,
  DescriptionListItem,
} from "@kasitek-labs/ui/description-list";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@kasitek-labs/ui/dialog";
import { Disclosure } from "@kasitek-labs/ui/disclosure";
import { EmptyState, Loading, Notice, StatusPill } from "@kasitek-labs/ui/feedback";
import { Field, PasswordField, TextField } from "@kasitek-labs/ui/fields";
import { Icon } from "@kasitek-labs/ui/icons";
import { Input } from "@kasitek-labs/ui/input";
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@kasitek-labs/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@kasitek-labs/ui/tabs";
import { Textarea } from "@kasitek-labs/ui/textarea";
import { useAgentsUi } from "../context";
import { apiV1, errorMessage, isApiError } from "../api";
import type { ApplicationFixture } from "../types";
import { ToolIcon } from "../ToolIcon";
import { endpointHost, useTransportEpoch } from "../providerConnections";
import { oauthAppUseLabel } from "../oauthApps";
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
  const { applications, navigate, role, pushToast, fixtureMode, runtimeMode, permissions, refresh, isAdmin } = useAgentsUi();
  const epoch = useTransportEpoch();
  const [tab, setTab] = useState<ToolsTab>("discover");
  const [filter, setFilter] = useState<"all" | "attention" | "connected">("all");
  const canManage = runtimeMode === "fixture" ? role !== "member" : permissions.manageTools;
  const canManageOAuthApps = runtimeMode === "live" && (isAdmin || permissions.manageProviders);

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
    scope: "",
    requiresApproval: false,
  });
  const [mcpFormError, setMcpFormError] = useState<string | null>(null);
  const [mcpCreating, setMcpCreating] = useState(false);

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
    const oauthNeedsSetup =
      catAuthType === "oauth" &&
      runtimeMode === "live" &&
      selectedCatalogue.registration === "pre_registered" &&
      !selectedCatalogue.oauthApp?.configured;
    if (oauthNeedsSetup) {
      setCatError(`${selectedCatalogue.name} isn’t configured yet. Configure an OAuth app in Settings → OAuth apps.`);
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
      });
      const entry = selectedCatalogue;
      const shouldStartOAuth =
        catAuthType === "oauth" &&
        (entry.registration === "auto" || runtimeMode !== "live" || Boolean(entry.oauthApp?.configured));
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
            ? `“${name}” added. Click Connect OAuth.`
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
      const callbackUrl =
        isApiError(error) && error.code === "MCP_CLIENT_REGISTRATION_REQUIRED"
          ? error.details?.callbackUrl
          : undefined;
      const message =
        typeof callbackUrl === "string" && callbackUrl
          ? `${errorMessage(error)} Callback URL: ${callbackUrl}`
          : errorMessage(error);
      setMcpError(message);
      pushToast(message, "danger");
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
      <PageHeader>
        <PageHeaderContent>
          <PageHeaderTitle>Tools</PageHeaderTitle>
        </PageHeaderContent>
        <PageHeaderActions>
          <Button
            type="button"
            variant="default"
            onClick={openConnectPicker}
            disabled={!canManage}
            title={!canManage ? "Owner or admin access is required" : undefined}
          >
            <Icon name="Plus" size={15} /> Connect tool
          </Button>
        </PageHeaderActions>
      </PageHeader>

      <Tabs value={tab} onValueChange={(value) => setTab(value as ToolsTab)}>
        <TabsList aria-label="Tool sections">
          <TabsTrigger value="discover">
            Discover<span className="faint"> {catalogue.length}</span>
          </TabsTrigger>
          <TabsTrigger value="connected">
            Connected{mcpConnections.length > 0 ? <span className="faint"> {mcpConnections.length}</span> : null}
          </TabsTrigger>
          <TabsTrigger value="http">
            HTTP{applications.length > 0 ? <span className="faint"> {applications.length}</span> : null}
          </TabsTrigger>
          <TabsTrigger value="apps">
            Apps{manifests.length > 0 ? <span className="faint"> {manifests.length}</span> : null}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="discover">
          <div className="stack" style={{ gap: 18 }}>
            {mcpError ? (
              <Notice tone="warning" role="alert">
                {mcpError}
              </Notice>
            ) : null}

            {mcpConnections.length > 0 ? (
              <section className="tool-catalogue-section">
                <div className="tool-catalogue-section-head">
                  <h2 className="card-title">
                    Installed <span className="faint">{mcpConnections.length}</span>
                  </h2>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setTab("connected")}>
                    Manage
                  </Button>
                </div>
                <div className="tool-installed-grid">
                  {mcpConnections.map((connection) => (
                    <Button
                      key={connection.id}
                      type="button"
                      variant="ghost"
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
                        <StatusPill
                          status={connection.status}
                          tone={mcpStatusTone(connection.status)}
                          label={mcpStatusLabel(connection.status)}
                        />
                        <Icon name="ChevronRight" size={14} style={{ color: "var(--kt-muted)" }} aria-hidden="true" />
                      </span>
                    </Button>
                  ))}
                </div>
              </section>
            ) : null}

            <section className="tool-catalogue-section">
              <div className="tool-catalogue-toolbar">
                <div className="search-field">
                  <Icon name="Search" size={14} aria-hidden="true" />
                  <Input
                    type="search"
                    placeholder="Search connectors"
                    aria-label="Search connectors"
                    value={discoverSearch}
                    onChange={(event) => setDiscoverSearch(event.target.value)}
                  />
                </div>
                <div className="row wrap" style={{ gap: 6 }}>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={!canManage}
                    onClick={() => {
                      setMcpFormError(null);
                      setMcpCreateOpen(true);
                    }}
                  >
                    <Icon name="Plus" size={14} /> Custom MCP
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={!canManage}
                    onClick={() => {
                      setHttpError(null);
                      setHttpOpen(true);
                    }}
                  >
                    <Icon name="Plus" size={14} /> HTTP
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
                  <Button
                    key={category}
                    type="button"
                    size="sm"
                    variant={discoverCategory === category ? "default" : "outline"}
                    aria-pressed={discoverCategory === category}
                    onClick={() => setDiscoverCategory(category)}
                  >
                    {category}
                  </Button>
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
                    <Button
                      key={entry.id}
                      type="button"
                      variant="ghost"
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
                        <Icon name="Plus" size={16} />
                      </span>
                    </Button>
                  );
                })}
                {showDiscoverCustomCards.mcp ? (
                  <Button
                    type="button"
                    variant="ghost"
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
                      <Icon name="Plus" size={16} />
                    </span>
                  </Button>
                ) : null}
                {showDiscoverCustomCards.http ? (
                  <Button
                    type="button"
                    variant="ghost"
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
                      <Icon name="Plus" size={16} />
                    </span>
                  </Button>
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
        </TabsContent>

        <TabsContent value="connected">
          <div className="stack">
            {mcpError ? (
              <Notice tone="warning" role="alert">
                {mcpError}
              </Notice>
            ) : null}

            {mcpLoading && mcpConnections.length === 0 ? (
              <Card>
                <CardContent>
                  <Loading label="Loading tools…" />
                </CardContent>
              </Card>
            ) : mcpConnections.length === 0 ? (
              <Card>
                <EmptyState
                  icon={<Icon name="Plug" size={20} />}
                  title="No tools connected"
                  description="Connect services like Linear, GitHub, or Slack, then link them to agents."
                  actions={
                    <Button type="button" variant="default" onClick={openConnectPicker} disabled={!canManage}>
                      <Icon name="Plus" size={15} /> Connect tool
                    </Button>
                  }
                />
              </Card>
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
                    <Card key={connection.id} className="provider-connection-card">
                      <CardContent>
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
                            <StatusPill
                              status={connection.status}
                              tone={mcpStatusTone(connection.status)}
                              label={mcpStatusLabel(connection.status)}
                            />
                          </div>
                        </div>

                        {connection.lastError ? (
                          <Notice tone="warning">
                            {connection.lastError}
                          </Notice>
                        ) : null}

                        {canManage ? (
                          <div className="row wrap provider-connection-actions">
                            {connection.authType === "oauth" ? (
                              <>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant={connection.status === "connected" ? "outline" : "default"}
                                  disabled={Boolean(mcpBusyId)}
                                  onClick={() => void startMcpOAuth(connection)}
                                >
                                  {connection.status === "connected" || connection.status === "needs_auth"
                                    ? "Reconnect"
                                    : "Connect OAuth"}
                                </Button>
                                {connection.status === "connected" ? (
                                  <Button
                                    type="button"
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
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={Boolean(mcpBusyId)}
                              onClick={() => void discoverMcp(connection)}
                            >
                              <Icon name="RefreshCw" size={13} /> {isBusy ? "Discovering…" : "Discover tools"}
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              disabled={Boolean(mcpBusyId)}
                              onClick={() => {
                                setRemoveError(null);
                                setRemoveTarget(connection);
                              }}
                            >
                              <Icon name="Trash2" size={13} /> Remove
                            </Button>
                          </div>
                        ) : null}
                      </CardContent>
                    </Card>
                  );
                })}
              </div>
            )}
          </div>
        </TabsContent>

        <TabsContent value="http">
          <div className="stack">
            <div className="row-between wrap">
              <div className="row wrap" role="group" aria-label="Filter HTTP connections" style={{ gap: 6 }}>
                <Button
                  type="button"
                  size="sm"
                  variant={filter === "all" ? "default" : "outline"}
                  aria-pressed={filter === "all"}
                  onClick={() => setFilter("all")}
                >
                  All <span className="faint">{applications.length}</span>
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={filter === "attention" ? "default" : "outline"}
                  aria-pressed={filter === "attention"}
                  onClick={() => setFilter("attention")}
                >
                  Needs attention <span className="faint">{attentionCount}</span>
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={filter === "connected" ? "default" : "outline"}
                  aria-pressed={filter === "connected"}
                  onClick={() => setFilter("connected")}
                >
                  Connected <span className="faint">{applications.length - attentionCount}</span>
                </Button>
              </div>
              {runtimeMode === "live" ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={!canManage}
                  title={!canManage ? "Workspace admin access is required to create HTTP connections" : undefined}
                  onClick={() => {
                    setHttpError(null);
                    setHttpOpen(true);
                  }}
                >
                  <Icon name="Plus" size={14} /> New HTTP connection
                </Button>
              ) : null}
            </div>

            {attentionCount > 0 ? (
              <Notice tone="warning">
                <div>
                  <strong>
                    {attentionCount} connection{attentionCount === 1 ? "" : "s"} need attention.
                  </strong>{" "}
                  Reconnect to unblock runs and deployments.
                </div>
              </Notice>
            ) : null}

            {fixtureMode === "empty" || applications.length === 0 ? (
              <Card>
                <EmptyState
                  icon={<Icon name="Plug" size={20} />}
                  title="No HTTP connections"
                  description="Connect an internal or external HTTP API for tools to call."
                  actions={
                    runtimeMode === "live" ? (
                      <Button
                        type="button"
                        variant="outline"
                        disabled={!canManage}
                        onClick={() => {
                          setHttpError(null);
                          setHttpOpen(true);
                        }}
                      >
                        <Icon name="Plus" size={15} /> New HTTP connection
                      </Button>
                    ) : undefined
                  }
                />
              </Card>
            ) : filteredHttp.length === 0 ? (
              <EmptyState
                icon={<Icon name="Plug" size={20} />}
                title="No connections match this filter"
                description="Try another filter."
                actions={
                  <Button type="button" variant="outline" onClick={() => setFilter("all")}>
                    Clear filter
                  </Button>
                }
              />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Connection</TableHead>
                    <TableHead className="hide-mobile">Kind</TableHead>
                    <TableHead>Credential</TableHead>
                    <TableHead className="hide-mobile">Used by</TableHead>
                    <TableHead className="hide-mobile">Last checked</TableHead>
                    <TableHead className="hide-mobile" aria-label="Open" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredHttp.map((application) => (
                    <TableRow
                      key={application.id}
                      className="clickable"
                      onClick={() => navigate(`/tools/${application.id}`)}
                    >
                      <TableCell>
                        <div className="agent-name-cell">
                          <span className="agent-icon" aria-hidden="true">
                            <ToolIcon id="http" size={16} />
                          </span>
                          <div>
                            <div className="cell-title">{application.name}</div>
                            <div className="cell-sub">{application.description}</div>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell className="hide-mobile">{application.kind}</TableCell>
                      <TableCell>
                        <StatusPill
                          status={application.credentialStatus}
                          tone={credentialTone(application.credentialStatus)}
                          label={credentialLabel(application.credentialStatus)}
                        />
                      </TableCell>
                      <TableCell className="hide-mobile">
                        {application.usedBy.length === 0 ? (
                          <span className="faint">Unused</span>
                        ) : (
                          <span>
                            {application.usedBy.length} agent{application.usedBy.length === 1 ? "" : "s"}
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="hide-mobile">{application.lastChecked}</TableCell>
                      <TableCell className="hide-mobile" style={{ textAlign: "right" }}>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={(event) => {
                            event.stopPropagation();
                            navigate(`/tools/${application.id}`);
                          }}
                        >
                          Open <Icon name="ChevronRight" size={14} />
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </div>
        </TabsContent>

        <TabsContent value="apps">
          <Card>
            <CardHeader>
              <div className="row-between wrap" style={{ alignItems: "flex-start" }}>
                <CardTitle role="heading" aria-level={2}>Registered applications</CardTitle>
                {runtimeMode === "live" ? (
                  <div className="row wrap">
                    <Button type="button" size="sm" variant="ghost" onClick={() => void loadManifests()}>
                      Refresh
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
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
            </CardHeader>
            <CardContent>
              {manifestError ? (
                <Notice tone="warning">
                  Application manifests could not be loaded: {manifestError}
                </Notice>
              ) : manifests.length === 0 ? (
                <p className="muted" style={{ fontSize: 12.5, margin: 0 }}>
                  No application manifests registered yet.
                </p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Application</TableHead>
                      <TableHead>Version</TableHead>
                      <TableHead>Tools</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead aria-label="Actions" />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {manifests.map((manifest) => {
                      const manifestBody = (manifest.manifest ?? {}) as Record<string, unknown>;
                      const tools = Array.isArray(manifestBody.tools) ? manifestBody.tools.length : 0;
                      const enabled = manifest.enabled !== false;
                      return (
                        <TableRow key={String(manifest.id)}>
                          <TableCell>
                            <div className="cell-title">
                              {String(manifestBody.title ?? manifestBody.name ?? manifest.name ?? "Application")}
                            </div>
                            <div className="cell-sub">{String(manifestBody.description ?? manifestBody.name ?? "")}</div>
                          </TableCell>
                          <TableCell className="mono">{String(manifest.version ?? manifestBody.version ?? "—")}</TableCell>
                          <TableCell>{tools} tools</TableCell>
                          <TableCell>
                            <StatusPill
                              status={enabled ? "enabled" : "disabled"}
                              tone={enabled ? "success" : "neutral"}
                              label={enabled ? "Enabled" : "Disabled"}
                            />
                          </TableCell>
                          <TableCell style={{ textAlign: "right" }}>
                            {enabled ? (
                              <Button
                                type="button"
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
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <Dialog
        open={pickerOpen && canManage}
        onOpenChange={(next) => {
          if (!next) setPickerOpen(false);
        }}
      >
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Connect tool</DialogTitle>
          </DialogHeader>
          <div className="provider-picker">
            <div className="search-field">
              <Icon name="Search" size={14} aria-hidden="true" />
              <Input
                ref={pickerInputRef}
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
                <Button
                  key={category}
                  type="button"
                  size="sm"
                  variant={pickerCategory === category ? "default" : "outline"}
                  aria-pressed={pickerCategory === category}
                  onClick={() => setPickerCategory(category)}
                >
                  {category}
                </Button>
              ))}
            </div>
            <div className="provider-picker-grid" role="list" aria-label="Tools catalogue">
              {filteredCatalogue.map((entry) => (
                <Button
                  key={entry.id}
                  type="button"
                  variant="ghost"
                  className="provider-pick-card"
                  style={{ width: "100%", textAlign: "left" }}
                  onClick={() => openCatalogueForm(entry)}
                >
                  <ToolIcon id={entry.id} name={entry.name} size={22} />
                  <span className="provider-pick-name">{entry.name}</span>
                </Button>
              ))}
              {showCustomCards.mcp ? (
                <Button
                  type="button"
                  variant="ghost"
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
                </Button>
              ) : null}
              {showCustomCards.http ? (
                <Button
                  type="button"
                  variant="ghost"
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
                </Button>
              ) : null}
              {filteredCatalogue.length === 0 && !showCustomCards.mcp && !showCustomCards.http ? (
                <div role="status" className="provider-picker-empty muted">
                  No matching tools
                </div>
              ) : null}
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog
        open={selectedCatalogue !== null}
        onOpenChange={(next) => {
          if (!next) {
            if (catSubmitting) return;
            setSelectedCatalogue(null);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {selectedCatalogue ? `Connect ${selectedCatalogue.name}` : "Connect tool"}
            </DialogTitle>
            {selectedCatalogue?.description ? (
              <DialogDescription>{selectedCatalogue.description}</DialogDescription>
            ) : null}
          </DialogHeader>
          {catError ? (
            <Notice tone="error" role="alert">
              {catError}
            </Notice>
          ) : null}
          {selectedCatalogue ? (
            <div className="stack" style={{ gap: 12 }}>
              <TextField
                id="catalogue-connection-name"
                label="Connection name"
                hint="A label to tell connections apart. The authorized account email is shown automatically once connected."
                value={catName}
                onChange={(event) => setCatName(event.target.value)}
                placeholder={`${selectedCatalogue.name} — Workspace`}
                autoFocus
              />
              <Field label="Authentication" htmlFor="catalogue-auth-type">
                <Select
                  value={catAuthType}
                  onValueChange={(value) => setCatAuthType(value as "oauth" | "bearer")}
                >
                  <SelectTrigger id="catalogue-auth-type" aria-label="Authentication" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="oauth">OAuth 2.1</SelectItem>
                    <SelectItem value="bearer">Bearer token</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              {catAuthType === "oauth" &&
              selectedCatalogue.registration === "pre_registered" &&
              runtimeMode === "live" ? (
                selectedCatalogue.oauthApp?.configured ? (
                  <Notice tone="info">
                    {oauthAppUseLabel(selectedCatalogue.oauthApp)}
                  </Notice>
                ) : (
                  <Notice tone="warning" role="status">
                    <div className="stack" style={{ gap: 8 }}>
                      <div>{selectedCatalogue.name} isn’t configured yet</div>
                      {selectedCatalogue.oauthApp?.callbackUrl ? (
                        <div className="row wrap" style={{ gap: 8 }}>
                          <Input
                            className="mono"
                            value={selectedCatalogue.oauthApp.callbackUrl}
                            readOnly
                            aria-label="OAuth callback URL"
                          />
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              void navigator.clipboard
                                ?.writeText(selectedCatalogue.oauthApp!.callbackUrl)
                                .then(() => pushToast("Callback URL copied."));
                            }}
                          >
                            <Icon name="Copy" size={13} /> Copy
                          </Button>
                        </div>
                      ) : null}
                      <div>
                        {selectedCatalogue.setupNote ??
                          "Configure an OAuth app in Settings → OAuth apps."}
                      </div>
                      {canManageOAuthApps ? (
                        <div>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setSelectedCatalogue(null);
                              navigate("/settings/oauth-apps");
                            }}
                          >
                            Configure OAuth app
                          </Button>
                        </div>
                      ) : null}
                    </div>
                  </Notice>
                )
              ) : null}
              {catAuthType === "bearer" ? (
                <PasswordField
                  id="catalogue-bearer-token"
                  label="Bearer token"
                  value={catToken}
                  onChange={(event) => setCatToken(event.target.value)}
                  autoComplete="off"
                  placeholder="Paste token"
                />
              ) : null}
              <div className="row" style={{ gap: 8, alignItems: "center" }}>
                <Checkbox
                  id="catalogue-require-approval"
                  checked={catRequireApproval}
                  onCheckedChange={(checked) => setCatRequireApproval(checked === true)}
                />
                <Label htmlFor="catalogue-require-approval">Require approval for tool calls</Label>
              </div>
            </div>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setSelectedCatalogue(null)} disabled={catSubmitting}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="default"
              onClick={() => void submitCatalogueConnection()}
              disabled={
                catSubmitting ||
                (catAuthType === "oauth" &&
                  runtimeMode === "live" &&
                  selectedCatalogue?.registration === "pre_registered" &&
                  !selectedCatalogue.oauthApp?.configured)
              }
            >
              {catSubmitting
                ? "Connecting…"
                : catAuthType === "oauth"
                  ? "Save & connect"
                  : "Connect"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={removeTarget !== null}
        onOpenChange={(next) => {
          if (!next) {
            if (removing) return;
            setRemoveTarget(null);
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {removeTarget ? `Remove ${removeTarget.name}?` : "Remove connection"}
            </DialogTitle>
            <DialogDescription>
              Agents linked to this connection will lose access to its tools.
            </DialogDescription>
          </DialogHeader>
          {removeError ? (
            <Notice tone="error" role="alert">
              {removeError}
            </Notice>
          ) : (
            <p className="muted" style={{ fontSize: 13, margin: 0 }}>
              Stored credentials for <strong style={{ color: "var(--kt-ink)" }}>{removeTarget?.name}</strong> will be deleted from this Agent Server.
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setRemoveTarget(null)} disabled={removing}>
              Cancel
            </Button>
            <Button type="button" variant="destructive" onClick={() => void confirmRemoveMcp()} disabled={removing}>
              {removing ? "Removing…" : "Remove"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={mcpCreateOpen}
        onOpenChange={(next) => {
          if (!next) setMcpCreateOpen(false);
        }}
      >
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Custom MCP connection</DialogTitle>
            <DialogDescription>Secrets are encrypted on this Agent Server.</DialogDescription>
          </DialogHeader>
          {mcpFormError ? (
            <Notice tone="error" role="alert">
              {mcpFormError}
            </Notice>
          ) : null}
          <div className="section-grid">
            <TextField
              id="mcp-connection-name"
              label="Name"
              value={mcpForm.name}
              onChange={(event) => setMcpForm({ ...mcpForm, name: event.target.value })}
              placeholder="e.g. Field MCP"
              autoFocus
            />
            <TextField
              id="mcp-connection-server-url"
              label="Server URL"
              value={mcpForm.serverUrl}
              onChange={(event) => setMcpForm({ ...mcpForm, serverUrl: event.target.value })}
              placeholder="https://mcp.example.com/mcp"
            />
            <Field label="Transport" htmlFor="mcp-connection-transport">
              <Select
                value={mcpForm.transport}
                onValueChange={(value) => setMcpForm({ ...mcpForm, transport: value as "streamable_http" | "sse" })}
              >
                <SelectTrigger id="mcp-connection-transport" aria-label="Transport" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="streamable_http">streamable_http</SelectItem>
                  <SelectItem value="sse">sse</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <Field label="Authentication" htmlFor="mcp-connection-auth">
              <Select
                value={mcpForm.authType}
                onValueChange={(value) => setMcpForm({ ...mcpForm, authType: value as "none" | "bearer" | "oauth" })}
              >
                <SelectTrigger id="mcp-connection-auth" aria-label="Authentication" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">None</SelectItem>
                  <SelectItem value="bearer">Bearer token</SelectItem>
                  <SelectItem value="oauth">OAuth 2.1</SelectItem>
                </SelectContent>
              </Select>
            </Field>
          </div>
          <TextField
            id="mcp-connection-description"
            label="Description"
            hint="Optional"
            value={mcpForm.description}
            onChange={(event) => setMcpForm({ ...mcpForm, description: event.target.value })}
            placeholder="What this MCP server provides"
          />
          {mcpForm.authType === "bearer" ? (
            <PasswordField
              id="mcp-bearer-token"
              label="Bearer token"
              value={mcpForm.token}
              onChange={(event) => setMcpForm({ ...mcpForm, token: event.target.value })}
              autoComplete="off"
              placeholder="Bearer token"
            />
          ) : null}
          {mcpForm.authType === "oauth" ? (
            <TextField
              id="mcp-connection-scope"
              label="Scope hint"
              hint="Only needed when the server does not advertise scopes in discovery. Optional."
              value={mcpForm.scope}
              onChange={(event) => setMcpForm({ ...mcpForm, scope: event.target.value })}
              placeholder="e.g. tools:read"
            />
          ) : null}
          <div className="row" style={{ gap: 8, alignItems: "center" }}>
            <Checkbox
              id="mcp-require-approval"
              checked={mcpForm.requiresApproval}
              onCheckedChange={(checked) => setMcpForm({ ...mcpForm, requiresApproval: checked === true })}
            />
            <Label htmlFor="mcp-require-approval">Require approval for tool calls from this connection</Label>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setMcpCreateOpen(false)} disabled={mcpCreating}>Cancel</Button>
            <Button type="button" variant="default" onClick={() => void createMcpConnection()} disabled={mcpCreating}>
              {mcpCreating ? "Creating…" : "Create connection"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={mcpDiscovery !== null}
        onOpenChange={(next) => {
          if (!next) setMcpDiscovery(null);
        }}
      >
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {mcpDiscovery ? `Discovery · ${mcpDiscovery.name}` : "MCP discovery"}
            </DialogTitle>
            <DialogDescription>Accepting updates the catalog available to agents.</DialogDescription>
          </DialogHeader>
          {mcpDiscoveryError ? (
            <Notice tone="error" role="alert">
              {mcpDiscoveryError}
            </Notice>
          ) : null}
          {discoverySummary ? (
            <div className="stack" style={{ gap: 10 }}>
              <div className="provider-capability-row">
                <StatusPill status="added" tone="success" label={`${discoverySummary.added.length} added`} />
                <StatusPill status="changed" tone="info" label={`${discoverySummary.changed.length} changed`} />
                <StatusPill
                  status="removed"
                  tone={discoverySummary.removed.length > 0 ? "warning" : "neutral"}
                  label={`${discoverySummary.removed.length} removed`}
                />
                <StatusPill status="unchanged" tone="neutral" label={`${discoverySummary.unchangedCount} unchanged`} />
                {discoverySummary.acceptedCount > 0 ? (
                  <StatusPill status="accepted" tone="neutral" label={`${discoverySummary.acceptedCount} accepted`} />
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
              <Disclosure summary="Raw discovery JSON" className="muted-box">
                <CodeBlock
                  code={JSON.stringify(mcpDiscovery?.payload ?? {}, null, 2)}
                  language="json"
                />
              </Disclosure>
            </div>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setMcpDiscovery(null)} disabled={Boolean(mcpBusyId)}>
              Close
            </Button>
            {discoverySummary?.hasPending ? (
              <>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void decideMcpDiscovery("reject")}
                  disabled={!canManage || Boolean(mcpBusyId)}
                >
                  Reject pending
                </Button>
                <Button
                  type="button"
                  variant="default"
                  onClick={() => void decideMcpDiscovery("accept")}
                  disabled={!canManage || Boolean(mcpBusyId)}
                >
                  {mcpBusyId ? "Working…" : "Accept all"}
                </Button>
              </>
            ) : null}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={httpOpen}
        onOpenChange={(next) => {
          if (!next) setHttpOpen(false);
        }}
      >
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>New HTTP connection</DialogTitle>
            <DialogDescription>Secrets stay server-side.</DialogDescription>
          </DialogHeader>
          {httpError ? (
            <Notice tone="error" role="alert">
              {httpError}
            </Notice>
          ) : null}
          <div className="section-grid">
            <TextField
              id="http-connection-name"
              label="Name"
              value={httpName}
              onChange={(event) => setHttpName(event.target.value)}
              placeholder="e.g. Billing service"
              autoFocus
            />
            <TextField
              id="http-connection-base-url"
              label="Base URL"
              value={httpBaseUrl}
              onChange={(event) => setHttpBaseUrl(event.target.value)}
              placeholder="https://billing.example.com"
            />
            <TextField
              id="http-connection-health-path"
              label="Health path"
              hint="Optional"
              value={httpHealthPath}
              onChange={(event) => setHttpHealthPath(event.target.value)}
              placeholder="/health"
            />
            <TextField
              id="http-connection-secret-ref"
              label="Secret reference ID"
              hint="Optional"
              value={httpSecretRefId}
              onChange={(event) => setHttpSecretRefId(event.target.value)}
              placeholder="secret ref ID"
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setHttpOpen(false)} disabled={httpBusy}>Cancel</Button>
            <Button type="button" variant="default" onClick={() => void createHttpConnection()} disabled={httpBusy}>
              {httpBusy ? "Creating…" : "Create HTTP connection"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={registerOpen}
        onOpenChange={(next) => {
          if (!next) setRegisterOpen(false);
        }}
      >
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Register application manifest</DialogTitle>
            <DialogDescription>Validate, then register an immutable digest.</DialogDescription>
          </DialogHeader>
          {manifestValidation ? (
            <Notice tone="success" role="status">
              {manifestValidation}
            </Notice>
          ) : null}
          {manifestErrors.length > 0 ? (
            <Notice tone="error" role="alert">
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
            </Notice>
          ) : null}
          <Field label="Manifest (JSON)" htmlFor="application-manifest-json">
            <Textarea
              id="application-manifest-json"
              className="mono"
              style={{ minHeight: 320, fontSize: 12 }}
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
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setRegisterOpen(false)} disabled={manifestBusy}>Cancel</Button>
            <Button type="button" variant="outline" onClick={() => void runValidateManifest()} disabled={manifestBusy}>
              Validate
            </Button>
            <Button type="button" variant="default" onClick={() => void registerManifest()} disabled={manifestBusy || manifestText.trim() === ""}>
              {manifestBusy ? "Working…" : "Register manifest"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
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
        icon={<Icon name="Plug" size={20} />}
        title="Application not found"
        description="It may have been disconnected."
        actions={
          <Button type="button" variant="outline" onClick={() => navigate("/tools")}>
            <Icon name="ArrowLeft" size={15} /> Back to Tools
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
        <Button type="button" variant="ghost" size="sm" onClick={() => navigate("/tools")}>
          Tools
        </Button>
        <Icon name="ChevronRight" size={13} />
        <span>{application.name}</span>
      </div>
      <PageHeader>
        <PageHeaderContent>
          <div className="row wrap" style={{ gap: 9 }}>
            <PageHeaderTitle>{application.name}</PageHeaderTitle>
            <StatusPill
              status={application.credentialStatus}
              tone={credentialTone(application.credentialStatus)}
              label={credentialLabel(application.credentialStatus)}
            />
            {runtimeMode === "live" && liveKind ? (
              <StatusPill status="connection" tone="neutral" label={`${liveKind} connection`} />
            ) : null}
          </div>
          <p className="page-subtitle">{application.description}</p>
        </PageHeaderContent>
        <PageHeaderActions>
          {runtimeMode === "live" ? (
            <Button
              type="button"
              variant="outline"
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
          <Button type="button" variant="outline" onClick={() => navigate("/tools")}>
            <Icon name="ArrowLeft" size={14} /> All tools
          </Button>
        </PageHeaderActions>
      </PageHeader>

      {testResult ? (
        <Notice
          tone={testResult.startsWith("Test failed") ? "error" : "info"}
          role="status"
        >
          {testResult}
        </Notice>
      ) : null}
      {detailError ? (
        <Notice tone="warning">
          Connection detail could not be refreshed: {detailError}
        </Notice>
      ) : null}

      {!isConnected ? (
        <Notice tone="error">
          <div>
            <strong>Credential needs attention.</strong> Reconnect to restore access.
          </div>
        </Notice>
      ) : null}

      <div className="section-grid" style={{ marginBottom: 16 }}>
        <Card>
          <CardHeader>
            <div className="row-between wrap" style={{ gap: 10 }}>
              <CardTitle role="heading" aria-level={2}>Connection details</CardTitle>
              <Icon name="Plug" size={18} style={{ color: "var(--kt-muted)" }} />
            </div>
          </CardHeader>
          <CardContent>
            <DescriptionList>
              <DescriptionListItem term="Connection ID">
                <span className="mono">{application.id}</span>
              </DescriptionListItem>
              <DescriptionListItem term="Authentication">
                {application.auth}
              </DescriptionListItem>
              <DescriptionListItem term="Credential version">
                {runtimeMode === "live" ? `v${credentialVersion}` : "v1"}
              </DescriptionListItem>
              <DescriptionListItem term="Last checked">
                {application.lastChecked}
              </DescriptionListItem>
              {runtimeMode === "live" && liveDetail?.status ? (
                <DescriptionListItem term="Server status">
                  {String(liveDetail.status)}
                </DescriptionListItem>
              ) : null}
            </DescriptionList>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="row-between wrap" style={{ gap: 10 }}>
              <CardTitle role="heading" aria-level={2}>Credential controls</CardTitle>
              <Icon name="ShieldCheck" size={18} style={{ color: "var(--kt-muted)" }} />
            </div>
          </CardHeader>
          <CardContent>
            <div className="stack" style={{ gap: 10 }}>
              <Button
                type="button"
                variant="default"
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
                <Icon name="KeyRound" size={14} /> Rotate credential
              </Button>
              <Button
                type="button"
                variant="outline"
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
                type="button"
                variant="destructive"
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
          </CardContent>
        </Card>
      </div>

      {runtimeMode === "live" && liveKind === "http" && canManage && httpDetail ? (
        <Card style={{ marginBottom: 16 }}>
          <CardHeader>
            <div className="row-between wrap" style={{ gap: 10 }}>
              <CardTitle role="heading" aria-level={2}>HTTP connection settings</CardTitle>
              <div className="row wrap">
                <Button type="button" size="sm" variant="outline" onClick={openHttpEdit}>Edit</Button>
                <Button
                  type="button"
                  size="sm"
                  variant="destructive"
                  onClick={() => {
                    setHttpDeleteError(null);
                    setHttpDeleteOpen(true);
                  }}
                >
                  Delete
                </Button>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            <DescriptionList>
              <DescriptionListItem term="Name">{String(httpDetail.name ?? "—")}</DescriptionListItem>
              <DescriptionListItem term="Base URL">
                <span className="mono">{String(httpDetail.baseUrl ?? "—")}</span>
              </DescriptionListItem>
              <DescriptionListItem term="Health path">
                <span className="mono">{String(httpDetail.healthPath ?? "—")}</span>
              </DescriptionListItem>
              <DescriptionListItem term="Revision">r{String(httpDetail.revision ?? "—")}</DescriptionListItem>
              <DescriptionListItem term="Auth">
                {httpDetail.hasAuth === true ? "Secret reference bound" : "No auth configured"}
              </DescriptionListItem>
            </DescriptionList>
          </CardContent>
        </Card>
      ) : null}

      <div className="section-grid" style={{ marginBottom: 16 }}>
        <Card>
          <CardHeader>
            <CardTitle role="heading" aria-level={2}>Permission scopes</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="plain-list">
              {application.permissions.map((permission) => (
                <li key={permission} className="row" style={{ fontSize: 12.5 }}>
                  <Icon name="CheckCircle2" size={14} style={{ color: "var(--kt-green)" }} />
                  <span>{permission}</span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle role="heading" aria-level={2}>Affected agents</CardTitle>
          </CardHeader>
          <CardContent>
            {affectedAgents.length === 0 ? (
              <p className="muted" style={{ fontSize: 12.5 }}>No agents use this connection yet.</p>
            ) : (
              <div className="stack" style={{ gap: 8 }}>
                {affectedAgents.map((agent) => (
                  <Button
                    key={agent.id}
                    type="button"
                    variant="ghost"
                    className="muted-box row-between"
                    style={{ width: "100%", textAlign: "left", cursor: "pointer" }}
                    onClick={() => navigate(`/agents/${agent.id}/chat`)}
                  >
                    <span>
                      <span className="cell-title" style={{ display: "block" }}>{agent.name}</span>
                      <span className="cell-sub">{agent.status.replace(/_/g, " ")}</span>
                    </span>
                    <Icon name="ChevronRight" size={14} />
                  </Button>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {runtimeMode === "live" && canManage ? (
        <Card>
          <CardHeader>
            <div className="row-between wrap" style={{ gap: 10 }}>
              <CardTitle role="heading" aria-level={2}>Rotation history</CardTitle>
              <Button type="button" size="sm" variant="ghost" onClick={() => void loadConnection()}>
                Refresh
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            {rotations.length === 0 ? (
              <p className="muted" style={{ fontSize: 12.5 }}>No credential rotations recorded yet.</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Rotation</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Expected version</TableHead>
                    <TableHead>Created</TableHead>
                    <TableHead>Completed</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rotations.slice(0, 10).map((rotation) => (
                    <TableRow key={String(rotation.id)}>
                      <TableCell className="mono">{String(rotation.id ?? "").slice(0, 16)}</TableCell>
                      <TableCell>
                        <StatusPill
                          status={String(rotation.status ?? "staged")}
                          tone={
                            rotation.status === "succeeded"
                              ? "success"
                              : rotation.status === "failed"
                                ? "danger"
                                : "warning"
                          }
                          label={String(rotation.status ?? "staged")}
                        />
                      </TableCell>
                      <TableCell>{String(rotation.expectedVersion ?? rotation.expected_version ?? "—")}</TableCell>
                      <TableCell>{String(rotation.createdAt ?? rotation.created_at ?? "—")}</TableCell>
                      <TableCell>{String(rotation.completedAt ?? rotation.completed_at ?? "—")}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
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

      <Dialog
        open={httpEditOpen}
        onOpenChange={(next) => {
          if (!next && !httpEditBusy) setHttpEditOpen(false);
        }}
      >
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{`Edit HTTP connection · ${application.name}`}</DialogTitle>
            <DialogDescription>Changing the base URL requires a health recheck.</DialogDescription>
          </DialogHeader>
          {httpEditError ? (
            <Notice tone="error" role="alert">
              {httpEditError}
            </Notice>
          ) : null}
          <div className="section-grid">
            <TextField
              id="http-edit-name"
              label="Name"
              value={httpEditName}
              onChange={(event) => setHttpEditName(event.target.value)}
              disabled={httpEditBusy}
            />
            <TextField
              id="http-edit-base-url"
              label="Base URL"
              value={httpEditBaseUrl}
              onChange={(event) => setHttpEditBaseUrl(event.target.value)}
              disabled={httpEditBusy}
            />
            <TextField
              id="http-edit-health-path"
              label="Health path"
              value={httpEditHealthPath}
              onChange={(event) => setHttpEditHealthPath(event.target.value)}
              disabled={httpEditBusy}
            />
            <TextField
              id="http-edit-secret-ref"
              label="Replace secret reference ID"
              hint="Optional"
              value={httpEditSecretRefId}
              onChange={(event) => setHttpEditSecretRefId(event.target.value)}
              placeholder="secret ref ID"
              disabled={httpEditBusy}
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setHttpEditOpen(false)} disabled={httpEditBusy}>Cancel</Button>
            <Button type="button" variant="default" onClick={() => void saveHttpConnection()} disabled={httpEditBusy}>
              {httpEditBusy ? "Saving…" : "Save changes"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={httpDeleteOpen}
        onOpenChange={(next) => {
          if (!next && !httpDeleteBusy) setHttpDeleteOpen(false);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{`Delete HTTP connection · ${application.name}?`}</DialogTitle>
            <DialogDescription>Referenced connections are disabled instead of deleted.</DialogDescription>
          </DialogHeader>
          {httpDeleteError ? (
            <Notice tone="error" role="alert">
              {httpDeleteError}
            </Notice>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setHttpDeleteOpen(false)} disabled={httpDeleteBusy}>Cancel</Button>
            <Button type="button" variant="destructive" onClick={() => void deleteHttpConnection()} disabled={httpDeleteBusy}>
              {httpDeleteBusy ? "Deleting…" : "Delete connection"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={revokeOpen}
        onOpenChange={(next) => {
          if (!next) {
            if (revokeBusy) return;
            setRevokeOpen(false);
            setRevokeError(null);
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{`Revoke credential for ${application.name}?`}</DialogTitle>
            <DialogDescription>Stored secrets are cleared. This cannot be undone.</DialogDescription>
          </DialogHeader>
          {revokeError ? (
            <Notice tone="error" role="alert">
              {revokeError}
            </Notice>
          ) : null}
          <Notice tone="warning">
            <div>
              <strong>Live impact.</strong> Bound tools will fail until reconnected.
            </div>
          </Notice>
          <TextField
            id="revoke-credential-reason"
            label="Reason"
            hint="Optional"
            value={revokeReason}
            onChange={(event) => setRevokeReason(event.target.value)}
            placeholder="e.g. suspected key exposure"
            disabled={revokeBusy}
          />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setRevokeOpen(false)} disabled={revokeBusy}>
              Cancel
            </Button>
            <Button type="button" variant="destructive" onClick={() => void revokeLiveCredential()} disabled={revokeBusy}>
              {revokeBusy ? "Revoking…" : "Revoke credential"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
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
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          setToken("");
          setSecretField("");
          setTokenError("");
          onClose();
        }
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{`${actionLabel} for ${application.name}`}</DialogTitle>
          <DialogDescription>
            {isLive
              ? liveKind === "mcp"
                ? "OAuth MCP servers require reauthorization."
                : "Validated before switching."
              : usesToken
                ? "Stored server-side."
                : "Review permissions before reconnecting."}
          </DialogDescription>
        </DialogHeader>
        {error ? (
          <Notice tone="error" role="alert">
            {error}
          </Notice>
        ) : null}
        {isLive ? (
          <>
            <Notice tone="info">
              <span className="mono">{application.id}</span> · credential <strong>v{credentialVersion ?? 0}</strong>
            </Notice>
            {liveKind === "mcp" ? (
              <Notice tone="warning">
                Bearer tokens can rotate here. OAuth servers require reauthorization.
              </Notice>
            ) : null}
            <PasswordField
              key={`${application.id}-${liveKind}`}
              id={liveFieldId}
              label={liveFieldLabel}
              value={secretField}
              onChange={(event) => {
                setSecretField(event.target.value);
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
            <div className="row wrap" role="radiogroup" aria-label="Credential method" style={{ gap: 6 }}>
              <Button
                type="button"
                size="sm"
                role="radio"
                aria-checked={method === "token"}
                variant={method === "token" ? "default" : "outline"}
                onClick={() => setMethod("token")}
              >
                API token
              </Button>
              <Button
                type="button"
                size="sm"
                role="radio"
                aria-checked={method === "oauth"}
                variant={method === "oauth" ? "default" : "outline"}
                onClick={() => setMethod("oauth")}
              >
                OAuth connection
              </Button>
            </div>
            {method === "token" ? (
              <PasswordField
                key="token-field"
                id="application-credential-token"
                label="New API token"
                value={token}
                onChange={(event) => {
                  setToken(event.target.value);
                  if (tokenError) setTokenError("");
                }}
                autoComplete="off"
                placeholder="Paste the token from the provider"
                error={tokenError || undefined}
              />
            ) : (
              <Notice tone="info">
                You will be sent to the provider to approve access.
              </Notice>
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
            <Notice tone="info">
              You will be sent to the provider to approve access.
            </Notice>
            <div className="muted-box">
              <div className="field-label" style={{ marginBottom: 4 }}>Affected agents</div>
              <div className="cell-sub">
                {affectedAgents.length > 0 ? affectedAgents.join(", ") : "No agents currently reference this application."}
              </div>
            </div>
          </>
        )}
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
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
          <Button type="button" variant="default" onClick={submit} disabled={submitting}>
            {submitting ? "Saving…" : actionLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
