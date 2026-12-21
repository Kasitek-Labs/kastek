import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { Link, useNavigate } from "react-router-dom";
import { useSpectra } from "../state/session";
import { useWorkflow } from "../state/workflow";
import { errorMessage, managedApi } from "../lib/managed";
import { useQuery } from "../lib/useQuery";
import { resolveInitialNewRunTab, type NewRunTab } from "../lib/runs-ledger";
import { EmptyState, ErrorBanner, Loading, Modal, Notice } from "./ui";
import type { NexusTargetConfig, Target } from "../lib/types";

export interface NewRunModalOptions {
  tab?: NewRunTab;
  targetId?: string;
  suiteId?: string;
  planId?: string;
  onClose?: () => void;
}

interface NewRunModalContextValue {
  openNewRun: (options?: NewRunModalOptions) => void;
  closeNewRun: () => void;
  runsVersion: number;
  notifyRunsChanged: () => void;
}

const NewRunModalContext = createContext<NewRunModalContextValue | null>(null);

function targetOptionLabel(target: Target): string {
  if (target.kind === "fixture") {
    return `${target.name} · sample ${(target.config as { variant?: string }).variant ?? "fixture"}`;
  }
  if (target.kind === "nexus") {
    const config = target.config as NexusTargetConfig;
    const revision = config.agentVersion !== undefined ? `v${config.agentVersion}` : `revision ${config.versionId.slice(0, 8)}`;
    return `Nexus · ${config.agentName ?? config.agentId} · ${revision}`;
  }
  return `${target.name} · HTTP JSON`;
}

function newIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `run-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export function NewRunModalProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [options, setOptions] = useState<NewRunModalOptions>({});
  const [openSeq, setOpenSeq] = useState(0);
  const [runsVersion, setRunsVersion] = useState(0);

  const openNewRun = useCallback((nextOptions: NewRunModalOptions = {}) => {
    setOptions(nextOptions);
    setOpenSeq((value) => value + 1);
    setOpen(true);
  }, []);

  const closeNewRun = useCallback(() => {
    setOpen(false);
    setOptions((current) => {
      current.onClose?.();
      return {};
    });
  }, []);

  const notifyRunsChanged = useCallback(() => {
    setRunsVersion((value) => value + 1);
  }, []);

  const value = useMemo<NewRunModalContextValue>(
    () => ({ openNewRun, closeNewRun, runsVersion, notifyRunsChanged }),
    [openNewRun, closeNewRun, runsVersion, notifyRunsChanged],
  );

  return (
    <NewRunModalContext.Provider value={value}>
      {children}
      {open ? (
        <NewRunModalDialog
          key={openSeq}
          options={options}
          onClose={closeNewRun}
          onLaunched={notifyRunsChanged}
        />
      ) : null}
    </NewRunModalContext.Provider>
  );
}

export function useNewRunModal(): NewRunModalContextValue {
  const value = useContext(NewRunModalContext);
  if (!value) throw new Error("useNewRunModal must be used inside NewRunModalProvider");
  return value;
}

function NewRunModalDialog({
  options,
  onClose,
  onLaunched,
}: {
  options: NewRunModalOptions;
  onClose: () => void;
  onLaunched: () => void;
}) {
  const { activeWorkspace, epoch } = useSpectra();
  const { client, sourceKey, canRun } = useWorkflow();
  const navigate = useNavigate();
  const workspaceId = activeWorkspace!.id;

  const explicitTab = Boolean(options.tab || options.targetId || options.suiteId || options.planId);
  const [tab, setTab] = useState<NewRunTab>(() =>
    resolveInitialNewRunTab({
      requestedTab: options.tab,
      targetId: options.targetId,
      suiteId: options.suiteId,
      planId: options.planId,
      activePlanCount: 0,
    }),
  );
  const [userPickedTab, setUserPickedTab] = useState(false);

  const [planId, setPlanId] = useState(options.planId ?? "");
  const [runnerId, setRunnerId] = useState("");
  const [suiteId, setSuiteId] = useState(options.suiteId ?? "");
  const [targetId, setTargetId] = useState(options.targetId ?? "");
  const [busy, setBusy] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const plansQuery = useQuery(["new-run-plans", sourceKey, epoch], (signal) => client.listPlans(false, signal), true);
  const runnersQuery = useQuery(
    ["new-run-runners", sourceKey, epoch],
    (signal) => client.listRunners(signal),
    client.capabilities.privateRunners,
  );
  const suitesQuery = useQuery(["new-run-suites", workspaceId, epoch], (signal) => managedApi.suites(workspaceId, signal), true);
  const targetsQuery = useQuery(["new-run-targets", workspaceId, epoch], (signal) => managedApi.targets(workspaceId, signal), true);

  const activePlans = useMemo(
    () => (plansQuery.data ?? []).filter((plan) => plan.status !== "archived"),
    [plansQuery.data],
  );
  const activeRunners = useMemo(
    () => (runnersQuery.data?.runners ?? []).filter((runner) => runner.status !== "revoked"),
    [runnersQuery.data],
  );
  const suites = suitesQuery.data?.suites ?? [];
  const targets = targetsQuery.data?.targets ?? [];

  useEffect(() => {
    if (userPickedTab || explicitTab || !plansQuery.data) return;
    setTab(
      resolveInitialNewRunTab({
        requestedTab: options.tab,
        targetId: options.targetId,
        suiteId: options.suiteId,
        planId: options.planId,
        activePlanCount: activePlans.length,
      }),
    );
  }, [activePlans.length, explicitTab, options.planId, options.suiteId, options.tab, options.targetId, plansQuery.data, userPickedTab]);

  const selectedPlan = useMemo(
    () => activePlans.find((plan) => plan.id === planId) ?? (options.planId ? activePlans.find((plan) => plan.id === options.planId) : undefined) ?? activePlans[0] ?? null,
    [activePlans, options.planId, planId],
  );

  const chosenSuite = useMemo(
    () =>
      suites.find((suite) => suite.id === suiteId) ??
      (options.suiteId ? suites.find((suite) => suite.id === options.suiteId) : undefined) ??
      suites.find((suite) => suite.sample) ??
      suites[0] ??
      null,
    [options.suiteId, suiteId, suites],
  );

  const chosenTarget = useMemo(
    () =>
      targets.find((target) => target.id === targetId) ??
      (options.targetId ? targets.find((target) => target.id === options.targetId) : undefined) ??
      targets.find((target) => target.sample && (target.config as { variant?: string }).variant === "good") ??
      targets[0] ??
      null,
    [options.targetId, targetId, targets],
  );

  const planPreviewQuery = useQuery(
    ["new-run-plan-preview", sourceKey, epoch, selectedPlan?.id ?? ""],
    () => client.previewSavedPlan(selectedPlan!.id),
    tab === "plan" && Boolean(selectedPlan),
  );

  const suitePreviewQuery = useQuery(
    ["new-run-suite-preview", workspaceId, chosenSuite?.id ?? "", chosenSuite?.version ?? 0],
    (signal) =>
      managedApi.previewSuite(
        workspaceId,
        { name: chosenSuite!.name, description: chosenSuite!.description, cases: chosenSuite!.cases },
        signal,
      ),
    tab === "quick" && Boolean(chosenSuite),
  );

  const selectTab = (next: NewRunTab) => {
    setUserPickedTab(true);
    setSubmitError(null);
    setTab(next);
  };

  const launchPlan = async (event: FormEvent) => {
    event.preventDefault();
    if (!selectedPlan || !canRun) return;
    setBusy(true);
    setSubmitError(null);
    try {
      const execution = await client.launchExecution({
        planId: selectedPlan.id,
        ...(runnerId ? { runnerId } : {}),
        idempotencyKey: newIdempotencyKey(),
      });
      onLaunched();
      onClose();
      if (execution.runIds.length === 1) {
        navigate(`/runs/${execution.runIds[0]}`);
      } else {
        navigate("/runs");
      }
    } catch (caught) {
      setSubmitError(errorMessage(caught));
      setBusy(false);
    }
  };

  const submitQuickRun = async (event: FormEvent) => {
    event.preventDefault();
    if (!chosenSuite || !chosenTarget || !canRun) return;
    setBusy(true);
    setSubmitError(null);
    try {
      const result = await managedApi.submitRun(workspaceId, chosenSuite.id, chosenTarget.id, newIdempotencyKey());
      onLaunched();
      onClose();
      navigate(`/runs/${result.run.id}`);
    } catch (caught) {
      setSubmitError(errorMessage(caught));
      setBusy(false);
    }
  };

  const planPreview = planPreviewQuery.data;
  const planMatrixCount = planPreview?.matrix?.length ?? 0;
  const planSuiteCount = planPreview?.counts?.suites ?? planPreview?.counts?.suiteCount;
  const suitePreview = suitePreviewQuery.data;

  return (
    <Modal title="New run" onClose={onClose} wide>
      <div className="tabs" role="tablist" aria-label="Run type">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "plan"}
          className={`tab ${tab === "plan" ? "active" : ""}`}
          onClick={() => selectTab("plan")}
        >
          Regression plan{activePlans.length > 0 ? ` (${activePlans.length})` : ""}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "quick"}
          className={`tab ${tab === "quick" ? "active" : ""}`}
          onClick={() => selectTab("quick")}
        >
          Quick run
        </button>
      </div>

      {!canRun ? (
        <Notice tone="info">Your {activeWorkspace!.role} role can read results but cannot start runs.</Notice>
      ) : null}
      {submitError ? <Notice tone="error">{submitError}</Notice> : null}

      {tab === "plan" ? (
        plansQuery.loading && !plansQuery.data ? (
          <Loading label="Loading regression plans…" />
        ) : plansQuery.error ? (
          <ErrorBanner error={plansQuery.error} onRetry={plansQuery.reload} />
        ) : activePlans.length === 0 ? (
          <EmptyState title="No regression plans yet">
            <span>Regression plans bundle agent profiles, suites, and targets into repeatable release and CI checks.</span>
            <div className="empty-actions">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  onClose();
                  navigate("/plans");
                }}
              >
                Create regression plan
              </button>
              <button type="button" className="btn" onClick={() => selectTab("quick")}>
                Use quick run instead
              </button>
            </div>
          </EmptyState>
        ) : (
          <form className="stack" onSubmit={launchPlan}>
            <label className="field">
              <span>Regression plan</span>
              <select
                aria-label="Regression plan"
                value={selectedPlan?.id ?? ""}
                onChange={(event) => setPlanId(event.target.value)}
              >
                {activePlans.map((plan) => (
                  <option key={plan.id} value={plan.id}>
                    {plan.name} · r{plan.revision}
                  </option>
                ))}
              </select>
            </label>

            {activeRunners.length > 0 ? (
              <label className="field">
                <span>Runner</span>
                <select
                  aria-label="Execution runner"
                  value={runnerId}
                  onChange={(event) => setRunnerId(event.target.value)}
                >
                  <option value="">Managed workers</option>
                  {activeRunners.map((runner) => (
                    <option key={runner.id} value={runner.id}>
                      {runner.name} ({runner.status})
                    </option>
                  ))}
                </select>
              </label>
            ) : null}

            {selectedPlan ? (
              <div className="new-run-summary">
                <div className="chip-row" style={{ margin: 0 }}>
                  <span className="version-badge">r{selectedPlan.revision}</span>
                  <span className="chip">{selectedPlan.comparisonMode}</span>
                  <span className={`chip ${selectedPlan.freshness.stale ? "chip-regressed" : "chip-improved"}`}>
                    {selectedPlan.freshness.stale ? "stale" : "fresh"}
                  </span>
                </div>
                {selectedPlan.description ? <p className="muted small" style={{ margin: 0 }}>{selectedPlan.description}</p> : null}
                {planPreviewQuery.loading && !planPreview ? <Loading label="Checking plan readiness…" /> : null}
                {planPreviewQuery.error ? <ErrorBanner error={planPreviewQuery.error} onRetry={planPreviewQuery.reload} /> : null}
                {planPreview ? (
                  planPreview.valid ? (
                    <>
                      <p className="muted small" style={{ margin: 0 }}>
                        Ready to launch
                        {planMatrixCount > 0 ? ` · ${planMatrixCount} planned run(s)` : ""}
                        {planSuiteCount !== undefined ? ` · ${planSuiteCount} suite(s)` : ""}
                      </p>
                      {planPreview.warnings.length > 0 ? (
                        <Notice tone="warning">
                          <strong>Warnings:</strong> {planPreview.warnings.join(" ")}
                        </Notice>
                      ) : null}
                    </>
                  ) : (
                    <>
                      <Notice tone="error">
                        <strong>Blockers:</strong> {planPreview.blockers.join(" ") || "Plan is not ready to launch."}
                      </Notice>
                      <div>
                        <Link
                          to={`/plans/${encodeURIComponent(selectedPlan.id)}`}
                          className="small"
                          onClick={onClose}
                        >
                          Open plan to fix
                        </Link>
                      </div>
                    </>
                  )
                ) : null}
              </div>
            ) : null}

            <div className="modal-actions">
              <button type="button" className="btn" onClick={onClose}>
                Cancel
              </button>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={!canRun || busy || !selectedPlan || Boolean(planPreview && !planPreview.valid)}
              >
                {busy ? "Launching…" : "Launch plan"}
              </button>
            </div>
          </form>
        )
      ) : (
        <form className="stack" onSubmit={submitQuickRun}>
          <ErrorBanner error={suitesQuery.error} onRetry={suitesQuery.reload} />
          <ErrorBanner error={targetsQuery.error} onRetry={targetsQuery.reload} />
          <label className="field">
            <span>Suite</span>
            <select
              aria-label="Run suite"
              value={chosenSuite?.id ?? ""}
              onChange={(event) => setSuiteId(event.target.value)}
              disabled={suites.length === 0}
            >
              {suites.map((suite) => (
                <option key={suite.id} value={suite.id}>
                  {suite.name} · v{suite.version} · {suite.cases.length} case{suite.cases.length === 1 ? "" : "s"}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Target</span>
            <select
              aria-label="Run target"
              value={chosenTarget?.id ?? ""}
              onChange={(event) => setTargetId(event.target.value)}
              disabled={targets.length === 0}
            >
              {targets.map((target) => (
                <option key={target.id} value={target.id}>
                  {targetOptionLabel(target)}
                </option>
              ))}
            </select>
          </label>

          {chosenTarget?.kind === "nexus" ? (() => {
            const config = chosenTarget.config as NexusTargetConfig;
            const runners = activeRunners.find((runner) => runner.id === runnerId);
            return (
              <Notice tone="info">
                <strong>Nexus execution target:</strong> {config.agentName ?? config.agentId} ·{" "}
                {config.agentVersion !== undefined ? `revision v${config.agentVersion}` : `revision ${config.versionId.slice(0, 8)}`} · deployment{" "}
                <span className="mono">{config.deploymentId.slice(0, 8)}</span>
                {config.model ? ` · model ${config.model}` : ""} · server <span className="mono">{config.baseUrl ?? config.connectionId}</span>
                <br />
                <span className="muted small">
                  Isolated temporary session per trial · execution:{" "}
                  {runners ? `private runner ${runners.name}` : "hosted managed worker (localhost/private servers require assigning a private runner)"}
                </span>
              </Notice>
            );
          })() : null}

          {chosenSuite ? (
            <div className="new-run-summary">
              {suitePreviewQuery.loading && !suitePreview ? <Loading label="Checking suite…" /> : null}
              {suitePreviewQuery.error ? <ErrorBanner error={suitePreviewQuery.error} onRetry={suitePreviewQuery.reload} /> : null}
              {suitePreview ? (
                <>
                  <p className="muted small" style={{ margin: 0 }}>
                    {suitePreview.ok
                      ? `Ready: ${suitePreview.trialIds.length} planned trial(s)`
                      : "Plan compilation found blockers. Resolve them in the suite before submitting."}
                  </p>
                  {suitePreview.blockers.length > 0 ? (
                    <Notice tone="error">
                      <strong>Blockers:</strong> {suitePreview.blockers.map((blocker) => blocker.message).join(" ")}
                    </Notice>
                  ) : null}
                  {suitePreview.warnings.length > 0 ? (
                    <Notice tone="warning">
                      <strong>Warnings:</strong> {suitePreview.warnings.map((warning) => warning.message).join(" ")}
                    </Notice>
                  ) : null}
                </>
              ) : null}
              {chosenSuite.cases.length > 0 ? (
                <details className="new-run-cases">
                  <summary>
                    Preview {chosenSuite.cases.length} case{chosenSuite.cases.length === 1 ? "" : "s"}
                  </summary>
                  <ul>
                    {chosenSuite.cases.map((item) => (
                      <li key={item.id}>{item.title || item.id}</li>
                    ))}
                  </ul>
                  {suitePreview?.digest ? (
                    <div className="muted small mono">digest {suitePreview.digest.slice(0, 16)}…</div>
                  ) : null}
                </details>
              ) : null}
            </div>
          ) : null}

          <div className="modal-actions">
            <button type="button" className="btn" onClick={onClose}>
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={!canRun || busy || !chosenSuite || !chosenTarget || Boolean(suitePreview && !suitePreview.ok)}
            >
              {busy ? "Submitting…" : "Run evaluation"}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
