import type { JsonObject, ProviderConnectionRecord } from "./types";
import type { WorkflowMode } from "./workflow";

export type ProfileCreateStep = "basics" | "model" | "tools" | "review";

export const PROFILE_CREATE_STEPS: Array<{ id: ProfileCreateStep; label: string }> = [
  { id: "basics", label: "Basics" },
  { id: "model", label: "Model" },
  { id: "tools", label: "Tools" },
  { id: "review", label: "Review" },
];

export interface ProfileKnowledgeBaseDraft {
  id: string;
  name: string;
  description: string;
}

export interface ProfileCreateState {
  name: string;
  description: string;
  instructions: string;
  providerKey: string;
  providerPreset: string;
  providerName: string;
  model: string;
  toolIds: string[];
  knowledgeBases: ProfileKnowledgeBaseDraft[];
}

export interface ProfileProviderChoice {
  key: string;
  source: "connection" | "preset";
  id: string;
  name: string;
  preset: string;
  defaultModel: string;
  configuredModel: string;
  hasApiKey?: boolean;
}

export type ProfileFieldErrors = Record<string, string>;

export function createProfileCreateState(): ProfileCreateState {
  return {
    name: "",
    description: "",
    instructions: "",
    providerKey: "",
    providerPreset: "",
    providerName: "",
    model: "",
    toolIds: [],
    knowledgeBases: [],
  };
}

export function createKnowledgeBaseDraft(id: string): ProfileKnowledgeBaseDraft {
  return { id, name: "", description: "" };
}

export function slugifyProfileId(value: string): string {
  const slug = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^[^a-z0-9]+/, "")
    .replace(/[-._]+$/g, "")
    .slice(0, 120);
  return slug || "agent-profile";
}

export function providerChoiceKey(source: "connection" | "preset", id: string): string {
  return `${source}:${id}`;
}

export function parseProviderChoiceKey(value: string): { source: "connection" | "preset" | ""; id: string } {
  const separator = value.indexOf(":");
  if (separator < 0) return { source: "", id: "" };
  const source = value.slice(0, separator);
  const id = value.slice(separator + 1);
  if ((source !== "connection" && source !== "preset") || !id) return { source: "", id: "" };
  return { source, id };
}

function textValue(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export function buildProviderChoices(
  mode: WorkflowMode,
  providers: ProviderConnectionRecord[],
  presets: Array<Record<string, unknown>>,
): { configured: ProfileProviderChoice[]; presets: ProfileProviderChoice[] } {
  const configured = providers.map((provider) => ({
    key: providerChoiceKey("connection", provider.id),
    source: "connection" as const,
    id: provider.id,
    name: provider.name || provider.id,
    preset: provider.preset,
    defaultModel: provider.model ?? "",
    configuredModel: provider.model ?? "",
    ...(provider.hasApiKey !== undefined ? { hasApiKey: provider.hasApiKey } : {}),
  }));
  if (mode !== "managed") return { configured, presets: [] };
  const representedPresets = new Set(configured.map((choice) => choice.preset));
  const presetChoices: ProfileProviderChoice[] = [];
  for (const raw of presets) {
    const id = textValue(raw.id);
    if (!id || representedPresets.has(id)) continue;
    const defaultModel = textValue(raw.defaultModel);
    if (!defaultModel) continue;
    presetChoices.push({
      key: providerChoiceKey("preset", id),
      source: "preset",
      id,
      name: textValue(raw.name) || id,
      preset: id,
      defaultModel,
      configuredModel: "",
    });
  }
  return { configured, presets: presetChoices };
}

export function validateProfileBasics(state: ProfileCreateState): ProfileFieldErrors {
  const errors: ProfileFieldErrors = {};
  const name = state.name.trim();
  if (!name) errors.name = "Name is required.";
  else if (name.length > 160) errors.name = "Name must be 160 characters or fewer.";
  if (!state.instructions.trim()) errors.instructions = "Instructions are required.";
  return errors;
}

export function validateProfileModel(state: ProfileCreateState): ProfileFieldErrors {
  const errors: ProfileFieldErrors = {};
  if (!state.providerKey || !state.providerPreset.trim()) errors.provider = "Select a provider.";
  if (!state.model.trim()) errors.model = "Select a model.";
  return errors;
}

export function validateProfileToolsKnowledge(state: ProfileCreateState): ProfileFieldErrors {
  const errors: ProfileFieldErrors = {};
  const seen = new Map<string, string>();
  for (const entry of state.knowledgeBases) {
    const name = entry.name.trim();
    const description = entry.description.trim();
    if (!name) {
      if (description) errors[`knowledge.${entry.id}.name`] = "Name is required.";
      continue;
    }
    const normalized = name.toLowerCase();
    const existing = seen.get(normalized);
    if (existing) errors[`knowledge.${entry.id}.name`] = "Name is already used.";
    else seen.set(normalized, entry.id);
  }
  return errors;
}

export function validateProfileStep(step: ProfileCreateStep, state: ProfileCreateState): ProfileFieldErrors {
  if (step === "basics") return validateProfileBasics(state);
  if (step === "model") return validateProfileModel(state);
  if (step === "tools") return validateProfileToolsKnowledge(state);
  return {};
}

export function firstInvalidProfileStep(
  state: ProfileCreateState,
): { step: ProfileCreateStep; errors: ProfileFieldErrors } | null {
  for (const step of PROFILE_CREATE_STEPS) {
    const errors = validateProfileStep(step.id, state);
    if (Object.keys(errors).length > 0) return { step: step.id, errors };
  }
  return null;
}

export function buildProfileDraft(mode: WorkflowMode, state: ProfileCreateState): JsonObject {
  const name = state.name.trim();
  const description = state.description.trim();
  const instructions = state.instructions.trim();
  const model: JsonObject = {
    provider: state.providerPreset.trim(),
    model: state.model.trim(),
  };
  const toolConfigIds = [...new Set(state.toolIds.map((id) => id.trim()).filter(Boolean))];
  const knowledgeBases = state.knowledgeBases
    .map((entry) => {
      const kbName = entry.name.trim();
      const kbDescription = entry.description.trim();
      return {
        ...(kbName ? { name: kbName } : {}),
        ...(kbDescription ? { description: kbDescription } : {}),
      };
    })
    .filter((entry) => Boolean(entry.name));

  if (mode === "managed") {
    return {
      name,
      ...(description ? { description } : {}),
      runtimeKind: "nexus",
      instructions,
      model,
      ...(toolConfigIds.length > 0 ? { toolConfigIds } : {}),
      ...(knowledgeBases.length > 0
        ? { knowledgeBases: knowledgeBases.map((entry) => ({ ...entry, documents: [] })) }
        : {}),
    };
  }

  return {
    id: slugifyProfileId(name),
    title: name,
    ...(description ? { description } : {}),
    version: "1.0.0",
    source: "local",
    agent: {
      name,
      instructions,
      model,
      ...(toolConfigIds.length > 0 ? { toolConfigIds } : {}),
      ...(knowledgeBases.length > 0
        ? { knowledgeBases: knowledgeBases.map((entry) => ({ ...entry, documents: [] })) }
        : {}),
    },
  };
}
