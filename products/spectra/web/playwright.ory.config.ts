import { defineConfig } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const webDir = path.dirname(fileURLToPath(import.meta.url));
const apiDir = path.resolve(webDir, "../api");
const artifactsDir = process.env.SPECTRA_BROWSER_ARTIFACTS || "/tmp/opencode/spectra-browser-artifacts";
mkdirSync(path.dirname(artifactsDir), { recursive: true });
const apiArtifactDir = mkdtempSync(path.join(path.dirname(artifactsDir), "spectra-ory-api-"));
const certDir = "/tmp/opencode/spectra-ory-test/certs";
mkdirSync(artifactsDir, { recursive: true });
mkdirSync(apiArtifactDir, { recursive: true });
mkdirSync(certDir, { recursive: true });
// Generate once: Playwright may evaluate this config in more than one process,
// and overwriting the cert after the API process starts would break its CA trust.
if (!existsSync(path.join(certDir, "cert.pem")) || !existsSync(path.join(certDir, "key.pem"))) {
  execFileSync(
    "openssl",
    [
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-keyout",
      path.join(certDir, "key.pem"),
      "-out",
      path.join(certDir, "cert.pem"),
      "-days",
      "2",
      "-subj",
      "/CN=127.0.0.1",
      "-addext",
      "subjectAltName=IP:127.0.0.1,DNS:localhost",
    ],
    { stdio: "ignore" },
  );
}

const apiPort = Number(process.env.SPECTRA_TEST_API_PORT ?? 4180);
const webPort = Number(process.env.SPECTRA_TEST_WEB_PORT ?? 3180);
const baseURL = `https://127.0.0.1:${webPort}`;
process.env.SPECTRA_TEST_WEB_ORIGIN = baseURL;

export default defineConfig({
  testDir: path.join(webDir, "tests/browser"),
  testMatch: ["ory.spec.ts"],
  outputDir: path.join(artifactsDir, "ory-test-output"),
  timeout: 120_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL,
    headless: true,
    ignoreHTTPSErrors: true,
    viewport: { width: 1360, height: 900 },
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
        SPECTRA_PAIRING_ISSUER: baseURL,
        SPECTRA_STORE: "memory",
        SPECTRA_FRONTEND_URL: baseURL,
        SPECTRA_SESSION_SECRET: "ory-browser-session-secret-value-long-enough-1234",
        SPECTRA_SECRET_KEY: "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
        SPECTRA_ARTIFACT_DIR: apiArtifactDir,
        SPECTRA_ORY_ISSUER: "https://127.0.0.1:4443/ory",
        SPECTRA_ORY_CLIENT_ID: "spectra-browser",
        SPECTRA_ORY_CLIENT_SECRET: "spectra-browser-secret",
        SPECTRA_ORY_REDIRECT_URI: `${baseURL}/api/auth/callback`,
        SPECTRA_CORE_API_URL: "https://127.0.0.1:4443/core",
        SPECTRA_CORE_SERVICE_TOKEN: "browser-core-service-token",
        NODE_EXTRA_CA_CERTS: path.join(certDir, "cert.pem"),
        SPECTRA_EMBED_WORKER: "true",
      },
    },
    {
      command: "pnpm dev",
      cwd: webDir,
      url: baseURL,
      ignoreHTTPSErrors: true,
      reuseExistingServer: false,
      timeout: 60_000,
      env: {
        SPECTRA_API_PROXY_TARGET: `http://127.0.0.1:${apiPort}`,
        SPECTRA_WEB_PORT: String(webPort),
        SPECTRA_WEB_CERT_DIR: certDir,
      },
    },
  ],
});
