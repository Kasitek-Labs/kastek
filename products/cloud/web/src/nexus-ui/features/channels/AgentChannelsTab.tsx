import { useEffect, useState } from "react";
import { Button } from "@kasitek-labs/ui/button";
import { Card } from "@kasitek-labs/ui/card";
import { CodeBlock } from "@kasitek-labs/ui/code";
import { CopyField } from "@kasitek-labs/ui/copy-field";
import { EmptyState, Loading, Notice, StatusPill } from "@kasitek-labs/ui/feedback";
import { Icon } from "@kasitek-labs/ui/icons";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@kasitek-labs/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@kasitek-labs/ui/tabs";
import { useAgentsUi } from "../../context";
import { useTransportEpoch } from "../../providerConnections";
import { channelErrorMessage, channelsApi } from "./channelsApi";
import { readinessLabel, readinessTone } from "./channelUtils";
import { ChannelCreateDialog, ChannelKindLauncher } from "./ChannelCreateDialog";
import { ChannelSettingsEditor } from "./ChannelSettingsEditor";
import { MessagingChannelEditor } from "./MessagingChannelEditor";
import { WebsiteAppearanceEditor } from "./WebsiteAppearanceEditor";
import { WebsiteDomainsEditor } from "./WebsiteDomainsEditor";
import type {
  AgentChannel,
  ChannelCatalogue,
  ChannelCreateResult,
  ChannelKind,
} from "./types";
import type { AgentFixture } from "../../types";

type ChannelSubTab = "appearance" | "install" | "domains" | "settings";

const channelTabs: Array<{ id: ChannelSubTab; label: string; icon: "Palette" | "CodeXml" | "Globe" | "Settings" }> = [
  { id: "appearance", label: "Appearance", icon: "Palette" },
  { id: "install", label: "Install", icon: "CodeXml" },
  { id: "domains", label: "Domains", icon: "Globe" },
  { id: "settings", label: "Settings", icon: "Settings" },
];

const messagingTabs: Array<{ id: ChannelSubTab; label: string; icon: "Settings" }> = [
  { id: "settings", label: "Settings", icon: "Settings" },
];

function ChannelInstallPanel({ channel }: { channel: AgentChannel }) {
  const hasSnippet = Boolean(channel.embedSnippet) && Boolean(channel.scriptUrl);
  const embedSnippet = channel.embedSnippet ?? "";
  const scriptUrl = channel.scriptUrl ?? "";
  const htmlExample = embedSnippet
    ? [
        "<!doctype html>",
        "<html>",
        "  <body>",
        `    ${embedSnippet}`,
        "  </body>",
        "</html>",
      ].join("\n")
    : "";

  if (!hasSnippet) {
    return (
      <Card className="card card-pad">
        <h3 className="card-title" style={{ marginBottom: 12 }}>
          Install
        </h3>
        <Notice tone="warning">
          <div>Install snippet unavailable.</div>
          {channel.readiness.reason ? <div>{readinessLabel(channel.readiness.reason)}</div> : null}
        </Notice>
      </Card>
    );
  }

  return (
    <Card className="card card-pad">
      <div className="row-between wrap" style={{ marginBottom: 12 }}>
        <div>
          <h3 className="card-title">Install</h3>
          <p className="card-subtitle">Add before the closing body tag on an allowed origin.</p>
        </div>
      </div>

      <div className="stack" style={{ gap: 12 }}>
        <CopyField value={embedSnippet} label="embed code" copyLabel="Copy snippet" />
        <CopyField value={scriptUrl} label="script URL" copyLabel="Copy URL" />
        <CodeBlock code={htmlExample} language="html" title="HTML example" copyable />
      </div>
    </Card>
  );
}

function VerifyTokenPanel({
  token,
  onDismiss,
}: {
  token: string;
  onDismiss: () => void;
}) {
  return (
    <Card className="card card-pad">
      <div className="row-between wrap" style={{ marginBottom: 10 }}>
        <div>
          <h3 className="card-title">Verify token</h3>
          <p className="card-subtitle">Shown once. Copy before leaving.</p>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={onDismiss}>
          Dismiss
        </Button>
      </div>
      <CopyField value={token} label="verify token" copyLabel="Copy token" />
    </Card>
  );
}

export function AgentChannelsTab({
  agent,
  canEdit,
  runtimeMode,
}: {
  agent: AgentFixture;
  canEdit: boolean;
  runtimeMode: "fixture" | "live";
}) {
  const { pushToast } = useAgentsUi();
  const epoch = useTransportEpoch();
  const [reloadKey, setReloadKey] = useState(0);
  const [loading, setLoading] = useState(runtimeMode === "live");
  const [loadError, setLoadError] = useState<string | null>(null);
  const [catalogue, setCatalogue] = useState<ChannelCatalogue | null>(null);
  const [channels, setChannels] = useState<AgentChannel[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [subTab, setSubTab] = useState<ChannelSubTab>("appearance");
  const [createOpen, setCreateOpen] = useState(false);
  const [createKind, setCreateKind] = useState<ChannelKind>("website");
  const [oneTimeVerifyToken, setOneTimeVerifyToken] = useState<{
    channelId: string;
    token: string;
  } | null>(null);

  useEffect(() => {
    // Drop connection-specific data and one-time secrets before loading another scope.
    setOneTimeVerifyToken(null);
    setCatalogue(null);
    setChannels([]);
    setSelectedId("");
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
      channelsApi.list(agent.id, controller.signal),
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
  }, [agent.id, epoch, reloadKey, runtimeMode]);

  useEffect(() => {
    if (channels.length === 0) {
      if (selectedId) setSelectedId("");
      return;
    }
    if (!channels.some((channel) => channel.id === selectedId)) {
      setSelectedId(channels[0]!.id);
    }
  }, [channels, selectedId]);

  useEffect(() => {
    if (!oneTimeVerifyToken) return;
    if (!channels.some((channel) => channel.id === oneTimeVerifyToken.channelId)) {
      setOneTimeVerifyToken(null);
    }
  }, [channels, oneTimeVerifyToken]);

  if (runtimeMode !== "live") {
    return (
      <Card className="card card-pad">
        <Notice tone="info">Channels require a live Agent Server connection.</Notice>
      </Card>
    );
  }

  if (loading && !catalogue) {
    return (
      <Card className="card card-pad">
        <Loading label="Loading channels…" />
      </Card>
    );
  }

  if (loadError && !catalogue) {
    return (
      <Card className="card card-pad">
        <Notice tone="error">
          <div>{loadError}</div>
          <div style={{ marginTop: 8 }}>
            <Button type="button" size="sm" variant="outline" onClick={() => setReloadKey((key) => key + 1)}>
              Retry
            </Button>
          </div>
        </Notice>
      </Card>
    );
  }

  if (!catalogue) {
    return (
      <Card className="card card-pad">
        <Notice tone="error">
          <div>{loadError ?? "Channels are unavailable."}</div>
          <div style={{ marginTop: 8 }}>
            <Button type="button" size="sm" variant="outline" onClick={() => setReloadKey((key) => key + 1)}>
              Retry
            </Button>
          </div>
        </Notice>
      </Card>
    );
  }

  const entries = catalogue.kinds.filter((entry) => entry.implemented);
  const selectedChannel =
    channels.find((channel) => channel.id === selectedId) ?? channels[0] ?? null;

  const updateChannel = (updated: AgentChannel) => {
    setChannels((current) =>
      current.map((channel) => (channel.id === updated.id ? updated : channel)),
    );
  };

  const reloadChannel = async () => {
    if (!selectedChannel) return;
    const updated = await channelsApi.get(selectedChannel.id);
    updateChannel(updated);
  };

  const selectChannel = (channelId: string) => {
    setSelectedId(channelId);
    setOneTimeVerifyToken((current) =>
      current && current.channelId === channelId ? current : null,
    );
  };

  const handleCreated = (result: ChannelCreateResult) => {
    const { channel, webhookVerifyToken } = result;
    setChannels((current) => [...current, channel]);
    setCreateOpen(false);
    setSelectedId(channel.id);
    setSubTab(channel.kind === "website" ? "appearance" : "settings");
    setOneTimeVerifyToken(
      webhookVerifyToken ? { channelId: channel.id, token: webhookVerifyToken } : null,
    );
  };

  const startCreate = () => {
    setCreateKind(entries[0]?.kind ?? "website");
    setCreateOpen(true);
  };

  if (channels.length === 0) {
    const createEntry =
      entries.find((entry) => entry.kind === createKind) ?? entries[0] ?? null;
    if (!createEntry) {
      return (
        <Card className="card card-pad">
          <EmptyState title="No channels available" description="No implemented channel kinds were returned." />
        </Card>
      );
    }
    return (
      <div className="stack">
        {loadError ? (
          <Notice tone="warning">
            <div>{loadError}</div>
            <div style={{ marginTop: 8 }}>
              <Button type="button" size="sm" variant="outline" onClick={() => setReloadKey((key) => key + 1)}>
                Retry
              </Button>
            </div>
          </Notice>
        ) : null}
        <Card className="card card-pad">
          {!canEdit ? (
            <Notice tone="info" style={{ marginBottom: 10 }}>
              Author access is required to create channels.
            </Notice>
          ) : null}
          <ChannelKindLauncher
            entries={entries}
            canEdit={canEdit}
            onSelect={(kind) => {
              setCreateKind(kind);
              setCreateOpen(true);
            }}
          />
        </Card>
        {createOpen ? (
          <ChannelCreateDialog
            key={createEntry.kind}
            agentId={agent.id}
            entry={createEntry}
            entries={entries}
            catalogue={catalogue}
            canEdit={canEdit}
            showKindPicker={false}
            onKindChange={setCreateKind}
            onCreated={handleCreated}
            onClose={() => setCreateOpen(false)}
            notify={pushToast}
          />
        ) : null}
      </div>
    );
  }

  if (!selectedChannel) return null;

  const selectedEntry =
    catalogue.kinds.find((entry) => entry.kind === selectedChannel.kind) ?? null;
  const isWebsite = selectedChannel.kind === "website";
  const availableTabs = isWebsite ? channelTabs : messagingTabs;
  const currentSubTab = availableTabs.some((tab) => tab.id === subTab)
    ? subTab
    : availableTabs[0]!.id;
  const createEntry =
    entries.find((entry) => entry.kind === createKind) ?? entries[0] ?? null;

  return (
    <div className="stack">
      {loadError ? (
        <Notice tone="warning">
          <div>{loadError}</div>
          <div style={{ marginTop: 8 }}>
            <Button type="button" size="sm" variant="outline" onClick={() => setReloadKey((key) => key + 1)}>
              Retry
            </Button>
          </div>
        </Notice>
      ) : null}

      <Card className="card card-pad">
        <div className="row-between wrap" style={{ gap: 10 }}>
          <div>
            <div className="row wrap" style={{ gap: 8 }}>
              <h3 className="card-title">{selectedChannel.name}</h3>
              <StatusPill
                status={selectedChannel.status}
                tone={readinessTone(selectedChannel.readiness.reason)}
                label={
                  selectedChannel.readiness.ready
                    ? "Ready"
                    : readinessLabel(selectedChannel.readiness.reason)
                }
              />
              <span className="muted" style={{ fontSize: 11.5 }}>
                Revision {selectedChannel.revision}
              </span>
            </div>
          </div>
          <div className="row wrap" style={{ gap: 8 }}>
            {channels.length > 1 ? (
              <Select value={selectedChannel.id} onValueChange={selectChannel}>
                <SelectTrigger className="select-input" aria-label="Channel" style={{ minWidth: 190 }}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {channels.map((channel) => (
                    <SelectItem key={channel.id} value={channel.id}>
                      {channel.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : null}
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={startCreate}
              disabled={!canEdit}
              title={!canEdit ? "Owner or admin access is required" : undefined}
            >
              Add channel
            </Button>
          </div>
        </div>
        {!selectedChannel.readiness.ready && selectedChannel.readiness.reason ? (
          <Notice tone="warning" style={{ marginTop: 10 }}>
            {readinessLabel(selectedChannel.readiness.reason)}
          </Notice>
        ) : null}
      </Card>

      {oneTimeVerifyToken && oneTimeVerifyToken.channelId === selectedChannel.id ? (
        <VerifyTokenPanel
          token={oneTimeVerifyToken.token}
          onDismiss={() => setOneTimeVerifyToken(null)}
        />
      ) : null}

      {createOpen && createEntry ? (
        <ChannelCreateDialog
          key={createEntry.kind}
          agentId={agent.id}
          entry={createEntry}
          entries={entries}
          catalogue={catalogue}
          canEdit={canEdit}
          showKindPicker={entries.length > 1}
          onKindChange={setCreateKind}
          onCreated={handleCreated}
          onClose={() => setCreateOpen(false)}
          notify={pushToast}
        />
      ) : null}

      {availableTabs.length > 1 ? (
        <Tabs value={currentSubTab} onValueChange={(value) => setSubTab(value as ChannelSubTab)}>
          <TabsList className="tabs" aria-label="Channel sections">
            {availableTabs.map((item) => (
              <TabsTrigger
                key={item.id}
                value={item.id}
                className={`tab ${currentSubTab === item.id ? "active" : ""}`}
              >
                <Icon name={item.icon} size={14} style={{ verticalAlign: -2, marginRight: 6 }} />
                {item.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      ) : null}

      {currentSubTab === "appearance" ? (
        <WebsiteAppearanceEditor
          key={selectedChannel.id}
          channel={selectedChannel}
          catalogue={catalogue}
          canEdit={canEdit}
          onUpdated={updateChannel}
          onReload={reloadChannel}
          notify={pushToast}
        />
      ) : null}
      {currentSubTab === "install" ? <ChannelInstallPanel channel={selectedChannel} /> : null}
      {currentSubTab === "domains" ? (
        <WebsiteDomainsEditor
          key={selectedChannel.id}
          channel={selectedChannel}
          catalogue={catalogue}
          canEdit={canEdit}
          onUpdated={updateChannel}
          onReload={reloadChannel}
          notify={pushToast}
        />
      ) : null}
      {currentSubTab === "settings" ? (
        <>
          {!isWebsite && selectedEntry ? (
            <MessagingChannelEditor
              key={selectedChannel.id}
              channel={selectedChannel}
              entry={selectedEntry}
              canEdit={canEdit}
              onUpdated={updateChannel}
              onReload={reloadChannel}
              onVerifyToken={(token) =>
                setOneTimeVerifyToken({ channelId: selectedChannel.id, token })
              }
              notify={pushToast}
            />
          ) : null}
          <ChannelSettingsEditor
            key={selectedChannel.id}
            channel={selectedChannel}
            catalogue={catalogue}
            canEdit={canEdit}
            onUpdated={updateChannel}
            onDeleted={(channelId) => {
              setChannels((current) => current.filter((channel) => channel.id !== channelId));
              setOneTimeVerifyToken((current) =>
                current?.channelId === channelId ? null : current,
              );
              setSubTab("appearance");
            }}
            onReload={reloadChannel}
            notify={pushToast}
          />
        </>
      ) : null}
    </div>
  );
}
