import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { Link, useNavigate } from "react-router-dom";
import { Button } from "@kasitek-labs/ui/button";
import { Disclosure } from "@kasitek-labs/ui/disclosure";
import { Input } from "@kasitek-labs/ui/input";
import { Label } from "@kasitek-labs/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@kasitek-labs/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@kasitek-labs/ui/tabs";
import { useSpectra } from "../state/session";
import { useWorkflow } from "../state/workflow";
import { errorMessage, managedApi } from "../lib/managed";
import { useQuery } from "../lib/useQuery";
import { resolveInitialNewRunTab, type NewRunTab } from "../lib/runs-ledger";
import { defaultSuite, defaultTarget, targetOptionLabel } from "../lib/targets";
import { parseSuiteFile } from "../lib/suite-import";
import { EmptyState, ErrorBanner, Loading, Modal, Notice } from "./ui";
import { managedInputFromCanonicalSuite, readinessFromError, workflowSuiteToManagedPayload } from "../lib/workflow";
import { ReadinessPanel } from "./suite-readiness";
import type { NexusTargetConfig, ReadinessResult, SuiteInput } from "../lib/types";

const MANAGED_RUNNER_VALUE = "__managed_workers__";
const NO_ENVIRONMENT_VALUE = "__none__";
const SERVER_DEFAULT_PROVIDER_VALUE = "__server_default__";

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

function newIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `run-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export function NewRunModalProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [options, setOptions] = useState<NewRunModalOptions>({});
  const onCloseRef = useRef<NewRunModalOptions["onClose"]>(undefined);
  const [openSeq, setOpenSeq] = useState(0);
  const [runsVersion, setRunsVersion] = useState(0);

  const openNewRun = useCallback((nextOptions: NewRunModalOptions = {}) => {
    onCloseRef.current = nextOptions.onClose;
    setOptions(nextOptions);
    setOpenSeq((value) => value + 1);
    setOpen(true);
  }, []);

  const closeNewRun = useCallback(() => {
    setOpen(false);
    setOptions({});
    const onClose = onCloseRef.current;
    onCloseRef.current = undefined;
    onClose?.();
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

interface LocalSuiteSelection {
  token: number;
  fileName: string;
  input: SuiteInput;
  payload: ReturnType<typeof workflowSuiteToManagedPayload>;
  tasks: Array<{ id: string; title: string }>;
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
  const [suiteSource, setSuiteSource] = useState<"saved" | "local">("saved");
  const [localSuite, setLocalSuite] = useState<LocalSuiteSelection | null>(null);
  const [localSuiteError, setLocalSuiteError] = useState<string | null>(null);
  const [localSuiteLoading, setLocalSuiteLoading] = useState(false);
  const localFileRequest = useRef(0);
  const [targetId, setTargetId] = useState(options.targetId ?? "");
  const [environmentId, setEnvironmentId] = useState("");
  const [profileId, setProfileId] = useState("");
  const [profileRevision, setProfileRevision] = useState("");
  const [providerConnectionId, setProviderConnectionId] = useState("");
  const [busy, setBusy] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [syncingTargets, setSyncingTargets] = useState(false);
  const syncedConnectionsRef = useRef("");

  const requestClose = () => {
    if (busy) return;
    onClose();
  };

  const plansQuery = useQuery(["new-run-plans", sourceKey, epoch], (signal) => client.listPlans(false, signal), true);
  const runnersQuery = useQuery(
    ["new-run-runners", sourceKey, epoch],
    (signal) => client.listRunners(signal),
    client.capabilities.privateRunners,
  );
  const suitesQuery = useQuery(["new-run-suites", workspaceId, epoch], (signal) => managedApi.suites(workspaceId, signal), true);
  const targetsQuery = useQuery(["new-run-targets", workspaceId, epoch], (signal) => managedApi.targets(workspaceId, signal), true);
  const agentConnectionsQuery = useQuery(
    ["new-run-agent-connections", workspaceId, epoch],
    (signal) => managedApi.connections(workspaceId, signal),
    tab === "quick",
  );
  const agentServerConnections: Array<Record<string, unknown>> = Array.isArray(agentConnectionsQuery.data?.agentServers)
    ? (agentConnectionsQuery.data.agentServers as Array<Record<string, unknown>>)
    : [];
  const agentServerSyncKey = agentServerConnections
    .map((connection) => String(connection.id ?? ""))
    .filter(Boolean)
    .sort()
    .join(",");
  useEffect(() => {
    if (tab !== "quick" || !agentServerSyncKey || syncedConnectionsRef.current === agentServerSyncKey) return;
    syncedConnectionsRef.current = agentServerSyncKey;
    let cancelled = false;
    setSyncingTargets(true);
    void Promise.all(
      agentServerConnections
        .map((connection) => String(connection.id ?? ""))
        .filter(Boolean)
        .map((connectionId) => managedApi.syncConnectionTargets(workspaceId, connectionId).catch(() => null)),
    )
      .then((results) => {
        if (cancelled) return;
        if (results.some((result) => result && result.created > 0)) targetsQuery.reload();
      })
      .finally(() => {
        if (!cancelled) setSyncingTargets(false);
      });
    return () => {
      cancelled = true;
    };
  }, [agentServerConnections, agentServerSyncKey, tab, targetsQuery.reload, workspaceId]);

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
  const environmentsQuery = useQuery(
    ["new-run-environments", workspaceId, epoch],
    (signal) => managedApi.environments(workspaceId, false, signal),
    tab === "quick",
  );
  const profilesQuery = useQuery(
    ["new-run-profiles", sourceKey, epoch],
    (signal) => client.listProfiles({}, signal),
    tab === "quick",
  );
  const connectionsQuery = useQuery(
    ["new-run-connections", sourceKey, epoch],
    (signal) => client.connectionsOverview(signal),
    tab === "quick",
  );
  const environments = (environmentsQuery.data?.environments ?? []).filter((item) => item.status === "published");
  const profiles = profilesQuery.data ?? [];
  const providerConnections = connectionsQuery.data?.providers ?? [];
  const chosenEnvironment = environments.find((item) => String(item.id) === environmentId) ?? null;
  const chosenProfile = profiles.find((item) => item.id === profileId) ?? null;
  const environmentNeedsProfile = Boolean(chosenEnvironment && chosenEnvironment.lifecycle !== "connected");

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
      defaultSuite(suites),
    [options.suiteId, suiteId, suites],
  );

  const chosenTarget = useMemo(
    () =>
      targets.find((target) => target.id === targetId) ??
      (options.targetId ? targets.find((target) => target.id === options.targetId) : undefined) ??
      defaultTarget(targets),
    [options.targetId, targetId, targets],
  );

  const planPreviewQuery = useQuery(
    ["new-run-plan-preview", sourceKey, epoch, selectedPlan?.id ?? ""],
    () => client.previewSavedPlan(selectedPlan!.id),
    tab === "plan" && Boolean(selectedPlan),
  );

  const activeSuiteSelected = suiteSource === "local" ? Boolean(localSuite) : Boolean(chosenSuite);
  const localSuiteReady = Boolean(localSuite) && !localSuiteLoading && !localSuiteError;
  const activeSuiteKey =
    suiteSource === "local"
      ? localSuite && localSuiteReady
        ? `local:${localSuite.token}`
        : ""
      : chosenSuite
        ? `saved:${chosenSuite.id}:${chosenSuite.version}`
        : "";
  const suitePreviewQuery = useQuery(
    ["new-run-suite-preview", workspaceId, activeSuiteKey],
    (signal) => {
      if (suiteSource === "local") {
        return client.previewSuite(localSuite!.input).then((value) => ({ key: activeSuiteKey, value }));
      }
      return managedApi
        .previewSuite(
          workspaceId,
          {
            name: chosenSuite!.name,
            description: chosenSuite!.description,
            ...(chosenSuite!.requirements !== undefined ? { requirements: chosenSuite!.requirements } : {}),
            ...(Array.isArray(chosenSuite!.tasks) && chosenSuite!.tasks.length > 0
              ? { tasks: chosenSuite!.tasks }
              : { cases: chosenSuite!.cases }),
          },
          signal,
        )
        .then((value) => ({ key: activeSuiteKey, value }));
    },
    tab === "quick" && activeSuiteSelected && (suiteSource !== "local" || localSuiteReady),
  );
  const suitePreview = activeSuiteKey && suitePreviewQuery.data?.key === activeSuiteKey ? suitePreviewQuery.data.value : null;

  const readinessQuery = useQuery(
    ["new-run-suite-readiness", workspaceId, activeSuiteKey, chosenTarget?.id ?? ""],
    (signal) =>
      (suiteSource === "local"
        ? client.draftSuiteReadiness(localSuite!.input, chosenTarget!.id, undefined, signal)
        : client.suiteReadiness(chosenSuite!.id, chosenTarget!.id, undefined, signal)
      ).then((value) => ({ key: activeSuiteKey, value })),
    tab === "quick" && activeSuiteSelected && (suiteSource !== "local" || localSuiteReady) && Boolean(chosenTarget),
  );
  const [conflictReadiness, setConflictReadiness] = useState<ReadinessResult | null>(null);
  const readinessValue = activeSuiteKey && readinessQuery.data?.key === activeSuiteKey ? readinessQuery.data.value : null;
  const readiness = activeSuiteSelected ? (readinessValue ?? conflictReadiness) : null;
  const readinessBlocked =
    suiteSource === "local"
      ? !localSuiteReady || readinessQuery.loading || readinessQuery.error !== null || (readiness ? readiness.status !== "ready" : true)
      : readiness
        ? readiness.status !== "ready"
        : true;
  useEffect(() => {
    if (readinessValue) setConflictReadiness(null);
  }, [readinessValue]);
  const compatibleTaskIds = readiness?.eligibleTaskIds ?? [];
  const canRunCompatible =
    readiness !== null &&
    readiness.blockedTaskIds.length > 0 &&
    compatibleTaskIds.length > 0;

  const loadLocalSuite = async (file: File | null) => {
    const requestId = ++localFileRequest.current;
    setLocalSuiteError(null);
    setLocalSuite(null);
    setConflictReadiness(null);
    setSubmitError(null);
    if (!file) {
      setLocalSuiteLoading(false);
      return;
    }
    setLocalSuiteLoading(true);
    try {
      const body = parseSuiteFile(await file.text(), file.name);
      const wrapped = body.suite && typeof body.suite === "object" && !Array.isArray(body.suite) ? (body.suite as Record<string, unknown>) : body;
      if (!Array.isArray(wrapped.tasks)) throw new Error("Choose a suite file containing a tasks array.");
      const converted = managedInputFromCanonicalSuite(wrapped);
      if (converted.issues.length > 0) {
        throw new Error(converted.issues.map((issue) => `${issue.path}: ${issue.message}`).join("; "));
      }
      const payload = workflowSuiteToManagedPayload(converted.input);
      if (requestId !== localFileRequest.current) return;
      setLocalSuite({
        token: requestId,
        fileName: file.name,
        input: converted.input,
        payload,
        tasks: payload.tasks.map((task, index) => ({
          id: typeof task.id === "string" ? task.id : `task-${index + 1}`,
          title: typeof task.title === "string" ? task.title : "",
        })),
      });
    } catch (caught) {
      if (requestId !== localFileRequest.current) return;
      setLocalSuiteError(errorMessage(caught));
    } finally {
      if (requestId === localFileRequest.current) setLocalSuiteLoading(false);
    }
  };

  const suiteTasks =
    suiteSource === "local"
      ? localSuite?.tasks ?? []
      : chosenSuite
        ? chosenSuite.cases.length > 0
          ? chosenSuite.cases.map((entry) => ({ id: entry.id, title: entry.title }))
          : (chosenSuite.tasks ?? []).map((task, index) => ({
              id: typeof task.id === "string" ? task.id : `task-${index + 1}`,
              title: typeof task.title === "string" ? task.title : "",
            }))
        : [];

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
      const fromError = readinessFromError(caught);
      if (fromError) setConflictReadiness(fromError);
      else readinessQuery.reload();
    }
  };

  const submitQuickRun = async (event: FormEvent | null, allowPartial = false) => {
    event?.preventDefault();
    if (!activeSuiteSelected || !chosenTarget || !canRun) return;
    if (suiteSource === "local" && !localSuiteReady) return;
    if (environmentNeedsProfile && !profileId) return;
    if (allowPartial && !canRunCompatible) return;
    setBusy(true);
    setSubmitError(null);
    try {
      const extra: Record<string, unknown> = {};
      if (chosenEnvironment) {
        extra.environmentId = chosenEnvironment.id;
        extra.environmentRevision = chosenEnvironment.revision;
        if (profileId) {
          extra.profileId = profileId;
          const parsedRevision = Number(profileRevision);
          if (Number.isInteger(parsedRevision) && parsedRevision > 0) extra.profileRevision = parsedRevision;
        }
        if (providerConnectionId) extra.providerConnectionId = providerConnectionId;
      }
      if (allowPartial) extra.allowPartial = true;
      const result =
        suiteSource === "local"
          ? await managedApi.submitRun(workspaceId, "", chosenTarget.id, newIdempotencyKey(), {
              ...extra,
              suite: localSuite!.payload,
            })
          : await managedApi.submitRun(workspaceId, chosenSuite!.id, chosenTarget.id, newIdempotencyKey(), extra);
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

  return (
    <Modal title="New job" onClose={requestClose} wide>
      <Tabs value={tab} onValueChange={(value) => selectTab(value as NewRunTab)}>
        <TabsList aria-label="Job type">
          <TabsTrigger value="plan">
            Regression plan{activePlans.length > 0 ? ` (${activePlans.length})` : ""}
          </TabsTrigger>
          <TabsTrigger value="quick">Quick job</TabsTrigger>
        </TabsList>

        {!canRun ? (
          <Notice tone="info">Your {activeWorkspace!.role} role can read results but cannot start jobs.</Notice>
        ) : null}
        {submitError ? <Notice tone="error">{submitError}</Notice> : null}

        <TabsContent value="plan">
          {tab === "plan" ? (
            plansQuery.loading && !plansQuery.data ? (
              <Loading label="Loading regression plans…" />
            ) : plansQuery.error ? (
              <ErrorBanner error={plansQuery.error} onRetry={plansQuery.reload} />
            ) : activePlans.length === 0 ? (
              <EmptyState title="No regression plans yet">
                <span>Regression plans bundle agent profiles, suites, and targets into repeatable release and CI checks.</span>
                <div className="empty-actions">
                  <Button
                    type="button"
                    onClick={() => {
                      requestClose();
                      navigate("/plans");
                    }}
                  >
                    Create regression plan
                  </Button>
                  <Button type="button" variant="outline" onClick={() => selectTab("quick")}>
                    Use quick job instead
                  </Button>
                </div>
              </EmptyState>
            ) : (
              <form className="stack" onSubmit={launchPlan}>
                <div className="field">
                  <Label htmlFor="new-run-plan">Regression plan</Label>
                  <Select value={selectedPlan?.id ?? ""} onValueChange={setPlanId}>
                    <SelectTrigger id="new-run-plan" aria-label="Regression plan" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {activePlans.map((plan) => (
                        <SelectItem key={plan.id} value={plan.id}>
                          {plan.name} · r{plan.revision}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {activeRunners.length > 0 ? (
                  <div className="field">
                    <Label htmlFor="new-run-runner">Runner</Label>
                    <Select
                      value={runnerId || MANAGED_RUNNER_VALUE}
                      onValueChange={(value) => setRunnerId(value === MANAGED_RUNNER_VALUE ? "" : value)}
                    >
                      <SelectTrigger id="new-run-runner" aria-label="Execution runner" className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={MANAGED_RUNNER_VALUE}>Managed workers</SelectItem>
                        {activeRunners.map((runner) => (
                          <SelectItem key={runner.id} value={runner.id}>
                            {runner.name} ({runner.status})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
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
                            {planMatrixCount > 0 ? ` · ${planMatrixCount} planned job(s)` : ""}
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
                              onClick={(event) => {
                                if (busy) event.preventDefault();
                                else requestClose();
                              }}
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
                  <Button type="button" variant="outline" onClick={requestClose}>
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    loading={busy}
                    loadingLabel="Launching…"
                    disabled={!canRun || busy || !selectedPlan || Boolean(planPreview && !planPreview.valid)}
                  >
                    Launch plan
                  </Button>
                </div>
              </form>
            )
          ) : null}
        </TabsContent>

        <TabsContent value="quick">
          {tab === "quick" ? (
            <form className="stack" onSubmit={(event) => void submitQuickRun(event)}>
              <ErrorBanner error={suitesQuery.error} onRetry={suitesQuery.reload} />
              <ErrorBanner error={targetsQuery.error} onRetry={targetsQuery.reload} />
              <div className="field">
                <Label>Suite source</Label>
                <Tabs value={suiteSource} onValueChange={(value) => { setSuiteSource(value as "saved" | "local"); setConflictReadiness(null); setSubmitError(null); }}>
                  <TabsList aria-label="Suite source">
                    <TabsTrigger value="saved">Saved suite</TabsTrigger>
                    <TabsTrigger value="local">Local file</TabsTrigger>
                  </TabsList>
                </Tabs>
              </div>
              {suiteSource === "saved" ? (
                <div className="field">
                  <Label htmlFor="new-run-suite">Suite</Label>
                  <Select value={chosenSuite?.id ?? ""} onValueChange={setSuiteId}>
                    <SelectTrigger id="new-run-suite" aria-label="Run suite" disabled={suites.length === 0} className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {suites.map((suite) => (
                        <SelectItem key={suite.id} value={suite.id}>
                          {suite.name} · v{suite.version} · {suite.cases.length} task{suite.cases.length === 1 ? "" : "s"}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ) : (
                <div className="field">
                  <Label htmlFor="new-run-suite-file">Local suite file</Label>
                  <Input
                    id="new-run-suite-file"
                    type="file"
                    accept=".json,.yaml,.yml,application/json,application/yaml,text/yaml"
                    disabled={busy}
                    onChange={(event) => void loadLocalSuite(event.target.files?.[0] ?? null)}
                  />
                  {localSuiteLoading ? <span className="muted small">Reading suite…</span> : null}
                  {localSuiteError ? <Notice tone="error">{localSuiteError}</Notice> : null}
                  {localSuite ? (
                    <span className="muted small">
                      {localSuite.input.name} · {localSuite.tasks.length} task{localSuite.tasks.length === 1 ? "" : "s"} · runs without saving
                    </span>
                  ) : !localSuiteLoading && !localSuiteError ? (
                    <span className="muted small">JSON or YAML. Runs once without adding it to Suites.</span>
                  ) : null}
                </div>
              )}
              <div className="field">
                <Label htmlFor="new-run-target">Target</Label>
                <Select value={chosenTarget?.id ?? ""} onValueChange={setTargetId}>
                  <SelectTrigger id="new-run-target" aria-label="Run target" disabled={targets.length === 0} className="w-full">
                    <SelectValue placeholder={syncingTargets ? "Loading connected agents…" : targets.length === 0 ? "No targets yet" : undefined} />
                  </SelectTrigger>
                  <SelectContent>
                    {targets.map((target) => (
                      <SelectItem key={target.id} value={target.id}>
                        {targetOptionLabel(target)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {syncingTargets ? <span className="muted small">Adding connected agents as targets…</span> : null}
                {!syncingTargets && targets.length === 0 ? (
                  <span className="muted small">Connect an agent server or add a target first.</span>
                ) : null}
              </div>

              {chosenTarget?.kind === "codex" || chosenTarget?.kind === "opencode" ? (() => {
                const config = chosenTarget.config as { command?: string; version?: string; model?: string };
                return (
                  <Notice tone="info">
                    <strong>{chosenTarget.kind === "codex" ? "Codex" : "OpenCode"} CLI runtime:</strong> {config.command ?? chosenTarget.kind}
                    {config.version ? ` · pinned ${config.version}` : ""}
                    {config.model ? ` · model ${config.model}` : ""}
                    <br />
                    <span className="muted small">
                      Requires an authorized local/private runner (or ephemeral environment) to execute in an isolated workspace with native ATIF v2 capture.
                    </span>
                  </Notice>
                );
              })() : chosenTarget?.kind === "nexus" ? (() => {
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

              {activeSuiteSelected && chosenTarget ? (
                <div className="new-run-summary">
                  {readinessQuery.loading && !readiness ? <Loading label="Checking target readiness…" /> : null}
                  {readinessQuery.error ? (
                    <ErrorBanner error={readinessQuery.error} onRetry={readinessQuery.reload} />
                  ) : null}
                  <ReadinessPanel
                    readiness={readiness}
                    loading={readinessQuery.loading}
                    error={readinessQuery.error}
                    onRetry={readinessQuery.reload}
                    taskTitles={Object.fromEntries(suiteTasks.map((task) => [task.id, task.title || task.id]))}
                    title="Target readiness"
                  />
                </div>
              ) : null}

              <div className="field">
                <Label htmlFor="new-run-environment">Evaluation environment (optional)</Label>
                <Select
                  value={environmentId || NO_ENVIRONMENT_VALUE}
                  onValueChange={(value) => setEnvironmentId(value === NO_ENVIRONMENT_VALUE ? "" : value)}
                >
                  <SelectTrigger id="new-run-environment" aria-label="Run environment" disabled={environments.length === 0} className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NO_ENVIRONMENT_VALUE}>None · run the selected target directly</SelectItem>
                    {environments.map((environment) => (
                      <SelectItem key={String(environment.id)} value={String(environment.id)}>
                        {String(environment.name ?? environment.id)} · r{String(environment.revision ?? 1)} · {String(environment.lifecycle ?? "")} / {String(environment.adapterId ?? "")}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {chosenEnvironment ? (
                <div className="new-run-summary">
                  <p className="muted small" style={{ margin: 0 }}>
                    {chosenEnvironment.lifecycle === "connected"
                      ? "Connected environment — the selected target is evaluated on its existing server."
                      : `${chosenEnvironment.lifecycle === "persistent" ? "Persistent test-only server" : "Ephemeral container"} — pinned Agent Profile revision is deployed onto the environment, executed, then ${chosenEnvironment.lifecycle === "persistent" ? "verified-reset" : "destroyed"}.`}
                  </p>
                  {environmentNeedsProfile ? (
                    <div className="field-row">
                      <div className="field field-grow">
                        <Label htmlFor="new-run-profile">Agent Profile</Label>
                        <Select value={profileId} onValueChange={setProfileId}>
                          <SelectTrigger id="new-run-profile" aria-label="Run environment profile" className="w-full">
                            <SelectValue placeholder="Select profile…" />
                          </SelectTrigger>
                          <SelectContent>
                            {profiles.map((profile) => (
                              <SelectItem key={profile.id} value={profile.id}>
                                {profile.name} ({profile.id}) · r{profile.currentRevision} · {profile.runtimeKind ?? "nexus"}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="field" style={{ minWidth: 150 }}>
                        <Label htmlFor="new-run-profile-revision">Profile revision</Label>
                        <Input
                          id="new-run-profile-revision"
                          type="number"
                          min={1}
                          step={1}
                          aria-label="Run environment profile revision"
                          value={profileRevision}
                          onChange={(event) => setProfileRevision(event.target.value)}
                          placeholder={chosenProfile?.currentRevision ? String(chosenProfile.currentRevision) : "latest"}
                        />
                      </div>
                      <div className="field field-grow">
                        <Label htmlFor="new-run-provider-connection">Provider connection (optional)</Label>
                        <Select
                          value={providerConnectionId || SERVER_DEFAULT_PROVIDER_VALUE}
                          onValueChange={(value) => setProviderConnectionId(value === SERVER_DEFAULT_PROVIDER_VALUE ? "" : value)}
                        >
                          <SelectTrigger id="new-run-provider-connection" aria-label="Run environment provider connection" className="w-full">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value={SERVER_DEFAULT_PROVIDER_VALUE}>Server default / deterministic</SelectItem>
                            {providerConnections.map((provider) => (
                              <SelectItem key={provider.id} value={provider.id}>
                                {provider.name} · {provider.preset ?? "provider"}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : null}

              {activeSuiteSelected ? (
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
                  {suiteTasks.length > 0 ? (
                    <Disclosure
                      className="new-run-cases"
                      summary={
                        <>
                          Preview {suiteTasks.length} task{suiteTasks.length === 1 ? "" : "s"}
                        </>
                      }
                    >
                      <ul>
                        {suiteTasks.map((item) => (
                          <li key={item.id}>{item.title || item.id}</li>
                        ))}
                      </ul>
                      {suitePreview?.digest ? (
                        <div className="muted small mono">digest {suitePreview.digest.slice(0, 16)}…</div>
                      ) : null}
                    </Disclosure>
                  ) : null}
                </div>
              ) : null}

              <div className="modal-actions">
                <Button type="button" variant="outline" onClick={requestClose}>
                  Cancel
                </Button>
                {canRunCompatible ? (
                  <Button
                    type="button"
                    variant="outline"
                    loading={busy}
                    loadingLabel="Submitting…"
                    disabled={!canRun || busy || !activeSuiteSelected || !chosenTarget || (environmentNeedsProfile && !profileId)}
                    onClick={() => void submitQuickRun(null, true)}
                  >
                    Run compatible tasks ({compatibleTaskIds.length})
                  </Button>
                ) : null}
                <Button
                  type="submit"
                  loading={busy}
                  loadingLabel="Submitting…"
                  disabled={
                    !canRun ||
                    busy ||
                    !activeSuiteSelected ||
                    !chosenTarget ||
                    (environmentNeedsProfile && !profileId) ||
                    Boolean(suitePreview && !suitePreview.ok) ||
                    readinessBlocked
                  }
                >
                  Run evaluation
                </Button>
              </div>
            </form>
          ) : null}
        </TabsContent>
      </Tabs>
    </Modal>
  );
}
