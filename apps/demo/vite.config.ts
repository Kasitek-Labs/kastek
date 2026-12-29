import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath, URL } from "node:url";

export default defineConfig(({ mode }) => {
  const labMode = mode === "lab";
  const port = labMode ? 3033 : 3032;

  return {
    root: fileURLToPath(new URL(".", import.meta.url)),
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        "@kasitek-labs/dashboard/mount": fileURLToPath(
          new URL("../../packages/dashboard/src/mount.tsx", import.meta.url),
        ),
        "@": fileURLToPath(new URL("../../packages/dashboard/src", import.meta.url)),
      },
    },
    define: { __KASITEK_DEMO_LAB__: JSON.stringify(labMode) },
    publicDir: fileURLToPath(new URL("../../packages/dashboard/public", import.meta.url)),
    server: { host: "127.0.0.1", port, strictPort: true },
    preview: { host: "127.0.0.1", port, strictPort: true },
    build: { sourcemap: false },
  };
});
