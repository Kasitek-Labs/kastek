import { Link, useNavigate } from "react-router";
import { Minus, Sparkles } from "lucide-react";

import { CheckoutButton } from "@/components/dashboard/billing/checkout-button";
import { Button } from "@/components/ui/button";
import type { AvailablePlanDetails } from "@/lib/billing";
import {
  formatPrice,
  formatUsd,
  growthFeatureGroups,
  limitValue,
  presentationFor,
} from "@/components/dashboard/billing/plan-presentation";
import { PlanDetailsScreen } from "@kasitek-labs/ui/screens/billing";
import "@kasitek-labs/ui/page.css";

function metric(
  details: AvailablePlanDetails,
  key: string,
  unit: string,
): string {
  const value = limitValue(details, key);
  if (value === null || value === 0) return "—";
  return `${value.toLocaleString()} ${unit}`;
}

/**
 * Production plan-details adapter (Plan 03 C12): shared
 * PlanDetailsScreen chrome with real plan limits/entitlements and
 * Paystack checkout preserved.
 */
export function PlanDetailsPage({ details }: { details: AvailablePlanDetails }) {
  const navigate = useNavigate();
  const presentation = presentationFor(details);
  const groups = growthFeatureGroups(details);
  const limits = [
    { label: "Team seats", value: metric(details, "limit.team_seats", "seats") },
    { label: "Connected channels", value: metric(details, "limit.connected_channels", "channels") },
    { label: "Campaign recipients", value: metric(details, "limit.campaign_recipients", "per month") },
    { label: "Social posts", value: metric(details, "limit.social_publishes", "per month") },
    { label: "API requests", value: metric(details, "limit.public_api_requests", "per month") },
  ];

  return (
    <PlanDetailsScreen
      title={details.name}
      description={presentation.tagline}
      ribbon="KasiTek Growth"
      priceLabel={formatPrice(details.amountMinor, details.currency)}
      periodSuffix="per month"
      creditsLabel={
        details.creditsPerPeriod && details.creditsPerPeriod > 0
          ? `${formatUsd(details.creditsPerPeriod)} AI usage`
          : "No AI usage"
      }
      limits={limits}
      features={groups.filter((group) => group.included).map((group) => group.label)}
      backHref="/upgrade"
      onNavigateItem={(href) => navigate(href)}
      action={
        details.amountMinor && details.amountMinor > 0 ? (
          <CheckoutButton
            planKey={details.key}
            disabled={!details.checkoutReady}
            label={details.checkoutReady ? `Choose ${details.name}` : "Checkout unavailable"}
          />
        ) : (
          <Button className="w-full" variant="outline" disabled>
            Free plan
          </Button>
        )
      }
    >
      <p className="text-center text-[11px] text-muted-foreground">
        Cancel anytime. Secure checkout via Paystack.
      </p>

      <section className="lab-section p-5">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <Sparkles className="size-4 text-primary" />
          {presentation.support}
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Support included with this plan.
        </p>
      </section>

      {groups.some((group) => !group.included) ? (
        <section className="lab-section p-5">
          <h2 className="mb-3 text-sm font-semibold">Not included</h2>
          <ul className="divide-y">
            {groups.filter((group) => !group.included).map((group) => (
              <li key={group.label} className="flex items-center justify-between gap-4 py-2.5 text-sm">
                <span className="flex items-center gap-3 text-muted-foreground">
                  <Minus className="size-4 shrink-0 text-muted-foreground/40" />
                  {group.label}
                </span>
                <span className="text-xs text-muted-foreground">Not included</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="lab-section flex flex-wrap items-center justify-between gap-4 p-5">
        <div>
          <h2 className="text-sm font-semibold">Compare this plan with the others</h2>
          <p className="mt-1 text-sm text-muted-foreground">See seats, volume and features side by side.</p>
        </div>
        <Button asChild variant="outline">
          <Link to="/upgrade">Compare plans</Link>
        </Button>
      </section>
    </PlanDetailsScreen>
  );
}
