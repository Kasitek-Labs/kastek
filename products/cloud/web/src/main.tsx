import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import {
  CloudProvider,
  NexusDesignFoundation,
  bootstrapNexusAppearance,
} from "./app/session";
import { CloudApp } from "./app/CloudApp";
import "./styles/nexus.css";
import "./styles/cloud.css";

bootstrapNexusAppearance();

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root element");

createRoot(root).render(
  <StrictMode>
    <BrowserRouter>
      <NexusDesignFoundation>
        <CloudProvider>
          <CloudApp />
        </CloudProvider>
      </NexusDesignFoundation>
    </BrowserRouter>
  </StrictMode>,
);
