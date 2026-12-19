import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const apiTarget = env.SPECTRA_API_PROXY_TARGET || "http://127.0.0.1:4180";
  return {
    plugins: [react()],
    resolve: {
      alias: { "@": new URL("./src", import.meta.url).pathname },
    },
    server: {
      host: "127.0.0.1",
      port: 3180,
      strictPort: true,
      proxy: {
        "/api": { target: apiTarget, changeOrigin: false },
        "/health": { target: apiTarget, changeOrigin: false },
      },
    },
    preview: { host: "127.0.0.1", port: 3180, strictPort: true },
  };
});
