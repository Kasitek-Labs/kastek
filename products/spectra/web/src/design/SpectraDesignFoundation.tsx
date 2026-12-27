import { useEffect, useMemo, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { ConfirmationProvider } from "@kasitek-labs/ui/confirmation-provider";
import { Toaster } from "@kasitek-labs/ui/sonner";
import {
  SharedDesignProvider,
  useSharedDesignContext,
} from "@kasitek-labs/ui/design-provider";
import {
  SPECTRA_APPEARANCE_STORAGE_NAMESPACE,
  SPECTRA_DEFAULT_APPEARANCE,
  applySpectraDocumentSurface,
  isSpectraPublicSurfacePath,
  type SpectraSurface,
} from "./appearance";

function SpectraDocumentSurface({
  surface,
  children,
}: {
  surface: SpectraSurface;
  children: ReactNode;
}) {
  const shared = useSharedDesignContext();
  const theme = surface === "public" ? "light" : (shared?.resolvedTheme ?? "dark");

  useEffect(() => {
    applySpectraDocumentSurface(surface, theme);
  }, [surface, theme]);

  return (
    <ConfirmationProvider>
      {children}
      <Toaster />
    </ConfirmationProvider>
  );
}

/**
 * Single design-system root for Spectra.
 *
 * One SharedDesignProvider owns the console appearance state, persistence and
 * provider-owned portal root. Spectra defaults to the dark console with the
 * shared spectra accent; persisted system/light/density/size/contrast/motion
 * preferences are read synchronously before first paint. Public landing/auth
 * routes stay an approved light scoped surface without remounting the provider.
 */
export function SpectraDesignFoundation({ children }: { children: ReactNode }) {
  const location = useLocation();
  const surface: SpectraSurface = isSpectraPublicSurfacePath(location.pathname)
    ? "public"
    : "console";
  const className = useMemo(
    () =>
      [
        "spectra-console-root",
        surface === "public"
          ? "spectra-public-surface"
          : "spectra-console-surface",
      ].join(" "),
    [surface],
  );

  return (
    <SharedDesignProvider
      defaultValue={SPECTRA_DEFAULT_APPEARANCE}
      persist
      storageNamespace={SPECTRA_APPEARANCE_STORAGE_NAMESPACE}
      className={className}
    >
      <SpectraDocumentSurface surface={surface}>
        {children}
      </SpectraDocumentSurface>
    </SharedDesignProvider>
  );
}
