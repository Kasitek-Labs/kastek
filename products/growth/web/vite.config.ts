import { defineConfig, loadEnv } from "vite";
import { reactRouter } from "@react-router/dev/vite";
import { fileURLToPath, URL } from "node:url";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  return {
    plugins: [reactRouter()],
    resolve: {
      alias: {
        "@kasitek-labs/dashboard/mount": fileURLToPath(
          new URL("../../../packages/dashboard/src/mount.tsx", import.meta.url),
        ),
        "@": fileURLToPath(new URL("../../../packages/dashboard/src", import.meta.url)),
      },
    },
    define: { __KASITEK_DEMO_LAB__: "false" },
    server: {
      port: 3000,
      host: "0.0.0.0",
      allowedHosts: ["dev-client.kasitek.co.za"],
      proxy: Object.fromEntries(
        ["/api", "/v1", "/mcp", "/.well-known/oauth-", "^/oauth/(authorize|register|token|revoke)(?:\\?|$)"].map(
          (path) => [
            path,
            {
              target: process.env.CORE_API_BASE_URL || env.CORE_API_BASE_URL || "http://localhost:4000",
              changeOrigin: false,
            },
          ],
        ),
      ),
    },
    build: { sourcemap: false },
  };
});
