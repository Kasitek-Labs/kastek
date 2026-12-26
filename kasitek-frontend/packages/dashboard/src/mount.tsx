import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router";

import "@fontsource-variable/geist";
import "@fontsource-variable/geist-mono";

import { ConfirmationProvider } from "@kasitek-labs/ui/confirmation-provider";
import { Toaster } from "@kasitek-labs/ui/sonner";
import { TooltipProvider } from "@kasitek-labs/ui/tooltip";

import { App, type DashboardProduct } from "@/app";
import { RealAuthProvider } from "@/shared/auth/real-auth";
import { AgentsStoreProvider } from "@/shared/agents/agents-store";
import { CalendarStoreProvider } from "@/shared/calendar/calendar-store";
import { MarketingStoreProvider } from "@/shared/marketing/marketing-store";
import { DemoStoreProvider } from "@/shared/store/demo-store";
import { ThemeProvider } from "@/shared/theme";
import "./index.css";
import "./lab.css";
import "./shared/public/public-theme.css";
import "@/shared/agents/agents.css";

export type { DashboardProduct } from "@/app";

export function DashboardRoot({ product }: { product?: DashboardProduct }) {
  return (
    <React.StrictMode>
      <BrowserRouter>
        <ThemeProvider>
          <RealAuthProvider product={product ?? "demo"}>
            <DemoStoreProvider>
              <MarketingStoreProvider>
                <AgentsStoreProvider>
                  <CalendarStoreProvider>
                    <TooltipProvider>
                      <ConfirmationProvider>
                        <App product={product} />
                        <Toaster position="bottom-center" />
                      </ConfirmationProvider>
                    </TooltipProvider>
                  </CalendarStoreProvider>
                </AgentsStoreProvider>
              </MarketingStoreProvider>
            </DemoStoreProvider>
          </RealAuthProvider>
        </ThemeProvider>
      </BrowserRouter>
    </React.StrictMode>
  );
}

export function mountDashboard(
  root: Element | null,
  product?: DashboardProduct,
) {
  if (!root) throw new Error("Dashboard root element not found");
  ReactDOM.createRoot(root).render(<DashboardRoot product={product} />);
}
