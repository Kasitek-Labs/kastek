import * as React from "react";
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCheck,
  ChevronDown,
  Copy,
  Download,
  FileAudio,
  FileImage,
  FileText,
  FileVideo,
  Filter,
  Mail,
  MailOpen,
  MessageCircle,
  MoreVertical,
  Paperclip,
  Phone,
  Reply,
  RotateCcw,
  Search,
  SendHorizontal,
  Smile,
  Sparkles,
  Star,
  Trash2,
  Users,
  X,
  Zap,
} from "@/shared/icons";
import { Link, useSearchParams } from "react-router";
import { toast } from "sonner";

import { Button } from "@kasitek-labs/ui/button";
import { useConfirmationDialog } from "@kasitek-labs/ui/confirmation-provider";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@kasitek-labs/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@kasitek-labs/ui/dropdown-menu";
import { Input } from "@kasitek-labs/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@kasitek-labs/ui/sheet";
import { Skeleton } from "@kasitek-labs/ui/skeleton";
import { Textarea } from "@kasitek-labs/ui/textarea";
import { cn } from "@kasitek-labs/ui/utils";

import type {
  Conversation,
  ConversationChannel,
  Message,
  MessageAttachment,
} from "@/shared/data/types";
import {
  formatConversationTime,
  formatDayLabel,
  formatShortDateTime,
  formatTime,
  getInitials,
} from "@/shared/lib/format";
import { LabPage } from "@/shared/components/lab-page";
import { useRealAuth } from "@/shared/auth/real-auth";
import { useDemoStore } from "@/shared/store/demo-store";
import { useMarketingStore } from "@/shared/marketing/marketing-store";
import { useAgentsStore } from "@/shared/agents/agents-store";
import { useAgentController } from "@/shared/agents/agent-controller";
import { AiTeamPill } from "@/shared/agents/components";
import { agentDetailPath } from "@/shared/agents/routes";
import { grantLevel } from "@/shared/agents/templates";
import {
  followUpStatusLabel,
  isLinkedReplyConversationId,
  linkedReplyMeta,
  mergeInboxConversations,
  mergeInboxMessages,
} from "@/shared/marketing/linked-outcomes";
import { InboxCommentsDialog } from "./inbox-comments-dialog";
import { InboxCallsView } from "./inbox-calls";
import { InboxContactDetails } from "./inbox-contact-details";
import { InboxManageChannelsDialog } from "./inbox-manage-channels-dialog";
import {
  ChannelIcon,
  ConversationAvatar,
  channelLabel,
} from "./inbox-meta";
import { useRealInbox } from "./real-inbox";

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

const cannedReplies: Record<ConversationChannel, string[]> = {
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
      new Date(right.lastMessageAt).getTime() -
      new Date(left.lastMessageAt).getTime(),
  );
}

function formatFileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function messagePreview(message: Message | undefined, fallback = "No messages yet") {
  if (!message) return fallback;
  const text = message.content.trim().replace(/\s+/g, " ");
  if (text) return text;
  const attachment = message.attachments?.[0];
  return attachment ? attachment.fileName : "Attachment";
}

function attachmentIcon(kind: MessageAttachment["kind"]) {
  if (kind === "image") return FileImage;
  if (kind === "video") return FileVideo;
  if (kind === "audio") return FileAudio;
  return FileText;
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
    return <AlertCircle className="size-3 text-[var(--kt-red)]" />;
  }
  if (status === "sent") return <Check className="size-3" />;
  if (status === "read") {
    return <CheckCheck className="size-3 text-[var(--kt-info)]" />;
  }
  return <CheckCheck className="size-3" />;
}

function MessageAttachmentView({
  attachment,
  onOpen,
}: {
  attachment: MessageAttachment;
  onOpen: (attachment: MessageAttachment) => void;
}) {
  const Icon = attachmentIcon(attachment.kind);
  const [imageFailed, setImageFailed] = React.useState(false);

  if (attachment.kind === "image") {
    return (
      <Button
        type="button"
        variant="ghost"
        className="lab-message-image grid h-auto justify-items-center rounded-lg p-0 font-normal text-inherit hover:bg-transparent"
        style={{ background: attachment.tone ?? imageTones[0] }}
        onClick={() => onOpen(attachment)}
      >
        {attachment.mediaUrl && !imageFailed ? (
          <img
            src={attachment.mediaUrl}
            alt={attachment.fileName}
            className="size-full object-cover"
            onError={() => setImageFailed(true)}
          />
        ) : (
          <FileImage className="size-5" />
        )}
        <span className="lab-message-image-label">
          <span className="truncate">{attachment.fileName}</span>
          <span>{attachment.sizeLabel}</span>
        </span>
      </Button>
    );
  }

  return (
    <Button
      type="button"
      variant="ghost"
      className="lab-message-file flex h-auto items-center justify-start gap-2 rounded-lg p-0 text-left font-normal text-inherit hover:bg-transparent"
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
      <Download className="size-3.5 shrink-0 text-muted-foreground" />
    </Button>
  );
}

export function InboxPage() {
  const { orgConversations, state, dispatch } = useDemoStore();
  const { state: marketingState, scopeKey: marketingScopeKey } = useMarketingStore();
  const realAuth = useRealAuth();
  const isRealGrowth = realAuth.mode === "real" && realAuth.product === "growth";
  const realInbox = useRealInbox(isRealGrowth, realAuth.activeWorkspaceId);
  const agentsStore = useAgentsStore();
  const agentController = useAgentController();
  const { confirm } = useConfirmationDialog();
  const [searchParams, setSearchParams] = useSearchParams();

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
  const [selectedFile, setSelectedFile] = React.useState<File | null>(null);
  const [sending, setSending] = React.useState(false);
  const [typing, setTyping] = React.useState<string | null>(null);
  const [reactionFor, setReactionFor] = React.useState<string | null>(null);
  const [actionsFor, setActionsFor] = React.useState<string | null>(null);
  const [emojiOpen, setEmojiOpen] = React.useState(false);
  const [preview, setPreview] = React.useState<MessageAttachment | null>(null);
  const [commentsOpen, setCommentsOpen] = React.useState(false);
  const [channelsOpen, setChannelsOpen] = React.useState(false);
  const [contactOpen, setContactOpen] = React.useState(false);
  const [linkedOverrides, setLinkedOverrides] = React.useState<
    Record<
      string,
      Partial<Pick<Conversation, "starred" | "status" | "unreadCount">>
    >
  >({});
  const [hiddenLinkedIds, setHiddenLinkedIds] = React.useState<Set<string>>(
    () => new Set(),
  );
  const [agentDraft, setAgentDraft] = React.useState<{
    conversationId: string;
    agentId: string;
    agentName: string;
    runId: string;
    evidence: string[];
  } | null>(null);
  const [handedOffLocally, setHandedOffLocally] = React.useState<Set<string>>(
    () => new Set(),
  );

  const replyIndex = React.useRef(0);
  const aiIndex = React.useRef(0);
  const replyTimer = React.useRef<number | null>(null);
  const threadRef = React.useRef<HTMLDivElement>(null);
  const formRef = React.useRef<HTMLFormElement>(null);
  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const lastReadId = React.useRef<string | null>(null);
  const sendingRef = React.useRef(false);

  React.useEffect(() => {
    setLinkedOverrides({});
    setHiddenLinkedIds(new Set());
  }, [marketingScopeKey]);

  React.useEffect(() => {
    setAgentDraft(null);
    setHandedOffLocally(new Set());
  }, [agentsStore.scope.key]);

  function isConversationHandedOff(conversationId: string) {
    if (handedOffLocally.has(conversationId)) return true;
    return agentsStore.runs.some(
      (run) =>
        run.sourceRef?.kind === "conversation" &&
        run.sourceRef.id === conversationId &&
        run.status === "handed_over",
    );
  }

  function preferredInboxAgent() {
    const active = agentsStore.agents.filter((agent) => agent.status === "active");
    const preferred = active.find((agent) =>
      ["sales-assistant", "lead-qualifier", "receptionist", "product-advisor", "customer-retention", "customer-support"].includes(
        agent.templateId ?? "",
      ),
    );
    return (
      (preferred && grantLevel(preferred.grants, "draft_reply") !== "denied" ? preferred : undefined) ??
      active.find((agent) => grantLevel(agent.grants, "draft_reply") !== "denied")
    );
  }

  function conversationRuns(conversationId: string) {
    return agentsStore.runs.filter(
      (run) => run.sourceRef?.kind === "conversation" && run.sourceRef.id === conversationId,
    );
  }

  function stopAgentForConversation(conversationId: string, reason: string) {
    const activeRuns = conversationRuns(conversationId).filter(
      (run) =>
        ["queued", "running", "awaiting_approval", "blocked"].includes(run.status) ||
        run.actions.some((action) => action.status === "pending" || action.status === "approved"),
    );
    for (const run of activeRuns) {
      agentController.handoverRunById(run.id, reason);
    }
    if (activeRuns.length) {
      setHandedOffLocally((current) => new Set(current).add(conversationId));
    }
    return activeRuns.length;
  }

  const conversations = React.useMemo(() => {
    if (isRealGrowth) return realInbox.conversations;
    return mergeInboxConversations(orgConversations, marketingState)
      .map((conversation) => {
        const override = linkedOverrides[conversation.id];
        return override ? { ...conversation, ...override } : conversation;
      })
      .filter((conversation) => !hiddenLinkedIds.has(conversation.id));
  }, [
    isRealGrowth,
    realInbox.conversations,
    orgConversations,
    marketingState,
    linkedOverrides,
    hiddenLinkedIds,
  ]);

  const messages = React.useMemo(
    () =>
      isRealGrowth
        ? realInbox.messages
        : mergeInboxMessages(state.messages, marketingState),
    [isRealGrowth, realInbox.messages, state.messages, marketingState],
  );

  const selectedId = searchParams.get("conversation");
  const selectedConversation =
    conversations.find((conversation) => conversation.id === selectedId) ?? null;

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

  const sortedConversations = React.useMemo(() => {
    return sortConversations(
      conversations.map((conversation) => {
        const latest = lastMessageByConversation.get(conversation.id);
        if (
          latest &&
          new Date(latest.timestamp).getTime() >
            new Date(conversation.lastMessageAt).getTime()
        ) {
          return { ...conversation, lastMessageAt: latest.timestamp };
        }
        return conversation;
      }),
    );
  }, [conversations, lastMessageByConversation]);

  const selectedLinkedMeta = React.useMemo(() => {
    if (
      isRealGrowth ||
      !selectedConversation ||
      !isLinkedReplyConversationId(selectedConversation.id)
    ) {
      return null;
    }
    return linkedReplyMeta(marketingState, selectedConversation.id);
  }, [isRealGrowth, marketingState, selectedConversation]);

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
  }, [messages, selectedConversation]);

  const messageById = React.useMemo(() => {
    const map = new Map<string, Message>();
    for (const message of activeMessages) map.set(message.id, message);
    return map;
  }, [activeMessages]);

  const unreadCount = conversations.reduce(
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
      count: conversations.length,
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
      count: conversations.filter(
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
    if (isRealGrowth) return;
    const outcomeId = searchParams.get("outcome");
    if (!outcomeId) return;
    const isReplyOutcome = marketingState.outcomes.some(
      (outcome) => outcome.id === outcomeId && outcome.kind === "reply",
    );
    if (!isReplyOutcome) return;
    const next = new URLSearchParams(searchParams);
    next.delete("outcome");
    next.set("conversation", `reply_${outcomeId}`);
    setSearchParams(next, { replace: true });
  }, [isRealGrowth, marketingState.outcomes, searchParams, setSearchParams]);

  React.useEffect(() => {
    setDraft("");
    setReplyDraft(null);
    setAttachment(null);
    setSelectedFile(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
    setEmojiOpen(false);
    setReactionFor(null);
    setActionsFor(null);
  }, [selectedConversation?.id]);

  React.useEffect(() => {
    if (!isRealGrowth || !selectedConversation) return;
    void realInbox
      .loadMessages(selectedConversation.id, selectedConversation.channel)
      .catch((caught) => {
        toast.error(
          caught instanceof Error ? caught.message : "Could not load messages.",
        );
      });
  }, [isRealGrowth, selectedConversation?.id, selectedConversation?.channel, realInbox.loadMessages]);

  React.useEffect(() => {
    if (!isRealGrowth || !selectedConversation) return;
    const conversationId = selectedConversation.id;
    const channel = selectedConversation.channel;
    const refresh = () => {
      if (document.visibilityState === "visible") {
        void realInbox.loadMessages(conversationId, channel).catch(() => {});
      }
    };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [isRealGrowth, selectedConversation?.id, selectedConversation?.channel, realInbox.loadMessages]);

  React.useEffect(() => {
    if (!selectedConversation) {
      lastReadId.current = null;
      return;
    }
    if (lastReadId.current === selectedConversation.id) return;
    lastReadId.current = selectedConversation.id;
    if (selectedConversation.unreadCount > 0) {
      if (isRealGrowth) {
        void realInbox.markRead(selectedConversation.id).catch((caught) => {
          toast.error(
            caught instanceof Error ? caught.message : "Could not mark conversation read.",
          );
        });
      } else if (isLinkedReplyConversationId(selectedConversation.id)) {
        const conversationId = selectedConversation.id;
        setLinkedOverrides((current) => ({
          ...current,
          [conversationId]: {
            ...current[conversationId],
            unreadCount: 0,
          },
        }));
      } else {
        dispatch({ type: "markConversationRead", id: selectedConversation.id });
      }
    }
  }, [dispatch, isRealGrowth, realInbox.markRead, selectedConversation]);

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
    setSearchParams({});
    setContactOpen(false);
  }

  function selectConnection(next: string) {
    setConnectionId(next);
    setSearchParams({});
    setContactOpen(false);
  }

  function selectFilter(next: InboxFilter) {
    setFilter(next);
    setSearchParams({});
    setContactOpen(false);
  }

  function selectConversation(conversation: Conversation) {
    setSearchParams({ conversation: conversation.id });
    setReactionFor(null);
    setActionsFor(null);
    setEmojiOpen(false);
  }

  function clearConversation() {
    setSearchParams({});
    setContactOpen(false);
  }

  function copyHandle(conversation: Conversation) {
    void navigator.clipboard?.writeText(conversation.handle);
    toast.success("Handle copied.");
  }

  async function toggleStar(conversation: Conversation) {
    if (isRealGrowth) {
      try {
        await realInbox.setStarred(conversation.id, !conversation.starred);
        toast.success(
          conversation.starred ? "Removed from starred." : "Conversation starred.",
        );
      } catch (caught) {
        toast.error(
          caught instanceof Error ? caught.message : "Could not update conversation.",
        );
      }
      return;
    }
    if (isLinkedReplyConversationId(conversation.id)) {
      const nextStarred = !conversation.starred;
      setLinkedOverrides((current) => ({
        ...current,
        [conversation.id]: {
          ...current[conversation.id],
          starred: nextStarred,
        },
      }));
    } else {
      dispatch({ type: "toggleConversationStar", id: conversation.id });
    }
    toast.success(
      conversation.starred ? "Removed from starred." : "Conversation starred.",
    );
  }

  function markUnread(conversation: Conversation) {
    if (isRealGrowth) {
      realInbox.setLocalConversation(conversation.id, { unreadCount: 1 });
      toast.success("Marked unread.");
      return;
    }
    if (isLinkedReplyConversationId(conversation.id)) {
      setLinkedOverrides((current) => ({
        ...current,
        [conversation.id]: { ...current[conversation.id], unreadCount: 1 },
      }));
    } else {
      dispatch({
        type: "setConversationUnread",
        id: conversation.id,
        unread: true,
      });
    }
    toast.success("Marked unread.");
  }

  function toggleStatus(conversation: Conversation) {
    const next = conversation.status === "open" ? "closed" : "open";
    if (isRealGrowth) {
      realInbox.setLocalConversation(conversation.id, { status: next });
      toast.success(next === "open" ? "Conversation reopened." : "Conversation closed.");
      return;
    }
    if (isLinkedReplyConversationId(conversation.id)) {
      setLinkedOverrides((current) => ({
        ...current,
        [conversation.id]: { ...current[conversation.id], status: next },
      }));
    } else {
      dispatch({ type: "setConversationStatus", id: conversation.id, status: next });
    }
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
    if (isRealGrowth) {
      try {
        await realInbox.deleteConversation(conversation.id);
        clearConversation();
        toast.success("Conversation deleted.");
      } catch (caught) {
        toast.error(
          caught instanceof Error ? caught.message : "Could not delete conversation.",
        );
      }
      return;
    }
    if (isLinkedReplyConversationId(conversation.id)) {
      setHiddenLinkedIds((current) => {
        const next = new Set(current);
        next.add(conversation.id);
        return next;
      });
      clearConversation();
      toast.success("Conversation hidden.");
      return;
    }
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
    if (
      isRealGrowth &&
      selectedConversation &&
      selectedConversation.channel !== "whatsapp"
    ) {
      event.target.value = "";
      toast.error("Attachments are available for WhatsApp conversations only.");
      return;
    }
    const kind: MessageAttachment["kind"] = file.type.startsWith("image/")
      ? "image"
      : file.type.startsWith("video/")
        ? "video"
        : file.type.startsWith("audio/")
          ? "audio"
          : "document";
    setSelectedFile(file);
    setAttachment({
      id: makeId("att"),
      kind,
      fileName: file.name,
      sizeLabel: formatFileSize(file.size),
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
    if (isConversationHandedOff(selectedConversation.id)) {
      toast.info("This conversation was handed over to a human. Agent drafts will not restart.");
      return;
    }
    const agent = preferredInboxAgent();
    if (!agent) {
      const firstName = selectedConversation.customerName.split(" ")[0];
      const suggestions = [
        `Hi ${firstName}, thanks for reaching out. I've checked and everything is on track — I'll send the details shortly.`,
        `Hi ${firstName}, good to hear from you. I can help with that. Would you like me to confirm the booking now?`,
        `Hi ${firstName}, thanks for your patience. I've attached what you need and I'm happy to jump on a call if that's easier.`,
      ];
      const suggestion = suggestions[aiIndex.current % suggestions.length];
      aiIndex.current += 1;
      setDraft(suggestion);
      toast.info("No active agent in this workspace. Inserted a local draft — review before sending.");
      return;
    }
    const convoMessages = messages.filter(
      (message) => message.conversationId === selectedConversation.id,
    );
    const latestMessage = convoMessages[convoMessages.length - 1];
    const sourceEventId = `conversation:${selectedConversation.id}:draft:${latestMessage?.id ?? latestMessage?.timestamp ?? selectedConversation.lastMessageAt}`;
    const result = agentController.requestRun(agent.id, {
      instruction: `Draft a concise reply to ${selectedConversation.customerName} about their latest ${selectedConversation.channel} message. Suggest one clear next step.`,
      trigger: "mention",
      sourceEventId,
      sourceRef: {
        kind: "conversation",
        id: selectedConversation.id,
        label: selectedConversation.customerName,
        href: "/growth/inbox",
      },
      context: {
        conversationId: selectedConversation.id,
        workspaceName: agentsStore.scope.label,
      },
    });
    if (!result.ok || !result.run) {
      toast.error(result.error ?? "Could not draft a reply with the agent.");
      return;
    }
    const draftAction = result.run.actions.find((action) => action.kind === "draft_reply");
    const suggestion =
      draftAction?.payload?.reply?.text ??
      result.run.outputs.find((output) => output.kind === "reply")?.detail;
    setAgentDraft({
      conversationId: selectedConversation.id,
      agentId: agent.id,
      agentName: agent.name,
      runId: result.run.id,
      evidence: result.run.evidence.map((item) => item.label),
    });
    if (suggestion) {
      setDraft(suggestion);
      toast.success(
        result.duplicate
          ? `Existing draft from ${agent.name} loaded — review before sending.`
          : `Draft from ${agent.name} inserted — review before sending.`,
      );
    } else {
      toast.info(
        result.run.status === "awaiting_approval"
          ? "Agent prepared work waiting for approval."
          : "Agent run created. Open the run to inspect.",
      );
    }
  }

  function takeOverConversation() {
    if (!selectedConversation || !agentDraft) return;
    const result = agentController.handoverRunById(
      agentDraft.runId,
      `Human takeover in Inbox · ${selectedConversation.customerName}`,
    );
    setHandedOffLocally((current) => new Set(current).add(selectedConversation.id));
    setAgentDraft(null);
    if (!result.ok) toast.error(result.error ?? "Could not record the takeover.");
    else toast.success("Conversation handed over. Agent follow-up was cancelled.");
  }

  async function sendMessage() {
    if (!selectedConversation) return;
    const content = draft.trim();
    if (!content && !attachment) return;
    const conversationId = selectedConversation.id;
    const stopped = stopAgentForConversation(
      conversationId,
      "Human replied in Inbox · obsolete agent reply cancelled",
    );
    if (stopped > 0) {
      toast.info("Agent follow-up cancelled because a human replied.");
    }
    if (agentDraft?.conversationId === conversationId) setAgentDraft(null);

    if (isRealGrowth) {
      if (sendingRef.current) return;
      if (attachment && selectedConversation.channel !== "whatsapp") {
        toast.error("Attachments are available for WhatsApp conversations only.");
        return;
      }
      if (attachment && !selectedFile) {
        toast.error("Choose a file to attach.");
        return;
      }
      sendingRef.current = true;
      setSending(true);
      try {
        if (selectedConversation.channel === "whatsapp" && selectedFile) {
          await realInbox.sendMedia(
            conversationId,
            selectedFile,
            content,
            replyDraft?.messageId ?? null,
          );
        } else {
          await realInbox.sendText(
            conversationId,
            content,
            replyDraft?.messageId ?? null,
            replyDraft?.preview ?? null,
          );
        }
        if (selectedConversation.status === "closed") {
          realInbox.setLocalConversation(conversationId, { status: "open" });
        }
        setDraft("");
        setReplyDraft(null);
        setAttachment(null);
        setSelectedFile(null);
        setEmojiOpen(false);
        if (fileInputRef.current) fileInputRef.current.value = "";
      } catch (caught) {
        toast.error(
          caught instanceof Error ? caught.message : "Could not send message.",
        );
      } finally {
        sendingRef.current = false;
        setSending(false);
      }
      return;
    }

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
      if (isLinkedReplyConversationId(conversationId)) {
        setLinkedOverrides((current) => ({
          ...current,
          [conversationId]: { ...current[conversationId], status: "open" },
        }));
      } else {
        dispatch({ type: "setConversationStatus", id: conversationId, status: "open" });
      }
    }
    dispatch({ type: "markConversationRead", id: conversationId });

    setDraft("");
    setReplyDraft(null);
    setAttachment(null);
    setEmojiOpen(false);
    setTyping(conversationId);

    if (replyTimer.current) window.clearTimeout(replyTimer.current);
    replyTimer.current = window.setTimeout(() => {
      const replies = cannedReplies[selectedConversation.channel];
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

  async function toggleReaction(message: Message, emoji: string) {
    if (isRealGrowth) {
      if (!selectedConversation) return;
      if (selectedConversation.channel !== "whatsapp") {
        setReactionFor(null);
        toast.error("Reactions are available for WhatsApp conversations only.");
        return;
      }
      const existing = (message.reactions ?? []).find(
        (reaction) => reaction.emoji === emoji,
      );
      try {
        await realInbox.reactToMessage(
          selectedConversation.id,
          message.id,
          emoji,
          Boolean(existing?.mine),
        );
      } catch (caught) {
        toast.error(
          caught instanceof Error ? caught.message : "Could not send reaction.",
        );
      }
      setReactionFor(null);
      return;
    }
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

  async function retryMessage(message: Message) {
    if (isRealGrowth) {
      if (!selectedConversation) return;
      try {
        await realInbox.retryMessage(selectedConversation.id, message.id);
        toast.success("Message sent again.");
      } catch (caught) {
        toast.error(
          caught instanceof Error ? caught.message : "Could not retry message.",
        );
      }
      return;
    }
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
    if (isRealGrowth) {
      if (!selectedConversation) return;
      try {
        await realInbox.deleteMessage(selectedConversation.id, message.id);
        toast.success("Message deleted.");
      } catch (caught) {
        toast.error(
          caught instanceof Error ? caught.message : "Could not delete message.",
        );
      }
      return;
    }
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
    if (isRealGrowth && realInbox.error && !realInbox.loading) {
      return {
        title: "Couldn't load conversations",
        description: realInbox.error,
      };
    }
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
            <Button
              variant="outline"
              size="sm"
              aria-label="Comments"
              title="Comments"
              onClick={() => setCommentsOpen(true)}
            >
              <MessageCircle className="size-4" />
              <span className="hidden sm:inline">Comments</span>
            </Button>
            <Button
              variant="outline"
              size="sm"
              aria-label="Manage channels"
              title="Manage channels"
              onClick={() => setChannelsOpen(true)}
            >
              <Filter className="size-4" />
              <span className="hidden sm:inline">Manage channels</span>
            </Button>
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
                <Button
                  key={tab.id}
                  type="button"
                  role="tab"
                  variant="ghost"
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
                    "lab-inbox-channel-tab h-auto min-h-0 justify-start rounded-none font-normal hover:bg-transparent",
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
                </Button>
              );
            })}
            <Button
              type="button"
              role="tab"
              variant="ghost"
              aria-selected={callsOpen}
              tabIndex={callsOpen ? 0 : -1}
              className={`lab-inbox-channel-tab h-auto min-h-0 justify-start rounded-none font-normal hover:bg-transparent${callsOpen ? " is-active" : ""}`}
              onClick={() => setCallsOpen(true)}
            >
              <Phone className="size-4" />
              <span>Calls</span>
              <span className="lab-inbox-tab-count">{callsCount}</span>
            </Button>
          </div>
        }
      >
        {callsOpen ? <InboxCallsView onCountChange={setCallsCount} /> : null}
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
                  <Button
                    key={id}
                    type="button"
                    variant="ghost"
                    className={cn(
                      "lab-mailbox-folder h-auto min-h-0 w-full justify-between rounded-none bg-transparent p-0 font-normal hover:bg-transparent",
                      filter === id && "is-active",
                    )}
                    onClick={() => selectFilter(id)}
                  >
                    <span>{label}</span>
                    {count > 0 ? <span>{count}</span> : null}
                  </Button>
                ))}
                <p className="lab-mailbox-label lab-mailbox-label-spaced">
                  Mailboxes
                </p>
                <Button
                  type="button"
                  variant="ghost"
                  className={cn(
                    "lab-mailbox-folder h-auto min-h-0 w-full justify-between rounded-none bg-transparent p-0 font-normal hover:bg-transparent",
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
                </Button>
                {emailConnections.map((connection) => (
                  <Button
                    key={connection.id}
                    type="button"
                    variant="ghost"
                    className={cn(
                      "lab-mailbox-folder h-auto min-h-0 w-full justify-between rounded-none bg-transparent p-0 font-normal hover:bg-transparent",
                      connectionId === connection.id && "is-active",
                    )}
                    onClick={() => selectConnection(connection.id)}
                  >
                    <span className="truncate" title={connection.label}>
                      {connection.label}
                    </span>
                  </Button>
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
                        <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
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
                  <Search className="size-4 shrink-0" />
                  <Input
                    className="h-auto min-h-0 rounded-none border-0 bg-transparent p-0 shadow-none focus-visible:ring-0"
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
                      <Button
                        key={item.id}
                        type="button"
                        variant="ghost"
                        aria-pressed={filter === item.id}
                        onClick={() => selectFilter(item.id)}
                        className={cn(
                          "lab-inbox-filter h-auto min-h-0 justify-start rounded-none font-normal hover:bg-transparent",
                          filter === item.id && "is-active",
                        )}
                      >
                        {label}
                        <span className="lab-inbox-count">
                          {filterCounts[item.id]}
                        </span>
                      </Button>
                    );
                  })}
                </div>
              </div>

              <div className="lab-inbox-scroll">
                {isRealGrowth && realInbox.loading && !filteredConversations.length ? (
                  <div
                    className="space-y-2 p-2"
                    aria-busy="true"
                    aria-label="Loading conversations"
                  >
                    {Array.from({ length: 5 }).map((_, index) => (
                      <div
                        key={index}
                        className="flex items-center gap-3 rounded-lg p-2"
                      >
                        <Skeleton className="size-9 shrink-0 rounded-full" />
                        <div className="min-w-0 flex-1 space-y-1.5">
                          <Skeleton className="h-3 w-1/2" />
                          <Skeleton className="h-2.5 w-3/4" />
                        </div>
                      </div>
                    ))}
                  </div>
                ) : filteredConversations.length ? (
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
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="lab-mail-star grid size-6 place-items-center rounded p-0 text-muted-foreground hover:bg-transparent hover:text-foreground"
                          aria-label={
                            conversation.starred
                              ? "Unstar conversation"
                              : "Star conversation"
                          }
                          onClick={() => toggleStar(conversation)}
                        >
                          <Star
                            className={cn(
                              "size-3.5",
                              conversation.starred &&
                                "fill-[var(--kt-warning)] text-[var(--kt-warning)]",
                            )}
                          />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          className="lab-mail-main flex h-auto min-h-0 flex-1 items-center justify-start gap-[7px] whitespace-normal rounded-none bg-transparent p-0 text-left font-normal hover:bg-transparent"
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
                              — {messagePreview(
                                lastMessageByConversation.get(conversation.id),
                                conversation.lastMessage,
                              )}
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
                        </Button>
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
                            <Button
                              type="button"
                              variant="ghost"
                              className="lab-conversation-avatar-button h-auto min-h-0 rounded-full bg-transparent p-0 hover:bg-transparent"
                              aria-label={`Quick contact info for ${conversation.customerName}`}
                            >
                              <ConversationAvatar
                                name={conversation.customerName}
                                tone={conversation.avatarTone}
                                channel={conversation.channel}
                                provider={conversation.connectionProvider}
                                online={conversation.online}
                              />
                            </Button>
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
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    className="inline-flex h-auto min-h-0 items-center gap-1 rounded border px-2 py-1 text-[10px] font-medium text-muted-foreground hover:bg-secondary hover:text-foreground"
                                    onClick={() => copyHandle(conversation)}
                                  >
                                    <Copy className="size-3" />
                                    Copy
                                  </Button>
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
                              <Users className="mr-2 size-4" />
                              Contact details
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>

                        <Button
                          type="button"
                          variant="ghost"
                          className="lab-conversation-main block h-auto min-h-0 w-full justify-start whitespace-normal rounded-none bg-transparent p-0 text-left font-normal hover:bg-transparent"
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
                                conversation.lastMessage,
                              )}
                            </span>
                            {conversation.starred ? (
                              <Star className="size-3 shrink-0 fill-[var(--kt-warning)] text-[var(--kt-warning)]" />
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
                        </Button>
                      </div>
                    ),
                  )
                ) : (
                  <div className="lab-inbox-list-empty">
                    <span className="lab-inbox-empty-icon">
                      {channel === "all" ? (
                        <MessageCircle className="size-5" />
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
                        <Link to="/growth/connections">Manage connections</Link>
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
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="lab-icon-button lab-thread-back"
                    onClick={clearConversation}
                    aria-label="Back to conversations"
                  >
                    <ArrowLeft className="size-4" />
                  </Button>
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
                      <Users className="size-4" />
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
                      <Star
                        className={cn(
                          "size-4",
                          selectedConversation.starred &&
                            "fill-[var(--kt-warning)] text-[var(--kt-warning)]",
                        )}
                      />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-8 lab-thread-mark-unread"
                      aria-label="Mark unread"
                      onClick={() => markUnread(selectedConversation)}
                    >
                      <MailOpen className="size-4" />
                    </Button>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="size-8"
                          aria-label="Conversation actions"
                        >
                          <MoreVertical className="size-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-52">
                        <DropdownMenuItem
                          onSelect={() => setContactOpen(true)}
                        >
                          <Users className="mr-2 size-4" />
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
                          <Copy className="mr-2 size-4" />
                          Copy handle
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onSelect={() => markUnread(selectedConversation)}
                        >
                          <Mail className="mr-2 size-4" />
                          Mark unread
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          onSelect={() => toggleStatus(selectedConversation)}
                        >
                          {selectedConversation.status === "open" ? (
                            <>
                              <Check className="mr-2 size-4" />
                              Close conversation
                            </>
                          ) : (
                            <>
                              <RotateCcw className="mr-2 size-4" />
                              Reopen conversation
                            </>
                          )}
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          className="text-destructive focus:text-destructive"
                          onSelect={() =>
                            void deleteConversation(selectedConversation)
                          }
                        >
                          <Trash2 className="mr-2 size-4" />
                          Delete conversation
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </header>

                <div className="lab-thread-body" ref={threadRef}>
                  {selectedLinkedMeta ? (
                    <section
                      aria-label="Campaign reply"
                      className="mb-3 rounded-lg border border-border bg-secondary/30 px-3 py-2.5 text-xs"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="lab-pill" data-tone="info">
                          Campaign reply
                        </span>
                        <strong className="min-w-0 break-words text-xs font-semibold text-foreground">
                          {selectedLinkedMeta.sourceTitle}
                        </strong>
                        {selectedLinkedMeta.campaignName &&
                        selectedLinkedMeta.campaignName !==
                          selectedLinkedMeta.sourceTitle ? (
                          <span className="min-w-0 break-words text-[11px] text-muted-foreground">
                            {selectedLinkedMeta.campaignName}
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-1.5 break-words text-[11px] leading-4 text-muted-foreground">
                        {[
                          selectedLinkedMeta.channel === "email"
                            ? "Email"
                            : "WhatsApp",
                          [
                            selectedLinkedMeta.contact?.name,
                            selectedLinkedMeta.contact?.phone,
                            selectedLinkedMeta.contact?.email,
                          ]
                            .filter(Boolean)
                            .join(" · "),
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] leading-4 text-muted-foreground">
                        <span>
                          {selectedLinkedMeta.assignment
                            ? `Assigned to ${selectedLinkedMeta.assignedTo}`
                            : "Unassigned"}
                        </span>
                        <span>
                          {selectedLinkedMeta.followUp
                            ? followUpStatusLabel(selectedLinkedMeta.followUp)
                            : "No follow-up scheduled"}
                        </span>
                        {selectedLinkedMeta.followUp?.status === "pending" ? (
                          <span>
                            Due{" "}
                            {formatShortDateTime(
                              new Date(
                                selectedLinkedMeta.followUp.dueAt,
                              ).toISOString(),
                            )}
                          </span>
                        ) : null}
                        {selectedLinkedMeta.outcome.reference ? (
                          <span>Ref {selectedLinkedMeta.outcome.reference}</span>
                        ) : null}
                        <Link
                          to="/growth/work"
                          className="underline underline-offset-2 hover:text-foreground"
                        >
                          Follow-ups
                        </Link>
                      </div>
                    </section>
                  ) : null}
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
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  className="size-5 rounded-[3px] p-0"
                                  aria-label="Reply to message"
                                  onClick={() => startReply(message)}
                                >
                                  <Reply className="size-3" />
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  className="size-5 rounded-[3px] p-0"
                                  aria-label="React to message"
                                  aria-expanded={reactionFor === message.id}
                                  onClick={() =>
                                    setReactionFor((current) =>
                                      current === message.id ? null : message.id,
                                    )
                                  }
                                >
                                  <Smile className="size-3" />
                                </Button>
                                <DropdownMenu>
                                  <DropdownMenuTrigger asChild>
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="icon"
                                      className="size-5 rounded-[3px] p-0"
                                      aria-label="Message actions"
                                    >
                                      <MoreVertical className="size-3" />
                                    </Button>
                                  </DropdownMenuTrigger>
                                  <DropdownMenuContent align="end" className="w-44">
                                    <DropdownMenuItem
                                      onSelect={() => startReply(message)}
                                    >
                                      <Reply className="mr-2 size-4" />
                                      Reply
                                    </DropdownMenuItem>
                                    <DropdownMenuItem
                                      onSelect={() => setReactionFor(message.id)}
                                    >
                                      <Smile className="mr-2 size-4" />
                                      React
                                    </DropdownMenuItem>
                                    <DropdownMenuSeparator />
                                    <DropdownMenuItem
                                      className="text-destructive focus:text-destructive"
                                      onSelect={() => void removeMessage(message)}
                                    >
                                      <Trash2 className="mr-2 size-4" />
                                      Delete message
                                    </DropdownMenuItem>
                                  </DropdownMenuContent>
                                </DropdownMenu>
                              </div>

                              {reactionFor === message.id ? (
                                <div className="lab-reaction-picker">
                                  {emojis.slice(0, 6).map((emoji) => (
                                    <Button
                                      key={emoji}
                                      type="button"
                                      variant="ghost"
                                      size="icon"
                                      className="grid size-6 place-items-center rounded-full p-0 text-sm font-normal leading-none hover:bg-transparent"
                                      onClick={() =>
                                        toggleReaction(message, emoji)
                                      }
                                      aria-label={`React with ${emoji}`}
                                    >
                                      {emoji}
                                    </Button>
                                  ))}
                                </div>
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
                                    <Button
                                      key={reaction.emoji}
                                      type="button"
                                      variant="ghost"
                                      aria-pressed={Boolean(reaction.mine)}
                                      className="h-auto min-h-0 gap-0 rounded-full px-[5px] py-0 text-[9px] leading-[15px] font-normal hover:bg-transparent"
                                      onClick={() =>
                                        toggleReaction(message, reaction.emoji)
                                      }
                                    >
                                      <span>{reaction.emoji}</span>
                                      {reaction.count > 1 ? (
                                        <span>{reaction.count}</span>
                                      ) : null}
                                    </Button>
                                  ))}
                                </div>
                              ) : null}
                              <span className="lab-message-receipt">
                                {formatTime(message.timestamp)}
                                {isAgent ? (
                                  <Receipt status={message.status} />
                                ) : null}
                                {isAgent && message.status === "failed" ? (
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    className="lab-message-retry h-auto min-h-0 justify-start rounded-none bg-transparent p-0 font-normal hover:bg-transparent"
                                    onClick={() => retryMessage(message)}
                                  >
                                    <RotateCcw className="size-3" />
                                    Retry
                                  </Button>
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
                    {agentDraft?.conversationId === selectedConversation.id ? (
                      <div className="lab-composer-reply" role="status">
                        <div className="min-w-0">
                          <span className="flex flex-wrap items-center gap-1.5">
                            <AiTeamPill>{agentDraft.agentName}</AiTeamPill>
                            Agent draft · pending human response
                          </span>
                          <p>
                            Review and edit before sending. Evidence:{" "}
                            {agentDraft.evidence.length ? agentDraft.evidence.join(", ") : "none"}.
                          </p>
                          <div className="mt-1 flex flex-wrap items-center gap-2">
                            <Button
                              type="button"
                              variant="ghost"
                              className="h-auto min-h-0 rounded border border-[var(--lab-line)] bg-transparent px-2 py-1 text-[11px] font-medium hover:border-[var(--kt-accent)] hover:bg-transparent"
                              onClick={takeOverConversation}
                            >
                              Take over conversation
                            </Button>
                            <Link
                              to={`${agentDetailPath(agentsStore.scope, agentDraft.agentId)}?tab=activity&run=${encodeURIComponent(agentDraft.runId)}`}
                              className="text-[11px] font-medium text-primary hover:underline"
                            >
                              Open agent run →
                            </Link>
                          </div>
                        </div>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label="Dismiss agent draft status"
                          className="size-[18px] rounded-[3px] p-0 text-muted-foreground hover:bg-transparent hover:text-foreground"
                          onClick={() => setAgentDraft(null)}
                        >
                          <X className="size-3.5" />
                        </Button>
                      </div>
                    ) : null}
                    {replyDraft ? (
                      <div className="lab-composer-reply">
                        <div className="min-w-0">
                          <span>Replying to</span>
                          <p>{replyDraft.preview}</p>
                        </div>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label="Cancel reply"
                          className="size-[18px] rounded-[3px] p-0 text-muted-foreground hover:bg-transparent hover:text-foreground"
                          onClick={() => setReplyDraft(null)}
                        >
                          <X className="size-3.5" />
                        </Button>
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
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label="Remove attachment"
                          className="size-[18px] rounded-[3px] p-0 text-muted-foreground hover:bg-transparent hover:text-foreground"
                          onClick={() => {
                            setAttachment(null);
                            setSelectedFile(null);
                            if (fileInputRef.current) fileInputRef.current.value = "";
                          }}
                        >
                          <X className="size-3.5" />
                        </Button>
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
                              <Zap className="size-3.5" />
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
                          title={
                            isConversationHandedOff(selectedConversation.id)
                              ? "Conversation handed over to a human"
                              : "Draft with agent"
                          }
                          onClick={draftWithAgent}
                          disabled={
                            Boolean(draft.trim()) ||
                            isConversationHandedOff(selectedConversation.id)
                          }
                        >
                          <Sparkles className="size-3.5" />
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
                        <Paperclip className="size-4" />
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
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="size-9 shrink-0"
                        aria-label="Choose emoji"
                        aria-expanded={emojiOpen}
                        onClick={() => setEmojiOpen((current) => !current)}
                      >
                        <Smile className="size-4" />
                      </Button>
                      <Button
                        type="submit"
                        size="icon"
                        aria-label="Send message"
                        disabled={sending || (!draft.trim() && !attachment)}
                        aria-busy={sending || undefined}
                        className="size-9 shrink-0"
                      >
                        <SendHorizontal className="size-4" />
                      </Button>
                    </form>

                    {emojiOpen ? (
                      <div className="lab-emoji-popover">
                        {emojis.map((emoji) => (
                          <Button
                            key={emoji}
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="grid size-[26px] place-items-center rounded-[5px] p-0 text-[15px] leading-none font-normal hover:bg-transparent"
                            onClick={() => insertEmoji(emoji)}
                            aria-label={`Insert ${emoji}`}
                          >
                            {emoji}
                          </Button>
                        ))}
                      </div>
                    ) : null}
                  </div>
                </footer>
              </>
            ) : (
              <div className="lab-inbox-empty-thread">
                <span className="lab-inbox-empty-thread-icon">
                  <MessageCircle className="size-6" />
                </span>
                <h3>Select a conversation</h3>
                <p>View messages and reply.</p>
              </div>
            )}
          </div>

          {selectedConversation ? (
            <aside className="lab-section lab-inbox-contact-panel" aria-label="Contact details">
              <InboxContactDetails
                conversation={selectedConversation}
                messages={activeMessages}
                onCopy={() => copyHandle(selectedConversation)}
                onToggleStar={() => toggleStar(selectedConversation)}
              />
            </aside>
          ) : null}
        </div>
      </LabPage>

      <InboxCommentsDialog
        open={commentsOpen}
        onOpenChange={setCommentsOpen}
      />
      <InboxManageChannelsDialog
        open={channelsOpen}
        onOpenChange={setChannelsOpen}
        conversations={conversations}
      />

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
          {selectedConversation ? (
            <InboxContactDetails
              conversation={selectedConversation}
              messages={activeMessages}
              onCopy={() => copyHandle(selectedConversation)}
              onToggleStar={() => toggleStar(selectedConversation)}
            />
          ) : null}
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
              preview.mediaUrl ? (
                <div className="flex max-h-[60vh] items-center justify-center overflow-hidden rounded-xl bg-secondary/20">
                  <img
                    src={preview.mediaUrl}
                    alt={preview.fileName}
                    className="max-h-[60vh] w-full object-contain"
                  />
                </div>
              ) : (
                <div
                  className="flex aspect-[4/3] items-center justify-center rounded-xl text-white"
                  style={{ background: preview.tone ?? imageTones[0] }}
                >
                  <FileImage className="size-10" />
                </div>
              )
            ) : preview.kind === "video" && preview.mediaUrl ? (
              <video
                controls
                src={preview.mediaUrl}
                className="max-h-[60vh] w-full rounded-xl"
              />
            ) : preview.kind === "audio" && preview.mediaUrl ? (
              <audio controls src={preview.mediaUrl} className="w-full" />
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
            {preview?.mediaUrl ? (
              <Button asChild variant="outline">
                <a
                  href={preview.mediaUrl}
                  target="_blank"
                  rel="noreferrer"
                  download={preview.fileName}
                >
                  <Download className="size-4" />
                  Download
                </a>
              </Button>
            ) : (
              <Button
                variant="outline"
                onClick={() => {
                  toast.info("Demo attachments can’t be downloaded.");
                }}
              >
                <Download className="size-4" />
                Download
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

    </div>
  );
}
