import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { Pool } from "pg";
import { runMigrations } from "../src/db/migrate.js";
import { schemaDirectory } from "../src/store/index.js";
import { PostgresCloudStore } from "../src/store/postgres.js";

const databaseUrl = process.env.CLOUD_PAIRING_TEST_DATABASE_URL ?? null;

test("cloud pairing migration clears legacy credentials and Postgres store persists pairing state", { skip: !databaseUrl }, async () => {
  if (!databaseUrl) return;
  const pool = new Pool({ connectionString: databaseUrl, connectionTimeoutMillis: 5_000 });
  try {
    await pool.query("DROP SCHEMA IF EXISTS cloud_control CASCADE");
    for (const file of ["001_init.sql", "002_host_connections.sql", "003_managed_inference.sql"]) {
      const sql = await readFile(join(schemaDirectory, file), "utf8");
      await pool.query(sql);
    }
    const account = "11111111-1111-4111-8111-111111111111";
    const workspace = "22222222-2222-4222-8222-222222222222";
    const host = "33333333-3333-4333-8333-333333333333";
    await pool.query(
      `INSERT INTO cloud_control.accounts(id, issuer, subject, email, display_name)
       VALUES ($1, 'https://auth.example.test', 'legacy@example.com', 'legacy@example.com', 'Legacy')`,
      [account],
    );
    await pool.query(
      `INSERT INTO cloud_control.workspaces(id, name, slug) VALUES ($1, 'Legacy workspace', 'legacy-workspace')`,
      [workspace],
    );
    await pool.query(
      `INSERT INTO cloud_control.workspace_members(workspace_id, account_id, role) VALUES ($1, $2, 'owner')`,
      [workspace, account],
    );
    await pool.query(
      `INSERT INTO cloud_control.hosts(
         id, workspace_id, name, kind, endpoint_url, routing_mode, device_id, owner_account_id,
         credential_ciphertext, status, version
       ) VALUES ($1, $2, 'Legacy server', 'external', 'https://agents.example.com', 'proxy', NULL, $3,
                 'legacy-encrypted-credential', 'connected', '0.4.0')`,
      [host, workspace, account],
    );
    const selection = await pool.query(
      `INSERT INTO cloud_control.connection_selections(account_id, workspace_id, device_id, host_id)
       VALUES ($1, $2, 'legacy-device', $3) RETURNING host_id`,
      [account, workspace, host],
    );
    assert.equal(selection.rows[0].host_id, host);

    const migration = await readFile(join(schemaDirectory, "004_host_pairing.sql"), "utf8");
    await pool.query(migration);

    const migrated = await pool.query<{
      id: string;
      name: string;
      endpoint_url: string;
      credential_ciphertext: string | null;
      pairing_status: string;
      pairing_id: string | null;
      status: string;
      permission_ceiling: string[];
    }>(`SELECT id, name, endpoint_url, credential_ciphertext, pairing_status, pairing_id, status, permission_ceiling FROM cloud_control.hosts WHERE id = $1`, [host]);
    assert.equal(migrated.rows[0]?.id, host);
    assert.equal(migrated.rows[0]?.name, "Legacy server");
    assert.equal(migrated.rows[0]?.endpoint_url, "https://agents.example.com");
    assert.equal(migrated.rows[0]?.credential_ciphertext, null);
    assert.equal(migrated.rows[0]?.pairing_status, "unpaired");
    assert.equal(migrated.rows[0]?.pairing_id, null);
    assert.equal(migrated.rows[0]?.status, "disabled");
    assert.deepEqual(migrated.rows[0]?.permission_ceiling, []);
    const keptSelection = await pool.query(`SELECT host_id FROM cloud_control.connection_selections WHERE account_id = $1`, [account]);
    assert.equal(keptSelection.rows[0]?.host_id, host);
    // Re-running the migration is idempotent.
    await pool.query(migration);

    // Fresh migrations apply cleanly for store-level postgres behavior.
    await pool.query("DROP SCHEMA IF EXISTS cloud_control CASCADE");
    await runMigrations(pool, schemaDirectory);
    const store = new PostgresCloudStore(pool);
    const other = new PostgresCloudStore(pool);
    const results = await Promise.all([store.consumeBrowserProof("proof", 121), other.consumeBrowserProof("proof", 121)]);
    assert.equal(results.filter(Boolean).length, 1);
    {
      const owner = await store.ensureAccount({
        issuer: "https://auth.example.test",
        subject: "owner@example.com",
        email: "owner@example.com",
        displayName: "Owner",
      });
      const createdWorkspace = await store.createWorkspace(owner.id, "Pairing PG");
      const member = await store.ensureAccount({
        issuer: "https://auth.example.test",
        subject: "member@example.com",
        email: "member@example.com",
        displayName: "Member",
      });
      await store.addWorkspaceMember(createdWorkspace.id, member.id, "member");
      assert.equal((await store.getWorkspace(member.id, createdWorkspace.id))?.role, "member");
      await store.addWorkspaceMember(createdWorkspace.id, member.id, "admin");
      assert.equal((await store.getWorkspace(member.id, createdWorkspace.id))?.role, "admin");
      await store.removeWorkspaceMember(createdWorkspace.id, member.id);
      assert.equal(await store.getWorkspace(member.id, createdWorkspace.id), null);

      const pendingInput = {
        id: "44444444-4444-4444-8444-444444444444",
        workspaceId: createdWorkspace.id,
        accountId: owner.id,
        routingMode: "direct" as const,
        name: "Local PG",
        endpointUrl: "http://127.0.0.1:4310",
        deviceId: "device-1",
        pairingId: "pair_pg",
        serverId: "srv_pg",
        serverOrigin: "http://127.0.0.1:4310",
        serverPublicJwk: { kty: "EC", crv: "P-256", x: "x", y: "y" },
        cloudIssuer: "https://cloud.example.test",
        cloudWorkspaceId: createdWorkspace.id,
        permissionCeiling: ["agents:read"],
        permissions: ["agents:read"],
        grantJti: "grant-jti",
        codeHash: "code-hash",
        dpopJkt: "jkt",
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      };
      const pending = await store.createPendingPairing(pendingInput);
      assert.equal(pending.name, "Local PG");
      assert.equal((await store.getPendingPairing(createdWorkspace.id, pending.id))?.pairingId, "pair_pg");
      assert.equal(await store.consumePendingPairing(createdWorkspace.id, pending.id, member.id), null);
      const consumed = await store.consumePendingPairing(createdWorkspace.id, pending.id, owner.id);
      assert.ok(consumed);
      assert.ok(consumed!.usedAt);
      assert.equal(await store.consumePendingPairing(createdWorkspace.id, pending.id, owner.id), null);

      const hostRecord = await store.createHost({
        workspaceId: createdWorkspace.id,
        name: "Local PG",
        kind: "external",
        endpointUrl: "http://127.0.0.1:4310",
        routingMode: "direct",
        deviceId: "device-1",
        ownerAccountId: owner.id,
        credentialCiphertext: null,
        status: "connected",
        version: "0.9.0",
        capabilities: ["agent"],
        serverIdentity: { tenantId: "srv_pg", principalId: "pair_pg", role: "paired", serverVersion: "0.9.0" },
        lastCheck: { ok: true, category: "ok", message: null, checkedAt: new Date().toISOString() },
        lastCheckedAt: new Date().toISOString(),
        pairingId: "pair_pg",
        pairingStatus: "active",
        serverId: "srv_pg",
        serverOrigin: "http://127.0.0.1:4310",
        serverPublicJwk: { kty: "EC", crv: "P-256", x: "x", y: "y" },
        permissionCeiling: ["agents:read", "runs:read"],
        cloudIssuer: "https://cloud.example.test",
      });
      const fetched = await store.getHost(createdWorkspace.id, hostRecord.id);
      assert.equal(fetched?.pairingStatus, "active");
      assert.equal(fetched?.serverId, "srv_pg");
      assert.deepEqual(fetched?.permissionCeiling, ["agents:read", "runs:read"]);
      assert.equal(fetched?.credentialCiphertext, null);
      const updated = await store.updateHost(createdWorkspace.id, hostRecord.id, {
        name: "Local PG renamed",
        status: "unreachable",
        pairingStatus: "revoked",
      });
      assert.equal(updated?.name, "Local PG renamed");
      assert.equal(updated?.status, "unreachable");
      assert.equal(updated?.pairingStatus, "revoked");
      assert.equal(updated?.serverId, "srv_pg");
    }
  } finally {
    await pool.end();
  }
});
