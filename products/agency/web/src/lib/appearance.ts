import { useEffect, useSyncExternalStore } from "react";
import {
  THEME_PRESETS,
  APPEARANCE_STORAGE_KEYS,
  type AppearancePreferences,
  type Density,
  type InterfacePreferences,
  type ResolvedTheme,
  type ThemeMode,
  type ThemePresetId,
} from "./appearance-contract";

export type {
  AppearancePreferences,
  Density,
  InterfacePreferences,
  ResolvedTheme,
  ThemeMode,
  ThemePresetId,
} from "./appearance-contract";
export { THEME_PRESETS, APPEARANCE_STORAGE_KEYS } from "./appearance-contract";

export const DEFAULT_APPEARANCE: AppearancePreferences = {
  theme: "system",
  palette: THEME_PRESETS[0].id,
  density: "comfortable",
  interface: {
    reduceMotion: false,
    liveIndicators: true,
    weekStartsMonday: false,
  },
};

const APPEARANCE_CHANGE_EVENT = "kasitek-appearance-change";
const THEME_CHANGE_EVENT = "kasitek-theme-change";

function readStorage(key: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Private browsing and blocked storage should not disable the app.
  }
}

const legacyPalettes = new Map<string, ThemePresetId>([
  ["indigo", DEFAULT_APPEARANCE.palette],
  ["violet", "heather"],
  ["cyan", "lagoon"],
  ["emerald", "orchard"],
  ["rose", "fig"],
]);

function isPalette(value: string | null): value is ThemePresetId {
  return THEME_PRESETS.some((preset) => preset.id === value);
}

function readStoredAppearance(): AppearancePreferences {
  const theme = readStorage(APPEARANCE_STORAGE_KEYS.theme);
  const density = readStorage(APPEARANCE_STORAGE_KEYS.density);
  const palette = readStorage(APPEARANCE_STORAGE_KEYS.palette);
  const legacyAccent = readStorage(APPEARANCE_STORAGE_KEYS.legacyAccent);

  return {
    theme: theme === "light" || theme === "dark" || theme === "system" ? theme : DEFAULT_APPEARANCE.theme,
    palette: isPalette(palette) ? palette : legacyPalettes.get(legacyAccent ?? "") ?? DEFAULT_APPEARANCE.palette,
    density: density === "compact" || density === "comfortable" ? density : DEFAULT_APPEARANCE.density,
    interface: {
      reduceMotion: readStorage(APPEARANCE_STORAGE_KEYS.reduceMotion) === "1",
      liveIndicators: readStorage(APPEARANCE_STORAGE_KEYS.liveIndicators) !== "0",
      weekStartsMonday: readStorage(APPEARANCE_STORAGE_KEYS.weekStartsMonday) === "1",
    },
  };
}

export function resolveTheme(theme: ThemeMode): ResolvedTheme {
  if (theme !== "system") return theme;
  if (typeof window === "undefined") return "light";
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export function applyAppearanceToDom(preferences: AppearancePreferences) {
  if (typeof document === "undefined") return;

  const root = document.documentElement;
  const resolvedTheme = resolveTheme(preferences.theme);
  const palette = THEME_PRESETS.find((preset) => preset.id === preferences.palette) ?? THEME_PRESETS[0];
  const colours = palette[resolvedTheme];

  root.dataset.theme = resolvedTheme;
  root.dataset.themeMode = preferences.theme;
  root.dataset.palette = preferences.palette;
  root.dataset.density = preferences.density;
  root.classList.toggle("dark", resolvedTheme === "dark");
  root.classList.toggle("v-reduce-motion", preferences.interface.reduceMotion);
  root.classList.toggle("v-hide-live", !preferences.interface.liveIndicators);

  root.style.setProperty("--appearance-background", colours.background);
  root.style.setProperty("--appearance-sidebar", colours.sidebar);
  root.style.setProperty("--appearance-accent", colours.accent);
}

function emit() {
  listeners.forEach((listener) => listener());
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(APPEARANCE_CHANGE_EVENT));
    window.dispatchEvent(new Event(THEME_CHANGE_EVENT));
  }
}

const listeners = new Set<() => void>();
let state: AppearancePreferences = readStoredAppearance();
let initialized = false;

function persistAppearance(preferences: AppearancePreferences) {
  writeStorage(APPEARANCE_STORAGE_KEYS.theme, preferences.theme);
  writeStorage(APPEARANCE_STORAGE_KEYS.palette, preferences.palette);
  writeStorage(APPEARANCE_STORAGE_KEYS.density, preferences.density);
  writeStorage(APPEARANCE_STORAGE_KEYS.reduceMotion, preferences.interface.reduceMotion ? "1" : "0");
  writeStorage(APPEARANCE_STORAGE_KEYS.liveIndicators, preferences.interface.liveIndicators ? "1" : "0");
  writeStorage(APPEARANCE_STORAGE_KEYS.weekStartsMonday, preferences.interface.weekStartsMonday ? "1" : "0");
}

function normalizeAppearance(next: Partial<AppearancePreferences>): AppearancePreferences {
  const theme = next.theme === "light" || next.theme === "dark" || next.theme === "system"
    ? next.theme
    : state.theme;
  const palette = next.palette && isPalette(next.palette) ? next.palette : state.palette;
  const density = next.density === "compact" || next.density === "comfortable"
    ? next.density
    : state.density;

  return {
    theme,
    palette,
    density,
    interface: {
      reduceMotion: typeof next.interface?.reduceMotion === "boolean"
        ? next.interface.reduceMotion
        : state.interface.reduceMotion,
      liveIndicators: typeof next.interface?.liveIndicators === "boolean"
        ? next.interface.liveIndicators
        : state.interface.liveIndicators,
      weekStartsMonday: typeof next.interface?.weekStartsMonday === "boolean"
        ? next.interface.weekStartsMonday
        : state.interface.weekStartsMonday,
    },
  };
}

export function initializeAppearance() {
  if (typeof window === "undefined" || initialized) return;
  initialized = true;
  state = readStoredAppearance();
  applyAppearanceToDom(state);

  const media = window.matchMedia("(prefers-color-scheme: dark)");
  const handleSystemTheme = () => {
    if (state.theme === "system") {
      applyAppearanceToDom(state);
      emit();
    }
  };
  media.addEventListener("change", handleSystemTheme);

  const handleStorage = (event: StorageEvent) => {
    const keys = Object.values(APPEARANCE_STORAGE_KEYS) as string[];
    if (event.key && keys.includes(event.key)) {
      state = readStoredAppearance();
      applyAppearanceToDom(state);
      emit();
    }
  };
  window.addEventListener("storage", handleStorage);
}

export function getAppearance(): AppearancePreferences {
  return state;
}

export function setAppearance(next: Partial<AppearancePreferences>) {
  initializeAppearance();
  state = normalizeAppearance(next);
  persistAppearance(state);
  applyAppearanceToDom(state);
  emit();
}

export function setTheme(theme: ThemeMode) {
  setAppearance({ theme });
}

export function setPalette(palette: ThemePresetId) {
  setAppearance({ palette });
}

export function setDensity(density: Density) {
  if (density !== "comfortable" && density !== "compact") return;
  setAppearance({ density });
}

export function setInterfacePreference(key: keyof InterfacePreferences, value: boolean) {
  setAppearance({ interface: { ...state.interface, [key]: value } });
}

export function subscribeToAppearanceChange(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function subscribeToThemeChange(listener: () => void) {
  return subscribeToAppearanceChange(listener);
}

export function useAppearance() {
  useEffect(() => {
    initializeAppearance();
  }, []);

  return useSyncExternalStore(
    subscribeToAppearanceChange,
    getAppearance,
    serverAppearanceSnapshot,
  );
}

export function serverAppearanceSnapshot() {
  return DEFAULT_APPEARANCE;
}

export function resolveStoredTheme(): ResolvedTheme {
  return resolveTheme(state.theme);
}

export function serverThemeSnapshot(): ResolvedTheme {
  return "light";
}

// Compatibility API for existing shell and auth consumers.
export function applyTheme(theme: ResolvedTheme, persist = true) {
  if (persist) {
    setTheme(theme);
    return;
  }
  applyAppearanceToDom({ ...state, theme });
}
