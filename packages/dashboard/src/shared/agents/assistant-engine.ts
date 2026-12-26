import type { MarketingCampaign, MarketingDeliverable } from "../marketing/marketing-types";
import { localInstantInZone, zonedDateKey } from "../lib/timezone";
import type { AgentRun } from "./types";

export type AssistantSource = {
  label: string;
  detail: string;
  href?: string;
};

export type AssistantAnswer = {
  answer: string;
  sources: AssistantSource[];
  affected: AssistantSource[];
  draft?: string;
  intent: "explain" | "summarize" | "draft" | "attention" | "general";
};

export type AssistantConversation = {
  id: string;
  customerName: string;
  channel: string;
  unreadCount: number;
  lastMessageAt: string;
};

export type AssistantEngineInput = {
  question: string;
  pathname: string;
  isAgency: boolean;
  scopeLabel: string;
  campaigns: MarketingCampaign[];
  deliverables: MarketingDeliverable[];
  gates: Array<{
    id: string;
    campaignId: string;
    title: string;
    detail: string;
    owner: string;
    dueLabel: string;
    blocking: boolean;
    done: boolean;
    dependsOn?: string[];
  }>;
  delivery: {
    attempts: Array<{
      id: string;
      campaignId: string | null;
      deliverableId: string;
      status: string;
      destination: string;
    }>;
  };
  conversations: AssistantConversation[];
  taskTitles: string[];
  agentRuns: AgentRun[];
  pendingApprovals: Array<{ runId: string; title: string; actionLabel: string; agentName: string }>;
  campaignId?: string;
  now: number;
  timezone: string;
};

function campaignHref(isAgency: boolean, clientId: string | undefined, campaignId: string) {
  if (isAgency && clientId) return `/agency/clients/${clientId}/campaigns/${campaignId}`;
  if (isAgency) return undefined;
  return `/growth/campaigns/${campaignId}`;
}

function currentCampaign(input: AssistantEngineInput) {
  const pathMatch = input.pathname.match(/\/campaigns\/([^/]+)/);
  const id = input.campaignId ?? (pathMatch ? decodeURIComponent(pathMatch[1]) : undefined);
  if (id) {
    const found = input.campaigns.find((campaign) => campaign.id === id);
    if (found) return found;
  }
  return input.campaigns[0];
}

function explainCampaign(input: AssistantEngineInput): AssistantAnswer {
  const campaign = currentCampaign(input);
  if (!campaign) {
    return {
      intent: "explain",
      answer:
        "There are no campaigns in this workspace yet. Create a campaign first, then ask me to explain blockers or readiness.",
      sources: [{ label: "Campaigns", detail: `None recorded in ${input.scopeLabel}` }],
      affected: [],
    };
  }
  const href = campaignHref(input.isAgency, undefined, campaign.id);
  const items = input.deliverables.filter((item) => item.campaignId === campaign.id);
  const gates = input.gates.filter((gate) => gate.campaignId === campaign.id);
  const attempts = input.delivery.attempts.filter((attempt) => attempt.campaignId === campaign.id);
  const blockers: string[] = [];
  if (campaign.status === "paused") blockers.push("Campaign is paused; scheduled dispatches are held.");
  if (campaign.status === "completed") blockers.push("Campaign is completed; no further work is scheduled.");
  if (campaign.emergencyPaused) blockers.push("Emergency pause is active.");
  const blockingGates = gates.filter(
    (gate) => !gate.done && gate.blocking,
  );
  for (const gate of blockingGates.slice(0, 4)) {
    const deps = (gate.dependsOn ?? [])
      .map((id) => gates.find((item) => item.id === id))
      .filter((dep): dep is NonNullable<typeof dep> => Boolean(dep));
    const openDeps = deps.filter((dep) => !dep.done).map((dep) => dep.title);
    blockers.push(
      `Task “${gate.title}” is open (${gate.owner}${gate.dueLabel ? ` · due ${gate.dueLabel}` : ""})${openDeps.length ? ` · dependent on ${openDeps.join(", ")}` : ""}.`,
    );
  }
  const needsReview = items.filter((item) =>
    ["needs_review", "changes_requested"].includes(item.status),
  );
  if (needsReview.length) {
    blockers.push(
      `${needsReview.length} content item${needsReview.length === 1 ? "" : "s"} need review or changes (${needsReview[0].title}).`,
    );
  }
  const drafts = items.filter((item) => item.status === "draft");
  if (drafts.length) {
    blockers.push(
      `${drafts.length} draft content item${drafts.length === 1 ? "" : "s"} not submitted for review (${drafts[0].title}).`,
    );
  }
  const failedAttempts = attempts.filter((attempt) =>
    ["failed", "unknown", "held"].includes(attempt.status),
  );
  if (failedAttempts.length) {
    blockers.push(
      `${failedAttempts.length} delivery attempt${failedAttempts.length === 1 ? "" : "s"} failed, held or unknown.`,
    );
  }
  const sources: AssistantSource[] = [
    {
      label: campaign.name,
      detail: `Campaign · ${campaign.status} · ${campaign.dateRange}`,
      href,
    },
  ];
  if (campaign.plan) {
    sources.push({
      label: "Campaign plan",
      detail: `${campaign.plan.objective} · target ${campaign.plan.target ?? "not set"} · ${campaign.plan.owner ?? "no owner"}`,
      href: href ? `${href}?stage=Plan` : undefined,
    });
  }
  if (blockingGates.length) {
    sources.push({
      label: "Open plan tasks",
      detail: blockingGates.map((gate) => gate.title).join(", "),
      href: href ? `${href}?stage=Plan` : undefined,
    });
  }
  if (needsReview.length) {
    sources.push({
      label: "Content review",
      detail: needsReview.map((item) => `${item.title} v${item.version}`).join(", "),
    });
  }
  if (failedAttempts.length) {
    sources.push({
      label: "Delivery attempts",
      detail: failedAttempts.map((attempt) => `${attempt.destination} (${attempt.status})`).join(", "),
    });
  }
  const affected: AssistantSource[] = [
    ...blockingGates.slice(0, 4).map((gate) => ({
      label: gate.title,
      detail: `Open task · ${gate.owner}`,
      href: href ? `${href}?stage=Plan` : undefined,
    })),
    ...needsReview.slice(0, 3).map((item) => ({
      label: item.title,
      detail: `Content v${item.version} · ${item.status.replaceAll("_", " ")}`,
      href: input.isAgency ? undefined : `/growth/content?view=reviews&item=${encodeURIComponent(item.id)}`,
    })),
    ...failedAttempts.slice(0, 3).map((attempt) => ({
      label: attempt.destination,
      detail: `Delivery ${attempt.status}`,
      href: href ? `${href}?stage=Launch` : undefined,
    })),
  ];
  const answer = blockers.length
    ? `${campaign.name} has ${blockers.length} blocker${blockers.length === 1 ? "" : "s"}:\n\n• ${blockers.join("\n• ")}\n\nResolve the open blockers, then recheck readiness. Nothing has been changed.`
    : `${campaign.name} has no blocking issues recorded right now. Next action: ${campaign.nextActionLabel || "continue the plan"}.`;
  return { intent: "explain", answer, sources, affected };
}

function summarizeUnread(input: AssistantEngineInput): AssistantAnswer {
  const unread = input.conversations.filter((item) => item.unreadCount > 0);
  if (!unread.length) {
    return {
      intent: "summarize",
      answer: "No unread conversations right now.",
      sources: [{ label: "Inbox", detail: `${input.conversations.length} conversation${input.conversations.length === 1 ? "" : "s"} checked` }],
      affected: [],
    };
  }
  const sorted = [...unread].sort(
    (left, right) => Date.parse(right.lastMessageAt) - Date.parse(left.lastMessageAt),
  );
  const lines = sorted
    .slice(0, 5)
    .map((item) => `${item.customerName} (${item.channel} · ${item.unreadCount} unread)`);
  return {
    intent: "summarize",
    answer: `${unread.length} conversation${unread.length === 1 ? "" : "s"} need a reply:\n\n• ${lines.join("\n• ")}${unread.length > 5 ? `\n• +${unread.length - 5} more` : ""}\n\nOpen Inbox to reply manually, or hand this summary to an active agent.`,
    sources: [
      { label: "Inbox conversations", detail: `${input.conversations.length} threads in ${input.scopeLabel}`, href: input.isAgency ? undefined : "/growth/inbox" },
    ],
    affected: sorted.slice(0, 5).map((item) => ({
      label: item.customerName,
      detail: `${item.channel} · ${item.unreadCount} unread`,
      href: input.isAgency ? undefined : "/growth/inbox",
    })),
  };
}

function attentionAnswer(input: AssistantEngineInput): AssistantAnswer {
  const reviews = input.deliverables.filter((item) =>
    ["needs_review", "changes_requested"].includes(item.status),
  );
  const failedAttempts = input.delivery.attempts.filter((attempt) =>
    ["failed", "unknown", "held"].includes(attempt.status),
  );
  const items: string[] = [];
  const affected: AssistantSource[] = [];
  if (input.pendingApprovals.length) {
    items.push(
      `${input.pendingApprovals.length} agent approval${input.pendingApprovals.length === 1 ? "" : "s"} waiting (${input.pendingApprovals[0].agentName} · ${input.pendingApprovals[0].actionLabel}).`,
    );
    for (const approval of input.pendingApprovals.slice(0, 4)) {
      affected.push({
        label: approval.actionLabel,
        detail: `${approval.agentName} · ${approval.title}`,
        href: input.isAgency ? undefined : "/growth/agents?tab=approvals",
      });
    }
  }
  if (reviews.length) {
    items.push(
      `${reviews.length} content item${reviews.length === 1 ? "" : "s"} need review or changes.`,
    );
    for (const item of reviews.slice(0, 3)) {
      affected.push({
        label: item.title,
        detail: `Content v${item.version} · ${item.status.replaceAll("_", " ")}`,
        href: input.isAgency ? undefined : `/growth/content?view=reviews&item=${encodeURIComponent(item.id)}`,
      });
    }
  }
  if (failedAttempts.length) {
    items.push(
      `${failedAttempts.length} delivery attempt${failedAttempts.length === 1 ? "" : "s"} failed or held.`,
    );
  }
  if (input.taskTitles.length) {
    items.push(
      `${input.taskTitles.length} open task${input.taskTitles.length === 1 ? "" : "s"} assigned to you (${input.taskTitles.slice(0, 3).join(", ")}).`,
    );
  }
  const unread = input.conversations.filter((item) => item.unreadCount > 0).length;
  if (unread) items.push(`${unread} unread conversation${unread === 1 ? "" : "s"}.`);
  const failedRuns = input.agentRuns.filter(
    (run) => run.status === "failed" || run.status === "blocked",
  ).length;
  if (failedRuns) items.push(`${failedRuns} agent run${failedRuns === 1 ? "" : "s"} failed or blocked.`);
  return {
    intent: "attention",
    answer: items.length
      ? `Needs attention in ${input.scopeLabel}:\n\n• ${items.join("\n• ")}\n\nNothing was changed.`
      : `Nothing needs attention in ${input.scopeLabel} right now.`,
    sources: [
      { label: "Workspace records", detail: `${input.campaigns.length} campaigns · ${input.deliverables.length} content items · ${input.agentRuns.length} agent runs` },
    ],
    affected,
  };
}

function draftAnswer(input: AssistantEngineInput, question: string): AssistantAnswer {
  const campaign = currentCampaign(input);
  const lower = question.toLowerCase();
  const href = campaign ? campaignHref(input.isAgency, undefined, campaign.id) : undefined;
  const offer = campaign?.brief.offerSummary?.trim();
  const week = campaign?.brief.windowLabel?.trim();
  const topic = /caption|post|social|instagram|facebook/.test(lower)
    ? "social captions"
    : /update|email|newsletter/.test(lower)
      ? "client update"
      : "campaign proposal";
  const brandVoice = input.scopeLabel;
  let draft = "";
  if (topic === "social captions") {
    const subject = campaign?.name ?? "this week’s offer";
    draft = `1. ${subject} — ${offer ?? "made for slow mornings and good company"}.\n2. A little ritual, a lot of flavour. Explore ${subject.toLowerCase()} this week.\n3. Save this post and share your next coffee moment with us.`;
  } else if (topic === "client update") {
    draft = `Hi there,\n\nHere is a short update on ${campaign?.name ?? "the current campaign"}:\n\n• Focus: ${offer ?? "current approved offer"}\n• Window: ${week ?? campaign?.dateRange ?? "current period"}\n• Next step: review the latest draft and confirm any changes.\n\nRegards,\n${input.scopeLabel}`;
  } else {
    draft = `Proposal for ${campaign?.name ?? "this request"}:\n\n• Goal: ${campaign?.brief.goal ?? question}\n• Offer: ${offer ?? "use approved offer copy"}\n• Audience: ${campaign?.brief.intendedAudience ?? campaign?.brief.segments?.[0]?.name ?? "authorised audience"}\n• Next action: review and approve before publishing.\n\nDraft only — nothing has been sent or published.`;
  }
  return {
    intent: "draft",
    answer: `Draft ready in the ${brandVoice} voice. Edit it below; nothing was sent or published.`,
    draft,
    sources: [
      ...(campaign
        ? [{ label: campaign.name, detail: `Campaign brief · ${campaign.status}`, href }]
        : []),
      { label: "Workspace scope", detail: `${input.scopeLabel} · requester-visible records only` },
    ],
    affected: campaign
      ? [{ label: campaign.name, detail: "Proposed draft context", href }]
      : [],
  };
}

export function answerAssistantQuestion(input: AssistantEngineInput): AssistantAnswer {
  const question = input.question.trim();
  const lower = question.toLowerCase();
  if (!question) return attentionAnswer(input);
  if (/unread|summar|summarise|inbox|messages?/.test(lower)) return summarizeUnread(input);
  if (/block|why|stuck|ready|paused|launch|explain/.test(lower)) return explainCampaign(input);
  if (/draft|caption|write|copy|update|newsletter|proposal/.test(lower)) {
    return draftAnswer(input, question);
  }
  if (/attention|overdue|approval|waiting|what.*(needs?|wrong)|todo|to do/.test(lower)) {
    return attentionAnswer(input);
  }
  const campaign = currentCampaign(input);
  const campaignLine = campaign
    ? `Current campaign: ${campaign.name} (${campaign.status}).`
    : "No campaign is selected.";
  return {
    intent: "general",
    answer: `I can explain blockers, summarise unread messages, list what needs attention or draft editable proposals for ${input.scopeLabel}. ${campaignLine} Ask a specific question, or hand the request to an active agent.`,
    sources: [
      { label: "Workspace context", detail: `${input.campaigns.length} campaigns · ${input.deliverables.length} content items · ${input.agentRuns.length} agent runs` },
    ],
    affected: [],
  };
}

export function assistantSuggestedPrompts(input: {
  pathname: string;
  hasCampaign: boolean;
  isAgency: boolean;
}) {
  const prompts: Array<{ label: string; question: string }> = [];
  if (input.hasCampaign) {
    prompts.push({ label: "Explain blockers", question: "Why is this campaign blocked and what evidence supports it?" });
  }
  prompts.push({ label: "What needs attention?", question: "What needs attention in this workspace right now?" });
  if (!input.isAgency) {
    prompts.push({ label: "Summarise unread messages", question: "Summarise the unread conversations." });
  }
  prompts.push({ label: "Draft a caption", question: "Draft two short social captions for our current offer." });
  return prompts;
}

export function assistantContextLabel(input: {
  pathname: string;
  scopeLabel: string;
  campaignName?: string;
}) {
  const parts: string[] = [];
  if (input.campaignName) parts.push(`Campaign · ${input.campaignName}`);
  else if (input.pathname.includes("/content")) parts.push("Content Studio");
  else if (input.pathname.includes("/inbox")) parts.push("Inbox");
  else if (input.pathname.includes("/agents")) parts.push("Agents");
  else if (input.pathname.includes("/tasks")) parts.push("Tasks");
  else parts.push("Current page");
  parts.push(input.scopeLabel);
  return parts.join(" · ");
}

export function localToday(now: number, timezone: string) {
  return zonedDateKey(now, timezone);
}

export function localInstant(now: number, timezone: string) {
  return localInstantInZone(
    `${zonedDateKey(now, timezone)}T00:00`,
    timezone,
  );
}
