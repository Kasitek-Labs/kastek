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
import { DashboardHostProvider, type DashboardOptions } from "@/shared/host-options";
import { MarketingStoreProvider } from "@/shared/marketing/marketing-store";
import { DemoStoreProvider } from "@/shared/store/demo-store";
import { DashboardDesignProvider } from "@/shared/design/theme-bridge";
import { ThemeProvider } from "@/shared/theme";
import "./index.css";
import "./lab.css";
import "./shared/public/public-theme.css";
import "@/shared/agents/agents.css";

export type { DashboardProduct } from "@/app";
export type { DashboardOptions } from "@/shared/host-options";

export function DashboardContent({
  product,
  options,
}: {
  product?: DashboardProduct;
  options?: DashboardOptions;
}) {
  return (
    <DashboardHostProvider options={options}>
      <DashboardDesignProvider product={product ?? "demo"}>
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
      </DashboardDesignProvider>
    </DashboardHostProvider>
  );
}

export function DashboardRoot({
  product,
  options,
}: {
  product?: DashboardProduct;
  options?: DashboardOptions;
}) {
  return (
    <React.StrictMode>
      <BrowserRouter>
        <DashboardContent product={product} options={options} />
      </BrowserRouter>
    </React.StrictMode>
  );
}

export function mountDashboard(
  root: Element | null,
  product?: DashboardProduct,
  options?: DashboardOptions,
) {
  if (!root) throw new Error("Dashboard root element not found");
  ReactDOM.createRoot(root).render(<DashboardRoot product={product} options={options} />);
}
