import assert from "node:assert/strict";
import { createPublicKey, verify as verifySignature } from "node:crypto";
import { test } from "node:test";
import {
  ACTIVE_PAIRING_KEY,
  DIRECT_LEGACY_KEYS_FOR_TEST,
  DirectError,
  PAIRINGS_KEY,
  clearAllDirectTokens,
  clearDirectToken,
  directRequest,
  getDirectPermissions,
  getDirectToken,
  loadDirectConnections,
  normalizeServerUrl,
  purgeLegacyConsoleCredentials,
  removeDirectConnection,
  setDirectToken,
  upsertDirectConnection,
  type StorageLike,
} from "../src/lib/direct";
import {
  createDpopProof,
  createMemoryDpopKeyStore,
  generateDpopKey,
  loadDpopKey,
  setDpopKeyStore,
  storeDpopKey,
} from "../src/lib/dpop";
import type { DirectConnection } from "../src/lib/types";

function memoryStorage(): StorageLike & { dump: () => Record<string, string> } {
  const data = new Map<string, string>();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
    dump: () => Object.fromEntries(data),
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

function sampleConnection(overrides: Partial<DirectConnection> = {}): DirectConnection {
  return {
    id: "pair-1",
    pairingId: "pair-1",
    workspaceId: "11111111-1111-4111-8111-111111111111",
    name: "Lab pairing",
    baseUrl: "https://evals.example.com",
    apiVersion: "1.0",
    serverVersion: "0.2.0",
    workspaceName: "Lab workspace",
    serverId: "esrv_test",
    serverName: "Lab server",
    serverKeyThumbprint: "thumbprint",
    issuer: "https://spectra.example.com",
    capabilities: ["workspace", "suites"],
    permissions: ["read", "run"],
    lastConnectedAt: "2026-12-21T10:00:00.000Z",
    ...overrides,
  };
}

function base64urlDecode(value: string): Buffer {
  return Buffer.from(value, "base64url");
}

function verifyDpopForTest(proof: string, publicJwk: { x: string; y: string }, expected: { method: string; url: string; ath?: string }) {
  const [headerPart, payloadPart, signaturePart] = proof.split(".");
  assert.ok(headerPart && payloadPart && signaturePart);
  const header = JSON.parse(base64urlDecode(headerPart).toString("utf8"));
  const payload = JSON.parse(base64urlDecode(payloadPart).toString("utf8"));
  assert.equal(header.typ, "dpop+jwt");
  assert.equal(header.alg, "ES256");
  assert.deepEqual(header.jwk, { kty: "EC", crv: "P-256", x: publicJwk.x, y: publicJwk.y });
  assert.equal(payload.htm, expected.method);
  assert.equal(payload.htu, expected.url);
  assert.equal(typeof payload.iat, "number");
  assert.equal(typeof payload.jti, "string");
  if (expected.ath) assert.equal(payload.ath, expected.ath);
  else assert.equal(payload.ath, undefined);
  const key = createPublicKey({ key: header.jwk, format: "jwk" });
  const verified = verifySignature(
    "SHA256",
    Buffer.from(`${headerPart}.${payloadPart}`, "utf8"),
    { key, dsaEncoding: "ieee-p1363" },
    base64urlDecode(signaturePart),
  );
  assert.equal(verified, true);
  return { header, payload };
}

test("normalizeServerUrl accepts origins and base paths without credentials or query strings", () => {
  assert.equal(normalizeServerUrl("http://127.0.0.1:4320/"), "http://127.0.0.1:4320");
  assert.equal(normalizeServerUrl("http://localhost:4320/evals/"), "http://localhost:4320/evals");
  assert.equal(normalizeServerUrl("https://evals.example.com/base"), "https://evals.example.com/base");
  assert.equal(normalizeServerUrl("  https://evals.example.com  "), "https://evals.example.com");
});

test("normalizeServerUrl rejects credentials, query strings, fragments, insecure remote URLs and non-http schemes", () => {
  assert.throws(() => normalizeServerUrl(""), (error: unknown) => error instanceof DirectError && error.code === "invalid_url");
  assert.throws(() => normalizeServerUrl("https://user:pass@evals.example.com"), (error: unknown) => error instanceof DirectError && error.code === "invalid_url");
  assert.throws(() => normalizeServerUrl("https://evals.example.com/?token=abc"), (error: unknown) => error instanceof DirectError && error.code === "invalid_url");
  assert.throws(() => normalizeServerUrl("https://evals.example.com/#frag"), (error: unknown) => error instanceof DirectError && error.code === "invalid_url");
  assert.throws(() => normalizeServerUrl("http://evals.example.com"), (error: unknown) => error instanceof DirectError && error.code === "insecure_url");
  assert.throws(() => normalizeServerUrl("javascript:alert(1)"), (error: unknown) => error instanceof DirectError && error.code === "invalid_url");
});

test("legacy static-credential console metadata is purged and pairing metadata excludes secrets", () => {
  const storage = memoryStorage();
  storage.setItem(DIRECT_LEGACY_KEYS_FOR_TEST.connections, JSON.stringify([{ id: "http://127.0.0.1:4320", token: "old-static-token" }]));
  storage.setItem(DIRECT_LEGACY_KEYS_FOR_TEST.active, "http://127.0.0.1:4320");
  assert.equal(purgeLegacyConsoleCredentials(storage), true);
  assert.equal(storage.getItem(DIRECT_LEGACY_KEYS_FOR_TEST.connections), null);
  assert.equal(storage.getItem(DIRECT_LEGACY_KEYS_FOR_TEST.active), null);
  assert.deepEqual(loadDirectConnections(storage), []);

  const connection = sampleConnection();
  upsertDirectConnection(connection, storage);
  upsertDirectConnection({ ...connection, name: "Renamed" }, storage);
  const stored = storage.dump();
  assert.equal(stored[PAIRINGS_KEY]?.includes("secret-token"), false);
  assert.equal(stored[PAIRINGS_KEY]?.includes("accessToken"), false);
  assert.equal(stored[PAIRINGS_KEY]?.includes("privateKey"), false);
  assert.equal(stored[ACTIVE_PAIRING_KEY], undefined);
  const loaded = loadDirectConnections(storage);
  assert.equal(loaded.length, 1);
  assert.equal(loaded[0]!.name, "Renamed");
  assert.deepEqual(Object.keys(loaded[0]!).sort(), Object.keys(connection).sort());
});

test("pairing storage loader drops malformed entries and any injected token or key fields", () => {
  const storage = memoryStorage();
  storage.setItem(
    PAIRINGS_KEY,
    JSON.stringify([
      {
        ...sampleConnection({ id: "pair-a", pairingId: "pair-a" }),
        accessToken: "leak",
        apiToken: "leak",
        privateKey: "leak",
      },
      { id: "b", name: "missing pairing fields" },
      "nonsense",
    ]),
  );
  const loaded = loadDirectConnections(storage);
  assert.equal(loaded.length, 1);
  assert.equal(loaded[0]!.id, "pair-a");
  const serialized = JSON.stringify(loaded[0]);
  assert.equal(serialized.includes("leak"), false);
  assert.equal(serialized.includes("accessToken"), false);
  assert.equal(serialized.includes("privateKey"), false);
});

test("access tokens live in module memory only and can be cleared", () => {
  clearAllDirectTokens();
  setDirectToken("conn-a", "token-a", Date.now() + 60_000, ["read"]);
  setDirectToken("conn-b", "token-b", Date.now() + 60_000, ["read", "run"]);
  assert.equal(getDirectToken("conn-a"), "token-a");
  assert.deepEqual(getDirectPermissions("conn-b"), ["read", "run"]);
  clearDirectToken("conn-a");
  assert.equal(getDirectToken("conn-a"), null);
  assert.equal(getDirectToken("conn-b"), "token-b");
  clearAllDirectTokens();
  assert.equal(getDirectToken("conn-b"), null);
  const storage = memoryStorage();
  upsertDirectConnection(sampleConnection({ id: "pair-a", pairingId: "pair-a" }), storage);
  assert.equal(JSON.stringify(storage.dump()).includes("token-a"), false);
  removeDirectConnection("pair-a", storage);
  assert.equal(loadDirectConnections(storage).length, 0);
});

test("browser DPoP key is non-extractable, survives the key store and signs per-request proofs with ath", async () => {
  setDpopKeyStore(createMemoryDpopKeyStore());
  const generated = await generateDpopKey();
  assert.equal(generated.privateKey.extractable, false);
  await assert.rejects(async () => crypto.subtle.exportKey("jwk", generated.privateKey));
  const record = { pairingId: "pair-dpop", privateKey: generated.privateKey, publicJwk: generated.publicJwk, createdAt: new Date().toISOString() };
  await storeDpopKey(record);
  const loaded = await loadDpopKey("pair-dpop");
  assert.ok(loaded);
  assert.equal(loaded!.privateKey.extractable, false);
  const accessToken = "access-token-value";
  const proof = await createDpopProof({
    privateKey: loaded!.privateKey,
    publicJwk: loaded!.publicJwk,
    method: "POST",
    url: "https://evals.example.com/api/suites?enriched=1#fragment",
    accessToken,
  });
  const ath = Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(accessToken))).toString("base64url");
  const parsed = verifyDpopForTest(proof, loaded!.publicJwk, {
    method: "POST",
    url: "https://evals.example.com/api/suites",
    ath,
  });
  assert.ok(parsed.payload.jti.length >= 12);
  assert.ok(parsed.payload.iat <= Math.floor(Date.now() / 1000) + 1);
  const other = await createDpopProof({
    privateKey: loaded!.privateKey,
    publicJwk: loaded!.publicJwk,
    method: "GET",
    url: "https://evals.example.com/api/suites",
  });
  const otherParsed = verifyDpopForTest(other, loaded!.publicJwk, { method: "GET", url: "https://evals.example.com/api/suites" });
  assert.notEqual(parsed.payload.jti, otherParsed.payload.jti);
});

test("direct requests require a pairing and send memory token plus per-request DPoP proof without cookies or redirects", async () => {
  setDpopKeyStore(createMemoryDpopKeyStore());
  clearAllDirectTokens();
  const connection = sampleConnection();
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const fetchImpl = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    calls.push({ url, init });
    return jsonResponse({ suites: [] });
  }) as typeof fetch;
  await assert.rejects(
    directRequest({ baseUrl: connection.baseUrl }, null, "/api/suites", { fetchImpl }),
    (error: unknown) => error instanceof DirectError && error.code === "pairing_required",
  );
  const generated = await generateDpopKey();
  await storeDpopKey({ pairingId: connection.id, privateKey: generated.privateKey, publicJwk: generated.publicJwk, createdAt: new Date().toISOString() });
  setDirectToken(connection.id, "paired-access-token", Date.now() + 60_000, ["read"]);
  const result = await directRequest<{ suites: unknown[] }>(connection, null, "/api/suites?enriched=1", { fetchImpl });
  assert.deepEqual(result, { suites: [] });
  assert.equal(calls.length, 1);
  assert.equal(calls[0]!.url, "https://evals.example.com/api/suites?enriched=1");
  assert.equal(calls[0]!.init.credentials, "omit");
  assert.equal(calls[0]!.init.redirect, "error");
  assert.equal(calls[0]!.init.cache, "no-store");
  const headers = calls[0]!.init.headers as Record<string, string>;
  assert.equal(headers.authorization, "DPoP paired-access-token");
  assert.equal(headers.cookie, undefined);
  const proof = headers.dpop;
  assert.ok(proof);
  const ath = Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode("paired-access-token"))).toString("base64url");
  verifyDpopForTest(proof!, generated.publicJwk, { method: "GET", url: "https://evals.example.com/api/suites", ath });
});
