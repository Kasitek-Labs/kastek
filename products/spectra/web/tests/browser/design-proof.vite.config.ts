import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const browserTestsDir = path.dirname(fileURLToPath(import.meta.url));
const webDir = path.resolve(browserTestsDir, "../..");
const repoRoot = path.resolve(webDir, "../../..");

/**
 * The shared CSS proof must exercise Spectra's real console stylesheet entry
 * (the layered file that imports Tailwind, @kasitek-labs/ui/theme.css and
 * @kasitek-labs/ui/design.css), not a product-local copy. Foundation owns the
 * entry filename, so discover it from source or accept an explicit override.
 */
function resolveConsoleStylesheet(): string {
  const explicit = process.env.SPECTRA_CONSOLE_CSS;
  if (explicit) {
    const resolved = path.resolve(webDir, explicit);
    if (!existsSync(resolved)) {
      throw new Error(`SPECTRA_CONSOLE_CSS does not exist: ${resolved}`);
    }
    return resolved;
  }
  const srcDir = path.join(webDir, "src");
  const legacy = new Set(["styles.css", "console-fonts.css", "landing.css", "spectra-auth.css", "landing-fonts.css"]);
  const candidates = readdirSync(srcDir)
    .filter((name) => name.endsWith(".css") && !legacy.has(name))
    .filter((name) => {
      const source = readFileSync(path.join(srcDir, name), "utf8");
      return source.includes("tailwindcss") && source.includes("@kasitek-labs/ui/design.css");
    })
    .sort();
  if (candidates.length === 1) return path.join(srcDir, candidates[0]!);
  throw new Error(
    candidates.length === 0
      ? "No Spectra layered console stylesheet found in src/ (expected a CSS entry importing tailwindcss and @kasitek-labs/ui/design.css). Set SPECTRA_CONSOLE_CSS if the entry lives elsewhere."
      : `Multiple Spectra console stylesheet candidates found (${candidates.join(", ")}). Set SPECTRA_CONSOLE_CSS to select the proof entry.`,
  );
}

const consoleCss = resolveConsoleStylesheet();
const fixturePort = Number(process.env.SPECTRA_DESIGN_PROOF_PORT ?? 3181);
const apiPort = Number(process.env.SPECTRA_TEST_API_PORT ?? 4180);
const fixtureOutDir = process.env.SPECTRA_DESIGN_PROOF_DIST || "/tmp/opencode/spectra-design-proof-fixture";

// Resolve sonner through @kasitek-labs/ui's installed dependency: Spectra does
// not declare sonner directly and the proof must not add product dependencies.
const uiSonner = path.resolve(repoRoot, "packages/ui/node_modules/sonner/dist/index.mjs");

export default defineConfig({
  root: browserTestsDir,
  plugins: [react(), tailwindcss()],
  resolve: {
    dedupe: ["react", "react-dom", "sonner"],
    alias: {
      "@design-proof-console.css": path.join(browserTestsDir, "design-proof.css"),
      sonner: uiSonner,
    },
  },
  build: {
    outDir: fixtureOutDir,
    emptyOutDir: true,
    rollupOptions: {
      input: path.resolve(browserTestsDir, "design-proof.html"),
    },
  },
  preview: {
    host: "127.0.0.1",
    port: fixturePort,
    strictPort: true,
    proxy: {
      "/api": { target: `http://127.0.0.1:${apiPort}`, changeOrigin: false },
    },
  },
});
