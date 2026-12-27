import React, { useEffect } from "react";
import ReactDOM from "react-dom/client";
import { RouterProvider } from "react-router-dom";
import "@fontsource/geist/latin-400.css";
import "@fontsource/geist/latin-500.css";
import "@fontsource/geist/latin-600.css";
import "@fontsource/geist-mono/latin-400.css";
import "./styles/app.css";
import {
  SharedDesignProvider,
  useSharedDesignContext,
} from "@kasitek-labs/ui/design-provider";
import {
  AGENTS_APPEARANCE_STORAGE_NAMESPACE,
  AGENTS_DEFAULT_APPEARANCE,
  applyAgentsDocumentAppearance,
  bootstrapAgentsAppearance,
} from "./lib/appearance-contract";
import { ConfirmationProvider } from "./components/ui/confirmation-provider";
import { Toaster } from "./components/ui/sonner";
import { router } from "./routes/router";

function AgentsDocumentAppearance({ children }: { children: React.ReactNode }) {
  const shared = useSharedDesignContext();
  const resolvedTheme = shared?.resolvedTheme ?? "light";
  const effectiveAppearance =
    shared?.effectiveAppearance ?? AGENTS_DEFAULT_APPEARANCE;

  useEffect(() => {
    applyAgentsDocumentAppearance(effectiveAppearance, resolvedTheme);
  }, [effectiveAppearance, resolvedTheme]);

  return <>{children}</>;
}

bootstrapAgentsAppearance();

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <SharedDesignProvider
      defaultValue={AGENTS_DEFAULT_APPEARANCE}
      persist
      storageNamespace={AGENTS_APPEARANCE_STORAGE_NAMESPACE}
      className="agents-root"
    >
      <AgentsDocumentAppearance>
        <ConfirmationProvider>
          <RouterProvider router={router} />
          <Toaster />
        </ConfirmationProvider>
      </AgentsDocumentAppearance>
    </SharedDesignProvider>
  </React.StrictMode>,
);
