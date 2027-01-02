import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import pg from "pg";
import { claimPendingCaptionSettlements, markCaptionSettled } from "../src/services/caption-operations.js";
import type { CaptionBillingReceipt } from "../src/services/caption-billing.js";

const database = process.env.CORE_CAPTION_RECONCILIATION_TEST_DATABASE_URL;

test("settled caption shortfalls remain durably visible without retrying a delivered charge", { skip: !database }, async () => {
  const schema = `caption_shortfall_${randomUUID().replaceAll("-", "")}`;
  const admin = new pg.Pool({ connectionString: database });
  const pool = new pg.Pool({ connectionString: database, options: `-c search_path=${schema}` });
  try {
    await admin.query(`CREATE SCHEMA "${schema}"`);
    await pool.query('CREATE TABLE "Organization" (id text PRIMARY KEY)');
    await pool.query(await readFile(new URL("../../database/prisma/migrations/20270101120000_caption_generation_operations/migration.sql", import.meta.url), "utf8"));
    await pool.query('INSERT INTO "Organization" VALUES ($1)', ["org"]);
    for (const shortfall of ["7", "0"]) {
      const id = `op_${shortfall}`;
      await pool.query(`INSERT INTO "CaptionGenerationOperation"
        (id,"orgId","operationKey",reference,"requestHash",mode,model,"reserveMicroUsd","pricingBasis",status,"settlementStatus","reconciliationRequired")
        VALUES ($1,'org',$1,$1,'hash','base','model','10','{}','SETTLEMENT_PENDING','pending',true)`, [id]);
      const receipt: CaptionBillingReceipt = {
        status: "settled", reference: id, reservationId: "reservation", reservedMicroUsd: "10",
        providerCostMicroUsd: "9", billedMicroUsd: "10", chargedMicroUsd: shortfall === "0" ? "10" : "3",
        shortfallMicroUsd: shortfall, balance: "0", ledgerId: "ledger", markupBps: 1500,
        costSource: "provider_reported_cost", settlementMethod: "reservation",
        reconciliationRequired: shortfall !== "0", providerModel: "model", inputTokens: 1, outputTokens: 1, totalTokens: 2,
      };
      for (let replay = 0; replay < 2; replay++) {
        const result = await markCaptionSettled(pool, id, receipt, "reservation");
        assert.equal(result?.status, "SETTLED");
        assert.equal(result?.settlementStatus, "settled");
        assert.equal(result?.reconciliationRequired, shortfall !== "0");
        const stored = (await pool.query('SELECT receipt,"reconciliationRequired" FROM "CaptionGenerationOperation" WHERE id=$1', [id])).rows[0];
        assert.equal(stored.reconciliationRequired, stored.receipt.reconciliationRequired);
        assert.equal(stored.receipt.shortfallMicroUsd, shortfall);
      }
    }
    assert.deepEqual(await claimPendingCaptionSettlements(pool), []);
    await pool.query('UPDATE "CaptionGenerationOperation" SET "reconciliationRequired"=false');
    const repair = await readFile(new URL("../../database/prisma/migrations/20270101140000_caption_shortfall_reconciliation/migration.sql", import.meta.url), "utf8");
    await pool.query(repair);
    await pool.query(repair);
    const repaired = (await pool.query('SELECT id,"reconciliationRequired",status FROM "CaptionGenerationOperation" ORDER BY id')).rows;
    assert.deepEqual(repaired, [
      { id: "op_0", reconciliationRequired: false, status: "SETTLED" },
      { id: "op_7", reconciliationRequired: true, status: "SETTLED" },
    ]);
  } finally {
    await pool.end();
    await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    await admin.end();
  }
});
