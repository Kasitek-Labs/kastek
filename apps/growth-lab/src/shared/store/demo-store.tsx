import * as React from "react";

import {
  seedCampaigns,
  seedConversations,
  seedMessages,
  seedOrgs,
  seedUser,
} from "@/shared/data/fixtures";
import type {
  Campaign,
  CampaignStatus,
  Conversation,
  ConversationStatus,
  Message,
  Org,
  User,
} from "@/shared/data/types";

export type DemoState = {
  orgs: Org[];
  activeOrgId: string;
  user: User;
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
  | { type: "reset"; state: DemoState };

export function createInitialState(): DemoState {
  let saved: string | null = null;
  try { saved=localStorage.getItem("kasitek-lab-org"); } catch { /* storage disabled */ }
  return {
    orgs: [...seedOrgs],
    activeOrgId: seedOrgs.find(o=>o.id===saved)?.id ?? seedOrgs[0]?.id ?? "labs",
    user: seedUser,
    campaigns: [...seedCampaigns],
    conversations: [...seedConversations],
    messages: [...seedMessages],
  };
}

function demoReducer(state: DemoState, action: DemoAction): DemoState {
  switch (action.type) {
    case "setActiveOrg":
      return { ...state, activeOrgId: action.orgId };
    case "renameOrg":
      return {
        ...state,
        orgs: state.orgs.map((org) =>
          org.id === action.id ? { ...org, name: action.name } : org,
        ),
      };
    case "updateUser":
      return { ...state, user: { ...state.user, ...action.patch } };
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
          conversation.id === action.id
            ? { ...conversation, unreadCount: 0 }
            : conversation,
        ),
      };
    case "setConversationUnread":
      return {
        ...state,
        conversations: state.conversations.map((conversation) =>
          conversation.id === action.id
            ? {
                ...conversation,
                unreadCount: action.unread
                  ? Math.max(1, conversation.unreadCount)
                  : 0,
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
          conversation.id === action.id
            ? { ...conversation, status: action.status }
            : conversation,
        ),
      };
    case "deleteConversation":
      return {
        ...state,
        conversations: state.conversations.filter(
          (conversation) => conversation.id !== action.id,
        ),
        messages: state.messages.filter(
          (message) => message.conversationId !== action.id,
        ),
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
                unreadCount: Math.max(
                  0,
                  conversation.unreadCount + (action.unreadDelta ?? 0),
                ),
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
    case "reset":
      return action.state;
    default:
      return state;
  }
}

type DemoStoreValue = {
  state: DemoState;
  dispatch: React.Dispatch<DemoAction>;
  reset: () => void;
  activeOrg: Org;
  orgCampaigns: Campaign[];
  orgConversations: Conversation[];
  unreadCount: number;
};

const DemoStoreContext = React.createContext<DemoStoreValue | null>(null);

export function DemoStoreProvider({ children }: { children: React.ReactNode }) {
  const [state, dispatch] = React.useReducer(demoReducer, undefined, createInitialState);

  React.useEffect(()=>{try{localStorage.setItem("kasitek-lab-org",state.activeOrgId)}catch{ /* session only */ }},[state.activeOrgId]);
  const reset = React.useCallback(() => {
    dispatch({ type: "reset", state: createInitialState() });
  }, []);

  const value = React.useMemo<DemoStoreValue>(() => {
    const activeOrg =
      state.orgs.find((org) => org.id === state.activeOrgId) ?? state.orgs[0];
    const orgCampaigns = state.campaigns.filter(
      (campaign) => campaign.orgId === state.activeOrgId,
    );
    const orgConversations = state.conversations.filter(
      (conversation) => conversation.orgId === state.activeOrgId,
    );
    return {
      state,
      dispatch,
      reset,
      activeOrg,
      orgCampaigns,
      orgConversations,
      unreadCount: orgConversations.reduce(
        (total, conversation) => total + conversation.unreadCount,
        0,
      ),
    };
  }, [state, reset]);

  return <DemoStoreContext.Provider value={value}>{children}</DemoStoreContext.Provider>;
}

export function useDemoStore() {
  const value = React.useContext(DemoStoreContext);
  if (!value) {
    throw new Error("useDemoStore must be used inside DemoStoreProvider");
  }
  return value;
}
