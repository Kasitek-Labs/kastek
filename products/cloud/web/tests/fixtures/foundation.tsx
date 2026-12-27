import { useEffect, type ReactNode } from "react";
import { ConfirmationProvider } from "@kasitek-labs/ui/confirmation-provider";
import {
  SharedDesignProvider,
  useSharedDesignContext,
} from "@kasitek-labs/ui/design-provider";
import { Toaster } from "@kasitek-labs/ui/sonner";

/**
 * Test-fixture mirror of the production Nexus design foundation: one shared
 * provider, portal root, confirmation provider and toaster on the console
 * surface. Fixtures may pin the resolved theme through the URL.
 */
export function FixtureFoundation({
  theme,
  children,
}: {
  theme?: "light" | "dark";
  children: ReactNode;
}) {
  return (
    <SharedDesignProvider
      className="nexus-console-root"
      accent="nexus"
      defaultValue={theme ? { theme } : { theme: "system" }}
    >
      <FixtureSurface theme={theme}>{children}</FixtureSurface>
    </SharedDesignProvider>
  );
}

function FixtureSurface({
  theme,
  children,
}: {
  theme?: "light" | "dark";
  children: ReactNode;
}) {
  const shared = useSharedDesignContext();
  const resolved = theme ?? shared?.resolvedTheme ?? "light";

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.surface = "console";
    root.dataset.theme = resolved;
    root.classList.toggle("dark", resolved === "dark");
    root.style.colorScheme = resolved;
  }, [resolved]);

  return (
    <ConfirmationProvider>
      {children}
      <Toaster />
    </ConfirmationProvider>
  );
}
