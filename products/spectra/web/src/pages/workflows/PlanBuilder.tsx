import { useWorkflow } from "../../state/workflow";
import { useQuery } from "../../lib/useQuery";
import type { JsonObject } from "../../lib/types";
import type { WorkflowMode } from "../../lib/workflow";

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value ?? {})) as T;
}

function asRecord(value: unknown): Record<string, any> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, any>) : {};
}

function asStringList(value: unknown): string[] {
  return Array.isArray(value) ? value.map(String) : [];
}

function numberField(value: unknown): number | "" {
  return typeof value === "number" && Number.isFinite(value) ? value : "";
}

function parseOptionalNumber(raw: string): number | undefined {
  if (!raw.trim()) return undefined;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function splitList(raw: string): string[] {
  return raw
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function planTargetLabel(target: Record<string, unknown>): string {
  const config = asRecord(target.config);
  if (target.kind === "nexus") {
    const revision = config.agentVersion !== undefined ? `v${String(config.agentVersion)}` : `rev ${String(config.versionId ?? "").slice(0, 8)}`;
    return `${String(target.name ?? target.id)} · Nexus ${String(config.agentName ?? config.agentId ?? "agent")} · ${revision} · deployment ${String(config.deploymentId ?? "").slice(0, 8)}`;
  }
  return `${String(target.name ?? target.id)} (${String(target.id ?? "")}) · ${String(target.kind ?? "")}`;
}

export interface PlanBuilderProps {
  mode: WorkflowMode;
  config: JsonObject;
  disabled?: boolean;
  onChange(next: JsonObject): void;
}

export function PlanBuilder({ mode, config, disabled = false, onChange }: PlanBuilderProps) {
  const { client, sourceKey, epoch } = useWorkflow();
  const profilesQuery = useQuery(["plan-builder-profiles", sourceKey, epoch], (signal) =>
    client.listProfiles({ includeArchived: true }, signal),
  );
  const suitesQuery = useQuery(["plan-builder-suites", sourceKey, epoch], (signal) => client.listSuites(signal));
  const targetsQuery = useQuery(["plan-builder-targets", sourceKey, epoch], (signal) => client.listTargets(signal));
  const environmentsQuery = useQuery(["plan-builder-environments", sourceKey, epoch], (signal) => client.listEnvironments(false, signal));
  const datasetsQuery = useQuery(
    ["plan-builder-datasets", sourceKey, epoch],
    (signal) => client.listDatasets(signal),
    mode === "managed",
  );
  const gradersQuery = useQuery(
    ["plan-builder-graders", sourceKey, epoch],
    (signal) => client.listGraders(signal),
    mode === "managed",
  );

  const profiles = profilesQuery.data ?? [];
  const suites = suitesQuery.data ?? [];
  const targets = targetsQuery.data ?? [];
  const environments = environmentsQuery.data ?? [];
  const datasets = datasetsQuery.data ?? [];
  const graders = gradersQuery.data ?? [];

  const current = asRecord(config);

  /* ---------------------------------------------------------------- managed */
  if (mode === "managed") {
    const suiteIds = asStringList(current.suiteIds);
    const datasetIds = asStringList(current.datasetIds);
    const graderIds = asStringList(current.graderIds);
    const thresholds = asRecord(current.thresholds);
    const trialBudget = asRecord(current.trialBudget);
    const update = (mutate: (draft: Record<string, any>) => void) => {
      const draft = clone(current);
      mutate(draft);
      onChange(draft);
    };
    return (
      <div className="stack" data-testid="plan-builder">
        <p className="muted small">
          Structured selections edit the same plan definition as the JSON below. Preview still validates pins, budgets and blockers before
          saving or launching.
        </p>
        <div className="field-row">
          <label className="field field-grow">
            <span>Profile</span>
            <select
              value={String(current.profileId ?? "")}
              disabled={disabled}
              onChange={(event) => update((draft) => { draft.profileId = event.target.value; })}
              aria-label="Plan profile"
            >
              <option value="">Select profile…</option>
              {profiles.map((profile) => (
                <option key={profile.id} value={profile.id}>
                  {profile.name} ({profile.id}) · r{profile.currentRevision}
                </option>
              ))}
              {current.profileId && !profiles.some((profile) => profile.id === current.profileId) ? (
                <option value={String(current.profileId)}>{String(current.profileId)}</option>
              ) : null}
            </select>
          </label>
          <label className="field" style={{ minWidth: 150 }}>
            <span>Profile revision</span>
            <input
              type="number"
              min={1}
              step={1}
              value={numberField(current.profileRevision)}
              disabled={disabled}
              onChange={(event) => update((draft) => {
                const value = parseOptionalNumber(event.target.value);
                if (value === undefined) delete draft.profileRevision;
                else draft.profileRevision = value;
              })}
              aria-label="Plan profile revision"
            />
          </label>
          <label className="field" style={{ minWidth: 170 }}>
            <span>Baseline</span>
            <select
              value={String(current.baselineMode ?? "active")}
              disabled={disabled}
              onChange={(event) => update((draft) => { draft.baselineMode = event.target.value; })}
              aria-label="Plan baseline mode"
            >
              <option value="active">Current active baseline</option>
              <option value="none">No baseline</option>
            </select>
          </label>
        </div>
        <div className="field-row">
          <label className="field field-grow">
            <span>Suites</span>
            <select
              multiple
              size={Math.min(4, Math.max(2, suites.length))}
              value={suiteIds}
              disabled={disabled}
              onChange={(event) =>
                update((draft) => {
                  draft.suiteIds = Array.from(event.target.selectedOptions).map((option) => option.value);
                })
              }
              aria-label="Plan suites"
            >
              {suites.map((suite) => (
                <option key={suite.id} value={suite.id}>
                  {suite.name} ({suite.id})
                </option>
              ))}
              {suiteIds
                .filter((id) => !suites.some((suite) => suite.id === id))
                .map((id) => (
                  <option key={id} value={id}>
                    {id}
                  </option>
                ))}
            </select>
          </label>
          <label className="field field-grow">
            <span>Datasets</span>
            <select
              multiple
              size={Math.min(4, Math.max(2, datasets.length))}
              value={datasetIds}
              disabled={disabled}
              onChange={(event) =>
                update((draft) => {
                  draft.datasetIds = Array.from(event.target.selectedOptions).map((option) => option.value);
                })
              }
              aria-label="Plan datasets"
            >
              {datasets.map((dataset) => (
                <option key={dataset.id} value={dataset.id}>
                  {dataset.name} ({dataset.id})
                </option>
              ))}
              {datasetIds
                .filter((id) => !datasets.some((dataset) => dataset.id === id))
                .map((id) => (
                  <option key={id} value={id}>
                    {id}
                  </option>
                ))}
            </select>
          </label>
          <label className="field field-grow">
            <span>Graders</span>
            <select
              multiple
              size={Math.min(4, Math.max(2, graders.length))}
              value={graderIds}
              disabled={disabled}
              onChange={(event) =>
                update((draft) => {
                  draft.graderIds = Array.from(event.target.selectedOptions).map((option) => option.value);
                })
              }
              aria-label="Plan graders"
            >
              {graders.map((grader) => (
                <option key={grader.id} value={grader.id}>
                  {grader.name} ({grader.id})
                </option>
              ))}
              {graderIds
                .filter((id) => !graders.some((grader) => grader.id === id))
                .map((id) => (
                  <option key={id} value={id}>
                    {id}
                  </option>
                ))}
            </select>
          </label>
        </div>
        <div className="field-row">
          <label className="field field-grow">
            <span>Target</span>
            <select
              value={String(current.targetId ?? "")}
              disabled={disabled}
              onChange={(event) => update((draft) => { draft.targetId = event.target.value; })}
              aria-label="Plan target"
            >
              <option value="">Select target…</option>
              {targets.map((target) => (
                <option key={target.id} value={target.id}>
                  {planTargetLabel(target as unknown as Record<string, unknown>)}
                </option>
              ))}
              {current.targetId && !targets.some((target) => target.id === current.targetId) ? (
                <option value={String(current.targetId)}>{String(current.targetId)}</option>
              ) : null}
            </select>
            {(() => {
              const selected = targets.find((target) => target.id === String(current.targetId ?? ""));
              if (!selected || selected.kind !== "nexus") return null;
              const config = asRecord(selected.config);
              return (
                <small className="muted">
                  Pinned Nexus target: {String(config.agentName ?? config.agentId ?? "agent")} ·{" "}
                  {config.agentVersion !== undefined ? `revision v${String(config.agentVersion)}` : `revision ${String(config.versionId ?? "").slice(0, 8)}`} · deployment{" "}
                  {String(config.deploymentId ?? "").slice(0, 8)} · {String(config.baseUrl ?? config.connectionId ?? "")}
                  {config.model ? ` · model ${String(config.model)}` : ""}
                </small>
              );
            })()}
          </label>
          <label className="field" style={{ minWidth: 150 }}>
            <span>Max regressed cases</span>
            <input
              type="number"
              min={0}
              step={1}
              value={numberField(thresholds.maxRegressed ?? 0)}
              disabled={disabled}
              onChange={(event) =>
                update((draft) => {
                  draft.thresholds = { ...asRecord(draft.thresholds), maxRegressed: parseOptionalNumber(event.target.value) ?? 0 };
                })
              }
              aria-label="Plan max regressed"
            />
          </label>
          <label className="field" style={{ minWidth: 170 }}>
            <span>Required pass rate (0–1)</span>
            <input
              type="number"
              min={0}
              max={1}
              step={0.01}
              value={numberField(thresholds.requiredPassRate ?? 1)}
              disabled={disabled}
              onChange={(event) =>
                update((draft) => {
                  draft.thresholds = { ...asRecord(draft.thresholds), requiredPassRate: parseOptionalNumber(event.target.value) ?? 1 };
                })
              }
              aria-label="Plan required pass rate"
            />
          </label>
        </div>
        <div className="field-row">
          <label className="field" style={{ minWidth: 160 }}>
            <span>Max trials</span>
            <input
              type="number"
              min={0}
              step={1}
              value={numberField(trialBudget.maxTrials)}
              disabled={disabled}
              onChange={(event) =>
                update((draft) => {
                  draft.trialBudget = {
                    ...asRecord(draft.trialBudget),
                    maxTrials: parseOptionalNumber(event.target.value) ?? null,
                  };
                })
              }
              aria-label="Plan max trials"
            />
          </label>
          <label className="field" style={{ minWidth: 160 }}>
            <span>Max cost (USD)</span>
            <input
              type="number"
              min={0}
              step={0.01}
              value={numberField(trialBudget.maxCostUsd)}
              disabled={disabled}
              onChange={(event) =>
                update((draft) => {
                  draft.trialBudget = {
                    ...asRecord(draft.trialBudget),
                    maxCostUsd: parseOptionalNumber(event.target.value) ?? null,
                  };
                })
              }
              aria-label="Plan max cost"
            />
          </label>
        </div>
        <div className="field-row">
          <label className="field field-grow">
            <span>Evaluation environment (optional)</span>
            <select
              value={String(asRecord(current.environment).id ?? "")}
              disabled={disabled}
              onChange={(event) =>
                update((draft) => {
                  const value = event.target.value;
                  if (!value) {
                    delete draft.environment;
                    return;
                  }
                  const selected = environments.find((item) => item.id === value);
                  draft.environment = {
                    id: value,
                    ...(selected ? { revision: selected.revision } : {}),
                  };
                })
              }
              aria-label="Plan environment"
            >
              <option value="">None · legacy target only</option>
              {environments.map((environment) => (
                <option key={environment.id} value={environment.id}>
                  {environment.name} ({environment.id}) · r{environment.revision} · {environment.lifecycle} / {environment.adapterId}
                </option>
              ))}
              {asRecord(current.environment).id && !environments.some((item) => item.id === String(asRecord(current.environment).id)) ? (
                <option value={String(asRecord(current.environment).id)}>{String(asRecord(current.environment).id)}</option>
              ) : null}
            </select>
          </label>
          <label className="field" style={{ minWidth: 150 }}>
            <span>Environment revision</span>
            <input
              type="number"
              min={1}
              step={1}
              value={numberField(asRecord(current.environment).revision)}
              disabled={disabled || !asRecord(current.environment).id}
              onChange={(event) =>
                update((draft) => {
                  const environment = asRecord(draft.environment);
                  if (!environment.id) return;
                  const value = parseOptionalNumber(event.target.value);
                  if (value === undefined) delete environment.revision;
                  else environment.revision = value;
                  draft.environment = environment;
                })
              }
              aria-label="Plan environment revision"
            />
          </label>
        </div>
        {(() => {
          const selected = environments.find((item) => item.id === String(asRecord(current.environment).id ?? ""));
          if (!selected) return null;
          return (
            <p className="muted small">
              {selected.lifecycle === "connected"
                ? "Connected environment: the selected Nexus target must use the same workspace connection."
                : `${selected.lifecycle} environment: the runtime is provisioned and destroyed by the worker; a connected Nexus target conflicts with this environment.`}
            </p>
          );
        })()}
      </div>
    );
  }

  /* ----------------------------------------------------------------- direct */
  const profilesPlan = Array.isArray(current.profiles) ? (current.profiles as Array<Record<string, any>>) : [];
  const target = asRecord(current.target);
  const baselineSource = asRecord(current.baselineSource);
  const gateRules = asRecord(current.gateRules);
  const updateDirect = (mutate: (draft: Record<string, any>) => void) => {
    const draft = clone(current);
    mutate(draft);
    onChange(draft);
  };
  const updateProfileEntry = (index: number, mutate: (entry: Record<string, any>) => void) => {
    updateDirect((draft) => {
      const entries = Array.isArray(draft.profiles) ? (draft.profiles as Array<Record<string, any>>) : [];
      const entry = { ...asRecord(entries[index]) };
      mutate(entry);
      entries[index] = entry;
      draft.profiles = entries;
    });
  };
  const updateGate = (key: string, value: unknown) => {
    updateDirect((draft) => {
      draft.gateRules = { ...asRecord(draft.gateRules), [key]: value };
    });
  };

  return (
    <div className="stack" data-testid="plan-builder">
      <p className="muted small">
        Structured selections edit the direct regression plan. Baseline sources, gates and budget are validated by preview before saving a new
        revision.
      </p>
      {profilesPlan.length === 0 ? (
        <p className="muted small">This plan has no profile entries yet.</p>
      ) : (
        profilesPlan.map((entry, index) => {
          const entrySuites = asStringList(entry.suites);
          return (
            <div className="field-row" key={index}>
              <label className="field field-grow">
                <span>Profile {index + 1}</span>
                <select
                  value={String(entry.profileId ?? "")}
                  disabled={disabled}
                  onChange={(event) => updateProfileEntry(index, (draft) => { draft.profileId = event.target.value; })}
                  aria-label={`Plan profile ${index + 1}`}
                >
                  <option value="">Select profile…</option>
                  {profiles.map((profile) => (
                    <option key={profile.id} value={profile.id}>
                      {profile.name} ({profile.id}) · r{profile.currentRevision}
                    </option>
                  ))}
                  {entry.profileId && !profiles.some((profile) => profile.id === entry.profileId) ? (
                    <option value={String(entry.profileId)}>{String(entry.profileId)}</option>
                  ) : null}
                </select>
              </label>
              <label className="field" style={{ minWidth: 150 }}>
                <span>Profile revision</span>
                <input
                  type="number"
                  min={1}
                  step={1}
                  value={numberField(entry.profileRevision)}
                  disabled={disabled}
                  onChange={(event) =>
                    updateProfileEntry(index, (draft) => {
                      const value = parseOptionalNumber(event.target.value);
                      if (value === undefined) delete draft.profileRevision;
                      else draft.profileRevision = value;
                    })
                  }
                  aria-label={`Plan profile revision ${index + 1}`}
                />
              </label>
              <label className="field field-grow">
                <span>Suites</span>
                <select
                  multiple
                  size={Math.min(4, Math.max(2, suites.length))}
                  value={entrySuites}
                  disabled={disabled}
                  onChange={(event) =>
                    updateProfileEntry(index, (draft) => {
                      draft.suites = Array.from(event.target.selectedOptions).map((option) => option.value);
                    })
                  }
                  aria-label={`Plan profile ${index + 1} suites`}
                >
                  {suites.map((suite) => (
                    <option key={suite.id} value={suite.id}>
                      {suite.name} ({suite.id})
                    </option>
                  ))}
                  {entrySuites
                    .filter((id) => !suites.some((suite) => suite.id === id))
                    .map((id) => (
                      <option key={id} value={id}>
                        {id}
                      </option>
                    ))}
                </select>
              </label>
            </div>
          );
        })
      )}
      <div className="field-row">
        <label className="field field-grow">
          <span>Target</span>
          <select
            value={String(target.targetId ?? "")}
            disabled={disabled}
            onChange={(event) =>
              updateDirect((draft) => {
                draft.target = { ...asRecord(draft.target), targetId: event.target.value };
              })
            }
            aria-label="Direct plan target"
          >
            <option value="">Select target…</option>
            {targets.map((item) => (
              <option key={item.id} value={item.id}>
                {planTargetLabel(item as unknown as Record<string, unknown>)}
              </option>
            ))}
            {target.targetId && !targets.some((item) => item.id === target.targetId) ? (
              <option value={String(target.targetId)}>{String(target.targetId)}</option>
            ) : null}
          </select>
        </label>
        <label className="field" style={{ minWidth: 200 }}>
          <span>Baseline source</span>
          <select
            value={String(baselineSource.mode ?? "approved")}
            disabled={disabled}
            onChange={(event) =>
              updateDirect((draft) => {
                const mode = event.target.value;
                draft.baselineSource = {
                  mode,
                  ...(mode === "known-good-run" ? { knownGoodRunId: asRecord(draft.baselineSource).knownGoodRunId ?? "" } : {}),
                };
                if (mode !== "known-good-run") delete draft.baselineSource.knownGoodRunId;
              })
            }
            aria-label="Direct plan baseline source"
          >
            <option value="approved">Approved baseline</option>
            <option value="known-good-run">Known-good run</option>
            <option value="none">No baseline</option>
          </select>
        </label>
        {baselineSource.mode === "known-good-run" ? (
          <label className="field field-grow">
            <span>Known-good run ID</span>
            <input
              value={String(baselineSource.knownGoodRunId ?? "")}
              disabled={disabled}
              onChange={(event) =>
                updateDirect((draft) => {
                  draft.baselineSource = { ...asRecord(draft.baselineSource), knownGoodRunId: event.target.value };
                })
              }
              aria-label="Direct plan known-good run"
            />
          </label>
        ) : null}
      </div>
      <div className="field-row">
        <label className="field" style={{ minWidth: 150 }}>
          <span>Max pass-rate drop (pp)</span>
          <input
            type="number"
            min={0}
            step={0.1}
            value={numberField(gateRules.maxPassRateDropPp ?? 0)}
            disabled={disabled}
            onChange={(event) => updateGate("maxPassRateDropPp", parseOptionalNumber(event.target.value) ?? 0)}
            aria-label="Direct plan max pass-rate drop"
          />
        </label>
        <label className="field" style={{ minWidth: 150 }}>
          <span>Max score drop</span>
          <input
            type="number"
            min={0}
            step={0.01}
            value={numberField(gateRules.maxScoreDrop ?? 0.05)}
            disabled={disabled}
            onChange={(event) => updateGate("maxScoreDrop", parseOptionalNumber(event.target.value) ?? 0)}
            aria-label="Direct plan max score drop"
          />
        </label>
        <label className="field" style={{ minWidth: 150 }}>
          <span>Min gradable coverage</span>
          <input
            type="number"
            min={0}
            max={1}
            step={0.01}
            value={numberField(gateRules.minGradableCoverage ?? 1)}
            disabled={disabled}
            onChange={(event) => updateGate("minGradableCoverage", parseOptionalNumber(event.target.value) ?? 0)}
            aria-label="Direct plan min gradable coverage"
          />
        </label>
      </div>
      <div className="field-row">
        <label className="field field-grow">
          <span>Mandatory tags (comma-separated)</span>
          <input
            value={asStringList(gateRules.mandatoryTags).join(", ")}
            disabled={disabled}
            onChange={(event) => updateGate("mandatoryTags", splitList(event.target.value))}
            aria-label="Direct plan mandatory tags"
          />
        </label>
        <label className="field field-grow">
          <span>Mandatory cases (comma-separated)</span>
          <input
            value={asStringList(gateRules.mandatoryCases).join(", ")}
            disabled={disabled}
            onChange={(event) => updateGate("mandatoryCases", splitList(event.target.value))}
            aria-label="Direct plan mandatory cases"
          />
        </label>
        <label className="field-check">
          <input
            type="checkbox"
            checked={gateRules.requireConfirmationForFlaky !== false}
            disabled={disabled}
            onChange={(event) => updateGate("requireConfirmationForFlaky", event.target.checked)}
          />
          <span>Confirm flaky cases</span>
        </label>
      </div>
      <div className="field-row">
        <label className="field" style={{ minWidth: 150 }}>
          <span>Max cost (USD)</span>
          <input
            type="number"
            min={0}
            step={0.01}
            value={numberField(current.maxCostUsd)}
            disabled={disabled}
            onChange={(event) =>
              updateDirect((draft) => {
                const value = parseOptionalNumber(event.target.value);
                if (value === undefined) delete draft.maxCostUsd;
                else draft.maxCostUsd = value;
              })
            }
            aria-label="Direct plan max cost"
          />
        </label>
        <label className="field" style={{ minWidth: 130 }}>
          <span>Concurrency</span>
          <input
            type="number"
            min={1}
            max={32}
            step={1}
            value={numberField(current.concurrency ?? 2)}
            disabled={disabled}
            onChange={(event) =>
              updateDirect((draft) => {
                draft.concurrency = Math.max(1, Math.floor(parseOptionalNumber(event.target.value) ?? 2));
              })
            }
            aria-label="Direct plan concurrency"
          />
        </label>
        <label className="field" style={{ minWidth: 130 }}>
          <span>Repetitions</span>
          <input
            type="number"
            min={1}
            max={50}
            step={1}
            value={numberField(current.repetitions ?? 1)}
            disabled={disabled}
            onChange={(event) =>
              updateDirect((draft) => {
                draft.repetitions = Math.max(1, Math.floor(parseOptionalNumber(event.target.value) ?? 1));
              })
            }
            aria-label="Direct plan repetitions"
          />
        </label>
      </div>
      <div>
        <button
          type="button"
          className="btn btn-small"
          disabled={disabled}
          onClick={() =>
            updateDirect((draft) => {
              const entries = Array.isArray(draft.profiles) ? (draft.profiles as Array<Record<string, any>>) : [];
              const fallbackProfile = profiles[0]?.id ?? "";
              const fallbackSuite = suites[0]?.id ?? "";
              entries.push({ profileId: fallbackProfile, ...(fallbackSuite ? { suites: [fallbackSuite] } : { suites: [] }) });
              draft.profiles = entries;
            })
          }
        >
          Add profile entry
        </button>
      </div>
    </div>
  );
}
