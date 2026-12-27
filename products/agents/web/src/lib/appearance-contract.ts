import {
  DEFAULT_SHARED_APPEARANCE,
  SHARED_DESIGN_ACCENTS,
  getSystemPrefersDark,
  getSystemPrefersReducedMotion,
  normalizeSharedAppearance,
  readSharedDesignStorage,
  resolveSharedDesignMotion,
  resolveSharedDesignStoragePrefix,
  resolveSharedTheme,
  sharedDesignStorageKeys,
  type SharedDesignAccent,
  type SharedDesignAppearance,
  type SharedDesignStorageOptions,
  type SharedDesignTheme,
  type SharedResolvedTheme,
} from "@kasitek-labs/ui/design-appearance";

/**
 * Agents appearance bridge over the shared design-system storage helper.
 *
 * The single SharedDesignProvider owns appearance state and persistence under
 * the `agents` namespace (`kasitek-agents-*`). This module supplies Agents
 * defaults, explicit migration from the legacy unprefixed `kasitek-*` keys,
 * synchronous pre-paint document attributes and the document sync helper.
 */

export type ThemeMode = SharedDesignTheme;
export type ResolvedAgentsTheme = SharedResolvedTheme;

export const AGENTS_APPEARANCE_STORAGE_NAMESPACE = "agents";
export const AGENTS_APPEARANCE_STORAGE_PREFIX =
  resolveSharedDesignStoragePrefix({
    storageNamespace: AGENTS_APPEARANCE_STORAGE_NAMESPACE,
  });
export const AGENTS_APPEARANCE_STORAGE_KEYS = sharedDesignStorageKeys(
  AGENTS_APPEARANCE_STORAGE_PREFIX,
);
export const AGENTS_APPEARANCE_STORAGE_OPTIONS: SharedDesignStorageOptions =
  Object.freeze({
    persist: true,
    storageNamespace: AGENTS_APPEARANCE_STORAGE_NAMESPACE,
  });

export const AGENTS_DEFAULT_APPEARANCE: Readonly<SharedDesignAppearance> =
  Object.freeze(
    normalizeSharedAppearance({
      ...DEFAULT_SHARED_APPEARANCE,
      theme: "system",
      accent: "teal",
    }),
  );

/**
 * Legacy Agents keys. These used the unprefixed shared default prefix and must
 * never be read as shared provider state after migration.
 */
export const AGENTS_LEGACY_APPEARANCE_KEYS = Object.freeze({
  theme: "kasitek-theme",
  accent: "kasitek-accent",
  density: "kasitek-density",
  reduceMotion: "kasitek-pref-reduce-motion",
  alternateReduceMotion: "kasitek-reduce-motion",
  /** Non-equivalent preferences intentionally retained in place. */
  liveIndicators: "kasitek-pref-live-indicators",
  weekStartsMonday: "kasitek-pref-week-monday",
});

const LEGACY_ACCENT_MAP: Record<string, SharedDesignAccent> = {
  blue: "teal",
  indigo: "teal",
  cyan: "teal",
  emerald: "vessel",
  violet: "nexus",
  rose: "ripple",
};

function mapLegacyAccent(value: string | null): SharedDesignAccent | undefined {
  if (!value) return undefined;
  if ((SHARED_DESIGN_ACCENTS as readonly string[]).includes(value)) {
    return value as SharedDesignAccent;
  }
  return LEGACY_ACCENT_MAP[value];
}

function mapLegacyMotion(value: string | null): "reduce" | "system" | undefined {
  if (value === "1" || value === "true" || value === "reduce") return "reduce";
  if (value === "0" || value === "false" || value === "system") return "system";
  return undefined;
}

function defaultStorage(): Storage | null {
  try {
    if (typeof window === "undefined") return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

function safeGet(storage: Storage, key: string): string | null {
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

function safeSet(storage: Storage, key: string, value: string): void {
  try {
    storage.setItem(key, value);
  } catch {
    // Storage may be unavailable (private mode/quota); provider state still works.
  }
}

function safeRemove(storage: Storage, key: string): void {
  try {
    storage.removeItem(key);
  } catch {
    // Ignore unavailable storage.
  }
}

/**
 * Moves legacy Agents appearance preferences into the `agents` namespace,
 * mapping old accent ids onto shared accents, then removes the old keys so
 * they cannot collide with the shared default prefix.
 */
export function migrateLegacyAgentsAppearance(
  storage?: Storage | null,
): void {
  const resolved = storage !== undefined ? storage : defaultStorage();
  if (!resolved) return;
  const keys = AGENTS_APPEARANCE_STORAGE_KEYS;
  const legacy = AGENTS_LEGACY_APPEARANCE_KEYS;

  const legacyTheme = safeGet(resolved, legacy.theme);
  if (
    safeGet(resolved, keys.theme) === null &&
    (legacyTheme === "system" ||
      legacyTheme === "light" ||
      legacyTheme === "dark")
  ) {
    safeSet(resolved, keys.theme, legacyTheme);
  }
  if (legacyTheme !== null) safeRemove(resolved, legacy.theme);

  const legacyAccent = safeGet(resolved, legacy.accent);
  const mappedAccent = mapLegacyAccent(legacyAccent);
  if (safeGet(resolved, keys.accent) === null && mappedAccent) {
    safeSet(resolved, keys.accent, mappedAccent);
  }
  if (legacyAccent !== null) safeRemove(resolved, legacy.accent);

  const legacyDensity = safeGet(resolved, legacy.density);
  if (
    safeGet(resolved, keys.density) === null &&
    (legacyDensity === "comfortable" || legacyDensity === "compact")
  ) {
    safeSet(resolved, keys.density, legacyDensity);
  }
  if (legacyDensity !== null) safeRemove(resolved, legacy.density);

  const legacyMotion =
    safeGet(resolved, legacy.reduceMotion) ??
    safeGet(resolved, legacy.alternateReduceMotion);
  const mappedMotion = mapLegacyMotion(legacyMotion);
  if (safeGet(resolved, keys.motion) === null && mappedMotion) {
    safeSet(resolved, keys.motion, mappedMotion);
  }
  if (safeGet(resolved, legacy.reduceMotion) !== null) {
    safeRemove(resolved, legacy.reduceMotion);
  }
  if (safeGet(resolved, legacy.alternateReduceMotion) !== null) {
    safeRemove(resolved, legacy.alternateReduceMotion);
  }

  // liveIndicators and weekStartsMonday have no equivalent in the shared
  // appearance model, so they are left in place rather than silently deleted.
}

export function readAgentsAppearance(
  storage?: Storage | null,
): SharedDesignAppearance {
  const persisted = readSharedDesignStorage({
    ...AGENTS_APPEARANCE_STORAGE_OPTIONS,
    ...(storage !== undefined ? { storage } : {}),
  });
  return normalizeSharedAppearance(
    { ...AGENTS_DEFAULT_APPEARANCE, ...persisted },
    AGENTS_DEFAULT_APPEARANCE,
  );
}

/** Keeps document-level theme/accent/density attributes in sync. */
export function applyAgentsDocumentAppearance(
  appearance: SharedDesignAppearance,
  resolvedTheme: SharedResolvedTheme,
): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.dataset.theme = resolvedTheme;
  root.dataset.themeMode = appearance.theme;
  root.dataset.accent = appearance.accent;
  root.dataset.density = appearance.density;
  root.classList.toggle("dark", resolvedTheme === "dark");
  root.classList.toggle("v-reduce-motion", appearance.motion === "reduce");
  root.style.colorScheme = resolvedTheme;
}

export function bootstrapAgentsAppearance(storage?: Storage | null): {
  preference: ThemeMode;
  theme: ResolvedAgentsTheme;
  appearance: SharedDesignAppearance;
  effectiveAppearance: SharedDesignAppearance;
} {
  const resolvedStorage = storage !== undefined ? storage : defaultStorage();
  migrateLegacyAgentsAppearance(resolvedStorage);
  const appearance = readAgentsAppearance(resolvedStorage);
  const theme: ResolvedAgentsTheme = resolveSharedTheme(
    appearance.theme,
    getSystemPrefersDark(),
  );
  const effectiveAppearance: SharedDesignAppearance = {
    ...appearance,
    motion: resolveSharedDesignMotion(
      appearance.motion,
      getSystemPrefersReducedMotion(),
    ),
  };
  applyAgentsDocumentAppearance(effectiveAppearance, theme);
  return { preference: appearance.theme, theme, appearance, effectiveAppearance };
}
