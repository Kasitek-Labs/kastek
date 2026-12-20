import { defineConfig } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const webDir = path.dirname(fileURLToPath(import.meta.url));
const apiDir = path.resolve(webDir, "../api");
const artifactsDir = process.env.SPECTRA_BROWSER_ARTIFACTS || "/tmp/opencode/spectra-browser-artifacts";
mkdirSync(path.dirname(artifactsDir), { recursive: true });
const apiArtifactDir = mkdtempSync(path.join(path.dirname(artifactsDir), "spectra-browser-api-"));
const testCertDir = "/tmp/opencode/spectra-http-test/certs";
mkdirSync(artifactsDir, { recursive: true });
mkdirSync(apiArtifactDir, { recursive: true });
mkdirSync(testCertDir, { recursive: true });
const testCertPath = path.join(testCertDir, "cert.pem");
if (!existsSync(testCertPath) || !existsSync(path.join(testCertDir, "key.pem"))) {
  try {
    execFileSync(
      "openssl",
      [
        "req",
        "-x509",
        "-newkey",
        "rsa:2048",
        "-nodes",
        "-keyout",
        path.join(testCertDir, "key.pem"),
        "-out",
        testCertPath,
        "-days",
        "2",
        "-subj",
        "/CN=127.0.0.1",
        "-addext",
        "subjectAltName=IP:127.0.0.1,DNS:localhost",
      ],
      { stdio: "ignore" },
    );
  } catch {
    // OpenSSL may be unavailable; HTTPS tests skip themselves when the cert is absent.
  }
}

const apiPort = 4180;
const webPort = 3180;
const baseURL = `http://127.0.0.1:${webPort}`;

export default defineConfig({
  testDir: path.join(webDir, "tests/browser"),
  testIgnore: ["**/ory.spec.ts"],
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
        ...(existsSync(testCertPath) ? { NODE_EXTRA_CA_CERTS: testCertPath } : {}),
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
