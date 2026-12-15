import * as React from "react";
import {
  AlertCircleIcon,
  ArrowLeftIcon,
  CheckIcon,
  CheckCheckIcon,
  ChevronDownIcon,
  CopyIcon,
  DownloadIcon,
  FileAudioIcon,
  FileImageIcon,
  FileTextIcon,
  FileVideoIcon,
  FilterIcon,
  MailIcon,
  MailOpenIcon,
  MessageCircleIcon,
  MoreVerticalIcon,
  PaperclipIcon,
  PhoneIcon,
  ReplyIcon,
  RotateCcwIcon,
  SearchIcon,
  SendHorizontalIcon,
  SmileIcon,
  SparklesIcon,
  StarIcon,
  Trash2Icon,
  UsersIcon,
  XIcon,
  ZapIcon,
} from "../shell/icons.js";
import { toast } from "sonner";

import { Button } from "../button.js";
import { useConfirmationDialog } from "../confirmation-provider.js";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../dialog.js";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../dropdown-menu.js";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "../sheet.js";
import { Textarea } from "../textarea.js";
import { cn } from "../utils.js";

import { BrandIcon, type BrandKey } from "./brand-icon.js";
import { Page as LabPage } from "../page.js";

// ---- Shared inbox types (from Lab data model; prod adapters map to these) ----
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
};

export type MessageSender = "customer" | "agent";

export type MessageAttachmentKind = "image" | "video" | "audio" | "document";

export type MessageAttachment = {
  id: string;
  kind: MessageAttachmentKind;
  fileName: string;
  sizeLabel: string;
  tone?: string;
  /** Real media URL when the host provides one (prod adapters); Lab uses tone placeholders. */
  url?: string;
  /** Original File when picked in this session (prod upload adapters). */
  file?: File;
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

export type InboxDispatchAction =
  | { type: "markConversationRead"; id: string }
  | { type: "toggleConversationStar"; id: string }
  | { type: "setConversationUnread"; id: string; unread: boolean }
  | { type: "setConversationStatus"; id: string; status: ConversationStatus }
  | { type: "deleteConversation"; id: string }
  | { type: "addMessage"; message: Message; unreadDelta?: number }
  | { type: "updateMessage"; id: string; patch: Partial<Message> }
  | { type: "deleteMessage"; id: string };

export type InboxSlots = {
  callsView?: (state: { onCountChange: (count: number) => void }) => React.ReactNode;
  commentsDialog?: (state: { open: boolean; onOpenChange: (open: boolean) => void }) => React.ReactNode;
  manageChannelsDialog?: (state: { open: boolean; onOpenChange: (open: boolean) => void; conversations: Conversation[] }) => React.ReactNode;
  contactDetails?: (state: { conversation: Conversation; messages: Message[]; onCopy: () => void; onToggleStar: () => void }) => React.ReactNode;
};

export type InboxScreenProps = {
  conversations: Conversation[];
  messages: Message[];
  dispatch: (action: InboxDispatchAction) => void;
  selectedId: string | null;
  onSelectedIdChange: (id: string | null) => void;
  onNavigateItem?: (href: string) => void;
  simulateReply?: boolean;
  cannedReplies?: Partial<Record<ConversationChannel, string[]>>;
  slots?: InboxSlots & {
    /** Replaces the default Comments/Manage-channels header buttons. */
    headerActions?: React.ReactNode;
    /** Replaces the internal emoji grid in the composer. */
    emojiPicker?: (insert: (emoji: string) => void) => React.ReactNode;
    /** Replaces the internal reaction grid for a message. */
    reactionPicker?: (insert: (emoji: string) => void) => React.ReactNode;
    /** Extra composer toolbar actions (e.g. template send). */
    composerActions?: React.ReactNode;
    /** Rendered above the thread messages (e.g. active call banner). */
    threadTop?: React.ReactNode;
  };
  hideCallsTab?: boolean;
  hideStatusToggle?: boolean;
  hideMarkUnread?: boolean;
};

// ---- Date formatting (from Lab format helpers; today injectable) ----
const DEMO_TODAY = "2026-12-07";
const DEMO_YESTERDAY = "2026-12-06";



const DEMO_NOW = new Date("2026-12-07T10:45:00+02:00");
const dateTimeFormatter = new Intl.DateTimeFormat("en-ZA", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Africa/Johannesburg",
  timeZoneName: "short",
});

const timeFormatter = new Intl.DateTimeFormat("en-ZA", {
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Africa/Johannesburg",
});

const shortDateFormatter = new Intl.DateTimeFormat("en-ZA", {
  day: "numeric",
  month: "short",
  timeZone: "Africa/Johannesburg",
});

const shortDateTimeFormatter = new Intl.DateTimeFormat("en-ZA", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Africa/Johannesburg",
});

const weekdayDateTimeFormatter = new Intl.DateTimeFormat("en-ZA", {
  weekday: "short",
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Africa/Johannesburg",
});


export function formatDayLabel(value: string) {
  if (!Number.isFinite(new Date(value).getTime())) return value;
  const day = value.slice(0, 10);
  if (day === DEMO_TODAY) return "Today";
  if (day === DEMO_YESTERDAY) return "Yesterday";
  return shortDateFormatter.format(new Date(value)).replace(/^0(\d)/, "$1");
}

export function formatTime(value: string) {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? timeFormatter.format(date) : value;
}

export function formatConversationTime(value: string) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return value;
  const day = value.slice(0, 10);
  if (day === DEMO_TODAY) return formatTime(value);
  if (day === DEMO_YESTERDAY) return "Yesterday";
  return shortDateFormatter.format(date).replace(/^0(\d)/, "$1");
}

export function getInitials(name: string) {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? "")
      .join("") || "KT"
  );
}

export const channelMeta: Record<
  ConversationChannel,
  { label: string; brand?: BrandKey }
> = {
  whatsapp: { label: "WhatsApp", brand: "whatsapp" },
  email: { label: "Email" },
  instagram: { label: "Instagram", brand: "instagram" },
  facebook: { label: "Messenger", brand: "messenger" },
  sms: { label: "SMS", brand: "sms" },
};

/** Gmail is only shown when the connected account is actually Gmail. */
export function channelLabel(channel: ConversationChannel, provider?: BrandKey) {
  if (channel === "email" && provider === "gmail") return "Gmail";
  return channelMeta[channel].label;
}

const allBrands: BrandKey[] = ["whatsapp", "gmail", "instagram", "messenger"];

export function ChannelIcon({
  channel,
  provider,
  className,
}: {
  channel: ConversationChannel | "all";
  provider?: BrandKey;
  className?: string;
}) {
  if (channel === "all") {
    return (
      <span
        aria-hidden="true"
        className={cn("lab-brand-stack", className)}
      >
        {allBrands.map((brand) => (
          <BrandIcon key={brand} brand={brand} />
        ))}
      </span>
    );
  }

  if (channel === "email") {
    return provider === "gmail" ? (
      <BrandIcon brand="gmail" className={cn("lab-channel-icon", className)} />
    ) : (
      <MailIcon className={cn("lab-channel-icon", className)} />
    );
  }

  return (
    <BrandIcon
      brand={channelMeta[channel].brand!}
      className={cn("lab-channel-icon", className)}
    />
  );
}

export function ConversationAvatar({
  name,
  tone,
  channel,
  provider,
  online,
  size = "md",
}: {
  name: string;
  tone: string;
  channel?: ConversationChannel;
  provider?: BrandKey;
  online?: boolean;
  size?: "sm" | "md" | "lg";
}) {
  return (
    <span className={cn("lab-inbox-avatar", `is-${size}`)} data-tone={tone}>
      {getInitials(name)}
      {channel ? (
        <span className="lab-inbox-avatar-channel">
          <ChannelIcon channel={channel} provider={provider} />
        </span>
      ) : null}
      {online ? <span className="lab-online-dot" aria-label="Online" /> : null}
    </span>
  );
}

type InboxChannel = "all" | ConversationChannel;
type InboxFilter = "all" | "unread" | "starred";

type ReplyDraft = {
  messageId: string;
  preview: string;
};

const filters: { id: InboxFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "unread", label: "Unread" },
  { id: "starred", label: "Starred" },
];

const emojis = ["😀", "😊", "👍", "🙌", "🎉", "🔥", "❤️", "🙏", "✅", "📦"];

const quickReplies = [
  "Thanks for reaching out — how can I help?",
  "I'll check that and come back to you shortly.",
  "Your booking is confirmed.",
  "I've attached the details for you.",
];

const DEFAULT_CANNED_REPLIES: Record<ConversationChannel, string[]> = {
  whatsapp: [
    "Thanks, that helps. I'll take a look and come back to you.",
    "Perfect — could you send that through when you have a moment?",
    "Got it, thank you. I'll confirm with the team.",
    "That works for me. Thanks for the quick reply.",
  ],
  email: [
    "Thanks for the update — that answers my question.\n\nBest,\nZanele",
    "Received, thank you. I'll review the attachment and reply properly.\n\nRegards,\nMichael",
    "That works for us. Please go ahead.\n\nThanks,\nRefilwe",
  ],
  instagram: [
    "Amazing, thank you! 🎉",
    "Perfect — I'll send that over now.",
    "Love it. See you then!",
  ],
  facebook: [
    "Great, thanks for confirming.",
    "Perfect — see you later 👍",
    "That's all I needed. Thank you!",
  ],
  sms: ["Thanks, received."],
};

const imageTones = [
  "linear-gradient(135deg, #d9c7a7, #8a6f4d)",
  "linear-gradient(135deg, #c4d7c6, #5f7d64)",
  "linear-gradient(135deg, #c9c4db, #6d648c)",
  "linear-gradient(135deg, #e8c7b8, #a86754)",
];

function makeId(prefix: string) {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function sortConversations(conversations: Conversation[]) {
  return [...conversations].sort(
    (left, right) =>
      (Date.parse(right.lastMessageAt) || 0) - (Date.parse(left.lastMessageAt) || 0),
  );
}

function formatFileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function messagePreview(message: Message | undefined) {
  if (!message) return "No messages yet";
  const text = message.content.trim().replace(/\s+/g, " ");
  if (text) return text;
  const attachment = message.attachments?.[0];
  return attachment ? attachment.fileName : "Attachment";
}

function attachmentIcon(kind: MessageAttachment["kind"]) {
  if (kind === "image") return FileImageIcon;
  if (kind === "video") return FileVideoIcon;
  if (kind === "audio") return FileAudioIcon;
  return FileTextIcon;
}

function connectionAllLabel(channel: ConversationChannel) {
  if (channel === "whatsapp") return "All numbers";
  if (channel === "instagram") return "All Instagram accounts";
  if (channel === "facebook") return "All Pages";
  if (channel === "email") return "All mailboxes";
  return "All accounts";
}

function filterConversations(
  conversations: Conversation[],
  channel: InboxChannel,
  connectionId: string,
  filter: InboxFilter,
  query: string,
) {
  const needle = query.trim().toLowerCase();
  return conversations.filter((conversation) => {
    if (channel !== "all" && conversation.channel !== channel) return false;
    if (connectionId !== "all" && conversation.connectionId !== connectionId) {
      return false;
    }
    if (filter === "unread" && conversation.unreadCount === 0) return false;
    if (filter === "starred" && !conversation.starred) return false;
    if (!needle) return true;
    return [
      conversation.customerName,
      conversation.handle,
      conversation.connectionLabel,
      conversation.emailSubject ?? "",
      conversation.emailFrom ?? "",
      ...conversation.tags,
    ]
      .join(" ")
      .toLowerCase()
      .includes(needle);
  });
}

function Receipt({ status }: { status: Message["status"] }) {
  if (status === "failed") {
    return <AlertCircleIcon className="size-3 text-[var(--danger)]" />;
  }
  if (status === "sent") return <CheckIcon className="size-3" />;
  if (status === "read") {
    return <CheckCheckIcon className="size-3 text-[var(--info)]" />;
  }
  return <CheckCheckIcon className="size-3" />;
}

function MessageAttachmentView({
  attachment,
  onOpen,
}: {
  attachment: MessageAttachment;
  onOpen: (attachment: MessageAttachment) => void;
}) {
  const Icon = attachmentIcon(attachment.kind);

  if (attachment.kind === "image") {
    return (
      <button
        type="button"
        className="lab-message-image"
        style={{ background: attachment.tone ?? imageTones[0] }}
        onClick={() => onOpen(attachment)}
      >
        {attachment.url ? (
          <img src={attachment.url} alt={attachment.fileName} className="lab-message-image-img" />
        ) : (
          <FileImageIcon className="size-5" />
        )}
        <span className="lab-message-image-label">
          <span className="truncate">{attachment.fileName}</span>
          <span>{attachment.sizeLabel}</span>
        </span>
      </button>
    );
  }

  return (
    <button
      type="button"
      className="lab-message-file"
      onClick={() => onOpen(attachment)}
    >
      <span className="lab-message-file-icon">
        <Icon className="size-4" />
      </span>
      <span className="min-w-0 flex-1 text-left">
        <span className="block truncate text-xs font-medium">
          {attachment.fileName}
        </span>
        <span className="block text-[10px] text-muted-foreground">
          {attachment.kind === "document"
            ? "Document"
            : attachment.kind === "audio"
              ? "Audio"
              : "Video"}{" "}
          · {attachment.sizeLabel}
        </span>
      </span>
      <DownloadIcon className="size-3.5 shrink-0 text-muted-foreground" />
    </button>
  );
}

export function InboxScreen({
  conversations: orgConversations,
  messages,
  dispatch,
  selectedId,
  onSelectedIdChange,
  onNavigateItem,
  simulateReply = true,
  cannedReplies: cannedOverride,
  slots,
  hideCallsTab = false,
  hideStatusToggle = false,
  hideMarkUnread = false,
}: InboxScreenProps) {
  const { confirm } = useConfirmationDialog();

  const [channel, setChannel] = React.useState<InboxChannel>("all");
  const [callsOpen, setCallsOpen] = React.useState(false);
  const [callsCount, setCallsCount] = React.useState(6);
  const [filter, setFilter] = React.useState<InboxFilter>("all");
  const [connectionId, setConnectionId] = React.useState("all");
  const [query, setQuery] = React.useState("");
  const [draft, setDraft] = React.useState("");
  const [replyDraft, setReplyDraft] = React.useState<ReplyDraft | null>(null);
  const [attachment, setAttachment] = React.useState<MessageAttachment | null>(
    null,
  );
  const [typing, setTyping] = React.useState<string | null>(null);
  const [reactionFor, setReactionFor] = React.useState<string | null>(null);
  const [actionsFor, setActionsFor] = React.useState<string | null>(null);
  const [emojiOpen, setEmojiOpen] = React.useState(false);
  const [preview, setPreview] = React.useState<MessageAttachment | null>(null);
  const [commentsOpen, setCommentsOpen] = React.useState(false);
  const [channelsOpen, setChannelsOpen] = React.useState(false);
  const [contactOpen, setContactOpen] = React.useState(false);

  const replyIndex = React.useRef(0);
  const aiIndex = React.useRef(0);
  const replyTimer = React.useRef<number | null>(null);
  const threadRef = React.useRef<HTMLDivElement>(null);
  const formRef = React.useRef<HTMLFormElement>(null);
  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const lastReadId = React.useRef<string | null>(null);

  const selectedConversation =
    orgConversations.find((conversation) => conversation.id === selectedId) ??
    null;
  const sortedConversations = React.useMemo(
    () => sortConversations(orgConversations),
    [orgConversations],
  );

  const lastMessageByConversation = React.useMemo(() => {
    const map = new Map<string, Message>();
    for (const message of messages) {
      const current = map.get(message.conversationId);
      if (
        !current ||
        new Date(message.timestamp).getTime() >
          new Date(current.timestamp).getTime()
      ) {
        map.set(message.conversationId, message);
      }
    }
    return map;
  }, [messages]);

  const channelConversations = React.useMemo(
    () =>
      sortedConversations.filter(
        (conversation) =>
          channel === "all" || conversation.channel === channel,
      ),
    [channel, sortedConversations],
  );

  const connectionOptions = React.useMemo(() => {
    if (channel === "all") return [];
    const map = new Map<
      string,
      { id: string; label: string; count: number; provider?: "gmail" }
    >();
    for (const conversation of channelConversations) {
      const existing = map.get(conversation.connectionId);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(conversation.connectionId, {
          id: conversation.connectionId,
          label: conversation.connectionLabel,
          count: 1,
          provider: conversation.connectionProvider,
        });
      }
    }
    const providers = new Set(
      channelConversations.map((conversation) => conversation.connectionProvider),
    );
    return [
      {
        id: "all",
        label: connectionAllLabel(channel),
        count: channelConversations.length,
        provider:
          channel === "email" &&
          providers.size === 1 &&
          providers.has("gmail")
            ? ("gmail" as const)
            : undefined,
      },
      ...map.values(),
    ];
  }, [channel, channelConversations]);

  const activeConnection =
    connectionOptions.find((option) => option.id === connectionId) ??
    connectionOptions[0];

  const filteredConversations = React.useMemo(
    () =>
      filterConversations(
        sortedConversations,
        channel,
        connectionId,
        filter,
        query,
      ),
    [channel, connectionId, filter, query, sortedConversations],
  );

  const activeMessages = React.useMemo(() => {
    if (!selectedConversation) return [];
    return messages
      .filter(
        (message) => message.conversationId === selectedConversation.id,
      )
      .sort(
        (left, right) =>
          new Date(left.timestamp).getTime() -
          new Date(right.timestamp).getTime(),
      );
  }, [selectedConversation, messages]);

  const messageById = React.useMemo(() => {
    const map = new Map<string, Message>();
    for (const message of activeMessages) map.set(message.id, message);
    return map;
  }, [activeMessages]);

  const unreadCount = orgConversations.reduce(
    (total, conversation) => total + conversation.unreadCount,
    0,
  );

  const emailTabProvider = React.useMemo(() => {
    const emailConversations = sortedConversations.filter(
      (conversation) => conversation.channel === "email",
    );
    return emailConversations.length > 0 &&
      emailConversations.every(
        (conversation) => conversation.connectionProvider === "gmail",
      )
      ? ("gmail" as const)
      : undefined;
  }, [sortedConversations]);

  const tabs: {
    id: InboxChannel;
    label: string;
    count: number;
    disabled: boolean;
  }[] = [
    {
      id: "all",
      label: "All conversations",
      count: orgConversations.length,
      disabled: false,
    },
    ...(
      [
        "whatsapp",
        "email",
        "instagram",
        "facebook",
        "sms",
      ] as ConversationChannel[]
    ).map((id) => ({
      id,
      label: channelLabel(id, id === "email" ? emailTabProvider : undefined),
      count: orgConversations.filter(
        (conversation) => conversation.channel === id,
      ).length,
      disabled: id === "sms",
    })),
  ];

  const connectionConversations =
    connectionId === "all"
      ? channelConversations
      : channelConversations.filter(
          (conversation) => conversation.connectionId === connectionId,
        );

  const filterCounts: Record<InboxFilter, number> = {
    all: connectionConversations.length,
    unread: connectionConversations.filter(
      (conversation) => conversation.unreadCount > 0,
    ).length,
    starred: connectionConversations.filter(
      (conversation) => conversation.starred,
    ).length,
  };

  React.useEffect(() => {
    setDraft("");
    setReplyDraft(null);
    setAttachment(null);
    setEmojiOpen(false);
    setReactionFor(null);
    setActionsFor(null);
  }, [selectedConversation?.id]);

  React.useEffect(() => {
    if (!selectedConversation) {
      lastReadId.current = null;
      return;
    }
    if (lastReadId.current === selectedConversation.id) return;
    lastReadId.current = selectedConversation.id;
    if (selectedConversation.unreadCount > 0) {
      dispatch({ type: "markConversationRead", id: selectedConversation.id });
    }
  }, [dispatch, selectedConversation]);

  React.useEffect(() => {
    if (!threadRef.current) return;
    const frame = window.requestAnimationFrame(() => {
      const element = threadRef.current;
      if (element) element.scrollTop = element.scrollHeight;
    });
    return () => window.cancelAnimationFrame(frame);
  }, [selectedConversation?.id, activeMessages.length, typing]);

  React.useEffect(
    () => () => {
      if (replyTimer.current) window.clearTimeout(replyTimer.current);
    },
    [],
  );

  function selectChannel(next: InboxChannel) {
    if (next === "sms") return;
    setChannel(next);
    setConnectionId("all");
    onSelectedIdChange(null);
    setContactOpen(false);
  }

  function selectConnection(next: string) {
    setConnectionId(next);
    onSelectedIdChange(null);
    setContactOpen(false);
  }

  function selectFilter(next: InboxFilter) {
    setFilter(next);
    onSelectedIdChange(null);
    setContactOpen(false);
  }

  function selectConversation(conversation: Conversation) {
    onSelectedIdChange(conversation.id);
    setReactionFor(null);
    setActionsFor(null);
    setEmojiOpen(false);
  }

  function clearConversation() {
    onSelectedIdChange(null);
    setContactOpen(false);
  }

  function copyHandle(conversation: Conversation) {
    void navigator.clipboard?.writeText(conversation.handle);
    toast.success("Handle copied.");
  }

  function toggleStar(conversation: Conversation) {
    dispatch({ type: "toggleConversationStar", id: conversation.id });
    toast.success(
      conversation.starred ? "Removed from starred." : "Conversation starred.",
    );
  }

  function markUnread(conversation: Conversation) {
    dispatch({
      type: "setConversationUnread",
      id: conversation.id,
      unread: true,
    });
    toast.success("Marked unread.");
  }

  function toggleStatus(conversation: Conversation) {
    const next = conversation.status === "open" ? "closed" : "open";
    dispatch({ type: "setConversationStatus", id: conversation.id, status: next });
    toast.success(next === "open" ? "Conversation reopened." : "Conversation closed.");
  }

  async function deleteConversation(conversation: Conversation) {
    const confirmed = await confirm({
      title: `Delete conversation with ${conversation.customerName}?`,
      description:
        "The conversation and its messages are removed from this workspace.",
      confirmLabel: "Delete",
      variant: "destructive",
    });
    if (!confirmed) return;
    dispatch({ type: "deleteConversation", id: conversation.id });
    clearConversation();
    toast.success("Conversation deleted.");
  }

  function pickAttachment() {
    fileInputRef.current?.click();
  }

  function onFileChosen(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    const kind: MessageAttachment["kind"] = file.type.startsWith("image/")
      ? "image"
      : file.type.startsWith("video/")
        ? "video"
        : file.type.startsWith("audio/")
          ? "audio"
          : "document";
    setAttachment({
      id: makeId("att"),
      kind,
      fileName: file.name,
      sizeLabel: formatFileSize(file.size),
      file,
      tone:
        kind === "image"
          ? imageTones[Math.floor(Math.random() * imageTones.length)]
          : undefined,
    });
    event.target.value = "";
  }

  function insertEmoji(emoji: string) {
    setDraft((current) => `${current}${emoji}`);
    setEmojiOpen(false);
  }

  function applyQuickReply(text: string) {
    setDraft(text);
  }

  function draftWithAgent() {
    if (!selectedConversation) return;
    const firstName = selectedConversation.customerName.split(" ")[0];
    const suggestions = [
      `Hi ${firstName}, thanks for reaching out. I've checked and everything is on track — I'll send the details shortly.`,
      `Hi ${firstName}, good to hear from you. I can help with that. Would you like me to confirm the booking now?`,
      `Hi ${firstName}, thanks for your patience. I've attached what you need and I'm happy to jump on a call if that's easier.`,
    ];
    const suggestion = suggestions[aiIndex.current % suggestions.length];
    aiIndex.current += 1;
    setDraft(suggestion);
    toast.info("Draft inserted — review before sending.");
  }

  function sendMessage() {
    if (!selectedConversation) return;
    const content = draft.trim();
    if (!content && !attachment) return;
    const conversationId = selectedConversation.id;

    dispatch({
      type: "addMessage",
      message: {
        id: makeId("msg"),
        conversationId,
        sender: "agent",
        content,
        timestamp: new Date().toISOString(),
        status: "delivered",
        attachments: attachment ? [attachment] : undefined,
        reference: replyDraft
          ? { messageId: replyDraft.messageId, preview: replyDraft.preview }
          : null,
      },
    });
    if (selectedConversation.status === "closed") {
      dispatch({ type: "setConversationStatus", id: conversationId, status: "open" });
    }
    dispatch({ type: "markConversationRead", id: conversationId });

    setDraft("");
    setReplyDraft(null);
    setAttachment(null);
    setEmojiOpen(false);
    if (simulateReply) setTyping(conversationId);

    if (replyTimer.current) window.clearTimeout(replyTimer.current);
    if (simulateReply) replyTimer.current = window.setTimeout(() => {
      const replies = cannedOverride?.[selectedConversation.channel] ?? DEFAULT_CANNED_REPLIES[selectedConversation.channel];
      const reply = replies[replyIndex.current % replies.length];
      replyIndex.current += 1;
      dispatch({
        type: "addMessage",
        message: {
          id: makeId("msg"),
          conversationId,
          sender: "customer",
          content: reply,
          timestamp: new Date().toISOString(),
          status: "read",
        },
        unreadDelta: 0,
      });
      setTyping((current) => (current === conversationId ? null : current));
    }, 1300);
  }

  function startReply(message: Message) {
    const text =
      message.content.trim() ||
      message.attachments?.[0]?.fileName ||
      "Attachment";
    setReplyDraft({
      messageId: message.id,
      preview: text.length > 110 ? `${text.slice(0, 110)}…` : text,
    });
    setReactionFor(null);
  }

  function toggleReaction(message: Message, emoji: string) {
    const current = message.reactions ?? [];
    const existing = current.find((reaction) => reaction.emoji === emoji);
    let next = current;
    if (existing) {
      if (existing.mine) {
        next =
          existing.count <= 1
            ? current.filter((reaction) => reaction.emoji !== emoji)
            : current.map((reaction) =>
                reaction.emoji === emoji
                  ? { ...reaction, count: reaction.count - 1, mine: false }
                  : reaction,
              );
      } else {
        next = current.map((reaction) =>
          reaction.emoji === emoji
            ? { ...reaction, count: reaction.count + 1, mine: true }
            : reaction,
        );
      }
    } else {
      next = [...current, { emoji, count: 1, mine: true }];
    }
    dispatch({
      type: "updateMessage",
      id: message.id,
      patch: { reactions: next },
    });
    setReactionFor(null);
  }

  function retryMessage(message: Message) {
    dispatch({
      type: "updateMessage",
      id: message.id,
      patch: { status: "delivered" },
    });
    toast.success("Message sent again.");
  }

  async function removeMessage(message: Message) {
    const confirmed = await confirm({
      title: "Delete message?",
      description: "The message is removed from this conversation.",
      confirmLabel: "Delete",
      variant: "destructive",
    });
    if (!confirmed) return;
    dispatch({ type: "deleteMessage", id: message.id });
    toast.success("Message deleted.");
  }

  function openPreview(attachmentItem: MessageAttachment) {
    setPreview(attachmentItem);
  }

  const emailConnections = React.useMemo(() => {
    const map = new Map<
      string,
      { id: string; label: string; count: number; provider?: "gmail" }
    >();
    for (const conversation of sortedConversations) {
      if (conversation.channel !== "email") continue;
      const existing = map.get(conversation.connectionId);
      if (existing) existing.count += 1;
      else {
        map.set(conversation.connectionId, {
          id: conversation.connectionId,
          label: conversation.connectionLabel,
          count: 1,
          provider: conversation.connectionProvider,
        });
      }
    }
    return [...map.values()];
  }, [sortedConversations]);

  const emailCounts = {
    all: sortedConversations.filter(
      (conversation) => conversation.channel === "email",
    ).length,
    unread: sortedConversations.filter(
      (conversation) =>
        conversation.channel === "email" && conversation.unreadCount > 0,
    ).length,
    starred: sortedConversations.filter(
      (conversation) => conversation.channel === "email" && conversation.starred,
    ).length,
  };

  const emptyCopy = (() => {
    if (query.trim() || filter !== "all" || connectionId !== "all") {
      return {
        title: "No conversations match",
        description: "Try a different filter, mailbox or search.",
      };
    }
    if (channel === "all") {
      return {
        title: "No conversations yet",
        description: "New customer messages will appear here.",
      };
    }
    return {
      title: `No ${channelLabel(
        channel,
        channel === "email" ? emailTabProvider : undefined,
      )} conversations yet`,
      description: "New messages will appear here after someone gets in touch.",
    };
  })();

  const selectedChannelLabel =
    channel === "all"
      ? "All conversations"
      : channelLabel(
          channel,
          channel === "email" ? emailTabProvider : undefined,
        );

  return (
    <div className="lab-inbox-page">
      <LabPage
        className="lab-inbox-surface"
        title={
          <span className="lab-inbox-header-title">
            Inbox
            {unreadCount > 0 ? (
              <span className="lab-inbox-unread-pill">
                {unreadCount}<span className="max-[360px]:sr-only">&nbsp;unread</span>
              </span>
            ) : null}
          </span>
        }
        actions={
          <div className="lab-inbox-header-actions">
            {slots?.headerActions ?? (
              <>
            {slots?.headerActions ?? (
              <>
            <Button
              variant="outline"
              size="sm"
              aria-label="Comments"
              title="Comments"
              onClick={() => setCommentsOpen(true)}
            >
              <MessageCircleIcon className="size-4" />
              <span className="hidden sm:inline">Comments</span>
            </Button>
            <Button
              variant="outline"
              size="sm"
              aria-label="Manage channels"
              title="Manage channels"
              onClick={() => setChannelsOpen(true)}
            >
              <FilterIcon className="size-4" />
              <span className="hidden sm:inline">Manage channels</span>
            </Button>
              </>
            )}
              </>
            )}
          </div>
        }
        toolbar={
          <div
            className="lab-content-nav"
            role="tablist"
            aria-label="Inbox channels"
            onKeyDown={(event) => {
              if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
              event.preventDefault();
              const enabled = Array.from(
                event.currentTarget.querySelectorAll<HTMLButtonElement>("button:enabled"),
              );
              const current = enabled.indexOf(event.target as HTMLButtonElement);
              const next = event.key === "Home" ? 0
                : event.key === "End" ? enabled.length - 1
                : (current + (event.key === "ArrowRight" ? 1 : -1) + enabled.length) % enabled.length;
              enabled[next]?.focus();
              enabled[next]?.click();
            }}
          >
            {tabs.map((tab) => {
              const active = !callsOpen && channel === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  aria-disabled={tab.disabled}
                  disabled={tab.disabled}
                  title={tab.disabled ? "SMS is coming soon" : tab.label}
                  tabIndex={active ? 0 : -1}
                  onClick={() => {
                    setCallsOpen(false);
                    selectChannel(tab.id);
                  }}
                  className={cn(
                    "lab-inbox-channel-tab",
                    active && "is-active",
                    tab.disabled && "is-disabled",
                  )}
                >
                  <ChannelIcon
                    channel={tab.id}
                    provider={tab.id === "email" ? emailTabProvider : undefined}
                    className="size-4"
                  />
                  <span>{tab.label}</span>
                  {tab.count > 0 ? (
                    <span className="lab-inbox-tab-count">{tab.count}</span>
                  ) : null}
                </button>
              );
            })}
            {!hideCallsTab ? (
            <button
              type="button"
              role="tab"
              aria-selected={callsOpen}
              tabIndex={callsOpen ? 0 : -1}
              className={`lab-inbox-channel-tab${callsOpen ? " is-active" : ""}`}
              onClick={() => setCallsOpen(true)}
            >
              <PhoneIcon className="size-4" />
              <span>Calls</span>
              <span className="lab-inbox-tab-count">{callsCount}</span>
            </button>
            ) : null}
          </div>
        }
      >
        {callsOpen ? slots?.callsView?.({ onCountChange: setCallsCount }) : null}
        <div
          className={cn(
            "lab-inbox-body",
            selectedConversation && "has-thread",
            channel === "email" && selectedConversation && "is-email-open",
          )}
          style={callsOpen ? { display: "none" } : undefined}
        >
          <div
            className="lab-section lab-inbox-list"
            data-mode={channel === "email" ? "email" : "chat"}
          >
            {channel === "email" ? (
              <aside className="lab-mailbox-rail" aria-label="Mailbox">
                <p className="lab-mailbox-label">Mailbox</p>
                {(
                  [
                    ["all", "Inbox", emailCounts.all],
                    ["unread", "Unread", emailCounts.unread],
                    ["starred", "Starred", emailCounts.starred],
                  ] as const
                ).map(([id, label, count]) => (
                  <button
                    key={id}
                    type="button"
                    className={cn(
                      "lab-mailbox-folder",
                      filter === id && "is-active",
                    )}
                    onClick={() => selectFilter(id)}
                  >
                    <span>{label}</span>
                    {count > 0 ? <span>{count}</span> : null}
                  </button>
                ))}
                <p className="lab-mailbox-label lab-mailbox-label-spaced">
                  Mailboxes
                </p>
                <button
                  type="button"
                  className={cn(
                    "lab-mailbox-folder",
                    connectionId === "all" && "is-active",
                  )}
                  onClick={() => selectConnection("all")}
                >
                  <span className="flex min-w-0 items-center gap-1.5">
                    <ChannelIcon
                      channel="email"
                      provider={
                        emailConnections.every(
                          (connection) => connection.provider === "gmail",
                        )
                          ? "gmail"
                          : undefined
                      }
                      className="size-3 shrink-0"
                    />
                    <span className="truncate">All mailboxes</span>
                  </span>
                </button>
                {emailConnections.map((connection) => (
                  <button
                    key={connection.id}
                    type="button"
                    className={cn(
                      "lab-mailbox-folder",
                      connectionId === connection.id && "is-active",
                    )}
                    onClick={() => selectConnection(connection.id)}
                  >
                    <span className="truncate" title={connection.label}>
                      {connection.label}
                    </span>
                  </button>
                ))}
              </aside>
            ) : null}

            <div className="lab-inbox-list-main">
              <div className="lab-inbox-list-head">
                <div className="lab-inbox-list-title-row">
                  <p>{channel === "email" ? "Mail" : "Conversations"}</p>
                  <span>{filteredConversations.length}</span>
                </div>

                {channel !== "all" &&
                connectionOptions.length > 1 &&
                activeConnection ? (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="outline"
                        size="sm"
                        className="lab-connection-filter"
                      >
                        <ChannelIcon
                          channel={channel}
                          provider={activeConnection.provider}
                          className="size-3.5"
                        />
                        <span className="truncate">
                          {activeConnection.label}
                        </span>
                        <ChevronDownIcon className="size-3.5 shrink-0 text-muted-foreground" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start" className="w-64">
                      {connectionOptions.map((option) => (
                        <DropdownMenuItem
                          key={option.id}
                          onSelect={() => selectConnection(option.id)}
                          className={cn(
                            "flex items-center justify-between gap-4",
                            connectionId === option.id && "bg-secondary",
                          )}
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <ChannelIcon
                              channel={channel}
                              provider={option.provider}
                              className="size-3.5 shrink-0"
                            />
                            <span className="truncate">{option.label}</span>
                          </span>
                          <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                            {option.count}
                          </span>
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
                ) : null}

                <div className="lab-inbox-search">
                  <SearchIcon className="size-4 shrink-0" />
                  <input
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder={
                      channel === "email"
                        ? "Search mail…"
                        : "Search conversations…"
                    }
                    aria-label="Search conversations"
                  />
                </div>

                <div
                  className="lab-inbox-filters"
                  aria-label="Conversation filters"
                >
                  {filters.map((item) => {
                    const label =
                      item.id === "all" && channel === "email"
                        ? "Inbox"
                        : item.label;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        aria-pressed={filter === item.id}
                        onClick={() => selectFilter(item.id)}
                        className={cn(
                          "lab-inbox-filter",
                          filter === item.id && "is-active",
                        )}
                      >
                        {label}
                        <span className="lab-inbox-count">
                          {filterCounts[item.id]}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="lab-inbox-scroll">
                {filteredConversations.length ? (
                  filteredConversations.map((conversation) =>
                    conversation.channel === "email" ? (
                      <div
                        key={conversation.id}
                        className={cn(
                          "lab-mail-row",
                          selectedConversation?.id === conversation.id &&
                            "is-active",
                        )}
                        data-unread={conversation.unreadCount > 0}
                      >
                        <button
                          type="button"
                          className="lab-mail-star"
                          aria-label={
                            conversation.starred
                              ? "Unstar conversation"
                              : "Star conversation"
                          }
                          onClick={() => toggleStar(conversation)}
                        >
                          <StarIcon
                            className={cn(
                              "size-3.5",
                              conversation.starred &&
                                "fill-[var(--warning)] text-[var(--warning)]",
                            )}
                          />
                        </button>
                        <button
                          type="button"
                          className="lab-mail-main"
                          onClick={() => selectConversation(conversation)}
                        >
                          <span className="lab-mail-sender">
                            {conversation.customerName}
                          </span>
                          <span className="lab-mail-body">
                            <span className="lab-mail-subject">
                              {conversation.emailSubject ?? "(no subject)"}
                            </span>
                            <span className="lab-mail-snippet">
                              {" "}
                              — {messagePreview(lastMessageByConversation.get(conversation.id))}
                            </span>
                          </span>
                          {channel === "all" ? (
                            <ChannelIcon
                              channel="email"
                              provider={conversation.connectionProvider}
                              className="size-3 shrink-0"
                            />
                          ) : null}
                          <span className="lab-mail-time">
                            {formatConversationTime(conversation.lastMessageAt)}
                          </span>
                          {conversation.unreadCount > 0 ? (
                            <span className="lab-mail-unread-dot" />
                          ) : null}
                        </button>
                      </div>
                    ) : (
                      <div
                        key={conversation.id}
                        className={cn(
                          "lab-conversation",
                          selectedConversation?.id === conversation.id &&
                            "is-active",
                        )}
                        data-unread={conversation.unreadCount > 0}
                      >
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <button
                              type="button"
                              className="lab-conversation-avatar-button"
                              aria-label={`Quick contact info for ${conversation.customerName}`}
                            >
                              <ConversationAvatar
                                name={conversation.customerName}
                                tone={conversation.avatarTone}
                                channel={conversation.channel}
                                provider={conversation.connectionProvider}
                                online={conversation.online}
                              />
                            </button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent
                            align="start"
                            side="right"
                            className="w-72 p-0"
                          >
                            <div className="border-b p-4">
                              <div className="flex items-start gap-3">
                                <ConversationAvatar
                                  name={conversation.customerName}
                                  tone={conversation.avatarTone}
                                  size="lg"
                                />
                                <div className="min-w-0 flex-1">
                                  <p className="truncate text-sm font-semibold">
                                    {conversation.customerName}
                                  </p>
                                  <p className="truncate text-xs text-muted-foreground">
                                    {conversation.handle}
                                  </p>
                                  <div className="mt-2 flex flex-wrap gap-1">
                                    {conversation.unreadCount > 0 ? (
                                      <span className="lab-pill" data-tone="info">
                                        Unread
                                      </span>
                                    ) : null}
                                    {conversation.starred ? (
                                      <span className="lab-pill" data-tone="warning">
                                        Starred
                                      </span>
                                    ) : null}
                                    <span className="lab-pill">
                                      {channelLabel(
                                        conversation.channel,
                                        conversation.connectionProvider,
                                      )}
                                    </span>
                                  </div>
                                </div>
                              </div>
                            </div>
                            <div className="space-y-3 p-4">
                              <div>
                                <p className="lab-contact-label">
                                  {conversation.channel === "whatsapp"
                                    ? "Phone"
                                    : "Customer ID"}
                                </p>
                                <div className="flex items-center gap-2 rounded-md border bg-secondary/20 px-3 py-2">
                                  <span className="min-w-0 flex-1 truncate text-xs">
                                    {conversation.handle}
                                  </span>
                                  <button
                                    type="button"
                                    className="inline-flex items-center gap-1 rounded border px-2 py-1 text-[10px] font-medium text-muted-foreground hover:bg-secondary hover:text-foreground"
                                    onClick={() => copyHandle(conversation)}
                                  >
                                    <CopyIcon className="size-3" />
                                    CopyIcon
                                  </button>
                                </div>
                              </div>
                              <div>
                                <p className="lab-contact-label">
                                  Connected account
                                </p>
                                <p className="truncate text-xs">
                                  {conversation.connectionLabel}
                                </p>
                              </div>
                              <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                                <span>Last activity</span>
                                <span>
                                  {formatConversationTime(
                                    conversation.lastMessageAt,
                                  )}
                                </span>
                              </div>
                            </div>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                              onSelect={() => {
                                selectConversation(conversation);
                                setContactOpen(true);
                              }}
                            >
                              <UsersIcon className="mr-2 size-4" />
                              Contact details
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>

                        <button
                          type="button"
                          className="lab-conversation-main"
                          onClick={() => selectConversation(conversation)}
                        >
                          <span className="lab-conversation-top">
                            <span className="lab-conversation-name">
                              {conversation.customerName}
                            </span>
                            <span className="lab-conversation-time">
                              {formatConversationTime(
                                conversation.lastMessageAt,
                              )}
                            </span>
                          </span>
                          <span className="lab-conversation-preview">
                            <span className="lab-conversation-snippet">
                              {messagePreview(
                                lastMessageByConversation.get(conversation.id),
                              )}
                            </span>
                            {conversation.starred ? (
                              <StarIcon className="size-3 shrink-0 fill-[var(--warning)] text-[var(--warning)]" />
                            ) : null}
                            <ChannelIcon
                              channel={conversation.channel}
                              provider={conversation.connectionProvider}
                              className="size-3.5 shrink-0"
                            />
                            {conversation.unreadCount > 0 ? (
                              <span className="lab-unread-badge">
                                {conversation.unreadCount > 99
                                  ? "99+"
                                  : conversation.unreadCount}
                              </span>
                            ) : null}
                          </span>
                        </button>
                      </div>
                    ),
                  )
                ) : (
                  <div className="lab-inbox-list-empty">
                    <span className="lab-inbox-empty-icon">
                      {channel === "all" ? (
                        <MessageCircleIcon className="size-5" />
                      ) : (
                        <ChannelIcon
                          channel={channel}
                          provider={channel === "email" ? emailTabProvider : undefined}
                          className="size-5"
                        />
                      )}
                    </span>
                    <p>{emptyCopy.title}</p>
                    <p>{emptyCopy.description}</p>
                    {channel !== "all" ? (
                      <Button asChild variant="outline" size="sm">
                        <a href="/connections" onClick={(event) => { if (onNavigateItem) { event.preventDefault(); onNavigateItem("/connections"); } }}>Manage connections</a>
                      </Button>
                    ) : null}
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="lab-section lab-inbox-thread">
            {selectedConversation ? (
              <>
                <header className="lab-thread-head">
                  <button
                    type="button"
                    className="lab-icon-button lab-thread-back"
                    onClick={clearConversation}
                    aria-label="Back to conversations"
                  >
                    <ArrowLeftIcon className="size-4" />
                  </button>
                  <div className="lab-thread-identity">
                    <ConversationAvatar
                      name={selectedConversation.customerName}
                      tone={selectedConversation.avatarTone}
                      channel={selectedConversation.channel}
                      provider={selectedConversation.connectionProvider}
                      online={selectedConversation.online}
                    />
                    <div className="min-w-0">
                      <div className="lab-thread-name-row">
                        <h2 className="lab-thread-name">
                          {selectedConversation.channel === "email"
                            ? selectedConversation.emailSubject ??
                              "(no subject)"
                            : selectedConversation.customerName}
                        </h2>
                        <span className="lab-thread-channel">
                          <ChannelIcon
                            channel={selectedConversation.channel}
                            provider={selectedConversation.connectionProvider}
                            className="size-3"
                          />
                          {channelLabel(
                            selectedConversation.channel,
                            selectedConversation.connectionProvider,
                          )}
                        </span>
                        {selectedConversation.status === "closed" ? (
                          <span className="lab-thread-status" data-status="closed">
                            Closed
                          </span>
                        ) : null}
                      </div>
                      <p className="lab-thread-sub">
                        {selectedConversation.channel === "email"
                          ? `${selectedConversation.emailFrom ?? selectedConversation.handle} · ${selectedConversation.connectionLabel}`
                          : `${selectedConversation.handle} · ${selectedConversation.connectionLabel}`}
                        {selectedConversation.online &&
                        selectedConversation.channel !== "email" ? (
                          <span className="lab-thread-online">
                            <span />
                            Online
                          </span>
                        ) : null}
                      </p>
                    </div>
                  </div>
                  <div className="lab-thread-actions">
                    <Button
                      variant="ghost"
                      size="icon"
                      className="lab-thread-contact size-8"
                      aria-label="Contact details"
                      onClick={() => setContactOpen(true)}
                    >
                      <UsersIcon className="size-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-8"
                      aria-label={
                        selectedConversation.starred
                          ? "Unstar conversation"
                          : "Star conversation"
                      }
                      onClick={() => toggleStar(selectedConversation)}
                    >
                      <StarIcon
                        className={cn(
                          "size-4",
                          selectedConversation.starred &&
                            "fill-[var(--warning)] text-[var(--warning)]",
                        )}
                      />
                    </Button>
                    {!hideMarkUnread ? (
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-8 lab-thread-mark-unread"
                      aria-label="Mark unread"
                      onClick={() => markUnread(selectedConversation)}
                    >
                      <MailOpenIcon className="size-4" />
                    </Button>
                    ) : null}
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="size-8"
                          aria-label="Conversation actions"
                        >
                          <MoreVerticalIcon className="size-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-52">
                        <DropdownMenuItem
                          onSelect={() => setContactOpen(true)}
                        >
                          <UsersIcon className="mr-2 size-4" />
                          Contact details
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onSelect={() => {
                            void navigator.clipboard?.writeText(
                              selectedConversation.handle,
                            );
                            toast.success("Handle copied.");
                          }}
                        >
                          <CopyIcon className="mr-2 size-4" />
                          Copy handle
                        </DropdownMenuItem>
                        {!hideMarkUnread ? (
                          <DropdownMenuItem
                          onSelect={() => markUnread(selectedConversation)}
                        >
                          <MailIcon className="mr-2 size-4" />
                          Mark unread
                        </DropdownMenuItem>
                          ) : null}
                        <DropdownMenuSeparator />
                        {!hideStatusToggle ? (
                        <DropdownMenuItem
                          onSelect={() => toggleStatus(selectedConversation)}
                        >
                          {selectedConversation.status === "open" ? (
                            <>
                              <CheckIcon className="mr-2 size-4" />
                              Close conversation
                            </>
                          ) : (
                            <>
                              <RotateCcwIcon className="mr-2 size-4" />
                              Reopen conversation
                            </>
                          )}
                        </DropdownMenuItem>
                        ) : null}
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          className="text-destructive focus:text-destructive"
                          onSelect={() =>
                            void deleteConversation(selectedConversation)
                          }
                        >
                          <Trash2Icon className="mr-2 size-4" />
                          Delete conversation
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </header>

                {slots?.threadTop}
                <div className="lab-thread-body" ref={threadRef}>
                  {activeMessages.map((message, index) => {
                    const previous = activeMessages[index - 1];
                    const showDay =
                      !previous ||
                      previous.timestamp.slice(0, 10) !==
                        message.timestamp.slice(0, 10);
                    const isEmail =
                      selectedConversation.channel === "email";
                    const isAgent = message.sender === "agent";
                    const referenced = message.reference?.messageId
                      ? messageById.get(message.reference.messageId)
                      : null;
                    return (
                      <React.Fragment key={message.id}>
                        {showDay ? (
                          <span className="lab-thread-day">
                            {formatDayLabel(message.timestamp)}
                          </span>
                        ) : null}
                        <div
                          className={cn(
                            "lab-message-row",
                            isAgent && !isEmail && "is-agent",
                            isEmail && "is-email",
                          )}
                        >
                          {!isAgent && !isEmail ? (
                            <ConversationAvatar
                              name={selectedConversation.customerName}
                              tone={selectedConversation.avatarTone}
                              size="sm"
                            />
                          ) : null}
                          <div className="lab-message-stack">
                            <div
                              className={cn(
                                "lab-message-bubble-wrap",
                                actionsFor === message.id && "is-actions-open",
                              )}
                              onClick={(event) => {
                                if (
                                  (event.target as HTMLElement).closest("button")
                                ) {
                                  return;
                                }
                                setActionsFor((current) =>
                                  current === message.id ? null : message.id,
                                );
                              }}
                            >
                              <div
                                className={cn(
                                  "lab-message-bubble",
                                  isEmail && "is-email",
                                )}
                              >
                                {isEmail ? (
                                  <div className="lab-email-message-head">
                                    <span
                                      className="lab-email-avatar"
                                      data-tone={
                                        isAgent
                                          ? "lilac"
                                          : selectedConversation.avatarTone
                                      }
                                    >
                                      {isAgent
                                        ? "EC"
                                        : getInitials(
                                            selectedConversation.customerName,
                                          )}
                                    </span>
                                    <div className="min-w-0 flex-1">
                                      <p>
                                        {isAgent
                                          ? "Enoch Chirima"
                                          : selectedConversation.emailFrom ??
                                            selectedConversation.customerName}
                                      </p>
                                      <p>
                                        {isAgent
                                          ? `from ${selectedConversation.connectionLabel}`
                                          : `to ${selectedConversation.connectionLabel}`}
                                        <span className="mx-1.5">·</span>
                                        {formatTime(message.timestamp)}
                                      </p>
                                    </div>
                                  </div>
                                ) : null}

                                {message.reference ? (
                                  <div className="lab-message-reference">
                                    <span>
                                      {referenced?.sender === "agent"
                                        ? "You"
                                        : selectedConversation.customerName.split(
                                            " ",
                                          )[0]}
                                    </span>
                                    <p>{message.reference.preview}</p>
                                  </div>
                                ) : null}

                                {message.attachments?.map((item) => (
                                  <MessageAttachmentView
                                    key={item.id}
                                    attachment={item}
                                    onOpen={openPreview}
                                  />
                                ))}

                                {message.content ? (
                                  <p className="lab-message-text">
                                    {message.content}
                                  </p>
                                ) : null}
                              </div>

                              <div className="lab-message-actions">
                                <button
                                  type="button"
                                  aria-label="Reply to message"
                                  onClick={() => startReply(message)}
                                >
                                  <ReplyIcon className="size-3" />
                                </button>
                                <button
                                  type="button"
                                  aria-label="React to message"
                                  aria-expanded={reactionFor === message.id}
                                  onClick={() =>
                                    setReactionFor((current) =>
                                      current === message.id ? null : message.id,
                                    )
                                  }
                                >
                                  <SmileIcon className="size-3" />
                                </button>
                                <DropdownMenu>
                                  <DropdownMenuTrigger asChild>
                                    <button
                                      type="button"
                                      aria-label="Message actions"
                                    >
                                      <MoreVerticalIcon className="size-3" />
                                    </button>
                                  </DropdownMenuTrigger>
                                  <DropdownMenuContent align="end" className="w-44">
                                    <DropdownMenuItem
                                      onSelect={() => startReply(message)}
                                    >
                                      <ReplyIcon className="mr-2 size-4" />
                                      ReplyIcon
                                    </DropdownMenuItem>
                                    <DropdownMenuItem
                                      onSelect={() => setReactionFor(message.id)}
                                    >
                                      <SmileIcon className="mr-2 size-4" />
                                      React
                                    </DropdownMenuItem>
                                    <DropdownMenuSeparator />
                                    <DropdownMenuItem
                                      className="text-destructive focus:text-destructive"
                                      onSelect={() => void removeMessage(message)}
                                    >
                                      <Trash2Icon className="mr-2 size-4" />
                                      Delete message
                                    </DropdownMenuItem>
                                  </DropdownMenuContent>
                                </DropdownMenu>
                              </div>

                              {reactionFor === message.id ? (
                                slots?.reactionPicker ? slots.reactionPicker((emoji) => toggleReaction(message, emoji)) : (
                                <div className="lab-reaction-picker">
                                  {emojis.slice(0, 6).map((emoji) => (
                                    <button
                                      key={emoji}
                                      type="button"
                                      onClick={() =>
                                        toggleReaction(message, emoji)
                                      }
                                      aria-label={`React with ${emoji}`}
                                    >
                                      {emoji}
                                    </button>
                                  ))}
                                </div>
                                )
                              ) : null}
                            </div>

                            <div
                              className={cn(
                                "lab-message-meta",
                                isAgent && !isEmail && "is-agent",
                              )}
                            >
                              {message.reactions?.length ? (
                                <div className="lab-message-reactions">
                                  {message.reactions.map((reaction) => (
                                    <button
                                      key={reaction.emoji}
                                      type="button"
                                      aria-pressed={Boolean(reaction.mine)}
                                      onClick={() =>
                                        toggleReaction(message, reaction.emoji)
                                      }
                                    >
                                      <span>{reaction.emoji}</span>
                                      {reaction.count > 1 ? (
                                        <span>{reaction.count}</span>
                                      ) : null}
                                    </button>
                                  ))}
                                </div>
                              ) : null}
                              <span className="lab-message-receipt">
                                {formatTime(message.timestamp)}
                                {isAgent ? (
                                  <Receipt status={message.status} />
                                ) : null}
                                {isAgent && message.status === "failed" ? (
                                  <button
                                    type="button"
                                    className="lab-message-retry"
                                    onClick={() => retryMessage(message)}
                                  >
                                    <RotateCcwIcon className="size-3" />
                                    Retry
                                  </button>
                                ) : null}
                              </span>
                            </div>
                          </div>
                        </div>
                      </React.Fragment>
                    );
                  })}

                  {typing === selectedConversation.id ? (
                    <span className="lab-typing">
                      {selectedConversation.customerName.split(" ")[0]} is typing
                      <span className="lab-typing-dot" />
                      <span className="lab-typing-dot" />
                      <span className="lab-typing-dot" />
                    </span>
                  ) : null}
                </div>

                <footer className="lab-inbox-composer-footer">
                  <div className="lab-inbox-composer">
                    {replyDraft ? (
                      <div className="lab-composer-reply">
                        <div className="min-w-0">
                          <span>Replying to</span>
                          <p>{replyDraft.preview}</p>
                        </div>
                        <button
                          type="button"
                          aria-label="Cancel reply"
                          onClick={() => setReplyDraft(null)}
                        >
                          <XIcon className="size-3.5" />
                        </button>
                      </div>
                    ) : null}

                    {attachment ? (
                      <div className="lab-composer-reply">
                        <div className="flex min-w-0 items-center gap-2">
                          {React.createElement(
                            attachmentIcon(attachment.kind),
                            { className: "size-4 shrink-0" },
                          )}
                          <div className="min-w-0">
                            <span>Attached</span>
                            <p className="truncate">{attachment.fileName}</p>
                          </div>
                        </div>
                        <button
                          type="button"
                          aria-label="Remove attachment"
                          onClick={() => setAttachment(null)}
                        >
                          <XIcon className="size-3.5" />
                        </button>
                      </div>
                    ) : null}

                    <div className="lab-composer-toolbar">
                      <span className="lab-composer-mode">Reply</span>
                      <div className="lab-composer-toolbar-actions">
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-7 px-2"
                              aria-label="Quick reply"
                              title="Quick reply"
                            >
                              <ZapIcon className="size-3.5" />
                              <span className="hidden md:inline">
                                Quick reply
                              </span>
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-72">
                            {quickReplies.map((reply) => (
                              <DropdownMenuItem
                                key={reply}
                                onSelect={() => applyQuickReply(reply)}
                              >
                                {reply}
                              </DropdownMenuItem>
                            ))}
                          </DropdownMenuContent>
                        </DropdownMenu>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-7 px-2"
                          aria-label="Draft with agent"
                          title="Draft with agent"
                          onClick={draftWithAgent}
                          disabled={Boolean(draft.trim())}
                        >
                          <SparklesIcon className="size-3.5" />
                          <span className="hidden md:inline">Draft</span>
                        </Button>
                      </div>
                      <span className="lab-composer-channel">
                        <ChannelIcon
                          channel={selectedConversation.channel}
                          provider={selectedConversation.connectionProvider}
                          className="size-3"
                        />
                        {channelLabel(
                          selectedConversation.channel,
                          selectedConversation.connectionProvider,
                        )}
                      </span>
                    </div>

                    <form
                      ref={formRef}
                      className="lab-composer-row"
                      onSubmit={(event) => {
                        event.preventDefault();
                        sendMessage();
                      }}
                    >
                      <input
                        ref={fileInputRef}
                        type="file"
                        className="hidden"
                        onChange={onFileChosen}
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="size-9 shrink-0"
                        aria-label="Attach a file"
                        onClick={pickAttachment}
                      >
                        <PaperclipIcon className="size-4" />
                      </Button>
                      <Textarea
                        value={draft}
                        onChange={(event) => setDraft(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter" && !event.shiftKey) {
                            event.preventDefault();
                            formRef.current?.requestSubmit();
                          }
                        }}
                        placeholder={`Message ${selectedConversation.customerName.split(" ")[0]}…`}
                        aria-label="Reply message"
                        rows={1}
                        className="lab-composer-input"
                      />
                      {slots?.composerActions}
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="size-9 shrink-0"
                        aria-label="Choose emoji"
                        aria-expanded={emojiOpen}
                        onClick={() => setEmojiOpen((current) => !current)}
                      >
                        <SmileIcon className="size-4" />
                      </Button>
                      <Button
                        type="submit"
                        size="icon"
                        aria-label="Send message"
                        disabled={!draft.trim() && !attachment}
                        className="size-9 shrink-0"
                      >
                        <SendHorizontalIcon className="size-4" />
                      </Button>
                    </form>

                    {emojiOpen ? (
                      slots?.emojiPicker ? slots.emojiPicker(insertEmoji) : (
                      <div className="lab-emoji-popover">
                        {emojis.map((emoji) => (
                          <button
                            key={emoji}
                            type="button"
                            onClick={() => insertEmoji(emoji)}
                            aria-label={`Insert ${emoji}`}
                          >
                            {emoji}
                          </button>
                        ))}
                      </div>
                      )
                    ) : null}
                  </div>
                </footer>
              </>
            ) : (
              <div className="lab-inbox-empty-thread">
                <span className="lab-inbox-empty-thread-icon">
                  <MessageCircleIcon className="size-6" />
                </span>
                <h3>Select a conversation</h3>
                <p>View messages and reply.</p>
              </div>
            )}
          </div>

          {selectedConversation && slots?.contactDetails ? (
            <aside className="lab-section lab-inbox-contact-panel" aria-label="Contact details">
              {slots.contactDetails({ conversation: selectedConversation, messages: activeMessages, onCopy: () => copyHandle(selectedConversation), onToggleStar: () => toggleStar(selectedConversation) })}
            </aside>
          ) : null}
        </div>
      </LabPage>

      {slots?.commentsDialog?.({ open: commentsOpen, onOpenChange: setCommentsOpen })}
      {slots?.manageChannelsDialog?.({ open: channelsOpen, onOpenChange: setChannelsOpen, conversations: orgConversations })}

      <Sheet open={contactOpen} onOpenChange={setContactOpen}>
        <SheetContent
          side="right"
          className="w-[min(360px,94vw)] gap-0 overflow-y-auto p-0"
        >
          <SheetHeader className="border-b p-5">
            <SheetTitle>Contact details</SheetTitle>
            <SheetDescription className="sr-only">
              Contact information for {selectedChannelLabel}.
            </SheetDescription>
          </SheetHeader>
          {selectedConversation
            ? slots?.contactDetails?.({ conversation: selectedConversation, messages: activeMessages, onCopy: () => copyHandle(selectedConversation), onToggleStar: () => toggleStar(selectedConversation) })
            : null}
        </SheetContent>
      </Sheet>

      <Dialog
        open={Boolean(preview)}
        onOpenChange={(open) => {
          if (!open) setPreview(null);
        }}
      >
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>{preview?.fileName ?? "Attachment"}</DialogTitle>
            <DialogDescription className="capitalize">
              {preview ? `${preview.kind} · ${preview.sizeLabel}` : ""}
            </DialogDescription>
          </DialogHeader>
          {preview ? (
            preview.kind === "image" ? (
              <div
                className="flex aspect-[4/3] items-center justify-center rounded-xl text-white"
                style={{ background: preview.tone ?? imageTones[0] }}
              >
                <FileImageIcon className="size-10" />
              </div>
            ) : (
              <div className="flex items-center gap-3 rounded-xl border bg-secondary/20 p-5">
                <span className="grid size-11 place-items-center rounded-lg bg-secondary">
                  {React.createElement(attachmentIcon(preview.kind), {
                    className: "size-5",
                  })}
                </span>
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">
                    {preview.fileName}
                  </p>
                  <p className="text-xs capitalize text-muted-foreground">
                    {preview.kind} · {preview.sizeLabel}
                  </p>
                </div>
              </div>
            )
          ) : null}
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                toast.success("Download started — demo only.");
                setPreview(null);
              }}
            >
              <DownloadIcon className="size-4" />
              DownloadIcon
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

    </div>
  );
}
