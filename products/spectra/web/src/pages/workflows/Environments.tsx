import { useMemo, useState, type FormEvent } from "react";
import { Button } from "@kasitek-labs/ui/button";
import { Checkbox } from "@kasitek-labs/ui/checkbox";
import { Disclosure } from "@kasitek-labs/ui/disclosure";
import { Input } from "@kasitek-labs/ui/input";
import { Label } from "@kasitek-labs/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@kasitek-labs/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@kasitek-labs/ui/table";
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
            <Label className="field field-grow">
              <span>ID (optional)</span>
              <Input value={id} onChange={(event) => setId(event.target.value)} placeholder="env-nexus-dispatch" autoComplete="off" />
              <small className="muted">Lowercase letters, digits, dot, underscore or dash. Generated when omitted.</small>
            </Label>
          ) : null}
          <Label className="field field-grow">
            <span>Name</span>
            <Input value={draft.name} onChange={(event) => set("name", event.target.value)} placeholder="Nexus dispatch runtime" required />
          </Label>
        </div>
        <Label className="field">
          <span>Description (optional)</span>
          <Input value={draft.description ?? ""} onChange={(event) => set("description", event.target.value)} />
        </Label>
        <div className="field-row">
          <div className="field field-grow">
            <Label htmlFor="environment-lifecycle">Lifecycle</Label>
            <Select
              value={draft.lifecycle}
              onValueChange={(value) => setLifecycle(value as EvaluationEnvironmentLifecycle)}
            >
              <SelectTrigger id="environment-lifecycle" aria-label="Lifecycle">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="connected">connected · existing authorised server</SelectItem>
                <SelectItem value="ephemeral">ephemeral · fresh runtime per allocation</SelectItem>
                <SelectItem value="persistent">persistent · verified-reset evaluation server</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="field field-grow">
            <Label htmlFor="environment-adapter">Runtime adapter</Label>
            <Select value={draft.adapterId} onValueChange={(value) => set("adapterId", value)}>
              <SelectTrigger id="environment-adapter" aria-label="Runtime adapter">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ADAPTERS.map((adapter) => (
                  <SelectItem key={adapter} value={adapter}>
                    {adapter}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        {draft.lifecycle === "connected" ? (
          <Label className="field">
            <span>Workspace connection reference</span>
            <Input value={draft.connectionRef ?? ""} onChange={(event) => set("connectionRef", event.target.value)} placeholder="agent-server connection id" />
            <small className="muted">Reference only. Credentials stay in the workspace vault and are never sent in this definition.</small>
          </Label>
        ) : (
          <>
            <div className="field-row">
              <Label className="field field-grow">
                <span>Runtime reference</span>
                <Input value={draft.runtimeRef ?? ""} onChange={(event) => set("runtimeRef", event.target.value)} placeholder="ghcr.io/kasitek/evals-runtime:agent" />
              </Label>
              <Label className="field field-grow">
                <span>Runtime digest (immutable)</span>
                <Input value={draft.runtimeDigest ?? ""} onChange={(event) => set("runtimeDigest", event.target.value)} placeholder="sha256:…" className="mono" />
              </Label>
            </div>
            <div className="field-row">
              <div className="field field-grow">
                <Label htmlFor="environment-reset-mode">Reset mode</Label>
                <Select
                  value={draft.resetMode ?? "fresh"}
                  onValueChange={(value) => set("resetMode", value as EnvironmentDraftFields["resetMode"])}
                  disabled={draft.lifecycle === "ephemeral"}
                >
                  <SelectTrigger id="environment-reset-mode" aria-label="Reset mode">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="fresh">fresh</SelectItem>
                    <SelectItem value="verified-reset">verified-reset</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="field field-grow">
                <Label htmlFor="environment-retention-mode">Retention</Label>
                <Select
                  value={draft.retentionMode ?? "destroy-on-completion"}
                  onValueChange={(value) => set("retentionMode", value as EnvironmentDraftFields["retentionMode"])}
                >
                  <SelectTrigger id="environment-retention-mode" aria-label="Retention">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="destroy-on-completion">destroy-on-completion</SelectItem>
                    <SelectItem value="destroy-after-ttl">destroy-after-ttl</SelectItem>
                    <SelectItem value="retain-on-failure">retain-on-failure</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              {draft.lifecycle === "persistent" ? (
                <div className="field-check" style={{ alignSelf: "end", minHeight: 36 }}>
                  <Checkbox
                    id="environment-test-only"
                    checked={Boolean(draft.testOnly)}
                    onCheckedChange={(checked) => set("testOnly", checked === true)}
                  />
                  <Label htmlFor="environment-test-only">testOnly evaluation server</Label>
                </div>
              ) : null}
            </div>
            {draft.connectionRef || draft.lifecycle === "persistent" ? (
              <Label className="field">
                <span>Connection reference (optional)</span>
                <Input value={draft.connectionRef ?? ""} onChange={(event) => set("connectionRef", event.target.value)} placeholder="agent-server connection id for persistent server" />
              </Label>
            ) : null}
            <div className="field-row">
              <Label className="field">
                <span>CPU</span>
                <Input type="number" min={0.1} step={0.1} value={draft.cpu ?? ""} onChange={(event) => set("cpu", optionalNumber(event.target.value))} />
              </Label>
              <Label className="field">
                <span>Memory (MB)</span>
                <Input type="number" min={1} step={1} value={draft.memoryMb ?? ""} onChange={(event) => set("memoryMb", optionalNumber(event.target.value))} />
              </Label>
              <Label className="field">
                <span>Timeout (s)</span>
                <Input type="number" min={1} step={1} value={draft.timeoutSeconds ?? ""} onChange={(event) => set("timeoutSeconds", optionalNumber(event.target.value))} />
              </Label>
              <Label className="field">
                <span>Max cost (USD)</span>
                <Input type="number" min={0} step={0.01} value={draft.maxCostUsd ?? ""} onChange={(event) => set("maxCostUsd", optionalNumber(event.target.value))} />
              </Label>
            </div>
          </>
        )}
        <Label className="field">
          <span>Tags (comma-separated)</span>
          <Input value={tagsText} onChange={(event) => setTagsText(event.target.value)} placeholder="nightly, dispatch" />
        </Label>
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
          <Button variant="outline" type="button" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="default" type="submit" disabled={action.busy || issues.length > 0}>
            {action.busy ? "Saving…" : existing ? "Save revision" : "Create environment"}
          </Button>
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
          <Button variant="outline" size="sm" type="button" onClick={onClose}>
            Close
          </Button>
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
      <Disclosure className="events-panel" summaryClassName="small muted" summary="Capabilities & host binding">
        <JsonPreview value={{ capabilities: preview.capabilities, binding: preview.binding ?? null }} />
      </Disclosure>
    </section>
  );
}

function LeaseTable({ leases, empty }: { leases: EnvironmentLeaseRecord[]; empty: string }) {
  if (leases.length === 0) return <EmptyState title={empty} />;
  return (
    <Table className="data-table">
        <TableHeader>
          <TableRow>
            <TableHead>Lease</TableHead>
            <TableHead>Environment</TableHead>
            <TableHead>Phase</TableHead>
            <TableHead>Provider</TableHead>
            <TableHead>Cleanup</TableHead>
            <TableHead>Reset</TableHead>
            <TableHead>Expires</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {leases.map((lease) => (
            <TableRow key={lease.id}>
              <TableCell>
                <span className="mono small">{lease.id.slice(0, 8)}</span>
                {lease.endpoint?.baseUrl ? <div className="muted small mono">{lease.endpoint.baseUrl}</div> : null}
              </TableCell>
              <TableCell>
                {lease.environmentId} <span className="muted small">r{lease.environmentRevision}</span>
              </TableCell>
              <TableCell>
                <StatusPill status={lease.phase} />
              </TableCell>
              <TableCell>{lease.provider}</TableCell>
              <TableCell>
                <StatusPill status={lease.cleanupStatus} />
              </TableCell>
              <TableCell>{lease.resetStatus ?? "—"}</TableCell>
              <TableCell className="small">{lease.expiresAt ? formatDate(lease.expiresAt) : "—"}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
  );
}

function QuarantineTable({ quarantines }: { quarantines: EnvironmentQuarantineRecord[] }) {
  if (quarantines.length === 0) return <EmptyState title="No environment quarantines" />;
  return (
    <Table className="data-table">
        <TableHeader>
          <TableRow>
            <TableHead>Resource</TableHead>
            <TableHead>Provider</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>Cleanup verified</TableHead>
            <TableHead>Reason</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {quarantines.map((record) => (
            <TableRow key={record.id}>
              <TableCell className="mono small">{record.resourceId}</TableCell>
              <TableCell>{record.provider}</TableCell>
              <TableCell>
                <StatusPill status={record.status} />
              </TableCell>
              <TableCell>{record.cleanupVerified ? "verified" : "not verified"}</TableCell>
              <TableCell className="small">{record.reason}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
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
            <div className="field-check" style={{ minHeight: 32 }}>
              <Checkbox
                id="environments-include-archived"
                checked={includeArchived}
                onCheckedChange={(checked) => setIncludeArchived(checked === true)}
              />
              <Label htmlFor="environments-include-archived">Show archived</Label>
            </div>
            {canEdit ? (
              <Button variant="default" type="button" onClick={() => setEditing("new")}>
                New environment
              </Button>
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
          <Table className="data-table">
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Lifecycle</TableHead>
                  <TableHead>Adapter</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Revision</TableHead>
                  <TableHead>Updated</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {environments.map((environment) => (
                  <TableRow key={environment.id}>
                    <TableCell>
                      <Button variant="ghost" size="sm"
                        type="button"
                        style={{ paddingInline: 0 }}
                        onClick={() => {
                          setSelectedId(environment.id);
                          setPreview(null);
                          setPreviewId(null);
                        }}
                      >
                        {environment.name}
                      </Button>
                      <div className="muted small mono">{environment.id}</div>
                    </TableCell>
                    <TableCell>
                      <span className="chip">{environment.lifecycle}</span>
                    </TableCell>
                    <TableCell className="mono small">{environment.adapterId}</TableCell>
                    <TableCell>
                      <StatusPill status={environment.status} />
                    </TableCell>
                    <TableCell>r{environment.revision}</TableCell>
                    <TableCell className="small">{environment.updatedAt ? formatDate(environment.updatedAt) : "—"}</TableCell>
                    <TableCell>
                      <div className="chip-row" style={{ margin: 0, justifyContent: "flex-end" }}>
                        <Button variant="ghost" size="sm"
                          type="button"
                          onClick={() => void doPreview(environment)}
                          disabled={action.busy && previewId === environment.id}
                        >
                          {action.busy && previewId === environment.id ? "Checking…" : "Preflight"}
                        </Button>
                        {canEdit && environment.status !== "archived" ? (
                          <>
                            <Button variant="outline" size="sm" type="button" onClick={() => setEditing(environment)}>
                              Edit
                            </Button>
                            <Button variant="destructive" size="sm" type="button" onClick={() => setArchiveRecord(environment)}>
                              Archive
                            </Button>
                          </>
                        ) : null}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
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
              <Table className="data-table">
                  <TableHeader>
                    <TableRow>
                      <TableHead>Revision</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Content hash</TableHead>
                      <TableHead>Created</TableHead>
                      <TableHead>Note</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {revisions.map((revision) => (
                      <TableRow key={`${revision.id}:${revision.revision}`}>
                        <TableCell>r{revision.revision}</TableCell>
                        <TableCell>
                          <StatusPill status={revision.status} />
                        </TableCell>
                        <TableCell className="mono small">{revision.contentHash.slice(0, 16)}…</TableCell>
                        <TableCell className="small">{revision.createdAt ? formatDate(revision.createdAt) : "—"}</TableCell>
                        <TableCell className="small">{revision.note ?? "—"}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
            )}
          </div>
          <div>
            <h3>Leases</h3>
            <ErrorBanner error={leasesQuery.error} onRetry={leasesQuery.reload} />
            <LeaseTable leases={selectedLeases} empty="No leases for this environment" />
          </div>
          <Disclosure className="events-panel" summaryClassName="small muted" summary="Definition snapshot">
            <JsonPreview value={selected.raw} />
          </Disclosure>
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
