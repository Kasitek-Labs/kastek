import { useMemo, useState, type FormEvent } from "react";
import { useQuery } from "../../lib/useQuery";
import { useWorkflow } from "../../state/workflow";
import type {
  EnvironmentLeaseRecord,
  EnvironmentQuarantineRecord,
  EvaluationEnvironmentLifecycle,
  EvaluationEnvironmentPreview,
  EvaluationEnvironmentRecord,
} from "../../lib/types";
import { EmptyState, ErrorBanner, formatDate, Loading, Modal, Notice, StatusPill } from "../../components/ui";
import {
  ActionFeedback,
  CapabilityBanner,
  ConfirmDialog,
  JsonPreview,
  MetaGrid,
  PageIntro,
  useAction,
} from "../../components/workflow";
import {
  environmentDraftFromRecord,
  environmentPayloadFromDraft,
  validateEnvironmentDraft,
  type EnvironmentDraftFields,
} from "../../lib/environments";

const ADAPTERS = ["nexus-agent-server", "http-json", "agno", "codex", "opencode"] as const;

function defaultDraft(): EnvironmentDraftFields {
  return {
    name: "",
    description: "",
    lifecycle: "ephemeral",
    adapterId: "nexus-agent-server",
    connectionRef: "",
    runtimeRef: "",
    runtimeDigest: "",
    resetMode: "fresh",
    retentionMode: "destroy-on-completion",
    testOnly: false,
    cpu: 1,
    memoryMb: 512,
    timeoutSeconds: 300,
    maxCostUsd: 5,
    tags: [],
  };
}

function optionalNumber(raw: string): number | undefined {
  if (!raw.trim()) return undefined;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function EnvironmentEditor({
  existing,
  onClose,
  onSaved,
}: {
  existing?: EvaluationEnvironmentRecord;
  onClose: () => void;
  onSaved: (environment: EvaluationEnvironmentRecord) => void;
}) {
  const { client } = useWorkflow();
  const action = useAction();
  const [draft, setDraft] = useState<EnvironmentDraftFields>(() => (existing ? environmentDraftFromRecord(existing) : defaultDraft()));
  const [id, setId] = useState(existing?.id ?? "");
  const [tagsText, setTagsText] = useState((existing?.definition.tags ?? []).join(", "));
  const issues = useMemo(() => validateEnvironmentDraft({ ...draft, id: existing?.id ?? id, tags: tagsText.split(",").map((tag) => tag.trim()).filter(Boolean) }), [draft, existing?.id, id, tagsText]);
  const set = <K extends keyof EnvironmentDraftFields>(key: K, value: EnvironmentDraftFields[K]) => {
    setDraft((current) => ({ ...current, [key]: value }));
  };
  const setLifecycle = (lifecycle: EvaluationEnvironmentLifecycle) => {
    setDraft((current) => ({
      ...current,
      lifecycle,
      resetMode: lifecycle === "connected" ? "none" : lifecycle === "persistent" ? "verified-reset" : "fresh",
      retentionMode: lifecycle === "connected" ? undefined : current.retentionMode ?? "destroy-on-completion",
      testOnly: lifecycle === "persistent" ? true : false,
      adapterId: lifecycle === "connected" ? "nexus-agent-server" : current.adapterId,
    }));
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (issues.length > 0) return;
    const payload = {
      ...environmentPayloadFromDraft({
        ...draft,
        id: existing?.id ?? (id.trim() || undefined),
        tags: tagsText.split(",").map((tag) => tag.trim()).filter(Boolean),
      }),
      ...(existing ? { expectedRevision: existing.revision } : {}),
    };
    const result = existing
      ? await action.run(() => client.updateEnvironment(existing.id, payload), "Evaluation environment saved.")
      : await action.run(() => client.createEnvironment(payload), "Evaluation environment created.");
    if (result?.environment) onSaved(result.environment);
  };

  return (
    <Modal title={existing ? `Edit ${existing.name}` : "New evaluation environment"} onClose={onClose} wide>
      <form className="stack" onSubmit={submit}>
        <ActionFeedback error={action.error} notice={action.notice} />
        <div className="field-row">
          {!existing ? (
            <label className="field field-grow">
              <span>ID (optional)</span>
              <input value={id} onChange={(event) => setId(event.target.value)} placeholder="env-nexus-dispatch" autoComplete="off" />
              <small className="muted">Lowercase letters, digits, dot, underscore or dash. Generated when omitted.</small>
            </label>
          ) : null}
          <label className="field field-grow">
            <span>Name</span>
            <input value={draft.name} onChange={(event) => set("name", event.target.value)} placeholder="Nexus dispatch runtime" required />
          </label>
        </div>
        <label className="field">
          <span>Description (optional)</span>
          <input value={draft.description ?? ""} onChange={(event) => set("description", event.target.value)} />
        </label>
        <div className="field-row">
          <label className="field field-grow">
            <span>Lifecycle</span>
            <select value={draft.lifecycle} onChange={(event) => setLifecycle(event.target.value as EvaluationEnvironmentLifecycle)}>
              <option value="connected">connected · existing authorised server</option>
              <option value="ephemeral">ephemeral · fresh runtime per allocation</option>
              <option value="persistent">persistent · verified-reset evaluation server</option>
            </select>
          </label>
          <label className="field field-grow">
            <span>Runtime adapter</span>
            <select value={draft.adapterId} onChange={(event) => set("adapterId", event.target.value)}>
              {ADAPTERS.map((adapter) => (
                <option key={adapter} value={adapter}>
                  {adapter}
                </option>
              ))}
            </select>
          </label>
        </div>
        {draft.lifecycle === "connected" ? (
          <label className="field">
            <span>Workspace connection reference</span>
            <input value={draft.connectionRef ?? ""} onChange={(event) => set("connectionRef", event.target.value)} placeholder="agent-server connection id" />
            <small className="muted">Reference only. Credentials stay in the workspace vault and are never sent in this definition.</small>
          </label>
        ) : (
          <>
            <div className="field-row">
              <label className="field field-grow">
                <span>Runtime reference</span>
                <input value={draft.runtimeRef ?? ""} onChange={(event) => set("runtimeRef", event.target.value)} placeholder="ghcr.io/kasitek/evals-runtime:agent" />
              </label>
              <label className="field field-grow">
                <span>Runtime digest (immutable)</span>
                <input value={draft.runtimeDigest ?? ""} onChange={(event) => set("runtimeDigest", event.target.value)} placeholder="sha256:…" className="mono" />
              </label>
            </div>
            <div className="field-row">
              <label className="field field-grow">
                <span>Reset mode</span>
                <select value={draft.resetMode ?? "fresh"} onChange={(event) => set("resetMode", event.target.value as EnvironmentDraftFields["resetMode"])} disabled={draft.lifecycle === "ephemeral"}>
                  <option value="fresh">fresh</option>
                  <option value="verified-reset">verified-reset</option>
                </select>
              </label>
              <label className="field field-grow">
                <span>Retention</span>
                <select value={draft.retentionMode ?? "destroy-on-completion"} onChange={(event) => set("retentionMode", event.target.value as EnvironmentDraftFields["retentionMode"])}>
                  <option value="destroy-on-completion">destroy-on-completion</option>
                  <option value="destroy-after-ttl">destroy-after-ttl</option>
                  <option value="retain-on-failure">retain-on-failure</option>
                </select>
              </label>
              {draft.lifecycle === "persistent" ? (
                <label className="field-check" style={{ alignSelf: "end", minHeight: 36 }}>
                  <input type="checkbox" checked={Boolean(draft.testOnly)} onChange={(event) => set("testOnly", event.target.checked)} />
                  <span>testOnly evaluation server</span>
                </label>
              ) : null}
            </div>
            {draft.connectionRef || draft.lifecycle === "persistent" ? (
              <label className="field">
                <span>Connection reference (optional)</span>
                <input value={draft.connectionRef ?? ""} onChange={(event) => set("connectionRef", event.target.value)} placeholder="agent-server connection id for persistent server" />
              </label>
            ) : null}
            <div className="field-row">
              <label className="field">
                <span>CPU</span>
                <input type="number" min={0.1} step={0.1} value={draft.cpu ?? ""} onChange={(event) => set("cpu", optionalNumber(event.target.value))} />
              </label>
              <label className="field">
                <span>Memory (MB)</span>
                <input type="number" min={1} step={1} value={draft.memoryMb ?? ""} onChange={(event) => set("memoryMb", optionalNumber(event.target.value))} />
              </label>
              <label className="field">
                <span>Timeout (s)</span>
                <input type="number" min={1} step={1} value={draft.timeoutSeconds ?? ""} onChange={(event) => set("timeoutSeconds", optionalNumber(event.target.value))} />
              </label>
              <label className="field">
                <span>Max cost (USD)</span>
                <input type="number" min={0} step={0.01} value={draft.maxCostUsd ?? ""} onChange={(event) => set("maxCostUsd", optionalNumber(event.target.value))} />
              </label>
            </div>
          </>
        )}
        <label className="field">
          <span>Tags (comma-separated)</span>
          <input value={tagsText} onChange={(event) => setTagsText(event.target.value)} placeholder="nightly, dispatch" />
        </label>
        {issues.length > 0 ? (
          <Notice tone="warning">
            <ul className="simple-list" style={{ margin: 0 }}>
              {issues.map((issue) => (
                <li key={issue}>{issue}</li>
              ))}
            </ul>
          </Notice>
        ) : null}
        <div className="modal-actions">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={action.busy || issues.length > 0}>
            {action.busy ? "Saving…" : existing ? "Save revision" : "Create environment"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function PreviewPanel({ preview, onClose }: { preview: EvaluationEnvironmentPreview; onClose: () => void }) {
  return (
    <section className="panel stack">
      <div className="panel-head">
        <h2>Preflight · {preview.name ?? preview.environmentId}</h2>
        <div className="chip-row" style={{ margin: 0 }}>
          <StatusPill status={preview.ok ? "passed" : "blocked"} />
          <span className="chip">no provisioning</span>
          <button type="button" className="btn btn-small" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
      <MetaGrid
        entries={[
          ["Environment", `${preview.environmentId}${preview.revision !== undefined ? ` r${preview.revision}` : ""}`],
          ["Lifecycle", preview.lifecycle ?? "—"],
          ["Runner", preview.runner ? `${preview.runner.runnerId} · ${preview.runner.placement}` : "none matched"],
          ["Revisions", preview.revisions.length > 0 ? preview.revisions.map((revision) => `r${revision}`).join(", ") : "—"],
        ]}
      />
      {preview.blockers.length > 0 ? (
        <Notice tone="warning">
          <strong>Blockers:</strong> {preview.blockers.join(" · ")}
        </Notice>
      ) : (
        <Notice tone="success">Environment is compatible with an approved host runner. Launch still provisions at execution time.</Notice>
      )}
      {preview.warnings.length > 0 ? (
        <Notice tone="info">
          <strong>Warnings:</strong> {preview.warnings.join(" · ")}
        </Notice>
      ) : null}
      <details className="events-panel">
        <summary className="small muted">Capabilities & host binding</summary>
        <JsonPreview value={{ capabilities: preview.capabilities, binding: preview.binding ?? null }} />
      </details>
    </section>
  );
}

function LeaseTable({ leases, empty }: { leases: EnvironmentLeaseRecord[]; empty: string }) {
  if (leases.length === 0) return <EmptyState title={empty} />;
  return (
    <div className="table-wrap">
      <table className="data-table">
        <thead>
          <tr>
            <th>Lease</th>
            <th>Environment</th>
            <th>Phase</th>
            <th>Provider</th>
            <th>Cleanup</th>
            <th>Reset</th>
            <th>Expires</th>
          </tr>
        </thead>
        <tbody>
          {leases.map((lease) => (
            <tr key={lease.id}>
              <td>
                <span className="mono small">{lease.id.slice(0, 8)}</span>
                {lease.endpoint?.baseUrl ? <div className="muted small mono">{lease.endpoint.baseUrl}</div> : null}
              </td>
              <td>
                {lease.environmentId} <span className="muted small">r{lease.environmentRevision}</span>
              </td>
              <td>
                <StatusPill status={lease.phase} />
              </td>
              <td>{lease.provider}</td>
              <td>
                <StatusPill status={lease.cleanupStatus} />
              </td>
              <td>{lease.resetStatus ?? "—"}</td>
              <td className="small">{lease.expiresAt ? formatDate(lease.expiresAt) : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function QuarantineTable({ quarantines }: { quarantines: EnvironmentQuarantineRecord[] }) {
  if (quarantines.length === 0) return <EmptyState title="No environment quarantines" />;
  return (
    <div className="table-wrap">
      <table className="data-table">
        <thead>
          <tr>
            <th>Resource</th>
            <th>Provider</th>
            <th>Status</th>
            <th>Cleanup verified</th>
            <th>Reason</th>
          </tr>
        </thead>
        <tbody>
          {quarantines.map((record) => (
            <tr key={record.id}>
              <td className="mono small">{record.resourceId}</td>
              <td>{record.provider}</td>
              <td>
                <StatusPill status={record.status} />
              </td>
              <td>{record.cleanupVerified ? "verified" : "not verified"}</td>
              <td className="small">{record.reason}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function EnvironmentsPage() {
  const { client, sourceKey, epoch, canEdit } = useWorkflow();
  const [includeArchived, setIncludeArchived] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editing, setEditing] = useState<EvaluationEnvironmentRecord | "new" | null>(null);
  const [preview, setPreview] = useState<EvaluationEnvironmentPreview | null>(null);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [archiveRecord, setArchiveRecord] = useState<EvaluationEnvironmentRecord | null>(null);
  const action = useAction();

  const environmentsQuery = useQuery(["environments", sourceKey, epoch, includeArchived], (signal) => client.listEnvironments(includeArchived, signal));
  const leasesQuery = useQuery(["environment-leases", sourceKey, epoch], (signal) => client.listEnvironmentLeases({ limit: 100 }, signal));
  const quarantinesQuery = useQuery(["environment-quarantines", sourceKey, epoch], (signal) => client.listEnvironmentQuarantines(undefined, signal));
  const detailQuery = useQuery(
    ["environment-detail", sourceKey, epoch, selectedId ?? ""],
    (signal) => client.getEnvironment(selectedId!, undefined, signal),
    Boolean(selectedId),
  );

  const environments = environmentsQuery.data ?? [];
  const leases = leasesQuery.data ?? [];
  const quarantines = quarantinesQuery.data ?? [];
  const selected = selectedId ? detailQuery.data?.environment ?? environments.find((item) => item.id === selectedId) ?? null : null;
  const revisions = selectedId ? detailQuery.data?.revisions ?? [] : [];
  const selectedLeases = selectedId ? leases.filter((lease) => lease.environmentId === selectedId) : leases;

  const reloadAll = () => {
    environmentsQuery.reload();
    leasesQuery.reload();
    quarantinesQuery.reload();
    if (selectedId) detailQuery.reload();
  };

  const doPreview = async (environment: EvaluationEnvironmentRecord) => {
    setPreviewId(environment.id);
    const result = await action.run(() => client.previewEnvironment(environment.id, {}));
    if (result) setPreview(result);
  };

  const doArchive = async () => {
    if (!archiveRecord) return;
    const record = archiveRecord;
    setArchiveRecord(null);
    const result = await action.run(() => client.archiveEnvironment(record.id, "archived from Spectra"), "Evaluation environment archived.");
    if (result) {
      if (selectedId === record.id) setSelectedId(null);
      if (previewId === record.id) setPreview(null);
      reloadAll();
    }
  };

  return (
    <div className="page">
      <PageIntro
        eyebrow="Infrastructure"
        title="Evaluation environments"
        actions={
          <div className="chip-row" style={{ margin: 0 }}>
            <label className="field-check" style={{ minHeight: 32 }}>
              <input type="checkbox" checked={includeArchived} onChange={(event) => setIncludeArchived(event.target.checked)} />
              <span>Show archived</span>
            </label>
            {canEdit ? (
              <button type="button" className="btn btn-primary" onClick={() => setEditing("new")}>
                New environment
              </button>
            ) : null}
          </div>
        }
      >
        Where evaluations run: existing authorised servers, fresh ephemeral sandboxes, or verified-reset staging servers. Definitions hold references only.
      </PageIntro>
      <CapabilityBanner />
      <ActionFeedback error={action.error} notice={action.notice} />
      <ErrorBanner error={environmentsQuery.error} onRetry={environmentsQuery.reload} />
      {preview ? <PreviewPanel preview={preview} onClose={() => { setPreview(null); setPreviewId(null); }} /> : null}

      <section className="panel stack">
        <div className="panel-head">
          <h2>Environments</h2>
          <span className="muted small">{environments.length} defined</span>
        </div>
        {environmentsQuery.loading && !environmentsQuery.data ? (
          <Loading label="Loading environments…" />
        ) : environments.length === 0 ? (
          <EmptyState title="No evaluation environments yet">
            Create a connected, ephemeral or persistent environment to choose where regression plans execute.
          </EmptyState>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Lifecycle</th>
                  <th>Adapter</th>
                  <th>Status</th>
                  <th>Revision</th>
                  <th>Updated</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {environments.map((environment) => (
                  <tr key={environment.id}>
                    <td>
                      <button
                        type="button"
                        className="btn btn-small btn-ghost"
                        style={{ paddingInline: 0 }}
                        onClick={() => {
                          setSelectedId(environment.id);
                          setPreview(null);
                          setPreviewId(null);
                        }}
                      >
                        {environment.name}
                      </button>
                      <div className="muted small mono">{environment.id}</div>
                    </td>
                    <td>
                      <span className="chip">{environment.lifecycle}</span>
                    </td>
                    <td className="mono small">{environment.adapterId}</td>
                    <td>
                      <StatusPill status={environment.status} />
                    </td>
                    <td>r{environment.revision}</td>
                    <td className="small">{environment.updatedAt ? formatDate(environment.updatedAt) : "—"}</td>
                    <td>
                      <div className="chip-row" style={{ margin: 0, justifyContent: "flex-end" }}>
                        <button
                          type="button"
                          className="btn btn-small btn-ghost"
                          onClick={() => void doPreview(environment)}
                          disabled={action.busy && previewId === environment.id}
                        >
                          {action.busy && previewId === environment.id ? "Checking…" : "Preflight"}
                        </button>
                        {canEdit && environment.status !== "archived" ? (
                          <>
                            <button type="button" className="btn btn-small" onClick={() => setEditing(environment)}>
                              Edit
                            </button>
                            <button type="button" className="btn btn-small btn-danger" onClick={() => setArchiveRecord(environment)}>
                              Archive
                            </button>
                          </>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {selected ? (
        <section className="panel stack">
          <div className="panel-head">
            <h2>{selected.name}</h2>
            <div className="chip-row" style={{ margin: 0 }}>
              <StatusPill status={selected.status} />
              <span className="chip">r{selected.revision}</span>
              <span className="chip">{selected.lifecycle}</span>
            </div>
          </div>
          <ErrorBanner error={detailQuery.error} onRetry={detailQuery.reload} />
          <MetaGrid
            entries={[
              ["ID", selected.id],
              ["Adapter", selected.adapterId],
              ["Runtime", selected.runtimeRef ?? "—"],
              ["Digest", selected.runtimeDigest ?? "—"],
              ["Connection", selected.connectionRef ?? "—"],
              ["Content hash", selected.contentHash || "—"],
            ]}
          />
          {selected.description ? <p className="muted">{selected.description}</p> : null}
          <div>
            <h3>Revisions</h3>
            {detailQuery.loading && !detailQuery.data ? (
              <Loading label="Loading revisions…" />
            ) : revisions.length === 0 ? (
              <p className="muted small">No revision history loaded.</p>
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Revision</th>
                      <th>Status</th>
                      <th>Content hash</th>
                      <th>Created</th>
                      <th>Note</th>
                    </tr>
                  </thead>
                  <tbody>
                    {revisions.map((revision) => (
                      <tr key={`${revision.id}:${revision.revision}`}>
                        <td>r{revision.revision}</td>
                        <td>
                          <StatusPill status={revision.status} />
                        </td>
                        <td className="mono small">{revision.contentHash.slice(0, 16)}…</td>
                        <td className="small">{revision.createdAt ? formatDate(revision.createdAt) : "—"}</td>
                        <td className="small">{revision.note ?? "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
          <div>
            <h3>Leases</h3>
            <ErrorBanner error={leasesQuery.error} onRetry={leasesQuery.reload} />
            <LeaseTable leases={selectedLeases} empty="No leases for this environment" />
          </div>
          <details className="events-panel">
            <summary className="small muted">Definition snapshot</summary>
            <JsonPreview value={selected.raw} />
          </details>
        </section>
      ) : null}

      <section className="panel stack">
        <div className="panel-head">
          <h2>Active leases</h2>
          <span className="muted small">{leases.length} total</span>
        </div>
        <ErrorBanner error={leasesQuery.error} onRetry={leasesQuery.reload} />
        <LeaseTable leases={leases} empty="No environment leases recorded" />
      </section>

      <section className="panel stack">
        <div className="panel-head">
          <h2>Quarantine & cleanup</h2>
          <span className="muted small">{quarantines.length} records</span>
        </div>
        <ErrorBanner error={quarantinesQuery.error} onRetry={quarantinesQuery.reload} />
        <QuarantineTable quarantines={quarantines} />
      </section>

      {editing ? (
        <EnvironmentEditor
          {...(editing === "new" ? {} : { existing: editing })}
          onClose={() => setEditing(null)}
          onSaved={(environment) => {
            setEditing(null);
            setSelectedId(environment.id);
            reloadAll();
          }}
        />
      ) : null}
      {archiveRecord ? (
        <ConfirmDialog
          title={`Archive ${archiveRecord.name}?`}
          confirmLabel="Archive environment"
          danger
          onCancel={() => setArchiveRecord(null)}
          onConfirm={() => void doArchive()}
        >
          Archived environments cannot be edited or launched. Existing revisions remain visible for audit.
        </ConfirmDialog>
      ) : null}
    </div>
  );
}
