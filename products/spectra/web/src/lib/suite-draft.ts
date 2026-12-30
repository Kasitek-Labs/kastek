import type { JsonObject, WorkflowSuite, WorkflowSuiteCase } from "./types";
import { suiteSlug } from "./workflow";

export interface DraftCase extends WorkflowSuiteCase {
  /** True while the task id still follows the auto-generated value from its title. */
  autoId?: boolean;
}

export interface DraftSuite {
  id: string;
  name: string;
  description: string;
  suiteKind?: string;
  tags: string[];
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
    ...(entry.datasetRef ? { datasetRef: clone(entry.datasetRef) } : {}),
    ...(entry.graderRefs ? { graderRefs: clone(entry.graderRefs) } : {}),
    ...(entry.referenceSolution ? { referenceSolution: clone(entry.referenceSolution) } : {}),
    ...(entry.rawTask ? { rawTask: clone(entry.rawTask) } : {}),
    ...(draft.autoId !== undefined ? { autoId: draft.autoId } : {}),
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
  };
}

export function emptyDraft(): DraftSuite {
  return {
    id: "",
    name: "",
    description: "",
    suiteKind: "capability",
    tags: [],
    cases: [blankCase([], "")],
  };
}

export function draftFromSuite(suite: WorkflowSuite): DraftSuite {
  return {
    id: suite.id,
    name: suite.name,
    description: suite.description,
    suiteKind: suite.suiteKind,
    tags: suite.tags ? [...suite.tags] : [],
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
    ...(draft.raw ? { raw: draft.raw } : {}),
    cases: draft.cases.map((entry, index) => {
      const { autoId: _autoId, ...clean } = cloneCase(entry);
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
  if (draft.cases.length === 0) issues.push({ path: "cases", message: "Add at least one task" });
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
    if (entry.turns.length === 0) issues.push({ path: `${base}.turns`, message: "Add at least one user message" });
    if (!options.canMultiTurn && entry.turns.length > 1) {
      issues.push({
        path: `${base}.turns`,
        message: "Hosted workspaces run single-turn tasks; remove extra turns or use a direct server",
      });
    }
    if (options.canMultiTurn && entry.turns.length > 20) {
      issues.push({ path: `${base}.turns`, message: "Direct suite tasks support up to 20 turns" });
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
