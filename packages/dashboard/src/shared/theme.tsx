import * as React from "react";

import { LAB_ACCENTS, type LabAccentId, type LabAccentPreset } from "@/shared/accent-presets";

export type LabTheme = "light" | "dark";
export type LabThemePreference = LabTheme | "system";

const THEME_STORAGE_KEY = "kasitek-lab-theme";
const ACCENT_STORAGE_KEY = "kasitek-lab-accent";
const MOTION_STORAGE_KEY = "kasitek-lab-reduce-motion";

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

function applyPalette(theme: LabTheme, accent: LabAccentId) {
  const root = document.documentElement;
  const preset = findAccent(accent);
  const tokens = theme === "dark" ? preset.dark : preset.light;

  root.dataset.theme = theme;
  root.dataset.accent = accent;
  root.classList.toggle("dark", theme === "dark");
  root.style.colorScheme = theme;
  root.style.setProperty("--brand", tokens.base);
  root.style.setProperty("--brand-strong", tokens.strong);
  root.style.setProperty("--brand-soft", tokens.soft);
  root.style.setProperty("--appearance-accent", tokens.base);
  root.style.setProperty("--appearance-accent-strong", tokens.strong);
  root.style.setProperty("--appearance-accent-soft", tokens.soft);
  root.style.setProperty("--chart-1", tokens.base);
}

function initialThemePreference(): LabThemePreference {
  try {
    const stored = localStorage.getItem(THEME_STORAGE_KEY);
    return stored === "dark" || stored === "system" ? stored : "light";
  } catch {
    return "light";
  }
}

const darkScheme =
  typeof window !== "undefined" && typeof window.matchMedia === "function"
    ? window.matchMedia("(prefers-color-scheme: dark)")
    : null;

function subscribeToScheme(onChange: () => void) {
  if (!darkScheme) return () => {};
  darkScheme.addEventListener("change", onChange);
  return () => darkScheme.removeEventListener("change", onChange);
}

function getSystemTheme(): LabTheme {
  return darkScheme?.matches ? "dark" : "light";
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
  const [themePreference, setTheme] = React.useState(initialThemePreference);
  const systemTheme = React.useSyncExternalStore(subscribeToScheme, getSystemTheme);
  const theme = themePreference === "system" ? systemTheme : themePreference;
  const [accent, setAccentState] = React.useState<LabAccentId>(initialAccent);
  const [appearance, setAppearanceState] = React.useState(initialAppearance);
  const [reduceMotion, setReduceMotion] = React.useState(
    () => initialNumber(MOTION_STORAGE_KEY, 0, 0, 1) === 1,
  );

  React.useLayoutEffect(() => {
    applyPalette(theme, accent);
    const root = document.documentElement;
    root.toggleAttribute("data-reduce-motion", reduceMotion);
    for (const setting of settings) {
      const { property, unit } = appearanceOptions[setting];
      root.style.setProperty(property, String(appearance[setting]) + (unit === "px" ? "px" : ""));
    }
  }, [accent, appearance, reduceMotion, theme]);

  React.useEffect(() => {
    try {
      localStorage.setItem(THEME_STORAGE_KEY, themePreference);
      localStorage.setItem(ACCENT_STORAGE_KEY, accent);
      localStorage.setItem(MOTION_STORAGE_KEY, reduceMotion ? "1" : "0");
      for (const setting of settings) {
        localStorage.setItem(appearanceOptions[setting].key, String(appearance[setting]));
      }
    } catch {
      // Keep live customization available when storage is blocked.
    }
  }, [accent, appearance, reduceMotion, themePreference]);

  const setAccent = React.useCallback((next: LabAccentId) => {
    if (LAB_ACCENTS.some((preset) => preset.id === next)) setAccentState(next);
  }, []);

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
      toggleTheme: () => setTheme(theme === "dark" ? "light" : "dark"),
      accent,
      setAccent,
      accentPreset: findAccent(accent),
    }),
    [accent, appearance, reduceMotion, setAccent, theme, themePreference],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const value = React.useContext(ThemeContext);
  if (!value) throw new Error("useTheme must be used inside ThemeProvider");
  return value;
}
