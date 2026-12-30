import { useEffect, useState } from "react";
import { SocialBrandIcon } from "@kasitek-labs/ui/brand";
import { Button } from "@kasitek-labs/ui/button";
import { Card } from "@kasitek-labs/ui/card";
import { CopyField } from "@kasitek-labs/ui/copy-field";
import { EmptyState, Loading, Notice, StatusPill } from "@kasitek-labs/ui/feedback";
import { Icon } from "@kasitek-labs/ui/icons";
import {
  PageHeader,
  PageHeaderActions,
  PageHeaderContent,
  PageHeaderTitle,
} from "@kasitek-labs/ui/page-header";
import { useAgentsUi } from "../context";
import { useTransportEpoch } from "../providerConnections";
import { OAuthAppsPanel } from "./OAuthAppsPanel";
import { ChannelCreateDialog, ChannelKindLauncher } from "./channels/ChannelCreateDialog";
import { channelErrorMessage, channelsApi } from "./channels/channelsApi";
import { formatLastEvent, readinessLabel, readinessTone } from "./channels/channelUtils";
import type {
  AgentChannel,
  ChannelCatalogue,
  ChannelCreateResult,
  ChannelKind,
} from "./channels/types";

function ChannelBadgeIcon({ kind }: { kind: ChannelKind }) {
  return (
    <span className="channel-kind-logo" data-kind={kind} aria-hidden="true">
      {kind === "website" ? (
        <Icon name="Globe" size={18} />
      ) : (
        <SocialBrandIcon brand={kind === "facebook" ? "messenger" : kind} size={18} />
      )}
    </span>
  );
}

export function ConnectionsScreen() {
  const { navigate, runtimeMode, isAdmin, permissions, role, agents, pushToast } = useAgentsUi();
  const epoch = useTransportEpoch();
  const canEditChannels =
    runtimeMode === "live" && (role === "owner" || isAdmin || permissions.author);
  const canManageOAuthApps = runtimeMode === "live" && (isAdmin || permissions.manageProviders);

  const [reloadKey, setReloadKey] = useState(0);
  const [loading, setLoading] = useState(runtimeMode === "live");
  const [loadError, setLoadError] = useState<string | null>(null);
  const [catalogue, setCatalogue] = useState<ChannelCatalogue | null>(null);
  const [channels, setChannels] = useState<AgentChannel[]>([]);
  const [createOpen, setCreateOpen] = useState(false);
  const [createKind, setCreateKind] = useState<ChannelKind>("whatsapp");
  const [showKindPicker, setShowKindPicker] = useState(true);
  const [oneTimeVerifyToken, setOneTimeVerifyToken] = useState<{
    channelName: string;
    token: string;
  } | null>(null);

  useEffect(() => {
    setOneTimeVerifyToken(null);
    setCatalogue(null);
    setChannels([]);
    setCreateOpen(false);
    if (runtimeMode !== "live") {
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    setLoadError(null);
    void Promise.all([
      channelsApi.catalogue(controller.signal),
      channelsApi.listAll(controller.signal),
    ])
      .then(([nextCatalogue, nextChannels]) => {
        if (controller.signal.aborted) return;
        setCatalogue(nextCatalogue);
        setChannels(nextChannels);
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        setLoadError(channelErrorMessage(error));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [epoch, reloadKey, runtimeMode]);

  const entries = catalogue?.kinds.filter((entry) => entry.implemented) ?? [];
  const createEntry = entries.find((entry) => entry.kind === createKind) ?? entries[0] ?? null;
  const selectableAgents = agents.map((agent) => ({ id: agent.id, name: agent.name }));

  const openCreate = (kind?: ChannelKind) => {
    setCreateKind(kind ?? entries[0]?.kind ?? "website");
    setShowKindPicker(!kind && entries.length > 1);
    setCreateOpen(true);
  };

  const handleCreated = (result: ChannelCreateResult) => {
    const agentName = agents.find((a) => a.id === result.channel.agentId)?.name;
    const enriched: AgentChannel = agentName
      ? { ...result.channel, agentName }
      : result.channel;
    setChannels((current) => [...current, enriched]);
    setCreateOpen(false);
    if (result.webhookVerifyToken) {
      setOneTimeVerifyToken({
        channelName: result.channel.name,
        token: result.webhookVerifyToken,
      });
    }
  };

  return (
    <>
      <PageHeader>
        <PageHeaderContent>
          <PageHeaderTitle>Connections</PageHeaderTitle>
        </PageHeaderContent>
      </PageHeader>

      <div className="stack" style={{ gap: 24 }}>
        <section className="stack" style={{ gap: 10 }}>
          <div className="row-between wrap" style={{ gap: 10 }}>
            <h2 className="card-title" style={{ margin: 0 }}>
              Channels
            </h2>
            {runtimeMode === "live" && catalogue && entries.length > 0 ? (
              <Button
                type="button"
                size="sm"
                disabled={!canEditChannels || selectableAgents.length === 0}
                onClick={() => openCreate()}
                title={
                  selectableAgents.length === 0
                    ? "Create an agent first"
                    : !canEditChannels
                      ? "Author access is required"
                      : undefined
                }
              >
                <Icon name="Plus" size={14} /> Add channel
              </Button>
            ) : null}
          </div>

          {runtimeMode !== "live" ? (
            <Card className="card card-pad">
              <Notice tone="info">Channels require a live Agent Server connection.</Notice>
            </Card>
          ) : (
            <div className="stack" style={{ gap: 12 }}>
              {oneTimeVerifyToken ? (
                <Card className="card card-pad">
                  <div className="row-between wrap" style={{ marginBottom: 8 }}>
                    <div>
                      <h3 className="card-title">{oneTimeVerifyToken.channelName} verify token</h3>
                      <p className="card-subtitle">Shown once. Copy before leaving.</p>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setOneTimeVerifyToken(null)}
                    >
                      Dismiss
                    </Button>
                  </div>
                  <CopyField
                    value={oneTimeVerifyToken.token}
                    label="verify token"
                    copyLabel="Copy token"
                  />
                </Card>
              ) : null}

              {loadError ? (
                <Notice tone="error">
                  <div className="row-between wrap" style={{ gap: 8 }}>
                    <span>{loadError}</span>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setReloadKey((key) => key + 1)}
                    >
                      Retry
                    </Button>
                  </div>
                </Notice>
              ) : null}

              {loading && !catalogue ? (
                <Card className="card card-pad">
                  <Loading label="Loading channels…" />
                </Card>
              ) : channels.length === 0 ? (
                <Card className="card card-pad">
                  {selectableAgents.length === 0 ? (
                    <EmptyState
                      title="No agents yet"
                      description="Create an agent before connecting a channel."
                      actions={
                        <Button type="button" size="sm" onClick={() => navigate("/agents?new=1")}>
                          New agent
                        </Button>
                      }
                    />
                  ) : (
                    <div className="stack" style={{ gap: 12 }}>
                      {!canEditChannels ? (
                        <Notice tone="info">Author access is required to create channels.</Notice>
                      ) : null}
                      <ChannelKindLauncher
                        entries={entries}
                        canEdit={canEditChannels}
                        onSelect={(kind) => openCreate(kind)}
                      />
                    </div>
                  )}
                </Card>
              ) : (
                <div className="connections-channel-list">
                  {channels.map((channel) => (
                    <div key={channel.id} className="connections-channel-row">
                      <div className="row" style={{ gap: 12, alignItems: "center", minWidth: 0 }}>
                        <ChannelBadgeIcon kind={channel.kind} />
                        <div style={{ minWidth: 0 }}>
                          <div className="row wrap" style={{ gap: 8, alignItems: "center" }}>
                            <span className="oauth-app-name truncate">{channel.name}</span>
                            <StatusPill
                              status={channel.status}
                              tone={readinessTone(channel.readiness.reason)}
                              label={
                                channel.readiness.ready
                                  ? "Ready"
                                  : readinessLabel(channel.readiness.reason)
                              }
                            />
                            {channel.oauthAppSource ? (
                              <span className="connections-meta-badge">
                                {channel.oauthAppSource === "deployment"
                                  ? "Meta app"
                                  : "Custom Meta app"}
                              </span>
                            ) : null}
                          </div>
                          <div className="cell-sub truncate">
                            {channel.agentName ?? channel.agentId} · Last event{" "}
                            {formatLastEvent(channel.lastEventAt)}
                          </div>
                        </div>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          navigate(`/agents/${encodeURIComponent(channel.agentId)}/channels`)
                        }
                      >
                        Open
                      </Button>
                    </div>
                  ))}
                </div>
              )}

              {createOpen && catalogue && createEntry && selectableAgents.length > 0 ? (
                <ChannelCreateDialog
                  key={createEntry.kind}
                  agentId={selectableAgents[0]!.id}
                  agents={selectableAgents}
                  entry={createEntry}
                  entries={entries}
                  catalogue={catalogue}
                  canEdit={canEditChannels}
                  showKindPicker={showKindPicker}
                  onKindChange={setCreateKind}
                  onCreated={handleCreated}
                  onClose={() => setCreateOpen(false)}
                  notify={pushToast}
                />
              ) : null}
            </div>
          )}
        </section>

        <section className="stack" style={{ gap: 10 }}>
          <h2 className="card-title" style={{ margin: 0 }}>
            OAuth apps
          </h2>
          {canManageOAuthApps ? (
            <OAuthAppsPanel />
          ) : (
            <Card className="card card-pad">
              <Notice tone="info">
                {runtimeMode !== "live"
                  ? "OAuth apps require a live Agent Server connection."
                  : "Provider management access is required to view or edit OAuth apps."}
              </Notice>
            </Card>
          )}
        </section>
      </div>
    </>
  );
}
