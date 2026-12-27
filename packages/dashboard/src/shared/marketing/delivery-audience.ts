import type { LabState } from "./lab-state";
import type { MarketingDeliverable } from "./marketing-types";
import { segmentMembers } from "./segments";

export interface DemoRecipient {
  id: string;
  name: string;
  phone: string;
  email: string;
  consent: boolean;
  tags: string[];
  city: string;
  stage: string;
  booked: boolean;
  purchased: boolean;
  cooldownUntil?: number;
  excluded?: boolean;
}

export function seedRecipients(): DemoRecipient[] {
  return [
    "Ama",
    "Sizwe",
    "Katie",
    "Bo",
    "Nadia",
    "Fikile",
    "Kwame",
    "Daniel",
    "Emma",
    "Lesego",
    "Busi",
    "Eli",
  ].map((name, i) => ({
    id: "demo-" + i,
    name,
    email: name.toLowerCase() + "@example.test",
    phone: i === 8 ? "" : "+270000000" + String(i === 11 ? 1 : i).padStart(2, "0"),
    consent: i !== 4,
    tags: ["Newsletter", ...(i % 2 ? ["VIP"] : ["Waitlist"]), ...(i % 3 ? [] : ["Refill"])],
    city: ["Johannesburg", "Cape Town", "Durban"][i % 3],
    stage: i % 2 ? "Customer" : "Lead",
    booked: i === 2,
    purchased: i === 3 || i === 5,
  }));
}

export type DirectChannel = "whatsapp" | "email";
export function isDirect(format: string): format is DirectChannel {
  return format === "whatsapp" || format === "email";
}
export type AudienceRules = {
  include: string[];
  exclude: string[];
  ids?: string[];
  segmentIds?: string[];
  omitted: string[];
  dynamicGrowth?: boolean;
  review?: { at: number; whatsapp: string[]; email: string[] };
};
export function defaultRules(): AudienceRules {
  return { include: [], exclude: ["Booked"], omitted: [], dynamicGrowth: false };
}
export const scopeKey = (campaignId?: string | null) => campaignId || "standalone";
export function rulesFor(s: LabState, campaignId?: string | null) {
  return s.delivery.audiences[scopeKey(campaignId)] ?? defaultRules();
}

export function address(c: DemoRecipient, channel: DirectChannel) {
  return channel === "email" ? c.email.trim().toLowerCase() : c.phone.replace(/[ ().-]/g, "");
}
export function validAddress(value: string, channel: DirectChannel) {
  return channel === "email"
    ? /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
    : /^\+?[0-9]{9,15}$/.test(value);
}
export function recipientKey(c: DemoRecipient, channel: DirectChannel) {
  return c.id + "|" + address(c, channel);
}

export function attributes(s: LabState, c: DemoRecipient) {
  const outcomes = s.outcomes.filter((o) => o.contactId === c.id);
  const received = s.delivery.attempts.some(
    (a) => a.contactId === c.id && a.status === "delivered",
  );
  return [
    ...c.tags.map((tag) => "List · " + tag),
    "City · " + c.city,
    "Stage · " + c.stage,
    c.purchased || outcomes.some((o) => o.kind === "purchase") ? "Purchased" : "No purchase",
    c.booked || outcomes.some((o) => o.kind === "booking") ? "Booked" : "No booking",
    received ? "Previous recipients" : "Never contacted",
  ];
}

export function assessAudience(
  s: LabState,
  campaignId: string | undefined | null,
  channel: DirectChannel,
  rules = rulesFor(s, campaignId),
  item?: MarketingDeliverable,
) {
  const campaign = s.campaigns.find((c) => c.id === campaignId);
  const segmentIds = new Set<string>();
  if (!rules.ids && rules.segmentIds?.length) {
    for (const segmentId of rules.segmentIds) {
      const segment = s.segments.find((item) => item.id === segmentId);
      if (!segment) continue;
      for (const member of segmentMembers(s, segment)) segmentIds.add(member.id);
    }
  }
  const seen = new Set<string>();
  const selected = [];
  for (const contact of s.delivery.contacts) {
    if (!rules.ids && rules.segmentIds?.length && !segmentIds.has(contact.id)) continue;
    const labels = attributes(s, contact);
    if (rules.ids && !rules.ids.includes(contact.id)) continue;
    if (rules.include.length && !rules.include.some((key) => labels.includes(key))) continue;
    const destination = address(contact, channel);
    const excluded = rules.exclude.find((key) => labels.includes(key));
    const reason = rules.omitted.includes(contact.id)
      ? "Manually excluded"
      : contact.excluded
        ? "Excluded"
      : !contact.consent
        ? "No consent"
        : !validAddress(destination, channel)
          ? "Invalid address"
          : excluded
            ? "Excluded · " + excluded
            : (contact.cooldownUntil ?? 0) > s.now
              ? "Cooldown"
              : (campaign?.suppressRecentBuyers || item?.suppressBuyers) &&
                  labels.includes("Purchased")
                ? "Buyer suppressed"
                : seen.has(destination)
                  ? "Duplicate address"
                  : "";
    if (!reason) seen.add(destination);
    selected.push({ contact, destination, reason });
  }
  return selected;
}

export function reviewedAudience(
  s: LabState,
  campaignId: string | undefined,
  rules: AudienceRules,
): AudienceRules {
  const snapshot = (channel: DirectChannel) =>
    assessAudience(s, campaignId, channel, rules)
      .filter((row) => !row.reason)
      .map((row) => recipientKey(row.contact, channel));
  return {
    ...rules,
    review: { at: s.now, whatsapp: snapshot("whatsapp"), email: snapshot("email") },
  };
}

// Deliberately small, header-mapped CSV for the local simulator.
export function importRecipients(csv: string, existing: DemoRecipient[]) {
  if (csv.length > 64000) throw Error("Import up to 64 KB at once.");
  const [header, ...lines] = csv.trim().split(/\r?\n/);
  const keys = header.split(",").map((s) => s.trim().toLowerCase());
  if (
    !keys.includes("name") ||
    !keys.some((k) => k === "email" || k === "phone") ||
    new Set(keys).size !== keys.length
  )
    throw Error("Include a name and email or phone header. Use each header once.");
  if (!lines.length || lines.length > 250) throw Error("Add 1–250 rows.");
  const contacts: DemoRecipient[] = [];
  for (const [index, line] of lines.entries()) {
    const values = line.split(",").map((value) => value.trim());
    if (values.length !== keys.length || line.includes('"'))
      throw Error(
        "Check columns on row " + (index + 2) + ". Use plain values without commas or quotes.",
      );
    const field = (key: string) => values[keys.indexOf(key)] || "";
    const contact: DemoRecipient = {
      id: crypto.randomUUID(),
      name: field("name"),
      phone: field("phone"),
      email: field("email"),
      city: field("city") || "Unknown",
      stage: field("stage") || "Lead",
      tags: ["Imported", ...(field("tag") ? [field("tag")] : [])],
      consent: /^(yes|true)$/i.test(field("consent")),
      purchased: false,
      booked: false,
    };
    if (
      !contact.name ||
      (!contact.email && !contact.phone) ||
      (["email", "whatsapp"] as const).some(
        (k) => address(contact, k) && !validAddress(address(contact, k), k),
      )
    )
      throw Error("Invalid contact on row " + (index + 2) + ".");
    if (
      [...existing, ...contacts].some((other) =>
        (["email", "whatsapp"] as const).some(
          (k) => address(contact, k) && address(contact, k) === address(other, k),
        ),
      )
    )
      throw Error("Duplicate destination on row " + (index + 2) + ".");
    contacts.push(contact);
  }
  return contacts;
}
