import type { ReactNode } from "react";
import * as design from "@kasitek/design";
import { DesignPilotKitContext } from "./pilot-kit.js";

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
      <DesignPilotKitContext.Provider value={design}>
        {children}
      </DesignPilotKitContext.Provider>
    </design.DesignProvider>
  );
}
