import * as React from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { AlertTriangle, Check, ArrowRight } from "@/shared/icons";

import { Button } from "@kasitek-labs/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@kasitek-labs/ui/dialog";
import { Label } from "@kasitek-labs/ui/label";
import { Textarea } from "@kasitek-labs/ui/textarea";

import type { ProductId } from "@/shared/data/types";
import { LabPage, LabPageLayout, LabPill } from "@/shared/components/lab-page";
import { plansFor, type Plan } from "@/shared/simulation/catalog";
import {
  annualSavingMinor,
  equivalentMonthlyMinor,
  formatZar,
  hasBillingCadence,
  planPriceMinor,
  type Cadence,
} from "@/shared/simulation/pricing";
import { capacityIssuesForTarget, type CapacityIssue } from "@/shared/simulation/billing";
import { useDemoStore } from "@/shared/store/demo-store";

type CompareRow = { label: string; included: boolean };

function planIndex(product: ProductId, planId: string) {
  return plansFor(product).findIndex((plan) => plan.id === planId);
}

function planCapabilities(product: ProductId, plan: Plan): Array<{ group: string; row: CompareRow }> {
  const index = planIndex(product, plan.id);
  if (product === "growth") {
    return [
      { group: "Audience & messaging", row: { label: "Campaigns and inbox", included: index >= 0 } },
      {
        group: "Audience & messaging",
        row: { label: `${(plan.contacts ?? 0).toLocaleString("en-US")} contacts`, included: true },
      },
      {
        group: "Content & analytics",
        row: { label: "Content and templates", included: index >= 0 },
      },
      {
        group: "Content & analytics",
        row: { label: "Analytics and agents", included: index >= 1 },
      },
      {
        group: "Content & analytics",
        row: { label: "Advanced reporting", included: index >= 2 },
      },
      {
        group: "Collaboration & support",
        row: { label: `${plan.seats} team members`, included: true },
      },
      { group: "Collaboration & support", row: { label: "Priority support", included: index >= 1 } },
      { group: "Collaboration & support", row: { label: "Dedicated support", included: index >= 2 } },
    ];
  }
  return [
    {
      group: "Agency client capacity",
      row: { label: `${plan.clients ?? 0} clients`, included: true },
    },
    {
      group: "Agency client capacity",
      row: { label: "Client approvals", included: true },
    },
    {
      group: "Agency client capacity",
      row: { label: "Portfolio reporting", included: true },
    },
    {
      group: "Collaboration & support",
      row: { label: `${plan.seats} team seats`, included: true },
    },
  ];
}

function PriceBlock({
  plan,
  cadence,
}: {
  plan: Plan;
  cadence: Cadence;
}) {
  const free = !hasBillingCadence(plan);
  if (free) {
    return (
      <div className="min-h-[92px] pt-4">
        <p className="text-3xl font-semibold tracking-tight">{formatZar(0)}</p>
        <p className="mt-1 text-[11px] text-muted-foreground">Free plan</p>
      </div>
    );
  }
  if (cadence === "annual") {
    return (
      <div className="min-h-[92px] pt-4">
        <p className="text-3xl font-semibold tracking-tight">
          {formatZar(equivalentMonthlyMinor(plan))}
          <span className="ml-1 text-xs font-normal text-muted-foreground">/ month</span>
        </p>
        <p className="mt-1 text-[11px] text-muted-foreground">
          {formatZar(plan.annual)} billed annually
        </p>
        <p className="mt-0.5 text-[11px] text-muted-foreground">
          Save {formatZar(annualSavingMinor(plan))} compared with twelve {formatZar(plan.monthly)}{" "}
          payments.
        </p>
      </div>
    );
  }
  return (
    <div className="min-h-[92px] pt-4">
      <p className="text-3xl font-semibold tracking-tight">
        {formatZar(plan.monthly)}
        <span className="ml-1 text-xs font-normal text-muted-foreground">/ month</span>
      </p>
      <p className="mt-1 text-[11px] text-muted-foreground">Billed monthly</p>
    </div>
  );
}

export function UpgradePage({ product = "growth" }: { product?: ProductId }) {
  const store = useDemoStore();
  const navigate = useNavigate();
  const plans = plansFor(product);
  const { activeOrg, activeSubscription, activePlan, activeUsage, activePermissions, now } = store;
  const isGrowth = product === "growth";
  const billingHref = isGrowth
    ? "/growth/workspace/settings?section=billing"
    : "/agency/settings?section=billing";
  const teamHref = isGrowth ? "/growth/workspace/team" : "/agency/members";
  const [cadence, setCadence] = React.useState<Cadence>(
    activeSubscription?.cadence === "annual" ? "annual" : "monthly",
  );
  const [capacityNotice, setCapacityNotice] = React.useState<{
    plan: Plan;
    issues: CapacityIssue[];
  } | null>(null);
  const [requestTarget, setRequestTarget] = React.useState<{
    plan: Plan;
    cadence: Cadence;
  } | null>(null);
  const [requestReason, setRequestReason] = React.useState("");
  const [requestError, setRequestError] = React.useState("");
  const [requestMessage, setRequestMessage] = React.useState("");

  const manageBilling = activePermissions.manageBilling;
  const canRequest = activePermissions.requestUpgrade && !manageBilling;
  const currentPlanId = activeSubscription?.planId;
  const pastDue = activeSubscription?.status === "past_due";
  const existingRequest = store.activeRequests.find(
    (request) =>
      request.status === "open" &&
      (request.requestedByUserId === store.account?.id || manageBilling),
  );
  const compareGroups = Array.from(
    new Set(plans.flatMap((plan) => planCapabilities(product, plan).map((item) => item.group))),
  );
  const planMap = new Map(plans.map((plan) => [plan.id, plan]));

  function openRequest(plan: Plan) {
    setRequestTarget({ plan, cadence });
    setRequestReason("");
    setRequestError("");
  }

  function submitRequest(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!requestTarget) return;
    setRequestError("");
    const result = store.createUpgradeRequest(
      activeOrg.id,
      requestTarget.plan.id,
      requestTarget.cadence,
      requestReason.trim() || `Upgrade to ${requestTarget.plan.name}`,
    );
    if (result.error === "duplicate_request") {
      setRequestError("You already have an open upgrade request for this workspace.");
      return;
    }
    if (result.error) {
      setRequestError("Could not send the upgrade request.");
      return;
    }
    setRequestTarget(null);
    setRequestMessage(
      `Upgrade request sent to the workspace billing owner for ${requestTarget.plan.name}.`,
    );
    toast.success("Upgrade requested.");
  }

  function choosePlan(plan: Plan) {
    setCapacityNotice(null);
    setRequestMessage("");
    if (pastDue && plan.id !== currentPlanId) {
      toast.error("Update the payment method in Billing before changing plans.");
      return;
    }
    const current = activeSubscription?.planId === plan.id;
    const currentCadence = activeSubscription?.cadence ?? null;
    const targetCadence = hasBillingCadence(plan) ? cadence : null;
    if (current && !hasBillingCadence(plan)) return;
    if (current && targetCadence === currentCadence) return;

    if (!manageBilling) {
      if (plan.monthly <= (activePlan?.monthly ?? 0)) {
        toast.error("Only the workspace billing owner can downgrade the plan.");
        return;
      }
      if (!canRequest) {
        toast.error("You don't have permission to change this plan.");
        return;
      }
      openRequest(plan);
      return;
    }

    const targetIndex = planIndex(product, plan.id);
    const currentIndex = currentPlanId ? planIndex(product, currentPlanId) : 0;
    const lower =
      plan.monthly === 0 ||
      targetIndex < currentIndex ||
      (currentCadence === "annual" && targetCadence === "monthly");
    if (lower) {
      const issues = capacityIssuesForTarget(store.sim, activeOrg.id, plan.id);
      if (issues.length > 0) {
        setCapacityNotice({ plan, issues });
        return;
      }
    }
    const params = new URLSearchParams();
    params.set("plan", plan.id);
    if (targetCadence) params.set("cadence", targetCadence);
    navigate(`/${product}/checkout?${params.toString()}`);
  }

  const requestCounts = {
    contacts: activeUsage.contacts.value,
    seats: activeUsage.seats.value,
    clients: activeUsage.clients.value,
  };

  return (
    <LabPageLayout>
      <LabPage
        title="Plans & pricing"
        description={`${activeOrg.name} · ${activePlan?.name ?? "Starter"} workspace`}
        backHref={billingHref}
        backLabel="Billing"
        actions={
          <Button variant="outline" onClick={() => navigate(billingHref)}>
            Back to billing
          </Button>
        }
      >
        <div className="mx-auto max-w-[1120px] space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-medium uppercase tracking-[0.08em] text-muted-foreground">
                Payer
              </p>
              <p className="mt-0.5 text-sm font-semibold">{activeOrg.name}</p>
              <p className="text-xs text-muted-foreground">
                {activePlan?.name ?? "Starter"}
                {activeSubscription?.cadence ? ` · ${activeSubscription.cadence}` : ""}
                {activeSubscription?.status === "trialing" ? " · Trial" : ""}
                {activeSubscription?.status === "past_due" ? " · Payment attention" : ""}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div
                className="flex rounded-md border p-0.5"
                role="group"
                aria-label="Billing cadence"
              >
                {(["monthly", "annual"] as const).map((value) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setCadence(value)}
                    aria-pressed={cadence === value}
                    className={`rounded px-3 py-1.5 text-xs font-medium capitalize transition-colors ${
                      cadence === value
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
          </div>

          {pastDue ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-xs text-destructive" role="alert">
              <span className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                Payment failed for this workspace. Update the payment method in Billing before
                changing plans.
              </span>
              <Button size="sm" variant="outline" onClick={() => navigate(billingHref)}>
                Open Billing
              </Button>
            </div>
          ) : null}
          {!manageBilling && activePermissions.requestUpgrade ? (
            <p className="text-xs text-muted-foreground" role="status">
              You can request an upgrade, but only the workspace billing owner can confirm payment
              changes.
            </p>
          ) : null}
          {requestMessage ? (
            <p className="rounded-md border border-border bg-secondary/30 p-3 text-xs" role="status">
              {requestMessage}
            </p>
          ) : null}
          {existingRequest ? (
            <p className="rounded-md border border-border bg-secondary/30 p-3 text-xs" role="status">
              {existingRequest.status === "open"
                ? `Upgrade request pending: ${planMap.get(existingRequest.targetPlanId)?.name ?? existingRequest.targetPlanId} · ${existingRequest.targetCadence}.`
                : `Latest request: ${existingRequest.status}.`}
            </p>
          ) : null}

          <div
            className="grid gap-3"
            style={{ gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 230px), 1fr))" }}
          >
            {plans.map((plan) => {
              const current = activeSubscription?.planId === plan.id;
              const free = !hasBillingCadence(plan);
              const targetCadence = free ? null : cadence;
              const currentCadence = activeSubscription?.cadence ?? null;
              const isCurrentSelection = current && targetCadence === currentCadence;
              const lower =
                !current &&
                (plan.monthly === 0 ||
                  planIndex(product, plan.id) < (currentPlanId ? planIndex(product, currentPlanId) : 0) ||
                  (currentCadence === "annual" && targetCadence === "monthly"));
              const label = isCurrentSelection
                ? "Current plan"
                : current
                  ? `Switch to ${cadence}`
                  : lower
                    ? `Downgrade to ${plan.name}`
                    : current
                      ? plan.name
                      : `${currentPlanId ? "Upgrade to" : "Choose"} ${plan.name}`;
              const actionDisabled = isCurrentSelection || (pastDue && !current);
              return (
                <article
                  key={plan.id}
                  data-plan={plan.id}
                  className={`lab-card flex min-w-0 flex-col ${
                    current ? "border-[var(--brand)] ring-1 ring-[var(--brand)]" : ""
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-base font-semibold">{plan.name}</p>
                      <p className="mt-1 min-h-[36px] text-xs leading-5 text-muted-foreground">
                        {plan.description}
                      </p>
                    </div>
                    {current ? <LabPill tone="info">Current</LabPill> : null}
                  </div>
                  <PriceBlock plan={plan} cadence={cadence} />
                  <div className="mt-3 border-t pt-3">
                    <p className="flex items-start gap-2 text-xs font-medium">
                      <Check className="mt-0.5 size-3.5 shrink-0 text-[var(--success)]" aria-hidden="true" />
                      <span>
                        {product === "growth"
                          ? `${(plan.contacts ?? 0).toLocaleString("en-US")} contacts · ${plan.seats} team members`
                          : `${plan.clients ?? 0} clients · ${plan.seats} team seats`}
                      </span>
                    </p>
                    <ul className="mt-2.5 flex-1 space-y-1.5 text-xs text-muted-foreground">
                      {plan.features.map((feature) => (
                        <li key={feature} className="flex items-start gap-2">
                          <Check
                            className="mt-0.5 size-3.5 shrink-0 text-[var(--success)]"
                            aria-hidden="true"
                          />
                          <span>{feature}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <Button
                    variant={lower || current ? "outline" : "default"}
                    className="mt-4 w-full"
                    disabled={actionDisabled}
                    onClick={() => choosePlan(plan)}
                  >
                    {label}
                    {!isCurrentSelection && !actionDisabled ? (
                      <ArrowRight className="size-4" aria-hidden="true" />
                    ) : null}
                  </Button>
                  {capacityNotice?.plan.id === plan.id ? (
                    <div className="mt-3 space-y-2 rounded-md border border-amber-500/30 bg-amber-500/10 p-3 text-[11px] text-amber-900 dark:text-amber-200" role="alert">
                      <p className="font-medium">Downgrade blocked</p>
                      <ul className="space-y-1">
                        {capacityNotice.issues.map((issue) => (
                          <li key={issue.resource}>
                            {issue.label}: {issue.current} used, {issue.limit} included on {plan.name}.
                          </li>
                        ))}
                      </ul>
                      <p>
                        Free capacity before scheduling. Current usage:{" "}
                        {requestCounts.seats} members
                        {product === "growth"
                          ? `, ${requestCounts.contacts} contacts`
                          : `, ${requestCounts.clients} clients`}
                        .
                      </p>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => navigate(teamHref)}
                      >
                        Manage team
                      </Button>
                    </div>
                  ) : null}
                  {current && activeSubscription?.pendingChange?.planId === plan.id ? (
                    <p className="mt-2 text-[11px] text-muted-foreground">
                      Scheduled for {new Intl.DateTimeFormat("en-ZA", { day: "numeric", month: "short" }).format(new Date(activeSubscription.pendingChange.effectiveAt))}.
                    </p>
                  ) : null}
                </article>
              );
            })}
          </div>

          {plans.length > 0 ? (
            <details className="lab-section p-4">
              <summary className="cursor-pointer text-sm font-semibold">
                Compare all features
              </summary>
              <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[560px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b">
                      <th className="py-2 pr-3 font-medium text-muted-foreground">Feature</th>
                      {plans.map((plan) => (
                        <th key={plan.id} className="px-3 py-2 font-semibold">
                          {plan.name}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {compareGroups.map((group) => (
                      <React.Fragment key={group}>
                        <tr className="bg-secondary/30">
                          <th colSpan={plans.length + 1} className="px-3 py-1.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                            {group}
                          </th>
                        </tr>
                        {Array.from(
                          new Set(
                            plans.flatMap((plan) =>
                              planCapabilities(product, plan)
                                .filter((item) => item.group === group)
                                .map((item) => item.row.label),
                            ),
                          ),
                        ).map((label) => (
                          <tr key={label} className="border-b last:border-0">
                            <th className="py-2 pr-3 font-normal text-muted-foreground">
                              {label}
                            </th>
                            {plans.map((plan) => {
                              const capability = planCapabilities(product, plan).find(
                                (item) => item.row.label === label,
                              );
                              return (
                                <td key={plan.id} className="px-3 py-2">
                                  {capability?.row.included ? (
                                    <Check className="size-3.5 text-[var(--success)]" aria-label="Included" />
                                  ) : (
                                    <span className="text-muted-foreground/60" aria-label="Not included">
                                      —
                                    </span>
                                  )}
                                </td>
                              );
                            })}
                          </tr>
                        ))}
                      </React.Fragment>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          ) : null}

          <p className="text-[11px] text-muted-foreground">
            Example pricing and limits for this local demo. Yearly totals use exact minor-unit
            amounts; equivalent monthly display is rounded to the nearest cent.
          </p>
        </div>
      </LabPage>

      <Dialog
        open={Boolean(requestTarget)}
        onOpenChange={(open) => {
          if (!open) setRequestTarget(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Request upgrade</DialogTitle>
            <DialogDescription>
              Send a request to the workspace billing owner. Nothing is charged automatically.
            </DialogDescription>
          </DialogHeader>
          {requestTarget ? (
            <form onSubmit={submitRequest} className="space-y-4">
              <div className="rounded-md border border-border bg-secondary/30 p-3 text-xs">
                <p className="font-medium text-foreground">
                  {activeOrg.name} · {requestTarget.plan.name}
                  {requestTarget.plan.monthly > 0 ? ` · ${requestTarget.cadence}` : ""}
                </p>
                <p className="mt-1 text-muted-foreground">
                  {requestTarget.plan.monthly > 0
                    ? `${formatZar(planPriceMinor(requestTarget.plan, requestTarget.cadence))} per ${
                        requestTarget.cadence === "annual" ? "year" : "month"
                      }`
                    : "Free plan"}
                </p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="upgrade-request-reason">Reason (optional)</Label>
                <Textarea
                  id="upgrade-request-reason"
                  value={requestReason}
                  onChange={(event) => setRequestReason(event.target.value)}
                  placeholder="We need more seats for the team."
                />
              </div>
              {requestError ? (
                <p className="text-sm text-destructive" role="alert">
                  {requestError}
                </p>
              ) : null}
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setRequestTarget(null)}>
                  Cancel
                </Button>
                <Button type="submit">Send request</Button>
              </DialogFooter>
            </form>
          ) : null}
        </DialogContent>
      </Dialog>
    </LabPageLayout>
  );
}
