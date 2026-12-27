import { useEffect, type ReactNode } from "react";
import { Outlet } from "react-router";
import "@fontsource-variable/geist";
import "@fontsource-variable/geist-mono";
import "./globals.css";
import { ConfirmationProvider } from "@kasitek-labs/ui/confirmation-provider";
import {
  SharedDesignProvider,
  useSharedDesignContext,
} from "@kasitek-labs/ui/design-provider";
import { Toaster } from "@kasitek-labs/ui/sonner";
import {
  PUBLIC_APPEARANCE_STORAGE_NAMESPACE,
  PUBLIC_DEFAULT_APPEARANCE,
  applyPublicDocumentAppearance,
  migrateLegacyPublicAppearance,
} from "../lib/public-appearance";

if (typeof window !== "undefined") {
  migrateLegacyPublicAppearance();
}

function PublicDocumentAppearance({ children }: { children: ReactNode }) {
  const shared = useSharedDesignContext();
  const resolvedTheme = shared?.resolvedTheme ?? "light";
  const effectiveAppearance =
    shared?.effectiveAppearance ?? PUBLIC_DEFAULT_APPEARANCE;

  useEffect(() => {
    applyPublicDocumentAppearance(effectiveAppearance, resolvedTheme);
  }, [effectiveAppearance, resolvedTheme]);

  return <>{children}</>;
}

export default function PublicHost() {
  return (
    <SharedDesignProvider
      defaultValue={PUBLIC_DEFAULT_APPEARANCE}
      persist
      storageNamespace={PUBLIC_APPEARANCE_STORAGE_NAMESPACE}
      className="kasitek-design-public"
    >
      <PublicDocumentAppearance>
        <ConfirmationProvider>
          <Outlet />
          <Toaster />
        </ConfirmationProvider>
      </PublicDocumentAppearance>
    </SharedDesignProvider>
  );
}
