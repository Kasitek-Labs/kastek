import type { VerifierAssertionResult, VerifierEvidenceRef } from "./types";

function rec(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function arr(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function str(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function num(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

const STATUSES = new Set(["passed", "failed", "inconclusive", "skipped", "error"]);

function normalizeRefs(value: unknown): VerifierEvidenceRef[] {
  return arr(value).map(rec).map((ref) => ({
    kind: str(ref.kind, "evidence"),
    ref: str(ref.ref, "unknown"),
    ...(typeof ref.digest === "string" && ref.digest ? { digest: ref.digest } : {}),
  }));
}

/**
 * Normalize persisted per-assertion verifier results from untrusted API /
 * canonical evidence. Invalid entries are dropped rather than rendered as
 * passing assertions.
 */
export function normalizeVerifications(value: unknown): VerifierAssertionResult[] {
  return arr(value)
    .map(rec)
    .filter((item) => typeof item.assertionId === "string" && STATUSES.has(String(item.status)))
    .map((item, index) => {
      const verifier = rec(item.verifier);
      const source = rec(item.source);
      return {
        ...(typeof item.schemaVersion === "string" ? { schemaVersion: item.schemaVersion } : { schemaVersion: "1.0" }),
        assertionId: str(item.assertionId, `assertion-${index + 1}`),
        assertionIndex: typeof item.assertionIndex === "number" ? item.assertionIndex : index,
        label: str(item.label, str(verifier.id, "assertion")),
        verifier: {
          id: str(verifier.id, "unknown"),
          version: str(verifier.version, "unknown"),
          type: str(verifier.type, "unknown"),
          graderIndex: typeof verifier.graderIndex === "number" ? verifier.graderIndex : -1,
          specDigest: str(verifier.specDigest),
        },
        status: String(item.status) as VerifierAssertionResult["status"],
        ...(typeof item.errorCategory === "string" ? { errorCategory: item.errorCategory } : {}),
        expected: str(item.expected, "condition satisfied"),
        actual: str(item.actual ?? item.message, "no observation recorded"),
        ...(typeof item.message === "string" ? { message: item.message } : {}),
        score: num(item.score),
        weight: num(item.weight, 1),
        hardGate: item.hardGate === true,
        required: item.required !== false,
        ...(typeof item.dimension === "string" ? { dimension: item.dimension } : {}),
        evidenceRefs: normalizeRefs(item.evidenceRefs),
        recordedAt: str(item.recordedAt),
        ...(typeof item.evidenceDigest === "string" ? { evidenceDigest: item.evidenceDigest } : {}),
        ...(Object.keys(source).length > 0
          ? {
              source: Object.fromEntries(
                Object.entries(source).filter(([, entry]) => typeof entry === "string"),
              ),
            }
          : {}),
      } satisfies VerifierAssertionResult;
    });
}

export interface VerificationCounts {
  total: number;
  passed: number;
  failed: number;
  inconclusive: number;
  skipped: number;
  error: number;
  byErrorCategory: Record<string, number>;
}

export function verificationCounts(verifications: readonly VerifierAssertionResult[]): VerificationCounts {
  const counts: VerificationCounts = {
    total: verifications.length,
    passed: 0,
    failed: 0,
    inconclusive: 0,
    skipped: 0,
    error: 0,
    byErrorCategory: {},
  };
  for (const verification of verifications) {
    counts[verification.status] += 1;
    if (verification.errorCategory) {
      counts.byErrorCategory[verification.errorCategory] = (counts.byErrorCategory[verification.errorCategory] ?? 0) + 1;
    }
  }
  return counts;
}

export function verificationStatusLabel(verification: VerifierAssertionResult): string {
  if (verification.errorCategory) return `${verification.status} · ${verification.errorCategory.replaceAll("_", " ")}`;
  return verification.status;
}
