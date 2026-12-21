import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { clearAllDirectTokens, clearDirectToken, directRequest, getDirectToken } from "../src/lib/direct";
import { createMemoryDpopKeyStore, generateDpopKey, setDpopKeyStore, storeDpopKey } from "../src/lib/dpop";

const connection = { id: "pair-test", workspaceId: "ws-test", baseUrl: "https://evals.example.org" };

async function mockRenewal(t: TestContext, beforeResponse: () => void) {
  setDpopKeyStore(createMemoryDpopKeyStore());
  clearAllDirectTokens();
  const key = await generateDpopKey();
  await storeDpopKey({ pairingId: connection.id, ...key, createdAt: new Date().toISOString() });
  const originalLocation = Object.getOwnPropertyDescriptor(globalThis, "location");
  Object.defineProperty(globalThis, "location", { configurable: true, value: { origin: "https://spectra.example.org" } });
  t.after(() => {
    if (originalLocation) Object.defineProperty(globalThis, "location", originalLocation);
    else Reflect.deleteProperty(globalThis, "location");
    clearAllDirectTokens();
  });
  t.mock.method(globalThis, "fetch", async (path: string) => {
    assert.match(path, /server-pairings\/pair-test\/token$/);
    beforeResponse();
    return Response.json({
      accessToken: "temporary", expiresAt: new Date(Date.now() + 60_000).toISOString(), tokenType: "DPoP",
      pairingId: connection.id, workspaceId: connection.workspaceId, server: { url: connection.baseUrl },
    });
  });
  return t.mock.fn(async () => Response.json({}));
}

for (const action of ["logout", "disconnect"]) {
  test(`Spectra rejects an in-flight renewal completed after ${action}`, async (t) => {
    let renewals = 0;
    const fetchImpl = await mockRenewal(t, () => {
      renewals++;
      if (action === "logout") clearAllDirectTokens();
      else clearDirectToken(connection.id);
    });
    await assert.rejects(directRequest(connection, null, "/api/workspace", { fetchImpl }), { name: "AbortError" });
    assert.equal(renewals, 1);
    assert.equal(fetchImpl.mock.callCount(), 0);
    assert.equal(getDirectToken(connection.id), null);
  });
}

test("Spectra refuses a changed server URL before sending either a new or a cached token", async (t) => {
  const fetchImpl = await mockRenewal(t, () => {});
  const changed = { ...connection, baseUrl: "https://other.example.org" };
  await assert.rejects(directRequest(changed, null, "/api/workspace", { fetchImpl }), /server or workspace has changed/);
  assert.equal(fetchImpl.mock.callCount(), 0);
  await directRequest(connection, null, "/api/workspace", { fetchImpl });
  await assert.rejects(directRequest(changed, null, "/api/workspace", { fetchImpl }), /does not match/);
  assert.equal(fetchImpl.mock.callCount(), 1);
});
