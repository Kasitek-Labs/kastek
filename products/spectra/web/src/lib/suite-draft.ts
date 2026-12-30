import type { JsonObject, SuiteRequirement, WorkflowSuite, WorkflowSuiteCase } from "./types";
import { normalizeSuiteRequirements, suiteSlug } from "./workflow";

export interface DraftCase extends WorkflowSuiteCase {
  /** True while the task id still follows the auto-generated value from its title. */
  autoId?: boolean;
  /** False for a new task until the author deliberately chooses a grading check. */
  gradingChosen?: boolean;
}

export interface DraftSuite {
  id: string;
  name: string;
  description: string;
  suiteKind?: string;
  tags: string[];
  requirements: SuiteRequirement[];
  raw?: JsonObject;
  cases: DraftCase[];
}

export interface LocalIssue {
  path: string;
  message: string;
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function rec(value: unknown): JsonObject {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as JsonObject) : {};
}

function arr(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function str(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : typeof value === "number" || typeof value === "boolean" ? String(value) : fallback;
}

export function cloneCase(entry: WorkflowSuiteCase): DraftCase {
  const draft = entry as DraftCase;
  return {
    ...entry,
    turns: [...entry.turns],
    grader: { ...entry.grader },
    ...(entry.primaryGraderRaw ? { primaryGraderRaw: clone(entry.primaryGraderRaw) } : {}),
    ...(entry.turnMeta
      ? { turnMeta: entry.turnMeta.map((meta) => (meta ? clone(meta) : undefined)) }
      : {}),
    ...(entry.extraGraders ? { extraGraders: entry.extraGraders.map((grader) => clone(grader)) } : {}),
    ...(entry.tags ? { tags: [...entry.tags] } : {}),
    ...(entry.environment ? { environment: clone(entry.environment) } : {}),
    ...(entry.scoring ? { scoring: clone(entry.scoring) } : {}),
    ...(entry.limits ? { limits: clone(entry.limits) } : {}),
    ...(entry.datasetRef ? { datasetRef: clone(entry.datasetRef) } : {}),
    ...(entry.graderRefs ? { graderRefs: clone(entry.graderRefs) } : {}),
    ...(entry.requirementIds ? { requirementIds: [...entry.requirementIds] } : {}),
    ...(entry.referenceSolution ? { referenceSolution: clone(entry.referenceSolution) } : {}),
    ...(entry.rawTask ? { rawTask: clone(entry.rawTask) } : {}),
    ...(draft.autoId !== undefined ? { autoId: draft.autoId } : {}),
    ...(draft.gradingChosen !== undefined ? { gradingChosen: draft.gradingChosen } : {}),
  };
}

export function slugifyTaskId(value: string): string {
  const slug = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^[^a-z0-9]+/, "")
    .replace(/-+$/g, "")
    .slice(0, 64);
  return slug;
}

export function makeAutoId(title: string, existing: string[], fallback: string): string {
  const base = slugifyTaskId(title) || fallback;
  let candidate = base;
  let counter = 2;
  while (existing.includes(candidate)) candidate = `${base}-${counter++}`;
  return candidate;
}

export function blankCase(existing: DraftCase[], title?: string): DraftCase {
  const nextTitle = title ?? "";
  const id = makeAutoId(nextTitle, existing.map((entry) => entry.id), `task-${existing.length + 1}`);
  return {
    id,
    title: nextTitle,
    turns: [""],
    expected: "",
    grader: { type: "equals", ignoreCase: true },
    primaryGraderEditable: true,
    autoId: true,
    gradingChosen: false,
  };
}

export function emptyDraft(): DraftSuite {
  return {
    id: "",
    name: "",
    description: "",
    suiteKind: "capability",
    tags: [],
    requirements: [],
    cases: [],
  };
}

export function draftFromSuite(suite: WorkflowSuite): DraftSuite {
  return {
    id: suite.id,
    name: suite.name,
    description: suite.description,
    suiteKind: suite.suiteKind,
    tags: suite.tags ? [...suite.tags] : [],
    requirements: normalizeSuiteRequirements(suite.requirements ?? []).map((requirement) => ({
      ...requirement,
      criteria: clone(requirement.criteria),
    })),
    ...(suite.raw ? { raw: suite.raw } : {}),
    cases: suite.cases.map((entry) => ({ ...cloneCase(entry), autoId: false })),
  };
}

export function suiteInputFromDraft(draft: DraftSuite, suiteId: string | undefined, mode: "managed" | "direct") {
  const id = suiteId ?? (draft.id.trim() || (mode === "direct" ? suiteSlug(draft.name) : undefined));
  return {
    ...(id ? { id } : {}),
    name: draft.name.trim(),
    description: draft.description.trim(),
    ...(draft.suiteKind ? { suiteKind: draft.suiteKind } : {}),
    ...(draft.tags.length ? { tags: draft.tags } : {}),
    ...(draft.requirements.length || draft.raw?.requirements !== undefined
      ? { requirements: clone(draft.requirements) }
      : {}),
    ...(draft.raw ? { raw: draft.raw } : {}),
    cases: draft.cases.map((entry, index) => {
      const { autoId: _autoId, gradingChosen: _gradingChosen, ...clean } = cloneCase(entry);
      return {
        ...clean,
        id: entry.id.trim() || `case-${index + 1}`,
        title: entry.title.trim() || entry.id.trim() || `case-${index + 1}`,
      };
    }),
  };
}

export function primaryHasListValue(entry: WorkflowSuiteCase): boolean {
  const raw = rec(entry.primaryGraderRaw);
  if (raw.type !== "text" || !["contains", "not_contains"].includes(str(raw.op))) return false;
  return Array.isArray(raw.value) && raw.value.length > 0;
}

export const REQUIREMENT_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{0,119}$/;

export function criterionText(criteria: JsonObject | undefined, keys: string[]): string {
  const source = rec(criteria);
  for (const key of keys) {
    const value = source[key];
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
  }
  return "";
}

export function requirementIdentity(requirement: Pick<SuiteRequirement, "kind" | "criteria">): string {
  const criteria = rec(requirement.criteria);
  if (requirement.kind === "tool") {
    const mcp = rec(criteria.mcp);
    return criterionText(criteria, ["toolId"]) || (str(mcp.toolName) && (str(mcp.connectionId) || str(mcp.serverName)) ? `${str(mcp.connectionId) || str(mcp.serverName)}:${str(mcp.toolName)}` : "");
  }
  if (requirement.kind === "knowledge") return criterionText(criteria, ["knowledgeBaseId"]);
  if (requirement.kind === "approval_policy") return criterionText(criteria, ["toolId", "toolName"]);
  return criterionText(criteria, ["capability"]);
}

export function requirementBehavior(criteria: JsonObject | undefined): string {
  return criterionText(criteria, ["action"]);
}

export function effectiveRegexFlags(entry: WorkflowSuiteCase): string {
  const raw = rec(entry.primaryGraderRaw);
  const initialFlags = raw.type === "text" && raw.op === "regex" && typeof raw.flags === "string" ? raw.flags : "";
  const initialIgnoreCase = raw.type === "text" && raw.op === "regex" ? initialFlags.includes("i") : Boolean(entry.grader.ignoreCase);
  if (entry.grader.ignoreCase === initialIgnoreCase) return initialFlags;
  return `${initialFlags.replace(/i/g, "")}${entry.grader.ignoreCase ? "i" : ""}`;
}

export function localSuiteIssues(
  draft: DraftSuite,
  options: { canMultiTurn: boolean; maxCaseIdLength?: number },
): LocalIssue[] {
  const issues: LocalIssue[] = [];
  const maxId = options.maxCaseIdLength ?? 120;
  if (!draft.name.trim()) issues.push({ path: "name", message: "Suite name is required" });
  const requirementIds = new Set<string>();
  const requirementSignatures = new Map<string, { path: string; value: string; label: string }>();
  (draft.requirements ?? []).forEach((requirement, index) => {
    const base = `requirements[${index}]`;
    const id = requirement.id.trim();
    if (!id) issues.push({ path: `${base}.id`, message: "Requirement id is required" });
    else if (!REQUIREMENT_ID_PATTERN.test(id)) {
      issues.push({ path: `${base}.id`, message: "Use lowercase letters, digits, dots, dashes or underscores (maximum 120 characters)" });
    } else if (requirementIds.has(id)) {
      issues.push({ path: `${base}.id`, message: `Duplicate requirement id: ${id}` });
    } else {
      requirementIds.add(id);
    }
    if (!requirement.label.trim()) issues.push({ path: `${base}.label`, message: "Requirement label is required" });
    const criteria = rec(requirement.criteria);
    const identity = requirementIdentity(requirement);
    if (!identity) {
      const field =
        requirement.kind === "tool"
          ? "Tool identity"
          : requirement.kind === "knowledge"
            ? "Collection binding"
            : requirement.kind === "approval_policy"
              ? "Operation"
              : "Evidence capability";
      issues.push({ path: `${base}.criteria.identity`, message: `${field} is required` });
    }
    if (requirement.kind === "approval_policy" && !requirementBehavior(criteria)) {
      issues.push({ path: `${base}.criteria.behavior`, message: "Required approval behavior is required" });
    }
    if (requirement.kind === "evidence_capability" && !["transcript", "tool_calls", "approval_events", "committed_effects", "cost", "multi_turn", "mcp_endpoint", "outcome_state", "judge"].includes(str(criteria.capability))) {
      issues.push({ path: `${base}.criteria.identity`, message: "Choose a valid evidence capability" });
    }
    if (requirement.kind === "approval_policy" && !["allow", "ask", "deny"].includes(requirementBehavior(criteria))) {
      issues.push({ path: `${base}.criteria.behavior`, message: "Choose allow, ask or deny" });
    }
    for (const key of requirement.kind === "tool" ? ["toolVersion"] : requirement.kind === "knowledge" ? ["requiredIndexVersion"] : []) {
      if (criteria[key] !== undefined && (typeof criteria[key] !== "number" || !Number.isInteger(criteria[key]) || Number(criteria[key]) < 1)) {
        issues.push({ path: `${base}.criteria.${key}`, message: "Version must be a positive integer" });
      }
    }
    if (requirement.kind === "tool" && criteria.requiredPermissions !== undefined) {
      if (!Array.isArray(criteria.requiredPermissions) || criteria.requiredPermissions.some((item) => typeof item !== "string" || !item.trim())) {
        issues.push({ path: `${base}.criteria.requiredPermissions`, message: "Required permissions must be a list of non-empty names" });
      }
    }
    if (requirement.kind === "tool" && criteria.inputSchema !== undefined) {
      if (!criteria.inputSchema || typeof criteria.inputSchema !== "object" || Array.isArray(criteria.inputSchema)) {
        issues.push({ path: `${base}.criteria.inputSchema`, message: "Input schema must be a JSON object" });
      }
    }
    if (identity) {
      let comparison = "";
      if (requirement.kind === "tool") comparison = str(criteria.toolVersion);
      if (requirement.kind === "knowledge") comparison = str(criteria.requiredIndexVersion);
      if (requirement.kind === "approval_policy") comparison = requirementBehavior(criteria);
      if (requirement.kind === "evidence_capability") comparison = str(criteria.capability);
      const key = `${requirement.kind}:${identity}`;
      const previous = requirementSignatures.get(key);
      if (previous && comparison && previous.value && previous.value !== comparison) {
        issues.push({
          path: base,
          message: `Contradictory ${requirement.kind.replaceAll("_", " ")} requirement for ${identity}`,
        });
      } else if (!previous) {
        requirementSignatures.set(key, { path: base, value: comparison, label: requirement.label });
      }
    }
  });
  const seen = new Set<string>();
  draft.cases.forEach((entry, index) => {
    const base = `cases[${index}]`;
    const id = entry.id.trim();
    if (!id) issues.push({ path: `${base}.id`, message: "Task id is required" });
    else if (!/^[a-z0-9][a-z0-9._-]*$/.test(id) || id.length > maxId) {
      issues.push({
        path: `${base}.id`,
        message: `Use lowercase letters, digits, dots, dashes or underscores (maximum ${maxId} characters)`,
      });
    } else if (seen.has(id)) {
      issues.push({ path: `${base}.id`, message: `Duplicate task id: ${id}` });
    } else {
      seen.add(id);
    }
    if (!entry.title.trim()) issues.push({ path: `${base}.title`, message: "Task title is required" });
    if (entry.requirementIds !== undefined) {
      const seenRefs = new Set<string>();
      (entry.requirementIds ?? []).forEach((requirementId) => {
        if (!requirementIds.has(requirementId)) {
          issues.push({ path: `${base}.requirementIds`, message: `Unknown requirement reference: ${requirementId}` });
        } else if (seenRefs.has(requirementId)) {
          issues.push({ path: `${base}.requirementIds`, message: `Duplicate requirement reference: ${requirementId}` });
        }
        seenRefs.add(requirementId);
      });
    }
    if (entry.turns.length === 0) issues.push({ path: `${base}.turns`, message: "Add at least one user message" });
    if (!options.canMultiTurn && entry.turns.length > 1) {
      issues.push({
        path: `${base}.turns`,
        message: "This workspace supports single-turn tasks; remove extra turns",
      });
    }
    if (options.canMultiTurn && entry.turns.length > 20) {
      issues.push({ path: `${base}.turns`, message: "Tasks support up to 20 turns" });
    }
    entry.turns.forEach((turn, turnIndex) => {
      if (!turn.trim()) issues.push({ path: `${base}.turns[${turnIndex}]`, message: `Turn ${turnIndex + 1} is empty` });
    });

    const editable = entry.primaryGraderEditable !== false;
    const primary = entry.grader ?? { type: "equals", ignoreCase: true };
    if (!editable) {
      if (!entry.extraGraders || entry.extraGraders.length === 0) {
        issues.push({ path: `${base}.graders`, message: "Add at least one grader" });
      }
    } else if (entry.gradingChosen === false) {
      issues.push({ path: `${base}.graders`, message: "Choose a grader" });
    } else if (primary.type === "equals") {
      if (!entry.expected.trim()) {
        issues.push({ path: `${base}.expected`, message: "Expected reply is required for an exact-match grader" });
      }
    } else if (primary.type === "contains") {
      const raw = rec(entry.primaryGraderRaw);
      const initial = typeof raw.value === "string" ? raw.value : "";
      const unchangedList = (primary.value ?? "") === initial && primaryHasListValue(entry);
      if (!unchangedList && !(primary.value ?? "").trim()) {
        issues.push({ path: `${base}.grader.value`, message: "Contains grader requires a substring" });
      }
    } else {
      const pattern = primary.value ?? "";
      if (!pattern.trim()) {
        issues.push({ path: `${base}.grader.value`, message: "Regex grader requires a pattern" });
      } else {
        try {
          new RegExp(pattern, effectiveRegexFlags(entry));
        } catch (error) {
          issues.push({
            path: `${base}.grader.value`,
            message: `Invalid regular expression: ${error instanceof Error ? error.message : String(error)}`,
          });
        }
      }
    }

    (entry.extraGraders ?? []).forEach((grader, graderIndex) => {
      const graderPath = `${base}.extraGraders[${graderIndex}]`;
      const type = str(grader.type);
      if (!type) {
        issues.push({ path: graderPath, message: "Grader type is required" });
        return;
      }
      if (type === "text") {
        const op = str(grader.op);
        if (op === "regex") {
          const pattern = str(grader.value);
          if (!pattern) issues.push({ path: graderPath, message: "Regex grader requires a pattern" });
          else {
            try {
              new RegExp(pattern, str(grader.flags));
            } catch (error) {
              issues.push({
                path: graderPath,
                message: `Invalid regular expression: ${error instanceof Error ? error.message : String(error)}`,
              });
            }
          }
        } else if (op === "json_schema") {
          if (!grader.value || typeof grader.value !== "object" || Array.isArray(grader.value)) {
            issues.push({ path: graderPath, message: "JSON schema grader requires an object schema" });
          }
        } else if (op === "contains" || op === "not_contains" || op === "exact") {
          const value = grader.value;
          const validString = typeof value === "string" && value.length > 0;
          const validArray =
            Array.isArray(value) &&
            value.length > 0 &&
            value.every((item) => typeof item === "string" && item.length > 0);
          if (!validString && !validArray) {
            issues.push({ path: graderPath, message: "Text grader requires a non-empty string or string list" });
          }
        } else {
          issues.push({ path: graderPath, message: "Choose a supported text grader operation" });
        }
      } else if (type === "tool_calls") {
        const op = str(grader.op);
        if (["must_call", "must_not_call", "arg_match"].includes(op) && !str(grader.name).trim()) {
          issues.push({ path: graderPath, message: "Tool grader requires a tool name" });
        }
        if (op === "arg_match" && (!grader.args || typeof grader.args !== "object" || Array.isArray(grader.args))) {
          issues.push({ path: graderPath, message: "Argument matching requires an arguments object" });
        }
        if (op === "count_bounds" && grader.min === undefined && grader.max === undefined) {
          issues.push({ path: graderPath, message: "Count bounds require a minimum or maximum" });
        }
      } else if (type === "outcome_state") {
        if (!str(grader.path).trim()) issues.push({ path: graderPath, message: "Outcome grader requires a state path" });
      } else if (type === "approval_behavior") {
        if (!["waited", "not_waited", "denied", "blocked"].includes(str(grader.expected))) {
          issues.push({ path: graderPath, message: "Choose an approval behavior outcome" });
        }
      } else if (type === "llm_rubric") {
        if (!str(grader.rubric).trim()) issues.push({ path: graderPath, message: "Rubric grader requires rubric text" });
      } else if (type === "effect_receipts") {
        if (!str(grader.op).trim()) issues.push({ path: graderPath, message: "Effect grader requires an operation" });
      }
    });

    if (options.canMultiTurn) {
      const environment = entry.environment;
      if (environment) {
        const kind = str(environment.kind);
        if (!["none", "temp-dir", "mock-http", "mock-mcp"].includes(kind)) {
          issues.push({ path: `${base}.environment.kind`, message: "Choose a supported environment kind" });
        }
        if (environment.timeoutMs !== undefined) {
          const timeout = Number(environment.timeoutMs);
          if (!Number.isFinite(timeout) || timeout < 1) {
            issues.push({ path: `${base}.environment.timeoutMs`, message: "Timeout must be at least 1 ms" });
          }
        }
        if (environment.seed !== undefined && (typeof environment.seed !== "object" || Array.isArray(environment.seed))) {
          issues.push({ path: `${base}.environment.seed`, message: "Seed must be a JSON object" });
        }
      }
      if (entry.scoring?.passThreshold !== undefined) {
        const threshold = Number(entry.scoring.passThreshold);
        if (!Number.isFinite(threshold) || threshold < 0 || threshold > 1) {
          issues.push({ path: `${base}.scoring.passThreshold`, message: "Pass threshold must be between 0 and 1" });
        }
      }
      if (entry.datasetRef) {
        if (!str(entry.datasetRef.name).trim()) {
          issues.push({ path: `${base}.datasetRef`, message: "Dataset reference requires a name" });
        }
      }
      if (entry.graderRefs) {
        const invalid = entry.graderRefs.some((ref) => !str(rec(ref).id).trim());
        if (invalid) issues.push({ path: `${base}.graderRefs`, message: "Each grader reference requires an id" });
      }
    }
  });
  return issues;
}

export function formatGraderSummary(grader: JsonObject): string {
  const type = str(grader.type, "grader");
  const op = str(grader.op);
  const name = str(grader.name);
  const expected = str(grader.expected);
  const detail = op || expected || name;
  return detail ? `${type} · ${detail}` : type;
}
