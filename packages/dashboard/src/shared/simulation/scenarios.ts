import { createInitialSimState, SIM_FIXTURE_VERSION } from "./fixtures";
import { fingerprintPassword, newId, newToken } from "./auth";
import { DEMO_PASSWORD, profiles } from "./identity";
import type { Account, AgencyClientRecord, SimState } from "./types";

const DAY = 86_400_000;
const FIXTURE_TIME = Date.parse("2026-12-07T10:45:00+02:00");

export type LabScenario = {
  id: string;
  group: "Identity" | "Workspace" | "Subscription" | "Payments";
  label: string;
  description: string;
};

export const LAB_SCENARIOS: LabScenario[] = [
  { id: "baseline", group: "Identity", label: "Seeded owner", description: "Populated Ripple and Vessel workspaces." },
  { id: "visitor", group: "Identity", label: "Visitor", description: "Signed out with the public entry." },
  { id: "personal-owner", group: "Identity", label: "Personal creator", description: "Free personal workspace plus organization membership." },
  { id: "billing-manager", group: "Identity", label: "Billing manager", description: "Manages billing but not the team." },
  { id: "restricted-member", group: "Identity", label: "Restricted member", description: "Ordinary member without billing rights." },
  { id: "invited-user", group: "Identity", label: "Invited user", description: "Account with a pending Ripple invitation." },
  { id: "agency-owner", group: "Identity", label: "Agency owner", description: "Owns the Vessel workspace and its clients." },
  { id: "client-reviewer", group: "Identity", label: "Client reviewer", description: "Approves only the assigned client." },
  { id: "blank-account", group: "Identity", label: "Blank account", description: "Verified account with no workspace yet." },
  { id: "unverified-creator", group: "Identity", label: "Unverified creator", description: "Pending verification link for a creator account." },
  { id: "failed-verification", group: "Identity", label: "Failed verification", description: "Expired verification link ready to open." },
  { id: "growth-full-seats", group: "Workspace", label: "Ripple at 5/5 seats", description: "Populated workspace with no free seats." },
  { id: "annual-renewal", group: "Subscription", label: "Annual renewal", description: "Ripple workspace on an annual cycle." },
  { id: "pending-downgrade", group: "Subscription", label: "Pending downgrade", description: "Ripple with a scheduled Starter downgrade." },
  { id: "trial-ending", group: "Subscription", label: "Trial ending", description: "Vessel Studio trial ending in one day." },
  { id: "missed-payment", group: "Subscription", label: "Missed payment", description: "Ripple workspace past due." },
  { id: "agency-client-capacity", group: "Workspace", label: "Vessel at client capacity", description: "Vessel Studio with 10 of 10 clients." },
  { id: "decline-once", group: "Payments", label: "Decline once", description: "Next payment declines once, then retry succeeds." },
  { id: "delayed-success", group: "Payments", label: "Delayed success", description: "Next operation stays processing until checked." },
];

export type ScenarioResult = {
  state: SimState;
  accountId: string | null;
  selection?: { product: "growth" | "agency"; workspaceId: string };
  navigateTo?: string;
};

function addClient(state: SimState, workspaceId: string, index: number): AgencyClientRecord {
  const client: AgencyClientRecord = {
    id: `client_extra_${index}`,
    name: `Demo Client ${index}`,
    initials: `D${index}`,
    website: `client${index}.example.com`,
    contactName: `Contact ${index}`,
    contactEmail: `contact${index}@example.com`,
    status: "active",
    lastActivity: "Today",
    workspaceId,
    product: "agency",
    createdAt: state.clockOffsetMs + FIXTURE_TIME,
  };
  state.clients.push(client);
  return client;
}

export function scenarioState(scenarioId: string, now = FIXTURE_TIME): ScenarioResult {
  const state = structuredClone(createInitialSimState(now));
  state.fixtureVersion = SIM_FIXTURE_VERSION;
  state.scenario = scenarioId;

  switch (scenarioId) {
    case "visitor":
      return { state, accountId: null, navigateTo: "/" };
    case "personal-owner":
      return {
        state,
        accountId: profiles.creator.id,
        selection: { product: "growth", workspaceId: "personal-ari" },
        navigateTo: "/growth/campaigns",
      };
    case "billing-manager":
      return { state, accountId: profiles.billing.id, navigateTo: "/growth/workspace/settings?section=billing" };
    case "restricted-member":
      return { state, accountId: profiles.member.id, navigateTo: "/growth/campaigns" };
    case "invited-user":
      return { state, accountId: profiles.invited.id, navigateTo: "/growth/onboarding" };
    case "agency-owner":
      return {
        state,
        accountId: profiles.owner.id,
        selection: { product: "agency", workspaceId: "agency-studio" },
        navigateTo: "/agency/overview",
      };
    case "client-reviewer":
      return {
        state,
        accountId: profiles.reviewer.id,
        navigateTo: "/agency/clients/harbor/overview",
      };
    case "blank-account": {
      const account: Account = {
        id: "user_blank",
        name: "New Owner",
        email: "new@example.com",
        initials: "NO",
        emailVerified: true,
        passwordHash: fingerprintPassword(DEMO_PASSWORD),
        createdAt: now,
        lastActiveAt: now,
      };
      state.accounts.push(account);
      return { state, accountId: account.id, navigateTo: "/growth/onboarding" };
    }
    case "unverified-creator":
    case "failed-verification": {
      const creator = state.accounts.find((account) => account.id === profiles.creator.id);
      if (creator) creator.emailVerified = false;
      const expired = scenarioId === "failed-verification";
      state.challenges.push({
        id: newId("challenge"),
        token: newToken("verify"),
        userId: profiles.creator.id,
        email: profiles.creator.email,
        purpose: "verify",
        createdAt: now - (expired ? 20 * 60_000 : 0),
        expiresAt: now + (expired ? -5 * 60_000 : 15 * 60_000),
        usedAt: null,
        lastSentAt: now - (expired ? 20 * 60_000 : 0),
      });
      state.pendingSignup = {
        userId: profiles.creator.id,
        product: "growth",
        name: profiles.creator.name,
        email: profiles.creator.email,
        createdAt: now,
      };
      return {
        state,
        accountId: null,
        navigateTo: `/growth/verify?email=${encodeURIComponent(profiles.creator.email)}`,
      };
    }
    case "decline-once":
      state.injections.declineNextPayment = true;
      return {
        state,
        accountId: profiles.owner.id,
        selection: { product: "growth", workspaceId: "labs" },
        navigateTo: "/growth/workspace/settings?section=billing",
      };
    case "delayed-success":
      state.injections.delayedNextOperation = true;
      return {
        state,
        accountId: profiles.owner.id,
        selection: { product: "growth", workspaceId: "labs" },
        navigateTo: "/growth/upgrade",
      };
    case "growth-full-seats":
      return {
        state,
        accountId: profiles.owner.id,
        selection: { product: "growth", workspaceId: "labs" },
        navigateTo: "/growth/workspace/team",
      };
    case "annual-renewal": {
      const sub = state.subscriptions.find((item) => item.workspaceId === "labs");
      if (sub) {
        sub.planId = "growth";
        sub.cadence = "annual";
        sub.cycleStart = now - 15 * DAY;
        sub.cycleEnd = now + 15 * DAY;
        sub.status = "active";
      }
      return {
        state,
        accountId: profiles.owner.id,
        selection: { product: "growth", workspaceId: "labs" },
        navigateTo: "/growth/workspace/settings?section=billing",
      };
    }
    case "pending-downgrade": {
      state.memberships = state.memberships.filter(
        (membership) =>
          membership.workspaceId !== "labs" ||
          membership.userId === profiles.owner.id ||
          membership.userId === profiles.member.id,
      );
      const sub = state.subscriptions.find((item) => item.workspaceId === "labs");
      if (sub) {
        sub.pendingChange = {
          kind: "downgrade",
          planId: "starter",
          cadence: null,
          effectiveAt: now + 5 * DAY,
          scheduledAt: now,
        };
        sub.version += 1;
      }
      return {
        state,
        accountId: profiles.owner.id,
        selection: { product: "growth", workspaceId: "labs" },
        navigateTo: "/growth/workspace/settings?section=billing",
      };
    }
    case "trial-ending": {
      const sub = state.subscriptions.find((item) => item.workspaceId === "agency-studio");
      if (sub) {
        sub.status = "trialing";
        sub.trialEndsAt = now + DAY;
        sub.cycleStart = now;
        sub.cycleEnd = now + DAY;
      }
      return {
        state,
        accountId: profiles.owner.id,
        selection: { product: "agency", workspaceId: "agency-studio" },
        navigateTo: "/agency/settings?section=billing",
      };
    }
    case "missed-payment": {
      const sub = state.subscriptions.find((item) => item.workspaceId === "labs");
      if (sub) {
        sub.status = "past_due";
      }
      return {
        state,
        accountId: profiles.owner.id,
        selection: { product: "growth", workspaceId: "labs" },
        navigateTo: "/growth/workspace/settings?section=billing",
      };
    }
    case "agency-client-capacity": {
      let index = 1;
      while (state.clients.filter((client) => client.workspaceId === "agency-studio").length < 10) {
        addClient(state, "agency-studio", index);
        index += 1;
      }
      return {
        state,
        accountId: profiles.owner.id,
        selection: { product: "agency", workspaceId: "agency-studio" },
        navigateTo: "/agency/clients",
      };
    }
    case "baseline":
    default:
      return {
        state,
        accountId: profiles.owner.id,
        selection: { product: "growth", workspaceId: "labs" },
        navigateTo: "/growth/campaigns",
      };
  }
}
