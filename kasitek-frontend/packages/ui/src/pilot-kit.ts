import { createContext, useContext } from "react";

type DesignModule = typeof import("@kasitek/design");

/**
 * The subset of @kasitek/design components available to pilot surfaces.
 *
 * Screens read this from context instead of importing @kasitek/design directly,
 * so the design package and its CSS never enter the bundle unless the pilot flag
 * is on and SharedDesignProvider has loaded the theme bridge.
 */
export type DesignPilotKit = Pick<
  DesignModule,
  | "Badge"
  | "Button"
  | "Input"
  | "Textarea"
  | "Callout"
  | "Card"
  | "Checkbox"
  | "DateRangePicker"
  | "Drawer"
  | "EmptyState"
  | "Grid"
  | "SearchField"
  | "SegmentedControl"
  | "Select"
  | "Tabs"
  | "Text"
  | "parseDateInput"
  | "toISODate"
>;

export const DesignPilotKitContext = createContext<DesignPilotKit | null>(null);

/** Returns the design component kit inside the pilot scope, or null otherwise. */
export function useDesignPilotKit(): DesignPilotKit | null {
  return useContext(DesignPilotKitContext);
}
