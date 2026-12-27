import { growthApiRequest, growthApiUpload } from "../http";
import { growthApiRoutes } from "../routes";

export type InboxConversationDto = {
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

export type InboxAttachmentDto = {
  id: string;
  kind?: string | null;
  fileName?: string | null;
  byteSize?: number | null;
  mimeType?: string | null;
};

export type InboxReferenceDto = {
  messageId?: string | null;
  previewText?: string | null;
};

export type InboxReactionDto = {
  id?: string;
  emoji?: string | null;
  actorIdentifier?: string | null;
  active?: boolean | null;
  occurredAt?: string | null;
};

export type InboxMessageDto = {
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
  attachments?: InboxAttachmentDto[] | null;
  reference?: InboxReferenceDto | null;
  reactions?: InboxReactionDto[] | null;
};

export type InboxSendResponseDto = {
  messageId?: string;
  queued?: boolean;
  status?: string;
};

export const inboxApi = {
  listConversations: (signal?: AbortSignal) =>
    growthApiRequest<{ conversations?: InboxConversationDto[] }>(
      growthApiRoutes.inbox.conversations,
      { method: "GET", signal },
    ),
  listMessages: (conversationId: string, signal?: AbortSignal) =>
    growthApiRequest<{ messages?: InboxMessageDto[] }>(
      growthApiRoutes.inbox.messages(conversationId),
      { method: "GET", signal },
    ),
  markRead: (conversationId: string) =>
    growthApiRequest<Record<string, unknown>>(growthApiRoutes.inbox.read(conversationId), {
      method: "POST",
    }),
  sendText: (
    conversationId: string,
    input: { text: string; replyToMessageId?: string | null },
    opts?: { idempotencyKey?: string | null },
  ) =>
    growthApiRequest<InboxSendResponseDto>(growthApiRoutes.inbox.messages(conversationId), {
      method: "POST",
      body: {
        text: input.text,
        ...(input.replyToMessageId ? { replyToMessageId: input.replyToMessageId } : {}),
      },
      idempotencyKey: opts?.idempotencyKey,
    }),
  sendMedia: (conversationId: string, formData: FormData, opts?: { idempotencyKey?: string | null }) =>
    growthApiUpload<InboxSendResponseDto>(
      growthApiRoutes.whatsappInbox.mediaMessage(conversationId),
      formData,
      { idempotencyKey: opts?.idempotencyKey },
    ),
  retryMessage: (conversationId: string, messageId: string) =>
    growthApiRequest<InboxSendResponseDto>(
      growthApiRoutes.inbox.retryMessage(conversationId, messageId),
      { method: "POST" },
    ),
  setStarred: (conversationId: string, starred: boolean) =>
    growthApiRequest<Record<string, unknown>>(
      growthApiRoutes.whatsappInbox.conversation(conversationId),
      {
        method: "PATCH",
        body: { starred },
      },
    ),
  deleteConversation: (conversationId: string) =>
    growthApiRequest<Record<string, unknown>>(
      growthApiRoutes.whatsappInbox.conversation(conversationId),
      { method: "DELETE" },
    ),
  deleteMessage: (conversationId: string, messageId: string) =>
    growthApiRequest<Record<string, unknown>>(
      growthApiRoutes.whatsappInbox.message(conversationId, messageId),
      { method: "DELETE" },
    ),
  reactToMessage: (
    conversationId: string,
    messageId: string,
    input: { emoji?: string; remove?: boolean },
  ) =>
    growthApiRequest<Record<string, unknown>>(
      growthApiRoutes.whatsappInbox.reaction(conversationId, messageId),
      {
        method: "POST",
        body: input.remove ? { remove: true } : { emoji: input.emoji },
      },
    ),
  attachmentUrl: (messageId: string, attachmentId: string, channel: string) =>
    channel === "whatsapp"
      ? growthApiRoutes.whatsappInbox.attachment(messageId, attachmentId)
      : growthApiRoutes.inbox.attachment(messageId, attachmentId),
};
