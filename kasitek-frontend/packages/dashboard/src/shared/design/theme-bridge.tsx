import "@kasitek/design/styles.css";
import { useEffect, type ReactNode } from "react";
import {
  Badge,
  Button,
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
  defaults,
  parseDateInput,
  toISODate,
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

type SavedBodyState = {
  mode: string | undefined;
  accent: string | undefined;
  motion: string | undefined;
  ui: string;
  content: string;
  code: string;
};

let portalMountCount = 0;
let previousBodyState: SavedBodyState | null = null;

function restoreDataset(body: HTMLElement, key: "mode" | "accent" | "motion", value: string | undefined) {
  if (value === undefined) delete body.dataset[key];
  else body.dataset[key] = value;
}

function restoreCssVar(body: HTMLElement, name: string, value: string) {
  if (value) body.style.setProperty(name, value);
  else body.style.removeProperty(name);
}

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
 * While mounted, the body also receives the `.kt-design` portal-root class,
 * matching mode/accent/motion attributes, and `--kt-ui`/`--kt-content`/`--kt-code`
 * defaults. Radix portals render into `document.body`, so this lets dialog/menu
 * portals inherit the design tokens, sizing, motion preference, and focus styling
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
    if (portalMountCount === 0) {
      previousBodyState = {
        mode: body.dataset.mode,
        accent: body.dataset.accent,
        motion: body.dataset.motion,
        ui: body.style.getPropertyValue("--kt-ui"),
        content: body.style.getPropertyValue("--kt-content"),
        code: body.style.getPropertyValue("--kt-code"),
      };
      body.classList.add("kt-design", "kasitek-design-pilot-portal-root");
      body.style.setProperty("--kt-ui", `${defaults.uiSize / 16}rem`);
      body.style.setProperty("--kt-content", `${defaults.contentSize / 16}rem`);
      body.style.setProperty("--kt-code", `${defaults.codeSize / 16}rem`);
    }
    portalMountCount += 1;
    return () => {
      portalMountCount = Math.max(0, portalMountCount - 1);
      if (portalMountCount === 0) {
        body.classList.remove("kt-design", "kasitek-design-pilot-portal-root");
        const saved = previousBodyState;
        previousBodyState = null;
        if (saved) {
          restoreDataset(body, "mode", saved.mode);
          restoreDataset(body, "accent", saved.accent);
          restoreDataset(body, "motion", saved.motion);
          restoreCssVar(body, "--kt-ui", saved.ui);
          restoreCssVar(body, "--kt-content", saved.content);
          restoreCssVar(body, "--kt-code", saved.code);
        }
      }
    };
  }, []);

  useEffect(() => {
    const body = document.body;
    body.dataset.mode = theme;
    body.dataset.accent = accent;
    if (reduceMotion) body.dataset.motion = "reduce";
    else delete body.dataset.motion;
  }, [accent, reduceMotion, theme]);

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
