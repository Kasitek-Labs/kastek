import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import type {
  BillingCreditPackSummary,
  BillingInvoiceSummary,
  CloudBillingOverview,
  CloudEntitlementSummary,
  CloudUsageSummary,
  CloudWorkspaceOrganizationResponse,
} from "@kasitek-labs/contracts";
import { Badge } from "@kasitek-labs/ui/badge";
import { Button } from "@kasitek-labs/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@kasitek-labs/ui/card";
import {
  DescriptionList,
  DescriptionListItem,
} from "@kasitek-labs/ui/description-list";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@kasitek-labs/ui/dialog";
import {
  EmptyState,
  Loading,
  Notice,
  StatusPill,
} from "@kasitek-labs/ui/feedback";
import { Field } from "@kasitek-labs/ui/fields";
import { Icon } from "@kasitek-labs/ui/icons";
import {
  PageHeader,
  PageHeaderContent,
  PageHeaderTitle,
} from "@kasitek-labs/ui/page-header";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@kasitek-labs/ui/select";
import { cloudApi, errorMessage } from "@/app/api";
import { useCloud } from "@/app/session";
import { formatDate, formatShortDate } from "./common";
import { SettingsTabs } from "./SettingsTabs";
import {
  accessLabel,
  accessTone,
  canBuyCreditTopups,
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

function consoleBillingUrl(
  organizationId: string | null | undefined,
  returnUrl: string,
): string {
  const base = (import.meta.env.VITE_CONSOLE_URL ?? "https://console.kasitek.co.za").replace(/\/+$/, "");
  const params = new URLSearchParams();
  if (organizationId) params.set("org", organizationId);
  if (returnUrl) params.set("return", returnUrl);
  const query = params.toString();
  return `${base}/${query ? `?${query}` : ""}#subscriptions`;
}

type PageNotice = { tone: "success" | "warning" | "danger" | "info"; message: string };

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
  const [organization, setOrganization] =
    useState<CloudWorkspaceOrganizationResponse | null>(null);
  const [organizationError, setOrganizationError] = useState<string | null>(null);
  const [selectedOrganizationId, setSelectedOrganizationId] = useState("");
  const [linkBusy, setLinkBusy] = useState(false);
  const [legacyUsage, setLegacyUsage] = useState<CloudUsageSummary | null>(null);
  const [legacyEntitlements, setLegacyEntitlements] =
    useState<CloudEntitlementSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<PageNotice | null>(null);
  const [buyOpen, setBuyOpen] = useState(false);
  const [packBusy, setPackBusy] = useState<string | null>(null);
  const [selectedInvoice, setSelectedInvoice] =
    useState<BillingInvoiceSummary | null>(null);
  const verifiedReference = useRef<string | null>(null);

  const load = useCallback(async () => {
    if (!activeWorkspace) return;
    setError(null);
    try {
      let organizationFailure: string | null = null;
      const [billing, usage, entitlements, org] = await Promise.all([
        cloudApi.billingOverview(activeWorkspace.id),
        cloudApi.usage(activeWorkspace.id).catch(() => null),
        cloudApi.entitlements(activeWorkspace.id).catch(() => null),
        cloudApi.workspaceOrganization(activeWorkspace.id).catch((cause) => {
          organizationFailure = errorMessage(cause);
          return null;
        }),
      ]);
      setOverview(billing.billing);
      setOrganization(org);
      setOrganizationError(org ? null : organizationFailure);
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

  const creditTopupsIncluded = canBuyCreditTopups(overview);

  useEffect(() => {
    if (!creditTopupsIncluded) setBuyOpen(false);
  }, [creditTopupsIncluded]);

  if (error && !overview) {
    return (
      <div className="cloud-stack">
        <PageHeader>
          <PageHeaderContent>
            <PageHeaderTitle>Billing &amp; usage</PageHeaderTitle>
          </PageHeaderContent>
        </PageHeader>
        <SettingsTabs serverId={serverId} />
        <Notice tone="error" role="alert">
          <div className="cloud-inline-actions">
            <span>{error}</span>
            <Button type="button" size="sm" variant="outline" onClick={() => void load()}>
              <Icon name="RefreshCw" size={13} /> Retry
            </Button>
          </div>
        </Notice>
      </div>
    );
  }

  const buyCredits = async (pack: BillingCreditPackSummary) => {
    if (!activeWorkspace || !canBuyCreditTopups(overview)) return;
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

  const linkOrganization = async () => {
    if (!activeWorkspace || !selectedOrganizationId) return;
    setLinkBusy(true);
    setNotice(null);
    try {
      await cloudApi.linkWorkspaceOrganization(
        activeWorkspace.id,
        selectedOrganizationId,
      );
      setSelectedOrganizationId("");
      setNotice({ tone: "success", message: "Organization linked." });
      await load();
      await refresh();
    } catch (cause) {
      setNotice({ tone: "danger", message: errorMessage(cause) });
    } finally {
      setLinkBusy(false);
    }
  };

  const billing = overview;
  const configured = billing?.configured === true;
  const linkRequired =
    billing?.organizationLinkRequired === true ||
    (organization?.mode === "core" && organization.link === null);
  const selectableOrganizations =
    organization?.organizations.filter((entry) => entry.billingOwner) ?? [];
  const credits = billing?.credits ?? null;
  const isFreePlan =
    !billing?.plan ||
    billing.plan.key === "kasitek-free" ||
    billing.plan.key.endsWith("-free");
  const activePurchasePacks = (billing?.creditPacks ?? []).filter(
    (pack) => pack.active !== false,
  );
  const webSearchMeter = billing?.meters.web_search ?? null;
  const webSearchIncluded = billing?.features?.["agents.feature.web_search"] === true;
  const webSearchMonthlyLimitRaw = billing?.limits["limit.web_search_monthly"];
  const webSearchMonthlyLimit =
    webSearchMonthlyLimitRaw === null || webSearchMonthlyLimitRaw === undefined
      ? null
      : Number(webSearchMonthlyLimitRaw);
  const webSearchLimitLabel =
    webSearchMonthlyLimit !== null &&
    Number.isFinite(webSearchMonthlyLimit) &&
    webSearchMonthlyLimit >= 0
      ? `${webSearchMeter?.used ?? "0"} / ${webSearchMonthlyLimit} this month`
      : "Included";
  const breakdown = billing ? readBreakdown(billing) : null;
  const ledger = billing ? readLedger(billing) : [];
  const legacyMetrics = legacyUsage?.metrics ?? [];

  return (
    <div className="cloud-stack">
      <PageHeader>
        <PageHeaderContent>
          <PageHeaderTitle>Billing &amp; usage</PageHeaderTitle>
        </PageHeaderContent>
      </PageHeader>
      <SettingsTabs serverId={serverId} />

      {notice ? (
        <Notice tone={notice.tone === "danger" ? "error" : notice.tone}>
          {notice.message}
        </Notice>
      ) : null}

      {loading && !billing ? (
        <div className="cloud-loading">
          <Loading label="Loading billing…" />
        </div>
      ) : null}

      {linkRequired ? (
        <Card role="region" aria-label="Organization">
          <CardHeader>
            <CardTitle role="heading" aria-level={2}>
              Organization
            </CardTitle>
            <CardDescription>Select the paying organization.</CardDescription>
          </CardHeader>
          <CardContent className="cloud-form">
            {organizationError ? (
              <Notice tone="error" role="alert">
                <div className="cloud-inline-actions">
                  <span>{organizationError}</span>
                  <Button type="button" size="sm" variant="outline" onClick={() => void load()}>
                    <Icon name="RefreshCw" size={13} /> Retry
                  </Button>
                </div>
              </Notice>
            ) : null}
            {organization && !organization.canSelect ? (
              <Notice tone="info">Ask a workspace owner to link an organization.</Notice>
            ) : null}
            {organization?.canSelect ? (
              <>
                {selectableOrganizations.length === 0 ? (
                  <Notice tone="info">No organizations available.</Notice>
                ) : (
                  <Field label="Organization" htmlFor="organization-select">
                    <Select
                      value={selectedOrganizationId}
                      onValueChange={setSelectedOrganizationId}
                    >
                      <SelectTrigger id="organization-select" className="w-full">
                        <SelectValue placeholder="Select organization" />
                      </SelectTrigger>
                      <SelectContent>
                        {selectableOrganizations.map((entry) => (
                          <SelectItem key={entry.id} value={entry.id}>
                            {entry.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                )}
                <div>
                  <Button
                    type="button"
                    loading={linkBusy}
                    loadingLabel="Linking…"
                    disabled={!selectedOrganizationId || linkBusy}
                    onClick={() => void linkOrganization()}
                  >
                    Link organization
                  </Button>
                </div>
              </>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {billing && !configured ? (
        <div className="cloud-detail-grid">
          <Card role="region" aria-label="This period">
            <CardHeader>
              <CardTitle role="heading" aria-level={2}>
                This period
              </CardTitle>
            </CardHeader>
            <CardContent>
              {legacyMetrics.length === 0 ? (
                <EmptyState
                  icon={<Icon name="ChartNoAxesColumn" size={20} />}
                  title="No usage recorded yet"
                  description={
                    legacyUsage
                      ? `Period starting ${formatDate(legacyUsage.periodStart)}.`
                      : "Usage appears here once recorded."
                  }
                />
              ) : (
                <div className="cloud-list">
                  {legacyMetrics.map((metric) => (
                    <div key={`${metric.metric}:${metric.unit}`} className="cloud-list-row">
                      <div className="cloud-list-main">
                        <div className="cloud-row-title">
                          <span className="cloud-row-name">
                            {usageMetricLabel(metric.metric)}
                          </span>
                          <Badge variant="secondary">
                            {metric.total.toLocaleString()} {metric.unit}
                          </Badge>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
          <Card role="region" aria-label="Plan">
            <CardHeader>
              <CardTitle role="heading" aria-level={2}>
                Plan
              </CardTitle>
            </CardHeader>
            <CardContent className="cloud-form">
              <Notice tone="info">Billing not configured</Notice>
              <DescriptionList>
                <DescriptionListItem term="Plan">
                  {legacyEntitlements?.planName ?? "None"}
                </DescriptionListItem>
              </DescriptionList>
            </CardContent>
          </Card>
        </div>
      ) : null}

      {billing && configured && !linkRequired ? (
        <>
          <div className="cloud-detail-grid">
            <div className="cloud-stack">
              <Card role="region" aria-label="Plan">
                <CardHeader>
                  <CardTitle role="heading" aria-level={2}>
                    {billing.plan?.name ?? "No plan"}
                  </CardTitle>
                  <CardDescription>
                    {billing.subscription?.currentPeriodEnd
                      ? billing.subscription.cancelAtPeriodEnd
                        ? `Cancels ${formatShortDate(billing.subscription.currentPeriodEnd)}`
                        : `Renews ${formatShortDate(billing.subscription.currentPeriodEnd)}`
                      : accessLabel(billing.access)}
                  </CardDescription>
                  <CardAction>
                    <div className="cloud-inline-actions">
                      <StatusPill
                        status={billing.access ?? "none"}
                        tone={accessTone(billing.access)}
                        label={accessLabel(billing.access)}
                      />
                      {billing.subscription?.scheduledPlanKey ? (
                        <StatusPill
                          status="warning"
                          tone="warning"
                          label={`Switches to ${billing.subscription.scheduledPlanName ?? billing.subscription.scheduledPlanKey}`}
                        />
                      ) : billing.subscription?.cancelAtPeriodEnd ? (
                        <StatusPill
                          status="warning"
                          tone="warning"
                          label="Cancels at period end"
                        />
                      ) : null}
                    </div>
                  </CardAction>
                </CardHeader>
                <CardContent className="cloud-form">
                  <DescriptionList>
                    {billing.organization ? (
                      <DescriptionListItem term="Organization">
                        {billing.organization.name}
                      </DescriptionListItem>
                    ) : null}
                    <DescriptionListItem term="AI models">
                      {isFreePlan ? "Free + starter credits" : "Paid catalog"}
                    </DescriptionListItem>
                    <DescriptionListItem term="Web search">
                      {webSearchIncluded ? webSearchLimitLabel : "Not included"}
                    </DescriptionListItem>
                  </DescriptionList>

                  <div className="billing-plan-actions">
                    <Button variant="outline" size="sm" asChild>
                      <a
                        href={consoleBillingUrl(
                          billing.organization?.id,
                          `${window.location.origin}${window.location.pathname}`,
                        )}
                        target="_blank"
                        rel="noreferrer"
                      >
                        Manage plan →
                      </a>
                    </Button>
                  </div>
                </CardContent>
              </Card>

              <Card role="region" aria-label="Usage this month">
                <CardHeader>
                  <CardTitle role="heading" aria-level={2}>
                    Usage this month
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  {breakdown ? (
                    <DescriptionList>
                      <DescriptionListItem term="AI models">
                        {formatCredits(breakdown.models)}
                      </DescriptionListItem>
                      <DescriptionListItem term="Web search">
                        {formatCredits(breakdown.search)}
                      </DescriptionListItem>
                      {BigInt(breakdown.other || "0") !== 0n ? (
                        <DescriptionListItem term="Other">
                          {formatCredits(breakdown.other)}
                        </DescriptionListItem>
                      ) : null}
                      <DescriptionListItem term="Total">
                        {formatCredits(breakdown.total)}
                      </DescriptionListItem>
                    </DescriptionList>
                  ) : legacyMetrics.length > 0 ? (
                    <DescriptionList>
                      {legacyMetrics.map((metric) => (
                        <DescriptionListItem
                          key={`${metric.metric}:${metric.unit}`}
                          term={usageMetricLabel(metric.metric)}
                        >
                          {metric.total.toLocaleString()} {metric.unit}
                        </DescriptionListItem>
                      ))}
                    </DescriptionList>
                  ) : (
                    <EmptyState title="No usage recorded yet" />
                  )}
                </CardContent>
              </Card>
            </div>

            <div className="cloud-stack">
              <Card role="region" aria-label="AI wallet">
                <CardHeader>
                  <CardTitle role="heading" aria-level={2}>
                    AI wallet
                  </CardTitle>
                  <CardDescription>
                    {credits ? `${formatCredits(credits.totalAvailable)} available` : "Unavailable"}
                  </CardDescription>
                  {canManage && creditTopupsIncluded && activePurchasePacks.length > 0 ? (
                    <CardAction>
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => setBuyOpen(true)}
                      >
                        Buy credits
                      </Button>
                    </CardAction>
                  ) : canManage && !creditTopupsIncluded ? (
                    <CardAction>
                      <Button variant="outline" size="sm" asChild>
                        <a
                          href={consoleBillingUrl(
                            billing.organization?.id,
                            `${window.location.origin}${window.location.pathname}`,
                          )}
                          target="_blank"
                          rel="noreferrer"
                        >
                          Upgrade plan →
                        </a>
                      </Button>
                    </CardAction>
                  ) : null}
                </CardHeader>
                <CardContent>
                  {credits ? (
                    <DescriptionList>
                      <DescriptionListItem term="Included">
                        {formatCredits(credits.expiringAvailable)}
                      </DescriptionListItem>
                      <DescriptionListItem term="Top-up">
                        {formatCredits(credits.purchasedAvailable)}
                      </DescriptionListItem>
                      {BigInt(credits.reserved || "0") > 0n ? (
                        <DescriptionListItem term="Reserved">
                          {formatCredits(credits.reserved)}
                        </DescriptionListItem>
                      ) : null}
                    </DescriptionList>
                  ) : (
                    <EmptyState title="Wallet unavailable" />
                  )}
                </CardContent>
              </Card>

              <Card role="region" aria-label="Invoices">
                <CardHeader>
                  <CardTitle role="heading" aria-level={2}>
                    Invoices
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  {billing.invoices.length === 0 ? (
                    <EmptyState title="No invoices yet" />
                  ) : (
                    <div className="billing-invoice-list">
                      {billing.invoices.map((invoice) => (
                        <Button
                          key={invoice.id}
                          type="button"
                          variant="ghost"
                          className="billing-invoice-row h-auto w-full flex-col items-stretch gap-2 whitespace-normal rounded-none border-x-0 border-t-0 border-b border-border px-0 py-3 text-left last:border-b-0 sm:flex-row sm:items-center sm:justify-between sm:gap-3"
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
                            <StatusPill
                              status={invoice.status}
                              tone={invoiceStatusTone(invoice.status)}
                              label={invoice.status.replaceAll("_", " ")}
                            />
                          </span>
                        </Button>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          </div>

          <Card role="region" aria-label="Credit ledger">
            <CardHeader>
              <CardTitle role="heading" aria-level={2}>
                Credit ledger
              </CardTitle>
            </CardHeader>
            <CardContent>
              {ledger.length === 0 ? (
                <EmptyState title="No credit activity yet" />
              ) : (
                <div className="cloud-list">
                  {ledger.slice(0, 20).map((entry) => (
                    <div className="cloud-list-row" key={entry.id}>
                      <div className="cloud-list-main">
                        <div className="cloud-row-title">
                          <span className="cloud-row-name">
                            {ledgerTypeLabel(entry.type)}
                          </span>
                          <StatusPill
                            status={entry.amount.startsWith("-") ? "debit" : "credit"}
                            tone={entry.amount.startsWith("-") ? "neutral" : "success"}
                            label={formatSignedCredits(entry.amount)}
                          />
                        </div>
                        <span className="cloud-row-meta">
                          Balance {formatCredits(entry.balanceAfter)}
                          {entry.createdAt
                            ? ` · ${formatShortDate(entry.createdAt)}`
                            : ""}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </>
      ) : null}

      <Dialog
        open={buyOpen && creditTopupsIncluded}
        onOpenChange={(next) => {
          if (!next && packBusy) return;
          setBuyOpen(next);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Buy credits</DialogTitle>
            <DialogDescription className="sr-only">Credit packs</DialogDescription>
          </DialogHeader>
          {activePurchasePacks.length === 0 ? (
            <EmptyState title="No credit packs available" />
          ) : (
            <div className="billing-plan-list">
              {activePurchasePacks.map((pack) => (
                <div className="billing-plan-row" key={pack.key}>
                  <div className="billing-plan-copy">
                    <span className="billing-plan-name">{pack.name}</span>
                    <span className="billing-plan-meta">
                      {formatZarMinor(pack.grossAmountMinor)}
                      {pack.taxRateBps > 0
                        ? pack.taxInclusive
                          ? " incl. VAT"
                          : " + VAT"
                        : ""}
                    </span>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    disabled={packBusy !== null}
                    loading={packBusy === pack.key}
                    loadingLabel="Opening…"
                    onClick={() => void buyCredits(pack)}
                  >
                    Buy
                  </Button>
                </div>
              ))}
            </div>
          )}
        </DialogContent>
      </Dialog>

      <Dialog
        open={selectedInvoice !== null}
        onOpenChange={(next) => {
          if (!next) setSelectedInvoice(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{selectedInvoice?.invoiceNumber ?? "Invoice"}</DialogTitle>
            <DialogDescription className="sr-only">Invoice details</DialogDescription>
          </DialogHeader>
          {selectedInvoice ? (
            <div className="billing-invoice-detail">
              <DescriptionList>
                <DescriptionListItem term="Status">
                  <StatusPill
                    status={selectedInvoice.status}
                    tone={invoiceStatusTone(selectedInvoice.status)}
                    label={selectedInvoice.status.replaceAll("_", " ")}
                  />
                </DescriptionListItem>
                <DescriptionListItem term="Issued">
                  {formatDate(selectedInvoice.issuedAt)}
                </DescriptionListItem>
                <DescriptionListItem term="Total">
                  {formatZarMinor(selectedInvoice.totalMinor)}
                </DescriptionListItem>
                {selectedInvoice.taxRateBps > 0 ? (
                  <DescriptionListItem
                    term={`VAT (${formatPercent(selectedInvoice.taxRateBps)})`}
                  >
                    {formatZarMinor(selectedInvoice.taxMinor)}
                  </DescriptionListItem>
                ) : null}
              </DescriptionList>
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
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setSelectedInvoice(null)}
            >
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
