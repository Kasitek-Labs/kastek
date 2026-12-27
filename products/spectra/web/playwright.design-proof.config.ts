import { defineConfig } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const webDir = path.dirname(fileURLToPath(import.meta.url));
const apiDir = path.resolve(webDir, "../api");
const artifactsDir = process.env.SPECTRA_BROWSER_ARTIFACTS || "/tmp/opencode/spectra-browser-artifacts";
mkdirSync(path.dirname(artifactsDir), { recursive: true });
const apiArtifactDir = mkdtempSync(path.join(path.dirname(artifactsDir), "spectra-design-proof-api-"));
const certDir = "/tmp/opencode/spectra-ory-test/certs";
mkdirSync(artifactsDir, { recursive: true });
mkdirSync(apiArtifactDir, { recursive: true });
mkdirSync(certDir, { recursive: true });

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
const fixturePort = Number(process.env.SPECTRA_DESIGN_PROOF_PORT ?? 3181);
const baseURL = `http://127.0.0.1:${webPort}`;
const fixtureUrl = `http://127.0.0.1:${fixturePort}/design-proof.html`;
const distIndex = path.join(webDir, "dist/index.html");
const fixtureDist = process.env.SPECTRA_DESIGN_PROOF_DIST || "/tmp/opencode/spectra-design-proof-fixture";
process.env.SPECTRA_TEST_WEB_ORIGIN = baseURL;
process.env.SPECTRA_DESIGN_PROOF_URL = fixtureUrl;

if (!existsSync(distIndex)) {
  throw new Error("Spectra production dist is missing. Run the bounded design-proof script (it builds before Playwright starts).");
}
if (!existsSync(path.join(fixtureDist, "design-proof.html"))) {
  throw new Error("Design proof fixture dist is missing. Run the bounded design-proof script (it builds the fixture before Playwright starts).");
}

export default defineConfig({
  testDir: path.join(webDir, "tests/browser"),
  testMatch: ["design-proof.spec.ts", "typography.spec.ts"],
  outputDir: path.join(artifactsDir, "design-proof-test-output"),
  timeout: 180_000,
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
    acceptDownloads: true,
    serviceWorkers: "block",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: { browserName: "chromium" },
    },
  ],
  webServer: [
    {
      command: "node --import tsx tests/browser/ory-test-server.ts",
      cwd: webDir,
      url: "https://127.0.0.1:4443/ory/.well-known/openid-configuration",
      ignoreHTTPSErrors: true,
      reuseExistingServer: false,
      timeout: 60_000,
    },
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
        SPECTRA_ALLOW_HTTP_TARGETS: "true",
        SPECTRA_ALLOW_PRIVATE_TARGETS: "true",
        SPECTRA_EMBED_WORKER: "true",
        SPECTRA_ORY_ISSUER: "https://127.0.0.1:4443/ory",
        SPECTRA_ORY_CLIENT_ID: "spectra-browser",
        SPECTRA_ORY_CLIENT_SECRET: "spectra-browser-secret",
        SPECTRA_ORY_REDIRECT_URI: `${baseURL}/api/auth/callback`,
        NODE_EXTRA_CA_CERTS: path.join(certDir, "cert.pem"),
      },
    },
    {
      command: "pnpm exec vite preview --config tests/browser/design-proof.preview.config.ts",
      cwd: webDir,
      url: baseURL,
      reuseExistingServer: false,
      timeout: 60_000,
      env: {
        SPECTRA_TEST_API_PORT: String(apiPort),
        SPECTRA_TEST_WEB_PORT: String(webPort),
      },
    },
    {
      command: "pnpm exec vite preview --config tests/browser/design-proof.vite.config.ts",
      cwd: webDir,
      url: fixtureUrl,
      reuseExistingServer: false,
      timeout: 60_000,
      env: {
        SPECTRA_DESIGN_PROOF_PORT: String(fixturePort),
        SPECTRA_DESIGN_PROOF_DIST: fixtureDist,
        SPECTRA_TEST_API_PORT: String(apiPort),
        ...(process.env.SPECTRA_CONSOLE_CSS ? { SPECTRA_CONSOLE_CSS: process.env.SPECTRA_CONSOLE_CSS } : {}),
      },
    },
  ],
});
