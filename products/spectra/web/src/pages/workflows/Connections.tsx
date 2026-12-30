import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { Button } from "@kasitek-labs/ui/button";
import { CodeBlock } from "@kasitek-labs/ui/code";
import { Disclosure } from "@kasitek-labs/ui/disclosure";
import { Input } from "@kasitek-labs/ui/input";
import { Label } from "@kasitek-labs/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@kasitek-labs/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@kasitek-labs/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@kasitek-labs/ui/tabs";
import { Textarea } from "@kasitek-labs/ui/textarea";
import { useQuery } from "../../lib/useQuery";
import { useWorkflow } from "../../state/workflow";
import { IntegrationsPanel } from "./Integrations";
import type { PrivateRunnerRecord, ProviderConnectionRecord } from "../../lib/types";
import type { ConnectionAgentsResponse } from "../../lib/profile-install";
import { CopyField, EmptyState, ErrorBanner, formatDate, Loading, Modal, Notice, StatusPill } from "../../components/ui";
import {
  ActionFeedback,
  CapabilityBanner,
  ConfirmDialog,
  JsonPreview,
  MetaGrid,
  useAction,
  useTabQuery,
} from "../../components/workflow";

/* ---------------------------------------------------------------- providers */

const ANY_FILTER = "__spectra_any__";

const MANAGED_TABS = ["providers", "agents", "runners", "tools"];
const DIRECT_TABS = ["agents", "tools"];

interface ProviderFormState {
  id: string;
  name: string;
  preset: string;
  baseUrl: string;
  model: string;
  authMode: string;
  secretRef: string;
}

const emptyProviderForm = (): ProviderFormState => ({
  id: "",
  name: "",
  preset: "openai",
  baseUrl: "",
  model: "",
  authMode: "secret-ref",
  secretRef: "",
});

function ProvidersPanel() {
  const { client, sourceKey, epoch, canEdit } = useWorkflow();
  const overviewQuery = useQuery(["connections-overview", sourceKey, epoch], (signal) => client.connectionsOverview(signal));
  const presetsQuery = useQuery(["provider-presets", sourceKey, epoch], (signal) => client.providerPresets(signal));
  const action = useAction();

  const overview = overviewQuery.data;
  const presets = useMemo(() => presetsQuery.data ?? [], [presetsQuery.data]);
  const providers = overview?.providers ?? [];

  const [providerForm, setProviderForm] = useState<ProviderFormState>(emptyProviderForm);
  const [providerModalOpen, setProviderModalOpen] = useState(false);
  const [editingProviderId, setEditingProviderId] = useState<string | null>(null);
  const [deleteProvider, setDeleteProvider] = useState<ProviderConnectionRecord | null>(null);
  const [testResults, setTestResults] = useState<Record<string, Record<string, unknown>>>({});
  const [providerModels, setProviderModels] = useState<Record<string, { provider: string; models: Array<{ id: string; name?: string }> }>>({});

  const openCreateProvider = () => {
    const first = presets[0] ?? { id: "openai", name: "OpenAI", baseUrl: "https://api.openai.com/v1", authMode: "secret-ref", defaultModel: "gpt-4.1-mini" };
    action.clear();
    setEditingProviderId(null);
    setProviderForm({
      id: "",
      name: String(first.name ?? first.id ?? ""),
      preset: String(first.id ?? "openai"),
      baseUrl: String(first.baseUrl ?? ""),
      model: String(first.defaultModel ?? ""),
      authMode: String(first.authMode ?? "secret-ref"),
      secretRef: "",
    });
    setProviderModalOpen(true);
  };

  const openEditProvider = (provider: ProviderConnectionRecord) => {
    action.clear();
    setEditingProviderId(provider.id);
    setProviderForm({
      id: provider.id,
      name: provider.name,
      preset: provider.preset,
      baseUrl: provider.baseUrl,
      model: provider.model ?? "",
      authMode: provider.authMode ?? "secret-ref",
      secretRef: provider.secretRef ?? "",
    });
    setProviderModalOpen(true);
  };

  const applyPreset = (presetId: string) => {
    const preset = presets.find((item) => String(item.id) === presetId);
    setProviderForm((current) => ({
      ...current,
      preset: presetId,
      ...(preset
        ? {
            name: current.name || String(preset.name ?? presetId),
            baseUrl: String(preset.baseUrl ?? ""),
            model: String(preset.defaultModel ?? ""),
            authMode: String(preset.authMode ?? "secret-ref"),
          }
        : {}),
    }));
  };

  const saveProvider = async (event: FormEvent) => {
    event.preventDefault();
    const body: Record<string, unknown> = {
      name: providerForm.name.trim(),
      preset: providerForm.preset,
      baseUrl: providerForm.baseUrl.trim(),
      model: providerForm.model.trim(),
      authMode: providerForm.authMode,
      ...(providerForm.id.trim() ? { id: providerForm.id.trim() } : {}),
      ...(providerForm.authMode === "secret-ref" ? { secretRef: providerForm.secretRef.trim() } : { secretRef: null }),
    };
    const result = editingProviderId
      ? await action.run(() => client.updateProvider(editingProviderId, body), "Provider connection updated.")
      : await action.run(() => client.createProvider(body), "Provider connection saved.");
    if (result) {
      setProviderModalOpen(false);
      overviewQuery.reload();
    }
  };

  const doDeleteProvider = async () => {
    if (!deleteProvider) return;
    const ok = await action.run(async () => {
      await client.deleteProvider(deleteProvider.id);
      return true;
    }, "Provider connection deleted.");
    if (ok) {
      setDeleteProvider(null);
      overviewQuery.reload();
    }
  };

  const testConnection = async (id: string) => {
    const result = await action.run(() => client.testConnection(id));
    if (result) {
      setTestResults((current) => ({ ...current, [id]: result }));
      overviewQuery.reload();
    }
  };

  const loadModels = async (id: string) => {
    const result = await action.run(() => client.providerModels(id));
    if (result) setProviderModels((current) => ({ ...current, [id]: result }));
  };

  return (
    <section className="panel stack">
      <div className="panel-head">
        <h2>
          Model providers
          {providers.length > 0 ? <span className="muted small"> ({providers.length})</span> : null}
        </h2>
        <div className="chip-row" style={{ margin: 0 }}>
          {canEdit && providers.length > 0 ? (
            <Button variant="default" size="sm" type="button" onClick={openCreateProvider}>
              Add provider
            </Button>
          ) : null}
          <Button variant="outline" size="sm" type="button" onClick={overviewQuery.reload}>
            Refresh
          </Button>
        </div>
      </div>
      <ActionFeedback error={action.error} notice={action.notice} />
      <ErrorBanner error={overviewQuery.error} onRetry={overviewQuery.reload} />
      {overviewQuery.loading && !overview ? <Loading label="Loading connections…" /> : null}
      {!overviewQuery.loading && providers.length === 0 && !overviewQuery.error ? (
        <EmptyState title="No model providers yet">
          {canEdit ? (
            <div className="empty-actions">
              <Button type="button" onClick={openCreateProvider}>
                Add provider
              </Button>
            </div>
          ) : null}
        </EmptyState>
      ) : null}
      {providers.length > 0 ? (
        <Table className="data-table">
          <TableHeader>
            <TableRow>
              <TableHead>Provider</TableHead>
              <TableHead>Preset / endpoint</TableHead>
              <TableHead>Model</TableHead>
              <TableHead>Auth</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {providers.map((provider) => {
              const lastTest = provider.lastTest ?? (testResults[provider.id]?.test as Record<string, unknown> | undefined) ?? null;
              return (
                <TableRow key={provider.id}>
                  <TableCell>
                    <strong>{provider.name}</strong>
                    <div className="muted small"><code>{provider.id}</code></div>
                  </TableCell>
                  <TableCell>
                    <span className="chip">{provider.preset}</span>
                    <div className="muted small"><code>{provider.baseUrl || "—"}</code></div>
                  </TableCell>
                  <TableCell>{provider.model || <span className="muted">—</span>}</TableCell>
                  <TableCell>
                    {provider.authMode ?? "—"}
                    {provider.secretRef ? <div className="muted small">secretRef <code>{provider.secretRef}</code></div> : null}
                  </TableCell>
                  <TableCell>
                    <StatusPill status={provider.status ?? "configured"} />
                    {lastTest ? (
                      <div className="muted small">
                        {lastTest.ok === true ? "last test ok" : lastTest.ok === false ? "last test failed" : "tested"}
                        {lastTest.mode ? ` · ${String(lastTest.mode)}` : ""}
                        {lastTest.latencyMs !== undefined ? ` · ${String(lastTest.latencyMs)}ms` : ""}
                        {lastTest.message ? ` · ${String(lastTest.message)}` : ""}
                      </div>
                    ) : null}
                    {providerModels[provider.id] ? (
                      <div className="muted small">
                        models ({providerModels[provider.id]!.models.length}):{" "}
                        {providerModels[provider.id]!.models.slice(0, 6).map((item) => item.id).join(", ") || "none"}
                      </div>
                    ) : null}
                  </TableCell>
                  <TableCell>
                    <div className="chip-row" style={{ margin: 0 }}>
                      {canEdit ? (
                        <>
                          <Button variant="outline" size="sm" type="button" onClick={() => testConnection(provider.id)} disabled={action.busy}>
                            Test
                          </Button>
                          <Button variant="ghost" size="sm" type="button" onClick={() => void loadModels(provider.id)} disabled={action.busy}>
                            Models
                          </Button>
                          <Button variant="ghost" size="sm" type="button" onClick={() => openEditProvider(provider)}>
                            Edit
                          </Button>
                          <Button variant="destructive" size="sm" type="button" onClick={() => setDeleteProvider(provider)}>
                            Delete
                          </Button>
                        </>
                      ) : null}
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      ) : null}

      {providerModalOpen ? (
        <Modal title={editingProviderId ? "Edit provider connection" : "Add provider connection"} onClose={() => setProviderModalOpen(false)} wide>
          <form className="stack" onSubmit={saveProvider}>
            <div className="field-row">
              <div className="field field-grow">
                <Label htmlFor="provider-preset">Preset</Label>
                <Select
                  value={providerForm.preset}
                  onValueChange={applyPreset}
                  disabled={Boolean(editingProviderId)}
                >
                  <SelectTrigger id="provider-preset" aria-label="Preset">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(presets.length > 0 ? presets : [{ id: "openai", name: "OpenAI" }]).map((preset) => (
                      <SelectItem key={String(preset.id)} value={String(preset.id)}>
                        {String(preset.name ?? preset.id)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <Label className="field field-grow">
                <span>Connection ID (optional)</span>
                <Input value={providerForm.id} onChange={(event) => setProviderForm({ ...providerForm, id: event.target.value })} disabled={Boolean(editingProviderId)} placeholder="openai-prod" />
              </Label>
            </div>
            <div className="field-row">
              <Label className="field field-grow">
                <span>Name</span>
                <Input value={providerForm.name} onChange={(event) => setProviderForm({ ...providerForm, name: event.target.value })} required />
              </Label>
              <Label className="field field-grow">
                <span>Model</span>
                <Input value={providerForm.model} onChange={(event) => setProviderForm({ ...providerForm, model: event.target.value })} />
              </Label>
            </div>
            <Label className="field">
              <span>Base URL</span>
              <Input value={providerForm.baseUrl} onChange={(event) => setProviderForm({ ...providerForm, baseUrl: event.target.value })} required />
            </Label>
            <div className="field-row">
              <div className="field field-grow">
                <Label htmlFor="provider-auth-mode">Auth mode</Label>
                <Select
                  value={providerForm.authMode}
                  onValueChange={(value) => setProviderForm({ ...providerForm, authMode: value })}
                >
                  <SelectTrigger id="provider-auth-mode" aria-label="Auth mode">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="secret-ref">Workspace secret reference</SelectItem>
                    <SelectItem value="none">None (local/development endpoint)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              {providerForm.authMode === "secret-ref" ? (
                <Label className="field field-grow">
                  <span>Secret reference name</span>
                  <Input value={providerForm.secretRef} onChange={(event) => setProviderForm({ ...providerForm, secretRef: event.target.value })} placeholder="OPENAI_API_KEY" required />
                </Label>
              ) : null}
            </div>
            <ActionFeedback error={action.error} />
            <div className="modal-actions">
              <Button variant="outline" type="button" onClick={() => setProviderModalOpen(false)}>
                Cancel
              </Button>
              <Button variant="default" type="submit" disabled={action.busy || !providerForm.name.trim() || !providerForm.baseUrl.trim()}>
                {editingProviderId ? "Save changes" : "Save provider"}
              </Button>
            </div>
          </form>
        </Modal>
      ) : null}

      {deleteProvider ? (
        <ConfirmDialog
          title={`Delete provider ${deleteProvider.name}?`}
          confirmLabel="Delete provider"
          danger
          busy={action.busy}
          onCancel={() => setDeleteProvider(null)}
          onConfirm={doDeleteProvider}
        >
          This removes the provider connection record. Existing workspace secrets are not deleted by this action.
        </ConfirmDialog>
      ) : null}
    </section>
  );
}

/* ------------------------------------------------------------------ agents */

function AgentTargetsPanel({
  targets,
  canEdit,
  canTest,
  manageTargets,
}: {
  targets: Array<Record<string, unknown>>;
  canEdit: boolean;
  canTest: boolean;
  manageTargets: boolean;
}) {
  const { client } = useWorkflow();
  const action = useAction();
  const [testResults, setTestResults] = useState<Record<string, Record<string, unknown>>>({});

  const testConnection = async (id: string) => {
    const result = await action.run(() => client.testConnection(id));
    if (result) setTestResults((current) => ({ ...current, [id]: result }));
  };

  return (
    <section className="panel stack">
      <div className="panel-head">
        <h2>
          Agent targets
          {targets.length > 0 ? <span className="muted small"> ({targets.length})</span> : null}
        </h2>
        {manageTargets ? (
          <Button asChild variant="outline" size="sm">
            <Link to="/targets">Manage targets</Link>
          </Button>
        ) : null}
      </div>
      <ActionFeedback error={action.error} />
      {targets.length === 0 ? (
        <EmptyState title="No agent targets yet">
          {manageTargets ? "Add a target in Targets." : undefined}
        </EmptyState>
      ) : null}
      {targets.map((target) => {
        const id = String(target.id ?? "");
        const config = (target.config ?? {}) as Record<string, unknown>;
        const test = testResults[id];
        const endpoint = config.url
          ? String(config.url)
          : config.variant
            ? `sample ${String(config.variant)}`
            : target.adapter
              ? String(target.adapter)
              : "";
        return (
          <div className="revision-row" key={id}>
            <div>
              <strong>{String(target.name ?? id)}</strong>{" "}
              <span className="kind-badge">{String(target.kind ?? "target")}</span>
              <div className="muted small">
                <code>{id}</code>
                {endpoint ? ` · ${endpoint}` : ""}
                {config.secretRef ? ` · secretRef ${String(config.secretRef)}` : ""}
              </div>
              {test ? (
                <div className="small" style={{ marginTop: 6 }}>
                  <StatusPill status={String((test.test as Record<string, unknown> | undefined)?.ok ?? test.ok ?? "tested")} />
                  <span className="muted"> {String((test.test as Record<string, unknown> | undefined)?.message ?? (test.test as Record<string, unknown> | undefined)?.actual ?? "")}</span>
                </div>
              ) : null}
            </div>
            {canEdit && canTest ? (
              <Button variant="outline" size="sm" type="button" onClick={() => testConnection(id)} disabled={action.busy}>
                Test
              </Button>
            ) : null}
          </div>
        );
      })}
    </section>
  );
}

function AgentServersPanel({ variant }: { variant: "managed" | "direct" }) {
  const { client, sourceKey, epoch, canEdit } = useWorkflow();
  const overviewQuery = useQuery(["agent-server-connections", sourceKey, epoch], (signal) => client.connectionsOverview(signal));
  const action = useAction();
  const connections = overviewQuery.data?.agentServers ?? [];
  const targets = overviewQuery.data?.agentTargets ?? [];
  const editable = variant === "direct" || canEdit;
  const addLabel = variant === "direct" ? "Add connection" : "Add agent server";

  const [connectOpen, setConnectOpen] = useState(false);
  const [connectTab, setConnectTab] = useState<"apiKey" | "oauth">("apiKey");
  const [label, setLabel] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [removeTarget, setRemoveTarget] = useState<Record<string, unknown> | null>(null);
  const [healthResults, setHealthResults] = useState<Record<string, Array<Record<string, unknown>>>>({});
  const [agentViews, setAgentViews] = useState<Record<string, ConnectionAgentsResponse>>({});
  const [detail, setDetail] = useState<{ id: string; kind: "health" | "agents"; label: string } | null>(null);

  const [oauthBaseUrl, setOauthBaseUrl] = useState("");
  const [oauthLabel, setOauthLabel] = useState("");
  const [oauthSessionId, setOauthSessionId] = useState<string | null>(null);
  const [oauthState, setOauthState] = useState<Record<string, unknown> | null>(null);

  const openConnect = () => {
    action.clear();
    setConnectTab("apiKey");
    setConnectOpen(true);
  };

  const closeConnect = () => {
    setConnectOpen(false);
    setOauthSessionId(null);
    setOauthState(null);
  };

  const connectAgent = async (event: FormEvent) => {
    event.preventDefault();
    const result = await action.run(
      () => client.connectAgentServer({ baseUrl: baseUrl.trim(), apiKey, ...(label.trim() ? { label: label.trim() } : {}) }),
      "Agent server connected.",
    );
    if (result) {
      setConnectOpen(false);
      setBaseUrl("");
      setApiKey("");
      setLabel("");
      overviewQuery.reload();
    }
  };

  const removeConnection = async () => {
    if (!removeTarget) return;
    const id = String(removeTarget.id ?? "");
    const ok = await action.run(async () => {
      await client.removeAgentServer(id);
      return true;
    }, "Agent server connection removed.");
    if (ok) {
      setRemoveTarget(null);
      overviewQuery.reload();
    }
  };

  const checkHealth = async (connection: Record<string, unknown>) => {
    const id = String(connection.id ?? "");
    const result = await action.run(() => client.connectionHealth(id));
    if (result) {
      setHealthResults((current) => ({ ...current, [id]: result }));
      setDetail({ id, kind: "health", label: String(connection.label ?? connection.name ?? id) });
    }
  };

  const viewAgents = async (connection: Record<string, unknown>) => {
    const id = String(connection.id ?? "");
    const result = await action.run(() => client.connectionAgentsSummary(id));
    if (result) {
      setAgentViews((current) => ({ ...current, [id]: result }));
      setDetail({ id, kind: "agents", label: String(connection.label ?? connection.name ?? id) });
    }
  };

  const startOauth = async (event: FormEvent) => {
    event.preventDefault();
    setOauthState(null);
    const result = await action.run(() => client.startOauth({ baseUrl: oauthBaseUrl.trim(), ...(oauthLabel.trim() ? { label: oauthLabel.trim() } : {}) }));
    if (result) {
      const sessionId = String(result.sessionId ?? "");
      setOauthSessionId(sessionId || null);
      setOauthState({ status: "pending", authUrl: result.authUrl, sessionId });
    }
  };

  useEffect(() => {
    if (!oauthSessionId) return;
    let active = true;
    const poll = async () => {
      try {
        const state = await client.oauthSession(oauthSessionId);
        if (!active) return;
        setOauthState(state);
        if (state.status === "ready" || state.status === "error") {
          if (state.status === "ready") overviewQuery.reload();
          setOauthSessionId(null);
        }
      } catch {
        // Keep polling until the session resolves or the user dismisses it.
      }
    };
    const timer = setInterval(poll, 2000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [oauthSessionId]);

  const dismissOauth = () => {
    setOauthSessionId(null);
    setOauthState(null);
  };

  return (
    <>
      <section className="panel stack">
        <div className="panel-head">
          <h2>
            Agent servers
            {connections.length > 0 ? <span className="muted small"> ({connections.length})</span> : null}
          </h2>
          <div className="chip-row" style={{ margin: 0 }}>
            {editable && connections.length > 0 ? (
              <Button variant="default" size="sm" type="button" onClick={openConnect}>
                {addLabel}
              </Button>
            ) : null}
            <Button variant="outline" size="sm" type="button" onClick={overviewQuery.reload}>
              Refresh
            </Button>
          </div>
        </div>
        <ActionFeedback error={action.error} notice={action.notice} />
        <ErrorBanner error={overviewQuery.error} onRetry={overviewQuery.reload} />
        {overviewQuery.loading && !overviewQuery.data ? <Loading label="Loading agent servers…" /> : null}
        {!overviewQuery.loading && connections.length === 0 && !overviewQuery.error ? (
          <EmptyState title="No agent servers connected">
            {editable ? (
              <div className="empty-actions">
                <Button type="button" onClick={openConnect}>
                  {addLabel}
                </Button>
              </div>
            ) : null}
          </EmptyState>
        ) : null}
        {connections.map((connection) => {
          const id = String(connection.id ?? "");
          const name = String(connection.label ?? connection.name ?? id);
          return (
            <div className="revision-row" key={id}>
              <div>
                <strong>{name}</strong>{" "}
                <span className="chip">{String(connection.authType ?? "apiKey")}</span>
                <div className="muted small">
                  <code>{id}</code> · <code>{String(connection.baseUrl ?? "")}</code>
                </div>
              </div>
              <div className="chip-row" style={{ margin: 0 }}>
                <Button variant="ghost" size="sm" type="button" onClick={() => void checkHealth(connection)} disabled={action.busy}>
                  Health
                </Button>
                <Button variant="ghost" size="sm" type="button" onClick={() => void viewAgents(connection)} disabled={action.busy}>
                  Agents
                </Button>
                {editable ? (
                  <Button variant="destructive" size="sm" type="button" onClick={() => setRemoveTarget(connection)}>
                    Remove
                  </Button>
                ) : null}
              </div>
            </div>
          );
        })}
      </section>

      <AgentTargetsPanel
        targets={targets}
        canEdit={variant === "managed" && canEdit}
        canTest={variant === "managed"}
        manageTargets={variant === "managed"}
      />

      {connectOpen ? (
        <Modal
          title={
            connectTab === "oauth" && oauthState?.status === "ready"
              ? "Agent server connected"
              : variant === "direct"
                ? "Add agent-server connection"
                : "Add agent server"
          }
          onClose={closeConnect}
          wide
        >
          <Tabs value={connectTab} onValueChange={(value) => setConnectTab(value as "apiKey" | "oauth")}>
            <TabsList aria-label="Connection method">
              <TabsTrigger value="apiKey">API key</TabsTrigger>
              <TabsTrigger value="oauth">OAuth</TabsTrigger>
            </TabsList>
            <TabsContent value="apiKey">
              <form className="stack" onSubmit={connectAgent}>
                <Label className="field">
                  <span>Base URL</span>
                  <Input value={baseUrl} onChange={(event) => setBaseUrl(event.target.value)} placeholder="https://agent-server.example.com" required />
                </Label>
                <Label className="field">
                  <span>API key</span>
                  <Input type="password" value={apiKey} onChange={(event) => setApiKey(event.target.value)} required autoComplete="off" />
                </Label>
                <Label className="field">
                  <span>Name (optional)</span>
                  <Input value={label} onChange={(event) => setLabel(event.target.value)} placeholder="Local Agent Server" />
                </Label>
                <ActionFeedback error={action.error} />
                <div className="modal-actions">
                  <Button variant="outline" type="button" onClick={closeConnect}>
                    Cancel
                  </Button>
                  <Button variant="default" type="submit" disabled={action.busy || !baseUrl.trim() || !apiKey}>
                    Connect agent server
                  </Button>
                </div>
              </form>
            </TabsContent>
            <TabsContent value="oauth">
              <div className="stack">
                {oauthState?.status === "ready" ? (() => {
                  const connection = (oauthState.connection ?? {}) as Record<string, unknown>;
                  const connectedName = String(connection.name ?? connection.label ?? connection.baseUrl ?? oauthBaseUrl.trim() ?? "Agent server");
                  const connectedBaseUrl = String(connection.baseUrl ?? oauthBaseUrl.trim() ?? "");
                  const agentCount = Array.isArray(oauthState.agents) ? oauthState.agents.length : 0;
                  return (
                    <>
                      <Notice tone="success">
                        <strong>{connectedName}</strong> is connected.
                        {agentCount > 0 ? ` ${agentCount} agent${agentCount === 1 ? "" : "s"} available.` : ""}
                      </Notice>
                      <div className="muted small">
                        {connectedBaseUrl ? <code>{connectedBaseUrl}</code> : null}
                        {connection.authType ? ` · ${String(connection.authType)}` : ""}
                      </div>
                      <div className="modal-actions">
                        <Button variant="default" type="button" onClick={closeConnect}>
                          Done
                        </Button>
                      </div>
                    </>
                  );
                })() : oauthState ? (
                  <>
                    <div className="chip-row" style={{ margin: 0 }}>
                      <StatusPill status={String(oauthState.status ?? "pending")} />
                      <span className="muted small">
                        {oauthState.status === "error" ? "Authorization failed." : "Waiting for authorization in the Agent Server window."}
                      </span>
                    </div>
                    {oauthState.authUrl && oauthState.status !== "error" ? (
                      <div className="modal-actions" style={{ justifyContent: "flex-start" }}>
                        <Button asChild variant="default" size="sm">
                          <a href={String(oauthState.authUrl)} target="_blank" rel="noopener noreferrer">
                            Open authorization page
                          </a>
                        </Button>
                      </div>
                    ) : null}
                    {oauthState.error ? <Notice tone="error">{String(oauthState.error)}</Notice> : null}
                    <div className="modal-actions">
                      {oauthState.status === "error" ? (
                        <Button variant="outline" size="sm" type="button" onClick={dismissOauth}>
                          Try again
                        </Button>
                      ) : null}
                      <Button variant="outline" size="sm" type="button" onClick={closeConnect}>
                        Cancel
                      </Button>
                    </div>
                  </>
                ) : (
                  <form className="stack" onSubmit={startOauth}>
                    <Label className="field">
                      <span>Agent server base URL</span>
                      <Input value={oauthBaseUrl} onChange={(event) => setOauthBaseUrl(event.target.value)} placeholder="https://agent-server.example.com" required />
                    </Label>
                    <Label className="field">
                      <span>Name (optional)</span>
                      <Input value={oauthLabel} onChange={(event) => setOauthLabel(event.target.value)} placeholder="Local Agent Server" />
                    </Label>
                    <ActionFeedback error={action.error} />
                    <div className="modal-actions">
                      <Button variant="outline" type="button" onClick={closeConnect}>
                        Cancel
                      </Button>
                      <Button variant="default" type="submit" disabled={action.busy || !oauthBaseUrl.trim()}>
                        Start OAuth
                      </Button>
                    </div>
                  </form>
                )}
              </div>
            </TabsContent>
          </Tabs>
        </Modal>
      ) : null}

      {detail ? (
        <Modal
          title={detail.kind === "health" ? `Health — ${detail.label}` : `Agents — ${detail.label}`}
          onClose={() => setDetail(null)}
          wide
        >
          <div className="stack">
            <ActionFeedback error={action.error} />
            {detail.kind === "health" ? (
              healthResults[detail.id] ? <JsonPreview value={healthResults[detail.id]} /> : <Loading label="Loading health…" />
            ) : (() => {
              const view = agentViews[detail.id];
              const connection = view?.connection;
              const agents = view?.agents ?? [];
              return (
                <div className="stack">
                  <div className="chip-row" style={{ margin: 0 }}>
                    <span className="chip">Read-only</span>
                    {connection ? <StatusPill status={connection.status} /> : null}
                    {connection?.role ? <span className="chip">{connection.role}</span> : null}
                    {connection?.serverVersion ? <span className="chip">server {connection.serverVersion}</span> : null}
                    {connection
                      ? Object.entries(connection.capabilities)
                          .filter(([, enabled]) => enabled === true)
                          .map(([key]) => (
                            <span className="chip" key={key}>{key.replace(/([A-Z])/g, " $1").toLowerCase()}</span>
                          ))
                      : null}
                  </div>
                  {connection ? (
                    <div className="muted small">
                      <strong>{connection.label}</strong>
                      {connection.tenantId ? <> · workspace <code>{connection.tenantId}</code></> : null}
                      {connection.baseUrl ? <> · <code>{connection.baseUrl}</code></> : null}
                    </div>
                  ) : null}
                  {!view ? (
                    <Loading label="Loading agents…" />
                  ) : agents.length === 0 ? (
                    <p className="muted small">No agents discovered.</p>
                  ) : (
                    agents.map((agent) => {
                      const toolsUnavailable = agent.toolsSummary?.available === false;
                      const toolNames = toolsUnavailable ? [] : agent.toolsSummary?.names ?? agent.tools.map((tool) => tool.name);
                      const toolCount = toolsUnavailable ? undefined : agent.toolCount ?? agent.toolsSummary?.count;
                      const hasCapabilities = Object.keys(agent.capabilities).length > 0;
                      return (
                        <div className="revision-row" key={agent.id}>
                          <div style={{ minWidth: 0 }}>
                            <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                              <strong>{agent.name}</strong>
                              {agent.status ? <StatusPill status={agent.status} /> : null}
                              {agent.evaluate !== undefined ? <span className="chip">{agent.evaluate ? "Evaluate" : "Evaluate unavailable"}</span> : null}
                              {agent.manageOnServer ? <span className="chip">Manage on server</span> : null}
                              {Object.entries(agent.capabilities)
                                .filter(([key, value]) => value === true && key !== "evaluate" && key !== "manageOnServer")
                                .map(([key]) => (
                                  <span className="chip" key={key}>{key.replace(/([A-Z])/g, " $1").toLowerCase()}</span>
                                ))}
                              {!hasCapabilities ? <span className="chip">Capabilities unavailable</span> : null}
                            </div>
                            <div className="muted small">
                              <code>{agent.id}</code>
                              {agent.model ? <> · {agent.model}</> : null}
                              {agent.latestVersion !== undefined ? <> · v{agent.latestVersion}</> : null}
                              {agent.deploymentId ? <> · deployment <code>{agent.deploymentId.slice(0, 8)}</code></> : null}
                            </div>
                            {agent.description ? <div className="muted small">{agent.description}</div> : null}
                            {toolCount !== undefined || toolNames.length > 0 ? (
                              <div className="muted small">
                                Tools: {toolCount ?? toolNames.length}{toolNames.length > 0 ? ` · ${toolNames.join(", ")}` : ""}
                              </div>
                            ) : (
                              <div className="muted small">Tools unavailable</div>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              );
            })()}
            <div className="modal-actions">
              <Button variant="outline" type="button" onClick={() => setDetail(null)}>
                Close
              </Button>
            </div>
          </div>
        </Modal>
      ) : null}

      {removeTarget ? (
        <ConfirmDialog
          title={`Remove ${String(removeTarget.label ?? removeTarget.name ?? removeTarget.id)}?`}
          confirmLabel="Remove connection"
          danger
          busy={action.busy}
          onCancel={() => setRemoveTarget(null)}
          onConfirm={() => void removeConnection()}
        >
          {variant === "direct"
            ? "This removes the agent-server connection from the direct server's connections file."
            : "This removes the agent-server connection and its encrypted credential from this workspace."}
        </ConfirmDialog>
      ) : null}
    </>
  );
}

/* ----------------------------------------------------------------- runners */

function RunnersPanel() {
  const { client, sourceKey, epoch, canEdit, canRun } = useWorkflow();
  const runnersQuery = useQuery(["connections-runners", sourceKey, epoch], (signal) => client.listRunners(signal));
  const action = useAction();
  const runners = runnersQuery.data?.runners ?? [];

  const [runnerModalOpen, setRunnerModalOpen] = useState(false);
  const [runnerId, setRunnerId] = useState("");
  const [runnerName, setRunnerName] = useState("");
  const [runnerGrantTtl, setRunnerGrantTtl] = useState("900");
  const [runnerPairingTtl, setRunnerPairingTtl] = useState("300");
  const [pairingInfo, setPairingInfo] = useState<Record<string, unknown> | null>(null);
  const [pairingExpired, setPairingExpired] = useState(false);
  const [revokeRunner, setRevokeRunner] = useState<PrivateRunnerRecord | null>(null);
  const [revokeReason, setRevokeReason] = useState("");
  const [assignOpen, setAssignOpen] = useState(false);
  const [assignRunId, setAssignRunId] = useState("");
  const [assignRunnerId, setAssignRunnerId] = useState("");
  const [runnerJobs, setRunnerJobs] = useState<Record<string, Array<Record<string, unknown>>>>({});
  const [boundaryRunnerId, setBoundaryRunnerId] = useState<string | null>(null);

  const loadRunnerJobs = async (runnerId: string) => {
    const result = await action.run(() => client.runnerJobs(runnerId));
    if (result) setRunnerJobs((current) => ({ ...current, [runnerId]: result }));
  };

  const openBoundary = async (runnerId: string) => {
    setBoundaryRunnerId(runnerId);
    await loadRunnerJobs(runnerId);
  };

  const createRunner = async (event: FormEvent) => {
    event.preventDefault();
    const result = await action.run(
      () =>
        client.createRunner({
          ...(runnerId.trim() ? { id: runnerId.trim() } : {}),
          ...(runnerName.trim() ? { name: runnerName.trim() } : {}),
          grantTtlSeconds: Number(runnerGrantTtl) || 900,
          pairingTtlSeconds: Number(runnerPairingTtl) || 300,
        }),
      "Private runner created with a short-lived pairing token.",
    );
    if (result) {
      setRunnerModalOpen(false);
      setRunnerId("");
      setRunnerName("");
      setPairingExpired(false);
      setPairingInfo(result);
      runnersQuery.reload();
    }
  };

  const issuePairing = async (runner: PrivateRunnerRecord) => {
    const result = await action.run(() => client.runnerPairingToken(runner.id, {}), "New pairing token issued.");
    if (result) {
      setPairingExpired(false);
      setPairingInfo({ ...result, runnerId: runner.id, runnerName: runner.name });
      runnersQuery.reload();
    }
  };

  const doRevokeRunner = async () => {
    if (!revokeRunner) return;
    const ok = await action.run(async () => {
      await client.revokeRunner(revokeRunner.id, revokeReason.trim() || undefined);
      return true;
    }, "Runner revoked.");
    if (ok) {
      setRevokeRunner(null);
      setRevokeReason("");
      runnersQuery.reload();
    }
  };

  const assignRun = async (clear: boolean) => {
    if (!assignRunId.trim()) return;
    const runnerIdValue = clear ? null : assignRunnerId;
    if (!clear && !runnerIdValue) return;
    const result = await action.run(
      () => client.assignRunRunner(assignRunId.trim(), runnerIdValue),
      clear ? "Job cleared from private runner (managed workers will execute it)." : "Job assigned to private runner. In-flight trials are not interrupted.",
    );
    if (result) {
      setAssignRunId("");
    }
  };

  const pairingRunnerId = pairingInfo
    ? String(pairingInfo.runnerId ?? (pairingInfo.runner as Record<string, unknown> | undefined)?.id ?? "")
    : "";
  const pairingRunner = pairingRunnerId ? runners.find((item) => item.id === pairingRunnerId) : undefined;
  const pairingExpiresAtMs = typeof pairingInfo?.pairingExpiresAt === "string" ? Date.parse(pairingInfo.pairingExpiresAt) : NaN;
  const pairingTerminal =
    pairingRunner?.status === "active"
    || pairingRunner?.status === "revoked"
    || pairingExpired
    || (Number.isFinite(pairingExpiresAtMs) && pairingExpiresAtMs <= Date.now());

  useEffect(() => {
    if (!pairingInfo?.pairingToken || pairingTerminal) return;
    let active = true;
    const timer = setInterval(() => {
      if (!active) return;
      if (Number.isFinite(pairingExpiresAtMs) && Date.now() >= pairingExpiresAtMs) {
        setPairingExpired(true);
        clearInterval(timer);
        return;
      }
      runnersQuery.reload();
    }, 4000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [pairingInfo?.pairingToken, pairingTerminal, pairingExpiresAtMs, runnersQuery.reload]);

  const serverUrl = typeof window !== "undefined" ? window.location.origin : "https://spectra.example.com";
  const runnerEnvCommand = `read -r -s SPECTRA_RUNNER_PAIRING_TOKEN && export SPECTRA_RUNNER_PAIRING_TOKEN`;
  const cliPairingCommand = pairingInfo?.pairingToken
    ? `printf '%s\\n' "$SPECTRA_RUNNER_PAIRING_TOKEN" | \\\nSPECTRA_RUNNER_SECRET_API_KEY=... pnpm --filter @kasitek/spectra-api runner -- \\\n  --server ${serverUrl} \\\n  --data-dir ./spectra-runner-data \\\n  --token-stdin`
    : "";
  const dockerPairingCommand = pairingInfo?.pairingToken
    ? `printf '%s\\n' "$SPECTRA_RUNNER_PAIRING_TOKEN" | \\\ndocker run --rm -i \\\n  -e SPECTRA_RUNNER_SECRET_API_KEY \\\n  -v "$PWD/spectra-runner-data:/data" \\\n  ghcr.io/kasitek/spectra-runner:latest \\\n  --server ${serverUrl} \\\n  --data-dir /data \\\n  --token-stdin`
    : "";
  const boundaryRunner = boundaryRunnerId ? runners.find((item) => item.id === boundaryRunnerId) : undefined;

  return (
    <section className="panel stack">
      <div className="panel-head">
        <h2>
          Private runners
          {runners.length > 0 ? <span className="muted small"> ({runners.length})</span> : null}
        </h2>
        <div className="chip-row" style={{ margin: 0 }}>
          {canEdit && runners.length > 0 ? (
            <Button
              variant="default"
              size="sm"
              type="button"
              onClick={() => {
                action.clear();
                setRunnerModalOpen(true);
              }}
            >
              New private runner
            </Button>
          ) : null}
          {canRun ? (
            <Button
              variant="outline"
              size="sm"
              type="button"
              onClick={() => {
                action.clear();
                setAssignOpen(true);
              }}
            >
              Assign job
            </Button>
          ) : null}
          <Button variant="outline" size="sm" type="button" onClick={runnersQuery.reload}>
            Refresh
          </Button>
        </div>
      </div>
      <ActionFeedback error={action.error} notice={action.notice} />
      <ErrorBanner error={runnersQuery.error} onRetry={runnersQuery.reload} />
      {runnersQuery.loading && !runnersQuery.data ? <Loading label="Loading private runners…" /> : null}
      {!runnersQuery.loading && runners.length === 0 && !runnersQuery.error ? (
        <EmptyState title="No private runners yet">
          {canEdit ? (
            <div className="empty-actions">
              <Button
                type="button"
                onClick={() => {
                  action.clear();
                  setRunnerModalOpen(true);
                }}
              >
                New private runner
              </Button>
            </div>
          ) : null}
        </EmptyState>
      ) : null}
      {runners.length > 0 ? (
        <Table className="data-table">
          <TableHeader>
            <TableRow>
              <TableHead>Runner</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Pairing</TableHead>
              <TableHead>Last seen</TableHead>
              <TableHead>Grant TTL</TableHead>
              <TableHead>Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {runners.map((runner) => (
              <TableRow key={runner.id}>
                <TableCell>
                  <strong>{runner.name}</strong>
                  <div className="muted small"><code>{runner.id}</code></div>
                </TableCell>
                <TableCell>
                  <StatusPill status={runner.status} />
                  {runner.revokedAt ? <div className="muted small">revoked {formatDate(runner.revokedAt)}</div> : null}
                </TableCell>
                <TableCell>
                  {runner.pairingExpiresAt ? <span className="small">expires {formatDate(runner.pairingExpiresAt)}</span> : <span className="muted">—</span>}
                </TableCell>
                <TableCell>{formatDate(runner.lastSeenAt)}</TableCell>
                <TableCell>{runner.grantTtlSeconds ?? "—"}s</TableCell>
                <TableCell>
                  <div className="chip-row" style={{ margin: 0 }}>
                    <Button
                      variant="ghost"
                      size="sm"
                      type="button"
                      onClick={() => void openBoundary(runner.id)}
                      disabled={action.busy}
                    >
                      Inputs &amp; results
                    </Button>
                    {canEdit && runner.status !== "revoked" ? (
                      <>
                        <Button variant="outline" size="sm" type="button" onClick={() => issuePairing(runner)} disabled={action.busy}>
                          Pairing token
                        </Button>
                        <Button variant="destructive" size="sm" type="button" onClick={() => { setRevokeRunner(runner); setRevokeReason(""); }}>
                          Revoke
                        </Button>
                      </>
                    ) : null}
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : null}

      {runnerModalOpen ? (
        <Modal title="New private runner" onClose={() => setRunnerModalOpen(false)}>
          <form className="stack" onSubmit={createRunner}>
            <Label className="field">
              <span>Runner ID (optional)</span>
              <Input value={runnerId} onChange={(event) => setRunnerId(event.target.value)} placeholder="runner-ci-1" />
            </Label>
            <Label className="field">
              <span>Name (optional)</span>
              <Input value={runnerName} onChange={(event) => setRunnerName(event.target.value)} placeholder="CI runner" />
            </Label>
            <div className="field-row">
              <Label className="field field-grow">
                <span>Grant TTL (seconds, max 900)</span>
                <Input value={runnerGrantTtl} onChange={(event) => setRunnerGrantTtl(event.target.value)} inputMode="numeric" />
              </Label>
              <Label className="field field-grow">
                <span>Pairing token TTL (seconds, max 300)</span>
                <Input value={runnerPairingTtl} onChange={(event) => setRunnerPairingTtl(event.target.value)} inputMode="numeric" />
              </Label>
            </div>
            <ActionFeedback error={action.error} />
            <div className="modal-actions">
              <Button variant="outline" type="button" onClick={() => setRunnerModalOpen(false)}>
                Cancel
              </Button>
              <Button variant="default" type="submit" disabled={action.busy}>
                Create runner &amp; pairing token
              </Button>
            </div>
          </form>
        </Modal>
      ) : null}

      {pairingInfo?.pairingToken ? (
        <Modal
          title="Pair private runner"
          onClose={() => {
            setPairingInfo(null);
            setPairingExpired(false);
          }}
          wide
        >
          <div className="stack">
            {pairingRunner?.status === "active" ? (
              <Notice tone="success">
                Runner <code>{pairingRunnerId}</code> is paired and active.
              </Notice>
            ) : pairingRunner?.status === "revoked" ? (
              <Notice tone="error">
                Runner <code>{pairingRunnerId}</code> has been revoked. Create a new runner to pair again.
              </Notice>
            ) : pairingExpired || (Number.isFinite(pairingExpiresAtMs) && pairingExpiresAtMs <= Date.now()) ? (
              <Notice tone="warning">
                This pairing token has expired. Issue a new pairing token from the runner row to connect.
              </Notice>
            ) : (
              <Notice tone="warning">
                This pairing token expires in 5 minutes and can be used once. Load it into your environment and pipe it via stdin (never pass the token directly in CLI arguments).
              </Notice>
            )}
            <MetaGrid
              entries={[
                ["Runner ID", <code key="rid">{pairingRunnerId}</code>],
                ["Server ID", <code key="sid">{String(pairingInfo.serverId ?? "")}</code>],
                ["Status", <StatusPill key="st" status={pairingRunner?.status ?? (pairingExpired ? "expired" : "pending")} />],
                ["Pairing expires", formatDate(String(pairingInfo.pairingExpiresAt ?? ""))],
              ]}
            />
            {!pairingTerminal ? (
              <>
                <CopyField label="pairing token" value={String(pairingInfo.pairingToken)} />
                <div className="stack">
                  <span className="muted small">1. Load the token without adding it to shell history or process arguments:</span>
                  <CodeBlock code={runnerEnvCommand} copyable />
                </div>
                <div className="stack">
                  <span className="muted small">2a. CLI runner (reads token from stdin via <code>--token-stdin</code>):</span>
                  <CodeBlock code={cliPairingCommand} copyable />
                </div>
                <div className="stack">
                  <span className="muted small">2b. Docker runner (reads token from stdin via <code>--token-stdin</code>):</span>
                  <CodeBlock code={dockerPairingCommand} copyable />
                </div>
              </>
            ) : null}
            <p className="muted small">
              Provide target credentials with environment variables like <code>SPECTRA_RUNNER_SECRET_API_KEY</code>. Runner state is
              saved under the data directory so offline results flush on reconnect without managed fallback.
            </p>
            <div className="modal-actions">
              <Button
                variant="default"
                type="button"
                onClick={() => {
                  setPairingInfo(null);
                  setPairingExpired(false);
                }}
              >
                Done
              </Button>
            </div>
          </div>
        </Modal>
      ) : null}

      {revokeRunner ? (
        <Modal title={`Revoke ${revokeRunner.name}`} onClose={() => setRevokeRunner(null)}>
          <div className="stack">
            <p className="muted small">Revocation invalidates runtime grants immediately and prevents re-pairing. The runner record stays for audit.</p>
            <Label className="field">
              <span>Reason (optional)</span>
              <Textarea rows={3} value={revokeReason} onChange={(event) => setRevokeReason(event.target.value)} />
            </Label>
            <ActionFeedback error={action.error} />
            <div className="modal-actions">
              <Button variant="outline" type="button" onClick={() => setRevokeRunner(null)}>
                Cancel
              </Button>
              <Button variant="destructive" type="button" onClick={doRevokeRunner} disabled={action.busy}>
                Revoke runner
              </Button>
            </div>
          </div>
        </Modal>
      ) : null}

      {assignOpen && canRun ? (
        <Modal title="Assign job to runner" onClose={() => setAssignOpen(false)} wide>
          <div className="stack">
            <p className="muted small">In-flight trials stay on their original runner; remaining trials use the new runner.</p>
            <div className="field-row">
              <Label className="field field-grow">
                <span>Job ID</span>
                <Input value={assignRunId} onChange={(event) => setAssignRunId(event.target.value)} placeholder="job id" />
              </Label>
              <div className="field field-grow">
                <Label htmlFor="runner-assign-id">Private runner</Label>
                <Select
                  value={assignRunnerId || ANY_FILTER}
                  onValueChange={(value) => setAssignRunnerId(value === ANY_FILTER ? "" : value)}
                >
                  <SelectTrigger id="runner-assign-id" aria-label="Private runner">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ANY_FILTER}>Choose runner…</SelectItem>
                    {runners.filter((runner) => runner.status !== "revoked").map((runner) => (
                      <SelectItem key={runner.id} value={runner.id}>
                        {runner.name} · {runner.status}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <ActionFeedback error={action.error} notice={action.notice} />
            <div className="modal-actions">
              <Button variant="outline" type="button" onClick={() => setAssignOpen(false)}>
                Close
              </Button>
              <Button variant="outline" type="button" onClick={() => void assignRun(true)} disabled={action.busy || !assignRunId.trim()}>
                Clear to managed
              </Button>
              <Button variant="default" type="button" onClick={() => void assignRun(false)} disabled={action.busy || !assignRunId.trim() || !assignRunnerId}>
                Assign
              </Button>
            </div>
          </div>
        </Modal>
      ) : null}

      {boundaryRunnerId ? (
        <Modal title={`Execution boundary — ${boundaryRunner?.name ?? boundaryRunnerId}`} onClose={() => setBoundaryRunnerId(null)} wide>
          <div className="stack" data-testid={`runner-boundary-${boundaryRunnerId}`}>
            <p className="muted small">
              <strong>Leaves the workspace:</strong> task prompts/inputs, expected outputs, grader definitions, plan IDs, target name/kind/config and
              credential reference names. <strong>Stays local to the runner:</strong> target credential values (<code>SPECTRA_RUNNER_SECRET_&lt;REF&gt;</code>).
              <strong> Returns to the workspace:</strong> actual output, latency, cost and bounded error text; the hosted server recomputes grades,
              pass/fail, verdicts and canonical fingerprints.
            </p>
            <div className="chip-row" style={{ margin: 0 }}>
              <Button variant="outline" size="sm" type="button" onClick={() => void loadRunnerJobs(boundaryRunnerId)} disabled={action.busy}>
                Refresh jobs
              </Button>
            </div>
            <ActionFeedback error={action.error} />
            {(runnerJobs[boundaryRunnerId] ?? []).length === 0 ? (
              <p className="muted small">No runner jobs have been dispatched or queued for this runner.</p>
            ) : null}
            {(runnerJobs[boundaryRunnerId] ?? []).map((job) => {
              const outbound = (job.outbound ?? {}) as Record<string, unknown>;
              const returned = (job.returned ?? null) as Record<string, unknown> | null;
              return (
                <div className="revision-row" key={String(job.trialId)}>
                  <div>
                    <strong>{String(job.caseTitle ?? job.caseId ?? "task")}</strong> <code className="muted">{String(job.caseId ?? "")}</code>{" "}
                    <StatusPill status={String(job.status ?? "queued")} />
                    <div className="muted small">
                      job <code>{String(job.runId ?? "")}</code> · trial <code>{String(job.trialId ?? "")}</code> · worker{" "}
                      <code>{String(job.workerId ?? "unclaimed")}</code>
                    </div>
                    <div className="small" data-testid="runner-job-outbound">
                      <strong>Leaving:</strong> input “{String(outbound.input ?? "")}” · expected “{String(outbound.expected ?? "")}” · credential mode{" "}
                      <code>{String(outbound.credentialMode ?? "none")}</code> · target {String(outbound.targetName ?? outbound.targetId ?? "—")}
                    </div>
                    {returned ? (
                      <div className="small" data-testid="runner-job-returned">
                        <strong>Returned:</strong> actual “{String(returned.actual ?? "")}” · passed{" "}
                        <code>{String(returned.passed ?? false)}</code> · latency {String(returned.latencyMs ?? "—")}ms · cost $
                        {String(returned.costUsd ?? 0)} · fingerprint{" "}
                        <code>{String(returned.canonicalFingerprint ?? "pending").slice(0, 16)}…</code>
                      </div>
                    ) : (
                      <div className="muted small">Awaiting result from the runner. No managed fallback will execute this trial.</div>
                    )}
                  </div>
                </div>
              );
            })}
            <div className="modal-actions">
              <Button variant="outline" type="button" onClick={() => setBoundaryRunnerId(null)}>
                Close
              </Button>
            </div>
          </div>
        </Modal>
      ) : null}
    </section>
  );
}

/* ------------------------------------------------------------------ page */

export function ConnectionsPage() {
  const { mode } = useWorkflow();
  const isManaged = mode === "managed";
  const [tab, setTab] = useTabQuery(isManaged ? "providers" : "agents", isManaged ? MANAGED_TABS : DIRECT_TABS);

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Connections</h1>
        </div>
      </header>
      <CapabilityBanner />
      {!isManaged ? (
        <Notice tone="info">
          Model providers and private runners are managed-workspace features. Tools, MCP and web search are stored on this server.
        </Notice>
      ) : null}
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList aria-label="Connections">
          {isManaged ? <TabsTrigger value="providers">Providers</TabsTrigger> : null}
          <TabsTrigger value="agents">Agents</TabsTrigger>
          {isManaged ? <TabsTrigger value="runners">Runners</TabsTrigger> : null}
          <TabsTrigger value="tools">Tools</TabsTrigger>
        </TabsList>
        {isManaged ? (
          <TabsContent value="providers">
            <ProvidersPanel />
          </TabsContent>
        ) : null}
        <TabsContent value="agents">
          <AgentServersPanel variant={isManaged ? "managed" : "direct"} />
        </TabsContent>
        {isManaged ? (
          <TabsContent value="runners">
            <RunnersPanel />
          </TabsContent>
        ) : null}
        <TabsContent value="tools">
          <IntegrationsPanel />
        </TabsContent>
      </Tabs>
    </div>
  );
}
