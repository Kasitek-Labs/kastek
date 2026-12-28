import { type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, MemoryRouter, Route, Routes } from "react-router-dom";
import { NexusLogin } from "../../../src/app/NexusAuth";
import { CloudProvider } from "../../../src/app/session";
import { DeploymentsPage } from "../../../src/features/DeploymentsPage";
import { HostsPage } from "../../../src/features/HostsPage";
import { SettingsPage } from "../../../src/features/SettingsPage";
import { UsagePage } from "../../../src/features/UsagePage";
import "../../../src/styles/nexus.css";
import "../../../src/styles/cloud.css";
import { FixtureFoundation } from "../foundation";

const params = new URLSearchParams(window.location.search);
const route = params.get("route");
const theme = params.get("theme") === "dark" ? "dark" : undefined;

const root = document.getElementById("root");
if (!root) throw new Error("Missing root");

function Router({ children }: { children: ReactNode }) {
  return route ? (
    <MemoryRouter initialEntries={[route]}>{children}</MemoryRouter>
  ) : (
    <BrowserRouter>{children}</BrowserRouter>
  );
}

createRoot(root).render(
  <Router>
    <FixtureFoundation theme={theme}>
      <CloudProvider>
        <Routes>
          <Route path="/login" element={<NexusLogin />} />
          <Route
            path="/settings/connections"
            element={
              <main className="page" style={{ padding: 24 }}>
                <HostsPage />
              </main>
            }
          />
          <Route
            path="/deployments"
            element={
              <main className="page" style={{ padding: 24 }}>
                <DeploymentsPage />
              </main>
            }
          />
          <Route
            path="/settings"
            element={
              <main className="page" style={{ padding: 24 }}>
                <SettingsPage />
              </main>
            }
          />
          <Route
            path="*"
            element={
              <main className="page" style={{ padding: 24 }}>
                <UsagePage />
              </main>
            }
          />
        </Routes>
      </CloudProvider>
    </FixtureFoundation>
  </Router>,
);
