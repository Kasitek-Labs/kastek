import { type ReactNode } from "react";
import {
  Badge,
  Button,
  Input,
  Textarea,
  Callout,
  Card,
  Checkbox,
  DateRangePicker,
  DesignProvider,
  Drawer,
  EmptyState,
  Grid,
  SearchField,
  SegmentedControl,
  Select,
  Tabs,
  Text,

  parseDateInput,
  toISODate,
} from "@kasitek/design";
import { DesignPilotKitContext, type DesignPilotKit } from "./pilot-kit.js";

// Stable kit instance so pilot screens can read components from context without
// importing @kasitek/design into the main bundle.
const designPilotKit: DesignPilotKit = {
  Badge,
  Button,
  Input,
  Textarea,
  Callout,
  Card,
  Checkbox,
  DateRangePicker,
  Drawer,
  EmptyState,
  Grid,
  SearchField,
  SegmentedControl,
  Select,
  Tabs,
  Text,
  parseDateInput,
  toISODate,
};

export { defaults } from "@kasitek/design";

export function SharedDesignProvider({
  accent, theme, reduceMotion = false, children, className,
}: {
  accent: "ripple" | "vessel" | "teal" | "nexus" | "spectra";
  theme: "light" | "dark";
  reduceMotion?: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <DesignProvider
      mode={theme}
      accent={accent}
      motion={reduceMotion ? "reduce" : "system"}
      className={className}
    >
      <DesignPilotKitContext.Provider value={designPilotKit}>
        {children}
      </DesignPilotKitContext.Provider>
    </DesignProvider>
  );
}
