import { createContext, useContext } from "react";
import type {
  SharedDesignAppearance,
  SharedResolvedTheme,
} from "./design-appearance.js";

// Type-only so legacy consumers never load the design runtime or styles.
export type DesignPilotKit = typeof import("@kasitek/design") &
  typeof import("@kasitek/design/shell") &
  typeof import("@kasitek/design/editor") &
  typeof import("@kasitek/design/table") &
  typeof import("@kasitek/design/brand");

/** Canonical name for the non-nullable design kit contract. */
export type DesignKit = DesignPilotKit;

/**
 * Canonical design kit context. Components migrating to the single canonical
 * renderer should read it through `useDesignKit()`.
 */
export const DesignKitContext = createContext<DesignKit | null>(null);

/**
 * Legacy nullable context export kept until dashboard direct consumers and
 * adapter fallback branches are migrated. It aliases `DesignKitContext`.
 */
export const DesignPilotKitContext = DesignKitContext;

/**
 * Returns the design kit for canonical single-renderer adapters. Throws when
 * called outside a provider so missing root ownership fails loudly instead of
 * silently rendering a legacy fallback.
 */
export function useDesignKit(): DesignKit {
  const kit = useContext(DesignKitContext);
  if (!kit) {
    throw new Error(
      "useDesignKit must be used within SharedDesignProvider or DesignKitContext.Provider",
    );
  }
  return kit;
}

/** Non-throwing optional access for transitional components. */
export function useOptionalDesignKit(): DesignKit | null {
  return useContext(DesignKitContext);
}

/**
 * Legacy nullable hook. Kept for existing adapters and consumers while they
 * migrate; new canonical adapters should use `useDesignKit()`.
 */
export function useDesignPilotKit(): DesignPilotKit | null {
  return useContext(DesignKitContext);
}

export interface SharedDesignContextValue {
  /** Requested appearance preference (motion may still be "system"). */
  appearance: SharedDesignAppearance;
  /** Appearance with system reduced motion resolved to "reduce" when active. */
  effectiveAppearance: SharedDesignAppearance;
  resolvedTheme: SharedResolvedTheme;
  portalContainer: HTMLElement | null;
  defaults: SharedDesignAppearance;
  updateAppearance: (patch: Partial<SharedDesignAppearance>) => void;
  setAppearance: (value: Partial<SharedDesignAppearance>) => void;
  resetAppearance: () => void;
}

export const SharedDesignContext =
  createContext<SharedDesignContextValue | null>(null);

/** Returns the active shared appearance/portal state, or null outside a provider. */
export function useSharedDesignContext(): SharedDesignContextValue | null {
  return useContext(SharedDesignContext);
}

/** Returns the provider-owned portal container for Radix/Sonner adapters. */
export function useSharedDesignPortalContainer(): HTMLElement | undefined {
  return useContext(SharedDesignContext)?.portalContainer ?? undefined;
}
