import { useEffect, type ReactNode } from "react";
import { SharedDesignProvider, defaults } from "@kasitek-labs/ui/design-provider";
import { ConfirmationProvider } from "@kasitek-labs/ui/confirmation-provider";
import { useTheme } from "@/shared/theme";
import "@kasitek-labs/ui/design.css";
import "./pilot-theme.css";
import "../shell/pilot-shell.css";
import "../shell/pilot-topbar.css";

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

const accents = { growth: "ripple", agency: "vessel", demo: "teal" } as const;

export function DashboardDesignProvider({ product, children, className }: {
  product: keyof typeof accents;
  children: ReactNode;
  className?: string;
}) {
  const { theme, reduceMotion } = useTheme();
  const accent = accents[product];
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
    <SharedDesignProvider accent={accent} theme={theme} reduceMotion={reduceMotion} className={className}>
      <ConfirmationProvider>{children}</ConfirmationProvider>
    </SharedDesignProvider>
  );
}
