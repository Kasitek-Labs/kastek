import "dotenv/config";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import type { BillingProduct } from "@kasitek-labs/contracts";
import { createPool, transaction } from "./db.js";

export interface SeedCapability {
  key: string;
  product: BillingProduct;
  name: string;
  description: string;
  kind: "feature" | "limit" | "meter";
  scope?: "org" | "workspace";
  resetPolicy?: "none" | "daily" | "monthly";
  enforcement?: "hard_limit" | "soft_limit" | "feature_flag";
  unit?: string;
  valueType: "boolean" | "integer" | "decimal" | "string";
  displayGroup: string;
  displayOrder: number;
  implementationStatus: "implemented" | "product_pending" | "display_only";
  creditCostPerUnit?: string | null;
  creditCostMinimum?: string;
}

const CAPABILITIES: SeedCapability[] = [
  // Platform (shared across all KasiTek products)
  { key: "platform.limit.seats", product: "platform", name: "Organization seats", description: "Active org owners, employees, and agency staff across all KasiTek products (excludes Vessel client portal users).", kind: "limit", scope: "org", resetPolicy: "none", enforcement: "hard_limit", unit: "seats", valueType: "integer", displayGroup: "Platform", displayOrder: 10, implementationStatus: "implemented" },
  { key: "platform.feature.byok", product: "platform", name: "Bring your own key (BYOK)", description: "Connect your own model provider keys with zero markup.", kind: "feature", scope: "org", resetPolicy: "none", enforcement: "feature_flag", valueType: "boolean", displayGroup: "Platform", displayOrder: 20, implementationStatus: "implemented" },
  { key: "platform.feature.managed_models", product: "platform", name: "Managed AI models", description: "Run curated paid and free models through the shared KasiTek AI wallet.", kind: "feature", scope: "org", resetPolicy: "none", enforcement: "feature_flag", valueType: "boolean", displayGroup: "Platform", displayOrder: 30, implementationStatus: "implemented" },
  { key: "platform.feature.credit_topups", product: "platform", name: "Credit top-up packs", description: "Purchase non-expiring prepaid AI credit packs.", kind: "feature", scope: "org", resetPolicy: "none", enforcement: "feature_flag", valueType: "boolean", displayGroup: "Platform", displayOrder: 40, implementationStatus: "implemented" },

  // Ripple (growth)
  { key: "feature.inbox.access", product: "growth", name: "Shared inbox", description: "Access connected customer conversations in one inbox.", kind: "feature", scope: "org", resetPolicy: "none", enforcement: "feature_flag", valueType: "boolean", displayGroup: "Ripple", displayOrder: 10, implementationStatus: "implemented" },
  { key: "feature.contacts.access", product: "growth", name: "Contacts", description: "Access and manage workspace customer records.", kind: "feature", scope: "org", resetPolicy: "none", enforcement: "feature_flag", valueType: "boolean", displayGroup: "Ripple", displayOrder: 20, implementationStatus: "implemented" },
  { key: "feature.bookings.access", product: "growth", name: "Bookings", description: "Manage workspace booking services and appointments.", kind: "feature", scope: "org", resetPolicy: "none", enforcement: "feature_flag", valueType: "boolean", displayGroup: "Ripple", displayOrder: 30, implementationStatus: "implemented" },
  { key: "feature.templates.manage", product: "growth", name: "Message templates", description: "Create and manage reusable provider message templates.", kind: "feature", scope: "org", resetPolicy: "none", enforcement: "feature_flag", valueType: "boolean", displayGroup: "Ripple", displayOrder: 40, implementationStatus: "implemented" },
  { key: "feature.campaigns.manage", product: "growth", name: "Campaigns", description: "Create and manage customer messaging campaigns.", kind: "feature", scope: "org", resetPolicy: "none", enforcement: "feature_flag", valueType: "boolean", displayGroup: "Ripple", displayOrder: 50, implementationStatus: "implemented" },
  { key: "feature.campaigns.send", product: "growth", name: "Campaign sending", description: "Launch campaigns and send messages to campaign recipients.", kind: "feature", scope: "org", resetPolicy: "none", enforcement: "feature_flag", valueType: "boolean", displayGroup: "Ripple", displayOrder: 60, implementationStatus: "implemented" },
  { key: "feature.content.manage", product: "growth", name: "Content workspace", description: "Plan, create, schedule, and manage multi-platform content.", kind: "feature", scope: "org", resetPolicy: "none", enforcement: "feature_flag", valueType: "boolean", displayGroup: "Ripple", displayOrder: 70, implementationStatus: "implemented" },
  { key: "feature.content.publish", product: "growth", name: "Content publishing", description: "Publish approved content to connected social accounts.", kind: "feature", scope: "org", resetPolicy: "none", enforcement: "feature_flag", valueType: "boolean", displayGroup: "Ripple", displayOrder: 80, implementationStatus: "implemented" },
  { key: "feature.analytics.view", product: "growth", name: "Analytics", description: "View workspace, campaign, and connected-channel analytics.", kind: "feature", scope: "org", resetPolicy: "none", enforcement: "feature_flag", valueType: "boolean", displayGroup: "Ripple", displayOrder: 90, implementationStatus: "implemented" },
  { key: "feature.agents.manage", product: "growth", name: "Workspace agents", description: "Create, configure, and deploy workspace agents.", kind: "feature", scope: "org", resetPolicy: "none", enforcement: "feature_flag", valueType: "boolean", displayGroup: "Ripple", displayOrder: 100, implementationStatus: "implemented" },
  { key: "limit.connected_channels", product: "growth", name: "Connected channels", description: "Active external connections.", kind: "limit", scope: "org", resetPolicy: "none", enforcement: "hard_limit", unit: "channels", valueType: "integer", displayGroup: "Ripple", displayOrder: 110, implementationStatus: "implemented" },
  { key: "limit.campaign_recipients", product: "growth", name: "Campaign recipients", description: "Campaign recipients per month.", kind: "limit", scope: "org", resetPolicy: "monthly", enforcement: "hard_limit", unit: "recipients", valueType: "integer", displayGroup: "Ripple", displayOrder: 120, implementationStatus: "implemented" },
  { key: "limit.social_publishes", product: "growth", name: "Published content", description: "Social publishing operations per month.", kind: "limit", scope: "org", resetPolicy: "monthly", enforcement: "hard_limit", unit: "posts", valueType: "integer", displayGroup: "Ripple", displayOrder: 130, implementationStatus: "implemented" },
  { key: "limit.agent_deployments", product: "growth", name: "Agent deployments", description: "Agent deployment operations per month.", kind: "limit", scope: "org", resetPolicy: "monthly", enforcement: "hard_limit", unit: "deployments", valueType: "integer", displayGroup: "Ripple", displayOrder: 140, implementationStatus: "implemented" },
  { key: "limit.public_api_requests", product: "growth", name: "Public API requests", description: "Authenticated public API requests per month.", kind: "limit", scope: "org", resetPolicy: "monthly", enforcement: "hard_limit", unit: "requests", valueType: "integer", displayGroup: "Ripple", displayOrder: 150, implementationStatus: "implemented" },
  { key: "campaign_recipients", product: "growth", name: "Campaign recipient usage", description: "Campaign recipient meter.", kind: "meter", scope: "org", resetPolicy: "monthly", enforcement: "hard_limit", unit: "recipient", valueType: "integer", displayGroup: "Ripple Usage", displayOrder: 10, implementationStatus: "implemented", creditCostPerUnit: "0", creditCostMinimum: "0" },
  { key: "social_publishes", product: "growth", name: "Social publish usage", description: "Social publishing meter.", kind: "meter", scope: "org", resetPolicy: "monthly", enforcement: "hard_limit", unit: "post", valueType: "integer", displayGroup: "Ripple Usage", displayOrder: 20, implementationStatus: "implemented", creditCostPerUnit: "0", creditCostMinimum: "0" },
  { key: "agent_deployments", product: "growth", name: "Agent deployment usage", description: "Agent deployment meter.", kind: "meter", scope: "org", resetPolicy: "monthly", enforcement: "hard_limit", unit: "deployment", valueType: "integer", displayGroup: "Ripple Usage", displayOrder: 30, implementationStatus: "implemented", creditCostPerUnit: "0", creditCostMinimum: "0" },
  { key: "public_api_requests", product: "growth", name: "Public API usage", description: "Public API request meter.", kind: "meter", scope: "org", resetPolicy: "monthly", enforcement: "hard_limit", unit: "request", valueType: "integer", displayGroup: "Ripple Usage", displayOrder: 40, implementationStatus: "implemented", creditCostPerUnit: "0", creditCostMinimum: "0" },
  { key: "growth_ai_cost", product: "growth", name: "AI usage", description: "Managed model cost settled by Growth workspace agents, in micro-USD.", kind: "meter", scope: "org", resetPolicy: "monthly", enforcement: "hard_limit", unit: "micro_usd", valueType: "decimal", displayGroup: "Ripple Usage", displayOrder: 4, implementationStatus: "implemented", creditCostPerUnit: "1", creditCostMinimum: "0" },
  { key: "growth_agent_tokens", product: "growth", name: "AI tokens", description: "Accounted model tokens for Growth workspace agents.", kind: "meter", scope: "org", resetPolicy: "monthly", enforcement: "hard_limit", unit: "token", valueType: "decimal", displayGroup: "Ripple Usage", displayOrder: 5, implementationStatus: "implemented", creditCostPerUnit: "0", creditCostMinimum: "0" },

  // Nexus (agents)
  { key: "agents.feature.manage", product: "agents", name: "Agents workspace", description: "Create and run standalone customer-service agents.", kind: "feature", scope: "org", resetPolicy: "none", enforcement: "feature_flag", valueType: "boolean", displayGroup: "Nexus", displayOrder: 10, implementationStatus: "implemented" },
  { key: "agents.feature.handoff", product: "agents", name: "Human handoff", description: "Let agents hand conversations to staff in the shared inbox.", kind: "feature", scope: "org", resetPolicy: "none", enforcement: "feature_flag", valueType: "boolean", displayGroup: "Nexus", displayOrder: 20, implementationStatus: "implemented" },
  { key: "agents.feature.assignment", product: "agents", name: "Inbox assignment", description: "Assign conversations to teammates.", kind: "feature", scope: "org", resetPolicy: "none", enforcement: "feature_flag", valueType: "boolean", displayGroup: "Nexus", displayOrder: 30, implementationStatus: "implemented" },
  { key: "agents.feature.analytics", product: "agents", name: "Inbox analytics", description: "See handoff and response performance.", kind: "feature", scope: "org", resetPolicy: "none", enforcement: "feature_flag", valueType: "boolean", displayGroup: "Nexus", displayOrder: 40, implementationStatus: "implemented" },
  { key: "agents.feature.branding", product: "agents", name: "Remove KasiTek badge", description: "Hide the Powered by KasiTek footer on website widgets.", kind: "feature", scope: "org", resetPolicy: "none", enforcement: "feature_flag", valueType: "boolean", displayGroup: "Nexus", displayOrder: 50, implementationStatus: "implemented" },
  { key: "agents.feature.web_search", product: "agents", name: "Managed web search", description: "Search the public web and cite results in agent answers.", kind: "feature", scope: "org", resetPolicy: "none", enforcement: "feature_flag", valueType: "boolean", displayGroup: "Nexus", displayOrder: 60, implementationStatus: "implemented" },
  { key: "limit.agent_count", product: "agents", name: "Agents", description: "Active agent definitions.", kind: "limit", scope: "org", resetPolicy: "none", enforcement: "hard_limit", unit: "agents", valueType: "integer", displayGroup: "Nexus", displayOrder: 70, implementationStatus: "implemented" },
  { key: "limit.agent_channels", product: "agents", name: "Agent channels", description: "Connected agent channels.", kind: "limit", scope: "org", resetPolicy: "none", enforcement: "hard_limit", unit: "channels", valueType: "integer", displayGroup: "Nexus", displayOrder: 80, implementationStatus: "implemented" },
  { key: "limit.crawl_pages", product: "agents", name: "Website crawl pages", description: "Website pages discovered by the crawler per month.", kind: "limit", scope: "org", resetPolicy: "monthly", enforcement: "hard_limit", unit: "pages", valueType: "integer", displayGroup: "Nexus", displayOrder: 90, implementationStatus: "implemented" },
  { key: "limit.web_search_monthly", product: "agents", name: "Monthly web searches", description: "Public web searches per month.", kind: "limit", scope: "org", resetPolicy: "monthly", enforcement: "hard_limit", unit: "searches", valueType: "integer", displayGroup: "Nexus", displayOrder: 100, implementationStatus: "implemented" },
  { key: "agent_ai_cost", product: "agents", name: "AI usage", description: "Managed model cost settled by agent tasks, in micro-USD.", kind: "meter", scope: "org", resetPolicy: "monthly", enforcement: "hard_limit", unit: "micro_usd", valueType: "decimal", displayGroup: "Nexus Usage", displayOrder: 5, implementationStatus: "implemented", creditCostPerUnit: "1", creditCostMinimum: "0" },
  { key: "agent_web_search_cost", product: "agents", name: "Web search cost", description: "Managed web search cost settled by agent tasks, in micro-USD.", kind: "meter", scope: "org", resetPolicy: "monthly", enforcement: "hard_limit", unit: "micro_usd", valueType: "decimal", displayGroup: "Nexus Usage", displayOrder: 6, implementationStatus: "implemented", creditCostPerUnit: "1", creditCostMinimum: "0" },
  { key: "agent_tokens", product: "agents", name: "Agent tokens", description: "Accounted model tokens settled by agent tasks.", kind: "meter", scope: "org", resetPolicy: "monthly", enforcement: "hard_limit", unit: "token", valueType: "decimal", displayGroup: "Nexus Usage", displayOrder: 10, implementationStatus: "implemented", creditCostPerUnit: "0", creditCostMinimum: "0" },
  { key: "web_search", product: "agents", name: "Web search usage", description: "Public web searches made by agent tasks.", kind: "meter", scope: "org", resetPolicy: "monthly", enforcement: "hard_limit", unit: "search", valueType: "integer", displayGroup: "Nexus Usage", displayOrder: 15, implementationStatus: "implemented", creditCostPerUnit: "0", creditCostMinimum: "0" },

  // Vessel (agency)
  { key: "agency.feature.agents", product: "agency", name: "Agency agents", description: "Configure and run agents for Agency client workspaces.", kind: "feature", scope: "org", resetPolicy: "none", enforcement: "feature_flag", valueType: "boolean", displayGroup: "Vessel", displayOrder: 10, implementationStatus: "implemented" },
  { key: "agency.feature.client_portal", product: "agency", name: "Client portal", description: "Invite client portal users without consuming organization seats.", kind: "feature", scope: "org", resetPolicy: "none", enforcement: "feature_flag", valueType: "boolean", displayGroup: "Vessel", displayOrder: 20, implementationStatus: "implemented" },
  { key: "agency.feature.white_label", product: "agency", name: "White-label branding", description: "Apply per-client branding across Vessel workspaces and portals.", kind: "feature", scope: "org", resetPolicy: "none", enforcement: "feature_flag", valueType: "boolean", displayGroup: "Vessel", displayOrder: 30, implementationStatus: "implemented" },
  { key: "agency.feature.bulk_templates", product: "agency", name: "Bulk client templates", description: "Deploy standardized workspace templates across multiple clients.", kind: "feature", scope: "org", resetPolicy: "none", enforcement: "feature_flag", valueType: "boolean", displayGroup: "Vessel", displayOrder: 40, implementationStatus: "implemented" },
  { key: "limit.agency_workspaces", product: "agency", name: "Client workspaces", description: "Active Vessel client workspaces per organization.", kind: "limit", scope: "org", resetPolicy: "none", enforcement: "hard_limit", unit: "workspaces", valueType: "integer", displayGroup: "Vessel", displayOrder: 50, implementationStatus: "implemented" },
  { key: "limit.agency_agent_commands", product: "agency", name: "Monthly agent commands", description: "Accepted agent commands per month across client workspaces.", kind: "limit", scope: "org", resetPolicy: "monthly", enforcement: "hard_limit", unit: "commands", valueType: "integer", displayGroup: "Vessel", displayOrder: 60, implementationStatus: "implemented" },
  { key: "agency_agent_commands", product: "agency", name: "Agency agent commands", description: "Accepted agent commands for client workspaces.", kind: "meter", scope: "org", resetPolicy: "monthly", enforcement: "hard_limit", unit: "command", valueType: "integer", displayGroup: "Vessel Usage", displayOrder: 10, implementationStatus: "implemented", creditCostPerUnit: "0", creditCostMinimum: "0" },

  // Spectra (evals)
  { key: "feature.spectra.access", product: "spectra", name: "Hosted Spectra", description: "Open hosted evaluation workspaces, regression plans, baselines and evidence.", kind: "feature", scope: "org", resetPolicy: "none", enforcement: "feature_flag", valueType: "boolean", displayGroup: "Spectra", displayOrder: 10, implementationStatus: "implemented" },
  { key: "limit.spectra.max_cases_per_run", product: "spectra", name: "Cases per run", description: "Maximum cases executed in a single regression run.", kind: "limit", scope: "org", resetPolicy: "none", enforcement: "hard_limit", unit: "cases", valueType: "integer", displayGroup: "Spectra", displayOrder: 20, implementationStatus: "implemented" },
  { key: "limit.spectra.max_concurrent_runs", product: "spectra", name: "Concurrent runs", description: "Maximum active runs per organization.", kind: "limit", scope: "org", resetPolicy: "none", enforcement: "hard_limit", unit: "runs", valueType: "integer", displayGroup: "Spectra", displayOrder: 30, implementationStatus: "implemented" },
  { key: "limit.spectra.max_runs_per_day", product: "spectra", name: "Daily runs", description: "Maximum regression runs started per day.", kind: "limit", scope: "org", resetPolicy: "daily", enforcement: "hard_limit", unit: "runs", valueType: "integer", displayGroup: "Spectra", displayOrder: 40, implementationStatus: "implemented" },
  { key: "limit.spectra.max_cost_usd", product: "spectra", name: "Run cost ceiling", description: "Maximum model and execution cost per run, in USD.", kind: "limit", scope: "org", resetPolicy: "none", enforcement: "hard_limit", unit: "usd", valueType: "decimal", displayGroup: "Spectra", displayOrder: 50, implementationStatus: "implemented" },
  { key: "spectra_ai_cost", product: "spectra", name: "Spectra AI usage", description: "Managed model cost settled by Spectra eval runs, in micro-USD.", kind: "meter", scope: "org", resetPolicy: "monthly", enforcement: "hard_limit", unit: "micro_usd", valueType: "decimal", displayGroup: "Spectra Usage", displayOrder: 10, implementationStatus: "implemented", creditCostPerUnit: "1", creditCostMinimum: "0" },
];

export interface SeedPlan {
  product: "kasitek";
  key: string;
  name: string;
  description: string;
  amountMinor: number;
  active: boolean;
  credits: number;
  entitlements: Array<{
    key: string;
    value: unknown;
    enforcement?: "hard" | "soft" | "display_only";
    visible?: boolean;
  }>;
}

const GROWTH_BASE_FEATURES = [
  "feature.inbox.access",
  "feature.contacts.access",
  "feature.bookings.access",
  "feature.templates.manage",
];

const GROWTH_PAID_FEATURES = [
  ...GROWTH_BASE_FEATURES,
  "feature.campaigns.manage",
  "feature.campaigns.send",
  "feature.content.manage",
  "feature.content.publish",
  "feature.analytics.view",
  "feature.agents.manage",
];

function kasitekPlan(spec: {
  key: string;
  name: string;
  description: string;
  amountMinor: number;
  active: boolean;
  credits: number;
  seats: number;
  creditTopups: boolean;
  growth: {
    channels: number;
    recipients: number;
    social: number;
    deployments: number;
    api: number;
    features: string[];
  };
  agents: {
    count: number;
    channels: number;
    crawlPages: number;
    webSearches: number;
    features: string[];
  };
  agency: {
    workspaces: number;
    commands: number;
    features: string[];
  };
  spectra: {
    maxCases: number;
    maxConcurrent: number;
    maxRunsPerDay: number;
    maxCostUsd: number;
  };
}): SeedPlan {
  return {
    product: "kasitek",
    key: spec.key,
    name: spec.name,
    description: spec.description,
    amountMinor: spec.amountMinor,
    active: spec.active,
    credits: spec.credits,
    entitlements: [
      // Platform
      { key: "platform.limit.seats", value: spec.seats },
      { key: "platform.feature.byok", value: true },
      { key: "platform.feature.managed_models", value: true },
      { key: "platform.feature.credit_topups", value: spec.creditTopups },
      // Ripple
      ...spec.growth.features.map((key) => ({ key, value: true })),
      { key: "limit.connected_channels", value: spec.growth.channels },
      { key: "limit.campaign_recipients", value: spec.growth.recipients },
      { key: "limit.social_publishes", value: spec.growth.social },
      { key: "limit.agent_deployments", value: spec.growth.deployments },
      { key: "limit.public_api_requests", value: spec.growth.api },
      // Nexus
      ...spec.agents.features.map((key) => ({ key, value: true })),
      { key: "limit.agent_count", value: spec.agents.count },
      { key: "limit.agent_channels", value: spec.agents.channels },
      { key: "limit.crawl_pages", value: spec.agents.crawlPages },
      { key: "limit.web_search_monthly", value: spec.agents.webSearches },
      // Vessel
      ...spec.agency.features.map((key) => ({ key, value: true })),
      { key: "limit.agency_workspaces", value: spec.agency.workspaces },
      { key: "limit.agency_agent_commands", value: spec.agency.commands },
      // Spectra
      { key: "feature.spectra.access", value: true },
      { key: "limit.spectra.max_cases_per_run", value: spec.spectra.maxCases },
      { key: "limit.spectra.max_concurrent_runs", value: spec.spectra.maxConcurrent },
      { key: "limit.spectra.max_runs_per_day", value: spec.spectra.maxRunsPerDay },
      { key: "limit.spectra.max_cost_usd", value: spec.spectra.maxCostUsd },
    ],
  };
}

export const PLANS: SeedPlan[] = [
  kasitekPlan({
    key: "kasitek-free",
    name: "Free",
    description: "One person exploring Ripple, Nexus, Vessel and Spectra with a $1 starter AI credit.",
    amountMinor: 0,
    active: true,
    credits: 1_000_000,
    seats: 1,
    creditTopups: false,
    growth: {
      channels: 1,
      recipients: 0,
      social: 0,
      deployments: 0,
      api: 1_000,
      features: GROWTH_BASE_FEATURES,
    },
    agents: {
      count: 1,
      channels: 1,
      crawlPages: 0,
      webSearches: 0,
      features: ["agents.feature.manage"],
    },
    agency: {
      workspaces: 1,
      commands: 1_000,
      features: ["agency.feature.agents", "agency.feature.client_portal"],
    },
    spectra: {
      maxCases: 25,
      maxConcurrent: 1,
      maxRunsPerDay: 20,
      maxCostUsd: 1,
    },
  }),
  kasitekPlan({
    key: "kasitek-starter",
    name: "Starter",
    description: "Small teams launching agents, campaigns, client portals and evaluations.",
    amountMinor: 49_900,
    active: false,
    credits: 10_000_000,
    seats: 3,
    creditTopups: true,
    growth: {
      channels: 2,
      recipients: 1_000,
      social: 50,
      deployments: 50,
      api: 10_000,
      features: GROWTH_PAID_FEATURES,
    },
    agents: {
      count: 3,
      channels: 2,
      crawlPages: 100,
      webSearches: 250,
      features: ["agents.feature.manage", "agents.feature.handoff", "agents.feature.web_search"],
    },
    agency: {
      workspaces: 2,
      commands: 25_000,
      features: ["agency.feature.agents", "agency.feature.client_portal"],
    },
    spectra: {
      maxCases: 100,
      maxConcurrent: 4,
      maxRunsPerDay: 250,
      maxCostUsd: 5,
    },
  }),
  kasitekPlan({
    key: "kasitek-pro",
    name: "Pro",
    description: "Growing organizations running multi-channel AI, white-label client workspaces and full eval suites.",
    amountMinor: 129_900,
    active: false,
    credits: 25_000_000,
    seats: 10,
    creditTopups: true,
    growth: {
      channels: 5,
      recipients: 5_000,
      social: 200,
      deployments: 200,
      api: 50_000,
      features: GROWTH_PAID_FEATURES,
    },
    agents: {
      count: 10,
      channels: 5,
      crawlPages: 500,
      webSearches: 1_000,
      features: [
        "agents.feature.manage",
        "agents.feature.handoff",
        "agents.feature.web_search",
        "agents.feature.assignment",
        "agents.feature.analytics",
        "agents.feature.branding",
      ],
    },
    agency: {
      workspaces: 5,
      commands: 100_000,
      features: [
        "agency.feature.agents",
        "agency.feature.client_portal",
        "agency.feature.white_label",
      ],
    },
    spectra: {
      maxCases: 250,
      maxConcurrent: 8,
      maxRunsPerDay: 1_000,
      maxCostUsd: 15,
    },
  }),
  kasitekPlan({
    key: "kasitek-scale",
    name: "Scale",
    description: "High-volume teams and agencies operating across the full KasiTek ecosystem.",
    amountMinor: 399_900,
    active: false,
    credits: 75_000_000,
    seats: 25,
    creditTopups: true,
    growth: {
      channels: 15,
      recipients: 25_000,
      social: 750,
      deployments: 750,
      api: 250_000,
      features: GROWTH_PAID_FEATURES,
    },
    agents: {
      count: 25,
      channels: 10,
      crawlPages: 2_000,
      webSearches: 3_000,
      features: [
        "agents.feature.manage",
        "agents.feature.handoff",
        "agents.feature.web_search",
        "agents.feature.assignment",
        "agents.feature.analytics",
        "agents.feature.branding",
      ],
    },
    agency: {
      workspaces: 20,
      commands: 500_000,
      features: [
        "agency.feature.agents",
        "agency.feature.client_portal",
        "agency.feature.white_label",
        "agency.feature.bulk_templates",
      ],
    },
    spectra: {
      maxCases: 500,
      maxConcurrent: 16,
      maxRunsPerDay: 2_500,
      maxCostUsd: 25,
    },
  }),
];

export interface SeedCreditPack {
  key: string;
  product: "kasitek";
  name: string;
  description: string;
  amountMinor: number;
  creditsMicroUsd: number;
  expiresInDays: number | null;
  displayOrder: number;
}

export const CREDIT_PACKS: SeedCreditPack[] = [
  {
    key: "kasitek-credits-10usd",
    product: "kasitek",
    name: "$10 AI credits",
    description: "Top up $10 of non-expiring AI credits usable across all KasiTek products.",
    amountMinor: 24_900,
    creditsMicroUsd: 10_000_000,
    expiresInDays: null,
    displayOrder: 10,
  },
  {
    key: "kasitek-credits-25usd",
    product: "kasitek",
    name: "$25 AI credits",
    description: "Top up $25 of non-expiring AI credits usable across all KasiTek products.",
    amountMinor: 59_900,
    creditsMicroUsd: 25_000_000,
    expiresInDays: null,
    displayOrder: 20,
  },
  {
    key: "kasitek-credits-50usd",
    product: "kasitek",
    name: "$50 AI credits",
    description: "Top up $50 of non-expiring AI credits usable across all KasiTek products.",
    amountMinor: 114_900,
    creditsMicroUsd: 50_000_000,
    expiresInDays: null,
    displayOrder: 30,
  },
  {
    key: "kasitek-credits-100usd",
    product: "kasitek",
    name: "$100 AI credits",
    description: "Top up $100 of non-expiring AI credits usable across all KasiTek products.",
    amountMinor: 219_900,
    creditsMicroUsd: 100_000_000,
    expiresInDays: null,
    displayOrder: 40,
  },
];

async function seedCapabilities(client: PoolClient): Promise<void> {
  for (const capability of CAPABILITIES)
    await client.query(
      `INSERT INTO billing.capabilities(
         key, product, name, description, kind, scope, reset_policy, enforcement,
         unit, value_type, display_group, display_order, visible_to_customer,
         implementation_status, credit_cost_per_unit, credit_cost_minimum, active
       ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,true,$13,$14,$15,true)
       ON CONFLICT (key) DO UPDATE SET
         product=EXCLUDED.product,
         name=EXCLUDED.name,
         description=EXCLUDED.description,
         kind=EXCLUDED.kind,
         scope=EXCLUDED.scope,
         reset_policy=EXCLUDED.reset_policy,
         enforcement=EXCLUDED.enforcement,
         unit=EXCLUDED.unit,
         value_type=EXCLUDED.value_type,
         display_group=EXCLUDED.display_group,
         display_order=EXCLUDED.display_order,
         implementation_status=EXCLUDED.implementation_status,
         credit_cost_per_unit=EXCLUDED.credit_cost_per_unit,
         credit_cost_minimum=EXCLUDED.credit_cost_minimum,
         active=true,
         updated_at=now()`,
      [
        capability.key,
        capability.product,
        capability.name,
        capability.description,
        capability.kind,
        capability.scope ?? "org",
        capability.resetPolicy ?? "none",
        capability.enforcement ?? (capability.kind === "feature" ? "feature_flag" : "hard_limit"),
        capability.unit ?? null,
        capability.valueType,
        capability.displayGroup,
        capability.displayOrder,
        capability.implementationStatus,
        capability.creditCostPerUnit ?? null,
        capability.creditCostMinimum ?? "0",
      ],
    );
}

async function seedPlan(client: PoolClient, plan: SeedPlan): Promise<void> {
  const existing = await client.query<{ id: string }>(
    `SELECT id FROM billing.plans WHERE key=$1`,
    [plan.key],
  );
  if (existing.rows[0]) return;
  const planId = `pln_${randomUUID()}`;
  const versionId = `plv_${randomUUID()}`;
  await client.query(
    `INSERT INTO billing.plans(id, product_key, key, name, description, status)
     VALUES($1,$2,$3,$4,$5,$6)`,
    [
      planId,
      plan.product,
      plan.key,
      plan.name,
      plan.description,
      plan.active ? "active" : "draft",
    ],
  );
  await client.query(
    `INSERT INTO billing.plan_versions(
       id, plan_id, version, status, interval, credit_grant_interval, currency,
       amount_minor, tax_inclusive, tax_rate_bps, credits_per_period, active,
       published_at, published_by
     ) VALUES($1,$2,1,$3,'monthly','monthly','ZAR',$4,false,0,$5,$6,$7,$8)`,
    [
      versionId,
      planId,
      plan.active ? "active" : "draft",
      plan.amountMinor,
      plan.credits,
      plan.active,
      plan.active ? new Date() : null,
      plan.active ? "seed" : null,
    ],
  );
  for (const item of plan.entitlements)
    await client.query(
      `INSERT INTO billing.plan_entitlements(id, plan_version_id, key, value, metadata)
       VALUES($1,$2,$3,$4,$5)`,
      [
        `ple_${randomUUID()}`,
        versionId,
        item.key,
        JSON.stringify(item.value),
        JSON.stringify({
          ...(item.enforcement ? { enforcement: item.enforcement } : {}),
          ...(item.visible === false ? { visible: false } : {}),
        }),
      ],
    );
}

async function seedCreditPacks(client: PoolClient): Promise<void> {
  for (const pack of CREDIT_PACKS)
    await client.query(
      `INSERT INTO billing.credit_packs(
         id, key, product_key, name, description, currency,
         amount_minor, tax_inclusive, tax_rate_bps, credits_micro_usd,
         expires_in_days, display_order, active
       ) VALUES($1,$2,$3,$4,$5,'ZAR',$6,false,0,$7,$8,$9,true)
       ON CONFLICT (key) DO NOTHING`,
      [
        `crp_${randomUUID()}`,
        pack.key,
        pack.product,
        pack.name,
        pack.description,
        pack.amountMinor,
        pack.creditsMicroUsd,
        pack.expiresInDays,
        pack.displayOrder,
      ],
    );
}

async function bindOrphanAccountsToFreePlan(client: PoolClient): Promise<void> {
  const freeVersion = await client.query<{ id: string }>(
    `SELECT v.id
       FROM billing.plan_versions v
       JOIN billing.plans p ON p.id=v.plan_id
      WHERE p.key='kasitek-free' AND p.status='active'
        AND v.status='active' AND v.active=true
      ORDER BY v.version DESC LIMIT 1`,
  );
  const freeVersionId = freeVersion.rows[0]?.id;
  if (!freeVersionId) return;
  const orphans = await client.query<{ id: string }>(
    `SELECT a.id FROM billing.accounts a
      WHERE a.status='active'
        AND NOT EXISTS (
          SELECT 1 FROM billing.subscriptions s
           WHERE s.billing_account_id=a.id
             AND s.product_key='kasitek'
             AND s.status IN ('trialing','active','past_due','grace')
        )`,
  );
  for (const account of orphans.rows) {
    await client.query(
      `INSERT INTO billing.subscriptions(
         id, billing_account_id, plan_version_id, product_key, status, provider
       ) VALUES($1,$2,$3,'kasitek','active',NULL)`,
      [`sub_${randomUUID()}`, account.id, freeVersionId],
    );
    await client.query(
      `UPDATE billing.accounts
          SET entitlements_revision=entitlements_revision+1, updated_at=now()
        WHERE id=$1`,
      [account.id],
    );
  }
}

export async function seed(databaseUrl: string): Promise<void> {
  const pool = createPool(databaseUrl);
  try {
    await transaction(pool, async (client) => {
      await client.query(
        "SELECT pg_advisory_xact_lock(hashtext('kasitek-billing-seed'))",
      );
      await seedCapabilities(client);
      for (const plan of PLANS) await seedPlan(client, plan);
      await seedCreditPacks(client);
      await bindOrphanAccountsToFreePlan(client);
      await client.query(
        `INSERT INTO billing.settings(key, value) VALUES('catalog_defaults_version','{"version":2}'::jsonb)
         ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value, updated_at=now()`,
      );
    });
  } finally {
    await pool.end();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const url = process.env.BILLING_DATABASE_URL ?? process.env.DATABASE_URL;
  if (!url) throw new Error("BILLING_DATABASE_URL is required");
  await seed(url);
}
