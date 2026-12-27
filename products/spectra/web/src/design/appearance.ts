import { useCallback, useEffect, useMemo, useState } from "react";

/**
 * Spectra appearance foundation bridge.
 *
 * The shared @kasitek-labs/ui provider currently accepts only `theme: "light" | "dark"`
 * and does not own storage or a portal root yet. This module keeps Spectra's
 * namespaced theme preference, dark console default, and system/light resolution
 * local and synchronous before first paint until the additive shared provider
 * API lands. Replace this bridge with the shared provider props/storage helper
 * during parent integration; do not grow it into a second appearance system.
 */

export type SpectraThemePreference = "dark" | "light" | "system";
export type ResolvedSpectraTheme = "light" | "dark";
export type SpectraSurface = "public" | "console";

export const SPECTRA_APPEARANCE_STORAGE_PREFIX = "kasitek-spectra-";
export const SPECTRA_APPEARANCE_STORAGE_KEYS = {
  theme: `${SPECTRA_APPEARANCE_STORAGE_PREFIX}theme`,
  reduceMotion: `${SPECTRA_APPEARANCE_STORAGE_PREFIX}pref-reduce-motion`,
} as const;

export const SPECTRA_DEFAULT_THEME: SpectraThemePreference = "dark";

function getStorage(): Storage | null {
  try {
    if (typeof window === "undefined") return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

function isThemePreference(value: string | null): value is SpectraThemePreference {
  return value === "dark" || value === "light" || value === "system";
}

export function isSpectraPublicSurfacePath(pathname: string): boolean {
  return pathname === "/" || pathname === "/login";
}

export function readSpectraThemePreference(storage: Storage | null = getStorage()): SpectraThemePreference {
  if (!storage) return SPECTRA_DEFAULT_THEME;
  try {
    const value = storage.getItem(SPECTRA_APPEARANCE_STORAGE_KEYS.theme);
    return isThemePreference(value) ? value : SPECTRA_DEFAULT_THEME;
  } catch {
    return SPECTRA_DEFAULT_THEME;
  }
}

export function writeSpectraThemePreference(
  theme: SpectraThemePreference,
  storage: Storage | null = getStorage(),
): void {
  if (!storage) return;
  try {
    if (theme === SPECTRA_DEFAULT_THEME) storage.removeItem(SPECTRA_APPEARANCE_STORAGE_KEYS.theme);
    else storage.setItem(SPECTRA_APPEARANCE_STORAGE_KEYS.theme, theme);
  } catch {
    // Storage can be unavailable (private mode/quota); defaults still apply.
  }
}

export function readSpectraReduceMotion(storage: Storage | null = getStorage()): boolean {
  if (!storage) return false;
  try {
    return storage.getItem(SPECTRA_APPEARANCE_STORAGE_KEYS.reduceMotion) === "true";
  } catch {
    return false;
  }
}

export function writeSpectraReduceMotion(value: boolean, storage: Storage | null = getStorage()): void {
  if (!storage) return;
  try {
    if (value) storage.setItem(SPECTRA_APPEARANCE_STORAGE_KEYS.reduceMotion, "true");
    else storage.removeItem(SPECTRA_APPEARANCE_STORAGE_KEYS.reduceMotion);
  } catch {
    // Storage can be unavailable (private mode/quota); defaults still apply.
  }
}

export function prefersDarkColorScheme(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

export function resolveSpectraTheme(
  preference: SpectraThemePreference,
  systemPrefersDark: boolean = prefersDarkColorScheme(),
): ResolvedSpectraTheme {
  if (preference === "system") return systemPrefersDark ? "dark" : "light";
  return preference;
}

/** Keeps document-level surface/theme attributes in sync for the shared Sonner bridge. */
export function applySpectraDocumentSurface(surface: SpectraSurface, theme: ResolvedSpectraTheme): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.dataset.surface = surface;
  root.dataset.theme = theme;
  root.classList.toggle("dark", theme === "dark");
  root.style.colorScheme = theme;
}

export function bootstrapSpectraAppearance(): {
  surface: SpectraSurface;
  preference: SpectraThemePreference;
  theme: ResolvedSpectraTheme;
} {
  const pathname = typeof window === "undefined" ? "/" : window.location.pathname;
  const surface: SpectraSurface = isSpectraPublicSurfacePath(pathname) ? "public" : "console";
  const preference = readSpectraThemePreference();
  const theme: ResolvedSpectraTheme = surface === "public" ? "light" : resolveSpectraTheme(preference);
  applySpectraDocumentSurface(surface, theme);
  return { surface, preference, theme };
}

export interface SpectraAppearanceState {
  preference: SpectraThemePreference;
  resolvedTheme: ResolvedSpectraTheme;
  reduceMotion: boolean;
  setPreference: (theme: SpectraThemePreference) => void;
  setReduceMotion: (value: boolean) => void;
  reset: () => void;
}

export function useSpectraAppearance(): SpectraAppearanceState {
  const [preference, setPreferenceState] = useState<SpectraThemePreference>(() => readSpectraThemePreference());
  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(() => prefersDarkColorScheme());
  const [reduceMotion, setReduceMotionState] = useState<boolean>(() => readSpectraReduceMotion());

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const query = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => setSystemPrefersDark(query.matches);
    onChange();
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onStorage = (event: StorageEvent) => {
      if (event.key === SPECTRA_APPEARANCE_STORAGE_KEYS.theme || event.key === null) {
        setPreferenceState(readSpectraThemePreference());
      }
      if (event.key === SPECTRA_APPEARANCE_STORAGE_KEYS.reduceMotion || event.key === null) {
        setReduceMotionState(readSpectraReduceMotion());
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const setPreference = useCallback((theme: SpectraThemePreference) => {
    setPreferenceState(theme);
    writeSpectraThemePreference(theme);
  }, []);

  const setReduceMotion = useCallback((value: boolean) => {
    setReduceMotionState(value);
    writeSpectraReduceMotion(value);
  }, []);

  const reset = useCallback(() => {
    setPreferenceState(SPECTRA_DEFAULT_THEME);
    writeSpectraThemePreference(SPECTRA_DEFAULT_THEME);
    setReduceMotionState(false);
    writeSpectraReduceMotion(false);
  }, []);

  const resolvedTheme = resolveSpectraTheme(preference, systemPrefersDark);

  return useMemo(() => ({
    preference,
    resolvedTheme,
    reduceMotion,
    setPreference,
    setReduceMotion,
    reset,
  }), [preference, resolvedTheme, reduceMotion, setPreference, setReduceMotion, reset]);
}
