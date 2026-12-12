import * as React from "react";
import { toast } from "sonner";

import {
  campaignPlaybooks,
  CHANNEL_META,
  initialCampaigns,
  initialDeliverables,
  initialGates,
  initialSchedules,
  initialSharedMedia,
} from "./marketing-fixtures";
import type {
  CampaignBrief,
  CampaignPhaseKey,
  CampaignPlaybook,
  CampaignStatus,
  ChannelFormat,
  DeliverableStatus,
  MarketingCampaign,
  MarketingDeliverable,
  OperationalGate,
  RecurringScheduleItem,
  RecurringScheduleKind,
  SharedMediaAsset,
} from "./marketing-types";

export type NewDeliverableInput = {
  campaignId: string | null;
  phaseKey?: CampaignPhaseKey;
  title: string;
  format: ChannelFormat;
  channelLabel: string;
  headline?: string;
  body: string;
  ctaLabel?: string;
  destinationUrl?: string;
  utmTag?: string;
  recipientSegment?: string;
  recipientCount?: number;
  suppressBuyers?: boolean;
  templateName?: string;
  scheduledDate?: string;
  scheduledDayLabel?: string;
  scheduledTime?: string;
  status?: DeliverableStatus;
};

type MarketingStoreValue = {
  campaigns: MarketingCampaign[];
  deliverables: MarketingDeliverable[];
  gates: OperationalGate[];
  schedules: RecurringScheduleItem[];
  media: SharedMediaAsset[];
  playbooks: CampaignPlaybook[];
  activeCampaignId: string;
  setActiveCampaignId: (id: string) => void;
  setCampaignStatus: (campaignId: string, status: CampaignStatus) => void;
  updateCampaignBrief: (campaignId: string, patch: Partial<CampaignBrief>) => void;
  toggleCampaignSafeguard: (
    campaignId: string,
    key: "suppressRecentBuyers" | "emergencyPaused",
  ) => void;
  createCampaignFromPlaybook: (playbook: CampaignPlaybook, customName?: string) => MarketingCampaign;
  toggleGate: (gateId: string) => void;
  addGate: (input: {
    campaignId: string;
    phaseKey: CampaignPhaseKey;
    title: string;
    detail: string;
    owner: string;
    dueLabel: string;
    category: OperationalGate["category"];
    blocking?: boolean;
  }) => void;
  toggleScheduleActive: (scheduleId: string) => void;
  runScheduleNow: (scheduleId: string) => void;
  addRecurringSchedule: (input: {
    campaignId: string;
    title: string;
    cadence: string;
    nextRunLabel: string;
    channel: string;
    owner: string;
    kind: RecurringScheduleKind;
  }) => void;
  createDeliverable: (input: NewDeliverableInput) => MarketingDeliverable;
  updateDeliverable: (id: string, patch: Partial<MarketingDeliverable>) => void;
  approvePhasePack: (campaignId: string, phaseKey: CampaignPhaseKey) => void;
  addComment: (deliverableId: string, author: string, role: string, body: string) => void;
  addMediaAsset: (name: string, kind: SharedMediaAsset["kind"], usedInLabel: string) => void;
};

const MarketingStoreContext = React.createContext<MarketingStoreValue | null>(null);

export function MarketingStoreProvider({ children }: { children: React.ReactNode }) {
  const [campaigns, setCampaigns] = React.useState<MarketingCampaign[]>(initialCampaigns);
  const [deliverables, setDeliverables] = React.useState<MarketingDeliverable[]>(initialDeliverables);
  const [gates, setGates] = React.useState<OperationalGate[]>(initialGates);
  const [schedules, setSchedules] = React.useState<RecurringScheduleItem[]>(initialSchedules);
  const [media, setMedia] = React.useState<SharedMediaAsset[]>(initialSharedMedia);
  const [activeCampaignId, setActiveCampaignId] = React.useState<string>("camp_bfcm_2026");

  const setCampaignStatus = React.useCallback((campaignId: string, status: CampaignStatus) => {
    setCampaigns((current) =>
      current.map((campaign) => {
        if (campaign.id !== campaignId) return campaign;
        return {
          ...campaign,
          status,
          emergencyPaused: status === "paused",
        };
      }),
    );
    const labels: Record<CampaignStatus, string> = {
      ongoing: "Campaign is now Ongoing / Live.",
      scheduled: "Campaign marked Scheduled.",
      planning: "Campaign moved back to Planning.",
      paused: "Campaign paused.",
      completed: "Campaign marked Completed.",
    };
    toast.success(labels[status]);
  }, []);

  const updateCampaignBrief = React.useCallback(
    (campaignId: string, patch: Partial<CampaignBrief>) => {
      setCampaigns((current) =>
        current.map((campaign) =>
          campaign.id === campaignId
            ? { ...campaign, brief: { ...campaign.brief, ...patch } }
            : campaign,
        ),
      );
      toast.success("Campaign source of truth updated.");
    },
    [],
  );

  const toggleCampaignSafeguard = React.useCallback(
    (campaignId: string, key: "suppressRecentBuyers" | "emergencyPaused") => {
      setCampaigns((current) =>
        current.map((campaign) => {
          if (campaign.id !== campaignId) return campaign;
          const nextValue = !campaign[key];
          toast.success(
            key === "suppressRecentBuyers"
              ? nextValue
                ? "Recent buyers suppressed from remaining promo sends."
                : "Buyer suppression disabled."
              : nextValue
                ? "Emergency pause enabled — remaining promo sends held."
                : "Campaign sends resumed.",
          );
          return { ...campaign, [key]: nextValue };
        }),
      );
    },
    [],
  );

  const createCampaignFromPlaybook = React.useCallback(
    (playbook: CampaignPlaybook, customName?: string) => {
      const id = `camp_${Date.now()}`;
      const name = customName?.trim() || `${playbook.name} (Draft)`;
      const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
      const isOngoing = playbook.mode === "ongoing";
      const phases = isOngoing
        ? [
            {
              id: `${id}_rotation`,
              key: "rotation" as const,
              title: "Active Rotation & Queued Refreshes",
              window: "Continuous · Every 3 weeks",
              leadTimeNote: "Swap fatigued creatives without stopping live sets",
              objective: "Keep acquisition steady with recurring creative refreshes and pacing checks.",
            },
          ]
        : playbook.mode === "quick_send"
          ? [
              {
                id: `${id}_launch`,
                key: "launch" as const,
                title: "Quick Launch",
                window: "Next 48 hours",
                leadTimeNote: "Fast-track broadcast",
                objective: "Approve template, verify segment, and launch.",
              },
            ]
          : [
              {
                id: `${id}_warmup`,
                key: "warmup" as const,
                title: "1. Warm-Up & Offer Lock",
                window: "Week -2",
                leadTimeNote: "Lock URLs & UTMs first",
                objective: "Publish destination URL and warm audience list.",
              },
              {
                id: `${id}_preload`,
                key: "preload" as const,
                title: "2. Pre-Load & QA Gate",
                window: "Week -1",
                leadTimeNote: "5–7 days before launch",
                objective: "Upload ads paused for review and verify checkout code.",
              },
              {
                id: `${id}_launch`,
                key: "launch" as const,
                title: "3. Launch Window",
                window: "Launch week",
                leadTimeNote: "Coordinated cross-channel go-live",
                objective: "Activate ads, send Email & WhatsApp, publish social arc.",
              },
              {
                id: `${id}_rollback`,
                key: "rollback" as const,
                title: "4. Rollback & Retention",
                window: "Day +1",
                leadTimeNote: "Post-campaign cleanup",
                objective: "Pause promo ads, remove promo banners, enroll buyers in retention.",
              },
            ];

      const created: MarketingCampaign = {
        id,
        name,
        subtitle: `${playbook.duration} · Created from ${playbook.name}`,
        mode: playbook.mode,
        status: "planning",
        startMonth: "Dec 2026",
        dateRange: isOngoing ? "Continuous · Monthly budget" : "14 Dec – 28 Dec 2026",
        nextActionLabel: isOngoing
          ? "Configure recurring schedule & first creative rotation"
          : "Complete campaign brief & review launch deliverables",
        channels: playbook.channels,
        suppressRecentBuyers: playbook.mode !== "quick_send",
        emergencyPaused: false,
        liveStats: isOngoing
          ? {
              monthlyBudgetCap: "R15,000 / mo",
              monthlySpendToDate: "R0",
              pacingPercent: 0,
              primaryMetricLabel: "Target ROAS",
              primaryMetricValue: "4.5x",
              secondaryMetricLabel: "Target leads / mo",
              secondaryMetricValue: "300",
              healthNote: "In planning — launch when initial creative batch and tracking gate are cleared.",
              healthTone: "info",
            }
          : undefined,
        brief: {
          goal: `Drive conversions using ${playbook.name} blueprint`,
          targetRevenue: isOngoing ? "R75,000 / mo recurring" : "R150,000 · 380 orders",
          windowLabel: isOngoing ? "Continuous · Monthly reset" : "18 Dec – 24 Dec 2026",
          timezone: "SAST (UTC+2)",
          offerSummary: playbook.defaultOffer,
          promoCode: playbook.defaultCode,
          exclusions: "Gift cards excluded",
          landingUrl: `https://fieldwork.co.za/${slug.slice(0, 24)}`,
          utmCampaign: slug.slice(0, 28) || "new_campaign",
          segments: [
            { name: "VIP Customers (2+ orders)", count: 1420, channel: "WhatsApp · Email" },
            { name: "Newsletter Subscribers", count: 8600, channel: "Email" },
          ],
          budgetTotal:
            playbook.mode === "quick_send"
              ? "R1,500"
              : isOngoing
                ? "R15,000 / mo"
                : "R16,000",
          budgetSplit:
            playbook.mode === "quick_send"
              ? [{ channel: "WhatsApp Conversation Fees", amount: "R1,500", share: 100 }]
              : [
                  { channel: "Meta Ads", amount: "R11,000", share: 69 },
                  { channel: "Google Search", amount: "R5,000", share: 31 },
                ],
        },
        phases,
      };

      const seedDeliverables: MarketingDeliverable[] = playbook.channels.slice(0, 3).map((format, idx) => ({
        id: `del_${Date.now()}_${idx}`,
        campaignId: id,
        phaseKey: idx === 0 ? phases[0].key : phases[Math.min(idx, phases.length - 1)].key,
        title: `${name} · ${CHANNEL_META[format].label}`,
        format,
        channelLabel: CHANNEL_META[format].defaultChannel,
        status: "draft",
        scheduledDate: "2026-12-18",
        scheduledDayLabel: isOngoing ? "Rotation #1" : "FRI 18 Dec",
        scheduledTime: isOngoing ? "Ongoing" : "09:00",
        owner: "You",
        version: 1,
        headline: `${playbook.defaultOffer} · Code ${playbook.defaultCode}`,
        body: `Draft ${CHANNEL_META[format].label.toLowerCase()} for ${name}. Use code ${playbook.defaultCode}.`,
        destinationUrl: created.brief.landingUrl,
        utmTag: `utm_campaign=${created.brief.utmCampaign}`,
        comments: [],
      }));

      const seedGates: OperationalGate[] = [
        {
          id: `gate_${Date.now()}_1`,
          campaignId: id,
          phaseKey: phases[0].key,
          title: `Confirm offer code ${playbook.defaultCode} & destination URL`,
          detail: "Lock offer terms before channel copy enters final review.",
          owner: "You",
          dueLabel: "15 Dec",
          category: "qa",
          done: false,
          blocking: true,
        },
        ...(playbook.mode === "multi_phase"
          ? [
              {
                id: `gate_${Date.now()}_2`,
                campaignId: id,
                phaseKey: "rollback" as const,
                title: "Pause promo ads & remove site banner after campaign closes",
                detail: "Ensure expired discount copy does not stay live.",
                owner: "You",
                dueLabel: "25 Dec",
                category: "rollback" as const,
                done: false,
                blocking: true,
              },
            ]
          : []),
      ];

      const seedSchedules: RecurringScheduleItem[] = isOngoing
        ? [
            {
              id: `sch_${Date.now()}_1`,
              campaignId: id,
              title: "Rotate fresh ad creatives to prevent fatigue",
              cadence: "Every 3 weeks · Thursdays",
              nextRunLabel: "Starts on launch",
              channel: "Meta Ads",
              owner: "You",
              kind: "creative_refresh",
              active: true,
            },
            {
              id: `sch_${Date.now()}_2`,
              campaignId: id,
              title: "Weekly pacing & CPL health check",
              cadence: "Every Monday · 09:00",
              nextRunLabel: "Starts on launch",
              channel: "Meta + Google",
              owner: "You",
              kind: "pacing_check",
              active: true,
            },
          ]
        : [];

      setCampaigns((current) => [created, ...current]);
      setDeliverables((current) => [...seedDeliverables, ...current]);
      setGates((current) => [...seedGates, ...current]);
      if (seedSchedules.length) {
        setSchedules((current) => [...seedSchedules, ...current]);
      }
      setActiveCampaignId(id);
      toast.success(`Campaign "${name}" created from playbook.`);
      return created;
    },
    [],
  );

  const toggleGate = React.useCallback((gateId: string) => {
    setGates((current) =>
      current.map((gate) => (gate.id === gateId ? { ...gate, done: !gate.done } : gate)),
    );
  }, []);

  const addGate = React.useCallback(
    (input: {
      campaignId: string;
      phaseKey: CampaignPhaseKey;
      title: string;
      detail: string;
      owner: string;
      dueLabel: string;
      category: OperationalGate["category"];
      blocking?: boolean;
    }) => {
      const created: OperationalGate = {
        id: `gate_${Date.now()}`,
        campaignId: input.campaignId,
        phaseKey: input.phaseKey,
        title: input.title,
        detail: input.detail,
        owner: input.owner,
        dueLabel: input.dueLabel,
        category: input.category,
        done: false,
        blocking: input.blocking ?? true,
      };
      setGates((current) => [...current, created]);
      toast.success("Readiness checkpoint added.");
    },
    [],
  );

  const toggleScheduleActive = React.useCallback((scheduleId: string) => {
    setSchedules((current) =>
      current.map((item) => {
        if (item.id !== scheduleId) return item;
        const nextActive = !item.active;
        toast.info(nextActive ? `Resumed "${item.title}".` : `Paused "${item.title}".`);
        return { ...item, active: nextActive };
      }),
    );
  }, []);

  const runScheduleNow = React.useCallback((scheduleId: string) => {
    setSchedules((current) =>
      current.map((item) =>
        item.id === scheduleId
          ? { ...item, dueSoon: false, lastRunLabel: "Just now" }
          : item,
      ),
    );
    toast.success("Scheduled run logged.");
  }, []);

  const addRecurringSchedule = React.useCallback(
    (input: {
      campaignId: string;
      title: string;
      cadence: string;
      nextRunLabel: string;
      channel: string;
      owner: string;
      kind: RecurringScheduleKind;
    }) => {
      const created: RecurringScheduleItem = {
        id: `sch_${Date.now()}`,
        ...input,
        active: true,
      };
      setSchedules((current) => [created, ...current]);
      toast.success(`Added recurring schedule "${created.title}".`);
    },
    [],
  );

  const createDeliverable = React.useCallback((input: NewDeliverableInput) => {
    const created: MarketingDeliverable = {
      id: `del_${Date.now()}`,
      campaignId: input.campaignId,
      phaseKey: input.phaseKey,
      title: input.title.trim(),
      format: input.format,
      channelLabel: input.channelLabel,
      status: input.status ?? "draft",
      scheduledDate: input.scheduledDate ?? "2026-11-28",
      scheduledDayLabel: input.scheduledDayLabel ?? "SAT 28 Nov",
      scheduledTime: input.scheduledTime ?? "09:00",
      owner: "You",
      version: 1,
      headline: input.headline,
      body: input.body,
      ctaLabel: input.ctaLabel,
      destinationUrl: input.destinationUrl,
      utmTag: input.utmTag,
      recipientSegment: input.recipientSegment,
      recipientCount: input.recipientCount,
      suppressBuyers: input.suppressBuyers,
      templateName: input.templateName,
      externalReviewStatus: input.format === "ad" ? "Not submitted" : undefined,
      comments: [],
    };
    setDeliverables((current) => [created, ...current]);
    toast.success(
      input.campaignId
        ? `Added "${created.title}" to campaign.`
        : `Saved "${created.title}" to Content.`,
    );
    return created;
  }, []);

  const updateDeliverable = React.useCallback(
    (id: string, patch: Partial<MarketingDeliverable>) => {
      setDeliverables((current) =>
        current.map((item) => (item.id === id ? { ...item, ...patch } : item)),
      );
    },
    [],
  );

  const approvePhasePack = React.useCallback(
    (campaignId: string, phaseKey: CampaignPhaseKey) => {
      let count = 0;
      setDeliverables((current) =>
        current.map((item) => {
          if (
            item.campaignId === campaignId &&
            item.phaseKey === phaseKey &&
            ["draft", "needs_review", "changes_requested"].includes(item.status)
          ) {
            count += 1;
            return { ...item, status: "approved" };
          }
          return item;
        }),
      );
      toast.success(
        count > 0
          ? `Approved ${count} deliverable${count === 1 ? "" : "s"} in this phase pack.`
          : "All deliverables in this phase pack are already approved.",
      );
    },
    [],
  );

  const addComment = React.useCallback(
    (deliverableId: string, author: string, role: string, body: string) => {
      const trimmed = body.trim();
      if (!trimmed) return;
      setDeliverables((current) =>
        current.map((item) =>
          item.id === deliverableId
            ? {
                ...item,
                comments: [
                  ...item.comments,
                  {
                    id: `comment_${Date.now()}`,
                    author,
                    role,
                    body: trimmed,
                    createdAt: "Just now",
                  },
                ],
              }
            : item,
        ),
      );
    },
    [],
  );

  const addMediaAsset = React.useCallback(
    (name: string, kind: SharedMediaAsset["kind"], usedInLabel: string) => {
      const tones: SharedMediaAsset["tone"][] = ["amber", "stone", "emerald", "slate", "rose"];
      const created: SharedMediaAsset = {
        id: `med_${Date.now()}`,
        name: name.trim(),
        kind,
        dimensions: kind === "Video" ? "1080×1920 · 0:15" : "2000×2500",
        tone: tones[Math.floor(Math.random() * tones.length)],
        usedIn: [usedInLabel],
        updatedAt: "Just now",
      };
      setMedia((current) => [created, ...current]);
      toast.success(`Added "${created.name}" to shared media library.`);
    },
    [],
  );

  const value = React.useMemo(
    () => ({
      campaigns,
      deliverables,
      gates,
      schedules,
      media,
      playbooks: campaignPlaybooks,
      activeCampaignId,
      setActiveCampaignId,
      setCampaignStatus,
      updateCampaignBrief,
      toggleCampaignSafeguard,
      createCampaignFromPlaybook,
      toggleGate,
      addGate,
      toggleScheduleActive,
      runScheduleNow,
      addRecurringSchedule,
      createDeliverable,
      updateDeliverable,
      approvePhasePack,
      addComment,
      addMediaAsset,
    }),
    [
      campaigns,
      deliverables,
      gates,
      schedules,
      media,
      activeCampaignId,
      setCampaignStatus,
      updateCampaignBrief,
      toggleCampaignSafeguard,
      createCampaignFromPlaybook,
      toggleGate,
      addGate,
      toggleScheduleActive,
      runScheduleNow,
      addRecurringSchedule,
      createDeliverable,
      updateDeliverable,
      approvePhasePack,
      addComment,
      addMediaAsset,
    ],
  );

  return (
    <MarketingStoreContext.Provider value={value}>{children}</MarketingStoreContext.Provider>
  );
}

export function useMarketingStore() {
  const ctx = React.useContext(MarketingStoreContext);
  if (!ctx) throw new Error("useMarketingStore must be used inside MarketingStoreProvider");
  return ctx;
}
