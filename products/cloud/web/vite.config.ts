import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const apiTarget = env.CLOUD_API_PROXY_TARGET || "http://127.0.0.1:4160";
  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: { "@": new URL("./src", import.meta.url).pathname },
    },
    server: {
      host: "127.0.0.1",
      port: 3160,
      strictPort: true,
      proxy: {
        "/api": { target: apiTarget, changeOrigin: false },
        "/v1": { target: apiTarget, changeOrigin: false },
        "/health": { target: apiTarget, changeOrigin: false },
        "/.well-known/nexus": { target: apiTarget, changeOrigin: false },
      },
    },
    preview: { host: "127.0.0.1", port: 3160, strictPort: true },
  };
});
