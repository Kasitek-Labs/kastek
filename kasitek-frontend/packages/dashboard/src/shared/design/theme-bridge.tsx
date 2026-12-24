import "@kasitek/design/styles.css";
import type { ReactNode } from "react";
import { DesignProvider } from "@kasitek/design";
import { useTheme } from "@/shared/theme";
import "./pilot-theme.css";

type DesignPilotProduct = "growth" | "agency" | "demo";

const PRODUCT_ACCENTS = {
  growth: "ripple",
  agency: "vessel",
  demo: "teal",
} as const satisfies Record<DesignPilotProduct, "ripple" | "vessel" | "teal">;

/**
 * Bridges the dashboard's existing ThemeProvider into @kasitek/design.
 *
 * The `kasitek-lab-*` storage keys remain the source of truth and are only read
 * through useTheme(); this component never writes or migrates them. Inside the
 * design scope the product accent applies (Ripple, Vessel, or the neutral Teal
 * for the demo host), while light/dark and reduced-motion follow the stored
 * user preferences. The dashboard has no density or size preference yet, so
 * design defaults are used.
 */
export function DashboardDesignProvider({
  product,
  children,
  className,
}: {
  product: DesignPilotProduct;
  children: ReactNode;
  className?: string;
}) {
  const { theme, reduceMotion } = useTheme();

  return (
    <DesignProvider
      mode={theme}
      accent={PRODUCT_ACCENTS[product]}
      motion={reduceMotion ? "reduce" : "system"}
      className={className}
    >
      {children}
    </DesignProvider>
  );
}
