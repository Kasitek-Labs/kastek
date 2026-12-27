import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { runMigrations } from "../src/db/migrate.js";
import { schemaDirectory } from "../src/store/index.js";
import { PostgresSpectraStore } from "../src/store/postgres.js";
import type { ServerPairingRecord } from "../src/types.js";

const databaseUrl = process.env.SPECTRA_TEST_DATABASE_URL;
const skip = !databaseUrl;

test("PostgreSQL migrations and store persist server pairings, replay guards and signing keys", { skip }, async () => {
  const pool = new Pool({ connectionString: databaseUrl });
  const store = new PostgresSpectraStore(pool);
  try {
    await runMigrations(pool, schemaDirectory);
    await runMigrations(pool, schemaDirectory);
    const tables = await pool.query<{ table_name: string }>(
      "SELECT table_name FROM information_schema.tables WHERE table_schema = 'spectra' AND table_name IN ('server_pairings','server_enrollments','pairing_replay_guards','pairing_signing_keys') ORDER BY table_name",
    );
    assert.deepEqual(tables.rows.map((row) => row.table_name), ["pairing_replay_guards", "pairing_signing_keys", "server_enrollments", "server_pairings"]);

    const account = await store.ensureAccount({ issuer: "development", subject: "pg-pairing@example.com", email: "pg-pairing@example.com", displayName: "PG Pairing" });
    const workspace = await store.ensurePersonalWorkspace(account.id);
    const now = new Date();
    const record: ServerPairingRecord = {
      id: randomUUID(),
      workspaceId: workspace.id,
      accountId: account.id,
      issuer: "https://spectra.example.test",
      oryIssuer: "development",
      orySubject: "pg-pairing@example.com",
      email: "pg-pairing@example.com",
      displayName: "PG Pairing",
      serverId: "esrv_pg_pair",
      serverUrl: "https://evals.example.test",
      serverName: "PG evaluation server",
      serverPublicJwk: { kty: "EC", crv: "P-256", x: "a".repeat(43), y: "b".repeat(43) },
      serverKeyThumbprint: "server-thumbprint",
      dpopJwk: { kty: "EC", crv: "P-256", x: "c".repeat(43), y: "d".repeat(43) },
      dpopJkt: "dpop-thumbprint",
      localPermissions: [],
      effectivePermissions: ["read", "run"],
      status: "pending",
      challenge: "challenge-1",
      tokenJti: "token-jti-1",
      expiresAt: new Date(now.getTime() + 300_000).toISOString(),
      pairedAt: null,
      activatedAt: null,
      revokedAt: null,
      revokedBy: null,
      lastTokenIssuedAt: null,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    };
    const created = await store.createServerPairing(record);
    assert.equal(created.id, record.id);
    assert.deepEqual(created.effectivePermissions, ["read", "run"]);
    assert.equal(created.challenge, "challenge-1");
    const activatedAt = new Date(now.getTime() + 1_000).toISOString();
    const updated = await store.updateServerPairing(record.id, {
      status: "active",
      localPermissions: ["read", "run", "write"],
      challenge: null,
      tokenJti: null,
      pairedAt: activatedAt,
      activatedAt,
      updatedAt: activatedAt,
    });
    assert.ok(updated);
    assert.equal(updated!.status, "active");
    assert.deepEqual(updated!.localPermissions, ["read", "run", "write"]);
    assert.equal(updated!.challenge, null);
    assert.equal(updated!.pairedAt, activatedAt);
    const listed = await store.listServerPairings(workspace.id);
    assert.equal(listed.length, 1);
    assert.equal(listed[0]!.id, record.id);
    assert.equal((await store.getServerPairing(randomUUID())), null);

    const expiresAt = new Date(Date.now() + 120_000).toISOString();
    assert.equal(await store.consumePairingReplay("pairing-token:test", "jti-hash-1", expiresAt), true);
    assert.equal(await store.consumePairingReplay("pairing-token:test", "jti-hash-1", expiresAt), false);
    await store.prunePairingReplay(new Date(Date.now() + 300_000).toISOString());
    assert.equal(await store.consumePairingReplay("pairing-token:test", "jti-hash-1", expiresAt), true);

    const kid = randomUUID();
    const savedKey = await store.savePairingSigningKey({
      kid,
      publicJwk: { kty: "EC", crv: "P-256", x: "e".repeat(43), y: "f".repeat(43), kid },
      encryptedPrivateJwk: "v1.encrypted",
      status: "active",
      createdAt: now.toISOString(),
      rotatedAt: null,
    });
    assert.equal(savedKey.kid, kid);
    assert.equal((await store.listPairingSigningKeys()).some((key) => key.kid === kid && key.status === "active"), true);
    const retiredAt = new Date().toISOString();
    const retired = await store.updatePairingSigningKey(kid, { status: "retired", rotatedAt: retiredAt });
    assert.equal(retired!.status, "retired");
    assert.equal(retired!.rotatedAt, retiredAt);
    assert.equal((await store.updatePairingSigningKey("missing-kid", { status: "retired" })), null);
  } finally {
    await store.close();
  }
});
