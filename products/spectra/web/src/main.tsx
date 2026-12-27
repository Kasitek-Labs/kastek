import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { App } from "./App";
import { SpectraProvider } from "./state/session";
import { WorkflowProvider } from "./state/workflow";
import { bootstrapSpectraAppearance } from "./design/appearance";
import { SpectraDesignFoundation } from "./design/SpectraDesignFoundation";
import "./design/console.css";

bootstrapSpectraAppearance();

const container = document.getElementById("root");
if (!container) throw new Error("Spectra web root element is missing");

createRoot(container).render(
  <StrictMode>
    <BrowserRouter>
      <SpectraProvider>
        <WorkflowProvider>
          <SpectraDesignFoundation>
            <App />
          </SpectraDesignFoundation>
        </WorkflowProvider>
      </SpectraProvider>
    </BrowserRouter>
  </StrictMode>,
);
