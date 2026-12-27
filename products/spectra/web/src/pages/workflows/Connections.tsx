import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { Button } from "@kasitek-labs/ui/button";
import { CodeBlock } from "@kasitek-labs/ui/code";
import { Disclosure } from "@kasitek-labs/ui/disclosure";
import { Input } from "@kasitek-labs/ui/input";
import { Label } from "@kasitek-labs/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@kasitek-labs/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@kasitek-labs/ui/table";
import { Textarea } from "@kasitek-labs/ui/textarea";
import { useQuery } from "../../lib/useQuery";
import { useWorkflow } from "../../state/workflow";
import { IntegrationsPanel } from "./Integrations";
import type { PrivateRunnerRecord, ProviderConnectionRecord } from "../../lib/types";
import { CopyField, EmptyState, ErrorBanner, formatDate, Loading, Modal, Notice, StatusPill } from "../../components/ui";
import {
  ActionFeedback,
  CapabilityBanner,
  ConfirmDialog,
  JsonPreview,
  MetaGrid,
  PageIntro,
  useAction,
} from "../../components/workflow";

/* ---------------------------------------------------------------- managed */

const ANY_FILTER = "__spectra_any__";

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

function ManagedConnections() {
  const { client, sourceKey, epoch, canEdit, canRun } = useWorkflow();
  const overviewQuery = useQuery(["connections-overview", sourceKey, epoch], (signal) => client.connectionsOverview(signal));
  const presetsQuery = useQuery(["provider-presets", sourceKey, epoch], (signal) => client.providerPresets(signal));
  const runnersQuery = useQuery(["connections-runners", sourceKey, epoch], (signal) => client.listRunners(signal));
  const action = useAction();

  const overview = overviewQuery.data;
  const presets = useMemo(() => presetsQuery.data ?? [], [presetsQuery.data]);
  const providers = overview?.providers ?? [];
  const targets = overview?.agentTargets ?? [];
  const runners = runnersQuery.data?.runners ?? [];

  const [providerForm, setProviderForm] = useState<ProviderFormState>(emptyProviderForm);
  const [providerModalOpen, setProviderModalOpen] = useState(false);
  const [editingProviderId, setEditingProviderId] = useState<string | null>(null);
  const [deleteProvider, setDeleteProvider] = useState<ProviderConnectionRecord | null>(null);
  const [testResults, setTestResults] = useState<Record<string, Record<string, unknown>>>({});
  const [providerModels, setProviderModels] = useState<Record<string, { provider: string; models: Array<{ id: string; name?: string }> }>>({});

  const [runnerModalOpen, setRunnerModalOpen] = useState(false);
  const [runnerId, setRunnerId] = useState("");
  const [runnerName, setRunnerName] = useState("");
  const [runnerGrantTtl, setRunnerGrantTtl] = useState("900");
  const [runnerPairingTtl, setRunnerPairingTtl] = useState("600");
  const [pairingInfo, setPairingInfo] = useState<Record<string, unknown> | null>(null);
  const [revokeRunner, setRevokeRunner] = useState<PrivateRunnerRecord | null>(null);
  const [revokeReason, setRevokeReason] = useState("");
  const [assignRunId, setAssignRunId] = useState("");
  const [assignRunnerId, setAssignRunnerId] = useState("");
  const [runnerJobs, setRunnerJobs] = useState<Record<string, Array<Record<string, unknown>>>>({});

  const loadRunnerJobs = async (runnerId: string) => {
    const result = await action.run(() => client.runnerJobs(runnerId));
    if (result) setRunnerJobs((current) => ({ ...current, [runnerId]: result }));
  };

  const openCreateProvider = () => {
    const first = presets[0] ?? { id: "openai", name: "OpenAI", baseUrl: "https://api.openai.com/v1", authMode: "secret-ref", defaultModel: "gpt-4.1-mini" };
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

  const createRunner = async (event: FormEvent) => {
    event.preventDefault();
    const result = await action.run(
      () =>
        client.createRunner({
          ...(runnerId.trim() ? { id: runnerId.trim() } : {}),
          ...(runnerName.trim() ? { name: runnerName.trim() } : {}),
          grantTtlSeconds: Number(runnerGrantTtl) || 900,
          pairingTtlSeconds: Number(runnerPairingTtl) || 600,
        }),
      "Private runner created with a short-lived pairing token.",
    );
    if (result) {
      setRunnerModalOpen(false);
      setRunnerId("");
      setRunnerName("");
      setPairingInfo(result);
      runnersQuery.reload();
      overviewQuery.reload();
    }
  };

  const issuePairing = async (runner: PrivateRunnerRecord) => {
    const result = await action.run(() => client.runnerPairingToken(runner.id, {}), "New pairing token issued.");
    if (result) {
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
    if (ok !== undefined) {
      setRevokeRunner(null);
      setRevokeReason("");
      runnersQuery.reload();
      overviewQuery.reload();
    }
  };

  const assignRun = async (clear: boolean) => {
    if (!assignRunId.trim()) return;
    const runnerIdValue = clear ? null : assignRunnerId;
    if (!clear && !runnerIdValue) return;
    const result = await action.run(
      () => client.assignRunRunner(assignRunId.trim(), runnerIdValue),
      clear ? "Run cleared from private runner (managed workers will execute it)." : "Run assigned to private runner. In-flight trials are not interrupted.",
    );
    if (result) {
      setAssignRunId("");
    }
  };

  useEffect(() => {
    if (!pairingInfo?.pairingToken) return;
    const timer = setInterval(() => runnersQuery.reload(), 4000);
    return () => clearInterval(timer);
  }, [pairingInfo?.pairingToken]);

  const oauth = overview?.oauth;
  const serverUrl = typeof window !== "undefined" ? window.location.origin : "https://spectra.example.com";
  const pairingCommand = pairingInfo?.pairingToken
    ? `SPECTRA_RUNNER_SECRET_API_KEY=... pnpm --filter @kasitek/spectra-api runner -- \\\n  --server ${serverUrl} \\\n  --pairing-token ${String(pairingInfo.pairingToken)} \\\n  --data-dir ./spectra-runner-data`
    : "";

  return (
    <div className="stack">
      <ActionFeedback error={action.error} notice={action.notice} />

      {overviewQuery.loading && !overview ? <Loading label="Loading connections…" /> : null}
      <ErrorBanner error={overviewQuery.error} onRetry={overviewQuery.reload} />

      <section className="panel stack">
        <div className="panel-head">
          <h2>Spectra server</h2>
          <span className="chip">managed control plane</span>
        </div>
        {overview?.spectraServer ? (
          <MetaGrid
            entries={[
              ["Workspace / server", overview.spectraServer.name ?? overview.spectraServer.id ?? "—"],
              ["API base", <code key="api">{overview.spectraServer.apiBase ?? "—"}</code>],
              ["Auth mode", overview.spectraServer.authMode ?? "—"],
              ["RBAC", <JsonPreview key="rbac" value={overview.spectraServer.rbac ?? {}} />],
            ]}
          />
        ) : null}
        <p className="muted small">
          The Spectra server hosts identity, workspace storage, and managed execution. Agent targets are the agents under test;
          model providers hold credentials by secret reference; private runners execute trials outside hosted workers.
        </p>
      </section>

      <div className="workflow-grid">
        <section className="panel stack">
          <div className="panel-head">
            <h2>Agent targets</h2>
            <Button asChild variant="outline" size="sm">
              <Link to="/targets">Manage targets</Link>
            </Button>
          </div>
          <p className="muted small">
            Targets are the agents under test (fixtures or HTTP JSON endpoints). They are distinct from model provider connections and
            from private runners.
          </p>
          {targets.length === 0 ? <EmptyState title="No agent targets yet">Add a target in Targets to execute suites against it.</EmptyState> : null}
          {targets.map((target) => {
            const id = String(target.id ?? "");
            const config = (target.config ?? {}) as Record<string, unknown>;
            const test = testResults[id];
            return (
              <div className="revision-row" key={id}>
                <div>
                  <strong>{String(target.name ?? id)}</strong>{" "}
                  <span className="kind-badge">{String(target.kind ?? "target")}</span>
                  <div className="muted small">
                    <code>{id}</code> {config.url ? `· ${String(config.url)}` : config.variant ? `· sample ${String(config.variant)}` : ""}
                    {config.secretRef ? ` · secretRef ${String(config.secretRef)}` : ""}
                  </div>
                  {test ? (
                    <div className="small" style={{ marginTop: 6 }}>
                      <StatusPill status={String((test.test as Record<string, unknown> | undefined)?.ok ?? test.ok ?? "tested")} />
                      <span className="muted"> {String((test.test as Record<string, unknown> | undefined)?.message ?? (test.test as Record<string, unknown> | undefined)?.actual ?? "")}</span>
                    </div>
                  ) : null}
                </div>
                {canEdit ? (
                  <Button variant="outline" size="sm" type="button" onClick={() => testConnection(id)} disabled={action.busy}>
                    Test
                  </Button>
                ) : null}
              </div>
            );
          })}
        </section>

        <AgentServersPanel />
      </div>

      <section className="panel stack">
        <div className="panel-head">
          <h2>Model providers</h2>
          <div className="chip-row" style={{ margin: 0 }}>
            {canEdit ? (
              <Button variant="default" size="sm" type="button" onClick={openCreateProvider}>
                Add provider
              </Button>
            ) : null}
            <Button variant="outline" size="sm" type="button" onClick={overviewQuery.reload}>
              Refresh
            </Button>
          </div>
        </div>
        {providers.length === 0 ? <EmptyState title="No provider connections yet">Add a provider preset and reference a workspace secret.</EmptyState> : null}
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
      </section>

      <section className="panel stack">
        <div className="panel-head">
          <h2>Private runners</h2>
          <div className="chip-row" style={{ margin: 0 }}>
            {canEdit ? (
              <Button variant="default" size="sm" type="button" onClick={() => setRunnerModalOpen(true)}>
                New private runner
              </Button>
            ) : null}
            <Button variant="outline" size="sm" type="button" onClick={() => { runnersQuery.reload(); overviewQuery.reload(); }}>
              Refresh
            </Button>
          </div>
        </div>
        <p className="muted small">
          Private runners run outbound from your infrastructure. Pair with a short-lived single-use token; runtime grants are short-lived
          and revocable. Target credentials resolve only on the runner (<code>SPECTRA_RUNNER_SECRET_&lt;REF&gt;</code> or runner
          credentials). Private runs never silently fall back to managed workers.
        </p>
        {runnersQuery.data?.serverId ? (
          <p className="muted small">
            Server ID: <code>{runnersQuery.data.serverId}</code> — runner state is bound to this host so isolated servers reject each other's grants.
          </p>
        ) : null}
        <ErrorBanner error={runnersQuery.error} onRetry={runnersQuery.reload} />
        {runners.length === 0 ? <EmptyState title="No private runners yet">Create a runner to pair an outbound worker.</EmptyState> : null}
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
                        <Button variant="ghost" size="sm"
                          type="button"
                          onClick={() => void loadRunnerJobs(runner.id)}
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

        {Object.entries(runnerJobs).map(([runnerId, jobs]) => {
          const runner = runners.find((item) => item.id === runnerId);
          return (
            <div className="panel stack" key={runnerId} data-testid={`runner-boundary-${runnerId}`} style={{ background: "var(--surface-2)" }}>
              <div className="panel-head">
                <h3>Execution boundary — {runner?.name ?? runnerId}</h3>
                <Button variant="ghost" size="sm" type="button" onClick={() => void loadRunnerJobs(runnerId)}>
                  Refresh jobs
                </Button>
              </div>
              <p className="muted small">
                <strong>Leaves the workspace:</strong> case prompts/inputs, expected outputs, grader definitions, plan IDs, target name/kind/config and
                credential reference names. <strong>Stays local to the runner:</strong> target credential values (<code>SPECTRA_RUNNER_SECRET_&lt;REF&gt;</code>).
                <strong> Returns to the workspace:</strong> actual output, latency, cost and bounded error text; the hosted server recomputes grades,
                pass/fail, verdicts and canonical fingerprints.
              </p>
              {jobs.length === 0 ? <p className="muted small">No runner jobs have been dispatched or queued for this runner.</p> : null}
              {jobs.map((job) => {
                const outbound = (job.outbound ?? {}) as Record<string, unknown>;
                const returned = (job.returned ?? null) as Record<string, unknown> | null;
                return (
                  <div className="revision-row" key={String(job.trialId)}>
                    <div>
                      <strong>{String(job.caseTitle ?? job.caseId ?? "case")}</strong> <code className="muted">{String(job.caseId ?? "")}</code>{" "}
                      <StatusPill status={String(job.status ?? "queued")} />
                      <div className="muted small">
                        run <code>{String(job.runId ?? "")}</code> · trial <code>{String(job.trialId ?? "")}</code> · worker{" "}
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
            </div>
          );
        })}

        {canRun ? (
          <div className="panel stack" style={{ background: "var(--surface-2)" }}>
            <h3>Assign a queued/running run to a runner</h3>
            <p className="muted small">Switching placement keeps in-flight trials on their original runner; remaining trials use the new runner.</p>
            <div className="field-row">
              <Label className="field field-grow">
                <span>Run ID</span>
                <Input value={assignRunId} onChange={(event) => setAssignRunId(event.target.value)} placeholder="run id" />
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
              <Button variant="default" type="button" style={{ alignSelf: "end" }} onClick={() => assignRun(false)} disabled={action.busy || !assignRunId.trim() || !assignRunnerId}>
                Assign
              </Button>
              <Button variant="outline" type="button" style={{ alignSelf: "end" }} onClick={() => assignRun(true)} disabled={action.busy || !assignRunId.trim()}>
                Clear to managed
              </Button>
            </div>
          </div>
        ) : null}
      </section>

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
            <p className="muted small">API keys are never shown. The secret reference must exist as a workspace secret; provider tests resolve it server-side.</p>
            <ActionFeedback error={action.error} />
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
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
                <span>Pairing token TTL (seconds, max 600)</span>
                <Input value={runnerPairingTtl} onChange={(event) => setRunnerPairingTtl(event.target.value)} inputMode="numeric" />
              </Label>
            </div>
            <p className="muted small">Creation issues a single-use pairing token bound to this server ID. The runner exchanges it for short-lived, revocable runtime grants.</p>
            <ActionFeedback error={action.error} />
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <Button variant="outline" type="button" onClick={() => setRunnerModalOpen(false)}>
                Cancel
              </Button>
              <Button variant="default" type="submit" disabled={action.busy}>
                Create runner & pairing token
              </Button>
            </div>
          </form>
        </Modal>
      ) : null}

      {pairingInfo?.pairingToken ? (
        <Modal title="Pair private runner" onClose={() => setPairingInfo(null)} wide>
          <div className="stack">
            <Notice tone="warning">
              This pairing token is short-lived and can be used once. Start the outbound runner command before it expires; issue a new token
              from the runner row if needed.
            </Notice>
            <MetaGrid
              entries={[
                ["Runner ID", <code key="rid">{String(pairingInfo.runnerId ?? (pairingInfo.runner as Record<string, unknown> | undefined)?.id ?? "")}</code>],
                ["Server ID", <code key="sid">{String(pairingInfo.serverId ?? "")}</code>],
                ["Pairing expires", formatDate(String(pairingInfo.pairingExpiresAt ?? ""))],
              ]}
            />
            <CopyField label="pairing token" value={String(pairingInfo.pairingToken)} />
            <div>
              <span className="muted small">Run the outbound worker from the Spectra API package:</span>
              <CodeBlock code={pairingCommand} copyable={false} />
            </div>
            <p className="muted small">
              Provide target credentials with environment variables like <code>SPECTRA_RUNNER_SECRET_API_KEY</code>. Runner state is
              saved under the data directory so offline results flush on reconnect without managed fallback.
            </p>
            <div style={{ display: "flex", justifyContent: "flex-end" }}>
              <Button variant="default" type="button" onClick={() => setPairingInfo(null)}>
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
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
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
    </div>
  );
}

function AgentServersPanel() {
  const { client, sourceKey, epoch, canEdit } = useWorkflow();
  const overviewQuery = useQuery(["agent-server-connections", sourceKey, epoch], (signal) => client.connectionsOverview(signal));
  const action = useAction();
  const connections = overviewQuery.data?.agentServers ?? [];

  const [connectOpen, setConnectOpen] = useState(false);
  const [label, setLabel] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [connectResult, setConnectResult] = useState<Record<string, unknown> | null>(null);
  const [removeTarget, setRemoveTarget] = useState<Record<string, unknown> | null>(null);
  const [healthResults, setHealthResults] = useState<Record<string, Array<Record<string, unknown>>>>({});
  const [agentLists, setAgentLists] = useState<Record<string, Array<Record<string, unknown>>>>({});

  const [oauthBaseUrl, setOauthBaseUrl] = useState("");
  const [oauthLabel, setOauthLabel] = useState("");
  const [oauthSessionId, setOauthSessionId] = useState<string | null>(null);
  const [oauthState, setOauthState] = useState<Record<string, unknown> | null>(null);

  const connectAgent = async (event: FormEvent) => {
    event.preventDefault();
    const result = await action.run(
      () => client.connectAgentServer({ baseUrl: baseUrl.trim(), apiKey, ...(label.trim() ? { label: label.trim() } : {}) }),
      "Agent server connected.",
    );
    if (result) {
      setConnectResult(result);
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

  const checkHealth = async (id: string) => {
    const result = await action.run(() => client.connectionHealth(id));
    if (result) setHealthResults((current) => ({ ...current, [id]: result }));
  };

  const viewAgents = async (id: string) => {
    const result = await action.run(() => client.connectionAgents(id));
    if (result) setAgentLists((current) => ({ ...current, [id]: result }));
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

  return (
    <>
      <section className="panel stack">
        <div className="panel-head">
          <h2>Agent servers &amp; OAuth</h2>
          <div className="chip-row" style={{ margin: 0 }}>
            {canEdit ? (
              <Button variant="default" size="sm" type="button" onClick={() => setConnectOpen(true)}>
                Add agent server
              </Button>
            ) : null}
            <Button variant="outline" size="sm" type="button" onClick={overviewQuery.reload}>
              Refresh
            </Button>
          </div>
        </div>
        <p className="muted small">
          Connect remote agent/provider servers with an API key or PKCE OAuth. These connections are separate from Spectra targets, model
          provider records, and private runners.
        </p>
        <ActionFeedback error={action.error} notice={action.notice} />
        <ErrorBanner error={overviewQuery.error} onRetry={overviewQuery.reload} />
        {overviewQuery.loading && !overviewQuery.data ? <Loading label="Loading agent servers…" /> : null}
        {connections.length === 0 && !overviewQuery.loading ? (
          <EmptyState title="No agent servers connected">Add an agent server with an API key or start OAuth below.</EmptyState>
        ) : null}
        {connections.map((connection) => {
          const id = String(connection.id ?? "");
          return (
            <div className="revision-row" key={id}>
              <div>
                <strong>{String(connection.label ?? connection.name ?? id)}</strong>{" "}
                <span className="chip">{String(connection.authType ?? "apiKey")}</span>
                <div className="muted small">
                  <code>{id}</code> · <code>{String(connection.baseUrl ?? "")}</code>
                </div>
                {healthResults[id] ? (
                  <Disclosure className="events-panel" style={{ marginTop: 6 }} summaryClassName="small muted" summary="Health result">
                    <JsonPreview value={healthResults[id]} />
                  </Disclosure>
                ) : null}
                {agentLists[id] ? (
                  <div className="small" style={{ marginTop: 6 }}>
                    <strong>Agents ({agentLists[id].length}):</strong>{" "}
                    {agentLists[id].map((agent) => String(agent.name ?? agent.id ?? "")).join(", ") || "none"}
                  </div>
                ) : null}
              </div>
              <div className="chip-row" style={{ margin: 0 }}>
                <Button variant="ghost" size="sm" type="button" onClick={() => checkHealth(id)} disabled={action.busy}>
                  Health
                </Button>
                <Button variant="ghost" size="sm" type="button" onClick={() => viewAgents(id)} disabled={action.busy}>
                  Agents
                </Button>
                {canEdit ? (
                  <Button variant="destructive" size="sm" type="button" onClick={() => setRemoveTarget(connection)}>
                    Remove
                  </Button>
                ) : null}
              </div>
            </div>
          );
        })}
        {connectResult ? (
          <div className="stack">
            <Notice tone="success">Connected agent server and discovered agents.</Notice>
            <JsonPreview value={connectResult} />
          </div>
        ) : null}
      </section>

      <section className="panel stack">
        <div className="panel-head">
          <h2>Connect with OAuth</h2>
        </div>
        <p className="muted small">
          OAuth uses a short-lived server-side session with PKCE state validation. Complete authorization in the opened page; the browser polls
          until the connection is ready and the token is encrypted at rest.
        </p>
        {canEdit ? (
          <form className="stack" onSubmit={startOauth}>
            <Label className="field">
              <span>Agent server base URL</span>
              <Input value={oauthBaseUrl} onChange={(event) => setOauthBaseUrl(event.target.value)} placeholder="https://agent-server.example.com" required />
            </Label>
            <Label className="field">
              <span>Label (optional)</span>
              <Input value={oauthLabel} onChange={(event) => setOauthLabel(event.target.value)} />
            </Label>
            <div>
              <Button variant="default" type="submit" disabled={action.busy || !oauthBaseUrl.trim() || Boolean(oauthSessionId)}>
                {oauthSessionId ? "Waiting for authorization…" : "Start OAuth"}
              </Button>
            </div>
          </form>
        ) : null}
        {oauthState ? (
          <div className="stack">
            <div className="chip-row" style={{ margin: 0 }}>
              <StatusPill status={String(oauthState.status ?? "pending")} />
              {oauthState.sessionId ? <span className="muted small">session {String(oauthState.sessionId)}</span> : null}
            </div>
            {oauthState.authUrl ? (
              <p className="small">
                Open the authorization URL:{" "}
                <a href={String(oauthState.authUrl)} target="_blank" rel="noopener noreferrer">
                  {String(oauthState.authUrl)}
                </a>
              </p>
            ) : null}
            {oauthState.error ? <Notice tone="error">{String(oauthState.error)}</Notice> : null}
            {oauthState.connection ? (
              <div className="small">
                Connected <code>{String((oauthState.connection as Record<string, unknown>).id ?? "")}</code>
                {Array.isArray(oauthState.agents) && oauthState.agents.length > 0 ? ` · ${oauthState.agents.length} agent(s)` : ""}
              </div>
            ) : null}
            <div>
              <Button variant="outline" size="sm"
                type="button"
                onClick={() => {
                  setOauthSessionId(null);
                  setOauthState(null);
                }}
              >
                Dismiss
              </Button>
            </div>
          </div>
        ) : null}
      </section>

      {connectOpen ? (
        <Modal title="Add agent server" onClose={() => setConnectOpen(false)}>
          <form className="stack" onSubmit={connectAgent}>
            <Label className="field">
              <span>Base URL</span>
              <Input value={baseUrl} onChange={(event) => setBaseUrl(event.target.value)} placeholder="https://agent-server.example.com" required />
            </Label>
            <Label className="field">
              <span>API key</span>
              <Input type="password" value={apiKey} onChange={(event) => setApiKey(event.target.value)} required autoComplete="off" />
              <small>The key is encrypted at rest and never returned by the API.</small>
            </Label>
            <Label className="field">
              <span>Label (optional)</span>
              <Input value={label} onChange={(event) => setLabel(event.target.value)} />
            </Label>
            <div className="page-actions">
              <Button variant="outline" type="button" onClick={() => setConnectOpen(false)}>
                Cancel
              </Button>
              <Button variant="default" type="submit" disabled={action.busy || !baseUrl.trim() || !apiKey}>
                Connect agent server
              </Button>
            </div>
          </form>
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
          This removes the agent-server connection and its encrypted credential from this workspace.
        </ConfirmDialog>
      ) : null}
    </>
  );
}

/* ----------------------------------------------------------------- direct */

function DirectConnections() {
  const { client, sourceKey, epoch } = useWorkflow();
  const overviewQuery = useQuery(["connections-overview", sourceKey, epoch], (signal) => client.connectionsOverview(signal));
  const action = useAction();
  const overview = overviewQuery.data;
  const connections = overview?.agentServers ?? [];
  const targets = overview?.agentTargets ?? [];

  const [connectOpen, setConnectOpen] = useState(false);
  const [label, setLabel] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [connectResult, setConnectResult] = useState<Record<string, unknown> | null>(null);
  const [removeTarget, setRemoveTarget] = useState<Record<string, unknown> | null>(null);
  const [healthResults, setHealthResults] = useState<Record<string, Array<Record<string, unknown>>>>({});
  const [agentLists, setAgentLists] = useState<Record<string, Array<Record<string, unknown>>>>({});

  const [oauthBaseUrl, setOauthBaseUrl] = useState("");
  const [oauthLabel, setOauthLabel] = useState("");
  const [oauthSessionId, setOauthSessionId] = useState<string | null>(null);
  const [oauthState, setOauthState] = useState<Record<string, unknown> | null>(null);

  const connectAgent = async (event: FormEvent) => {
    event.preventDefault();
    const result = await action.run(
      () => client.connectAgentServer({ baseUrl: baseUrl.trim(), apiKey, ...(label.trim() ? { label: label.trim() } : {}) }),
      "Agent server connected.",
    );
    if (result) {
      setConnectResult(result);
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

  const checkHealth = async (id: string) => {
    const result = await action.run(() => client.connectionHealth(id));
    if (result) setHealthResults((current) => ({ ...current, [id]: result }));
  };

  const viewAgents = async (id: string) => {
    const result = await action.run(() => client.connectionAgents(id));
    if (result) setAgentLists((current) => ({ ...current, [id]: result }));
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
        // Keep polling until the session resolves or user closes it.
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
    <div className="stack">
      <ActionFeedback error={action.error} notice={action.notice} />
      <ErrorBanner error={overviewQuery.error} onRetry={overviewQuery.reload} />
      {overviewQuery.loading && !overview ? <Loading label="Loading direct connections…" /> : null}

      <section className="panel stack">
        <div className="panel-head">
          <h2>Spectra server (direct)</h2>
          <span className="chip">self-hosted</span>
        </div>
        <MetaGrid
          entries={[
            ["Server", overview?.spectraServer?.name ?? "—"],
            ["API base", <code key="api">{overview?.spectraServer?.apiBase ?? "—"}</code>],
            ["Auth mode", overview?.spectraServer?.authMode ?? "—"],
            ["RBAC scope", String((overview?.spectraServer?.rbac as Record<string, unknown> | undefined)?.scope ?? "direct server token")],
          ]}
        />
        <p className="muted small">
          In direct mode the browser talks only to your self-hosted server. Hosted provider records, private runner pairing, and managed
          workspace identity are not involved.
        </p>
      </section>

      <div className="workflow-grid">
        <section className="panel stack">
          <div className="panel-head">
            <h2>Agent server connections</h2>
            <div className="chip-row" style={{ margin: 0 }}>
              <Button variant="default" size="sm" type="button" onClick={() => setConnectOpen(true)}>
                Add connection
              </Button>
              <Button variant="outline" size="sm" type="button" onClick={overviewQuery.reload}>
                Refresh
              </Button>
            </div>
          </div>
          <p className="muted small">Agent servers are remote agent/provider endpoints connected with an API key. Kept separate from targets and from the Spectra server itself.</p>
          {connections.length === 0 ? <EmptyState title="No agent-server connections yet">Connect an agent server or start OAuth below.</EmptyState> : null}
          {connections.map((connection) => {
            const id = String(connection.id ?? "");
            return (
              <div className="revision-row" key={id}>
                <div>
                  <strong>{String(connection.label ?? connection.name ?? id)}</strong>{" "}
                  <span className="chip">agent server</span>
                  <div className="muted small">
                    <code>{id}</code> · <code>{String(connection.baseUrl ?? "")}</code>
                  </div>
                  {healthResults[id] ? (
                    <Disclosure className="events-panel" style={{ marginTop: 6 }} summaryClassName="small muted" summary="Health result">
                      <JsonPreview value={healthResults[id]} />
                    </Disclosure>
                  ) : null}
                  {agentLists[id] ? (
                    <div className="small" style={{ marginTop: 6 }}>
                      <strong>Agents ({agentLists[id].length}):</strong>{" "}
                      {agentLists[id].map((agent) => String(agent.name ?? agent.id ?? "")).join(", ") || "none"}
                    </div>
                  ) : null}
                </div>
                <div className="chip-row" style={{ margin: 0 }}>
                  <Button variant="ghost" size="sm" type="button" onClick={() => checkHealth(id)} disabled={action.busy}>
                    Health
                  </Button>
                  <Button variant="ghost" size="sm" type="button" onClick={() => viewAgents(id)} disabled={action.busy}>
                    Agents
                  </Button>
                  <Button variant="destructive" size="sm" type="button" onClick={() => setRemoveTarget(connection)}>
                    Remove
                  </Button>
                </div>
              </div>
            );
          })}
          {connectResult ? (
            <div className="stack">
              <Notice tone="success">Connected agent server and discovered agents.</Notice>
              <JsonPreview value={connectResult} />
            </div>
          ) : null}
        </section>

        <section className="panel stack">
          <div className="panel-head">
            <h2>Connect with OAuth</h2>
          </div>
          <p className="muted small">
            Direct servers support the agent-server OAuth flow. Spectra shows the authorization URL and polls the session until the
            connection is ready.
          </p>
          <form className="stack" onSubmit={startOauth}>
            <Label className="field">
              <span>Agent server base URL</span>
              <Input value={oauthBaseUrl} onChange={(event) => setOauthBaseUrl(event.target.value)} placeholder="https://agent-server.example.com" required />
            </Label>
            <Label className="field">
              <span>Label (optional)</span>
              <Input value={oauthLabel} onChange={(event) => setOauthLabel(event.target.value)} />
            </Label>
            <div>
              <Button variant="default" type="submit" disabled={action.busy || !oauthBaseUrl.trim() || Boolean(oauthSessionId)}>
                {oauthSessionId ? "Waiting for authorization…" : "Start OAuth"}
              </Button>
            </div>
          </form>
          {oauthState ? (
            <div className="stack">
              <div className="chip-row" style={{ margin: 0 }}>
                <StatusPill status={String(oauthState.status ?? "pending")} />
                {oauthState.sessionId ? <span className="muted small">session {String(oauthState.sessionId)}</span> : null}
              </div>
              {oauthState.authUrl ? (
                <p className="small">
                  Open the authorization URL in your browser:{" "}
                  <a href={String(oauthState.authUrl)} target="_blank" rel="noopener noreferrer">
                    {String(oauthState.authUrl)}
                  </a>
                </p>
              ) : null}
              {oauthState.error ? <Notice tone="error">{String(oauthState.error)}</Notice> : null}
              {oauthState.connection ? (
                <div className="small">
                  Connected <code>{String((oauthState.connection as Record<string, unknown>).id ?? "")}</code>
                  {(Array.isArray(oauthState.agents) && oauthState.agents.length > 0) ? ` · ${oauthState.agents.length} agent(s)` : ""}
                </div>
              ) : null}
              <div>
                <Button variant="outline" size="sm" type="button" onClick={dismissOauth}>
                  Dismiss
                </Button>
              </div>
            </div>
          ) : null}
        </section>
      </div>

      <section className="panel stack">
        <div className="panel-head">
          <h2>Agent targets (direct)</h2>
        </div>
        <p className="muted small">
          Direct targets execute on the self-hosted server under its local network policy. Hosted target trust checks are not available
          in direct mode; hosted provider records and private runners are managed-workspace features.
        </p>
        {targets.length === 0 ? <p className="muted small">No direct targets listed.</p> : null}
        {targets.map((target) => {
          const id = String(target.id ?? "");
          const config = (target.config ?? {}) as Record<string, unknown>;
          return (
            <div className="revision-row" key={id}>
              <div>
                <strong>{String(target.name ?? id)}</strong> <span className="kind-badge">{String(target.kind ?? "target")}</span>
                <div className="muted small">
                  <code>{id}</code> {config.url ? `· ${String(config.url)}` : (target as Record<string, unknown>).adapter ? `· ${String((target as Record<string, unknown>).adapter)}` : ""}
                </div>
              </div>
            </div>
          );
        })}
      </section>

      <Notice tone="info">
        <strong>Hosted-only connection types.</strong> Model provider connection records (with secret references) and private runners are
        available in managed Spectra workspaces. On direct servers, agent servers hold their own provider keys and execution is local to
        that server. Tools, MCP and web search configuration below is stored on this self-hosted server only.
      </Notice>

      {connectOpen ? (
        <Modal title="Add agent-server connection" onClose={() => setConnectOpen(false)}>
          <form className="stack" onSubmit={connectAgent}>
            <Label className="field">
              <span>Base URL</span>
              <Input value={baseUrl} onChange={(event) => setBaseUrl(event.target.value)} placeholder="https://agent-server.example.com" required />
            </Label>
            <Label className="field">
              <span>API key</span>
              <Input type="password" value={apiKey} onChange={(event) => setApiKey(event.target.value)} required autoComplete="off" />
              <small>Stored by the direct server for this connection; the browser sends it only to your self-hosted server.</small>
            </Label>
            <Label className="field">
              <span>Label (optional)</span>
              <Input value={label} onChange={(event) => setLabel(event.target.value)} />
            </Label>
            <ActionFeedback error={action.error} />
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <Button variant="outline" type="button" onClick={() => setConnectOpen(false)}>
                Cancel
              </Button>
              <Button variant="default" type="submit" disabled={action.busy || !baseUrl.trim() || !apiKey}>
                Connect agent server
              </Button>
            </div>
          </form>
        </Modal>
      ) : null}

      {removeTarget ? (
        <ConfirmDialog
          title={`Remove ${String(removeTarget.label ?? removeTarget.name ?? removeTarget.id)}?`}
          confirmLabel="Remove connection"
          danger
          busy={action.busy}
          onCancel={() => setRemoveTarget(null)}
          onConfirm={removeConnection}
        >
          This removes the agent-server connection from the direct server's connections file.
        </ConfirmDialog>
      ) : null}
    </div>
  );
}

export function ConnectionsPage() {
  const { mode } = useWorkflow();
  return (
    <div className="page">
      <PageIntro
        eyebrow="Connections"
        title={mode === "managed" ? "Connections & runners" : "Server & agent connections"}
      >
        {mode === "managed"
          ? "Server, targets, providers, runners, OAuth and integrations."
          : "Server, agent connections and targets on this host."}
      </PageIntro>
      <CapabilityBanner />
      {mode === "managed" ? <ManagedConnections /> : <DirectConnections />}
      <IntegrationsPanel />
    </div>
  );
}
