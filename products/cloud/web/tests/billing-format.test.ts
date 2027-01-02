import test from "node:test";
import assert from "node:assert/strict";
import type { CloudBillingOverview } from "@kasitek-labs/contracts";
import {
  accessLabel,
  accessTone,
  canBuyCreditTopups,
  formatCredits,
  formatPercent,
  formatSignedCredits,
  formatZarMinor,
  invoiceStatusTone,
  ledgerTypeLabel,
  readBreakdown,
  readLedger,
  usageMetricLabel,
} from "../src/features/billingFormat.ts";

function partialOverview(overrides: Partial<CloudBillingOverview>): CloudBillingOverview {
  return overrides as CloudBillingOverview;
}

test("billing formats micro-USD credits and ZAR minor amounts without float drift", () => {
  assert.equal(formatCredits("1000000"), "$1.00");
  assert.equal(formatCredits("10000000"), "$10.00");
  assert.equal(formatCredits("25000000000"), "$25000.00");
  assert.equal(formatCredits("5750"), "$0.01");
  assert.equal(formatCredits("0"), "$0.00");
  assert.equal(formatCredits("-2500000"), "−$2.50");
  assert.equal(formatCredits(null), "—");
  assert.equal(formatCredits("not-a-number"), "—");

  assert.equal(formatSignedCredits("5000000"), "+$5.00");
  assert.equal(formatSignedCredits("-5000000"), "−$5.00");
  assert.equal(formatSignedCredits("bad"), "—");

  assert.equal(formatZarMinor("19900"), "R199.00");
  assert.equal(formatZarMinor("35000"), "R350.00");
  assert.equal(formatZarMinor("150"), "R1.50");
  assert.equal(formatZarMinor("-100"), "−R1.00");
  assert.equal(formatZarMinor(undefined), "—");

  assert.equal(formatPercent(1500), "15%");
  assert.equal(formatPercent(1550), "15.50%");
});

test("billing labels map access, invoice status, ledger types and meter names", () => {
  assert.equal(accessLabel("active"), "Active");
  assert.equal(accessLabel("trialing"), "Trial");
  assert.equal(accessLabel("grace"), "Grace period");
  assert.equal(accessLabel("read_only"), "Read only");
  assert.equal(accessLabel("none"), "Inactive");
  assert.equal(accessTone("active"), "success");
  assert.equal(accessTone("trialing"), "info");
  assert.equal(accessTone("grace"), "warning");
  assert.equal(accessTone("none"), "neutral");
  assert.equal(invoiceStatusTone("paid"), "success");
  assert.equal(invoiceStatusTone("open"), "warning");
  assert.equal(invoiceStatusTone("refunded"), "info");
  assert.equal(invoiceStatusTone("void"), "neutral");
  assert.equal(ledgerTypeLabel("grant"), "Credit added");
  assert.equal(ledgerTypeLabel("debit"), "Usage");
  assert.equal(ledgerTypeLabel("adjustment"), "Adjustment");
  assert.equal(ledgerTypeLabel("custom"), "custom");
  assert.equal(usageMetricLabel("agent_ai_cost"), "Agent Ai Cost");
});

test("credit top-ups require strict true feature and active, trialing or grace access", () => {
  const snapshot = (
    access: CloudBillingOverview["access"],
    features: unknown,
  ): CloudBillingOverview =>
    partialOverview({
      access,
      features: features as Record<string, boolean>,
    });

  assert.equal(
    canBuyCreditTopups(
      snapshot("active", { "platform.feature.credit_topups": true }),
    ),
    true,
  );
  assert.equal(
    canBuyCreditTopups(
      snapshot("trialing", { "platform.feature.credit_topups": true }),
    ),
    true,
  );
  assert.equal(
    canBuyCreditTopups(
      snapshot("grace", { "platform.feature.credit_topups": true }),
    ),
    true,
  );

  for (const access of [null, "none", "read_only"] as const) {
    assert.equal(
      canBuyCreditTopups(
        snapshot(access, { "platform.feature.credit_topups": true }),
      ),
      false,
    );
  }

  for (const value of [false, undefined, null, 0, 1, "true"]) {
    assert.equal(
      canBuyCreditTopups(snapshot("active", { "platform.feature.credit_topups": value })),
      false,
    );
  }
  assert.equal(canBuyCreditTopups(snapshot("active", {})), false);
  assert.equal(canBuyCreditTopups(snapshot("active", null)), false);
  assert.equal(canBuyCreditTopups(snapshot("active", [])), false);
  assert.equal(canBuyCreditTopups(partialOverview({})), false);
  assert.equal(canBuyCreditTopups(null), false);
});

test("billing usage breakdown separates models, web search and other meters", () => {
  const breakdown = readBreakdown(
    partialOverview({
      usage: {
        creditsUsed: "13850",
        breakdown: [
          { meterKey: "agent_ai_cost", creditsUsed: "1200", operations: "4" },
          { meterKey: "agent_web_search_cost", creditsUsed: "17250", operations: "3" },
          { meterKey: "custom_cost", creditsUsed: "500", operations: "1" },
        ],
      },
    }),
  );
  assert.equal(breakdown.models, "1200");
  assert.equal(breakdown.search, "17250");
  assert.equal(breakdown.other, "500");
  assert.equal(breakdown.total, "13850");
  assert.equal(breakdown.operations, 8);

  const fallback = readBreakdown(
    partialOverview({
      usage: {
        breakdown: [
          { meterKey: "agent_ai_cost", creditsUsed: "200", operations: "1" },
          { meterKey: "agent_web_search_cost", creditsUsed: "300", operations: "1" },
        ],
      },
    }),
  );
  assert.equal(fallback.total, "500");

  const empty = readBreakdown(partialOverview({ usage: null }));
  assert.deepEqual(empty, { models: "0", search: "0", other: "0", total: "0", operations: 0 });
});

test("billing ledger parser keeps valid entries and skips malformed rows", () => {
  const entries = readLedger(
    partialOverview({
      ledger: [
        {
          id: "crl_1",
          type: "grant",
          amount: "1000000",
          balanceAfter: "1000000",
          reference: "starter",
          createdAt: "2026-01-01T00:00:00.000Z",
        },
        {
          id: "crl_2",
          type: "debit",
          amount: "-5750",
          balanceAfter: "994250",
        },
        { id: "", type: "grant", amount: "1" },
        null,
      ],
    }),
  );
  assert.equal(entries.length, 2);
  assert.equal(entries[0]!.type, "grant");
  assert.equal(entries[0]!.reference, "starter");
  assert.equal(entries[1]!.amount, "-5750");
  assert.equal(entries[1]!.balanceAfter, "994250");
  assert.equal(entries[1]!.reference, null);
  assert.equal(entries[1]!.createdAt, null);
});
