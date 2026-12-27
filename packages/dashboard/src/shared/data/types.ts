export type ProductId = "growth" | "agency";

export type CampaignStatus =
  | "DRAFT"
  | "SCHEDULED"
  | "SENDING"
  | "PAUSED"
  | "COMPLETED"
  | "FAILED";

export type Campaign = {
  id: string;
  orgId: string;
  name: string;
  description: string | null;
  templateName: string;
  templateLanguage: string;
  status: CampaignStatus;
  scheduledAt: string | null;
  launchedAt: string | null;
  completedAt: string | null;
  totalRecipients: number;
  sentCount: number;
  deliveredCount: number;
  failedCount: number;
  blockedCount: number;
  unsubscribedCount: number;
  createdAt: string;
  connectionLabel: string | null;
  audience: string;
};

export type ConversationStatus = "open" | "closed";

export type ConversationChannel = "whatsapp" | "email" | "instagram" | "facebook" | "sms";

export type Conversation = {
  id: string;
  orgId: string;
  customerName: string;
  phone: string;
  status: ConversationStatus;
  unreadCount: number;
  lastMessageAt: string;
  assignedTo: string | null;
  channel: ConversationChannel;
  handle: string;
  starred: boolean;
  connectionId: string;
  connectionLabel: string;
  /** Brand of the connected account, when it is a known provider (e.g. Gmail). */
  connectionProvider?: "gmail";
  emailSubject: string | null;
  emailFrom: string | null;
  tags: string[];
  avatarTone: string;
  online: boolean;
  /** Last-message preview from the server when thread messages are not loaded. */
  lastMessage?: string;
};

export type MessageSender = "customer" | "agent";

export type MessageAttachmentKind = "image" | "video" | "audio" | "document";

export type MessageAttachment = {
  id: string;
  kind: MessageAttachmentKind;
  fileName: string;
  sizeLabel: string;
  tone?: string;
  mediaUrl?: string;
};

export type MessageReaction = {
  emoji: string;
  count: number;
  mine?: boolean;
};

export type MessageReference = {
  messageId: string | null;
  preview: string;
};

export type Message = {
  id: string;
  conversationId: string;
  sender: MessageSender;
  content: string;
  timestamp: string;
  status: "sent" | "delivered" | "read" | "failed";
  attachments?: MessageAttachment[];
  reactions?: MessageReaction[];
  reference?: MessageReference | null;
};

export type Org = {
  id: string;
  name: string;
  logo: string | null;
  initials: string;
};

export type User = {
  id: string;
  name: string;
  email: string;
  initials: string;
};

export type NotificationTone = "info" | "success" | "warning" | "danger";

export type LabNotification = {
  id: string;
  title: string;
  description: string;
  href: string;
  tone: NotificationTone;
  time: string;
};
