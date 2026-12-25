import "@kasitek/design/styles.css";
import { useEffect, type ReactNode } from "react";
import {
  Badge,
  Button,
  Card,
  Checkbox,
  DesignProvider,
  Drawer,
  EmptyState,
  Grid,
  Heading,
  Input,
  NativeSelect,
  PageHeader,
  SearchField,
  SegmentedControl,
  Stack,
  Tabs,
  Text,
} from "@kasitek/design";
import { useTheme } from "@/shared/theme";
import { DesignPilotKitContext, type DesignPilotKit } from "./pilot-kit";
import "./pilot-theme.css";

type DesignPilotProduct = "growth" | "agency" | "demo";

const PRODUCT_ACCENTS = {
  growth: "ripple",
  agency: "vessel",
  demo: "teal",
} as const satisfies Record<DesignPilotProduct, "ripple" | "vessel" | "teal">;

// Stable kit instance so pilot screens can read components from context without
// importing @kasitek/design into the main bundle.
const designPilotKit: DesignPilotKit = {
  Badge,
  Button,
  Card,
  Checkbox,
  Drawer,
  EmptyState,
  Grid,
  Heading,
  Input,
  NativeSelect,
  PageHeader,
  SearchField,
  SegmentedControl,
  Stack,
  Tabs,
  Text,
};

/**
 * Bridges the dashboard's existing ThemeProvider into @kasitek/design.
 *
 * The `kasitek-lab-*` storage keys remain the source of truth and are only read
 * through useTheme(); this component never writes or migrates them. Inside the
 * design scope the product accent applies (Ripple, Vessel, or the neutral Teal
 * for the demo host), while light/dark and reduced-motion follow the stored
 * user preferences. The dashboard has no density or size preference yet, so
 * design defaults are used.
 *
 * While mounted, the body also receives the `.kt-design` portal-root class and
 * matching mode/accent attributes. Radix portals render into `document.body`,
 * so this lets dialog/menu portals inherit the design tokens and focus styling
 * instead of falling back to the legacy root theme.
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
  const accent = PRODUCT_ACCENTS[product];

  useEffect(() => {
    const body = document.body;
    body.classList.add("kt-design", "kasitek-design-pilot-portal-root");
    return () => {
      body.classList.remove("kt-design", "kasitek-design-pilot-portal-root");
      delete body.dataset.mode;
      delete body.dataset.accent;
    };
  }, []);

  useEffect(() => {
    document.body.dataset.mode = theme;
    document.body.dataset.accent = accent;
  }, [accent, theme]);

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
