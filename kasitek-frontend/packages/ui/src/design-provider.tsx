import type { ReactNode } from "react";
import * as design from "@kasitek/design";
import { AppShell, Sidebar, WorkspaceSwitcher, ProductSwitcher, AccountMenu } from "@kasitek/design/shell";
import { DesignPilotKitContext, type DesignPilotKit } from "./pilot-kit.js";

const kit: DesignPilotKit = {
  ...design, AppShell, Sidebar, WorkspaceSwitcher, ProductSwitcher, AccountMenu,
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
    <design.DesignProvider
      mode={theme}
      accent={accent}
      motion={reduceMotion ? "reduce" : "system"}
      className={className}
    >
      <DesignPilotKitContext.Provider value={kit}>
        {children}
      </DesignPilotKitContext.Provider>
    </design.DesignProvider>
  );
}
