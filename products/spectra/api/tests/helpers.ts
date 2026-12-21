import { createHmac } from "node:crypto";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import { loadSpectraConfig, type SpectraConfig } from "../src/config.js";
import { buildSpectraApp } from "../src/app.js";
import { FileEvidenceStore } from "../src/evidence.js";
import { MemorySpectraStore } from "../src/store/memory.js";
import type { SpectraStore } from "../src/store/types.js";

export const TEST_SECRET_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
export const TEST_SESSION_SECRET = "session-secret-value-that-is-long-enough-1234";
export const TEST_FRONTEND_URL = "https://spectra.example.test";
export const TEST_ORY_ISSUER = "https://ory.example.test";
export const TEST_ORY_CLIENT_ID = "spectra";
export const TEST_ORY_CLIENT_SECRET = "client-secret-value";
export const TEST_ORY_REDIRECT_URI = `${TEST_FRONTEND_URL}/api/auth/callback`;
export const TEST_ORY_ENV: Record<string, string> = {
  SPECTRA_FRONTEND_URL: TEST_FRONTEND_URL,
  SPECTRA_ORY_ISSUER: TEST_ORY_ISSUER,
  SPECTRA_ORY_CLIENT_ID: TEST_ORY_CLIENT_ID,
  SPECTRA_ORY_CLIENT_SECRET: TEST_ORY_CLIENT_SECRET,
  SPECTRA_ORY_REDIRECT_URI: TEST_ORY_REDIRECT_URI,
  SPECTRA_SESSION_SECRET: TEST_SESSION_SECRET,
};

export interface TestContext {
  app: FastifyInstance;
  store: SpectraStore;
  config: SpectraConfig;
  dir: string;
  evidenceStore: FileEvidenceStore;
}

export async function createTestApp(
  overrides: Partial<Record<string, string>> = {},
  options: { fetchImpl?: typeof fetch; lookupImpl?: any; timeoutMs?: number } = {},
): Promise<TestContext> {
  const dir = await mkdtemp(join(tmpdir(), "spectra-api-test-"));
  const config = loadSpectraConfig({
    NODE_ENV: "test",
    SPECTRA_STORE: "memory",
    SPECTRA_ARTIFACT_DIR: dir,
    SPECTRA_SECRET_KEY: TEST_SECRET_KEY,
    ...TEST_ORY_ENV,
    ...overrides,
  });
  const store = new MemorySpectraStore();
  const app = await buildSpectraApp({
    config,
    store,
    ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
    ...(options.lookupImpl ? { lookupImpl: options.lookupImpl } : {}),
    ...(options.timeoutMs ? { timeoutMs: options.timeoutMs } : {}),
  });
  await app.ready();
  const evidenceStore = new FileEvidenceStore(config.artifactDir, Buffer.from(TEST_SECRET_KEY, "hex"));
  return { app, store, config, dir, evidenceStore };
}

/** Sign a valid test session for the configured Ory issuer, matching the server cookie contract. */
export function as(email: string, name = "Test User"): Record<string, string> {
  const payload = Buffer.from(
    JSON.stringify({
      iss: TEST_ORY_ISSUER,
      sub: email,
      email,
      name,
      exp: Math.floor(Date.now() / 1000) + 3600,
    }),
    "utf8",
  ).toString("base64url");
  const signature = createHmac("sha256", TEST_SESSION_SECRET).update(payload).digest("base64url");
  return { cookie: `kasitek_spectra_session=v1.${payload}.${signature}` };
}

export async function session(app: FastifyInstance, email: string, name = "Test User") {
  const response = await app.inject({ method: "GET", url: "/api/session", headers: as(email, name) });
  if (response.statusCode !== 200) throw new Error(`session failed: ${response.statusCode} ${response.body}`);
  const body = response.json() as { account: { id: string; email: string }; workspaces: Array<Record<string, any>> };
  return { body, workspaceId: body.workspaces[0]!.id as string };
}
