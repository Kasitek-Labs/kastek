import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "../../src/design/console.css";
import { SpectraCssProof, type SpectraProofAccent } from "./css-proof";

const params = new URLSearchParams(window.location.search);
const theme = params.get("theme") === "light" ? "light" : "dark";
const accentParam = params.get("accent");
const accents: readonly SpectraProofAccent[] = ["ripple", "vessel", "teal", "nexus", "spectra"];
const accent: SpectraProofAccent = accents.includes(accentParam as SpectraProofAccent)
  ? (accentParam as SpectraProofAccent)
  : "spectra";
const openPortals = params.get("portals") === "1";

document.documentElement.dataset.surface = "console";
document.documentElement.dataset.theme = theme;
document.documentElement.classList.toggle("dark", theme === "dark");
document.documentElement.style.colorScheme = theme;

const container = document.getElementById("root");
if (!container) throw new Error("Spectra CSS proof root element is missing");

createRoot(container).render(
  <StrictMode>
    <SpectraCssProof theme={theme} accent={accent} openPortals={openPortals} />
  </StrictMode>,
);
