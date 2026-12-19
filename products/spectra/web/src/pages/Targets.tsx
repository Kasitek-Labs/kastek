import { useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useSpectra } from "../state/session";
import { errorMessage, hasRole, managedApi } from "../lib/managed";
import { useQuery } from "../lib/useQuery";
import type { FixtureTargetConfig, HttpTargetConfig, Target, TargetKind } from "../lib/types";
import { EmptyState, ErrorBanner, formatDate, formatPercent, Loading, Notice } from "../components/ui";

const RESERVED_HEADERS = /^(authorization|cookie|x-api-key)$/i;

export function targetSummary(target: Target): string {
  if (target.kind === "fixture") return `Deterministic sample fixture · ${(target.config as FixtureTargetConfig).variant} variant`;
  const config = target.config as HttpTargetConfig;
  return `${config.method ?? "POST"} ${config.url}${config.secretRef ? ` · secret ${config.secretRef}` : ""}`;
}

export function TargetsPage() {
  const { activeWorkspace, epoch } = useSpectra();
  const workspaceId = activeWorkspace!.id;
  const canEdit = hasRole(activeWorkspace!.role, "editor");
  const query = useQuery(["targets", workspaceId, epoch], (signal) => managedApi.targets(workspaceId, signal));

  const policy = query.data?.policy;
  return (
    <div className="page">
      <header className="page-head">
        <div>
          <span className="eyebrow">Catalog</span>
          <h1>Targets</h1>
          <p className="muted">A target is the agent under test. Snapshots are pinned on run submission and never contain secret values.</p>
        </div>
        {canEdit ? (
          <Link to="/targets/new" className="btn btn-primary">
            Connect HTTP agent
          </Link>
        ) : null}
      </header>

      <section className="policy-strip">
        <strong>Outbound policy</strong>
        <span>
          HTTPS required{policy?.allowHttpTargets ? " (HTTP allowed in this development deployment)" : ""} ·{" "}
          {policy?.allowPrivateTargets ? "private destinations allowed in this development deployment" : "private and link-local destinations blocked"} ·
          redirects blocked · bounded timeouts
        </span>
      </section>

      <ErrorBanner error={query.error} onRetry={query.reload} />
      {query.loading && !query.data ? (
        <Loading />
      ) : (query.data?.targets.length ?? 0) === 0 ? (
        <EmptyState title="No targets yet">Connect an HTTP JSON agent or add a deterministic fixture target.</EmptyState>
      ) : (
        <div className="card-grid">
          {query.data!.targets.map((target) => (
            <Link key={target.id} to={`/targets/${target.id}`} className="item-card">
              <div className="item-card-head">
                <strong>{target.name}</strong>
                <span className={`kind-badge kind-${target.kind}`}>{target.kind === "fixture" ? "sample fixture" : "HTTP JSON"}</span>
              </div>
              <code className="target-url">{targetSummary(target)}</code>
              <div className="item-card-meta">
                {target.sample ? <span className="sample-badge">Sample</span> : null}
                <span className="muted small">Updated {formatDate(target.updatedAt)}</span>
              </div>
            </Link>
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
          Value is encrypted at rest and never returned by the API or included in run snapshots. {secrets.length ? `Existing: ${secrets.join(", ")}.` : "No secrets stored yet."}
        </p>
      </div>
      {notice ? <Notice tone={notice.tone}>{notice.text}</Notice> : null}
      <div className="run-form run-form-inline">
        <label className="field">
          <span>Secret name</span>
          <input type="text" value={name} onChange={(event) => setName(event.target.value)} placeholder="agent-api-key" pattern="[a-zA-Z0-9_.-]{1,80}" />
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

function TargetForm({
  workspaceId,
  target,
  canEdit,
  onSaved,
}: {
  workspaceId: string;
  target: Target | null;
  canEdit: boolean;
  onSaved: (message: string, target: Target) => void;
}) {
  const navigate = useNavigate();
  const secretsQuery = useQuery(["target-secrets", workspaceId], (signal) => managedApi.secrets(workspaceId, signal), canEdit);
  const secrets = (secretsQuery.data?.secrets ?? []).map((secret) => secret.name);
  const existingHttp = target?.kind === "http-json" ? (target.config as HttpTargetConfig) : null;
  const existingFixture = target?.kind === "fixture" ? (target.config as FixtureTargetConfig) : null;

  const [name, setName] = useState(target?.name ?? "");
  const [kind, setKind] = useState<TargetKind>(target?.kind ?? "http-json");
  const [variant, setVariant] = useState<"good" | "broken">(existingFixture?.variant ?? "good");
  const [url, setUrl] = useState(existingHttp?.url ?? "");
  const [method, setMethod] = useState<"POST" | "PUT">(existingHttp?.method ?? "POST");
  const [requestTemplate, setRequestTemplate] = useState(existingHttp?.requestTemplate ?? '{"message":"{{input}}"}');
  const [outputPath, setOutputPath] = useState(existingHttp?.outputPath ?? "data.answer");
  const [secretRef, setSecretRef] = useState(existingHttp?.secretRef ?? "");
  const [authHeader, setAuthHeader] = useState(existingHttp?.authHeader ?? "authorization");
  const [authPrefix, setAuthPrefix] = useState(existingHttp?.authPrefix ?? "Bearer ");
  const [timeoutMs, setTimeoutMs] = useState(existingHttp?.timeoutMs ? String(existingHttp.timeoutMs) : "");
  const [headers, setHeaders] = useState<HeaderRow[]>(
    Object.entries(existingHttp?.headers ?? {}).map(([key, value]) => ({ key, value })),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [testInput, setTestInput] = useState("Say hello to a customer.");
  const [testBusy, setTestBusy] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; actual?: string; latencyMs?: number; error?: string; message?: string } | null>(null);

  const addHeader = () => setHeaders((current) => [...current, { key: "", value: "" }]);

  const buildConfig = (): HttpTargetConfig | FixtureTargetConfig => {
    if (kind === "fixture") return { variant };
    const headerMap: Record<string, string> = {};
    for (const row of headers) {
      const key = row.key.trim();
      if (!key) continue;
      if (RESERVED_HEADERS.test(key)) throw new Error(`Header "${key}" is reserved; use a workspace secret reference instead`);
      headerMap[key] = row.value;
    }
    const parsedTimeout = timeoutMs.trim() ? Number(timeoutMs) : undefined;
    if (parsedTimeout !== undefined && (!Number.isFinite(parsedTimeout) || parsedTimeout < 500 || parsedTimeout > 60_000)) {
      throw new Error("Timeout must be between 500 and 60000 ms");
    }
    return {
      url: url.trim(),
      method,
      ...(requestTemplate.trim() ? { requestTemplate } : {}),
      ...(outputPath.trim() ? { outputPath: outputPath.trim() } : {}),
      ...(Object.keys(headerMap).length ? { headers: headerMap } : {}),
      ...(secretRef ? { secretRef } : {}),
      ...(secretRef ? { authHeader: authHeader.trim() || "authorization", authPrefix } : {}),
      ...(parsedTimeout !== undefined ? { timeoutMs: parsedTimeout } : {}),
    };
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const config = buildConfig();
      const result = target
        ? await managedApi.updateTarget(workspaceId, target.id, { name: name.trim(), kind, config })
        : await managedApi.createTarget(workspaceId, { name: name.trim(), kind, config });
      onSaved(target ? "Target updated." : "Target created. Run a quick test or submit a run.", result.target);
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
      const result = await managedApi.testTarget(workspaceId, target.id, testInput);
      setTestResult(result);
    } catch (caught) {
      setTestResult({ ok: false, error: "request_failed", message: errorMessage(caught) });
    } finally {
      setTestBusy(false);
    }
  };

  return (
    <div className="stack">
      <section className="panel">
        <div className="panel-head">
          <h2>{target ? "Target configuration" : "New target"}</h2>
          {target ? <span className="muted small">Created {formatDate(target.createdAt)}</span> : null}
        </div>
        {error ? <Notice tone="error">{error}</Notice> : null}
        <form className="form-stack" onSubmit={save}>
          <div className="field-row">
            <label className="field">
              <span>Name</span>
              <input type="text" value={name} disabled={!canEdit} onChange={(event) => setName(event.target.value)} required maxLength={120} placeholder="Support agent (production)" />
            </label>
            <label className="field">
              <span>Target type</span>
              <select value={kind} disabled={!canEdit} onChange={(event) => setKind(event.target.value as TargetKind)}>
                <option value="http-json">HTTP JSON endpoint</option>
                <option value="fixture">Deterministic fixture</option>
              </select>
            </label>
          </div>

          {kind === "fixture" ? (
            <label className="field">
              <span>Fixture variant</span>
              <select value={variant} disabled={!canEdit} onChange={(event) => setVariant(event.target.value as "good" | "broken")}>
                <option value="good">good — replies with the expected policy</option>
                <option value="broken">broken — refund window replies 14 days instead of 30</option>
              </select>
            </label>
          ) : (
            <>
              <div className="field-row">
                <label className="field field-grow">
                  <span>Endpoint URL</span>
                  <input
                    type="url"
                    className="mono"
                    value={url}
                    disabled={!canEdit}
                    onChange={(event) => setUrl(event.target.value)}
                    required
                    placeholder="https://agent.example.com/respond"
                  />
                </label>
                <label className="field">
                  <span>Method</span>
                  <select value={method} disabled={!canEdit} onChange={(event) => setMethod(event.target.value as "POST" | "PUT")}>
                    <option value="POST">POST</option>
                    <option value="PUT">PUT</option>
                  </select>
                </label>
                <label className="field">
                  <span>Timeout (ms)</span>
                  <input type="number" min={500} max={60000} value={timeoutMs} disabled={!canEdit} onChange={(event) => setTimeoutMs(event.target.value)} placeholder="20000" />
                </label>
              </div>
              <p className="muted small">
                HTTPS is required in production. Credentials in URLs, private/link-local destinations, DNS rebinding and HTTP redirects are blocked.
              </p>
              <div className="field-row">
                <label className="field">
                  <span>Request body template</span>
                  <textarea
                    rows={3}
                    className="mono"
                    value={requestTemplate}
                    disabled={!canEdit}
                    onChange={(event) => setRequestTemplate(event.target.value)}
                  />
                  <small className="muted">The placeholder {"{{input}}"} is replaced with the JSON-escaped case input.</small>
                </label>
                <label className="field">
                  <span>Reply output path</span>
                  <input type="text" className="mono" value={outputPath} disabled={!canEdit} onChange={(event) => setOutputPath(event.target.value)} />
                  <small className="muted">Dot path to the string reply, e.g. data.answer or reply.</small>
                </label>
              </div>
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
                  <input type="text" className="mono" value={authHeader} disabled={!canEdit || !secretRef} onChange={(event) => setAuthHeader(event.target.value)} placeholder="authorization" />
                </label>
                <label className="field">
                  <span>Auth prefix</span>
                  <input type="text" className="mono" value={authPrefix} disabled={!canEdit || !secretRef} onChange={(event) => setAuthPrefix(event.target.value)} placeholder="Bearer " />
                </label>
              </div>
              <div className="headers-editor">
                <div className="panel-head">
                  <strong>Non-secret headers</strong>
                  {canEdit ? (
                    <button type="button" className="btn btn-small" onClick={addHeader}>
                      Add header
                    </button>
                  ) : null}
                </div>
                {headers.length === 0 ? <p className="muted small">No extra headers. Authorization, Cookie and X-API-Key must come from a workspace secret.</p> : null}
                {headers.map((row, index) => (
                  <div className="header-row" key={index}>
                    <input
                      type="text"
                      aria-label="Header name"
                      placeholder="x-tenant"
                      className="mono"
                      value={row.key}
                      disabled={!canEdit}
                      onChange={(event) => setHeaders((current) => current.map((entry, position) => (position === index ? { ...entry, key: event.target.value } : entry)))}
                    />
                    <input
                      type="text"
                      aria-label="Header value"
                      placeholder="value"
                      className="mono"
                      value={row.value}
                      disabled={!canEdit}
                      onChange={(event) => setHeaders((current) => current.map((entry, position) => (position === index ? { ...entry, value: event.target.value } : entry)))}
                    />
                    {canEdit ? (
                      <button type="button" className="btn btn-ghost btn-small" onClick={() => setHeaders((current) => current.filter((_, position) => position !== index))}>
                        Remove
                      </button>
                    ) : null}
                  </div>
                ))}
              </div>
              {canEdit ? (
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
          )}

          {canEdit ? (
            <div className="page-actions">
              <button type="submit" className="btn btn-primary" disabled={busy}>
                {busy ? "Saving…" : target ? "Save target" : "Create target"}
              </button>
              <Link to="/targets" className="btn btn-ghost">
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
            <h2>Test this target</h2>
            <span className="muted small">Tests the saved configuration with one input</span>
          </div>
          <div className="run-form run-form-inline">
            <label className="field field-grow">
              <span>Sample input</span>
              <input type="text" value={testInput} onChange={(event) => setTestInput(event.target.value)} disabled={!canEdit} />
            </label>
            <button type="button" className="btn" onClick={runTest} disabled={!canEdit || testBusy || !testInput.trim()}>
              {testBusy ? "Testing…" : "Test target"}
            </button>
          </div>
          {target && canEdit ? <p className="muted small">Unsaved edits are not used until you save.</p> : null}
          {testResult ? (
            <div className={`test-result ${testResult.ok ? "test-ok" : "test-fail"}`}>
              {testResult.ok ? (
                <>
                  <strong>Reply received</strong>
                  <pre>{testResult.actual}</pre>
                  <span className="muted small">Latency {testResult.latencyMs} ms</span>
                </>
              ) : (
                <>
                  <strong>Target test failed · {testResult.error}</strong>
                  <p>{testResult.message}</p>
                </>
              )}
            </div>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}

export function TargetEditorPage() {
  const { targetId } = useParams();
  const { activeWorkspace, epoch } = useSpectra();
  const workspaceId = activeWorkspace!.id;
  const canEdit = hasRole(activeWorkspace!.role, "editor");
  const navigate = useNavigate();
  const [refresh, setRefresh] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const query = useQuery(
    ["target", workspaceId, epoch, targetId ?? "new", refresh],
    (signal) => managedApi.target(workspaceId, targetId!, signal),
    Boolean(targetId),
  );

  if (targetId && query.loading && !query.data) return <Loading label="Loading target…" />;
  if (targetId && query.error && !query.data) {
    return (
      <div className="page">
        <ErrorBanner error={query.error} onRetry={query.reload} />
        <Link to="/targets">Back to targets</Link>
      </div>
    );
  }

  const loaded = query.data?.target ?? null;
  return (
    <div className="page">
      <div className="breadcrumb">
        <Link to="/targets">← Targets</Link>
      </div>
      <header className="page-head">
        <div>
          <span className="eyebrow">Target</span>
          <h1>{loaded ? loaded.name : "Connect an HTTP agent"}</h1>
          {loaded ? (
            <p className="muted">
              Updated {formatDate(loaded.updatedAt)} · {targetSummary(loaded)}
            </p>
          ) : (
            <p className="muted">Map a case input to your JSON endpoint and read the reply back out of the JSON response.</p>
          )}
        </div>
      </header>
      {notice ? <Notice tone="success">{notice}</Notice> : null}
      <TargetForm
        key={`${targetId ?? "new"}:${refresh}`}
        workspaceId={workspaceId}
        target={loaded}
        canEdit={canEdit}
        onSaved={(message, saved) => {
          setNotice(message);
          if (!targetId) {
            navigate(`/targets/${saved.id}`);
          } else {
            setRefresh((value) => value + 1);
          }
        }}
      />
    </div>
  );
}
