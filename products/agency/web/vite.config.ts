import { defineConfig, loadEnv, type ProxyOptions } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath, URL } from "node:url";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const proxy: Record<string, ProxyOptions> = {
    "/api/tenant": {
      target: process.env.TENANT_BACKEND_URL || env.TENANT_BACKEND_URL || "http://127.0.0.1:8090",
      changeOrigin: true,
      rewrite: (path) => path.replace(/^\/api\/tenant(?=\/|\?|$)/, "") || "/",
      configure(proxy) {
        proxy.on("proxyReq", (proxyReq, req) => {
          if (req.headers.host) {
            proxyReq.setHeader("x-kasitek-tenant-host", req.headers.host);
            proxyReq.setHeader("x-forwarded-host", req.headers.host);
          }
          proxyReq.setHeader("x-forwarded-proto", "http");
        });
      },
    },
  };

  return {
    root: fileURLToPath(new URL(".", import.meta.url)),
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        "@kasitek-labs/dashboard/mount": fileURLToPath(
          new URL("../../../packages/dashboard/src/mount.tsx", import.meta.url),
        ),
        "@kasitek-labs/ui/button": fileURLToPath(
          new URL("../../../packages/ui/dist/button.js", import.meta.url),
        ),
        "@kasitek-labs/ui/dialog": fileURLToPath(
          new URL("../../../packages/ui/dist/dialog.js", import.meta.url),
        ),
        "@": fileURLToPath(new URL("../../../packages/dashboard/src", import.meta.url)),
      },
    },
    define: { __KASITEK_DEMO_LAB__: "false" },
    publicDir: fileURLToPath(new URL("../../../packages/dashboard/public", import.meta.url)),
    server: { host: "127.0.0.1", port: 3010, strictPort: true, proxy },
    preview: { host: "127.0.0.1", port: 3010, strictPort: true, proxy },
    build: { sourcemap: false },
  };
});
