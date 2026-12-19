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
    SPECTRA_AUTH_MODE: "development",
    SPECTRA_ARTIFACT_DIR: dir,
    SPECTRA_SECRET_KEY: TEST_SECRET_KEY,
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

export function as(email: string, name = "Test User"): Record<string, string> {
  return { "x-spectra-account-email": email, "x-spectra-account-name": name };
}

export async function session(app: FastifyInstance, email: string, name = "Test User") {
  const response = await app.inject({ method: "GET", url: "/api/session", headers: as(email, name) });
  if (response.statusCode !== 200) throw new Error(`session failed: ${response.statusCode} ${response.body}`);
  const body = response.json() as { account: { id: string; email: string }; workspaces: Array<Record<string, any>> };
  return { body, workspaceId: body.workspaces[0]!.id as string };
}
