import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { useWorkflow } from "../../state/workflow";
import { useQuery } from "../../lib/useQuery";
import type { JsonObject, WorkflowMcpConnection, WorkflowTool, WorkflowWebSearchProvider } from "../../lib/types";
import { EmptyState, ErrorBanner, formatDate, Loading, Modal, Notice, StatusPill } from "../../components/ui";
import { ActionFeedback, ConfirmDialog, PageIntro, useAction } from "../../components/workflow";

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

  const [localError, setLocalError] = useState<string | null>(null);
  function alertError(error: unknown) {
    setLocalError(formatError(error));
  }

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
        <h2>Tools</h2>
        <div className="chip-row" style={{ margin: 0 }}>
          {canEdit ? (
            <button
              type="button"
              className="btn btn-primary btn-small"
              onClick={() => {
                setLocalError(null);
                action.clear();
                setForm(emptyToolForm());
              }}
            >
              New tool
            </button>
          ) : null}
          <button type="button" className="btn btn-small" onClick={query.reload}>
            Refresh
          </button>
        </div>
      </div>
      <p className="muted small">
        Tool definitions and credential placeholders are persisted for this workspace. Credential values are write-only and masked after saving;
        they are substituted only in the execution host.
      </p>
      <ActionFeedback error={action.error} notice={action.notice} />
      <ErrorBanner error={query.error} onRetry={query.reload} />
      {query.loading && tools.length === 0 ? <Loading label="Loading tools…" /> : null}
      {!query.loading && tools.length === 0 ? (
        <EmptyState title="No tool configs yet">Create a tool definition with an optional encrypted credential vault.</EmptyState>
      ) : null}
      {tools.length > 0 ? (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Tool</th>
                <th>Kind</th>
                <th>Config / URL</th>
                <th>Credentials</th>
                <th>Updated</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {tools.map((tool) => (
                <tr key={tool.id}>
                  <td>
                    <strong>{tool.name}</strong>
                    <div className="muted small">
                      <code>{tool.id}</code> {tool.description ? `· ${tool.description}` : ""}
                    </div>
                  </td>
                  <td>
                    <span className="chip">{tool.kind}</span>
                    {tool.requiresApproval ? <div className="muted small">approval required</div> : null}
                  </td>
                  <td>
                    {tool.url ? <code className="small">{tool.url}</code> : <span className="muted">—</span>}
                    <details className="run-log">
                      <summary className="muted small">Schema &amp; config</summary>
                      <pre className="code-block">{JSON.stringify({ inputSchema: tool.inputSchema, config: tool.config }, null, 2)}</pre>
                    </details>
                  </td>
                  <td>
                    {tool.credentialNames.length === 0 ? (
                      <span className="muted">none</span>
                    ) : (
                      tool.credentialNames.map((name) => (
                        <div key={name} className="small">
                          <code>{name}</code> {tool.maskedCredentials[name] ?? "••••"}
                        </div>
                      ))
                    )}
                  </td>
                  <td>{formatDate(tool.updatedAt)}</td>
                  <td>
                    {canEdit ? (
                      <div className="chip-row" style={{ margin: 0 }}>
                        <button
                          type="button"
                          className="btn btn-small btn-ghost"
                          onClick={() => {
                            action.clear();
                            setLocalError(null);
                            setForm(toolFormFrom(tool));
                          }}
                        >
                          Edit
                        </button>
                        <button type="button" className="btn btn-small btn-danger" onClick={() => setDeleteTarget(tool)}>
                          Delete
                        </button>
                      </div>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {form ? (
        <Modal title={form.id ? `Edit tool ${form.name || form.id}` : "New tool config"} onClose={() => setForm(null)} wide>
          <form className="stack" onSubmit={save}>
            {localError ? <Notice tone="error">{localError}</Notice> : null}
            <div className="field-row">
              <label className="field field-grow">
                <span>Tool name</span>
                <input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} required maxLength={80} />
              </label>
              <label className="field">
                <span>Kind</span>
                <select value={form.kind} onChange={(event) => setForm({ ...form, kind: event.target.value })}>
                  <option value="custom">custom</option>
                  <option value="http">http</option>
                  <option value="mcp">mcp</option>
                  <option value="echo">echo</option>
                </select>
              </label>
              <label className="field">
                <span>Timeout (ms, optional)</span>
                <input type="number" min={1} value={form.timeoutMs} onChange={(event) => setForm({ ...form, timeoutMs: event.target.value })} />
              </label>
            </div>
            <div className="field-row">
              <label className="field field-grow">
                <span>Description</span>
                <input value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} />
              </label>
              <label className="field field-grow">
                <span>URL</span>
                <input value={form.url} onChange={(event) => setForm({ ...form, url: event.target.value })} placeholder="https://tools.example.com/search" />
              </label>
            </div>
            <div className="field-row">
              <label className="field field-grow">
                <span>Required grants (comma-separated)</span>
                <input value={form.requiredGrants} onChange={(event) => setForm({ ...form, requiredGrants: event.target.value })} />
              </label>
              <label className="field-check">
                <input
                  type="checkbox"
                  checked={form.requiresApproval}
                  onChange={(event) => setForm({ ...form, requiresApproval: event.target.checked })}
                />
                <span>Requires approval</span>
              </label>
            </div>
            <div className="field-row">
              <label className="field field-grow">
                <span>Input schema JSON</span>
                <textarea rows={5} className="mono" value={form.inputSchema} onChange={(event) => setForm({ ...form, inputSchema: event.target.value })} />
              </label>
              <label className="field field-grow">
                <span>Config template JSON</span>
                <textarea rows={5} className="mono" value={form.config} onChange={(event) => setForm({ ...form, config: event.target.value })} />
              </label>
            </div>
            <label className="field">
              <span>Credentials JSON {form.id ? "(blank values preserve stored credentials)" : ""}</span>
              <textarea
                rows={3}
                className="mono"
                value={form.credentials}
                onChange={(event) => setForm({ ...form, credentials: event.target.value })}
                placeholder='{"apiKey":"secret-value"}'
              />
            </label>
            {form.id ? (
              <label className="field">
                <span>Remove credential names (comma-separated)</span>
                <input value={form.removedCredentials} onChange={(event) => setForm({ ...form, removedCredentials: event.target.value })} />
              </label>
            ) : null}
            <div className="page-actions">
              <button type="button" className="btn" onClick={() => setForm(null)}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={action.busy || !form.name.trim()}>
                {action.busy ? "Saving…" : form.id ? "Save tool" : "Create tool"}
              </button>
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
        <h2>Web search</h2>
        <button type="button" className="btn btn-small" onClick={query.reload}>
          Refresh
        </button>
      </div>
      <p className="muted small">
        Provider search keys are encrypted at rest and write-only. Test requests execute from the server against the configured provider endpoint.
      </p>
      <ActionFeedback error={action.error} notice={action.notice} />
      <ErrorBanner error={query.error} onRetry={query.reload} />
      {query.loading && !settings ? <Loading label="Loading web search settings…" /> : null}
      {settings && !settings.secretsConfigured ? (
        <Notice tone="warning">The secrets vault is not configured on this deployment. Configure server secret storage before saving search keys.</Notice>
      ) : null}
      {providers.length > 0 ? (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Provider</th>
                <th>API key</th>
                <th>Base URL</th>
                <th>Test</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {providers.map((provider) => {
                const testResult = testResults[provider.id];
                return (
                  <tr key={provider.id}>
                    <td>
                      <strong>{provider.name}</strong> <span className="chip">{provider.id}</span>
                    </td>
                    <td>
                      {provider.hasApiKey ? (
                        <StatusPill status="configured" />
                      ) : (
                        <StatusPill status="missing" />
                      )}
                      {provider.maskedKey ? <div className="muted small"><code>{provider.maskedKey}</code></div> : null}
                    </td>
                    <td>{provider.baseUrl ? <code className="small">{provider.baseUrl}</code> : <span className="muted">default</span>}</td>
                    <td>
                      {testResult ? (
                        <span className="muted small">
                          {testResult.ok === true
                            ? `ok · ${String(testResult.resultCount ?? 0)} result(s) · ${String(testResult.latencyMs ?? 0)}ms`
                            : `failed · ${String(testResult.message ?? testResult.error ?? "")}`}
                        </span>
                      ) : (
                        <span className="muted">—</span>
                      )}
                    </td>
                    <td>
                      {canEdit ? (
                        <div className="chip-row" style={{ margin: 0 }}>
                          <button
                            type="button"
                            className="btn btn-small"
                            onClick={() => void test(provider)}
                            disabled={action.busy || !provider.hasApiKey}
                          >
                            Test
                          </button>
                          <button
                            type="button"
                            className="btn btn-small btn-ghost"
                            onClick={() => {
                              action.clear();
                              setEditing(provider);
                              setApiKey("");
                              setBaseUrl(provider.baseUrl);
                            }}
                          >
                            Configure
                          </button>
                          {provider.hasApiKey ? (
                            <button type="button" className="btn btn-small btn-danger" onClick={() => setDeleteTarget(provider)}>
                              Delete
                            </button>
                          ) : null}
                        </div>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}

      {editing ? (
        <Modal title={`Configure ${editing.name}`} onClose={() => setEditing(null)}>
          <form className="stack" onSubmit={save}>
            <label className="field">
              <span>API key {editing.hasApiKey ? "(leave blank to preserve stored key)" : ""}</span>
              <input type="password" autoComplete="new-password" value={apiKey} onChange={(event) => setApiKey(event.target.value)} />
            </label>
            <label className="field">
              <span>Base URL (optional)</span>
              <input value={baseUrl} onChange={(event) => setBaseUrl(event.target.value)} placeholder={editing.defaultBaseUrl} />
            </label>
            <ActionFeedback error={action.error} />
            <div className="page-actions">
              <button type="button" className="btn" onClick={() => setEditing(null)}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={action.busy || (!editing.hasApiKey && !apiKey.trim())}>
                {action.busy ? "Saving…" : "Save web search"}
              </button>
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
  const [oauthForm, setOauthForm] = useState<{ name: string; serverUrl: string; configId?: string } | null>(null);
  const [oauthFlow, setOauthFlow] = useState<{ authorizationUrl: string; name: string } | null>(null);
  const [testResults, setTestResults] = useState<Record<string, Record<string, unknown>>>({});
  const [deleteTarget, setDeleteTarget] = useState<WorkflowMcpConnection | null>(null);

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

  const startOauth = async (event: FormEvent) => {
    event.preventDefault();
    if (!oauthForm) return;
    const result = await action.run(
      () =>
        client.startMcpOauth({
          name: oauthForm.name.trim(),
          serverUrl: oauthForm.serverUrl.trim(),
          ...(oauthForm.configId ? { configId: oauthForm.configId } : {}),
        }),
      "MCP OAuth started. Complete sign-in in the opened page, then refresh.",
    );
    if (result) {
      setOauthFlow({
        authorizationUrl: String(result.authorizationUrl ?? ""),
        name: String(result.name ?? oauthForm.name),
      });
      setOauthForm(null);
      query.reload();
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

  return (
    <section className="panel stack">
      <div className="panel-head">
        <h2>MCP connections</h2>
        <div className="chip-row" style={{ margin: 0 }}>
          {canEdit ? (
            <>
              <button
                type="button"
                className="btn btn-small"
                onClick={() => {
                  action.clear();
                  setOauthForm({ name: "", serverUrl: "" });
                }}
              >
                Connect with OAuth
              </button>
              <button
                type="button"
                className="btn btn-primary btn-small"
                onClick={() => {
                  action.clear();
                  setForm(emptyMcpForm());
                }}
              >
                New MCP connection
              </button>
            </>
          ) : null}
          <button type="button" className="btn btn-small" onClick={query.reload}>
            Refresh
          </button>
        </div>
      </div>
      <p className="muted small">
        MCP server definitions and tokens are persisted with encrypted credential storage. Test performs a real initialize + tools/list probe from the
        server. OAuth connections discover protected-resource metadata, register a client and complete PKCE sign-in.
      </p>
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
      {!query.loading && connections.length === 0 ? (
        <EmptyState title="No MCP connections yet">Add an MCP server with an API key/bearer token, or connect with OAuth.</EmptyState>
      ) : null}
      {connections.length > 0 ? (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>MCP connection</th>
                <th>Transport</th>
                <th>Auth</th>
                <th>Probe</th>
                <th>Updated</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {connections.map((connection) => {
                const testResult = testResults[connection.id];
                return (
                  <tr key={connection.id}>
                    <td>
                      <strong>{connection.name}</strong>
                      <div className="muted small"><code>{connection.serverUrl}</code></div>
                      {connection.includeTools?.length ? (
                        <div className="muted small">tools: {connection.includeTools.join(", ")}</div>
                      ) : null}
                    </td>
                    <td>{connection.transport}</td>
                    <td>
                      <span className="chip">{connection.authType}</span>
                      {connection.hasToken ? (
                        <div className="muted small">token <code>{connection.maskedToken ?? "••••"}</code></div>
                      ) : connection.authType === "oauth" ? (
                        <div className="muted small">sign-in required</div>
                      ) : null}
                    </td>
                    <td>
                      {testResult ? (
                        <span className="muted small">
                          {testResult.ok === true
                            ? `ok · ${String(testResult.toolCount ?? 0)} tool(s): ${(Array.isArray(testResult.tools) ? testResult.tools : []).join(", ")}`
                            : `failed · ${String(testResult.message ?? testResult.error ?? "")}`}
                        </span>
                      ) : (
                        <span className="muted">—</span>
                      )}
                    </td>
                    <td>{formatDate(connection.updatedAt)}</td>
                    <td>
                      {canEdit ? (
                        <div className="chip-row" style={{ margin: 0 }}>
                          <button type="button" className="btn btn-small" onClick={() => void test(connection)} disabled={action.busy}>
                            Test
                          </button>
                          <button
                            type="button"
                            className="btn btn-small btn-ghost"
                            onClick={() => {
                              action.clear();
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
                          </button>
                          {connection.authType === "oauth" ? (
                            <button
                              type="button"
                              className="btn btn-small btn-ghost"
                              onClick={() => {
                                action.clear();
                                setOauthForm({ name: connection.name, serverUrl: connection.serverUrl, configId: connection.id });
                              }}
                            >
                              Reconnect OAuth
                            </button>
                          ) : null}
                          <button type="button" className="btn btn-small btn-danger" onClick={() => setDeleteTarget(connection)}>
                            Delete
                          </button>
                        </div>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}

      {form ? (
        <Modal title={form.id ? `Edit MCP connection ${form.name || form.id}` : "New MCP connection"} onClose={() => setForm(null)} wide>
          <form className="stack" onSubmit={save}>
            <div className="field-row">
              <label className="field field-grow">
                <span>Name</span>
                <input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} required />
              </label>
              <label className="field field-grow">
                <span>Server URL</span>
                <input
                  value={form.serverUrl}
                  onChange={(event) => setForm({ ...form, serverUrl: event.target.value })}
                  placeholder="https://mcp.example.com/mcp"
                  required
                />
              </label>
            </div>
            <div className="field-row">
              <label className="field">
                <span>Transport</span>
                <select value={form.transport} onChange={(event) => setForm({ ...form, transport: event.target.value })}>
                  <option value="streamable_http">streamable_http</option>
                  <option value="sse">sse</option>
                </select>
              </label>
              <label className="field">
                <span>Auth type</span>
                <select value={form.authType} onChange={(event) => setForm({ ...form, authType: event.target.value })}>
                  <option value="none">none</option>
                  <option value="bearer">bearer token</option>
                  <option value="oauth">OAuth (use OAuth flow for new sign-in)</option>
                </select>
              </label>
              <label className="field">
                <span>Risk</span>
                <select value={form.risk} onChange={(event) => setForm({ ...form, risk: event.target.value })}>
                  <option value="">unspecified</option>
                  <option value="low">low</option>
                  <option value="medium">medium</option>
                  <option value="high">high</option>
                </select>
              </label>
            </div>
            <label className="field">
              <span>Token / API key {form.id ? "(leave blank to preserve stored token)" : ""}</span>
              <input type="password" autoComplete="new-password" value={form.token} onChange={(event) => setForm({ ...form, token: event.target.value })} />
            </label>
            <label className="field">
              <span>Include tools (comma-separated, optional)</span>
              <input value={form.includeTools} onChange={(event) => setForm({ ...form, includeTools: event.target.value })} />
            </label>
            <div className="page-actions">
              <button type="button" className="btn" onClick={() => setForm(null)}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={action.busy || !form.name.trim() || !form.serverUrl.trim()}>
                {action.busy ? "Saving…" : form.id ? "Save MCP connection" : "Create MCP connection"}
              </button>
            </div>
          </form>
        </Modal>
      ) : null}

      {oauthForm ? (
        <Modal title="Connect MCP with OAuth" onClose={() => setOauthForm(null)}>
          <form className="stack" onSubmit={startOauth}>
            <Notice tone="info">
              The server discovers OAuth protected-resource metadata, dynamically registers a client when supported, and returns an authorization URL
              with PKCE state.
            </Notice>
            <label className="field">
              <span>Connection name</span>
              <input value={oauthForm.name} onChange={(event) => setOauthForm({ ...oauthForm, name: event.target.value })} required />
            </label>
            <label className="field">
              <span>MCP server URL</span>
              <input
                value={oauthForm.serverUrl}
                onChange={(event) => setOauthForm({ ...oauthForm, serverUrl: event.target.value })}
                placeholder="https://mcp.example.com/mcp"
                required
              />
            </label>
            <div className="page-actions">
              <button type="button" className="btn" onClick={() => setOauthForm(null)}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={action.busy || !oauthForm.name.trim() || !oauthForm.serverUrl.trim()}>
                {action.busy ? "Discovering…" : "Start OAuth"}
              </button>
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
  const { mode, canEdit } = useWorkflow();
  return (
    <div className="stack">
      <PageIntro eyebrow="Settings" title="Tools, MCP & web search">
        {mode === "direct"
          ? "Configure tools, MCP connections and web search credentials on your self-hosted server. Secrets remain on that host."
          : "Configure encrypted tool credentials, MCP servers (including OAuth), and web search provider keys for this workspace."}
      </PageIntro>
      {!canEdit ? (
        <Notice tone="info">Your role can inspect integration configuration but cannot change settings.</Notice>
      ) : null}
      <div className="toolbar">
        <span className="muted small">
          Provider connections and agent-server OAuth live in Connections above. These settings feed profile preflight and execution hosts.
        </span>
        <Link to={mode === "direct" ? "/direct/connections" : "/connections"} className="btn btn-small btn-ghost">
          Back to connections
        </Link>
      </div>
      <ToolsPanel canEdit={canEdit} />
      <WebSearchPanel canEdit={canEdit} />
      <McpPanel canEdit={canEdit} />
    </div>
  );
}
