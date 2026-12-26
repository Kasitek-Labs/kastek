import { parseDesignPilotFlag } from "./pilot-flag";

/**
 * Build-time switches for the @kasitek/design shared-platform pilot.
 * Ripple and Vessel default on; an explicit `0`, `false` or `off` opts a
 * product out during the transition. No design provider or design screen is
 * mounted when disabled.
 */
export const designPilotEnabled = parseDesignPilotFlag(
  import.meta.env.VITE_RIPPLE_DESIGN_PILOT,
);
export const vesselDesignPilotEnabled = parseDesignPilotFlag(
  import.meta.env.VITE_VESSEL_DESIGN_PILOT,
);
