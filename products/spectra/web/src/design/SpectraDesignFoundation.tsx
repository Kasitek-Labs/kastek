import { useEffect, useMemo, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { ConfirmationProvider } from "@kasitek-labs/ui/confirmation-provider";
import { Toaster } from "@kasitek-labs/ui/sonner";
import { SharedDesignProvider } from "@kasitek-labs/ui/design-provider";
import {
  applySpectraDocumentSurface,
  isSpectraPublicSurfacePath,
  useSpectraAppearance,
} from "./appearance";

/**
 * Single design-system root for Spectra.
 *
 * Uses the current SharedDesignProvider props (`accent`, `theme`, `reduceMotion`)
 * until the additive shared provider/portal API is integrated by the parent.
 * Public landing/auth routes stay light and scoped; console defaults to dark
 * with namespaced system/light preference support in appearance.ts.
 */
export function SpectraDesignFoundation({ children }: { children: ReactNode }) {
  const location = useLocation();
  const appearance = useSpectraAppearance();
  const isPublicSurface = isSpectraPublicSurfacePath(location.pathname);
  const surface = isPublicSurface ? "public" : "console";
  const theme = isPublicSurface ? "light" : appearance.resolvedTheme;

  useEffect(() => {
    applySpectraDocumentSurface(surface, theme);
  }, [surface, theme]);

  const className = useMemo(
    () => [
      "spectra-console-root",
      surface === "public" ? "spectra-public-surface" : "spectra-console-surface",
      theme === "dark" ? "dark" : "",
    ].filter(Boolean).join(" "),
    [surface, theme],
  );

  return (
    <SharedDesignProvider
      accent="spectra"
      theme={theme}
      reduceMotion={appearance.reduceMotion}
      className={className}
    >
      <ConfirmationProvider>
        {children}
        <Toaster />
      </ConfirmationProvider>
    </SharedDesignProvider>
  );
}
