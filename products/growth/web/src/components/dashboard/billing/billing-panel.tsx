import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { BillingCredits, BillingSummary, ProductAccess } from "@/lib/billing";
import { PageHeader, PageHeaderContent, PageHeaderDescription, PageHeaderTitle } from "@/components/ui/page-header";
import { MotionReveal } from "@/components/ui/motion-reveal";

const CONSOLE_BILLING_URL = `${import.meta.env.VITE_CONSOLE_URL ?? "https://console.kasitek.co.za"}/#subscriptions`;

function productStateLabel(product: ProductAccess) {
  if (product.subscriptionStatus === "trialing") return "Trial";
  if (product.subscriptionStatus === "grace") return "Grace period";
  if (product.subscriptionStatus === "past_due") return "Payment required";
  if (product.subscriptionStatus === "incomplete") return "Payment required";
  if (product.subscriptionStatus === "canceled") return "Cancelled";
  if (!product.hasAccess) return "Upgrade required";
  if (product.cancelAtPeriodEnd) return "Cancels at period end";
  return "Active";
}

function formatPrice(amountMinor: number | null, currency: string) {
  if (amountMinor === null) return "Contact sales";
  return new Intl.NumberFormat("en-ZA", { style: "currency", currency, maximumFractionDigits: 0 }).format(amountMinor / 100);
}

function formatUsd(microUsd: number | null | undefined) {
  if (microUsd == null) return "—";
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(microUsd / 1_000_000);
}

function formatDate(value: string | null) {
  return value ? new Date(value).toLocaleDateString("en-ZA", { dateStyle: "medium" }) : null;
}

function formatStatus(value: string) {
  return value.replaceAll("_", " ").toLowerCase().replace(/^\w/, (letter) => letter.toUpperCase());
}

export function BillingPanel({
  summary,
  billingCredits,
  embedded = false,
}: {
  summary: BillingSummary | null;
  billingCredits: BillingCredits | null;
  embedded?: boolean;
}) {
  const current =
    summary?.products.find((product) => product.key === "kasitek") ??
    summary?.products.find((product) => product.subscriptionId) ??
    summary?.products[0] ??
    null;

  return (
    <div className={embedded ? "space-y-5" : "min-h-[100dvh] p-4 sm:p-6"}>
      <div className={embedded ? "space-y-5" : "mx-auto max-w-[1080px] space-y-6"}>
        {!embedded ? (
          <PageHeader>
            <PageHeaderContent>
              <PageHeaderTitle>Billing</PageHeaderTitle>
              <PageHeaderDescription>Your unified KasiTek plan, wallet, and invoices.</PageHeaderDescription>
            </PageHeaderContent>
          </PageHeader>
        ) : null}

        {!summary ? (
          <div className="rounded-xl border border-destructive/30 bg-destructive/10 p-5 text-sm text-destructive">
            Billing information is unavailable right now. No workspace access has been changed.
          </div>
        ) : (
          <>
            <MotionReveal>
              <section className="overflow-hidden rounded-2xl border border-border bg-card shadow-[var(--shadow-panel)]">
                <div className="border-b border-border bg-gradient-to-br from-primary/[0.13] via-card to-card p-5 sm:p-7">
                  <div className="flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
                    <div>
                      <p className="text-xs font-medium uppercase tracking-[0.16em] text-primary">KasiTek plan</p>
                      {current ? (
                        <div className="mt-2 flex flex-wrap items-center gap-3">
                          <h2 className="text-2xl font-semibold tracking-[-0.03em] text-foreground">
                            {current.planName ?? "Free"}
                          </h2>
                          <Badge>{productStateLabel(current)}</Badge>
                        </div>
                      ) : (
                        <h2 className="mt-2 text-2xl font-semibold tracking-[-0.03em] text-foreground">Free</h2>
                      )}
                      <p className="mt-2 max-w-xl text-sm text-muted-foreground">
                        {current?.scheduledPlanName
                          ? `Moves to ${current.scheduledPlanName} on ${formatDate(current.currentPeriodEnd) ?? "period end"}.`
                          : current?.cancelAtPeriodEnd
                            ? `Access ends ${formatDate(current.currentPeriodEnd) ?? "at the end of the billing period"}.`
                            : current?.currentPeriodEnd
                              ? `Renews ${formatDate(current.currentPeriodEnd)}.`
                              : "One subscription covers Ripple, Nexus, Vessel, and Spectra. Manage plans and top-ups in KasiTek Console."}
                      </p>
                    </div>
                    <Button asChild>
                      <a href={CONSOLE_BILLING_URL} target="_blank" rel="noreferrer">Manage plan →</a>
                    </Button>
                  </div>
                </div>

                <div className="grid gap-3 p-5 sm:grid-cols-3 sm:p-7">
                  <div className="rounded-xl border border-border bg-secondary/20 p-4">
                    <p className="text-xs text-muted-foreground">Billing status</p>
                    <p className="mt-1 text-lg font-semibold text-foreground">{formatStatus(current?.subscriptionStatus ?? "ACTIVE")}</p>
                  </div>
                  <div className="rounded-xl border border-border bg-secondary/20 p-4">
                    <p className="text-xs text-muted-foreground">Shared AI wallet</p>
                    <p className="mt-1 text-lg font-semibold text-foreground">{formatUsd(billingCredits?.account.availableBalance)}</p>
                  </div>
                  <div className="rounded-xl border border-border bg-secondary/20 p-4">
                    <p className="text-xs text-muted-foreground">Next date</p>
                    <p className="mt-1 text-lg font-semibold text-foreground">{formatDate(current?.currentPeriodEnd ?? null) ?? "—"}</p>
                  </div>
                </div>
              </section>
            </MotionReveal>

            {summary.meters.length ? (
              <MotionReveal delay={0.06}>
                <section className="rounded-2xl border border-border bg-card p-5 shadow-[var(--shadow-panel)] sm:p-7">
                  <h2 className="text-base font-semibold text-foreground">Usage meters</h2>
                  <p className="mt-1 text-sm text-muted-foreground">Current billing period limits across your organisation.</p>
                  <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {summary.meters.map((meter) => (
                      <div key={meter.key} className="rounded-xl border border-border bg-secondary/20 p-4">
                        <p className="text-xs text-muted-foreground">{meter.name}</p>
                        <p className="mt-1 text-lg font-semibold text-foreground">
                          {meter.used.toLocaleString()}
                          {meter.limit !== null ? (
                            <span className="ml-1 text-xs font-normal text-muted-foreground">/ {meter.limit.toLocaleString()}</span>
                          ) : null}
                        </p>
                      </div>
                    ))}
                  </div>
                </section>
              </MotionReveal>
            ) : null}

            <MotionReveal delay={0.12}>
              <section className="rounded-2xl border border-border bg-card p-5 shadow-[var(--shadow-panel)] sm:p-7">
                <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
                  <div>
                    <h2 className="text-base font-semibold text-foreground">Invoices</h2>
                    <p className="mt-1 text-sm text-muted-foreground">Your billing documents.</p>
                  </div>
                  <span className="text-xs text-muted-foreground">{summary.invoices.length} total</span>
                </div>
                {summary.invoices.length ? (
                  <div className="mt-5 overflow-x-auto">
                    <table className="w-full min-w-[620px] text-left text-sm">
                      <thead className="border-b border-border text-xs text-muted-foreground">
                        <tr>
                          <th className="pb-3 font-medium">Invoice</th>
                          <th className="pb-3 font-medium">Plan</th>
                          <th className="pb-3 font-medium">Date</th>
                          <th className="pb-3 text-right font-medium">Amount</th>
                          <th className="pb-3 text-right font-medium">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {summary.invoices.map((invoice) => (
                          <tr key={invoice.invoiceNumber}>
                            <td className="py-4 font-mono text-xs text-foreground">{invoice.invoiceNumber}</td>
                            <td className="py-4 text-muted-foreground">{invoice.productName} · {invoice.planName}</td>
                            <td className="py-4 text-muted-foreground">{formatDate(invoice.issuedAt) ?? "—"}</td>
                            <td className="py-4 text-right font-medium text-foreground">
                              {formatPrice(invoice.amountMinor, invoice.currency)}
                              {(invoice.taxRateBps ?? 0) > 0 && invoice.taxMinor != null ? (
                                <span className="block text-[11px] font-normal text-muted-foreground">
                                  incl. {formatPrice(invoice.taxMinor, invoice.currency)} VAT
                                </span>
                              ) : null}
                            </td>
                            <td className="py-4 text-right"><Badge variant="outline">{formatStatus(invoice.status)}</Badge></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="mt-5 rounded-xl border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">No invoices yet</p>
                )}
              </section>
            </MotionReveal>

            {summary.payments.length ? (
              <MotionReveal delay={0.18}>
                <section className="rounded-2xl border border-border bg-card p-5 shadow-[var(--shadow-panel)] sm:p-7">
                  <h2 className="text-base font-semibold text-foreground">Payment activity</h2>
                  <div className="mt-4 divide-y divide-border">
                    {summary.payments.map((payment) => (
                      <div key={payment.reference} className="flex flex-col gap-2 py-4 sm:flex-row sm:items-center sm:justify-between">
                        <div>
                          <p className="text-sm font-medium text-foreground">{payment.planName}</p>
                          <p className="mt-1 font-mono text-xs text-muted-foreground">{payment.reference}</p>
                        </div>
                        <div className="text-left sm:text-right">
                          <p className="text-sm font-medium text-foreground">{formatPrice(payment.amountMinor, payment.currency)}</p>
                          <p className="mt-1 text-xs text-muted-foreground">{formatStatus(payment.status)} · {formatDate(payment.completedAt ?? payment.createdAt) ?? "—"}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              </MotionReveal>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}
