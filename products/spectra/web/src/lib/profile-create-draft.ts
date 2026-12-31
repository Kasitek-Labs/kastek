import { PROFILE_CREATE_STEPS, createProfileCreateState, type ProfileCreateState, type ProfileCreateStep } from "./profile-create";

export interface ProfileBrowserDraft {
  state: ProfileCreateState;
  step: ProfileCreateStep;
}

export function profileDraftKey(accountId: string, sourceKey: string): string {
  return `spectra:profile-create:v1:${JSON.stringify([accountId, sourceKey])}`;
}

export function readProfileDraft(key: string, storage?: Pick<Storage, "getItem">): ProfileBrowserDraft | null {
  try {
    const value = JSON.parse((storage ?? globalThis.localStorage).getItem(key) ?? "null");
    if (!value || value.version !== 1 || !value.state || !PROFILE_CREATE_STEPS.some((item) => item.id === value.step)) return null;
    const state = createProfileCreateState();
    for (const field of ["name", "description", "instructions", "providerKey", "providerPreset", "providerName", "model"] as const) {
      if (typeof value.state[field] !== "string") return null;
      state[field] = value.state[field];
    }
    const readStringArray = (raw: unknown): string[] | null => {
      if (raw === undefined) return [];
      if (!Array.isArray(raw) || !raw.every((entry: unknown) => typeof entry === "string")) return null;
      return raw;
    };
    const toolIds = readStringArray(value.state.toolIds);
    const toolCatalogueIds = readStringArray(value.state.toolCatalogueIds);
    if (!toolIds || !toolCatalogueIds) return null;
    if (!Array.isArray(value.state.knowledgeBases)) return null;
    state.toolIds = toolIds;
    state.toolCatalogueIds = toolCatalogueIds;
    state.knowledgeBases = value.state.knowledgeBases.map((entry: Record<string, unknown>) => {
      if (!entry || typeof entry.id !== "string" || typeof entry.name !== "string" || typeof entry.description !== "string") throw new Error("Invalid knowledge entry");
      const documents = entry.documents === undefined ? [] : entry.documents;
      if (!Array.isArray(documents)) throw new Error("Invalid knowledge documents");
      return {
        id: entry.id,
        name: entry.name,
        description: entry.description,
        documents: documents.map((rawDocument: unknown) => {
          if (!rawDocument || typeof rawDocument !== "object" || Array.isArray(rawDocument)) throw new Error("Invalid knowledge document");
          const document = rawDocument as Record<string, unknown>;
          if (
            typeof document.name !== "string" ||
            typeof document.sha256 !== "string" ||
            typeof document.mimeType !== "string" ||
            typeof document.artifactKey !== "string" ||
            typeof document.sizeBytes !== "number"
          ) {
            throw new Error("Invalid knowledge document");
          }
          return {
            name: document.name,
            sha256: document.sha256,
            sizeBytes: document.sizeBytes,
            mimeType: document.mimeType,
            artifactKey: document.artifactKey,
          };
        }),
      };
    });
    return { state, step: value.step };
  } catch { return null; }
}

export function saveProfileDraft(key: string, draft: ProfileBrowserDraft): boolean {
  try {
    localStorage.setItem(key, JSON.stringify({ version: 1, ...draft }));
    return true;
  } catch { return false; }
}

export function clearProfileDraft(key: string): void {
  try { localStorage.removeItem(key); } catch { /* Storage may be unavailable. */ }
}
