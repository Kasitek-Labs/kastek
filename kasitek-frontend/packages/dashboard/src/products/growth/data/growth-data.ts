export type GrowthContact = {
  id: string;
  name: string;
  phone: string;
  email: string;
  tags: string[];
  location: string;
  list: string;
  optIn: boolean;
  excluded: boolean;
  notes: string;
  lastActivity: string;
  createdAt: string;
};

export type GrowthCall = {
  id: string;
  customerName: string;
  phone: string;
  direction: "INBOUND" | "OUTBOUND";
  status: "COMPLETED" | "MISSED" | "ACTIVE" | "FAILED" | "RINGING";
  agent: string;
  connection: string;
  startedAt: string;
  durationSeconds: number | null;
  notes: string;
};

export type BookingService = {
  id: string;
  name: string;
  description: string;
  durationMinutes: number;
  active: boolean;
};

export type BookingStatus = "SCHEDULED" | "CONFIRMED" | "COMPLETED" | "CANCELLED" | "NO_SHOW";

export type GrowthBooking = {
  id: string;
  serviceId: string;
  serviceName: string;
  customerName: string;
  phone: string;
  scheduledStart: string;
  timezone: string;
  status: BookingStatus;
  notes: string;
};

export type PostStatus = "DRAFT" | "SCHEDULED" | "NEEDS_APPROVAL" | "PUBLISHED";

export type GrowthPost = {
  id: string;
  content: string;
  channels: string[];
  status: PostStatus;
  scheduledAt: string | null;
  author: string;
  engagement: { likes: number; comments: number; reach: number } | null;
};

export type TemplateStatus = "APPROVED" | "PENDING" | "REJECTED";

export type GrowthTemplate = {
  id: string;
  name: string;
  category: "MARKETING" | "UTILITY";
  language: string;
  status: TemplateStatus;
  body: string;
  updatedAt: string;
  usageCount: number;
};

export type ConnectionStatus = "CONNECTED" | "NEEDS_ATTENTION" | "DISCONNECTED";

export type GrowthConnection = {
  id: string;
  name: string;
  kind: string;
  status: ConnectionStatus;
  detail: string;
  meta: string;
  lastChecked: string;
};

export type GrowthApiKey = {
  id: string;
  name: string;
  prefix: string;
  createdAt: string;
  lastUsedAt: string | null;
  scopes: string[];
  status: "ACTIVE" | "REVOKED";
};

export type TeamMember = {
  id: string;
  name: string;
  email: string;
  role: "Owner" | "Admin" | "Member";
  status: "Active" | "Invited";
  lastActive: string;
};

export type GrowthAgentFeature = {
  id: string;
  name: string;
  description: string;
  status: "Ready" | "Beta" | "Paused";
  runs: number;
  lastRun: string;
  capabilities: string[];
};

const at = (day: string, time: string) => `${day}T${time}:00+02:00`;
const TODAY = "2026-12-07";
const TOMORROW = "2026-12-08";

export const growthContacts: GrowthContact[] = [
  {
    id: "contact_thandi",
    name: "Thandi Mokoena",
    phone: "+27 82 555 0134",
    email: "thandi@labsorg.co.za",
    tags: ["customer", "family"],
    location: "Johannesburg",
    list: "Existing customers",
    optIn: true,
    excluded: false,
    notes: "Interested in the family package. Follow up after the renewal campaign.",
    lastActivity: "Today",
    createdAt: at("2026-02-10", "09:15"),
  },
  {
    id: "contact_sipho",
    name: "Sipho Dlamini",
    phone: "+27 71 555 0188",
    email: "sipho@example.co.za",
    tags: ["lead", "workshop"],
    location: "Cape Town",
    list: "Workshop attendees",
    optIn: true,
    excluded: false,
    notes: "Wants to move the Friday booking to the 10am slot.",
    lastActivity: "Today",
    createdAt: at("2026-03-02", "14:40"),
  },
  {
    id: "contact_lerato",
    name: "Lerato Kgosi",
    phone: "+27 83 555 0107",
    email: "lerato@example.co.za",
    tags: ["customer"],
    location: "Pretoria",
    list: "Active clients",
    optIn: true,
    excluded: false,
    notes: "Asked about April dates.",
    lastActivity: "Today",
    createdAt: at("2026-01-18", "11:05"),
  },
  {
    id: "contact_naledi",
    name: "Naledi Mahlangu",
    phone: "+27 76 555 0162",
    email: "naledi@example.co.za",
    tags: ["vip"],
    location: "Durban",
    list: "Active clients",
    optIn: true,
    excluded: false,
    notes: "Long-standing client. Prefers WhatsApp.",
    lastActivity: "Yesterday",
    createdAt: at("2025-11-04", "16:30"),
  },
  {
    id: "contact_james",
    name: "James van der Merwe",
    phone: "+27 84 555 0199",
    email: "james@northwind.studio",
    tags: ["lead", "design"],
    location: "Stellenbosch",
    list: "Newsletter",
    optIn: true,
    excluded: false,
    notes: "Confirming with his team.",
    lastActivity: "Today",
    createdAt: at("2026-02-22", "08:50"),
  },
  {
    id: "contact_aisha",
    name: "Aisha Patel",
    phone: "+27 72 555 0141",
    email: "aisha@harborandco.co.za",
    tags: ["customer"],
    location: "Johannesburg",
    list: "Existing customers",
    optIn: true,
    excluded: false,
    notes: "Invoice paid.",
    lastActivity: "Yesterday",
    createdAt: at("2025-12-12", "10:10"),
  },
  {
    id: "contact_nomsa",
    name: "Nomsa Khumalo",
    phone: "+27 82 555 0177",
    email: "nomsa@e2e-growth.co.za",
    tags: ["new"],
    location: "Cape Town",
    list: "New clients",
    optIn: false,
    excluded: false,
    notes: "Needs two more workshop seats.",
    lastActivity: "Today",
    createdAt: at("2026-11-28", "13:20"),
  },
  {
    id: "contact_peter",
    name: "Peter Ndlovu",
    phone: "+27 83 555 0128",
    email: "peter@example.co.za",
    tags: ["customer"],
    location: "Pretoria",
    list: "Bookings list",
    optIn: true,
    excluded: false,
    notes: "Invoice paid.",
    lastActivity: "Yesterday",
    createdAt: at("2026-04-06", "15:45"),
  },
];

export const growthCalls: GrowthCall[] = [
  {
    id: "call_nomsa",
    customerName: "Nomsa Khumalo",
    phone: "+27 82 555 0177",
    direction: "INBOUND",
    status: "ACTIVE",
    agent: "You",
    connection: "Business phone",
    startedAt: at(TODAY, "10:42"),
    durationSeconds: 42,
    notes: "Live call.",
  },
  {
    id: "call_thandi",
    customerName: "Thandi Mokoena",
    phone: "+27 82 555 0134",
    direction: "INBOUND",
    status: "COMPLETED",
    agent: "You",
    connection: "WhatsApp",
    startedAt: at(TODAY, "09:12"),
    durationSeconds: 252,
    notes: "Discussed the family package.",
  },
  {
    id: "call_sipho",
    customerName: "Sipho Dlamini",
    phone: "+27 71 555 0188",
    direction: "OUTBOUND",
    status: "COMPLETED",
    agent: "You",
    connection: "Business phone",
    startedAt: at(TODAY, "08:54"),
    durationSeconds: 156,
    notes: "Moving the booking to Friday.",
  },
  {
    id: "call_lerato",
    customerName: "Lerato Kgosi",
    phone: "+27 83 555 0107",
    direction: "INBOUND",
    status: "MISSED",
    agent: "You",
    connection: "WhatsApp",
    startedAt: at(TODAY, "08:31"),
    durationSeconds: null,
    notes: "Missed call. Follow up.",
  },
  {
    id: "call_james",
    customerName: "James van der Merwe",
    phone: "+27 84 555 0199",
    direction: "OUTBOUND",
    status: "COMPLETED",
    agent: "You",
    connection: "Business phone",
    startedAt: at("2026-12-06", "15:18"),
    durationSeconds: 68,
    notes: "Confirming the team decision.",
  },
  {
    id: "call_naledi",
    customerName: "Naledi Mahlangu",
    phone: "+27 76 555 0162",
    direction: "INBOUND",
    status: "COMPLETED",
    agent: "You",
    connection: "WhatsApp",
    startedAt: at("2026-12-06", "11:04"),
    durationSeconds: 381,
    notes: "Booking moved successfully.",
  },
  {
    id: "call_aisha",
    customerName: "Aisha Patel",
    phone: "+27 72 555 0141",
    direction: "OUTBOUND",
    status: "FAILED",
    agent: "You",
    connection: "Business phone",
    startedAt: at("2026-12-06", "09:22"),
    durationSeconds: null,
    notes: "Number unavailable.",
  },
];

export const bookingServices: BookingService[] = [
  {
    id: "service_discovery",
    name: "Discovery call",
    description: "A 30-minute introduction and needs assessment.",
    durationMinutes: 30,
    active: true,
  },
  {
    id: "service_strategy",
    name: "Strategy session",
    description: "A focused 60-minute planning session.",
    durationMinutes: 60,
    active: true,
  },
  {
    id: "service_workshop",
    name: "Workshop",
    description: "A two-hour team workshop.",
    durationMinutes: 120,
    active: true,
  },
];

export const growthBookings: GrowthBooking[] = [
  {
    id: "booking_thandi",
    serviceId: "service_discovery",
    serviceName: "Discovery call",
    customerName: "Thandi Mokoena",
    phone: "+27 82 555 0134",
    scheduledStart: at(TOMORROW, "10:00"),
    timezone: "Africa/Johannesburg",
    status: "CONFIRMED",
    notes: "Family package discussion.",
  },
  {
    id: "booking_sipho",
    serviceId: "service_strategy",
    serviceName: "Strategy session",
    customerName: "Sipho Dlamini",
    phone: "+27 71 555 0188",
    scheduledStart: at(TOMORROW, "14:00"),
    timezone: "Africa/Johannesburg",
    status: "SCHEDULED",
    notes: "Rescheduled from Monday.",
  },
  {
    id: "booking_lerato",
    serviceId: "service_workshop",
    serviceName: "Workshop",
    customerName: "Lerato Kgosi",
    phone: "+27 83 555 0107",
    scheduledStart: at("2026-12-11", "09:00"),
    timezone: "Africa/Johannesburg",
    status: "CONFIRMED",
    notes: "April programme planning.",
  },
  {
    id: "booking_naledi",
    serviceId: "service_discovery",
    serviceName: "Discovery call",
    customerName: "Naledi Mahlangu",
    phone: "+27 76 555 0162",
    scheduledStart: at("2026-12-06", "11:00"),
    timezone: "Africa/Johannesburg",
    status: "COMPLETED",
    notes: "Booking moved.",
  },
  {
    id: "booking_james",
    serviceId: "service_strategy",
    serviceName: "Strategy session",
    customerName: "James van der Merwe",
    phone: "+27 84 555 0199",
    scheduledStart: at("2026-12-04", "15:00"),
    timezone: "Africa/Johannesburg",
    status: "CANCELLED",
    notes: "Client rescheduling.",
  },
  {
    id: "booking_aisha",
    serviceId: "service_discovery",
    serviceName: "Discovery call",
    customerName: "Aisha Patel",
    phone: "+27 72 555 0141",
    scheduledStart: at("2026-12-15", "10:30"),
    timezone: "Africa/Johannesburg",
    status: "SCHEDULED",
    notes: "New enquiry.",
  },
];

export const growthPosts: GrowthPost[] = [
  {
    id: "post_spring",
    content:
      "Spring is here, and so is our new seasonal menu. Book a table this week and enjoy a complimentary welcome drink. 🌿",
    channels: ["Instagram", "Facebook"],
    status: "PUBLISHED",
    scheduledAt: at("2026-12-05", "09:00"),
    author: "Enoch Chirima",
    engagement: { likes: 184, comments: 22, reach: 4210 },
  },
  {
    id: "post_workshop",
    content:
      "A behind-the-scenes look at this week's workshop. Thank you to everyone who joined us — the next session is open for bookings.",
    channels: ["Instagram", "LinkedIn"],
    status: "SCHEDULED",
    scheduledAt: at("2026-12-09", "08:30"),
    author: "Enoch Chirima",
    engagement: null,
  },
  {
    id: "post_referral",
    content:
      "Know someone who would love what we do? Our referral programme is now open. Share the love and you'll both receive a thank-you.",
    channels: ["Facebook"],
    status: "NEEDS_APPROVAL",
    scheduledAt: at("2026-12-10", "12:00"),
    author: "Lerato Kgosi",
    engagement: null,
  },
  {
    id: "post_summer",
    content:
      "Summer hours start next week. We're open later on Thursdays and Fridays so you can stop by after work.",
    channels: ["Instagram", "Facebook"],
    status: "DRAFT",
    scheduledAt: null,
    author: "Enoch Chirima",
    engagement: null,
  },
  {
    id: "post_client",
    content:
      "A quick thank-you to our clients for a brilliant year. Here's to more good work in 2027.",
    channels: ["LinkedIn"],
    status: "DRAFT",
    scheduledAt: null,
    author: "Enoch Chirima",
    engagement: null,
  },
  {
    id: "post_menu",
    content: "The winter menu is almost here. A first look at three new dishes, coming soon.",
    channels: ["Instagram"],
    status: "PUBLISHED",
    scheduledAt: at("2026-11-28", "17:00"),
    author: "Enoch Chirima",
    engagement: { likes: 96, comments: 11, reach: 2180 },
  },
];

export const growthTemplates: GrowthTemplate[] = [
  {
    id: "template_spring",
    name: "Spring renewal",
    category: "MARKETING",
    language: "en",
    status: "APPROVED",
    body: "Hi {{1}}, spring is here. Renew your package before the end of March and keep your current rate for another year.",
    updatedAt: at("2026-02-27", "14:10"),
    usageCount: 4,
  },
  {
    id: "template_easter",
    name: "Easter menu",
    category: "MARKETING",
    language: "en",
    status: "APPROVED",
    body: "Hi {{1}}, our Easter menu is now available. Reply BOOK to reserve a table for your family.",
    updatedAt: at("2026-03-12", "16:42"),
    usageCount: 2,
  },
  {
    id: "template_digest",
    name: "Monthly digest",
    category: "MARKETING",
    language: "en",
    status: "PENDING",
    body: "Hi {{1}}, here is your monthly update from the team. Tap to see what is new.",
    updatedAt: at("2026-03-18", "10:15"),
    usageCount: 0,
  },
  {
    id: "template_workshop",
    name: "Workshop follow-up",
    category: "UTILITY",
    language: "en",
    status: "APPROVED",
    body: "Hi {{1}}, thank you for joining the workshop. Here are the resources we promised.",
    updatedAt: at("2026-12-06", "15:30"),
    usageCount: 1,
  },
  {
    id: "template_checkin",
    name: "Client check-in",
    category: "UTILITY",
    language: "en",
    status: "APPROVED",
    body: "Hi {{1}}, just checking in. Is there anything you need from us this week?",
    updatedAt: at("2026-02-24", "11:20"),
    usageCount: 3,
  },
  {
    id: "template_referral",
    name: "Referral invite",
    category: "MARKETING",
    language: "en",
    status: "REJECTED",
    body: "Hi {{1}}, share your referral link and you will both receive a thank-you reward.",
    updatedAt: at("2026-12-05", "13:45"),
    usageCount: 0,
  },
];

export const growthConnections: GrowthConnection[] = [
  {
    id: "connection_whatsapp",
    name: "WhatsApp Business",
    kind: "Messaging",
    status: "CONNECTED",
    detail: "+27 82 555 0100",
    meta: "Quality rating: High · 1,231 messages sent today",
    lastChecked: "2m ago",
  },
  {
    id: "connection_telegram",
    name: "Telegram",
    kind: "Messaging",
    status: "DISCONNECTED",
    detail: "Not connected",
    meta: "Connect for broadcast channels and replies",
    lastChecked: "—",
  },
  {
    id: "connection_instagram",
    name: "Instagram",
    kind: "Social",
    status: "CONNECTED",
    detail: "@labsorg",
    meta: "DMs and comments enabled",
    lastChecked: "5m ago",
  },
  {
    id: "connection_facebook",
    name: "Facebook",
    kind: "Social",
    status: "NEEDS_ATTENTION",
    detail: "LABS ORG page",
    meta: "Token expires in 3 days",
    lastChecked: "12m ago",
  },
  {
    id: "connection_threads",
    name: "Threads",
    kind: "Social",
    status: "CONNECTED",
    detail: "@labsorg",
    meta: "Text and image posts enabled",
    lastChecked: "8m ago",
  },
  {
    id: "connection_x",
    name: "X",
    kind: "Social",
    status: "DISCONNECTED",
    detail: "Not connected",
    meta: "Connect to publish posts and monitor mentions",
    lastChecked: "—",
  },
  {
    id: "connection_bluesky",
    name: "Bluesky",
    kind: "Social",
    status: "DISCONNECTED",
    detail: "Not connected",
    meta: "Connect with an app password to publish posts",
    lastChecked: "—",
  },
  {
    id: "connection_linkedin",
    name: "LinkedIn",
    kind: "Social",
    status: "CONNECTED",
    detail: "LABS ORG page",
    meta: "Company page publishing enabled",
    lastChecked: "22m ago",
  },
  {
    id: "connection_youtube",
    name: "YouTube",
    kind: "Social",
    status: "DISCONNECTED",
    detail: "Not connected",
    meta: "Connect to publish Shorts and long-form video",
    lastChecked: "—",
  },
  {
    id: "connection_pinterest",
    name: "Pinterest",
    kind: "Social",
    status: "DISCONNECTED",
    detail: "Not connected",
    meta: "Connect to publish Pins and track saves",
    lastChecked: "—",
  },
  {
    id: "connection_calendar",
    name: "Google Calendar",
    kind: "Calendar",
    status: "CONNECTED",
    detail: "bookings@labsorg.co.za",
    meta: "Two-way sync enabled",
    lastChecked: "1h ago",
  },
  {
    id: "connection_stripe",
    name: "Stripe",
    kind: "Payments",
    status: "DISCONNECTED",
    detail: "Not connected",
    meta: "Connect to accept card payments",
    lastChecked: "—",
  },
  {
    id: "connection_tiktok",
    name: "TikTok",
    kind: "Social",
    status: "DISCONNECTED",
    detail: "Not connected",
    meta: "Connect to publish short-form video",
    lastChecked: "—",
  },
];

export const growthApiKeys: GrowthApiKey[] = [
  {
    id: "key_production",
    name: "Production",
    prefix: "gk_live_7f2a",
    createdAt: at("2026-10-12", "09:00"),
    lastUsedAt: "4m ago",
    scopes: ["campaigns:read", "campaigns:write", "contacts:read"],
    status: "ACTIVE",
  },
  {
    id: "key_staging",
    name: "Staging",
    prefix: "gk_test_91bc",
    createdAt: at("2026-11-02", "13:30"),
    lastUsedAt: "Yesterday",
    scopes: ["campaigns:read", "contacts:read"],
    status: "ACTIVE",
  },
  {
    id: "key_old",
    name: "Legacy integration",
    prefix: "gk_live_04de",
    createdAt: at("2026-06-18", "11:10"),
    lastUsedAt: "2 months ago",
    scopes: ["contacts:read"],
    status: "REVOKED",
  },
];

export const growthTeam: TeamMember[] = [
  {
    id: "team_enoch",
    name: "Enoch Chirima",
    email: "iamenochchirima@gmail.com",
    role: "Owner",
    status: "Active",
    lastActive: "Now",
  },
  {
    id: "team_lerato",
    name: "Lerato Kgosi",
    email: "lerato@labsorg.co.za",
    role: "Admin",
    status: "Active",
    lastActive: "12m ago",
  },
  {
    id: "team_james",
    name: "James van der Merwe",
    email: "james@northwind.studio",
    role: "Member",
    status: "Active",
    lastActive: "Yesterday",
  },
  {
    id: "team_aisha",
    name: "Aisha Patel",
    email: "aisha@harborandco.co.za",
    role: "Member",
    status: "Invited",
    lastActive: "—",
  },
];

export const growthAgentFeatures: GrowthAgentFeature[] = [
  {
    id: "agent_research",
    name: "Research agent",
    description: "Finds customer context and drafts a useful answer before you reply.",
    status: "Ready",
    runs: 128,
    lastRun: "8m ago",
    capabilities: ["Customer history", "Knowledge search", "Suggested reply"],
  },
  {
    id: "agent_content",
    name: "Content agent",
    description: "Turns a short brief into channel-ready post variants.",
    status: "Ready",
    runs: 64,
    lastRun: "1h ago",
    capabilities: ["Post drafts", "Channel variants", "Tone matching"],
  },
  {
    id: "agent_inbox",
    name: "Inbox agent",
    description: "Summarises conversations and flags the ones that need a human.",
    status: "Beta",
    runs: 42,
    lastRun: "22m ago",
    capabilities: ["Thread summaries", "Intent detection", "Priority flags"],
  },
  {
    id: "agent_analytics",
    name: "Analytics agent",
    description: "Explains changes in campaign and conversation performance.",
    status: "Paused",
    runs: 19,
    lastRun: "Yesterday",
    capabilities: ["Metric explanations", "Anomaly notes", "Report summaries"],
  },
];

export type ContentMedia = {
  id: string;
  name: string;
  kind: "image" | "video";
  size: string;
  dimensions: string;
  addedAt: string;
  tone: string;
};

export type ContentTemplate = {
  id: string;
  name: string;
  category: string;
  description: string;
  content: string;
  channels: string[];
  updatedAt: string;
};

export const contentMedia: ContentMedia[] = [
  {
    id: "media_spring",
    name: "spring-table.jpg",
    kind: "image",
    size: "2.4 MB",
    dimensions: "2400 × 1600",
    addedAt: at("2026-12-05", "09:10"),
    tone: "linear-gradient(135deg, #d9c7a7, #8a6f4d)",
  },
  {
    id: "media_workshop",
    name: "workshop-room.jpg",
    kind: "image",
    size: "1.8 MB",
    dimensions: "2000 × 1333",
    addedAt: at("2026-12-04", "14:32"),
    tone: "linear-gradient(135deg, #c7d2d8, #667b84)",
  },
  {
    id: "media_menu",
    name: "menu-closeup.jpg",
    kind: "image",
    size: "3.1 MB",
    dimensions: "2400 × 1600",
    addedAt: at("2026-12-03", "11:05"),
    tone: "linear-gradient(135deg, #e8c7b8, #a86754)",
  },
  {
    id: "media_team",
    name: "team-portrait.jpg",
    kind: "image",
    size: "2.7 MB",
    dimensions: "2400 × 1600",
    addedAt: at("2026-11-28", "16:20"),
    tone: "linear-gradient(135deg, #d8d1c2, #8b7d63)",
  },
  {
    id: "media_reel",
    name: "spring-reel-cover.jpg",
    kind: "image",
    size: "1.2 MB",
    dimensions: "1080 × 1920",
    addedAt: at("2026-11-25", "10:40"),
    tone: "linear-gradient(135deg, #c4d7c6, #5f7d64)",
  },
  {
    id: "media_walkthrough",
    name: "studio-walkthrough.mp4",
    kind: "video",
    size: "18.6 MB",
    dimensions: "1080 × 1920",
    addedAt: at("2026-11-20", "12:15"),
    tone: "linear-gradient(135deg, #c9c4db, #6d648c)",
  },
];

export const contentTemplates: ContentTemplate[] = [
  {
    id: "content_product",
    name: "Product launch",
    category: "Launch",
    description: "Announce something new with a short hook and one clear action.",
    content:
      "Something new is here. Meet {{product}} — made for the way you work. Tap to take a look.",
    channels: ["Instagram", "Facebook"],
    updatedAt: at("2026-11-30", "09:00"),
  },
  {
    id: "content_bts",
    name: "Behind the scenes",
    category: "Story",
    description: "Show the people and process behind the work.",
    content:
      "A small look behind the scenes this week. The team has been working on something we can't wait to share.",
    channels: ["Instagram", "LinkedIn"],
    updatedAt: at("2026-11-28", "14:20"),
  },
  {
    id: "content_story",
    name: "Customer story",
    category: "Proof",
    description: "Share a result or a short quote from a customer.",
    content: "“{{quote}}” — {{customer}}. We love seeing what our clients do with the work.",
    channels: ["LinkedIn", "Facebook"],
    updatedAt: at("2026-11-26", "11:10"),
  },
  {
    id: "content_tip",
    name: "Weekly tip",
    category: "Education",
    description: "A short, useful tip that earns saves and shares.",
    content: "A quick tip for the week: {{tip}} Save this for when you need it.",
    channels: ["Instagram", "LinkedIn"],
    updatedAt: at("2026-11-24", "08:45"),
  },
  {
    id: "content_event",
    name: "Event invite",
    category: "Event",
    description: "Invite the audience to a workshop or live session.",
    content: "Join us on {{date}} for {{event}}. Spaces are limited — tap to reserve yours.",
    channels: ["Instagram", "Facebook", "LinkedIn"],
    updatedAt: at("2026-11-20", "15:30"),
  },
  {
    id: "content_seasonal",
    name: "Seasonal menu",
    category: "Seasonal",
    description: "A warm seasonal update with one strong visual.",
    content:
      "The {{season}} menu is here. A first look at what's new, and a few old favourites back for a limited time.",
    channels: ["Instagram", "Facebook"],
    updatedAt: at("2026-11-18", "10:00"),
  },
];

export const overviewActivitySeries: Record<string, number[]> = {
  messages: [
    22, 31, 28, 42, 38, 54, 47, 62, 58, 71, 66, 78, 74, 89, 82, 96, 91, 104, 98, 112, 106, 118, 114,
    126, 121, 134, 129, 142, 136, 148,
  ],
  deliveries: [
    120, 180, 160, 240, 220, 300, 280, 360, 340, 420, 400, 480, 460, 540, 520, 600, 580, 660, 640,
    720, 700, 780, 760, 840, 820, 900, 880, 960, 940, 1020,
  ],
  agentRuns: [
    4, 6, 5, 9, 8, 12, 10, 14, 13, 16, 15, 19, 17, 21, 20, 24, 22, 26, 25, 28, 27, 30, 29, 32, 31,
    34, 33, 36, 35, 38,
  ],
  healthChecks: [
    12, 12, 12, 12, 11, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12,
    12, 12, 12, 12, 12, 12,
  ],
};
