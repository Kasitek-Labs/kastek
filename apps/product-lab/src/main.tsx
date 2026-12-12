import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router";

import "@fontsource-variable/geist";
import "@fontsource-variable/geist-mono";

import { ConfirmationProvider } from "@kasitek-labs/ui/confirmation-provider";
import { Toaster } from "@kasitek-labs/ui/sonner";
import { TooltipProvider } from "@kasitek-labs/ui/tooltip";

import { App } from "@/app";
import { CalendarStoreProvider } from "@/shared/calendar/calendar-store";
import { MarketingStoreProvider } from "@/shared/marketing/marketing-store";
import { DemoStoreProvider } from "@/shared/store/demo-store";
import { ThemeProvider } from "@/shared/theme";
import "./index.css";
import "./lab.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <BrowserRouter>
      <ThemeProvider>
        <DemoStoreProvider>
          <MarketingStoreProvider>
            <CalendarStoreProvider>
              <TooltipProvider>
                <ConfirmationProvider>
                  <App />
                  <Toaster position="bottom-center" />
                </ConfirmationProvider>
              </TooltipProvider>
            </CalendarStoreProvider>
          </MarketingStoreProvider>
        </DemoStoreProvider>
      </ThemeProvider>
    </BrowserRouter>
  </React.StrictMode>,
);
