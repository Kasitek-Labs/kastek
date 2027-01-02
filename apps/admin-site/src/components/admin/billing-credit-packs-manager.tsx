"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { buttonClassName } from "@/components/ui/button";
import ConfirmModal from "@/components/admin/confirm-modal";
import { Checkbox } from "@/components/ui/checkbox";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

export type AdminCreditPack = {
  key: string;
  product: string;
  name: string;
  description: string | null;
  currency: string;
  amountMinor: string;
  taxInclusive: boolean;
  taxRateBps: number;
  grossAmountMinor: string;
  creditsMicroUsd: string;
  expiresInDays: number | null;
  displayOrder: number;
  active: boolean;
};

async function mutate(path: string, method: string, body?: unknown) {
  const response = await fetch(path, {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(
      typeof payload?.error === "string" ? payload.error : "Credit pack request failed",
    );
  }
  return payload;
}

function money(amountMinor: string, currency: string) {
  return new Intl.NumberFormat("en-ZA", {
    style: "currency",
    currency,
    maximumFractionDigits: 2,
  }).format(Number(amountMinor) / 100);
}

function usd(microUsd: string) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number(microUsd) / 1_000_000);
}

export function BillingCreditPacksManager({
  packs,
}: {
  packs: AdminCreditPack[];
}) {
  const router = useRouter();
  const [editing, setEditing] = useState<AdminCreditPack | null>(null);
  const [retirePack, setRetirePack] = useState<AdminCreditPack | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const key = String(data.get("key") ?? "").trim();
    const payload = {
      ...(editing ? {} : { key, product: String(data.get("product") ?? "kasitek").trim() || "kasitek" }),
      name: String(data.get("name") ?? "").trim(),
      description: String(data.get("description") ?? "").trim() || null,
      currency: String(data.get("currency") ?? "ZAR").trim().toUpperCase(),
      amountMinor: String(Math.round(Number(data.get("amount")) * 100)),
      creditsMicroUsd: String(Math.round(Number(data.get("credits")) * 1_000_000)),
      taxRateBps: Math.round(Number(data.get("taxRateBps") ?? 0)),
      taxInclusive: data.get("taxInclusive") === "on",
      displayOrder: Number(data.get("displayOrder") ?? 0),
      active: data.get("active") === "on",
    };

    setSaving(true);
    setError("");
    try {
      if (editing) {
        await mutate(`/api/billing/credit-packs/${encodeURIComponent(editing.key)}`, "PUT", payload);
      } else {
        await mutate("/api/billing/credit-packs", "POST", payload);
        form.reset();
      }
      setEditing(null);
      router.refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save credit pack");
    } finally {
      setSaving(false);
    }
  }

  async function deactivate(packKey: string) {
    setRetirePack(null);
    setSaving(true);
    setError("");
    try {
      await mutate(`/api/billing/credit-packs/${encodeURIComponent(packKey)}`, "DELETE");
      if (editing?.key === packKey) setEditing(null);
      router.refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not deactivate credit pack");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="space-y-4">
      {error ? (
        <p role="alert" className="rounded-md border border-status-danger/25 bg-status-danger-soft p-3 text-sm text-status-danger">
          {error}
        </p>
      ) : null}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        <div className="v-card p-[var(--density-card-padding)]">
          <h2 className="text-base font-semibold tracking-[-0.01em] text-foreground">Credit packs</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            One-time non-expiring AI wallet top-up packs ({packs.length} total).
          </p>
          <div className="mt-4 divide-y divide-line rounded-lg border border-line px-3">
            {packs.map((pack) => (
              <div key={pack.key} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                <button
                  type="button"
                  onClick={() => setEditing(pack)}
                  className="text-left hover:text-foreground"
                >
                  <p className="font-medium text-foreground">{pack.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {pack.key} · {usd(pack.creditsMicroUsd)} · order {pack.displayOrder}
                  </p>
                </button>
                <div className="flex items-center gap-2">
                  <span className="font-medium text-foreground">
                    {money(pack.grossAmountMinor, pack.currency)}
                  </span>
                  <Badge variant={pack.active ? "success" : "secondary"}>
                    {pack.active ? "active" : "inactive"}
                  </Badge>
                  {pack.active ? (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => setRetirePack(pack)}
                      className={buttonClassName({ variant: "ghost", size: "sm" })}
                    >
                      Retire
                    </button>
                  ) : null}
                </div>
              </div>
            ))}
            {!packs.length ? <p className="py-6 text-sm text-muted-foreground">No credit packs yet</p> : null}
          </div>
        </div>

        <form
          key={editing?.key ?? "new-pack"}
          className="v-card space-y-3 p-[var(--density-card-padding)]"
          onSubmit={(event) => void submit(event)}
        >
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-base font-semibold tracking-[-0.01em] text-foreground">
              {editing ? `Edit ${editing.key}` : "New credit pack"}
            </h2>
            {editing ? (
              <button
                type="button"
                onClick={() => setEditing(null)}
                className={buttonClassName({ variant: "ghost", size: "sm" })}
              >
                New
              </button>
            ) : null}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField id="pack-key" label="Key" required>
              <Input
                id="pack-key"
                name="key"
                defaultValue={editing?.key ?? ""}
                readOnly={Boolean(editing)}
                placeholder="kasitek-credits-200usd"
                required
              />
            </FormField>
            <FormField id="pack-product" label="Product">
              <Input
                id="pack-product"
                name="product"
                defaultValue={editing?.product ?? "kasitek"}
                readOnly={Boolean(editing)}
              />
            </FormField>
            <FormField id="pack-name" label="Name" required>
              <Input
                id="pack-name"
                name="name"
                defaultValue={editing?.name ?? ""}
                placeholder="$200 AI credits"
                required
              />
            </FormField>
            <FormField id="pack-currency" label="Currency" required>
              <Input
                id="pack-currency"
                name="currency"
                defaultValue={editing?.currency ?? "ZAR"}
                maxLength={3}
                required
              />
            </FormField>
            <FormField id="pack-amount" label="Price (major units)" required>
              <Input
                id="pack-amount"
                name="amount"
                type="number"
                min="0.01"
                step="0.01"
                defaultValue={editing ? (Number(editing.amountMinor) / 100).toFixed(2) : ""}
                required
              />
            </FormField>
            <FormField id="pack-credits" label="Wallet credits (USD)" required>
              <Input
                id="pack-credits"
                name="credits"
                type="number"
                min="0.01"
                step="0.01"
                defaultValue={editing ? (Number(editing.creditsMicroUsd) / 1_000_000).toFixed(2) : ""}
                required
              />
            </FormField>
            <FormField id="pack-tax-rate" label="VAT rate (bps)">
              <Input
                id="pack-tax-rate"
                name="taxRateBps"
                type="number"
                min="0"
                max="10000"
                defaultValue={editing?.taxRateBps ?? 0}
              />
            </FormField>
            <FormField id="pack-order" label="Display order">
              <Input
                id="pack-order"
                name="displayOrder"
                type="number"
                defaultValue={editing?.displayOrder ?? 10}
              />
            </FormField>
            <div className="sm:col-span-2">
              <FormField id="pack-description" label="Description">
                <Textarea id="pack-description" name="description" defaultValue={editing?.description ?? ""} />
              </FormField>
            </div>
            <label className="flex items-center gap-2 text-sm text-muted-foreground">
              <Checkbox name="taxInclusive" defaultChecked={editing?.taxInclusive ?? false} /> Price includes VAT
            </label>
            <label className="flex items-center gap-2 text-sm text-muted-foreground">
              <Checkbox name="active" defaultChecked={editing?.active ?? true} /> Active
            </label>
          </div>
          <button type="submit" disabled={saving} className={buttonClassName({ size: "sm" })}>
            {saving ? "Saving..." : editing ? "Save pack" : "Create pack"}
          </button>
        </form>
      </div>
      <ConfirmModal
        open={Boolean(retirePack)}
        title="Retire this credit pack?"
        message="New checkouts will no longer use this pack. Existing credits and history stay intact."
        confirmLabel="Retire"
        loadingLabel="Retiring..."
        loading={saving}
        confirmVariant="destructive"
        onConfirm={() => { if (retirePack) void deactivate(retirePack.key); }}
        onCancel={() => { if (!saving) setRetirePack(null); }}
      />
    </section>
  );
}
