import { handoffError } from "./channel-capabilities";
import type { LabState } from "./lab-state";
import { localInstantInZone, resolveTimeZone, wallTimeInZone } from "../lib/timezone";
import type {
  MarketingDeliverable as Item,
  MarketingCampaign,
  ChannelFormat,
} from "./marketing-types";
import { resolvedTargetCaption, reviewKey, submissionError, targetDestinationId } from "./editorial";
import { applyScheduleDates } from "./campaign-planning";
import { processRuleRuns } from "./automation";
import {
  address,
  assessAudience,
  isDirect,
  recipientKey,
  reviewedAudience,
  rulesFor,
  scopeKey,
  seedRecipients,
  type AudienceRules,
  type DemoRecipient,
} from "./delivery-audience";

export type SendConfig = {
  sender: string;
  language: string;
  batchReviewedKey?: string;
  fields: Record<
    string,
    { field: "name" | "city" | "phone" | "email" | "literal"; fallback: string }
  >;
};
type Status =
  | "queued"
  | "processing"
  | "accepted"
  | "held"
  | "skipped"
  | "delivered"
  | "failed"
  | "unknown"
  | "cancelled"
  | "published"
  | "exported"
  | "manual"
  | "completed";
export interface Attempt {
  id: string;
  deliverableId: string;
  campaignId: string | null;
  occurrence: string;
  occurrenceId?: string;
  contactId?: string;
  destinationId?: string;
  provider?: string;
  providerRef?: string;
  destination: string;
  at: number;
  due: number;
  status: Status;
  costMinor: number;
  version: number;
  fingerprint: string;
  message: string;
  history: { at: number; actor: string; status: Status; reason: string }[];
}
export interface DeliveryState {
  contacts: DemoRecipient[];
  audiences: Record<string, AudienceRules>;
  config: Record<string, SendConfig>;
  attempts: Attempt[];
  failures: Partial<Record<ChannelFormat, "fail" | "unknown">>;
  destinationFailures?: Record<string, "fail" | "unknown">;
  soldOut: boolean;
  brokenCode: boolean;
  tests: { at: number; deliverableId: string; destination: string; message: string }[];
}
export function seedDelivery(): DeliveryState {
  return {
    contacts: seedRecipients(),
    audiences: {},
    config: {},
    attempts: [],
    tests: [],
    failures: {},
    destinationFailures: {},
    soldOut: false,
    brokenCode: false,
  };
}
export function deliveryEvents(state: LabState) {
  return state.delivery.attempts;
}
export function prepareAudience(s: LabState, campaignId: string, ids: string[]) {
  if (s.actor !== "owner") throw Error("Only owners can confirm audiences.");
  s.delivery.audiences[campaignId] = reviewedAudience(s, campaignId, {
    include: [],
    exclude: ["Booked"],
    ids,
    omitted: [],
  });
}
export const defaultConfig = (): SendConfig => ({
  sender: "Business +27 00 000 0000",
  language: "English (ZA)",
  fields: {},
});
export function variables(item: Item) {
  return [...new Set(Array.from(item.body.matchAll(/\{\{\s*([\w.-]+)\s*\}\}/g), (m) => m[1]))];
}
export function mapping(config: SendConfig, key: string): SendConfig["fields"][string] {
  return Object.hasOwn(config.fields, key)
    ? config.fields[key]
    : {
        field:
          key === "name" || key === "city" || key === "phone" || key === "email" ? key : "literal",
        fallback: "",
      };
}
export function personalise(item: Item, config: SendConfig, contact: DemoRecipient) {
  return item.body.replace(/\{\{\s*([\w.-]+)\s*\}\}/g, (match, key: string) => {
    const m = mapping(config, key);
    return (m.field === "literal" ? "" : contact[m.field]) || m.fallback.trim() || match;
  });
}
export function zoneFor(c?: MarketingCampaign) {
  return resolveTimeZone(c?.brief.timezone, "Africa/Johannesburg");
}
export function wallTime(at: number, timeZone: string) {
  return wallTimeInZone(at, resolveTimeZone(timeZone, "Africa/Johannesburg"));
}
export function localInstant(wall: string, timeZone: string) {
  return localInstantInZone(wall, resolveTimeZone(timeZone, "Africa/Johannesburg"));
}
function campaignFor(s: LabState, item: Item) {
  return s.campaigns.find((c) => c.id === item.campaignId);
}
function makeReceipt(s: LabState, item: Item, a: Attempt) {
  if (a.providerRef) return a.providerRef;
  const prefix = (a.provider ?? item.format).slice(0, 4).toLowerCase();
  const suffix = Math.abs(
    Array.from(a.id).reduce((acc, ch) => (acc * 31 + ch.charCodeAt(0)) | 0, 7),
  )
    .toString(36)
    .slice(0, 6);
  return `rcpt_${prefix}_${suffix}_${s.revision + 1}`;
}
export const MISSED_APPROVAL_REASON = "Missed approval — approve and reschedule";
export const CONNECTION_LOST_REASON = "Connection lost — reconnect and confirm";

function hasMissedApproval(s: LabState, item: Item) {
  const c = campaignFor(s, item);
  const unapprovedStatus = ["draft", "needs_review", "changes_requested"].includes(item.status);
  const staleReview =
    !!item.editorial?.reviewKey && item.editorial.reviewKey !== reviewKey(item, c);
  return unapprovedStatus || staleReview;
}

function boundConnectionIssue(s: LabState, item: Item, destinationId?: string) {
  if (s.offline.includes(item.format)) return "Connect " + item.format;
  if (isDirect(item.format)) {
    const conn = (s.connections ?? []).find((c) => c.format === item.format);
    if (conn && conn.status !== "connected") {
      return (conn.status === "expired" ? "Reconnect " : "Connect ") + conn.name;
    }
    return "";
  }
  const destIssue = destinationHealthIssue(s, item, destinationId);
  if (destIssue) {
    if (destinationId || !item.destinations?.length || item.destinations.every((d) => d.health !== "connected")) {
      return destIssue;
    }
  }
  const targets = destinationId
    ? (item.destinations ?? []).filter((d) => d.id === destinationId)
    : item.destinations ?? [];
  const candidates = targets.length ? targets : [];
  const checkConn = (provider: string, accountId?: string) => {
    const conn = (s.connections ?? []).find(
      (c) => (accountId && c.id === accountId) || c.provider === provider,
    );
    if (conn && conn.status !== "connected") {
      return (conn.status === "expired" ? "Reconnect " : "Connect ") + conn.name;
    }
    return "";
  };
  const checkSocial = (accountId?: string, provider?: string) => {
    if (!s.socialAccounts?.length || !accountId) return "";
    const account = s.socialAccounts.find((a) => a.id === accountId);
    if (account && account.status !== "connected") {
      return (account.status === "expired" ? "Reconnect " : "Connect ") + (provider || account.providerLabel);
    }
    return "";
  };
  if (candidates.length) {
    const issues = candidates.map((d) => {
      const boundTarget = item.editorial?.targets?.find(
        (t) =>
          targetDestinationId(t.accountId) === d.id ||
          t.accountId === d.accountId ||
          t.provider === d.provider,
      );
      return (
        checkSocial(boundTarget?.accountId, d.label) ||
        checkSocial(d.accountId, d.label) ||
        checkConn(d.provider, d.accountId)
      );
    });
    if (destinationId) return issues[0] ?? "";
    if (issues.every(Boolean)) return issues[0] ?? "";
  } else if (item.editorial?.targets?.length) {
    const issues = item.editorial.targets.map(
      (t) => checkSocial(t.accountId, t.provider) || checkConn(t.provider),
    );
    if (issues.every(Boolean)) return issues[0] ?? "";
  }
  return "";
}

function destinationHealthIssue(s: LabState, item: Item, destinationId?: string) {
  if (isDirect(item.format) || !item.destinations?.length) return "";
  const dest = destinationId
    ? item.destinations.find((d) => d.id === destinationId)
    : undefined;
  const list = dest ? [dest] : item.destinations;
  for (const d of list) {
    if (d.health === "disconnected") return "Connect " + d.label;
    if (d.health === "attention") return "Reconnect " + d.label;
  }
  return "";
}
function checks(s: LabState, item: Item, at: number, destinationId?: string) {
  const c = campaignFor(s, item);
  const list: string[] = [];
  if (item.campaignId && !c) list.push("Missing campaign");
  if (c && item.campaignId && c.channels.length && !c.channels.includes(item.format))
    list.push("Channel removed from campaign");
  if (c?.emergencyPaused || c?.status === "paused") list.push("Campaign paused");
  if (c?.cancelled) list.push("Campaign cancelled");
  if (c?.status === "completed") list.push("Campaign completed");
  if (!["approved", "preloaded", "scheduled", "paused", "published"].includes(item.status))
    list.push("Approval required");
  const error = submissionError(item, s.templates);
  if (error) list.push(error);
  if (item.editorial?.reviewKey && item.editorial.reviewKey !== reviewKey(item, c))
    list.push("Approval expired");
  if (s.offline.includes(item.format)) list.push("Connect " + item.format);
  const connIssue = boundConnectionIssue(s, item, destinationId);
  if (connIssue && !list.includes(connIssue)) list.push(connIssue);
  if (!c) return list;
  const phase = c.phases.find((p) => p.key === item.phaseKey);
  const day = wallTime(at, zoneFor(c)).slice(0, 10);
  if ((c.plan?.start && day < c.plan.start) || (phase?.start && day < phase.start))
    list.push("Before launch window");
  if ((c.plan?.end && day > c.plan.end) || (phase?.end && day > phase.end))
    list.push("Offer expired");
  if (s.delivery.brokenCode && c.brief.promoCode) list.push("Promo code unavailable");
  if (s.delivery.soldOut) list.push("Sold out");
  const conversions = s.outcomes.filter(
    (o) =>
      s.deliverables.some((d) => d.id === o.deliverableId && d.campaignId === c.id) &&
      o.kind === (c.plan?.objective === "Bookings" ? "booking" : "purchase"),
  ).length;
  if (c.plan?.objective === "Bookings" && s.capacity <= 0) list.push("Fully booked");
  if (c.plan?.availability != null && conversions >= c.plan.availability)
    list.push("No capacity remaining");
  for (const g of s.gates) {
    if (
      g.campaignId !== c.id ||
      !g.blocking ||
      g.phaseKey !== item.phaseKey ||
      (g.category === "rollback" && item.phaseKey !== "rollback")
    )
      continue;
    if (!g.done || g.dependsOn?.some((id) => !s.gates.find((gate) => gate.id === id)?.done))
      list.push(g.title);
  }
  for (const id of item.dependsOn ?? []) {
    const dep = s.deliverables.find((d) => d.id === id);
    if (!dep || !["live", "published", "preloaded"].includes(dep.status))
      list.push("Waiting for " + (dep?.title ?? "dependency"));
  }
  return list;
}
export function unitCost(item: Item) {
  return item.format === "whatsapp" ? 35 : item.format === "email" ? 5 : 0;
}
function fingerprint(s: LabState, item: Item) {
  const config = s.delivery.config[item.id] ?? defaultConfig();
  return JSON.stringify([reviewKey(item, campaignFor(s, item)), config]);
}
function matching(s: LabState, item: Item, occurrence = "once") {
  return s.delivery.attempts.filter(
    (a) => a.deliverableId === item.id && a.occurrence === occurrence,
  );
}
function eligibleRows(s: LabState, item: Item) {
  if (!isDirect(item.format)) return [];
  return assessAudience(s, item.campaignId, item.format, rulesFor(s, item.campaignId), item).filter(
    (r) => !r.reason,
  );
}
export function batchPreview(
  s: LabState,
  item: Item,
  at = s.now,
  limit = Infinity,
  occurrence = "once",
) {
  const issues = checks(s, item, Number.isFinite(at) ? at : s.now);
  if (!Number.isFinite(at)) issues.push("Select a launch time");
  const existing = matching(s, item, occurrence);
  if (occurrence === "once" && item.status === "published") issues.push("Already published");
  const format = item.format;
  const config = s.delivery.config[item.id] ?? defaultConfig();
  const targets: {
    contactId?: string;
    destinationId?: string;
    provider?: string;
    destination: string;
    message: string;
  }[] = [];
  if (isDirect(format)) {
    const snapshot = rulesFor(s, item.campaignId).review?.[format];
    const eligible = eligibleRows(s, item);
    if (!snapshot) issues.push("Confirm reviewed audience");
    else if (eligible.some((r) => !snapshot.includes(recipientKey(r.contact, format))))
      issues.push(
        rulesFor(s, item.campaignId).dynamicGrowth
          ? "Confirm expanded audience after review"
          : "Review audience additions",
      );
    for (const { contact, destination } of eligible) {
      if (existing.some((a) => a.contactId === contact.id || a.destination === destination))
        continue;
      const message = personalise(item, config, contact);
      if (targets.length < limit && message.includes("{{"))
        issues.push("Missing personalisation for " + contact.name);
      targets.push({ contactId: contact.id, destination, message });
    }
  } else if (item.destinations?.length) {
    for (const dest of item.destinations) {
      const label = `${dest.label} · ${dest.account}`;
      if (existing.some((a) => a.destinationId === dest.id || a.destination === label)) continue;
      targets.push({
        destinationId: dest.id,
        provider: dest.provider,
        destination: label,
        message: resolvedTargetCaption(item, dest.id) ?? item.body,
      });
    }
  } else if (!existing.length) {
    targets.push({
      provider: item.format,
      destination: item.editorial?.account || item.channelLabel,
      message: item.body,
    });
  }
  if (!targets.length)
    issues.push(
      existing.length
        ? isDirect(format)
          ? "No remaining recipients"
          : "All destinations queued"
        : isDirect(format)
          ? "No eligible audience"
          : "Select at least one destination",
    );
  const batch = targets.slice(0, limit);
  const cost = batch.length * unitCost(item);
  const campaign = campaignFor(s, item);
  if (campaign?.plan) {
    const reserved = s.delivery.attempts.filter(
      (a) => a.campaignId === item.campaignId && !["skipped", "cancelled"].includes(a.status),
    );
    const total = reserved.reduce(
      (sum, a) => sum + unitCost(s.deliverables.find((d) => d.id === a.deliverableId) ?? item),
      0,
    );
    const channel =
      reserved.filter(
        (a) => s.deliverables.find((d) => d.id === a.deliverableId)?.format === format,
      ).length * unitCost(item);
    const allocation = campaign.plan.allocation[format];
    if (
      (campaign.plan.budgetMinor != null && total + cost > campaign.plan.budgetMinor) ||
      (allocation != null && channel + cost > allocation)
    )
      issues.push("Budget exceeded");
  }
  return { issues, targets: batch, total: targets.length, cost };
}
export function getReadiness(s: LabState, item: Item) {
  return batchPreview(s, item).issues;
}
function transition(
  s: LabState,
  a: Attempt,
  status: Status,
  reason: string,
  actor: string = "Simulator",
) {
  a.status = status;
  a.at = s.now;
  a.history.push({ actor, status, at: s.now, reason });
}
export function requireOwner(s: LabState) {
  if (s.actor !== "owner") throw Error("Owner permission required.");
}
export function enqueue(s: LabState, item: Item, at: number, limit: number, occurrence = "once") {
  if (occurrence === "once") requireOwner(s);
  if (s.deliverables.find((d) => d.id === item.id) !== item)
    throw Error("Content changed. Review again.");
  if (!Number.isFinite(at) || at < s.now || !Number.isInteger(limit) || limit < 1)
    throw Error("Check launch time and batch size.");
  const { issues, targets } = batchPreview(s, item, at, limit, occurrence);
  if (issues.length) throw Error(issues.join(" · "));
  for (const target of targets) {
    const attempt: Attempt = {
      ...target,
      id: JSON.stringify([item.id, occurrence, target.destinationId ?? target.destination]),
      occurrence,
      deliverableId: item.id,
      campaignId: item.campaignId,
      at: s.now,
      due: at,
      status: "queued",
      costMinor: 0,
      version: item.version,
      fingerprint: fingerprint(s, item),
      history: [],
    };
    transition(
      s,
      attempt,
      "queued",
      "Launch confirmed",
      occurrence === "once" ? s.actor : "Schedule",
    );
    s.delivery.attempts.push(attempt);
  }
  item.status = "scheduled";
  const campaign = campaignFor(s, item);
  if (campaign && campaign.status !== "ongoing") campaign.status = "scheduled";
  if (occurrence === "once" && campaign) syncCampaignWindow(campaign, item, at);
}

function syncCampaignWindow(campaign: MarketingCampaign, item: Item, at: number) {
  const zone = zoneFor(campaign);
  const stamp = wallTime(at, zone);
  applyScheduleDates(campaign, stamp.slice(0, 10), item.phaseKey);
}

export const stoppable = (a: Attempt) => a.status === "queued" || a.status === "processing";
export const completed = (a: Attempt) =>
  ["delivered", "published", "completed", "exported"].includes(a.status);
const final = (a: Attempt) => completed(a) || a.status === "skipped" || a.status === "cancelled";

function targetProblem(s: LabState, item: Item, a: Attempt) {
  if (!isDirect(item.format)) {
    if (a.destinationId) {
      const dest = item.destinations?.find((d) => d.id === a.destinationId);
      if (!dest) return "Destination removed";
      if (dest.health === "disconnected") return "Connect " + dest.label;
      if (dest.health === "attention") return "Reconnect " + dest.label;
    }
    return "";
  }
  if (!a.contactId) return "";
  const contact = s.delivery.contacts.find((c) => c.id === a.contactId);
  if (!contact || address(contact, item.format) !== a.destination) return "Destination changed";
  const current = assessAudience(
    s,
    item.campaignId,
    item.format,
    rulesFor(s, item.campaignId),
    item,
  ).find((r) => r.contact.id === contact.id);
  if (!current) return "Removed from audience";
  if (current.reason) return current.reason;
  if (
    !rulesFor(s, item.campaignId).review?.[item.format].includes(recipientKey(contact, item.format))
  )
    return "Not in reviewed audience";
  return "";
}
function refreshStatus(s: LabState, item: Item) {
  const attempts = s.delivery.attempts.filter((a) => a.deliverableId === item.id);
  if (!attempts.length) return;
  if (["approved", "scheduled", "paused", "published", "preloaded"].includes(item.status)) {
    if (attempts.some((a) => stoppable(a) || a.status === "accepted")) item.status = "scheduled";
    else if (attempts.some((a) => !final(a))) item.status = "paused";
    else if (attempts.some(completed)) {
      if (item.format === "ad") item.status = "preloaded";
      else
        item.status = batchPreview(s, item, s.now, Infinity, attempts.at(-1)?.occurrence).total
          ? "approved"
          : "published";
    } else item.status = "approved";
  }
  const c = campaignFor(s, item);
  if (!c || c.cancelled || c.emergencyPaused || c.status === "paused") return;
  const runs = s.delivery.attempts.filter((a) => a.campaignId === c.id);
  const items = s.deliverables.filter((d) => d.campaignId === c.id);
  const cleanup = s.gates.some(
    (g) => g.campaignId === c.id && g.category === "rollback" && !g.done,
  );
  if (runs.every((a) => a.status === "cancelled" || a.status === "skipped")) c.status = "planning";
  else if (
    c.mode !== "ongoing" &&
    !cleanup &&
    runs.every(final) &&
    items.every((d) => d.status === "published" || d.status === "preloaded")
  ) {
    c.status = "completed";
  } else
    c.status = runs.some((a) => a.due <= s.now && a.status !== "cancelled")
      ? "ongoing"
      : "scheduled";
}
export type Recovery =
  | "Pause"
  | "Resume"
  | "Retry failed"
  | "Cancel"
  | "Reschedule"
  | "Confirm delivery"
  | "Confirm failed"
  | "Mark completed";
export function recover(s: LabState, ids: string[], action: Recovery, newTime?: number) {
  requireOwner(s);
  const changed = new Set<Item>();
  for (const a of s.delivery.attempts.filter((a) => ids.includes(a.id))) {
    const item = s.deliverables.find((d) => d.id === a.deliverableId);
    if (!item || final(a)) continue;
    changed.add(item);
    if (action === "Pause" && stoppable(a)) transition(s, a, "held", "Paused manually", s.actor);
    if (action === "Cancel" && (stoppable(a) || a.status === "held" || a.status === "failed"))
      transition(s, a, "cancelled", "Cancelled by owner", s.actor);
    if (action === "Confirm delivery" && a.status === "unknown") {
      a.costMinor = unitCost(item);
      if (item.format !== "landing_page") a.providerRef = makeReceipt(s, item, a);
      transition(s, a, "accepted", "Reconciled as accepted", s.actor);
    }
    if (action === "Confirm failed" && a.status === "unknown")
      transition(s, a, "failed", "No provider receipt", s.actor);
    if (action === "Mark completed" && a.status === "manual") {
      if (item.format !== "landing_page" || handoffError(item) ||
          a.version !== item.version || a.fingerprint !== fingerprint(s, item))
        throw Error("Landing page changed. Review the destination again.");
      a.providerRef = makeReceipt(s, item, a);
      transition(s, a, "completed", "Manually verified", s.actor);
    }
    if (
      (action === "Resume" && a.status === "held") ||
      (action === "Retry failed" && a.status === "failed") ||
      (action === "Reschedule" && (a.status === "queued" || a.status === "held"))
    ) {
      if (action === "Reschedule" && (!newTime || newTime <= s.now))
        throw Error("Choose a future date.");
      const due = action === "Reschedule" ? newTime! : Math.max(s.now, a.due);
      const blockers = checks(s, item, due, a.destinationId);
      if (blockers.length) throw Error(blockers.join(" · "));
      const problem = targetProblem(s, item, a);
      if (problem) {
        if (isDirect(item.format)) {
          transition(s, a, "skipped", problem);
          continue;
        }
        throw Error(problem);
      }
      a.due = due;
      a.fingerprint = fingerprint(s, item);
      a.version = item.version;
      const contact = s.delivery.contacts.find((c) => c.id === a.contactId);
      a.message = contact
        ? personalise(item, s.delivery.config[item.id] ?? defaultConfig(), contact)
        : item.body;
      if (contact && a.message.includes("{{")) throw Error("Complete personalisation.");
      transition(s, a, "queued", action, s.actor);
    }
  }
  for (const item of changed) refreshStatus(s, item);
}

function processSchedules(s: LabState) {
  for (const schedule of s.schedules) {
    const { nextAt, everyDays } = schedule;
    if (!schedule.active || !nextAt || !everyDays || nextAt > s.now) continue;
    const campaign = s.campaigns.find((c) => c.id === schedule.campaignId);
    if (!campaign || campaign.emergencyPaused || campaign.status === "paused" || campaign.cancelled)
      continue;
    const zone = schedule.timezone || zoneFor(campaign);
    const end = schedule.endDate || campaign.plan?.end;
    if (end && wallTime(s.now, zone).slice(0, 10) > end) {
      schedule.active = false;
      schedule.nextRunLabel = "Ended";
      continue;
    }
    let note = "";
    try {
      if (s.now - nextAt >= 86400000 * everyDays)
        throw Error("Missed occurrence. Review next date.");
      if (schedule.kind === "recurring_send") {
        const item = s.deliverables.find(
          (d) => d.id === schedule.deliverableId && d.campaignId === campaign.id,
        );
        if (!item) throw Error("Select content.");
        enqueue(s, item, s.now, Number.MAX_SAFE_INTEGER, schedule.id + "@" + nextAt);
        note = "Queued recurring send";
      } else if (schedule.kind === "audience_sync") {
        const rules = rulesFor(s, campaign.id);
        const added = (["email", "whatsapp"] as const).some((channel) =>
          assessAudience(s, campaign.id, channel).some(
            (r) => !r.reason && !rules.review?.[channel].includes(recipientKey(r.contact, channel)),
          ),
        );
        note = added ? "Review audience additions" : "No additions";
      } else if (schedule.kind === "pacing_check") {
        const spend = s.delivery.attempts
          .filter((a) => a.campaignId === campaign.id)
          .reduce((sum, a) => sum + a.costMinor, 0);
        note = "Spend R" + (spend / 100).toFixed(2);
      } else {
        s.gates.push({
          id: crypto.randomUUID(),
          campaignId: campaign.id,
          phaseKey: campaign.phases[0]?.key ?? "rotation",
          category: "qa",
          title: schedule.title,
          detail: "Creative refresh due",
          owner: schedule.owner,
          dueLabel: wallTime(s.now, zone).slice(0, 10),
          done: false,
          blocking: false,
        });
        note = "Creative refresh task added";
      }
      const base = schedule.anchorAt ?? nextAt;
      const next = Date.parse(wallTime(base, zone) + "Z") + everyDays * 86400000;
      schedule.nextAt = localInstant(new Date(next).toISOString().slice(0, 16), zone);
      if (!Number.isFinite(schedule.nextAt) || schedule.nextAt <= s.now) {
        schedule.active = false;
        schedule.nextAt = undefined;
        note += " · Check next date";
      }
      schedule.anchorAt = schedule.nextAt;
      schedule.nextRunLabel = schedule.nextAt
        ? wallTime(schedule.nextAt, zone).replace("T", " ")
        : "Set next run";
      schedule.lastRunLabel = wallTime(s.now, zone).replace("T", " ");
    } catch (e) {
      note = e instanceof Error ? e.message : "Review recurrence";
      schedule.active = false;
      schedule.nextRunLabel = "Held · " + note;
    }
    schedule.history = [{ at: s.now, note }, ...(schedule.history ?? [])].slice(0, 100);
  }
}
export function processDue(s: LabState) {
  processRuleRuns(s);
  processSchedules(s);
  const changed = new Set<Item>();
  for (const a of s.delivery.attempts) {
    if (!stoppable(a) && a.status !== "accepted") continue;
    const item = s.deliverables.find((d) => d.id === a.deliverableId);
    if (!item) {
      transition(s, a, "held", "Content removed");
      continue;
    }
    if (a.status === "accepted") {
      if (item.format === "landing_page") {
        delete a.providerRef;
        transition(s, a, "manual", "Awaiting manual verification");
        changed.add(item);
        continue;
      }
      a.providerRef = makeReceipt(s, item, a);
      transition(
        s,
        a,
        isDirect(item.format)
          ? "delivered"
          : item.format === "ad"
              ? "exported"
              : "published",
        item.format === "ad"
          ? "Paused creative only"
          : `Simulated receipt · ${a.providerRef}`,
      );
      changed.add(item);
      continue;
    }
    const campaign = campaignFor(s, item);
    const reason = checks(s, item, Math.max(s.now, a.due), a.destinationId)[0];
    if (campaign?.cancelled) transition(s, a, "cancelled", "Campaign cancelled");
    else if (a.due <= s.now && hasMissedApproval(s, item))
      transition(s, a, "held", MISSED_APPROVAL_REASON);
    else if (a.due <= s.now && boundConnectionIssue(s, item, a.destinationId))
      transition(s, a, "held", CONNECTION_LOST_REASON);
    else if (reason || a.fingerprint !== fingerprint(s, item))
      transition(s, a, "held", reason || "Changed since launch");
    else if (a.due > s.now) continue;
    else {
      const problem = targetProblem(s, item, a);
      if (problem)
        transition(s, a, isDirect(item.format) ? "skipped" : "failed", problem);
      else if (a.status === "queued" && s.now - a.due < 5000)
        transition(s, a, "processing", "Eligibility checked");
      else {
        const destFailure = a.destinationId
          ? s.delivery.destinationFailures?.[a.destinationId]
          : undefined;
        const providerFailure = a.provider
          ? s.delivery.destinationFailures?.[a.provider]
          : undefined;
        const failure = destFailure ?? providerFailure ?? s.delivery.failures[item.format];
        if (failure)
          transition(
            s,
            a,
            failure === "unknown" ? "unknown" : "failed",
            failure === "unknown"
              ? "Reconcile provider receipt (outcome unknown)"
              : "Simulated provider failure",
          );
        else {
          a.costMinor = unitCost(item);
          if (item.format !== "landing_page") a.providerRef = makeReceipt(s, item, a);
          transition(s, a, "accepted", "Simulated provider acceptance");
        }
      }
    }
    changed.add(item);
  }
  for (const item of changed) refreshStatus(s, item);
}
