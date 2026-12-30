import * as React from "react";

import {
  resolveSharedDesignStoragePrefix,
  sharedDesignStorageKeys,
} from "@kasitek-labs/ui/design-appearance";
import { useSharedDesignContext } from "@kasitek-labs/ui/design-provider";

export type LabTheme = "light" | "dark";
export type LabThemePreference = LabTheme | "system";

/**
 * Shared design provider namespace for dashboard appearance. The legacy
 * `kasitek-lab-theme` and `kasitek-lab-reduce-motion` keys are migrated here
 * before the provider reads storage, and retired lab appearance keys are cleared.
 */
export const DASHBOARD_APPEARANCE_STORAGE_NAMESPACE = "dashboard";
export const DASHBOARD_APPEARANCE_STORAGE_PREFIX =
  resolveSharedDesignStoragePrefix({
    storageNamespace: DASHBOARD_APPEARANCE_STORAGE_NAMESPACE,
  });
export const DASHBOARD_APPEARANCE_STORAGE_KEYS = sharedDesignStorageKeys(
  DASHBOARD_APPEARANCE_STORAGE_PREFIX,
);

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

type ThemeValue = {
  reduceMotion: boolean;
  setReduceMotion: (value: boolean) => void;
  theme: LabTheme;
  themePreference: LabThemePreference;
  setTheme: (theme: LabThemePreference) => void;
  toggleTheme: () => void;
};

const ThemeContext = React.createContext<ThemeValue | null>(null);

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
    // Storage may be unavailable (private mode/quota); live state still works.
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
 * Moves the legacy dashboard theme and reduced-motion preferences into the
 * shared `dashboard` namespace, removes all retired lab appearance keys, and
 * clears retired document root overrides.
 */
export function migrateLegacyDashboardAppearance(
  storage?: Storage | null,
  root?: HTMLElement | null,
): void {
  const resolved = storage !== undefined ? storage : defaultStorage();
  if (resolved) {
    const keys = DASHBOARD_APPEARANCE_STORAGE_KEYS;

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

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const shared = useSharedDesignContext();
  if (!shared) {
    throw new Error("ThemeProvider must be used inside DashboardDesignProvider");
  }
  const {
    appearance: sharedAppearance,
    resolvedTheme: theme,
    updateAppearance,
  } = shared;

  const themePreference: LabThemePreference = sharedAppearance.theme;
  const reduceMotion = sharedAppearance.motion === "reduce";

  const setTheme = React.useCallback(
    (next: LabThemePreference) => {
      updateAppearance({ theme: next });
    },
    [updateAppearance],
  );

  const toggleTheme = React.useCallback(() => {
    updateAppearance({ theme: theme === "dark" ? "light" : "dark" });
  }, [theme, updateAppearance]);

  const setReduceMotion = React.useCallback(
    (value: boolean) => {
      updateAppearance({ motion: value ? "reduce" : "system" });
    },
    [updateAppearance],
  );

  React.useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = theme;
    root.dataset.themeMode = themePreference;
    root.dataset.accent = sharedAppearance.accent;
    root.dataset.density = sharedAppearance.density;
    root.classList.toggle("dark", theme === "dark");
    root.style.colorScheme = theme;
  }, [sharedAppearance.accent, sharedAppearance.density, theme, themePreference]);

  const value = React.useMemo<ThemeValue>(
    () => ({
      reduceMotion,
      setReduceMotion,
      theme,
      themePreference,
      setTheme,
      toggleTheme,
    }),
    [reduceMotion, setReduceMotion, setTheme, theme, themePreference, toggleTheme],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const value = React.useContext(ThemeContext);
  if (!value) throw new Error("useTheme must be used inside ThemeProvider");
  return value;
}
