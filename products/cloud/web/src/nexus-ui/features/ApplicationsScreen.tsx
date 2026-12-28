import { useEffect, useRef, useState } from "react";
import { Button } from "@kasitek-labs/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@kasitek-labs/ui/card";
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
import { EmptyState, Notice, StatusPill } from "@kasitek-labs/ui/feedback";
import { Field, PasswordField, TextField } from "@kasitek-labs/ui/fields";
import { Icon } from "@kasitek-labs/ui/icons";
import {
  PageHeader,
  PageHeaderActions,
  PageHeaderContent,
  PageHeaderTitle,
} from "@kasitek-labs/ui/page-header";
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
import { apiV1, errorMessage } from "../api";
import type { ApplicationFixture } from "../types";
import { ConnectedPanel } from "./tool-discovery/ConnectedPanel";
import { ConnectMcpDialog, type ConnectMcpTarget } from "./tool-discovery/ConnectMcpDialog";
import { DiscoverPanel } from "./tool-discovery/DiscoverPanel";
import { DiscoveryReviewDialog } from "./tool-discovery/DiscoveryReviewDialog";
import { MyToolsPanel } from "./tool-discovery/MyToolsPanel";
import { openBlankOAuthPopup } from "./tool-discovery/helpers";
import type { DiscoveryConnection } from "./tool-discovery/types";
import { useToolDiscovery } from "./tool-discovery/useToolDiscovery";
import "./tool-discovery/tool-discovery.css";
import "./http-tools/http-tools.css";

type ToolsTab = "discover" | "connected" | "my-tools" | "apps";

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

export function ApplicationsScreen() {
  const {
    navigate,
    role,
    pushToast,
    runtimeMode,
    permissions,
    refresh,
    isAdmin,
    session,
  } = useAgentsUi();
  const canManage = runtimeMode === "fixture" ? role !== "member" : permissions.manageTools;
  const canManageProviders =
    runtimeMode === "fixture" ? role !== "member" : permissions.manageProviders;
  const canManageWebSearch =
    runtimeMode === "fixture" ? role !== "member" : permissions.manageWebSearch;

  const discovery = useToolDiscovery({
    runtimeMode,
    canManage,
    tenantId: session?.tenantId ?? null,
    pushToast,
  });

  const [tab, setTab] = useState<ToolsTab>("discover");
  const [connectTarget, setConnectTarget] = useState<ConnectMcpTarget | null>(null);
  const [removeTarget, setRemoveTarget] = useState<DiscoveryConnection | null>(null);
  const [removeError, setRemoveError] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);

  // Application manifests (Apps tab)
  const [manifests, setManifests] = useState<Array<Record<string, unknown>>>([]);
  const [manifestError, setManifestError] = useState<string | null>(null);
  const [registerOpen, setRegisterOpen] = useState(false);
  const [manifestText, setManifestText] = useState("");
  const [manifestValidation, setManifestValidation] = useState<string | null>(null);
  const [manifestErrors, setManifestErrors] = useState<
    Array<{ path?: string; message?: string; code?: string }>
  >([]);
  const [manifestBusy, setManifestBusy] = useState(false);
  const manifestsRequestRef = useRef(0);

  const loadManifests = async () => {
    if (runtimeMode !== "live") {
      manifestsRequestRef.current += 1;
      setManifests([]);
      setManifestError(null);
      return;
    }
    const requestId = ++manifestsRequestRef.current;
    try {
      const payload = await apiV1<{ applications?: Array<Record<string, unknown>> }>(
        "GET",
        "/v1/applications?limit=100",
      );
      if (requestId !== manifestsRequestRef.current) return;
      setManifests(payload.applications ?? []);
      setManifestError(null);
    } catch (error) {
      if (requestId !== manifestsRequestRef.current) return;
      setManifestError(errorMessage(error));
    }
  };

  useEffect(() => {
    setManifests([]);
    setManifestError(null);
    void loadManifests();
    return () => {
      manifestsRequestRef.current += 1;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runtimeMode, discovery.epoch]);

  const onHttpChanged = async () => {
    await refresh();
    await loadManifests();
  };

  const pendingConnection = discovery.pendingOAuth
    ? discovery.connections.find((connection) => connection.id === discovery.pendingOAuth?.connectionId) ?? null
    : null;

  const resumePendingOAuth = () => {
    if (!discovery.pendingOAuth) return;
    const popup = openBlankOAuthPopup();
    void discovery.startOAuth(
      pendingConnection ?? {
        id: discovery.pendingOAuth.connectionId,
        name: discovery.pendingOAuth.name,
        catalogueId: discovery.pendingOAuth.catalogueId,
      },
      { popup },
    );
  };

  const requestRemovePending = () => {
    if (!pendingConnection) return;
    setRemoveError(null);
    setRemoveTarget(pendingConnection);
  };

  const confirmRemoveMcp = async () => {
    if (!removeTarget || removing) return;
    setRemoving(true);
    setRemoveError(null);
    const name = removeTarget.name;
    const result = await discovery.removeConnection(removeTarget.id);
    setRemoving(false);
    if (!result.ok) {
      setRemoveError(result.error.message);
      return;
    }
    setRemoveTarget(null);
    if (result.value?.deleted) {
      pushToast(`“${name}” removed.`);
    } else if (result.value?.disabled) {
      pushToast(
        `“${name}” disabled (${result.value.references} reference${result.value.references === 1 ? "" : "s"}).`,
      );
    } else {
      pushToast(`“${name}” removed.`);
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
      setManifestValidation(
        result.valid ? `Valid manifest · digest ${String(result.digest ?? "").slice(0, 16)}…` : null,
      );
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
          ? (
              error as {
                details?: {
                  errors?: Array<{ path?: string; message?: string; code?: string }>;
                };
              }
            ).details?.errors
          : undefined;
      if (details && details.length > 0) setManifestErrors(details);
      else setManifestErrors([{ message: errorMessage(error) }]);
    } finally {
      setManifestBusy(false);
    }
  };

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
            onClick={() => setTab("discover")}
            disabled={!canManage}
            title={!canManage ? "Owner or admin access is required" : undefined}
          >
            <Icon name="Plus" size={15} /> Connect tool
          </Button>
        </PageHeaderActions>
      </PageHeader>

      {discovery.pendingOAuth || discovery.oauthNotice ? (
        <div className="stack" style={{ gap: 8, marginBottom: 12 }}>
          {discovery.pendingOAuth ? (
            <Notice tone="info" role="status">
              <div className="row-between wrap" style={{ gap: 8 }}>
                <span>
                  Authorization pending for “{discovery.pendingOAuth.name}”.
                  {pendingConnection ? "" : " Waiting for the connection list to refresh."}
                </span>
                {canManage && pendingConnection ? (
                  <div className="row wrap" style={{ gap: 6 }}>
                    <Button type="button" size="sm" variant="default" onClick={resumePendingOAuth}>
                      Resume authorization
                    </Button>
                    <Button type="button" size="sm" variant="outline" onClick={requestRemovePending}>
                      Cancel pending
                    </Button>
                  </div>
                ) : null}
              </div>
            </Notice>
          ) : null}
          {discovery.oauthNotice ? (
            <Notice tone="warning" role="alert">
              <div className="row-between wrap" style={{ gap: 8 }}>
                <span>{discovery.oauthNotice}</span>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => discovery.setOauthNotice(null)}
                >
                  Dismiss
                </Button>
              </div>
            </Notice>
          ) : null}
        </div>
      ) : null}

      <Tabs value={tab} onValueChange={(value) => setTab(value as ToolsTab)}>
        <TabsList aria-label="Tool sections">
          <TabsTrigger value="discover">Discover</TabsTrigger>
          <TabsTrigger value="connected">
            Connected
            {discovery.connections.length > 0 ? (
              <span className="faint"> {discovery.connections.length}</span>
            ) : null}
          </TabsTrigger>
          <TabsTrigger value="my-tools">My tools</TabsTrigger>
          <TabsTrigger value="apps">
            Apps
            {manifests.length > 0 ? <span className="faint"> {manifests.length}</span> : null}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="discover">
          <DiscoverPanel
            runtimeMode={runtimeMode}
            epoch={discovery.epoch}
            canManage={canManage}
            canManageProviders={canManageProviders}
            canManageWebSearch={canManageWebSearch}
            isAdmin={isAdmin}
            navigate={navigate}
            pushToast={pushToast}
            capabilities={discovery.capabilities}
            capabilitiesLoading={discovery.capabilitiesLoading}
            capabilitiesError={discovery.capabilitiesError}
            reloadCapabilities={discovery.reloadCapabilities}
            builtins={discovery.builtins}
            builtinsLoading={discovery.builtinsLoading}
            builtinsError={discovery.builtinsError}
            builtinsSource={discovery.builtinsSource}
            reloadBuiltins={discovery.reloadBuiltins}
            connections={discovery.connections}
            onConnectCatalogue={(listing) =>
              setConnectTarget({ mode: "catalogue", listing })
            }
            onConnectCustom={() => setConnectTarget({ mode: "custom" })}
            onOpenMyTools={() => setTab("my-tools")}
            onOpenConnected={() => setTab("connected")}
          />
        </TabsContent>

        <TabsContent value="connected">
          <ConnectedPanel
            connections={discovery.connections}
            loading={discovery.connectionsLoading}
            error={discovery.connectionsError}
            onReload={discovery.reloadConnections}
            canManage={canManage}
            pendingOAuthId={discovery.pendingOAuth?.connectionId ?? null}
            onReview={(connection) => discovery.openDiscoveryReview(connection)}
            onStartOAuth={discovery.startOAuth}
            onDisconnectOAuth={discovery.disconnectOAuth}
            onRequestRemove={(connection) => {
              setRemoveError(null);
              setRemoveTarget(connection);
            }}
            onConnect={() => setTab("discover")}
            pushToast={pushToast}
          />
        </TabsContent>

        <TabsContent value="my-tools">
          <MyToolsPanel
            runtimeMode={runtimeMode}
            role={role}
            epoch={discovery.epoch}
            canManage={canManage}
            canManageProviders={canManageProviders}
            canManageWebSearch={canManageWebSearch}
            isAdmin={isAdmin}
            navigate={navigate}
            pushToast={pushToast}
            onHttpChanged={onHttpChanged}
            builtins={discovery.builtins}
            builtinsLoading={discovery.builtinsLoading}
            builtinsError={discovery.builtinsError}
            builtinsSource={discovery.builtinsSource}
            reloadBuiltins={discovery.reloadBuiltins}
            includeBuiltinMetadata={discovery.capabilities.builtinMetadata}
          />
        </TabsContent>

        <TabsContent value="apps">
          <Card>
            <CardHeader>
              <div className="row-between wrap" style={{ alignItems: "flex-start" }}>
                <CardTitle role="heading" aria-level={2}>
                  Registered applications
                </CardTitle>
                {runtimeMode === "live" ? (
                  <div className="row wrap">
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => void loadManifests()}
                    >
                      Refresh
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={!canManage}
                      title={
                        !canManage
                          ? "Workspace admin access is required to register manifests"
                          : undefined
                      }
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
                      const tools = Array.isArray(manifestBody.tools)
                        ? manifestBody.tools.length
                        : 0;
                      const enabled = manifest.enabled !== false;
                      return (
                        <TableRow key={String(manifest.id)}>
                          <TableCell>
                            <div className="cell-title">
                              {String(
                                manifestBody.title ??
                                  manifestBody.name ??
                                  manifest.name ??
                                  "Application",
                              )}
                            </div>
                            <div className="cell-sub">
                              {String(
                                manifestBody.description ?? manifestBody.name ?? "",
                              )}
                            </div>
                          </TableCell>
                          <TableCell className="mono">
                            {String(manifest.version ?? manifestBody.version ?? "—")}
                          </TableCell>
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

      <ConnectMcpDialog
        target={connectTarget}
        onClose={() => setConnectTarget(null)}
        runtimeMode={runtimeMode}
        epoch={discovery.epoch}
        canManage={canManage}
        canManageProviders={canManageProviders}
        connections={discovery.connections}
        navigate={navigate}
        pushToast={pushToast}
        createConnection={discovery.createConnection}
        startOAuth={discovery.startOAuth}
        openDiscoveryReview={discovery.openDiscoveryReview}
      />

      <DiscoveryReviewDialog
        review={discovery.review}
        canManage={canManage}
        busy={discovery.reviewBusy}
        onClose={discovery.closeDiscoveryReview}
        onRefresh={discovery.refreshDiscoveryReview}
        onAccept={discovery.acceptDiscoveryReview}
        onReject={discovery.rejectDiscoveryReview}
      />

      <Dialog
        open={removeTarget !== null}
        onOpenChange={(next) => {
          if (!next) {
            if (removing) return;
            setRemoveTarget(null);
            setRemoveError(null);
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {removeTarget ? `Remove ${removeTarget.name}?` : "Remove connection"}
            </DialogTitle>
            <DialogDescription>
              Agents linked to this connection will lose access to its tools. Connections still
              referenced by tools or agents are disabled instead of deleted.
            </DialogDescription>
          </DialogHeader>
          {removeError ? (
            <Notice tone="error" role="alert">
              {removeError}
            </Notice>
          ) : (
            <p className="muted" style={{ fontSize: 13, margin: 0 }}>
              Stored credentials for{" "}
              <strong style={{ color: "var(--kt-ink)" }}>{removeTarget?.name}</strong> will be
              deleted from this Agent Server.
            </p>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setRemoveTarget(null)}
              disabled={removing}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => void confirmRemoveMcp()}
              disabled={removing || !canManage}
            >
              {removing ? "Removing…" : "Remove"}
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
                      <span className="mono">{error.path ?? error.code ?? "error"}</span>:{" "}
                      {error.message ?? "invalid"}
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
            <Button
              type="button"
              variant="outline"
              onClick={() => setRegisterOpen(false)}
              disabled={manifestBusy}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => void runValidateManifest()}
              disabled={manifestBusy}
            >
              Validate
            </Button>
            <Button
              type="button"
              variant="default"
              onClick={() => void registerManifest()}
              disabled={manifestBusy || manifestText.trim() === ""}
            >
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
