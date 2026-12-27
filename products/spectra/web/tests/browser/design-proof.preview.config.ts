import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const webDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const apiPort = Number(process.env.SPECTRA_TEST_API_PORT ?? 4180);
const webPort = Number(process.env.SPECTRA_TEST_WEB_PORT ?? 3180);

// Serve the fresh production build exactly as dist/ with the same SPA fallback
// and local API proxy routes as the Vite dev server. Preview-only harness; it
// does not alter the product Vite config or Vercel hosting configuration.
export default defineConfig({
  root: webDir,
  preview: {
    host: "127.0.0.1",
    port: webPort,
    strictPort: true,
    proxy: {
      "/api": { target: `http://127.0.0.1:${apiPort}`, changeOrigin: false },
      "/health": { target: `http://127.0.0.1:${apiPort}`, changeOrigin: false },
      "/.well-known/spectra-server-pairing": { target: `http://127.0.0.1:${apiPort}`, changeOrigin: false },
    },
  },
});
