import { defineConfig, loadEnv, type ProxyOptions } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath, URL } from "node:url";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const target =
    process.env.CORE_API_BASE_URL || env.CORE_API_BASE_URL || "http://127.0.0.1:4000";
  const proxy = Object.fromEntries(
    ["/api", "/v1", "/mcp", "/.well-known/oauth-", "^/oauth/(authorize|register|token|revoke)(?:\\?|$)"].map(
      (path) => [path, { target, changeOrigin: false } satisfies ProxyOptions],
    ),
  );

  return {
    root: fileURLToPath(new URL(".", import.meta.url)),
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        "@kasitek/product-lab/mount": fileURLToPath(
          new URL("../../../packages/dashboard/src/mount.tsx", import.meta.url),
        ),
        "@": fileURLToPath(new URL("../../../packages/dashboard/src", import.meta.url)),
      },
    },
    define: { __KASITEK_DEMO_LAB__: "false" },
    publicDir: fileURLToPath(new URL("../../../packages/dashboard/public", import.meta.url)),
    server: { host: "127.0.0.1", port: 3030, strictPort: true, proxy },
    preview: { host: "127.0.0.1", port: 3030, strictPort: true, proxy },
    build: { sourcemap: false },
  };
});
