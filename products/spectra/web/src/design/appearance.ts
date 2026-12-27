import {
  DEFAULT_SHARED_APPEARANCE,
  getSystemPrefersDark,
  normalizeSharedAppearance,
  readSharedDesignStorage,
  resolveSharedDesignStoragePrefix,
  resolveSharedTheme,
  sharedDesignStorageKeys,
  type SharedDesignAppearance,
  type SharedDesignStorageOptions,
  type SharedDesignTheme,
  type SharedResolvedTheme,
} from "@kasitek-labs/ui/design-appearance";

/**
 * Spectra appearance bridge over the shared design-system storage helper.
 *
 * The single SharedDesignProvider owns appearance state and persistence under
 * the Spectra namespace. This module only supplies Spectra defaults (dark
 * console, spectra accent), route surface classification, synchronous
 * pre-paint document attributes and public-surface light isolation.
 */

export type SpectraThemePreference = SharedDesignTheme;
export type ResolvedSpectraTheme = SharedResolvedTheme;
export type SpectraSurface = "public" | "console";

export const SPECTRA_APPEARANCE_STORAGE_NAMESPACE = "spectra";
export const SPECTRA_APPEARANCE_STORAGE_PREFIX = resolveSharedDesignStoragePrefix({
  storageNamespace: SPECTRA_APPEARANCE_STORAGE_NAMESPACE,
});
export const SPECTRA_APPEARANCE_STORAGE_KEYS = sharedDesignStorageKeys(
  SPECTRA_APPEARANCE_STORAGE_PREFIX,
);
export const SPECTRA_APPEARANCE_STORAGE_OPTIONS: SharedDesignStorageOptions =
  Object.freeze({
    persist: true,
    storageNamespace: SPECTRA_APPEARANCE_STORAGE_NAMESPACE,
  });

export const SPECTRA_DEFAULT_APPEARANCE: Readonly<SharedDesignAppearance> =
  Object.freeze(
    normalizeSharedAppearance({
      ...DEFAULT_SHARED_APPEARANCE,
      theme: "dark",
      accent: "spectra",
    }),
  );
export const SPECTRA_DEFAULT_THEME: SpectraThemePreference =
  SPECTRA_DEFAULT_APPEARANCE.theme;

export function isSpectraPublicSurfacePath(pathname: string): boolean {
  return pathname === "/" || pathname === "/login";
}

/** Keeps document-level surface/theme attributes in sync before and during render. */
export function applySpectraDocumentSurface(
  surface: SpectraSurface,
  theme: ResolvedSpectraTheme,
): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.dataset.surface = surface;
  root.dataset.theme = theme;
  root.classList.toggle("dark", theme === "dark");
  root.style.colorScheme = theme;
}

export function readSpectraAppearance(
  storage?: Storage | null,
): SharedDesignAppearance {
  const persisted = readSharedDesignStorage({
    ...SPECTRA_APPEARANCE_STORAGE_OPTIONS,
    ...(storage !== undefined ? { storage } : {}),
  });
  return normalizeSharedAppearance(
    { ...SPECTRA_DEFAULT_APPEARANCE, ...persisted },
    SPECTRA_DEFAULT_APPEARANCE,
  );
}

export function bootstrapSpectraAppearance(storage?: Storage | null): {
  surface: SpectraSurface;
  preference: SpectraThemePreference;
  theme: ResolvedSpectraTheme;
  appearance: SharedDesignAppearance;
} {
  const pathname =
    typeof window === "undefined" ? "/" : window.location.pathname;
  const surface: SpectraSurface = isSpectraPublicSurfacePath(pathname)
    ? "public"
    : "console";
  const appearance = readSpectraAppearance(storage);
  const theme: ResolvedSpectraTheme =
    surface === "public"
      ? "light"
      : resolveSharedTheme(appearance.theme, getSystemPrefersDark());
  applySpectraDocumentSurface(surface, theme);
  return { surface, preference: appearance.theme, theme, appearance };
}
