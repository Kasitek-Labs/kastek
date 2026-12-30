import type {
  JsonObject,
  ProviderCatalogueModel,
  ProviderCatalogueProvider,
  ToolCatalogueEntry,
} from "./types";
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
  /** Legacy configured workspace tool ids, preserved as toolConfigIds. */
  toolIds: string[];
  /** Portable catalogue ids resolved at installation. */
  toolCatalogueIds: string[];
  knowledgeBases: ProfileKnowledgeBaseDraft[];
}

export interface ProfileProviderOption {
  key: string;
  providerId: string;
  profileProvider: string;
  name: string;
  protocol?: string;
  modelsAvailable: boolean;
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
    toolCatalogueIds: [],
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

/** Provider IDs may arrive from older drafts as "preset:<id>" or "connection:<id>" keys. */
export function canonicalProviderId(value: string): string {
  const trimmed = value.trim();
  const parsed = parseProviderChoiceKey(trimmed);
  return parsed.source ? parsed.id : trimmed;
}

export function profileProviderId(state: Pick<ProfileCreateState, "providerPreset">): string {
  return canonicalProviderId(state.providerPreset);
}

export function buildCatalogueProviderOptions(
  mode: WorkflowMode,
  providers: ProviderCatalogueProvider[],
): ProfileProviderOption[] {
  const options: ProfileProviderOption[] = [];
  const seen = new Set<string>();
  for (const provider of providers) {
    const providerId = provider.id.trim();
    if (!providerId) continue;
    const key = mode === "direct" ? providerChoiceKey("connection", providerId) : providerId;
    if (seen.has(key)) continue;
    seen.add(key);
    const profileProvider = provider.profileProvider?.trim() || providerId;
    options.push({
      key,
      providerId,
      profileProvider,
      name: provider.name?.trim() || providerId,
      ...(provider.protocol?.trim() ? { protocol: provider.protocol.trim() } : {}),
      modelsAvailable: provider.modelsAvailable !== false,
    });
  }
  return options;
}

export function resolveProfileProvider(
  state: Pick<ProfileCreateState, "providerKey" | "providerPreset">,
  providers: ProfileProviderOption[],
): ProfileProviderOption | null {
  const key = state.providerKey.trim();
  if (key) {
    const exact = providers.find((provider) => provider.key === key);
    if (exact) return exact;
    const candidate = canonicalProviderId(key);
    const byKey = providers.find(
      (provider) => provider.providerId === candidate || provider.profileProvider === candidate,
    );
    if (byKey) return byKey;
  }
  const preset = canonicalProviderId(state.providerPreset);
  if (preset) {
    return (
      providers.find(
        (provider) => provider.profileProvider === preset || provider.providerId === preset,
      ) ?? null
    );
  }
  return null;
}

export function modelCatalogueHelper(mode: WorkflowMode): string {
  return mode === "direct"
    ? "Live providers configured on this server; destination availability is verified on install."
    : "Advertised in the provider catalogue; destination availability is verified on install.";
}

function searchTerms(query: string): string[] {
  return query.trim().toLowerCase().split(/\s+/).filter(Boolean);
}

export function matchesCatalogueSearch(values: Array<string | undefined>, query: string): boolean {
  const terms = searchTerms(query);
  if (terms.length === 0) return true;
  const haystack = values.filter(Boolean).join(" ").toLowerCase();
  return terms.every((term) => haystack.includes(term));
}

export function filterCatalogueProviders(
  providers: ProfileProviderOption[],
  query: string,
): ProfileProviderOption[] {
  return providers.filter((provider) =>
    matchesCatalogueSearch(
      [provider.name, provider.providerId, provider.profileProvider, provider.protocol, provider.key],
      query,
    ),
  );
}

export function filterCatalogueModels(
  models: ProviderCatalogueModel[],
  query: string,
): ProviderCatalogueModel[] {
  return models.filter((model) =>
    matchesCatalogueSearch([model.id, model.name], query),
  );
}

const SUPPORTED_TOOL_CATALOGUE_MAPPINGS = new Set(["builtinTools", "mcpCatalogueIds"]);

/** Only expose catalogue entries with an installation mapping this console can author. */
export function isSupportedToolCatalogueEntry(entry: ToolCatalogueEntry): boolean {
  return entry.installation.runtime === "agent-server" && SUPPORTED_TOOL_CATALOGUE_MAPPINGS.has(entry.installation.mapping);
}

export function supportedToolCatalogueEntries(entries: readonly ToolCatalogueEntry[]): ToolCatalogueEntry[] {
  const seen = new Set<string>();
  const supported: ToolCatalogueEntry[] = [];
  for (const entry of entries) {
    const id = entry.id.trim();
    if (!id || seen.has(id) || !isSupportedToolCatalogueEntry(entry)) continue;
    seen.add(id);
    supported.push(entry);
  }
  return supported;
}

export function groupToolCatalogueEntries(entries: readonly ToolCatalogueEntry[]): {
  builtins: ToolCatalogueEntry[];
  integrations: ToolCatalogueEntry[];
} {
  return {
    builtins: entries.filter((entry) => entry.kind === "builtin"),
    integrations: entries.filter((entry) => entry.kind === "integration"),
  };
}

export function toolCatalogueRequirementSummary(entry: ToolCatalogueEntry): string {
  const required = [
    ...(entry.configurationFields ?? []).filter((field) => field.required).map((field) => field.label || field.name),
    ...(entry.credentialSlots ?? []).filter((slot) => slot.required).map((slot) => slot.label || slot.name),
  ].filter(Boolean);
  const unique = [...new Set(required)];
  return unique.length > 0 ? `Requires ${unique.join(" · ")}` : "";
}

function compactTokenCount(value: number): string {
  if (value >= 1_000_000) return `${Math.round((value / 1_000_000) * 10) / 10}M`;
  if (value >= 1_000) return `${Math.round(value / 1_000)}K`;
  return String(value);
}

export function formatModelMetadata(model: ProviderCatalogueModel): string {
  const parts: string[] = [];
  if (typeof model.contextLength === "number" && model.contextLength > 0) {
    parts.push(`${compactTokenCount(model.contextLength)} context`);
  }
  if (typeof model.maxOutputTokens === "number" && model.maxOutputTokens > 0) {
    parts.push(`${compactTokenCount(model.maxOutputTokens)} output`);
  }
  if (model.supportsTools === true) parts.push("Tools");
  else if (model.supportsTools === false) parts.push("No tools");
  return parts.join(" · ");
}

export function providerOptionDescription(provider: ProfileProviderOption): string {
  const parts: string[] = [];
  if (provider.protocol) parts.push(provider.protocol);
  if (!provider.modelsAvailable) parts.push("No published models");
  return parts.join(" · ");
}

/** Keep a restored model only when it is present in the fetched published catalogue. */
export function reconcileCatalogueModel(
  currentModel: string,
  models: ProviderCatalogueModel[],
): string {
  const trimmed = currentModel.trim();
  if (!trimmed) return "";
  return models.some((model) => model.id === trimmed) ? trimmed : "";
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
  if (!state.providerKey || !profileProviderId(state)) errors.provider = "Select a provider.";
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
    provider: profileProviderId(state),
    model: state.model.trim(),
  };
  const toolConfigIds = [...new Set(state.toolIds.map((id) => id.trim()).filter(Boolean))];
  const toolCatalogueIds = [...new Set(state.toolCatalogueIds.map((id) => id.trim()).filter(Boolean))];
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
      ...(toolCatalogueIds.length > 0 ? { toolCatalogueIds } : {}),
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
