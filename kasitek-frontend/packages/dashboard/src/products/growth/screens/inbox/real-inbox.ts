import * as React from "react";

import type {
  Conversation,
  ConversationChannel,
  Message,
  MessageAttachment,
  MessageReaction,
} from "@/shared/data/types";

type ApiConversation = {
  id: string;
  channel?: string | null;
  customerName?: string | null;
  phone?: string | null;
  status?: string | null;
  lastMessageAt?: string | null;
  lastMessage?: string | null;
  unreadCount?: number | null;
  starred?: boolean | null;
  connectionId?: string | null;
  connectionLabel?: string | null;
  subject?: string | null;
  from?: string | null;
};

type ApiAttachment = {
  id: string;
  kind?: string | null;
  fileName?: string | null;
  byteSize?: number | null;
  mimeType?: string | null;
};

type ApiReference = {
  messageId?: string | null;
  previewText?: string | null;
};

type ApiReaction = {
  id?: string;
  emoji?: string | null;
  actorIdentifier?: string | null;
  active?: boolean | null;
  occurredAt?: string | null;
};

type ApiMessage = {
  id: string;
  conversationId?: string;
  sender?: string | null;
  content?: string | null;
  text?: string | null;
  time?: string | null;
  timestamp?: string | null;
  status?: string | null;
  providerStatus?: string | null;
  whatsappStatus?: string | null;
  deletedAt?: string | null;
  attachments?: ApiAttachment[] | null;
  reference?: ApiReference | null;
  reactions?: ApiReaction[] | null;
};

type ApiConversationsResponse = {
  conversations?: ApiConversation[];
};

type ApiMessagesResponse = {
  messages?: ApiMessage[];
};

type ApiSendResponse = {
  messageId?: string;
  queued?: boolean;
  status?: string;
};

const AVATAR_TONES = ["sage", "sky", "sand", "lilac", "rose", "mint", "peach"];

function formatByteSize(bytes: number | null | undefined) {
  if (bytes === null || bytes === undefined || bytes < 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function avatarTone(id: string) {
  let hash = 0;
  for (let index = 0; index < id.length; index += 1) {
    hash = (hash * 31 + id.charCodeAt(index)) | 0;
  }
  return AVATAR_TONES[Math.abs(hash) % AVATAR_TONES.length]!;
}

function mapChannel(value: string | null | undefined): ConversationChannel {
  const channel = (value ?? "").toLowerCase();
  if (channel === "email" || channel === "instagram" || channel === "facebook" || channel === "sms") {
    return channel;
  }
  return "whatsapp";
}

function mapStatus(value: string | null | undefined): Message["status"] {
  const status = (value ?? "").toUpperCase();
  if (status === "READ") return "read";
  if (status === "DELIVERED") return "delivered";
  if (status === "FAILED" || status === "BLOCKED") return "failed";
  return "sent";
}

function mapAttachmentKind(value: string | null | undefined): MessageAttachment["kind"] {
  const kind = (value ?? "").toLowerCase();
  if (kind === "image" || kind === "sticker") return "image";
  if (kind === "video" || kind === "audio") return kind;
  return "document";
}

function attachmentUrl(
  messageId: string,
  attachmentId: string,
  channel: ConversationChannel,
) {
  return channel === "whatsapp"
    ? `/api/whatsapp/inbox/media/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(attachmentId)}`
    : `/api/inbox/messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(attachmentId)}`;
}

function mapReactions(reactions: ApiReaction[] | null | undefined): MessageReaction[] {
  const grouped = new Map<string, MessageReaction>();
  for (const reaction of reactions ?? []) {
    if (reaction.active === false) continue;
    const emoji = (reaction.emoji ?? "").trim();
    if (!emoji) continue;
    const mine = Boolean(
      reaction.actorIdentifier &&
        /^(workspace:|bot:|local-self:)/.test(reaction.actorIdentifier),
    );
    const existing = grouped.get(emoji);
    if (existing) {
      existing.count += 1;
      existing.mine = Boolean(existing.mine || mine);
    } else {
      grouped.set(emoji, { emoji, count: 1, mine });
    }
  }
  return [...grouped.values()];
}

export function mapRealConversation(
  conversation: ApiConversation,
  orgId: string,
): Conversation {
  const channel = mapChannel(conversation.channel);
  const handle = conversation.phone ?? "";
  const customerName = conversation.customerName?.trim() || handle || "Unknown contact";
  const connectionLabel =
    conversation.connectionLabel?.trim() ||
    (channel === "whatsapp"
      ? "WhatsApp"
      : channel === "email"
        ? "Email"
        : channel === "instagram"
          ? "Instagram"
          : channel === "facebook"
            ? "Messenger"
            : "SMS");
  return {
    id: conversation.id,
    orgId,
    customerName,
    phone: handle,
    status: conversation.status === "closed" ? "closed" : "open",
    unreadCount: Math.max(0, conversation.unreadCount ?? 0),
    lastMessageAt: conversation.lastMessageAt ?? new Date().toISOString(),
    assignedTo: null,
    channel,
    handle,
    starred: Boolean(conversation.starred),
    connectionId: conversation.connectionId ?? "",
    connectionLabel,
    connectionProvider:
      channel === "email" && /gmail/i.test(connectionLabel) ? "gmail" : undefined,
    emailSubject: conversation.subject ?? null,
    emailFrom: conversation.from ?? null,
    tags: [],
    avatarTone: avatarTone(conversation.id),
    online: false,
    lastMessage: conversation.lastMessage?.trim() || "No messages yet",
  };
}

export function mapRealMessage(
  message: ApiMessage,
  conversationId: string,
  channel: ConversationChannel,
): Message {
  const deleted = Boolean(message.deletedAt);
  const attachments = deleted
    ? []
    : (message.attachments ?? []).map((attachment) => ({
        id: attachment.id,
        kind: mapAttachmentKind(attachment.kind),
        fileName:
          attachment.fileName || `${mapAttachmentKind(attachment.kind)} attachment`,
        sizeLabel: formatByteSize(attachment.byteSize),
        mediaUrl: attachmentUrl(message.id, attachment.id, channel),
      }));
  const reference = message.reference?.messageId
    ? {
        messageId: message.reference.messageId,
        preview: message.reference.previewText ?? "",
      }
    : null;
  return {
    id: message.id,
    conversationId: message.conversationId ?? conversationId,
    sender: message.sender === "customer" ? "customer" : "agent",
    content: deleted ? "Message deleted" : message.content ?? message.text ?? "",
    timestamp: message.timestamp ?? message.time ?? new Date().toISOString(),
    status: mapStatus(message.status ?? message.providerStatus ?? message.whatsappStatus),
    attachments: attachments.length ? attachments : undefined,
    reactions: mapReactions(message.reactions),
    reference,
  };
}

function errorMessage(payload: unknown, status: number) {
  if (typeof payload === "string" && payload.trim()) return payload.trim();
  if (payload && typeof payload === "object") {
    const record = payload as { error?: unknown; message?: unknown };
    if (typeof record.error === "string" && record.error.trim()) return record.error;
    if (typeof record.message === "string" && record.message.trim()) return record.message;
  }
  return `Request failed with status ${status}`;
}

async function realInboxRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  headers.set("X-Requested-With", "XMLHttpRequest");
  if (init?.body !== undefined && !(init.body instanceof FormData)) {
    headers.set("Content-Type", "application/json");
  }
  const response = await fetch(path, {
    credentials: "include",
    cache: "no-store",
    ...init,
    headers,
  });
  const raw = await response.text();
  let payload: unknown = {};
  if (raw) {
    try {
      payload = JSON.parse(raw);
    } catch {
      payload = raw;
    }
  }
  if (!response.ok) {
    throw new Error(errorMessage(payload, response.status));
  }
  return payload as T;
}

export type RealInbox = {
  conversations: Conversation[];
  messages: Message[];
  loading: boolean;
  error: string | null;
  loadMessages: (conversationId: string, channel: ConversationChannel) => Promise<void>;
  markRead: (conversationId: string) => Promise<void>;
  sendText: (
    conversationId: string,
    text: string,
    replyToMessageId?: string | null,
    replyPreview?: string | null,
  ) => Promise<void>;
  sendMedia: (
    conversationId: string,
    file: File,
    caption: string,
    replyToMessageId?: string | null,
  ) => Promise<void>;
  retryMessage: (conversationId: string, messageId: string) => Promise<void>;
  setStarred: (conversationId: string, starred: boolean) => Promise<void>;
  deleteConversation: (conversationId: string) => Promise<void>;
  deleteMessage: (conversationId: string, messageId: string) => Promise<void>;
  reactToMessage: (
    conversationId: string,
    messageId: string,
    emoji: string,
    remove: boolean,
  ) => Promise<void>;
  setLocalConversation: (
    conversationId: string,
    patch: Partial<Pick<Conversation, "unreadCount" | "status">>,
  ) => void;
};

const EMPTY_INBOX: RealInbox = {
  conversations: [],
  messages: [],
  loading: false,
  error: null,
  loadMessages: async () => {},
  markRead: async () => {},
  sendText: async () => {},
  sendMedia: async () => {},
  retryMessage: async () => {},
  setStarred: async () => {},
  deleteConversation: async () => {},
  deleteMessage: async () => {},
  reactToMessage: async () => {},
  setLocalConversation: () => {},
};

export function useRealInbox(enabled: boolean, workspaceId: string | null): RealInbox {
  const orgId = workspaceId ?? "";
  const [conversations, setConversations] = React.useState<Conversation[]>([]);
  const [messagesByConversation, setMessagesByConversation] = React.useState<
    Record<string, Message[]>
  >({});
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const conversationsRef = React.useRef(conversations);
  const requestRef = React.useRef(0);

  React.useEffect(() => {
    conversationsRef.current = conversations;
  }, [conversations]);

  const loadConversations = React.useCallback(async () => {
    if (!enabled) return;
    const requestId = ++requestRef.current;
    try {
      const payload = await realInboxRequest<ApiConversationsResponse>(
        "/api/inbox/conversations",
      );
      if (requestId !== requestRef.current) return;
      setConversations(
        (payload.conversations ?? []).map((conversation) =>
          mapRealConversation(conversation, orgId),
        ),
      );
      setError(null);
    } catch (caught) {
      if (requestId !== requestRef.current) return;
      setError(caught instanceof Error ? caught.message : "Could not load conversations.");
    }
  }, [enabled, orgId]);

  const loadMessages = React.useCallback(
    async (conversationId: string, channel: ConversationChannel) => {
      if (!enabled) return;
      try {
        const payload = await realInboxRequest<ApiMessagesResponse>(
          `/api/inbox/${encodeURIComponent(conversationId)}/messages`,
        );
        const next = (payload.messages ?? []).map((message) =>
          mapRealMessage(message, conversationId, channel),
        );
        setMessagesByConversation((current) => ({ ...current, [conversationId]: next }));
        setError(null);
      } catch (caught) {
        const message =
          caught instanceof Error ? caught.message : "Could not load messages.";
        setError(message);
        throw caught instanceof Error ? caught : new Error(message);
      }
    },
    [enabled],
  );

  React.useEffect(() => {
    if (!enabled) {
      requestRef.current += 1;
      setConversations([]);
      setMessagesByConversation({});
      setLoading(false);
      setError(null);
      return;
    }
    setConversations([]);
    setMessagesByConversation({});
    setError(null);
    setLoading(true);
    void loadConversations().finally(() => setLoading(false));
    const refresh = () => {
      if (document.visibilityState === "visible") void loadConversations();
    };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    const timer = window.setInterval(refresh, 30_000);
    return () => {
      requestRef.current += 1;
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [enabled, orgId, loadConversations]);

  const markRead = React.useCallback(
    async (conversationId: string) => {
      if (!enabled) return;
      const previous = conversationsRef.current.find(
        (conversation) => conversation.id === conversationId,
      )?.unreadCount;
      setConversations((current) =>
        current.map((conversation) =>
          conversation.id === conversationId
            ? { ...conversation, unreadCount: 0 }
            : conversation,
        ),
      );
      try {
        await realInboxRequest(`/api/inbox/${encodeURIComponent(conversationId)}/read`, {
          method: "POST",
        });
      } catch (caught) {
        if (previous !== undefined) {
          setConversations((current) =>
            current.map((conversation) =>
              conversation.id === conversationId
                ? { ...conversation, unreadCount: previous }
                : conversation,
            ),
          );
        }
        throw caught;
      }
    },
    [enabled],
  );

  const sendText = React.useCallback(
    async (
      conversationId: string,
      text: string,
      replyToMessageId?: string | null,
      replyPreview?: string | null,
    ) => {
      if (!enabled) return;
      const optimisticId = `optimistic:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`;
      const timestamp = new Date().toISOString();
      const optimistic: Message = {
        id: optimisticId,
        conversationId,
        sender: "agent",
        content: text,
        timestamp,
        status: "sent",
        reference: replyToMessageId
          ? { messageId: replyToMessageId, preview: replyPreview ?? "" }
          : null,
      };
      setMessagesByConversation((current) => ({
        ...current,
        [conversationId]: [...(current[conversationId] ?? []), optimistic],
      }));
      setConversations((current) =>
        current.map((conversation) =>
          conversation.id === conversationId
            ? { ...conversation, lastMessageAt: timestamp, lastMessage: text }
            : conversation,
        ),
      );
      try {
        const result = await realInboxRequest<ApiSendResponse>(
          `/api/inbox/${encodeURIComponent(conversationId)}/messages`,
          {
            method: "POST",
            body: JSON.stringify({
              text,
              ...(replyToMessageId ? { replyToMessageId } : {}),
            }),
          },
        );
        setMessagesByConversation((current) => ({
          ...current,
          [conversationId]: (current[conversationId] ?? []).map((message) =>
            message.id === optimisticId
              ? {
                  ...message,
                  id: result.messageId ?? message.id,
                  status: mapStatus(result.status ?? (result.queued ? "QUEUED" : "SENT")),
                }
              : message,
          ),
        }));
        const channel =
          conversationsRef.current.find((conversation) => conversation.id === conversationId)
            ?.channel ?? "whatsapp";
        await loadMessages(conversationId, channel).catch(() => {});
        void loadConversations();
      } catch (caught) {
        setMessagesByConversation((current) => ({
          ...current,
          [conversationId]: (current[conversationId] ?? []).filter(
            (message) => message.id !== optimisticId,
          ),
        }));
        throw caught;
      }
    },
    [enabled, loadConversations, loadMessages],
  );

  const sendMedia = React.useCallback(
    async (
      conversationId: string,
      file: File,
      caption: string,
      replyToMessageId?: string | null,
    ) => {
      if (!enabled) return;
      const form = new FormData();
      form.append("file", file, file.name);
      if (caption.trim()) form.append("caption", caption.trim());
      if (replyToMessageId) form.append("replyToMessageId", replyToMessageId);
      await realInboxRequest<ApiSendResponse>(
        `/api/whatsapp/inbox/${encodeURIComponent(conversationId)}/messages/media`,
        { method: "POST", body: form },
      );
      const channel =
        conversationsRef.current.find((conversation) => conversation.id === conversationId)
          ?.channel ?? "whatsapp";
      await loadMessages(conversationId, channel).catch(() => {});
      void loadConversations();
    },
    [enabled, loadConversations, loadMessages],
  );

  const retryMessage = React.useCallback(
    async (conversationId: string, messageId: string) => {
      if (!enabled) return;
      await realInboxRequest<ApiSendResponse>(
        `/api/inbox/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}/retry`,
        { method: "POST" },
      );
      const channel =
        conversationsRef.current.find((conversation) => conversation.id === conversationId)
          ?.channel ?? "whatsapp";
      await loadMessages(conversationId, channel).catch(() => {});
      void loadConversations();
    },
    [enabled, loadConversations, loadMessages],
  );

  const setStarred = React.useCallback(
    async (conversationId: string, starred: boolean) => {
      if (!enabled) return;
      const previous = conversationsRef.current.find(
        (conversation) => conversation.id === conversationId,
      )?.starred;
      setConversations((current) =>
        current.map((conversation) =>
          conversation.id === conversationId ? { ...conversation, starred } : conversation,
        ),
      );
      try {
        await realInboxRequest(`/api/whatsapp/inbox/${encodeURIComponent(conversationId)}`, {
          method: "PATCH",
          body: JSON.stringify({ starred }),
        });
      } catch (caught) {
        if (previous !== undefined) {
          setConversations((current) =>
            current.map((conversation) =>
              conversation.id === conversationId
                ? { ...conversation, starred: previous }
                : conversation,
            ),
          );
        }
        throw caught;
      }
    },
    [enabled],
  );

  const deleteConversation = React.useCallback(
    async (conversationId: string) => {
      if (!enabled) return;
      await realInboxRequest(`/api/whatsapp/inbox/${encodeURIComponent(conversationId)}`, {
        method: "DELETE",
      });
      setConversations((current) =>
        current.filter((conversation) => conversation.id !== conversationId),
      );
      setMessagesByConversation((current) => {
        const next = { ...current };
        delete next[conversationId];
        return next;
      });
    },
    [enabled],
  );

  const deleteMessage = React.useCallback(
    async (conversationId: string, messageId: string) => {
      if (!enabled) return;
      await realInboxRequest(
        `/api/whatsapp/inbox/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}`,
        { method: "DELETE" },
      );
      setMessagesByConversation((current) => ({
        ...current,
        [conversationId]: (current[conversationId] ?? []).filter(
          (message) => message.id !== messageId,
        ),
      }));
    },
    [enabled],
  );

  const reactToMessage = React.useCallback(
    async (
      conversationId: string,
      messageId: string,
      emoji: string,
      remove: boolean,
    ) => {
      if (!enabled) return;
      await realInboxRequest(
        `/api/whatsapp/inbox/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}/reaction`,
        {
          method: "POST",
          body: JSON.stringify(remove ? { remove: true } : { emoji }),
        },
      );
      const channel =
        conversationsRef.current.find((conversation) => conversation.id === conversationId)
          ?.channel ?? "whatsapp";
      await loadMessages(conversationId, channel).catch(() => {});
    },
    [enabled, loadMessages],
  );

  const setLocalConversation = React.useCallback(
    (
      conversationId: string,
      patch: Partial<Pick<Conversation, "unreadCount" | "status">>,
    ) => {
      setConversations((current) =>
        current.map((conversation) =>
          conversation.id === conversationId ? { ...conversation, ...patch } : conversation,
        ),
      );
    },
    [],
  );

  const messages = React.useMemo(
    () => Object.values(messagesByConversation).flat(),
    [messagesByConversation],
  );

  if (!enabled) return EMPTY_INBOX;

  return {
    conversations,
    messages,
    loading,
    error,
    loadMessages,
    markRead,
    sendText,
    sendMedia,
    retryMessage,
    setStarred,
    deleteConversation,
    deleteMessage,
    reactToMessage,
    setLocalConversation,
  };
}
