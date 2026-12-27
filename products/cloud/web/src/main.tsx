import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import "./styles/nexus.css";
import "./styles/cloud.css";
import "./nexus-ui/styles/playground-chat.css";
import {
  CloudProvider,
  NexusDesignFoundation,
  bootstrapNexusAppearance,
} from "./app/session";
import { CloudApp } from "./app/CloudApp";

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
