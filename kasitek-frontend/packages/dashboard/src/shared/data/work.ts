export type TaskPriority = "high" | "normal" | "low";

export type WorkTask = {
  id: string;
  title: string;
  due: string;
  dueKey: "today" | "tomorrow" | "week" | "later";
  priority: TaskPriority;
  linkedTo?: string;
  href?: string;
  done: boolean;
  createdBy: "you" | "agent";
  assignee?: string;
  assigneeType?: "human" | "agent";
  agentId?: string;
  agentRunId?: string;
  requester?: string;
  progress?: number;
  deliverableHref?: string;
  reviewStatus?: "draft" | "needs_review" | "changes_requested" | "approved" | "scheduled" | "published";
  sourceAgentRunId?: string;
  createdAt?: number;
};

export type WorkQueue =
  | "reply"
  | "request"
  | "callback"
  | "approval"
  | "handoff";

export type WorkItem = {
  id: string;
  queue: WorkQueue;
  title: string;
  meta: string;
  owner: string;
  when: string;
  href: string;
  tone?: "info" | "warning" | "success" | "danger";
};

export type WorkNotification = {
  id: string;
  title: string;
  description: string;
  time: string;
  href: string;
  tone: "info" | "success" | "warning" | "danger";
  group: "Conversations" | "Requests" | "Campaigns" | "Agents";
  read: boolean;
  source?: "seed" | "marketing" | "agent";
  at?: number;
};

export const seedTasks: WorkTask[] = [
  {
    id: "task_1",
    title: "Send wholesale price list to Thandi",
    due: "Today · 14:00",
    dueKey: "today",
    priority: "high",
    linkedTo: "Thandi Mokoena",
    href: "/growth/inbox",
    done: false,
    createdBy: "you",
  },
  {
    id: "task_2",
    title: "Call Michael Chen back",
    due: "Today · 16:30",
    dueKey: "today",
    priority: "high",
    linkedTo: "Missed call · 09:12",
    href: "/growth/inbox",
    done: false,
    createdBy: "agent",
  },
  {
    id: "task_3",
    title: "Approve BFCM phase pack",
    due: "Today",
    dueKey: "today",
    priority: "normal",
    linkedTo: "Black Friday & Cyber Monday 2026",
    href: "/growth/campaigns/camp_bfcm_2026",
    done: false,
    createdBy: "you",
  },
  {
    id: "task_4",
    title: "Review December newsletter draft",
    due: "Tomorrow · 10:00",
    dueKey: "tomorrow",
    priority: "normal",
    linkedTo: "The Thursday Pour · Weekly Roastery Note",
    href: "/growth/content",
    done: false,
    createdBy: "you",
  },
  {
    id: "task_5",
    title: "Prepare Q4 channel report",
    due: "Fri 12 Dec",
    dueKey: "week",
    priority: "normal",
    linkedTo: "Fieldwork Coffee",
    href: "/growth/analytics",
    done: false,
    createdBy: "you",
  },
  {
    id: "task_6",
    title: "Confirm venue for the tasting",
    due: "Yesterday",
    dueKey: "later",
    priority: "low",
    linkedTo: "Aisha Patel",
    href: "/growth/contacts",
    done: true,
    createdBy: "you",
  },
];

export const seedWorkItems: WorkItem[] = [
  {
    id: "work_1",
    queue: "reply",
    title: "Thandi Mokoena",
    meta: "WhatsApp · “I need the wholesale list for our café group.”",
    owner: "You",
    when: "4m ago",
    href: "/growth/inbox",
    tone: "info",
  },
  {
    id: "work_2",
    queue: "reply",
    title: "Lebo Mahlangu",
    meta: "Instagram · “Is the spring reel still available to book?”",
    owner: "You",
    when: "18m ago",
    href: "/growth/inbox",
    tone: "info",
  },
  {
    id: "work_3",
    queue: "request",
    title: "Wholesale price list",
    meta: "Requested by Thandi · due today",
    owner: "You",
    when: "Due 17:00",
    href: "/growth/inbox",
    tone: "warning",
  },
  {
    id: "work_4",
    queue: "request",
    title: "Invoice 204 · payment confirmation",
    meta: "Michael Chen · awaiting confirmation",
    owner: "Sbu",
    when: "Due tomorrow",
    href: "/growth/inbox",
    tone: "warning",
  },
  {
    id: "work_5",
    queue: "callback",
    title: "Michael Chen",
    meta: "Missed call · callback requested for the afternoon",
    owner: "You",
    when: "Due 16:30",
    href: "/growth/inbox",
    tone: "warning",
  },
  {
    id: "work_6",
    queue: "callback",
    title: "Aisha Patel",
    meta: "Voicemail · venue partnership",
    owner: "You",
    when: "Yesterday",
    href: "/growth/inbox",
    tone: "warning",
  },
  {
    id: "work_7",
    queue: "approval",
    title: "BFCM VIP early access pack",
    meta: "4 deliverables · agency signed off",
    owner: "You",
    when: "Needs approval",
    href: "/growth/campaigns/camp_bfcm_2026",
    tone: "info",
  },
  {
    id: "work_8",
    queue: "handoff",
    title: "Sipho Dlamini",
    meta: "Agent escalated · asked for a person",
    owner: "You",
    when: "2m ago",
    href: "/growth/inbox",
    tone: "danger",
  },
];

export const seedNotifications: WorkNotification[] = [
  {
    id: "notif_1",
    title: "3 conversations need a reply",
    description: "Thandi, Lebo and Michael are waiting.",
    time: "4m ago",
    href: "/growth/inbox",
    tone: "info",
    group: "Conversations",
    read: false,
  },
  {
    id: "notif_2",
    title: "Agent handed off a conversation",
    description: "Sipho Dlamini asked for a person on WhatsApp.",
    time: "2m ago",
    href: "/growth/inbox",
    tone: "warning",
    group: "Agents",
    read: false,
  },
  {
    id: "notif_3",
    title: "Client approved the BFCM phase pack",
    description: "Ready to schedule across 4 channels.",
    time: "26m ago",
    href: "/growth/campaigns/camp_bfcm_2026",
    tone: "success",
    group: "Campaigns",
    read: false,
  },
  {
    id: "notif_4",
    title: "Callback requested",
    description: "Michael Chen missed your call and asked for the afternoon.",
    time: "1h ago",
    href: "/growth/inbox",
    tone: "warning",
    group: "Requests",
    read: true,
  },
  {
    id: "notif_5",
    title: "Spring renewal delivered",
    description: "1,196 of 1,231 messages delivered.",
    time: "3h ago",
    href: "/growth/campaigns",
    tone: "success",
    group: "Campaigns",
    read: true,
  },
];

export const queueMeta: Record<
  WorkQueue,
  { label: string; description: string }
> = {
  reply: { label: "Needs reply", description: "Assigned conversations waiting on you" },
  request: { label: "Requests due", description: "Open requests with a deadline" },
  callback: { label: "Callbacks", description: "Missed calls and voicemails to return" },
  approval: { label: "Approvals", description: "Work waiting on your sign-off" },
  handoff: { label: "Agent handoffs", description: "Conversations the agent escalated" },
};
