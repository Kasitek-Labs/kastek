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

export const DesignPilotKitContext = createContext<DesignPilotKit | null>(null);

/** Returns the design component kit inside the pilot scope, or null otherwise. */
export function useDesignPilotKit(): DesignPilotKit | null {
  return useContext(DesignPilotKitContext);
}

export interface SharedDesignContextValue {
  appearance: SharedDesignAppearance;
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
