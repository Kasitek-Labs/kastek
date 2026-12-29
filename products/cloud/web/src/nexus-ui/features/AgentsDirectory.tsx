import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Badge } from "@kasitek-labs/ui/badge";
import { Button } from "@kasitek-labs/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@kasitek-labs/ui/dialog";
import { EmptyState, Notice, StatusPill } from "@kasitek-labs/ui/feedback";
import { Field } from "@kasitek-labs/ui/fields";
import { Icon } from "@kasitek-labs/ui/icons";
import { Input } from "@kasitek-labs/ui/input";
import { PageHeader, PageHeaderActions, PageHeaderContent, PageHeaderTitle } from "@kasitek-labs/ui/page-header";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@kasitek-labs/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@kasitek-labs/ui/table";
import { Textarea } from "@kasitek-labs/ui/textarea";
import { cn as cx } from "@kasitek-labs/ui/utils";
import { useAgentsUi } from "../context";
import { errorMessage } from "../api";
import type { AgentFixture, AgentStatus } from "../types";
import { ModelBindingPicker } from "./ModelBindingPicker";
import { ToolBindingPicker } from "./ToolBindingPicker";
import {
  clearNewAgentDraft,
  hasNewAgentDraftContent,
  loadNewAgentDraft,
  newAgentDraftStorageKey,
  saveNewAgentDraft,
  type NewAgentWizardDraft,
  type StorageLike,
} from "../newAgentDraft";

export function agentStatusMeta(agent: AgentFixture, role: string) {
  switch (agent.status) {
    case "live":
      return {
        badge: <StatusPill status="live" tone="success" label={`Live v${agent.liveVersion}`} />,
        label: "Live",
      };
    case "live_with_changes":
      return {
        badge: <StatusPill status="live_with_changes" tone="info" label={`Live v${agent.liveVersion} · draft changes`} />,
        label: "Live with draft changes",
      };
    case "blocked":
      return {
        badge: <StatusPill status="blocked" tone="danger" label="Blocked" />,
        label: "Blocked",
      };
    case "paused":
      return {
        badge: <StatusPill status="paused" tone="warning" label="Paused" />,
        label: "Paused",
      };
    default:
      return {
        badge: <StatusPill status="draft" tone="warning" label={role === "member" ? "Draft" : "Draft only"} />,
        label: "Draft only",
      };
  }
}

export function statusTone(status: AgentStatus) {
  if (status === "live") return "success" as const;
  if (status === "blocked") return "danger" as const;
  if (status === "draft") return "warning" as const;
  return "info" as const;
}

function wizardSessionStorage(): StorageLike | undefined {
  try {
    return typeof window === "undefined" ? undefined : window.sessionStorage;
  } catch {
    return undefined;
  }
}

export function AgentsDirectory({ autoOpenCreate = false }: { autoOpenCreate?: boolean }) {
  const {
    agents,
    projects,
    navigate,
    role,
    createAgent,
    deployAgent,
    pushToast,
    fixtureMode,
    runtimeMode,
    permissions,
    dataLoading,
  } = useAgentsUi();
  const [query, setQuery] = useState("");
  const [projectFilter, setProjectFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [dialogOpen, setDialogOpen] = useState(autoOpenCreate);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [project, setProject] = useState<string>("");
  const [instructions, setInstructions] = useState("");
  const [model, setModel] = useState(runtimeMode === "fixture" ? "openai/gpt-4.1-mini" : "");
  const [connectionId, setConnectionId] = useState("");
  const [toolIds, setToolIds] = useState<string[]>([]);
  const [builtinTools, setBuiltinTools] = useState<string[]>([]);
  const [formError, setFormError] = useState("");
  const [wizardStep, setWizardStep] = useState(0);
  const [wizardMaxStep, setWizardMaxStep] = useState(0);
  const wizardStorageKey = useMemo(
    () => newAgentDraftStorageKey(typeof window === "undefined" ? "" : window.location.pathname),
    [],
  );
  const initializedWizard = useRef(false);
  const previousAutoOpenCreate = useRef(autoOpenCreate);

  const projectNames = useMemo(() => {
    const set = new Set<string>(projects.map((item) => item.name));
    for (const agent of agents) if (agent.project) set.add(agent.project);
    return [...set];
  }, [agents, projects]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return agents.filter((agent) => {
      if (statusFilter !== "all" && agent.status !== statusFilter) return false;
      if (projectFilter === "ungrouped" && agent.project !== null) return false;
      if (projectFilter !== "all" && projectFilter !== "ungrouped" && agent.project !== projectFilter) return false;
      if (!q) return true;
      return (
        agent.name.toLowerCase().includes(q) ||
        agent.instructions.toLowerCase().includes(q) ||
        agent.tools.some((tool) => tool.toLowerCase().includes(q)) ||
        (agent.project ?? "").toLowerCase().includes(q)
      );
    });
  }, [agents, projectFilter, statusFilter, query]);

  const canCreate = runtimeMode === "fixture" ? role !== "member" : permissions.author && permissions.deploy;

  const resetWizard = useCallback(() => {
    setName("");
    setProject("");
    setInstructions("");
    setModel(runtimeMode === "fixture" ? "openai/gpt-4.1-mini" : "");
    setConnectionId("");
    setToolIds([]);
    setBuiltinTools([]);
    setFormError("");
    setWizardStep(0);
    setWizardMaxStep(0);
  }, [runtimeMode]);

  const currentWizardDraft = useCallback(
    (): NewAgentWizardDraft => ({
      version: 1,
      name,
      project,
      instructions,
      model,
      connectionId,
      toolIds,
      builtinTools,
      step: wizardStep,
      maxStep: wizardMaxStep,
    }),
    [name, project, instructions, model, connectionId, toolIds, builtinTools, wizardStep, wizardMaxStep],
  );

  const applyWizardDraft = useCallback((draft: NewAgentWizardDraft) => {
    setName(draft.name);
    setProject(draft.project);
    setInstructions(draft.instructions);
    setModel(draft.model);
    setConnectionId(draft.connectionId);
    setToolIds(draft.toolIds);
    setBuiltinTools(draft.builtinTools);
    setWizardStep(draft.step);
    setWizardMaxStep(draft.maxStep);
    setFormError("");
  }, []);

  const persistWizardDraft = useCallback(() => {
    const draft = currentWizardDraft();
    const storage = wizardSessionStorage();
    if (hasNewAgentDraftContent(draft)) saveNewAgentDraft(storage, wizardStorageKey, draft);
    else clearNewAgentDraft(storage, wizardStorageKey);
  }, [currentWizardDraft, wizardStorageKey]);

  const openNewAgent = () => {
    if (!canCreate) {
      pushToast("Builder or owner access is required to create agents.", "info");
      return;
    }
    const storage = wizardSessionStorage();
    const stored = loadNewAgentDraft(storage, wizardStorageKey);
    if (stored && hasNewAgentDraftContent(stored)) {
      applyWizardDraft(stored);
    } else {
      clearNewAgentDraft(storage, wizardStorageKey);
      resetWizard();
    }
    setDialogOpen(true);
  };

  // Restore an in-progress wizard when returning from provider setup, or open
  // a fresh one for /agents?new=1.
  useEffect(() => {
    if (initializedWizard.current || !canCreate) return;
    initializedWizard.current = true;
    const stored = loadNewAgentDraft(wizardSessionStorage(), wizardStorageKey);
    if (stored && hasNewAgentDraftContent(stored)) {
      applyWizardDraft(stored);
      setDialogOpen(true);
      return;
    }
    if (autoOpenCreate) {
      resetWizard();
      setDialogOpen(true);
    }
  }, [applyWizardDraft, autoOpenCreate, canCreate, resetWizard, wizardStorageKey]);

  useEffect(() => {
    const wasAutoOpen = previousAutoOpenCreate.current;
    previousAutoOpenCreate.current = autoOpenCreate;
    if (wasAutoOpen || !autoOpenCreate || !canCreate) return;
    clearNewAgentDraft(wizardSessionStorage(), wizardStorageKey);
    resetWizard();
    setDialogOpen(true);
  }, [autoOpenCreate, canCreate, resetWizard, wizardStorageKey]);

  // Save the in-progress wizard so provider navigation does not lose it.
  useEffect(() => {
    if (!dialogOpen || creating) return;
    persistWizardDraft();
  }, [creating, dialogOpen, persistWizardDraft, wizardStep, wizardMaxStep, name, project, instructions, model, connectionId, toolIds, builtinTools]);

  const closeNewAgent = () => {
    setDialogOpen(false);
    clearNewAgentDraft(wizardSessionStorage(), wizardStorageKey);
    if (autoOpenCreate) navigate("/agents");
  };

  const navigateFromWizard = (path: string) => {
    if (dialogOpen) persistWizardDraft();
    navigate(path);
  };

  const submitNewAgent = async () => {
    if (creating) return;
    if (!name.trim()) {
      setFormError("Give the agent a name.");
      return;
    }
    if (runtimeMode === "live" && !model.trim()) {
      setFormError("Select a provider and model, or ask an admin to connect a provider first.");
      return;
    }
    setCreating(true);
    try {
      const agent = await createAgent({
        name,
        project: project || null,
        instructions:
          instructions.trim() ||
          "You are a helpful assistant. Ground answers in approved tools and ask before taking external actions.",
        model,
        connectionId: connectionId || null,
        toolIds,
        builtinTools,
      });
      const deployment = await deployAgent(agent.id);
      setDialogOpen(false);
      clearNewAgentDraft(wizardSessionStorage(), wizardStorageKey);
      if (!deployment.ok) {
        pushToast(`Agent saved, but could not go live: ${deployment.message}`, "danger");
        navigate(`/agents/${agent.id}`);
        return;
      }
      pushToast(`${agent.name} is ready.`);
      navigate(`/agents/${agent.id}/chat`);
    } catch (error) {
      setFormError(errorMessage(error));
    } finally {
      setCreating(false);
    }
  };

  if (dataLoading && runtimeMode === "live" && agents.length === 0) {
    return (
      <div role="status">
        <EmptyState title="Loading agents…" description="Fetching the workspace inventory from the server." />
      </div>
    );
  }

  if (agents.length === 0 && (fixtureMode === "empty" || runtimeMode === "live")) {
    return (
      <>
        <EmptyState
          className="agents-empty"
          icon={<Icon name="Bot" size={22} aria-hidden="true" />}
          title={canCreate ? "Create your first agent" : "No agents yet"}
          description={canCreate ? "Build, test and deploy an AI agent." : undefined}
          actions={
            canCreate ? (
              <Button type="button" onClick={openNewAgent}>
                <Icon name="Plus" size={16} /> Create agent
              </Button>
            ) : undefined
          }
        />
        <NewAgentDialog
          open={dialogOpen}
          onClose={closeNewAgent}
          name={name}
          setName={setName}
          project={project}
          setProject={setProject}
          projectNames={projectNames}
          instructions={instructions}
          setInstructions={setInstructions}
          model={model}
          setModel={setModel}
          connectionId={connectionId}
          setConnectionId={setConnectionId}
          toolIds={toolIds}
          setToolIds={setToolIds}
          builtinTools={builtinTools}
          setBuiltinTools={setBuiltinTools}
          runtimeMode={runtimeMode}
          onNavigate={navigateFromWizard}
          step={wizardStep}
          maxStep={wizardMaxStep}
          onStepChange={setWizardStep}
          onMaxStepChange={setWizardMaxStep}
          formError={formError}
          onSubmit={() => void submitNewAgent()}
          submitting={creating}
        />
      </>
    );
  }

  return (
    <>
      <PageHeader>
        <PageHeaderContent>
          <PageHeaderTitle>Agents</PageHeaderTitle>
        </PageHeaderContent>
        <PageHeaderActions>
          <Button
            type="button"
            onClick={openNewAgent}
            disabled={!canCreate}
            title={!canCreate ? "Author and deploy access are required to create agents" : undefined}
          >
            <Icon name="Plus" size={15} /> New agent
          </Button>
        </PageHeaderActions>
      </PageHeader>

      <div className="filters-bar">
        <div className="search-field">
          <Icon name="Search" size={15} />
          <Input
            className="search-input"
            placeholder="Search agents, instructions or tools"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            aria-label="Search agents"
          />
        </div>
        <Select value={projectFilter} onValueChange={setProjectFilter}>
          <SelectTrigger className="select-input" aria-label="Project">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All projects</SelectItem>
            {projectNames.map((item) => <SelectItem key={item} value={item}>{item}</SelectItem>)}
            <SelectItem value="ungrouped">Ungrouped</SelectItem>
          </SelectContent>
        </Select>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="select-input" aria-label="Status">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All statuses</SelectItem>
            <SelectItem value="draft">Draft</SelectItem>
            <SelectItem value="live">Live</SelectItem>
            <SelectItem value="live_with_changes">Live with changes</SelectItem>
            <SelectItem value="paused">Paused</SelectItem>
            <SelectItem value="blocked">Blocked</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={<Icon name="Search" size={20} />}
          title="No agents match this view"
          description="Try another search or clear the filters."
          actions={
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setQuery("");
                setProjectFilter("all");
                setStatusFilter("all");
              }}
            >
              Clear filters
            </Button>
          }
        />
      ) : (
        <div className="table-wrap">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Agent</TableHead>
                <TableHead className="hide-mobile">Project</TableHead>
                <TableHead>State</TableHead>
                <TableHead className="hide-mobile">Live version</TableHead>
                <TableHead className="hide-mobile">Updated</TableHead>
                <TableHead className="hide-mobile" aria-label="Actions" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((agent) => {
                const meta = agentStatusMeta(agent, role);
                const initials = agent.name
                  .split(" ")
                  .map((part) => part[0])
                  .join("")
                  .slice(0, 2);
                return (
                  <TableRow
                    key={agent.id}
                    className="clickable"
                    onClick={() => navigate(`/agents/${agent.id}/chat`)}
                  >
                    <TableCell>
                      <div className="agent-name-cell">
                        <span className="agent-icon" aria-hidden="true">{initials}</span>
                        <div>
                          <div className="cell-title">{agent.name}</div>
                          <div className="cell-sub">
                            {agent.source === "Growth" ? "Created by Growth" : `Created via ${agent.source}`} · {agent.model}
                          </div>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="hide-mobile">
                      {agent.project ? <Badge variant="secondary">{agent.project}</Badge> : <span className="faint">Ungrouped</span>}
                    </TableCell>
                    <TableCell>
                      <div className="row wrap" style={{ gap: 6 }}>
                        {meta.badge}
                        {agent.status === "live_with_changes" ? (
                          <span className="faint" style={{ fontSize: 11.5 }}>
                            {agent.draftChanges.length} pending changes
                          </span>
                        ) : null}
                        {agent.status === "blocked" ? <Icon name="AlertTriangle" size={14} color="var(--kt-red)" /> : null}
                      </div>
                    </TableCell>
                    <TableCell className="hide-mobile">
                      {agent.liveVersion ? (
                        <span className="mono">v{agent.liveVersion}</span>
                      ) : (
                        <span className="faint">Not deployed</span>
                      )}
                    </TableCell>
                    <TableCell className="hide-mobile">
                      <span className="row" style={{ gap: 5, color: "var(--kt-muted)", fontSize: 12 }}>
                        <Icon name="Clock3" size={13} /> {agent.updatedAt}
                      </span>
                    </TableCell>
                    <TableCell className="hide-mobile" style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={(event) => {
                          event.stopPropagation();
                          navigate(`/agents/${agent.id}/chat`);
                        }}
                      >
                        Open Playground
                      </Button>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}

      <NewAgentDialog
        open={dialogOpen}
        onClose={closeNewAgent}
        name={name}
        setName={setName}
        project={project}
        setProject={setProject}
        projectNames={projectNames}
        instructions={instructions}
        setInstructions={setInstructions}
        model={model}
        setModel={setModel}
        connectionId={connectionId}
        setConnectionId={setConnectionId}
        toolIds={toolIds}
        setToolIds={setToolIds}
        builtinTools={builtinTools}
        setBuiltinTools={setBuiltinTools}
        runtimeMode={runtimeMode}
        onNavigate={navigateFromWizard}
        step={wizardStep}
        maxStep={wizardMaxStep}
        onStepChange={setWizardStep}
        onMaxStepChange={setWizardMaxStep}
        formError={formError}
        onSubmit={() => void submitNewAgent()}
        submitting={creating}
      />
    </>
  );
}

const NEW_AGENT_STEPS = [
  { id: "basics", label: "Basics" },
  { id: "model", label: "Model" },
  { id: "tools", label: "Tools" },
] as const;

function NewAgentDialog({
  open,
  onClose,
  name,
  setName,
  project,
  setProject,
  projectNames,
  instructions,
  setInstructions,
  model,
  setModel,
  connectionId,
  setConnectionId,
  toolIds,
  setToolIds,
  builtinTools,
  setBuiltinTools,
  runtimeMode,
  onNavigate,
  step,
  maxStep,
  onStepChange,
  onMaxStepChange,
  formError,
  onSubmit,
  submitting = false,
}: {
  open: boolean;
  onClose: () => void;
  name: string;
  setName: (value: string) => void;
  project: string;
  setProject: (value: string) => void;
  projectNames: string[];
  instructions: string;
  setInstructions: (value: string) => void;
  model: string;
  setModel: (value: string) => void;
  connectionId: string;
  setConnectionId: (value: string) => void;
  toolIds: string[];
  setToolIds: (value: string[]) => void;
  builtinTools: string[];
  setBuiltinTools: (value: string[]) => void;
  runtimeMode: "fixture" | "live";
  onNavigate: (path: string) => void;
  step: number;
  maxStep: number;
  onStepChange: (step: number) => void;
  onMaxStepChange: (step: number) => void;
  formError: string;
  onSubmit: () => void;
  submitting?: boolean;
}) {
  const [stepError, setStepError] = useState("");

  useEffect(() => {
    if (open) setStepError("");
  }, [open]);

  const goTo = (next: number) => {
    if (submitting) return;
    setStepError("");
    onStepChange(next);
  };

  const next = () => {
    if (step === 0 && !name.trim()) {
      setStepError("Name is required.");
      return;
    }
    if (step === 1 && runtimeMode === "live" && !model.trim()) {
      setStepError("Select a model.");
      return;
    }
    setStepError("");
    const following = Math.min(step + 1, NEW_AGENT_STEPS.length - 1);
    onMaxStepChange(Math.max(maxStep, following));
    onStepChange(following);
  };

  const lastStep = step === NEW_AGENT_STEPS.length - 1;
  const nameError = step === 0 && stepError && !name.trim() ? stepError : undefined;

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next && !submitting) onClose(); }}>
      <DialogContent showCloseButton={!submitting}>
        <DialogHeader>
          <DialogTitle>New agent</DialogTitle>
          <DialogDescription>Set up your agent.</DialogDescription>
        </DialogHeader>
        <ol className="agent-steps" aria-label="Steps">
          {NEW_AGENT_STEPS.map((item, index) => {
            const active = index === step;
            const done = index < step;
            return (
              <li key={item.id}>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className={cx("agent-step", active && "is-active", done && "is-done")}
                  aria-current={active ? "step" : undefined}
                  disabled={index > maxStep || submitting}
                  onClick={() => goTo(index)}
                >
                  <span className="agent-step-index" aria-hidden="true">
                    {done ? <Icon name="Check" size={11} /> : index + 1}
                  </span>
                  <span>{item.label}</span>
                </Button>
              </li>
            );
          })}
        </ol>
        {step === 0 ? (
          <>
            <Field label="Name" htmlFor="new-agent-name" error={nameError}>
              <Input
                id="new-agent-name"
                className="text-input"
                value={name}
                onChange={(event) => {
                  setName(event.target.value);
                  if (stepError) setStepError("");
                }}
                placeholder="Agent name"
                autoFocus
              />
            </Field>
            <Field label="Project" htmlFor="new-agent-project" hint="Optional">
              <Select
                value={project || "__none__"}
                onValueChange={(value) => setProject(value === "__none__" ? "" : value)}
              >
                <SelectTrigger id="new-agent-project" className="select-input" style={{ width: "100%" }}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">No project</SelectItem>
                  {projectNames.map((item) => (
                    <SelectItem key={item} value={item}>{item}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Instructions" htmlFor="new-agent-instructions" hint="Optional">
              <Textarea
                id="new-agent-instructions"
                className="textarea-input"
                value={instructions}
                onChange={(event) => setInstructions(event.target.value)}
                placeholder="You are a careful assistant for…"
                rows={4}
              />
            </Field>
          </>
        ) : null}
        {step === 1 ? (
          <ModelBindingPicker
            value={{ connectionId: connectionId || null, model }}
            onChange={(next) => {
              setConnectionId(next.connectionId ?? "");
              setModel(next.model);
              if (stepError) setStepError("");
            }}
            runtimeMode={runtimeMode}
            disabled={submitting}
            allowUnbound={false}
          />
        ) : null}
        {step === 2 ? (
          <Field label="Tools" hint="Optional">
            <ToolBindingPicker
              compact
              toolIds={toolIds}
              builtinTools={builtinTools}
              onChange={(next) => {
                setToolIds(next.toolIds);
                setBuiltinTools(next.builtinTools);
              }}
              runtimeMode={runtimeMode}
              disabled={submitting}
              onNavigate={onNavigate}
            />
          </Field>
        ) : null}
        {stepError && !nameError ? (
          <Notice tone="error" style={{ marginTop: 10 }}>{stepError}</Notice>
        ) : null}
        {formError ? (
          <Notice tone="error" style={{ marginTop: 10 }}>{formError}</Notice>
        ) : null}
        <DialogFooter>
          <div className="agent-step-foot">
            {step > 0 ? (
              <Button type="button" variant="ghost" onClick={() => goTo(step - 1)} disabled={submitting}>
                Back
              </Button>
            ) : null}
            <div className="row" style={{ gap: 8, marginLeft: "auto" }}>
              <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
                Cancel
              </Button>
              {lastStep ? (
                <Button type="button" onClick={onSubmit} disabled={submitting}>
                  {submitting ? "Creating…" : "Create agent"}
                </Button>
              ) : (
                <Button type="button" onClick={next} disabled={submitting}>
                  Next
                </Button>
              )}
            </div>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
