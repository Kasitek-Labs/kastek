import { assessAudience, isDirect, recipientKey, rulesFor } from "./delivery-audience";
import { defaultConfig, personalise, variables, type SendConfig } from "./delivery-engine";
import { whatsappTemplates } from "./editorial";
import type { LabState } from "./lab-state";
import type { MarketingDeliverable } from "./marketing-types";

export const WHATSAPP_TEMPLATE_LANGUAGES = [
  "English (ZA)",
  "isiZulu (ZA)",
  "Afrikaans (ZA)",
] as const;

export type DirectConfigWithReview = SendConfig & {
  batchReviewedKey?: string;
};

export type WhatsappTemplateButton = {
  type: "QUICK_REPLY" | "URL";
  label: string;
  url?: string;
};

export type DirectEdgeFlagCode =
  | "buyer_suppressed"
  | "opt_out_after_review"
  | "zero_eligible"
  | "template_unavailable"
  | "sender_disconnected";

export type DirectEdgeFlag = {
  code: DirectEdgeFlagCode;
  label: string;
  count?: number;
};

export type DirectPreviewOptions = {
  senderHealth?: "connected" | "expired" | "disconnected";
  templateStatus?: "APPROVED" | "PENDING" | "REJECTED" | "MISSING";
};

export const NO_SILENT_FALLBACK_POLICY =
  "No silent fallback — direct failures never switch channels.";

export function snapshotHashFor(snapshot?: readonly string[]) {
  if (!snapshot) return "unreviewed";
  const sorted = [...snapshot].sort().join("\n");
  let hash = 2166136261;
  for (let i = 0; i < sorted.length; i++) {
    hash ^= sorted.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `snap_${(hash >>> 0).toString(36)}_${snapshot.length}`;
}

export function batchReviewKey(
  item: Pick<
    MarketingDeliverable,
    "format" | "templateName" | "body" | "ctaLabel" | "recipientSegment"
  >,
  config: SendConfig,
  snapshotHash: string,
) {
  const sortedFields = Object.keys(config.fields)
    .sort()
    .map((key) => [key, config.fields[key]?.field ?? "", config.fields[key]?.fallback ?? ""]);
  return JSON.stringify([
    item.format,
    item.templateName ?? "",
    config.language ?? "",
    config.sender ?? "",
    item.body,
    item.ctaLabel ?? "",
    item.recipientSegment ?? "",
    sortedFields,
    snapshotHash,
  ]);
}

export function templateLanguagesFor(
  templateName: string | undefined,
  templates: readonly { name: string; status: string; language?: string }[],
) {
  const fromCatalog = templateName
    ? templates
        .filter((tpl) => tpl.name === templateName && tpl.status === "APPROVED" && tpl.language)
        .map((tpl) => tpl.language as string)
    : [];
  return Array.from(new Set([...fromCatalog, ...WHATSAPP_TEMPLATE_LANGUAGES]));
}

export function whatsappTemplateButtons(
  item: Pick<MarketingDeliverable, "templateName" | "ctaLabel" | "destinationUrl" | "body">,
): WhatsappTemplateButton[] {
  const buttons: WhatsappTemplateButton[] = [];
  const url = item.destinationUrl?.trim();
  const cta = item.ctaLabel?.trim();
  if (url || cta) {
    buttons.push({
      type: url ? "URL" : "QUICK_REPLY",
      label: cta || "View details",
      ...(url ? { url } : {}),
    });
  } else {
    buttons.push({ type: "QUICK_REPLY", label: "View details" });
  }
  const replyMatch = item.body.match(/\bReply\s+([A-Z]{2,12})\b/);
  buttons.push({
    type: "QUICK_REPLY",
    label: replyMatch ? `Reply ${replyMatch[1]}` : "Reply",
  });
  return buttons;
}

function resolveSenderHealth(
  state: LabState,
  channel: "whatsapp" | "email",
  override?: DirectPreviewOptions["senderHealth"],
): "connected" | "expired" | "disconnected" {
  if (override) return override;
  const conn = state.connections?.find((c) => c.format === channel);
  if (conn && conn.status !== "connected") return conn.status;
  if (state.offline?.includes(channel)) return "disconnected";
  return "connected";
}

function resolveTemplateStatus(
  state: LabState,
  item: MarketingDeliverable,
  channel: "whatsapp" | "email",
  override?: DirectPreviewOptions["templateStatus"],
): "APPROVED" | "PENDING" | "REJECTED" | "MISSING" {
  if (channel !== "whatsapp") return "APPROVED";
  if (override) return override;
  const name = item.templateName?.trim();
  if (!name) return "MISSING";
  const matches = (state.templates ?? []).filter((tpl) => tpl.name === name);
  if (matches.some((tpl) => tpl.status === "APPROVED")) return "APPROVED";
  if (matches.some((tpl) => tpl.status === "REJECTED")) return "REJECTED";
  if (matches.some((tpl) => tpl.status === "PENDING")) return "PENDING";
  if (whatsappTemplates.includes(name)) return "APPROVED";
  return "MISSING";
}

export function directPreview(
  state: LabState,
  item: MarketingDeliverable,
  config: SendConfig = defaultConfig(),
  options?: DirectPreviewOptions,
) {
  if (!isDirect(item.format)) return undefined;
  const rules = rulesFor(state, item.campaignId);
  const channel = item.format;
  const snapshot = rules.review?.[channel];
  const snapshotSet = snapshot ? new Set(snapshot) : undefined;
  const snapshotHash = snapshotHashFor(snapshot);
  const rows = assessAudience(state, item.campaignId, channel, rules, item);
  const reasons = new Map<string, number>();
  const samples = [];
  const missing = new Set<string>();
  const optedOutAfterReview: string[] = [];
  let buyerSuppressedCount = 0;

  for (const row of rows) {
    const key = recipientKey(row.contact, channel);
    if (snapshotSet?.has(key) && row.reason === "No consent") {
      optedOutAfterReview.push(row.contact.name);
    }
    if (row.reason === "Buyer suppressed") {
      buyerSuppressedCount += 1;
    }
    const reason =
      row.reason || (snapshotSet && !snapshotSet.has(key) ? "Needs audience review" : "");
    if (reason) {
      reasons.set(reason, (reasons.get(reason) ?? 0) + 1);
      continue;
    }
    const body = personalise(item, config, row.contact);
    for (const keyName of variables({ ...item, body })) missing.add(keyName);
    samples.push({ id: row.contact.id, name: row.contact.name, body });
  }

  const senderHealth = resolveSenderHealth(state, channel, options?.senderHealth);
  const templateStatus = resolveTemplateStatus(state, item, channel, options?.templateStatus);
  const edgeFlags: DirectEdgeFlag[] = [];
  const blockedReasons: string[] = [];

  if (senderHealth !== "connected") {
    const label = "Sender disconnected — scheduling blocked";
    edgeFlags.push({ code: "sender_disconnected", label });
    blockedReasons.push(label);
  }
  if (channel === "whatsapp" && templateStatus !== "APPROVED") {
    const label = "Template unavailable — scheduling blocked";
    edgeFlags.push({ code: "template_unavailable", label });
    blockedReasons.push(label);
  }
  if (buyerSuppressedCount > 0) {
    edgeFlags.push({
      code: "buyer_suppressed",
      label: "Buyer suppressed",
      count: buyerSuppressedCount,
    });
  }
  if (optedOutAfterReview.length > 0) {
    edgeFlags.push({
      code: "opt_out_after_review",
      label: "Opted out after review",
      count: optedOutAfterReview.length,
    });
  }
  if (samples.length === 0) {
    const label = "No eligible recipients — scheduling blocked";
    edgeFlags.push({ code: "zero_eligible", label, count: 0 });
    blockedReasons.push(label);
  }

  return {
    samples,
    missing: [...missing],
    reasons,
    total: rows.length,
    reviewed: !!snapshot,
    snapshotHash,
    optedOutAfterReview,
    edgeFlags,
    blockedReasons,
    blockedReason: blockedReasons[0],
    senderHealth,
    templateStatus,
    fallbackChannel: null as null,
    fallbackPolicy: NO_SILENT_FALLBACK_POLICY,
  };
}
