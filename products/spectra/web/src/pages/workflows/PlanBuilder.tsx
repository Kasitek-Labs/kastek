import { Button } from "@kasitek-labs/ui/button";
import { Checkbox } from "@kasitek-labs/ui/checkbox";
import { MultiSelect } from "@kasitek-labs/ui/fields";
import { Input } from "@kasitek-labs/ui/input";
import { Label } from "@kasitek-labs/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@kasitek-labs/ui/select";
import { useWorkflow } from "../../state/workflow";
import { useQuery } from "../../lib/useQuery";
import type { JsonObject } from "../../lib/types";
import type { WorkflowMode } from "../../lib/workflow";

const ANY_FILTER = "__spectra_any__";

function MultiSelectField({
  label,
  ariaLabel,
  options,
  selected,
  disabled,
  onChange,
}: {
  label: string;
  ariaLabel: string;
  options: Array<{ value: string; label: string }>;
  selected: string[];
  disabled?: boolean;
  onChange: (next: string[]) => void;
}) {
  return (
    <div className="field field-grow">
      <span>{label}</span>
      <MultiSelect
        aria-label={ariaLabel}
        options={options}
        value={selected}
        disabled={disabled}
        onChange={(next) =>
          onChange(options.map((option) => option.value).filter((item) => next.includes(item)))
        }
        placeholder="Select…"
        showChips={false}
      />
    </div>
  );
}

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
          <div className="field field-grow">
            <Label htmlFor="plan-builder-profile">Profile</Label>
            <Select
              value={String(current.profileId ?? "") || ANY_FILTER}
              disabled={disabled}
              onValueChange={(value) => update((draft) => { draft.profileId = value === ANY_FILTER ? "" : value; })}
            >
              <SelectTrigger id="plan-builder-profile" aria-label="Plan profile">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ANY_FILTER}>Select profile…</SelectItem>
                {profiles.map((profile) => (
                  <SelectItem key={profile.id} value={profile.id}>
                    {profile.name} ({profile.id}) · r{profile.currentRevision}
                  </SelectItem>
                ))}
                {current.profileId && !profiles.some((profile) => profile.id === current.profileId) ? (
                  <SelectItem value={String(current.profileId)}>{String(current.profileId)}</SelectItem>
                ) : null}
              </SelectContent>
            </Select>
          </div>
          <Label className="field" style={{ minWidth: 150 }}>
            <span>Profile revision</span>
            <Input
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
          </Label>
          <div className="field" style={{ minWidth: 170 }}>
            <Label htmlFor="plan-builder-baseline">Baseline</Label>
            <Select
              value={String(current.baselineMode ?? "active")}
              disabled={disabled}
              onValueChange={(value) => update((draft) => { draft.baselineMode = value; })}
            >
              <SelectTrigger id="plan-builder-baseline" aria-label="Plan baseline mode">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="active">Current active baseline</SelectItem>
                <SelectItem value="none">No baseline</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
        {(() => {
          const installation = asRecord(current.installation);
          if (!String(installation.id ?? "").trim()) return null;
          return (
            <p className="muted small" data-testid="plan-builder-installation">
              Pinned installation <code>{String(installation.id)}</code> · r{String(installation.profileRevision ?? "?")} · agent{" "}
              <code>{String(installation.agentId ?? "—")}</code>
              {installation.deploymentId ? <> · deployment <code>{String(installation.deploymentId)}</code></> : null}. The server verifies
              the workspace, connection and deployment snapshot on save and launch.
            </p>
          );
        })()}
        <div className="field-row">
          <MultiSelectField
            label="Suites"
            ariaLabel="Plan suites"
            options={[
              ...suites.map((suite) => ({ value: suite.id, label: `${suite.name} (${suite.id})` })),
              ...suiteIds
                .filter((id) => !suites.some((suite) => suite.id === id))
                .map((id) => ({ value: id, label: id })),
            ]}
            selected={suiteIds}
            disabled={disabled}
            onChange={(next) => update((draft) => { draft.suiteIds = next; })}
          />
          <MultiSelectField
            label="Datasets"
            ariaLabel="Plan datasets"
            options={[
              ...datasets.map((dataset) => ({ value: dataset.id, label: `${dataset.name} (${dataset.id})` })),
              ...datasetIds
                .filter((id) => !datasets.some((dataset) => dataset.id === id))
                .map((id) => ({ value: id, label: id })),
            ]}
            selected={datasetIds}
            disabled={disabled}
            onChange={(next) => update((draft) => { draft.datasetIds = next; })}
          />
          <MultiSelectField
            label="Graders"
            ariaLabel="Plan graders"
            options={[
              ...graders.map((grader) => ({ value: grader.id, label: `${grader.name} (${grader.id})` })),
              ...graderIds
                .filter((id) => !graders.some((grader) => grader.id === id))
                .map((id) => ({ value: id, label: id })),
            ]}
            selected={graderIds}
            disabled={disabled}
            onChange={(next) => update((draft) => { draft.graderIds = next; })}
          />
        </div>
        <div className="field-row">
          <div className="field field-grow">
            <Label htmlFor="plan-builder-target">Target</Label>
            <Select
              value={String(current.targetId ?? "") || ANY_FILTER}
              disabled={disabled}
              onValueChange={(value) => update((draft) => { draft.targetId = value === ANY_FILTER ? "" : value; })}
            >
              <SelectTrigger id="plan-builder-target" aria-label="Plan target">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ANY_FILTER}>Select target…</SelectItem>
                {targets.map((target) => (
                  <SelectItem key={target.id} value={target.id}>
                    {planTargetLabel(target as unknown as Record<string, unknown>)}
                  </SelectItem>
                ))}
                {current.targetId && !targets.some((target) => target.id === current.targetId) ? (
                  <SelectItem value={String(current.targetId)}>{String(current.targetId)}</SelectItem>
                ) : null}
              </SelectContent>
            </Select>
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
          </div>
          <Label className="field" style={{ minWidth: 150 }}>
            <span>Max regressed tasks</span>
            <Input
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
          </Label>
          <Label className="field" style={{ minWidth: 170 }}>
            <span>Required pass rate (0–1)</span>
            <Input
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
          </Label>
        </div>
        <div className="field-row">
          <Label className="field" style={{ minWidth: 160 }}>
            <span>Max trials</span>
            <Input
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
          </Label>
          <Label className="field" style={{ minWidth: 160 }}>
            <span>Max cost (USD)</span>
            <Input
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
          </Label>
        </div>
        <div className="field-row">
          <div className="field field-grow">
            <Label htmlFor="plan-builder-environment">Evaluation environment (optional)</Label>
            <Select
              value={String(asRecord(current.environment).id ?? "") || ANY_FILTER}
              disabled={disabled}
              onValueChange={(value) =>
                update((draft) => {
                  if (value === ANY_FILTER) {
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
            >
              <SelectTrigger id="plan-builder-environment" aria-label="Plan environment">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ANY_FILTER}>None · legacy target only</SelectItem>
                {environments.map((environment) => (
                  <SelectItem key={environment.id} value={environment.id}>
                    {environment.name} ({environment.id}) · r{environment.revision} · {environment.lifecycle} / {environment.adapterId}
                  </SelectItem>
                ))}
                {asRecord(current.environment).id && !environments.some((item) => item.id === String(asRecord(current.environment).id)) ? (
                  <SelectItem value={String(asRecord(current.environment).id)}>{String(asRecord(current.environment).id)}</SelectItem>
                ) : null}
              </SelectContent>
            </Select>
          </div>
          <Label className="field" style={{ minWidth: 150 }}>
            <span>Environment revision</span>
            <Input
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
          </Label>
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
              <div className="field field-grow">
                <Label htmlFor={`plan-builder-profile-${index}`}>Profile {index + 1}</Label>
                <Select
                  value={String(entry.profileId ?? "") || ANY_FILTER}
                  disabled={disabled}
                  onValueChange={(value) =>
                    updateProfileEntry(index, (draft) => { draft.profileId = value === ANY_FILTER ? "" : value; })
                  }
                >
                  <SelectTrigger id={`plan-builder-profile-${index}`} aria-label={`Plan profile ${index + 1}`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ANY_FILTER}>Select profile…</SelectItem>
                    {profiles.map((profile) => (
                      <SelectItem key={profile.id} value={profile.id}>
                        {profile.name} ({profile.id}) · r{profile.currentRevision}
                      </SelectItem>
                    ))}
                    {entry.profileId && !profiles.some((profile) => profile.id === entry.profileId) ? (
                      <SelectItem value={String(entry.profileId)}>{String(entry.profileId)}</SelectItem>
                    ) : null}
                  </SelectContent>
                </Select>
              </div>
              <Label className="field" style={{ minWidth: 150 }}>
                <span>Profile revision</span>
                <Input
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
              </Label>
              <MultiSelectField
                label="Suites"
                ariaLabel={`Plan profile ${index + 1} suites`}
                options={[
                  ...suites.map((suite) => ({ value: suite.id, label: `${suite.name} (${suite.id})` })),
                  ...entrySuites
                    .filter((id) => !suites.some((suite) => suite.id === id))
                    .map((id) => ({ value: id, label: id })),
                ]}
                selected={entrySuites}
                disabled={disabled}
                onChange={(next) =>
                  updateProfileEntry(index, (draft) => {
                    draft.suites = next;
                  })
                }
              />
            </div>
          );
        })
      )}
      <div className="field-row">
        <div className="field field-grow">
          <Label htmlFor="direct-plan-target">Target</Label>
          <Select
            value={String(target.targetId ?? "") || ANY_FILTER}
            disabled={disabled}
            onValueChange={(value) =>
              updateDirect((draft) => {
                draft.target = { ...asRecord(draft.target), targetId: value === ANY_FILTER ? "" : value };
              })
            }
          >
            <SelectTrigger id="direct-plan-target" aria-label="Direct plan target">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ANY_FILTER}>Select target…</SelectItem>
              {targets.map((item) => (
                <SelectItem key={item.id} value={item.id}>
                  {planTargetLabel(item as unknown as Record<string, unknown>)}
                </SelectItem>
              ))}
              {target.targetId && !targets.some((item) => item.id === target.targetId) ? (
                <SelectItem value={String(target.targetId)}>{String(target.targetId)}</SelectItem>
              ) : null}
            </SelectContent>
          </Select>
        </div>
        <div className="field" style={{ minWidth: 200 }}>
          <Label htmlFor="direct-plan-baseline-source">Baseline source</Label>
          <Select
            value={String(baselineSource.mode ?? "approved")}
            disabled={disabled}
            onValueChange={(mode) =>
              updateDirect((draft) => {
                draft.baselineSource = {
                  mode,
                  ...(mode === "known-good-run" ? { knownGoodRunId: asRecord(draft.baselineSource).knownGoodRunId ?? "" } : {}),
                };
                if (mode !== "known-good-run") delete draft.baselineSource.knownGoodRunId;
              })
            }
          >
            <SelectTrigger id="direct-plan-baseline-source" aria-label="Direct plan baseline source">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="approved">Approved baseline</SelectItem>
              <SelectItem value="known-good-run">Known-good job</SelectItem>
              <SelectItem value="none">No baseline</SelectItem>
            </SelectContent>
          </Select>
        </div>
        {baselineSource.mode === "known-good-run" ? (
          <Label className="field field-grow">
            <span>Known-good job ID</span>
            <Input
              value={String(baselineSource.knownGoodRunId ?? "")}
              disabled={disabled}
              onChange={(event) =>
                updateDirect((draft) => {
                  draft.baselineSource = { ...asRecord(draft.baselineSource), knownGoodRunId: event.target.value };
                })
              }
              aria-label="Direct plan known-good job"
            />
          </Label>
        ) : null}
      </div>
      <div className="field-row">
        <Label className="field" style={{ minWidth: 150 }}>
          <span>Max pass-rate drop (pp)</span>
          <Input
            type="number"
            min={0}
            step={0.1}
            value={numberField(gateRules.maxPassRateDropPp ?? 0)}
            disabled={disabled}
            onChange={(event) => updateGate("maxPassRateDropPp", parseOptionalNumber(event.target.value) ?? 0)}
            aria-label="Direct plan max pass-rate drop"
          />
        </Label>
        <Label className="field" style={{ minWidth: 150 }}>
          <span>Max score drop</span>
          <Input
            type="number"
            min={0}
            step={0.01}
            value={numberField(gateRules.maxScoreDrop ?? 0.05)}
            disabled={disabled}
            onChange={(event) => updateGate("maxScoreDrop", parseOptionalNumber(event.target.value) ?? 0)}
            aria-label="Direct plan max score drop"
          />
        </Label>
        <Label className="field" style={{ minWidth: 150 }}>
          <span>Min gradable coverage</span>
          <Input
            type="number"
            min={0}
            max={1}
            step={0.01}
            value={numberField(gateRules.minGradableCoverage ?? 1)}
            disabled={disabled}
            onChange={(event) => updateGate("minGradableCoverage", parseOptionalNumber(event.target.value) ?? 0)}
            aria-label="Direct plan min gradable coverage"
          />
        </Label>
      </div>
      <div className="field-row">
        <Label className="field field-grow">
          <span>Mandatory tags (comma-separated)</span>
          <Input
            value={asStringList(gateRules.mandatoryTags).join(", ")}
            disabled={disabled}
            onChange={(event) => updateGate("mandatoryTags", splitList(event.target.value))}
            aria-label="Direct plan mandatory tags"
          />
        </Label>
        <Label className="field field-grow">
          <span>Mandatory tasks (comma-separated)</span>
          <Input
            value={asStringList(gateRules.mandatoryCases).join(", ")}
            disabled={disabled}
            onChange={(event) => updateGate("mandatoryCases", splitList(event.target.value))}
            aria-label="Direct plan mandatory tasks"
          />
        </Label>
        <div className="field-check">
          <Checkbox
            id="direct-plan-confirm-flaky"
            checked={gateRules.requireConfirmationForFlaky !== false}
            disabled={disabled}
            onCheckedChange={(checked) => updateGate("requireConfirmationForFlaky", checked === true)}
          />
          <Label htmlFor="direct-plan-confirm-flaky">Confirm flaky tasks</Label>
        </div>
      </div>
      <div className="field-row">
        <Label className="field" style={{ minWidth: 150 }}>
          <span>Max cost (USD)</span>
          <Input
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
        </Label>
        <Label className="field" style={{ minWidth: 130 }}>
          <span>Concurrency</span>
          <Input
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
        </Label>
        <Label className="field" style={{ minWidth: 130 }}>
          <span>Repetitions</span>
          <Input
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
        </Label>
      </div>
      <div>
        <Button variant="outline" size="sm"
          type="button"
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
        </Button>
      </div>
    </div>
  );
}
