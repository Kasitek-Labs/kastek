/**
 * Shared appearance model, validation and storage helpers for the design
 * provider boundary. This module is intentionally runtime-free so consumers
 * can import it without loading `@kasitek/design`.
 */

export const SHARED_DESIGN_ACCENTS = [
  "teal",
  "nexus",
  "spectra",
  "ripple",
  "vessel",
] as const;
export type SharedDesignAccent = (typeof SHARED_DESIGN_ACCENTS)[number];

export type SharedDesignTheme = "system" | "light" | "dark";
export type SharedResolvedTheme = "light" | "dark";
export type SharedDesignDensity = "comfortable" | "compact";
export type SharedDesignContrast = "system" | "normal" | "high";
export type SharedDesignMotion = "system" | "reduce";

export interface SharedDesignAppearance {
  theme: SharedDesignTheme;
  accent: SharedDesignAccent;
  density: SharedDesignDensity;
  uiSize: number;
  contentSize: number;
  codeSize: number;
  contrast: SharedDesignContrast;
  motion: SharedDesignMotion;
}

export const SHARED_DESIGN_SIZE_MIN = 11;
export const SHARED_DESIGN_SIZE_MAX = 24;

export const DEFAULT_SHARED_APPEARANCE: Readonly<SharedDesignAppearance> =
  Object.freeze({
    theme: "system",
    accent: "teal",
    density: "comfortable",
    uiSize: 14,
    contentSize: 15,
    codeSize: 13,
    contrast: "system",
    motion: "system",
  });

/** Alias kept alongside the upstream `defaults` name for readability. */
export const SHARED_DESIGN_DEFAULTS = DEFAULT_SHARED_APPEARANCE;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeChoice<T extends string>(
  value: unknown,
  choices: readonly T[],
  fallback: T,
): T {
  return typeof value === "string" && (choices as readonly string[]).includes(value)
    ? (value as T)
    : fallback;
}

function normalizeSize(value: unknown, fallback: number): number {
  const numeric =
    typeof value === "number"
      ? value
      : typeof value === "string" && value.trim() !== ""
        ? Number(value)
        : Number.NaN;
  if (!Number.isFinite(numeric)) return fallback;
  return Math.min(
    SHARED_DESIGN_SIZE_MAX,
    Math.max(SHARED_DESIGN_SIZE_MIN, numeric),
  );
}

export function normalizeSharedAppearance(
  input?: Partial<SharedDesignAppearance> | Record<string, unknown> | null,
  base: SharedDesignAppearance = DEFAULT_SHARED_APPEARANCE,
): SharedDesignAppearance {
  const source: Record<string, unknown> = isRecord(input) ? input : {};
  const themeSource = source.theme !== undefined ? source.theme : source.mode;
  const motionSource =
    source.motion !== undefined
      ? source.motion
      : typeof source.reduceMotion === "boolean"
        ? source.reduceMotion
          ? "reduce"
          : "system"
        : undefined;
  return {
    theme: normalizeChoice<SharedDesignTheme>(
      themeSource,
      ["system", "light", "dark"],
      base.theme,
    ),
    accent: normalizeChoice<SharedDesignAccent>(
      source.accent,
      SHARED_DESIGN_ACCENTS,
      base.accent,
    ),
    density: normalizeChoice<SharedDesignDensity>(
      source.density,
      ["comfortable", "compact"],
      base.density,
    ),
    uiSize: normalizeSize(source.uiSize, base.uiSize),
    contentSize: normalizeSize(source.contentSize, base.contentSize),
    codeSize: normalizeSize(source.codeSize, base.codeSize),
    contrast: normalizeChoice<SharedDesignContrast>(
      source.contrast,
      ["system", "normal", "high"],
      base.contrast,
    ),
    motion: normalizeChoice<SharedDesignMotion>(
      motionSource,
      ["system", "reduce"],
      base.motion,
    ),
  };
}

export function resolveSharedTheme(
  theme: SharedDesignTheme,
  systemPrefersDark: boolean,
): SharedResolvedTheme {
  if (theme === "system") return systemPrefersDark ? "dark" : "light";
  return theme;
}

export function resolveSharedDesignMotion(
  motion: SharedDesignMotion,
  systemPrefersReducedMotion: boolean,
): SharedDesignMotion {
  return motion === "reduce" ||
    (motion === "system" && systemPrefersReducedMotion)
    ? "reduce"
    : "system";
}

export function getSystemPrefersDark(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  try {
    return window.matchMedia("(prefers-color-scheme: dark)").matches;
  } catch {
    return false;
  }
}

export function getSystemPrefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

export function sharedSizeToRem(size: number): string {
  return `${size / 16}rem`;
}

export interface SharedDesignStorageOptions {
  /** Persist appearance changes under the resolved prefix. Defaults to false. */
  persist?: boolean;
  /** Product namespace, e.g. `"spectra"` -> `kasitek-spectra-`. */
  storageNamespace?: string;
  /** Explicit prefix; wins over `storageNamespace`. A trailing `-` is added when absent. */
  storagePrefix?: string;
  /** Injectable storage for tests or non-browser hosts. */
  storage?: Storage | null;
}

export function resolveSharedDesignStoragePrefix(
  options: Pick<SharedDesignStorageOptions, "storageNamespace" | "storagePrefix"> = {},
): string {
  const explicit =
    typeof options.storagePrefix === "string"
      ? options.storagePrefix.trim()
      : "";
  if (explicit) return explicit.endsWith("-") ? explicit : `${explicit}-`;
  const namespace =
    typeof options.storageNamespace === "string"
      ? options.storageNamespace.trim().replace(/^-+|-+$/g, "")
      : "";
  if (namespace) return `kasitek-${namespace}-`;
  return "kasitek-";
}

export function sharedDesignStorageKeys(prefix: string) {
  return {
    theme: `${prefix}theme`,
    accent: `${prefix}accent`,
    density: `${prefix}density`,
    uiSize: `${prefix}ui-size`,
    contentSize: `${prefix}content-size`,
    codeSize: `${prefix}code-size`,
    contrast: `${prefix}contrast`,
    motion: `${prefix}motion`,
    /** Legacy boolean key written by earlier shared/consumer helpers. */
    legacyReduceMotion: `${prefix}pref-reduce-motion`,
  } as const;
}

function getSafeStorage(
  options: SharedDesignStorageOptions,
): Storage | null {
  if (options.storage !== undefined) return options.storage;
  try {
    if (typeof window === "undefined") return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

function safeGetItem(storage: Storage | null, key: string): string | null {
  if (!storage) return null;
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

function safeSetItem(storage: Storage | null, key: string, value: string): void {
  if (!storage) return;
  try {
    storage.setItem(key, value);
  } catch {
    // Storage may be unavailable (private mode/quota); in-memory state still works.
  }
}

function safeRemoveItem(storage: Storage | null, key: string): void {
  if (!storage) return;
  try {
    storage.removeItem(key);
  } catch {
    // Ignore unavailable storage.
  }
}

function parseStoredTheme(value: string | null): SharedDesignTheme | undefined {
  return value === "system" || value === "light" || value === "dark"
    ? value
    : undefined;
}

function parseStoredAccent(value: string | null): SharedDesignAccent | undefined {
  return typeof value === "string" &&
    (SHARED_DESIGN_ACCENTS as readonly string[]).includes(value)
    ? (value as SharedDesignAccent)
    : undefined;
}

function parseStoredDensity(value: string | null): SharedDesignDensity | undefined {
  return value === "comfortable" || value === "compact" ? value : undefined;
}

function parseStoredContrast(
  value: string | null,
): SharedDesignContrast | undefined {
  return value === "system" || value === "normal" || value === "high"
    ? value
    : undefined;
}

function parseStoredMotion(value: string | null): SharedDesignMotion | undefined {
  return value === "system" || value === "reduce" ? value : undefined;
}

function parseStoredLegacyMotion(
  value: string | null,
): SharedDesignMotion | undefined {
  if (value === "1" || value === "true" || value === "reduce") return "reduce";
  if (value === "0" || value === "false" || value === "system") return "system";
  return undefined;
}

function parseStoredSize(value: string | null): number | undefined {
  if (value === null || value.trim() === "") return undefined;
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return undefined;
  return Math.min(
    SHARED_DESIGN_SIZE_MAX,
    Math.max(SHARED_DESIGN_SIZE_MIN, numeric),
  );
}

/**
 * Reads and validates persisted appearance values synchronously. Invalid or
 * missing keys are omitted so defaults/explicit props remain in effect.
 */
export function readSharedDesignStorage(
  options: SharedDesignStorageOptions = {},
): Partial<SharedDesignAppearance> {
  if (!options.persist) return {};
  const storage = getSafeStorage(options);
  if (!storage) return {};
  const keys = sharedDesignStorageKeys(resolveSharedDesignStoragePrefix(options));
  const result: Partial<SharedDesignAppearance> = {};

  const theme = parseStoredTheme(safeGetItem(storage, keys.theme));
  if (theme) result.theme = theme;
  const accent = parseStoredAccent(safeGetItem(storage, keys.accent));
  if (accent) result.accent = accent;
  const density = parseStoredDensity(safeGetItem(storage, keys.density));
  if (density) result.density = density;
  const uiSize = parseStoredSize(safeGetItem(storage, keys.uiSize));
  if (uiSize !== undefined) result.uiSize = uiSize;
  const contentSize = parseStoredSize(safeGetItem(storage, keys.contentSize));
  if (contentSize !== undefined) result.contentSize = contentSize;
  const codeSize = parseStoredSize(safeGetItem(storage, keys.codeSize));
  if (codeSize !== undefined) result.codeSize = codeSize;
  const contrast = parseStoredContrast(safeGetItem(storage, keys.contrast));
  if (contrast) result.contrast = contrast;
  const motion =
    parseStoredMotion(safeGetItem(storage, keys.motion)) ??
    parseStoredLegacyMotion(safeGetItem(storage, keys.legacyReduceMotion));
  if (motion) result.motion = motion;

  return result;
}

export function writeSharedDesignStorage(
  appearance: SharedDesignAppearance,
  options: SharedDesignStorageOptions = {},
): void {
  if (!options.persist) return;
  const storage = getSafeStorage(options);
  if (!storage) return;
  const normalized = normalizeSharedAppearance(appearance);
  const keys = sharedDesignStorageKeys(resolveSharedDesignStoragePrefix(options));
  safeSetItem(storage, keys.theme, normalized.theme);
  safeSetItem(storage, keys.accent, normalized.accent);
  safeSetItem(storage, keys.density, normalized.density);
  safeSetItem(storage, keys.uiSize, String(normalized.uiSize));
  safeSetItem(storage, keys.contentSize, String(normalized.contentSize));
  safeSetItem(storage, keys.codeSize, String(normalized.codeSize));
  safeSetItem(storage, keys.contrast, normalized.contrast);
  safeSetItem(storage, keys.motion, normalized.motion);
  safeRemoveItem(storage, keys.legacyReduceMotion);
}

export function clearSharedDesignStorage(
  options: SharedDesignStorageOptions = {},
): void {
  if (!options.persist) return;
  const storage = getSafeStorage(options);
  if (!storage) return;
  const keys = sharedDesignStorageKeys(resolveSharedDesignStoragePrefix(options));
  for (const key of Object.values(keys)) safeRemoveItem(storage, key);
}
