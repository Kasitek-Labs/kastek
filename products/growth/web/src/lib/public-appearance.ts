import {
  DEFAULT_SHARED_APPEARANCE,
  normalizeSharedAppearance,
  resolveSharedDesignStoragePrefix,
  sharedDesignStorageKeys,
  type SharedDesignAppearance,
  type SharedResolvedTheme,
} from "@kasitek-labs/ui/design-appearance";

/**
 * Growth host public routes share the dashboard appearance namespace so the
 * host boundary and the dashboard host read one set of preferences.
 */
export const PUBLIC_APPEARANCE_STORAGE_NAMESPACE = "dashboard";
export const PUBLIC_APPEARANCE_STORAGE_PREFIX =
  resolveSharedDesignStoragePrefix({
    storageNamespace: PUBLIC_APPEARANCE_STORAGE_NAMESPACE,
  });
export const PUBLIC_APPEARANCE_STORAGE_KEYS = sharedDesignStorageKeys(
  PUBLIC_APPEARANCE_STORAGE_PREFIX,
);

export const PUBLIC_DEFAULT_APPEARANCE: SharedDesignAppearance =
  normalizeSharedAppearance({
    ...DEFAULT_SHARED_APPEARANCE,
    theme: "light",
    accent: "ripple",
    motion: "system",
  });

const LEGACY_THEME_STORAGE_KEY = "kasitek-lab-theme";
const LEGACY_MOTION_STORAGE_KEY = "kasitek-lab-reduce-motion";
const RETIRED_APPEARANCE_STORAGE_KEYS = [
  "kasitek-lab-accent",
  "kasitek-lab-glass",
  "kasitek-lab-page-transparency",
  "kasitek-lab-gap",
  "kasitek-lab-radius",
] as const;
const RETIRED_INLINE_CSS_VARS = [
  "--lab-accent-override",
  "--lab-accent-soft-override",
  "--lab-glass-strength",
  "--lab-page-transparency",
  "--lab-section-gap",
  "--lab-section-radius",
] as const;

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
 * Moves the legacy dashboard theme and reduced-motion keys into the shared
 * `dashboard` namespace, then removes the old keys. Growth public routes
 * cannot import the private dashboard theme module, so the migration mirrors
 * the same mapping with shared appearance helpers.
 */
export function migrateLegacyPublicAppearance(
  storage?: Storage | null,
  root?: HTMLElement | null,
): void {
  const resolved = storage !== undefined ? storage : defaultStorage();
  if (resolved) {
    const keys = PUBLIC_APPEARANCE_STORAGE_KEYS;

    const legacyTheme = safeGet(resolved, LEGACY_THEME_STORAGE_KEY);
    if (
      safeGet(resolved, keys.theme) === null &&
      (legacyTheme === "system" || legacyTheme === "light" || legacyTheme === "dark")
    ) {
      safeSet(resolved, keys.theme, legacyTheme);
    }
    if (legacyTheme !== null) safeRemove(resolved, LEGACY_THEME_STORAGE_KEY);

    const legacyMotion = safeGet(resolved, LEGACY_MOTION_STORAGE_KEY);
    const mappedMotion =
      legacyMotion === "1" || legacyMotion === "true" || legacyMotion === "reduce"
        ? "reduce"
        : legacyMotion === "0" || legacyMotion === "false" || legacyMotion === "system"
          ? "system"
          : undefined;
    if (safeGet(resolved, keys.motion) === null && mappedMotion) {
      safeSet(resolved, keys.motion, mappedMotion);
    }
    if (legacyMotion !== null) safeRemove(resolved, LEGACY_MOTION_STORAGE_KEY);

    for (const key of RETIRED_APPEARANCE_STORAGE_KEYS) {
      safeRemove(resolved, key);
    }
  }

  const targetRoot =
    root !== undefined
      ? root
      : typeof document !== "undefined"
        ? document.documentElement
        : null;
  if (targetRoot) {
    delete targetRoot.dataset.labAccent;
    targetRoot.removeAttribute("data-reduce-motion");
    for (const prop of RETIRED_INLINE_CSS_VARS) {
      targetRoot.style.removeProperty(prop);
    }
  }
}

/** Mirrors the shared provider appearance onto the document root. */
export function applyPublicDocumentAppearance(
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
  root.style.colorScheme = resolvedTheme;
}
