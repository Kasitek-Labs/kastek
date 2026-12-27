import * as React from "react";

import {
  resolveSharedDesignStoragePrefix,
  sharedDesignStorageKeys,
} from "@kasitek-labs/ui/design-appearance";
import { useSharedDesignContext } from "@kasitek-labs/ui/design-provider";

import { LAB_ACCENTS, type LabAccentId, type LabAccentPreset } from "@/shared/accent-presets";

export type LabTheme = "light" | "dark";
export type LabThemePreference = LabTheme | "system";

/**
 * Shared design provider namespace for dashboard appearance. The legacy
 * `kasitek-lab-theme` and `kasitek-lab-reduce-motion` keys are migrated here
 * before the provider reads storage.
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
/**
 * Lab accent and surface controls have no shared appearance equivalent yet, so
 * they stay dashboard-local under their existing keys.
 */
const ACCENT_STORAGE_KEY = "kasitek-lab-accent";

export const appearanceOptions = {
  glass: {
    label: "Glass strength",
    min: 0,
    max: 100,
    initial: 50,
    unit: "%",
    key: "kasitek-lab-glass",
    property: "--lab-glass-strength",
  },
  transparency: {
    label: "Page transparency",
    min: 0,
    max: 100,
    initial: 56,
    unit: "%",
    key: "kasitek-lab-page-transparency",
    property: "--lab-page-transparency",
  },
  blur: {
    label: "Background blur",
    min: 0,
    max: 100,
    initial: 0,
    unit: "%",
    key: "kasitek-lab-bg-blur",
    property: "--lab-bg-blur",
  },
  overlay: {
    label: "Background overlay",
    min: 0,
    max: 100,
    initial: 0,
    unit: "%",
    key: "kasitek-lab-bg-overlay",
    property: "--lab-bg-overlay",
  },
  opacity: {
    label: "Background opacity",
    min: 0,
    max: 100,
    initial: 100,
    unit: "%",
    key: "kasitek-lab-bg-opacity",
    property: "--lab-bg-opacity",
  },
  gap: {
    label: "Section spacing",
    min: 8,
    max: 20,
    initial: 12,
    unit: "px",
    key: "kasitek-lab-gap",
    property: "--lab-section-gap",
  },
  radius: {
    label: "Corner radius",
    min: 6,
    max: 22,
    initial: 16,
    unit: "px",
    key: "kasitek-lab-radius",
    property: "--lab-section-radius",
  },
} as const;

type Setting = keyof typeof appearanceOptions;
type Appearance = Record<Setting, number>;
const settings = Object.keys(appearanceOptions) as Setting[];

type ThemeValue = {
  appearance: Appearance;
  setAppearance: (key: Setting, value: number) => void;
  reduceMotion: boolean;
  setReduceMotion: (value: boolean) => void;
  theme: LabTheme;
  themePreference: LabThemePreference;
  setTheme: (theme: LabThemePreference) => void;
  toggleTheme: () => void;
  accent: LabAccentId;
  setAccent: (accent: LabAccentId) => void;
  accentPreset: LabAccentPreset;
};

const ThemeContext = React.createContext<ThemeValue | null>(null);

function findAccent(id: string | null | undefined): LabAccentPreset {
  return LAB_ACCENTS.find((preset) => preset.id === id) ?? LAB_ACCENTS[0];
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
 * shared `dashboard` namespace, then removes the old keys. Lab accent and
 * glass/layout preferences have no shared equivalent and stay in place.
 */
export function migrateLegacyDashboardAppearance(storage?: Storage | null): void {
  const resolved = storage !== undefined ? storage : defaultStorage();
  if (!resolved) return;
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
}

function initialAccent(): LabAccentId {
  try {
    return findAccent(localStorage.getItem(ACCENT_STORAGE_KEY)).id;
  } catch {
    return "blue";
  }
}

function initialNumber(key: string, fallback: number, min = 0, max = 100) {
  try {
    const stored = localStorage.getItem(key);
    if (stored === null) return fallback;
    const value = Number(stored);
    return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
  } catch {
    return fallback;
  }
}

function initialAppearance() {
  const values = {} as Appearance;
  for (const setting of settings) {
    const { key, min, max, initial } = appearanceOptions[setting];
    values[setting] = initialNumber(key, initial, min, max);
  }
  return values;
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const shared = useSharedDesignContext();
  if (!shared) {
    throw new Error("ThemeProvider must be used inside DashboardDesignProvider");
  }
  const {
    appearance: sharedAppearance,
    effectiveAppearance,
    resolvedTheme: theme,
    updateAppearance,
  } = shared;

  const themePreference: LabThemePreference = sharedAppearance.theme;
  const reduceMotion = sharedAppearance.motion === "reduce";
  const [accent, setAccentState] = React.useState<LabAccentId>(initialAccent);
  const [appearance, setAppearanceState] = React.useState(initialAppearance);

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

  const setAccent = React.useCallback((next: LabAccentId) => {
    if (LAB_ACCENTS.some((preset) => preset.id === next)) setAccentState(next);
  }, []);

  React.useLayoutEffect(() => {
    const root = document.documentElement;
    const preset = findAccent(accent);
    const tokens = theme === "dark" ? preset.dark : preset.light;

    // Document theme/attributes mirror the shared provider; html[data-accent]
    // is the provider product accent, not the dashboard-local lab palette.
    root.dataset.theme = theme;
    root.dataset.themeMode = themePreference;
    root.dataset.accent = sharedAppearance.accent;
    root.classList.toggle("dark", theme === "dark");
    root.style.colorScheme = theme;
    root.toggleAttribute(
      "data-reduce-motion",
      effectiveAppearance.motion === "reduce",
    );

    // Dashboard-local lab accent tokens remain available to legacy CSS.
    root.style.setProperty("--brand", tokens.base);
    root.style.setProperty("--brand-strong", tokens.strong);
    root.style.setProperty("--brand-soft", tokens.soft);
    root.style.setProperty("--appearance-accent", tokens.base);
    root.style.setProperty("--appearance-accent-strong", tokens.strong);
    root.style.setProperty("--appearance-accent-soft", tokens.soft);
    root.style.setProperty("--chart-1", tokens.base);

    for (const setting of settings) {
      const { property, unit } = appearanceOptions[setting];
      root.style.setProperty(
        property,
        String(appearance[setting]) + (unit === "px" ? "px" : ""),
      );
    }
  }, [
    accent,
    appearance,
    effectiveAppearance.motion,
    sharedAppearance.accent,
    theme,
    themePreference,
  ]);

  React.useEffect(() => {
    try {
      localStorage.setItem(ACCENT_STORAGE_KEY, accent);
      for (const setting of settings) {
        localStorage.setItem(
          appearanceOptions[setting].key,
          String(appearance[setting]),
        );
      }
    } catch {
      // Keep live customization available when storage is blocked.
    }
  }, [accent, appearance]);

  const value = React.useMemo<ThemeValue>(
    () => ({
      reduceMotion,
      setReduceMotion,
      appearance,
      setAppearance: (setting, value) => {
        const { min, max } = appearanceOptions[setting];
        setAppearanceState((current) => ({
          ...current,
          [setting]: Math.min(max, Math.max(min, value)),
        }));
      },
      theme,
      themePreference,
      setTheme,
      toggleTheme,
      accent,
      setAccent,
      accentPreset: findAccent(accent),
    }),
    [
      accent,
      appearance,
      reduceMotion,
      setAccent,
      setReduceMotion,
      setTheme,
      theme,
      themePreference,
      toggleTheme,
    ],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const value = React.useContext(ThemeContext);
  if (!value) throw new Error("useTheme must be used inside ThemeProvider");
  return value;
}
