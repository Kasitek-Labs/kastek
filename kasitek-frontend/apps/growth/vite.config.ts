import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath, URL } from "node:url";

export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@kasitek/product-lab/mount": fileURLToPath(
        new URL("../../packages/dashboard/src/mount.tsx", import.meta.url),
      ),
      "@": fileURLToPath(new URL("../../packages/dashboard/src", import.meta.url)),
    },
  },
  define: { __KASITEK_DEMO_LAB__: "false" },
  publicDir: fileURLToPath(new URL("../../packages/dashboard/public", import.meta.url)),
  server: { host: "127.0.0.1", port: 3030, strictPort: true },
  preview: { host: "127.0.0.1", port: 3030, strictPort: true },
  build: { sourcemap: false },
});
