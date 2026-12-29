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

interface SpeechRecognitionAlternativeLike {
  readonly transcript: string;
}

interface SpeechRecognitionResultLike {
  readonly isFinal: boolean;
  readonly length: number;
  readonly [index: number]: SpeechRecognitionAlternativeLike | undefined;
}

interface SpeechRecognitionResultListLike {
  readonly length: number;
  readonly [index: number]: SpeechRecognitionResultLike | undefined;
}

interface SpeechRecognitionEventLike {
  readonly resultIndex: number;
  readonly results: SpeechRecognitionResultListLike;
}

interface SpeechRecognitionErrorEventLike {
  readonly error: string;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  onstart: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionConstructorLike = new () => SpeechRecognitionLike;

type SpeechRecognitionWindow = Window & {
  SpeechRecognition?: SpeechRecognitionConstructorLike;
  webkitSpeechRecognition?: SpeechRecognitionConstructorLike;
};

function getSpeechRecognitionConstructor(): SpeechRecognitionConstructorLike | null {
  if (typeof window === "undefined") return null;
  const win = window as SpeechRecognitionWindow;
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

export interface UseBrowserVoiceInputOptions {
  onTranscript: (text: string) => void;
  disabled?: boolean;
}

export function useBrowserVoiceInput({
  onTranscript,
  disabled = false,
}: UseBrowserVoiceInputOptions): ComposerVoice | undefined {
  const [supported, setSupported] = React.useState(false);
  const [state, setState] = React.useState<VoiceState>("idle");
  const [seconds, setSeconds] = React.useState(0);

  const onTranscriptRef = React.useRef(onTranscript);
  const recognitionRef = React.useRef<SpeechRecognitionLike | null>(null);
  const finalTranscriptRef = React.useRef("");
  const interimTranscriptRef = React.useRef("");
  const cancelledRef = React.useRef(false);
  const erroredRef = React.useRef(false);

  onTranscriptRef.current = onTranscript;

  React.useEffect(() => {
    setSupported(getSpeechRecognitionConstructor() !== null);
  }, []);

  const clearTranscripts = React.useCallback(() => {
    finalTranscriptRef.current = "";
    interimTranscriptRef.current = "";
  }, []);

  const abortRecognition = React.useCallback(() => {
    const recognition = recognitionRef.current;
    recognitionRef.current = null;
    if (!recognition) return;
    recognition.onstart = null;
    recognition.onresult = null;
    recognition.onerror = null;
    recognition.onend = null;
    try {
      recognition.abort();
    } catch {
      // Ignore abort errors from already-ended recognition sessions.
    }
  }, []);

  const cancelAndReset = React.useCallback(() => {
    cancelledRef.current = true;
    erroredRef.current = false;
    abortRecognition();
    clearTranscripts();
    setSeconds(0);
    setState("idle");
  }, [abortRecognition, clearTranscripts]);

  React.useEffect(() => {
    if (disabled) {
      cancelAndReset();
    }
  }, [disabled, cancelAndReset]);

  React.useEffect(() => {
    return () => {
      cancelledRef.current = true;
      abortRecognition();
      clearTranscripts();
    };
  }, [abortRecognition, clearTranscripts]);

  React.useEffect(() => {
    if (state !== "recording") return;
    const timerId = window.setInterval(() => {
      setSeconds((current) => current + 1);
    }, 1000);
    return () => window.clearInterval(timerId);
  }, [state]);

  const onStart = React.useCallback(() => {
    if (disabled) return;
    const Recognition = getSpeechRecognitionConstructor();
    if (!Recognition) return;

    abortRecognition();
    cancelledRef.current = false;
    erroredRef.current = false;
    clearTranscripts();
    setSeconds(0);

    const recognition = new Recognition();
    recognition.continuous = true;
    recognition.interimResults = true;

    recognition.onstart = () => {
      if (recognitionRef.current !== recognition || cancelledRef.current) return;
      setState("recording");
    };

    recognition.onresult = (event) => {
      if (recognitionRef.current !== recognition || cancelledRef.current) return;
      const finalParts: string[] = [];
      const interimParts: string[] = [];
      for (let index = 0; index < event.results.length; index += 1) {
        const result = event.results[index];
        const chunk = result?.[0]?.transcript?.trim();
        if (!chunk) continue;
        if (result?.isFinal) {
          finalParts.push(chunk);
        } else {
          interimParts.push(chunk);
        }
      }
      finalTranscriptRef.current = finalParts.join(" ");
      interimTranscriptRef.current = interimParts.join(" ");
    };

    recognition.onerror = (event) => {
      if (recognitionRef.current !== recognition || cancelledRef.current) return;
      if (event.error === "aborted") return;
      erroredRef.current = true;
      clearTranscripts();
      setState(
        event.error === "not-allowed" || event.error === "service-not-allowed"
          ? "denied"
          : "failed",
      );
    };

    recognition.onend = () => {
      if (recognitionRef.current !== recognition) return;
      recognitionRef.current = null;
      if (cancelledRef.current) {
        clearTranscripts();
        setSeconds(0);
        setState("idle");
        return;
      }
      if (erroredRef.current) {
        clearTranscripts();
        setSeconds(0);
        return;
      }
      const transcript = [finalTranscriptRef.current, interimTranscriptRef.current]
        .filter(Boolean)
        .join(" ")
        .trim();
      clearTranscripts();
      setSeconds(0);
      setState("idle");
      if (transcript) {
        onTranscriptRef.current(transcript);
      }
    };

    recognitionRef.current = recognition;
    setState("permission-pending");
    try {
      recognition.start();
    } catch {
      if (recognitionRef.current === recognition) {
        recognitionRef.current = null;
      }
      erroredRef.current = true;
      clearTranscripts();
      setState("failed");
    }
  }, [abortRecognition, clearTranscripts, disabled]);

  const stopRecognition = React.useCallback(() => {
    const recognition = recognitionRef.current;
    if (!recognition) return;
    setState("processing");
    try {
      recognition.stop();
    } catch {
      if (recognitionRef.current === recognition) {
        recognitionRef.current = null;
      }
      erroredRef.current = true;
      clearTranscripts();
      setSeconds(0);
      setState("failed");
    }
  }, [clearTranscripts]);

  return React.useMemo<ComposerVoice | undefined>(() => {
    if (!supported) return undefined;
    return {
      state,
      recording: state === "recording",
      seconds,
      onStart,
      onStop: stopRecognition,
      onCancel: cancelAndReset,
      onInsert: stopRecognition,
      onRetry: onStart,
      onDismiss: cancelAndReset,
    };
  }, [supported, state, seconds, onStart, stopRecognition, cancelAndReset]);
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
