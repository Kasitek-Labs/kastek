"use client";

import * as React from "react";
import * as design from "@kasitek/design";
import * as shell from "@kasitek/design/shell";
import * as editor from "@kasitek/design/editor";
import * as table from "@kasitek/design/table";
import * as brand from "@kasitek/design/brand";
import * as chat from "@kasitek/design/chat";
import {
  DesignKitContext,
  SharedDesignContext,
  type DesignKit,
  type SharedDesignContextValue,
} from "./pilot-kit.js";
import {
  DEFAULT_SHARED_APPEARANCE,
  clearSharedDesignStorage,
  normalizeSharedAppearance,
  readSharedDesignStorage,
  resolveSharedDesignMotion,
  resolveSharedDesignStoragePrefix,
  resolveSharedTheme,
  sharedDesignStorageKeys,
  writeSharedDesignStorage,
  type SharedDesignAccent,
  type SharedDesignAppearance,
  type SharedDesignContrast,
  type SharedDesignDensity,
  type SharedDesignMotion,
  type SharedDesignStorageOptions,
  type SharedDesignTheme,
  type SharedResolvedTheme,
} from "./design-appearance.js";
import {
  acquireSharedDesignPortal,
  releaseSharedDesignPortal,
  type SharedDesignPortalScope,
} from "./design-portal.js";

const kit: DesignKit = {
  ...design,
  ...shell,
  ...editor,
  ...table,
  ...brand,
  ...chat,
};

export { defaults } from "@kasitek/design";
export {
  DEFAULT_SHARED_APPEARANCE,
  SHARED_DESIGN_ACCENTS,
  SHARED_DESIGN_DEFAULTS,
  SHARED_DESIGN_SIZE_MAX,
  SHARED_DESIGN_SIZE_MIN,
  clearSharedDesignStorage,
  getSystemPrefersDark,
  getSystemPrefersReducedMotion,
  normalizeSharedAppearance,
  readSharedDesignStorage,
  resolveSharedDesignMotion,
  resolveSharedDesignStoragePrefix,
  resolveSharedTheme,
  sharedDesignStorageKeys,
  sharedSizeToRem,
  writeSharedDesignStorage,
} from "./design-appearance.js";
export type {
  SharedDesignAccent,
  SharedDesignAppearance,
  SharedDesignContrast,
  SharedDesignDensity,
  SharedDesignMotion,
  SharedDesignStorageOptions,
  SharedDesignTheme,
  SharedResolvedTheme,
} from "./design-appearance.js";
export type { SharedDesignPortalScope } from "./design-portal.js";
export {
  DesignKitContext,
  useDesignKit,
  useSharedDesignContext,
  useSharedDesignPortalContainer,
} from "./pilot-kit.js";
export type {
  DesignKit,
  SharedDesignContextValue,
} from "./pilot-kit.js";

export interface SharedDesignProviderProps
  extends Omit<
    React.ComponentPropsWithoutRef<"div">,
    "children" | "defaultValue" | "onChange"
  > {
  /** Theme preference; `system` follows `prefers-color-scheme`. */
  theme?: SharedDesignTheme;
  /** Alias for `theme` matching the upstream design provider prop name. */
  mode?: SharedDesignTheme;
  accent?: SharedDesignAccent;
  density?: SharedDesignDensity;
  uiSize?: number;
  contentSize?: number;
  codeSize?: number;
  contrast?: SharedDesignContrast;
  motion?: SharedDesignMotion;
  /** Existing boolean prop; `true` maps to `motion="reduce"`. */
  reduceMotion?: boolean;
  /** Optional tenant accent input; only applied by design for Vessel accent. */
  tenantBrand?: React.ComponentProps<typeof design.DesignProvider>["tenantBrand"];
  /** Controlled appearance; takes precedence over persisted/internal values. */
  value?: Partial<SharedDesignAppearance>;
  /** Initial appearance layered above provider defaults and explicit props. */
  defaultValue?: Partial<SharedDesignAppearance>;
  onChange?: (value: SharedDesignAppearance) => void;
  /** Persist changes under the resolved storage prefix. Defaults to false. */
  persist?: boolean;
  /** Product namespace, e.g. `"spectra"` -> `kasitek-spectra-*` keys. */
  storageNamespace?: string;
  /** Explicit storage prefix; wins over `storageNamespace`. */
  storagePrefix?: string;
  /** Injectable storage for tests or non-browser hosts. */
  storage?: Storage | null;
  children: React.ReactNode;
}

function portalScopeAttributes(rest: object): Record<string, string> {
  const attributes: Record<string, string> = {};
  for (const [key, value] of Object.entries(rest)) {
    if (value === undefined || value === null) continue;
    if (key === "data-tenant-accent") continue;
    if (key.startsWith("data-") || key === "dir" || key === "lang") {
      attributes[key] = String(value);
    }
  }
  return attributes;
}

export function SharedDesignProvider({
  accent,
  theme,
  mode,
  density,
  uiSize,
  contentSize,
  codeSize,
  contrast,
  motion,
  reduceMotion,
  tenantBrand,
  value,
  defaultValue,
  onChange,
  persist = false,
  storageNamespace,
  storagePrefix,
  storage,
  children,
  className,
  style,
  ...rest
}: SharedDesignProviderProps) {
  const explicitProps = React.useMemo<Record<string, unknown>>(() => {
    const next: Record<string, unknown> = {};
    const themeValue = theme ?? mode;
    if (themeValue !== undefined) next.theme = themeValue;
    if (accent !== undefined) next.accent = accent;
    if (density !== undefined) next.density = density;
    if (uiSize !== undefined) next.uiSize = uiSize;
    if (contentSize !== undefined) next.contentSize = contentSize;
    if (codeSize !== undefined) next.codeSize = codeSize;
    if (contrast !== undefined) next.contrast = contrast;
    if (motion !== undefined) next.motion = motion;
    else if (reduceMotion !== undefined) {
      next.motion = reduceMotion ? "reduce" : "system";
    }
    return next;
  }, [
    accent,
    codeSize,
    contentSize,
    contrast,
    density,
    mode,
    motion,
    reduceMotion,
    theme,
    uiSize,
  ]);

  const defaults = React.useMemo<SharedDesignAppearance>(
    () =>
      normalizeSharedAppearance({
        ...DEFAULT_SHARED_APPEARANCE,
        ...(defaultValue ?? {}),
        ...explicitProps,
      }),
    [defaultValue, explicitProps],
  );

  const storageOptions = React.useMemo<SharedDesignStorageOptions>(
    () => ({ persist, storageNamespace, storagePrefix, storage }),
    [persist, storageNamespace, storagePrefix, storage],
  );
  const storagePrefixResolved = React.useMemo(
    () => resolveSharedDesignStoragePrefix(storageOptions),
    [storageOptions],
  );

  // Deterministic initial state on server and first client render. Storage is
  // read after hydration in the effect below to avoid SSR/hydration mismatches.
  const [persisted, setPersisted] = React.useState<
    Partial<SharedDesignAppearance>
  >({});
  const [internal, setInternal] = React.useState<Partial<SharedDesignAppearance> | null>(
    null,
  );

  React.useEffect(() => {
    setPersisted(readSharedDesignStorage(storageOptions));
  }, [storageOptions]);

  React.useEffect(() => {
    if (!persist || typeof window === "undefined") return;
    const keys = sharedDesignStorageKeys(storagePrefixResolved);
    const keySet = new Set<string>(Object.values(keys));
    const onStorage = (event: StorageEvent) => {
      if (event.key !== null && !keySet.has(event.key)) return;
      setPersisted(readSharedDesignStorage(storageOptions));
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [persist, storageOptions, storagePrefixResolved]);

  const base = React.useMemo<SharedDesignAppearance>(
    () =>
      normalizeSharedAppearance(
        {
          ...defaults,
          ...(persist ? persisted : {}),
        },
        defaults,
      ),
    [defaults, persist, persisted],
  );

  const controlled = value !== undefined;
  const current = React.useMemo<SharedDesignAppearance>(() => {
    const overrides = controlled ? value : internal ?? {};
    return normalizeSharedAppearance(
      {
        ...base,
        ...(overrides ?? {}),
      },
      base,
    );
  }, [base, controlled, internal, value]);

  const applyAppearance = React.useCallback(
    (next: SharedDesignAppearance) => {
      const normalized = normalizeSharedAppearance(next, defaults);
      if (persist) {
        writeSharedDesignStorage(normalized, storageOptions);
        setPersisted(normalized);
      }
      if (!controlled) setInternal(normalized);
      onChange?.(normalized);
    },
    [controlled, defaults, onChange, persist, storageOptions],
  );

  const updateAppearance = React.useCallback(
    (patch: Partial<SharedDesignAppearance>) => {
      applyAppearance(
        normalizeSharedAppearance(
          {
            ...current,
            ...(patch ?? {}),
          },
          current,
        ),
      );
    },
    [applyAppearance, current],
  );

  const setAppearance = React.useCallback(
    (next: Partial<SharedDesignAppearance>) => {
      applyAppearance(
        normalizeSharedAppearance(
          {
            ...current,
            ...(next ?? {}),
          },
          current,
        ),
      );
    },
    [applyAppearance, current],
  );

  const resetAppearance = React.useCallback(() => {
    if (persist) clearSharedDesignStorage(storageOptions);
    setPersisted({});
    if (!controlled) setInternal(null);
    onChange?.(defaults);
  }, [controlled, defaults, onChange, persist, storageOptions]);

  // System preferences start at their deterministic SSR values and update in
  // effects, keeping server and first client markup identical.
  const [systemPrefersDark, setSystemPrefersDark] = React.useState(false);

  React.useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return;
    }
    let query: MediaQueryList;
    try {
      query = window.matchMedia("(prefers-color-scheme: dark)");
    } catch {
      return;
    }
    const update = () => setSystemPrefersDark(query.matches);
    update();
    if (typeof query.addEventListener === "function") {
      query.addEventListener("change", update);
      return () => query.removeEventListener("change", update);
    }
    query.addListener(update);
    return () => query.removeListener(update);
  }, []);

  const resolvedTheme = resolveSharedTheme(current.theme, systemPrefersDark);

  const [systemPrefersReducedMotion, setSystemPrefersReducedMotion] =
    React.useState(false);

  React.useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return;
    }
    let query: MediaQueryList;
    try {
      query = window.matchMedia("(prefers-reduced-motion: reduce)");
    } catch {
      return;
    }
    const update = () => setSystemPrefersReducedMotion(query.matches);
    update();
    if (typeof query.addEventListener === "function") {
      query.addEventListener("change", update);
      return () => query.removeEventListener("change", update);
    }
    query.addListener(update);
    return () => query.removeListener(update);
  }, []);

  const effectiveMotion = resolveSharedDesignMotion(
    current.motion,
    systemPrefersReducedMotion,
  );
  const effectiveAppearance = React.useMemo<SharedDesignAppearance>(
    () => ({ ...current, motion: effectiveMotion }),
    [current, effectiveMotion],
  );

  const [ownerId] = React.useState(() => Symbol("shared-design-provider"));
  const designRootRef = React.useRef<HTMLDivElement | null>(null);
  const currentRef = React.useRef(current);
  currentRef.current = effectiveAppearance;
  const resolvedThemeRef = React.useRef(resolvedTheme);
  resolvedThemeRef.current = resolvedTheme;
  const [portalContainer, setPortalContainer] = React.useState<HTMLElement | null>(
    null,
  );

  const buildPortalScope = (): SharedDesignPortalScope => {
    const root = designRootRef.current;
    const tenantAccent = root?.style?.getPropertyValue?.("--kt-accent")?.trim();
    const attributes = portalScopeAttributes(rest);
    if (root?.dataset?.tenantAccent) {
      attributes["data-tenant-accent"] = root.dataset.tenantAccent;
    }
    const portalStyle: Record<string, unknown> = {};
    if (style) {
      for (const [key, value] of Object.entries(style)) {
        if (value !== undefined && value !== null) portalStyle[key] = value;
      }
    }
    if (tenantAccent) portalStyle["--kt-accent"] = tenantAccent;
    return {
      className,
      style: portalStyle,
      attributes,
    };
  };

  React.useEffect(() => {
    const root = acquireSharedDesignPortal(
      ownerId,
      currentRef.current,
      resolvedThemeRef.current,
      buildPortalScope(),
    );
    setPortalContainer(root);
    return () => {
      releaseSharedDesignPortal(ownerId);
      setPortalContainer(null);
    };
    // ownerId is stable; scope updates are mirrored by the effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ownerId]);

  React.useEffect(() => {
    if (!portalContainer) return;
    acquireSharedDesignPortal(
      ownerId,
      effectiveAppearance,
      resolvedTheme,
      buildPortalScope(),
    );
  });

  const contextValue = React.useMemo<SharedDesignContextValue>(
    () => ({
      appearance: current,
      effectiveAppearance,
      resolvedTheme,
      portalContainer,
      defaults,
      updateAppearance,
      setAppearance,
      resetAppearance,
    }),
    [
      current,
      defaults,
      effectiveAppearance,
      portalContainer,
      resetAppearance,
      resolvedTheme,
      setAppearance,
      updateAppearance,
    ],
  );

  const designProviderProps = {
    ...rest,
    ref: designRootRef,
  } as React.ComponentProps<typeof design.DesignProvider>;

  return (
    <design.DesignProvider
      {...designProviderProps}
      portalContainer={portalContainer}
      floatingMode="fixed"
      tenantBrand={tenantBrand}
      mode={resolvedTheme}
      accent={current.accent}
      density={current.density}
      uiSize={current.uiSize}
      contentSize={current.contentSize}
      codeSize={current.codeSize}
      contrast={current.contrast}
      motion={effectiveAppearance.motion}
      className={className}
      style={style}
    >
      <DesignKitContext.Provider value={kit}>
        <SharedDesignContext.Provider value={contextValue}>
          {children}
        </SharedDesignContext.Provider>
      </DesignKitContext.Provider>
    </design.DesignProvider>
  );
}
