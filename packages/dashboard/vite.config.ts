import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath, URL } from "node:url";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  define: { __KASITEK_DEMO_LAB__: "false" },
  server: { host: "127.0.0.1", port: 3020, strictPort: true },
  preview: { host: "127.0.0.1", port: 3020, strictPort: true },
  build: { sourcemap: false },
});
