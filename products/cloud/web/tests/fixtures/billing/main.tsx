import { createRoot } from "react-dom/client";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { CloudProvider } from "../../../src/app/session";
import { UsagePage } from "../../../src/features/UsagePage";
import "../../../src/styles/cloud.css";

const root = document.getElementById("root");
if (!root) throw new Error("Missing root");

createRoot(root).render(
  <BrowserRouter>
    <CloudProvider>
      <main className="page" style={{ padding: 24 }}>
        <Routes>
          <Route path="*" element={<UsagePage />} />
        </Routes>
      </main>
    </CloudProvider>
  </BrowserRouter>,
);
