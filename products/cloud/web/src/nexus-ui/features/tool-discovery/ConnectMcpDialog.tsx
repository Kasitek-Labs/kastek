import { useEffect, useMemo, useReducer, useRef, useState } from "react";
import { Button } from "@kasitek-labs/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@kasitek-labs/ui/dialog";
import { Loading, Notice, StatusPill } from "@kasitek-labs/ui/feedback";
import { Field, PasswordField, TextField } from "@kasitek-labs/ui/fields";
import { Icon } from "@kasitek-labs/ui/icons";
import { Input } from "@kasitek-labs/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@kasitek-labs/ui/select";
import { apiV1, errorMessage } from "../../api";
import { oauthAppUseLabel } from "../../oauthApps";
import { ToolIcon } from "../../ToolIcon";
import type { McpAuthType, McpTransportType } from "../../toolBindings";
import {
  catalogueAuthLabel,
  catalogueAuthOptions,
  catalogueDestination,
  cataloguePublisher,
  catalogueReadiness,
  catalogueRequiredHeaders,
  defaultCatalogueAuthType,
  normalizeCatalogueDetail,
  oauthErrorWithCallback,
  oauthSetupBlocked,
  openBlankOAuthPopup,
  suggestUniqueConnectionName,
} from "./helpers";
import type {
  CatalogueListing,
  CreateMcpConnectionInput,
  DiscoveryConnection,
} from "./types";
import type { ToolDiscoveryController } from "./useToolDiscovery";

export type ConnectMcpTarget =
  | { mode: "catalogue"; listing: CatalogueListing }
  | { mode: "custom" };

interface ConnectMcpDialogProps {
  target: ConnectMcpTarget | null;
  onClose: () => void;
  runtimeMode: "fixture" | "live";
  epoch: number;
  canManage: boolean;
  canManageProviders: boolean;
  connections: readonly DiscoveryConnection[];
  navigate: (path: string) => void;
  pushToast: (message: string, tone?: "success" | "info" | "danger") => void;
  createConnection: ToolDiscoveryController["createConnection"];
  startOAuth: ToolDiscoveryController["startOAuth"];
  openDiscoveryReview: ToolDiscoveryController["openDiscoveryReview"];
}

function authOptionLabel(value: McpAuthType): string {
  if (value === "oauth") return "OAuth 2.1";
  if (value === "bearer") return "Bearer token";
  return "No authentication";
}

function headerFieldId(prefix: string, name: string): string {
  return `${prefix}-${name.replace(/[^a-zA-Z0-9_-]/g, "-").toLowerCase()}`;
}

export interface McpCustomHeaderRow {
  id: string;
  name: string;
  value: string;
}

let mcpHeaderRowSequence = 0;

function nextMcpHeaderRowId(): string {
  mcpHeaderRowSequence += 1;
  return `mcp-header-${mcpHeaderRowSequence}`;
}

export function emptyMcpCustomHeaderRow(): McpCustomHeaderRow {
  return { id: nextMcpHeaderRowId(), name: "", value: "" };
}

export type McpCustomHeaderAction =
  | { type: "add" }
  | {
      type: "update";
      id: string;
      patch: Partial<Pick<McpCustomHeaderRow, "name" | "value">>;
    }
  | { type: "remove"; id: string }
  | { type: "reset" };

/** Keep custom MCP header values in memory only; cancel, save and target/server switches reset the rows. */
export function mcpCustomHeadersReducer(
  state: readonly McpCustomHeaderRow[],
  action: McpCustomHeaderAction,
): McpCustomHeaderRow[] {
  switch (action.type) {
    case "add":
      return [...state, emptyMcpCustomHeaderRow()];
    case "update":
      return state.map((row) =>
        row.id === action.id ? { ...row, ...action.patch } : row,
      );
    case "remove":
      return state.filter((row) => row.id !== action.id);
    case "reset":
      return [];
  }
}

const MCP_HEADER_NAME_RE = /^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/;

export interface CustomMcpHeaderValidation {
  headers: Record<string, string>;
  rowErrors: Record<string, string>;
  formError: string | null;
}

/** Validate headers against the managed `POST /v1/mcp/connections` `headers` payload rules. */
export function validateCustomMcpHeaders(
  rows: readonly McpCustomHeaderRow[],
  authType: McpAuthType,
): CustomMcpHeaderValidation {
  const headers: Record<string, string> = {};
  const rowErrors: Record<string, string> = {};
  const seen = new Map<string, string>();
  for (const row of rows) {
    const name = row.name.trim();
    const rawValue = row.value;
    const value = rawValue.trim();
    if (!name && !value) continue;
    if (!name) {
      rowErrors[`${row.id}:name`] = "Header name is required.";
      continue;
    }
    if (!MCP_HEADER_NAME_RE.test(name)) {
      rowErrors[`${row.id}:name`] = "Invalid header name.";
      continue;
    }
    const lower = name.toLowerCase();
    if (authType === "oauth" && lower === "authorization") {
      rowErrors[`${row.id}:name`] =
        "OAuth connections manage the Authorization header automatically.";
      continue;
    }
    if (authType === "bearer" && lower === "authorization") {
      rowErrors[`${row.id}:name`] = "Use the bearer token field for Authorization.";
      continue;
    }
    if (seen.has(lower)) {
      rowErrors[`${row.id}:name`] = "Duplicate header.";
      continue;
    }
    seen.set(lower, row.id);
    if (!value) {
      rowErrors[`${row.id}:value`] = "Header value is required.";
      continue;
    }
    if (/[\r\n]/.test(rawValue)) {
      rowErrors[`${row.id}:value`] = "Value contains invalid characters.";
      continue;
    }
    headers[name] = value;
  }
  const formError = Object.values(rowErrors)[0] ?? null;
  return { headers, rowErrors, formError };
}

export function buildCustomMcpConnectionInput(input: {
  name: string;
  description: string;
  serverUrl: string;
  transport: McpTransportType;
  authType: McpAuthType;
  token: string;
  scope: string;
  headers: Record<string, string>;
}): CreateMcpConnectionInput {
  const headers: Record<string, string> = {};
  for (const [name, value] of Object.entries(input.headers)) {
    headers[name] = value;
  }
  return {
    name: input.name.trim(),
    serverUrl: input.serverUrl.trim(),
    transport: input.transport,
    authType: input.authType,
    includeTools: [],
    ...(input.description.trim() ? { description: input.description.trim() } : {}),
    ...(input.authType === "bearer" && input.token.trim()
      ? { token: input.token.trim() }
      : {}),
    ...(input.authType === "oauth" && input.scope.trim() ? { scope: input.scope.trim() } : {}),
    ...(Object.keys(headers).length > 0 ? { headers } : {}),
  };
}

export function ConnectMcpDialog({
  target,
  onClose,
  runtimeMode,
  epoch,
  canManage,
  canManageProviders,
  connections,
  navigate,
  pushToast,
  createConnection,
  startOAuth,
  openDiscoveryReview,
}: ConnectMcpDialogProps) {
  const epochRef = useRef(epoch);
  epochRef.current = epoch;

  const catalogueTarget = target?.mode === "catalogue" ? target.listing : null;
  const [detail, setDetail] = useState<CatalogueListing | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [detailReloadTick, setDetailReloadTick] = useState(0);

  // Catalogue form
  const [name, setName] = useState("");
  const [authType, setAuthType] = useState<McpAuthType>("oauth");
  const [token, setToken] = useState("");
  const [remoteUrl, setRemoteUrl] = useState("");
  const [headerValues, setHeaderValues] = useState<Record<string, string>>({});

  // Custom form
  const [customName, setCustomName] = useState("");
  const [customServerUrl, setCustomServerUrl] = useState("");
  const [customDescription, setCustomDescription] = useState("");
  const [customTransport, setCustomTransport] = useState<McpTransportType>("streamable_http");
  const [customAuthType, setCustomAuthType] = useState<McpAuthType>("none");
  const [customToken, setCustomToken] = useState("");
  const [customScope, setCustomScope] = useState("");
  const [customHeaders, dispatchCustomHeaders] = useReducer(
    mcpCustomHeadersReducer,
    [] as McpCustomHeaderRow[],
  );

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const effectiveListing = detail ?? catalogueTarget;
  const customHeaderValidation = useMemo(
    () => validateCustomMcpHeaders(customHeaders, customAuthType),
    [customHeaders, customAuthType],
  );

  const clearWriteOnlyFields = () => {
    setToken("");
    setHeaderValues({});
    setCustomToken("");
    dispatchCustomHeaders({ type: "reset" });
  };

  // Reset form and discard write-only values when the target or active server changes.
  useEffect(() => {
    setError(null);
    setSubmitting(false);
    setDetail(null);
    setDetailError(null);
    setDetailLoading(false);
    setDetailReloadTick(0);
    setName("");
    setAuthType("oauth");
    setToken("");
    setRemoteUrl("");
    setHeaderValues({});
    setCustomName("");
    setCustomServerUrl("");
    setCustomDescription("");
    setCustomTransport("streamable_http");
    setCustomAuthType("none");
    setCustomToken("");
    setCustomScope("");
    dispatchCustomHeaders({ type: "reset" });
    if (target?.mode === "catalogue") {
      const listing = target.listing;
      setName(
        suggestUniqueConnectionName(
          listing.name,
          connections.map((entry) => entry.name),
        ),
      );
      setAuthType(defaultCatalogueAuthType(listing));
      setRemoteUrl(listing.serverUrl ?? "");
    }
    // Only reset when the selected target identity or active server changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target?.mode, catalogueTarget?.id, epoch]);

  // Fetch full listing details for catalogue entries.
  useEffect(() => {
    if (!catalogueTarget || runtimeMode !== "live") return;
    const requestEpoch = epoch;
    let active = true;
    const controller = new AbortController();
    setDetailLoading(true);
    setDetailError(null);
    void apiV1<unknown>(
      "GET",
      `/v1/mcp/catalogue/${encodeURIComponent(catalogueTarget.id)}`,
      undefined,
      { signal: controller.signal },
    )
      .then((payload) => {
        if (!active || requestEpoch !== epochRef.current) return;
        const normalized = normalizeCatalogueDetail(payload);
        if (!normalized) {
          setDetailError("Catalogue listing not found.");
          setDetail(null);
        } else {
          setDetail(normalized);
          setDetailError(null);
        }
      })
      .catch((cause) => {
        if (controller.signal.aborted || !active || requestEpoch !== epochRef.current) return;
        setDetailError(errorMessage(cause));
      })
      .finally(() => {
        if (active && requestEpoch === epochRef.current) setDetailLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [catalogueTarget, runtimeMode, epoch, detailReloadTick]);

  const authOptions = useMemo(
    () => (effectiveListing ? catalogueAuthOptions(effectiveListing) : []),
    [effectiveListing],
  );

  // Keep authentication valid when details change the available options.
  useEffect(() => {
    if (!effectiveListing) return;
    if (!authOptions.includes(authType)) {
      setAuthType(defaultCatalogueAuthType(effectiveListing));
    }
  }, [effectiveListing, authOptions, authType]);

  // Keep a valid remote selected when details load.
  useEffect(() => {
    if (!effectiveListing) return;
    const remotes = effectiveListing.remotes ?? [];
    if (remotes.length === 0) {
      if (effectiveListing.serverUrl) setRemoteUrl(effectiveListing.serverUrl);
      return;
    }
    if (!remotes.some((remote) => remote.url === remoteUrl)) {
      const preferred =
        remotes.find((remote) => remote.type === "streamable-http") ?? remotes[0]!;
      setRemoteUrl(preferred.url);
    }
  }, [effectiveListing, remoteUrl]);

  const requiredHeaders = useMemo(
    () => (effectiveListing ? catalogueRequiredHeaders(effectiveListing) : []),
    [effectiveListing],
  );
  const nonAuthRequiredHeaders = useMemo(
    () => requiredHeaders.filter((header) => header.toLowerCase() !== "authorization"),
    [requiredHeaders],
  );
  const requiresAuthorization = requiredHeaders.some(
    (header) => header.toLowerCase() === "authorization",
  );
  const readiness = effectiveListing ? catalogueReadiness(effectiveListing) : null;
  const incompatible = readiness?.state === "incompatible";
  const oauthBlocked = effectiveListing
    ? oauthSetupBlocked(effectiveListing, authType)
    : false;
  const oauthApp = effectiveListing?.oauthApp ?? null;
  const setupNote =
    effectiveListing?.setupNote ?? readiness?.reason ?? effectiveListing?.compatibilityReason ?? null;
  const setupSteps = effectiveListing?.setupSteps ?? [];
  const remotes = effectiveListing?.remotes ?? [];
  const selectedRemote = remotes.find((remote) => remote.url === remoteUrl) ?? null;
  const missingAuthorizationAuth =
    effectiveListing !== null &&
    authType === "none" &&
    requiresAuthorization;

  const closeDialog = () => {
    if (submitting) return;
    clearWriteOnlyFields();
    onClose();
  };

  const submitCatalogue = async () => {
    if (!effectiveListing || submitting) return;
    if (!canManage) {
      setError("Owner or admin access is required.");
      return;
    }
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError("Connection name is required.");
      return;
    }
    if (incompatible) {
      setError(readiness?.reason ?? "This server is not compatible with MCP connections.");
      return;
    }
    if (oauthBlocked) {
      setError("Configure the OAuth app before connecting, or choose another authentication method.");
      return;
    }
    if (authType === "bearer" && !token.trim()) {
      setError("Bearer token is required.");
      return;
    }
    if (authType !== "oauth" && missingAuthorizationAuth) {
      setError("This server requires Authorization. Choose OAuth or a bearer token.");
      return;
    }
    for (const header of nonAuthRequiredHeaders) {
      if (!headerValues[header]?.trim()) {
        setError(`${header} is required.`);
        return;
      }
    }
    const serverUrl =
      effectiveListing.source === "curated"
        ? effectiveListing.serverUrl ?? ""
        : selectedRemote?.url ?? effectiveListing.serverUrl ?? "";
    if (!serverUrl) {
      setError("This listing has no connectable remote endpoint.");
      return;
    }
    const transport: McpTransportType = selectedRemote
      ? selectedRemote.type === "sse"
        ? "sse"
        : "streamable_http"
      : effectiveListing.transport ?? "streamable_http";
    const headers: Record<string, string> = {};
    for (const header of nonAuthRequiredHeaders) {
      const value = headerValues[header]?.trim();
      if (value) headers[header] = value;
    }
    const body: CreateMcpConnectionInput = {
      name: trimmedName,
      description: effectiveListing.description || undefined,
      catalogueId: effectiveListing.id,
      serverUrl,
      transport,
      authType,
      includeTools: [],
      ...(effectiveListing.source === "registry" && effectiveListing.metadataDigest
        ? { expectedListingDigest: effectiveListing.metadataDigest }
        : {}),
      ...(authType === "bearer" ? { token: token.trim() } : {}),
      ...(Object.keys(headers).length > 0 ? { headers } : {}),
    };
    const requestEpoch = epoch;
    const popup = authType === "oauth" ? openBlankOAuthPopup() : null;
    setSubmitting(true);
    setError(null);
    const created = await createConnection(body);
    clearWriteOnlyFields();
    if (requestEpoch !== epochRef.current) {
      try {
        popup?.close();
      } catch {
        // Ignore popup close failures.
      }
      setSubmitting(false);
      onClose();
      return;
    }
    if (!created.ok) {
      try {
        popup?.close();
      } catch {
        // Ignore popup close failures.
      }
      setError(oauthErrorWithCallback(created.error));
      setSubmitting(false);
      return;
    }
    const connection = created.value.connection;
    setSubmitting(false);
    onClose();
    if (authType === "oauth") {
      const result = await startOAuth(connection, { popup });
      if (!result.ok) {
        pushToast(oauthErrorWithCallback(result.error), "danger");
      }
    } else {
      pushToast(`“${connection.name}” created.`);
      void openDiscoveryReview(connection, { discover: true });
    }
  };

  const submitCustom = async () => {
    if (submitting) return;
    if (!canManage) {
      setError("Owner or admin access is required.");
      return;
    }
    const trimmedName = customName.trim();
    const serverUrl = customServerUrl.trim();
    if (!trimmedName || !serverUrl) {
      setError("Name and server URL are required.");
      return;
    }
    if (customAuthType === "bearer" && !customToken.trim()) {
      setError("Bearer token is required.");
      return;
    }
    if (customHeaderValidation.formError) {
      setError(customHeaderValidation.formError);
      return;
    }
    const body = buildCustomMcpConnectionInput({
      name: trimmedName,
      description: customDescription,
      serverUrl,
      transport: customTransport,
      authType: customAuthType,
      token: customToken,
      scope: customScope,
      headers: customHeaderValidation.headers,
    });
    const requestEpoch = epoch;
    const popup = customAuthType === "oauth" ? openBlankOAuthPopup() : null;
    setSubmitting(true);
    setError(null);
    const created = await createConnection(body);
    clearWriteOnlyFields();
    if (requestEpoch !== epochRef.current) {
      try {
        popup?.close();
      } catch {
        // Ignore popup close failures.
      }
      setSubmitting(false);
      onClose();
      return;
    }
    if (!created.ok) {
      try {
        popup?.close();
      } catch {
        // Ignore popup close failures.
      }
      setError(oauthErrorWithCallback(created.error));
      setSubmitting(false);
      return;
    }
    const connection = created.value.connection;
    setSubmitting(false);
    onClose();
    if (customAuthType === "oauth") {
      const result = await startOAuth(connection, { popup });
      if (!result.ok) {
        pushToast(oauthErrorWithCallback(result.error), "danger");
      }
    } else {
      pushToast(`“${connection.name}” created.`);
      void openDiscoveryReview(connection, { discover: true });
    }
  };

  const copyCallback = (url: string) => {
    void navigator.clipboard?.writeText(url).then(() => pushToast("Callback URL copied."));
  };

  return (
    <Dialog
      open={target !== null}
      onOpenChange={(next) => {
        if (!next) closeDialog();
      }}
    >
      <DialogContent className="sm:max-w-2xl">
        {target?.mode === "catalogue" && effectiveListing ? (
          <>
            <DialogHeader>
              <DialogTitle className="row" style={{ gap: 8, alignItems: "center" }}>
                <ToolIcon
                  id={effectiveListing.id}
                  name={effectiveListing.name}
                  iconData={effectiveListing.iconUrl}
                  size={20}
                />
                Connect {effectiveListing.name}
              </DialogTitle>
              {effectiveListing.description ? (
                <DialogDescription>{effectiveListing.description}</DialogDescription>
              ) : null}
            </DialogHeader>

            {error ? (
              <Notice tone="error" role="alert">
                {error}
              </Notice>
            ) : null}
            {detailError ? (
              <Notice tone="warning" role="status">
                <div className="row-between wrap" style={{ gap: 8 }}>
                  <span>Listing details could not be refreshed: {detailError}</span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setDetailReloadTick((value) => value + 1)}
                  >
                    <Icon name="RefreshCw" size={12} /> Retry
                  </Button>
                </div>
              </Notice>
            ) : null}

            {detailLoading && !detail ? (
              <Loading label="Loading listing…" />
            ) : (
              <div className="stack" style={{ gap: 12 }}>
                <div className="muted-box stack" style={{ gap: 8 }}>
                  <div className="row wrap" style={{ gap: 6 }}>
                    <StatusPill
                      status={effectiveListing.verification}
                      tone={effectiveListing.verification === "verified" ? "success" : "neutral"}
                      label={effectiveListing.verification === "verified" ? "Verified" : "Community"}
                    />
                    {readiness ? (
                      <StatusPill
                        status={readiness.state}
                        tone={
                          readiness.state === "connectable"
                            ? "success"
                            : readiness.state === "setup_required"
                              ? "warning"
                              : "danger"
                        }
                        label={readiness.label}
                      />
                    ) : null}
                    {effectiveListing.risk ? (
                      <StatusPill
                        status={`risk-${effectiveListing.risk}`}
                        tone={
                          effectiveListing.risk === "high"
                            ? "warning"
                            : "neutral"
                        }
                        label={`Risk: ${effectiveListing.risk}`}
                      />
                    ) : null}
                    <StatusPill
                      status="auth"
                      tone="neutral"
                      label={catalogueAuthLabel(effectiveListing)}
                    />
                  </div>
                  <div className="cell-sub">
                    Publisher: {cataloguePublisher(effectiveListing)}
                  </div>
                  <div className="cell-sub">
                    Destination: <span className="mono">{catalogueDestination(effectiveListing)}</span>
                    {effectiveListing.transport ? ` · ${effectiveListing.transport}` : ""}
                  </div>
                  {effectiveListing.requiresSetup || setupNote ? (
                    <div className="cell-sub">
                      {setupNote ?? "Additional setup is required."}
                    </div>
                  ) : null}
                  {setupSteps.length > 0 ? (
                    <ul className="plain-list" style={{ margin: 0, paddingLeft: 16 }}>
                      {setupSteps.map((step, index) => (
                        <li key={`${index}-${step}`} className="cell-sub">
                          {step}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  {requiredHeaders.length > 0 ? (
                    <div className="cell-sub">
                      Required headers: <span className="mono">{requiredHeaders.join(", ")}</span>
                    </div>
                  ) : null}
                </div>

                {incompatible ? (
                  <Notice tone="error" role="alert">
                    {readiness?.reason ?? "This server has no connectable remote endpoint."}
                  </Notice>
                ) : null}

                <TextField
                  id="catalogue-connection-name"
                  label="Connection name"
                  hint="Shown when an agent selects this account."
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder={`${effectiveListing.name} — Workspace`}
                  autoFocus
                  disabled={submitting}
                />

                {remotes.length > 0 ? (
                  <Field label="Server endpoint" htmlFor="catalogue-remote-endpoint">
                    <Select
                      value={remoteUrl}
                      onValueChange={setRemoteUrl}
                      disabled={submitting}
                    >
                      <SelectTrigger
                        id="catalogue-remote-endpoint"
                        aria-label="Server endpoint"
                        className="w-full"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {remotes.map((remote) => (
                          <SelectItem key={`${remote.type}:${remote.url}`} value={remote.url}>
                            {remote.url} ({remote.type})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                ) : null}

                <Field label="Authentication" htmlFor="catalogue-auth-type">
                  <Select
                    value={authType}
                    onValueChange={(value) => {
                      const next = value as McpAuthType;
                      if (next !== authType) {
                        setToken("");
                        setHeaderValues({});
                        setAuthType(next);
                      }
                    }}
                    disabled={submitting}
                  >
                    <SelectTrigger
                      id="catalogue-auth-type"
                      aria-label="Authentication"
                      className="w-full"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {authOptions.map((option) => (
                        <SelectItem key={option} value={option}>
                          {authOptionLabel(option)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>

                {authType === "oauth" && effectiveListing.registration === "pre_registered" ? (
                  oauthBlocked ? (
                    <Notice tone="warning" role="status">
                      <div className="stack" style={{ gap: 8 }}>
                        <div>
                          {oauthApp?.setupNote ||
                            effectiveListing.setupNote ||
                            `${effectiveListing.name} isn’t configured yet.`}
                        </div>
                        {oauthApp?.callbackUrl ? (
                          <div className="row wrap" style={{ gap: 8 }}>
                            <Input
                              className="mono"
                              value={oauthApp.callbackUrl}
                              readOnly
                              aria-label="OAuth callback URL"
                            />
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => copyCallback(oauthApp.callbackUrl)}
                            >
                              <Icon name="Copy" size={13} /> Copy
                            </Button>
                          </div>
                        ) : null}
                        {canManageProviders && runtimeMode === "live" ? (
                          <div>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                onClose();
                                navigate("/settings/oauth-apps");
                              }}
                            >
                              Configure OAuth app
                            </Button>
                          </div>
                        ) : null}
                      </div>
                    </Notice>
                  ) : oauthApp?.configured ? (
                    <Notice tone="info">
                      {oauthAppUseLabel(oauthApp)}
                    </Notice>
                  ) : null
                ) : null}

                {authType === "oauth" &&
                effectiveListing.registration !== "pre_registered" &&
                !oauthBlocked ? (
                  <Notice tone="info">
                    {effectiveListing.source === "registry"
                      ? "Authorization runs against this server when you connect."
                      : "Authorization uses dynamic client registration when supported."}
                  </Notice>
                ) : null}

                {authType === "bearer" ? (
                  <PasswordField
                    id="catalogue-bearer-token"
                    label="Bearer token"
                    value={token}
                    onChange={(event) => setToken(event.target.value)}
                    autoComplete="off"
                    placeholder="Paste token"
                    disabled={submitting}
                  />
                ) : null}

                {nonAuthRequiredHeaders.map((header) => (
                  <PasswordField
                    key={header}
                    id={headerFieldId("catalogue-header", header)}
                    label={`${header} header`}
                    hint="Required"
                    value={headerValues[header] ?? ""}
                    onChange={(event) =>
                      setHeaderValues((current) => ({
                        ...current,
                        [header]: event.target.value,
                      }))
                    }
                    autoComplete="off"
                    placeholder={`Paste ${header} value`}
                    disabled={submitting}
                  />
                ))}

                {missingAuthorizationAuth ? (
                  <Notice tone="warning">
                    This server requires Authorization. Choose OAuth or a bearer token.
                  </Notice>
                ) : null}
              </div>
            )}
          </>
        ) : target?.mode === "custom" ? (
          <>
            <DialogHeader>
              <DialogTitle>Custom MCP connection</DialogTitle>
              <DialogDescription>Secrets stay server-side.</DialogDescription>
            </DialogHeader>
            {error ? (
              <Notice tone="error" role="alert">
                {error}
              </Notice>
            ) : null}
            <div className="section-grid">
              <TextField
                id="mcp-connection-name"
                label="Name"
                value={customName}
                onChange={(event) => setCustomName(event.target.value)}
                placeholder="e.g. Field MCP"
                autoFocus
                disabled={submitting}
              />
              <TextField
                id="mcp-connection-server-url"
                label="Server URL"
                value={customServerUrl}
                onChange={(event) => setCustomServerUrl(event.target.value)}
                placeholder="https://mcp.example.com/mcp"
                disabled={submitting}
              />
              <Field label="Transport" htmlFor="mcp-connection-transport">
                <Select
                  value={customTransport}
                  onValueChange={(value) =>
                    setCustomTransport(value as McpTransportType)
                  }
                  disabled={submitting}
                >
                  <SelectTrigger
                    id="mcp-connection-transport"
                    aria-label="Transport"
                    className="w-full"
                  >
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
                  value={customAuthType}
                  onValueChange={(value) => {
                    const next = value as McpAuthType;
                    if (next !== customAuthType) {
                      setCustomToken("");
                      dispatchCustomHeaders({ type: "reset" });
                      setCustomAuthType(next);
                    }
                  }}
                  disabled={submitting}
                >
                  <SelectTrigger
                    id="mcp-connection-auth"
                    aria-label="Authentication"
                    className="w-full"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">No authentication</SelectItem>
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
              value={customDescription}
              onChange={(event) => setCustomDescription(event.target.value)}
              placeholder="What this MCP server provides"
              disabled={submitting}
            />
            {customAuthType === "bearer" ? (
              <PasswordField
                id="mcp-bearer-token"
                label="Bearer token"
                value={customToken}
                onChange={(event) => setCustomToken(event.target.value)}
                autoComplete="off"
                placeholder="Paste token"
                disabled={submitting}
              />
            ) : null}
            {customAuthType === "oauth" ? (
              <TextField
                id="mcp-connection-scope"
                label="Scope hint"
                hint="Only needed when the server does not advertise scopes. Optional."
                value={customScope}
                onChange={(event) => setCustomScope(event.target.value)}
                placeholder="e.g. tools:read"
                disabled={submitting}
              />
            ) : null}
            {customAuthType === "oauth" ? (
              <Notice tone="info">
                The server may require dynamic client registration. If it does not support it,
                configure OAuth or use a bearer token.
              </Notice>
            ) : null}
            <div className="stack" style={{ gap: 8 }}>
              <div className="row-between wrap" style={{ gap: 8 }}>
                <div>
                  <div className="field-label" style={{ margin: 0 }}>
                    Custom headers
                  </div>
                  <div className="cell-sub">Header values are write-only.</div>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={submitting}
                  onClick={() => dispatchCustomHeaders({ type: "add" })}
                >
                  <Icon name="Plus" size={13} /> Add header
                </Button>
              </div>
              {customHeaders.map((row) => {
                const nameError = customHeaderValidation.rowErrors[`${row.id}:name`];
                const valueError = customHeaderValidation.rowErrors[`${row.id}:value`];
                return (
                  <div key={row.id} className="muted-box stack" style={{ gap: 6, padding: "8px 10px" }}>
                    <div className="row wrap" style={{ gap: 8, alignItems: "flex-end" }}>
                      <div style={{ flex: "1 1 180px" }}>
                        <Field label="Header name" htmlFor={`${row.id}-name`}>
                          <Input
                            id={`${row.id}-name`}
                            aria-label="Header name"
                            value={row.name}
                            onChange={(event) =>
                              dispatchCustomHeaders({
                                type: "update",
                                id: row.id,
                                patch: { name: event.target.value },
                              })
                            }
                            placeholder="X-API-Key"
                            autoComplete="off"
                            disabled={submitting}
                          />
                        </Field>
                      </div>
                      <div style={{ flex: "1 1 180px" }}>
                        <Field label="Header value (write-only)" htmlFor={`${row.id}-value`}>
                          <Input
                            id={`${row.id}-value`}
                            aria-label="Header value"
                            type="password"
                            value={row.value}
                            onChange={(event) =>
                              dispatchCustomHeaders({
                                type: "update",
                                id: row.id,
                                patch: { value: event.target.value },
                              })
                            }
                            placeholder="Paste header value"
                            autoComplete="new-password"
                            spellCheck={false}
                            disabled={submitting}
                          />
                        </Field>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={submitting}
                        aria-label="Remove header"
                        onClick={() =>
                          dispatchCustomHeaders({ type: "remove", id: row.id })
                        }
                      >
                        <Icon name="Trash2" size={13} /> Remove
                      </Button>
                    </div>
                    {nameError || valueError ? (
                      <div role="alert" className="cell-sub">
                        {nameError ?? valueError}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </>
        ) : null}

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={closeDialog}
            disabled={submitting}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant="default"
            onClick={() =>
              void (target?.mode === "catalogue" ? submitCatalogue() : submitCustom())
            }
            disabled={
              submitting ||
              !canManage ||
              (target?.mode === "catalogue" &&
                (detailLoading ||
                  incompatible ||
                  oauthBlocked ||
                  missingAuthorizationAuth ||
                  !effectiveListing))
            }
          >
            {submitting
              ? "Connecting…"
              : target?.mode === "catalogue" && authType === "oauth"
                ? "Save & connect"
                : "Connect"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
