import { useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useSpectra } from "../state/session";
import { useWorkflow } from "../state/workflow";
import { errorMessage, managedApi } from "../lib/managed";
import { useQuery } from "../lib/useQuery";
import type { FixtureTargetConfig, HttpTargetConfig, JsonObject, WorkflowTarget, WorkflowTargetTestResult } from "../lib/types";
import { EmptyState, ErrorBanner, formatDate, Loading, Notice } from "../components/ui";
import { CapabilityBanner, ConfirmDialog } from "../components/workflow";

const RESERVED_HEADERS = /^(authorization|cookie|x-api-key)$/i;

export function targetSummary(target: WorkflowTarget): string {
  const config = target.config as Record<string, unknown>;
  if (target.kind === "fixture") {
    return `Deterministic sample fixture${config.variant ? ` · ${String(config.variant)} variant` : ""}`;
  }
  const url = String(config.url ?? config.baseUrl ?? target.path ?? "");
  if (target.kind === "http-json") {
    const method = String(config.method ?? (config.request as Record<string, unknown> | undefined)?.method ?? "POST");
    return `${method} ${url}${config.secretRef ? ` · secret ${String(config.secretRef)}` : config.hasApiKey ? " · server-stored API key" : ""}`;
  }
  if (target.kind === "codex" || target.kind === "opencode") {
    return `${target.kind === "codex" ? "Codex" : "OpenCode"} CLI · ${String(config.command ?? target.kind)}${config.version ? ` · pinned ${String(config.version)}` : ""}${config.model ? ` · model ${String(config.model)}` : ""}`;
  }
  if (target.kind === "nexus") {
    const agent = String(config.agentName ?? config.agentId ?? "agent");
    const revision = config.agentVersion !== undefined ? `v${String(config.agentVersion)}` : `revision ${String(config.versionId ?? "?").slice(0, 8)}`;
    return `Nexus · ${agent} · ${revision} · deployment ${String(config.deploymentId ?? "?").slice(0, 8)}${config.model ? ` · model ${String(config.model)}` : ""}`;
  }
  if (target.kind === "agent-server") {
    return `Agents server ${url}${config.agentId ? ` · agent ${String(config.agentId)}` : ""}`;
  }
  if (target.kind === "model-direct") {
    return `Model ${String(config.provider ?? "")}/${String(config.model ?? "")} ${url}`.trim();
  }
  if (target.kind === "cli-process") {
    return `Local command ${String(config.command ?? "")}${config.cwd ? ` · cwd ${String(config.cwd)}` : ""}`;
  }
  return `${target.kind}${url ? ` · ${url}` : ""}`;
}

function targetBase(mode: "managed" | "direct"): string {
  return mode === "direct" ? "/direct/targets" : "/targets";
}

function runBase(mode: "managed" | "direct"): string {
  return mode === "direct" ? "/direct" : "/runs";
}

function runTargetLink(mode: "managed" | "direct", target: WorkflowTarget): string {
  if (mode === "direct") {
    return `${runBase(mode)}?target=${encodeURIComponent(target.path ?? target.id)}`;
  }
  return `${runBase(mode)}?target=${encodeURIComponent(target.id)}`;
}

function adapterLabel(kind: string): string {
  if (kind === "fixture") return "sample fixture";
  if (kind === "http-json") return "HTTP JSON";
  if (kind === "agent-server") return "agent server";
  if (kind === "nexus") return "Nexus agent";
  if (kind === "model-direct") return "model direct";
  if (kind === "cli-process") return "local process";
  if (kind === "codex") return "Codex CLI";
  if (kind === "opencode") return "OpenCode CLI";
  return kind;
}

export function TargetsPage() {
  const { client, mode, sourceKey, epoch, canEdit } = useWorkflow();
  const base = targetBase(mode);
  const query = useQuery(["targets", sourceKey, epoch], (signal) => client.listTargets(signal));
  const policyQuery = useQuery(["target-policy", sourceKey, epoch], (signal) => client.targetPolicy(signal));
  const targets = query.data ?? [];
  const policy = policyQuery.data;

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <span className="eyebrow">Catalog</span>
          <h1>Targets</h1>
          <p className="muted">
            A target is the agent under test. Hosted run snapshots pin suite, target and policy versions and never contain secret values;
            direct targets resolve credentials on your self-hosted server only.
          </p>
        </div>
        {canEdit ? (
          <Link to={`${base}/new`} className="btn btn-primary">
            New target
          </Link>
        ) : null}
      </header>

      {mode === "managed" ? (
        <section className="policy-strip">
          <strong>Outbound policy</strong>
          <span>
            HTTPS required{policy?.allowHttpTargets ? " (HTTP allowed in this development deployment)" : ""} ·{" "}
            {policy?.allowPrivateTargets ? "private destinations allowed in this development deployment" : "private and link-local destinations blocked"} ·
            redirects blocked · bounded timeouts
          </span>
        </section>
      ) : (
        <section className="policy-strip">
          <strong>Direct target policy</strong>
          <span>
            Direct targets execute on your self-hosted server with its local network policy and credentials. Hosted workers never run local process
            targets; local CLI targets require an explicit trust confirmation on the server owner’s machine.
          </span>
        </section>
      )}
      <CapabilityBanner />
      <ErrorBanner error={query.error} onRetry={query.reload} />
      {query.loading && !query.data ? (
        <Loading />
      ) : targets.length === 0 ? (
        <EmptyState title="No targets yet">
          {mode === "direct"
            ? "Create a fixture, HTTP JSON, agent-server, model, or explicitly trusted local process target in your self-hosted workspace."
            : "Connect an HTTP JSON agent or add a deterministic fixture target."}
        </EmptyState>
      ) : (
        <div className="card-grid">
          {targets.map((target) => (
            <article key={target.id} className="item-card">
              <div className="item-card-head">
                <Link to={`${base}/${encodeURIComponent(target.id)}`}>
                  <strong>{target.name}</strong>
                </Link>
                <span className={`kind-badge kind-${target.kind}`}>{adapterLabel(target.kind)}</span>
              </div>
              <code className="target-url">{targetSummary(target)}</code>
              <div className="item-card-meta">
                {target.sample ? <span className="sample-badge">Sample</span> : null}
                {target.path ? <code className="small">{target.path}</code> : null}
                <span className="muted small">Updated {formatDate(target.updatedAt)}</span>
              </div>
              <div className="toolbar">
                <Link to={`${base}/${encodeURIComponent(target.id)}`} className="btn btn-small">
                  Details
                </Link>
                <Link to={runTargetLink(mode, target)} className="btn btn-small btn-ghost">
                  Use in run
                </Link>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

interface HeaderRow {
  key: string;
  value: string;
}

function SecretQuickCreate({
  workspaceId,
  secrets,
  onCreated,
}: {
  workspaceId: string;
  secrets: string[];
  onCreated: (name: string) => void;
}) {
  const [name, setName] = useState("");
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  const submit = async () => {
    if (!name.trim() || !value) {
      setNotice({ tone: "error", text: "Enter a secret name and value first." });
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      await managedApi.setSecret(workspaceId, name.trim(), value);
      setNotice({ tone: "success", text: `Secret "${name.trim()}" stored (write-only, encrypted).` });
      onCreated(name.trim());
      setName("");
      setValue("");
    } catch (caught) {
      setNotice({ tone: "error", text: errorMessage(caught) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="secret-box">
      <div>
        <strong>Workspace secret</strong>
        <p className="muted small">
          Value is encrypted at rest and never returned by the API or included in run snapshots.{" "}
          {secrets.length ? `Existing: ${secrets.join(", ")}.` : "No secrets stored yet."}
        </p>
      </div>
      {notice ? <Notice tone={notice.tone}>{notice.text}</Notice> : null}
      <div className="run-form run-form-inline">
        <label className="field">
          <span>Secret name</span>
          <input
            type="text"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="agent-api-key"
            pattern="[a-zA-Z0-9_.-]{1,80}"
          />
        </label>
        <label className="field">
          <span>Secret value</span>
          <input type="password" autoComplete="new-password" value={value} onChange={(event) => setValue(event.target.value)} />
        </label>
        <button type="button" className="btn btn-small" disabled={busy} onClick={submit}>
          {busy ? "Storing…" : "Store secret"}
        </button>
      </div>
    </div>
  );
}

function parseJsonObjectText(value: string, label: string): JsonObject {
  try {
    const parsed = JSON.parse(value) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("expected a JSON object");
    return parsed as JsonObject;
  } catch (error) {
    throw new Error(`${label} must be valid JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
}

function TargetForm({
  target,
  canEdit,
  onSaved,
  onDeleted,
}: {
  target: WorkflowTarget | null;
  canEdit: boolean;
  onSaved: (message: string, target: WorkflowTarget) => void;
  onDeleted: () => void;
}) {
  const { client, mode } = useWorkflow();
  const { activeWorkspace } = useSpectra();
  const workspaceId = activeWorkspace?.id ?? "";
  const navigate = useNavigate();
  const base = targetBase(mode);

  const secretsQuery = useQuery(
    ["target-secrets", workspaceId],
    (signal) => managedApi.secrets(workspaceId, signal),
    canEdit && mode === "managed",
  );
  const suitesQuery = useQuery(["target-suites", client.sourceKey], (signal) => client.listSuites(signal), mode === "direct" && Boolean(target));
  const secrets = (secretsQuery.data?.secrets ?? []).map((secret) => secret.name);
  const existingHttp = target?.kind === "http-json" ? (target.config as Record<string, unknown>) : null;
  const existingFixture = target?.kind === "fixture" ? (target.config as Record<string, unknown>) : null;
  const existingNexus = target?.kind === "nexus" ? (target.config as Record<string, unknown>) : null;
  const existingRuntime = target && (target.kind === "codex" || target.kind === "opencode") ? (target.config as Record<string, unknown>) : null;

  const [targetId, setTargetId] = useState(target?.id ?? "");
  const [name, setName] = useState(target?.name ?? "");
  const [kind, setKind] = useState(target?.kind ?? "http-json");
  const [variant, setVariant] = useState<"good" | "broken">(
    (existingFixture as Partial<FixtureTargetConfig> | undefined)?.variant === "broken" ? "broken" : "good",
  );
  const [url, setUrl] = useState(
    String((existingHttp as Partial<HttpTargetConfig> | null)?.url ?? existingHttp?.baseUrl ?? ""),
  );
  const [method, setMethod] = useState(String(existingHttp?.method ?? "POST"));
  const [requestTemplate, setRequestTemplate] = useState(
    String(
      existingHttp?.requestTemplate ??
        (existingHttp?.request ? JSON.stringify((existingHttp.request as Record<string, unknown>).bodyTemplate ?? {}, null, 2) : '{"message":"{{input}}"}'),
    ),
  );
  const [requestPath, setRequestPath] = useState(
    String((existingHttp?.request as Record<string, unknown> | undefined)?.path ?? "/"),
  );
  const [outputPath, setOutputPath] = useState(
    String(existingHttp?.outputPath ?? (existingHttp?.response as Record<string, unknown> | undefined)?.outputPath ?? "data.answer"),
  );
  const [secretRef, setSecretRef] = useState(String(existingHttp?.secretRef ?? ""));
  const [authHeader, setAuthHeader] = useState(String(existingHttp?.authHeader ?? "authorization"));
  const [authPrefix, setAuthPrefix] = useState(String(existingHttp?.authPrefix ?? "Bearer "));
  const [timeoutMs, setTimeoutMs] = useState(
    existingHttp?.timeoutMs ? String(existingHttp.timeoutMs) : existingNexus?.timeoutMs ? String(existingNexus.timeoutMs) : "",
  );
  const [connectionId, setConnectionId] = useState(String(existingNexus?.connectionId ?? ""));
  const [nexusAgentId, setNexusAgentId] = useState(String(existingNexus?.agentId ?? ""));
  const [nexusVersionId, setNexusVersionId] = useState(String(existingNexus?.versionId ?? ""));
  const [nexusDeploymentId, setNexusDeploymentId] = useState(String(existingNexus?.deploymentId ?? ""));
  const [nexusModel, setNexusModel] = useState(String(existingNexus?.model ?? ""));
  const [headers, setHeaders] = useState<HeaderRow[]>(
    Object.entries((existingHttp?.headers as Record<string, string> | undefined) ?? {}).map(([key, value]) => ({ key, value: String(value) })),
  );
  const [agentId, setAgentId] = useState(String(existingHttp?.agentId ?? ""));
  const [deploymentId, setDeploymentId] = useState(String(existingHttp?.deploymentId ?? ""));
  const [provider, setProvider] = useState(String(existingHttp?.provider ?? "openai"));
  const [model, setModel] = useState(String(existingHttp?.model ?? ""));
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [command, setCommand] = useState(String(existingRuntime?.command ?? existingHttp?.command ?? ""));
  const [version, setVersion] = useState(String(existingRuntime?.version ?? ""));
  const [argsText, setArgsText] = useState(JSON.stringify(Array.isArray(existingHttp?.args) ? existingHttp.args : []));
  const [cwd, setCwd] = useState(String(existingHttp?.cwd ?? ""));
  const [trustedCommand, setTrustedCommand] = useState(false);
  const [testSuiteId, setTestSuiteId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [testInput, setTestInput] = useState("Say hello to a customer.");
  const [testBusy, setTestBusy] = useState(false);
  const [testResult, setTestResult] = useState<WorkflowTargetTestResult | null>(null);
  const nexusConnectionsQuery = useQuery(
    ["target-nexus-connections", workspaceId, kind],
    (signal) => managedApi.connections(workspaceId, signal),
    mode === "managed" && kind === "nexus",
  );
  const nexusAgentsQuery = useQuery(
    ["target-nexus-agents", workspaceId, connectionId],
    (signal) => managedApi.connectionAgents(workspaceId, connectionId, signal),
    mode === "managed" && kind === "nexus" && Boolean(connectionId),
  );
  const nexusDetailQuery = useQuery(
    ["target-nexus-agent-detail", workspaceId, connectionId, nexusAgentId],
    (signal) => managedApi.agentServerAgentDetail(workspaceId, connectionId, nexusAgentId, signal),
    mode === "managed" && kind === "nexus" && Boolean(connectionId) && Boolean(nexusAgentId),
  );
  const agentServers = Array.isArray(nexusConnectionsQuery.data?.agentServers)
    ? (nexusConnectionsQuery.data.agentServers as Array<Record<string, unknown>>)
    : [];
  const nexusAgents = nexusAgentsQuery.data?.agents ?? [];
  const nexusVersions = nexusDetailQuery.data?.versions ?? [];
  const nexusDeployments = (nexusDetailQuery.data?.deployments ?? []).filter((deployment) => deployment.version_id === nexusVersionId);


  const addHeader = () => setHeaders((current) => [...current, { key: "", value: "" }]);
  const hasStoredApiKey = Boolean((target?.config as Record<string, unknown> | undefined)?.hasApiKey);

  const buildConfig = (): JsonObject => {
    const headerMap: Record<string, string> = {};
    for (const row of headers) {
      const key = row.key.trim();
      if (!key) continue;
      if (RESERVED_HEADERS.test(key)) throw new Error(`Header "${key}" is reserved; use an API key or secret reference instead`);
      headerMap[key] = row.value;
    }
    const parsedTimeout = timeoutMs.trim() ? Number(timeoutMs) : undefined;
    if (
      parsedTimeout !== undefined &&
      (!Number.isFinite(parsedTimeout) || parsedTimeout < 500 || parsedTimeout > (kind === "nexus" ? 300_000 : 60_000))
    ) {
      throw new Error(`Timeout must be between 500 and ${kind === "nexus" ? 300000 : 60000} ms`);
    }
    const runtimeCliConfig = (): JsonObject => ({
      command: command.trim() || kind,
      ...(version.trim() ? { version: version.trim() } : {}),
      ...(model.trim() ? { model: model.trim() } : {}),
      ...(parsedTimeout !== undefined ? { timeoutMs: parsedTimeout } : {}),
    });
    if (kind === "codex" || kind === "opencode") {
      if (parsedTimeout !== undefined && parsedTimeout > 300_000) throw new Error("Runtime timeout cannot exceed 300000 ms");
      return runtimeCliConfig();
    }
    if (mode === "managed") {
      if (kind === "fixture") return { variant };
      if (kind === "nexus") {
        if (!connectionId) throw new Error("Select a connected agent server");
        if (!nexusAgentId) throw new Error("Select a Nexus agent");
        if (!nexusVersionId) throw new Error("Select a published agent revision");
        const deployment = (nexusDetailQuery.data?.deployments ?? []).find(
          (entry) => entry.id === nexusDeploymentId && entry.version_id === nexusVersionId,
        );
        if (!deployment) throw new Error("Select a deployment matching the published revision. Deploy the revision or pick a deployed revision.");
        return {
          connectionId,
          agentId: nexusAgentId,
          versionId: nexusVersionId,
          deploymentId: deployment.id,
          ...(nexusModel.trim() ? { model: nexusModel.trim() } : {}),
          ...(parsedTimeout !== undefined ? { timeoutMs: parsedTimeout } : {}),
        };
      }
      return {
        url: url.trim(),
        method: method as "POST" | "PUT",
        ...(requestTemplate.trim() ? { requestTemplate } : {}),
        ...(outputPath.trim() ? { outputPath: outputPath.trim() } : {}),
        ...(Object.keys(headerMap).length ? { headers: headerMap } : {}),
        ...(secretRef ? { secretRef } : {}),
        ...(secretRef ? { authHeader: authHeader.trim() || "authorization", authPrefix } : {}),
        ...(parsedTimeout !== undefined ? { timeoutMs: parsedTimeout } : {}),
      };
    }
    const config: JsonObject = { ...(Object.keys(headerMap).length ? { headers: headerMap } : {}) };
    if (parsedTimeout !== undefined) config.timeoutMs = parsedTimeout;
    if (apiKeyInput.trim()) config.apiKey = apiKeyInput.trim();
    if (kind === "fixture") return config;
    if (kind === "http-json") {
      if (!url.trim()) throw new Error("Endpoint URL is required");
      const bodyTemplate = requestTemplate.trim()
        ? (() => {
            try {
              return JSON.parse(requestTemplate) as unknown;
            } catch {
              return requestTemplate;
            }
          })()
        : undefined;
      return {
        ...config,
        baseUrl: url.trim(),
        request: {
          method,
          ...(requestPath.trim() ? { path: requestPath.trim() } : {}),
          ...(bodyTemplate !== undefined ? { bodyTemplate } : {}),
        },
        ...(outputPath.trim() ? { response: { outputPath: outputPath.trim() } } : {}),
      };
    }
    if (kind === "agent-server") {
      if (!url.trim()) throw new Error("Agents server base URL is required");
      if (!agentId.trim()) throw new Error("Agent ID is required");
      return { ...config, baseUrl: url.trim(), agentId: agentId.trim(), ...(deploymentId.trim() ? { deploymentId: deploymentId.trim() } : {}) };
    }
    if (kind === "model-direct") {
      if (!url.trim()) throw new Error("Provider base URL is required");
      if (!model.trim()) throw new Error("Model is required");
      return { ...config, baseUrl: url.trim(), provider, model: model.trim() };
    }
    if (kind === "cli-process") {
      if (!command.trim()) throw new Error("Command is required");
      if (!trustedCommand && !target) throw new Error("Confirm that you trust this local command before saving a process target");
      let args: unknown;
      try {
        args = JSON.parse(argsText || "[]");
      } catch {
        throw new Error("Arguments must be a JSON string array");
      }
      if (!Array.isArray(args) || args.some((item) => typeof item !== "string")) {
        throw new Error("Arguments must be a JSON string array");
      }
      return {
        ...config,
        command: command.trim(),
        ...(args.length ? { args } : {}),
        ...(cwd.trim() ? { cwd: cwd.trim() } : {}),
      };
    }
    return config;
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const config = buildConfig();
      const saved = target
        ? await client.updateTarget(target.id, { name: name.trim(), kind, config })
        : await client.createTarget({ ...(targetId.trim() ? { id: targetId.trim() } : {}), name: name.trim(), kind, config });
      onSaved(target ? "Target updated." : "Target created. Run a quick test or submit a run.", saved);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  const runTest = async () => {
    if (!target) return;
    setTestBusy(true);
    setTestResult(null);
    try {
      if (mode === "direct") {
        const suites = suitesQuery.data ?? [];
        const suite = suites.find((item) => item.id === testSuiteId) ?? suites[0];
        if (!suite) {
          setTestResult({ ok: false, mode: "capability", message: "Add a suite before checking target capabilities.", blockers: ["No suite available"] });
          return;
        }
        setTestResult(await client.testTarget(target.id, { suiteId: suite.id }));
      } else {
        setTestResult(await client.testTarget(target.id, { input: testInput }));
      }
    } catch (caught) {
      setTestResult({ ok: false, error: "request_failed", message: errorMessage(caught) });
    } finally {
      setTestBusy(false);
    }
  };

  const removeTarget = async () => {
    if (!target) return;
    setConfirmDelete(false);
    setBusy(true);
    setError(null);
    try {
      await client.deleteTarget(target.id);
      onDeleted();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  const directSuites = suitesQuery.data ?? [];

  return (
    <div className="stack">
      <section className="panel">
        <div className="panel-head">
          <h2>{target ? "Target configuration" : "New target"}</h2>
          {target ? (
            <div className="page-actions">
              <span className="muted small">{target.path ? target.path : `Created ${formatDate(target.createdAt)}`}</span>
              {canEdit ? (
                <>
                  <Link to={runTargetLink(mode, target)} className="btn btn-small">
                    Use in run
                  </Link>
                  <button type="button" className="btn btn-small btn-danger" onClick={() => setConfirmDelete(true)} disabled={busy}>
                    Delete target
                  </button>
                </>
              ) : null}
            </div>
          ) : null}
        </div>
        {error ? <Notice tone="error">{error}</Notice> : null}
        <form className="form-stack" onSubmit={save}>
          <div className="field-row">
            {mode === "direct" && !target ? (
              <label className="field">
                <span>Target ID</span>
                <input
                  type="text"
                  value={targetId}
                  disabled={!canEdit}
                  onChange={(event) => setTargetId(event.target.value)}
                  pattern="[a-z0-9][a-z0-9._-]{0,119}"
                  placeholder="support-router"
                />
              </label>
            ) : null}
            <label className="field">
              <span>Name</span>
              <input
                type="text"
                value={name}
                disabled={!canEdit}
                onChange={(event) => setName(event.target.value)}
                required
                maxLength={120}
                placeholder="Support agent (production)"
              />
            </label>
            <label className="field">
              <span>Target type</span>
              <select value={kind} disabled={!canEdit} onChange={(event) => setKind(event.target.value)}>
                <option value="http-json">HTTP JSON endpoint</option>
                {mode === "managed" ? <option value="nexus">Nexus agent (connected server)</option> : null}
                <option value="fixture">Deterministic fixture</option>
                <option value="codex">Codex CLI runtime</option>
                <option value="opencode">OpenCode CLI runtime</option>
                {mode === "direct" ? (
                  <>
                    <option value="agent-server">Agents server</option>
                    <option value="model-direct">Model direct</option>
                    <option value="cli-process">Local CLI process (self-hosted only)</option>
                  </>
                ) : null}
              </select>
            </label>
          </div>

          {kind === "nexus" ? (
            <div className="stack">
              <p className="muted small">
                Choose an authorized connected agent server, agent and published immutable revision. Runs snapshot the connection id and
                pinned version/deployment — never a raw server key or mutable latest alias. Evaluation sessions are isolated and temporary.
              </p>
              <ErrorBanner error={nexusConnectionsQuery.error} onRetry={nexusConnectionsQuery.reload} />
              <ErrorBanner error={nexusAgentsQuery.error} onRetry={nexusAgentsQuery.reload} />
              <ErrorBanner error={nexusDetailQuery.error} onRetry={nexusDetailQuery.reload} />
              {agentServers.length === 0 && !nexusConnectionsQuery.loading ? (
                <Notice tone="warning">
                  No connected agent servers in this workspace. Add one under <Link to="/connections">Connections</Link> first.
                </Notice>
              ) : null}
              <div className="field-row">
                <label className="field field-grow">
                  <span>Connected agent server</span>
                  <select
                    value={connectionId}
                    disabled={!canEdit}
                    onChange={(event) => {
                      setConnectionId(event.target.value);
                      setNexusAgentId("");
                      setNexusVersionId("");
                      setNexusDeploymentId("");
                    }}
                  >
                    <option value="">Select server…</option>
                    {connectionId && !agentServers.some((connection) => String(connection.id) === connectionId) ? (
                      <option value={connectionId}>{String(existingNexus?.baseUrl ?? connectionId)}</option>
                    ) : null}
                    {agentServers.map((connection) => (
                      <option key={String(connection.id)} value={String(connection.id)}>
                        {String(connection.label ?? connection.name ?? connection.id)} · {String(connection.baseUrl ?? "")}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field field-grow">
                  <span>Agent</span>
                  <select
                    value={nexusAgentId}
                    disabled={!canEdit || !connectionId}
                    onChange={(event) => {
                      setNexusAgentId(event.target.value);
                      setNexusVersionId("");
                      setNexusDeploymentId("");
                    }}
                  >
                    <option value="">{nexusAgentsQuery.loading ? "Loading agents…" : "Select agent…"}</option>
                    {nexusAgentId && !nexusAgents.some((agent) => String(agent.id) === nexusAgentId) ? (
                      <option value={nexusAgentId}>{nexusAgentId}</option>
                    ) : null}
                    {nexusAgents.map((agent) => (
                      <option key={String(agent.id)} value={String(agent.id)}>
                        {String(agent.name ?? agent.id)} · latest v{String(agent.latest_version ?? "?")}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="field-row">
                <label className="field field-grow">
                  <span>Published revision (immutable)</span>
                  <select
                    value={nexusVersionId}
                    disabled={!canEdit || !nexusAgentId}
                    onChange={(event) => {
                      setNexusVersionId(event.target.value);
                      setNexusDeploymentId("");
                    }}
                  >
                    <option value="">{nexusDetailQuery.loading ? "Loading revisions…" : "Select revision…"}</option>
                    {nexusVersionId && !nexusVersions.some((version) => version.id === nexusVersionId) ? (
                      <option value={nexusVersionId}>{String(existingNexus?.agentVersion ? `v${String(existingNexus.agentVersion)}` : nexusVersionId)}</option>
                    ) : null}
                    {nexusVersions.map((version) => {
                      const versionConfig = (version.config ?? {}) as Record<string, unknown>;
                      const modelConfig = versionConfig.model && typeof versionConfig.model === "object"
                        ? (versionConfig.model as Record<string, unknown>)
                        : null;
                      const modelLabel = typeof versionConfig.model === "string"
                        ? versionConfig.model
                        : typeof modelConfig?.model === "string"
                          ? modelConfig.model
                          : "";
                      return (
                        <option key={version.id} value={version.id}>
                          v{version.version} · {version.id.slice(0, 8)}{modelLabel ? ` · ${modelLabel}` : ""}
                        </option>
                      );
                    })}
                  </select>
                </label>
                <label className="field field-grow">
                  <span>Deployment (must match revision)</span>
                  <select value={nexusDeploymentId} disabled={!canEdit || !nexusVersionId} onChange={(event) => setNexusDeploymentId(event.target.value)}>
                    <option value="">{nexusDeployments.length === 0 ? "No deployment for revision" : "Select deployment…"}</option>
                    {nexusDeployments.map((deployment) => (
                      <option key={deployment.id} value={deployment.id}>
                        {deployment.name ? `${deployment.name} · ` : ""}
                        {deployment.id.slice(0, 8)}
                      </option>
                    ))}
                  </select>
                  {nexusVersionId && nexusDeployments.length === 0 && !nexusDetailQuery.loading ? (
                    <small className="muted">Deploy this published revision on the agent server or pick a deployed revision.</small>
                  ) : null}
                </label>
              </div>
              <div className="field-row">
                <label className="field field-grow">
                  <span>Model override (optional)</span>
                  <input
                    type="text"
                    className="mono"
                    value={nexusModel}
                    disabled={!canEdit}
                    onChange={(event) => setNexusModel(event.target.value)}
                    placeholder="Leave blank to use the revision default"
                  />
                </label>
                <label className="field">
                  <span>Timeout (ms)</span>
                  <input
                    type="number"
                    min={500}
                    max={300000}
                    value={timeoutMs}
                    disabled={!canEdit}
                    onChange={(event) => setTimeoutMs(event.target.value)}
                    placeholder="120000"
                  />
                </label>
              </div>
              {nexusDetailQuery.data && nexusVersionId ? (
                <div className="new-run-summary">
                  <strong>Resolved identity:</strong> {nexusDetailQuery.data.agent.name} (
                  {String(nexusDetailQuery.data.agent.id).slice(0, 8)}) ·{" "}
                  {nexusVersions.find((version) => version.id === nexusVersionId)?.version !== undefined
                    ? `v${nexusVersions.find((version) => version.id === nexusVersionId)!.version}`
                    : "revision"}{" "}
                  · deployment {nexusDeploymentId ? nexusDeploymentId.slice(0, 8) : "missing"} ·{" "}
                  {String(agentServers.find((connection) => String(connection.id) === connectionId)?.baseUrl ?? existingNexus?.baseUrl ?? "")}
                  <div className="muted small">Execution: hosted managed worker or assigned private runner (local/private server requires a runner).</div>
                </div>
              ) : null}
            </div>
          ) : kind === "codex" || kind === "opencode" ? (
            <div className="stack">
              <Notice tone="info">
                Standalone CLI runtime target. Runs execute in an isolated per-trial workspace on an authorized local/private runner (or ephemeral
                environment), capturing native ATIF v2 trajectories, workspace diff and verifier output. Credentials stay in the runner process
                environment and are never stored in target configuration.
              </Notice>
              <div className="field-row">
                <label className="field field-grow">
                  <span>CLI command</span>
                  <input
                    type="text"
                    className="mono"
                    value={command}
                    disabled={!canEdit}
                    onChange={(event) => setCommand(event.target.value)}
                    placeholder={kind}
                  />
                </label>
                <label className="field field-grow">
                  <span>Pinned CLI version (optional)</span>
                  <input
                    type="text"
                    className="mono"
                    value={version}
                    disabled={!canEdit}
                    onChange={(event) => setVersion(event.target.value)}
                    placeholder={kind === "codex" ? "0.179.0" : "2.6.3"}
                  />
                </label>
                <label className="field field-grow">
                  <span>Model override (optional)</span>
                  <input
                    type="text"
                    className="mono"
                    value={model}
                    disabled={!canEdit}
                    onChange={(event) => setModel(event.target.value)}
                    placeholder="Runtime default"
                  />
                </label>
                <label className="field">
                  <span>Timeout (ms)</span>
                  <input
                    type="number"
                    min={500}
                    max={300000}
                    value={timeoutMs}
                    disabled={!canEdit}
                    onChange={(event) => setTimeoutMs(event.target.value)}
                    placeholder="120000"
                  />
                </label>
              </div>
              {mode === "managed" ? (
                <p className="muted small">
                  Hosted execution requires an ephemeral environment or an authorized runner with local runtime execution enabled; the run fails closed
                  with an actionable error when no compatible runner is available.
                </p>
              ) : null}
            </div>
          ) : kind === "fixture" ? (
            mode === "managed" ? (
              <label className="field">
                <span>Fixture variant</span>
                <select value={variant} disabled={!canEdit} onChange={(event) => setVariant(event.target.value as "good" | "broken")}>
                  <option value="good">good — replies with the expected policy</option>
                  <option value="broken">broken — refund window replies 14 days instead of 30</option>
                </select>
              </label>
            ) : (
              <Notice tone="info">
                Offline fixture target. Runs are hermetic and need no credentials or network access.
              </Notice>
            )
          ) : (
            <>
              <div className="field-row">
                <label className="field field-grow">
                  <span>{kind === "http-json" ? "Endpoint URL" : kind === "agent-server" ? "Agents server base URL" : kind === "model-direct" ? "Provider base URL" : "Working directory"}</span>
                  {kind === "cli-process" ? (
                    <input
                      type="text"
                      className="mono"
                      value={cwd}
                      disabled={!canEdit}
                      onChange={(event) => setCwd(event.target.value)}
                      placeholder="./agent"
                    />
                  ) : (
                    <input
                      type="url"
                      className="mono"
                      value={url}
                      disabled={!canEdit}
                      onChange={(event) => setUrl(event.target.value)}
                      required
                      placeholder={
                        kind === "http-json"
                          ? "https://agent.example.com/respond"
                          : kind === "agent-server"
                            ? "https://agents.example.com"
                            : "https://api.openai.com/v1"
                      }
                    />
                  )}
                </label>
                {kind === "http-json" ? (
                  <label className="field">
                    <span>Method</span>
                    <select value={method} disabled={!canEdit} onChange={(event) => setMethod(event.target.value)}>
                      <option value="POST">POST</option>
                      <option value="PUT">PUT</option>
                      <option value="GET">GET</option>
                    </select>
                  </label>
                ) : null}
                <label className="field">
                  <span>Timeout (ms)</span>
                  <input
                    type="number"
                    min={500}
                    max={60000}
                    value={timeoutMs}
                    disabled={!canEdit}
                    onChange={(event) => setTimeoutMs(event.target.value)}
                    placeholder="20000"
                  />
                </label>
              </div>

              {kind === "http-json" ? (
                <>
                  <p className="muted small">
                    {mode === "managed"
                      ? "HTTPS is required in production. Credentials in URLs, private/link-local destinations, DNS rebinding and HTTP redirects are blocked."
                      : "Direct HTTP JSON targets resolve credentials on your self-hosted server. Use prompt/turn template variables supported by the canonical HTTP adapter."}
                  </p>
                  <div className="field-row">
                    <label className="field field-grow">
                      <span>Request path</span>
                      <input
                        type="text"
                        className="mono"
                        value={requestPath}
                        disabled={!canEdit}
                        onChange={(event) => setRequestPath(event.target.value)}
                        placeholder="/"
                      />
                    </label>
                    <label className="field field-grow">
                      <span>Reply output path</span>
                      <input
                        type="text"
                        className="mono"
                        value={outputPath}
                        disabled={!canEdit}
                        onChange={(event) => setOutputPath(event.target.value)}
                      />
                      <small className="muted">Dot path to the string reply, e.g. data.answer or reply.</small>
                    </label>
                  </div>
                  <label className="field">
                    <span>Request body template</span>
                    <textarea
                      rows={3}
                      className="mono"
                      value={requestTemplate}
                      disabled={!canEdit}
                      onChange={(event) => setRequestTemplate(event.target.value)}
                    />
                    <small className="muted">
                      {mode === "managed"
                        ? 'The placeholder {{input}} is replaced with the JSON-escaped case input.'
                        : "JSON body template. The canonical HTTP adapter interpolates prompt, turns, taskId and trial variables."}
                    </small>
                  </label>
                </>
              ) : null}

              {kind === "agent-server" ? (
                <div className="field-row">
                  <label className="field field-grow">
                    <span>Agent ID</span>
                    <input
                      type="text"
                      className="mono"
                      value={agentId}
                      disabled={!canEdit}
                      onChange={(event) => setAgentId(event.target.value)}
                      required
                    />
                  </label>
                  <label className="field field-grow">
                    <span>Deployment ID (optional)</span>
                    <input
                      type="text"
                      className="mono"
                      value={deploymentId}
                      disabled={!canEdit}
                      onChange={(event) => setDeploymentId(event.target.value)}
                    />
                  </label>
                </div>
              ) : null}

              {kind === "model-direct" ? (
                <div className="field-row">
                  <label className="field">
                    <span>Provider</span>
                    <select value={provider} disabled={!canEdit} onChange={(event) => setProvider(event.target.value)}>
                      <option value="openai">openai</option>
                      <option value="anthropic">anthropic</option>
                    </select>
                  </label>
                  <label className="field field-grow">
                    <span>Model</span>
                    <input
                      type="text"
                      className="mono"
                      value={model}
                      disabled={!canEdit}
                      onChange={(event) => setModel(event.target.value)}
                      placeholder="gpt-4.1-mini or claude-sonnet-4-5"
                      required
                    />
                  </label>
                </div>
              ) : null}

              {kind === "cli-process" ? (
                <>
                  <Notice tone="warning">
                    <strong>Local-only process target.</strong> This runs only on your self-hosted direct server. Hosted managed workers reject process
                    launch, and commands must never come from suite imports.
                  </Notice>
                  <label className="field">
                    <span>Command</span>
                    <input
                      type="text"
                      className="mono"
                      value={command}
                      disabled={!canEdit}
                      onChange={(event) => setCommand(event.target.value)}
                      placeholder="node agent.js --json"
                      required
                    />
                  </label>
                  <label className="field">
                    <span>Arguments (JSON string array)</span>
                    <input
                      type="text"
                      className="mono"
                      value={argsText}
                      disabled={!canEdit}
                      onChange={(event) => setArgsText(event.target.value)}
                      placeholder='["--json"]'
                    />
                  </label>
                  {!target ? (
                    <label className="field-check">
                      <input
                        type="checkbox"
                        checked={trustedCommand}
                        disabled={!canEdit}
                        onChange={(event) => setTrustedCommand(event.target.checked)}
                      />
                      <span>I trust this local command on my self-hosted host</span>
                    </label>
                  ) : null}
                </>
              ) : null}

              {mode === "managed" && kind === "http-json" ? (
                <>
                  <div className="field-row">
                    <label className="field">
                      <span>Workspace secret reference</span>
                      <select value={secretRef} disabled={!canEdit} onChange={(event) => setSecretRef(event.target.value)}>
                        <option value="">None</option>
                        {secretRef && !secrets.includes(secretRef) ? <option value={secretRef}>{secretRef}</option> : null}
                        {secrets.map((secret) => (
                          <option key={secret} value={secret}>
                            {secret}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="field">
                      <span>Auth header</span>
                      <input
                        type="text"
                        className="mono"
                        value={authHeader}
                        disabled={!canEdit || !secretRef}
                        onChange={(event) => setAuthHeader(event.target.value)}
                        placeholder="authorization"
                      />
                    </label>
                    <label className="field">
                      <span>Auth prefix</span>
                      <input
                        type="text"
                        className="mono"
                        value={authPrefix}
                        disabled={!canEdit || !secretRef}
                        onChange={(event) => setAuthPrefix(event.target.value)}
                        placeholder="Bearer "
                      />
                    </label>
                  </div>
                  {canEdit && workspaceId ? (
                    <SecretQuickCreate
                      workspaceId={workspaceId}
                      secrets={secrets}
                      onCreated={(secretName) => {
                        setSecretRef(secretName);
                        secretsQuery.reload();
                      }}
                    />
                  ) : null}
                </>
              ) : kind !== "fixture" ? (
                <label className="field">
                  <span>API key {hasStoredApiKey ? "(stored on server; leave blank to preserve)" : "(optional)"}</span>
                  <input
                    type="password"
                    autoComplete="new-password"
                    value={apiKeyInput}
                    disabled={!canEdit}
                    onChange={(event) => setApiKeyInput(event.target.value)}
                    placeholder={hasStoredApiKey ? "•••••••• stored" : "Optional bearer token"}
                  />
                  <small className="muted">
                    {mode === "direct"
                      ? "Stored in the target file on your self-hosted server and never sent to hosted storage."
                      : "Hosted target credentials must use a workspace secret reference; do not paste secrets here."}
                  </small>
                </label>
              ) : null}

              {kind !== "fixture" && kind !== "cli-process" ? (
                <div className="headers-editor">
                  <div className="panel-head">
                    <strong>Non-secret headers</strong>
                    {canEdit ? (
                      <button type="button" className="btn btn-small" onClick={addHeader}>
                        Add header
                      </button>
                    ) : null}
                  </div>
                  {headers.length === 0 ? (
                    <p className="muted small">No extra headers. Authorization, Cookie and X-API-Key must come from a secret/API key field.</p>
                  ) : null}
                  {headers.map((row, index) => (
                    <div className="header-row" key={index}>
                      <input
                        type="text"
                        aria-label="Header name"
                        placeholder="x-tenant"
                        className="mono"
                        value={row.key}
                        disabled={!canEdit}
                        onChange={(event) =>
                          setHeaders((current) =>
                            current.map((entry, position) => (position === index ? { ...entry, key: event.target.value } : entry)),
                          )
                        }
                      />
                      <input
                        type="text"
                        aria-label="Header value"
                        placeholder="value"
                        className="mono"
                        value={row.value}
                        disabled={!canEdit}
                        onChange={(event) =>
                          setHeaders((current) =>
                            current.map((entry, position) => (position === index ? { ...entry, value: event.target.value } : entry)),
                          )
                        }
                      />
                      {canEdit ? (
                        <button
                          type="button"
                          className="btn btn-ghost btn-small"
                          onClick={() => setHeaders((current) => current.filter((_, position) => position !== index))}
                        >
                          Remove
                        </button>
                      ) : null}
                    </div>
                  ))}
                </div>
              ) : null}
            </>
          )}

          {canEdit ? (
            <div className="page-actions">
              <button type="submit" className="btn btn-primary" disabled={busy}>
                {busy ? "Saving…" : target ? "Save target" : "Create target"}
              </button>
              <Link to={base} className="btn btn-ghost">
                Back to targets
              </Link>
            </div>
          ) : (
            <Notice tone="info">Your role can view this target but cannot change its configuration.</Notice>
          )}
        </form>
      </section>

      {target ? (
        <section className="panel">
          <div className="panel-head">
            <h2>{mode === "direct" ? "Check target capabilities" : "Test this target"}</h2>
            <span className="muted small">
              {mode === "direct"
                ? "Compiles the selected suite against the target capabilities on your self-hosted server."
                : "Tests the saved configuration with one input"}
            </span>
          </div>
          {mode === "direct" ? (
            <div className="run-form run-form-inline">
              <label className="field field-grow">
                <span>Suite</span>
                <select value={testSuiteId || directSuites[0]?.id || ""} onChange={(event) => setTestSuiteId(event.target.value)} disabled={!canEdit}>
                  {directSuites.length === 0 ? <option value="">No suites available</option> : null}
                  {directSuites.map((suite) => (
                    <option key={suite.id} value={suite.id}>
                      {suite.name} · {suite.cases.length} case(s)
                    </option>
                  ))}
                </select>
              </label>
              <button type="button" className="btn" onClick={runTest} disabled={testBusy || directSuites.length === 0}>
                {testBusy ? "Checking…" : "Check target capabilities"}
              </button>
              <Link to={runTargetLink(mode, target)} className="btn btn-ghost">
                Use in run
              </Link>
            </div>
          ) : (
            <div className="run-form run-form-inline">
              <label className="field field-grow">
                <span>Sample input</span>
                <input type="text" value={testInput} onChange={(event) => setTestInput(event.target.value)} disabled={!canEdit} />
              </label>
              <button type="button" className="btn" onClick={runTest} disabled={!canEdit || testBusy || !testInput.trim()}>
                {testBusy ? "Testing…" : "Test target"}
              </button>
            </div>
          )}
          {canEdit ? <p className="muted small">Unsaved edits are not used until you save.</p> : null}
          {testResult ? (
            <div className={`test-result ${testResult.ok ? "test-ok" : "test-fail"}`}>
              {testResult.ok ? (
                <>
                  <strong>{testResult.mode === "capability" ? "Capability check passed" : "Reply received"}</strong>
                  {testResult.actual ? <pre>{testResult.actual}</pre> : null}
                  {testResult.message ? <p className="muted small">{testResult.message}</p> : null}
                  {testResult.latencyMs !== undefined ? <span className="muted small">Latency {testResult.latencyMs} ms</span> : null}
                </>
              ) : (
                <>
                  <strong>
                    {testResult.mode === "capability" ? "Capability blockers found" : `Target test failed${testResult.error ? ` · ${testResult.error}` : ""}`}
                  </strong>
                  {testResult.message ? <p>{testResult.message}</p> : null}
                  {testResult.blockers && testResult.blockers.length > 0 ? (
                    <ul className="simple-list">
                      {testResult.blockers.map((blocker, index) => (
                        <li key={index}>{blocker}</li>
                      ))}
                    </ul>
                  ) : null}
                </>
              )}
            </div>
          ) : null}
        </section>
      ) : null}

      {confirmDelete && target ? (
        <ConfirmDialog
          title={`Delete target "${target.name}"?`}
          confirmLabel="Delete target"
          danger
          busy={busy}
          onCancel={() => setConfirmDelete(false)}
          onConfirm={() => void removeTarget()}
        >
          Existing runs keep their pinned target snapshot. {mode === "direct" ? "This removes the target file from your self-hosted server." : "This removes the target from the workspace catalog."}
        </ConfirmDialog>
      ) : null}
    </div>
  );
}

export function TargetEditorPage() {
  const { targetId } = useParams();
  const { client, mode, sourceKey, epoch, canEdit } = useWorkflow();
  const navigate = useNavigate();
  const base = targetBase(mode);
  const [refresh, setRefresh] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const query = useQuery(
    ["target", sourceKey, epoch, targetId ?? "new", refresh],
    (signal) => client.getTarget(targetId!, signal),
    Boolean(targetId),
  );

  if (targetId && query.loading && !query.data) return <Loading label="Loading target…" />;
  if (targetId && query.error && !query.data) {
    return (
      <div className="page">
        <ErrorBanner error={query.error} onRetry={query.reload} />
        <Link to={base}>Back to targets</Link>
      </div>
    );
  }

  const loaded = query.data ?? null;
  return (
    <div className="page">
      <div className="breadcrumb">
        <Link to={base}>← Targets</Link>
      </div>
      <header className="page-head">
        <div>
          <span className="eyebrow">Target</span>
          <h1>{loaded ? loaded.name : mode === "direct" ? "Connect a target on your server" : "Connect an HTTP agent"}</h1>
          {loaded ? (
            <p className="muted">
              Updated {formatDate(loaded.updatedAt)} · {targetSummary(loaded)}
            </p>
          ) : (
            <p className="muted">
              {mode === "direct"
                ? "Create a fixture, HTTP JSON, agent-server, model, or explicitly trusted local process target on your self-hosted server."
                : "Map a case input to your JSON endpoint and read the reply back out of the JSON response."}
            </p>
          )}
        </div>
      </header>
      {notice ? <Notice tone="success">{notice}</Notice> : null}
      <CapabilityBanner />
      <TargetForm
        key={`${targetId ?? "new"}:${refresh}`}
        target={loaded}
        canEdit={canEdit}
        onSaved={(message, saved) => {
          setNotice(message);
          if (!targetId) {
            navigate(`${base}/${encodeURIComponent(saved.id)}`);
          } else {
            setRefresh((value) => value + 1);
          }
        }}
        onDeleted={() => navigate(base)}
      />
    </div>
  );
}
