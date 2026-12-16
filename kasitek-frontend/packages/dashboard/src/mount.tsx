import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router";

import "@fontsource-variable/geist";
import "@fontsource-variable/geist-mono";

import { ConfirmationProvider } from "@kasitek-labs/ui/confirmation-provider";
import { Toaster } from "@kasitek-labs/ui/sonner";
import { TooltipProvider } from "@kasitek-labs/ui/tooltip";

import { App, type DashboardProduct } from "@/app";
import { CalendarStoreProvider } from "@/shared/calendar/calendar-store";
import { MarketingStoreProvider } from "@/shared/marketing/marketing-store";
import { DemoStoreProvider } from "@/shared/store/demo-store";
import { ThemeProvider } from "@/shared/theme";
import "./index.css";
import "./lab.css";

export type { DashboardProduct } from "@/app";

export function DashboardRoot({ product }: { product?: DashboardProduct }) {
  return (
    <React.StrictMode>
      <BrowserRouter>
        <ThemeProvider>
          <DemoStoreProvider>
            <MarketingStoreProvider>
              <CalendarStoreProvider>
                <TooltipProvider>
                  <ConfirmationProvider>
                    <App product={product} />
                    <Toaster position="bottom-center" />
                  </ConfirmationProvider>
                </TooltipProvider>
              </CalendarStoreProvider>
            </MarketingStoreProvider>
          </DemoStoreProvider>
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
