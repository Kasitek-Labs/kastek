import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Bot,
  Check,
  Clock3,
  Plus,
  Search,
} from "lucide-react";
import { useAgentsUi } from "../context";
import { errorMessage } from "../api";
import type { AgentFixture, AgentStatus } from "../types";
import { Badge, Button, EmptyState, Field, Modal, cx } from "../primitives";
import { ModelBindingPicker } from "./ModelBindingPicker";
import { ToolBindingPicker } from "./ToolBindingPicker";

export function agentStatusMeta(agent: AgentFixture, role: string) {
  switch (agent.status) {
    case "live":
      return {
        badge: <Badge tone="success">Live v{agent.liveVersion}</Badge>,
        label: "Live",
      };
    case "live_with_changes":
      return {
        badge: <Badge tone="info">Live v{agent.liveVersion} · draft changes</Badge>,
        label: "Live with draft changes",
      };
    case "blocked":
      return {
        badge: <Badge tone="danger">Blocked</Badge>,
        label: "Blocked",
      };
    case "paused":
      return {
        badge: <Badge tone="warning">Paused</Badge>,
        label: "Paused",
      };
    default:
      return {
        badge: <Badge tone="warning">{role === "member" ? "Draft" : "Draft only"}</Badge>,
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

export function AgentsDirectory({ autoOpenCreate = false }: { autoOpenCreate?: boolean }) {
  const {
    agents,
    projects,
    navigate,
    role,
    createAgent,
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

  const canCreate = runtimeMode === "fixture" ? role !== "member" : permissions.author;

  const openNewAgent = () => {
    if (!canCreate) {
      pushToast("Builder or owner access is required to create agents.", "info");
      return;
    }
    setName("");
    setProject("");
    setInstructions("");
    setModel(runtimeMode === "fixture" ? "openai/gpt-4.1-mini" : "");
    setConnectionId("");
    setToolIds([]);
    setBuiltinTools([]);
    setFormError("");
    setDialogOpen(true);
  };

  useEffect(() => {
    if (!autoOpenCreate) return;
    setName("");
    setProject("");
    setInstructions("");
    setModel(runtimeMode === "fixture" ? "openai/gpt-4.1-mini" : "");
    setConnectionId("");
    setToolIds([]);
    setBuiltinTools([]);
    setFormError("");
    setDialogOpen(true);
  }, [autoOpenCreate]);

  const closeNewAgent = () => {
    setDialogOpen(false);
    if (autoOpenCreate) navigate("/agents");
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
      setDialogOpen(false);
      pushToast(`${agent.name} created as a draft. Test it before deploying.`);
      navigate(`/agents/${agent.id}/chat`);
    } catch (error) {
      setFormError(errorMessage(error));
    } finally {
      setCreating(false);
    }
  };

  if (dataLoading && runtimeMode === "live" && agents.length === 0) {
    return (
      <div className="empty-state" role="status">
        <h3>Loading agents…</h3>
        <p>Fetching the workspace inventory from the server.</p>
      </div>
    );
  }

  if (agents.length === 0 && (fixtureMode === "empty" || runtimeMode === "live")) {
    return (
      <>
        <div className="agents-empty">
          <div className="empty-icon"><Bot size={22} aria-hidden="true" /></div>
          <h1 className="page-title">{canCreate ? "Create your first agent" : "No agents yet"}</h1>
          {canCreate && (
            <>
              <p>Build, test and deploy an AI agent.</p>
              <Button variant="primary" onClick={openNewAgent}>
                <Plus size={16} /> Create agent
              </Button>
            </>
          )}
        </div>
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
          onNavigate={navigate}
          formError={formError}
          onSubmit={() => void submitNewAgent()}
          submitting={creating}
        />
      </>
    );
  }

  return (
    <>
      <div className="page-head">
        <div className="page-title-block">
          <h1 className="page-title">Agents</h1>
        </div>
        <div className="page-actions">
          <Button
            variant="primary"
            onClick={openNewAgent}
            disabled={!canCreate}
            title={!canCreate ? "Builder access is required to create agents" : undefined}
          >
            <Plus size={15} /> New agent
          </Button>
        </div>
      </div>

      <div className="filters-bar">
        <div className="search-field">
          <Search size={15} />
          <input
            className="search-input"
            placeholder="Search agents, instructions or tools"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            aria-label="Search agents"
          />
        </div>
        <select className="select-input" aria-label="Project" value={projectFilter}
          onChange={(event) => setProjectFilter(event.target.value)}>
          <option value="all">All projects</option>
          {projectNames.map((item) => <option key={item} value={item}>{item}</option>)}
          <option value="ungrouped">Ungrouped</option>
        </select>
        <select className="select-input" aria-label="Status" value={statusFilter}
          onChange={(event) => setStatusFilter(event.target.value)}>
          <option value="all">All statuses</option>
          <option value="draft">Draft</option>
          <option value="live">Live</option>
          <option value="live_with_changes">Live with changes</option>
          <option value="paused">Paused</option>
          <option value="blocked">Blocked</option>
        </select>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={<Search size={20} />}
          title="No agents match this view"
          description="Try another search or clear the filters."
          action={
            <Button
              variant="secondary"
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
          <table>
            <thead>
              <tr>
                <th>Agent</th>
                <th className="hide-mobile">Project</th>
                <th>State</th>
                <th className="hide-mobile">Live version</th>
                <th className="hide-mobile">Updated</th>
                <th className="hide-mobile" aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {filtered.map((agent) => {
                const meta = agentStatusMeta(agent, role);
                const initials = agent.name
                  .split(" ")
                  .map((part) => part[0])
                  .join("")
                  .slice(0, 2);
                return (
                  <tr
                    key={agent.id}
                    className="clickable"
                    onClick={() => navigate(`/agents/${agent.id}/chat`)}
                  >
                    <td>
                      <div className="agent-name-cell">
                        <span className="agent-icon" aria-hidden="true">{initials}</span>
                        <div>
                          <div className="cell-title">{agent.name}</div>
                          <div className="cell-sub">
                            {agent.source === "Growth" ? "Created by Growth" : `Created via ${agent.source}`} · {agent.model}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="hide-mobile">
                      {agent.project ? <Badge tone="neutral">{agent.project}</Badge> : <span className="faint">Ungrouped</span>}
                    </td>
                    <td>
                      <div className="row wrap" style={{ gap: 6 }}>
                        {meta.badge}
                        {agent.status === "live_with_changes" ? (
                          <span className="faint" style={{ fontSize: 11.5 }}>
                            {agent.draftChanges.length} pending changes
                          </span>
                        ) : null}
                        {agent.status === "blocked" ? <AlertTriangle size={14} color="var(--danger)" /> : null}
                      </div>
                    </td>
                    <td className="hide-mobile">
                      {agent.liveVersion ? (
                        <span className="mono">v{agent.liveVersion}</span>
                      ) : (
                        <span className="faint">Not deployed</span>
                      )}
                    </td>
                    <td className="hide-mobile">
                      <span className="row" style={{ gap: 5, color: "var(--muted)", fontSize: 12 }}>
                        <Clock3 size={13} /> {agent.updatedAt}
                      </span>
                    </td>
                    <td className="hide-mobile" style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={(event) => {
                          event.stopPropagation();
                          navigate(`/agents/${agent.id}/chat`);
                        }}
                      >
                        Open Playground
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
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
        onNavigate={navigate}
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
  formError: string;
  onSubmit: () => void;
  submitting?: boolean;
}) {
  const [step, setStep] = useState(0);
  const [maxStep, setMaxStep] = useState(0);
  const [stepError, setStepError] = useState("");

  useEffect(() => {
    if (!open) return;
    setStep(0);
    setMaxStep(0);
    setStepError("");
  }, [open]);

  const goTo = (next: number) => {
    if (submitting) return;
    setStepError("");
    setStep(next);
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
    setMaxStep((current) => Math.max(current, following));
    setStep(following);
  };

  const lastStep = step === NEW_AGENT_STEPS.length - 1;
  const nameError = step === 0 && stepError && !name.trim() ? stepError : undefined;

  return (
    <Modal
      open={open}
      title="New agent"
      onClose={onClose}
      footer={
        <div className="agent-step-foot">
          {step > 0 ? (
            <Button variant="ghost" onClick={() => goTo(step - 1)} disabled={submitting}>
              Back
            </Button>
          ) : null}
          <div className="row" style={{ gap: 8, marginLeft: "auto" }}>
            <Button variant="secondary" onClick={onClose} disabled={submitting}>
              Cancel
            </Button>
            {lastStep ? (
              <Button variant="primary" onClick={onSubmit} disabled={submitting}>
                {submitting ? "Creating…" : "Create draft"}
              </Button>
            ) : (
              <Button variant="primary" onClick={next} disabled={submitting}>
                Next
              </Button>
            )}
          </div>
        </div>
      }
    >
      <ol className="agent-steps" aria-label="Steps">
        {NEW_AGENT_STEPS.map((item, index) => {
          const active = index === step;
          const done = index < step;
          return (
            <li key={item.id}>
              <button
                type="button"
                className={cx("agent-step", active && "is-active", done && "is-done")}
                aria-current={active ? "step" : undefined}
                disabled={index > maxStep || submitting}
                onClick={() => goTo(index)}
              >
                <span className="agent-step-index" aria-hidden="true">
                  {done ? <Check size={11} /> : index + 1}
                </span>
                <span>{item.label}</span>
              </button>
            </li>
          );
        })}
      </ol>
      {step === 0 ? (
        <>
          <Field label="Name" error={nameError}>
            <input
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
          <Field label="Project" optional>
            <select
              className="select-input"
              value={project}
              onChange={(event) => setProject(event.target.value)}
              style={{ width: "100%" }}
            >
              <option value="">No project</option>
              {projectNames.map((item) => (
                <option key={item} value={item}>{item}</option>
              ))}
            </select>
          </Field>
          <Field label="Instructions" optional>
            <textarea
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
          onNavigate={onNavigate}
        />
      ) : null}
      {step === 2 ? (
        <Field label="Tools" optional>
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
        <div className="callout callout-danger" role="alert" style={{ marginTop: 10 }}>
          {stepError}
        </div>
      ) : null}
      {formError ? (
        <div className="callout callout-danger" role="alert" style={{ marginTop: 10 }}>
          {formError}
        </div>
      ) : null}
    </Modal>
  );
}
