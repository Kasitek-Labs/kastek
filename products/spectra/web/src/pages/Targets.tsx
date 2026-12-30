import { useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Button } from "@kasitek-labs/ui/button";
import { Checkbox } from "@kasitek-labs/ui/checkbox";
import { CodeBlock } from "@kasitek-labs/ui/code";
import { Input } from "@kasitek-labs/ui/input";
import { Label } from "@kasitek-labs/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@kasitek-labs/ui/select";
import { Textarea } from "@kasitek-labs/ui/textarea";
import { useSpectra } from "../state/session";
import { useWorkflow } from "../state/workflow";
import { errorMessage, managedApi } from "../lib/managed";
import { useQuery } from "../lib/useQuery";
import type { FixtureTargetConfig, HttpTargetConfig, JsonObject, WorkflowTarget, WorkflowTargetTestResult } from "../lib/types";
import { EmptyState, ErrorBanner, formatDate, Loading, Notice } from "../components/ui";
import { CapabilityBanner, ConfirmDialog } from "../components/workflow";

const RESERVED_HEADERS = /^(authorization|cookie|x-api-key)$/i;
const EMPTY_SELECT_VALUE = "__empty__";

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

const INTERACTIVE_CHAT_TARGET_KINDS = new Set(["nexus", "http-json", "agent-server"]);

function runTargetLink(mode: "managed" | "direct", target: WorkflowTarget): string {
  if (mode === "direct") {
    return `${runBase(mode)}?target=${encodeURIComponent(target.path ?? target.id)}`;
  }
  return `${runBase(mode)}?target=${encodeURIComponent(target.id)}`;
}

function chatTargetLink(mode: "managed" | "direct", target: WorkflowTarget): string {
  const chatBase = mode === "direct" ? "/direct/chat" : "/chat";
  return `${chatBase}?target=${encodeURIComponent(target.id)}`;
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
            A target is the agent under test. Hosted job snapshots pin suite, target and policy versions and never contain secret values;
            direct targets resolve credentials on your self-hosted server only.
          </p>
        </div>
        {canEdit ? (
          <Button asChild>
            <Link to={`${base}/new`}>New target</Link>
          </Button>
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
            : "Connect a Nexus agent, HTTP JSON endpoint, or Codex/OpenCode runtime."}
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
                <Button asChild variant="outline" size="sm">
                  <Link to={`${base}/${encodeURIComponent(target.id)}`}>Details</Link>
                </Button>
                <Button asChild variant="ghost" size="sm">
                  <Link to={runTargetLink(mode, target)}>Use in job</Link>
                </Button>
                {INTERACTIVE_CHAT_TARGET_KINDS.has(target.kind) ? (
                  <Button asChild variant="ghost" size="sm">
                    <Link to={chatTargetLink(mode, target)}>Chat</Link>
                  </Button>
                ) : null}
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
          Value is encrypted at rest and never returned by the API or included in job snapshots.{" "}
          {secrets.length ? `Existing: ${secrets.join(", ")}.` : "No secrets stored yet."}
        </p>
      </div>
      {notice ? <Notice tone={notice.tone}>{notice.text}</Notice> : null}
      <div className="run-form run-form-inline">
        <div className="field">
          <Label htmlFor="target-quick-secret-name">Secret name</Label>
          <Input
            id="target-quick-secret-name"
            type="text"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="agent-api-key"
            pattern="[a-zA-Z0-9_.-]{1,80}"
          />
        </div>
        <div className="field">
          <Label htmlFor="target-quick-secret-value">Secret value</Label>
          <Input
            id="target-quick-secret-value"
            type="password"
            autoComplete="new-password"
            value={value}
            onChange={(event) => setValue(event.target.value)}
          />
        </div>
        <Button type="button" variant="outline" size="sm" disabled={busy} onClick={submit}>
          {busy ? "Storing…" : "Store secret"}
        </Button>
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
      onSaved(target ? "Target updated." : "Target created. Run a quick test or submit a job.", saved);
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
  const testSuiteValue = testSuiteId || directSuites[0]?.id || "";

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
                  <Button asChild variant="outline" size="sm">
                    <Link to={runTargetLink(mode, target)}>Use in job</Link>
                  </Button>
                  <Button type="button" variant="destructive" size="sm" onClick={() => setConfirmDelete(true)} disabled={busy}>
                    Delete target
                  </Button>
                </>
              ) : null}
            </div>
          ) : null}
        </div>
        {error ? <Notice tone="error">{error}</Notice> : null}
        <form className="form-stack" onSubmit={save}>
          <div className="field-row">
            {mode === "direct" && !target ? (
              <div className="field">
                <Label htmlFor="target-id">Target ID</Label>
                <Input
                  id="target-id"
                  type="text"
                  value={targetId}
                  disabled={!canEdit}
                  onChange={(event) => setTargetId(event.target.value)}
                  pattern="[a-z0-9][a-z0-9._-]{0,119}"
                  placeholder="support-router"
                />
              </div>
            ) : null}
            <div className="field">
              <Label htmlFor="target-name">Name</Label>
              <Input
                id="target-name"
                type="text"
                value={name}
                disabled={!canEdit}
                onChange={(event) => setName(event.target.value)}
                required
                maxLength={120}
                placeholder="Support agent (production)"
              />
            </div>
            <div className="field">
              <Label htmlFor="target-type">Target type</Label>
              <Select value={kind} onValueChange={setKind} disabled={!canEdit}>
                <SelectTrigger id="target-type" aria-label="Target type" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="http-json">HTTP JSON endpoint</SelectItem>
                  {mode === "managed" ? <SelectItem value="nexus">Nexus agent (connected server)</SelectItem> : null}
                  {mode === "direct" ? <SelectItem value="fixture">Deterministic fixture</SelectItem> : null}
                  <SelectItem value="codex">Codex CLI runtime</SelectItem>
                  <SelectItem value="opencode">OpenCode CLI runtime</SelectItem>
                  {mode === "direct" ? (
                    <>
                      <SelectItem value="agent-server">Agents server</SelectItem>
                      <SelectItem value="model-direct">Model direct</SelectItem>
                      <SelectItem value="cli-process">Local CLI process (self-hosted only)</SelectItem>
                    </>
                  ) : null}
                </SelectContent>
              </Select>
            </div>
          </div>

          {kind === "nexus" ? (
            <div className="stack">
              <p className="muted small">
                Choose an authorized connected agent server, agent and published immutable revision. Jobs snapshot the connection id and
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
                <div className="field field-grow">
                  <Label htmlFor="target-nexus-connection">Connected agent server</Label>
                  <Select
                    value={connectionId === "" ? EMPTY_SELECT_VALUE : connectionId}
                    disabled={!canEdit}
                    onValueChange={(value) => {
                      setConnectionId(value === EMPTY_SELECT_VALUE ? "" : value);
                      setNexusAgentId("");
                      setNexusVersionId("");
                      setNexusDeploymentId("");
                    }}
                  >
                    <SelectTrigger id="target-nexus-connection" aria-label="Connected agent server" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={EMPTY_SELECT_VALUE}>Select server…</SelectItem>
                      {connectionId && !agentServers.some((connection) => String(connection.id) === connectionId) ? (
                        <SelectItem value={connectionId}>{String(existingNexus?.baseUrl ?? connectionId)}</SelectItem>
                      ) : null}
                      {agentServers.map((connection) => (
                        <SelectItem key={String(connection.id)} value={String(connection.id)}>
                          {String(connection.label ?? connection.name ?? connection.id)} · {String(connection.baseUrl ?? "")}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="field field-grow">
                  <Label htmlFor="target-nexus-agent">Agent</Label>
                  <Select
                    value={nexusAgentId === "" ? EMPTY_SELECT_VALUE : nexusAgentId}
                    disabled={!canEdit || !connectionId}
                    onValueChange={(value) => {
                      setNexusAgentId(value === EMPTY_SELECT_VALUE ? "" : value);
                      setNexusVersionId("");
                      setNexusDeploymentId("");
                    }}
                  >
                    <SelectTrigger id="target-nexus-agent" aria-label="Agent" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={EMPTY_SELECT_VALUE}>
                        {nexusAgentsQuery.loading ? "Loading agents…" : "Select agent…"}
                      </SelectItem>
                      {nexusAgentId && !nexusAgents.some((agent) => String(agent.id) === nexusAgentId) ? (
                        <SelectItem value={nexusAgentId}>{nexusAgentId}</SelectItem>
                      ) : null}
                      {nexusAgents.map((agent) => (
                        <SelectItem key={String(agent.id)} value={String(agent.id)}>
                          {String(agent.name ?? agent.id)} · latest v{String(agent.latest_version ?? "?")}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="field-row">
                <div className="field field-grow">
                  <Label htmlFor="target-nexus-revision">Published revision (immutable)</Label>
                  <Select
                    value={nexusVersionId === "" ? EMPTY_SELECT_VALUE : nexusVersionId}
                    disabled={!canEdit || !nexusAgentId}
                    onValueChange={(value) => {
                      setNexusVersionId(value === EMPTY_SELECT_VALUE ? "" : value);
                      setNexusDeploymentId("");
                    }}
                  >
                    <SelectTrigger id="target-nexus-revision" aria-label="Published revision (immutable)" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={EMPTY_SELECT_VALUE}>
                        {nexusDetailQuery.loading ? "Loading revisions…" : "Select revision…"}
                      </SelectItem>
                      {nexusVersionId && !nexusVersions.some((version) => version.id === nexusVersionId) ? (
                        <SelectItem value={nexusVersionId}>{String(existingNexus?.agentVersion ? `v${String(existingNexus.agentVersion)}` : nexusVersionId)}</SelectItem>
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
                          <SelectItem key={version.id} value={version.id}>
                            v{version.version} · {version.id.slice(0, 8)}{modelLabel ? ` · ${modelLabel}` : ""}
                          </SelectItem>
                        );
                      })}
                    </SelectContent>
                  </Select>
                </div>
                <div className="field field-grow">
                  <Label htmlFor="target-nexus-deployment">Deployment (must match revision)</Label>
                  <Select
                    value={nexusDeploymentId === "" ? EMPTY_SELECT_VALUE : nexusDeploymentId}
                    disabled={!canEdit || !nexusVersionId}
                    onValueChange={(value) => setNexusDeploymentId(value === EMPTY_SELECT_VALUE ? "" : value)}
                  >
                    <SelectTrigger id="target-nexus-deployment" aria-label="Deployment (must match revision)" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={EMPTY_SELECT_VALUE}>
                        {nexusDeployments.length === 0 ? "No deployment for revision" : "Select deployment…"}
                      </SelectItem>
                      {nexusDeployments.map((deployment) => (
                        <SelectItem key={deployment.id} value={deployment.id}>
                          {deployment.name ? `${deployment.name} · ` : ""}
                          {deployment.id.slice(0, 8)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {nexusVersionId && nexusDeployments.length === 0 && !nexusDetailQuery.loading ? (
                    <small className="muted">Deploy this published revision on the agent server or pick a deployed revision.</small>
                  ) : null}
                </div>
              </div>
              <div className="field-row">
                <div className="field field-grow">
                  <Label htmlFor="target-nexus-model">Model override (optional)</Label>
                  <Input
                    id="target-nexus-model"
                    type="text"
                    className="mono"
                    value={nexusModel}
                    disabled={!canEdit}
                    onChange={(event) => setNexusModel(event.target.value)}
                    placeholder="Leave blank to use the revision default"
                  />
                </div>
                <div className="field">
                  <Label htmlFor="target-nexus-timeout">Timeout (ms)</Label>
                  <Input
                    id="target-nexus-timeout"
                    type="number"
                    min={500}
                    max={300000}
                    value={timeoutMs}
                    disabled={!canEdit}
                    onChange={(event) => setTimeoutMs(event.target.value)}
                    placeholder="120000"
                  />
                </div>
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
                Standalone CLI runtime target. Jobs execute in an isolated per-trial workspace on an authorized local/private runner (or ephemeral
                environment), capturing native ATIF v2 trajectories, workspace diff and verifier output. Credentials stay in the runner process
                environment and are never stored in target configuration.
              </Notice>
              <div className="field-row">
                <div className="field field-grow">
                  <Label htmlFor="target-runtime-command">CLI command</Label>
                  <Input
                    id="target-runtime-command"
                    type="text"
                    className="mono"
                    value={command}
                    disabled={!canEdit}
                    onChange={(event) => setCommand(event.target.value)}
                    placeholder={kind}
                  />
                </div>
                <div className="field field-grow">
                  <Label htmlFor="target-runtime-version">Pinned CLI version (optional)</Label>
                  <Input
                    id="target-runtime-version"
                    type="text"
                    className="mono"
                    value={version}
                    disabled={!canEdit}
                    onChange={(event) => setVersion(event.target.value)}
                    placeholder={kind === "codex" ? "0.179.0" : "2.6.3"}
                  />
                </div>
                <div className="field field-grow">
                  <Label htmlFor="target-runtime-model">Model override (optional)</Label>
                  <Input
                    id="target-runtime-model"
                    type="text"
                    className="mono"
                    value={model}
                    disabled={!canEdit}
                    onChange={(event) => setModel(event.target.value)}
                    placeholder="Runtime default"
                  />
                </div>
                <div className="field">
                  <Label htmlFor="target-runtime-timeout">Timeout (ms)</Label>
                  <Input
                    id="target-runtime-timeout"
                    type="number"
                    min={500}
                    max={300000}
                    value={timeoutMs}
                    disabled={!canEdit}
                    onChange={(event) => setTimeoutMs(event.target.value)}
                    placeholder="120000"
                  />
                </div>
              </div>
              {mode === "managed" ? (
                <p className="muted small">
                  Hosted execution requires an ephemeral environment or an authorized runner with local runtime execution enabled; the job fails closed
                  with an actionable error when no compatible runner is available.
                </p>
              ) : null}
            </div>
          ) : kind === "fixture" ? (
            mode === "managed" ? (
              <div className="field">
                <Label htmlFor="target-fixture-variant">Fixture variant</Label>
                <Select
                  value={variant}
                  disabled={!canEdit}
                  onValueChange={(value) => setVariant(value as "good" | "broken")}
                >
                  <SelectTrigger id="target-fixture-variant" aria-label="Fixture variant" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="good">good — replies with the expected policy</SelectItem>
                    <SelectItem value="broken">broken — refund window replies 14 days instead of 30</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            ) : (
              <Notice tone="info">
                Offline fixture target. Jobs are hermetic and need no credentials or network access.
              </Notice>
            )
          ) : (
            <>
              <div className="field-row">
                <div className="field field-grow">
                  <Label htmlFor={kind === "cli-process" ? "target-cwd" : "target-url"}>
                    {kind === "http-json" ? "Endpoint URL" : kind === "agent-server" ? "Agents server base URL" : kind === "model-direct" ? "Provider base URL" : "Working directory"}
                  </Label>
                  {kind === "cli-process" ? (
                    <Input
                      id="target-cwd"
                      type="text"
                      className="mono"
                      value={cwd}
                      disabled={!canEdit}
                      onChange={(event) => setCwd(event.target.value)}
                      placeholder="./agent"
                    />
                  ) : (
                    <Input
                      id="target-url"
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
                </div>
                {kind === "http-json" ? (
                  <div className="field">
                    <Label htmlFor="target-method">Method</Label>
                    <Select value={method} disabled={!canEdit} onValueChange={setMethod}>
                      <SelectTrigger id="target-method" aria-label="Method" className="w-[120px]">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="POST">POST</SelectItem>
                        <SelectItem value="PUT">PUT</SelectItem>
                        <SelectItem value="GET">GET</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                ) : null}
                <div className="field">
                  <Label htmlFor="target-timeout">Timeout (ms)</Label>
                  <Input
                    id="target-timeout"
                    type="number"
                    min={500}
                    max={60000}
                    value={timeoutMs}
                    disabled={!canEdit}
                    onChange={(event) => setTimeoutMs(event.target.value)}
                    placeholder="20000"
                  />
                </div>
              </div>

              {kind === "http-json" ? (
                <>
                  <p className="muted small">
                    {mode === "managed"
                      ? "HTTPS is required in production. Credentials in URLs, private/link-local destinations, DNS rebinding and HTTP redirects are blocked."
                      : "Direct HTTP JSON targets resolve credentials on your self-hosted server. Use prompt/turn template variables supported by the canonical HTTP adapter."}
                  </p>
                  <div className="field-row">
                    <div className="field field-grow">
                      <Label htmlFor="target-request-path">Request path</Label>
                      <Input
                        id="target-request-path"
                        type="text"
                        className="mono"
                        value={requestPath}
                        disabled={!canEdit}
                        onChange={(event) => setRequestPath(event.target.value)}
                        placeholder="/"
                      />
                    </div>
                    <div className="field field-grow">
                      <Label htmlFor="target-output-path">Reply output path</Label>
                      <Input
                        id="target-output-path"
                        type="text"
                        className="mono"
                        value={outputPath}
                        disabled={!canEdit}
                        onChange={(event) => setOutputPath(event.target.value)}
                      />
                      <small className="muted">Dot path to the string reply, e.g. data.answer or reply.</small>
                    </div>
                  </div>
                  <div className="field">
                    <Label htmlFor="target-request-body">Request body template</Label>
                    <Textarea
                      id="target-request-body"
                      rows={3}
                      className="mono"
                      value={requestTemplate}
                      disabled={!canEdit}
                      onChange={(event) => setRequestTemplate(event.target.value)}
                    />
                    <small className="muted">
                      {mode === "managed"
                        ? 'The placeholder {{input}} is replaced with the JSON-escaped task input.'
                        : "JSON body template. The canonical HTTP adapter interpolates prompt, turns, taskId and trial variables."}
                    </small>
                  </div>
                </>
              ) : null}

              {kind === "agent-server" ? (
                <div className="field-row">
                  <div className="field field-grow">
                    <Label htmlFor="target-agent-id">Agent ID</Label>
                    <Input
                      id="target-agent-id"
                      type="text"
                      className="mono"
                      value={agentId}
                      disabled={!canEdit}
                      onChange={(event) => setAgentId(event.target.value)}
                      required
                    />
                  </div>
                  <div className="field field-grow">
                    <Label htmlFor="target-deployment-id">Deployment ID (optional)</Label>
                    <Input
                      id="target-deployment-id"
                      type="text"
                      className="mono"
                      value={deploymentId}
                      disabled={!canEdit}
                      onChange={(event) => setDeploymentId(event.target.value)}
                    />
                  </div>
                </div>
              ) : null}

              {kind === "model-direct" ? (
                <div className="field-row">
                  <div className="field">
                    <Label htmlFor="target-provider">Provider</Label>
                    <Select value={provider} disabled={!canEdit} onValueChange={setProvider}>
                      <SelectTrigger id="target-provider" aria-label="Provider" className="w-[140px]">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="openai">openai</SelectItem>
                        <SelectItem value="anthropic">anthropic</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="field field-grow">
                    <Label htmlFor="target-model-direct-model">Model</Label>
                    <Input
                      id="target-model-direct-model"
                      type="text"
                      className="mono"
                      value={model}
                      disabled={!canEdit}
                      onChange={(event) => setModel(event.target.value)}
                      placeholder="gpt-4.1-mini or claude-sonnet-4-5"
                      required
                    />
                  </div>
                </div>
              ) : null}

              {kind === "cli-process" ? (
                <>
                  <Notice tone="warning">
                    <strong>Local-only process target.</strong> This runs only on your self-hosted direct server. Hosted managed workers reject process
                    launch, and commands must never come from suite imports.
                  </Notice>
                  <div className="field">
                    <Label htmlFor="target-cli-command">Command</Label>
                    <Input
                      id="target-cli-command"
                      type="text"
                      className="mono"
                      value={command}
                      disabled={!canEdit}
                      onChange={(event) => setCommand(event.target.value)}
                      placeholder="node agent.js --json"
                      required
                    />
                  </div>
                  <div className="field">
                    <Label htmlFor="target-cli-args">Arguments (JSON string array)</Label>
                    <Input
                      id="target-cli-args"
                      type="text"
                      className="mono"
                      value={argsText}
                      disabled={!canEdit}
                      onChange={(event) => setArgsText(event.target.value)}
                      placeholder='["--json"]'
                    />
                  </div>
                  {!target ? (
                    <div className="field-check">
                      <Checkbox
                        id="target-cli-trust"
                        checked={trustedCommand}
                        disabled={!canEdit}
                        onCheckedChange={(checked) => setTrustedCommand(checked === true)}
                      />
                      <Label htmlFor="target-cli-trust">I trust this local command on my self-hosted host</Label>
                    </div>
                  ) : null}
                </>
              ) : null}

              {mode === "managed" && kind === "http-json" ? (
                <>
                  <div className="field-row">
                    <div className="field">
                      <Label htmlFor="target-secret-ref">Workspace secret reference</Label>
                      <Select
                        value={secretRef === "" ? EMPTY_SELECT_VALUE : secretRef}
                        disabled={!canEdit}
                        onValueChange={(value) => setSecretRef(value === EMPTY_SELECT_VALUE ? "" : value)}
                      >
                        <SelectTrigger id="target-secret-ref" aria-label="Workspace secret reference" className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={EMPTY_SELECT_VALUE}>None</SelectItem>
                          {secretRef && !secrets.includes(secretRef) ? <SelectItem value={secretRef}>{secretRef}</SelectItem> : null}
                          {secrets.map((secret) => (
                            <SelectItem key={secret} value={secret}>
                              {secret}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="field">
                      <Label htmlFor="target-auth-header">Auth header</Label>
                      <Input
                        id="target-auth-header"
                        type="text"
                        className="mono"
                        value={authHeader}
                        disabled={!canEdit || !secretRef}
                        onChange={(event) => setAuthHeader(event.target.value)}
                        placeholder="authorization"
                      />
                    </div>
                    <div className="field">
                      <Label htmlFor="target-auth-prefix">Auth prefix</Label>
                      <Input
                        id="target-auth-prefix"
                        type="text"
                        className="mono"
                        value={authPrefix}
                        disabled={!canEdit || !secretRef}
                        onChange={(event) => setAuthPrefix(event.target.value)}
                        placeholder="Bearer "
                      />
                    </div>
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
                <div className="field">
                  <Label htmlFor="target-api-key">
                    API key {hasStoredApiKey ? "(stored on server; leave blank to preserve)" : "(optional)"}
                  </Label>
                  <Input
                    id="target-api-key"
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
                </div>
              ) : null}

              {kind !== "fixture" && kind !== "cli-process" ? (
                <div className="headers-editor">
                  <div className="panel-head">
                    <strong>Non-secret headers</strong>
                    {canEdit ? (
                      <Button type="button" variant="outline" size="sm" onClick={addHeader}>
                        Add header
                      </Button>
                    ) : null}
                  </div>
                  {headers.length === 0 ? (
                    <p className="muted small">No extra headers. Authorization, Cookie and X-API-Key must come from a secret/API key field.</p>
                  ) : null}
                  {headers.map((row, index) => (
                    <div className="header-row" key={index}>
                      <Input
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
                      <Input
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
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => setHeaders((current) => current.filter((_, position) => position !== index))}
                        >
                          Remove
                        </Button>
                      ) : null}
                    </div>
                  ))}
                </div>
              ) : null}
            </>
          )}

          {canEdit ? (
            <div className="page-actions">
              <Button type="submit" disabled={busy}>
                {busy ? "Saving…" : target ? "Save target" : "Create target"}
              </Button>
              <Button asChild variant="ghost">
                <Link to={base}>Back to targets</Link>
              </Button>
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
              <div className="field field-grow">
                <Label htmlFor="target-test-suite">Suite</Label>
                <Select
                  value={testSuiteValue === "" ? EMPTY_SELECT_VALUE : testSuiteValue}
                  onValueChange={(value) => setTestSuiteId(value === EMPTY_SELECT_VALUE ? "" : value)}
                  disabled={!canEdit}
                >
                  <SelectTrigger id="target-test-suite" aria-label="Suite" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {directSuites.length === 0 ? <SelectItem value={EMPTY_SELECT_VALUE}>No suites available</SelectItem> : null}
                    {directSuites.map((suite) => (
                      <SelectItem key={suite.id} value={suite.id}>
                        {suite.name} · {suite.cases.length} task(s)
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <Button type="button" variant="outline" onClick={runTest} disabled={testBusy || directSuites.length === 0}>
                {testBusy ? "Checking…" : "Check target capabilities"}
              </Button>
              <Button asChild variant="ghost">
                <Link to={runTargetLink(mode, target)}>Use in job</Link>
              </Button>
            </div>
          ) : (
            <div className="run-form run-form-inline">
              <div className="field field-grow">
                <Label htmlFor="target-test-input">Sample input</Label>
                <Input
                  id="target-test-input"
                  type="text"
                  value={testInput}
                  onChange={(event) => setTestInput(event.target.value)}
                  disabled={!canEdit}
                />
              </div>
              <Button type="button" variant="outline" onClick={runTest} disabled={!canEdit || testBusy || !testInput.trim()}>
                {testBusy ? "Testing…" : "Test target"}
              </Button>
            </div>
          )}
          {canEdit ? <p className="muted small">Unsaved edits are not used until you save.</p> : null}
          {testResult ? (
            <div className={`test-result ${testResult.ok ? "test-ok" : "test-fail"}`}>
              {testResult.ok ? (
                <>
                  <strong>{testResult.mode === "capability" ? "Capability check passed" : "Reply received"}</strong>
                  {testResult.actual ? <CodeBlock code={testResult.actual} copyable={false} /> : null}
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
          Existing jobs keep their pinned target snapshot. {mode === "direct" ? "This removes the target file from your self-hosted server." : "This removes the target from the workspace catalog."}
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
                : "Map a task input to your JSON endpoint and read the reply back out of the JSON response."}
            </p>
          )}
        </div>
        {loaded && INTERACTIVE_CHAT_TARGET_KINDS.has(loaded.kind) ? (
          <div className="page-actions">
            <Button asChild variant="outline" size="sm">
              <Link to={chatTargetLink(mode, loaded)}>Chat</Link>
            </Button>
          </div>
        ) : null}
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
