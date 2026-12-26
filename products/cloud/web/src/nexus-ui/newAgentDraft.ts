export interface NewAgentWizardDraft {
  version: 1;
  name: string;
  project: string;
  instructions: string;
  model: string;
  connectionId: string;
  toolIds: string[];
  builtinTools: string[];
  step: number;
  maxStep: number;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const STORAGE_PREFIX = "nexus:new-agent-draft:v1:";
const MAX_WIZARD_STEP = 2;

function clampStep(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(MAX_WIZARD_STEP, Math.trunc(value)));
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function stringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === "string")
    : [];
}

/** Scope an unsaved new-agent wizard to the current Agent Server workspace path. */
export function newAgentDraftStorageKey(pathname: string): string {
  const clean = (pathname.split(/[?#]/)[0] ?? "").replace(/\/+$/, "");
  const marker = clean.lastIndexOf("/agents");
  const base = marker >= 0 ? clean.slice(0, marker) : "";
  return `${STORAGE_PREFIX}${base || "/"}`;
}

export function hasNewAgentDraftContent(
  draft: Pick<
    NewAgentWizardDraft,
    "name" | "project" | "instructions" | "connectionId" | "toolIds" | "builtinTools" | "step"
  >,
): boolean {
  return Boolean(
    draft.name.trim() ||
      draft.instructions.trim() ||
      draft.project.trim() ||
      draft.connectionId.trim() ||
      draft.toolIds.length > 0 ||
      draft.builtinTools.length > 0 ||
      draft.step > 0,
  );
}

export function normalizeNewAgentDraft(raw: unknown): NewAgentWizardDraft | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  if (record.version !== 1) return null;
  const step = clampStep(record.step);
  const maxStep = Math.max(step, clampStep(record.maxStep));
  return {
    version: 1,
    name: stringValue(record.name),
    project: stringValue(record.project),
    instructions: stringValue(record.instructions),
    model: stringValue(record.model),
    connectionId: stringValue(record.connectionId),
    toolIds: stringList(record.toolIds),
    builtinTools: stringList(record.builtinTools),
    step,
    maxStep,
  };
}

export function loadNewAgentDraft(
  storage: StorageLike | undefined,
  key: string,
): NewAgentWizardDraft | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    return normalizeNewAgentDraft(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function saveNewAgentDraft(
  storage: StorageLike | undefined,
  key: string,
  draft: NewAgentWizardDraft,
): void {
  if (!storage) return;
  try {
    storage.setItem(key, JSON.stringify(draft));
  } catch {
    // Browser storage can be unavailable or full; the in-memory wizard still works.
  }
}

export function clearNewAgentDraft(storage: StorageLike | undefined, key: string): void {
  if (!storage) return;
  try {
    storage.removeItem(key);
  } catch {
    // Ignore unavailable browser storage.
  }
}
