import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { useQuery } from "../../lib/useQuery";
import { PlanBuilder } from "./PlanBuilder";
import { useDirtyFlag, useWorkflow } from "../../state/workflow";
import type { JsonObject, PlanPreviewResult, WorkflowExecution, WorkflowPlan } from "../../lib/types";
import { EmptyState, ErrorBanner, formatDate, formatPercent, Loading, Modal, Notice, StatusPill } from "../../components/ui";
import {
  ActionFeedback,
  CapabilityBanner,
  ConfirmDialog,
  JsonEditor,
  JsonPreview,
  MetaGrid,
  PageIntro,
  downloadTextFile,
  parseJsonObject,
  useAction,
} from "../../components/workflow";

function pretty(value: unknown): string {
  return JSON.stringify(value ?? {}, null, 2);
}

function PlanPreviewPanel({ preview }: { preview: PlanPreviewResult }) {
  return (
    <div className="stack">
      <Notice tone={preview.valid ? "success" : "warning"}>
        {preview.valid ? "Plan is valid and ready to run." : "Plan has blockers and cannot be launched yet."}
      </Notice>
      {preview.blockers.length > 0 ? (
        <div>
          <strong className="small">Blockers</strong>
          <ul className="simple-list">
            {preview.blockers.map((item, index) => (
              <li key={index}>{item}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {preview.warnings.length > 0 ? (
        <div>
          <strong className="small">Warnings</strong>
          <ul className="simple-list">
            {preview.warnings.map((item, index) => (
              <li key={index}>{item}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {preview.checks.length > 0 ? (
        <ul className="simple-list">
          {preview.checks.map((check, index) => (
            <li key={index}>
              {check.ok === true ? "✓ " : check.ok === false ? "✗ " : "• "}
              {check.name ? <strong>{check.name}: </strong> : null}
              {check.message ?? ""}
            </li>
          ))}
        </ul>
      ) : null}
      {preview.counts ? (
        <div className="chip-row">
          {Object.entries(preview.counts).map(([key, value]) => (
            <span className="chip" key={key}>
              {key}: {value}
            </span>
          ))}
        </div>
      ) : null}
      {preview.matrix && preview.matrix.length > 0 ? (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Profile</th>
                <th>Suite</th>
                <th>Target</th>
                <th>Cases</th>
              </tr>
            </thead>
            <tbody>
              {preview.matrix.map((row, index) => (
                <tr key={index}>
                  <td>{String(row.profileId ?? row.profile ?? "—")}</td>
                  <td>{String(row.suiteId ?? row.suite ?? "—")}</td>
                  <td>{String(row.targetId ?? row.target ?? "—")}</td>
                  <td>{String(row.cases ?? row.caseCount ?? "—")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}

function ExecutionStatus({ execution }: { execution: WorkflowExecution }) {
  return (
    <span className="chip-row" style={{ margin: 0 }}>
      <StatusPill status={execution.status} />
      {execution.verdict ? <StatusPill status={execution.verdict} /> : null}
    </span>
  );
}

/* -------------------------------------------------------------------- list */

type CreateMode = "preset" | "json";

export function PlansPage() {
  const { client, mode, sourceKey, epoch, canEdit } = useWorkflow();
  const base = mode === "direct" ? "/direct" : "";
  const location = useLocation();
  const launchParams = useMemo(() => new URLSearchParams(location.search), [location.search]);
  const [includeArchived, setIncludeArchived] = useState(false);
  const plansQuery = useQuery(["plans", sourceKey, epoch, includeArchived], (signal) => client.listPlans(includeArchived, signal));
  const presetsQuery = useQuery(["plan-presets", sourceKey], (signal) => client.listPlanPresets(signal));
  const executionsQuery = useQuery(["all-plan-executions", sourceKey, epoch], (signal) => client.listExecutions({ limit: 200 }, signal));
  const action = useAction();
  const navigate = useNavigate();

  const [createOpen, setCreateOpen] = useState(() => Boolean(launchParams.get("newFromProfile")));
  const [createMode, setCreateMode] = useState<CreateMode>("preset");
  const [presetId, setPresetId] = useState("");
  const [newId, setNewId] = useState("");
  const [newName, setNewName] = useState("");
  const [newDescription, setNewDescription] = useState("");
  const [profileId, setProfileId] = useState(() => launchParams.get("newFromProfile") ?? "");
  const [profileRevision, setProfileRevision] = useState(() => launchParams.get("profileRevision") ?? "");
  const [suiteIds, setSuiteIds] = useState(() => launchParams.get("suiteIds") ?? "");
  const [targetId, setTargetId] = useState("");
  const [environmentId, setEnvironmentId] = useState("");
  const [environmentRevision, setEnvironmentRevision] = useState("");
  const [kind, setKind] = useState("");
  const [jsonText, setJsonText] = useState("{\n  \"id\": \"custom-plan\",\n  \"name\": \"Custom plan\",\n  \"comparisonMode\": \"agent-change\"\n}");
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState("");

  const presets = presetsQuery.data ?? [];
  const plans = plansQuery.data ?? [];
  const executions = executionsQuery.data ?? [];
  const latestExecutionByPlan = useMemo(() => {
    const map = new Map<string, WorkflowExecution>();
    for (const execution of executions) {
      const existing = map.get(execution.planId);
      const currentKey = String(execution.createdAt ?? "");
      const existingKey = String(existing?.createdAt ?? "");
      if (!existing || currentKey >= existingKey) map.set(execution.planId, execution);
    }
    return map;
  }, [executions]);

  useEffect(() => {
    if (!presetId && presets.length > 0) setPresetId(presets[0].id);
  }, [presets, presetId]);

  const createFromPreset = async (event: FormEvent) => {
    event.preventDefault();
    if (!presetId) return;
    const result = await action.run(
      () =>
        client.createPlanFromPreset(presetId, {
          ...(newId.trim() ? { id: newId.trim() } : {}),
          ...(newName.trim() ? { name: newName.trim() } : {}),
          ...(newDescription.trim() ? { description: newDescription.trim() } : {}),
          ...(profileId.trim() ? { profileId: profileId.trim() } : {}),
          ...(profileRevision.trim() && Number.isInteger(Number(profileRevision)) && Number(profileRevision) > 0
            ? { profileRevision: Number(profileRevision) }
            : {}),
          ...(suiteIds.trim() ? { suiteIds: suiteIds.split(",").map((item) => item.trim()).filter(Boolean) } : {}),
          ...(targetId.trim() ? { targetId: targetId.trim() } : {}),
          ...(kind.trim() ? { kind: kind.trim() } : {}),
          ...(environmentId.trim()
            ? {
                extra: {
                  environment: {
                    id: environmentId.trim(),
                    ...(environmentRevision.trim() && Number.isInteger(Number(environmentRevision)) && Number(environmentRevision) > 0
                      ? { revision: Number(environmentRevision) }
                      : {}),
                  },
                },
              }
            : {}),
        }),
      "Regression plan created.",
    );
    if (result?.id) {
      setCreateOpen(false);
      navigate(`${base}/plans/${encodeURIComponent(result.id)}`);
    }
  };

  const createFromJson = async (event: FormEvent) => {
    event.preventDefault();
    const parsed = parseJsonObject(jsonText);
    if (!parsed.ok) return;
    const result = await action.run(() => client.createPlanFromJson(parsed.value), "Regression plan saved.");
    if (result?.id) {
      setCreateOpen(false);
      navigate(`${base}/plans/${encodeURIComponent(result.id)}`);
    }
  };

  const importPlan = async (event: FormEvent) => {
    event.preventDefault();
    const parsed = parseJsonObject(importText);
    if (!parsed.ok) return;
    const result = await action.run(() => client.importPlan(parsed.value), "Regression plan imported.");
    if (result?.id) {
      setImportOpen(false);
      navigate(`${base}/plans/${encodeURIComponent(result.id)}`);
    }
  };

  return (
    <div className="page">
      <PageIntro
        eyebrow="Regression plans"
        title="Regression plans"
        actions={
          canEdit ? (
            <>
              <button type="button" className="btn" onClick={() => setImportOpen(true)}>
                Import plan
              </button>
              <button type="button" className="btn btn-primary" onClick={() => setCreateOpen(true)}>
                New plan
              </button>
            </>
          ) : null
        }
      >
        Matrix plans pin profiles, suites, datasets, graders, thresholds, and baseline semantics. Preview catches blockers before launch.
      </PageIntro>
      <CapabilityBanner />
      <ActionFeedback error={action.error} notice={action.notice} />

      <div className="panel stack">
        <div className="panel-head">
          <h2>Presets</h2>
          <span className="muted small">{mode === "managed" ? "Hosted presets" : "Direct server presets"}</span>
        </div>
        {presetsQuery.loading ? <Loading label="Loading presets…" /> : null}
        <ErrorBanner error={presetsQuery.error} onRetry={presetsQuery.reload} />
        {presets.length > 0 ? (
          <div className="card-grid">
            {presets.map((preset) => (
              <button
                key={preset.id}
                type="button"
                className="item-card"
                style={{ textAlign: "left", color: "inherit", font: "inherit", cursor: canEdit ? "pointer" : "default" }}
                onClick={() => {
                  if (!canEdit) return;
                  setPresetId(preset.id);
                  setNewName(preset.name);
                  setNewDescription(preset.description ?? "");
                  setKind(preset.kind ?? preset.comparisonMode ?? "");
                  setCreateMode("preset");
                  setCreateOpen(true);
                }}
              >
                <strong>{preset.name}</strong>
                <span className="muted small">{preset.description || preset.id}</span>
                <div className="chip-row" style={{ margin: "8px 0 0" }}>
                  <span className="chip">{preset.id}</span>
                  <span className="chip">{preset.comparisonMode ?? preset.kind ?? "plan"}</span>
                  {preset.schedule ? <span className="chip">{preset.schedule}</span> : null}
                </div>
              </button>
            ))}
          </div>
        ) : null}
      </div>

      <div className="panel stack">
        <div className="toolbar">
          <h2 style={{ margin: 0 }}>Saved plans</h2>
          <label className="field-check">
            <input type="checkbox" checked={includeArchived} onChange={(event) => setIncludeArchived(event.target.checked)} />
            Include archived
          </label>
          <button
            type="button"
            className="btn btn-small"
            onClick={() => {
              plansQuery.reload();
              executionsQuery.reload();
            }}
          >
            Refresh
          </button>
        </div>
        {plansQuery.loading ? <Loading label="Loading regression plans…" /> : null}
        <ErrorBanner error={plansQuery.error} onRetry={plansQuery.reload} />
        {!plansQuery.loading && !plansQuery.error && plans.length === 0 ? (
          <EmptyState title="No regression plans yet">Create one from a preset or import a plan export.</EmptyState>
        ) : null}
        {plans.length > 0 ? (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Plan</th>
                  <th>Comparison</th>
                  <th>Status</th>
                  <th>Revision</th>
                  <th>Freshness</th>
                  <th>Last execution</th>
                  <th>Updated</th>
                </tr>
              </thead>
              <tbody>
                {plans.map((plan) => (
                  <tr key={plan.id}>
                    <td>
                      <Link to={`${base}/plans/${encodeURIComponent(plan.id)}`}>
                        <strong>{plan.name}</strong>
                      </Link>
                      <div className="muted small">
                        <code>{plan.id}</code> {plan.description ? `· ${plan.description}` : ""}
                      </div>
                    </td>
                    <td>{plan.comparisonMode}</td>
                    <td>
                      <StatusPill status={plan.status} />
                    </td>
                    <td>
                      <span className="version-badge">r{plan.revision}</span>
                    </td>
                    <td>
                      {plan.freshness.stale ? (
                        <span className="chip chip-regressed">stale</span>
                      ) : (
                        <span className="chip chip-improved">fresh</span>
                      )}
                    </td>
                    <td>
                      {latestExecutionByPlan.get(plan.id) ? (
                        <div className="chip-row" style={{ margin: 0 }}>
                          <StatusPill status={latestExecutionByPlan.get(plan.id)!.status} />
                          <StatusPill status={latestExecutionByPlan.get(plan.id)!.verdict} />
                          <span className="muted small">{formatDate(latestExecutionByPlan.get(plan.id)!.createdAt)}</span>
                        </div>
                      ) : (
                        <span className="muted small">never run</span>
                      )}
                    </td>
                    <td>{formatDate(plan.updatedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </div>

      {createOpen ? (
        <Modal title="New regression plan" onClose={() => setCreateOpen(false)} wide>
          <div className="stack">
            <div className="tabs">
              <button type="button" className={`tab ${createMode === "preset" ? "active" : ""}`} onClick={() => setCreateMode("preset")}>
                From preset
              </button>
              <button type="button" className={`tab ${createMode === "json" ? "active" : ""}`} onClick={() => setCreateMode("json")}>
                From JSON
              </button>
            </div>
            {createMode === "preset" ? (
              <form className="stack" onSubmit={createFromPreset}>
                <label className="field">
                  <span>Preset</span>
                  <select value={presetId} onChange={(event) => setPresetId(event.target.value)} required>
                    {presets.map((preset) => (
                      <option key={preset.id} value={preset.id}>
                        {preset.name} · {preset.comparisonMode ?? preset.kind}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="field-row">
                  <label className="field field-grow">
                    <span>Plan ID (optional)</span>
                    <input value={newId} onChange={(event) => setNewId(event.target.value)} placeholder="nightly-support" />
                  </label>
                  <label className="field field-grow">
                    <span>Name</span>
                    <input value={newName} onChange={(event) => setNewName(event.target.value)} />
                  </label>
                </div>
                <label className="field">
                  <span>Description</span>
                  <input value={newDescription} onChange={(event) => setNewDescription(event.target.value)} />
                </label>
                <div className="field-row">
                  <label className="field field-grow">
                    <span>Profile ID (optional)</span>
                    <input value={profileId} onChange={(event) => setProfileId(event.target.value)} placeholder="support-agent" />
                  </label>
                  <label className="field field-grow">
                    <span>Suite IDs (comma-separated)</span>
                    <input value={suiteIds} onChange={(event) => setSuiteIds(event.target.value)} placeholder="support-smoke, billing" />
                  </label>
                </div>
                <div className="field-row">
                  <label className="field field-grow">
                    <span>Profile revision (agent-change plans)</span>
                    <input
                      type="number"
                      min={1}
                      step={1}
                      value={profileRevision}
                      onChange={(event) => setProfileRevision(event.target.value)}
                      placeholder="1"
                    />
                    <small className="muted">Agent-change plans pin an explicit candidate revision; platform-release plans hold the latest published revision fixed.</small>
                  </label>
                  <label className="field field-grow">
                    <span>Target ID (optional)</span>
                    <input value={targetId} onChange={(event) => setTargetId(event.target.value)} />
                  </label>
                  <label className="field field-grow">
                    <span>Kind / comparison mode</span>
                    <input value={kind} onChange={(event) => setKind(event.target.value)} placeholder="agent-change" />
                  </label>
                </div>
                <div className="field-row">
                  <label className="field field-grow">
                    <span>Evaluation environment ID (optional)</span>
                    <input value={environmentId} onChange={(event) => setEnvironmentId(event.target.value)} placeholder="env-nexus-ephemeral" />
                  </label>
                  <label className="field" style={{ minWidth: 170 }}>
                    <span>Environment revision (optional)</span>
                    <input type="number" min={1} step={1} value={environmentRevision} onChange={(event) => setEnvironmentRevision(event.target.value)} placeholder="latest" />
                  </label>
                </div>
                <ActionFeedback error={action.error} />
                <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
                  <button type="button" className="btn" onClick={() => setCreateOpen(false)}>
                    Cancel
                  </button>
                  <button type="submit" className="btn btn-primary" disabled={action.busy || !presetId}>
                    {action.busy ? "Creating…" : "Create plan"}
                  </button>
                </div>
              </form>
            ) : (
              <form className="stack" onSubmit={createFromJson}>
                <JsonEditor label="Regression plan JSON" value={jsonText} onChange={setJsonText} rows={16} />
                <ActionFeedback error={action.error} />
                <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
                  <button type="button" className="btn" onClick={() => setCreateOpen(false)}>
                    Cancel
                  </button>
                  <button type="submit" className="btn btn-primary" disabled={action.busy || !parseJsonObject(jsonText).ok}>
                    Save plan
                  </button>
                </div>
              </form>
            )}
          </div>
        </Modal>
      ) : null}

      {importOpen ? (
        <Modal title="Import regression plan" onClose={() => setImportOpen(false)} wide>
          <form className="stack" onSubmit={importPlan}>
            <JsonEditor label="Plan export JSON" value={importText} onChange={setImportText} rows={16} />
            <ActionFeedback error={action.error} />
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <button type="button" className="btn" onClick={() => setImportOpen(false)}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={action.busy || !parseJsonObject(importText).ok}>
                Import plan
              </button>
            </div>
          </form>
        </Modal>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ detail */

export function PlanDetailPage() {
  const { planId = "" } = useParams();
  const { client, mode, sourceKey, epoch, canEdit, canRun, setDirty } = useWorkflow();
  const base = mode === "direct" ? "/direct" : "";
  const navigate = useNavigate();
  const planQuery = useQuery(["plan", sourceKey, epoch, planId], (signal) => client.getPlan(planId, signal));
  const execQuery = useQuery(["plan-executions", sourceKey, epoch, planId], (signal) => client.listExecutions({ planId }, signal));
  const runnersQuery = useQuery(
    ["runners", sourceKey, epoch],
    (signal) => client.listRunners(signal),
    client.capabilities.privateRunners,
  );
  const plan = planQuery.data;
  const action = useAction();

  const [editorText, setEditorText] = useState("");
  const [savedText, setSavedText] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [preview, setPreview] = useState<PlanPreviewResult | null>(null);
  const [previewSaved, setPreviewSaved] = useState<PlanPreviewResult | null>(null);
  const [runnerId, setRunnerId] = useState("");
  const [selectedExecutionId, setSelectedExecutionId] = useState<string | null>(null);
  const [duplicateOpen, setDuplicateOpen] = useState(false);
  const [duplicateId, setDuplicateId] = useState("");
  const [duplicateName, setDuplicateName] = useState("");
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [pending, setPending] = useState<(() => void) | null>(null);
  const [confirmSaveRevision, setConfirmSaveRevision] = useState(false);

  const dirty = loaded && editorText !== savedText;
  useDirtyFlag(dirty);

  useEffect(() => {
    if (!plan) return;
    const next = pretty(plan.config);
    setEditorText(next);
    setSavedText(next);
    setLoaded(true);
  }, [plan?.id, plan?.revision, plan?.updatedAt]);

  const selectedExecutionQuery = useQuery(
    ["plan-execution-detail", sourceKey, epoch, selectedExecutionId],
    (signal) => client.getExecution(selectedExecutionId!, signal),
    Boolean(selectedExecutionId),
  );
  const selectedExecution = selectedExecutionQuery.data;
  const executionLookupRetries = useRef(0);

  useEffect(() => {
    executionLookupRetries.current = 0;
  }, [selectedExecutionId]);

  useEffect(() => {
    if (selectedExecution) {
      executionLookupRetries.current = 0;
      return;
    }
    if (!selectedExecutionId || !selectedExecutionQuery.error) return;
    const message = selectedExecutionQuery.error instanceof Error
      ? selectedExecutionQuery.error.message
      : String(selectedExecutionQuery.error);
    // A freshly queued execution becomes readable once the server worker has
    // persisted it; retry the initial lookup briefly instead of giving up.
    if (!/not found/i.test(message) || executionLookupRetries.current >= 20) return;
    const timer = setTimeout(() => {
      executionLookupRetries.current += 1;
      selectedExecutionQuery.reload();
    }, 500);
    return () => clearTimeout(timer);
  }, [selectedExecutionId, selectedExecution, selectedExecutionQuery.error]);

  useEffect(() => {
    if (!selectedExecution) return;
    const active = selectedExecution.status === "queued" || selectedExecution.status === "running";
    // A fast local server can finish before its signed gate verdict is readable.
    // Keep polling until that verdict arrives so the dialog never sticks on a
    // temporary "incomplete" label after the execution itself completed.
    const awaitingGateVerdict = Boolean(selectedExecution.raw?.gateVerdictId && !selectedExecution.raw?.gateVerdict);
    if (!active && !awaitingGateVerdict) return;
    const timer = setInterval(() => {
      selectedExecutionQuery.reload();
      execQuery.reload();
    }, 1000);
    return () => clearInterval(timer);
  }, [
    selectedExecution?.status,
    selectedExecution?.id,
    selectedExecution?.raw?.gateVerdictId,
    selectedExecution?.raw?.gateVerdict,
  ]);

  const parsedEditor = parseJsonObject(editorText);
  const runners = runnersQuery.data?.runners ?? [];
  const executions = execQuery.data ?? [];

  const guard = (fn: () => void) => {
    if (dirty) setPending(() => fn);
    else fn();
  };

  const validate = async () => {
    if (!parsedEditor.ok) return;
    const result = await action.run(() => client.validatePlanInput(parsedEditor.value));
    if (result) setPreview(result);
  };

  const previewInput = async () => {
    if (!parsedEditor.ok) return;
    const result = await action.run(() => client.previewPlanInput(parsedEditor.value));
    if (result) setPreview(result);
  };

  const previewSavedPlan = async () => {
    const result = await action.run(() => client.previewSavedPlan(planId));
    if (result) setPreviewSaved(result);
  };

  const savePlan = async () => {
    if (!parsedEditor.ok) return;
    const result = await action.run(
      () => client.savePlan(planId, parsedEditor.value),
      mode === "managed" ? "Plan revision saved." : "Plan revision saved on the direct server.",
    );
    if (result) {
      setConfirmSaveRevision(false);
      setPreview(null);
      // Save as new revision; reload picks up the new revision and refreshes the editor baseline.
      planQuery.reload();
    }
  };

  const archive = async () => {
    const ok = await action.run(async () => {
      await client.archivePlan(planId);
      return true;
    }, "Plan archived.");
    if (ok !== undefined) {
      setConfirmArchive(false);
      planQuery.reload();
      execQuery.reload();
    }
  };

  const duplicate = async () => {
    if (!duplicateId.trim()) return;
    const result = await action.run(
      () => client.duplicatePlan(planId, { newId: duplicateId.trim(), ...(duplicateName.trim() ? { name: duplicateName.trim() } : {}) }),
      "Plan duplicated.",
    );
    if (result?.id) {
      setDuplicateOpen(false);
      navigate(`${base}/plans/${encodeURIComponent(result.id)}`);
    }
  };

  const exportPlan = async () => {
    const result = await action.run(() => client.exportPlan(planId));
    if (result) downloadTextFile(result.filename, result.content);
  };

  const launch = async () => {
    const execution = await action.run(
      () =>
        client.launchExecution({
          planId,
          ...(mode === "managed" && runnerId ? { runnerId } : {}),
        }),
      "Plan execution queued.",
    );
    if (execution?.id) {
      setSelectedExecutionId(execution.id);
      execQuery.reload();
    }
  };

  const cancelExecution = async (executionId: string) => {
    const result = await action.run(() => client.cancelExecution(executionId, "Cancelled from Spectra UI"), "Cancellation requested.");
    if (result) {
      execQuery.reload();
      if (selectedExecutionId === executionId) selectedExecutionQuery.reload();
    }
  };

  const resumeExecution = async (executionId: string) => {
    const result = await action.run(() => client.resumeExecution(executionId), "Execution resumed.");
    if (result) {
      setSelectedExecutionId(result.id);
      execQuery.reload();
    }
  };

  const rerunExecution = async (executionId: string) => {
    const result = await action.run(() => client.rerunExecution(executionId, mode === "managed" && runnerId ? { runnerId } : {}), "Rerun queued.");
    if (result?.id) {
      setSelectedExecutionId(result.id);
      execQuery.reload();
    }
  };

  if (planQuery.loading && !plan) {
    return (
      <div className="page">
        <Loading label="Loading regression plan…" />
      </div>
    );
  }
  if (planQuery.error) {
    return (
      <div className="page">
        <Link className="breadcrumb" to={`${base}/plans`}>
          ← Regression plans
        </Link>
        <ErrorBanner error={planQuery.error} onRetry={planQuery.reload} />
      </div>
    );
  }
  if (!plan) {
    return (
      <div className="page">
        <EmptyState title="Plan not found" />
      </div>
    );
  }

  return (
    <div className="page">
      <Link
        className="breadcrumb"
        to={`${base}/plans`}
        onClick={(event) => {
          if (dirty) {
            event.preventDefault();
            guard(() => navigate(`${base}/plans`));
          }
        }}
      >
        ← Regression plans
      </Link>
      <PageIntro
        eyebrow="Regression plan"
        title={plan.name}
        actions={
          <>
            <button type="button" className="btn btn-small" onClick={exportPlan} disabled={action.busy}>
              Export
            </button>
            {canEdit ? (
              <>
                <button
                  type="button"
                  className="btn btn-small"
                  onClick={() => {
                    setDuplicateId(`${plan.id}-copy`);
                    setDuplicateName(`${plan.name} copy`);
                    setDuplicateOpen(true);
                  }}
                >
                  Duplicate
                </button>
                {plan.status !== "archived" ? (
                  <button type="button" className="btn btn-small btn-danger" onClick={() => setConfirmArchive(true)}>
                    Archive
                  </button>
                ) : null}
              </>
            ) : null}
          </>
        }
      >
        <code>{plan.id}</code> · {plan.description || "No description"} · revision r{plan.revision}
      </PageIntro>
      <CapabilityBanner />
      <ActionFeedback error={action.error} notice={action.notice} />

      <div className="workflow-grid">
        <section className="panel stack">
          <div className="panel-head">
            <h2>Plan configuration</h2>
            <div className="chip-row" style={{ margin: 0 }}>
              <StatusPill status={plan.status} />
              <span className="version-badge">r{plan.revision}</span>
              {dirty ? <span className="chip chip-regressed">unsaved edits</span> : null}
            </div>
          </div>
          {plan.freshness.stale ? (
            <Notice tone="warning">
              <strong>Plan is stale.</strong> {plan.freshness.changedInputs.join("; ") || "Pinned inputs changed since this revision."}
            </Notice>
          ) : null}
          {parsedEditor.ok ? (
            <section className="panel stack" style={{ background: "transparent", padding: 0, border: 0 }}>
              <details open>
                <summary>
                  <strong>Structured plan builder</strong>
                </summary>
                <div style={{ marginTop: 12 }}>
                  <PlanBuilder
                    mode={mode}
                    config={parsedEditor.value}
                    disabled={!canEdit || plan.status === "archived"}
                    onChange={(next) => {
                      setEditorText(pretty(next));
                      setPreview(null);
                    }}
                  />
                </div>
              </details>
            </section>
          ) : null}
          <JsonEditor
            label={mode === "managed" ? "Plan definition JSON" : "Direct regression plan JSON"}
            value={editorText}
            onChange={(value) => {
              setEditorText(value);
              setPreview(null);
            }}
            rows={24}
            disabled={!canEdit || plan.status === "archived"}
            hint={
              mode === "managed"
                ? "Saving updates the plan configuration and records a new plan revision."
                : "Saving validates and stores a new direct-server plan revision. Legacy direct servers do not support in-place plan edits."
            }
          />
          {canEdit && plan.status !== "archived" ? (
            <div className="toolbar">
              <button type="button" className="btn" onClick={validate} disabled={action.busy || !parsedEditor.ok}>
                Validate input
              </button>
              <button type="button" className="btn" onClick={previewInput} disabled={action.busy || !parsedEditor.ok}>
                Preview input
              </button>
              <button type="button" className="btn btn-primary" onClick={() => setConfirmSaveRevision(true)} disabled={action.busy || !parsedEditor.ok || !dirty}>
                {mode === "managed" ? "Save plan revision" : "Save as new revision"}
              </button>
              {dirty ? (
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => {
                    setEditorText(savedText);
                    setPreview(null);
                  }}
                >
                  Reset local edits
                </button>
              ) : null}
            </div>
          ) : null}
          {preview ? (
            <div className="stack">
              <h3>Input validation / preview</h3>
              <PlanPreviewPanel preview={preview} />
            </div>
          ) : null}
        </section>

        <aside className="stack">
          <section className="panel stack">
            <div className="panel-head">
              <h2>Details</h2>
            </div>
            <MetaGrid
              entries={[
                ["Plan ID", <code key="id">{plan.id}</code>],
                ["Comparison mode", plan.comparisonMode],
                ["Status", <StatusPill key="st" status={plan.status} />],
                ["Revision", `r${plan.revision}`],
                ["Input fingerprint", <code key="fp" className="small">{plan.inputFingerprint ?? "—"}</code>],
                ["Source preset", plan.sourcePreset ?? "—"],
                ["Updated", formatDate(plan.updatedAt)],
              ]}
            />
          </section>

          <section className="panel stack">
            <div className="panel-head">
              <h2>Launch execution</h2>
            </div>
            <p className="muted small">Preflight the saved revision, then launch with optional runner placement.</p>
            <button type="button" className="btn" onClick={previewSavedPlan} disabled={action.busy}>
              Preview saved revision
            </button>
            {previewSaved ? <PlanPreviewPanel preview={previewSaved} /> : null}
            {mode === "managed" && client.capabilities.privateRunners ? (
              <label className="field">
                <span>Private runner (optional)</span>
                <select value={runnerId} onChange={(event) => setRunnerId(event.target.value)}>
                  <option value="">Managed workers</option>
                  {runners.map((runner) => (
                    <option key={runner.id} value={runner.id}>
                      {runner.name} · {runner.status}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            {canRun ? (
              <button
                type="button"
                className="btn btn-primary"
                onClick={launch}
                disabled={action.busy || plan.status === "archived" || (previewSaved ? !previewSaved.valid : false)}
              >
                {action.busy ? "Working…" : "Launch execution"}
              </button>
            ) : (
              <p className="muted small">Your role cannot launch plan executions.</p>
            )}
          </section>
        </aside>
      </div>

      <section className="panel stack">
        <div className="panel-head">
          <h2>Executions</h2>
          <button type="button" className="btn btn-small" onClick={execQuery.reload}>
            Refresh
          </button>
        </div>
        <ErrorBanner error={execQuery.error} onRetry={execQuery.reload} />
        {execQuery.loading && executions.length === 0 ? <Loading label="Loading executions…" /> : null}
        {!execQuery.loading && executions.length === 0 ? (
          <EmptyState title="No executions for this plan yet">Launch the saved revision to run its matrix.</EmptyState>
        ) : null}
        {executions.length > 0 ? (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Execution</th>
                  <th>Status / verdict</th>
                  <th>Progress</th>
                  <th>Blockers</th>
                  <th>Created</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {executions.map((execution) => (
                  <tr key={execution.id}>
                    <td>
                      <button type="button" className="link-button" onClick={() => setSelectedExecutionId(execution.id)}>
                        <code>{execution.id.slice(0, 10)}</code>
                      </button>
                      {execution.parentExecutionId ? <div className="muted small">rerun of {execution.parentExecutionId.slice(0, 8)}</div> : null}
                    </td>
                    <td>
                      <ExecutionStatus execution={execution} />
                    </td>
                    <td>
                      {execution.progress?.completedRuns ?? 0}/{execution.progress?.totalRuns ?? execution.runIds.length} runs
                      {(execution.progress?.regressed ?? 0) > 0 ? <span className="chip chip-regressed" style={{ marginLeft: 6 }}>{execution.progress?.regressed} regressed</span> : null}
                      {execution.progress?.minPassRate !== null && execution.progress?.minPassRate !== undefined ? <div className="muted small">min pass {formatPercent(execution.progress.minPassRate)}</div> : null}
                    </td>
                    <td>{execution.blockers.length > 0 ? execution.blockers.join("; ") : <span className="muted">—</span>}</td>
                    <td>{formatDate(execution.createdAt)}</td>
                    <td>
                      <div className="chip-row" style={{ margin: 0 }}>
                        <button type="button" className="btn btn-small btn-ghost" onClick={() => setSelectedExecutionId(execution.id)}>
                          View
                        </button>
                        {canRun && (execution.status === "queued" || execution.status === "running") ? (
                          <button type="button" className="btn btn-small btn-danger" onClick={() => cancelExecution(execution.id)} disabled={action.busy}>
                            Cancel
                          </button>
                        ) : null}
                        {canRun && (execution.status === "failed" || execution.status === "cancelled") ? (
                          <button type="button" className="btn btn-small" onClick={() => resumeExecution(execution.id)} disabled={action.busy}>
                            Resume
                          </button>
                        ) : null}
                        {canRun && execution.status !== "queued" && execution.status !== "running" ? (
                          <button type="button" className="btn btn-small" onClick={() => rerunExecution(execution.id)} disabled={action.busy}>
                            Rerun
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </section>

      {selectedExecutionId ? (
        <Modal title={`Execution ${selectedExecutionId}`} onClose={() => setSelectedExecutionId(null)} wide>
          {selectedExecutionQuery.loading && !selectedExecution ? <Loading label="Loading execution…" /> : null}
          <ErrorBanner error={selectedExecutionQuery.error} onRetry={selectedExecutionQuery.reload} />
          {selectedExecution ? (
            <div className="stack">
              <MetaGrid
                entries={[
                  ["Status", <StatusPill key="s" status={selectedExecution.status} />],
                  ["Verdict", <StatusPill key="v" status={selectedExecution.verdict} />],
                  ["Plan", `${selectedExecution.planName ?? plan.name} · r${selectedExecution.planRevision}`],
                  ["Created", formatDate(selectedExecution.createdAt)],
                  ["Completed", formatDate(selectedExecution.completedAt)],
                  ["Error", selectedExecution.error ?? "—"],
                ]}
              />
              {selectedExecution.blockers.length > 0 ? (
                <Notice tone="warning">
                  <strong>Blockers:</strong>
                  <ul className="simple-list">
                    {selectedExecution.blockers.map((item, index) => (
                      <li key={index}>{item}</li>
                    ))}
                  </ul>
                </Notice>
              ) : null}
              {selectedExecution.runs.length > 0 ? (
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Run</th>
                        <th>Suite</th>
                        <th>Status</th>
                        <th>Cases</th>
                        <th>Pass rate</th>
                      </tr>
                    </thead>
                    <tbody>
                      {selectedExecution.runs.map((run) => (
                        <tr key={run.id}>
                          <td>
                            {mode === "managed" ? (
                              <Link to={`/runs/${encodeURIComponent(run.id)}`}>{run.id.slice(0, 10)}</Link>
                            ) : (
                              <code>{run.id.slice(0, 10)}</code>
                            )}
                          </td>
                          <td>{run.suiteId || "—"}</td>
                          <td>
                            <StatusPill status={run.status} />
                          </td>
                          <td>
                            {run.passedCases ?? "—"}/{run.totalCases ?? "—"}
                          </td>
                          <td>{formatPercent(run.passRate)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="muted small">No runs recorded yet.</p>
              )}
              {selectedExecution.raw?.gateVerdictId ? (
                <p className="small">
                  Gate verdict: <code>{String(selectedExecution.raw.gateVerdictId)}</code>
                </p>
              ) : null}
            </div>
          ) : null}
        </Modal>
      ) : null}

      {duplicateOpen ? (
        <Modal title="Duplicate plan" onClose={() => setDuplicateOpen(false)}>
          <div className="stack">
            <label className="field">
              <span>New plan ID</span>
              <input value={duplicateId} onChange={(event) => setDuplicateId(event.target.value)} />
            </label>
            <label className="field">
              <span>New name (optional)</span>
              <input value={duplicateName} onChange={(event) => setDuplicateName(event.target.value)} />
            </label>
            <ActionFeedback error={action.error} />
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <button type="button" className="btn" onClick={() => setDuplicateOpen(false)}>
                Cancel
              </button>
              <button type="button" className="btn btn-primary" onClick={duplicate} disabled={action.busy || !duplicateId.trim()}>
                Duplicate
              </button>
            </div>
          </div>
        </Modal>
      ) : null}

      {confirmArchive ? (
        <ConfirmDialog
          title="Archive regression plan?"
          confirmLabel="Archive"
          danger
          busy={action.busy}
          onCancel={() => setConfirmArchive(false)}
          onConfirm={archive}
        >
          Archived plans keep execution history but cannot be launched again.
        </ConfirmDialog>
      ) : null}

      {confirmSaveRevision ? (
        <ConfirmDialog
          title={mode === "managed" ? "Save plan revision?" : "Save as new plan revision?"}
          confirmLabel="Save"
          busy={action.busy}
          onCancel={() => setConfirmSaveRevision(false)}
          onConfirm={savePlan}
        >
          Existing executions stay pinned to their original plan revision. This creates a new revision from the editor contents.
        </ConfirmDialog>
      ) : null}

      {pending ? (
        <ConfirmDialog
          title="Discard unsaved edits?"
          confirmLabel="Discard and continue"
          danger
          busy={action.busy}
          onCancel={() => setPending(null)}
          onConfirm={() => {
            const next = pending;
            setPending(null);
            setEditorText(savedText);
            setDirty(false);
            next();
          }}
        >
          The plan editor has unsaved changes. Continuing will discard them.
        </ConfirmDialog>
      ) : null}
    </div>
  );
}
