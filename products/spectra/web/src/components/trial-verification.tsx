import { CodeBlock } from "@kasitek-labs/ui/code";
import { Disclosure } from "@kasitek-labs/ui/disclosure";
import type { VerifierAssertionResult } from "../lib/types";
import { verificationCounts, verificationStatusLabel } from "../lib/verification";
import { Notice } from "./ui";

function formatValue(value: unknown): string {
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function statusClass(status: VerifierAssertionResult["status"]): string {
  if (status === "passed") return "chip-improved";
  if (status === "failed" || status === "error") return "chip-regressed";
  return "";
}

export function TrialVerificationList({ verifications }: { verifications: VerifierAssertionResult[] }) {
  if (verifications.length === 0) return null;
  const counts = verificationCounts(verifications);
  const categorySummary = Object.entries(counts.byErrorCategory)
    .map(([category, count]) => `${category.replaceAll("_", " ")} ${count}`)
    .join(" · ");
  return (
    <Disclosure
      className="run-log verification-details"
      data-testid="trial-verification-details"
      summaryClassName="muted small"
      summary={
        <>
          Verification assertions · {counts.total} total · {counts.passed} passed · {counts.failed} failed
          {counts.inconclusive > 0 ? ` · ${counts.inconclusive} inconclusive` : ""}
          {counts.error > 0 ? ` · ${counts.error} error` : ""}
          {categorySummary ? ` · ${categorySummary}` : ""}
        </>
      }
    >
      <div className="verification-list">
        {verifications.map((verification) => (
          <article
            key={verification.assertionId}
            className={`verification-item verification-${verification.status}`}
            data-assertion-id={verification.assertionId}
          >
            <header className="verification-head">
              <div>
                <strong>{verification.label}</strong>{" "}
                <code className="muted small">
                  {verification.verifier.id}@{verification.verifier.version}
                </code>
              </div>
              <div className="verification-badges">
                <span className={`chip ${statusClass(verification.status)}`}>{verificationStatusLabel(verification)}</span>
                {verification.hardGate ? <span className="chip">hard gate</span> : null}
                {verification.required === false ? <span className="chip">optional</span> : null}
                <span className="chip">{verification.dimension ?? verification.verifier.type}</span>
              </div>
            </header>
            {verification.status === "error" && verification.actual ? (
              <Notice tone="error">{verification.actual}</Notice>
            ) : null}
            {verification.status === "inconclusive" ? (
              <Notice tone="warning">
                Assertion could not be verified ({verification.errorCategory ?? "inconclusive"}): {verification.actual}
              </Notice>
            ) : null}
            <dl className="verification-fields">
              <div>
                <dt>Expected</dt>
                <dd>{verification.expected}</dd>
              </div>
              <div>
                <dt>Observed</dt>
                <dd>{verification.actual}</dd>
              </div>
            </dl>
            <Disclosure
              className="run-log"
              summaryClassName="muted small"
              summary={
                <>
                  Verifier provenance · {verification.evidenceRefs.length} evidence reference
                  {verification.evidenceRefs.length === 1 ? "" : "s"}
                  {verification.recordedAt ? ` · ${verification.recordedAt}` : ""}
                </>
              }
            >
              <div className="stack">
                <div className="muted small">
                  spec digest <code>{verification.verifier.specDigest ? `${verification.verifier.specDigest.slice(0, 16)}…` : "unknown"}</code>
                  {verification.evidenceDigest ? (
                    <>
                      {" "}· evidence digest <code>{verification.evidenceDigest.slice(0, 16)}…</code>
                    </>
                  ) : null}
                  {verification.source?.kind ? ` · source ${verification.source.kind}` : ""}
                  {verification.source?.trialId ? ` ${verification.source.trialId}` : ""}
                </div>
                {verification.evidenceRefs.length > 0 ? (
                  <ul className="verification-refs">
                    {verification.evidenceRefs.map((ref, index) => (
                      <li key={`${ref.kind}:${ref.ref}:${index}`}>
                        <span className="chip">{ref.kind}</span>{" "}
                        <code>{ref.ref}</code>
                        {ref.digest ? <span className="muted small"> · {ref.digest.slice(0, 12)}…</span> : null}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="muted small">No evidence reference was recorded for this assertion.</p>
                )}
                <Disclosure className="run-log" summaryClassName="muted small" summary="Raw assertion result">
                  <CodeBlock code={formatValue(verification)} copyable={false} />
                </Disclosure>
              </div>
            </Disclosure>
          </article>
        ))}
      </div>
    </Disclosure>
  );
}
