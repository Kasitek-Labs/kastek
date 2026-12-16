export type Plan = {
  id: string;
  product: "growth" | "agency";
  name: string;
  description: string;
  monthly: number;
  annual: number;
  seats: number;
  contacts: number | null;
  clients: number | null;
  sends: number | null;
  features: readonly string[];
};

function freezePlan(plan: Plan): Plan {
  return Object.freeze({
    ...plan,
    features: Object.freeze([...plan.features]),
  });
}

const growthPlans: readonly Plan[] = Object.freeze([
  freezePlan({
    id: "starter",
    product: "growth",
    name: "Starter",
    description: "For a small team getting started.",
    monthly: 0,
    annual: 0,
    seats: 2,
    contacts: 1000,
    clients: null,
    sends: 1000,
    features: ["1,000 contacts", "2 team members", "Campaigns and inbox"],
  }),
  freezePlan({
    id: "growth",
    product: "growth",
    name: "Growth",
    description: "For a team running marketing and support together.",
    monthly: 49900,
    annual: 499000,
    seats: 5,
    contacts: 10000,
    clients: null,
    sends: 5000,
    features: [
      "10,000 contacts",
      "5 team members",
      "Analytics and agents",
      "Priority support",
    ],
  }),
  freezePlan({
    id: "scale",
    product: "growth",
    name: "Scale",
    description: "For larger teams and client portfolios.",
    monthly: 129900,
    annual: 1299000,
    seats: 15,
    contacts: 50000,
    clients: null,
    sends: 20000,
    features: [
      "50,000 contacts",
      "15 team members",
      "Advanced reporting",
      "Dedicated support",
    ],
  }),
]);

const agencyPlans: readonly Plan[] = Object.freeze([
  freezePlan({
    id: "studio",
    product: "agency",
    name: "Studio",
    description: "For a small agency managing a focused client roster.",
    monthly: 29900,
    annual: 299000,
    seats: 3,
    contacts: null,
    clients: 10,
    sends: null,
    features: [
      "Up to 10 clients",
      "3 team seats",
      "Client approvals",
      "Portfolio reporting",
    ],
  }),
  freezePlan({
    id: "partner",
    product: "agency",
    name: "Partner",
    description: "For a growing agency with a larger client portfolio.",
    monthly: 79900,
    annual: 799000,
    seats: 8,
    contacts: null,
    clients: 30,
    sends: null,
    features: [
      "Up to 30 clients",
      "8 team seats",
      "Client approvals",
      "Portfolio reporting",
    ],
  }),
]);

export function plansFor(product: "growth" | "agency"): readonly Plan[] {
  if (product === "growth") return growthPlans;
  if (product === "agency") return agencyPlans;
  return [];
}

export function getPlan(product: "growth" | "agency", id: string): Plan | undefined {
  return plansFor(product).find((plan) => plan.id === id);
}
