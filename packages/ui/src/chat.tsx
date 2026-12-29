"use client";

import * as React from "react";
import ReactMarkdown, { type Components, type Options as ReactMarkdownOptions } from "react-markdown";
import remarkGfm from "remark-gfm";
import type {
  ApprovalStatus,
  AttachmentChipProps,
  AttachmentListProps,
  AttachmentStatus,
  ChatAttachment,
  ChatComposerProps,
  ComposerError,
  ComposerModelPickerOptions,
  ComposerVariant,
  ComposerVoice,
  ContextOption,
  ContextPickerProps,
  ConversationBranch,
  ConversationComposerProps,
  ConversationDividerProps,
  ConversationLayoutProps,
  ConversationMessage,
  ConversationProps,
  ConversationSuggestion,
  ExecutionActivityProps,
  ExecutionActivitySummary,
  ExecutionLogEntry,
  ExecutionLogLevel,
  ExecutionLogProps,
  ExecutionStep,
  ExecutionStepStatus,
  ExecutionTraceProps,
  MessageAction,
  MessageActivity,
  MessageBubbleProps,
  MessageCitation,
  MessageFeedback,
  MessageFile,
  MessageRole,
  ModelEffort,
  ModelOption,
  ModelPickerProps,
  PermissionMode,
  ToolApprovalProps,
  ToolCallProps,
  ToolGroup,
  ToolOption,
  ToolStatus,
  VoiceInputProps,
  VoiceState,
} from "@kasitek/design/chat";

import { useDesignKit } from "./pilot-kit.js";
import { cn } from "./utils.js";

export type {
  ApprovalStatus,
  AttachmentChipProps,
  AttachmentListProps,
  AttachmentStatus,
  ChatAttachment,
  ChatComposerProps,
  ComposerError,
  ComposerModelPickerOptions,
  ComposerVariant,
  ComposerVoice,
  ContextOption,
  ContextPickerProps,
  ConversationBranch,
  ConversationComposerProps,
  ConversationDividerProps,
  ConversationLayoutProps,
  ConversationMessage,
  ConversationProps,
  ConversationSuggestion,
  ExecutionActivityProps,
  ExecutionActivitySummary,
  ExecutionLogEntry,
  ExecutionLogLevel,
  ExecutionLogProps,
  ExecutionStep,
  ExecutionStepStatus,
  ExecutionTraceProps,
  MessageAction,
  MessageActivity,
  MessageBubbleProps,
  MessageCitation,
  MessageFeedback,
  MessageFile,
  MessageRole,
  ModelEffort,
  ModelOption,
  ModelPickerProps,
  PermissionMode,
  ToolApprovalProps,
  ToolCallProps,
  ToolGroup,
  ToolOption,
  ToolStatus,
  VoiceInputProps,
  VoiceState,
};

export function ConversationLayout(props: ConversationLayoutProps) {
  const kit = useDesignKit();
  return <kit.ConversationLayout {...props} />;
}

export function Conversation(props: ConversationProps) {
  const kit = useDesignKit();
  return <kit.Conversation {...props} />;
}

export function ConversationDivider(props: ConversationDividerProps) {
  const kit = useDesignKit();
  return <kit.ConversationDivider {...props} />;
}

export function MessageBubble(props: MessageBubbleProps) {
  const kit = useDesignKit();
  return <kit.MessageBubble {...props} />;
}

export function ConversationComposer(props: ConversationComposerProps) {
  const kit = useDesignKit();
  return <kit.ConversationComposer {...props} />;
}

export function ChatComposer(props: ChatComposerProps) {
  const kit = useDesignKit();
  return <kit.ChatComposer {...props} />;
}

export function ModelPicker(props: ModelPickerProps) {
  const kit = useDesignKit();
  return <kit.ModelPicker {...props} />;
}

export function ContextPicker(props: ContextPickerProps) {
  const kit = useDesignKit();
  return <kit.ContextPicker {...props} />;
}

export function AttachmentList(props: AttachmentListProps) {
  const kit = useDesignKit();
  return <kit.AttachmentList {...props} />;
}

export function AttachmentChip(props: AttachmentChipProps) {
  const kit = useDesignKit();
  return <kit.AttachmentChip {...props} />;
}

export function VoiceInput(props: VoiceInputProps) {
  const kit = useDesignKit();
  return <kit.VoiceInput {...props} />;
}

export function ExecutionActivity(props: ExecutionActivityProps) {
  const kit = useDesignKit();
  return <kit.ExecutionActivity {...props} />;
}

export function ExecutionTrace(props: ExecutionTraceProps) {
  const kit = useDesignKit();
  return <kit.ExecutionTrace {...props} />;
}

export function ExecutionLog(props: ExecutionLogProps) {
  const kit = useDesignKit();
  return <kit.ExecutionLog {...props} />;
}

export function ToolCall(props: ToolCallProps) {
  const kit = useDesignKit();
  return <kit.ToolCall {...props} />;
}

export function ToolApproval(props: ToolApprovalProps) {
  const kit = useDesignKit();
  return <kit.ToolApproval {...props} />;
}

export function ProviderIcon(
  props: React.ComponentProps<typeof import("@kasitek/design/chat").ProviderIcon>,
) {
  const kit = useDesignKit();
  return <kit.ProviderIcon {...props} />;
}

export interface ChatMessageContentProps {
  content: string;
  /** `"plain"` renders verbatim text without requiring `SharedDesignProvider`. */
  format?: "markdown" | "plain";
  className?: string;
  resolveLink?: (href: string) => { href: string; external?: boolean } | null;
  remarkPlugins?: ReactMarkdownOptions["remarkPlugins"];
}

function sanitizeChatUrl(raw: string, kind: "link" | "image"): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) return null;
  if (trimmed.startsWith("//")) {
    try {
      const parsed = new URL(`https:${trimmed}`);
      return parsed.hostname ? `https:${trimmed}` : null;
    } catch {
      return null;
    }
  }
  const schemeMatch = /^([a-z][a-z0-9+.-]*):/i.exec(trimmed);
  if (schemeMatch) {
    const scheme = schemeMatch[1]!.toLowerCase();
    const allowed =
      kind === "image"
        ? scheme === "http" || scheme === "https"
        : scheme === "http" || scheme === "https" || scheme === "mailto";
    if (!allowed) return null;
    try {
      const parsed = new URL(trimmed);
      return parsed.protocol ? trimmed : null;
    } catch {
      return null;
    }
  }
  if (trimmed.startsWith("#") || /^(\/(?!\/)|\.{1,2}\/)/.test(trimmed)) {
    return trimmed;
  }
  return kind === "link" ? trimmed : null;
}

function isExternalHttpUrl(url: string): boolean {
  return /^https?:\/\//i.test(url);
}

/**
 * Safe message body renderer. `format="plain"` renders verbatim text directly
 * and does not require `SharedDesignProvider` (safe in Server Components and
 * plain-text transcript views). `format="markdown"` disables raw HTML, filters
 * unsafe URL schemes, supports host link rewriting, and replaces images with
 * a text placeholder.
 */
export function ChatMessageContent({
  content,
  format = "markdown",
  className,
  resolveLink,
  remarkPlugins,
}: ChatMessageContentProps) {
  if (format === "plain") {
    return (
      <div
        data-slot="chat-message-content"
        data-format="plain"
        className={cn("kt-chat-plain whitespace-pre-wrap break-words", className)}
      >
        {content}
      </div>
    );
  }

  const components: Components = {
    a: ({ href, title, children }) => {
      const safe = typeof href === "string" ? sanitizeChatUrl(href, "link") : null;
      if (!safe) {
        return <span className="kt-md-link-blocked">{children}</span>;
      }
      const resolved = resolveLink ? resolveLink(safe) : { href: safe, external: isExternalHttpUrl(safe) };
      if (!resolved) {
        return <span className="kt-md-link-blocked">{children}</span>;
      }
      const targetHref = sanitizeChatUrl(resolved.href, "link");
      if (!targetHref) {
        return <span className="kt-md-link-blocked">{children}</span>;
      }
      const external = resolved.external ?? isExternalHttpUrl(targetHref);
      return (
        <a
          href={targetHref}
          title={title}
          {...(external ? { target: "_blank", rel: "noopener noreferrer nofollow" } : {})}
        >
          {children}
        </a>
      );
    },
    img: ({ alt }) => (
      <span className="kt-md-image-blocked">
        {alt ? `[image: ${alt}]` : "[image]"}
      </span>
    ),
  };

  return (
    <div
      data-slot="chat-message-content"
      data-format="markdown"
      className={cn("kt-markdown", className)}
    >
      <ReactMarkdown
        remarkPlugins={[remarkGfm, ...(remarkPlugins ?? [])]}
        skipHtml
        urlTransform={(url, key) =>
          sanitizeChatUrl(url, key === "src" ? "image" : "link") ?? ""
        }
        components={components}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
