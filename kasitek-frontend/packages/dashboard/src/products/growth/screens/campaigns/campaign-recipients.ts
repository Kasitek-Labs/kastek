import type { Campaign } from "@/shared/data/types";

export type CampaignRecipientStatus =
  | "PENDING"
  | "QUEUED"
  | "PROCESSING"
  | "SENT"
  | "DELIVERED"
  | "READ"
  | "FAILED"
  | "BLOCKED"
  | "SKIPPED"
  | "UNSUBSCRIBED";

export type CampaignRecipient = {
  id: string;
  campaignId: string;
  name: string;
  phone: string;
  list: string;
  location: string;
  status: CampaignRecipientStatus;
  sentAt: string | null;
  deliveredAt: string | null;
  readAt: string | null;
  failedAt: string | null;
  errorMessage: string | null;
};

const firstNames = [
  "Thandi",
  "Sipho",
  "Lerato",
  "Naledi",
  "James",
  "Aisha",
  "Nomsa",
  "Peter",
  "Kabelo",
  "Zanele",
  "Lebo",
  "Chantelle",
  "Michael",
  "Refilwe",
  "Mpho",
  "Tshepo",
  "Ayanda",
  "Bongani",
  "Dineo",
  "Katlego",
  "Lindiwe",
  "Mandla",
  "Nokuthula",
  "Rethabile",
  "Sibusiso",
  "Tumelo",
  "Vusi",
  "Zodwa",
  "Amahle",
  "Kagiso",
];

const lastNames = [
  "Mokoena",
  "Dlamini",
  "Kgosi",
  "Mahlangu",
  "van der Merwe",
  "Patel",
  "Khumalo",
  "Ndlovu",
  "Nkosi",
  "Mbeki",
  "Naidoo",
  "Chen",
  "Dube",
  "Radebe",
  "Sithole",
  "Molefe",
  "Mthembu",
  "Pillay",
  "Botha",
  "Jacobs",
  "Maseko",
  "Ntuli",
  "September",
  "Williams",
];

const locations = [
  "Johannesburg",
  "Cape Town",
  "Durban",
  "Pretoria",
  "Stellenbosch",
  "Port Elizabeth",
  "Bloemfontein",
  "East London",
  "Polokwane",
  "Nelspruit",
];

const lists = [
  "Existing customers",
  "Bookings list",
  "Newsletter",
  "Workshop attendees",
  "Active clients",
  "Advocates",
  "New clients",
];

const errors: Record<string, string> = {
  FAILED: "Message could not be delivered.",
  BLOCKED: "Recipient blocked the business.",
  UNSUBSCRIBED: "Recipient unsubscribed from this list.",
  SKIPPED: "Recipient was excluded from this campaign.",
};

function hashString(value: string) {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function addMinutes(value: string, minutes: number) {
  const time = new Date(value).getTime();
  if (!Number.isFinite(time)) return null;
  return new Date(time + minutes * 60_000).toISOString();
}

function buildStatuses(campaign: Campaign) {
  const total = Math.max(0, campaign.totalRecipients);
  const statuses: CampaignRecipientStatus[] = [];

  function push(status: CampaignRecipientStatus, count: number) {
    const available = total - statuses.length;
    const next = Math.max(0, Math.min(count, available));
    for (let index = 0; index < next; index += 1) statuses.push(status);
  }

  if (campaign.status === "DRAFT" || campaign.status === "SCHEDULED") {
    push("PENDING", total);
    return statuses;
  }

  const deliveredTarget = Math.min(campaign.deliveredCount, total);
  const readTarget = Math.round(deliveredTarget * 0.72);
  push("READ", readTarget);
  push("DELIVERED", deliveredTarget - readTarget);
  push("FAILED", campaign.failedCount);
  push("BLOCKED", campaign.blockedCount);
  push("UNSUBSCRIBED", campaign.unsubscribedCount);
  push("SENT", Math.max(0, campaign.sentCount - deliveredTarget));

  if (campaign.status === "SENDING") {
    push("QUEUED", 18);
    push("PROCESSING", 2);
  }

  push("PENDING", total - statuses.length);
  return statuses;
}

function shuffleStatuses(
  statuses: CampaignRecipientStatus[],
  seed: number,
): CampaignRecipientStatus[] {
  const result = [...statuses];
  let state = seed || 1;
  for (let index = result.length - 1; index > 0; index -= 1) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const swapIndex = state % (index + 1);
    [result[index], result[swapIndex]] = [result[swapIndex], result[index]];
  }
  return result;
}

export function buildCampaignRecipients(campaign: Campaign): CampaignRecipient[] {
  const seed = hashString(campaign.id);
  const statuses = shuffleStatuses(buildStatuses(campaign), seed);
  const base = campaign.launchedAt ?? campaign.scheduledAt ?? campaign.createdAt;

  return statuses.map((status, index) => {
    const id = `rec_${campaign.id}_${String(index + 1).padStart(4, "0")}`;
    const itemSeed = hashString(`${campaign.id}:${index}`);
    const firstName = firstNames[(seed + itemSeed + index) % firstNames.length];
    const lastName = lastNames[(seed + itemSeed * 3 + index * 5) % lastNames.length];
    const phoneTail = String(1000 + ((itemSeed + index * 37) % 9000)).padStart(4, "0");
    const phone = `+27 8${(index + seed) % 8} 555 ${phoneTail}`;
    const occurredAt = addMinutes(base, (index % 180) + 1);
    const deliveredAt =
      status === "DELIVERED" || status === "READ"
        ? addMinutes(base, (index % 180) + 4)
        : null;
    const readAt = status === "READ" ? addMinutes(base, (index % 180) + 17) : null;
    const failedStatus =
      status === "FAILED" || status === "BLOCKED" || status === "UNSUBSCRIBED";

    return {
      id,
      campaignId: campaign.id,
      name: `${firstName} ${lastName}`,
      phone,
      list: campaign.audience || lists[(seed + index) % lists.length],
      location: locations[(seed + itemSeed + index) % locations.length],
      status,
      sentAt:
        status === "PENDING" || status === "QUEUED" || status === "PROCESSING"
          ? null
          : occurredAt,
      deliveredAt,
      readAt,
      failedAt: failedStatus ? occurredAt : null,
      errorMessage: failedStatus ? errors[status] ?? null : null,
    };
  });
}
