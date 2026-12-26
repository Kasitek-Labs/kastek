import * as React from "react";
import { Button } from "@kasitek-labs/ui/button";
import { Checkbox } from "@kasitek-labs/ui/checkbox";
import { Input } from "@kasitek-labs/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@kasitek-labs/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@kasitek-labs/ui/dialog";
import {
  ArrowLeft,
  ArrowRight,
  BookingsIcon,
  CalendarDays,
  Check,
  ChevronDown,
  Clock3,
  Copy,
  Megaphone,
  Plus,
  RotateCcw,
  Send,
  Sparkles,
  Trash2,
  Users,
} from "@/shared/icons";
import { LabPill } from "@/shared/components/lab-page";
import { ChannelFormatIcon } from "./shared-composer";
import "./marketing-layout.css";
import { defaultDestinations } from "./lab-state";
import { awaitChange, useMarketingStore } from "./marketing-store";
import { CHANNEL_META, CAMPAIGN_MODE_LABEL } from "./marketing-fixtures";
import type {
  CampaignBrief,
  CampaignPlaybook,
  CampaignReviewCadence,
  MarketingCampaign,
  ChannelFormat,
  MarketingDeliverable,
  CampaignMode,
} from "./marketing-types";
import {
  objectives,
  applyPlan,
  blankBrief,
  blankPlan,
  buildPhases,
  planError,
  planFor,
  money,
  normalizeReviewCadence,
  reviewCadenceFor,
  reviewCadenceLabel,
  REVIEW_CADENCE_OPTIONS,
  nextReviewAtFor,
  type CampaignPlan,
} from "./campaign-planning";
import { dayLabel, editPatch } from "./editorial";
import {
  availableTimeZones,
  localInstantInZone,
  resolveTimeZone,
  wallTimeInZone,
} from "../lib/timezone";

export const fieldStyle =
  "h-9 min-w-0 w-full rounded-md border bg-background px-2.5 text-sm font-normal text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40";

const EMPTY_SELECT_VALUE = "__empty__";

export function Field({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="grid min-w-0 gap-1.5 text-xs font-medium text-foreground">
      <span className="flex items-baseline justify-between gap-2">
        <span>{title}</span>
        {hint && <span className="font-normal text-muted-foreground">{hint}</span>}
      </span>
      {children}
    </label>
  );
}

function Numeric({
  title,
  hint,
  placeholder,
  value,
  change,
  money: isMoney = false,
}: {
  title: string;
  hint?: string;
  placeholder?: string;
  value?: number;
  change: (n?: number) => void;
  money?: boolean;
}) {
  return (
    <Field title={title} hint={hint}>
      <Input
        type="number"
        min={0}
        placeholder={placeholder}
        step={isMoney ? "0.01" : "any"}
        value={value == null ? "" : value / (isMoney ? 100 : 1)}
        onChange={(e) =>
          change(
            e.target.value === ""
              ? undefined
              : isMoney
                ? Math.round(e.target.valueAsNumber * 100)
                : e.target.valueAsNumber,
          )
        }
      />
    </Field>
  );
}

export function newCampaign(
  mode: CampaignMode = "quick_send",
  pb?: CampaignPlaybook,
  timezone = "UTC",
): MarketingCampaign {
  return {
    id: crypto.randomUUID(),
    name: pb?.name ?? "",
    subtitle: "",
    mode,
    status: "planning",
    duration: mode === "ongoing" ? "open" : "fixed",
    startMonth: "",
    dateRange: "Undated",
    nextActionLabel: "Plan campaign",
    channels: pb?.channels ?? [],
    phases: buildPhases(mode, pb?.id === "pb_bfcm"),
    plan: { ...blankPlan(), objective: "Promotion", metric: objectives.Promotion },
    brief: {
      ...blankBrief(timezone),
      offerSummary: pb?.defaultOffer ?? "",
      promoCode: pb?.defaultCode ?? "",
    },
    suppressRecentBuyers: false,
    emergencyPaused: false,
    reviewCadence: "weekly",
    reviewDecisions: [],
    carryOverPolicy: "reset",
  };
}

function duplicateWork(item: MarketingDeliverable, c: MarketingCampaign): MarketingDeliverable {
  return {
    id: crypto.randomUUID(),
    campaignId: c.id,
    title: item.title,
    owner: planFor(c).owner,
    format: item.format,
    phaseKey: c.phases.find((p) => p.key === item.phaseKey)?.key ?? c.phases[0].key,
    body: item.body,
    headline: item.headline,
    channelLabel: item.channelLabel,
    thumbnail: item.thumbnail,
    editorial: { mediaIds: item.editorial?.mediaIds, placement: item.editorial?.placement },
    ctaLabel: item.ctaLabel,
    version: 1,
    comments: [],
    status: "draft",
    scheduledDate: "",
    scheduledTime: "",
    scheduledDayLabel: "Unscheduled",
  };
}

function patchCopy(value: string, from: CampaignBrief, to: CampaignBrief) {
  return (
    ["offerSummary", "promoCode", "landingUrl", "windowLabel", "utmCampaign", "exclusions"] as const
  ).reduce(
    (copy, key) =>
      from[key] && from[key] !== to[key] ? copy.replaceAll(from[key], () => to[key]) : copy,
    value,
  );
}

type StepKey = "type" | "goal" | "channels" | "details" | "review";
type ObjectiveKey = keyof typeof objectives;

const TYPE_CARDS: {
  mode: CampaignMode;
  title: string;
  badge: string;
  description: string;
  detail: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  {
    mode: "quick_send",
    title: "Quick push",
    badge: "Fast setup",
    description: "A single promotion, announcement, or direct message.",
    detail: "No phases or complex scheduling — go straight to drafting.",
    icon: Send,
  },
  {
    mode: "multi_phase",
    title: "Planned launch",
    badge: "Fixed window",
    description: "A multi-phase launch with start and end dates.",
    detail: "Includes editable teaser, launch, and cleanup phases.",
    icon: CalendarDays,
  },
  {
    mode: "ongoing",
    title: "Ongoing programme",
    badge: "Open-ended",
    description: "Always-on lead gen, loyalty, or recurring rhythm.",
    detail: "No end date — managed by review cadence and monthly pacing.",
    icon: RotateCcw,
  },
];

const PRIMARY_OBJECTIVES: {
  key: ObjectiveKey;
  title: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  {
    key: "Promotion",
    title: "Promotion",
    description: "Limited-time deal, discount, or bundle",
    icon: Sparkles,
  },
  {
    key: "Sales",
    title: "Sales",
    description: "Drive direct product orders or revenue",
    icon: Megaphone,
  },
  {
    key: "Bookings",
    title: "Bookings",
    description: "Fill appointments, tables, or slots",
    icon: BookingsIcon,
  },
  {
    key: "Leads",
    title: "Leads",
    description: "Capture enquiries or form sign-ups",
    icon: Users,
  },
  {
    key: "Announcement",
    title: "Announcement",
    description: "Share news or updates — no offer needed",
    icon: Send,
  },
  {
    key: "Retention",
    title: "Retention",
    description: "Bring back past buyers or VIP members",
    icon: RotateCcw,
  },
];

const SECONDARY_OBJECTIVES: ObjectiveKey[] = ["Audience growth", "Attendance", "Custom"];
const PUBLIC_CHANNELS: ChannelFormat[] = ["social", "ad", "blog", "landing_page"];
const DIRECT_CHANNELS: ChannelFormat[] = ["whatsapp", "email"];

export type CampaignBriefCreated = {
  campaign: MarketingCampaign;
  partial: boolean;
  step: "type" | "goal" | "channels" | "details" | "review";
};

export function CampaignBriefDialog({
  campaign,
  playbook,
  onClose,
  onCreated,
  duplicateId,
  templateId,
  initialStep,
}: {
  duplicateId?: string | null;
  templateId?: string | null;
  campaign?: MarketingCampaign;
  playbook?: CampaignPlaybook;
  onClose: () => void;
  onCreated?: (result: CampaignBriefCreated) => void;
  initialStep?: "type" | "goal" | "channels" | "details" | "review";
}) {
  const {
    state,
    campaigns,
    deliverables,
    playbooks,
    offline,
    connections,
    mutate,
    now,
    actor,
    templates,
    workspaceTimeZone,
    isLiveMode,
    createCampaign,
    updateCampaign,
    savePostDraftLive,
  } = useMarketingStore();
  const template = templates.find((t) => t.id === templateId && t.status === "APPROVED");

  const [draft, setDraft] = React.useState<MarketingCampaign>(() =>
    campaign
      ? {
          ...campaign,
          plan: planFor(campaign),
          brief: {
            ...campaign.brief,
            timezone: resolveTimeZone(
              campaign.brief.timezone,
              campaign.brief.timezone ? "Africa/Johannesburg" : workspaceTimeZone,
            ),
          },
        }
      : newCampaign(playbook?.mode ?? "quick_send", playbook, workspaceTimeZone),
  );
  const [origin, setOrigin] = React.useState(playbook?.id ?? "blank");
  const [showStarters, setShowStarters] = React.useState(Boolean(playbook || duplicateId));
  const [error, setError] = React.useState("");
  const [stepIndex, setStepIndex] = React.useState(() => {
    const key =
      campaign && campaign.setupComplete === false ? campaign.setupStep : initialStep;
    if (!key) return 0;
    const keys = campaign
      ? ["goal", "channels", "details", "review"]
      : ["type", "goal", "channels", "details", "review"];
    const mapped = key === "type" && campaign ? "goal" : key;
    const index = keys.indexOf(mapped);
    return index >= 0 ? index : 0;
  });
  const [checked, setChecked] = React.useState<string[]>([]);
  const [reconfirmed, setReconfirmed] = React.useState(false);

  const [showDiscount, setShowDiscount] = React.useState(
    Boolean(
      campaign?.plan?.discount != null ||
        campaign?.plan?.priceMinor != null ||
        campaign?.brief.promoCode ||
        playbook?.defaultCode,
    ),
  );
  const [showCapacity, setShowCapacity] = React.useState(
    Boolean(campaign?.plan?.availability != null),
  );
  const [showChannelSplit, setShowChannelSplit] = React.useState(
    Boolean(campaign && Object.keys(campaign.plan?.allocation ?? {}).length > 0),
  );
  const [showAdvanced, setShowAdvanced] = React.useState(false);
  const [quickTiming, setQuickTiming] = React.useState<"later" | "date">(
    campaign?.plan?.start ? "date" : "later",
  );
  const [reviewCadence, setReviewCadence] = React.useState<CampaignReviewCadence>(() =>
    campaign ? reviewCadenceFor(campaign) : "weekly",
  );

  const lock = React.useRef(false);
  const plan = draft.plan!;
  const brief = draft.brief;
  const from = campaigns.find((c) => c.id === origin);
  const blueprint = playbooks.find((pb) => pb.id === origin);
  const copied = from
    ? deliverables.filter(
        (item) => item.campaignId === from.id && draft.channels.includes(item.format),
      )
    : [];

  const edit = (patch: Partial<MarketingCampaign>) => {
    setDraft((old) => ({ ...old, ...patch }));
    setError("");
  };
  const updatePlan = (patch: Partial<CampaignPlan>) => edit({ plan: { ...plan, ...patch } });
  const updateBrief = (patch: Partial<CampaignBrief>) => edit({ brief: { ...brief, ...patch } });

  // Decision-tree branch flags
  const isQuick = draft.mode === "quick_send";
  const isOngoing = draft.mode === "ongoing" || draft.duration === "open";
  const isMultiPhase = draft.mode === "multi_phase";
  const obj = plan.objective;

  const isOfferObjective = obj === "Promotion" || obj === "Sales" || obj === "Retention";
  const isBookingObjective = obj === "Bookings" || obj === "Attendance";
  const isLeadObjective = obj === "Leads";
  const isAnnouncementObjective = obj === "Announcement" || obj === "Audience growth";

  const hasDirectChannel = draft.channels.some((c) => c === "whatsapp" || c === "email");
  const hasPaidChannel = draft.channels.includes("ad");
  const hasBillableChannel = hasPaidChannel || draft.channels.includes("whatsapp");
  const showBudgetSection = hasPaidChannel || (!isQuick && hasBillableChannel);

  const detailsLabel = isBookingObjective
    ? "Booking & timing"
    : isOfferObjective
      ? "Offer & timing"
      : isLeadObjective
        ? "Capture & timing"
        : isOngoing
          ? "Cadence & pacing"
          : isMultiPhase
            ? "Window & phases"
            : "Timing & link";

  const steps: { key: StepKey; label: string }[] = React.useMemo(() => {
    const list: { key: StepKey; label: string }[] = [];
    if (!campaign) list.push({ key: "type", label: "Type" });
    list.push({ key: "goal", label: "Goal" });
    list.push({ key: "channels", label: "Channels" });
    list.push({ key: "details", label: detailsLabel });
    list.push({ key: "review", label: campaign ? "Review changes" : "Review" });
    return list;
  }, [campaign, detailsLabel]);

  const safeIndex = Math.min(stepIndex, steps.length - 1);
  const currentStep = steps[safeIndex];
  const isFirst = safeIndex === 0;
  const isLast = safeIndex === steps.length - 1;

  const next = applyPlan(
    {
      ...draft,
      name: draft.name.trim(),
      duration: isOngoing ? "open" : "fixed",
    },
    {
      ...plan,
      end: isOngoing ? "" : plan.end,
      metric:
        plan.metric.trim() ||
        objectives[plan.objective] ||
        (isAnnouncementObjective ? "Delivered messages" : "Campaign results"),
    },
    {
      ...brief,
      measurement:
        brief.measurement ||
        (isOngoing
          ? `${reviewCadenceLabel(reviewCadence)} pacing & outcome review`
          : brief.measurement),
    },
  );

  const impacts =
    campaign &&
    JSON.stringify([campaign.brief, campaign.plan, campaign.channels]) !==
      JSON.stringify([next.brief, next.plan, next.channels])
      ? deliverables.filter((i) => i.campaignId === campaign.id)
      : [];

  const canChange = (item: MarketingDeliverable) =>
    !item.templateName && item.status !== "published" && item.status !== "live";

  function selectMode(mode: CampaignMode) {
    edit({
      mode,
      duration: mode === "ongoing" ? "open" : "fixed",
      phases: buildPhases(mode, origin === "pb_bfcm"),
      plan: mode === "ongoing" ? { ...plan, end: "" } : plan,
    });
  }

  function selectObjective(nextObj: ObjectiveKey) {
    const defaultMetric = objectives[nextObj];
    updatePlan({
      objective: nextObj,
      metric:
        nextObj === "Custom"
          ? plan.objective === "Custom"
            ? plan.metric
            : ""
          : defaultMetric,
    });
  }

  function toggleChannel(format: ChannelFormat) {
    const selected = draft.channels.includes(format);
    const channels = selected
      ? draft.channels.filter((x) => x !== format)
      : [...draft.channels, format];
    const allocation = { ...plan.allocation };
    if (selected) delete allocation[format];
    edit({ channels, plan: { ...plan, allocation } });
  }

  function chooseStarter(value: string) {
    if (value === "blank") {
      setOrigin("blank");
      setDraft(newCampaign("quick_send", undefined, workspaceTimeZone));
      setReviewCadence("weekly");
      setShowDiscount(false);
      setShowCapacity(false);
      setReconfirmed(false);
      setError("");
      return;
    }
    const pb = playbooks.find((item) => item.id === value);
    const source = campaigns.find((item) => item.id === value);
    const nextDraft = newCampaign(
      source?.mode ?? pb?.mode ?? "quick_send",
      pb,
      workspaceTimeZone,
    );
    if (source) {
      nextDraft.name = source.name + " · Copy";
      nextDraft.channels = [...source.channels];
      nextDraft.duration = source.duration ?? (source.mode === "ongoing" ? "open" : "fixed");
      nextDraft.phases = source.phases.map((p) => ({
        ...p,
        id: crypto.randomUUID(),
        start: undefined,
        end: undefined,
        window: "Undated",
      }));
      nextDraft.plan = {
        ...blankPlan(),
        objective: planFor(source).objective,
        metric: planFor(source).metric,
      };
      nextDraft.brief.goal = source.brief.goal;
      nextDraft.brief.offerSummary = source.brief.offerSummary;
      nextDraft.reviewCadence = reviewCadenceFor(source);
      nextDraft.reviewDecisions = source.reviewDecisions
        ? structuredClone(source.reviewDecisions)
        : [];
      nextDraft.carryOverPolicy = source.carryOverPolicy ?? "reset";
    }
    setOrigin(value);
    setDraft(nextDraft);
    setReviewCadence(reviewCadenceFor(nextDraft));
    setShowDiscount(Boolean(pb?.defaultCode));
    setReconfirmed(false);
    setError("");
  }

  React.useEffect(() => {
    if (duplicateId && campaigns.some((c) => c.id === duplicateId)) {
      chooseStarter(duplicateId);
      setStepIndex(1);
    } else if (playbook) {
      setStepIndex(1);
    }
    if (template) {
      edit({ name: template.name, channels: ["whatsapp"] });
      setStepIndex(1);
    }
  }, []);

  function validateStep(stepKey: StepKey): string {
    if (stepKey === "goal") {
      if (!draft.name.trim()) return "Give this campaign a name to continue.";
      if (obj === "Custom" && !plan.metric.trim()) {
        return "Enter a primary metric for your custom objective.";
      }
      if (plan.target != null && (!Number.isFinite(plan.target) || plan.target <= 0)) {
        return "Target must be a positive number.";
      }
    }
    if (stepKey === "channels") {
      if (!draft.channels.length) return "Choose at least one channel.";
    }
    if (stepKey === "details") {
      const problem = planError(next.plan!, next.brief);
      if (problem) return problem;
      if (isMultiPhase && draft.phases.some((p) => !p.title.trim())) {
        return "Give each launch phase a title.";
      }
    }
    if (stepKey === "review") {
      if (!draft.name.trim()) return "Enter a campaign name.";
      if (!draft.channels.length) return "Choose at least one channel.";
      const problem = planError(next.plan!, next.brief);
      if (problem) return problem;
      if (from && !reconfirmed && copied.length) {
        return "Confirm you will review the copied prices, offers, and dates.";
      }
    }
    return "";
  }

  function resumableStep(): StepKey {
    for (const step of steps) {
      if (validateStep(step.key)) return step.key;
    }
    return "review";
  }

  function goNext() {
    const issue = validateStep(currentStep.key);
    if (issue) {
      setError(issue);
      return;
    }
    setError("");
    if (!isLast) {
      setStepIndex((i) => Math.min(i + 1, steps.length - 1));
    } else {
      persist(false);
    }
  }

  async function persistLive(
    asDraft: boolean,
    resumeStep: "type" | "goal" | "channels" | "details" | "review",
    savedShape: Pick<MarketingCampaign, "setupComplete" | "setupStep" | "nextActionLabel">,
  ) {
    if (!["owner", "editor"].includes(actor)) {
      setError("Editing access required.");
      return false;
    }
    const cadence = normalizeReviewCadence(next.reviewCadence ?? reviewCadence);
    if (campaign) {
      const previousZone = resolveTimeZone(campaign.brief.timezone, "Africa/Johannesburg");
      const nextZone = resolveTimeZone(next.brief.timezone, previousZone);
      const cadenceChanged = reviewCadenceFor(campaign) !== cadence;
      const shouldRefreshNextReview =
        cadenceChanged ||
        (!campaign.nextReviewAt &&
          (campaign.duration === "open" ||
            campaign.mode === "ongoing" ||
            next.duration === "open" ||
            next.mode === "ongoing"));
      const nextReviewAt = shouldRefreshNextReview
        ? nextReviewAtFor({ ...campaign, reviewCadence: cadence }, now, nextZone)
        : campaign.nextReviewAt;
      const updatedPlan = {
        ...next.plan!,
        revision: plan.revision + 1,
        history: [
          ...plan.history,
          { at: now, actor, revision: plan.revision, brief: campaign.brief },
        ],
      };
      const result = await awaitChange(
        updateCampaign(campaign.id, {
          name: next.name,
          channels: next.channels,
          duration: next.duration,
          plan: updatedPlan,
          brief: next.brief,
          dateRange: next.dateRange,
          startMonth: next.startMonth,
          phases: next.phases,
          reviewCadence: cadence,
          carryOverPolicy: next.carryOverPolicy ?? campaign.carryOverPolicy ?? "reset",
          nextReviewAt,
          ...savedShape,
        }),
      );
      if (!result.ok) {
        setError(result.error ?? "Could not save campaign brief.");
        return false;
      }
      if (!asDraft && savePostDraftLive) {
        for (const item of deliverables.filter((i) =>
          impacts.some((d) => d.id === i.id),
        )) {
          if (["published", "live"].includes(item.status)) {
            if (checked.includes(item.id)) {
              await savePostDraftLive({
                ...duplicateWork(item, campaign),
                title: "Correction · " + item.title,
                body: patchCopy(item.body, campaign.brief, next.brief),
              });
            }
            continue;
          }
          if (!canChange(item) || !checked.includes(item.id)) continue;
          const updated = structuredClone(item);
          if (
            previousZone !== nextZone &&
            updated.scheduledDate &&
            /^\d{2}:\d{2}$/.test(updated.scheduledTime)
          ) {
            const instant = localInstantInZone(
              updated.scheduledDate + "T" + updated.scheduledTime,
              previousZone,
            );
            if (Number.isFinite(instant)) {
              const wall = wallTimeInZone(instant, nextZone);
              updated.scheduledDate = wall.slice(0, 10);
              updated.scheduledTime = wall.slice(11, 16);
              updated.scheduledDayLabel = dayLabel(updated.scheduledDate);
            }
          }
          updated.body = patchCopy(updated.body, campaign.brief, next.brief);
          if (updated.headline)
            updated.headline = patchCopy(updated.headline, campaign.brief, next.brief);
          if (updated.destinationUrl === campaign.brief.landingUrl)
            updated.destinationUrl = next.brief.landingUrl;
          if (updated.utmTag)
            updated.utmTag = patchCopy(updated.utmTag, campaign.brief, next.brief);
          await savePostDraftLive({ ...updated, ...editPatch(updated) });
        }
      }
      return true;
    }
    const created: MarketingCampaign = {
      ...next,
      reviewCadence: cadence,
      reviewDecisions: next.reviewDecisions ?? [],
      carryOverPolicy: next.carryOverPolicy ?? "reset",
      ...savedShape,
    };
    if (
      (created.mode === "ongoing" || created.duration === "open") &&
      !created.nextReviewAt
    )
      created.nextReviewAt = nextReviewAtFor(
        created,
        now,
        resolveTimeZone(created.brief.timezone, "Africa/Johannesburg"),
      );
    const result = await awaitChange(createCampaign(created));
    if (!result.ok || !result.id) {
      setError(result.error ?? "Could not create campaign.");
      return false;
    }
    const createdDeliverables: MarketingDeliverable[] = [];
    if (!asDraft && template && created.channels.includes("whatsapp") && !from) {
      createdDeliverables.push({
        id: crypto.randomUUID(),
        campaignId: result.id,
        phaseKey: created.phases[0].key,
        title: template.name,
        body: template.body,
        templateName: template.name,
        owner: created.plan!.owner,
        format: "whatsapp",
        channelLabel: CHANNEL_META.whatsapp.defaultChannel,
        version: 1,
        comments: [],
        status: "draft",
        scheduledDate: "",
        scheduledTime: "",
        scheduledDayLabel: "Unscheduled",
      });
    }
    if (!asDraft) {
      for (const item of copied) createdDeliverables.push(duplicateWork(item, created));
    }
    if (!asDraft && !template && !from && !copied.length && created.mode === "quick_send") {
      for (const format of created.channels) {
        const baseItem: MarketingDeliverable = {
          id: crypto.randomUUID(),
          campaignId: result.id,
          phaseKey: created.phases[0].key,
          title:
            created.name +
            (format === "whatsapp"
              ? " message"
              : format === "email"
                ? " email"
                : format === "social"
                  ? " social post"
                  : " " + CHANNEL_META[format].shortLabel.toLowerCase()),
          body: "",
          owner: created.plan!.owner,
          format,
          channelLabel: CHANNEL_META[format].defaultChannel,
          version: 1,
          comments: [],
          status: "draft",
          scheduledDate: created.plan?.start || "",
          scheduledTime: created.plan?.start ? "09:00" : "",
          scheduledDayLabel: created.plan?.start || "Unscheduled",
        };
        baseItem.destinations = defaultDestinations(baseItem, "Workspace", connections);
        createdDeliverables.push(baseItem);
      }
    }
    if (savePostDraftLive) {
      for (const item of createdDeliverables) await savePostDraftLive(item);
    }
    return true;
  }

  async function persist(asDraft = false) {
    if (lock.current) return;
    if (!asDraft) {
      const issue = validateStep("review");
      if (issue) {
        setError(issue);
        return;
      }
    } else if (!draft.name.trim()) {
      setError("Enter a campaign name before saving a draft.");
      return;
    }

    lock.current = true;
    const resumeStep = asDraft ? resumableStep() : "review";
    const savedShape: Pick<MarketingCampaign, "setupComplete" | "setupStep" | "nextActionLabel"> = {
      setupComplete: !asDraft,
      setupStep: asDraft ? resumeStep : "review",
      nextActionLabel: asDraft ? "Resume setup" : campaign?.nextActionLabel || "Plan campaign",
    };
    if (isLiveMode) {
      try {
        const ok = await persistLive(asDraft, resumeStep, savedShape);
        if (!ok) return;
        onClose();
        if (!campaign)
          onCreated?.({
            campaign: { ...next, ...savedShape },
            partial: asDraft,
            step: resumeStep,
          });
      } finally {
        lock.current = false;
      }
      return;
    }
    const ok = mutate(
      campaign ? "Updated campaign brief · " + next.name : "Created campaign · " + next.name,
      (s) => {
        if (!["owner", "editor"].includes(s.actor)) throw Error("Editing access required.");
        if (campaign) {
          const c = s.campaigns.find((entry) => entry.id === campaign.id);
          if (
            !c ||
            JSON.stringify(c.brief) !== JSON.stringify(campaign.brief) ||
            c.plan?.revision !== campaign.plan?.revision
          )
            throw Error("The brief changed. Reopen it to review the latest version.");
          const updated = {
            ...next.plan!,
            revision: plan.revision + 1,
            history: [...plan.history, { at: now, actor, revision: plan.revision, brief: c.brief }],
          };
          const previousZone = resolveTimeZone(c.brief.timezone, "Africa/Johannesburg");
          const nextZone = resolveTimeZone(next.brief.timezone, previousZone);
          const cadence = normalizeReviewCadence(next.reviewCadence ?? reviewCadence);
          const cadenceChanged = reviewCadenceFor(c) !== cadence;
          const shouldRefreshNextReview =
            cadenceChanged ||
            (!c.nextReviewAt &&
              (c.duration === "open" ||
                c.mode === "ongoing" ||
                next.duration === "open" ||
                next.mode === "ongoing"));
          const nextReviewAt = shouldRefreshNextReview
            ? nextReviewAtFor({ ...c, reviewCadence: cadence }, s.now, nextZone)
            : c.nextReviewAt;
          for (const item of asDraft
            ? []
            : s.deliverables.filter((i) => impacts.some((d) => d.id === i.id))) {
            if (["published", "live"].includes(item.status)) {
              if (checked.includes(item.id))
                s.deliverables.unshift({
                  ...duplicateWork(item, c),
                  title: "Correction · " + item.title,
                  body: patchCopy(item.body, c.brief, next.brief),
                });
              continue;
            }
            const historyPatch = editPatch(item);
            if (
              previousZone !== nextZone &&
              item.scheduledDate &&
              /^\d{2}:\d{2}$/.test(item.scheduledTime)
            ) {
              const instant = localInstantInZone(
                item.scheduledDate + "T" + item.scheduledTime,
                previousZone,
              );
              if (Number.isFinite(instant)) {
                const wall = wallTimeInZone(instant, nextZone);
                item.scheduledDate = wall.slice(0, 10);
                item.scheduledTime = wall.slice(11, 16);
                item.scheduledDayLabel = dayLabel(item.scheduledDate);
              }
            }
            Object.assign(item, historyPatch);
            if (!canChange(item) || !checked.includes(item.id)) continue;
            item.body = patchCopy(item.body, c.brief, next.brief);
            if (item.headline) item.headline = patchCopy(item.headline, c.brief, next.brief);
            if (item.destinationUrl === c.brief.landingUrl)
              item.destinationUrl = next.brief.landingUrl;
            if (item.utmTag) item.utmTag = patchCopy(item.utmTag, c.brief, next.brief);
          }
          if (
            c.channels.some((ch) => ch === "whatsapp" || ch === "email") &&
            !next.channels.some((ch) => ch === "whatsapp" || ch === "email")
          ) {
            delete s.delivery.audiences[c.id];
          } else if (c.channels.some((ch) => ch === "whatsapp" || ch === "email")) {
            const rules = s.delivery.audiences[c.id];
            if (rules?.review) {
              for (const ch of ["whatsapp", "email"] as const) {
                if (!next.channels.includes(ch)) delete rules.review[ch];
              }
            }
          }
          Object.assign(c, {
            name: next.name,
            channels: next.channels,
            duration: next.duration,
            channelMarks: undefined,
            plan: updated,
            brief: next.brief,
            dateRange: next.dateRange,
            startMonth: next.startMonth,
            phases: next.phases,
            reviewCadence: cadence,
            carryOverPolicy: next.carryOverPolicy ?? c.carryOverPolicy ?? "reset",
            nextReviewAt,
            ...savedShape,
          });
        } else {
          if (s.campaigns.some((i) => i.id === next.id)) throw Error("Campaign already created.");
          const cadence = normalizeReviewCadence(next.reviewCadence ?? reviewCadence);
          next.reviewCadence = cadence;
          next.reviewDecisions ??= [];
          next.carryOverPolicy ??= "reset";
          if (
            (next.mode === "ongoing" || next.duration === "open") &&
            !next.nextReviewAt
          )
            next.nextReviewAt = nextReviewAtFor(
              next,
              s.now,
              resolveTimeZone(next.brief.timezone, "Africa/Johannesburg"),
            );
          s.campaigns.unshift({ ...next, ...savedShape });
          if (!asDraft && template && next.channels.includes("whatsapp") && !from) {
            s.deliverables.unshift({
              id: crypto.randomUUID(),
              campaignId: next.id,
              phaseKey: next.phases[0].key,
              title: template.name,
              body: template.body,
              templateName: template.name,
              owner: next.plan!.owner,
              format: "whatsapp",
              channelLabel: CHANNEL_META.whatsapp.defaultChannel,
              version: 1,
              comments: [],
              status: "draft",
              scheduledDate: "",
              scheduledTime: "",
              scheduledDayLabel: "Unscheduled",
            });
          }
          if (!asDraft) {
            for (const item of copied) s.deliverables.unshift(duplicateWork(item, next));
          }
          if (!asDraft && !template && !from && !copied.length && next.mode === "quick_send") {
            for (const format of next.channels) {
              const baseItem: MarketingDeliverable = {
                id: crypto.randomUUID(),
                campaignId: next.id,
                phaseKey: next.phases[0].key,
                title:
                  next.name +
                  (format === "whatsapp"
                    ? " message"
                    : format === "email"
                      ? " email"
                      : format === "social"
                        ? " social post"
                        : " " + CHANNEL_META[format].shortLabel.toLowerCase()),
                body: "",
                owner: next.plan!.owner,
                format,
                channelLabel: CHANNEL_META[format].defaultChannel,
                version: 1,
                comments: [],
                status: "draft",
                scheduledDate: next.plan?.start || "",
                scheduledTime: next.plan?.start ? "09:00" : "",
                scheduledDayLabel: next.plan?.start || "Unscheduled",
              };
              baseItem.destinations = defaultDestinations(baseItem, "Workspace", s.connections);
              s.deliverables.unshift(baseItem);
            }
          }
        }
      },
    );
    lock.current = false;
    if (!ok) return;
    onClose();
    if (!campaign)
      onCreated?.({
        campaign: { ...next, ...savedShape },
        partial: asDraft,
        step: resumeStep,
      });
  }

  function renderChannelCard(format: ChannelFormat) {
    const selected = draft.channels.includes(format);
    const matchingConns = connections.filter((c) => c.format === format);
    const connectedAccounts = matchingConns
      .filter((c) => c.status === "connected")
      .map((c) => c.selectedAccount);
    const expiredConns = matchingConns.filter((c) => c.status === "expired");
    const blocked =
      offline.includes(format) || (matchingConns.length > 0 && connectedAccounts.length === 0);
    const locked =
      selected &&
      !!campaign &&
      campaign.status !== "planning" &&
      deliverables.some((i) => i.campaignId === campaign.id && i.format === format);

    return (
      <div
        key={format}
        className={
          "group relative flex items-start justify-between gap-3 rounded-xl border p-3.5 transition-all " +
          (selected
            ? "border-primary bg-primary/[0.06] ring-1 ring-primary/25"
            : "border-border bg-card/60 hover:border-foreground/25 hover:bg-muted/30")
        }
      >
        <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-3">
          <input
            type="checkbox"
            name={"format_" + format}
            checked={selected}
            disabled={locked}
            onChange={() => toggleChannel(format)}
            className="sr-only"
          />
          <span
            className={
              "mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-md border transition-colors " +
              (selected
                ? "border-primary bg-primary text-primary-foreground"
                : "border-muted-foreground/35 bg-background")
            }
            aria-hidden="true"
          >
            {selected && <Check className="size-3.5" />}
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-2 text-sm font-medium text-foreground">
              <ChannelFormatIcon format={format} className="size-4 shrink-0" />
              <span className="truncate">{CHANNEL_META[format].label}</span>
            </span>
            <span className="mt-1 block truncate text-xs text-muted-foreground">
              {connectedAccounts.length
                ? connectedAccounts.join(" · ")
                : expiredConns.length
                  ? expiredConns.map((c) => c.name + " access expired").join(" · ")
                  : CHANNEL_META[format].defaultChannel}
            </span>
          </span>
        </label>
        <div className="shrink-0">
          {blocked ? (
            <Button
              size="sm"
              variant="outline"
              type="button"
              onClick={() =>
                mutate("Reconnect " + format, (s) => {
                  if (s.actor !== "owner") throw Error("Owner access required.");
                  s.offline = s.offline.filter((f) => f !== format);
                  for (const c of s.connections) {
                    if (c.format === format) {
                      c.status = "connected";
                      c.reason = undefined;
                      c.lastChecked = "just now";
                    }
                  }
                })
              }
            >
              Reconnect
            </Button>
          ) : (
            <LabPill tone={connectedAccounts.length ? "success" : "neutral"}>
              {format === "ad"
                ? "Export"
                : format === "landing_page"
                  ? "Manual"
                  : connectedAccounts.length
                    ? `${connectedAccounts.length} ready`
                    : "Ready"}
            </LabPill>
          )}
        </div>
      </div>
    );
  }

  const nextWorkspaceStage =
    isQuick && !hasDirectChannel
      ? "Content — draft your post immediately (Audience skipped)"
      : isQuick && hasDirectChannel
        ? "Audience — confirm eligible opted-in contacts"
        : "Plan — organize phases, deliverables, and review gates";

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className="kasitek-campaign-dialog flex max-h-[88vh] w-[94vw] sm:max-w-[720px] flex-col gap-0 overflow-hidden p-0"
        onCloseAutoFocus={(event) => {
          const trigger = document.getElementById("new-campaign-trigger");
          if (!trigger) return;
          event.preventDefault();
          trigger.focus();
        }}
      >
        {/* Top Header + Adaptive Stepper */}
        <div className="kasitek-campaign-dialog-header border-b bg-muted/20 px-6 pt-5 pb-4">
          <DialogHeader className="space-y-1">
            <div className="kasitek-campaign-dialog-title-row flex items-center justify-between gap-3 pr-8">
              <DialogTitle className="text-lg font-semibold tracking-tight">
                {campaign ? "Edit campaign brief" : "New campaign"}
              </DialogTitle>
              {!campaign && (
                <span className="rounded-full border bg-background/70 px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                  Step {safeIndex + 1} of {steps.length}
                </span>
              )}
            </div>
            <DialogDescription className="kasitek-campaign-dialog-description text-xs text-muted-foreground">
              {currentStep.key === "type" &&
                "Choose the campaign shape — each step adapts to what you pick."}
              {currentStep.key === "goal" &&
                "Name your campaign and pick the objective so we only show relevant details."}
              {currentStep.key === "channels" &&
                "Pick where this will run. Public channels skip contact lists automatically."}
              {currentStep.key === "details" &&
                "Only the fields needed for your chosen type, objective, and channels."}
              {currentStep.key === "review" &&
                "Confirm your plan before entering the campaign workspace."}
            </DialogDescription>
          </DialogHeader>

          {/* Horizontal Adaptive Stepper */}
          <nav
            aria-label="Campaign setup steps"
            className="kasitek-campaign-stepper mt-4 flex items-center gap-2 overflow-x-auto pb-0.5"
          >
            {steps.map((s, idx) => {
              const active = idx === safeIndex;
              const done = idx < safeIndex;
              const reachable = Boolean(campaign) || idx <= safeIndex;
              return (
                <React.Fragment key={s.key}>
                  <Button
                    type="button"
                    variant="ghost"
                    disabled={!reachable}
                    onClick={() => {
                      if (reachable) {
                        setError("");
                        setStepIndex(idx);
                      }
                    }}
                    className={
                      "inline-flex h-auto shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium transition-colors hover:bg-transparent hover:text-current " +
                      (active
                        ? "bg-primary text-primary-foreground shadow-xs"
                        : done
                          ? "bg-primary/12 text-primary hover:bg-primary/20"
                          : reachable
                            ? "bg-muted text-foreground hover:bg-muted/80"
                            : "text-muted-foreground/70")
                    }
                  >
                    <span
                      className={
                        "flex size-4 items-center justify-center rounded-full text-[10px] font-semibold " +
                        (active
                          ? "bg-primary-foreground/20 text-primary-foreground"
                          : done
                            ? "bg-primary text-primary-foreground"
                            : "bg-muted-foreground/15 text-muted-foreground")
                      }
                    >
                      {done ? <Check className="size-2.5" /> : idx + 1}
                    </span>
                    <span>{s.label}</span>
                  </Button>
                  {idx < steps.length - 1 && (
                    <span
                      className="kasitek-campaign-stepper-connector h-px min-w-2 flex-1 bg-border"
                      aria-hidden="true"
                    />
                  )}
                </React.Fragment>
              );
            })}
          </nav>
        </div>

        {/* Scrollable Step Body */}
        <div className="kasitek-campaign-dialog-body min-h-0 flex-1 overflow-y-auto px-6 py-5">
          {error && (
            <div
              role="alert"
              className="mb-4 rounded-lg border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-xs font-medium text-destructive"
            >
              {error}
            </div>
          )}

          {/* STEP 1: CAMPAIGN TYPE */}
          {currentStep.key === "type" && (
            <div className="space-y-5">
              <div className="grid gap-3">
                {TYPE_CARDS.map((card) => {
                  const Icon = card.icon;
                  const active = draft.mode === card.mode;
                  return (
                    <Button
                      key={card.mode}
                      type="button"
                      variant="ghost"
                      onClick={() => selectMode(card.mode)}
                      className={
                        "group flex h-auto w-full items-start justify-start gap-4 whitespace-normal rounded-xl border p-4 text-left transition-all hover:bg-transparent " +
                        (active
                          ? "border-primary bg-primary/[0.06] ring-1 ring-primary/25"
                          : "border-border bg-card/60 hover:border-foreground/25 hover:bg-muted/30")
                      }
                    >
                      <span
                        className={
                          "mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-lg border transition-colors " +
                          (active
                            ? "border-primary/30 bg-primary text-primary-foreground"
                            : "border-border bg-muted/50 text-muted-foreground group-hover:text-foreground")
                        }
                      >
                        <Icon className="size-5" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-foreground">
                            {card.title}
                          </span>
                          <LabPill tone={active ? "info" : "neutral"}>{card.badge}</LabPill>
                        </span>
                        <span className="mt-1 block text-xs text-foreground/90">
                          {card.description}
                        </span>
                        <span className="mt-0.5 block text-[11px] text-muted-foreground">
                          {card.detail}
                        </span>
                      </span>
                      <span
                        className={
                          "mt-1 flex size-5 shrink-0 items-center justify-center rounded-full border " +
                          (active
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-muted-foreground/30")
                        }
                      >
                        {active && <Check className="size-3" />}
                      </span>
                    </Button>
                  );
                })}
              </div>

              {/* Optional Starter / Playbook Drawer */}
              <div className="rounded-xl border bg-muted/20 p-3.5">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setShowStarters((v) => !v)}
                  className="flex h-auto w-full items-center justify-between whitespace-normal text-left text-xs font-medium text-muted-foreground hover:bg-transparent hover:text-foreground"
                >
                  <span className="flex items-center gap-2">
                    <Copy className="size-3.5" />
                    <span>
                      {blueprint
                        ? `Starting from playbook: ${blueprint.name}`
                        : from
                          ? `Copying: ${from.name}`
                          : "Or start from a playbook or copy an existing campaign"}
                    </span>
                  </span>
                  <ChevronDown
                    className={"size-4 transition-transform " + (showStarters ? "rotate-180" : "")}
                  />
                </Button>
                {showStarters && (
                  <div className="mt-3 space-y-3 border-t pt-3">
                    <div className="flex flex-wrap gap-1.5">
                      <Button
                        type="button"
                        variant="ghost"
                        onClick={() => chooseStarter("blank")}
                        className={
                          "h-auto rounded-full border px-3 py-1 text-xs transition-colors hover:bg-transparent hover:text-current " +
                          (origin === "blank"
                            ? "border-primary bg-primary/10 font-medium text-primary"
                            : "border-border bg-background font-normal text-muted-foreground hover:text-foreground")
                        }
                      >
                        Start blank
                      </Button>
                      {playbooks.map((pb) => (
                        <Button
                          key={pb.id}
                          type="button"
                          variant="ghost"
                          onClick={() => chooseStarter(pb.id)}
                          className={
                            "h-auto rounded-full border px-3 py-1 text-xs transition-colors hover:bg-transparent hover:text-current " +
                            (origin === pb.id
                              ? "border-primary bg-primary/10 font-medium text-primary"
                              : "border-border bg-background font-normal text-muted-foreground hover:text-foreground")
                          }
                        >
                          {pb.name}
                        </Button>
                      ))}
                    </div>
                    {campaigns.length > 0 && (
                      <Field title="Copy an existing campaign">
                        <Select
                          value={from ? from.id : EMPTY_SELECT_VALUE}
                          onValueChange={(value) =>
                            chooseStarter(value === EMPTY_SELECT_VALUE ? "blank" : value)
                          }
                        >
                          <SelectTrigger
                            aria-label="Copy an existing campaign"
                            className={fieldStyle}
                          >
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value={EMPTY_SELECT_VALUE}>
                              Select a campaign to duplicate…
                            </SelectItem>
                            {campaigns.map((c) => (
                              <SelectItem key={c.id} value={c.id}>
                                {c.name} ({CAMPAIGN_MODE_LABEL[c.mode]})
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </Field>
                    )}
                    {blueprint && (
                      <p className="text-xs text-muted-foreground">{blueprint.summary}</p>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* STEP 2: NAME & OBJECTIVE BRANCH */}
          {currentStep.key === "goal" && (
            <div className="space-y-5">
              <Field title="Campaign name">
                <Input
                  autoFocus
                  placeholder={
                    isQuick
                      ? "e.g. Weekend Tasting Table or Friday Flash Offer"
                      : isOngoing
                        ? "e.g. Always-On Lead Gen or Monthly Loyalty Club"
                        : "e.g. Spring Collection Launch"
                  }
                  value={draft.name}
                  onChange={(e) => edit({ name: e.target.value })}
                />
              </Field>

              <div className="space-y-2.5">
                <div className="text-xs font-medium text-foreground">
                  What is the main objective?
                </div>
                <div className="grid gap-2.5 sm:grid-cols-2">
                  {PRIMARY_OBJECTIVES.map((item) => {
                    const Icon = item.icon;
                    const active = obj === item.key;
                    return (
                      <Button
                        key={item.key}
                        type="button"
                        variant="ghost"
                        onClick={() => selectObjective(item.key)}
                        className={
                          "flex h-auto w-full items-start justify-start gap-3 whitespace-normal rounded-xl border p-3 text-left transition-all hover:bg-transparent " +
                          (active
                            ? "border-primary bg-primary/[0.06] ring-1 ring-primary/25"
                            : "border-border bg-card/60 hover:border-foreground/25 hover:bg-muted/30")
                        }
                      >
                        <span
                          className={
                            "mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg border " +
                            (active
                              ? "border-primary/30 bg-primary text-primary-foreground"
                              : "border-border bg-muted/50 text-muted-foreground")
                          }
                        >
                          <Icon className="size-4" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-medium text-foreground">
                            {item.title}
                          </span>
                          <span className="mt-0.5 block text-[11px] leading-4 text-muted-foreground">
                            {item.description}
                          </span>
                        </span>
                      </Button>
                    );
                  })}
                </div>
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <span className="text-[11px] text-muted-foreground">Other:</span>
                  {SECONDARY_OBJECTIVES.map((key) => {
                    const active = obj === key;
                    return (
                      <Button
                        key={key}
                        type="button"
                        variant="ghost"
                        onClick={() => selectObjective(key)}
                        className={
                          "h-auto rounded-full border px-3 py-1 text-xs transition-colors hover:bg-transparent hover:text-current " +
                          (active
                            ? "border-primary bg-primary/10 font-medium text-primary"
                            : "border-border bg-background font-normal text-muted-foreground hover:text-foreground")
                        }
                      >
                        {key}
                      </Button>
                    );
                  })}
                </div>
              </div>

              {/* Objective-tailored goal & target row */}
              {!isAnnouncementObjective ? (
                <div className="grid gap-3 rounded-xl border bg-muted/20 p-4 sm:grid-cols-2">
                  <Field
                    title="Primary metric"
                    hint={obj === "Custom" ? "Required" : "Pre-matched"}
                  >
                    <Input
                      placeholder="e.g. Confirmed bookings"
                      value={plan.metric}
                      onChange={(e) => updatePlan({ metric: e.target.value })}
                    />
                  </Field>
                  <Numeric
                    title={isOngoing ? "Rolling target" : "Target"}
                    hint="Optional"
                    placeholder="e.g. 40"
                    value={plan.target}
                    change={(target) => updatePlan({ target })}
                  />
                  <div className="sm:col-span-2">
                    <Field title="Goal" hint="Optional · 1-line summary">
                      <Input
                        placeholder={
                          isBookingObjective
                            ? "e.g. Fill Friday afternoon tasting slots"
                            : isOfferObjective
                              ? "e.g. Clear seasonal roast bundles before month end"
                              : "e.g. Generate 50 qualified wholesale enquiries"
                        }
                        value={brief.goal}
                        onChange={(e) => updateBrief({ goal: e.target.value })}
                      />
                    </Field>
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border bg-muted/20 p-4">
                  <Field title="What are you announcing?" hint="Optional">
                    <Input
                      placeholder="e.g. New Saturday opening hours and summer menu"
                      value={brief.goal}
                      onChange={(e) => updateBrief({ goal: e.target.value })}
                    />
                  </Field>
                  <p className="mt-2 text-[11px] text-muted-foreground">
                    Announcements skip pricing, promo codes, and sales targets automatically.
                  </p>
                </div>
              )}
            </div>
          )}

          {/* STEP 3: CHANNELS & ACCOUNT READINESS */}
          {currentStep.key === "channels" && (
            <div className="space-y-5">
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Public channels
                  </h3>
                  <span className="text-[11px] text-muted-foreground">
                    No contact list required
                  </span>
                </div>
                <div className="grid gap-2.5 sm:grid-cols-2">
                  {PUBLIC_CHANNELS.map(renderChannelCard)}
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Direct outreach
                  </h3>
                  <span className="text-[11px] text-muted-foreground">
                    Uses verified contacts & opt-in rules
                  </span>
                </div>
                <div className="grid gap-2.5 sm:grid-cols-2">
                  {DIRECT_CHANNELS.map(renderChannelCard)}
                </div>
              </div>

              {draft.channels.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 rounded-xl border border-primary/20 bg-primary/[0.05] px-4 py-3 text-xs text-foreground">
                  <Sparkles className="size-4 shrink-0 text-primary" />
                  <span>
                    {!hasDirectChannel ? (
                      <>
                        <strong>Public campaign:</strong> Audience & contact lists will be skipped
                        — you’ll go straight to drafting content.
                      </>
                    ) : (
                      <>
                        <strong>Direct outreach included:</strong> You’ll review eligible opted-in
                        contacts before sending.
                      </>
                    )}
                    {!showBudgetSection && " No paid spend cap needed."}
                  </span>
                </div>
              )}
            </div>
          )}

          {/* STEP 4: TAILORED DETAILS (STRICTLY BRANCHED) */}
          {currentStep.key === "details" && (
            <div className="space-y-5">
              {/* Branch A: Timing & Phases */}
              <section className="space-y-3 rounded-xl border bg-card/50 p-4">
                <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
                  <Clock3 className="size-4 text-primary" />
                  <span>
                    {isOngoing
                      ? "Programme cadence"
                      : isMultiPhase
                        ? "Launch window & phases"
                        : "Timing"}
                  </span>
                </div>

                {isQuick && (
                  <div className="space-y-3">
                    <div className="grid grid-cols-2 gap-2.5">
                      <Button
                        type="button"
                        variant="ghost"
                        onClick={() => {
                          setQuickTiming("later");
                          updatePlan({ start: "", end: "" });
                        }}
                        className={
                          "block h-auto w-full whitespace-normal rounded-lg border p-3 text-left text-xs transition-colors hover:bg-transparent hover:text-current " +
                          (quickTiming === "later"
                            ? "border-primary bg-primary/[0.06] font-medium text-foreground"
                            : "border-border bg-background font-normal text-muted-foreground hover:text-foreground")
                        }
                      >
                        <span className="block font-medium text-foreground">Decide in Content</span>
                        <span className="mt-0.5 block text-[11px] text-muted-foreground">
                          Draft now and schedule or publish when ready
                        </span>
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        onClick={() => setQuickTiming("date")}
                        className={
                          "block h-auto w-full whitespace-normal rounded-lg border p-3 text-left text-xs transition-colors hover:bg-transparent hover:text-current " +
                          (quickTiming === "date"
                            ? "border-primary bg-primary/[0.06] font-medium text-foreground"
                            : "border-border bg-background font-normal text-muted-foreground hover:text-foreground")
                        }
                      >
                        <span className="block font-medium text-foreground">Pick a target day</span>
                        <span className="mt-0.5 block text-[11px] text-muted-foreground">
                          Pre-fill the launch date on your draft
                        </span>
                      </Button>
                    </div>
                    {quickTiming === "date" && (
                      <Field title="Target date">
                        <Input
                          type="date"
                          value={plan.start}
                          onChange={(e) => updatePlan({ start: e.target.value, end: e.target.value })}
                        />
                      </Field>
                    )}
                  </div>
                )}

                {isMultiPhase && (
                  <div className="space-y-4">
                    <div className="grid gap-3 sm:grid-cols-2">
                      <Field title="Start date" hint="Optional">
                        <Input
                          type="date"
                          value={plan.start}
                          onChange={(e) => updatePlan({ start: e.target.value })}
                        />
                      </Field>
                      <Field title="End date" hint="Optional">
                        <Input
                          type="date"
                          value={plan.end}
                          onChange={(e) => updatePlan({ end: e.target.value })}
                        />
                      </Field>
                    </div>
                    <div className="space-y-2 border-t pt-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-medium text-foreground">
                          Launch phases ({draft.phases.length})
                        </span>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-7 text-xs"
                          onClick={() =>
                            edit({
                              phases: [
                                ...draft.phases,
                                {
                                  id: crypto.randomUUID(),
                                  key: "launch",
                                  title: "Follow-up",
                                  objective: "",
                                  window: "Undated",
                                  leadTimeNote: "",
                                },
                              ],
                            })
                          }
                        >
                          <Plus className="size-3.5" />
                          Add phase
                        </Button>
                      </div>
                      <div className="grid gap-2 sm:grid-cols-2">
                        {draft.phases.map((p, idx) => (
                          <div key={p.id} className="flex items-center gap-1.5">
                            <span className="w-5 text-center text-[11px] font-medium text-muted-foreground">
                              {idx + 1}.
                            </span>
                            <Input
                              aria-label={`Phase ${idx + 1}`}
                              value={p.title}
                              onChange={(e) =>
                                edit({
                                  phases: draft.phases.map((phase) =>
                                    phase.id === p.id
                                      ? { ...phase, title: e.target.value }
                                      : phase,
                                  ),
                                })
                              }
                            />
                            {draft.phases.length > 1 && (
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                className="size-8 shrink-0 text-muted-foreground hover:text-destructive"
                                aria-label={`Remove ${p.title}`}
                                onClick={() =>
                                  edit({
                                    phases: draft.phases.filter((phase) => phase.id !== p.id),
                                  })
                                }
                              >
                                <Trash2 className="size-3.5" />
                              </Button>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {isOngoing && (
                  <div className="space-y-3">
                    <div className="grid gap-2 sm:grid-cols-3">
                      {REVIEW_CADENCE_OPTIONS.map((c) => {
                        const active = reviewCadence === c.value;
                        return (
                          <Button
                            key={c.value}
                            type="button"
                            variant="ghost"
                            aria-pressed={active}
                            onClick={() => {
                              setReviewCadence(c.value);
                              edit({ reviewCadence: c.value });
                            }}
                            className={
                              "block h-auto w-full whitespace-normal rounded-lg border p-2.5 text-left transition-colors hover:bg-transparent " +
                              (active
                                ? "border-primary bg-primary/[0.06]"
                                : "border-border bg-background hover:bg-muted/30")
                            }
                          >
                            <span className="block text-xs font-medium text-foreground">
                              {c.label}
                            </span>
                            <span className="mt-0.5 block text-[11px] text-muted-foreground">
                              {c.hint}
                            </span>
                          </Button>
                        );
                      })}
                    </div>
                    <Field title="Start date" hint="Optional · Open-ended (no end date)">
                      <Input
                        type="date"
                        value={plan.start}
                        onChange={(e) => updatePlan({ start: e.target.value, end: "" })}
                      />
                    </Field>
                  </div>
                )}
                {!isQuick && (
                  <Field title="Intended audience" hint="Optional">
                    <Input
                      placeholder={
                        isOngoing
                          ? "e.g. Returning customers and warm leads"
                          : "e.g. Local coffee lovers and existing customers"
                      }
                      value={brief.intendedAudience ?? ""}
                      onChange={(e) => updateBrief({ intendedAudience: e.target.value })}
                    />
                  </Field>
                )}
                <Field
                  title="Timezone"
                  hint={brief.timezone === workspaceTimeZone ? "Workspace default" : "Custom"}
                >
                  <Select
                    value={brief.timezone}
                    onValueChange={(value) => updateBrief({ timezone: value })}
                  >
                    <SelectTrigger aria-label="Campaign timezone" className={fieldStyle}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {availableTimeZones(workspaceTimeZone, brief.timezone).map((zone) => (
                        <SelectItem key={zone} value={zone}>
                          {zone}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
              </section>

              {/* Branch B: Objective-Specific Details */}
              {isOfferObjective && (
                <section className="space-y-3 rounded-xl border bg-card/50 p-4">
                  <div className="text-xs font-semibold text-foreground">Offer details</div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="sm:col-span-2">
                      <Field title="Offer summary" hint="Optional">
                        <Input
                          placeholder="e.g. 20% off weekend tasting bundles"
                          value={brief.offerSummary}
                          onChange={(e) => updateBrief({ offerSummary: e.target.value })}
                        />
                      </Field>
                    </div>
                    <Field title="Product or collection" hint="Optional">
                      <Input
                        placeholder="e.g. Single Origin Tasting Flight"
                        value={plan.product}
                        onChange={(e) => updatePlan({ product: e.target.value })}
                      />
                    </Field>
                    <Field title="Destination URL" hint="Optional">
                      <Input
                        placeholder="https://…"
                        value={brief.landingUrl}
                        onChange={(e) => updateBrief({ landingUrl: e.target.value })}
                      />
                    </Field>
                  </div>
                  <label className="flex cursor-pointer items-center gap-2 pt-1 text-xs font-medium text-foreground">
                    <Checkbox
                      checked={showDiscount}
                      onCheckedChange={(checked) => {
                        const next = checked === true;
                        setShowDiscount(next);
                        if (!next) {
                          updatePlan({ priceMinor: undefined, discount: undefined });
                          updateBrief({ promoCode: "" });
                        }
                      }}
                    />
                    Include price, discount, or promo code
                  </label>
                  {showDiscount && (
                    <div className="grid gap-3 border-t pt-3 sm:grid-cols-3">
                      <Numeric
                        title="Price (ZAR)"
                        money
                        placeholder="0.00"
                        value={plan.priceMinor}
                        change={(priceMinor) => updatePlan({ priceMinor })}
                      />
                      <Numeric
                        title="Discount (%)"
                        placeholder="15"
                        value={plan.discount}
                        change={(discount) => updatePlan({ discount })}
                      />
                      <Field title="Promo code">
                        <Input
                          placeholder="WEEKEND20"
                          value={brief.promoCode}
                          onChange={(e) => updateBrief({ promoCode: e.target.value })}
                        />
                      </Field>
                    </div>
                  )}
                </section>
              )}

              {isBookingObjective && (
                <section className="space-y-3 rounded-xl border bg-card/50 p-4">
                  <div className="text-xs font-semibold text-foreground">
                    {obj === "Attendance" ? "Event & registration" : "Booking details"}
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field
                      title={obj === "Attendance" ? "Event name" : "Service or session"}
                      hint="Optional"
                    >
                      <Input
                        placeholder={
                          obj === "Attendance"
                            ? "e.g. Cupping Workshop"
                            : "e.g. Friday Coffee Tasting"
                        }
                        value={plan.product}
                        onChange={(e) => updatePlan({ product: e.target.value })}
                      />
                    </Field>
                    <Field
                      title={obj === "Attendance" ? "Registration URL" : "Booking URL"}
                      hint="Optional"
                    >
                      <Input
                        placeholder="https://…"
                        value={plan.bookingUrl}
                        onChange={(e) => updatePlan({ bookingUrl: e.target.value })}
                      />
                    </Field>
                  </div>
                  <label className="flex cursor-pointer items-center gap-2 pt-1 text-xs font-medium text-foreground">
                    <Checkbox
                      checked={showCapacity}
                      onCheckedChange={(checked) => {
                        const next = checked === true;
                        setShowCapacity(next);
                        if (!next) updatePlan({ availability: undefined });
                      }}
                    />
                    Cap available slots or seats
                  </label>
                  {showCapacity && (
                    <div className="max-w-xs border-t pt-3">
                      <Numeric
                        title="Available slots"
                        placeholder="12"
                        value={plan.availability}
                        change={(availability) => updatePlan({ availability })}
                      />
                    </div>
                  )}
                </section>
              )}

              {isLeadObjective && (
                <section className="space-y-3 rounded-xl border bg-card/50 p-4">
                  <div className="text-xs font-semibold text-foreground">Lead capture</div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field title="Destination / landing URL" hint="Optional">
                      <Input
                        placeholder="https://…"
                        value={brief.landingUrl}
                        onChange={(e) => updateBrief({ landingUrl: e.target.value })}
                      />
                    </Field>
                    <Field title="Lead magnet or offer" hint="Optional">
                      <Input
                        placeholder="e.g. Free sample kit or consultation"
                        value={brief.offerSummary}
                        onChange={(e) => updateBrief({ offerSummary: e.target.value })}
                      />
                    </Field>
                  </div>
                </section>
              )}

              {(isAnnouncementObjective || obj === "Custom") && (
                <section className="space-y-3 rounded-xl border bg-card/50 p-4">
                  <Field title="Destination link" hint="Optional">
                    <Input
                      placeholder="https://…"
                      value={brief.landingUrl}
                      onChange={(e) => updateBrief({ landingUrl: e.target.value })}
                    />
                  </Field>
                </section>
              )}

              {/* Branch C: Budget (ONLY when paid ads or billable multi-channel campaign) */}
              {showBudgetSection && (
                <section className="space-y-3 rounded-xl border bg-card/50 p-4">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-foreground">
                      {isOngoing ? "Monthly spend cap" : "Spend cap"}
                    </span>
                    <span className="text-[11px] text-muted-foreground">Optional guardrail</span>
                  </div>
                  <div className="max-w-xs">
                    <Numeric
                      title={isOngoing ? "Monthly cap (ZAR)" : "Total cap (ZAR)"}
                      money
                      placeholder="5000"
                      value={plan.budgetMinor}
                      change={(budgetMinor) => updatePlan({ budgetMinor })}
                    />
                  </div>
                  {!isQuick && draft.channels.length > 1 && (
                    <>
                      <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-muted-foreground hover:text-foreground">
                        <Checkbox
                          checked={showChannelSplit}
                          onCheckedChange={(checked) => {
                            const next = checked === true;
                            setShowChannelSplit(next);
                            if (!next) updatePlan({ allocation: {} });
                          }}
                        />
                        Split budget by channel
                      </label>
                      {showChannelSplit && (
                        <div className="grid gap-3 border-t pt-3 sm:grid-cols-2">
                          {draft.channels.map((format) => (
                            <Numeric
                              key={format}
                              title={CHANNEL_META[format].shortLabel + " (ZAR)"}
                              money
                              value={plan.allocation[format]}
                              change={(amount) =>
                                updatePlan({
                                  allocation: { ...plan.allocation, [format]: amount },
                                })
                              }
                            />
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </section>
              )}

              {/* Collapsed Progressive Disclosure for Secondary Fields */}
              <div className="rounded-xl border bg-muted/15 p-3.5">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setShowAdvanced((v) => !v)}
                  className="flex h-auto w-full items-center justify-between whitespace-normal text-xs font-medium text-muted-foreground hover:bg-transparent hover:text-foreground"
                >
                  <span>More options (owner, UTM tracking, exclusions)</span>
                  <ChevronDown
                    className={"size-4 transition-transform " + (showAdvanced ? "rotate-180" : "")}
                  />
                </Button>
                {showAdvanced && (
                  <div className="mt-3 grid gap-3 border-t pt-3 sm:grid-cols-2">
                    <Field title="Owner">
                      <Input
                        value={plan.owner}
                        onChange={(e) => updatePlan({ owner: e.target.value })}
                      />
                    </Field>
                    <Field title="Tracking campaign (UTM)">
                      <Input
                        placeholder="e.g. spring_tasting_2026"
                        value={brief.utmCampaign}
                        onChange={(e) => updateBrief({ utmCampaign: e.target.value })}
                      />
                    </Field>
                    <Field title="Exclusions">
                      <Input
                        placeholder="e.g. Excludes wholesale accounts"
                        value={brief.exclusions}
                        onChange={(e) => updateBrief({ exclusions: e.target.value })}
                      />
                    </Field>
                    <div className="sm:col-span-2">
                      <Field title="Measurement note">
                        <Input
                          placeholder="How you will evaluate success"
                          value={brief.measurement ?? ""}
                          onChange={(e) => updateBrief({ measurement: e.target.value })}
                        />
                      </Field>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* STEP 5: CLEAN VISUAL REVIEW CARD */}
          {currentStep.key === "review" && (
            <div className="space-y-4">
              <div className="rounded-xl border bg-card p-5 shadow-xs">
                <div className="flex flex-wrap items-start justify-between gap-2 border-b pb-4">
                  <div className="min-w-0">
                    <h3 className="text-base font-semibold text-foreground">{next.name}</h3>
                    {next.brief.goal && (
                      <p className="mt-0.5 text-xs text-muted-foreground">{next.brief.goal}</p>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <LabPill tone="info">{TYPE_CARDS.find((c) => c.mode === next.mode)?.title ?? CAMPAIGN_MODE_LABEL[next.mode]}</LabPill>
                    <LabPill tone="neutral">{isOngoing ? "Open-ended" : "Fixed window"}</LabPill>
                  </div>
                </div>

                <dl className="mt-4 grid gap-4 text-xs sm:grid-cols-2">
                  <div>
                    <dt className="font-medium text-muted-foreground">Objective</dt>
                    <dd className="mt-1 text-sm font-medium text-foreground">
                      {next.plan!.objective}
                      {next.plan!.target != null && (
                        <span className="font-normal text-muted-foreground">
                          {" "}
                          · Target: {next.plan!.target} {next.plan!.metric}
                        </span>
                      )}
                    </dd>
                  </div>

                  <div>
                    <dt className="font-medium text-muted-foreground">Timing</dt>
                    <dd className="mt-1 text-sm font-medium text-foreground">
                      {isOngoing
                        ? `${reviewCadenceLabel(reviewCadence)} review · No end date`
                        : next.dateRange === "Undated"
                          ? "Schedule when drafting"
                          : next.dateRange}
                      {" · "}
                      {next.brief.timezone}
                    </dd>
                  </div>

                  <div className="sm:col-span-2">
                    <dt className="font-medium text-muted-foreground">Channels</dt>
                    <dd className="mt-1.5 flex flex-wrap gap-1.5">
                      {next.channels.map((ch) => (
                        <span
                          key={ch}
                          className="inline-flex items-center gap-1.5 rounded-full border bg-muted/40 px-2.5 py-1 text-xs font-medium text-foreground"
                        >
                          <ChannelFormatIcon format={ch} className="size-3.5" />
                          {CHANNEL_META[ch].label}
                        </span>
                      ))}
                    </dd>
                  </div>

                  {(next.brief.offerSummary || next.brief.promoCode || next.plan!.product) && (
                    <div>
                      <dt className="font-medium text-muted-foreground">
                        {isBookingObjective ? "Booking" : "Offer"}
                      </dt>
                      <dd className="mt-1 text-foreground">
                        {[
                          next.plan!.product,
                          next.brief.offerSummary,
                          next.brief.promoCode ? `Code: ${next.brief.promoCode}` : "",
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </dd>
                    </div>
                  )}

                  {showBudgetSection && (
                    <div>
                      <dt className="font-medium text-muted-foreground">
                        {isOngoing ? "Monthly spend cap" : "Spend cap"}
                      </dt>
                      <dd className="mt-1 text-foreground">{money(next.plan!.budgetMinor)}</dd>
                    </div>
                  )}
                </dl>

                {isMultiPhase && next.phases.length > 0 && (
                  <div className="mt-4 border-t pt-3">
                    <div className="text-[11px] font-medium text-muted-foreground">Phases</div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      {next.phases.map((p, idx) => (
                        <React.Fragment key={p.id}>
                          <span className="rounded-md border bg-muted/30 px-2 py-0.5 text-xs text-foreground">
                            {p.title}
                          </span>
                          {idx < next.phases.length - 1 && (
                            <ArrowRight className="size-3 text-muted-foreground" />
                          )}
                        </React.Fragment>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {!campaign && (
                <div className="flex items-start gap-2.5 rounded-xl border border-primary/20 bg-primary/[0.05] px-4 py-3 text-xs text-foreground">
                  <ArrowRight className="mt-0.5 size-4 shrink-0 text-primary" />
                  <div>
                    <span className="font-medium">Up next: </span>
                    <span className="text-muted-foreground">{nextWorkspaceStage}</span>
                  </div>
                </div>
              )}

              {from && copied.length > 0 && (
                <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border bg-amber-500/10 p-3.5 text-xs text-foreground">
                  <Checkbox
                    checked={reconfirmed}
                    onCheckedChange={(checked) => setReconfirmed(checked === true)}
                    className="mt-0.5"
                  />
                  <span>
                    Copy {copied.length} draft{copied.length === 1 ? "" : "s"} from{" "}
                    <strong>{from.name}</strong>. I’ll verify prices, offers, and dates before
                    launch.
                  </span>
                </label>
              )}

              {impacts.length > 0 && (
                <div className="grid gap-2 rounded-xl border p-3.5 text-xs">
                  <strong className="text-foreground">Change offer impact</strong>
                  <div className="grid gap-1.5 text-muted-foreground sm:grid-cols-2">
                    <span>
                      Accepted or complete deliveries:{" "}
                      <strong className="font-semibold text-foreground">
                        {
                          state.delivery.attempts.filter(
                            (a) =>
                              a.campaignId === campaign?.id &&
                              ["delivered", "published", "completed", "exported", "accepted"].includes(
                                a.status,
                              ),
                          ).length
                        }
                      </strong>{" "}
                      · cannot be recalled
                    </span>
                    <span>
                      Queued or held work:{" "}
                      <strong className="font-semibold text-foreground">
                        {
                          state.delivery.attempts.filter(
                            (a) =>
                              a.campaignId === campaign?.id &&
                              ["queued", "processing", "held"].includes(a.status),
                          ).length
                        }
                      </strong>{" "}
                      · held for review
                    </span>
                    <span>
                      Published content needing correction:{" "}
                      <strong className="font-semibold text-foreground">
                        {
                          impacts.filter((i) => ["published", "live"].includes(i.status)).length
                        }
                      </strong>
                    </span>
                    <span>
                      Unpublished affected content reset to draft:{" "}
                      <strong className="font-semibold text-foreground">
                        {
                          impacts.filter((i) => !["published", "live"].includes(i.status)).length
                        }
                      </strong>
                    </span>
                  </div>
                  <strong className="text-foreground">Affected content ({impacts.length})</strong>
                  <p className="text-muted-foreground">
                    Approved items move back to draft if updated. Published items need a manual
                    update or correction.
                  </p>
                  {impacts.map((i) => (
                    <label key={i.id} className="flex flex-wrap items-center gap-2">
                      <Checkbox
                        disabled={!!i.templateName}
                        checked={checked.includes(i.id)}
                        onCheckedChange={() =>
                          setChecked((list) =>
                            list.includes(i.id)
                              ? list.filter((x) => x !== i.id)
                              : [...list, i.id],
                          )
                        }
                      />
                      <span className="font-medium text-foreground">{i.title}</span>
                      <span className="text-muted-foreground">
                        {i.templateName
                          ? "Approved template (cannot auto-patch)"
                          : ["published", "live"].includes(i.status)
                            ? "Published · Create correction draft"
                            : "Update copy & reset to draft"}
                      </span>
                    </label>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Sticky Footer */}
        <DialogFooter className="kasitek-campaign-dialog-footer flex flex-row items-center justify-between sm:justify-between gap-2 border-t bg-muted/20 px-6 py-3.5">
          <div>
            {!isFirst ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setError("");
                  setStepIndex((i) => Math.max(0, i - 1));
                }}
              >
                <ArrowLeft className="size-3.5" />
                Back
              </Button>
            ) : (
              <Button type="button" variant="ghost" size="sm" onClick={onClose}>
                Cancel
              </Button>
            )}
          </div>
          <div className="flex items-center gap-2">
            {(!campaign ? !isLast : campaign.setupComplete === false) &&
              draft.name.trim().length > 0 && (
                <Button type="button" variant="outline" size="sm" onClick={() => persist(true)}>
                  Save draft
                </Button>
              )}
            <Button type="button" size="sm" onClick={goNext}>
              {isLast ? (
                campaign ? (
                  campaign.setupComplete === false ? "Finish setup" : "Save brief"
                ) : (
                  "Create campaign"
                )
              ) : (
                <>
                  Continue
                  <ArrowRight className="size-3.5" />
                </>
              )}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
