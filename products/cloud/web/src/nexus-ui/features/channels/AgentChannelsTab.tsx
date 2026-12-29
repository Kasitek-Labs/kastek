import { useEffect, useId, useState, type FormEvent } from "react";
import { Button } from "@kasitek-labs/ui/button";
import { Card } from "@kasitek-labs/ui/card";
import { CodeBlock } from "@kasitek-labs/ui/code";
import { CopyField } from "@kasitek-labs/ui/copy-field";
import { EmptyState, Loading, Notice, StatusPill } from "@kasitek-labs/ui/feedback";
import { Field } from "@kasitek-labs/ui/fields";
import { Icon } from "@kasitek-labs/ui/icons";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@kasitek-labs/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@kasitek-labs/ui/tabs";
import { Textarea } from "@kasitek-labs/ui/textarea";
import { useAgentsUi } from "../../context";
import { useTransportEpoch } from "../../providerConnections";
import {
  channelErrorMessage,
  channelFieldErrorMap,
  channelsApi,
} from "./channelsApi";
import { readinessLabel, readinessTone } from "./channelUtils";
import { ChannelSettingsEditor } from "./ChannelSettingsEditor";
import { WebsiteAppearanceEditor } from "./WebsiteAppearanceEditor";
import { WebsiteDomainsEditor } from "./WebsiteDomainsEditor";
import type {
  AgentChannel,
  ChannelCatalogue,
  ChannelCatalogueEntry,
} from "./types";
import type { AgentFixture } from "../../types";

type ChannelSubTab = "appearance" | "install" | "domains" | "settings";

const channelTabs: Array<{ id: ChannelSubTab; label: string; icon: "Palette" | "CodeXml" | "Globe" | "Settings" }> = [
  { id: "appearance", label: "Appearance", icon: "Palette" },
  { id: "install", label: "Install", icon: "CodeXml" },
  { id: "domains", label: "Domains", icon: "Globe" },
  { id: "settings", label: "Settings", icon: "Settings" },
];

function originsFromText(value: string): string[] {
  return value
    .split(/[\n,]+/)
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function ChannelCreateForm({
  agentId,
  entry,
  catalogue,
  canEdit,
  onCreated,
  notify,
}: {
  agentId: string;
  entry: ChannelCatalogueEntry;
  catalogue: ChannelCatalogue;
  canEdit: boolean;
  onCreated: (channel: AgentChannel) => void;
  notify: (message: string, tone?: "success" | "info" | "danger") => void;
}) {
  const idPrefix = useId();
  const [originsText, setOriginsText] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const originErrors = Object.entries(errors)
    .filter(([path]) => path === "allowedOrigins" || path.startsWith("allowedOrigins["))
    .map(([, message]) => message);

  const createChannel = async (event: FormEvent) => {
    event.preventDefault();
    if (!canEdit || busy) return;
    setBusy(true);
    setErrors({});
    setFormError(null);
    try {
      const created = await channelsApi.create(agentId, {
        kind: entry.kind,
        allowedOrigins: originsFromText(originsText),
      });
      onCreated(created);
      notify("Channel created.");
    } catch (error) {
      setErrors(channelFieldErrorMap(error));
      setFormError(channelErrorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="card card-pad">
      <h3 className="card-title">{entry.label}</h3>
      <p className="card-subtitle" style={{ marginBottom: 14 }}>
        {entry.description}
      </p>

      {formError ? (
        <Notice tone="error" style={{ marginBottom: 12 }}>
          {formError}
        </Notice>
      ) : null}

      {!canEdit ? (
        <Notice tone="info">Author access is required to create channels.</Notice>
      ) : (
        <form onSubmit={(event) => void createChannel(event)} noValidate>
          <Field
            label="Allowed origins"
            htmlFor={`${idPrefix}-create-origins`}
            hint={`One per line. Up to ${catalogue.allowedOrigins.max}.`}
            error={originErrors.length > 0 ? originErrors.join(" ") : undefined}
          >
            <Textarea
              id={`${idPrefix}-create-origins`}
              value={originsText}
              onChange={(event) => {
                setOriginsText(event.target.value);
                setErrors({});
                setFormError(null);
              }}
              placeholder="https://example.com"
              rows={3}
              disabled={busy}
            />
          </Field>
          <Button type="submit" loading={busy} loadingLabel="Creating…">
            Create channel
          </Button>
        </form>
      )}
    </Card>
  );
}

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

  useEffect(() => {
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

  const websiteEntry = catalogue.kinds.find(
    (entry) => entry.kind === "website" && entry.implemented,
  );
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

  if (channels.length === 0) {
    if (!websiteEntry) {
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
        <ChannelCreateForm
          agentId={agent.id}
          entry={websiteEntry}
          catalogue={catalogue}
          canEdit={canEdit}
          notify={pushToast}
          onCreated={(created) => {
            setChannels((current) => [...current, created]);
            setSelectedId(created.id);
            setSubTab("appearance");
          }}
        />
      </div>
    );
  }

  if (!selectedChannel) return null;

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
        <div className="row-between wrap">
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
          {channels.length > 1 ? (
            <Select value={selectedChannel.id} onValueChange={setSelectedId}>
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
        </div>
        {!selectedChannel.readiness.ready && selectedChannel.readiness.reason ? (
          <Notice tone="warning" style={{ marginTop: 10 }}>
            {readinessLabel(selectedChannel.readiness.reason)}
          </Notice>
        ) : null}
      </Card>

      <Tabs value={subTab} onValueChange={(value) => setSubTab(value as ChannelSubTab)}>
        <TabsList className="tabs" aria-label="Channel sections">
          {channelTabs.map((item) => (
            <TabsTrigger key={item.id} value={item.id} className={`tab ${subTab === item.id ? "active" : ""}`}>
              <Icon name={item.icon} size={14} style={{ verticalAlign: -2, marginRight: 6 }} />
              {item.label}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      {subTab === "appearance" ? (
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
      {subTab === "install" ? <ChannelInstallPanel channel={selectedChannel} /> : null}
      {subTab === "domains" ? (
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
      {subTab === "settings" ? (
        <ChannelSettingsEditor
          key={selectedChannel.id}
          channel={selectedChannel}
          catalogue={catalogue}
          canEdit={canEdit}
          onUpdated={updateChannel}
          onDeleted={(channelId) => {
            setChannels((current) => current.filter((channel) => channel.id !== channelId));
            setSubTab("appearance");
          }}
          onReload={reloadChannel}
          notify={pushToast}
        />
      ) : null}
    </div>
  );
}
