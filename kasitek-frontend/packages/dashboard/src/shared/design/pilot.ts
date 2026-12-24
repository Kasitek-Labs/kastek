/**
 * Build-time switch for the @kasitek/design shared-platform pilot.
 * Default off: no design provider or design screen is mounted unless enabled.
 */
export const designPilotEnabled =
  import.meta.env.VITE_RIPPLE_DESIGN_PILOT === "1";
