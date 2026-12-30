import {
  canonicalizeSuiteSpec as sharedCanonicalizeSuiteSpec,
  taskRequirementRefs as sharedTaskRequirementRefs,
  validateRequirementCriteria as sharedValidateRequirementCriteria,
  validateSuiteRequirements as sharedValidateSuiteRequirements,
} from "@kasitek/evals-contracts";
import type { SuiteSpec } from "@kasitek/evals-contracts";
import { SuiteValidationError, validateSuite } from "@kasitek/evals-core";
import type { CanonicalTask, Grader, SuiteCase, SuiteRequirement, SuiteRequirementKind } from "../types.js";

export interface SuiteValidationIssue {
  path: string;
  message: string;
}

export interface CanonicalEvalsTask {
  id: string;
  title: string;
  description?: string;
  tags?: string[];
  turns: CanonicalTask["turns"];
  graders: Array<Record<string, unknown>>;
  environment?: Record<string, unknown>;
  scoring?: Record<string, unknown>;
  requirementRefs?: string[];
  referenceSolution?: Record<string, unknown>;
  datasetRef?: Record<string, unknown>;
  graderRefs?: Array<Record<string, unknown>>;
  [key: string]: unknown;
}

export interface CanonicalEvalsSuite {
  schemaVersion: "1.0";
  id: string;
  title: string;
  description?: string;
  suiteKind: "regression";
  requirements: SuiteRequirement[];
  tasks: CanonicalEvalsTask[];
}

const REQUIREMENT_ID = /^[a-z0-9][a-z0-9._-]{0,119}$/;
const TASK_ID = /^[a-z0-9][a-z0-9._-]{0,119}$/;

function isObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

/** Read requirement references from a task, accepting API `requirementIds` or canonical `requirementRefs`. */
export function taskRequirementRefs(task: CanonicalTask | CanonicalEvalsTask): string[] {
  return sharedTaskRequirementRefs(task as never);
}

export function validateRequirementCriteria(requirement: SuiteRequirement, path: string): SuiteValidationIssue[] {
  return sharedValidateRequirementCriteria(requirement as never, path);
}

/** Validate suite requirement definitions and task references through the shared evals validator. */
export function validateSuiteRequirements(input: {
  requirements?: unknown;
  tasks?: unknown;
}): SuiteValidationIssue[] {
  const requirements = Array.isArray(input.requirements) ? input.requirements : [];
  const tasks = Array.isArray(input.tasks) ? input.tasks : [];
  const issues: SuiteValidationIssue[] = [];
  const suite = {
    schemaVersion: "1.0",
    id: "suite",
    title: "Suite",
    suiteKind: "regression",
    requirements,
    tasks,
  } as unknown as SuiteSpec;
  issues.push(...(sharedValidateSuiteRequirements(suite) as SuiteValidationIssue[]));
  // Schema-level identifier constraints are checked here too because the semantic
  // validator runs independently of JSON schema validation.
  requirements.forEach((raw, index) => {
    if (!isObject(raw)) return;
    if (isNonEmptyString(raw.id) && !REQUIREMENT_ID.test(raw.id)) {
      issues.push({ path: `/requirements/${index}/id`, message: "must match ^[a-z0-9][a-z0-9._-]{0,119}$" });
    }
  });
  return issues;
}

function legacyGraderToCanonical(grader: Grader | undefined, expected: string, caseId: string): Record<string, unknown> {
  const type = grader?.type ?? "equals";
  const ignoreCase = grader?.ignoreCase ?? true;
  const value = grader?.value ?? expected;
  const label = `${caseId}:${type}`;
  if (type === "equals") {
    return { label, type: "text", op: "exact", value, caseSensitive: !ignoreCase };
  }
  if (type === "contains") {
    return { label, type: "text", op: "contains", value, caseSensitive: !ignoreCase };
  }
  return {
    label,
    type: "text",
    op: "regex",
    value,
    ...(ignoreCase ? { flags: "i" } : {}),
  };
}

export function casesToCanonicalTasks(cases: SuiteCase[]): CanonicalTask[] {
  return cases.map((item) => ({
    id: item.id,
    title: item.title,
    turns: [{ content: item.input }],
    graders: [legacyGraderToCanonical(item.grader, item.expected, item.id)],
    requirementIds: [],
  }));
}

export function canonicalGraderToLegacy(grader: Record<string, unknown> | undefined): { grader?: Grader; expected: string } {
  if (!grader || grader.type !== "text") return { expected: "" };
  const op = grader.op;
  const rawValue = Array.isArray(grader.value) ? String(grader.value[0] ?? "") : String(grader.value ?? "");
  if (op === "exact") {
    const caseSensitive = grader.caseSensitive === true;
    return {
      expected: rawValue,
      grader: { type: "equals", ignoreCase: !caseSensitive },
    };
  }
  if (op === "contains" || op === "not_contains") {
    const caseSensitive = grader.caseSensitive === true;
    return {
      expected: rawValue,
      grader: { type: "contains", value: rawValue, ignoreCase: !caseSensitive },
    };
  }
  if (op === "regex") {
    const flags = typeof grader.flags === "string" ? grader.flags : "";
    return {
      expected: rawValue,
      grader: { type: "regex", value: rawValue, ignoreCase: flags.includes("i") },
    };
  }
  return { expected: rawValue };
}

export interface TrialTaskFields {
  caseId: string;
  title: string;
  input: string;
  expected: string;
  grader: Grader;
}

export function canonicalTaskTrialFields(task: CanonicalTask): TrialTaskFields {
  const first = task.graders?.[0];
  const legacy = canonicalGraderToLegacy(first);
  return {
    caseId: task.id,
    title: task.title || task.id,
    input: task.turns?.[0]?.content ?? "",
    expected: legacy.expected,
    grader: legacy.grader ?? { type: "equals", ignoreCase: true },
  };
}

export function canonicalTasksToCases(tasks: CanonicalTask[]): SuiteCase[] {
  return tasks.map((task) => {
    const first = task.graders?.[0];
    const legacy = canonicalGraderToLegacy(first);
    return {
      id: task.id,
      title: task.title || task.id,
      input: task.turns?.[0]?.content ?? "",
      expected: legacy.expected,
      ...(legacy.grader ? { grader: legacy.grader } : {}),
    };
  });
}

/** Convert an API suite (legacy or canonical) into the evals canonical SuiteSpec shape. */
export function canonicalSuiteSpec(input: {
  id: string;
  name: string;
  description?: string;
  requirements?: SuiteRequirement[];
  tasks?: CanonicalTask[];
  cases?: SuiteCase[];
}): CanonicalEvalsSuite {
  const tasks = input.tasks && input.tasks.length > 0
    ? input.tasks
    : casesToCanonicalTasks(input.cases ?? []);
  const raw = {
    schemaVersion: "1.0",
    id: input.id,
    title: input.name || "Suite",
    ...(input.description ? { description: input.description } : {}),
    suiteKind: "regression",
    requirements: Array.isArray(input.requirements) ? input.requirements : [],
    tasks,
  };
  return sharedCanonicalizeSuiteSpec(raw as unknown as SuiteSpec) as unknown as CanonicalEvalsSuite;
}

/** Validate canonical suite requirements and tasks, returning structured issues. */
export function validateCanonicalSuite(input: {
  id: string;
  name: string;
  description?: string;
  requirements?: SuiteRequirement[];
  tasks?: CanonicalTask[];
  cases?: SuiteCase[];
}): SuiteValidationIssue[] {
  const suite = canonicalSuiteSpec(input);
  const issues: SuiteValidationIssue[] = [];
  if (suite.tasks.length > 500) {
    issues.push({ path: "/tasks", message: "Suite cannot exceed 500 tasks" });
  }
  // Validate task/grader schema through the installed evals validator after
  // stripping Spectra-only extension fields it does not know.
  const schemaSuite = {
    ...suite,
    tasks: suite.tasks.map((task) => {
      const { limits: _limits, ...schemaTask } = task as CanonicalEvalsTask & { limits?: unknown };
      return schemaTask;
    }),
  };
  try {
    validateSuite(schemaSuite as never);
  } catch (error) {
    if (error instanceof SuiteValidationError) {
      for (const issue of error.issues) {
        issues.push({ path: issue.path, message: issue.message });
      }
    } else {
      issues.push({ path: "/suite", message: error instanceof Error ? error.message : String(error) });
    }
  }
  // Duplicate task ids and invalid task ids (schema validation also checks these).
  const seenTaskIds = new Set<string>();
  suite.tasks.forEach((task, index) => {
    if (!isNonEmptyString(task.id)) {
      issues.push({ path: `/tasks/${index}/id`, message: "must be a non-empty string" });
    } else if (!TASK_ID.test(task.id)) {
      issues.push({ path: `/tasks/${index}/id`, message: "must match ^[a-z0-9][a-z0-9._-]{0,119}$" });
    } else if (seenTaskIds.has(task.id)) {
      if (!issues.some((issue) => issue.path === `/tasks/${index}/id` && issue.message.includes("duplicate"))) {
        issues.push({ path: `/tasks/${index}/id`, message: `duplicate task id "${task.id}"` });
      }
    }
    seenTaskIds.add(String(task.id));
  });
  return issues;
}

export function assertValidCanonicalSuite(input: {
  id: string;
  name: string;
  description?: string;
  requirements?: SuiteRequirement[];
  tasks?: CanonicalTask[];
  cases?: SuiteCase[];
}): void {
  const issues = validateCanonicalSuite(input);
  if (issues.length > 0) {
    throw Object.assign(new Error(issues[0]!.message), { statusCode: 400, issues });
  }
}

export function isRequirementKind(value: unknown): value is SuiteRequirementKind {
  return value === "tool" || value === "knowledge" || value === "approval_policy" || value === "evidence_capability";
}
