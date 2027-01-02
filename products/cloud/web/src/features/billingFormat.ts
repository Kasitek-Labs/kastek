import type {
  BillingInvoiceSummary,
  CloudBillingOverview,
} from "@kasitek-labs/contracts";
import type { Tone } from "@/nexus-ui";

export interface UsageBreakdown {
  models: string;
  search: string;
  other: string;
  total: string;
  operations: number;
}

export interface LedgerEntryView {
  id: string;
  type: string;
  amount: string;
  balanceAfter: string;
  reference: string | null;
  createdAt: string | null;
}

export function formatCredits(value: string | null | undefined): string {
  if (value == null) return "—";
  try {
    const micro = BigInt(value);
    const negative = micro < 0n;
    const absolute = negative ? -micro : micro;
    const cents = (absolute + 5_000n) / 10_000n;
    const whole = cents / 100n;
    const fraction = (cents % 100n).toString().padStart(2, "0");
    return `${negative ? "−" : ""}$${whole.toString()}.${fraction}`;
  } catch {
    return "—";
  }
}

export function formatSignedCredits(value: string): string {
  try {
    const micro = BigInt(value);
    if (micro < 0n) return `−${formatCredits((-micro).toString())}`;
    return `+${formatCredits(micro.toString())}`;
  } catch {
    return "—";
  }
}

export function formatZarMinor(value: string | null | undefined): string {
  if (value == null) return "—";
  try {
    const minor = BigInt(value);
    const negative = minor < 0n;
    const absolute = negative ? -minor : minor;
    const whole = absolute / 100n;
    const cents = (absolute % 100n).toString().padStart(2, "0");
    return `${negative ? "−" : ""}R${whole.toString()}.${cents}`;
  } catch {
    return "—";
  }
}

export function formatPercent(bps: number): string {
  const whole = Math.trunc(bps / 100);
  const rem = bps % 100;
  return rem === 0 ? `${whole}%` : `${(bps / 100).toFixed(2)}%`;
}

function addMicro(left: string, right: string): string {
  try {
    return (BigInt(left) + BigInt(right)).toString();
  } catch {
    return left;
  }
}

export function accessLabel(access: CloudBillingOverview["access"]): string {
  switch (access) {
    case "active":
      return "Active";
    case "trialing":
      return "Trial";
    case "grace":
      return "Grace period";
    case "read_only":
      return "Read only";
    default:
      return "Inactive";
  }
}

export function canBuyCreditTopups(
  overview:
    | Pick<CloudBillingOverview, "features" | "access">
    | null
    | undefined,
): boolean {
  const access = overview?.access;
  if (access !== "active" && access !== "trialing" && access !== "grace") return false;
  const features = overview?.features as unknown;
  if (typeof features !== "object" || features === null || Array.isArray(features)) {
    return false;
  }
  return (features as Record<string, unknown>)["platform.feature.credit_topups"] === true;
}

export function accessTone(access: CloudBillingOverview["access"]): Tone {
  switch (access) {
    case "active":
      return "success";
    case "trialing":
      return "info";
    case "grace":
      return "warning";
    default:
      return "neutral";
  }
}

export function invoiceStatusTone(status: BillingInvoiceSummary["status"]): Tone {
  switch (status) {
    case "paid":
      return "success";
    case "open":
    case "draft":
      return "warning";
    case "refunded":
      return "info";
    case "partially_refunded":
    case "void":
      return "neutral";
  }
}

export function ledgerTypeLabel(type: string): string {
  switch (type) {
    case "grant":
      return "Credit added";
    case "debit":
      return "Usage";
    case "refund":
      return "Refund";
    case "expiry":
      return "Expired";
    case "release":
      return "Released";
    case "adjustment":
      return "Adjustment";
    default:
      return type;
  }
}

export function readBreakdown(overview: CloudBillingOverview): UsageBreakdown {
  const usage = overview.usage as
    | {
        creditsUsed?: unknown;
        breakdown?: unknown;
      }
    | null;
  const entries = Array.isArray(usage?.breakdown)
    ? (usage!.breakdown as unknown[])
    : [];
  let models = "0";
  let search = "0";
  let other = "0";
  let operations = 0;
  for (const raw of entries) {
    if (!raw || typeof raw !== "object") continue;
    const entry = raw as Record<string, unknown>;
    const key = typeof entry.meterKey === "string" ? entry.meterKey : "";
    const used = typeof entry.creditsUsed === "string" ? entry.creditsUsed : "0";
    if (key === "agent_ai_cost") models = used;
    else if (key === "agent_web_search_cost") search = used;
    else other = addMicro(other, used);
    if (typeof entry.operations === "string") {
      const parsed = Number(entry.operations);
      if (Number.isFinite(parsed)) operations += parsed;
    }
  }
  const total =
    typeof usage?.creditsUsed === "string"
      ? usage.creditsUsed
      : addMicro(addMicro(models, search), other);
  return { models, search, other, total, operations };
}

export function readLedger(overview: CloudBillingOverview): LedgerEntryView[] {
  const result: LedgerEntryView[] = [];
  for (const raw of overview.ledger) {
    if (!raw || typeof raw !== "object") continue;
    const entry = raw as Record<string, unknown>;
    const id = typeof entry.id === "string" ? entry.id : "";
    const type = typeof entry.type === "string" ? entry.type : "";
    const amount = typeof entry.amount === "string" ? entry.amount : "0";
    if (!id || !type) continue;
    result.push({
      id,
      type,
      amount,
      balanceAfter: typeof entry.balanceAfter === "string" ? entry.balanceAfter : "0",
      reference: typeof entry.reference === "string" ? entry.reference : null,
      createdAt: typeof entry.createdAt === "string" ? entry.createdAt : null,
    });
  }
  return result;
}

export function usageMetricLabel(metric: string): string {
  return metric
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}
