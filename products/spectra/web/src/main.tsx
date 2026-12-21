import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { App } from "./App";
import { SpectraProvider } from "./state/session";
import { WorkflowProvider } from "./state/workflow";
import "./console-fonts.css";
import "./styles.css";

const container = document.getElementById("root");
if (!container) throw new Error("Spectra web root element is missing");

createRoot(container).render(
  <StrictMode>
    <BrowserRouter>
      <SpectraProvider>
        <WorkflowProvider>
          <App />
        </WorkflowProvider>
      </SpectraProvider>
    </BrowserRouter>
  </StrictMode>,
);
