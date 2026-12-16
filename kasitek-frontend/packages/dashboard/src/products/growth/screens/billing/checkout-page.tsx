import * as React from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { toast } from "sonner";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  CreditCard as CreditCardIcon,
  Loader2,
} from "lucide-react";

import { Button } from "@kasitek-labs/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@kasitek-labs/ui/dialog";
import { Input } from "@kasitek-labs/ui/input";
import { Label } from "@kasitek-labs/ui/label";

import type { ProductId } from "@/shared/data/types";
import { LabPage, LabPageLayout, LabPill } from "@/shared/components/lab-page";
import { plansFor, type Plan } from "@/shared/simulation/catalog";
import {
  formatZar,
  formatZarExact,
  hasBillingCadence,
  type Cadence,
} from "@/shared/simulation/pricing";
import { isValidEmail } from "@/shared/simulation/auth";
import { downloadLocalArtifact, formatSimDate } from "@/shared/lib/sim-format";
import { useDemoStore } from "@/shared/store/demo-store";
import type { BillingProfile, Invoice, PaymentMethod, Quote } from "@/shared/simulation/types";
import styles from "./checkout-page.module.css";

function checkoutDraftKey(product: ProductId, userId: string) {
  return `kasitek:sim-draft:checkout:${product}:${userId}`;
}

type CheckoutDraft = {
  quoteId: string;
  planId: string;
  cadence: string;
  workspaceId: string;
  returnTo: string | null;
};

function loadCheckoutDraft(key: string): CheckoutDraft | null {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CheckoutDraft> | null;
    if (!parsed || typeof parsed.quoteId !== "string") return null;
    return {
      quoteId: parsed.quoteId,
      planId: typeof parsed.planId === "string" ? parsed.planId : "",
      cadence: typeof parsed.cadence === "string" ? parsed.cadence : "",
      workspaceId: typeof parsed.workspaceId === "string" ? parsed.workspaceId : "",
      returnTo: typeof parsed.returnTo === "string" ? parsed.returnTo : null,
    };
  } catch {
    return null;
  }
}

function saveCheckoutDraft(key: string, draft: CheckoutDraft) {
  try {
    window.localStorage.setItem(key, JSON.stringify(draft));
  } catch {
    // Draft stays in memory if storage is blocked.
  }
}

function safeReturnPath(raw: string | null | undefined, product: ProductId) {
  if (!raw) return null;
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\") || raw.includes("://")) {
    return null;
  }
  if (raw !== `/${product}` && !raw.startsWith(`/${product}/`)) return null;
  return raw;
}

function planFor(product: ProductId, id: string): Plan | undefined {
  return plansFor(product).find((plan) => plan.id === id);
}

function cadenceLabel(cadence: Cadence | null) {
  if (!cadence) return "Free";
  return cadence === "annual" ? "Annual" : "Monthly";
}

function QuoteLines({ quote }: { quote: Quote }) {
  return (
    <div className="space-y-2">
      {quote.lines
        .filter((line) => line.amountMinor !== 0)
        .map((line, index) => (
          <div key={`${line.label}-${index}`} className={styles.row}>
            <span className={styles.rowMuted}>{line.label}</span>
            <span className="tabular-nums">
              {line.amountMinor < 0 ? `-${formatZar(Math.abs(line.amountMinor))}` : formatZar(line.amountMinor)}
            </span>
          </div>
        ))}
      <div className={styles.divider}>
        <div className={styles.row}>
          <span className="font-medium">Due today</span>
          <span className={`tabular-nums ${styles.total}`}>{formatZar(quote.dueNowMinor)}</span>
        </div>
      </div>
      {quote.kind !== "cancel" ? (
        <div className={styles.row}>
          <span className={styles.rowMuted}>Next charge</span>
          <span className="tabular-nums">
            {quote.nextChargeMinor > 0 && quote.nextChargeAt
              ? `${formatZar(quote.nextChargeMinor)} · ${formatSimDate(quote.nextChargeAt)}`
              : "None"}
          </span>
        </div>
      ) : null}
      <div className={styles.row}>
        <span className={styles.rowMuted}>Effective</span>
        <span>
          {quote.immediate
            ? "Immediately after confirmation"
            : `At period end · ${formatSimDate(quote.effectiveAt)}`}
        </span>
      </div>
    </div>
  );
}

export function CheckoutPage({ product = "growth" }: { product?: ProductId }) {
  const store = useDemoStore();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { activeOrg, activeSubscription, activePlan, account, activePermissions, sim } = store;
  const planIdParam = searchParams.get("plan");
  const cadenceParam = searchParams.get("cadence");
  const returnToParam = searchParams.get("returnTo");
  const billingHref =
    product === "growth"
      ? "/growth/workspace/settings?section=billing"
      : "/agency/settings?section=billing";
  const upgradeHref = product === "growth" ? "/growth/upgrade" : "/agency/upgrade";
  const teamHref = product === "growth" ? "/growth/workspace/team" : "/agency/members";

  const [quoteId, setQuoteId] = React.useState<string | null>(null);
  const [setupError, setSetupError] = React.useState("");
  const [setupDetail, setSetupDetail] = React.useState("");
  const [returnTo, setReturnTo] = React.useState<string | null>(null);
  const [confirmError, setConfirmError] = React.useState("");
  const [stale, setStale] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  const [paymentOpen, setPaymentOpen] = React.useState(false);
  const [selectedMethodId, setSelectedMethodId] = React.useState("");
  const [billingOpen, setBillingOpen] = React.useState(false);
  const [billingDraft, setBillingDraft] = React.useState<BillingProfile>({
    name: activeOrg.name,
    email: account?.email ?? "",
    line1: "",
    city: "",
    postalCode: "",
    country: "South Africa",
  });
  const setupRef = React.useRef<string | null>(null);
  const draftStorageKey =
    account ? checkoutDraftKey(product, account.id) : null;
  const selectedPlan = planIdParam ? planFor(product, planIdParam) : undefined;
  const desiredCadence: Cadence | null =
    selectedPlan && hasBillingCadence(selectedPlan)
      ? cadenceParam === "annual"
        ? "annual"
        : "monthly"
      : null;

  React.useEffect(() => {
    if (!account || !selectedPlan) return;
    if (!activePermissions.manageBilling) {
      setSetupError("Only the workspace billing owner can confirm a subscription change.");
      return;
    }
    const key = draftStorageKey;
    const existingDraft = key ? loadCheckoutDraft(key) : null;
    const existing = existingDraft
      ? sim.quotes.find((quote) => quote.id === existingDraft.quoteId)
      : undefined;
    if (
      existingDraft &&
      existingDraft.workspaceId &&
      existingDraft.workspaceId !== activeOrg.id &&
      existing &&
      (existing.status === "open" || existing.status === "used")
    ) {
      if (key) {
        try {
          window.localStorage.removeItem(key);
        } catch {
          // Ignore blocked storage.
        }
      }
      setSetupError(
        `This checkout was started for another workspace. Start a new review from ${activeOrg.name} in Plans & pricing.`,
      );
      return;
    }
    if (
      existing &&
      existing.workspaceId === activeOrg.id &&
      existing.toPlanId === selectedPlan.id &&
      (existing.toCadence ?? "") === (desiredCadence ?? "") &&
      (existing.status === "open" || existing.status === "used")
    ) {
      setQuoteId(existing.id);
      setReturnTo(existingDraft?.returnTo ?? null);
      return;
    }
    const setupKey = `${activeOrg.id}:${selectedPlan.id}:${desiredCadence ?? ""}:${account.id}`;
    if (setupRef.current === setupKey) return;
    setupRef.current = setupKey;
    const safeReturn = safeReturnPath(returnToParam ?? existingDraft?.returnTo, product);
    const result = store.createPlanQuote(
      activeOrg.id,
      selectedPlan.id,
      desiredCadence,
    );
    if (result.error || !result.quote) {
      if (result.error === "payment_attention") {
        setSetupError("Payment failed for this workspace. Update the payment method and retry the renewal before changing plans.");
      } else if (result.error === "capacity_blocked") {
        setSetupError("Downgrade blocked. Free capacity before scheduling this plan.");
        setSetupDetail((result as { message?: string }).message ?? "");
      } else if (result.error === "already_active") {
        setSetupError("This plan and cadence are already active for this workspace.");
      } else if (result.error === "pending_change") {
        setSetupError("A plan change is already scheduled for this workspace. Undo it in Billing before choosing another plan.");
      } else {
        setSetupError("This plan change isn't available right now.");
      }
      return;
    }
    setQuoteId(result.quote.id);
    setReturnTo(safeReturn);
    if (key) {
      saveCheckoutDraft(key, {
        quoteId: result.quote.id,
        planId: selectedPlan.id,
        cadence: desiredCadence ?? "",
        workspaceId: activeOrg.id,
        returnTo: safeReturn,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeOrg.id, selectedPlan?.id, desiredCadence, account?.id, activePermissions.manageBilling]);

  const quote = quoteId ? sim.quotes.find((item) => item.id === quoteId) : undefined;
  const latestOperation = quote
    ? [...sim.operations].reverse().find((operation) => operation.quoteId === quote.id)
    : undefined;
  const invoice = latestOperation?.invoiceId
    ? sim.invoices.find((item) => item.id === latestOperation.invoiceId)
    : undefined;
  const declinedOperation = quote
    ? [...sim.operations]
        .reverse()
        .find((operation) => operation.quoteId === quote.id && operation.status === "declined")
    : undefined;
  const paymentMethods = sim.paymentMethods.filter(
    (method) => method.workspaceId === activeOrg.id,
  );
  const selectedMethod = paymentMethods.find(
    (method) =>
      method.id === (quote?.paymentMethodId ?? activeSubscription?.paymentMethodId ?? ""),
  );

  React.useEffect(() => {
    if (quote?.billingProfile) setBillingDraft(quote.billingProfile);
    else {
      setBillingDraft({
        name: activeOrg.name,
        email: account?.email ?? "",
        line1: "",
        city: "",
        postalCode: "",
        country: "South Africa",
      });
    }
  }, [activeOrg.name, account?.email, quote?.billingProfile]);

  function changeCadence(next: Cadence) {
    if (!quote || !selectedPlan || next === desiredCadence) return;
    const result = store.createPlanQuote(activeOrg.id, selectedPlan.id, next);
    if (result.error === "already_active") {
      setConfirmError("That plan and cadence are already active for this workspace.");
      return;
    }
    if (!result.quote) {
      setConfirmError("Could not refresh the quote for that cadence.");
      return;
    }
    setQuoteId(result.quote.id);
    setConfirmError("");
    setStale(false);
    const params = new URLSearchParams(searchParams);
    params.set("plan", selectedPlan.id);
    params.set("cadence", next);
    if (returnTo) params.set("returnTo", returnTo);
    setSearchParams(params, { replace: true });
    if (draftStorageKey) {
      saveCheckoutDraft(draftStorageKey, {
        quoteId: result.quote.id,
        planId: selectedPlan.id,
        cadence: next,
        workspaceId: activeOrg.id,
        returnTo,
      });
    }
  }

  function refreshQuote() {
    if (!quote || !selectedPlan) return;
    const result = store.createPlanQuote(
      activeOrg.id,
      selectedPlan.id,
      quote.toCadence,
    );
    if (result.error === "already_active") {
      setConfirmError("This plan and cadence are already active. Return to billing.");
      return;
    }
    if (!result.quote) {
      setConfirmError("Could not refresh the quote. Return to plans and try again.");
      return;
    }
    setQuoteId(result.quote.id);
    setConfirmError("");
    setStale(false);
    if (draftStorageKey) {
      saveCheckoutDraft(draftStorageKey, {
        quoteId: result.quote.id,
        planId: selectedPlan.id,
        cadence: result.quote.toCadence ?? "",
        workspaceId: activeOrg.id,
        returnTo,
      });
    }
  }

  function openPayment() {
    setSelectedMethodId(quote?.paymentMethodId ?? activeSubscription?.paymentMethodId ?? paymentMethods[0]?.id ?? "");
    setPaymentOpen(true);
  }

  function addDemoCard(kind: PaymentMethod["kind"]) {
    const result = store.addPaymentMethod(activeOrg.id, kind);
    if (result.method) {
      setSelectedMethodId(result.method.id);
      const updated = store.updateQuote(quote!.id, { paymentMethodId: result.method.id });
      if (updated.error) {
        toast.error("Could not attach the payment method.");
      } else {
        toast.success(`${result.method.label} added.`);
      }
    }
  }

  function applyPayment() {
    if (!quote || !selectedMethodId) return;
    const result = store.updateQuote(quote.id, { paymentMethodId: selectedMethodId });
    if (result.error) {
      toast.error("Could not change the payment method.");
      return;
    }
    setPaymentOpen(false);
    toast.success("Payment method updated.");
  }

  function saveBilling() {
    if (!quote) return;
    if (!billingDraft.name.trim() || !billingDraft.email.trim()) {
      toast.error("Billing name and email are required.");
      return;
    }
    if (!isValidEmail(billingDraft.email)) {
      toast.error("Enter a valid billing email.");
      return;
    }
    const result = store.updateQuote(quote.id, { billingProfile: billingDraft });
    if (result.error) {
      toast.error("Could not save billing details.");
      return;
    }
    setBillingOpen(false);
    toast.success("Billing details updated.");
  }

  function confirm() {
    if (!quote || submitting) return;
    setSubmitting(true);
    setConfirmError("");
    const result = store.confirmCheckout(quote.id);
    setSubmitting(false);
    if (result.error === "card_declined") {
      setConfirmError("Card declined. The current plan is unchanged — try another demo method or retry.");
      return;
    }
    if (result.error === "quote_stale" || result.error === "quote_expired") {
      setStale(true);
      setConfirmError("This quote changed. Refresh the review before confirming again.");
      return;
    }
    if (result.error === "payment_method_required") {
      setConfirmError("Add a demo payment method before confirming this paid change.");
      return;
    }
    if (result.error === "capacity_blocked") {
      setConfirmError((result as { message?: string }).message ?? "Downgrade blocked by current usage.");
      return;
    }
    if (result.error) {
      setConfirmError("Could not confirm this change. Try again.");
      return;
    }
    if (result.operation?.status === "processing") {
      return;
    }
    toast.success(
      result.operation?.status === "scheduled"
        ? "Change scheduled."
        : "Subscription updated.",
    );
  }

  function checkStatus() {
    if (!latestOperation) return;
    const result = store.checkOperationStatus(latestOperation.id);
    if (result.error) {
      setConfirmError("Payment status is still unknown. Try again.");
      return;
    }
    if (result.operation?.status === "succeeded") {
      toast.success("Payment confirmed.");
    }
  }

  function finishReturn() {
    if (draftStorageKey) {
      try {
        window.localStorage.removeItem(draftStorageKey);
      } catch {
        // Ignore blocked storage.
      }
    }
    navigate(returnTo ?? billingHref, { replace: true });
  }

  if (!planIdParam || !selectedPlan) {
    return (
      <LabPageLayout>
        <LabPage title="Review subscription" backHref={upgradeHref} backLabel="Plans & pricing">
          <div className={styles.card}>
            <h2 className={styles.checkoutHeading}>Choose a plan first.</h2>
            <p className={styles.checkoutCopy}>
              Pick a plan from Plans & pricing to review a subscription change.
            </p>
            <div className={styles.actions}>
              <Button onClick={() => navigate(upgradeHref)}>Open Plans & pricing</Button>
            </div>
          </div>
        </LabPage>
      </LabPageLayout>
    );
  }

  if (setupError) {
    return (
      <LabPageLayout>
        <LabPage title="Review subscription" backHref={billingHref} backLabel="Billing">
          <div className={styles.card} role="alert">
            <h2 className={styles.checkoutHeading}>This change can't be reviewed.</h2>
            <p className={styles.checkoutCopy}>{setupError}</p>
            {setupDetail ? <p className={styles.sectionCopy}>{setupDetail}</p> : null}
            <div className={styles.actions}>
              {setupError.includes("Downgrade") ? (
                <Button variant="outline" onClick={() => navigate(teamHref)}>
                  Manage team
                </Button>
              ) : null}
              <Button onClick={() => navigate(setupError.includes("Payment") ? billingHref : upgradeHref)}>
                {setupError.includes("Payment") ? "Open Billing" : "Back to plans"}
              </Button>
            </div>
          </div>
        </LabPage>
      </LabPageLayout>
    );
  }

  if (!quote) {
    return (
      <LabPageLayout>
        <LabPage title="Review subscription" backHref={upgradeHref} backLabel="Plans & pricing">
          <div className={styles.card} aria-busy="true">
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              Preparing quote…
            </div>
          </div>
        </LabPage>
      </LabPageLayout>
    );
  }

  const fromPlan =
    product === "growth" || product === "agency"
      ? store.planFor(quote.fromPlanId, product)
      : activePlan;
  const toPlan = store.planFor(quote.toPlanId, product);
  const isScheduled = quote.immediate === false;
  const freeTarget = toPlan ? !hasBillingCadence(toPlan) : false;
  const confirmLabel = isScheduled
    ? quote.kind === "cancel"
      ? "Cancel renewal"
      : `Schedule ${toPlan?.name ?? "downgrade"}`
    : quote.dueNowMinor > 0
      ? `Confirm change · ${formatZar(quote.dueNowMinor)}`
      : "Confirm change";

  const processing = quote.status === "used" && latestOperation?.status === "processing";
  const succeeded =
    quote.status === "used" &&
    latestOperation &&
    ["succeeded", "scheduled"].includes(latestOperation.status);

  if (processing) {
    return (
      <LabPageLayout>
        <LabPage title="Review subscription" backHref={billingHref} backLabel="Billing">
          <div className={styles.card} role="status">
            <span className={styles.successIcon}>
              <Loader2 className="size-5 animate-spin" aria-hidden="true" />
            </span>
            <h2 className={styles.checkoutHeading}>Payment processing.</h2>
            <p className={styles.checkoutCopy}>
              The demo payment is still processing for {activeOrg.name}. No plan change has been
              applied yet.
            </p>
            {confirmError ? (
              <p className={`${styles.alert} mt-4`} role="alert">
                {confirmError}
              </p>
            ) : null}
            <div className={styles.actions}>
              <Button onClick={checkStatus}>Check status</Button>
              <Button variant="outline" onClick={() => navigate(billingHref)}>
                Back to billing
              </Button>
            </div>
          </div>
        </LabPage>
      </LabPageLayout>
    );
  }

  if (succeeded && latestOperation) {
    const scheduled = latestOperation.status === "scheduled";
    const isCancel = quote.kind === "cancel";
    return (
      <LabPageLayout>
        <LabPage title="Review subscription" backHref={billingHref} backLabel="Billing">
          <div className={styles.card} data-testid="checkout-result" role="status">
            <span className={styles.successIcon}>
              <CheckCircle2 className="size-5" aria-hidden="true" />
            </span>
            <h2 className={styles.checkoutHeading}>
              {scheduled
                ? isCancel
                  ? "Renewal cancelled."
                  : `Downgrade scheduled for ${formatSimDate(quote.effectiveAt)}.`
                : "Subscription updated."}
            </h2>
            <p className={styles.checkoutCopy}>
              {scheduled
                ? isCancel
                  ? `Paid access to ${activeOrg.name} remains until ${formatSimDate(quote.effectiveAt)}.`
                  : `${activeOrg.name} keeps ${fromPlan?.name ?? "the current plan"} until ${formatSimDate(quote.effectiveAt)}, then switches to ${toPlan?.name ?? "the new plan"}.`
                : `${activeOrg.name} is now on ${toPlan?.name ?? "the selected plan"}${quote.toCadence ? ` · ${cadenceLabel(quote.toCadence)}` : ""}.`}
            </p>
            <div className={styles.divider}>
              <QuoteLines quote={quote} />
            </div>
            <div className={styles.actions}>
              {invoice ? (
                <Button variant="outline" asChild>
                  <Link to={`/${product}/billing/invoices/${invoice.id}`}>View invoice</Link>
                </Button>
              ) : null}
              <Button onClick={finishReturn}>Return to task</Button>
              {returnTo ? (
                <Button variant="outline" onClick={() => navigate(billingHref)}>
                  Back to billing
                </Button>
              ) : null}
            </div>
          </div>
        </LabPage>
      </LabPageLayout>
    );
  }

  const planCostPending = quote.dueNowMinor > 0 && !selectedMethod;

  return (
    <LabPageLayout>
      <LabPage
        title="Review subscription"
        description={`${activeOrg.name} · ${fromPlan?.name ?? "Current"} → ${toPlan?.name ?? "New plan"}`}
        backHref={upgradeHref}
        backLabel="Plans & pricing"
      >
        <div className={styles.grid}>
          <div className="space-y-4">
            <section className={styles.card}>
              <div className={styles.sectionHead}>
                <div>
                  <h2 className={styles.checkoutHeading}>Plan change</h2>
                  <p className={styles.checkoutCopy}>
                    {activeOrg.name} · {fromPlan?.name ?? "Current"} → {toPlan?.name ?? "New plan"}
                  </p>
                </div>
                <LabPill tone={isScheduled ? "info" : "success"}>
                  {isScheduled ? "Scheduled at period end" : "Immediate"}
                </LabPill>
              </div>
              {toPlan && hasBillingCadence(toPlan) ? (
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <span className="text-xs text-muted-foreground">Cadence</span>
                  <div className="flex rounded-md border p-0.5" role="group" aria-label="Checkout cadence">
                    {(["monthly", "annual"] as const).map((value) => (
                      <button
                        key={value}
                        type="button"
                        aria-pressed={quote.toCadence === value}
                        onClick={() => changeCadence(value)}
                        className={`rounded px-3 py-1.5 text-xs font-medium capitalize ${
                          quote.toCadence === value ? "bg-secondary text-foreground" : "text-muted-foreground"
                        }`}
                      >
                        {value}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}
              <p className={styles.sectionCopy}>{quote.prorationNote}</p>
            </section>

            {quote.kind !== "cancel" ? (
              <section className={styles.card}>
                <div className={styles.sectionHead}>
                  <div>
                    <h2 className={styles.sectionLabel}>Payment method</h2>
                    <p className={styles.sectionCopy}>
                      Synthetic demo cards only. No real payment details.
                    </p>
                  </div>
                  <Button variant="outline" size="sm" onClick={openPayment}>
                    Change
                  </Button>
                </div>
                <div className="mt-3 flex items-center gap-3 text-sm">
                  <CreditCardIcon className="size-5 text-muted-foreground" aria-hidden="true" />
                  <div>
                    <p className="font-medium">
                      {selectedMethod ? selectedMethod.label : "No payment method saved"}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {selectedMethod
                        ? `Expires ${selectedMethod.expiry}`
                        : quote.dueNowMinor > 0
                          ? "Add a demo method to confirm this paid change."
                          : "No charge is due today."}
                    </p>
                  </div>
                </div>
              </section>
            ) : null}

            <section className={styles.card}>
              <div className={styles.sectionHead}>
                <div>
                  <h2 className={styles.sectionLabel}>Billing details</h2>
                  <p className={styles.sectionCopy}>Used on the demo invoice for this payer.</p>
                </div>
                <Button variant="outline" size="sm" onClick={() => setBillingOpen(true)}>
                  Edit
                </Button>
              </div>
              <div className="mt-3 text-xs leading-5 text-muted-foreground">
                <p className="font-medium text-foreground">
                  {(quote.billingProfile ?? billingDraft).name || activeOrg.name}
                </p>
                <p>{(quote.billingProfile ?? billingDraft).email || account?.email}</p>
                <p>{(quote.billingProfile ?? billingDraft).line1 || "No billing address saved"}</p>
                <p>
                  {[
                    (quote.billingProfile ?? billingDraft).city,
                    (quote.billingProfile ?? billingDraft).postalCode,
                    (quote.billingProfile ?? billingDraft).country,
                  ]
                    .filter(Boolean)
                    .join(", ")}
                </p>
              </div>
            </section>

            <div className={styles.backRow}>
              <Button variant="outline" onClick={() => navigate(upgradeHref)}>
                <ArrowLeft className="size-4" aria-hidden="true" />
                Back
              </Button>
            </div>
          </div>

          <aside className={`${styles.card} ${styles.summary}`} aria-label="Order summary">
            <h2 className={styles.sectionLabel}>Order summary</h2>
            <p className={styles.sectionCopy}>{activeOrg.name}</p>
            <div className={styles.divider}>
              <div className={styles.row}>
                <span className={styles.rowMuted}>Change</span>
                <span>
                  {fromPlan?.name ?? "Current"} → {toPlan?.name ?? "New"}
                </span>
              </div>
              <div className={styles.row}>
                <span className={styles.rowMuted}>Cadence</span>
                <span>{cadenceLabel(quote.toCadence)}</span>
              </div>
            </div>
            <QuoteLines quote={quote} />
            {confirmError ? (
              <p className={`${styles.alert} mt-4`} role="alert">
                {confirmError}
                {stale ? (
                  <Button variant="link" size="sm" className="ml-1 h-auto p-0" onClick={refreshQuote}>
                    Refresh quote
                  </Button>
                ) : null}
              </p>
            ) : null}
            {!confirmError && declinedOperation ? (
              <p className={`${styles.alert} mt-4`} role="alert">
                Previous attempt was declined. The current plan is unchanged.
              </p>
            ) : null}
            {planCostPending ? (
              <p className={`${styles.notice} mt-4`} role="status">
                Add a demo payment method to confirm this paid change.
              </p>
            ) : null}
            <div className="mt-4">
              <Button
                className="w-full"
                onClick={confirm}
                disabled={submitting || stale || planCostPending}
              >
                {submitting ? (
                  <>
                    <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                    Confirming…
                  </>
                ) : (
                  confirmLabel
                )}
              </Button>
            </div>
            {quote.kind === "downgrade" || quote.kind === "cadence_change" ? (
              <p className={`${styles.sectionCopy} mt-3`}>
                Due today {formatZar(quote.dueNowMinor)}. Free capacity is rechecked when the change
                takes effect.
              </p>
            ) : null}
          </aside>
        </div>
      </LabPage>

      <Dialog open={paymentOpen} onOpenChange={setPaymentOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Payment method</DialogTitle>
            <DialogDescription>Synthetic demo cards only. This updates the review quote.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            {paymentMethods.map((method) => (
              <label
                key={method.id}
                className="flex cursor-pointer items-start gap-3 rounded-lg border border-border p-3 text-sm"
              >
                <input
                  type="radio"
                  name="checkout-payment-method"
                  value={method.id}
                  checked={selectedMethodId === method.id}
                  onChange={() => setSelectedMethodId(method.id)}
                />
                <span>
                  <span className="block font-medium">{method.label}</span>
                  <span className="block text-xs text-muted-foreground">
                    Expires {method.expiry}
                    {method.kind === "declined" ? " · declines on charge" : ""}
                  </span>
                </span>
              </label>
            ))}
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" onClick={() => addDemoCard("visa")}>
                Add demo Visa 4242
              </Button>
              <Button variant="outline" size="sm" onClick={() => addDemoCard("declined")}>
                Add demo Visa 0002
              </Button>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPaymentOpen(false)}>
              Cancel
            </Button>
            <Button onClick={applyPayment} disabled={!selectedMethodId}>
              Use method
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={billingOpen} onOpenChange={setBillingOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Billing details</DialogTitle>
            <DialogDescription>Used on the demo invoice for {activeOrg.name}.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="checkout-billing-name">Billing name</Label>
              <Input
                id="checkout-billing-name"
                value={billingDraft.name}
                onChange={(event) =>
                  setBillingDraft((current) => ({ ...current, name: event.target.value }))
                }
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="checkout-billing-email">Billing email</Label>
              <Input
                id="checkout-billing-email"
                type="email"
                value={billingDraft.email}
                onChange={(event) =>
                  setBillingDraft((current) => ({ ...current, email: event.target.value }))
                }
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="checkout-billing-line1">Address</Label>
              <Input
                id="checkout-billing-line1"
                value={billingDraft.line1}
                onChange={(event) =>
                  setBillingDraft((current) => ({ ...current, line1: event.target.value }))
                }
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="checkout-billing-city">City</Label>
                <Input
                  id="checkout-billing-city"
                  value={billingDraft.city}
                  onChange={(event) =>
                    setBillingDraft((current) => ({ ...current, city: event.target.value }))
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="checkout-billing-postal">Postal code</Label>
                <Input
                  id="checkout-billing-postal"
                  value={billingDraft.postalCode}
                  onChange={(event) =>
                    setBillingDraft((current) => ({ ...current, postalCode: event.target.value }))
                  }
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="checkout-billing-country">Country</Label>
              <Input
                id="checkout-billing-country"
                value={billingDraft.country}
                onChange={(event) =>
                  setBillingDraft((current) => ({ ...current, country: event.target.value }))
                }
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setBillingOpen(false)}>
              Cancel
            </Button>
            <Button onClick={saveBilling}>Save details</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </LabPageLayout>
  );
}

export function InvoiceReceiptPage({ product = "growth" }: { product?: ProductId }) {
  const store = useDemoStore();
  const navigate = useNavigate();
  const { invoiceId } = useParams();
  const invoice = store.sim.invoices.find((item) => item.id === invoiceId);
  const billingHref =
    product === "growth"
      ? "/growth/workspace/settings?section=billing"
      : "/agency/settings?section=billing";
  const allowed =
    invoice &&
    invoice.workspaceId === store.activeOrg.id &&
    store.activePermissions.manageBilling;

  if (!invoice || !allowed) {
    return (
      <LabPageLayout>
        <LabPage title="Invoice" backHref={billingHref} backLabel="Billing">
          <div className={styles.card} role="alert">
            <h2 className={styles.checkoutHeading}>Invoice not available.</h2>
            <p className={styles.checkoutCopy}>
              This receipt doesn't exist for {store.activeOrg.name}.
            </p>
            <div className={styles.actions}>
              <Button onClick={() => navigate(billingHref)}>Back to billing</Button>
            </div>
          </div>
        </LabPage>
      </LabPageLayout>
    );
  }

  const receipt: Invoice = invoice;
  function downloadReceipt() {
    const payload = {
      demo: true,
      receipt: receipt.number,
      workspace: store.activeOrg.name,
      issued: new Date(receipt.issuedAt).toISOString(),
      status: receipt.status,
      currency: receipt.currency,
      totalMinor: receipt.totalMinor,
      lines: receipt.lines,
      paymentMethod: receipt.paymentMethodLabel,
    };
    downloadLocalArtifact(
      `kasitek-receipt-${receipt.number}-demo.json`,
      JSON.stringify(payload, null, 2),
      "application/json",
    );
    toast.success("Receipt downloaded.");
  }

  return (
    <LabPageLayout>
      <LabPage
        title={`Receipt ${invoice.number}`}
        description={`${store.activeOrg.name} · Demo receipt`}
        backHref={billingHref}
        backLabel="Billing"
        actions={
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => window.print()}>
              Print
            </Button>
            <Button onClick={downloadReceipt}>Download receipt</Button>
          </div>
        }
      >
        <div className={styles.grid}>
          <section className={styles.card}>
            <div className={styles.sectionHead}>
              <div>
                <p className={styles.sectionLabel}>KasiTek {product === "growth" ? "Growth" : "Agency"}</p>
                <p className={styles.sectionCopy}>{store.activeOrg.name}</p>
              </div>
              <LabPill tone="info">Demo receipt</LabPill>
            </div>
            <div className={styles.divider}>
              <div className={styles.row}>
                <span className={styles.rowMuted}>Invoice</span>
                <span className="font-mono">{invoice.number}</span>
              </div>
              <div className={styles.row}>
                <span className={styles.rowMuted}>Issued</span>
                <span>{formatSimDate(invoice.issuedAt)}</span>
              </div>
              <div className={styles.row}>
                <span className={styles.rowMuted}>Status</span>
                <span className="capitalize">{invoice.status}</span>
              </div>
              <div className={styles.row}>
                <span className={styles.rowMuted}>Payment method</span>
                <span>{invoice.paymentMethodLabel}</span>
              </div>
              {invoice.periodStart && invoice.periodEnd ? (
                <div className={styles.row}>
                  <span className={styles.rowMuted}>Period</span>
                  <span>
                    {formatSimDate(invoice.periodStart)} – {formatSimDate(invoice.periodEnd)}
                  </span>
                </div>
              ) : null}
              <div className={styles.row}>
                <span className={styles.rowMuted}>Billing details</span>
                <span>
                  {invoice.workspaceId === store.activeOrg.id
                    ? store.subscriptionForWorkspace(store.activeOrg.id)?.billingProfile?.name ??
                      store.activeOrg.name
                    : store.activeOrg.name}
                </span>
              </div>
            </div>
          </section>
          <aside className={`${styles.card} ${styles.summary}`} aria-label="Receipt total">
            <h2 className={styles.sectionLabel}>Summary</h2>
            <p className={styles.sectionCopy}>{invoice.description}</p>
            <div className={styles.divider}>
              {invoice.lines.map((line, index) => (
                <div key={`${line.label}-${index}`} className={styles.row}>
                  <span className={styles.rowMuted}>{line.label}</span>
                  <span className="tabular-nums">
                    {line.amountMinor < 0
                      ? `-${formatZarExact(Math.abs(line.amountMinor))}`
                      : formatZarExact(line.amountMinor)}
                  </span>
                </div>
              ))}
              <div className={styles.divider}>
                <div className={styles.row}>
                  <span className="font-medium">Total</span>
                  <span className={`tabular-nums ${styles.total}`}>
                    {formatZarExact(invoice.totalMinor)}
                  </span>
                </div>
              </div>
            </div>
            <p className={styles.sectionCopy}>
              Local demo receipt. No real payment was processed and no tax invoice is issued.
            </p>
            <div className={styles.actions}>
              <Button variant="outline" onClick={() => navigate(billingHref)}>
                Back to billing
              </Button>
            </div>
          </aside>
        </div>
      </LabPage>
    </LabPageLayout>
  );
}
