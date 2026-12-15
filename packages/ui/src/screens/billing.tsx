import * as React from "react";
import { ArrowRightIcon, CheckIcon } from "../shell/icons.js";
import { toast } from "sonner";

import { billingAllowance } from "../billing-allowance.js";
import { Button } from "../button.js";
import { Page, PageLayout, Pill } from "../page.js";
import { Progress } from "../progress.js";
import { cn } from "../utils.js";

/**
 * Shared Upgrade/Billing screens (Plan 03 C12).
 * One plan-picker for Lab/Demo and production (Growth + Agency):
 * plan cards with price, credits, limits and features, trial banner,
 * AI-usage allowance, and checkout entry. Adapters supply plans and
 * mutations — simulated selection in the Lab (no real transactions),
 * real billing-service checkout/trial APIs in production.
 */

export type SharedPlan = {
  key: string;
  name: string;
  description?: string;
  ribbon?: string | null;
  priceLabel?: string;
  periodSuffix?: string;
  /** Price per period when a period toggle is shown (Lab). */
  priceByPeriod?: Record<string, string>;
  creditsLabel?: string;
  limits?: { label: string; value: string }[];
  features?: string[];
  current?: boolean;
  renewsLabel?: string;
  supportLabel?: string;
  detailsHref?: string;
  /** Checkout/choose action override (e.g. prod CheckoutButton). */
  action?: React.ReactNode;
  actionLabel?: string;
  actionDisabled?: boolean;
  hideAction?: boolean;
  onChoose?: () => void | Promise<void>;
};

export type BillingAllowanceProps = {
  used: number;
  available: number;
  usedLabel?: string;
  availableLabel?: string;
};

export function BillingAllowance({ used, available, usedLabel, availableLabel }: BillingAllowanceProps) {
  const allowance = billingAllowance({ used, available });
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-xs">
        <span className="text-muted-foreground">{usedLabel ?? `${used.toLocaleString()} used`}</span>
        <span className="tabular-nums">{availableLabel ?? `${available.toLocaleString()} available`}</span>
      </div>
      <Progress value={allowance.percent} className="h-1.5" />
      {allowance.exhausted ? (
        <p className="text-xs text-destructive">Allowance exhausted — upgrade or top up credits to continue.</p>
      ) : allowance.approaching ? (
        <p className="text-xs text-status-attention">Allowance running low.</p>
      ) : null}
    </div>
  );
}

export type UpgradeScreenProps = {
  title?: string;
  description?: string;
  plans: SharedPlan[];
  periods?: { value: string; label: string }[];
  periodHint?: string;
  trial?: {
    title: string;
    description?: string;
    actionLabel?: string;
    onStart: () => Promise<void>;
  };
  allowance?: BillingAllowanceProps;
  topSummary?: React.ReactNode;
  bottomSections?: React.ReactNode;
  headerActions?: React.ReactNode;
  onNavigateItem?: (href: string) => void;
  backHref?: string;
};

export function UpgradeScreen({
  title = "Upgrade",
  description,
  plans,
  periods,
  periodHint,
  trial,
  allowance,
  topSummary,
  bottomSections,
  headerActions,
  onNavigateItem,
  backHref,
}: UpgradeScreenProps) {
  const [period, setPeriod] = React.useState(periods?.[0]?.value ?? "monthly");
  const [trialBusy, setTrialBusy] = React.useState(false);
  const [trialError, setTrialError] = React.useState("");

  async function startTrial() {
    if (!trial || trialBusy) return;
    setTrialBusy(true);
    setTrialError("");
    try {
      await trial.onStart();
    } catch {
      setTrialError("The trial could not be started. Try again.");
      setTrialBusy(false);
    }
  }

  return (
    <PageLayout>
      <Page
        title={title}
        description={description}
        backHref={backHref}
        backLabel="Billing"
        onNavigateItem={onNavigateItem}
        actions={headerActions}
        toolbar={
          periods ? (
            <div className="lab-toolbar">
              <div className="flex rounded-md border p-0.5" role="group" aria-label="Billing period">
                {periods.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={period === option.value}
                    onClick={() => setPeriod(option.value)}
                    className={cn(
                      "rounded px-3 py-1.5 text-xs font-medium capitalize transition-colors",
                      period === option.value ? "bg-secondary text-foreground" : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
              {periodHint ? <span className="text-[11px] text-muted-foreground">{periodHint}</span> : null}
            </div>
          ) : undefined
        }
      >
        {topSummary}

        {trial ? (
          <div className="mb-5 flex flex-wrap items-center justify-between gap-4 rounded-xl border px-4 py-3">
            <div className="min-w-0">
              <p className="text-sm font-medium text-foreground">{trial.title}</p>
              {trial.description ? <p className="mt-0.5 text-xs text-muted-foreground">{trial.description}</p> : null}
              {trialError ? <p className="mt-1 text-xs text-destructive">{trialError}</p> : null}
            </div>
            <Button size="sm" onClick={() => void startTrial()} disabled={trialBusy}>
              {trialBusy ? "Starting…" : (trial.actionLabel ?? "Start trial")}
            </Button>
          </div>
        ) : null}

        {allowance ? (
          <section className="lab-section mb-5 p-4">
            <h2 className="mb-3 text-sm font-semibold">AI usage allowance</h2>
            <BillingAllowance {...allowance} />
          </section>
        ) : null}

        {plans.length === 0 ? (
          <p className="border-t py-6 text-sm text-muted-foreground">No plans are available right now.</p>
        ) : (
        <div className="lab-card-grid">
          {plans.map((plan) => {
            const priceLabel = plan.priceByPeriod?.[period] ?? plan.priceLabel ?? "";
            const periodSuffix = plan.priceByPeriod ? `/${period === "annual" ? "year" : "month"}` : plan.periodSuffix;
            return (
              <article
                key={plan.key}
                className={cn("lab-card flex flex-col", plan.current && "border-[var(--brand)] ring-1 ring-[var(--brand)]")}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    {plan.ribbon && !plan.current ? (
                      <p className="mb-1 text-[11px] font-medium uppercase tracking-[0.12em] text-primary">{plan.ribbon}</p>
                    ) : null}
                    <p className="text-base font-semibold">{plan.name}</p>
                    {plan.description ? <p className="mt-1 text-xs leading-5 text-muted-foreground">{plan.description}</p> : null}
                  </div>
                  {plan.current ? <Pill tone="info">Current</Pill> : null}
                </div>

                <p className="mt-5 text-3xl font-semibold tracking-tight">
                  {priceLabel}
                  {periodSuffix ? (
                    <span className="ml-1 text-xs font-normal text-muted-foreground">{periodSuffix}</span>
                  ) : null}
                </p>
                {plan.creditsLabel ? <p className="mt-1 text-xs text-muted-foreground">{plan.creditsLabel}</p> : null}
                {plan.current && plan.renewsLabel ? (
                  <p className="mt-1 text-xs text-muted-foreground">{plan.renewsLabel}</p>
                ) : null}

                {plan.limits?.length ? (
                  <dl className="mt-5 divide-y border-y py-1 text-sm">
                    {plan.limits.map((limit) => (
                      <div key={limit.label} className="flex items-baseline justify-between gap-3 py-2">
                        <dt className="text-muted-foreground">{limit.label}</dt>
                        <dd className="text-foreground">{limit.value}</dd>
                      </div>
                    ))}
                  </dl>
                ) : null}

                {plan.features?.length ? (
                  <ul className="mt-4 flex-1 space-y-2 text-xs text-muted-foreground">
                    {plan.features.map((feature) => (
                      <li key={feature} className="flex items-start gap-2">
                        <CheckIcon className="mt-0.5 size-3.5 shrink-0 text-[var(--success)]" />
                        <span>{feature}</span>
                      </li>
                    ))}
                  </ul>
                ) : null}

                {!plan.hideAction ? (
                  <div className="mt-auto pt-5">
                    {plan.action ??
                      (plan.current ? (
                        <div className="space-y-2">
                          <p className="text-xs font-medium text-primary">Your current plan</p>
                          <Button variant="outline" className="w-full" disabled>
                            {plan.actionLabel ?? "Current plan"}
                          </Button>
                        </div>
                      ) : (
                        <Button
                          variant="default"
                          className="w-full"
                          disabled={plan.actionDisabled}
                          onClick={() => {
                            if (plan.onChoose) void plan.onChoose();
                            else toast.success(`${plan.name} selected — demo only.`);
                          }}
                        >
                          {plan.actionLabel ?? `Choose ${plan.name}`}
                          <ArrowRightIcon className="size-4" />
                        </Button>
                      ))}
                    {plan.supportLabel || plan.detailsHref ? (
                      <div className="mt-2 flex items-center justify-between gap-3 text-xs text-muted-foreground">
                        <span>{plan.supportLabel ?? ""}</span>
                        {plan.detailsHref ? (
                          <a
                            href={plan.detailsHref}
                            className="inline-flex items-center gap-1 text-foreground/80 hover:text-foreground"
                            onClick={(event) => {
                              if (!onNavigateItem) return;
                              event.preventDefault();
                              onNavigateItem(plan.detailsHref!);
                            }}
                          >
                            Details <ArrowRightIcon className="size-3" />
                          </a>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </article>
            );
          })}
        </div>
        )}

        {bottomSections}
      </Page>
    </PageLayout>
  );
}

export type PlanDetailsScreenProps = {
  title: string;
  description?: string;
  priceLabel: string;
  periodSuffix?: string;
  creditsLabel?: string;
  limits: { label: string; value: string }[];
  features?: string[];
  ribbon?: string | null;
  action?: React.ReactNode;
  backHref?: string;
  onNavigateItem?: (href: string) => void;
  children?: React.ReactNode;
};

export function PlanDetailsScreen({
  title,
  description,
  priceLabel,
  periodSuffix,
  creditsLabel,
  limits,
  features,
  ribbon,
  action,
  backHref,
  onNavigateItem,
  children,
}: PlanDetailsScreenProps) {
  return (
    <PageLayout>
      <Page title={title} description={description} backHref={backHref} backLabel="Plans" onNavigateItem={onNavigateItem}>
        <div className="space-y-5">
          <section className="lab-section space-y-4 p-5">
            {ribbon ? (
              <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-primary">{ribbon}</p>
            ) : null}
            <div className="flex flex-wrap items-baseline gap-2">
              <p className="text-4xl font-semibold tracking-tight">{priceLabel}</p>
              {periodSuffix ? <p className="text-xs text-muted-foreground">{periodSuffix}</p> : null}
            </div>
            {creditsLabel ? <p className="text-sm text-muted-foreground">{creditsLabel}</p> : null}
            {action ? <div className="max-w-xs">{action}</div> : null}
          </section>

          {limits.length ? (
            <section className="lab-section p-5">
              <h2 className="mb-3 text-sm font-semibold">Limits</h2>
              <dl className="divide-y text-sm">
                {limits.map((limit) => (
                  <div key={limit.label} className="flex items-baseline justify-between gap-3 py-2">
                    <dt className="text-muted-foreground">{limit.label}</dt>
                    <dd className="font-medium">{limit.value}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ) : null}

          {features?.length ? (
            <section className="lab-section p-5">
              <h2 className="mb-3 text-sm font-semibold">Included</h2>
              <ul className="space-y-2 text-sm text-muted-foreground">
                {features.map((feature) => (
                  <li key={feature} className="flex items-start gap-2">
                    <CheckIcon className="mt-0.5 size-3.5 shrink-0 text-[var(--success)]" />
                    <span>{feature}</span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {children}
        </div>
      </Page>
    </PageLayout>
  );
}
