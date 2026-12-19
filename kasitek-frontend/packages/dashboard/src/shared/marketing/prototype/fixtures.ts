import { seedLab } from "../lab-state";
import { blankBrief, blankPlan } from "../campaign-planning";
import { reviewKey, targetDestinationId, type CreativeTarget } from "../editorial";
import type { Attempt } from "../delivery-engine";
import type {
  CampaignBrief,
  EditorialSeries,
  MarketingCampaign,
  MarketingDeliverable as Item,
  SharedMediaAsset,
} from "../marketing-types";
import { makeTarget, PROTOTYPE_NOW, roleToActor, syncPrototypeDestinations } from "./logic";
import type {
  PrototypeAccount,
  PrototypeFixtureId,
  PrototypeMediaMeta,
  PrototypeRole,
  PrototypeState,
  PrototypeWorkspaceInfo,
} from "./types";

function svgAsset(label: string, background: string, foreground: string, accent = "#ffffff") {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="640" viewBox="0 0 640 640"><rect width="640" height="640" fill="${background}"/><circle cx="520" cy="120" r="150" fill="${accent}" fill-opacity="0.18"/><rect x="64" y="432" width="512" height="2" fill="${foreground}" fill-opacity="0.4"/><text x="64" y="392" font-family="Georgia, serif" font-size="58" fill="${foreground}">${label}</text></svg>`;
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
}

const coffeeAccounts: PrototypeAccount[] = [
  {
    id: "acct_ig_fieldwork",
    connectionId: "conn_ig_fieldwork",
    workspaceId: "ws_fieldwork",
    provider: "instagram",
    providerLabel: "Instagram",
    externalId: "ig_17841400001",
    handle: "@fieldwork.coffee",
    displayName: "Fieldwork Coffee",
    status: "connected",
    initials: "FC",
    reconnectable: true,
  },
  {
    id: "acct_ig_roastery",
    connectionId: "conn_ig_roastery",
    workspaceId: "ws_fieldwork",
    provider: "instagram",
    providerLabel: "Instagram",
    externalId: "ig_17841400002",
    handle: "@fieldwork.roastery",
    displayName: "Fieldwork Roastery",
    status: "connected",
    initials: "FR",
    reconnectable: true,
  },
  {
    id: "acct_fb_fieldwork",
    connectionId: "conn_fb_fieldwork",
    workspaceId: "ws_fieldwork",
    provider: "facebook",
    providerLabel: "Facebook Page",
    externalId: "fb_10240000001",
    handle: "Fieldwork Coffee Page",
    displayName: "Fieldwork Coffee",
    status: "connected",
    initials: "FC",
    reconnectable: true,
  },
  {
    id: "acct_ig_archive",
    connectionId: "conn_ig_archive",
    workspaceId: "ws_fieldwork",
    provider: "instagram",
    providerLabel: "Instagram",
    externalId: "ig_17841400003",
    handle: "@fieldwork.archive",
    displayName: "Fieldwork Archive",
    status: "expired",
    statusReason: "Access expired · Reconnect to publish",
    initials: "FA",
    reconnectable: true,
  },
];

const harborAccounts: PrototypeAccount[] = [
  {
    id: "acct_harbor_ig",
    connectionId: "conn_harbor_ig",
    workspaceId: "ws_harbor",
    clientId: "harbor",
    clientName: "Harbor & Co",
    provider: "instagram",
    providerLabel: "Instagram",
    externalId: "ig_17842000001",
    handle: "@harborandco",
    displayName: "Harbor & Co",
    status: "connected",
    initials: "HC",
    reconnectable: true,
  },
  {
    id: "acct_harbor_fb",
    connectionId: "conn_harbor_fb",
    workspaceId: "ws_harbor",
    clientId: "harbor",
    clientName: "Harbor & Co",
    provider: "facebook",
    providerLabel: "Facebook Page",
    externalId: "fb_10240000011",
    handle: "Harbor & Co Page",
    displayName: "Harbor & Co",
    status: "connected",
    initials: "HC",
    reconnectable: true,
  },
  {
    id: "acct_harbor_ig_events",
    connectionId: "conn_harbor_ig_events",
    workspaceId: "ws_harbor",
    clientId: "harbor",
    clientName: "Harbor & Co",
    provider: "instagram",
    providerLabel: "Instagram",
    externalId: "ig_17842000002",
    handle: "@harbor.events",
    displayName: "Harbor Events",
    status: "connected",
    initials: "HE",
    reconnectable: true,
  },
];

const atelierAccounts: PrototypeAccount[] = [
  {
    id: "acct_atelier_ig",
    connectionId: "conn_atelier_ig",
    workspaceId: "ws_atelier",
    clientId: "atelier",
    clientName: "Harbor Atelier",
    provider: "instagram",
    providerLabel: "Instagram",
    externalId: "ig_17843000001",
    handle: "@harbor.atelier",
    displayName: "Harbor Atelier",
    status: "connected",
    initials: "HA",
    reconnectable: true,
  },
  {
    id: "acct_atelier_fb",
    connectionId: "conn_atelier_fb",
    workspaceId: "ws_atelier",
    clientId: "atelier",
    clientName: "Harbor Atelier",
    provider: "facebook",
    providerLabel: "Facebook Page",
    externalId: "fb_10240000021",
    handle: "Harbor Atelier Studio",
    displayName: "Harbor Atelier",
    status: "connected",
    initials: "HA",
    reconnectable: true,
  },
];

function media(
  id: string,
  name: string,
  kind: SharedMediaAsset["kind"],
  dimensions: string,
  tone: SharedMediaAsset["tone"],
  updatedAt: string,
): SharedMediaAsset {
  return { id, name, kind, dimensions, tone, usedIn: [], updatedAt };
}

function campaign(
  input: Omit<Partial<MarketingCampaign>, "brief"> & {
    id: string;
    name: string;
    timezone: string;
    brief?: Partial<CampaignBrief>;
  },
): MarketingCampaign {
  const { id, name, timezone, brief, phases, plan, ...rest } = input;
  return {
    subtitle: "Content Studio prototype",
    mode: "multi_phase",
    status: "planning",
    startMonth: "2026-12",
    dateRange: "1 – 31 Dec 2026",
    nextActionLabel: "Prepare launch content",
    channels: ["social"],
    suppressRecentBuyers: false,
    emergencyPaused: false,
    ...rest,
    id,
    name,
    brief: {
      ...blankBrief(timezone),
      goal: "Launch the seasonal collection",
      windowLabel: "1 – 31 Dec 2026",
      ...brief,
    },
    phases: phases ?? [
      {
        id: id + "_prep",
        key: "warmup",
        title: "Preparation",
        window: "1 – 15 Dec",
        leadTimeNote: "",
        objective: "Prepare assets and copy",
      },
      {
        id: id + "_launch",
        key: "launch",
        title: "Launch",
        window: "16 – 31 Dec",
        leadTimeNote: "",
        objective: "Publish coordinated launch content",
      },
    ],
    plan: plan ?? {
      ...blankPlan(),
      objective: "Promotion",
      metric: "Qualified launch engagement",
      owner: "Owner",
      start: "2026-12-01",
      end: "2026-12-31",
      revision: 1,
    },
  };
}

function series(
  input: Partial<EditorialSeries> & { id: string; name: string; timezone: string },
): EditorialSeries {
  const { id, name, timezone, ...rest } = input;
  return {
    objective: "Publish recurring " + name,
    format: "social",
    channelLabel: "Instagram · Facebook",
    account: "Workspace",
    owner: "Maya",
    cadenceDays: 7,
    nextDate: "2026-12-21",
    scheduledTime: "09:00",
    campaignId: null,
    active: true,
    createdAt: new Date(PROTOTYPE_NOW - 14 * 86_400_000).toISOString(),
    ...rest,
    id,
    name,
    timezone,
  };
}

function creative(
  input: Partial<Item> & {
    id: string;
    title: string;
    body: string;
    owner: string;
    mediaIds: string[];
    accounts: PrototypeAccount[];
    overrides?: Record<string, CreativeTarget["overrides"]>;
  },
): Item {
  const { accounts, overrides, mediaIds, editorial, ...rest } = input;
  const targets = accounts.map((account) => ({
    ...makeTarget(account),
    overrides: overrides?.[account.id] ?? {},
  }));
  return {
    campaignId: null,
    format: "social",
    channelLabel: "No accounts selected",
    status: "draft",
    scheduledDate: "",
    scheduledDayLabel: "Unscheduled",
    scheduledTime: "09:00",
    version: 1,
    comments: [],
    destinations: [],
    ...rest,
    id: input.id,
    title: input.title,
    body: input.body,
    owner: input.owner,
    editorial: {
      ideaId: input.id,
      placement: "Feed",
      ...editorial,
      mediaIds,
      targets,
    },
  };
}

function publishedAttempt(
  item: Item,
  account: PrototypeAccount,
  due: number,
  receipt: string,
): Attempt {
  return {
    id: JSON.stringify([item.id, "once", targetDestinationId(account.id)]),
    deliverableId: item.id,
    campaignId: item.campaignId,
    occurrence: "once",
    destinationId: targetDestinationId(account.id),
    provider: account.provider,
    providerRef: receipt,
    destination: `${account.providerLabel} · ${account.handle}`,
    at: due,
    due,
    status: "published",
    costMinor: 0,
    version: item.version,
    fingerprint: reviewKey(item),
    message: item.body,
    history: [
      {
        actor: "Simulator",
        status: "published",
        at: due,
        reason: `Simulated receipt · ${receipt}`,
      },
    ],
  };
}

function queuedAttempt(item: Item, account: PrototypeAccount, due: number): Attempt {
  return {
    id: JSON.stringify([item.id, "once", targetDestinationId(account.id)]),
    deliverableId: item.id,
    campaignId: item.campaignId,
    occurrence: "once",
    destinationId: targetDestinationId(account.id),
    provider: account.provider,
    destination: `${account.providerLabel} · ${account.handle}`,
    at: PROTOTYPE_NOW,
    due,
    status: "queued",
    costMinor: 0,
    version: item.version,
    fingerprint: reviewKey(item),
    message: item.body,
    history: [
      {
        actor: "owner",
        status: "queued",
        at: PROTOTYPE_NOW,
        reason: "Launch confirmed",
      },
    ],
  };
}

function workspace(
  fixtureId: PrototypeFixtureId,
  input: Omit<PrototypeWorkspaceInfo, "fixtureId">,
): PrototypeWorkspaceInfo {
  return { fixtureId, ...input };
}

function baseState(
  fixtureId: PrototypeFixtureId,
  info: PrototypeWorkspaceInfo,
  accounts: PrototypeAccount[],
  role: PrototypeRole = "owner",
): PrototypeState {
  const seedKey =
    fixtureId === "ripple-coffee"
      ? "prototype:coffee"
      : fixtureId === "ripple-empty"
        ? "prototype:empty"
        : fixtureId === "vessel-harbor"
          ? "prototype:v1"
          : "prototype:v2";
  const base = seedLab(PROTOTYPE_NOW, seedKey);
  base.now = PROTOTYPE_NOW;
  base.offset = 0;
  base.revision = 1;
  base.actor = roleToActor(role, info.policy);
  base.actorOverride = true;
  base.campaigns = [];
  base.deliverables = [];
  base.gates = [];
  base.schedules = [];
  base.series = [];
  base.commitments = [];
  base.media = [];
  base.connections = [];
  base.templates = [];
  base.offline = [];
  base.activity = [];
  base.library = {
    policy: info.policy,
    brand: {},
    templates: [],
    files: {},
    archived: [],
    notes: [],
    autosaves: {},
  };
  base.delivery.contacts = [];
  base.delivery.attempts = [];
  base.delivery.audiences = {};
  base.delivery.config = {};
  base.delivery.failures = {};
  base.delivery.destinationFailures = {};
  base.delivery.tests = [];
  return {
    ...base,
    prototype: {
      fixtureId,
      workspace: info,
      accounts,
      mediaMeta: {},
      itemMeta: {},
      role,
      savedAt: PROTOTYPE_NOW,
    },
  };
}

function addMedia(
  state: PrototypeState,
  asset: SharedMediaAsset,
  meta: PrototypeMediaMeta,
) {
  state.media.push(asset);
  state.prototype.mediaMeta[asset.id] = meta;
}

function addCreative(
  state: PrototypeState,
  item: Item,
  meta: { updatedAt: number; updatedBy: string },
) {
  syncPrototypeDestinations(state, item);
  state.deliverables.push(item);
  state.prototype.itemMeta[item.id] = meta;
}

function refreshReviewKeys(state: PrototypeState) {
  for (const item of state.deliverables) {
    if (["approved", "scheduled", "needs_review"].includes(item.status)) {
      const campaign = state.campaigns.find((entry) => entry.id === item.campaignId);
      item.editorial!.reviewKey = reviewKey(item, campaign);
    }
  }
}

function seedCoffee(role: PrototypeRole): PrototypeState {
  const info = workspace("ripple-coffee", {
    product: "ripple",
    name: "Fieldwork Coffee",
    reviewerName: "Maya Dlamini",
    reviewerEmail: "maya@fieldwork.coffee",
    timezone: "Africa/Johannesburg",
    policy: "internal",
  });
  const state = baseState("ripple-coffee", info, coffeeAccounts, role);
  const [igCoffee, igRoastery, fbPage, igArchive] = coffeeAccounts;
  addMedia(
    state,
    media("coffee_m1", "Morning ritual · pour-over", "Image", "2400×3000", "amber", "Today"),
    { url: "/media/content/morning-ritual.jpg", alt: "Slow pour-over on a sunlit counter", tag: "photo" },
  );
  addMedia(
    state,
    media("coffee_m2", "Iced pour-over close-up", "Image", "2400×3000", "stone", "Yesterday"),
    { url: "/media/content/iced-pour-over.jpg", alt: "Iced pour-over with orange peel", tag: "photo" },
  );
  addMedia(
    state,
    media("coffee_m3", "Roastery note flat lay", "Image", "2000×2000", "emerald", "2 days ago"),
    { url: "/media/content/roastery-note.jpg", alt: "Roastery tasting notes and beans", tag: "photo" },
  );
  addMedia(
    state,
    media("coffee_m4", "Roastery packing floor · 15s", "Video", "1080×1920 · 0:15", "slate", "Yesterday"),
    {
      url: "/media/content/sunday-pour.jpg",
      poster: "/media/content/sunday-pour.jpg",
      alt: "Packing coffee orders on the roastery floor",
      tag: "video",
      duration: "0:15",
    },
  );
  addMedia(
    state,
    media("coffee_brand_1", "Fieldwork Coffee wordmark", "Image", "1600×900", "amber", "1 week ago"),
    { url: svgAsset("Fieldwork Coffee", "#2f3b33", "#f5efe2", "#d7b37a"), alt: "Fieldwork Coffee wordmark", tag: "brand" },
  );
  addMedia(
    state,
    media("coffee_brand_2", "Fieldwork seasonal palette", "Image", "1200×1200", "rose", "1 week ago"),
    { url: svgAsset("Seasonal palette", "#6f4a2e", "#f7e6cf", "#d9a066"), alt: "Seasonal brand palette", tag: "brand" },
  );

  state.library.templates = [
    {
      id: "coffee_tpl_ritual",
      name: "Weekend ritual",
      format: "social",
      body: "Make space for a slower morning. This weekend's pour-over is ready.",
      mediaIds: ["coffee_m1"],
    },
    {
      id: "coffee_tpl_new",
      name: "New arrival",
      format: "social",
      body: "New on the bar: small-batch coffee with bright citrus notes.",
      mediaIds: ["coffee_m2"],
    },
    {
      id: "coffee_tpl_note",
      name: "Roastery note",
      format: "social",
      body: "Notes from the roastery: this week's lots landed fresh.",
      mediaIds: ["coffee_m3"],
    },
  ];

  const christmas = campaign({
    id: "camp_christmas_launch",
    name: "Christmas Collection Launch",
    subtitle: "Two-week seasonal launch across Instagram and Facebook",
    timezone: info.timezone,
    brief: {
      goal: "Launch the Christmas collection to existing followers",
      windowLabel: "15 – 24 Dec 2026",
      offerSummary: "Christmas collection now available",
      landingUrl: "https://fieldwork.coffee/christmas",
      utmCampaign: "christmas_launch",
    },
    phases: [
      {
        id: "camp_christmas_launch_prep",
        key: "warmup",
        title: "Preparation",
        window: "15 – 19 Dec",
        leadTimeNote: "",
        objective: "Prepare launch assets",
      },
      {
        id: "camp_christmas_launch_launch",
        key: "launch",
        title: "Launch",
        window: "20 – 24 Dec",
        leadTimeNote: "",
        objective: "Publish launch content",
      },
    ],
  });
  const alwaysOn = campaign({
    id: "camp_coffee_rituals",
    name: "Always-On Coffee Rituals",
    subtitle: "Ongoing organic social rhythm",
    mode: "ongoing",
    status: "ongoing",
    timezone: info.timezone,
    brief: {
      goal: "Keep the weekly ritual top of mind",
      windowLabel: "Ongoing",
      offerSummary: "Fresh coffee, roasted weekly",
      landingUrl: "https://fieldwork.coffee",
      utmCampaign: "always_on_rituals",
    },
    phases: [
      {
        id: "camp_coffee_rituals_rotation",
        key: "rotation",
        title: "Active rotation",
        window: "Ongoing",
        leadTimeNote: "",
        objective: "Publish weekly ritual content",
      },
    ],
  });
  state.campaigns = [christmas, alwaysOn];
  state.series = [
    series({
      id: "series_monday_menu",
      name: "Monday Menu",
      objective: "Publish the weekly menu",
      timezone: info.timezone,
      nextDate: "2026-12-21",
      account: "Fieldwork Coffee",
    }),
    series({
      id: "series_roast_note",
      name: "Roastery Note",
      objective: "Share one roastery note each Friday",
      timezone: info.timezone,
      nextDate: "2026-12-25",
      scheduledTime: "08:30",
      account: "Fieldwork Coffee",
    }),
  ];

  const coldBrew = creative({
    id: "coffee_draft_cold_brew",
    title: "Cold brew launch",
    body: "Cold brew season starts Monday. Small batches, steeped slow.",
    owner: "Maya",
    mediaIds: ["coffee_m2"],
    accounts: [igCoffee, fbPage],
    scheduledDate: "",
    status: "draft",
  });
  const expiredDraft = creative({
    id: "coffee_draft_archive",
    title: "Archive promo",
    body: "A look back at our archive roast, back for one weekend only.",
    owner: "Maya",
    mediaIds: ["coffee_m1"],
    accounts: [igArchive, igCoffee],
    scheduledDate: "2026-12-22",
    scheduledTime: "10:00",
    status: "draft",
    editorial: { placement: "Feed", reviewer: "Maya Dlamini" },
  });
  const festiveReview = creative({
    id: "coffee_review_festive",
    title: "Festive gift tin",
    body: "The festive gift tin is back. Roasted to order, packed for gifting.",
    owner: "Nadia",
    mediaIds: ["coffee_m3"],
    accounts: [igCoffee, igRoastery, fbPage],
    overrides: {
      acct_fb_fieldwork: {
        format: "Link card",
        crop: "1.91:1",
        link: "https://fieldwork.coffee/christmas",
        caption: "The festive gift tin is back. Order by 18 December for delivery before the holidays.",
      },
    },
    headline: "Christmas gift tins",
    destinationUrl: "https://fieldwork.coffee/christmas",
    campaignId: christmas.id,
    phaseKey: "launch",
    scheduledDate: "2026-12-22",
    scheduledTime: "09:00",
    status: "needs_review",
    version: 2,
    editorial: { placement: "Feed", reviewer: "Maya Dlamini", due: "2026-12-20" },
    comments: [
      {
        id: "coffee_comment_1",
        author: "Nadia",
        role: "Content",
        body: "Facebook card has its own shorter caption. Instagram keeps the shared copy.",
        createdAt: "Yesterday",
      },
    ],
  });
  const scheduled = creative({
    id: "coffee_scheduled_pour",
    title: "Sunday pour-over",
    body: "Sunday plans: a slow pour-over and the crossword. What is in your cup?",
    owner: "Maya",
    mediaIds: ["coffee_m1"],
    accounts: [igCoffee, fbPage],
    seriesId: "series_monday_menu",
    scheduledDate: "2026-12-21",
    scheduledTime: "09:00",
    status: "scheduled",
    editorial: { placement: "Feed", reviewer: "Maya Dlamini" },
  });
  const published = creative({
    id: "coffee_published_roast",
    title: "Roastery note · Ethiopia",
    body: "Fresh Ethiopian lots landed this morning: jasmine, peach and a clean finish.",
    owner: "Maya",
    mediaIds: ["coffee_m3"],
    accounts: [igCoffee, igRoastery, fbPage],
    scheduledDate: "2026-12-18",
    scheduledTime: "09:00",
    status: "published",
    version: 2,
    editorial: { placement: "Feed", reviewer: "Maya Dlamini" },
  });

  addCreative(state, coldBrew, { updatedAt: PROTOTYPE_NOW - 2 * 3_600_000, updatedBy: "Maya" });
  addCreative(state, expiredDraft, { updatedAt: PROTOTYPE_NOW - 5 * 3_600_000, updatedBy: "Maya" });
  addCreative(state, festiveReview, { updatedAt: PROTOTYPE_NOW - 18 * 3_600_000, updatedBy: "Nadia" });
  addCreative(state, scheduled, { updatedAt: PROTOTYPE_NOW - 26 * 3_600_000, updatedBy: "Maya" });
  addCreative(state, published, { updatedAt: PROTOTYPE_NOW - 30 * 3_600_000, updatedBy: "Maya" });
  refreshReviewKeys(state);

  const publishedDue = PROTOTYPE_NOW - 22 * 3_600_000;
  state.delivery.attempts.push(
    publishedAttempt(published, igCoffee, publishedDue, "rcpt_inst_coffee1"),
    publishedAttempt(published, igRoastery, publishedDue, "rcpt_inst_roast1"),
    publishedAttempt(published, fbPage, publishedDue, "rcpt_face_coffee1"),
  );
  const scheduledDue = PROTOTYPE_NOW + 2 * 86_400_000;
  state.delivery.attempts.push(
    queuedAttempt(scheduled, igCoffee, scheduledDue),
    queuedAttempt(scheduled, fbPage, scheduledDue),
  );
  state.activity = [
    { at: PROTOTYPE_NOW - 2 * 3_600_000, actor: "Maya", label: "Saved draft · Cold brew launch" },
    { at: PROTOTYPE_NOW - 18 * 3_600_000, actor: "Nadia", label: "Submitted for review · Festive gift tin" },
  ];
  return state;
}

function seedEmpty(role: PrototypeRole): PrototypeState {
  const info = workspace("ripple-empty", {
    product: "ripple",
    name: "Empty workspace",
    reviewerName: "Maya Dlamini",
    reviewerEmail: "maya@empty.test",
    timezone: "Africa/Johannesburg",
    policy: "internal",
  });
  return baseState("ripple-empty", info, [], role);
}

function seedHarbor(role: PrototypeRole): PrototypeState {
  const info = workspace("vessel-harbor", {
    product: "vessel",
    name: "Harbor & Co",
    clientName: "Harbor & Co",
    reviewerName: "Aisha Patel",
    reviewerEmail: "aisha@harborandco.co.za",
    timezone: "Africa/Johannesburg",
    policy: "client",
  });
  const state = baseState("vessel-harbor", info, harborAccounts, role);
  const [igHarbor, fbHarbor, igEvents] = harborAccounts;
  addMedia(
    state,
    media("harbor_m1", "Harbor linen table", "Image", "2400×3000", "stone", "Today"),
    { url: "/media/content/sunday-pour.jpg", alt: "Linen table set for a slow brunch", tag: "photo" },
  );
  addMedia(
    state,
    media("harbor_m2", "Harbor founder portrait", "Image", "3200×2400", "slate", "Yesterday"),
    { url: "/media/content/head-roaster.jpg", alt: "Founder portrait in the Harbor studio", tag: "photo" },
  );
  addMedia(
    state,
    media("harbor_brand_1", "Harbor & Co wordmark", "Image", "1600×900", "emerald", "3 days ago"),
    { url: svgAsset("Harbor & Co", "#243b3a", "#f2ede1", "#c8a96b"), alt: "Harbor & Co wordmark", tag: "brand" },
  );
  state.library.templates = [
    {
      id: "harbor_tpl_table",
      name: "Harbor table edit",
      format: "social",
      body: "Set the table slowly. Our summer edit is live in store.",
      mediaIds: ["harbor_m1"],
    },
  ];
  const campaignRecord = campaign({
    id: "camp_harbor_holiday",
    name: "Harbor Holiday Edit",
    subtitle: "Client-approved holiday campaign",
    timezone: info.timezone,
    brief: {
      goal: "Introduce the holiday table edit",
      windowLabel: "18 – 24 Dec 2026",
      offerSummary: "Holiday table edit now in store",
      landingUrl: "https://harborandco.co.za/holiday",
      utmCampaign: "harbor_holiday",
    },
  });
  state.campaigns = [campaignRecord];
  state.series = [
    series({
      id: "series_harbor_table",
      name: "Harbor Table",
      objective: "Weekly styling note",
      timezone: info.timezone,
      nextDate: "2026-12-23",
      account: "Harbor & Co",
      owner: "Elena",
    }),
  ];
  const draft = creative({
    id: "harbor_draft_table",
    title: "Harbor summer table",
    body: "Linen, stoneware and late afternoon light. The Harbor summer table is open.",
    owner: "Elena",
    mediaIds: ["harbor_m1"],
    accounts: [igHarbor, fbHarbor],
    overrides: {
      acct_harbor_ig: { crop: "1:1" },
    },
    scheduledDate: "2026-12-22",
    scheduledTime: "10:00",
    status: "draft",
    editorial: { placement: "Feed", reviewer: "Aisha Patel" },
  });
  const review = creative({
    id: "harbor_review_holiday",
    title: "Harbor holiday edit",
    body: "The holiday edit is here: warm linen, handmade glassware and quiet colour.",
    owner: "Elena",
    mediaIds: ["harbor_m2"],
    accounts: [igHarbor, igEvents, fbHarbor],
    overrides: {
      acct_harbor_ig_events: {
        caption: "Save the date: Harbor holiday shopping evening, Thursday from 17:00.",
        mediaIds: ["harbor_m1"],
      },
    },
    campaignId: campaignRecord.id,
    phaseKey: "launch",
    scheduledDate: "2026-12-22",
    scheduledTime: "09:00",
    status: "needs_review",
    version: 1,
    editorial: { placement: "Feed", reviewer: "Aisha Patel", due: "2026-12-21" },
  });
  addCreative(state, draft, { updatedAt: PROTOTYPE_NOW - 3 * 3_600_000, updatedBy: "Elena" });
  addCreative(state, review, { updatedAt: PROTOTYPE_NOW - 9 * 3_600_000, updatedBy: "Elena" });
  refreshReviewKeys(state);
  state.library.notes.push({
    id: "harbor_note_internal",
    itemId: review.id,
    internal: true,
    author: "Elena",
    body: "Internal: Aisha prefers the shorter caption on the events account. Keep the other two as written.",
    at: new Date(PROTOTYPE_NOW - 5 * 3_600_000).toISOString(),
    version: review.version,
  });
  return state;
}

function seedAtelier(role: PrototypeRole): PrototypeState {
  const info = workspace("vessel-atelier", {
    product: "vessel",
    name: "Harbor Atelier",
    clientName: "Harbor Atelier",
    reviewerName: "Naledi Mokoena",
    reviewerEmail: "naledi@harboratelier.co.za",
    timezone: "Europe/London",
    policy: "client",
  });
  const state = baseState("vessel-atelier", info, atelierAccounts, role);
  const [igAtelier, fbAtelier] = atelierAccounts;
  addMedia(
    state,
    media("atelier_m1", "Atelier studio grid", "Image", "2000×2000", "amber", "Today"),
    { url: svgAsset("Atelier Winter", "#4a3b2f", "#f7efe3", "#c7a76c"), alt: "Atelier studio grid", tag: "photo" },
  );
  addMedia(
    state,
    media("atelier_m2", "Atelier ceramics detail", "Image", "2400×3000", "rose", "Yesterday"),
    { url: "/media/content/roastery-note.jpg", alt: "Ceramics detail on the atelier bench", tag: "photo" },
  );
  addMedia(
    state,
    media("atelier_brand_1", "Harbor Atelier wordmark", "Image", "1600×900", "slate", "2 days ago"),
    { url: svgAsset("Harbor Atelier", "#3a3038", "#f4eee7", "#b88b6a"), alt: "Harbor Atelier wordmark", tag: "brand" },
  );
  state.library.templates = [
    {
      id: "atelier_tpl_open",
      name: "Open studio note",
      format: "social",
      body: "The studio doors are open this weekend. Come see the winter collection.",
      mediaIds: ["atelier_m1"],
    },
  ];
  state.campaigns = [
    campaign({
      id: "camp_atelier_winter",
      name: "Atelier Winter Open Studio",
      subtitle: "Client review for Harbor Atelier",
      timezone: info.timezone,
      brief: {
        goal: "Invite clients to the winter open studio",
        windowLabel: "20 – 23 Dec 2026",
        offerSummary: "Winter open studio",
        landingUrl: "https://harboratelier.co.uk/open-studio",
        utmCampaign: "atelier_winter",
      },
    }),
  ];
  state.series = [
    series({
      id: "series_atelier_note",
      name: "Atelier Note",
      objective: "Weekly studio note",
      timezone: info.timezone,
      nextDate: "2026-12-24",
      account: "Harbor Atelier",
      owner: "Jonas",
    }),
  ];
  const review = creative({
    id: "atelier_review_winter",
    title: "Atelier winter open studio",
    body: "The winter open studio is next weekend. New ceramics, warm drinks and studio tours.",
    owner: "Jonas",
    mediaIds: ["atelier_m1"],
    accounts: [igAtelier, fbAtelier],
    overrides: {
      acct_atelier_fb: { format: "Link card", crop: "1.91:1", link: "https://harboratelier.co.uk/open-studio" },
    },
    headline: "Winter open studio",
    destinationUrl: "https://harboratelier.co.uk/open-studio",
    campaignId: "camp_atelier_winter",
    phaseKey: "launch",
    scheduledDate: "2026-12-21",
    scheduledTime: "11:00",
    status: "needs_review",
    version: 1,
    editorial: { placement: "Feed", reviewer: "Naledi Mokoena", due: "2026-12-20" },
  });
  addCreative(state, review, { updatedAt: PROTOTYPE_NOW - 4 * 3_600_000, updatedBy: "Jonas" });
  refreshReviewKeys(state);
  state.library.notes.push({
    id: "atelier_note_internal",
    itemId: review.id,
    internal: true,
    author: "Jonas",
    body: "Internal: keep the Facebook link card headline short.",
    at: new Date(PROTOTYPE_NOW - 3 * 3_600_000).toISOString(),
    version: review.version,
  });
  return state;
}

export function seedPrototypeState(
  fixtureId: PrototypeFixtureId,
  role: PrototypeRole = "owner",
): PrototypeState {
  const state =
    fixtureId === "ripple-coffee"
      ? seedCoffee(role)
      : fixtureId === "ripple-empty"
        ? seedEmpty(role)
        : fixtureId === "vessel-harbor"
          ? seedHarbor(role)
          : seedAtelier(role);
  return normalizePrototypeState(state);
}

export function normalizePrototypeState(state: PrototypeState): PrototypeState {
  state.prototype.mediaMeta ??= {};
  state.prototype.itemMeta ??= {};
  state.library.files ??= {};
  state.library.archived ??= [];
  state.library.notes ??= [];
  state.library.templates ??= [];
  state.library.autosaves ??= {};
  state.library.policy = state.prototype.workspace.policy;
  state.actor = roleToActor(state.prototype.role, state.prototype.workspace.policy);
  state.offline = [];
  for (const item of state.deliverables) {
    item.comments ??= [];
    item.editorial ??= {};
    syncPrototypeDestinations(state, item);
    state.prototype.itemMeta[item.id] ??= {
      updatedAt: state.prototype.savedAt || PROTOTYPE_NOW,
      updatedBy: item.owner,
    };
  }
  return state;
}

export function parsePrototypeState(raw: string, fixtureId: PrototypeFixtureId): PrototypeState {
  const state = JSON.parse(raw) as PrototypeState;
  if (
    !state ||
    state.schema !== 1 ||
    !Number.isSafeInteger(state.revision) ||
    state.prototype?.fixtureId !== fixtureId ||
    !Array.isArray(state.deliverables) ||
    !Array.isArray(state.campaigns) ||
    !Array.isArray(state.prototype?.accounts) ||
    !Array.isArray(state.prototype?.accounts) ||
    !state.delivery ||
    !Array.isArray(state.delivery.attempts) ||
    !state.library
  )
    throw Error("Unsupported or damaged prototype data");
  return normalizePrototypeState(state);
}
