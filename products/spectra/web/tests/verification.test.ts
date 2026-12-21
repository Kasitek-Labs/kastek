import test from "node:test";
import assert from "node:assert/strict";
import { normalizeVerifications, verificationCounts, verificationStatusLabel } from "../src/lib/verification.js";

test("normalizeVerifications keeps typed verifier assertions and drops malformed rows", () => {
  const normalized = normalizeVerifications([
    {
      schemaVersion: "1.0",
      assertionId: "assertion_abc",
      assertionIndex: 0,
      label: "text:contains",
      verifier: { id: "text:contains", version: "0.2.0", type: "text", graderIndex: 0, specDigest: "a".repeat(64) },
      status: "failed",
      errorCategory: "assertion_failed",
      expected: 'final output contains "done"',
      actual: "received other",
      score: 0,
      weight: 1,
      hardGate: false,
      required: true,
      dimension: "completion",
      evidenceRefs: [{ kind: "final_output", ref: "final_output", digest: "b".repeat(64) }],
      recordedAt: "2026-12-21T18:00:00.000Z",
      evidenceDigest: "c".repeat(64),
      source: { kind: "trial", trialId: "case:1", runId: "run-1", ignored: 42 },
    },
    { assertionId: "bad-status", status: "passing" },
    { label: "missing id", status: "passed" },
  ]);
  assert.equal(normalized.length, 1);
  assert.equal(normalized[0]?.status, "failed");
  assert.equal(normalized[0]?.errorCategory, "assertion_failed");
  assert.equal(normalized[0]?.verifier.version, "0.2.0");
  assert.deepEqual(normalized[0]?.evidenceRefs, [{ kind: "final_output", ref: "final_output", digest: "b".repeat(64) }]);
  assert.deepEqual(normalized[0]?.source, { kind: "trial", trialId: "case:1", runId: "run-1" });
});

test("verificationCounts separates failures from unavailable evidence and permission interruptions", () => {
  const verifications = normalizeVerifications([
    { assertionId: "a", status: "passed", verifier: { id: "text", version: "0.2.0" }, expected: "x", actual: "x" },
    { assertionId: "b", status: "failed", errorCategory: "assertion_failed", verifier: { id: "text", version: "0.2.0" }, expected: "x", actual: "y" },
    { assertionId: "c", status: "inconclusive", errorCategory: "unavailable_evidence", verifier: { id: "transcript_limits", version: "0.2.0" }, expected: "limit", actual: "cannot be verified" },
    { assertionId: "d", status: "error", errorCategory: "permission_denied", verifier: { id: "outcome_state", version: "0.2.0" }, expected: "state", actual: "forbidden" },
    { assertionId: "e", status: "inconclusive", errorCategory: "interrupted", verifier: { id: "text", version: "0.2.0" }, expected: "x", actual: "aborted" },
  ]);
  assert.deepEqual(verificationCounts(verifications), {
    total: 5,
    passed: 1,
    failed: 1,
    inconclusive: 2,
    skipped: 0,
    error: 1,
    byErrorCategory: {
      assertion_failed: 1,
      unavailable_evidence: 1,
      permission_denied: 1,
      interrupted: 1,
    },
  });
  assert.equal(verificationStatusLabel(verifications[2]!), "inconclusive · unavailable evidence");
  assert.equal(verificationStatusLabel(verifications[0]!), "passed");
});
