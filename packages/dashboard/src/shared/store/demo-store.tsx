import * as React from "react";
import { useLocation } from "react-router";

import { seedCampaigns, seedConversations, seedMessages, seedUser } from "@/shared/data/fixtures";
import type {
  Campaign,
  CampaignStatus,
  Conversation,
  ConversationStatus,
  Message,
  ProductId,
  User,
} from "@/shared/data/types";

import { agencyApi, type AgencyClientDto } from "@/shared/api";
import { useRealAuth, type RealAuthContextValue } from "@/shared/auth/real-auth";

import * as actions from "../simulation/actions";
import { initialsFor } from "../simulation/auth";
import { currentTime, usageFor } from "../simulation/billing";
import { getPlan, type Plan } from "../simulation/catalog";
import { createInitialSimState } from "../simulation/fixtures";
import { scenarioState } from "../simulation/scenarios";
import { permissions, type Membership, type Session, type Workspace } from "../simulation/identity";
import {
  evaluateEligibility,
  membershipFor,
  subscriptionForWorkspace,
  type EligibilityRequest,
} from "../simulation/eligibility";
import {
  loadSimState,
  resetSimState,
  saveSimState,
  SIM_STATE_KEY,
} from "../simulation/persistence";
import { resetWorkspaceRecords } from "../simulation/reset";
import {
  clearStoredSession,
  readStoredSessionRecord,
  SIM_SESSION_KEY,
  writeStoredSession,
} from "../simulation/session";
import { subscriptionFor } from "../simulation/subscription";
import type {
  Account,
  AgencyClientRecord,
  Injections,
  Invitation,
  Operation,
  PaymentMethod,
  PendingSignup,
  Quote,
  SimState,
  Subscription,
  UpgradeRequest,
  UsageSummary,
} from "../simulation/types";
import type { BillingProfile } from "../simulation/types";

const DAY = 86_400_000;
const SESSION_TTL_MS = 7 * DAY;

export type DemoState = {
  orgs: Workspace[];
  activeOrgId: string;
  user: User;
  campaigns: Campaign[];
  conversations: Conversation[];
  messages: Message[];
};

type RecordState = {
  campaigns: Campaign[];
  conversations: Conversation[];
  messages: Message[];
};

type DemoAction =
  | { type: "setActiveOrg"; orgId: string }
  | { type: "renameOrg"; id: string; name: string }
  | { type: "updateUser"; patch: Partial<User> }
  | { type: "createCampaign"; campaign: Campaign }
  | { type: "updateCampaign"; id: string; patch: Partial<Campaign> }
  | { type: "deleteCampaign"; id: string }
  | { type: "duplicateCampaign"; id: string; newId: string; now: string }
  | { type: "setCampaignStatus"; id: string; status: CampaignStatus }
  | { type: "markConversationRead"; id: string }
  | { type: "setConversationUnread"; id: string; unread: boolean }
  | { type: "toggleConversationStar"; id: string }
  | { type: "setConversationStatus"; id: string; status: ConversationStatus }
  | { type: "deleteConversation"; id: string }
  | { type: "addMessage"; message: Message; unreadDelta?: number }
  | { type: "updateMessage"; id: string; patch: Partial<Message> }
  | { type: "deleteMessage"; id: string }
  | { type: "reset"; orgId?: string };

function recordsReducer(state: RecordState, action: DemoAction): RecordState {
  switch (action.type) {
    case "createCampaign":
      return { ...state, campaigns: [action.campaign, ...state.campaigns] };
    case "updateCampaign":
      return {
        ...state,
        campaigns: state.campaigns.map((campaign) =>
          campaign.id === action.id ? { ...campaign, ...action.patch } : campaign,
        ),
      };
    case "deleteCampaign":
      return {
        ...state,
        campaigns: state.campaigns.filter((campaign) => campaign.id !== action.id),
      };
    case "duplicateCampaign": {
      const source = state.campaigns.find((campaign) => campaign.id === action.id);
      if (!source) return state;
      const copy: Campaign = {
        ...source,
        id: action.newId,
        name: `${source.name} copy`,
        status: "DRAFT",
        scheduledAt: null,
        launchedAt: null,
        completedAt: null,
        totalRecipients: source.totalRecipients,
        sentCount: 0,
        deliveredCount: 0,
        failedCount: 0,
        blockedCount: 0,
        unsubscribedCount: 0,
        createdAt: action.now,
      };
      return { ...state, campaigns: [copy, ...state.campaigns] };
    }
    case "setCampaignStatus":
      return {
        ...state,
        campaigns: state.campaigns.map((campaign) =>
          campaign.id === action.id
            ? {
                ...campaign,
                status: action.status,
                launchedAt:
                  action.status === "SENDING" && !campaign.launchedAt
                    ? new Date().toISOString()
                    : campaign.launchedAt,
                completedAt:
                  action.status === "COMPLETED" ? new Date().toISOString() : null,
              }
            : campaign,
        ),
      };
    case "markConversationRead":
      return {
        ...state,
        conversations: state.conversations.map((conversation) =>
          conversation.id === action.id ? { ...conversation, unreadCount: 0 } : conversation,
        ),
      };
    case "setConversationUnread":
      return {
        ...state,
        conversations: state.conversations.map((conversation) =>
          conversation.id === action.id
            ? {
                ...conversation,
                unreadCount: action.unread ? Math.max(1, conversation.unreadCount) : 0,
              }
            : conversation,
        ),
      };
    case "toggleConversationStar":
      return {
        ...state,
        conversations: state.conversations.map((conversation) =>
          conversation.id === action.id
            ? { ...conversation, starred: !conversation.starred }
            : conversation,
        ),
      };
    case "setConversationStatus":
      return {
        ...state,
        conversations: state.conversations.map((conversation) =>
          conversation.id === action.id ? { ...conversation, status: action.status } : conversation,
        ),
      };
    case "deleteConversation":
      return {
        ...state,
        conversations: state.conversations.filter(
          (conversation) => conversation.id !== action.id,
        ),
        messages: state.messages.filter((message) => message.conversationId !== action.id),
      };
    case "addMessage":
      return {
        ...state,
        messages: [...state.messages, action.message],
        conversations: state.conversations.map((conversation) =>
          conversation.id === action.message.conversationId
            ? {
                ...conversation,
                lastMessageAt: action.message.timestamp,
                unreadCount: Math.max(0, conversation.unreadCount + (action.unreadDelta ?? 0)),
              }
            : conversation,
        ),
      };
    case "updateMessage":
      return {
        ...state,
        messages: state.messages.map((message) =>
          message.id === action.id ? { ...message, ...action.patch } : message,
        ),
      };
    case "deleteMessage":
      return {
        ...state,
        messages: state.messages.filter((message) => message.id !== action.id),
      };
    case "reset": {
      const orgId = action.orgId ?? "labs";
      const demoState = { ...state, orgs: [], activeOrgId: orgId, user: seedUser };
      return { ...state, ...resetWorkspaceRecords(demoState, orgId) };
    }
    default:
      return state;
  }
}

type SessionRecord = {
  userId: string | null;
  expiresAt: number | null;
  expired: boolean;
};

function resolveSessionRecord(record: SessionRecord, sim: SimState): SessionRecord {
  if (!record.userId) {
    return { userId: null, expiresAt: null, expired: record.expired };
  }
  const account = sim.accounts.find((item) => item.id === record.userId);
  if (!account) return { userId: null, expiresAt: null, expired: false };
  if (record.expiresAt !== null && record.expiresAt <= currentTime(sim)) {
    return { userId: null, expiresAt: record.expiresAt, expired: true };
  }
  return record;
}

function readInitialSessionRecord(sim: SimState): SessionRecord {
  if (sim.injections.expireSessionOnNextLoad) {
    return { userId: null, expiresAt: null, expired: true };
  }
  const stored = readStoredSessionRecord();
  if (!stored) return { userId: null, expiresAt: null, expired: false };
  return resolveSessionRecord(
    { userId: stored.userId, expiresAt: stored.expiresAt, expired: false },
    sim,
  );
}

function readSelection(key: string | null): string | null {
  if (!key) return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeSelection(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Selection remains in memory for this session.
  }
}

function clearSelectionKeys() {
  try {
    for (const key of Object.keys(window.localStorage)) {
      if (
        key.startsWith("kasitek:selection:v1:") ||
        key.startsWith("kasitek:sim-draft:")
      ) {
        window.localStorage.removeItem(key);
      }
    }
    for (const key of Object.keys(window.sessionStorage)) {
      if (key.startsWith("kasitek:sim-draft:")) window.sessionStorage.removeItem(key);
    }
  } catch {
    // Ignore blocked storage.
  }
}

function accessibleWorkspacesFor(sim: SimState, accountId: string, product: ProductId) {
  return sim.workspaces.filter((workspace) => {
    if (workspace.product !== product) return false;
    const membership = membershipFor(sim, accountId, workspace.id);
    if (!membership) return false;
    if (membership.role === "reviewer") return false;
    if (workspace.kind === "personal" && membership.role !== "owner") return false;
    return true;
  });
}

function mapAgencyClientStatus(status: string): AgencyClientRecord["status"] {
  const normalized = status.toLowerCase();
  if (normalized === "paused" || normalized === "archived" || normalized === "inactive") {
    return "paused";
  }
  if (normalized === "invited" || normalized === "onboarding" || normalized === "pending") {
    return "onboarding";
  }
  return "active";
}

function applyRealOverlay(
  state: SimState,
  auth: RealAuthContextValue,
  fetchedAgencyClients: AgencyClientDto[] = [],
): SimState {
  if (auth.mode !== "real") return state;
  const base: SimState = {
    ...state,
    accounts: [],
    workspaces: [],
    memberships: [],
    invitations: [],
    clients: [],
    subscriptions: [],
    paymentMethods: [],
    invoices: [],
    quotes: [],
    operations: [],
    upgradeRequests: [],
    ownershipTransfers: [],
    challenges: [],
    pendingSignup: null,
  };
  if (!auth.user) return base;
  const user = auth.user;
  const now = currentTime(state);
  const account: Account = {
    id: user.id,
    name: user.name,
    initials: initialsFor(user.name, user.email),
    email: user.email,
    image: user.image,
    emailVerified: true,
    passwordHash: null,
    createdAt: user.createdAt ? Date.parse(user.createdAt) || now : now,
    lastActiveAt: null,
    isFixture: false,
  };
  const product: ProductId = auth.product === "agency" ? "agency" : "growth";
  const realWorkspaces: Workspace[] = auth.workspaces.map((workspace) => ({
    id: workspace.id,
    name: workspace.name,
    logo: workspace.logo,
    initials: initialsFor(workspace.name, "workspace@localhost"),
    product,
    kind: "organization",
    ownerId: workspace.ownerId ?? undefined,
    timezone: workspace.timezone || "Africa/Johannesburg",
    currency: "ZAR",
    createdAt: workspace.createdAt ? Date.parse(workspace.createdAt) || now : now,
    contactsCount: 0,
    sendsCount: 0,
  }));
  const realMemberships: Membership[] = auth.workspaces.map((workspace) => ({
    id: `mem_${user.id}_${workspace.id}${workspace.clientId ? `_${workspace.clientId}` : ""}`,
    userId: user.id,
    workspaceId: workspace.id,
    role: workspace.role,
    ...(workspace.clientId ? { clientId: workspace.clientId } : {}),
    joinedAt: now,
  }));
  const realClients: AgencyClientRecord[] =
    product === "agency" && user.audience === "tenant" && fetchedAgencyClients.length > 0
      ? fetchedAgencyClients.map((client) => ({
          id: client.id,
          workspaceId: auth.activeWorkspaceId || auth.workspaces[0]?.id || "agency-studio",
          product: "agency" as const,
          name: client.name,
          initials: initialsFor(client.name, `${client.slug}@client.local`),
          website: "",
          contactName: client.name,
          contactEmail: "",
          status: mapAgencyClientStatus(client.status),
          lastActivity: client.updated_at ? new Date(client.updated_at).toLocaleDateString() : "Today",
          createdAt: client.created_at ? Date.parse(client.created_at) || now : now,
          timezone: "Africa/Johannesburg",
        }))
      : auth.workspaces.flatMap((workspace) =>
          product === "agency" && workspace.clientId
            ? [
                {
                  id: workspace.clientId,
                  workspaceId: workspace.id,
                  product: "agency" as const,
                  name: user.tenantClientName || workspace.name,
                  initials: initialsFor(user.tenantClientName || workspace.name, user.email),
                  website: "",
                  contactName: user.name,
                  contactEmail: user.email,
                  status: "active" as const,
                  lastActivity: "Today",
                  createdAt: now,
                  timezone: workspace.timezone,
                },
              ]
            : [],
        );
  const subscriptions: Subscription[] = realWorkspaces.map((workspace) => ({
    id: `sub_${workspace.id}`,
    workspaceId: workspace.id,
    product: workspace.product,
    planId: workspace.product === "agency" ? "studio" : "starter",
    cadence: null,
    status: "active",
    cycleStart: now - 15 * DAY,
    cycleEnd: now + 15 * DAY,
    pendingChange: null,
    paymentMethodId: null,
    billingProfile: null,
    trialEndsAt: null,
    version: 1,
    createdAt: now,
  }));
  return {
    ...base,
    accounts: [account],
    workspaces: realWorkspaces,
    memberships: realMemberships,
    clients: realClients,
    subscriptions,
  };
}

function placeholderWorkspace(product: ProductId): Workspace {
  return {
    id: `real-${product}-none`,
    name: "Workspace",
    logo: null,
    initials: "W",
    product,
    kind: "organization",
    timezone: "Africa/Johannesburg",
    currency: "ZAR",
    createdAt: 0,
  };
}

export type DemoStoreValue = {
  state: DemoState;
  dispatch: React.Dispatch<DemoAction>;
  reset: () => void;
  activeOrg: Workspace;
  session: Session;
  enterDemo: () => void;
  enterDemoAs: (userId: string | null) => void;
  signOut: () => void | Promise<void>;
  subscription: ReturnType<typeof subscriptionFor>;
  orgCampaigns: Campaign[];
  orgConversations: Conversation[];
  unreadCount: number;

  // Simulation state and derived selectors
  sim: SimState;
  now: number;
  account: Account | null;
  activeProduct: ProductId;
  activeMembership: Membership | undefined;
  activePermissions: ReturnType<typeof permissions>;
  activeSubscription: Subscription | undefined;
  activePlan: Plan | undefined;
  activeUsage: UsageSummary;
  activeWorkspaces: Workspace[];
  activeInvitations: Invitation[];
  activeMembers: Array<{ account: Account; membership: Membership }>;
  activeRequests: UpgradeRequest[];
  activeClients: AgencyClientRecord[];
  pendingSignup: PendingSignup | null;
  clearPendingSignup: () => void;
  storageProblem: string | null;
  recoverStorage: () => void;
  setActiveWorkspace: (workspaceId: string) => boolean;
  accountById: (id: string) => Account | undefined;
  subscriptionForWorkspace: (workspaceId: string) => Subscription | undefined;
  planFor: (planId: string, product?: ProductId) => Plan | undefined;
  usageFor: (workspaceId: string) => UsageSummary;
  clientsFor: (workspaceId: string) => AgencyClientRecord[];
  membersFor: (workspaceId: string) => Array<{ account: Account; membership: Membership }>;
  invitationsFor: (workspaceId: string) => Invitation[];
  requestsFor: (workspaceId: string) => UpgradeRequest[];
  evaluate: (request: EligibilityRequest) => ReturnType<typeof evaluateEligibility>;
  quoteById: (quoteId: string | null | undefined) => Quote | undefined;
  operationById: (operationId: string) => Operation | undefined;

  // Account actions
  signUp: (input: actions.SignUpInput) => ReturnType<typeof actions.signUp>;
  resendVerification: (email: string) => ReturnType<typeof actions.resendVerification>;
  verifyEmail: (token: string) => ReturnType<typeof actions.verifyEmail>;
  signIn: (email: string, password: string) => ReturnType<typeof actions.signIn>;
  requestPasswordReset: (email: string) => ReturnType<typeof actions.requestPasswordReset>;
  resetPassword: (token: string, password: string) => ReturnType<typeof actions.resetPassword>;
  changePassword: (
    currentPassword: string,
    nextPassword: string,
  ) => ReturnType<typeof actions.changePassword>;
  updateAccountProfile: (
    input: { name?: string; email?: string; image?: string | null },
  ) => ReturnType<typeof actions.updateAccountProfile>;

  // Workspace, team, invitations, clients and requests
  createPersonalWorkspace: (
    input: { name?: string; timezone?: string },
  ) => ReturnType<typeof actions.createPersonalWorkspace>;
  createOrganizationWorkspace: (
    input: {
      product: "growth" | "agency";
      name: string;
      timezone?: string;
      currency?: string;
      industry?: string;
      logo?: string | null;
    },
  ) => ReturnType<typeof actions.createOrganizationWorkspace>;
  convertWorkspace: (
    workspaceId: string,
    organizationName?: string,
  ) => ReturnType<typeof actions.convertPersonalWorkspace>;
  updateWorkspace: (
    workspaceId: string,
    patch: Partial<Pick<Workspace, "name" | "logo" | "timezone" | "currency" | "industry" | "initials">>,
  ) => ReturnType<typeof actions.updateWorkspace>;
  inviteMember: (
    workspaceId: string,
    input: { email: string; role: Invitation["role"]; clientId?: string },
  ) => ReturnType<typeof actions.inviteMember>;
  resendInvitation: (invitationId: string) => ReturnType<typeof actions.resendInvitation>;
  revokeInvitation: (invitationId: string) => ReturnType<typeof actions.revokeInvitation>;
  acceptInvitation: (invitationId: string) => ReturnType<typeof actions.acceptInvitation>;
  declineInvitation: (invitationId: string) => ReturnType<typeof actions.declineInvitation>;
  removeMember: (workspaceId: string, targetUserId: string) => ReturnType<typeof actions.removeMember>;
  changeMemberRole: (
    workspaceId: string,
    targetUserId: string,
    role: Membership["role"],
  ) => ReturnType<typeof actions.changeMemberRole>;
  requestOwnershipTransfer: (
    workspaceId: string,
    targetUserId: string,
  ) => ReturnType<typeof actions.requestOwnershipTransfer>;
  respondOwnershipTransfer: (
    transferId: string,
    accept: boolean,
  ) => ReturnType<typeof actions.respondOwnershipTransfer>;
  cancelOwnershipTransfer: (transferId: string) => ReturnType<typeof actions.cancelOwnershipTransfer>;
  addAgencyClient: (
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
  ) => ReturnType<typeof actions.addAgencyClient>;
  updateAgencyClient: (
    workspaceId: string,
    clientId: string,
    patch: { timezone?: string },
  ) => ReturnType<typeof actions.updateAgencyClient>;
  createUpgradeRequest: (
    workspaceId: string,
    targetPlanId: string,
    targetCadence: "monthly" | "annual",
    reason: string,
  ) => ReturnType<typeof actions.createUpgradeRequest>;
  resolveUpgradeRequest: (
    requestId: string,
    decision: "approved" | "declined",
    note?: string,
  ) => ReturnType<typeof actions.resolveUpgradeRequest>;

  // Billing actions
  addPaymentMethod: (
    workspaceId: string,
    kind: PaymentMethod["kind"],
  ) => ReturnType<typeof actions.addPaymentMethod>;
  updateQuote: (
    quoteId: string,
    patch: { paymentMethodId?: string | null; billingProfile?: BillingProfile | null },
  ) => ReturnType<typeof actions.updateQuote>;
  updateBillingProfile: (
    workspaceId: string,
    profile: BillingProfile,
  ) => ReturnType<typeof actions.updateBillingProfile>;
  createPlanQuote: (
    workspaceId: string,
    targetPlanId: string,
    targetCadence: "monthly" | "annual" | null,
  ) => ReturnType<typeof actions.createPlanQuote>;
  createCancelPlanQuote: (workspaceId: string) => ReturnType<typeof actions.createCancelPlanQuote>;
  confirmCheckout: (quoteId: string) => ReturnType<typeof actions.confirmCheckout>;
  checkOperationStatus: (operationId: string) => ReturnType<typeof actions.checkOperationStatus>;
  undoPendingChange: (workspaceId: string) => ReturnType<typeof actions.undoPendingChange>;
  updateWorkspacePaymentMethod: (
    workspaceId: string,
    methodId: string,
  ) => ReturnType<typeof actions.updateWorkspacePaymentMethod>;
  retryRenewal: (workspaceId: string) => ReturnType<typeof actions.retryRenewal>;

  // Lab controls
  advanceTime: (milliseconds: number) => void;
  applyInjection: (patch: Partial<Injections>) => void;
  resetSimulation: () => void;
  applyScenario: (scenarioId: string) => string | undefined;
  setClockOffset: (offsetMs: number) => void;
};

const DemoStoreContext = React.createContext<DemoStoreValue | null>(null);

export function DemoStoreProvider({ children }: { children: React.ReactNode }) {
  const { pathname } = useLocation();
  const realAuth = useRealAuth();
  const isReal = realAuth.mode === "real";
  const isAgencyPath = pathname === "/agency" || pathname.startsWith("/agency/");
  const activeProduct: ProductId = isReal
    ? realAuth.product === "agency"
      ? "agency"
      : "growth"
    : isAgencyPath
      ? "agency"
      : "growth";
  const realUser = realAuth.user;
  const realUserId = realUser?.id ?? null;

  const loadedRef = React.useRef<ReturnType<typeof loadSimState> | null>(null);
  if (!loadedRef.current) {
    loadedRef.current = isReal
      ? { state: createInitialSimState(), problem: null }
      : loadSimState();
  }
  const [simState, setSim] = React.useState<SimState>(loadedRef.current.state);
  const [realAgencyClients, setRealAgencyClients] = React.useState<AgencyClientDto[]>([]);
  const realAudience = realAuth.user?.audience ?? null;
  const realActiveWorkspaceId = realAuth.activeWorkspaceId;
  React.useEffect(() => {
    if (!isReal || realAuth.product !== "agency" || realAudience !== "tenant" || !realActiveWorkspaceId) {
      setRealAgencyClients([]);
      return;
    }
    const controller = new AbortController();
    void agencyApi.clients
      .list(controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) setRealAgencyClients(res.clients ?? []);
      })
      .catch(() => {
        if (!controller.signal.aborted) setRealAgencyClients([]);
      });
    return () => controller.abort();
  }, [isReal, realAuth.product, realAudience, realActiveWorkspaceId]);
  const sim = React.useMemo(
    () => (isReal ? applyRealOverlay(simState, realAuth, realAgencyClients) : simState),
    [isReal, realAuth, realAgencyClients, simState],
  );
  const simRef = React.useRef(sim);
  React.useEffect(() => {
    simRef.current = sim;
  }, [sim]);
  const [storageProblem, setStorageProblem] = React.useState<string | null>(() => {
    if (isReal) return null;
    if (loadedRef.current?.problem === "corrupt") {
      return "Saved demo data couldn’t be read. Reset it to continue.";
    }
    if (loadedRef.current?.problem === "version") {
      return "This demo data is out of date. Reset it to continue.";
    }
    if (loadedRef.current?.problem === "storage") {
      return "Local storage is unavailable. Demo changes stay in this session.";
    }
    return null;
  });
  const [sessionRecord, setSessionRecord] = React.useState<SessionRecord>(() =>
    isReal
      ? { userId: null, expiresAt: null, expired: false }
      : readInitialSessionRecord(loadedRef.current!.state),
  );
  const sessionRecordRef = React.useRef(sessionRecord);
  const [records, recordDispatch] = React.useReducer(recordsReducer, {
    campaigns: [...seedCampaigns],
    conversations: [...seedConversations],
    messages: [...seedMessages],
  });
  const recordsRef = React.useRef(records);
  recordsRef.current = records;
  const [selectionByKey, setSelectionByKey] = React.useState<Record<string, string>>({});
  const [realSelection, setRealSelection] = React.useState<string | null>(null);
  React.useEffect(() => {
    setRealSelection(null);
  }, [realUserId, activeProduct]);

  const commit = React.useCallback(
    <T extends { state: SimState }>(result: T): T => {
      if (result.state !== simRef.current) {
        simRef.current = result.state;
        setSim(result.state);
        if (isReal) return result;
        const saved = saveSimState(result.state);
        if (!saved) {
          setStorageProblem(
            "Local demo storage is unavailable. Changes stay in this session until storage returns.",
          );
        } else {
          setStorageProblem((current) =>
            current?.startsWith("Local demo storage") || current?.startsWith("Saving demo")
              ? null
              : current,
          );
        }
        const currentSession = sessionRecordRef.current;
        if (
          currentSession.userId &&
          currentSession.expiresAt !== null &&
          currentSession.expiresAt <= currentTime(result.state)
        ) {
          clearStoredSession();
          const expired: SessionRecord = { userId: null, expiresAt: null, expired: true };
          sessionRecordRef.current = expired;
          setSessionRecord(expired);
        }
      }
      return result;
    },
    [isReal],
  );

  const establishSession = React.useCallback(
    (userId: string, expiresAt: number | null) => {
      if (isReal) return;
      writeStoredSession(userId, expiresAt);
      const next: SessionRecord = { userId, expiresAt, expired: false };
      sessionRecordRef.current = next;
      setSessionRecord(next);
    },
    [isReal],
  );

  React.useEffect(() => {
    if (isReal) return;
    const onStorage = (event: StorageEvent) => {
      if (event.key === SIM_STATE_KEY || event.key === null) {
        const loaded = loadSimState();
        if (!loaded.problem) {
          simRef.current = loaded.state;
          setSim(loaded.state);
        }
      }
      if (event.key === SIM_SESSION_KEY || event.key === null) {
        const stored = readStoredSessionRecord();
        const next = stored
          ? resolveSessionRecord(
              { userId: stored.userId, expiresAt: stored.expiresAt, expired: false },
              simRef.current,
            )
          : { userId: null, expiresAt: null, expired: false };
        sessionRecordRef.current = next;
        setSessionRecord(next);
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [isReal]);

  // Persist the initial fixture snapshot so other tabs and reloads share one state record.
  React.useEffect(() => {
    if (isReal) return;
    if (loadedRef.current?.problem) return;
    try {
      if (!window.localStorage.getItem(SIM_STATE_KEY)) saveSimState(simRef.current);
    } catch {
      // Storage may be blocked; the in-memory fixture still works.
    }
  }, [isReal]);

  // Resolve due subscription events whenever the app restores or the clock advances.
  React.useEffect(() => {
    if (isReal) return;
    if (simRef.current.injections.expireSessionOnNextLoad) {
      clearStoredSession();
      const expired: SessionRecord = { userId: null, expiresAt: null, expired: true };
      sessionRecordRef.current = expired;
      setSessionRecord(expired);
      const cleared: SimState = {
        ...simRef.current,
        injections: { ...simRef.current.injections, expireSessionOnNextLoad: false },
      };
      simRef.current = cleared;
      setSim(cleared);
      saveSimState(cleared);
    }
    const due = actions.resolveDueEvents(simRef.current, currentTime(simRef.current));
    if (due !== simRef.current) commit({ state: due });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const realAccount =
    isReal && realUserId
      ? sim.accounts.find((item) => item.id === realUserId) ?? null
      : null;
  const account = isReal
    ? realAccount
    : sessionRecord.userId
      ? sim.accounts.find((item) => item.id === sessionRecord.userId) ?? null
      : null;
  const session: Session = isReal
    ? realAuth.unverified
      ? { status: "unverified" }
      : account
        ? { status: "signed-in", user: account }
        : { status: "signed-out" }
    : sessionRecord.expired
      ? { status: "expired" }
      : account
        ? { status: "signed-in", user: account }
        : sessionRecord.userId
          ? { status: "unverified" }
          : { status: "signed-out" };

  const activeWorkspaces = account
    ? accessibleWorkspacesFor(sim, account.id, activeProduct)
    : [];
  const selectionKey =
    !isReal && account && session.status === "signed-in"
      ? `kasitek:selection:v1:${activeProduct}:${account.id}`
      : null;
  const savedSelection = isReal
    ? (realSelection ?? realAuth.activeWorkspaceId)
    : selectionKey
      ? (selectionByKey[selectionKey] ?? readSelection(selectionKey))
      : null;
  const activeOrg = isReal
    ? activeWorkspaces.find((workspace) => workspace.id === savedSelection) ??
      activeWorkspaces.find((workspace) => workspace.id === realAuth.activeWorkspaceId) ??
      sim.workspaces.find((workspace) => workspace.id === realAuth.activeWorkspaceId) ??
      activeWorkspaces[0] ??
      placeholderWorkspace(activeProduct)
    : activeWorkspaces.find((workspace) => workspace.id === savedSelection) ??
      activeWorkspaces[0] ??
      sim.workspaces.find((workspace) => workspace.product === activeProduct) ??
      sim.workspaces[0]!;
  const activeOrgId = activeOrg?.id ?? "labs";

  const selectWorkspace = React.useCallback(
    (workspaceId: string) => {
      const currentSim = simRef.current;
      const currentAccountId = isReal ? realUserId : sessionRecordRef.current.userId;
      if (!currentAccountId) return false;
      const workspace = currentSim.workspaces.find((item) => item.id === workspaceId);
      if (!workspace) return false;
      const membership = membershipFor(currentSim, currentAccountId, workspaceId);
      if (!membership) return false;
      if (membership.role === "reviewer") return false;
      if (workspace.kind === "personal" && membership.role !== "owner") return false;
      if (isReal) {
        setRealSelection(workspaceId);
        if (realAuth.product === "growth") {
          void realAuth.growthSetActiveWorkspace(workspaceId).then((ok) => {
            if (!ok) setRealSelection(null);
          });
        } else if (realAuth.product === "agency") {
          void realAuth.agencySetActiveWorkspace(workspaceId).then((ok) => {
            if (!ok) setRealSelection(null);
          });
        }
        return true;
      }
      const key = `kasitek:selection:v1:${workspace.product}:${currentAccountId}`;
      writeSelection(key, workspaceId);
      setSelectionByKey((current) => ({ ...current, [key]: workspaceId }));
      return true;
    },
    [isReal, realAuth, realUserId],
  );

  const enterDemoAs = React.useCallback(
    (userId: string | null) => {
      if (isReal) return;
      if (!userId) {
        clearStoredSession();
        const next: SessionRecord = { userId: null, expiresAt: null, expired: false };
        sessionRecordRef.current = next;
        setSessionRecord(next);
        return;
      }
      const target = findAccountInSim(simRef.current, userId);
      if (!target) return;
      writeStoredSession(target.id, null);
      const next: SessionRecord = { userId: target.id, expiresAt: null, expired: false };
      sessionRecordRef.current = next;
      setSessionRecord(next);
    },
    [isReal],
  );

  const enterDemo = React.useCallback(() => {
    if (isReal) return;
    enterDemoAs(seedUser.id);
  }, [enterDemoAs, isReal]);

  const signOut = React.useCallback((): void | Promise<void> => {
    if (isReal) {
      setRealSelection(null);
      return realAuth.logout();
    }
    clearStoredSession();
    clearSelectionKeys();
    setSelectionByKey({});
    const next: SessionRecord = { userId: null, expiresAt: null, expired: false };
    sessionRecordRef.current = next;
    setSessionRecord(next);
    const state = simRef.current;
    const now = currentTime(state);
    const hasPendingChallenges = state.challenges.some((challenge) => challenge.usedAt === null);
    if (hasPendingChallenges || state.pendingSignup) {
      const cleared: SimState = {
        ...state,
        challenges: state.challenges.map((challenge) =>
          challenge.usedAt === null ? { ...challenge, usedAt: now } : challenge,
        ),
        pendingSignup: null,
      };
      simRef.current = cleared;
      setSim(cleared);
      saveSimState(cleared);
    }
  }, [isReal, realAuth]);

  const reset = React.useCallback(() => {
    recordDispatch({ type: "reset", orgId: activeOrgId });
  }, [activeOrgId]);

  const dispatch = React.useCallback(
    (action: DemoAction) => {
      if (action.type === "setActiveOrg") {
        selectWorkspace(action.orgId);
        return;
      }
      if (action.type === "renameOrg") {
        const actorId = isReal ? realUserId : sessionRecordRef.current.userId;
        if (!actorId) return;
        commit(actions.updateWorkspace(simRef.current, actorId, action.id, { name: action.name }));
        return;
      }
      if (action.type === "updateUser") {
        const actorId = isReal ? realUserId : sessionRecordRef.current.userId;
        if (!actorId) return;
        const patch = action.patch as Partial<User> & { image?: string | null };
        commit(
          actions.updateAccountProfile(
            simRef.current,
            actorId,
            {
              name: patch.name,
              email: patch.email,
              image: patch.image,
            },
            currentTime(simRef.current),
          ),
        );
        return;
      }
      recordDispatch(action);
    },
    [commit, isReal, realUserId, selectWorkspace],
  );

  const run = React.useCallback(
    <T extends { state: SimState }>(fn: (state: SimState, now: number) => T): T => {
      const state = simRef.current;
      const result = fn(state, currentTime(state));
      return commit(result);
    },
    [commit],
  );

  const requireActor = React.useCallback(
    () => (isReal ? realUserId : sessionRecordRef.current.userId),
    [isReal, realUserId],
  );

  const value = React.useMemo<DemoStoreValue>(() => {
    const now = currentTime(sim);
    const activeMembership = account ? membershipFor(sim, account.id, activeOrgId) : undefined;
    const activeSubscription = subscriptionForWorkspace(sim, activeOrgId);
    const activePlan = activeSubscription
      ? getPlan(activeSubscription.product, activeSubscription.planId)
      : undefined;
    const activeUsage = usageFor(sim, activeOrgId);
    const activePermissions = permissions(activeMembership);
    const activeInvitations = sim.invitations.filter(
      (invitation) => invitation.workspaceId === activeOrgId,
    );
    const activeMembers = sim.memberships
      .filter((membership) => membership.workspaceId === activeOrgId)
      .map((membership) => {
        const memberAccount = sim.accounts.find((item) => item.id === membership.userId);
        return memberAccount ? { account: memberAccount, membership } : null;
      })
      .filter((entry): entry is { account: Account; membership: Membership } => entry !== null);
    const activeRequests = sim.upgradeRequests.filter(
      (request) => request.workspaceId === activeOrgId,
    );
    const activeClients = sim.clients.filter((client) => client.workspaceId === activeOrgId);
    const orgCampaigns = records.campaigns.filter((campaign) => campaign.orgId === activeOrgId);
    const orgConversations = records.conversations.filter(
      (conversation) => conversation.orgId === activeOrgId,
    );
    const demoState: DemoState = {
      orgs: activeWorkspaces,
      activeOrgId,
      user: account ?? seedUser,
      campaigns: records.campaigns,
      conversations: records.conversations,
      messages: records.messages,
    };
    const legacyPayer = activeOrg;

    return {
      state: demoState,
      dispatch,
      reset,
      activeOrg,
      session,
      enterDemo,
      enterDemoAs,
      signOut,
      subscription: legacyPayer && subscriptionFor(session, legacyPayer, now),
      orgCampaigns,
      orgConversations,
      unreadCount: orgConversations.reduce(
        (total, conversation) => total + conversation.unreadCount,
        0,
      ),

      sim,
      now,
      account,
      activeProduct,
      activeMembership,
      activePermissions,
      activeSubscription,
      activePlan,
      activeUsage,
      activeWorkspaces,
      activeInvitations,
      activeMembers,
      activeRequests,
      activeClients,
      pendingSignup: isReal ? null : sim.pendingSignup,
      clearPendingSignup: () => {
        if (isReal) return;
        run((state) => ({ state: actions.clearPendingSignup(state) }));
      },
      storageProblem,
      recoverStorage: () => {
        if (isReal) return;
        const next = resetSimState(undefined, Date.parse("2026-12-07T10:45:00+02:00"));
        simRef.current = next;
        setSim(next);
        setStorageProblem(null);
        const resolved = resolveSessionRecord(sessionRecordRef.current, next);
        sessionRecordRef.current = resolved;
        setSessionRecord(resolved);
      },
      setActiveWorkspace: selectWorkspace,
      accountById: (id: string) => sim.accounts.find((item) => item.id === id),
      subscriptionForWorkspace: (workspaceId: string) => subscriptionForWorkspace(sim, workspaceId),
      planFor: (planId: string, product: ProductId = activeProduct) => getPlan(product, planId),
      usageFor: (workspaceId: string) => usageFor(sim, workspaceId),
      clientsFor: (workspaceId: string) =>
        sim.clients.filter((client) => client.workspaceId === workspaceId),
      membersFor: (workspaceId: string) =>
        sim.memberships
          .filter((membership) => membership.workspaceId === workspaceId)
          .map((membership) => {
            const memberAccount = sim.accounts.find((item) => item.id === membership.userId);
            return memberAccount ? { account: memberAccount, membership } : null;
          })
          .filter((entry): entry is { account: Account; membership: Membership } => entry !== null),
      invitationsFor: (workspaceId: string) =>
        sim.invitations.filter((invitation) => invitation.workspaceId === workspaceId),
      requestsFor: (workspaceId: string) =>
        sim.upgradeRequests.filter((request) => request.workspaceId === workspaceId),
      evaluate: (request: EligibilityRequest) => evaluateEligibility(sim, request, now),
      quoteById: (quoteId: string | null | undefined) =>
        quoteId ? sim.quotes.find((quote) => quote.id === quoteId) : undefined,
      operationById: (operationId: string) =>
        sim.operations.find((operation) => operation.id === operationId) as Operation,

      signUp: (input) => run((state, time) => actions.signUp(state, input, time)),
      resendVerification: (email) =>
        run((state, time) => actions.resendVerification(state, email, time)),
      verifyEmail: (token) => {
        const result = run((state, time) => actions.verifyEmail(state, token, time));
        if (result.userId && !result.error) {
          establishSession(result.userId, currentTime(simRef.current) + SESSION_TTL_MS);
        }
        return result;
      },
      signIn: (email, password) => {
        const result = run((state, time) => actions.signIn(state, email, password, time));
        if (result.userId && !result.error) {
          establishSession(result.userId, currentTime(simRef.current) + SESSION_TTL_MS);
        }
        return result;
      },
      requestPasswordReset: (email) =>
        run((state, time) => actions.requestPasswordReset(state, email, time)),
      resetPassword: (token, password) => {
        const result = run((state, time) => actions.resetPassword(state, token, password, time));
        if (result.userId && !result.error) {
          if (sessionRecordRef.current.userId === result.userId) signOut();
        }
        return result;
      },
      changePassword: (currentPassword, nextPassword) => {
        const actorId = requireActor();
        if (!actorId) return { state: simRef.current, error: "permission" };
        return run((state) => actions.changePassword(state, actorId, currentPassword, nextPassword));
      },
      updateAccountProfile: (input) => {
        const actorId = requireActor();
        if (!actorId) return { state: simRef.current, error: "permission" };
        return run((state, time) => actions.updateAccountProfile(state, actorId, input, time));
      },

      createPersonalWorkspace: (input) => {
        const actorId = requireActor();
        if (!actorId) return { state: simRef.current, error: "permission" };
        const result = run((state, time) =>
          actions.createPersonalWorkspace(state, actorId, input, time),
        );
        if (result.workspace) selectWorkspace(result.workspace.id);
        return result;
      },
      createOrganizationWorkspace: (input) => {
        const actorId = requireActor();
        if (!actorId) return { state: simRef.current, error: "permission" };
        const result = run((state, time) =>
          actions.createOrganizationWorkspace(state, actorId, input, time),
        );
        if (result.workspace) selectWorkspace(result.workspace.id);
        return result;
      },
      convertWorkspace: (workspaceId, organizationName) => {
        const actorId = requireActor();
        if (!actorId) return { state: simRef.current, error: "permission" };
        return run((state, time) =>
          actions.convertPersonalWorkspace(state, actorId, workspaceId, organizationName, time),
        );
      },
      updateWorkspace: (workspaceId, patch) => {
        const actorId = requireActor();
        if (!actorId) return { state: simRef.current, error: "permission" };
        return run((state) => actions.updateWorkspace(state, actorId, workspaceId, patch));
      },
      inviteMember: (workspaceId, input) => {
        const actorId = requireActor();
        if (!actorId) return { state: simRef.current, error: "permission" };
        return run((state, time) =>
          actions.inviteMember(state, actorId, workspaceId, input, time),
        );
      },
      resendInvitation: (invitationId) => {
        const actorId = requireActor();
        if (!actorId) return { state: simRef.current, error: "permission" };
        return run((state, time) =>
          actions.resendInvitation(state, actorId, invitationId, time),
        );
      },
      revokeInvitation: (invitationId) => {
        const actorId = requireActor();
        if (!actorId) return { state: simRef.current, error: "permission" };
        return run((state, time) =>
          actions.revokeInvitation(state, actorId, invitationId, time),
        );
      },
      acceptInvitation: (invitationId) => {
        const actorId = requireActor();
        if (!actorId) return { state: simRef.current, error: "permission" };
        const result = run((state, time) =>
          actions.acceptInvitation(state, invitationId, actorId, time),
        );
        if (result.invitation && !result.error) {
          selectWorkspace(result.invitation.workspaceId);
        }
        return result;
      },
      declineInvitation: (invitationId) => {
        const actorId = requireActor();
        if (!actorId) return { state: simRef.current, error: "permission" };
        return run((state, time) =>
          actions.declineInvitation(state, invitationId, actorId, time),
        );
      },
      removeMember: (workspaceId, targetUserId) => {
        const actorId = requireActor();
        if (!actorId) return { state: simRef.current, error: "permission" };
        return run((state, time) =>
          actions.removeMember(state, actorId, workspaceId, targetUserId, time),
        );
      },
      changeMemberRole: (workspaceId, targetUserId, role) => {
        const actorId = requireActor();
        if (!actorId) return { state: simRef.current, error: "permission" };
        return run((state, time) =>
          actions.changeMemberRole(state, actorId, workspaceId, targetUserId, role, time),
        );
      },
      requestOwnershipTransfer: (workspaceId, targetUserId) => {
        const actorId = requireActor();
        if (!actorId) return { state: simRef.current, error: "permission" };
        return run((state, time) =>
          actions.requestOwnershipTransfer(state, actorId, workspaceId, targetUserId, time),
        );
      },
      respondOwnershipTransfer: (transferId, accept) => {
        const actorId = requireActor();
        if (!actorId) return { state: simRef.current, error: "permission" };
        return run((state, time) =>
          actions.respondOwnershipTransfer(state, actorId, transferId, accept, time),
        );
      },
      cancelOwnershipTransfer: (transferId) => {
        const actorId = requireActor();
        if (!actorId) return { state: simRef.current, error: "permission" };
        return run((state) => actions.cancelOwnershipTransfer(state, actorId, transferId));
      },
      addAgencyClient: (workspaceId, input) => {
        const actorId = requireActor();
        if (!actorId) return { state: simRef.current, error: "permission" };
        return run((state, time) =>
          actions.addAgencyClient(state, actorId, workspaceId, input, time),
        );
      },
      updateAgencyClient: (workspaceId, clientId, patch) => {
        const actorId = requireActor();
        if (!actorId) return { state: simRef.current, error: "permission" };
        return run((state) => actions.updateAgencyClient(state, actorId, workspaceId, clientId, patch));
      },
      createUpgradeRequest: (workspaceId, targetPlanId, targetCadence, reason) => {
        const actorId = requireActor();
        if (!actorId) return { state: simRef.current, error: "permission" };
        return run((state, time) =>
          actions.createUpgradeRequest(
            state,
            actorId,
            workspaceId,
            targetPlanId,
            targetCadence,
            reason,
            time,
          ),
        );
      },
      resolveUpgradeRequest: (requestId, decision, note) => {
        const actorId = requireActor();
        if (!actorId) return { state: simRef.current, error: "permission" };
        return run((state, time) =>
          actions.resolveUpgradeRequest(state, actorId, requestId, decision, time, note),
        );
      },

      addPaymentMethod: (workspaceId, kind) => {
        const actorId = requireActor();
        if (!actorId) return { state: simRef.current, error: "permission" };
        return run((state, time) =>
          actions.addPaymentMethod(state, actorId, workspaceId, kind, time),
        );
      },
      updateQuote: (quoteId, patch) => {
        const actorId = requireActor();
        if (!actorId) return { state: simRef.current, error: "permission" };
        return run((state) => actions.updateQuote(state, actorId, quoteId, patch));
      },
      updateBillingProfile: (workspaceId, profile) => {
        const actorId = requireActor();
        if (!actorId) return { state: simRef.current, error: "permission" };
        return run((state) => actions.updateBillingProfile(state, actorId, workspaceId, profile));
      },
      createPlanQuote: (workspaceId, targetPlanId, targetCadence) => {
        const actorId = requireActor();
        if (!actorId) return { state: simRef.current, error: "permission" };
        return run((state, time) =>
          actions.createPlanQuote(state, actorId, workspaceId, targetPlanId, targetCadence, time),
        );
      },
      createCancelPlanQuote: (workspaceId) => {
        const actorId = requireActor();
        if (!actorId) return { state: simRef.current, error: "permission" };
        return run((state, time) =>
          actions.createCancelPlanQuote(state, actorId, workspaceId, time),
        );
      },
      confirmCheckout: (quoteId) => {
        const actorId = requireActor();
        if (!actorId) return { state: simRef.current, error: "permission" };
        return run((state, time) => actions.confirmCheckout(state, actorId, quoteId, time));
      },
      checkOperationStatus: (operationId) =>
        run((state, time) => actions.checkOperationStatus(state, operationId, time)),
      undoPendingChange: (workspaceId) => {
        const actorId = requireActor();
        if (!actorId) return { state: simRef.current, error: "permission" };
        return run((state, time) =>
          actions.undoPendingChange(state, actorId, workspaceId, time),
        );
      },
      updateWorkspacePaymentMethod: (workspaceId, methodId) => {
        const actorId = requireActor();
        if (!actorId) return { state: simRef.current, error: "permission" };
        return run((state) =>
          actions.updateWorkspacePaymentMethod(state, actorId, workspaceId, methodId),
        );
      },
      retryRenewal: (workspaceId) => {
        const actorId = requireActor();
        if (!actorId) return { state: simRef.current, error: "permission" };
        return run((state, time) => actions.retryRenewal(state, actorId, workspaceId, time));
      },

      advanceTime: (milliseconds: number) => {
        const result = run((state) => ({ state: actions.advanceSimulationClock(state, milliseconds) }));
        void result;
      },
      applyInjection: (patch: Partial<Injections>) => {
        run((state) => ({ state: actions.applySimulationInjection(state, patch) }));
      },
      resetSimulation: () => {
        const next = createInitialSimState();
        simRef.current = next;
        setSim(next);
        setSelectionByKey({});
        setRealSelection(null);
        if (isReal) return;
        saveSimState(next);
        setStorageProblem(null);
        const resolved = resolveSessionRecord(sessionRecordRef.current, next);
        sessionRecordRef.current = resolved;
        setSessionRecord(resolved);
      },
      applyScenario: (scenarioId: string) => {
        if (isReal) return undefined;
        const result = scenarioState(scenarioId, currentTime(simRef.current));
        simRef.current = result.state;
        setSim(result.state);
        saveSimState(result.state);
        setStorageProblem(null);
        if (result.accountId) {
          writeStoredSession(result.accountId, null);
          const next: SessionRecord = {
            userId: result.accountId,
            expiresAt: null,
            expired: false,
          };
          sessionRecordRef.current = next;
          setSessionRecord(next);
          if (result.selection) {
            const key = `kasitek:selection:v1:${result.selection.product}:${result.accountId}`;
            writeSelection(key, result.selection.workspaceId);
            setSelectionByKey((current) => ({
              ...current,
              [key]: result.selection!.workspaceId,
            }));
          } else {
            setSelectionByKey({});
          }
        } else {
          clearStoredSession();
          clearSelectionKeys();
          setSelectionByKey({});
          const next: SessionRecord = { userId: null, expiresAt: null, expired: false };
          sessionRecordRef.current = next;
          setSessionRecord(next);
        }
        return result.navigateTo;
      },
      setClockOffset: (offsetMs: number) => {
        run((state) => {
          const shifted = { ...state, clockOffsetMs: Math.max(0, offsetMs) };
          return { state: actions.resolveDueEvents(shifted, currentTime(shifted)) };
        });
      },
    };
  }, [
    activeOrg,
    activeOrgId,
    activeProduct,
    activeWorkspaces,
    account,
    commit,
    dispatch,
    enterDemo,
    enterDemoAs,
    establishSession,
    isReal,
    realUserId,
    records,
    requireActor,
    reset,
    run,
    selectWorkspace,
    session,
    sim,
    signOut,
    storageProblem,
  ]);

  return <DemoStoreContext.Provider value={value}>{children}</DemoStoreContext.Provider>;
}

function findAccountInSim(sim: SimState, userId: string) {
  return sim.accounts.find((account) => account.id === userId);
}

export function useDemoStore() {
  const value = React.useContext(DemoStoreContext);
  if (!value) {
    throw new Error("useDemoStore must be used inside DemoStoreProvider");
  }
  return value;
}
