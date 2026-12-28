import { useState, type FormEvent } from "react";
import { Button } from "@kasitek-labs/ui/button";
import { Checkbox } from "@kasitek-labs/ui/checkbox";
import { Disclosure } from "@kasitek-labs/ui/disclosure";
import { Input } from "@kasitek-labs/ui/input";
import { Label } from "@kasitek-labs/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@kasitek-labs/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@kasitek-labs/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@kasitek-labs/ui/tabs";
import { Textarea } from "@kasitek-labs/ui/textarea";
import { useWorkflow } from "../../state/workflow";
import { useQuery } from "../../lib/useQuery";
import { safeExternalUrl } from "../../lib/profile-install";
import type { JsonObject, WorkflowMcpConnection, WorkflowTool, WorkflowWebSearchProvider } from "../../lib/types";
import { EmptyState, ErrorBanner, formatDate, Loading, Modal, Notice, StatusPill } from "../../components/ui";
import { ActionFeedback, ConfirmDialog, JsonPreview, useAction } from "../../components/workflow";

const ANY_FILTER = "__spectra_any__";

function parseObject(value: string, label: string): JsonObject {
  if (!value.trim()) return {};
  try {
    const parsed = JSON.parse(value) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("must be a JSON object");
    return parsed as JsonObject;
  } catch (error) {
    throw new Error(`${label} is not valid JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
}

function formatError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/* -------------------------------------------------------------------- tools */

interface ToolForm {
  id: string;
  name: string;
  kind: string;
  description: string;
  url: string;
  inputSchema: string;
  config: string;
  requiredGrants: string;
  requiresApproval: boolean;
  timeoutMs: string;
  credentials: string;
  removedCredentials: string;
}

function emptyToolForm(): ToolForm {
  return {
    id: "",
    name: "",
    kind: "custom",
    description: "",
    url: "",
    inputSchema: '{\n  "type": "object",\n  "properties": {}\n}',
    config: "{}",
    requiredGrants: "",
    requiresApproval: false,
    timeoutMs: "",
    credentials: "{}",
    removedCredentials: "",
  };
}

function toolFormFrom(tool: WorkflowTool): ToolForm {
  return {
    id: tool.id,
    name: tool.name,
    kind: tool.kind,
    description: tool.description ?? "",
    url: tool.url ?? "",
    inputSchema: JSON.stringify(tool.inputSchema ?? {}, null, 2),
    config: JSON.stringify(tool.config ?? {}, null, 2),
    requiredGrants: (tool.requiredGrants ?? []).join(", "),
    requiresApproval: tool.requiresApproval === true,
    timeoutMs: tool.timeoutMs !== undefined ? String(tool.timeoutMs) : "",
    credentials: "{}",
    removedCredentials: "",
  };
}

function ToolsPanel({ canEdit }: { canEdit: boolean }) {
  const { client, sourceKey, epoch } = useWorkflow();
  const query = useQuery(["settings-tools", sourceKey, epoch], (signal) => client.listTools(signal));
  const action = useAction();
  const tools = query.data ?? [];
  const [form, setForm] = useState<ToolForm | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<WorkflowTool | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  function alertError(error: unknown) {
    setLocalError(formatError(error));
  }

  const openNew = () => {
    setLocalError(null);
    action.clear();
    setForm(emptyToolForm());
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!form) return;
    let input: Record<string, unknown>;
    try {
      const credentials = parseObject(form.credentials, "Credentials");
      const body: Record<string, unknown> = {
        name: form.name.trim(),
        kind: form.kind,
        description: form.description.trim(),
        url: form.url.trim(),
        inputSchema: parseObject(form.inputSchema, "Input schema"),
        config: parseObject(form.config, "Config"),
        requiredGrants: form.requiredGrants.split(",").map((item) => item.trim()).filter(Boolean),
        requiresApproval: form.requiresApproval,
        ...(form.timeoutMs.trim() ? { timeoutMs: Number(form.timeoutMs) } : {}),
        ...(Object.keys(credentials).length > 0 ? { credentials } : {}),
      };
      if (form.id) {
        const removed = form.removedCredentials.split(",").map((item) => item.trim()).filter(Boolean);
        if (removed.length > 0) body.removedCredentials = removed;
      }
      input = body;
    } catch (error) {
      action.clear();
      setForm({ ...form });
      return void alertError(error);
    }
    const result = form.id
      ? await action.run(() => client.updateTool(form.id, input), "Tool config updated.")
      : await action.run(() => client.createTool(input), "Tool config created.");
    if (result) {
      setForm(null);
      query.reload();
    }
  };

  const remove = async () => {
    if (!deleteTarget) return;
    const ok = await action.run(async () => {
      await client.deleteTool(deleteTarget.id);
      return true;
    }, "Tool config deleted.");
    if (ok) {
      setDeleteTarget(null);
      query.reload();
    }
  };

  return (
    <section className="panel stack">
      <div className="panel-head">
        <h2>
          Custom tools
          {tools.length > 0 ? <span className="muted small"> ({tools.length})</span> : null}
        </h2>
        <div className="chip-row" style={{ margin: 0 }}>
          {canEdit && tools.length > 0 ? (
            <Button variant="default" size="sm" type="button" onClick={openNew}>
              New tool
            </Button>
          ) : null}
          <Button variant="outline" size="sm" type="button" onClick={query.reload}>
            Refresh
          </Button>
        </div>
      </div>
      <ActionFeedback error={action.error} notice={action.notice} />
      <ErrorBanner error={query.error} onRetry={query.reload} />
      {query.loading && tools.length === 0 ? <Loading label="Loading tools…" /> : null}
      {!query.loading && tools.length === 0 && !query.error ? (
        <EmptyState title="No tools yet">
          {canEdit ? (
            <div className="empty-actions">
              <Button type="button" onClick={openNew}>
                New tool
              </Button>
            </div>
          ) : null}
        </EmptyState>
      ) : null}
      {tools.length > 0 ? (
        <Table className="data-table">
          <TableHeader>
            <TableRow>
              <TableHead>Tool</TableHead>
              <TableHead>Kind</TableHead>
              <TableHead>Config / URL</TableHead>
              <TableHead>Credentials</TableHead>
              <TableHead>Updated</TableHead>
              <TableHead>Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {tools.map((tool) => (
              <TableRow key={tool.id}>
                <TableCell>
                  <strong>{tool.name}</strong>
                  <div className="muted small">
                    <code>{tool.id}</code> {tool.description ? `· ${tool.description}` : ""}
                  </div>
                </TableCell>
                <TableCell>
                  <span className="chip">{tool.kind}</span>
                  {tool.requiresApproval ? <div className="muted small">approval required</div> : null}
                </TableCell>
                <TableCell>
                  {tool.url ? <code className="small">{tool.url}</code> : <span className="muted">—</span>}
                  <Disclosure className="run-log" summaryClassName="muted small" summary={<>Schema &amp; config</>}>
                    <JsonPreview value={{ inputSchema: tool.inputSchema, config: tool.config }} />
                  </Disclosure>
                </TableCell>
                <TableCell>
                  {tool.credentialNames.length === 0 ? (
                    <span className="muted">none</span>
                  ) : (
                    tool.credentialNames.map((name) => (
                      <div key={name} className="small">
                        <code>{name}</code> {tool.maskedCredentials[name] ?? "••••"}
                      </div>
                    ))
                  )}
                </TableCell>
                <TableCell>{formatDate(tool.updatedAt)}</TableCell>
                <TableCell>
                  {canEdit ? (
                    <div className="chip-row" style={{ margin: 0 }}>
                      <Button
                        variant="ghost"
                        size="sm"
                        type="button"
                        onClick={() => {
                          action.clear();
                          setLocalError(null);
                          setForm(toolFormFrom(tool));
                        }}
                      >
                        Edit
                      </Button>
                      <Button variant="destructive" size="sm" type="button" onClick={() => setDeleteTarget(tool)}>
                        Delete
                      </Button>
                    </div>
                  ) : null}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : null}

      {form ? (
        <Modal title={form.id ? `Edit tool ${form.name || form.id}` : "New tool config"} onClose={() => setForm(null)} wide>
          <form className="stack" onSubmit={save}>
            {localError ? <Notice tone="error">{localError}</Notice> : null}
            <ActionFeedback error={action.error} />
            <div className="field-row">
              <Label className="field field-grow">
                <span>Tool name</span>
                <Input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} required maxLength={80} />
              </Label>
              <div className="field">
                <Label htmlFor="tool-kind">Kind</Label>
                <Select value={form.kind} onValueChange={(value) => setForm({ ...form, kind: value })}>
                  <SelectTrigger id="tool-kind" aria-label="Kind">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="custom">custom</SelectItem>
                    <SelectItem value="http">http</SelectItem>
                    <SelectItem value="mcp">mcp</SelectItem>
                    <SelectItem value="echo">echo</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <Label className="field">
                <span>Timeout (ms, optional)</span>
                <Input type="number" min={1} value={form.timeoutMs} onChange={(event) => setForm({ ...form, timeoutMs: event.target.value })} />
              </Label>
            </div>
            <div className="field-row">
              <Label className="field field-grow">
                <span>Description</span>
                <Input value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} />
              </Label>
              <Label className="field field-grow">
                <span>URL</span>
                <Input value={form.url} onChange={(event) => setForm({ ...form, url: event.target.value })} placeholder="https://tools.example.com/search" />
              </Label>
            </div>
            <div className="field-row">
              <Label className="field field-grow">
                <span>Required grants (comma-separated)</span>
                <Input value={form.requiredGrants} onChange={(event) => setForm({ ...form, requiredGrants: event.target.value })} />
              </Label>
              <div className="field-check">
                <Checkbox
                  id="tool-requires-approval"
                  checked={form.requiresApproval}
                  onCheckedChange={(checked) => setForm({ ...form, requiresApproval: checked === true })}
                />
                <Label htmlFor="tool-requires-approval">Requires approval</Label>
              </div>
            </div>
            <div className="field-row">
              <Label className="field field-grow">
                <span>Input schema JSON</span>
                <Textarea rows={5} className="mono" value={form.inputSchema} onChange={(event) => setForm({ ...form, inputSchema: event.target.value })} />
              </Label>
              <Label className="field field-grow">
                <span>Config template JSON</span>
                <Textarea rows={5} className="mono" value={form.config} onChange={(event) => setForm({ ...form, config: event.target.value })} />
              </Label>
            </div>
            <Label className="field">
              <span>Credentials JSON {form.id ? "(blank values preserve stored credentials)" : ""}</span>
              <Textarea
                rows={3}
                className="mono"
                value={form.credentials}
                onChange={(event) => setForm({ ...form, credentials: event.target.value })}
                placeholder='{"apiKey":"secret-value"}'
              />
            </Label>
            {form.id ? (
              <Label className="field">
                <span>Remove credential names (comma-separated)</span>
                <Input value={form.removedCredentials} onChange={(event) => setForm({ ...form, removedCredentials: event.target.value })} />
              </Label>
            ) : null}
            <div className="modal-actions">
              <Button variant="outline" type="button" onClick={() => setForm(null)}>
                Cancel
              </Button>
              <Button variant="default" type="submit" disabled={action.busy || !form.name.trim()}>
                {action.busy ? "Saving…" : form.id ? "Save tool" : "Create tool"}
              </Button>
            </div>
          </form>
        </Modal>
      ) : null}

      {deleteTarget ? (
        <ConfirmDialog
          title={`Delete tool ${deleteTarget.name}?`}
          confirmLabel="Delete tool"
          danger
          busy={action.busy}
          onCancel={() => setDeleteTarget(null)}
          onConfirm={() => void remove()}
        >
          This removes the tool definition and its encrypted credential vault from this workspace.
        </ConfirmDialog>
      ) : null}
    </section>
  );
}

/* --------------------------------------------------------------- web search */

function WebSearchPanel({ canEdit }: { canEdit: boolean }) {
  const { client, sourceKey, epoch } = useWorkflow();
  const query = useQuery(["settings-web-search", sourceKey, epoch], (signal) => client.webSearchSettings(signal));
  const action = useAction();
  const settings = query.data;
  const providers = settings?.providers ?? [];
  const [editing, setEditing] = useState<WorkflowWebSearchProvider | null>(null);
  const [apiKey, setApiKey] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [testResults, setTestResults] = useState<Record<string, Record<string, unknown>>>({});
  const [deleteTarget, setDeleteTarget] = useState<WorkflowWebSearchProvider | null>(null);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!editing) return;
    const result = await action.run(
      () => client.saveWebSearch(editing.id, { ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}), baseUrl: baseUrl.trim() }),
      "Web search credential saved.",
    );
    if (result) {
      setEditing(null);
      setApiKey("");
      setBaseUrl("");
      query.reload();
    }
  };

  const test = async (provider: WorkflowWebSearchProvider) => {
    const result = await action.run(() => client.testWebSearch(provider.id));
    if (result) setTestResults((current) => ({ ...current, [provider.id]: result }));
  };

  const remove = async () => {
    if (!deleteTarget) return;
    const ok = await action.run(async () => {
      await client.deleteWebSearch(deleteTarget.id);
      return true;
    }, "Web search credential deleted.");
    if (ok) {
      setDeleteTarget(null);
      query.reload();
    }
  };

  return (
    <section className="panel stack">
      <div className="panel-head">
        <h2>
          Web search
          {providers.length > 0 ? <span className="muted small"> ({providers.length})</span> : null}
        </h2>
        <Button variant="outline" size="sm" type="button" onClick={query.reload}>
          Refresh
        </Button>
      </div>
      <ActionFeedback error={action.error} notice={action.notice} />
      <ErrorBanner error={query.error} onRetry={query.reload} />
      {query.loading && !settings ? <Loading label="Loading web search settings…" /> : null}
      {settings && !settings.secretsConfigured ? (
        <Notice tone="warning">The secrets vault is not configured on this deployment. Configure server secret storage before saving search keys.</Notice>
      ) : null}
      {settings && providers.length === 0 ? <EmptyState title="No web search providers" /> : null}
      {providers.length > 0 ? (
        <Table className="data-table">
          <TableHeader>
            <TableRow>
              <TableHead>Provider</TableHead>
              <TableHead>API key</TableHead>
              <TableHead>Base URL</TableHead>
              <TableHead>Test</TableHead>
              <TableHead>Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {providers.map((provider) => {
              const testResult = testResults[provider.id];
              return (
                <TableRow key={provider.id}>
                  <TableCell>
                    <strong>{provider.name}</strong> <span className="chip">{provider.id}</span>
                  </TableCell>
                  <TableCell>
                    {provider.hasApiKey ? (
                      <StatusPill status="configured" />
                    ) : (
                      <StatusPill status="missing" />
                    )}
                    {provider.maskedKey ? <div className="muted small"><code>{provider.maskedKey}</code></div> : null}
                  </TableCell>
                  <TableCell>{provider.baseUrl ? <code className="small">{provider.baseUrl}</code> : <span className="muted">default</span>}</TableCell>
                  <TableCell>
                    {testResult ? (
                      <span className="muted small">
                        {testResult.ok === true
                          ? `ok · ${String(testResult.resultCount ?? 0)} result(s) · ${String(testResult.latencyMs ?? 0)}ms`
                          : `failed · ${String(testResult.message ?? testResult.error ?? "")}`}
                      </span>
                    ) : (
                      <span className="muted">—</span>
                    )}
                  </TableCell>
                  <TableCell>
                    {canEdit ? (
                      <div className="chip-row" style={{ margin: 0 }}>
                        <Button
                          variant="outline"
                          size="sm"
                          type="button"
                          onClick={() => void test(provider)}
                          disabled={action.busy || !provider.hasApiKey}
                        >
                          Test
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          type="button"
                          onClick={() => {
                            action.clear();
                            setEditing(provider);
                            setApiKey("");
                            setBaseUrl(provider.baseUrl);
                          }}
                        >
                          Configure
                        </Button>
                        {provider.hasApiKey ? (
                          <Button variant="destructive" size="sm" type="button" onClick={() => setDeleteTarget(provider)}>
                            Delete
                          </Button>
                        ) : null}
                      </div>
                    ) : null}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      ) : null}

      {editing ? (
        <Modal title={`Configure ${editing.name}`} onClose={() => setEditing(null)}>
          <form className="stack" onSubmit={save}>
            <Label className="field">
              <span>API key {editing.hasApiKey ? "(leave blank to preserve stored key)" : ""}</span>
              <Input type="password" autoComplete="new-password" value={apiKey} onChange={(event) => setApiKey(event.target.value)} />
            </Label>
            <Label className="field">
              <span>Base URL (optional)</span>
              <Input value={baseUrl} onChange={(event) => setBaseUrl(event.target.value)} placeholder={editing.defaultBaseUrl} />
            </Label>
            <ActionFeedback error={action.error} />
            <div className="modal-actions">
              <Button variant="outline" type="button" onClick={() => setEditing(null)}>
                Cancel
              </Button>
              <Button variant="default" type="submit" disabled={action.busy || (!editing.hasApiKey && !apiKey.trim())}>
                {action.busy ? "Saving…" : "Save web search"}
              </Button>
            </div>
          </form>
        </Modal>
      ) : null}

      {deleteTarget ? (
        <ConfirmDialog
          title={`Delete ${deleteTarget.name} credential?`}
          confirmLabel="Delete credential"
          danger
          busy={action.busy}
          onCancel={() => setDeleteTarget(null)}
          onConfirm={() => void remove()}
        >
          This removes the encrypted API key for {deleteTarget.name} from this workspace. Existing profiles referencing it will need another key.
        </ConfirmDialog>
      ) : null}
    </section>
  );
}

/* ---------------------------------------------------------------------- mcp */

interface McpForm {
  id: string;
  name: string;
  serverUrl: string;
  transport: string;
  authType: string;
  token: string;
  includeTools: string;
  risk: string;
}

function emptyMcpForm(): McpForm {
  return { id: "", name: "", serverUrl: "", transport: "streamable_http", authType: "none", token: "", includeTools: "", risk: "" };
}

function McpPanel({ canEdit }: { canEdit: boolean }) {
  const { client, sourceKey, epoch } = useWorkflow();
  const query = useQuery(["settings-mcp", sourceKey, epoch], (signal) => client.listMcpConnections(signal));
  const action = useAction();
  const connections = query.data ?? [];
  const [form, setForm] = useState<McpForm | null>(null);
  const [formTab, setFormTab] = useState<"token" | "oauth">("token");
  const [addOauth, setAddOauth] = useState({ name: "", serverUrl: "" });
  const [oauthForm, setOauthForm] = useState<{ name: string; serverUrl: string; configId?: string } | null>(null);
  const [oauthFlow, setOauthFlow] = useState<{ authorizationUrl: string; name: string } | null>(null);
  const [testResults, setTestResults] = useState<Record<string, Record<string, unknown>>>({});
  const [deleteTarget, setDeleteTarget] = useState<WorkflowMcpConnection | null>(null);

  const openNew = () => {
    action.clear();
    setForm(emptyMcpForm());
    setFormTab("token");
    setAddOauth({ name: "", serverUrl: "" });
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!form) return;
    const body: Record<string, unknown> = {
      name: form.name.trim(),
      serverUrl: form.serverUrl.trim(),
      transport: form.transport,
      authType: form.authType,
      includeTools: form.includeTools.split(",").map((item) => item.trim()).filter(Boolean),
      risk: form.risk.trim(),
      ...(form.token.trim() ? { token: form.token.trim() } : {}),
    };
    const result = form.id
      ? await action.run(() => client.updateMcpConnection(form.id, body), "MCP connection updated.")
      : await action.run(() => client.createMcpConnection(body), "MCP connection created.");
    if (result) {
      setForm(null);
      query.reload();
    }
  };

  const requestOauth = async (input: { name: string; serverUrl: string; configId?: string }) => {
    const result = await action.run(
      () =>
        client.startMcpOauth({
          name: input.name.trim(),
          serverUrl: input.serverUrl.trim(),
          ...(input.configId ? { configId: input.configId } : {}),
        }),
      "MCP OAuth started. Complete sign-in in the opened page, then refresh.",
    );
    if (result) {
      setOauthFlow({
        authorizationUrl: String(result.authorizationUrl ?? ""),
        name: String(result.name ?? input.name),
      });
      query.reload();
      return true;
    }
    return false;
  };

  const startReconnectOauth = async (event: FormEvent) => {
    event.preventDefault();
    if (!oauthForm) return;
    const ok = await requestOauth(oauthForm);
    if (ok) setOauthForm(null);
  };

  const startAddOauth = async (event: FormEvent) => {
    event.preventDefault();
    const ok = await requestOauth(addOauth);
    if (ok) {
      setForm(null);
      setAddOauth({ name: "", serverUrl: "" });
    }
  };

  const test = async (connection: WorkflowMcpConnection) => {
    const result = await action.run(() => client.testMcpConnection(connection.id));
    if (result) setTestResults((current) => ({ ...current, [connection.id]: result }));
  };

  const remove = async () => {
    if (!deleteTarget) return;
    const ok = await action.run(async () => {
      await client.deleteMcpConnection(deleteTarget.id);
      return true;
    }, "MCP connection deleted.");
    if (ok) {
      setDeleteTarget(null);
      query.reload();
    }
  };

  const tokenForm = form ? (
    <form className="stack" onSubmit={save}>
      <div className="field-row">
        <Label className="field field-grow">
          <span>Name</span>
          <Input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} required />
        </Label>
        <Label className="field field-grow">
          <span>Server URL</span>
          <Input
            value={form.serverUrl}
            onChange={(event) => setForm({ ...form, serverUrl: event.target.value })}
            placeholder="https://mcp.example.com/mcp"
            required
          />
        </Label>
      </div>
      <div className="field-row">
        <div className="field">
          <Label htmlFor="mcp-transport">Transport</Label>
          <Select value={form.transport} onValueChange={(value) => setForm({ ...form, transport: value })}>
            <SelectTrigger id="mcp-transport" aria-label="Transport">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="streamable_http">streamable_http</SelectItem>
              <SelectItem value="sse">sse</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="field">
          <Label htmlFor="mcp-auth-type">Auth type</Label>
          <Select value={form.authType} onValueChange={(value) => setForm({ ...form, authType: value })}>
            <SelectTrigger id="mcp-auth-type" aria-label="Auth type">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">none</SelectItem>
              <SelectItem value="bearer">bearer token</SelectItem>
              <SelectItem value="oauth">OAuth (use OAuth flow for new sign-in)</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="field">
          <Label htmlFor="mcp-risk">Risk</Label>
          <Select
            value={form.risk || ANY_FILTER}
            onValueChange={(value) => setForm({ ...form, risk: value === ANY_FILTER ? "" : value })}
          >
            <SelectTrigger id="mcp-risk" aria-label="Risk">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ANY_FILTER}>unspecified</SelectItem>
              <SelectItem value="low">low</SelectItem>
              <SelectItem value="medium">medium</SelectItem>
              <SelectItem value="high">high</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>
      <Label className="field">
        <span>Token / API key {form.id ? "(leave blank to preserve stored token)" : ""}</span>
        <Input type="password" autoComplete="new-password" value={form.token} onChange={(event) => setForm({ ...form, token: event.target.value })} />
      </Label>
      <Label className="field">
        <span>Include tools (comma-separated, optional)</span>
        <Input value={form.includeTools} onChange={(event) => setForm({ ...form, includeTools: event.target.value })} />
      </Label>
      <ActionFeedback error={action.error} />
      <div className="modal-actions">
        <Button variant="outline" type="button" onClick={() => setForm(null)}>
          Cancel
        </Button>
        <Button variant="default" type="submit" disabled={action.busy || !form.name.trim() || !form.serverUrl.trim()}>
          {action.busy ? "Saving…" : form.id ? "Save MCP connection" : "Create MCP connection"}
        </Button>
      </div>
    </form>
  ) : null;

  return (
    <section className="panel stack">
      <div className="panel-head">
        <h2>
          MCP connections
          {connections.length > 0 ? <span className="muted small"> ({connections.length})</span> : null}
        </h2>
        <div className="chip-row" style={{ margin: 0 }}>
          {canEdit && connections.length > 0 ? (
            <Button variant="default" size="sm" type="button" onClick={openNew}>
              New MCP connection
            </Button>
          ) : null}
          <Button variant="outline" size="sm" type="button" onClick={query.reload}>
            Refresh
          </Button>
        </div>
      </div>
      <ActionFeedback error={action.error} notice={action.notice} />
      <ErrorBanner error={query.error} onRetry={query.reload} />
      {oauthFlow ? (
        <Notice tone="info">
          <strong>MCP OAuth sign-in for {oauthFlow.name}.</strong>{" "}
          <a href={oauthFlow.authorizationUrl} target="_blank" rel="noreferrer">
            Open authorization page
          </a>{" "}
          then refresh MCP connections.
        </Notice>
      ) : null}
      {query.loading && connections.length === 0 ? <Loading label="Loading MCP connections…" /> : null}
      {!query.loading && connections.length === 0 && !query.error ? (
        <EmptyState title="No MCP connections yet">
          {canEdit ? (
            <div className="empty-actions">
              <Button type="button" onClick={openNew}>
                New MCP connection
              </Button>
            </div>
          ) : null}
        </EmptyState>
      ) : null}
      {connections.length > 0 ? (
        <Table className="data-table">
          <TableHeader>
            <TableRow>
              <TableHead>MCP connection</TableHead>
              <TableHead>Transport</TableHead>
              <TableHead>Auth</TableHead>
              <TableHead>Probe</TableHead>
              <TableHead>Updated</TableHead>
              <TableHead>Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {connections.map((connection) => {
              const testResult = testResults[connection.id];
              return (
                <TableRow key={connection.id}>
                  <TableCell>
                    <strong>{connection.name}</strong>
                    <div className="muted small"><code>{connection.serverUrl}</code></div>
                    {connection.includeTools?.length ? (
                      <div className="muted small">tools: {connection.includeTools.join(", ")}</div>
                    ) : null}
                  </TableCell>
                  <TableCell>{connection.transport}</TableCell>
                  <TableCell>
                    <span className="chip">{connection.authType}</span>
                    {connection.hasToken ? (
                      <div className="muted small">token <code>{connection.maskedToken ?? "••••"}</code></div>
                    ) : connection.authType === "oauth" ? (
                      <div className="muted small">sign-in required</div>
                    ) : null}
                  </TableCell>
                  <TableCell>
                    {testResult ? (
                      <span className="muted small">
                        {testResult.ok === true
                          ? `ok · ${String(testResult.toolCount ?? 0)} tool(s): ${(Array.isArray(testResult.tools) ? testResult.tools : []).join(", ")}`
                          : `failed · ${String(testResult.message ?? testResult.error ?? "")}`}
                      </span>
                    ) : (
                      <span className="muted">—</span>
                    )}
                  </TableCell>
                  <TableCell>{formatDate(connection.updatedAt)}</TableCell>
                  <TableCell>
                    {canEdit ? (
                      <div className="chip-row" style={{ margin: 0 }}>
                        <Button variant="outline" size="sm" type="button" onClick={() => void test(connection)} disabled={action.busy}>
                          Test
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          type="button"
                          onClick={() => {
                            action.clear();
                            setFormTab("token");
                            setForm({
                              id: connection.id,
                              name: connection.name,
                              serverUrl: connection.serverUrl,
                              transport: connection.transport,
                              authType: connection.authType,
                              token: "",
                              includeTools: (connection.includeTools ?? []).join(", "),
                              risk: connection.risk ?? "",
                            });
                          }}
                        >
                          Edit
                        </Button>
                        {connection.authType === "oauth" ? (
                          <Button
                            variant="ghost"
                            size="sm"
                            type="button"
                            onClick={() => {
                              action.clear();
                              setOauthForm({ name: connection.name, serverUrl: connection.serverUrl, configId: connection.id });
                            }}
                          >
                            Reconnect OAuth
                          </Button>
                        ) : null}
                        <Button variant="destructive" size="sm" type="button" onClick={() => setDeleteTarget(connection)}>
                          Delete
                        </Button>
                      </div>
                    ) : null}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      ) : null}

      {form ? (
        <Modal title={form.id ? `Edit MCP connection ${form.name || form.id}` : "New MCP connection"} onClose={() => setForm(null)} wide>
          {form.id ? (
            tokenForm
          ) : (
            <Tabs value={formTab} onValueChange={(value) => setFormTab(value as "token" | "oauth")}>
              <TabsList aria-label="MCP connection method">
                <TabsTrigger value="token">API key / token</TabsTrigger>
                <TabsTrigger value="oauth">OAuth</TabsTrigger>
              </TabsList>
              <TabsContent value="token">{tokenForm}</TabsContent>
              <TabsContent value="oauth">
                <form className="stack" onSubmit={startAddOauth}>
                  <Label className="field">
                    <span>Connection name</span>
                    <Input value={addOauth.name} onChange={(event) => setAddOauth({ ...addOauth, name: event.target.value })} required />
                  </Label>
                  <Label className="field">
                    <span>MCP server URL</span>
                    <Input
                      value={addOauth.serverUrl}
                      onChange={(event) => setAddOauth({ ...addOauth, serverUrl: event.target.value })}
                      placeholder="https://mcp.example.com/mcp"
                      required
                    />
                  </Label>
                  <ActionFeedback error={action.error} />
                  <div className="modal-actions">
                    <Button variant="outline" type="button" onClick={() => setForm(null)}>
                      Cancel
                    </Button>
                    <Button variant="default" type="submit" disabled={action.busy || !addOauth.name.trim() || !addOauth.serverUrl.trim()}>
                      {action.busy ? "Discovering…" : "Start OAuth"}
                    </Button>
                  </div>
                </form>
              </TabsContent>
            </Tabs>
          )}
        </Modal>
      ) : null}

      {oauthForm ? (
        <Modal title="Connect MCP with OAuth" onClose={() => setOauthForm(null)}>
          <form className="stack" onSubmit={startReconnectOauth}>
            <Label className="field">
              <span>Connection name</span>
              <Input value={oauthForm.name} onChange={(event) => setOauthForm({ ...oauthForm, name: event.target.value })} required />
            </Label>
            <Label className="field">
              <span>MCP server URL</span>
              <Input
                value={oauthForm.serverUrl}
                onChange={(event) => setOauthForm({ ...oauthForm, serverUrl: event.target.value })}
                placeholder="https://mcp.example.com/mcp"
                required
              />
            </Label>
            <ActionFeedback error={action.error} />
            <div className="modal-actions">
              <Button variant="outline" type="button" onClick={() => setOauthForm(null)}>
                Cancel
              </Button>
              <Button variant="default" type="submit" disabled={action.busy || !oauthForm.name.trim() || !oauthForm.serverUrl.trim()}>
                {action.busy ? "Discovering…" : "Start OAuth"}
              </Button>
            </div>
          </form>
        </Modal>
      ) : null}

      {deleteTarget ? (
        <ConfirmDialog
          title={`Delete MCP connection ${deleteTarget.name}?`}
          confirmLabel="Delete MCP connection"
          danger
          busy={action.busy}
          onCancel={() => setDeleteTarget(null)}
          onConfirm={() => void remove()}
        >
          This removes the MCP server definition and any encrypted token from this workspace.
        </ConfirmDialog>
      ) : null}
    </section>
  );
}

export function IntegrationsPanel() {
  const { client, mode, sourceKey, epoch, canEdit } = useWorkflow();
  const isManaged = mode === "managed";
  const toolsQuery = useQuery(["settings-tools", sourceKey, epoch], (signal) => client.listTools(signal), isManaged);
  const mcpQuery = useQuery(["settings-mcp", sourceKey, epoch], (signal) => client.listMcpConnections(signal), isManaged);
  const webSearchQuery = useQuery(["settings-web-search", sourceKey, epoch], (signal) => client.webSearchSettings(signal), isManaged);
  const profilesQuery = useQuery(["settings-tools-profiles", sourceKey, epoch], (signal) => client.listProfiles({}, signal), isManaged);
  const overviewQuery = useQuery(["settings-tools-servers", sourceKey, epoch], (signal) => client.connectionsOverview(signal), isManaged);

  const tools = toolsQuery.data ?? [];
  const mcpConnections = mcpQuery.data ?? [];
  const configuredSearch = (webSearchQuery.data?.providers ?? []).filter((provider) => provider.hasApiKey);
  const agentServers = overviewQuery.data?.agentServers ?? [];
  const referencingProfiles = (profilesQuery.data ?? []).filter((profile) => {
    const draft = profile.draft ?? {};
    const toolConfigIds = Array.isArray(draft.toolConfigIds) ? draft.toolConfigIds : [];
    const mcpIds = Array.isArray(draft.mcpConnectionConfigIds) ? draft.mcpConnectionConfigIds : [];
    const builtinTools = Array.isArray(draft.builtinTools) ? draft.builtinTools : [];
    const usesSearch = Boolean(draft.webSearchProvider) || builtinTools.includes("web_search") || builtinTools.includes("web_fetch");
    return toolConfigIds.length > 0 || mcpIds.length > 0 || usesSearch;
  });
  const showMigrationReport = isManaged && (tools.length > 0 || mcpConnections.length > 0 || configuredSearch.length > 0 || agentServers.length > 0);

  return (
    <div className="stack">
      {isManaged ? (
        <section className="panel stack" data-testid="independent-runtime-tools-scope">
          <div className="panel-head">
            <h2>Independent runtime tools</h2>
          </div>
          <p className="muted small">
            Used by independent runtimes and legacy profile templates. Connected agents use tools managed on their Agent Server.
          </p>
          {showMigrationReport ? (
            <div className="stack" style={{ gap: 6 }}>
              <div className="chip-row" style={{ margin: 0 }}>
                <span className="chip">{tools.length} custom tool(s)</span>
                <span className="chip">{mcpConnections.length} MCP connection(s)</span>
                <span className="chip">{configuredSearch.length} web search key(s)</span>
                <span className="chip">{referencingProfiles.length} referencing profile(s)</span>
              </div>
              <p className="muted small">
                Existing workspace entries remain here until reconnected on the destination server. Credentials are never copied automatically.
              </p>
              {agentServers.length > 0 ? (
                <div className="chip-row" style={{ margin: 0 }}>
                  {agentServers.map((server) => {
                    const id = String(server.id ?? "");
                    const label = String(server.label ?? server.name ?? id);
                    const base = safeExternalUrl(server.baseUrl);
                    const href = base ? `${base.replace(/\/+$/, "")}/app/connections` : undefined;
                    return href ? (
                      <Button asChild key={id} variant="outline" size="sm">
                        <a href={href} target="_blank" rel="noopener noreferrer">
                          Manage on {label}
                        </a>
                      </Button>
                    ) : null;
                  })}
                </div>
              ) : null}
            </div>
          ) : null}
        </section>
      ) : null}
      {!canEdit ? (
        <Notice tone="info">Your role can inspect integration configuration but cannot change settings.</Notice>
      ) : null}
      <Tabs defaultValue="tools">
        <TabsList aria-label="Tools and integrations">
          <TabsTrigger value="tools">Custom tools</TabsTrigger>
          <TabsTrigger value="mcp">MCP</TabsTrigger>
          <TabsTrigger value="web-search">Web search</TabsTrigger>
        </TabsList>
        <TabsContent value="tools">
          <ToolsPanel canEdit={canEdit} />
        </TabsContent>
        <TabsContent value="mcp">
          <McpPanel canEdit={canEdit} />
        </TabsContent>
        <TabsContent value="web-search">
          <WebSearchPanel canEdit={canEdit} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
