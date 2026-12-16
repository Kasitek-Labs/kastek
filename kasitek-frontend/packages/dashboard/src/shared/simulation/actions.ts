import { getPlan } from "./catalog";
import {
  addMonths,
  capacityIssuesForTarget,
  computeQuoteDraft,
  createCancelQuote,
  createQuote,
  currentTime,
  invoiceNumber,
  periodEndFor,
  prorationMinor,
  usageFor,
  QUOTE_TTL_MS,
} from "./billing";
import { planPriceMinor, type Cadence } from "./pricing";
import {
  evaluateEligibility,
  membershipFor,
  subscriptionForWorkspace,
} from "./eligibility";
import {
  fingerprintPassword,
  initialsFor,
  isValidEmail,
  newId,
  newToken,
  normalizeEmail,
  passwordProblem,
} from "./auth";
import { permissions, type Membership, type Workspace } from "./identity";
import { isValidTimeZone, resolveCreationTimeZone } from "../lib/timezone";
import { DECLINING_PAYMENT_METHOD } from "./fixtures";
import type {
  Account,
  AgencyClientRecord,
  AuthChallenge,
  BillingProfile,
  Eligibility,
  Invitation,
  Invoice,
  Operation,
  PaymentMethod,
  PendingChange,
  Quote,
  SimState,
  Subscription,
  UpgradeRequest,
} from "./types";
const DAY = 86_400_000;
const CHALLENGE_TTL_MS = 15 * 60_000;
const INVITE_TTL_MS = 7 * DAY;

function replaceById<T extends { id: string }>(list: T[], id: string, patch: Partial<T>): T[] {
  return list.map((item) => (item.id === id ? { ...item, ...patch } : item));
}

export type ActionResult = { state: SimState; error?: string };

export function effectiveInvitationStatus(invitation: Invitation, now: number): Invitation["status"] {
  if (invitation.status === "pending" && invitation.expiresAt <= now) return "expired";
  return invitation.status;
}

export function findAccountByEmail(state: SimState, email: string): Account | undefined {
  const needle = normalizeEmail(email);
  return state.accounts.find((account) => normalizeEmail(account.email) === needle);
}

export function findAccount(state: SimState, userId: string | null | undefined): Account | undefined {
  if (!userId) return undefined;
  return state.accounts.find((account) => account.id === userId);
}

export function workspacesForAccount(state: SimState, accountId: string) {
  return state.workspaces.filter((workspace) =>
    state.memberships.some(
      (membership) => membership.userId === accountId && membership.workspaceId === workspace.id,
    ),
  );
}

export function resolveMembershipInState(
  state: SimState,
  accountId: string,
  workspaceId: string,
  clientId?: string,
): Membership | undefined {
  const membership = membershipFor(state, accountId, workspaceId);
  if (!membership) return undefined;
  if (clientId !== undefined) {
    if (membership.role === "reviewer" && membership.clientId !== clientId) return undefined;
  }
  return membership;
}

// ---------------------------------------------------------------------------
// Account lifecycle
// ---------------------------------------------------------------------------

export function createVerificationChallenge(
  state: SimState,
  account: Account,
  now: number,
  purpose: AuthChallenge["purpose"],
): { state: SimState; challenge: AuthChallenge } {
  const challenge: AuthChallenge = {
    id: newId("challenge"),
    token: newToken(purpose),
    userId: account.id,
    email: account.email,
    purpose,
    createdAt: now,
    expiresAt: now + CHALLENGE_TTL_MS,
    usedAt: null,
    lastSentAt: now,
  };
  // A new link makes all earlier links for this purpose unusable.
  const challenges = state.challenges.map((item) =>
    item.userId === account.id && item.purpose === purpose && item.usedAt === null
      ? { ...item, usedAt: now }
      : item,
  );
  return { state: { ...state, challenges: [...challenges, challenge] }, challenge };
}

export type SignUpInput = {
  product: "growth" | "agency";
  name: string;
  email: string;
  password: string;
  planId?: string;
  cadence?: Cadence;
  inviteId?: string;
  returnTo?: string;
};

export function signUp(
  state: SimState,
  input: SignUpInput,
  now: number,
): ActionResult & { challenge?: AuthChallenge; userId?: string } {
  const name = input.name.trim();
  const email = normalizeEmail(input.email);
  if (!name) return { state, error: "name_required" };
  if (!isValidEmail(email)) return { state, error: "invalid_email" };
  const problem = passwordProblem(input.password);
  if (problem) return { state, error: "weak_password", message: problem } as ActionResult & { message?: string };
  if (findAccountByEmail(state, email)) return { state, error: "email_in_use" };

  const account: Account = {
    id: newId("user"),
    name,
    email,
    initials: initialsFor(name, email),
    emailVerified: false,
    passwordHash: fingerprintPassword(input.password),
    createdAt: now,
    lastActiveAt: null,
  };
  const withAccount: SimState = { ...state, accounts: [...state.accounts, account] };
  const { state: withChallenge, challenge } = createVerificationChallenge(
    withAccount,
    account,
    now,
    "verify",
  );
  const next: SimState = {
    ...withChallenge,
    pendingSignup: {
      userId: account.id,
      product: input.product,
      name,
      email,
      planId: input.planId,
      cadence: input.cadence,
      inviteId: input.inviteId,
      returnTo: input.returnTo,
      createdAt: now,
    },
  };
  return { state: next, challenge, userId: account.id };
}

export function resendVerification(
  state: SimState,
  email: string,
  now: number,
): ActionResult & { challenge?: AuthChallenge } {
  const account = findAccountByEmail(state, email);
  if (!account) return { state, error: "invalid_email" };
  if (account.emailVerified) return { state, error: "already_verified" };
  const { state: next, challenge } = createVerificationChallenge(state, account, now, "verify");
  return { state: next, challenge };
}

export function verifyEmail(
  state: SimState,
  token: string,
  now: number,
): ActionResult & { userId?: string; account?: Account } {
  const challenge = state.challenges.find(
    (item) => item.token === token && item.purpose === "verify",
  );
  if (!challenge) return { state, error: "invalid_token" };
  const account = findAccount(state, challenge.userId);
  if (!account) return { state, error: "invalid_token" };
  if (account.emailVerified) return { state, error: "already_verified", userId: account.id, account };
  if (challenge.usedAt !== null) return { state, error: "used_token" };
  if (challenge.expiresAt <= now) return { state, error: "expired_token", userId: account.id };
  const updatedAccount: Account = { ...account, emailVerified: true, lastActiveAt: now };
  return {
    state: {
      ...state,
      accounts: replaceById(state.accounts, account.id, updatedAccount),
      challenges: replaceById(state.challenges, challenge.id, { usedAt: now }),
    },
    userId: account.id,
    account: updatedAccount,
  };
}

export function signIn(
  state: SimState,
  email: string,
  password: string,
  now: number,
): ActionResult & { userId?: string; account?: Account } {
  const account = findAccountByEmail(state, email);
  if (!account || !account.passwordHash) return { state, error: "invalid_credentials" };
  if (account.passwordHash !== fingerprintPassword(password)) {
    return { state, error: "invalid_credentials" };
  }
  if (!account.emailVerified) return { state, error: "verification_required", userId: account.id };
  const updated = { ...account, lastActiveAt: now };
  return {
    state: { ...state, accounts: replaceById(state.accounts, account.id, updated) },
    userId: account.id,
    account: updated,
  };
}

export function requestPasswordReset(
  state: SimState,
  email: string,
  now: number,
): ActionResult & { challenge?: AuthChallenge; account?: Account } {
  const account = findAccountByEmail(state, email);
  if (!account) return { state };
  const { state: next, challenge } = createVerificationChallenge(state, account, now, "reset");
  return { state: next, challenge, account };
}

export function resetPassword(
  state: SimState,
  token: string,
  password: string,
  now: number,
): ActionResult & { userId?: string } {
  const problem = passwordProblem(password);
  if (problem) return { state, error: "weak_password" };
  const challenge = state.challenges.find(
    (item) => item.token === token && item.purpose === "reset",
  );
  if (!challenge) return { state, error: "invalid_token" };
  if (challenge.usedAt !== null) return { state, error: "used_token" };
  if (challenge.expiresAt <= now) return { state, error: "expired_token" };
  const account = findAccount(state, challenge.userId);
  if (!account) return { state, error: "invalid_token" };
  const accounts = replaceById(state.accounts, account.id, {
    passwordHash: fingerprintPassword(password),
  });
  // Reset invalidates all other outstanding links for this identity.
  const challenges = state.challenges.map((item) =>
    item.userId === account.id && item.usedAt === null ? { ...item, usedAt: now } : item,
  );
  return {
    state: { ...state, accounts, challenges },
    userId: account.id,
  };
}

export function changePassword(
  state: SimState,
  userId: string,
  currentPassword: string,
  nextPassword: string,
): ActionResult {
  const account = findAccount(state, userId);
  if (!account) return { state, error: "invalid_account" };
  if (!account.passwordHash || account.passwordHash !== fingerprintPassword(currentPassword)) {
    return { state, error: "invalid_credentials" };
  }
  const problem = passwordProblem(nextPassword);
  if (problem) return { state, error: "weak_password" };
  return {
    state: {
      ...state,
      accounts: replaceById(state.accounts, account.id, {
        passwordHash: fingerprintPassword(nextPassword),
      }),
    },
  };
}

export function updateAccountProfile(
  state: SimState,
  userId: string,
  input: { name?: string; email?: string; image?: string | null },
  now: number,
): ActionResult & { challenge?: AuthChallenge; emailChanged?: boolean } {
  const account = findAccount(state, userId);
  if (!account) return { state, error: "invalid_account" };
  const name = input.name !== undefined ? input.name.trim() : account.name;
  if (!name) return { state, error: "name_required" };
  const nextEmail =
    input.email !== undefined ? normalizeEmail(input.email) : normalizeEmail(account.email);
  if (!isValidEmail(nextEmail)) return { state, error: "invalid_email" };
  const emailChanged = nextEmail !== normalizeEmail(account.email);
  if (emailChanged) {
    const other = findAccountByEmail(state, nextEmail);
    if (other && other.id !== account.id) return { state, error: "email_in_use" };
  }
  const updated: Account = {
    ...account,
    name,
    email: nextEmail,
    initials: initialsFor(name, nextEmail),
    image: input.image !== undefined ? input.image : account.image,
    emailVerified: emailChanged ? false : account.emailVerified,
  };
  let next: SimState = {
    ...state,
    accounts: replaceById(state.accounts, account.id, updated),
  };
  if (!emailChanged) return { state: next, emailChanged: false };
  const result = createVerificationChallenge(next, updated, now, "verify");
  next = result.state;
  if (state.pendingSignup?.userId === account.id) {
    next = { ...next, pendingSignup: { ...state.pendingSignup, email: nextEmail } };
  }
  return { state: next, challenge: result.challenge, emailChanged: true };
}

// ---------------------------------------------------------------------------
// Workspaces, onboarding and conversion
// ---------------------------------------------------------------------------

function freeSubscription(
  workspaceId: string,
  product: "growth" | "agency",
  now: number,
  planId: string,
  overrides: Partial<Subscription> = {},
): Subscription {
  return {
    id: `sub_${workspaceId}`,
    workspaceId,
    product,
    planId,
    cadence: planId === "studio" || planId === "partner" ? "monthly" : null,
    status: "active",
    cycleStart: now,
    cycleEnd: addMonths(now, 1),
    pendingChange: null,
    paymentMethodId: null,
    billingProfile: null,
    trialEndsAt: null,
    version: 1,
    createdAt: now,
    ...overrides,
  };
}

export function accessibleWorkspacesForAccount(
  state: SimState,
  accountId: string,
  product: "growth" | "agency",
): Workspace[] {
  return state.workspaces.filter((workspace) => {
    if (workspace.product !== product) return false;
    const membership = membershipFor(state, accountId, workspace.id);
    if (!membership) return false;
    if (membership.role === "reviewer") return false;
    if (workspace.kind === "personal" && membership.role !== "owner") return false;
    return true;
  });
}

function safeReturnPath(raw: string | null | undefined, product: "growth" | "agency"): string | null {
  if (!raw) return null;
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\") || raw.includes("://")) {
    return null;
  }
  if (raw !== `/${product}` && !raw.startsWith(`/${product}/`)) return null;
  if (
    raw === `/${product}/login` ||
    raw === `/${product}/signup` ||
    raw === `/${product}/verify` ||
    raw === `/${product}/forgot-password` ||
    raw === `/${product}/reset-password`
  ) {
    return null;
  }
  return raw;
}

export function postAuthDestination(
  state: SimState,
  accountId: string,
  product: "growth" | "agency",
  returnTo?: string | null,
): string {
  const fallback = product === "growth" ? "/growth/campaigns" : "/agency/overview";
  const candidate = safeReturnPath(returnTo, product);
  const workspaces = accessibleWorkspacesForAccount(state, accountId, product);
  const reviewerGrant = state.memberships.find(
    (membership) =>
      membership.userId === accountId && membership.role === "reviewer" && membership.clientId,
  );
  if (candidate) {
    if (candidate.includes("/invite")) return candidate;
    if (candidate.includes("/onboarding")) return candidate;
    if (product === "agency" && reviewerGrant?.clientId) {
      if (candidate.startsWith(`/agency/clients/${reviewerGrant.clientId}`)) return candidate;
      return `/agency/clients/${reviewerGrant.clientId}/overview`;
    }
    if (workspaces.length === 0 && candidate !== `/${product}`) {
      return `/${product}/onboarding`;
    }
    return candidate;
  }
  if (product === "agency" && reviewerGrant?.clientId) {
    return `/agency/clients/${reviewerGrant.clientId}/overview`;
  }
  if (workspaces.length === 0) return `/${product}/onboarding`;
  return fallback;
}

export function clearPendingSignup(state: SimState): SimState {
  if (!state.pendingSignup) return state;
  return { ...state, pendingSignup: null };
}

export function createPersonalWorkspace(
  state: SimState,
  accountId: string,
  input: { name?: string; timezone?: string },
  now: number,
): ActionResult & { workspace?: Workspace } {
  const account = findAccount(state, accountId);
  if (!account) return { state, error: "invalid_account" };
  const existing = state.workspaces.find(
    (workspace) => workspace.product === "growth" && workspace.kind === "personal" && workspace.ownerId === accountId,
  );
  if (existing) return { state, error: "personal_exists", workspace: existing };
  const id = `personal-${account.id}`;
  const name = input.name?.trim() || account.name;
  const workspace: Workspace = {
    id,
    name,
    logo: null,
    initials: initialsFor(name, account.email),
    product: "growth",
    kind: "personal",
    ownerId: accountId,
    timezone: resolveCreationTimeZone(input.timezone),
    currency: "ZAR",
    contactsCount: 0,
    sendsCount: 0,
    createdAt: now,
  };
  const membership: Membership = {
    id: newId("mem"),
    userId: accountId,
    workspaceId: id,
    role: "owner",
    joinedAt: now,
  };
  return {
    state: {
      ...state,
      workspaces: [...state.workspaces, workspace],
      memberships: [...state.memberships, membership],
      subscriptions: [...state.subscriptions, freeSubscription(id, "growth", now, "starter")],
    },
    workspace,
  };
}

export function createOrganizationWorkspace(
  state: SimState,
  accountId: string,
  input: {
    product: "growth" | "agency";
    name: string;
    timezone?: string;
    currency?: string;
    industry?: string;
    logo?: string | null;
  },
  now: number,
): ActionResult & { workspace?: Workspace } {
  const account = findAccount(state, accountId);
  if (!account) return { state, error: "invalid_account" };
  const name = input.name.trim();
  if (!name) return { state, error: "name_required" };
  const id = `${input.product === "agency" ? "agency" : "org"}-${newId("ws").split("_").pop()}`;
  const workspace: Workspace = {
    id,
    name,
    logo: input.logo ?? null,
    initials: initialsFor(name, account.email),
    product: input.product,
    kind: "organization",
    ownerId: accountId,
    timezone: resolveCreationTimeZone(input.timezone),
    currency: input.currency || "ZAR",
    industry: input.industry?.trim() || undefined,
    contactsCount: 0,
    sendsCount: 0,
    createdAt: now,
  };
  const membership: Membership = {
    id: newId("mem"),
    userId: accountId,
    workspaceId: id,
    role: "owner",
    joinedAt: now,
  };
  const subscription =
    input.product === "agency"
      ? freeSubscription(id, "agency", now, "studio", {
          status: "trialing",
          trialEndsAt: now + 14 * DAY,
          cycleStart: now,
          cycleEnd: now + 14 * DAY,
        })
      : freeSubscription(id, "growth", now, "starter");
  return {
    state: {
      ...state,
      workspaces: [...state.workspaces, workspace],
      memberships: [...state.memberships, membership],
      subscriptions: [...state.subscriptions, subscription],
    },
    workspace,
  };
}

export function updateWorkspace(
  state: SimState,
  actorId: string,
  workspaceId: string,
  patch: Partial<Pick<Workspace, "name" | "logo" | "timezone" | "currency" | "industry" | "initials">>,
): ActionResult {
  const workspace = state.workspaces.find((item) => item.id === workspaceId);
  const membership = membershipFor(state, actorId, workspaceId);
  if (!workspace || !membership) return { state, error: "permission" };
  if (!permissions(membership).manageSettings) return { state, error: "permission" };
  const nextWorkspace = { ...workspace, ...patch };
  if (patch.name) nextWorkspace.initials = initialsFor(patch.name, "workspace@localhost");
  return {
    state: { ...state, workspaces: replaceById(state.workspaces, workspaceId, nextWorkspace) },
  };
}

export function convertPersonalWorkspace(
  state: SimState,
  actorId: string,
  workspaceId: string,
  organizationName: string | undefined,
  now: number,
): ActionResult & { workspace?: Workspace; converted?: boolean } {
  const workspace = state.workspaces.find((item) => item.id === workspaceId);
  if (!workspace) return { state, error: "workspace_missing" };
  if (workspace.kind !== "personal") return { state, error: "not_personal" };
  const membership = membershipFor(state, actorId, workspaceId);
  if (!membership || membership.role !== "owner") return { state, error: "permission" };
  const name = organizationName?.trim() || workspace.name;
  if (!name) return { state, error: "name_required" };
  const next: Workspace = {
    ...workspace,
    kind: "organization",
    name,
    initials: initialsFor(name, "workspace@localhost"),
    ownerId: actorId,
    createdAt: workspace.createdAt ?? now,
  };
  return {
    state: { ...state, workspaces: replaceById(state.workspaces, workspaceId, next) },
    workspace: next,
    converted: true,
  };
}

// ---------------------------------------------------------------------------
// Invitations and membership
// ---------------------------------------------------------------------------

export function inviteMember(
  state: SimState,
  actorId: string,
  workspaceId: string,
  input: { email: string; role: Invitation["role"]; clientId?: string },
  now: number,
): ActionResult & { invitation?: Invitation; eligibility?: Eligibility } {
  const workspace = state.workspaces.find((item) => item.id === workspaceId);
  const actorMembership = membershipFor(state, actorId, workspaceId);
  const actor = findAccount(state, actorId);
  if (!workspace || !actorMembership || !actor) return { state, error: "permission" };
  if (workspace.kind === "personal") return { state, error: "conversion_required" };
  if (!permissions(actorMembership).manageTeam) return { state, error: "permission" };
  const email = normalizeEmail(input.email);
  if (!isValidEmail(email)) return { state, error: "invalid_email" };
  if (email === normalizeEmail(actor.email)) return { state, error: "self_invite" };
  if (actorMembership.role === "admin" && input.role !== "member") {
    return { state, error: "permission" };
  }
  if (input.role === "reviewer" && !input.clientId) return { state, error: "client_required" };
  if (input.clientId) {
    const client = state.clients.find(
      (item) => item.workspaceId === workspaceId && item.id === input.clientId,
    );
    if (!client) return { state, error: "client_missing" };
  }
  const existingAccount = findAccountByEmail(state, email);
  if (
    existingAccount &&
    state.memberships.some(
      (membership) => membership.userId === existingAccount.id && membership.workspaceId === workspaceId,
    )
  ) {
    return { state, error: "already_member" };
  }
  const duplicate = state.invitations.find(
    (invitation) =>
      invitation.workspaceId === workspaceId &&
      normalizeEmail(invitation.email) === email &&
      effectiveInvitationStatus(invitation, now) === "pending",
  );
  if (duplicate) return { state, error: "duplicate_invite", invitation: duplicate };

  const eligibility = evaluateEligibility(
    state,
    { accountId: actorId, workspaceId, capability: "invite_member", amount: input.role === "reviewer" ? 0 : 1 },
    now,
  );
  if (eligibility.status === "conversion_required") {
    return { state, error: "conversion_required", eligibility };
  }
  if (eligibility.status !== "allowed") {
    return { state, error: eligibility.status, eligibility };
  }
  const invitation: Invitation = {
    id: newId("invite"),
    product: workspace.product,
    workspaceId,
    email,
    role: input.role,
    clientId: input.clientId,
    invitedByUserId: actorId,
    invitedByName: actor.name,
    createdAt: now,
    expiresAt: now + INVITE_TTL_MS,
    status: "pending",
  };
  return { state: { ...state, invitations: [...state.invitations, invitation] }, invitation };
}

export function resendInvitation(
  state: SimState,
  actorId: string,
  invitationId: string,
  now: number,
): ActionResult & { invitation?: Invitation } {
  const invitation = state.invitations.find((item) => item.id === invitationId);
  if (!invitation) return { state, error: "invite_missing" };
  const membership = membershipFor(state, actorId, invitation.workspaceId);
  if (!membership || !permissions(membership).manageTeam) return { state, error: "permission" };
  const status = effectiveInvitationStatus(invitation, now);
  if (status === "accepted") return { state, error: "already_accepted" };
  if (status === "revoked") return { state, error: "revoked" };
  const next: Invitation = {
    ...invitation,
    status: "pending",
    expiresAt: now + INVITE_TTL_MS,
    resentAt: now,
  };
  return {
    state: { ...state, invitations: replaceById(state.invitations, invitation.id, next) },
    invitation: next,
  };
}

export function revokeInvitation(
  state: SimState,
  actorId: string,
  invitationId: string,
  now: number,
): ActionResult & { invitation?: Invitation } {
  const invitation = state.invitations.find((item) => item.id === invitationId);
  if (!invitation) return { state, error: "invite_missing" };
  const membership = membershipFor(state, actorId, invitation.workspaceId);
  if (!membership || !permissions(membership).manageTeam) return { state, error: "permission" };
  const status = effectiveInvitationStatus(invitation, now);
  if (status === "accepted") return { state, error: "already_accepted" };
  const next = { ...invitation, status: "revoked" as const };
  return {
    state: { ...state, invitations: replaceById(state.invitations, invitation.id, next) },
    invitation: next,
  };
}

export function acceptInvitation(
  state: SimState,
  invitationId: string,
  accountId: string,
  now: number,
): ActionResult & {
  membership?: Membership;
  alreadyAccepted?: boolean;
  invitation?: Invitation;
  eligibility?: Eligibility;
} {
  const invitation = state.invitations.find((item) => item.id === invitationId);
  if (!invitation) return { state, error: "invite_missing" };
  const account = findAccount(state, accountId);
  if (!account) return { state, error: "invalid_account" };
  if (normalizeEmail(invitation.email) !== normalizeEmail(account.email)) {
    return { state, error: "wrong_account" };
  }
  const status = effectiveInvitationStatus(invitation, now);
  if (status === "revoked") return { state, error: "revoked" };
  if (status === "expired") return { state, error: "expired" };
  if (status === "accepted") {
    if (invitation.acceptedByUserId === accountId) {
      const existing = membershipFor(state, accountId, invitation.workspaceId);
      return { state, membership: existing, alreadyAccepted: true, invitation };
    }
    return { state, error: "already_accepted" };
  }
  const existingMembership = membershipFor(state, accountId, invitation.workspaceId);
  if (existingMembership) {
    return { state, error: "already_member", membership: existingMembership };
  }
  const workspace = state.workspaces.find((item) => item.id === invitation.workspaceId);
  if (!workspace) return { state, error: "workspace_missing" };

  if (invitation.role !== "reviewer") {
    const subscription = subscriptionForWorkspace(state, workspace.id);
    const plan = subscription ? getPlan(workspace.product, subscription.planId) : undefined;
    const usage = usageFor(state, workspace.id);
    if (plan && usage.seats.value + 1 > plan.seats) {
      const eligibility: Eligibility = {
        status: "limit_reached",
        resource: "seats",
        current: usage.seats.value,
        limit: plan.seats,
        required: usage.seats.value + 1,
        nextAction: "manage",
      };
      return { state, error: "seat_limit", eligibility };
    }
  }

  const membership: Membership = {
    id: newId("mem"),
    userId: accountId,
    workspaceId: invitation.workspaceId,
    role: invitation.role,
    clientId: invitation.clientId,
    joinedAt: now,
  };
  const nextInvitation: Invitation = {
    ...invitation,
    status: "accepted",
    acceptedByUserId: accountId,
    acceptedAt: now,
  };
  return {
    state: {
      ...state,
      memberships: [...state.memberships, membership],
      invitations: replaceById(state.invitations, invitation.id, nextInvitation),
      pendingSignup:
        state.pendingSignup?.inviteId === invitation.id ? null : state.pendingSignup,
    },
    membership,
    invitation: nextInvitation,
  };
}

export function declineInvitation(
  state: SimState,
  invitationId: string,
  accountId: string,
  now: number,
): ActionResult {
  const invitation = state.invitations.find((item) => item.id === invitationId);
  if (!invitation) return { state, error: "invite_missing" };
  const account = findAccount(state, accountId);
  if (!account || normalizeEmail(account.email) !== normalizeEmail(invitation.email)) {
    return { state, error: "wrong_account" };
  }
  if (effectiveInvitationStatus(invitation, now) !== "pending") {
    return { state, error: "not_pending" };
  }
  return {
    state: {
      ...state,
      invitations: replaceById(state.invitations, invitation.id, { status: "revoked" }),
    },
  };
}

export function removeMember(
  state: SimState,
  actorId: string,
  workspaceId: string,
  targetUserId: string,
  now: number,
): ActionResult {
  const actor = membershipFor(state, actorId, workspaceId);
  const target = membershipFor(state, targetUserId, workspaceId);
  if (!actor || !target) return { state, error: "member_missing" };
  const isSelf = actorId === targetUserId;
  const targetIsOwner = target.role === "owner";
  const ownerCount = state.memberships.filter(
    (membership) => membership.workspaceId === workspaceId && membership.role === "owner",
  ).length;
  if (isSelf) {
    if (targetIsOwner && ownerCount <= 1) return { state, error: "transfer_ownership" };
  } else {
    if (!permissions(actor).manageTeam) return { state, error: "permission" };
    if (targetIsOwner) return { state, error: "permission" };
    if (actor.role === "admin" && target.role !== "member") return { state, error: "permission" };
  }
  const workspace = state.workspaces.find((item) => item.id === workspaceId);
  if (!workspace) return { state, error: "workspace_missing" };
  const memberships = state.memberships.filter(
    (membership) => !(membership.userId === targetUserId && membership.workspaceId === workspaceId),
  );
  return {
    state: {
      ...state,
      memberships,
      ownershipTransfers: state.ownershipTransfers.map((transfer) =>
        transfer.workspaceId === workspaceId &&
        transfer.status === "pending" &&
        (transfer.fromUserId === targetUserId || transfer.toUserId === targetUserId)
          ? { ...transfer, status: "canceled" }
          : transfer,
      ),
    },
  };
}

export function changeMemberRole(
  state: SimState,
  actorId: string,
  workspaceId: string,
  targetUserId: string,
  role: Membership["role"],
  now: number,
): ActionResult {
  const actor = membershipFor(state, actorId, workspaceId);
  const target = membershipFor(state, targetUserId, workspaceId);
  if (!actor || !target) return { state, error: "member_missing" };
  if (!permissions(actor).manageTeam) return { state, error: "permission" };
  if (target.role === "owner") return { state, error: "permission" };
  if (role === "owner") return { state, error: "use_transfer" };
  if (actor.role === "admin" && role !== "member") return { state, error: "permission" };
  const membershipId = target.id;
  if (!membershipId) return { state, error: "member_missing" };
  return {
    state: {
      ...state,
      memberships: state.memberships.map((membership) =>
        membership.id === membershipId ? { ...membership, role } : membership,
      ),
    },
  };
}

export function requestOwnershipTransfer(
  state: SimState,
  actorId: string,
  workspaceId: string,
  targetUserId: string,
  now: number,
): ActionResult {
  const workspace = state.workspaces.find((item) => item.id === workspaceId);
  if (!workspace || workspace.kind !== "organization") {
    return { state, error: "organization_only" };
  }
  const actor = membershipFor(state, actorId, workspaceId);
  const target = membershipFor(state, targetUserId, workspaceId);
  if (!actor || actor.role !== "owner" || !target || target.role === "owner") {
    return { state, error: "permission" };
  }
  const transfer = {
    id: newId("transfer"),
    workspaceId,
    fromUserId: actorId,
    toUserId: targetUserId,
    createdAt: now,
    expiresAt: now + 3 * DAY,
    status: "pending" as const,
  };
  return {
    state: {
      ...state,
      ownershipTransfers: [
        ...state.ownershipTransfers.map((item) =>
          item.workspaceId === workspaceId && item.status === "pending"
            ? { ...item, status: "canceled" as const }
            : item,
        ),
        transfer,
      ],
    },
  };
}

export function respondOwnershipTransfer(
  state: SimState,
  actorId: string,
  transferId: string,
  accept: boolean,
  now: number,
): ActionResult {
  const transfer = state.ownershipTransfers.find((item) => item.id === transferId);
  if (!transfer) return { state, error: "transfer_missing" };
  if (transfer.status !== "pending") return { state, error: "not_pending" };
  if (transfer.expiresAt <= now) {
    return {
      state: {
        ...state,
        ownershipTransfers: replaceById(state.ownershipTransfers, transfer.id, {
          status: "expired",
        }),
      },
      error: "expired",
    };
  }
  if (transfer.toUserId !== actorId) return { state, error: "wrong_account" };
  if (!accept) {
    return {
      state: {
        ...state,
        ownershipTransfers: replaceById(state.ownershipTransfers, transfer.id, {
          status: "canceled",
        }),
      },
    };
  }
  const nextMemberships = state.memberships.map((membership) => {
    if (membership.workspaceId !== transfer.workspaceId) return membership;
    if (membership.userId === transfer.toUserId) return { ...membership, role: "owner" as const };
    if (membership.userId === transfer.fromUserId) return { ...membership, role: "admin" as const };
    return membership;
  });
  return {
    state: {
      ...state,
      memberships: nextMemberships,
      workspaces: state.workspaces.map((workspace) =>
        workspace.id === transfer.workspaceId
          ? { ...workspace, ownerId: transfer.toUserId }
          : workspace,
      ),
      ownershipTransfers: replaceById(state.ownershipTransfers, transfer.id, {
        status: "accepted",
      }),
    },
  };
}

export function cancelOwnershipTransfer(
  state: SimState,
  actorId: string,
  transferId: string,
): ActionResult {
  const transfer = state.ownershipTransfers.find((item) => item.id === transferId);
  if (!transfer) return { state, error: "transfer_missing" };
  if (transfer.fromUserId !== actorId && transfer.toUserId !== actorId) {
    return { state, error: "permission" };
  }
  if (transfer.status !== "pending") return { state, error: "not_pending" };
  return {
    state: {
      ...state,
      ownershipTransfers: replaceById(state.ownershipTransfers, transfer.id, {
        status: "canceled",
      }),
    },
  };
}

// ---------------------------------------------------------------------------
// Agency clients
// ---------------------------------------------------------------------------

function clientIdFromName(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 24);
  return base || newId("client");
}

export function addAgencyClient(
  state: SimState,
  actorId: string,
  workspaceId: string,
  input: {
    name: string;
    timezone?: string;
    contactName?: string;
    contactEmail?: string;
    website?: string;
    approvalWorkflow?: boolean;
    status?: AgencyClientRecord["status"];
  },
  now: number,
): ActionResult & { client?: AgencyClientRecord; eligibility?: Eligibility } {
  const workspace = state.workspaces.find((item) => item.id === workspaceId);
  if (!workspace || workspace.product !== "agency") return { state, error: "workspace_missing" };
  const name = input.name.trim();
  if (!name) return { state, error: "name_required" };
  const eligibility = evaluateEligibility(
    state,
    { accountId: actorId, workspaceId, capability: "add_client", amount: 1 },
    now,
  );
  if (eligibility.status !== "allowed") {
    return { state, error: eligibility.status, eligibility };
  }
  if (
    state.clients.some(
      (client) =>
        client.workspaceId === workspaceId &&
        client.name.toLowerCase() === name.toLowerCase(),
    )
  ) {
    return { state, error: "duplicate_client" };
  }
  let id = clientIdFromName(name);
  if (state.clients.some((client) => client.id === id)) id = newId("client");
  const client: AgencyClientRecord = {
    id,
    name,
    initials: initialsFor(name, input.contactEmail || "client@localhost"),
    website: input.website?.trim() || "",
    contactName: input.contactName?.trim() || "",
    contactEmail: input.contactEmail?.trim() || "",
    status: input.status ?? "onboarding",
    lastActivity: "Just now",
    workspaceId,
    product: "agency",
    createdAt: now,
    timezone: resolveCreationTimeZone(input.timezone),
    approvalWorkflow: input.approvalWorkflow ?? true,
  };
  return { state: { ...state, clients: [...state.clients, client] }, client };
}

export function updateAgencyClient(
  state: SimState,
  actorId: string,
  workspaceId: string,
  clientId: string,
  patch: { timezone?: string },
): ActionResult {
  const workspace = state.workspaces.find(
    (item) => item.id === workspaceId && item.product === "agency",
  );
  const client = state.clients.find(
    (item) => item.id === clientId && item.workspaceId === workspaceId,
  );
  const membership = membershipFor(state, actorId, workspaceId);
  if (!workspace || !client || !membership || !permissions(membership).manageSettings) {
    return { state, error: "permission" };
  }
  if (patch.timezone !== undefined && !isValidTimeZone(patch.timezone)) {
    return { state, error: "invalid_timezone" };
  }
  const next = { ...client, ...(patch.timezone ? { timezone: patch.timezone } : {}) };
  return {
    state: {
      ...state,
      clients: state.clients.map((item) => (item.id === clientId ? next : item)),
    },
  };
}

// ---------------------------------------------------------------------------
// Upgrade requests
// ---------------------------------------------------------------------------

export function createUpgradeRequest(
  state: SimState,
  actorId: string,
  workspaceId: string,
  targetPlanId: string,
  targetCadence: Cadence,
  reason: string,
  now: number,
): ActionResult & { request?: UpgradeRequest } {
  const workspace = state.workspaces.find((item) => item.id === workspaceId);
  const membership = membershipFor(state, actorId, workspaceId);
  const account = findAccount(state, actorId);
  if (!workspace || !membership || !account) return { state, error: "permission" };
  if (!permissions(membership).requestUpgrade) return { state, error: "permission" };
  if (!getPlan(workspace.product, targetPlanId)) return { state, error: "plan_missing" };
  const duplicate = state.upgradeRequests.find(
    (request) =>
      request.workspaceId === workspaceId &&
      request.requestedByUserId === actorId &&
      request.status === "open",
  );
  if (duplicate) return { state, error: "duplicate_request", request: duplicate };
  const request: UpgradeRequest = {
    id: newId("request"),
    workspaceId,
    requestedByUserId: actorId,
    requestedByName: account.name,
    targetPlanId,
    targetCadence,
    reason: reason.trim() || "Upgrade access",
    status: "open",
    createdAt: now,
  };
  return { state: { ...state, upgradeRequests: [...state.upgradeRequests, request] }, request };
}

export function resolveUpgradeRequest(
  state: SimState,
  actorId: string,
  requestId: string,
  decision: "approved" | "declined",
  now: number,
  note?: string,
): ActionResult & { request?: UpgradeRequest } {
  const request = state.upgradeRequests.find((item) => item.id === requestId);
  if (!request) return { state, error: "request_missing" };
  const membership = membershipFor(state, actorId, request.workspaceId);
  if (!membership || !permissions(membership).manageBilling) {
    return { state, error: "permission" };
  }
  if (request.status !== "open") return { state, error: "already_resolved" };
  const next = {
    ...request,
    status: decision,
    resolvedByUserId: actorId,
    resolvedAt: now,
    note,
  };
  return {
    state: { ...state, upgradeRequests: replaceById(state.upgradeRequests, request.id, next) },
    request: next,
  };
}

// ---------------------------------------------------------------------------
// Billing, checkout and lifecycle
// ---------------------------------------------------------------------------

export function addPaymentMethod(
  state: SimState,
  actorId: string,
  workspaceId: string,
  kind: PaymentMethod["kind"],
  now: number,
): ActionResult & { method?: PaymentMethod } {
  const membership = membershipFor(state, actorId, workspaceId);
  if (!membership || !permissions(membership).manageBilling) return { state, error: "permission" };
  const base =
    kind === "declined"
      ? DECLINING_PAYMENT_METHOD
      : {
          brand: "Demo" as const,
          label: kind === "expiring" ? "Demo Visa ending 0341" : "Demo Visa ending 4242",
          last4: kind === "expiring" ? "0341" : "4242",
          expiry: kind === "expiring" ? "01/2026" : "12/2028",
          kind,
        };
  const method: PaymentMethod = { ...base, id: newId("pm"), workspaceId };
  return { state: { ...state, paymentMethods: [...state.paymentMethods, method] }, method };
}

export function updateQuote(
  state: SimState,
  actorId: string,
  quoteId: string,
  patch: {
    paymentMethodId?: string | null;
    billingProfile?: BillingProfile | null;
  },
): ActionResult & { quote?: Quote } {
  const quote = state.quotes.find((item) => item.id === quoteId);
  if (!quote) return { state, error: "quote_missing" };
  if (quote.actorUserId !== actorId) return { state, error: "permission" };
  const actorMembership = membershipFor(state, actorId, quote.workspaceId);
  if (!actorMembership || !permissions(actorMembership).manageBilling) {
    return { state, error: "permission" };
  }
  if (quote.status !== "open") return { state, error: "quote_unavailable" };
  if (patch.paymentMethodId !== undefined && patch.paymentMethodId !== null) {
    const method = state.paymentMethods.find(
      (item) => item.id === patch.paymentMethodId && item.workspaceId === quote.workspaceId,
    );
    if (!method) return { state, error: "payment_method_missing" };
  }
  const next = { ...quote, ...patch };
  return {
    state: { ...state, quotes: replaceById(state.quotes, quote.id, next) },
    quote: next,
  };
}

export function updateBillingProfile(
  state: SimState,
  actorId: string,
  workspaceId: string,
  profile: BillingProfile,
): ActionResult {
  const membership = membershipFor(state, actorId, workspaceId);
  if (!membership || !permissions(membership).manageBilling) return { state, error: "permission" };
  const subscription = subscriptionForWorkspace(state, workspaceId);
  if (!subscription) return { state, error: "subscription_missing" };
  return {
    state: {
      ...state,
      subscriptions: replaceById(state.subscriptions, subscription.id, { billingProfile: profile }),
      quotes: state.quotes.map((quote) =>
        quote.workspaceId === workspaceId && quote.status === "open"
          ? { ...quote, billingProfile: profile }
          : quote,
      ),
    },
  };
}

export function createPlanQuote(
  state: SimState,
  actorId: string,
  workspaceId: string,
  targetPlanId: string,
  targetCadence: Cadence | null,
  now: number,
): ActionResult & { quote?: Quote; eligibility?: Eligibility } {
  const workspace = state.workspaces.find((item) => item.id === workspaceId);
  const membership = membershipFor(state, actorId, workspaceId);
  if (!workspace || !membership) return { state, error: "permission" };
  if (!permissions(membership).manageBilling) return { state, error: "permission" };
  const workspaceUsage = usageFor(state, workspaceId);
  if (subscriptionForWorkspace(state, workspaceId)?.status === "past_due") {
    return { state, error: "payment_attention" };
  }
  const plan = getPlan(workspace.product, targetPlanId);
  if (!plan) return { state, error: "plan_missing" };
  if (plan.monthly === 0 && plan.annual === 0) targetCadence = null;
  const subscription = subscriptionForWorkspace(state, workspaceId);
  if (!subscription) return { state, error: "subscription_missing" };
  if (subscription.pendingChange) return { state, error: "pending_change" };
  const currentPlan = getPlan(workspace.product, subscription.planId);
  if (
    currentPlan?.id === plan.id &&
    (subscription.cadence === (plan.monthly > 0 ? targetCadence ?? "monthly" : null) ||
      (currentPlan.monthly === 0 && plan.monthly === 0))
  ) {
    return { state, error: "already_active" };
  }
  let quote: Quote | null = null;
  try {
    quote = createQuote(
      state,
      workspace,
      actorId,
      targetPlanId,
      targetCadence,
      now,
    );
  } catch (error) {
    if (error instanceof Error && error.message === "The selected plan is already active.") {
      return { state, error: "already_active" };
    }
    throw error;
  }
  if (!quote) return { state, error: "quote_unavailable" };
  // Mark previous open quotes for this workspace as superseded.
  const quotes = state.quotes.map((item) =>
    item.workspaceId === workspaceId && item.status === "open"
      ? { ...item, status: "expired" as const }
      : item,
  );
  const next: SimState = { ...state, quotes: [...quotes, quote] };
  if (!quote.immediate) {
    const issues = capacityIssuesForTarget(state, workspaceId, targetPlanId);
    if (issues.length > 0) {
      return { state: next, quote, error: "capacity_blocked", message: issues.map((i) => `${i.label}: ${i.current} / ${i.limit}`).join(" · ") } as ActionResult & { quote?: Quote; message?: string };
    }
  }
  // Avoid unused-variable warning while keeping usage lookup near quote creation.
  void workspaceUsage;
  return { state: next, quote };
}

export function createCancelPlanQuote(
  state: SimState,
  actorId: string,
  workspaceId: string,
  now: number,
): ActionResult & { quote?: Quote } {
  const workspace = state.workspaces.find((item) => item.id === workspaceId);
  const membership = membershipFor(state, actorId, workspaceId);
  if (!workspace || !membership) return { state, error: "permission" };
  if (!permissions(membership).cancelSubscription) return { state, error: "permission" };
  const existingSubscription = subscriptionForWorkspace(state, workspaceId);
  if (existingSubscription?.pendingChange) return { state, error: "pending_change" };
  const quote = createCancelQuote(state, workspace, actorId, now);
  if (!quote) return { state, error: "quote_unavailable" };
  const quotes = state.quotes.map((item) =>
    item.workspaceId === workspaceId && item.status === "open"
      ? { ...item, status: "expired" as const }
      : item,
  );
  return { state: { ...state, quotes: [...quotes, quote] }, quote };
}

function applyImmediateQuote(
  state: SimState,
  quote: Quote,
  actorId: string,
  now: number,
  operationId?: string,
): { state: SimState; operation: Operation; invoice?: Invoice } {
  const subscription = subscriptionForWorkspace(state, quote.workspaceId);
  if (!subscription) throw new Error("Missing subscription for quote");
  const workspace = state.workspaces.find((item) => item.id === quote.workspaceId);
  const toPlan = workspace ? getPlan(workspace.product, quote.toPlanId) : undefined;
  if (!workspace || !toPlan) throw new Error("Missing plan for quote");
  const method = state.paymentMethods.find(
    (item) => item.id === (quote.paymentMethodId ?? subscription.paymentMethodId),
  );
  const cadence = toPlan.monthly > 0 ? (quote.toCadence ?? "monthly") : null;
  const nextSubscription: Subscription = {
    ...subscription,
    planId: quote.toPlanId,
    cadence,
    status: "active",
    cycleStart:
      quote.kind === "new" || quote.kind === "cadence_change"
        ? now
        : quote.kind === "upgrade"
          ? subscription.cycleStart
          : subscription.cycleStart,
    cycleEnd:
      quote.kind === "new" || quote.kind === "cadence_change"
        ? cadence
          ? periodEndFor(now, cadence)
          : now
        : quote.kind === "upgrade"
          ? cadence
            ? periodEndFor(subscription.cycleStart, cadence)
            : subscription.cycleEnd
          : subscription.cycleEnd,
    pendingChange: null,
    trialEndsAt: null,
    canceledAt: null,
    paymentMethodId: method?.id ?? quote.paymentMethodId ?? subscription.paymentMethodId,
    billingProfile: quote.billingProfile ?? subscription.billingProfile,
    version: subscription.version + 1,
  };
  if (quote.kind === "upgrade" && cadence) {
    nextSubscription.cycleEnd = subscription.cycleEnd;
  }

  let invoice: Invoice | undefined;
  let next: SimState = {
    ...state,
    subscriptions: replaceById(state.subscriptions, subscription.id, nextSubscription),
    quotes: replaceById(state.quotes, quote.id, { status: "used" }),
  };
  if (nextSubscription.paymentMethodId !== subscription.paymentMethodId) {
    // Keep the subscription's selected payment method in sync for later renewals.
    next = {
      ...next,
      subscriptions: replaceById(next.subscriptions, subscription.id, {
        paymentMethodId: nextSubscription.paymentMethodId,
      }),
    };
  }
  if (quote.dueNowMinor > 0) {
    invoice = {
      id: newId("inv"),
      number: invoiceNumber(state, now),
      workspaceId: quote.workspaceId,
      product: quote.product,
      issuedAt: now,
      paidAt: now,
      status: "paid",
      currency: "ZAR",
      lines: quote.lines.filter((line) => line.amountMinor !== 0),
      totalMinor: quote.dueNowMinor,
      paymentMethodLabel: method?.label ?? "Demo payment method",
      description: `${quote.kind === "cadence_change" ? "Cadence change" : "Plan change"} · ${toPlan.name}${cadence ? ` · ${cadence}` : ""}`,
      periodStart: nextSubscription.cycleStart,
      periodEnd: nextSubscription.cycleEnd,
      kind: "change",
    };
    next = { ...next, invoices: [...next.invoices, invoice] };
  }
  const operation: Operation = {
    id: operationId ?? newId("op"),
    workspaceId: quote.workspaceId,
    actorUserId: actorId,
    type: "change_plan",
    status: "succeeded",
    quoteId: quote.id,
    amountMinor: quote.dueNowMinor,
    createdAt: now,
    completedAt: now,
    invoiceId: invoice?.id,
    note: invoice ? "Plan updated" : "Plan updated with no charge",
  };
  next = {
    ...next,
    operations: operationId
      ? state.operations.some((item) => item.id === operationId)
        ? next.operations.map((item) => (item.id === operationId ? operation : item))
        : [...next.operations, operation]
      : [...next.operations, operation],
  };
  return { state: next, operation, invoice };
}

export function confirmCheckout(
  state: SimState,
  actorId: string,
  quoteId: string,
  now: number,
): ActionResult & { operation?: Operation; invoice?: Invoice; alreadyProcessed?: boolean; quote?: Quote } {
  const quote = state.quotes.find((item) => item.id === quoteId);
  if (!quote) return { state, error: "quote_missing" };
  if (quote.actorUserId !== actorId) return { state, error: "permission" };
  const workspace = state.workspaces.find((item) => item.id === quote.workspaceId);
  const subscription = subscriptionForWorkspace(state, quote.workspaceId);
  const membership = membershipFor(state, actorId, quote.workspaceId);
  if (!workspace || !subscription || !membership) return { state, error: "permission" };
  if (!permissions(membership).manageBilling) return { state, error: "permission" };

  if (quote.status === "used") {
    const existing = state.operations.find((item) => item.quoteId === quote.id);
    if (existing) {
      return {
        state,
        operation: existing,
        invoice: state.invoices.find((invoice) => invoice.id === existing.invoiceId),
        alreadyProcessed: true,
        quote,
      };
    }
    return { state, error: "quote_unavailable" };
  }
  if (quote.status === "expired" || now > quote.expiresAt) {
    return {
      state: { ...state, quotes: replaceById(state.quotes, quote.id, { status: "expired" }) },
      error: "quote_expired",
    };
  }
  if (
    quote.subscriptionVersion !== subscription.version ||
    quote.catalogVersion !== "plans-v1"
  ) {
    return {
      state: { ...state, quotes: replaceById(state.quotes, quote.id, { status: "expired" }) },
      error: "quote_stale",
    };
  }

  if (quote.kind === "cancel") {
    const operation: Operation = {
      id: newId("op"),
      workspaceId: quote.workspaceId,
      actorUserId: actorId,
      type: "cancel_renewal",
      status: "scheduled",
      quoteId: quote.id,
      amountMinor: 0,
      createdAt: now,
      completedAt: now,
      note: "Renewal cancellation scheduled",
    };
    const nextSubscription: Subscription = {
      ...subscription,
      pendingChange: {
        kind: "cancel",
        effectiveAt: quote.effectiveAt,
        scheduledAt: now,
      },
      version: subscription.version + 1,
    };
    return {
      state: {
        ...state,
        subscriptions: replaceById(state.subscriptions, subscription.id, nextSubscription),
        quotes: replaceById(state.quotes, quote.id, { status: "used" }),
        operations: [...state.operations, operation],
      },
      operation,
      quote: { ...quote, status: "used" },
    };
  }

  if (!quote.immediate) {
    const issues = capacityIssuesForTarget(state, quote.workspaceId, quote.toPlanId);
    if (issues.length > 0) {
      return {
        state,
        error: "capacity_blocked",
        message: issues.map((issue) => `${issue.label}: ${issue.current} / ${issue.limit}`).join(" · "),
      } as ActionResult & { message?: string };
    }
    const plan = getPlan(workspace.product, quote.toPlanId);
    const cadence = plan && plan.monthly > 0 ? (quote.toCadence ?? "monthly") : null;
    const pendingChange: PendingChange = {
      kind: "downgrade",
      planId: quote.toPlanId,
      cadence,
      effectiveAt: quote.effectiveAt,
      scheduledAt: now,
    };
    const operation: Operation = {
      id: newId("op"),
      workspaceId: quote.workspaceId,
      actorUserId: actorId,
      type: "change_plan",
      status: "scheduled",
      quoteId: quote.id,
      amountMinor: 0,
      createdAt: now,
      completedAt: now,
      note: "Plan change scheduled for period end",
    };
    const nextSubscription: Subscription = {
      ...subscription,
      pendingChange,
      version: subscription.version + 1,
    };
    return {
      state: {
        ...state,
        subscriptions: replaceById(state.subscriptions, subscription.id, nextSubscription),
        quotes: replaceById(state.quotes, quote.id, { status: "used" }),
        operations: [...state.operations, operation],
      },
      operation,
      quote: { ...quote, status: "used" },
    };
  }

  // Immediate changes with a charge require a usable synthetic payment method.
  if (quote.dueNowMinor > 0) {
    const method = state.paymentMethods.find(
      (item) => item.id === (quote.paymentMethodId ?? subscription.paymentMethodId),
    );
    if (!method) return { state, error: "payment_method_required" };
    const shouldDecline =
      method.kind === "declined" ||
      state.injections.declineNextPayment ||
      state.injections.failNextAction;
    if (shouldDecline) {
      const operation: Operation = {
        id: newId("op"),
        workspaceId: quote.workspaceId,
        actorUserId: actorId,
        type: "change_plan",
        status: "declined",
        quoteId: quote.id,
        amountMinor: quote.dueNowMinor,
        createdAt: now,
        completedAt: now,
        failureReason: "Card declined",
        retryable: true,
      };
      const next: SimState = {
        ...state,
        operations: [...state.operations, operation],
        injections: {
          ...state.injections,
          declineNextPayment: state.injections.declineNextPayment ? false : state.injections.declineNextPayment,
          failNextAction: state.injections.failNextAction ? false : state.injections.failNextAction,
        },
      };
      return { state: next, operation, error: "card_declined" };
    }
  }

  if (state.injections.delayedNextOperation) {
    const operation: Operation = {
      id: newId("op"),
      workspaceId: quote.workspaceId,
      actorUserId: actorId,
      type: "change_plan",
      status: "processing",
      quoteId: quote.id,
      amountMinor: quote.dueNowMinor,
      createdAt: now,
      note: "Payment processing",
    };
    const next: SimState = {
      ...state,
      quotes: replaceById(state.quotes, quote.id, { status: "used" }),
      operations: [...state.operations, operation],
      injections: { ...state.injections, delayedNextOperation: false },
    };
    return { state: next, operation, quote: { ...quote, status: "used" } };
  }

  const applied = applyImmediateQuote(state, quote, actorId, now);
  return { ...applied, quote: { ...quote, status: "used" } };
}

export function checkOperationStatus(
  state: SimState,
  operationId: string,
  now: number,
): ActionResult & { operation?: Operation; invoice?: Invoice } {
  const operation = state.operations.find((item) => item.id === operationId);
  if (!operation) return { state, error: "operation_missing" };
  if (operation.status !== "processing") return { state, operation };
  const actorMembership = membershipFor(state, operation.actorUserId, operation.workspaceId);
  if (!actorMembership || !permissions(actorMembership).manageBilling) {
    const next = { ...operation, status: "canceled" as const, completedAt: now, failureReason: "Permission revoked" };
    return {
      state: { ...state, operations: replaceById(state.operations, operation.id, next) },
      operation: next,
      error: "permission",
    };
  }
  const quote = state.quotes.find((item) => item.id === operation.quoteId);
  if (!quote) {
    const next = { ...operation, status: "unknown" as const, completedAt: now };
    return {
      state: { ...state, operations: replaceById(state.operations, operation.id, next) },
      operation: next,
      error: "unknown",
    };
  }
  const applied = applyImmediateQuote(state, quote, operation.actorUserId, now, operation.id);
  return {
    ...applied,
    operation: applied.operation,
    invoice: applied.invoice,
  };
}

export function undoPendingChange(
  state: SimState,
  actorId: string,
  workspaceId: string,
  now: number,
): ActionResult & { subscription?: Subscription } {
  const membership = membershipFor(state, actorId, workspaceId);
  const subscription = subscriptionForWorkspace(state, workspaceId);
  if (!membership || !subscription) return { state, error: "permission" };
  if (!permissions(membership).manageBilling) return { state, error: "permission" };
  if (!subscription.pendingChange) return { state, error: "no_pending_change" };
  if (
    subscription.pendingChange.kind === "cancel" &&
    !permissions(membership).cancelSubscription
  ) {
    return { state, error: "permission" };
  }
  const next: Subscription = {
    ...subscription,
    pendingChange: null,
    version: subscription.version + 1,
  };
  return {
    state: { ...state, subscriptions: replaceById(state.subscriptions, subscription.id, next) },
    subscription: next,
  };
}

export function updateWorkspacePaymentMethod(
  state: SimState,
  actorId: string,
  workspaceId: string,
  methodId: string,
): ActionResult & { subscription?: Subscription } {
  const membership = membershipFor(state, actorId, workspaceId);
  if (!membership || !permissions(membership).manageBilling) return { state, error: "permission" };
  const method = state.paymentMethods.find(
    (item) => item.id === methodId && item.workspaceId === workspaceId,
  );
  if (!method) return { state, error: "payment_method_missing" };
  const subscription = subscriptionForWorkspace(state, workspaceId);
  if (!subscription) return { state, error: "subscription_missing" };
  const next = { ...subscription, paymentMethodId: method.id };
  return {
    state: { ...state, subscriptions: replaceById(state.subscriptions, subscription.id, next) },
    subscription: next,
  };
}

export function retryRenewal(
  state: SimState,
  actorId: string,
  workspaceId: string,
  now: number,
): ActionResult & { invoice?: Invoice; operation?: Operation; subscription?: Subscription } {
  const membership = membershipFor(state, actorId, workspaceId);
  const subscription = subscriptionForWorkspace(state, workspaceId);
  const workspace = state.workspaces.find((item) => item.id === workspaceId);
  if (!membership || !subscription || !workspace) return { state, error: "permission" };
  if (!permissions(membership).manageBilling) return { state, error: "permission" };
  if (subscription.status !== "past_due") return { state, error: "not_past_due" };
  const plan = getPlan(workspace.product, subscription.planId);
  if (!plan) return { state, error: "plan_missing" };
  const method = state.paymentMethods.find((item) => item.id === subscription.paymentMethodId);
  const shouldDecline =
    !method ||
    method.kind === "declined" ||
    state.injections.declineNextPayment ||
    state.injections.failNextAction;
  if (shouldDecline) {
    const operation: Operation = {
      id: newId("op"),
      workspaceId,
      actorUserId: actorId,
      type: "update_payment",
      status: "declined",
      amountMinor: planPriceMinor(plan, subscription.cadence ?? "monthly"),
      createdAt: now,
      completedAt: now,
      failureReason: !method ? "No payment method" : "Card declined",
      retryable: true,
    };
    return {
      state: {
        ...state,
        operations: [...state.operations, operation],
        injections: {
          ...state.injections,
          declineNextPayment: state.injections.declineNextPayment ? false : state.injections.declineNextPayment,
          failNextAction: state.injections.failNextAction ? false : state.injections.failNextAction,
        },
      },
      operation,
      error: "card_declined",
    };
  }
  const cadence = subscription.cadence ?? "monthly";
  const planForCharge = getPlan(workspace.product, subscription.planId);
  const price = planForCharge ? planPriceMinor(planForCharge, cadence) : 0;
  const periodStart = subscription.cycleEnd;
  let periodEnd = periodEndFor(periodStart, cadence);
  while (periodEnd <= now) {
    periodEnd = periodEndFor(periodEnd, cadence);
  }
  const invoice: Invoice = {
    id: newId("inv"),
    number: invoiceNumber(state, now),
    workspaceId,
    product: workspace.product,
    issuedAt: now,
    paidAt: now,
    status: "paid",
    currency: "ZAR",
    lines: [{ label: `${plan.name} · ${cadence}`, amountMinor: price }],
    totalMinor: price,
    paymentMethodLabel: method.label,
    description: `${plan.name} renewal`,
    periodStart,
    periodEnd,
    kind: "subscription",
  };
  const operation: Operation = {
    id: newId("op"),
    workspaceId,
    actorUserId: actorId,
    type: "update_payment",
    status: "succeeded",
    amountMinor: price,
    createdAt: now,
    completedAt: now,
    invoiceId: invoice.id,
    note: "Renewal payment retried",
  };
  const nextSubscription: Subscription = {
    ...subscription,
    status: "active",
    cycleStart: periodStart,
    cycleEnd: periodEnd,
    version: subscription.version + 1,
  };
  return {
    state: {
      ...state,
      subscriptions: replaceById(state.subscriptions, subscription.id, nextSubscription),
      invoices: [...state.invoices, invoice],
      operations: [...state.operations, operation],
    },
    invoice,
    operation,
    subscription: nextSubscription,
  };
}

function renewalPeriod(
  cycleEnd: number,
  now: number,
  cadence: Cadence,
): { start: number; end: number } {
  let start = cycleEnd;
  let end = periodEndFor(start, cadence);
  while (end <= now) {
    start = end;
    end = periodEndFor(start, cadence);
  }
  return { start, end };
}

export function resolveDueEvents(state: SimState, now: number): SimState {
  let changed = false;
  let accounts = state.accounts;
  let membershipTransfers = state.ownershipTransfers.map((transfer) => {
    if (transfer.status === "pending" && transfer.expiresAt <= now) {
      changed = true;
      return { ...transfer, status: "expired" as const };
    }
    return transfer;
  });
  let subscriptions = [...state.subscriptions];
  let invoices = [...state.invoices];
  let operations = [...state.operations];
  let accountsNext = accounts;

  for (const subscription of subscriptions) {
    const index = subscriptions.findIndex((item) => item.id === subscription.id);
    let current = subscription;
    const workspace = state.workspaces.find((item) => item.id === current.workspaceId);
    if (!workspace) continue;
    const plan = getPlan(workspace.product, current.planId);
    if (!plan) continue;

    // Apply scheduled downgrade or cancellation when due, rechecking capacity.
    if (current.pendingChange && current.pendingChange.effectiveAt <= now) {
      const pending = current.pendingChange;
      if (pending.kind === "cancel") {
        subscriptions[index] = {
          ...current,
          planId: "starter",
          cadence: null,
          status: "canceled",
          cycleStart: pending.effectiveAt,
          cycleEnd: pending.effectiveAt,
          pendingChange: null,
          canceledAt: pending.effectiveAt,
          version: current.version + 1,
        };
        changed = true;
        continue;
      }
      const targetPlan = getPlan(workspace.product, pending.planId ?? "");
      if (!targetPlan) {
        subscriptions[index] = { ...current, pendingChange: null };
        changed = true;
        continue;
      }
      const issues = capacityIssuesForTarget(state, workspace.id, targetPlan.id);
      if (issues.length > 0) {
        const blockedReason = issues
          .map((issue) => `${issue.label}: ${issue.current} / ${issue.limit}`)
          .join(" · ");
        if (current.pendingChange?.blockedReason !== blockedReason) {
          subscriptions[index] = {
            ...current,
            pendingChange: { ...pending, blockedReason },
          };
          changed = true;
        }
        continue;
      }
      const cadence = targetPlan.monthly > 0 ? (pending.cadence ?? "monthly") : null;
      let nextStatus: Subscription["status"] = "active";
      if (cadence) {
        const method = state.paymentMethods.find((item) => item.id === current.paymentMethodId);
        const declines =
          !method || method.kind === "declined" || state.injections.declineNextPayment;
        if (declines) {
          nextStatus = "past_due";
          if (state.injections.declineNextPayment) {
            state = {
              ...state,
              injections: { ...state.injections, declineNextPayment: false },
            };
          }
        } else {
          const price = planPriceMinor(targetPlan, cadence);
          const start = pending.effectiveAt;
          const end = periodEndFor(start, cadence);
          invoices.push({
            id: newId("inv"),
            number: invoiceNumber({ ...state, invoices }, pending.effectiveAt),
            workspaceId: current.workspaceId,
            product: workspace.product,
            issuedAt: pending.effectiveAt,
            paidAt: pending.effectiveAt,
            status: "paid",
            currency: "ZAR",
            lines: [{ label: `${targetPlan.name} · ${cadence}`, amountMinor: price }],
            totalMinor: price,
            paymentMethodLabel: method.label,
            description: `${targetPlan.name} scheduled change`,
            periodStart: start,
            periodEnd: end,
            kind: "subscription",
          });
        }
      }
      subscriptions[index] = {
        ...current,
        planId: targetPlan.id,
        cadence,
        status: nextStatus,
        cycleStart: pending.effectiveAt,
        cycleEnd: cadence ? periodEndFor(pending.effectiveAt, cadence) : pending.effectiveAt,
        pendingChange: null,
        version: current.version + 1,
      };
      changed = true;
      current = subscriptions[index]!;
      continue;
    }

    // Trial ends: charge once or move to past_due without inventing an invoice.
    if (current.status === "trialing" && current.trialEndsAt !== null && current.trialEndsAt <= now) {
      const method = state.paymentMethods.find((item) => item.id === current.paymentMethodId);
      const declines =
        !method || method.kind === "declined" || state.injections.declineNextPayment;
      if (!declines && plan.monthly > 0) {
        const cadence = current.cadence ?? "monthly";
        const price = planPriceMinor(plan, cadence);
        const start = current.trialEndsAt;
        const end = periodEndFor(start, cadence);
        invoices.push({
          id: newId("inv"),
          number: invoiceNumber({ ...state, invoices }, now),
          workspaceId: current.workspaceId,
          product: workspace.product,
          issuedAt: now,
          paidAt: now,
          status: "paid",
          currency: "ZAR",
          lines: [{ label: `${plan.name} · ${cadence}`, amountMinor: price }],
          totalMinor: price,
          paymentMethodLabel: method.label,
          description: `${plan.name} after trial`,
          periodStart: start,
          periodEnd: end,
          kind: "subscription",
        });
        subscriptions[index] = {
          ...current,
          status: "active",
          trialEndsAt: null,
          cycleStart: start,
          cycleEnd: end,
          version: current.version + 1,
        };
      } else {
        const nextInjections = state.injections.declineNextPayment
          ? { ...state.injections, declineNextPayment: false }
          : state.injections;
        if (nextInjections !== state.injections) {
          state = { ...state, injections: nextInjections };
        }
        subscriptions[index] = {
          ...current,
          status: "past_due",
          trialEndsAt: null,
          version: current.version + 1,
        };
      }
      changed = true;
      continue;
    }

    // Active paid subscriptions renew when the period ends.
    if (
      current.status === "active" &&
      !current.pendingChange &&
      plan.monthly > 0 &&
      current.cycleEnd <= now
    ) {
      const method = state.paymentMethods.find((item) => item.id === current.paymentMethodId);
      const declines =
        !method || method.kind === "declined" || state.injections.declineNextPayment;
      if (declines) {
        const nextInjections = state.injections.declineNextPayment
          ? { ...state.injections, declineNextPayment: false }
          : state.injections;
        if (nextInjections !== state.injections) {
          state = { ...state, injections: nextInjections };
        }
        subscriptions[index] = {
          ...current,
          status: "past_due",
          version: current.version + 1,
        };
        changed = true;
        continue;
      }
      const cadence = current.cadence ?? "monthly";
      const price = planPriceMinor(plan, cadence);
      const period = renewalPeriod(current.cycleEnd, now, cadence);
      invoices.push({
        id: newId("inv"),
        number: invoiceNumber({ ...state, invoices }, now),
        workspaceId: current.workspaceId,
        product: workspace.product,
        issuedAt: now,
        paidAt: now,
        status: "paid",
        currency: "ZAR",
        lines: [{ label: `${plan.name} · ${cadence}`, amountMinor: price }],
        totalMinor: price,
        paymentMethodLabel: method.label,
        description: `${plan.name} renewal`,
        periodStart: period.start,
        periodEnd: period.end,
        kind: "subscription",
      });
      subscriptions[index] = {
        ...current,
        cycleStart: period.start,
        cycleEnd: period.end,
        version: current.version + 1,
      };
      changed = true;
    }
  }

  if (!changed) return state;
  void membershipTransfers;
  void accountsNext;
  return {
    ...state,
    accounts: accountsNext,
    ownershipTransfers: membershipTransfers,
    subscriptions,
    invoices,
    operations,
  };
}

// ---------------------------------------------------------------------------
// Lab helpers
// ---------------------------------------------------------------------------

export function advanceSimulationClock(state: SimState, milliseconds: number): SimState {
  if (!Number.isSafeInteger(milliseconds) || milliseconds < 0) {
    throw new RangeError("Invalid simulation interval");
  }
  const nextOffset = state.clockOffsetMs + milliseconds;
  const shifted = { ...state, clockOffsetMs: nextOffset };
  return resolveDueEvents(shifted, currentTime(shifted));
}

export function applySimulationInjection(
  state: SimState,
  patch: Partial<SimState["injections"]>,
): SimState {
  return { ...state, injections: { ...state.injections, ...patch } };
}

export function resetSimulationData(
  state: SimState,
  now: number,
): SimState {
  return {
    ...state,
    accounts: state.accounts.filter((account) => account.isFixture),
    workspaces: state.workspaces.filter((workspace) =>
      ["labs", "e2e", "personal-ari", "agency-studio"].includes(workspace.id),
    ),
    memberships: state.memberships.filter((membership) =>
      state.accounts.some((account) => account.id === membership.userId && account.isFixture),
    ),
    invitations: state.invitations,
    clients: state.clients.filter((client) => client.workspaceId === "agency-studio"),
    subscriptions: state.subscriptions.filter((subscription) =>
      ["labs", "e2e", "personal-ari", "agency-studio"].includes(subscription.workspaceId),
    ),
    paymentMethods: state.paymentMethods.filter((method) =>
      method.workspaceId === "labs" || method.workspaceId === "agency-studio",
    ),
    invoices: state.invoices,
    quotes: [],
    operations: [],
    upgradeRequests: [],
    ownershipTransfers: [],
    challenges: [],
    pendingSignup: null,
    clockOffsetMs: 0,
    injections: {
      declineNextPayment: false,
      delayedNextOperation: false,
      failNextAction: false,
      expireSessionOnNextLoad: false,
    },
    scenario: "baseline",
  };
}
