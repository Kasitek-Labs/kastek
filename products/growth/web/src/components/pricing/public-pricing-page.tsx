import { useState } from "react";
import { Link } from "react-router";
import { docsHelpUrl } from "@kasitek-labs/docs-help";
import { ArrowRight, ArrowUpRight, Check, Minus, Sparkles } from "lucide-react";

import landing from "../../app/landing.module.css";
import styles from "./public-pricing.module.css";
import type { AvailablePlan, PlanEntitlement } from "../../lib/billing";

const PRODUCT_LABELS: Record<string, string> = {
  platform: "Platform",
  growth: "Ripple",
  agents: "Nexus",
  agency: "Vessel",
  spectra: "Spectra",
};

const PRODUCT_ORDER = ["platform", "growth", "agents", "agency", "spectra"];

function formatPrice(amountMinor: number | null, currency: string) {
  if (amountMinor === null) return "Custom";
  if (amountMinor === 0) return "R0";
  return new Intl.NumberFormat("en-ZA", {
    style: "currency",
    currency,
    maximumFractionDigits: 0,
  }).format(amountMinor / 100);
}

function formatUsd(microUsd: number | null | undefined) {
  if (microUsd == null || microUsd <= 0) return "$0";
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(microUsd / 1_000_000);
}

function limitValue(plan: AvailablePlan, key: string): number | null {
  const entry = plan.entitlements.find((item) => item.key === key);
  if (!entry || entry.value == null) return null;
  const parsed = Number(entry.value);
  return Number.isFinite(parsed) ? parsed : null;
}

function metricValue(plan: AvailablePlan, key: string): string {
  const value = limitValue(plan, key);
  return value === null ? "—" : value.toLocaleString();
}

function isRecommended(plan: AvailablePlan): boolean {
  return plan.key === "kasitek-pro";
}

function signupHref(plan: AvailablePlan): string {
  if (Number(plan.amountMinor ?? 0) === 0) return "/signup";
  const consoleUrl = (import.meta.env.VITE_CONSOLE_URL ?? "https://console.kasitek.co.za").replace(/\/+$/, "");
  const returnUrl = typeof window !== "undefined" ? window.location.href : "";
  return returnUrl
    ? `${consoleUrl}/?return=${encodeURIComponent(returnUrl)}#subscriptions`
    : `${consoleUrl}/#subscriptions`;
}

function groupComparisonRows(plans: AvailablePlan[]) {
  const keys = new Map<string, { item: PlanEntitlement; group: string }>();
  for (const plan of plans) {
    for (const item of plan.entitlements) {
      if (!keys.has(item.key)) {
        keys.set(item.key, {
          item,
          group: item.product ?? item.displayGroup ?? "platform",
        });
      }
    }
  }
  const grouped = new Map<string, PlanEntitlement[]>();
  for (const { item, group } of keys.values()) {
    const normalized = group.toLowerCase();
    grouped.set(normalized, [...(grouped.get(normalized) ?? []), item]);
  }
  return [...grouped.entries()]
    .sort(([a], [b]) => {
      const ia = PRODUCT_ORDER.indexOf(a);
      const ib = PRODUCT_ORDER.indexOf(b);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib) || a.localeCompare(b);
    })
    .map(([group, items]) => ({
      label: PRODUCT_LABELS[group] ?? group,
      rows: items
        .sort((left, right) => left.displayOrder - right.displayOrder || left.name.localeCompare(right.name))
        .map((item) => ({
          key: item.key,
          label: item.name,
          cell(plan: AvailablePlan) {
            const match = plan.entitlements.find((entry) => entry.key === item.key);
            if (!match) return { kind: "excluded" as const };
            if (match.kind === "feature") {
              return match.value === true
                ? { kind: "included" as const }
                : { kind: "excluded" as const };
            }
            const parsed = Number(match.value);
            if (Number.isFinite(parsed) && parsed === 0) return { kind: "excluded" as const };
            return {
              kind: "value" as const,
              value: Number.isFinite(parsed)
                ? parsed.toLocaleString()
                : String(match.value ?? "—"),
            };
          },
        })),
    }));
}

function PublicPlanCard({
  plan,
  selected,
  onSelect,
}: {
  plan: AvailablePlan;
  selected: boolean;
  onSelect: () => void;
}) {
  const isFree = Number(plan.amountMinor ?? 0) === 0;
  const featured = isRecommended(plan);
  const features = plan.entitlements
    .filter((item) => item.kind === "feature" && item.value === true)
    .slice(0, 6);
  const metrics = [
    { label: "Seats", value: metricValue(plan, "platform.limit.seats") },
    { label: "Agents", value: metricValue(plan, "limit.agent_count") },
    { label: "Channels", value: metricValue(plan, "limit.connected_channels") },
    { label: "Clients", value: metricValue(plan, "limit.agency_workspaces") },
  ];
  const available = isFree || plan.checkoutReady;
  const href = signupHref(plan);
  const external = href.startsWith("http");

  return (
    <article
      className={`${styles.card} ${featured ? styles.cardFeatured : ""} ${selected ? styles.cardSelected : ""}`}
      onClick={onSelect}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onSelect();
        }
      }}
      role="button"
      tabIndex={0}
      aria-pressed={selected}
      style={{ cursor: "pointer" }}
    >
      {featured ? <span className={styles.ribbon}>Most popular</span> : null}
      <div className={styles.cardTop}>
        <h2 className={styles.cardName}>{plan.name}</h2>
      </div>
      <p className={styles.tagline}>
        {plan.description ?? "Ripple, Nexus, Vessel and Spectra in one plan."}
      </p>

      <p className={styles.price}>{formatPrice(plan.amountMinor, plan.currency)}</p>
      <p className={styles.priceNote}>per month · billed monthly · cancel anytime</p>

      <span className={styles.aiLine}>
        <Sparkles className={styles.check} size={13} />
        {isFree
          ? "$1 starter AI credit once"
          : plan.creditsPerPeriod && plan.creditsPerPeriod > 0
            ? `${formatUsd(plan.creditsPerPeriod)} / mo shared AI wallet`
            : "No included AI credits"}
      </span>

      <dl className={styles.metrics}>
        {metrics.map((metric) => (
          <div key={metric.label} className={styles.metric}>
            <dt className={styles.metricLabel}>{metric.label}</dt>
            <dd className={styles.metricValue}>{metric.value}</dd>
          </div>
        ))}
      </dl>

      <ul className={styles.features}>
        {features.map((feature) => (
          <li key={feature.key} className={styles.feature}>
            <Check className={styles.check} size={15} />
            <span>{feature.name}</span>
          </li>
        ))}
      </ul>

      <div className={styles.cardAction}>
        {available ? (
          external ? (
            <a href={href} className={styles.cta}>
              <span>{`Choose ${plan.name}`}</span>
              <ArrowRight size={16} />
            </a>
          ) : (
            <Link to={href} className={styles.cta}>
              <span>Get started</span>
              <ArrowRight size={16} />
            </Link>
          )
        ) : (
          <span className={styles.ctaDisabled}>Coming soon</span>
        )}
      </div>
    </article>
  );
}

function ComparisonRows({ plans }: { plans: AvailablePlan[] }) {
  const groups = groupComparisonRows(plans);
  return (
    <>
      {groups.map((group) => (
        <tbody key={group.label}>
          <tr className={styles.groupRow}>
            <th colSpan={plans.length + 1}>{group.label}</th>
          </tr>
          {group.rows.map((row) => (
            <tr key={row.key}>
              <td className={styles.cellLabel}>{row.label}</td>
              {plans.map((plan) => {
                const cell = row.cell(plan);
                return (
                  <td key={plan.key}>
                    {cell.kind === "included" ? (
                      <Check className={styles.check} size={16} aria-label="Included" />
                    ) : cell.kind === "excluded" ? (
                      <Minus size={16} color="#b7b3a8" aria-label="Not included" />
                    ) : (
                      cell.value
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      ))}
    </>
  );
}

export function PublicPricingPage({
  plans,
  configured,
}: {
  plans: AvailablePlan[];
  configured: boolean;
}) {
  const [selected, setSelected] = useState<string | null>(
    () =>
      plans.find((plan) => isRecommended(plan))?.key ??
      plans[0]?.key ??
      null,
  );

  return (
    <div className={landing.landing}>
      <header className={landing.nav}>
        <Link to="/" className={landing.brand} aria-label="Ripple home">
          <img src="/ripple/svg/ripple-horizontal-on-light.svg" alt="Ripple" />
        </Link>
        <nav aria-label="Public navigation">
          <Link to="/pricing">Pricing</Link>
          <Link to="/login">Sign in<ArrowUpRight size={14} aria-hidden="true" /></Link>
        </nav>
      </header>

      <main>
        <section className={styles.hero}>
          <p className={landing.kicker}>KasiTek</p>
          <h1 className={styles.heading}>One subscription for every product.</h1>
          <p className={landing.intro}>
            Ripple, Nexus, Vessel and Spectra included under one organisation plan with a shared AI wallet.
          </p>
          <div className={landing.actions}>
            <Link to="/signup" className={landing.cta}>
              Get started <ArrowRight size={18} aria-hidden="true" />
            </Link>
          </div>
        </section>

        <section className={styles.plansSection} aria-label="Plans">
          {plans.length ? (
            <div className={styles.planGrid}>
              {plans.map((plan) => (
                <PublicPlanCard
                  key={plan.key}
                  plan={plan}
                  selected={selected === plan.key}
                  onSelect={() => setSelected(plan.key)}
                />
              ))}
            </div>
          ) : (
            <p className={landing.intro}>
              {configured ? "No plans are available right now." : "Plans are being configured."}
            </p>
          )}
        </section>

        {plans.length ? (
          <section className={styles.compareSection}>
            <h2 className={styles.sectionTitle}>Compare plans</h2>
            <p className={styles.sectionCopy}>Limits and capabilities across Platform, Ripple, Nexus, Vessel, and Spectra.</p>
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>Plan</th>
                    {plans.map((plan) => (
                      <th key={plan.key}>
                        <span className={styles.planHeading}>{plan.name}</span>
                        <span className={styles.planPrice}>
                          {formatPrice(plan.amountMinor, plan.currency)} / mo
                        </span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <ComparisonRows plans={plans} />
              </table>
            </div>
          </section>
        ) : null}

        <p className={styles.note}>
          Early access pricing. Plans and limits may change before general availability.
        </p>
      </main>

      <footer className={landing.footer}>
        <span>© {new Date().getFullYear()} KasiTek</span>
        <nav aria-label="Footer navigation">
          <Link to="/">Ripple</Link>
          <Link to="/pricing">Pricing</Link>
          <a href={docsHelpUrl("ripple", "overview")}>Docs</a>
          <Link to="/login">Sign in</Link>
          <a href="https://kasitek.co.za/privacy-policy">Privacy</a>
          <a href="https://kasitek.co.za/terms">Terms</a>
        </nav>
      </footer>
    </div>
  );
}
