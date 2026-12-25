"use client";

import { useEffect, useState, type FormEvent } from "react";
import { CreditCard, Loader2, Trash2 } from "lucide-react";
import { ProtectedRoute } from "@/lib/auth";
import { Layout } from "@/components/layout";
import { tenantFetch } from "@/lib/api";
import { TENANT_ROUTE_ACCESS } from "@/lib/tenant-access";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const CONSOLE_BILLING_URL = `${import.meta.env.VITE_CONSOLE_URL ?? "https://console.kasitek.co.za"}/#subscriptions`;

type Invoice = {
  invoiceNumber: string;
  status: string;
  currency: string;
  totalMinor: string;
  taxMinor?: string;
  taxRateBps?: number;
  taxInclusive?: boolean;
  issuedAt: string;
  paidAt: string | null;
  planKey: string | null;
};

type SpendCap = {
  id: string;
  product: string;
  workspaceId: string | null;
  monthlyLimitMicroUsd: string;
  active: boolean;
};

type Billing = {
  configured: boolean;
  snapshot?: {
    tenantId?: string;
    plan?: { key: string; name: string; version: number } | null;
    limits?: Record<string, number | string | null>;
  } | null;
  account: {
    account?: { currency?: string; billing_email?: string };
    subscriptions?: Array<{
      id: string;
      product: string;
      planKey: string;
      planName: string;
      status: string;
      currentPeriodEnd: string | null;
      cancelAtPeriodEnd: boolean;
      scheduledPlanKey?: string | null;
      scheduledPlanName?: string | null;
    }>;
    credits?: { balance: string; reserved: string; available: string };
    invoices?: Invoice[];
    issues?: Array<{ id: string; issueType: string; status: string }>;
  } | null;
  invoices: Invoice[];
  spendCaps?: SpendCap[];
};

function money(amountMinor: string | number | null, currency: string) {
  if (amountMinor === null) return "—";
  return new Intl.NumberFormat("en-ZA", {
    style: "currency",
    currency,
    maximumFractionDigits: 2,
  }).format(Number(amountMinor) / 100);
}

function usd(microUsd: string | null | undefined) {
  if (microUsd == null) return "—";
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number(microUsd) / 1_000_000);
}

function date(value: string | null) {
  return value
    ? new Date(value).toLocaleDateString("en-ZA", { dateStyle: "medium" })
    : "—";
}

export default function Billing() {
  const [data, setData] = useState<Billing | null>(null);
  const [error, setError] = useState("");
  const [capInput, setCapInput] = useState("");
  const [capBusy, setCapBusy] = useState(false);

  async function load() {
    const result = await tenantFetch<Billing>("/api/billing");
    setData(result);
    const currentWorkspaceId = result.snapshot?.tenantId ?? null;
    const match = (result.spendCaps ?? []).find(
      (cap) => cap.product === "agency" && cap.workspaceId === currentWorkspaceId,
    );
    setCapInput(
      match ? (Number(match.monthlyLimitMicroUsd) / 1_000_000).toFixed(2) : "",
    );
  }

  useEffect(() => {
    let active = true;
    void tenantFetch<Billing>("/api/billing")
      .then((result) => {
        if (!active) return;
        setData(result);
        const currentWorkspaceId = result.snapshot?.tenantId ?? null;
        const match = (result.spendCaps ?? []).find(
          (cap) => cap.product === "agency" && cap.workspaceId === currentWorkspaceId,
        );
        setCapInput(
          match ? (Number(match.monthlyLimitMicroUsd) / 1_000_000).toFixed(2) : "",
        );
      })
      .catch((cause) => {
        if (active)
          setError(
            cause instanceof Error ? cause.message : "Billing could not be loaded",
          );
      });
    return () => {
      active = false;
    };
  }, []);

  async function saveSpendCap(event: FormEvent) {
    event.preventDefault();
    const parsed = Number(capInput);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setError("Enter a positive monthly USD limit.");
      return;
    }
    setCapBusy(true);
    setError("");
    try {
      await tenantFetch("/api/billing/spend-caps", {
        method: "PUT",
        body: JSON.stringify({
          workspaceId: data?.snapshot?.tenantId,
          monthlyLimitMicroUsd: String(Math.round(parsed * 1_000_000)),
          active: true,
        }),
      });
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Spend cap could not be saved");
    } finally {
      setCapBusy(false);
    }
  }

  async function removeSpendCap(id: string) {
    setCapBusy(true);
    setError("");
    try {
      await tenantFetch(`/api/billing/spend-caps/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Spend cap could not be removed");
    } finally {
      setCapBusy(false);
    }
  }

  const account = data?.account;
  const subscription =
    account?.subscriptions?.find((item) => item.product === "kasitek") ??
    account?.subscriptions?.[0];
  const invoices = data?.invoices ?? account?.invoices ?? [];
  const spendCaps = data?.spendCaps ?? [];
  const workspaceLimit = data?.snapshot?.limits?.["limit.agency_workspaces"];

  return (
    <ProtectedRoute allowedRoles={TENANT_ROUTE_ACCESS.billing}>
      <Layout>
        <div className="animate-in fade-in space-y-6 p-6 duration-500 sm:p-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <CreditCard className="size-5 text-primary" />
              <h1 className="text-2xl font-semibold tracking-tight">Billing</h1>
            </div>
            <Button asChild variant="outline" size="sm">
              <a href={CONSOLE_BILLING_URL} target="_blank" rel="noreferrer">
                Manage plan →
              </a>
            </Button>
          </div>

          {error ? <p className="text-sm text-destructive">{error}</p> : null}
          {!data && !error ? (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" /> Loading billing…
            </p>
          ) : null}
          {data && !data.configured ? (
            <Card>
              <CardContent className="p-6 text-sm text-muted-foreground">
                Billing is not configured.
              </CardContent>
            </Card>
          ) : null}

          {data?.configured ? (
            <>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <Card>
                  <CardHeader className="pb-2">
                    <CardDescription>KasiTek plan</CardDescription>
                    <CardTitle className="text-lg">
                      {subscription?.planName ?? data.snapshot?.plan?.name ?? "Free"}
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    {subscription ? (
                      <Badge variant="secondary" className="capitalize">
                        {subscription.status.replaceAll("_", " ")}
                      </Badge>
                    ) : null}
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="pb-2">
                    <CardDescription>Renewal</CardDescription>
                    <CardTitle className="text-lg">
                      {subscription?.scheduledPlanName
                        ? `Moves to ${subscription.scheduledPlanName}`
                        : subscription?.cancelAtPeriodEnd
                          ? `Ends ${date(subscription.currentPeriodEnd)}`
                          : date(subscription?.currentPeriodEnd ?? null)}
                    </CardTitle>
                  </CardHeader>
                  {subscription?.scheduledPlanName && subscription.currentPeriodEnd ? (
                    <CardContent className="pt-0 text-xs text-muted-foreground">
                      Effective {date(subscription.currentPeriodEnd)}
                    </CardContent>
                  ) : null}
                </Card>
                <Card>
                  <CardHeader className="pb-2">
                    <CardDescription>Shared AI wallet</CardDescription>
                    <CardTitle className="text-lg">
                      {usd(account?.credits?.available)}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="pt-0 text-xs text-muted-foreground">
                    {usd(account?.credits?.reserved)} reserved
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="pb-2">
                    <CardDescription>Client workspace limit</CardDescription>
                    <CardTitle className="text-lg">
                      {workspaceLimit != null ? Number(workspaceLimit).toLocaleString() : "—"}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="pt-0 text-xs text-muted-foreground">
                    Client portal users don't use org seats
                  </CardContent>
                </Card>
              </div>

              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Client workspace AI spend cap</CardTitle>
                  <CardDescription>
                    Optional monthly cap protecting your organisation's shared AI wallet from runaway spend in this client workspace.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <form className="flex flex-wrap items-end gap-3" onSubmit={(event) => void saveSpendCap(event)}>
                    <label className="space-y-1 text-sm">
                      <span className="text-xs text-muted-foreground">Monthly cap (USD)</span>
                      <Input
                        type="number"
                        min="0.01"
                        step="0.01"
                        placeholder="e.g. 25.00"
                        value={capInput}
                        disabled={capBusy}
                        onChange={(event) => setCapInput(event.target.value)}
                        className="w-44"
                      />
                    </label>
                    <Button type="submit" size="sm" disabled={capBusy}>
                      {capBusy ? "Saving…" : "Save cap"}
                    </Button>
                  </form>
                  {spendCaps.length ? (
                    <div className="divide-y divide-border rounded-md border border-border">
                      {spendCaps.map((cap) => (
                        <div key={cap.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                          <div>
                            <p className="font-medium">
                              {cap.workspaceId ?? "All Vessel workspaces"}
                            </p>
                            <p className="text-xs text-muted-foreground">
                              {usd(cap.monthlyLimitMicroUsd)} / month · {cap.active ? "Active" : "Paused"}
                            </p>
                          </div>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            aria-label="Remove spend cap"
                            disabled={capBusy}
                            onClick={() => void removeSpendCap(cap.id)}
                          >
                            <Trash2 className="size-4" />
                          </Button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground">No spend caps configured yet.</p>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Invoices</CardTitle>
                  <CardDescription>Your billing documents.</CardDescription>
                </CardHeader>
                <CardContent className="p-0">
                  {invoices.length ? (
                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[560px] text-left text-sm">
                        <thead className="border-b border-border text-xs text-muted-foreground">
                          <tr>
                            <th className="px-6 py-2 font-medium">Invoice</th>
                            <th className="px-6 py-2 font-medium">Issued</th>
                            <th className="px-6 py-2 text-right font-medium">Total</th>
                            <th className="px-6 py-2 text-right font-medium">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                          {invoices.map((invoice) => (
                            <tr key={invoice.invoiceNumber}>
                              <td className="px-6 py-3 font-mono text-xs">
                                {invoice.invoiceNumber}
                              </td>
                              <td className="px-6 py-3 text-muted-foreground">
                                {date(invoice.issuedAt)}
                              </td>
                              <td className="px-6 py-3 text-right">
                                {money(invoice.totalMinor, invoice.currency)}
                                {(invoice.taxRateBps ?? 0) > 0 && invoice.taxMinor ? (
                                  <span className="block text-xs text-muted-foreground">
                                    incl. {money(invoice.taxMinor, invoice.currency)} VAT
                                  </span>
                                ) : null}
                              </td>
                              <td className="px-6 py-3 text-right capitalize text-muted-foreground">
                                {invoice.status.replaceAll("_", " ")}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <p className="px-6 py-4 text-sm text-muted-foreground">
                      No invoices yet
                    </p>
                  )}
                </CardContent>
              </Card>

              {account?.issues?.length ? (
                <p className="text-sm text-amber-600">
                  {account.issues.length} billing issue
                  {account.issues.length === 1 ? "" : "s"} need attention.
                </p>
              ) : null}
            </>
          ) : null}
        </div>
      </Layout>
    </ProtectedRoute>
  );
}
