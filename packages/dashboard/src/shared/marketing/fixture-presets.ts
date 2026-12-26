import { evaluateNode, seedSegments } from "./segments";
import { normalizeLab, seedLab, type LabState } from "./lab-state";
import { seedContentFixtureState, PROTOTYPE_NOW, type ContentFixtureId } from "./social-fixtures";

export type MarketingPresetId =
  | "baseline"
  | "salon"
  | "retailer"
  | "services"
  | "empty"
  | "content-coffee"
  | "content-empty"
  | "content-harbor"
  | "content-atelier";

export const MARKETING_PRESETS: Array<{ id: MarketingPresetId; label: string; description: string }> = [
  { id: "baseline", label: "Coffee & retail baseline", description: "Seeded multi-channel workspace with campaigns, content and history." },
  { id: "salon", label: "Salon appointments", description: "Capacity-led salon workspace with services and upcoming bookings." },
  { id: "retailer", label: "Retailer launch", description: "Product catalog, scarce stock, promo codes and phased retail campaign." },
  { id: "services", label: "Services lead programme", description: "Open-ended lead generation with recurring creative refresh." },
  { id: "empty", label: "Empty workspace", description: "No prebuilt campaigns or content for first-use states." },
  {
    id: "content-coffee",
    label: "Content Studio · Fieldwork Coffee",
    description: "Two Instagram accounts, one Facebook Page and an expired account at Sat 19 Dec 2026 09:00.",
  },
  {
    id: "content-empty",
    label: "Content Studio · Empty workspace",
    description: "No content or social accounts yet.",
  },
  {
    id: "content-harbor",
    label: "Content Studio · Harbor & Co",
    description: "Client review by Aisha Patel in Africa/Johannesburg.",
  },
  {
    id: "content-atelier",
    label: "Content Studio · Harbor Atelier",
    description: "Client review by Naledi Mokoena in Europe/London.",
  },
];

function contentFixtureId(preset: MarketingPresetId): ContentFixtureId | null {
  if (preset === "content-coffee") return "ripple-coffee";
  if (preset === "content-empty") return "ripple-empty";
  if (preset === "content-harbor") return "vessel-harbor";
  if (preset === "content-atelier") return "vessel-atelier";
  return null;
}

function replaceBrand(state: LabState, brand: string, domain: string, slug: string) {
  const map = (value: string) =>
    value
      .replaceAll("Fieldwork Coffee", brand)
      .replaceAll("Fieldwork", brand)
      .replaceAll("fieldwork.coffee", domain)
      .replaceAll("fieldwork", slug);
  const json = JSON.stringify(state, (key, value) =>
    ["contacts", "delivery", "outcomes", "orders"].includes(key) ? value : typeof value === "string" ? map(value) : value,
  );
  return JSON.parse(json) as LabState;
}

export function seedMarketingPreset(
  preset: MarketingPresetId,
  now = Date.now(),
  scopeKey = "growth:labs",
): LabState {
  const fixtureId = contentFixtureId(preset);
  if (fixtureId) {
    const fixture = normalizeLab(seedContentFixtureState(fixtureId, "owner"), scopeKey);
    fixture.offset = PROTOTYPE_NOW - Date.now();
    fixture.now = PROTOTYPE_NOW;
    return fixture;
  }
  if (preset === "baseline") return seedLab(now, "growth:labs");
  if (preset === "empty") {
    const state = seedLab(now, "growth:empty");
    state.campaigns = [];
    state.deliverables = [];
    state.gates = [];
    state.schedules = [];
    state.series = [];
    state.media = [];
    state.library = {
      ...state.library,
      autosaves: {},
      brand: {},
      files: {},
      archived: [],
      notes: [],
    };
    state.delivery.contacts = [];
    state.delivery.audiences = {};
    state.delivery.attempts = [];
    state.delivery.tests = [];
    state.contacts = [];
    state.outcomes = [];
    state.orders = [];
    state.ruleRuns = [];
    state.followUps = [];
    state.inboxAssignments = [];
    state.segments = [];
    state.activity = [];
    return state;
  }

  const brand =
    preset === "salon" ? "Lumen Salon" : preset === "retailer" ? "Northbound Supply" : "Clearpath Advisory";
  const domain =
    preset === "salon" ? "lumensalon.co.za" : preset === "retailer" ? "northboundsupply.co.za" : "clearpathadvisory.co.za";
  const slug = preset === "salon" ? "lumensalon" : preset === "retailer" ? "northbound" : "clearpath";
  let state = replaceBrand(seedLab(now, scopeKey), brand, domain, slug);

  state.capacity = preset === "salon" ? 6 : preset === "services" ? 4 : 12;
  const quick = state.campaigns.find((campaign) => campaign.mode === "quick_send");
  const alwaysOn = state.campaigns.find((campaign) => campaign.mode === "ongoing");
  if (preset === "salon") {
    if (quick) {
      quick.name = "Fill Thursday & Friday appointments";
      quick.subtitle = "Salon capacity push with upcoming-booking exclusions";
      quick.plan = {
        ...(quick.plan ?? {
          objective: "Bookings",
          metric: "Confirmed bookings",
          source: "",
          owner: "You",
          product: "",
          bookingUrl: "",
          start: "",
          end: "",
          allocation: {},
          revision: 1,
          history: [],
        }),
        objective: "Bookings",
        metric: "Confirmed bookings",
        product: "Signature Cut & Finish",
        discount: 15,
        target: 20,
      };
      quick.brief.offerSummary = "Midweek colour and cut offer · discount capped at 15%";
    }
    state.products[0] = {
      ...state.products[0]!,
      id: state.products[0]!.id,
      name: "Signature Cut & Finish",
      sku: "LS-CUT-FIN",
      description: "Consultation, wash, cut and finish.",
      priceMinor: 45000,
      stock: 12,
      service: true,
      offerTerms: "Weekday appointments only · 15% maximum discount.",
      lowStockThreshold: 3,
    };
    state.products[1] = {
      ...state.products[1]!,
      name: "Colour Consultation",
      sku: "LS-COLOUR",
      description: "Colour patch test and treatment plan.",
      priceMinor: 65000,
      stock: 8,
      service: true,
    };
    const contacts = state.delivery.contacts;
    if (contacts[1]) {
      contacts[1]!.tags = [...new Set([...contacts[1]!.tags, "Upcoming booking"])];
      contacts[1]!.booked = true;
    }
    if (contacts[2]) contacts[2]!.consent = false;
    state.segments = seedSegments();
  } else if (preset === "retailer") {
    if (quick) {
      quick.name = "Winter drop · teaser, VIP and public launch";
      quick.subtitle = "Phased retail launch with non-buyer reminder and low stock hold";
      quick.plan = {
        ...(quick.plan ?? {
          objective: "Sales",
          metric: "Orders",
          source: "",
          owner: "You",
          product: "",
          bookingUrl: "",
          start: "",
          end: "",
          allocation: {},
          revision: 1,
          history: [],
        }),
        objective: "Sales",
        metric: "Orders",
        product: "Winter Drop Hoodie",
        priceMinor: 79900,
        availability: 24,
      };
      quick.brief.promoCode = "VIP15";
      quick.brief.offerSummary = "Early VIP access, public launch and non-buyer reminder";
    }
    state.products[0] = {
      ...state.products[0]!,
      name: "Winter Drop Hoodie",
      sku: "NB-HOOD-W",
      description: "Heavyweight fleece hoodie in limited run.",
      priceMinor: 79900,
      stock: 4,
      lowStockThreshold: 6,
    };
    state.products[1] = {
      ...state.products[1]!,
      name: "Winter Drop Cap",
      sku: "NB-CAP-W",
      description: "Embroidered cap.",
      priceMinor: 24900,
      stock: 3,
      lowStockThreshold: 5,
    };
    state.promoCodes.unshift({
      code: "VIP15",
      description: "15% early VIP access",
      kind: "percent",
      value: 15,
      active: true,
      expiresAt: now + 7 * 86_400_000,
      usageLimit: 80,
      used: 4,
      minSpendMinor: 50000,
    });
  } else {
    if (alwaysOn) {
      alwaysOn.name = "Always-On Advisory Lead Programme";
      alwaysOn.subtitle = "Monthly lead target with creative refresh and qualified-lead review";
      alwaysOn.plan = {
        ...(alwaysOn.plan ?? {
          objective: "Leads",
          metric: "Qualified leads",
          source: "",
          owner: "You",
          product: "",
          bookingUrl: "",
          start: "",
          end: "",
          allocation: {},
          revision: 1,
          history: [],
        }),
        objective: "Leads",
        metric: "Qualified leads",
        target: 60,
        budgetMinor: 1800000,
      };
    }
    state.products[0] = {
      ...state.products[0]!,
      name: "Strategy Session",
      sku: "CA-STRAT",
      description: "90-minute advisory working session.",
      priceMinor: 150000,
      stock: 999,
      service: true,
    };
    state.products[1] = {
      ...state.products[1]!,
      name: "Monthly Retainer",
      sku: "CA-RETAIN",
      description: "Ongoing advisory and reporting.",
      priceMinor: 1250000,
      stock: 999,
      service: true,
    };
  }

  // Ensure the seeded segments have snapshots after preset changes.
  for (const segment of state.segments) {
    const ids = state.delivery.contacts
      .filter((contact) => evaluateNode(state, contact, segment.definition).matched)
      .map((contact) => contact.id);
    if (segment.mode === "fixed") segment.fixedContactIds ??= ids;
    segment.lastSnapshotIds = ids;
  }
  return state;
}
