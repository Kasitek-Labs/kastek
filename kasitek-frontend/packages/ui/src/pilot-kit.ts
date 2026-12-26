import { createContext, useContext } from "react";

// Type-only so legacy consumers never load the design runtime or styles.
export type DesignPilotKit = typeof import("@kasitek/design");

export const DesignPilotKitContext = createContext<DesignPilotKit | null>(null);

/** Returns the design component kit inside the pilot scope, or null otherwise. */
export function useDesignPilotKit(): DesignPilotKit | null {
  return useContext(DesignPilotKitContext);
}
