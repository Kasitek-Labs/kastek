import { Fragment, useState } from "react";
import { ArrowRight, Check, Minus } from "lucide-react";
import { cn } from "@/lib/utils";
import { Link, useNavigate } from "react-router";

import { CheckoutButton } from "@/components/dashboard/billing/checkout-button";
import { Button } from "@/components/ui/button";
import {
  startBillingTrial,
  type AvailablePlan,
  type BillingSummary,
  type BillingTrial,
} from "@/lib/billing";
import {
  formatPrice,
  formatUsd,
  GROWTH_COMPARISON,
  growthFeatureGroups,
  limitValue,
  presentationFor,
} from "@/components/dashboard/billing/plan-presentation";
import { UpgradeScreen, type SharedPlan } from "@kasitek-labs/ui/screens/billing";
import "@kasitek-labs/ui/page.css";

function metricValue(plan: AvailablePlan, key: string, empty = "—") {
  const value = limitValue(plan, key);
  if (value === null || value === 0) return empty;
  return value.toLocaleString();
}

/** Plan keys come from several sources: the catalogue key, the billing service key and the display
 * name. Compare on a stable slug rather than assuming they are identical. */
function planSlug(value: string | null | undefined): string {
  return (value ?? "")
    .toLowerCase()
    .replace(/kasitek\s+/g, "")
    .replace(/\b(monthly|plan)\b/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * Production upgrade adapter (Plan 03 C12): real billing-service plans,
 * trials, and Paystack checkout (CheckoutButton) preserved; plan-card
 * chrome comes from the shared @kasitek-labs/ui UpgradeScreen.
 */
export function UpgradePage({
  plans,
  summary,
  trial,
}: {
  plans: AvailablePlan[];
  summary: BillingSummary | null;
  trial: BillingTrial | null;
}) {
  const navigate = useNavigate();
  const [trialBusy, setTrialBusy] = useState(false);

  async function beginTrial() {
    setTrialBusy(true);
    try {
      await startBillingTrial();
      window.location.reload();
    } catch (cause) {
      setTrialBusy(false);
      throw cause;
    }
  }

  // The summary can carry several products. This page is the Growth plan, so the
  // current plan must come from that product rather than the first entry.
  const currentSubscription =
    (summary?.products ?? []).find(
      (product) => product.key === "growth" && product.subscriptionId && product.hasAccess,
    ) ?? null;
  const currentPlan =
    (currentSubscription
      ? plans.find((plan) => plan.key === currentSubscription.planKey) ??
        plans.find((plan) => planSlug(plan.name) === planSlug(currentSubscription.planName)) ??
        plans.find((plan) => planSlug(plan.key) === planSlug(currentSubscription.planKey))
      : plans.find((plan) => Number(plan.amountMinor ?? 0) === 0)) ?? null;
  const currentPlanKey = currentPlan?.key ?? null;

  const sharedPlans: SharedPlan[] = plans.map((plan) => {
    const presentation = presentationFor(plan);
    const isFree = Number(plan.amountMinor ?? 0) === 0;
    const current = plan.key === currentPlanKey;
    const canTrial = trial?.eligible === true && trial.planKey === plan.key && !current;
    const actionLabel = canTrial ? "Start 14-day trial" : isFree ? "Free plan" : `Choose ${plan.name}`;

    const action = current ? (
      <div className="space-y-2">
        <p className="text-xs font-medium text-primary">Your current plan</p>
        <Button asChild className="w-full" variant="outline">
          <Link to="/billing">Manage billing</Link>
        </Button>
      </div>
    ) : canTrial ? (
      <Button className="w-full" onClick={() => void beginTrial()} disabled={trialBusy}>
        {trialBusy ? "Starting…" : actionLabel}
      </Button>
    ) : isFree ? (
      <Button className="w-full" variant="outline" disabled>
        {actionLabel}
      </Button>
    ) : (
      <CheckoutButton
        planKey={plan.key}
        disabled={!plan.checkoutReady || trialBusy}
        label={plan.checkoutReady ? actionLabel : "Checkout unavailable"}
        variant={presentation.recommended ? "default" : "outline"}
      />
    );

    return {
      key: plan.key,
      name: plan.name,
      description: presentation.tagline,
      ribbon: presentation.recommended && !current ? (presentation.ribbon ?? "Most popular") : null,
      priceLabel: formatPrice(plan.amountMinor, plan.currency),
      periodSuffix: "/ month",
      creditsLabel:
        plan.creditsPerPeriod && plan.creditsPerPeriod > 0 ? `${formatUsd(plan.creditsPerPeriod)} AI usage` : undefined,
      renewsLabel:
        current && currentSubscription?.currentPeriodEnd
          ? `${currentSubscription.cancelAtPeriodEnd ? "Access ends" : "Renews"} ${new Date(currentSubscription.currentPeriodEnd).toLocaleDateString("en-ZA", { dateStyle: "medium" })}`
          : undefined,
      limits: [
        { label: "AI usage", value: plan.creditsPerPeriod && plan.creditsPerPeriod > 0 ? formatUsd(plan.creditsPerPeriod) : "None" },
        { label: "Seats", value: metricValue(plan, "limit.team_seats") },
        { label: "Channels", value: metricValue(plan, "limit.connected_channels") },
        { label: "Recipients / mo", value: metricValue(plan, "limit.campaign_recipients") },
        { label: "Posts / mo", value: metricValue(plan, "limit.social_publishes") },
      ],
      features: growthFeatureGroups(plan).filter((group) => group.included).map((group) => group.label),
      current,
      supportLabel: presentation.support,
      detailsHref: `/upgrade/${encodeURIComponent(plan.key)}`,
      action,
    };
  });

  return (
    <UpgradeScreen
      title="Plans"
      description="Conversations, campaigns and content on one monthly plan."
      plans={sharedPlans}
      trial={
        trial?.eligible
          ? {
              title: `Try ${plans.find((plan) => plan.key === trial.planKey)?.name ?? "Growth"} free for ${trial.days} days`,
              description: "No card required. Returns to Free when the trial ends.",
              actionLabel: "Start trial",
              onStart: beginTrial,
            }
          : undefined
      }
      headerActions={
        <Button asChild variant="ghost">
          <Link to="/billing">Billing</Link>
        </Button>
      }
      onNavigateItem={(href) => navigate(href)}
      bottomSections={
        <>
          <p className="mt-3 text-xs text-muted-foreground">Prices exclude VAT where applicable.</p>
          {plans.length ? (
            <details open className="group mt-8 border-t pt-4">
              <summary className="flex cursor-pointer list-none items-center justify-between py-2 text-sm font-semibold text-foreground [&::-webkit-details-marker]:hidden">
                Compare plans
                <ArrowRight className="size-4 text-muted-foreground transition-transform group-open:rotate-90" />
              </summary>
              <div className="mt-2 overflow-x-auto">
                <table className="w-full min-w-[760px] text-left text-sm">
                  <thead>
                    <tr className="border-b">
                      <th className="min-w-[170px] py-3 pr-4 text-xs font-medium uppercase tracking-[0.12em] text-muted-foreground">Plan</th>
                      {plans.map((plan) => (
                        <th key={plan.key} className={cn("min-w-[130px] py-3 pr-4 align-bottom font-normal", plan.key === currentPlanKey && "text-foreground")}>
                          <span className="block text-sm font-semibold text-foreground">{plan.name}</span>
                          <span className="mt-0.5 block text-xs text-muted-foreground">{formatPrice(plan.amountMinor, plan.currency)} / mo</span>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {GROWTH_COMPARISON.map((group) => (
                      <FragmentGroup key={group.label} label={group.label} rows={group.rows} plans={plans} currentPlanKey={currentPlanKey} />
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          ) : null}
          <p className="mt-8 border-t pt-4 text-xs leading-5 text-muted-foreground">
            Monthly billing through Paystack. Included AI usage renews each period and is shown in USD. For higher
            volume, onboarding or custom terms, contact us.
          </p>
        </>
      }
    />
  );
}

function FragmentGroup({
  label,
  rows,
  plans,
  currentPlanKey,
}: {
  label: string;
  rows: (typeof GROWTH_COMPARISON)[number]["rows"];
  plans: AvailablePlan[];
  currentPlanKey: string | null;
}) {
  return (
    <Fragment>
      <tr className="border-b border-border">
        <th
          colSpan={plans.length + 1}
          className="py-2 pr-4 text-left text-[11px] font-medium uppercase tracking-[0.12em] text-muted-foreground"
        >
          {label}
        </th>
      </tr>
      {rows.map((row) => (
        <tr key={row.label} className="border-b border-border last:border-0">
          <td className="py-2.5 pr-4 text-sm text-muted-foreground">{row.label}</td>
          {plans.map((plan) => {
            const cell = row.cell(plan);
            return (
              <td
                key={plan.key}
                className={cn(
                  "py-2.5 pr-4 text-sm text-foreground",
                  plan.key === currentPlanKey && "text-foreground",
                )}
              >
                {cell.kind === "included" ? (
                  <Check className="size-4 text-primary" aria-label="Included" />
                ) : cell.kind === "excluded" ? (
                  <Minus className="size-4 text-muted-foreground/40" aria-label="Not included" />
                ) : (
                  <span>{cell.value}</span>
                )}
              </td>
            );
          })}
        </tr>
      ))}
    </Fragment>
  );
}
