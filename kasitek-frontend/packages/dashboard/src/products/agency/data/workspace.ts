export type WorkStatus = "brief" | "in_review" | "approved" | "live" | "done";

export type WorkItem = {
  id: string;
  clientId: string;
  title: string;
  type: "Campaign" | "Content" | "Brand" | "Website" | "Report";
  status: WorkStatus;
  owner: string;
  due: string;
};

export type TeamMember = {
  id: string;
  name: string;
  initials: string;
  role: string;
  clients: string[];
  access: "Admin" | "Editor" | "Viewer";
  utilization: number;
  tone: string;
};

export type ActivityEvent = {
  id: string;
  who: string;
  action: string;
  target: string;
  clientId?: string;
  when: string;
};

export type ClientDetail = {
  industry: string;
  location: string;
  timezone: string;
  since: string;
  retainer: string;
  services: string[];
  tone: string;
  palette: { name: string; hex: string }[];
  portalViews: number;
  portalLastSeen: string;
};

export const workStatusLabel: Record<WorkStatus, string> = {
  brief: "Brief",
  in_review: "In review",
  approved: "Approved",
  live: "Live",
  done: "Done",
};

export const workStatusTone: Record<
  WorkStatus,
  "neutral" | "info" | "success" | "warning"
> = {
  brief: "neutral",
  in_review: "warning",
  approved: "info",
  live: "success",
  done: "neutral",
};

export const agencyTeam: TeamMember[] = [
  {
    id: "enoch",
    name: "Enoch Chirima",
    initials: "EC",
    role: "Founder · Strategy",
    clients: ["labs", "e2e"],
    access: "Admin",
    utilization: 72,
    tone: "#dfe8f4",
  },
  {
    id: "maya",
    name: "Maya Dlamini",
    initials: "MD",
    role: "Content lead",
    clients: ["labs", "northwind"],
    access: "Editor",
    utilization: 86,
    tone: "#f2dfe1",
  },
  {
    id: "sbu",
    name: "Sbu Ndlovu",
    initials: "SN",
    role: "Lifecycle & CRM",
    clients: ["labs", "harbor"],
    access: "Editor",
    utilization: 64,
    tone: "#dfe8df",
  },
  {
    id: "lerato",
    name: "Lerato Kgosi",
    initials: "LK",
    role: "Design",
    clients: ["northwind", "e2e"],
    access: "Editor",
    utilization: 58,
    tone: "#e5e0f0",
  },
  {
    id: "kagiso",
    name: "Kagiso Mothibi",
    initials: "KM",
    role: "Paid media",
    clients: ["e2e", "harbor"],
    access: "Editor",
    utilization: 78,
    tone: "#ede3d2",
  },
];

export const workItems: WorkItem[] = [
  {
    id: "w1",
    clientId: "labs",
    title: "BFCM VIP early access pack",
    type: "Campaign",
    status: "in_review",
    owner: "Maya Dlamini",
    due: "Thu 26 Nov",
  },
  {
    id: "w2",
    clientId: "labs",
    title: "December newsletter series",
    type: "Content",
    status: "brief",
    owner: "Maya Dlamini",
    due: "Fri 4 Dec",
  },
  {
    id: "w3",
    clientId: "labs",
    title: "Meta lead-gen creative refresh",
    type: "Campaign",
    status: "live",
    owner: "Kagiso Mothibi",
    due: "Ongoing",
  },
  {
    id: "w4",
    clientId: "labs",
    title: "Q4 channel performance report",
    type: "Report",
    status: "approved",
    owner: "Enoch Chirima",
    due: "Tue 15 Dec",
  },
  {
    id: "w5",
    clientId: "e2e",
    title: "Spring launch hero video",
    type: "Content",
    status: "in_review",
    owner: "Lerato Kgosi",
    due: "Mon 1 Dec",
  },
  {
    id: "w6",
    clientId: "e2e",
    title: "Lifecycle audit & refill flow",
    type: "Campaign",
    status: "approved",
    owner: "Sbu Ndlovu",
    due: "Wed 3 Dec",
  },
  {
    id: "w7",
    clientId: "e2e",
    title: "Paid social pacing review",
    type: "Report",
    status: "live",
    owner: "Kagiso Mothibi",
    due: "Weekly",
  },
  {
    id: "w8",
    clientId: "northwind",
    title: "Brand identity refresh",
    type: "Brand",
    status: "brief",
    owner: "Lerato Kgosi",
    due: "Fri 12 Dec",
  },
  {
    id: "w9",
    clientId: "northwind",
    title: "Portfolio site build",
    type: "Website",
    status: "in_review",
    owner: "Lerato Kgosi",
    due: "Mon 22 Dec",
  },
  {
    id: "w10",
    clientId: "northwind",
    title: "Onboarding workshop notes",
    type: "Content",
    status: "done",
    owner: "Maya Dlamini",
    due: "Last week",
  },
  {
    id: "w11",
    clientId: "harbor",
    title: "Wholesale outreach sequence",
    type: "Campaign",
    status: "approved",
    owner: "Sbu Ndlovu",
    due: "Paused",
  },
  {
    id: "w12",
    clientId: "harbor",
    title: "Venue partnership one-pager",
    type: "Content",
    status: "brief",
    owner: "Maya Dlamini",
    due: "Paused",
  },
];

export const activities: ActivityEvent[] = [
  {
    id: "a1",
    who: "Clients",
    action: "approved",
    target: "BFCM VIP early access pack",
    clientId: "labs",
    when: "12 min ago",
  },
  {
    id: "a2",
    who: "Maya Dlamini",
    action: "requested changes on",
    target: "Spring launch hero video",
    clientId: "e2e",
    when: "1 hr ago",
  },
  {
    id: "a3",
    who: "Enoch Chirima",
    action: "shared the report",
    target: "Q4 channel performance",
    clientId: "labs",
    when: "3 hrs ago",
  },
  {
    id: "a4",
    who: "Clients",
    action: "viewed",
    target: "December newsletter series",
    clientId: "labs",
    when: "Yesterday",
  },
  {
    id: "a5",
    who: "Lerato Kgosi",
    action: "uploaded",
    target: "Portfolio site build · hero v3",
    clientId: "northwind",
    when: "Yesterday",
  },
  {
    id: "a6",
    who: "Sbu Ndlovu",
    action: "paused",
    target: "Wholesale outreach sequence",
    clientId: "harbor",
    when: "2 days ago",
  },
];

export const clientDetails: Record<string, ClientDetail> = {
  labs: {
    industry: "Specialty coffee",
    location: "Cape Town, South Africa",
    timezone: "SAST · UTC+2",
    since: "March 2025",
    retainer: "R28,000 / month",
    services: ["Lifecycle", "Paid media", "Content"],
    tone: "Warm, direct, no fluff",
    palette: [
      { name: "Espresso", hex: "#1F1B16" },
      { name: "Crema", hex: "#C2902F" },
      { name: "Oat", hex: "#EFE7DA" },
      { name: "Sage", hex: "#5C6B54" },
    ],
    portalViews: 18,
    portalLastSeen: "Today · 09:12",
  },
  e2e: {
    industry: "Growth consultancy",
    location: "Johannesburg, South Africa",
    timezone: "SAST · UTC+2",
    since: "August 2025",
    retainer: "R22,500 / month",
    services: ["Paid social", "Lifecycle", "Reporting"],
    tone: "Precise, evidence-led",
    palette: [
      { name: "Ink", hex: "#111317" },
      { name: "Cobalt", hex: "#2569D2" },
      { name: "Mist", hex: "#E9EEF5" },
      { name: "Lime", hex: "#C8D96F" },
    ],
    portalViews: 9,
    portalLastSeen: "Yesterday · 16:40",
  },
  northwind: {
    industry: "Architecture studio",
    location: "Durban, South Africa",
    timezone: "SAST · UTC+2",
    since: "November 2025",
    retainer: "R16,000 / month",
    services: ["Brand", "Website", "Content"],
    tone: "Quiet, considered, architectural",
    palette: [
      { name: "Slate", hex: "#2F3A3F" },
      { name: "Bone", hex: "#EDE9E1" },
      { name: "Clay", hex: "#B8745A" },
      { name: "Moss", hex: "#6C7A5C" },
    ],
    portalViews: 3,
    portalLastSeen: "2 days ago",
  },
  harbor: {
    industry: "Hospitality",
    location: "Cape Town, South Africa",
    timezone: "SAST · UTC+2",
    since: "June 2024",
    retainer: "Paused",
    services: ["Campaigns", "Content"],
    tone: "Relaxed, coastal, generous",
    palette: [
      { name: "Harbor", hex: "#1C3A4A" },
      { name: "Sand", hex: "#E7D9C4" },
      { name: "Coral", hex: "#D97757" },
      { name: "Pebble", hex: "#9AA3A8" },
    ],
    portalViews: 21,
    portalLastSeen: "Last week",
  },
};

export function workForClient(clientId: string) {
  return workItems.filter((item) => item.clientId === clientId);
}

export function teamForClient(clientId: string) {
  return agencyTeam.filter((member) => member.clients.includes(clientId));
}

export function openWorkForClient(clientId: string) {
  return workItems.filter(
    (item) =>
      item.clientId === clientId &&
      item.status !== "done" &&
      item.status !== "live",
  );
}
