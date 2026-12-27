import { createRoot } from "react-dom/client";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { CloudProvider } from "../../../src/app/session";
import { DeploymentsPage } from "../../../src/features/DeploymentsPage";
import { HostsPage } from "../../../src/features/HostsPage";
import { UsagePage } from "../../../src/features/UsagePage";
import "../../../src/styles/nexus.css";
import "../../../src/styles/cloud.css";
import { FixtureFoundation } from "../foundation";

const params = new URLSearchParams(window.location.search);
const route = params.get("route");
const theme = params.get("theme") === "dark" ? "dark" : undefined;

const root = document.getElementById("root");
if (!root) throw new Error("Missing root");

createRoot(root).render(
  <BrowserRouter>
    <FixtureFoundation theme={theme}>
      <CloudProvider>
        <main className="page" style={{ padding: 24 }}>
          <Routes>
            <Route
              path="*"
              element={
                route === "/settings/connections" ? (
                  <HostsPage />
                ) : route === "/deployments" ? (
                  <DeploymentsPage />
                ) : (
                  <UsagePage />
                )
              }
            />
          </Routes>
        </main>
      </CloudProvider>
    </FixtureFoundation>
  </BrowserRouter>,
);
