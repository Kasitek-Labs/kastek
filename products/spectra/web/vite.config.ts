import { readFileSync } from "node:fs";
import { join } from "node:path";
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const apiTarget = env.SPECTRA_API_PROXY_TARGET || "http://127.0.0.1:4180";
  const webPort = Number(env.SPECTRA_WEB_PORT || 3180);
  const certDir = env.SPECTRA_WEB_CERT_DIR || "";
  const https = certDir
    ? {
        cert: readFileSync(join(certDir, "cert.pem")),
        key: readFileSync(join(certDir, "key.pem")),
      }
    : undefined;
  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: { "@": new URL("./src", import.meta.url).pathname },
    },
    server: {
      host: "127.0.0.1",
      port: webPort,
      strictPort: true,
      ...(https ? { https } : {}),
      proxy: {
        "/api": { target: apiTarget, changeOrigin: false },
        "/health": { target: apiTarget, changeOrigin: false },
        "/.well-known/spectra-server-pairing": { target: apiTarget, changeOrigin: false },
      },
    },
    preview: { host: "127.0.0.1", port: webPort, strictPort: true },
  };
});
