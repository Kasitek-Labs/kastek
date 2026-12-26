import type { CampaignStatus } from "@/shared/data/types";

export const campaignTemplates = [
  "Spring renewal · WhatsApp",
  "Easter menu · WhatsApp",
  "Monthly digest · WhatsApp",
  "Workshop follow-up · WhatsApp",
  "Client check-in · WhatsApp",
  "Referral invite · WhatsApp",
  "Winter menu · WhatsApp",
  "Onboarding · WhatsApp",
];

export const campaignAudiences = [
  "Existing customers",
  "Bookings list",
  "Newsletter",
  "Workshop attendees",
  "Active clients",
  "All contacts",
  "Advocates",
  "New clients",
  "Workshop list",
];

export const campaignStatuses: CampaignStatus[] = [
  "DRAFT",
  "SCHEDULED",
  "SENDING",
  "PAUSED",
  "COMPLETED",
  "FAILED",
];

export const audienceCounts: Record<string, number> = {
  "Existing customers": 1248,
  "Bookings list": 842,
  Newsletter: 2410,
  "Workshop attendees": 316,
  "Active clients": 96,
  "All contacts": 4820,
  Advocates: 148,
  "New clients": 48,
  "Workshop list": 120,
};

export const DEFAULT_SCHEDULE_VALUE = "2026-12-08T09:00";

export function makeCampaignId() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return `camp_${crypto.randomUUID()}`;
  }
  return `camp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function countForAudience(audience: string) {
  return audienceCounts[audience] ?? 250;
}
