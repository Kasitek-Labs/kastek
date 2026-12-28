import { useMemo, useState } from "react";
import { Button } from "@kasitek-labs/ui/button";
import { Card, CardContent } from "@kasitek-labs/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@kasitek-labs/ui/dialog";
import { EmptyState, Loading, Notice, StatusPill } from "@kasitek-labs/ui/feedback";
import { Icon } from "@kasitek-labs/ui/icons";
import { Input } from "@kasitek-labs/ui/input";
import { endpointHost } from "../../providerConnections";
import { ToolIcon } from "../../ToolIcon";
import { mcpStatusLabel, mcpStatusTone } from "../../toolBindings";
import {
  connectionAccountLabel,
  connectionMatchesSearch,
  openBlankOAuthPopup,
} from "./helpers";
import type {
  DiscoveryActionResult,
  DiscoveryConnection,
} from "./types";

interface ConnectedPanelProps {
  connections: DiscoveryConnection[];
  loading: boolean;
  error: string | null;
  onReload: () => Promise<unknown> | void;
  canManage: boolean;
  pendingOAuthId: string | null;
  onReview: (connection: DiscoveryConnection) => Promise<void> | void;
  onStartOAuth: (
    connection: Pick<DiscoveryConnection, "id" | "name" | "catalogueId">,
    options?: { popup?: Window | null },
  ) => Promise<DiscoveryActionResult<{ authorizationUrl?: string; status: string }>>;
  onDisconnectOAuth: (connectionId: string) => Promise<DiscoveryActionResult>;
  onRequestRemove: (connection: DiscoveryConnection) => void;
  onConnect: () => void;
  pushToast: (message: string, tone?: "success" | "info" | "danger") => void;
}

export function ConnectedPanel({
  connections,
  loading,
  error,
  onReload,
  canManage,
  pendingOAuthId,
  onReview,
  onStartOAuth,
  onDisconnectOAuth,
  onRequestRemove,
  onConnect,
  pushToast,
}: ConnectedPanelProps) {
  const [search, setSearch] = useState("");
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [disconnectTarget, setDisconnectTarget] = useState<DiscoveryConnection | null>(null);
  const [disconnectBusy, setDisconnectBusy] = useState(false);
  const [disconnectError, setDisconnectError] = useState<string | null>(null);

  const filtered = useMemo(
    () => connections.filter((connection) => connectionMatchesSearch(connection, search)),
    [connections, search],
  );

  const startOAuth = async (connection: DiscoveryConnection) => {
    if (busyKey) return;
    setBusyKey(`oauth:${connection.id}`);
    const popup = openBlankOAuthPopup();
    await onStartOAuth(connection, { popup });
    setBusyKey(null);
  };

  const reviewTools = async (connection: DiscoveryConnection) => {
    if (busyKey) return;
    setBusyKey(`review:${connection.id}`);
    await onReview(connection);
    setBusyKey(null);
  };

  const confirmDisconnect = async () => {
    if (!disconnectTarget || disconnectBusy) return;
    setDisconnectBusy(true);
    setDisconnectError(null);
    const result = await onDisconnectOAuth(disconnectTarget.id);
    setDisconnectBusy(false);
    if (!result.ok) {
      setDisconnectError(result.error.message);
      return;
    }
    const name = disconnectTarget.name;
    setDisconnectTarget(null);
    pushToast(`“${name}” disconnected.`);
  };

  return (
    <div className="stack" style={{ gap: 12 }}>
      {error ? (
        <Notice tone="warning" role="alert">
          <div className="row-between wrap" style={{ gap: 8 }}>
            <span>
              {connections.length > 0
                ? `Could not refresh connections: ${error}`
                : error}
            </span>
            <Button type="button" size="sm" variant="outline" onClick={() => void onReload()}>
              <Icon name="RefreshCw" size={12} /> Retry
            </Button>
          </div>
        </Notice>
      ) : null}

      {connections.length > 0 ? (
        <div className="tool-discovery-toolbar">
          <div className="search-field">
            <Icon name="Search" size={14} aria-hidden="true" />
            <Input
              type="search"
              placeholder="Search connections"
              aria-label="Search connections"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
          <span className="cell-sub">
            {filtered.length === connections.length
              ? `${connections.length} connection${connections.length === 1 ? "" : "s"}`
              : `${filtered.length} of ${connections.length}`}
          </span>
        </div>
      ) : null}

      {loading && connections.length === 0 ? (
        <Card>
          <CardContent>
            <Loading label="Loading connections…" />
          </CardContent>
        </Card>
      ) : connections.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Icon name="Plug" size={20} />}
            title="No tools connected"
            description="Connect MCP servers or add HTTP tools."
            actions={
              <Button type="button" variant="default" onClick={onConnect}>
                {canManage ? "Connect tool" : "Browse tools"}
              </Button>
            }
          />
        </Card>
      ) : filtered.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Icon name="Plug" size={20} />}
            title="No matching connections"
            actions={
              <Button type="button" variant="outline" onClick={() => setSearch("")}>
                Clear search
              </Button>
            }
          />
        </Card>
      ) : (
        <div className="provider-connection-grid">
          {filtered.map((connection) => {
            const isBusy = Boolean(busyKey && busyKey.endsWith(`:${connection.id}`));
            const account = connectionAccountLabel(connection);
            const host = endpointHost(connection.serverUrl);
            const subParts = [
              account ? `Account: ${account}` : null,
              host,
              `${connection.toolCount} tool${connection.toolCount === 1 ? "" : "s"}`,
              connection.authType === "oauth"
                ? "OAuth"
                : connection.authType === "bearer"
                  ? "Bearer token"
                  : "No auth",
            ].filter(Boolean);
            const isPendingOAuth = pendingOAuthId === connection.id;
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
                        <div className="cell-title" title={connection.name}>
                          {connection.name}
                        </div>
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

                  {isPendingOAuth && connection.status === "pending" ? (
                    <Notice tone="info">
                      Authorization pending. Complete sign-in in the opened tab.
                    </Notice>
                  ) : null}
                  {connection.catalogueReviewRequired ? (
                    <Notice tone="warning">
                      {connection.catalogueReviewReason ?? "Catalogue metadata needs review."}
                    </Notice>
                  ) : null}
                  {connection.lastError ? (
                    <Notice tone="warning">{connection.lastError}</Notice>
                  ) : null}

                  {canManage ? (
                    <div className="row wrap provider-connection-actions">
                      {connection.authType === "oauth" ? (
                        <>
                          <Button
                            type="button"
                            size="sm"
                            variant={connection.status === "connected" ? "outline" : "default"}
                            disabled={isBusy || Boolean(busyKey)}
                            onClick={() => void startOAuth(connection)}
                          >
                            {isBusy && busyKey?.startsWith("oauth:")
                              ? "Opening…"
                              : connection.status === "connected"
                                ? "Reconnect"
                                : connection.status === "pending"
                                  ? "Resume OAuth"
                                  : "Connect OAuth"}
                          </Button>
                          {connection.status === "connected" ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              disabled={isBusy || Boolean(busyKey)}
                              onClick={() => {
                                setDisconnectError(null);
                                setDisconnectTarget(connection);
                              }}
                            >
                              Disconnect
                            </Button>
                          ) : null}
                        </>
                      ) : null}
                      {connection.status === "connected" ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={isBusy || Boolean(busyKey)}
                          onClick={() => void reviewTools(connection)}
                        >
                          <Icon name="Wrench" size={13} />{" "}
                          {isBusy && busyKey?.startsWith("review:")
                            ? "Loading…"
                            : connection.toolCount === 0
                              ? "Discover tools"
                              : "Review tools"}
                        </Button>
                      ) : null}
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={isBusy || Boolean(busyKey)}
                        onClick={() => onRequestRemove(connection)}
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

      <Dialog
        open={disconnectTarget !== null}
        onOpenChange={(next) => {
          if (!next && !disconnectBusy) {
            setDisconnectTarget(null);
            setDisconnectError(null);
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {disconnectTarget ? `Disconnect ${disconnectTarget.name}?` : "Disconnect OAuth"}
            </DialogTitle>
            <DialogDescription>
              Stored tokens are cleared. Reconnect to restore access.
            </DialogDescription>
          </DialogHeader>
          {disconnectError ? (
            <Notice tone="error" role="alert">
              {disconnectError}
            </Notice>
          ) : null}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setDisconnectTarget(null)}
              disabled={disconnectBusy}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => void confirmDisconnect()}
              disabled={disconnectBusy}
            >
              {disconnectBusy ? "Disconnecting…" : "Disconnect"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
