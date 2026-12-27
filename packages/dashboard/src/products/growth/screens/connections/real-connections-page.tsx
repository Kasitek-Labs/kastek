import * as React from "react";
import {
  Cable,
  Check,
  LockKeyhole,
  MoreHorizontal,
  Plus,
  SearchX,
} from "lucide-react";
import { useSearchParams } from "react-router";
import { toast } from "sonner";

import { Button } from "@kasitek-labs/ui/button";
import { Checkbox } from "@kasitek-labs/ui/checkbox";
import { useConfirmationDialog } from "@kasitek-labs/ui/confirmation-provider";
import { Skeleton } from "@kasitek-labs/ui/skeleton";

import {
  LabDetailSheet,
  LabEmptyState,
  LabPage,
  LabPageLayout,
  LabPill,
} from "@/shared/components/lab-page";
import { ProviderIcon } from "@/shared/marketing/connections-workspace";
import { useDemoStore } from "@/shared/store/demo-store";
import {
  accessRequestPath,
  callbackParamKeys,
  canRequestConnectionAccess,
  connectionCallbackMessage,
  emailProviderSlug,
  isRequestablePermission,
  providerStartPath,
  startEmailOAuth,
  useRealConnections,
  type RealConnection,
  type RealConnectionStatus,
} from "./real-connections";

type Filter = "ALL" | "connected" | "expired" | "disconnected";

const filters: { value: Filter; label: string }[] = [
  { value: "ALL", label: "All connections" },
  { value: "connected", label: "Connected" },
  { value: "expired", label: "Expired access" },
  { value: "disconnected", label: "Disconnected" },
];

const statusTone: Record<RealConnectionStatus, "success" | "warning" | "neutral"> = {
  CONNECTED: "success",
  NEEDS_ATTENTION: "warning",
  DISCONNECTED: "neutral",
};

const statusLabel: Record<RealConnectionStatus, string> = {
  CONNECTED: "Connected",
  NEEDS_ATTENTION: "Expired access",
  DISCONNECTED: "Not connected",
};

const permissionStateLabels: Record<string, string> = {
  GRANTED: "Granted",
  REQUESTABLE: "Not granted",
  NOT_GRANTED: "Not granted",
  UNSUPPORTED: "Unsupported",
  UNKNOWN: "Not verified",
  REQUIRES_PROVIDER_APPROVAL: "Provider approval needed",
};

function permissionStateLabel(state: string | null | undefined) {
  const key = (state ?? "").toUpperCase();
  return permissionStateLabels[key] ?? key.replaceAll("_", " ").toLowerCase();
}

function permissionTone(state: string | null | undefined): "success" | "warning" | "neutral" | "info" {
  const key = (state ?? "").toUpperCase();
  if (key === "GRANTED") return "success";
  if (key === "REQUESTABLE" || key === "NOT_GRANTED" || key === "REQUIRES_PROVIDER_APPROVAL") {
    return "warning";
  }
  if (key === "UNKNOWN") return "info";
  return "neutral";
}

function matchesFilter(status: RealConnectionStatus, filter: Filter) {
  if (filter === "ALL") return true;
  if (filter === "connected") return status === "CONNECTED";
  if (filter === "expired") return status === "NEEDS_ATTENTION";
  return status === "DISCONNECTED";
}

function readableStatus(value: string) {
  const trimmed = value.trim();
  return trimmed ? trimmed.toLowerCase().replaceAll("_", " ") : "—";
}

export function RealConnectionsPage({ workspaceId }: { workspaceId: string | null }) {
  const { confirm } = useConfirmationDialog();
  const { activeOrg } = useDemoStore();
  const { connections, loading, error, refresh, setStatus } = useRealConnections(
    true,
    workspaceId,
  );
  const [searchParams, setSearchParams] = useSearchParams();
  const [filter, setFilter] = React.useState<Filter>("ALL");
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [requestedKeys, setRequestedKeys] = React.useState<string[]>([]);
  const [pending, setPending] = React.useState<string | null>(null);
  const [actionError, setActionError] = React.useState<string | null>(null);
  const appliedInitialRef = React.useRef<string | null>(null);

  const workspaceLabel = activeOrg.name;
  const selected = connections.find((connection) => connection.id === selectedId) ?? null;
  const callback = React.useMemo(() => connectionCallbackMessage(searchParams), [searchParams]);

  const totalCount = connections.length;
  const connectedCount = connections.filter((item) => item.status === "CONNECTED").length;
  const expiredCount = connections.filter((item) => item.status === "NEEDS_ATTENTION").length;
  const disconnectedCount = connections.filter((item) => item.status === "DISCONNECTED").length;

  const filtered = connections.filter((item) => matchesFilter(item.status, filter));
  const groups = [
    { label: "Social accounts & pages", items: filtered.filter((item) => item.kind === "Social") },
    { label: "Messaging & email", items: filtered.filter((item) => item.kind === "Messaging") },
  ].filter((group) => group.items.length > 0);

  const requestablePermissions = selected
    ? selected.permissions.filter((permission) => isRequestablePermission(selected, permission))
    : [];

  React.useEffect(() => {
    if (!connections.length) return;
    const connectionId = searchParams.get("connectionId");
    const access = searchParams.get("access");
    if (!connectionId && access !== "required") return;
    const provider = searchParams.get("provider")?.trim().toUpperCase();
    if (!connectionId && !provider) return;
    const capabilities = (searchParams.get("capabilities") ?? "")
      .split(",")
      .map((value) => value.trim().toUpperCase())
      .filter(Boolean);
    const key = `${connectionId ?? ""}|${provider ?? ""}|${capabilities.join(",")}`;
    if (appliedInitialRef.current === key) return;
    const matches = connections.filter((connection) =>
      connectionId
        ? connection.id === connectionId
        : connection.provider.toUpperCase() === provider,
    );
    if (matches.length !== 1) return;
    const connection = matches[0]!;
    appliedInitialRef.current = key;
    setSelectedId(connection.id);
    setRequestedKeys(
      connection.permissions
        .filter(
          (permission) =>
            permission.requestable && capabilities.includes(permission.key.toUpperCase()),
        )
        .map((permission) => permission.key),
    );
  }, [connections, searchParams]);

  function dismissCallback() {
    const next = new URLSearchParams(searchParams);
    for (const key of callbackParamKeys()) next.delete(key);
    setSearchParams(next, { replace: true });
  }

  function openConnection(connection: RealConnection) {
    setRequestedKeys([]);
    setSelectedId(connection.id);
    setActionError(null);
  }

  async function disconnect(connection: RealConnection) {
    const confirmed = await confirm({
      title: `Disconnect ${connection.displayName}?`,
      description: "This disconnects the account from this workspace.",
      confirmLabel: "Disconnect",
      variant: "destructive",
    });
    if (!confirmed) return;
    setPending(`disconnect:${connection.id}`);
    setActionError(null);
    try {
      await setStatus(connection.id, "DISCONNECTED");
      toast.success(`${connection.displayName} disconnected.`);
    } catch (caught) {
      const message =
        caught instanceof Error ? caught.message : "Could not disconnect this connection.";
      setActionError(message);
      toast.error(message);
    } finally {
      setPending(null);
    }
  }

  async function connect(connection: RealConnection) {
    setActionError(null);
    const emailProvider = emailProviderSlug(connection.provider);
    if (emailProvider) {
      setPending(`connect:${connection.id}`);
      try {
        await startEmailOAuth(emailProvider);
      } catch (caught) {
        const message =
          caught instanceof Error ? caught.message : "Unable to connect email.";
        setActionError(message);
        toast.error(message);
        setPending(null);
      }
      return;
    }
    const path = providerStartPath(connection);
    if (!path) {
      const message =
        connection.provider === "BLUESKY"
          ? "Bluesky handle is required."
          : "This connection cannot be connected here.";
      setActionError(message);
      toast.error(message);
      return;
    }
    setPending(`connect:${connection.id}`);
    window.location.assign(path);
  }

  function requestAccess(connection: RealConnection) {
    if (!canRequestConnectionAccess(connection.provider)) return;
    const capabilities = requestedKeys.filter((key) =>
      connection.permissions.some(
        (permission) =>
          permission.key === key && isRequestablePermission(connection, permission),
      ),
    );
    if (!capabilities.length) return;
    setActionError(null);
    setPending(`access:${connection.id}`);
    window.location.assign(accessRequestPath(connection.id, capabilities));
  }

  const reconnectable = selected
    ? Boolean(emailProviderSlug(selected.provider) || providerStartPath(selected))
    : false;
  const hasSheetActions = selected ? selected.status !== "DISCONNECTED" || reconnectable : false;

  return (
    <LabPageLayout>
      <LabPage
        title="Connections"
        description="Social accounts, messaging channels and mailboxes in this workspace."
        toolbar={
          <nav className="lab-tabs" aria-label="Connection views">
            {filters.map((item) => (
              <Button
                key={item.value}
                type="button"
                variant="ghost"
                className={`lab-tab h-auto justify-start rounded-none font-normal hover:bg-transparent${filter === item.value ? " is-active" : ""}`}
                aria-current={filter === item.value ? "page" : undefined}
                onClick={() => setFilter(item.value)}
              >
                {item.label}
                <span className="lab-tab-count">
                  {item.value === "ALL"
                    ? totalCount
                    : item.value === "connected"
                      ? connectedCount
                      : item.value === "expired"
                        ? expiredCount
                        : disconnectedCount}
                </span>
              </Button>
            ))}
          </nav>
        }
      >
        {callback ? (
          <div
            role={callback.tone === "danger" ? "alert" : "status"}
            className={`mb-4 flex items-start justify-between gap-3 rounded-lg border px-3 py-2 text-xs ${
              callback.tone === "success"
                ? "border-status-success/30 bg-status-success-soft text-status-success"
                : callback.tone === "warning"
                  ? "border-status-attention/30 bg-status-attention-soft text-status-attention"
                  : "border-destructive/30 bg-destructive/10 text-destructive"
            }`}
          >
            <span>{callback.message}</span>
            <Button variant="ghost" size="sm" className="shrink-0" onClick={dismissCallback}>
              Dismiss
            </Button>
          </div>
        ) : null}

        {error ? (
          <div
            role="alert"
            className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
          >
            <span>{error}</span>
            <Button variant="outline" size="sm" onClick={() => void refresh()}>
              Retry
            </Button>
          </div>
        ) : null}

        {actionError ? (
          <div
            role="alert"
            className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
          >
            <span>{actionError}</span>
            <Button variant="ghost" size="sm" onClick={() => setActionError(null)}>
              Dismiss
            </Button>
          </div>
        ) : null}

        {loading && !connections.length ? (
          <div className="lab-connection-list" aria-busy="true" aria-label="Loading connections">
            {[0, 1, 2, 3].map((item) => (
              <div className="lab-connection-row" key={item} aria-hidden="true">
                <Skeleton className="size-12 shrink-0 rounded-xl" />
                <div className="flex min-w-0 flex-1 flex-col gap-2">
                  <Skeleton className="h-3.5 w-32" />
                  <Skeleton className="h-3 w-48" />
                </div>
              </div>
            ))}
          </div>
        ) : groups.length ? (
          groups.map((group) => (
            <section className="lab-section lab-connection-group" key={group.label}>
              <header className="lab-connection-group-head">
                <h2>{group.label}</h2>
                <span>{group.items.length}</span>
              </header>
              <div className="lab-connection-list">
                {group.items.map((connection) => (
                  <Button
                    key={connection.id}
                    type="button"
                    variant="ghost"
                    className="lab-connection-row h-auto justify-start whitespace-normal rounded-none bg-transparent p-0 text-left font-normal hover:bg-transparent"
                    onClick={() => openConnection(connection)}
                  >
                    <ProviderIcon provider={connection.providerKey} kind={connection.kind} />
                    <span className="lab-connection-copy">
                      <span className="lab-connection-name">{connection.displayName}</span>
                      <span className="lab-connection-detail">{connection.detail}</span>
                      <span className="lab-connection-meta">{connection.meta}</span>
                    </span>
                    <span className="lab-connection-side">
                      <span
                        className="lab-connection-status"
                        data-tone={statusTone[connection.status]}
                      >
                        {statusLabel[connection.status]}
                      </span>
                      <span className="lab-connection-checked">
                        Checked {connection.lastChecked}
                      </span>
                    </span>
                    <span className="lab-connection-action" aria-hidden="true">
                      {connection.status === "DISCONNECTED" ? (
                        <Plus className="size-4" />
                      ) : (
                        <MoreHorizontal className="size-4" />
                      )}
                    </span>
                  </Button>
                ))}
              </div>
            </section>
          ))
        ) : !loading ? (
          connections.length ? (
            <LabEmptyState
              icon={SearchX}
              title="No connections in this view"
              description="Try a different connection status."
              action={
                filter !== "ALL" ? (
                  <Button variant="outline" onClick={() => setFilter("ALL")}>
                    Show all
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <LabEmptyState icon={Cable} title="No connections yet" />
          )
        ) : null}
      </LabPage>

      <LabDetailSheet
        open={Boolean(selected)}
        onOpenChange={(open) => {
          if (!open) {
            setSelectedId(null);
            setRequestedKeys([]);
          }
        }}
        title={selected?.displayName ?? "Connection"}
        description={selected ? `${workspaceLabel} · ${selected.providerLabel}` : undefined}
        footer={
          selected && hasSheetActions ? (
            <div className="flex flex-wrap justify-between gap-2">
              {selected.status !== "DISCONNECTED" ? (
                <Button
                  variant="ghost"
                  className="text-destructive"
                  disabled={pending !== null}
                  onClick={() => void disconnect(selected)}
                >
                  Disconnect
                </Button>
              ) : (
                <span />
              )}
              {selected.status !== "CONNECTED" && reconnectable ? (
                <Button
                  disabled={pending !== null}
                  onClick={() => void connect(selected)}
                >
                  {pending === `connect:${selected.id}`
                    ? "Redirecting…"
                    : selected.status === "NEEDS_ATTENTION"
                      ? "Reconnect"
                      : "Connect"}
                </Button>
              ) : null}
            </div>
          ) : undefined
        }
      >
        {selected ? (
          <div className="space-y-5">
            {actionError ? (
              <div
                role="alert"
                className="flex items-start justify-between gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
              >
                <span>{actionError}</span>
                <Button
                  variant="ghost"
                  size="sm"
                  className="shrink-0"
                  onClick={() => setActionError(null)}
                >
                  Dismiss
                </Button>
              </div>
            ) : null}
            <div className="flex items-center gap-3">
              <ProviderIcon provider={selected.providerKey} kind={selected.kind} />
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <LabPill tone={statusTone[selected.status]}>
                    {statusLabel[selected.status]}
                  </LabPill>
                  <span className="text-xs text-muted-foreground">
                    Checked {selected.lastChecked}
                  </span>
                </div>
                <p className="text-xs text-muted-foreground">{selected.providerLabel}</p>
              </div>
            </div>

            <div>
              <p className="text-[10px] font-medium uppercase tracking-[0.04em] text-muted-foreground">
                Details
              </p>
              <p className="mt-1 text-sm">{selected.detail}</p>
              {selected.externalAccountId ? (
                <p className="mt-1 break-all text-xs text-muted-foreground">
                  Account ID {selected.externalAccountId}
                </p>
              ) : null}
              <p className="mt-1 text-xs leading-5 text-muted-foreground">
                Credentials {readableStatus(selected.credentialStatus)} · Health{" "}
                {readableStatus(selected.healthStatus)}
                {selected.webhookStatus && selected.webhookStatus !== "UNKNOWN"
                  ? ` · Webhook ${readableStatus(selected.webhookStatus)}`
                  : ""}
              </p>
              {selected.consumers.length ? (
                <p className="mt-1 text-xs leading-5 text-muted-foreground">
                  Used in {selected.consumers.join(", ")}
                </p>
              ) : null}
              {selected.lastError ? (
                <p role="alert" className="mt-2 text-xs leading-5 text-destructive">
                  {selected.lastError}
                </p>
              ) : null}
            </div>

            {selected.permissions.length ? (
              <div>
                <p className="text-[10px] font-medium uppercase tracking-[0.04em] text-muted-foreground">
                  Access
                </p>
                <div className="mt-2 space-y-1.5">
                  {selected.permissions.map((permission) => {
                    const requestable = isRequestablePermission(selected, permission);
                    const granted = (permission.state ?? "").toUpperCase() === "GRANTED";
                    return (
                      <label
                        key={permission.key}
                        className={`flex items-start gap-2 rounded-md px-1 py-1 ${
                          requestable ? "cursor-pointer hover:bg-secondary/50" : ""
                        }`}
                      >
                        {requestable ? (
                          <Checkbox
                            aria-label={`Request ${permission.label ?? permission.key}`}
                            className="mt-0.5 size-4"
                            checked={requestedKeys.includes(permission.key)}
                            onCheckedChange={(checked) =>
                              setRequestedKeys((current) =>
                                checked
                                  ? [...current, permission.key]
                                  : current.filter((key) => key !== permission.key),
                              )
                            }
                          />
                        ) : granted ? (
                          <Check
                            className="mt-0.5 size-3.5 text-[var(--kt-green)]"
                            aria-label="Granted"
                          />
                        ) : (
                          <LockKeyhole
                            className="mt-0.5 size-3.5 text-muted-foreground"
                            aria-label={permissionStateLabel(permission.state)}
                          />
                        )}
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-center gap-1.5">
                            <span className="text-xs font-medium">
                              {permission.label ?? permission.key}
                            </span>
                            <LabPill tone={permissionTone(permission.state)}>
                              {permissionStateLabel(permission.state)}
                            </LabPill>
                          </span>
                          {permission.description ? (
                            <span className="mt-0.5 block text-[11px] leading-4 text-muted-foreground">
                              {permission.description}
                            </span>
                          ) : null}
                        </span>
                      </label>
                    );
                  })}
                </div>
                {requestablePermissions.length ? (
                  <Button
                    size="sm"
                    className="mt-3"
                    disabled={pending !== null || requestedKeys.length === 0}
                    onClick={() => requestAccess(selected)}
                  >
                    <LockKeyhole className="size-3.5" />
                    Grant access
                  </Button>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}
      </LabDetailSheet>
    </LabPageLayout>
  );
}
