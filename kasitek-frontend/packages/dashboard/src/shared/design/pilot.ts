import { parseDesignPilotFlag } from "./pilot-flag";

/**
 * Build-time switches for the @kasitek/design shared-platform pilot.
 * Ripple defaults on; an explicit `0`, `false` or `off` opts out during the
 * transition. Vessel remains opt-in with `1` until its separate default-on
 * change. No design provider or design screen is mounted when disabled.
 */
export const designPilotEnabled = parseDesignPilotFlag(
  import.meta.env.VITE_RIPPLE_DESIGN_PILOT,
);
export const vesselDesignPilotEnabled =
  import.meta.env.VITE_VESSEL_DESIGN_PILOT === "1";
