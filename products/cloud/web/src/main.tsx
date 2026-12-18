import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { CloudProvider } from "./app/session";
import { CloudApp } from "./app/CloudApp";
import "@kasitek/agents-ui/styles.css";
import "./styles/cloud.css";

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root element");

createRoot(root).render(
  <StrictMode>
    <BrowserRouter>
      <CloudProvider>
        <CloudApp />
      </CloudProvider>
    </BrowserRouter>
  </StrictMode>,
);
