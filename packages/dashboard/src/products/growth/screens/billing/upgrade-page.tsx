import * as React from "react";
import { ArrowRight, Check } from "@/shared/icons";
import { useNavigate } from "react-router";
import { toast } from "sonner";

import { Button } from "@kasitek-labs/ui/button";

import { LabPage, LabPageLayout, LabPill } from "@/shared/components/lab-page";

type BillingPeriod = "monthly" | "annual";

const plans = [
  {
    name: "Starter",
    description: "For a small team getting started.",
    monthly: 0,
    annual: 0,
    features: ["1 workspace", "1,000 contacts", "2 team members", "Campaigns and inbox"],
    current: false,
  },
  {
    name: "Growth",
    description: "For a team running marketing and support together.",
    monthly: 499,
    annual: 4990,
    features: ["3 workspaces", "10,000 contacts", "5 team members", "Analytics and agents", "Priority support"],
    current: true,
  },
  {
    name: "Scale",
    description: "For larger teams and client portfolios.",
    monthly: 1299,
    annual: 12990,
    features: ["Unlimited workspaces", "50,000 contacts", "15 team members", "Advanced reporting", "Dedicated support"],
    current: false,
  },
];

function formatRand(value: number) {
  return `R${value.toLocaleString("en-US")}`;
}

export function UpgradePage() {
  const navigate = useNavigate();
  const [period, setPeriod] = React.useState<BillingPeriod>("monthly");

  return (
    <LabPageLayout>
      <LabPage
        title="Upgrade"
        description="Choose the plan that fits this workspace."
        actions={
          <Button variant="outline" onClick={() => navigate("/growth/workspace/settings?section=billing")}>
            Billing
          </Button>
        }
        toolbar={
          <div className="lab-toolbar">
            <div className="flex rounded-md border p-0.5">
              {(["monthly", "annual"] as BillingPeriod[]).map((value) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setPeriod(value)}
                  className={`rounded px-3 py-1.5 text-xs font-medium capitalize transition-colors ${
                    period === value
                      ? "bg-secondary text-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {value}
                </button>
              ))}
            </div>
            <span className="text-[11px] text-muted-foreground">
              Annual billing includes two months free.
            </span>
          </div>
        }
      >
        <div className="lab-card-grid">
          {plans.map((plan) => (
            <div
              key={plan.name}
              className={`lab-card flex flex-col ${
                plan.current ? "border-[var(--brand)] ring-1 ring-[var(--brand)]" : ""
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-base font-semibold">{plan.name}</p>
                  <p className="mt-1 text-xs leading-5 text-muted-foreground">{plan.description}</p>
                </div>
                {plan.current ? <LabPill tone="info">Current</LabPill> : null}
              </div>
              <p className="mt-5 text-3xl font-semibold tracking-tight">
                {formatRand(period === "monthly" ? plan.monthly : plan.annual)}
                <span className="ml-1 text-xs font-normal text-muted-foreground">
                  /{period === "monthly" ? "month" : "year"}
                </span>
              </p>
              <ul className="mt-4 flex-1 space-y-2 text-xs text-muted-foreground">
                {plan.features.map((feature) => (
                  <li key={feature} className="flex items-start gap-2">
                    <Check className="mt-0.5 size-3.5 shrink-0 text-[var(--success)]" />
                    <span>{feature}</span>
                  </li>
                ))}
              </ul>
              <Button
                variant={plan.current ? "outline" : "default"}
                className="mt-5 w-full"
                disabled={plan.current}
                onClick={() => toast.success(`${plan.name} selected — demo only.`)}
              >
                {plan.current ? "Current plan" : "Choose plan"}
                {!plan.current ? <ArrowRight className="size-4" /> : null}
              </Button>
            </div>
          ))}
        </div>
      </LabPage>
    </LabPageLayout>
  );
}
