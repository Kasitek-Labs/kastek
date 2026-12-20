import { defineConfig } from "@playwright/test";
import { mkdirSync, mkdtempSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const webDir = path.dirname(fileURLToPath(import.meta.url));
const apiDir = path.resolve(webDir, "../api");
const artifactsDir = process.env.SPECTRA_BROWSER_ARTIFACTS || "/tmp/opencode/spectra-browser-artifacts";
const apiArtifactDir = mkdtempSync(path.join(path.dirname(artifactsDir), "spectra-browser-api-"));
mkdirSync(artifactsDir, { recursive: true });
mkdirSync(apiArtifactDir, { recursive: true });

const apiPort = 4180;
const webPort = 3180;
const baseURL = `http://127.0.0.1:${webPort}`;

export default defineConfig({
  testDir: path.join(webDir, "tests/browser"),
  outputDir: path.join(artifactsDir, "test-output"),
  timeout: 180_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL,
    headless: true,
    viewport: { width: 1360, height: 900 },
    acceptDownloads: true,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: [
    {
      command: "node --import tsx src/composition/server.ts",
      cwd: apiDir,
      url: `http://127.0.0.1:${apiPort}/health`,
      reuseExistingServer: false,
      timeout: 60_000,
      env: {
        NODE_ENV: "development",
        HOST: "127.0.0.1",
        PORT: String(apiPort),
        SPECTRA_AUTH_MODE: "development",
        SPECTRA_STORE: "memory",
        SPECTRA_SECRET_KEY: "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
        SPECTRA_ARTIFACT_DIR: apiArtifactDir,
        SPECTRA_ALLOW_HTTP_TARGETS: "true",
        SPECTRA_ALLOW_PRIVATE_TARGETS: "true",
        SPECTRA_EMBED_WORKER: "true",
      },
    },
    {
      command: "pnpm dev",
      cwd: webDir,
      url: baseURL,
      reuseExistingServer: false,
      timeout: 60_000,
      env: {
        SPECTRA_API_PROXY_TARGET: `http://127.0.0.1:${apiPort}`,
      },
    },
  ],
});
