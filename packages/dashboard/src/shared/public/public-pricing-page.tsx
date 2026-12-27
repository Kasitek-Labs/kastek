import * as React from "react";
import { ArrowRight, ArrowUpRight, Check } from "lucide-react";
import { Link, useNavigate } from "react-router";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@kasitek-labs/ui/dialog";

import { useRealAuth } from "@/shared/auth/real-auth";
import type { ProductId } from "@/shared/data/types";
import { usePageTitle } from "@/shared/lib/use-page-title";
import {
  accessibleWorkspacesForAccount,
  postAuthDestination,
} from "@/shared/simulation/actions";
import { plansFor, type Plan } from "@/shared/simulation/catalog";
import {
  annualSavingMinor,
  equivalentMonthlyMinor,
  formatZar,
  hasBillingCadence,
  planPriceMinor,
  signupHref,
  type Cadence,
} from "@/shared/simulation/pricing";
import { useDashboardHostOptions } from "@/shared/host-options";
import { useDemoStore } from "@/shared/store/demo-store";
import { DOCS_URL, PUBLIC_SITE_URL, demoAppUrl } from "./public-routes";
import styles from "./public-pricing-page.module.css";

const COPY: Record<
  ProductId,
  {
    brand: string;
    heading: string;
    intro: string;
    home: string;
    homeLabel: string;
    dashboard: string;
  }
> = {
  growth: {
    brand: "ripple",
    heading: "Plans for every stage.",
    intro: "Compare contact limits and team seats.",
    home: "/growth",
    homeLabel: "Ripple",
    dashboard: "/growth/campaigns",
  },
  agency: {
    brand: "vessel",
    heading: "Plans for your agency.",
    intro: "Compare client limits and team seats.",
    home: "/agency",
    homeLabel: "Vessel",
    dashboard: "/agency/overview",
  },
};

function PriceBlock({ plan, cadence }: { plan: Plan; cadence: Cadence }) {
  if (!hasBillingCadence(plan)) {
    return (
      <div className={styles.priceBlock}>
        <p className={styles.price}>{formatZar(0)}</p>
        <p className={styles.priceNote}>Free plan</p>
      </div>
    );
  }

  if (cadence === "annual") {
    return (
      <div className={styles.priceBlock}>
        <p className={styles.price}>
          {formatZar(equivalentMonthlyMinor(plan))}
          <span className={styles.priceUnit}> / month</span>
        </p>
        <p className={styles.priceNote}>{formatZar(plan.annual)} billed annually</p>
        <p className={styles.priceNote}>
          Save {formatZar(annualSavingMinor(plan))} compared with twelve {formatZar(plan.monthly)}{" "}
          payments.
        </p>
      </div>
    );
  }

  return (
    <div className={styles.priceBlock}>
      <p className={styles.price}>
        {formatZar(plan.monthly)}
        <span className={styles.priceUnit}> / month</span>
      </p>
      <p className={styles.priceNote}>Billed monthly</p>
    </div>
  );
}

function PlanCard({
  plan,
  cadence,
  product,
  onChoose,
}: {
  plan: Plan;
  cadence: Cadence;
  product: ProductId;
  onChoose?: () => void;
}) {
  const free = !hasBillingCadence(plan);

  return (
    <article className={styles.card} data-plan={plan.id}>
      <div className={styles.cardTop}>
        <h2 className={styles.cardName}>{plan.name}</h2>
      </div>
      <p className={styles.tagline}>{plan.description}</p>
      <PriceBlock plan={plan} cadence={cadence} />
      <ul className={styles.features}>
        {plan.features.map((feature) => (
          <li key={feature} className={styles.feature}>
            <Check className={styles.check} size={15} aria-hidden="true" />
            <span>{feature}</span>
          </li>
        ))}
      </ul>
      <div className={styles.cardAction}>
        {onChoose ? (
          <button type="button" className={styles.cardCta} onClick={onChoose}>
            <span>{free ? "Get started" : `Choose ${plan.name}`}</span>
            <ArrowRight size={16} aria-hidden="true" />
          </button>
        ) : (
          <Link className={styles.cardCta} to={signupHref(product, plan, cadence)}>
            <span>{free ? "Get started" : `Choose ${plan.name}`}</span>
            <ArrowRight size={16} aria-hidden="true" />
          </Link>
        )}
      </div>
    </article>
  );
}

function ComparePlans({
  product,
  plans,
  cadence,
}: {
  product: ProductId;
  plans: readonly Plan[];
  cadence: Cadence;
}) {
  const rows: Array<{ label: string; value: (plan: Plan) => string }> = [
    {
      label: product === "growth" ? "Contacts" : "Clients",
      value: (plan) =>
        product === "growth"
          ? (plan.contacts ?? 0).toLocaleString("en-US")
          : String(plan.clients ?? 0),
    },
    { label: "Team seats", value: (plan) => plan.seats.toLocaleString("en-US") },
    { label: "Monthly price", value: (plan) => formatZar(plan.monthly) },
    { label: "Annual price", value: (plan) => formatZar(plan.annual) },
  ];

  return (
    <section className={styles.compareSection} aria-labelledby="compare-heading">
      <h2 id="compare-heading" className={styles.sectionTitle}>
        Compare plans
      </h2>
      <p className={styles.sectionCopy}>Limits and pricing side by side.</p>
      <div className={styles.tableWrap}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th scope="col">Plan</th>
              {plans.map((plan) => (
                <th key={plan.id} scope="col">
                  <span className={styles.planHeading}>{plan.name}</span>
                  <span className={styles.planPrice}>
                    {formatZar(planPriceMinor(plan, cadence))}
                    {hasBillingCadence(plan) ? (cadence === "annual" ? " / yr" : " / mo") : ""}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.label}>
                <th scope="row" className={styles.cellLabel}>
                  {row.label}
                </th>
                {plans.map((plan) => (
                  <td key={plan.id}>{row.value(plan)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function PublicPricingPage({ product }: { product: ProductId }) {
  const copy = COPY[product];
  const hostOptions = useDashboardHostOptions();
  const homeHref =
    product === "growth"
      ? (hostOptions.growthEntryRedirect ?? copy.home)
      : hostOptions.landingAtRoot
        ? "/"
        : copy.home;
  const plans = plansFor(product);
  const [cadence, setCadence] = React.useState<Cadence>("monthly");
  const store = useDemoStore();
  const realAuth = useRealAuth();
  const { session, enterDemo, account, sim } = store;
  const navigate = useNavigate();
  const [payerTarget, setPayerTarget] = React.useState<{
    plan: Plan;
    cadence: Cadence;
  } | null>(null);
  const realMode = realAuth.mode === "real";
  const signedIn = realMode
    ? Boolean(realAuth.user)
    : session.status === "signed-in" && Boolean(account);
  const eligibleWorkspaces =
    signedIn && account ? accessibleWorkspacesForAccount(sim, account.id, product) : [];
  const dashboardHref = realMode
    ? signedIn && account
      ? postAuthDestination(sim, account.id, product)
      : copy.dashboard
    : signedIn
      ? eligibleWorkspaces.length > 0
        ? copy.dashboard
        : `/${product}/onboarding`
      : copy.dashboard;

  usePageTitle(product === "growth" ? "Pricing | Ripple" : "Pricing | Vessel");

  return (
    <div className={`${styles.page} kt-public-theme`}>
      <header className={styles.nav}>
        <Link to={homeHref} className={styles.brand} aria-label={`${copy.homeLabel} home`}>
          <img
            src={`/${product === "growth" ? "ripple" : "vessel"}/svg/${product === "growth" ? "ripple" : "vessel"}-horizontal-on-light.svg`}
            alt={copy.homeLabel}
          />
        </Link>
        <nav aria-label="Public navigation">
          <Link to={`/${product}/pricing`} aria-current="page">
            Pricing
          </Link>
          {session.status === "signed-in" ? (
            <Link to={dashboardHref}>
              Open dashboard
              <ArrowUpRight size={14} aria-hidden="true" />
            </Link>
          ) : (
            <Link to={`/${product}/login`}>
              Sign in
              <ArrowUpRight size={14} aria-hidden="true" />
            </Link>
          )}
        </nav>
      </header>

      <main>
        <section className={styles.hero} aria-labelledby="pricing-heading">
          <h1 id="pricing-heading" className={styles.heading}>
            {copy.heading}
          </h1>
          <p className={styles.intro}>{copy.intro}</p>
          <div className={styles.actions}>
            <Link to={`/${product}/signup`} className={styles.cta}>
              Get started
              <ArrowRight size={18} aria-hidden="true" />
            </Link>
            {realMode ? (
              <a className={styles.tryDemo} href={demoAppUrl("/")}>
                Try demo
              </a>
            ) : (
              <button
                type="button"
                className={styles.tryDemo}
                onClick={() => {
                  enterDemo();
                  navigate(copy.dashboard);
                }}
              >
                Try demo
              </button>
            )}
          </div>
        </section>

        <section className={styles.plansSection} aria-label={`${copy.homeLabel} plans`}>
          <div className={styles.cadenceRow}>
            <div className={styles.cadence} role="group" aria-label="Billing cadence">
              {(["monthly", "annual"] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  className={cadence === value ? styles.cadenceActive : undefined}
                  aria-pressed={cadence === value}
                  onClick={() => setCadence(value)}
                >
                  {value === "monthly" ? "Monthly" : "Annual"}
                </button>
              ))}
            </div>
            <span className={styles.cadenceNote}>
              Annual billing includes two months free.
            </span>
          </div>
          {plans.length ? (
            <div className={styles.planGrid}>
              {plans.map((plan) => (
                <PlanCard
                  key={plan.id}
                  plan={plan}
                  cadence={cadence}
                  product={product}
                  onChoose={
                    signedIn
                      ? () => {
                          if (eligibleWorkspaces.length === 0) {
                            navigate(`/${product}/onboarding`);
                            return;
                          }
                          setPayerTarget({ plan, cadence });
                        }
                      : undefined
                  }
                />
              ))}
            </div>
          ) : (
            <p className={styles.intro}>No plans are available right now.</p>
          )}
        </section>

        {plans.length ? <ComparePlans product={product} plans={plans} cadence={cadence} /> : null}

        <p className={styles.note}>Demo prices only. No charges apply.</p>
      </main>

      <footer className={styles.footer}>
        <span>© {new Date().getFullYear()} KasiTek</span>
        <nav aria-label="Footer navigation">
          <Link to={homeHref}>{copy.homeLabel}</Link>
          <Link to={`/${product}/pricing`}>Pricing</Link>
          <a href={`${DOCS_URL}/${product === "growth" ? "ripple" : "vessel"}/`}>Docs</a>
          {session.status === "signed-in" ? (
            <Link to={dashboardHref}>Open dashboard</Link>
          ) : (
            <Link to={`/${product}/login`}>Sign in</Link>
          )}
          <a href={`${PUBLIC_SITE_URL}/privacy-policy`}>Privacy</a>
          <a href={`${PUBLIC_SITE_URL}/terms`}>Terms</a>
          <a href="mailto:contact@kasitek.co.za">Contact</a>
        </nav>
      </footer>

      <Dialog
        open={Boolean(payerTarget)}
        onOpenChange={(open) => {
          if (!open) setPayerTarget(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Choose workspace</DialogTitle>
            <DialogDescription>
              Which workspace will pay for {payerTarget?.plan.name ?? "this plan"}?
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            {eligibleWorkspaces.map((workspace) => {
              const subscription = sim.subscriptions.find(
                (item) => item.workspaceId === workspace.id,
              );
              const plan = subscription
                ? store.planFor(subscription.planId, workspace.product)
                : undefined;
              return (
                <button
                  key={workspace.id}
                  type="button"
                  className="flex w-full items-center justify-between gap-3 rounded-lg border border-border bg-card px-3 py-2.5 text-left text-sm hover:bg-secondary/40"
                  onClick={() => {
                    if (!payerTarget) return;
                    store.setActiveWorkspace(workspace.id);
                    const params = new URLSearchParams();
                    params.set("plan", payerTarget.plan.id);
                    if (hasBillingCadence(payerTarget.plan)) {
                      params.set("cadence", payerTarget.cadence);
                    }
                    setPayerTarget(null);
                    navigate(`/${product}/checkout?${params.toString()}`);
                  }}
                >
                  <span>
                    <span className="block font-medium">{workspace.name}</span>
                    <span className="block text-xs text-muted-foreground">
                      {workspace.kind === "personal" ? "Personal" : "Organization"}
                      {plan ? ` · ${plan.name}` : ""}
                    </span>
                  </span>
                  <ArrowRight className="size-4 text-muted-foreground" aria-hidden="true" />
                </button>
              );
            })}
          </div>
          <DialogFooter>
            <button
              type="button"
              className={styles.tryDemo}
              onClick={() => setPayerTarget(null)}
            >
              Cancel
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
