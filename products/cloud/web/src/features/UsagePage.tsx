import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  CreditCard,
  RefreshCw,
} from "lucide-react";
import type {
  BillingCreditPackSummary,
  BillingInvoiceSummary,
  BillingPlanSummary,
  CloudBillingOverview,
  CloudEntitlementSummary,
  CloudUsageSummary,
} from "@kasitek-labs/contracts";
import { Badge, Button, EmptyState, Modal } from "@/nexus-ui";
import { cloudApi, errorMessage } from "@/app/api";
import { useCloud } from "@/app/session";
import { formatDate, formatShortDate } from "./common";
import { SettingsTabs } from "./SettingsTabs";
import {
  accessLabel,
  accessTone,
  formatCredits,
  formatPercent,
  formatSignedCredits,
  formatZarMinor,
  invoiceStatusTone,
  ledgerTypeLabel,
  readBreakdown,
  readLedger,
  usageMetricLabel,
} from "./billingFormat";

type Notice = { tone: "success" | "warning" | "danger" | "info"; message: string };

function createIdempotencyKey(prefix: string): string {
  const random =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}-${random}`.slice(0, 128);
}

export function UsagePage({ serverId }: { serverId?: string }) {
  const { activeWorkspace, refresh, refreshVersion } = useCloud();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const returnReference =
    searchParams.get("reference") ?? searchParams.get("trxref") ?? null;
  const [overview, setOverview] = useState<CloudBillingOverview | null>(null);
  const [legacyUsage, setLegacyUsage] = useState<CloudUsageSummary | null>(null);
  const [legacyEntitlements, setLegacyEntitlements] =
    useState<CloudEntitlementSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [checkoutBusy, setCheckoutBusy] = useState<string | null>(null);
  const [buyOpen, setBuyOpen] = useState(false);
  const [packBusy, setPackBusy] = useState<string | null>(null);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [subscriptionBusy, setSubscriptionBusy] = useState(false);
  const [selectedInvoice, setSelectedInvoice] =
    useState<BillingInvoiceSummary | null>(null);
  const verifiedReference = useRef<string | null>(null);

  const load = useCallback(async () => {
    if (!activeWorkspace) return;
    setError(null);
    try {
      const [billing, usage, entitlements] = await Promise.all([
        cloudApi.billingOverview(activeWorkspace.id),
        cloudApi.usage(activeWorkspace.id).catch(() => null),
        cloudApi.entitlements(activeWorkspace.id).catch(() => null),
      ]);
      setOverview(billing.billing);
      setLegacyUsage(usage?.usage ?? null);
      setLegacyEntitlements(entitlements?.entitlements ?? null);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setLoading(false);
    }
  }, [activeWorkspace]);

  useEffect(() => {
    setLoading(true);
    void load();
  }, [load, refreshVersion]);

  const canManage =
    activeWorkspace?.role === "owner" || activeWorkspace?.role === "admin";

  useEffect(() => {
    if (!activeWorkspace || !returnReference) return;
    if (verifiedReference.current === returnReference) return;
    verifiedReference.current = returnReference;
    if (!canManage) {
      navigate("/usage", { replace: true });
      setNotice({ tone: "warning", message: "Ask a workspace admin to confirm this payment." });
      return;
    }
    let cancelled = false;
    setNotice({ tone: "info", message: "Confirming payment…" });
    void cloudApi
      .verifyBillingCheckout(activeWorkspace.id, returnReference)
      .then(({ verification }) => {
        if (cancelled) return;
        if (verification.status === "completed") {
          setNotice({
            tone: "success",
            message:
              verification.kind === "credit_pack"
                ? "Payment confirmed. Credits added."
                : "Payment confirmed. Subscription active.",
          });
        } else if (verification.status === "pending") {
          setNotice({ tone: "warning", message: "Payment pending." });
        } else {
          setNotice({ tone: "danger", message: "Payment not completed." });
        }
        void load();
        void refresh();
      })
      .catch((cause) => {
        if (!cancelled) setNotice({ tone: "danger", message: errorMessage(cause) });
      })
      .finally(() => {
        if (!cancelled) navigate("/usage", { replace: true });
      });
    return () => {
      cancelled = true;
    };
  }, [activeWorkspace, canManage, load, navigate, refresh, returnReference]);

  if (error && !overview) {
    return (
      <div className="cloud-stack">
        <div className="page-head">
          <div className="page-title-block">
            <h1 className="page-title">Billing &amp; usage</h1>
          </div>
        </div>
        <SettingsTabs serverId={serverId} />
        <div className="callout callout-danger" role="alert">
          <AlertTriangle size={16} />
          <div className="cloud-inline-actions">
            <span>{error}</span>
            <Button size="sm" variant="secondary" onClick={() => void load()}>
              <RefreshCw size={13} /> Retry
            </Button>
          </div>
        </div>
      </div>
    );
  }

  const upgradePlan = async (plan: BillingPlanSummary) => {
    if (!activeWorkspace) return;
    setCheckoutBusy(plan.key);
    setNotice(null);
    try {
      const { checkout } = await cloudApi.checkoutSubscription(activeWorkspace.id, {
        planKey: plan.key,
        idempotencyKey: createIdempotencyKey(`plan-${plan.key}`),
      });
      window.location.assign(checkout.authorizationUrl);
    } catch (cause) {
      setNotice({ tone: "danger", message: errorMessage(cause) });
      setCheckoutBusy(null);
    }
  };

  const buyCredits = async (pack: BillingCreditPackSummary) => {
    if (!activeWorkspace) return;
    setPackBusy(pack.key);
    setNotice(null);
    try {
      const { checkout } = await cloudApi.checkoutCreditPack(activeWorkspace.id, {
        packKey: pack.key,
        idempotencyKey: createIdempotencyKey(`pack-${pack.key}`),
      });
      window.location.assign(checkout.authorizationUrl);
    } catch (cause) {
      setNotice({ tone: "danger", message: errorMessage(cause) });
      setPackBusy(null);
    }
  };

  const cancelSubscription = async () => {
    if (!activeWorkspace || !overview?.subscription) return;
    setSubscriptionBusy(true);
    setNotice(null);
    try {
      const result = await cloudApi.cancelBillingSubscription(
        activeWorkspace.id,
        overview.subscription.id,
      );
      setCancelOpen(false);
      setNotice({
        tone: "success",
        message: result.cancelAtPeriodEnd
          ? "Subscription cancels at period end."
          : "Subscription canceled.",
      });
      await load();
      void refresh();
    } catch (cause) {
      setCancelOpen(false);
      setNotice({ tone: "danger", message: errorMessage(cause) });
    } finally {
      setSubscriptionBusy(false);
    }
  };

  const reactivateSubscription = async () => {
    if (!activeWorkspace || !overview?.subscription) return;
    setSubscriptionBusy(true);
    setNotice(null);
    try {
      await cloudApi.reactivateBillingSubscription(
        activeWorkspace.id,
        overview.subscription.id,
      );
      setNotice({ tone: "success", message: "Subscription reactivated." });
      await load();
      void refresh();
    } catch (cause) {
      setNotice({ tone: "danger", message: errorMessage(cause) });
    } finally {
      setSubscriptionBusy(false);
    }
  };

  const billing = overview;
  const configured = billing?.configured === true;
  const credits = billing?.credits ?? null;
  const isFreePlan =
    !billing?.plan ||
    billing.plan.key === "agents-free" ||
    billing.plan.key.endsWith("-free");
  const paidPlans = (billing?.plans ?? [])
    .filter((plan) => {
      try {
        return BigInt(plan.amountMinor) > 0n && plan.status === "active";
      } catch {
        return false;
      }
    })
    .sort((left, right) => {
      try {
        const leftAmount = BigInt(left.amountMinor);
        const rightAmount = BigInt(right.amountMinor);
        return leftAmount < rightAmount ? -1 : leftAmount > rightAmount ? 1 : 0;
      } catch {
        return 0;
      }
    });
  const activePurchasePacks = (billing?.creditPacks ?? []).filter(
    (pack) => pack.active !== false,
  );
  const webSearchMeter = billing?.meters.web_search ?? null;
  const webSearchIncluded = billing?.features["agents.feature.web_search"] === true;
  const breakdown = billing ? readBreakdown(billing) : null;
  const ledger = billing ? readLedger(billing) : [];
  const legacyMetrics = legacyUsage?.metrics ?? [];

  return (
    <div className="cloud-stack">
      <div className="page-head">
        <div className="page-title-block">
          <h1 className="page-title">Billing &amp; usage</h1>
        </div>
      </div>
      <SettingsTabs serverId={serverId} />

      {notice ? (
        <div
          className={
            notice.tone === "danger"
              ? "callout callout-danger"
              : notice.tone === "warning"
                ? "callout callout-warning"
                : notice.tone === "success"
                  ? "callout callout-success"
                  : "callout callout-info"
          }
          role="status"
        >
          {notice.tone === "success" ? (
            <CheckCircle2 size={16} />
          ) : notice.tone === "info" ? (
            <CreditCard size={16} />
          ) : (
            <AlertTriangle size={16} />
          )}
          <div>{notice.message}</div>
        </div>
      ) : null}

      {loading && !billing ? (
        <div className="cloud-empty-loading">Loading billing…</div>
      ) : null}

      {billing && !configured ? (
        <div className="cloud-detail-grid">
          <div className="list-panel">
            <div className="list-panel-head">This period</div>
            {legacyMetrics.length === 0 ? (
              <EmptyState
                icon={<BarChart3 size={20} />}
                title="No usage recorded yet"
                description={
                  legacyUsage
                    ? `Period starting ${formatDate(legacyUsage.periodStart)}.`
                    : "Usage appears here once recorded."
                }
              />
            ) : (
              legacyMetrics.map((metric) => (
                <div key={`${metric.metric}:${metric.unit}`} className="list-row">
                  <div className="list-row-title">
                    <span>{usageMetricLabel(metric.metric)}</span>
                    <Badge tone="neutral">
                      {metric.total.toLocaleString()} {metric.unit}
                    </Badge>
                  </div>
                </div>
              ))
            )}
          </div>
          <div className="card card-pad">
            <h2 className="card-title" style={{ marginBottom: 12 }}>
              Plan
            </h2>
            <div className="callout callout-info">
              <AlertTriangle size={16} />
              <div>Billing not configured</div>
            </div>
            <div className="kv-list" style={{ marginTop: 12 }}>
              <div className="kv-row">
                <span className="kv-key">Plan</span>
                <span className="kv-val">
                  {legacyEntitlements?.planName ?? "None"}
                </span>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {billing && configured ? (
        <>
          <div className="cloud-detail-grid">
            <div className="cloud-stack">
              <section className="card card-pad" aria-label="Plan">
                <div className="card-head">
                  <div>
                    <h2 className="card-title">{billing.plan?.name ?? "No plan"}</h2>
                    <p className="card-subtitle">
                      {billing.subscription?.currentPeriodEnd
                        ? billing.subscription.cancelAtPeriodEnd
                          ? `Cancels ${formatShortDate(billing.subscription.currentPeriodEnd)}`
                          : `Renews ${formatShortDate(billing.subscription.currentPeriodEnd)}`
                        : accessLabel(billing.access)}
                    </p>
                  </div>
                  <div className="provider-badge-row">
                    <Badge tone={accessTone(billing.access)}>
                      {accessLabel(billing.access)}
                    </Badge>
                    {billing.subscription?.cancelAtPeriodEnd ? (
                      <Badge tone="warning">Cancels at period end</Badge>
                    ) : null}
                  </div>
                </div>
                <div className="kv-list">
                  <div className="kv-row">
                    <span className="kv-key">AI models</span>
                    <span className="kv-val">
                      {isFreePlan ? "Free + starter credits" : "Paid catalog"}
                    </span>
                  </div>
                  <div className="kv-row">
                    <span className="kv-key">Web search</span>
                    <span className="kv-val">
                      {webSearchIncluded
                        ? webSearchMeter?.limit && Number(webSearchMeter.limit) > 0
                          ? `${webSearchMeter.used} / ${webSearchMeter.limit} this month`
                          : "Included"
                        : "Not included"}
                    </span>
                  </div>
                </div>

                {paidPlans.length > 0 ? (
                  <div className="billing-plan-list" style={{ marginTop: 14 }}>
                    {paidPlans.map((plan) => {
                      const current = billing.plan?.key === plan.key;
                      return (
                        <div className="billing-plan-row" key={plan.key}>
                          <div className="billing-plan-copy">
                            <span className="billing-plan-name">{plan.name}</span>
                            <span className="billing-plan-meta">
                              {formatZarMinor(plan.grossAmountMinor)}/mo
                              {plan.creditsPerPeriod
                                ? ` · ${formatCredits(plan.creditsPerPeriod)} credits`
                                : ""}
                            </span>
                          </div>
                          {current ? (
                            <Badge tone="success">Current</Badge>
                          ) : canManage ? (
                            <Button
                              size="sm"
                              variant={isFreePlan ? "primary" : "secondary"}
                              disabled={!plan.checkoutReady || checkoutBusy !== null}
                              onClick={() => void upgradePlan(plan)}
                            >
                              {checkoutBusy === plan.key
                                ? "Opening…"
                                : isFreePlan
                                  ? "Upgrade"
                                  : "Switch"}
                            </Button>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                ) : null}

                {canManage && !isFreePlan && billing.subscription ? (
                  <div className="billing-plan-actions">
                    {billing.subscription.cancelAtPeriodEnd ? (
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={subscriptionBusy}
                        onClick={() => void reactivateSubscription()}
                      >
                        {subscriptionBusy ? "Working…" : "Reactivate"}
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={subscriptionBusy}
                        onClick={() => setCancelOpen(true)}
                      >
                        Cancel plan
                      </Button>
                    )}
                  </div>
                ) : null}
              </section>

              <section className="card card-pad" aria-label="Usage this month">
                <div className="card-head">
                  <div>
                    <h2 className="card-title">Usage this month</h2>
                  </div>
                </div>
                {breakdown ? (
                  <div className="kv-list">
                    <div className="kv-row">
                      <span className="kv-key">AI models</span>
                      <span className="kv-val">{formatCredits(breakdown.models)}</span>
                    </div>
                    <div className="kv-row">
                      <span className="kv-key">Web search</span>
                      <span className="kv-val">{formatCredits(breakdown.search)}</span>
                    </div>
                    {BigInt(breakdown.other || "0") !== 0n ? (
                      <div className="kv-row">
                        <span className="kv-key">Other</span>
                        <span className="kv-val">{formatCredits(breakdown.other)}</span>
                      </div>
                    ) : null}
                    <div className="kv-row">
                      <span className="kv-key">Total</span>
                      <span className="kv-val">{formatCredits(breakdown.total)}</span>
                    </div>
                  </div>
                ) : legacyMetrics.length > 0 ? (
                  <div className="kv-list">
                    {legacyMetrics.map((metric) => (
                      <div key={`${metric.metric}:${metric.unit}`} className="kv-row">
                        <span className="kv-key">{usageMetricLabel(metric.metric)}</span>
                        <span className="kv-val">
                          {metric.total.toLocaleString()} {metric.unit}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="muted">No usage recorded yet</div>
                )}
              </section>
            </div>

            <div className="cloud-stack">
              <section className="card card-pad" aria-label="AI wallet">
                <div className="card-head">
                  <div>
                    <h2 className="card-title">AI wallet</h2>
                    <p className="card-subtitle">
                      {credits ? `${formatCredits(credits.totalAvailable)} available` : "Unavailable"}
                    </p>
                  </div>
                  {canManage && activePurchasePacks.length > 0 ? (
                    <Button size="sm" variant="primary" onClick={() => setBuyOpen(true)}>
                      Buy credits
                    </Button>
                  ) : null}
                </div>
                {credits ? (
                  <div className="provider-allowance-grid">
                    <div className="provider-allowance-item">
                      <span className="kv-key">Included</span>
                      <span className="kv-val">
                        {formatCredits(credits.expiringAvailable)}
                      </span>
                    </div>
                    <div className="provider-allowance-item">
                      <span className="kv-key">Top-up</span>
                      <span className="kv-val">
                        {formatCredits(credits.purchasedAvailable)}
                      </span>
                    </div>
                    {BigInt(credits.reserved || "0") > 0n ? (
                      <div className="provider-allowance-item">
                        <span className="kv-key">Reserved</span>
                        <span className="kv-val">{formatCredits(credits.reserved)}</span>
                      </div>
                    ) : null}
                  </div>
                ) : (
                  <div className="muted">Wallet unavailable</div>
                )}
              </section>

              <section className="card card-pad" aria-label="Invoices">
                <div className="card-head">
                  <div>
                    <h2 className="card-title">Invoices</h2>
                  </div>
                </div>
                {billing.invoices.length === 0 ? (
                  <div className="muted">No invoices yet</div>
                ) : (
                  <div className="billing-invoice-list">
                    {billing.invoices.map((invoice) => (
                      <button
                        key={invoice.id}
                        type="button"
                        className="billing-invoice-row"
                        onClick={() => setSelectedInvoice(invoice)}
                      >
                        <span className="billing-invoice-main">
                          <span className="billing-invoice-number">
                            {invoice.invoiceNumber}
                          </span>
                          <span className="billing-invoice-date">
                            {formatShortDate(invoice.issuedAt)}
                          </span>
                        </span>
                        <span className="billing-invoice-side">
                          <span>{formatZarMinor(invoice.totalMinor)}</span>
                          <Badge tone={invoiceStatusTone(invoice.status)}>
                            {invoice.status.replaceAll("_", " ")}
                          </Badge>
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </section>
            </div>
          </div>

          <section className="list-panel" aria-label="Credit ledger">
            <div className="list-panel-head">Credit ledger</div>
            {ledger.length === 0 ? (
              <div className="cloud-empty-loading">No credit activity yet</div>
            ) : (
              ledger.slice(0, 20).map((entry) => (
                <div className="list-row" key={entry.id}>
                  <div className="list-row-title">
                    <span>{ledgerTypeLabel(entry.type)}</span>
                    <Badge tone={entry.amount.startsWith("-") ? "neutral" : "success"}>
                      {formatSignedCredits(entry.amount)}
                    </Badge>
                  </div>
                  <div className="billing-ledger-meta">
                    <span>Balance {formatCredits(entry.balanceAfter)}</span>
                    {entry.createdAt ? (
                      <span>{formatShortDate(entry.createdAt)}</span>
                    ) : null}
                  </div>
                </div>
              ))
            )}
          </section>
        </>
      ) : null}

      <Modal
        open={buyOpen}
        title="Buy credits"
        onClose={() => {
          if (packBusy) return;
          setBuyOpen(false);
        }}
      >
        {activePurchasePacks.length === 0 ? (
          <div className="muted">No credit packs available</div>
        ) : (
          <div className="billing-plan-list">
            {activePurchasePacks.map((pack) => (
              <div className="billing-plan-row" key={pack.key}>
                <div className="billing-plan-copy">
                  <span className="billing-plan-name">{pack.name}</span>
                  <span className="billing-plan-meta">
                    {formatZarMinor(pack.grossAmountMinor)}
                    {pack.taxInclusive ? " incl. VAT" : " + VAT"}
                  </span>
                </div>
                <Button
                  size="sm"
                  variant="primary"
                  disabled={packBusy !== null}
                  onClick={() => void buyCredits(pack)}
                >
                  {packBusy === pack.key ? "Opening…" : "Buy"}
                </Button>
              </div>
            ))}
          </div>
        )}
      </Modal>

      <Modal
        open={cancelOpen}
        title="Cancel plan?"
        onClose={() => {
          if (!subscriptionBusy) setCancelOpen(false);
        }}
        footer={
          <>
            <Button
              variant="secondary"
              disabled={subscriptionBusy}
              onClick={() => setCancelOpen(false)}
            >
              Keep plan
            </Button>
            <Button
              variant="danger"
              disabled={subscriptionBusy}
              onClick={() => void cancelSubscription()}
            >
              {subscriptionBusy ? "Canceling…" : "Cancel plan"}
            </Button>
          </>
        }
      >
        <p className="muted">
          Paid features stay active until the current period ends.
        </p>
      </Modal>

      <Modal
        open={selectedInvoice !== null}
        title={selectedInvoice?.invoiceNumber ?? "Invoice"}
        onClose={() => setSelectedInvoice(null)}
        footer={
          <Button variant="secondary" onClick={() => setSelectedInvoice(null)}>
            Close
          </Button>
        }
      >
        {selectedInvoice ? (
          <div className="billing-invoice-detail">
            <div className="kv-list">
              <div className="kv-row">
                <span className="kv-key">Status</span>
                <span className="kv-val">
                  <Badge tone={invoiceStatusTone(selectedInvoice.status)}>
                    {selectedInvoice.status.replaceAll("_", " ")}
                  </Badge>
                </span>
              </div>
              <div className="kv-row">
                <span className="kv-key">Issued</span>
                <span className="kv-val">{formatDate(selectedInvoice.issuedAt)}</span>
              </div>
              <div className="kv-row">
                <span className="kv-key">Total</span>
                <span className="kv-val">
                  {formatZarMinor(selectedInvoice.totalMinor)}
                </span>
              </div>
              <div className="kv-row">
                <span className="kv-key">VAT ({formatPercent(selectedInvoice.taxRateBps)})</span>
                <span className="kv-val">
                  {formatZarMinor(selectedInvoice.taxMinor)}
                </span>
              </div>
            </div>
            {selectedInvoice.lines.length > 0 ? (
              <div className="billing-invoice-lines">
                {selectedInvoice.lines.map((line) => (
                  <div className="billing-invoice-line" key={line.id}>
                    <span>{line.description}</span>
                    <span>{formatZarMinor(line.amountMinor)}</span>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
