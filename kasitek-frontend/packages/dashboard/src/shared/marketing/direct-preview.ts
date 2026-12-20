import { assessAudience, isDirect, recipientKey, rulesFor } from "./delivery-audience";
import { defaultConfig, personalise, variables, type SendConfig } from "./delivery-engine";
import type { LabState } from "./lab-state";
import type { MarketingDeliverable } from "./marketing-types";

export function directPreview(state: LabState, item: MarketingDeliverable, config: SendConfig = defaultConfig()) {
  if (!isDirect(item.format)) return undefined;
  const rules = rulesFor(state, item.campaignId);
  const channel = item.format;
  const snapshot = rules.review?.[channel];
  const rows = assessAudience(state, item.campaignId, channel, rules, item);
  const reasons = new Map<string, number>();
  const samples = [];
  const missing = new Set<string>();
  for (const row of rows) {
    const reason = row.reason || (snapshot && !snapshot.includes(recipientKey(row.contact, channel))
      ? "Needs audience review" : "");
    if (reason) {
      reasons.set(reason, (reasons.get(reason) ?? 0) + 1);
      continue;
    }
    const body = personalise(item, config, row.contact);
    for (const key of variables({ ...item, body })) missing.add(key);
    samples.push({ id: row.contact.id, name: row.contact.name, body });
  }
  return { samples, missing: [...missing], reasons, total: rows.length, reviewed: !!snapshot };
}
