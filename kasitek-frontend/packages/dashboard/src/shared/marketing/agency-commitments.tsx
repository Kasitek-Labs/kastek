import { Link } from "react-router";
import { LabPill, LabStatCard, LabStatGrid } from "@/shared/components/lab-page";
import type { LabState } from "./lab-state";
import type { MarketingWorkspaceContext } from "./marketing-types";
import { useMarketingStore } from "./marketing-store";
import {
  evaluateCommitments,
  evaluateDeliveryExceptions,
  type CommitmentProgress,
} from "./agency-commitments-model";

export { evaluateCommitments, evaluateDeliveryExceptions, type CommitmentProgress };

export function AgencyCommitmentsSection({
  state,
  context,
  compact = false,
}: {
  state: LabState;
  context: MarketingWorkspaceContext;
  compact?: boolean;
}) {
  const { workspaceTimeZone } = useMarketingStore();
  const rows = evaluateCommitments(state, workspaceTimeZone);
  const exceptions = evaluateDeliveryExceptions(state, workspaceTimeZone);
  const primary = rows[0];

  if (!rows.length) return null;

  return (
    <section className="lab-glass-card space-y-4" aria-label="Retainer commitments">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-foreground">
            Retainer commitments · {primary?.commitment.period}
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            One distinct approved creative counts once regardless of multi-destination publishing or
            retries. Delivery exceptions are tracked separately.
          </p>
        </div>
        {context.analyticsHref && (
          <Link
            to={context.analyticsHref}
            className="text-xs font-medium text-primary hover:underline"
          >
            Client summary & sign-off →
          </Link>
        )}
      </div>

      {primary && (
        <LabStatGrid>
          <LabStatCard
            label="Promised"
            value={primary.promised}
            hint={`Due ${primary.commitment.dueDate}`}
            href={`${context.contentHref}?view=content`}
          />
          <LabStatCard
            label="Submitted"
            value={primary.submitted}
            hint={`${exceptions.pendingReviews.length} awaiting review`}
            href={`${context.contentHref}?view=reviews`}
          />
          <LabStatCard
            label="Accepted creatives"
            value={primary.accepted}
            hint={
              primary.distinctMultiDestCount
                ? `${primary.distinctMultiDestCount} multi-destination (counted once)`
                : "Exact version approved"
            }
            href={`${context.contentHref}?view=content&status=approved`}
          />
          <LabStatCard
            label="Outstanding"
            value={primary.outstanding}
            hint={primary.overdue ? "Overdue commitment" : `${exceptions.failedAttempts.length} delivery exceptions`}
            href={
              exceptions.failedAttempts.length
                ? `${context.contentHref}?view=publish`
                : `${context.contentHref}?view=content`
            }
          />
        </LabStatGrid>
      )}

      {!compact && (
        <div className="divide-y rounded-lg border">
          {rows.map((row) => {
            const pct = row.promised
              ? Math.min(100, Math.round((row.accepted / row.promised) * 100))
              : 100;
            return (
              <div key={row.commitment.id} className="space-y-2 p-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <strong className="text-sm text-foreground">{row.commitment.unit}</strong>
                    <span className="ml-2 text-muted-foreground">
                      Owner: {row.commitment.owner} · Reviewer: {row.commitment.reviewer} · Due{" "}
                      {row.commitment.dueDate}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold tabular-nums text-foreground">
                      {row.accepted} / {row.promised} ({pct}%)
                    </span>
                    <LabPill
                      tone={
                        row.outstanding === 0 ? "success" : row.overdue ? "danger" : "warning"
                      }
                    >
                      {row.outstanding === 0
                        ? "Fulfilled"
                        : row.overdue
                          ? `${row.outstanding} overdue`
                          : `${row.outstanding} outstanding`}
                    </LabPill>
                  </div>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-full bg-primary transition-all"
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <p className="text-[11px] text-muted-foreground">
                  Acceptance rule: {row.commitment.acceptanceRule}
                </p>
              </div>
            );
          })}
        </div>
      )}

      {(exceptions.failedAttempts.length > 0 || exceptions.expiredOrDisconnected.length > 0) && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs">
          <span className="text-foreground">
            <strong>Delivery exceptions (separate from acceptance):</strong>{" "}
            {exceptions.failedAttempts.length} publishing issue
            {exceptions.failedAttempts.length === 1 ? "" : "s"} ·{" "}
            {exceptions.expiredOrDisconnected.length} account
            {exceptions.expiredOrDisconnected.length === 1 ? "" : "s"} need connection
          </span>
          <div className="flex flex-wrap gap-3">
            {exceptions.failedAttempts.length > 0 && (
              <Link
                to={`${context.contentHref}?view=publish`}
                className="font-semibold text-foreground underline"
              >
                Recover publishing →
              </Link>
            )}
            {exceptions.expiredOrDisconnected.length > 0 && context.settingsHref && (
              <Link
                to={context.settingsHref}
                className="font-semibold text-foreground underline"
              >
                Check connections →
              </Link>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
