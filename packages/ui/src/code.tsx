"use client";

import * as React from "react";
import ReactMarkdown from "react-markdown";
import {
  PiArrowClockwise as RefreshIcon,
  PiCheck as CheckIcon,
  PiCode as InlineCodeIcon,
  PiCodeBlock as CodeBlockIcon,
  PiCopy as CopyIcon,
  PiEye as EyeIcon,
  PiFileText as FileTextIcon,
  PiLink as LinkIcon,
  PiList as ListIcon,
  PiListNumbers as ListOrderedIcon,
  PiQuotes as QuoteIcon,
  PiTextB as BoldIcon,
  PiTextH as HeadingIcon,
  PiTextItalic as ItalicIcon,
} from "react-icons/pi";

import { useDesignPilotKit } from "./pilot-kit.js";
import { Textarea } from "./textarea.js";
import { cn } from "./utils.js";

function sanitizeId(value: string) {
  return value.replace(/[^a-zA-Z0-9_-]/g, "") || "kt";
}

function clampPct(value: number, min: number, max: number) {
  const safe = Number.isFinite(value) ? value : 50;
  return Math.min(max, Math.max(min, Math.round(safe)));
}

const useIsoLayoutEffect =
  typeof window !== "undefined" ? React.useLayoutEffect : React.useEffect;

function useStacked<T extends HTMLElement>(
  ref: React.RefObject<T | null>,
  stackAt: number,
) {
  const [stacked, setStacked] = React.useState(false);
  useIsoLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (!(stackAt > 0)) {
      setStacked(false);
      return;
    }
    const measure = () => {
      const width = el.getBoundingClientRect().width;
      setStacked(width > 0 && width < stackAt);
    };
    measure();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", measure);
      return () => window.removeEventListener("resize", measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref, stackAt]);
  return stacked;
}

/* --------------------------------------------------------------------------
   Syntax highlighting
   -------------------------------------------------------------------------- */

type TokenKind =
  | "plain"
  | "comment"
  | "string"
  | "number"
  | "keyword"
  | "function"
  | "type"
  | "property"
  | "variable"
  | "tag";

type Token = { kind: TokenKind; value: string };

function tokenizePattern(
  code: string,
  pattern: RegExp,
  classify: (match: RegExpExecArray) => TokenKind,
): Token[] {
  const tokens: Token[] = [];
  let last = 0;
  pattern.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(code)) !== null) {
    if (!match[0]) {
      pattern.lastIndex += 1;
      continue;
    }
    if (match.index > last) {
      tokens.push({ kind: "plain", value: code.slice(last, match.index) });
    }
    tokens.push({ kind: classify(match), value: match[0] });
    last = match.index + match[0].length;
  }
  if (last < code.length) {
    tokens.push({ kind: "plain", value: code.slice(last) });
  }
  return tokens;
}

function tokenizeCode(code: string, language?: string): Token[] {
  const raw = (language ?? "").trim().toLowerCase();
  if (!raw || ["text", "txt", "plain", "plaintext"].includes(raw)) {
    return [{ kind: "plain", value: code }];
  }
  const family = raw.startsWith(".") ? raw.slice(1) : raw;
  if (
    [
      "ts",
      "tsx",
      "typescript",
      "js",
      "jsx",
      "javascript",
      "mjs",
      "cjs",
    ].includes(family)
  ) {
    return tokenizePattern(
      code,
      /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)|(\b0[xX][\da-fA-F]+\b|\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b)|(\b(?:as|async|await|break|case|catch|class|const|continue|debugger|default|delete|do|else|enum|export|extends|false|finally|for|from|function|get|if|implements|import|in|instanceof|interface|let|new|null|of|private|protected|public|readonly|return|set|static|super|switch|this|throw|true|try|type|typeof|undefined|var|void|while|with|yield)\b)|([A-Za-z_$][\w$]*(?=\s*\())|(\b[A-Z][A-Za-z0-9_$]*\b)|([A-Za-z_$][\w$]*(?=\s*:))/g,
      (m) =>
        m[1]
          ? "comment"
          : m[2]
            ? "string"
            : m[3]
              ? "number"
              : m[4]
                ? "keyword"
                : m[5]
                  ? "function"
                  : m[6]
                    ? "type"
                    : m[7]
                      ? "property"
                      : "plain",
    );
  }
  if (family === "json" || family === "jsonc") {
    return tokenizePattern(
      code,
      /("(?:\\.|[^"\\])*"(?=\s*:))|("(?:\\.|[^"\\])*")|(\b(?:true|false|null)\b)|(-?\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b)/g,
      (m) =>
        m[1]
          ? "property"
          : m[2]
            ? "string"
            : m[3]
              ? "keyword"
              : m[4]
                ? "number"
                : "plain",
    );
  }
  if (["bash", "sh", "shell", "zsh"].includes(family)) {
    return tokenizePattern(
      code,
      /(#[^\n]*)|("(?:\\.|[^"\\])*"|'[^']*')|(\$\{[^}]+\}|\$[\w@#?]+)|(\b(?:if|then|else|elif|fi|for|in|do|done|case|esac|while|function|export|local|return|echo|cd|set|source)\b)|(\b\d+(?:\.\d+)?\b)/g,
      (m) =>
        m[1]
          ? "comment"
          : m[2]
            ? "string"
            : m[3]
              ? "variable"
              : m[4]
                ? "keyword"
                : m[5]
                  ? "number"
                  : "plain",
    );
  }
  if (["py", "python"].includes(family)) {
    return tokenizePattern(
      code,
      /(#[^\n]*)|("""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|(\b(?:and|as|assert|async|await|break|class|continue|def|del|elif|else|except|False|finally|for|from|global|if|import|in|is|lambda|None|nonlocal|not|or|pass|raise|return|True|try|while|with|yield)\b)|(\b\d+(?:\.\d+)?\b)|(\b[A-Za-z_]\w*(?=\s*\())/g,
      (m) =>
        m[1]
          ? "comment"
          : m[2]
            ? "string"
            : m[3]
              ? "keyword"
              : m[4]
                ? "number"
                : m[5]
                  ? "function"
                  : "plain",
    );
  }
  if (["css", "scss", "less"].includes(family)) {
    return tokenizePattern(
      code,
      /(\/\*[\s\S]*?\*\/)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|(@[\w-]+)|([\w-]+(?=\s*:))|(#[0-9a-fA-F]{3,8}\b)|(\b\d+(?:\.\d+)?(?:px|rem|em|%|s|ms|vh|vw|dvh)?\b)/g,
      (m) =>
        m[1]
          ? "comment"
          : m[2]
            ? "string"
            : m[3]
              ? "keyword"
              : m[4]
                ? "property"
                : m[5]
                  ? "number"
                  : m[6]
                    ? "number"
                    : "plain",
    );
  }
  if (["html", "xml", "svg", "vue", "svelte"].includes(family)) {
    return tokenizePattern(
      code,
      /(<!--[\s\S]*?-->)|(<\/?[\w:-]+|\/?>)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|([\w:-]+(?=\s*=))/g,
      (m) =>
        m[1]
          ? "comment"
          : m[2]
            ? "tag"
            : m[3]
              ? "string"
              : m[4]
                ? "property"
                : "plain",
    );
  }
  if (["md", "markdown"].includes(family)) {
    return tokenizePattern(
      code,
      /(^#{1,6}\s[^\n]*)|(^```[^\n]*$)|(`[^`\n]+`)|(\*\*[^*\n]+\*\*|__[^_\n]+__|\*[^*\n]+\*|_[^_\n]+_)|(\[[^\]\n]*\]\([^)\n]*\))/gm,
      (m) =>
        m[1]
          ? "keyword"
          : m[2]
            ? "comment"
            : m[3]
              ? "string"
              : m[4]
                ? "type"
                : m[5]
                  ? "function"
                  : "plain",
    );
  }
  return tokenizePattern(
    code,
    /("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|(#[^\n]*)|(\b\d+(?:\.\d+)?\b)/g,
    (m) => (m[1] ? "string" : m[2] ? "comment" : m[3] ? "number" : "plain"),
  );
}

function renderTokens(tokens: Token[], keyPrefix: string): React.ReactNode {
  return tokens.map((token, index) =>
    token.kind === "plain" ? (
      token.value
    ) : (
      <span
        className={`kt-tok kt-tok-${token.kind}`}
        key={`${keyPrefix}-${index}`}
      >
        {token.value}
      </span>
    ),
  );
}

/* --------------------------------------------------------------------------
   Markdown
   -------------------------------------------------------------------------- */

function safeMarkdownUrl(url: string) {
  const value = url.trim();
  if (!value) return "";
  if (value.startsWith("#")) return value;
  if (/^(https?:|mailto:)/i.test(value)) return value;
  if (/^(\/(?!\/)|\.{1,2}\/)/.test(value)) return value;
  return "";
}

function markdownText(node: React.ReactNode): string {
  if (typeof node === "string" || typeof node === "number") {
    return String(node);
  }
  if (Array.isArray(node)) return node.map(markdownText).join("");
  if (React.isValidElement(node)) {
    const props = node.props as { children?: React.ReactNode };
    return markdownText(props.children);
  }
  return "";
}

function IconButton({
  label,
  title,
  className,
  children,
  ...props
}: Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "title"> & {
  label: string;
  title?: string;
}) {
  return (
    <button
      {...props}
      type="button"
      title={title ?? label}
      aria-label={label}
      className={cn("kt-btn kt-ghost kt-icon kt-sm", className)}
    >
      {children}
    </button>
  );
}

const markdownComponents = {
  a({ href, children }: { href?: string; children?: React.ReactNode }) {
    const safe = href ? safeMarkdownUrl(href) : "";
    if (!safe) return <span className="kt-md-link-blocked">{children}</span>;
    const external = /^https?:/i.test(safe);
    return (
      <a
        href={safe}
        target={external ? "_blank" : undefined}
        rel={external ? "noopener noreferrer" : undefined}
      >
        {children}
      </a>
    );
  },
  img({ alt }: { alt?: string }) {
    const label = alt?.trim() || "Image";
    return (
      <span
        className="kt-md-image"
        role="img"
        aria-label={`${label} (external image not loaded)`}
      >
        <EyeIcon size={14} aria-hidden="true" />
        <span>{label} — external images are not loaded</span>
      </span>
    );
  },
  pre({ children }: { children?: React.ReactNode }) {
    const child = Array.isArray(children) ? children[0] : children;
    let code = "";
    let language: string | undefined;
    if (React.isValidElement(child)) {
      const props = child.props as {
        children?: React.ReactNode;
        className?: string;
      };
      code = markdownText(props.children);
      const match = /language-([\w-]+)/.exec(props.className ?? "");
      language = match?.[1];
    } else {
      code = markdownText(children);
    }
    return <CodeBlock code={code.replace(/\n$/, "")} language={language} />;
  },
  code({ className, children }: { className?: string; children?: React.ReactNode }) {
    const match = /language-([\w-]+)/.exec(className ?? "");
    return (
      <code
        className={cn("kt-md-code", match ? `language-${match[1]}` : undefined)}
      >
        {children}
      </code>
    );
  },
};

export interface MarkdownProps {
  source?: string;
  children?: React.ReactNode;
  className?: string;
}

/**
 * Renders Markdown with raw HTML skipped, external images replaced by a text
 * placeholder and unsafe link protocols stripped.
 */
export function Markdown({ source, children, className }: MarkdownProps) {
  const kit = useDesignPilotKit();
  if (kit) {
    return (
      <kit.Markdown source={source} className={className}>
        {children}
      </kit.Markdown>
    );
  }
  const text = source ?? markdownText(children);
  return (
    <div data-slot="markdown" className={cn("kt-markdown", className)}>
      <ReactMarkdown
        skipHtml
        urlTransform={safeMarkdownUrl}
        components={markdownComponents}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}

/* --------------------------------------------------------------------------
   CodeBlock
   -------------------------------------------------------------------------- */

export interface CodeBlockProps {
  code: string;
  language?: string;
  title?: string;
  copyable?: boolean;
  highlight?: boolean;
  className?: string;
}

export function CodeBlock({
  code,
  language,
  title,
  copyable = true,
  highlight = true,
  className,
}: CodeBlockProps) {
  const kit = useDesignPilotKit();
  const [copied, setCopied] = React.useState(false);
  const preRef = React.useRef<HTMLPreElement>(null);

  React.useEffect(() => {
    if (!copied) return;
    const id = window.setTimeout(() => setCopied(false), 1800);
    return () => window.clearTimeout(id);
  }, [copied]);

  if (kit) {
    return (
      <kit.CodeBlock
        code={code}
        language={language}
        title={title}
        copyable={copyable}
        highlight={highlight}
        className={className}
      />
    );
  }

  const tokens = highlight
    ? tokenizeCode(code, language)
    : [{ kind: "plain" as const, value: code }];

  async function copy() {
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error("Clipboard unavailable");
      }
      await navigator.clipboard.writeText(code);
    } catch {
      const pre = preRef.current;
      if (pre) {
        const range = document.createRange();
        range.selectNodeContents(pre);
        const selection = window.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
      }
    }
    setCopied(true);
  }

  const label = title ?? language ?? "Code";
  const preLabel = title
    ? `${title} code`
    : language
      ? `${language} code`
      : "Code sample";
  return (
    <div data-slot="code-block" className={cn("kt-codeblock", className)}>
      <div className="kt-codeblock-bar">
        <span className="kt-codeblock-title">{label}</span>
        {copyable ? (
          <IconButton
            className="kt-codeblock-copy"
            label={copied ? "Copied" : "Copy code"}
            onClick={() => void copy()}
          >
            {copied ? (
              <CheckIcon aria-hidden="true" />
            ) : (
              <CopyIcon aria-hidden="true" />
            )}
          </IconButton>
        ) : null}
        <span className="kt-sr-only" role="status">
          {copied ? "Copied to clipboard" : ""}
        </span>
      </div>
      <pre
        ref={preRef}
        tabIndex={0}
        role="region"
        aria-label={preLabel}
        className="kt-codeblock-pre"
      >
        <code
          className={cn(
            "kt-codeblock-code",
            language ? `language-${language}` : undefined,
          )}
        >
          {renderTokens(tokens, "code")}
        </code>
      </pre>
    </div>
  );
}

/* --------------------------------------------------------------------------
   SplitPane
   -------------------------------------------------------------------------- */

interface SplitPaneProps {
  left: React.ReactNode;
  right: React.ReactNode;
  value?: number;
  defaultValue?: number;
  onChange?: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  largeStep?: number;
  leftLabel?: string;
  rightLabel?: string;
  separatorLabel?: string;
  height?: number | string;
  stackAt?: number;
  id?: string;
  className?: string;
}

function SplitPane({
  left,
  right,
  value,
  defaultValue = 50,
  onChange,
  min = 30,
  max = 70,
  step = 2,
  largeStep = 8,
  leftLabel = "First pane",
  rightLabel = "Second pane",
  separatorLabel = "Resize panes",
  height,
  stackAt = 520,
  id,
  className,
}: SplitPaneProps) {
  const lo = Math.max(0, Math.min(min, max));
  const hi = Math.min(100, Math.max(min, max));
  const [internal, setInternal] = React.useState(() =>
    clampPct(defaultValue, lo, hi),
  );
  const current = clampPct(value ?? internal, lo, hi);
  const currentRef = React.useRef(current);
  currentRef.current = current;
  const rootRef = React.useRef<HTMLDivElement>(null);
  const handleRef = React.useRef<HTMLDivElement>(null);
  const boxRef = React.useRef<DOMRect | null>(null);
  const draggingRef = React.useRef(false);
  const [dragging, setDragging] = React.useState(false);
  const stacked = useStacked(rootRef, stackAt);
  const uid = sanitizeId(React.useId());
  const base = sanitizeId(id ?? uid);
  const leftId = `${base}-left`;
  const rightId = `${base}-right`;
  const apply = React.useCallback(
    (next: number) => {
      const clamped = clampPct(next, lo, hi);
      if (value === undefined) setInternal(clamped);
      if (clamped !== currentRef.current) {
        currentRef.current = clamped;
        onChange?.(clamped);
      }
    },
    [value, onChange, lo, hi],
  );
  const resizeFromClientX = React.useCallback(
    (clientX: number) => {
      const box = boxRef.current ?? rootRef.current?.getBoundingClientRect();
      if (!box || box.width <= 0) return;
      apply(((clientX - box.left) / box.width) * 100);
    },
    [apply],
  );
  function stopDrag(pointerId?: number) {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    setDragging(false);
    boxRef.current = null;
    document.body.classList.remove("kt-split-resizing");
    const handle = handleRef.current;
    if (handle && pointerId !== undefined) {
      try {
        if (handle.hasPointerCapture(pointerId)) {
          handle.releasePointerCapture(pointerId);
        }
      } catch {
        /* Pointer capture can already be gone. */
      }
    }
  }
  React.useEffect(
    () => () => {
      document.body.classList.remove("kt-split-resizing");
    },
    [],
  );
  React.useEffect(() => {
    if (!stacked) return;
    draggingRef.current = false;
    setDragging(false);
    boxRef.current = null;
    document.body.classList.remove("kt-split-resizing");
  }, [stacked]);
  function onPointerDown(event: React.PointerEvent<HTMLDivElement>) {
    if (stacked) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    event.preventDefault();
    handleRef.current?.focus({ preventScroll: true });
    boxRef.current = rootRef.current?.getBoundingClientRect() ?? null;
    draggingRef.current = true;
    setDragging(true);
    document.body.classList.add("kt-split-resizing");
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      /* Pointer capture is best-effort. */
    }
    resizeFromClientX(event.clientX);
  }
  function onPointerMove(event: React.PointerEvent<HTMLDivElement>) {
    if (!draggingRef.current) return;
    event.preventDefault();
    resizeFromClientX(event.clientX);
  }
  function onPointerUp(event: React.PointerEvent<HTMLDivElement>) {
    stopDrag(event.pointerId);
  }
  function onPointerCancel(event: React.PointerEvent<HTMLDivElement>) {
    stopDrag(event.pointerId);
  }
  function onLostPointerCapture() {
    stopDrag();
  }
  function onKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (stacked) return;
    const delta = event.shiftKey ? largeStep : step;
    let next: number | null = null;
    if (event.key === "ArrowLeft") next = current - delta;
    else if (event.key === "ArrowRight") next = current + delta;
    else if (event.key === "Home") next = lo;
    else if (event.key === "End") next = hi;
    else if (event.key === "Enter" || event.key === " ") next = 50;
    if (next === null) return;
    event.preventDefault();
    apply(next);
  }
  function onDoubleClick() {
    if (!stacked) apply(50);
  }
  const style: React.CSSProperties & Record<`--${string}`, string> = {
    "--kt-split": `${current}%`,
    ...(height !== undefined
      ? {
          "--kt-split-height":
            typeof height === "number" ? `${height}px` : height,
        }
      : {}),
  };
  const valueText = `${current}% ${leftLabel}, ${100 - current}% ${rightLabel}`;
  return (
    <div
      ref={rootRef}
      id={id}
      className={cn("kt-split", className)}
      data-slot="split-pane"
      data-stacked={stacked ? "true" : undefined}
      style={style}
    >
      <section
        id={leftId}
        className="kt-pane kt-split-left"
        aria-label={leftLabel}
      >
        {left}
      </section>
      <div
        ref={handleRef}
        className="kt-split-handle"
        role="separator"
        aria-orientation="vertical"
        aria-label={separatorLabel}
        aria-valuemin={lo}
        aria-valuemax={hi}
        aria-valuenow={current}
        aria-valuetext={valueText}
        aria-controls={`${leftId} ${rightId}`}
        tabIndex={stacked ? -1 : 0}
        hidden={stacked || undefined}
        title="Drag to resize · Arrow keys adjust · Enter resets"
        data-dragging={dragging ? "true" : undefined}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onLostPointerCapture={onLostPointerCapture}
        onDoubleClick={onDoubleClick}
        onKeyDown={onKeyDown}
      >
        <span className="kt-split-grip" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
      </div>
      <section
        id={rightId}
        className="kt-pane kt-split-right"
        aria-label={rightLabel}
      >
        {right}
      </section>
    </div>
  );
}

/* --------------------------------------------------------------------------
   Editor
   -------------------------------------------------------------------------- */

export type EditorFormat = "markdown" | "json";

export interface EditorProps {
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  format?: EditorFormat;
  defaultFormat?: EditorFormat;
  onFormatChange?: (format: EditorFormat) => void;
  title?: string;
  sourceLabel?: string;
  previewLabel?: string;
  defaultSplit?: number;
  minSplit?: number;
  maxSplit?: number;
  height?: number | string;
  stackAt?: number;
  showHint?: boolean;
  toolbar?: boolean;
  toolbarLabel?: string;
  className?: string;
  id?: string;
}

type MarkdownActionId =
  | "bold"
  | "italic"
  | "inlineCode"
  | "heading"
  | "link"
  | "bulletList"
  | "orderedList"
  | "quote"
  | "codeBlock";

const FORMATS: readonly EditorFormat[] = ["markdown", "json"];
const FORMAT_LABELS: Record<EditorFormat, string> = {
  markdown: "Markdown",
  json: "JSON",
};

function applyMarkdownAction(
  text: string,
  selectionStart: number,
  selectionEnd: number,
  action: MarkdownActionId,
) {
  const from = Math.max(0, Math.min(selectionStart, text.length));
  const to = Math.max(from, Math.min(selectionEnd, text.length));
  const selected = text.slice(from, to);

  function wrap(before: string, after: string, placeholder: string) {
    const wrapped =
      selected.length > 0 &&
      from >= before.length &&
      text.slice(from - before.length, from) === before &&
      text.slice(to, to + after.length) === after;
    if (wrapped) {
      const value =
        text.slice(0, from - before.length) +
        selected +
        text.slice(to + after.length);
      return {
        value,
        start: from - before.length,
        end: from - before.length + selected.length,
      };
    }
    const body = selected || placeholder;
    const value = text.slice(0, from) + before + body + after + text.slice(to);
    const start = from + before.length;
    return { value, start, end: start + body.length };
  }

  function lineEdit(transform: (lines: string[]) => string[]) {
    const lineStart = text.lastIndexOf("\n", from - 1) + 1;
    let lineEnd = text.indexOf("\n", to);
    if (lineEnd === -1) lineEnd = text.length;
    const block = text.slice(lineStart, lineEnd);
    const lines = block.split("\n");
    const nextBlock = transform(lines).join("\n");
    const value = text.slice(0, lineStart) + nextBlock + text.slice(lineEnd);
    return {
      value,
      start: lineStart,
      end: lineStart + nextBlock.length,
    };
  }

  function toggleLinePrefix(prefix: string, pattern: RegExp) {
    return lineEdit((lines) => {
      const content = lines.filter((line) => line.trim().length > 0);
      const all =
        content.length > 0 && content.every((line) => pattern.test(line));
      return lines.map((line) => {
        if (!line.trim().length) return line;
        if (all) return line.replace(pattern, "");
        return prefix + line.replace(pattern, "");
      });
    });
  }

  switch (action) {
    case "bold":
      return wrap("**", "**", "bold text");
    case "italic":
      return wrap("*", "*", "italic text");
    case "inlineCode":
      return wrap("`", "`", "code");
    case "heading":
      return lineEdit((lines) => {
        const content = lines.filter((line) => line.trim().length > 0);
        const all =
          content.length > 0 &&
          content.every((line) => /^#{1,6}\s+/.test(line));
        return lines.map((line) => {
          if (!line.trim().length) return line;
          const next = line.replace(/^#{1,6}\s+/, "");
          return all ? next : `## ${next}`;
        });
      });
    case "bulletList":
      return toggleLinePrefix("- ", /^[-*+]\s+/);
    case "orderedList":
      return lineEdit((lines) => {
        const content = lines.filter((line) => line.trim().length > 0);
        const all =
          content.length > 0 &&
          content.every((line) => /^\d+\.\s+/.test(line));
        let index = 0;
        return lines.map((line) => {
          if (!line.trim().length) return line;
          const next = line.replace(/^\d+\.\s+/, "");
          if (all) return next;
          index += 1;
          return `${index}. ${next}`;
        });
      });
    case "quote":
      return toggleLinePrefix("> ", /^>\s?/);
    case "codeBlock": {
      const fence = "```";
      const body = selected || "code";
      const leading = from > 0 && text[from - 1] !== "\n" ? "\n" : "";
      const trailing = to < text.length && text[to] !== "\n" ? "\n" : "";
      const insert = `${leading}${fence}\n${body}\n${fence}${trailing}`;
      const value = text.slice(0, from) + insert + text.slice(to);
      const start = from + leading.length + fence.length + 1;
      return { value, start, end: start + body.length };
    }
    case "link": {
      if (selected) {
        const value = `${text.slice(0, from)}[${selected}](https://)${text.slice(to)}`;
        const start = from + selected.length + 3;
        return { value, start, end: start + "https://".length };
      }
      const label = "link text";
      const value = `${text.slice(0, from)}[${label}](https://)${text.slice(to)}`;
      const start = from + 1;
      return { value, start, end: start + label.length };
    }
    default:
      return { value: text, start: from, end: to };
  }
}

const MARKDOWN_ACTIONS: ReadonlyArray<{
  id: MarkdownActionId;
  label: string;
  shortcut?: string;
  keyshortcuts?: string;
  icon: React.ReactNode;
}> = [
  {
    id: "bold",
    label: "Bold",
    shortcut: "Ctrl+B",
    keyshortcuts: "Control+B Meta+B",
    icon: <BoldIcon aria-hidden="true" />,
  },
  {
    id: "italic",
    label: "Italic",
    shortcut: "Ctrl+I",
    keyshortcuts: "Control+I Meta+I",
    icon: <ItalicIcon aria-hidden="true" />,
  },
  {
    id: "inlineCode",
    label: "Inline code",
    icon: <InlineCodeIcon aria-hidden="true" />,
  },
  {
    id: "heading",
    label: "Heading",
    icon: <HeadingIcon aria-hidden="true" />,
  },
  {
    id: "link",
    label: "Link",
    shortcut: "Ctrl+K",
    keyshortcuts: "Control+K Meta+K",
    icon: <LinkIcon aria-hidden="true" />,
  },
  {
    id: "bulletList",
    label: "Bullet list",
    icon: <ListIcon aria-hidden="true" />,
  },
  {
    id: "orderedList",
    label: "Numbered list",
    icon: <ListOrderedIcon aria-hidden="true" />,
  },
  {
    id: "quote",
    label: "Blockquote",
    icon: <QuoteIcon aria-hidden="true" />,
  },
  {
    id: "codeBlock",
    label: "Code block",
    icon: <CodeBlockIcon aria-hidden="true" />,
  },
];

export function Editor({
  value,
  defaultValue = "",
  onChange,
  format,
  defaultFormat = "markdown",
  onFormatChange,
  title,
  sourceLabel,
  previewLabel = "Rendered preview",
  defaultSplit = 50,
  minSplit = 30,
  maxSplit = 70,
  height,
  stackAt = 520,
  showHint = true,
  toolbar = true,
  toolbarLabel = "Markdown formatting",
  className,
  id,
}: EditorProps) {
  const kit = useDesignPilotKit();
  const [internalFormat, setInternalFormat] =
    React.useState<EditorFormat>(defaultFormat);
  const activeFormat = format ?? internalFormat;
  const [internalValue, setInternalValue] = React.useState(defaultValue);
  const text = value ?? internalValue;
  const lo = Math.max(0, Math.min(minSplit, maxSplit));
  const hi = Math.min(100, Math.max(minSplit, maxSplit));
  const initialSplit = clampPct(defaultSplit, lo, hi);
  const [split, setSplit] = React.useState(initialSplit);
  const rootRef = React.useRef<HTMLDivElement>(null);
  const stacked = useStacked(rootRef, stackAt);
  const uid = sanitizeId(React.useId());
  const base = sanitizeId(id ?? uid);
  const tabRefs = React.useRef<Record<EditorFormat, HTMLButtonElement | null>>({
    markdown: null,
    json: null,
  });
  const textareaRef = React.useRef<HTMLTextAreaElement>(null);
  const pendingSelectionRef = React.useRef<{
    start: number;
    end: number;
  } | null>(null);
  const sourceId = `${base}-source`;

  useIsoLayoutEffect(() => {
    const pending = pendingSelectionRef.current;
    const textarea = textareaRef.current;
    if (!pending || !textarea) return;
    pendingSelectionRef.current = null;
    textarea.focus({ preventScroll: true });
    textarea.setSelectionRange(pending.start, pending.end);
  }, [text, activeFormat]);

  function updateValue(next: string) {
    if (value === undefined) setInternalValue(next);
    onChange?.(next);
  }

  function runMarkdownAction(action: MarkdownActionId) {
    const textarea = textareaRef.current;
    if (!textarea) return;
    const result = applyMarkdownAction(
      textarea.value,
      textarea.selectionStart ?? 0,
      textarea.selectionEnd ?? 0,
      action,
    );
    if (result.value === text) {
      textarea.focus({ preventScroll: true });
      textarea.setSelectionRange(result.start, result.end);
      return;
    }
    pendingSelectionRef.current = { start: result.start, end: result.end };
    updateValue(result.value);
  }

  function onToolbarKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    const buttons = Array.from(
      event.currentTarget.querySelectorAll<HTMLButtonElement>(
        "button:not(:disabled)",
      ),
    );
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (index < 0) return;
    let next: number | null = null;
    if (event.key === "ArrowRight") next = (index + 1) % buttons.length;
    else if (event.key === "ArrowLeft")
      next = (index - 1 + buttons.length) % buttons.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = buttons.length - 1;
    if (next === null) return;
    event.preventDefault();
    buttons[next]?.focus();
  }

  function onSourceKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (!toolbar || activeFormat !== "markdown") return;
    if (!(event.metaKey || event.ctrlKey) || event.altKey) return;
    const key = event.key.toLowerCase();
    const action =
      key === "b"
        ? "bold"
        : key === "i"
          ? "italic"
          : key === "k"
            ? "link"
            : null;
    if (!action) return;
    event.preventDefault();
    runMarkdownAction(action);
  }

  function selectFormat(next: EditorFormat) {
    if (next === activeFormat) return;
    if (format === undefined) setInternalFormat(next);
    onFormatChange?.(next);
  }

  function onTabKeyDown(event: React.KeyboardEvent<HTMLButtonElement>) {
    const index = FORMATS.indexOf(activeFormat);
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      nextIndex = (index + 1) % FORMATS.length;
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      nextIndex = (index - 1 + FORMATS.length) % FORMATS.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = FORMATS.length - 1;
    }
    if (nextIndex === null) return;
    event.preventDefault();
    const next = FORMATS[nextIndex];
    selectFormat(next);
    tabRefs.current[next]?.focus();
  }

  if (kit) {
    return (
      <kit.Editor
        value={value}
        defaultValue={defaultValue}
        onChange={onChange}
        format={format}
        defaultFormat={defaultFormat}
        onFormatChange={onFormatChange}
        title={title}
        sourceLabel={sourceLabel}
        previewLabel={previewLabel}
        defaultSplit={defaultSplit}
        minSplit={minSplit}
        maxSplit={maxSplit}
        height={height}
        stackAt={stackAt}
        showHint={showHint}
        toolbar={toolbar}
        toolbarLabel={toolbarLabel}
        className={className}
        id={id}
      />
    );
  }

  let jsonError: string | null = null;
  let jsonPretty = "";
  if (activeFormat === "json") {
    try {
      const parsed = JSON.parse(text);
      jsonPretty = JSON.stringify(parsed, null, 2) ?? "";
    } catch (error) {
      jsonError = error instanceof Error ? error.message : "Invalid JSON";
    }
  }
  const trimmed = text.trim();
  const wordCount = trimmed ? trimmed.split(/\s+/).length : 0;
  const meta =
    activeFormat === "markdown"
      ? `${wordCount} word${wordCount === 1 ? "" : "s"}`
      : jsonError
        ? "Invalid JSON"
        : "Valid JSON";
  const docTitle =
    title ?? (activeFormat === "markdown" ? "Document.md" : "Document.json");
  const sourceName =
    sourceLabel ??
    (activeFormat === "markdown" ? "Markdown source" : "JSON source");
  const resetLabel = `Reset ${initialSplit} / ${100 - initialSplit}`;
  const panelId = `${base}-panel`;
  return (
    <div
      ref={rootRef}
      id={id}
      className={cn("kt-editor", className)}
      data-slot="editor"
      data-format={activeFormat}
    >
      <div className="kt-editor-bar">
        <div className="kt-editor-tabs" role="tablist" aria-label="Document format">
          {FORMATS.map((item) => {
            const selected = item === activeFormat;
            return (
              <button
                ref={(node) => {
                  tabRefs.current[item] = node;
                }}
                id={`${base}-tab-${item}`}
                key={item}
                type="button"
                role="tab"
                className="kt-editor-tab"
                aria-selected={selected}
                aria-controls={panelId}
                tabIndex={selected ? 0 : -1}
                onClick={() => selectFormat(item)}
                onKeyDown={onTabKeyDown}
              >
                {FORMAT_LABELS[item]}
              </button>
            );
          })}
        </div>
        <span className="kt-editor-format-note">
          {activeFormat === "markdown"
            ? "Live preview · safe Markdown"
            : "Live preview · validated JSON"}
        </span>
      </div>
      <div
        className="kt-editor-body"
        id={panelId}
        role="tabpanel"
        aria-labelledby={`${base}-tab-${activeFormat}`}
      >
        <SplitPane
          leftLabel={sourceName}
          rightLabel={previewLabel}
          separatorLabel="Resize editor and preview"
          value={split}
          onChange={setSplit}
          min={minSplit}
          max={maxSplit}
          height={height}
          stackAt={stackAt}
          left={
            <>
              <div className="kt-pane-toolbar">
                <span className="kt-pane-title">
                  <FileTextIcon size={14} aria-hidden="true" />
                  <span>{docTitle}</span>
                </span>
                <span className="kt-pane-meta">
                  <span className="kt-editor-words">{meta}</span>
                </span>
              </div>
              {toolbar && activeFormat === "markdown" ? (
                <div
                  className="kt-editor-toolbar"
                  role="toolbar"
                  aria-label={toolbarLabel}
                  aria-controls={sourceId}
                  onKeyDown={onToolbarKeyDown}
                >
                  {MARKDOWN_ACTIONS.map((action) => (
                    <IconButton
                      key={action.id}
                      className="kt-editor-tool"
                      label={action.label}
                      title={
                        action.shortcut
                          ? `${action.label} (${action.shortcut})`
                          : action.label
                      }
                      aria-keyshortcuts={action.keyshortcuts}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => runMarkdownAction(action.id)}
                    >
                      {action.icon}
                    </IconButton>
                  ))}
                </div>
              ) : null}
              <textarea
                ref={textareaRef}
                id={sourceId}
                className="kt-editor-textarea"
                aria-label={sourceName}
                spellCheck={false}
                autoComplete="off"
                autoCapitalize="off"
                value={text}
                onKeyDown={onSourceKeyDown}
                onChange={(event) => updateValue(event.target.value)}
              />
            </>
          }
          right={
            <>
              <div className="kt-pane-toolbar">
                <span className="kt-pane-title">
                  <EyeIcon size={14} aria-hidden="true" />
                  <span>Preview</span>
                </span>
                <span className="kt-pane-meta">
                  <span className="kt-editor-readout">
                    {split}% / {100 - split}%
                  </span>
                </span>
              </div>
              <div
                className="kt-preview"
                tabIndex={0}
                role="document"
                aria-label={previewLabel}
              >
                {activeFormat === "markdown" ? (
                  <Markdown>{text}</Markdown>
                ) : jsonError ? (
                  <div className="kt-editor-error" role="status">
                    <strong>Invalid JSON</strong>
                    <span>{jsonError}</span>
                  </div>
                ) : (
                  <CodeBlock
                    code={jsonPretty}
                    language="json"
                    title="Formatted JSON"
                  />
                )}
              </div>
            </>
          }
        />
      </div>
      {showHint && !stacked ? (
        <div className="kt-editor-hint">
          <span className="kt-editor-hint-keys">
            <kbd>←</kbd>
            <kbd>→</kbd> resize <span aria-hidden="true">·</span>{" "}
            <kbd>Shift</kbd> 8% <span aria-hidden="true">·</span>{" "}
            <kbd>Home</kbd> / <kbd>End</kbd> {lo} / {hi}{" "}
            <span aria-hidden="true">·</span> <kbd>Enter</kbd> reset
          </span>
          <button
            type="button"
            className="kt-btn kt-ghost kt-sm"
            onClick={() => setSplit(initialSplit)}
          >
            <RefreshIcon aria-hidden="true" />
            {resetLabel}
          </button>
        </div>
      ) : null}
    </div>
  );
}

export const CodeEditor = Editor;

/* --------------------------------------------------------------------------
   CodeDiff
   -------------------------------------------------------------------------- */

export interface CodeDiffProps {
  before: string;
  after: string;
  language?: string;
  title?: string;
  beforeLabel?: string;
  afterLabel?: string;
  context?: number;
  highlight?: boolean;
  copyable?: boolean;
  className?: string;
}

type DiffOp =
  | { kind: "same"; text: string; oldLine: number; newLine: number }
  | { kind: "remove"; text: string; oldLine: number }
  | { kind: "add"; text: string; newLine: number };

type DiffRow =
  | DiffOp
  | { kind: "gap"; count: number };

function splitCodeLines(value: string) {
  if (!value) return [];
  const normalized = value.replace(/\r\n?/g, "\n");
  return normalized.endsWith("\n")
    ? normalized.slice(0, -1).split("\n")
    : normalized.split("\n");
}

function compareLines(before: string[], after: string[]): DiffOp[] {
  const n = before.length;
  const m = after.length;
  const ops: DiffOp[] = [];
  if ((n + 1) * (m + 1) > 1_200_000) {
    let oldLine = 1;
    let newLine = 1;
    before.forEach((text) =>
      ops.push({ kind: "remove", text, oldLine: oldLine++ }),
    );
    after.forEach((text) =>
      ops.push({ kind: "add", text, newLine: newLine++ }),
    );
    return ops;
  }
  const width = m + 1;
  const table = new Uint32Array((n + 1) * width);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      table[i * width + j] =
        before[i] === after[j]
          ? table[(i + 1) * width + j + 1] + 1
          : Math.max(
              table[(i + 1) * width + j],
              table[i * width + j + 1],
            );
    }
  }
  let i = 0;
  let j = 0;
  let oldLine = 1;
  let newLine = 1;
  while (i < n && j < m) {
    if (before[i] === after[j]) {
      ops.push({
        kind: "same",
        text: before[i],
        oldLine: oldLine++,
        newLine: newLine++,
      });
      i += 1;
      j += 1;
    } else if (table[(i + 1) * width + j] >= table[i * width + j + 1]) {
      ops.push({ kind: "remove", text: before[i], oldLine: oldLine++ });
      i += 1;
    } else {
      ops.push({ kind: "add", text: after[j], newLine: newLine++ });
      j += 1;
    }
  }
  while (i < n) {
    ops.push({ kind: "remove", text: before[i], oldLine: oldLine++ });
    i += 1;
  }
  while (j < m) {
    ops.push({ kind: "add", text: after[j], newLine: newLine++ });
    j += 1;
  }
  return ops;
}

function diffRows(ops: DiffOp[], context: number): DiffRow[] {
  const changed = ops
    .map((op, index) => (op.kind === "same" ? -1 : index))
    .filter((index) => index >= 0);
  if (!changed.length) return [];
  const showAll = !Number.isFinite(context) || context < 0;
  const include = new Set<number>();
  if (showAll) {
    ops.forEach((_, index) => include.add(index));
  } else {
    const pad = Math.max(0, Math.floor(context));
    for (const index of changed) {
      for (
        let cursor = Math.max(0, index - pad);
        cursor <= Math.min(ops.length - 1, index + pad);
        cursor += 1
      ) {
        include.add(cursor);
      }
    }
  }
  const rows: DiffRow[] = [];
  let index = 0;
  while (index < ops.length) {
    if (include.has(index)) {
      rows.push(ops[index]);
      index += 1;
      continue;
    }
    const start = index;
    while (index < ops.length && !include.has(index)) index += 1;
    rows.push({ kind: "gap", count: index - start });
  }
  return rows;
}

function unifiedDiff(ops: DiffOp[]) {
  return ops
    .map(
      (op) =>
        `${op.kind === "add" ? "+" : op.kind === "remove" ? "-" : " "}${op.text}`,
    )
    .join("\n");
}

export function CodeDiff({
  before,
  after,
  language,
  title = "Code changes",
  beforeLabel = "Before",
  afterLabel = "After",
  context = 3,
  highlight = true,
  copyable = true,
  className,
}: CodeDiffProps) {
  const kit = useDesignPilotKit();
  const [copied, setCopied] = React.useState(false);
  const bodyRef = React.useRef<HTMLDivElement>(null);
  const ops = compareLines(splitCodeLines(before), splitCodeLines(after));
  const added = ops.filter((op) => op.kind === "add").length;
  const removed = ops.filter((op) => op.kind === "remove").length;
  const rows = diffRows(ops, context);
  const copyText = `--- ${beforeLabel}\n+++ ${afterLabel}\n${unifiedDiff(ops)}`;

  React.useEffect(() => {
    if (!copied) return;
    const id = window.setTimeout(() => setCopied(false), 1800);
    return () => window.clearTimeout(id);
  }, [copied]);

  if (kit) {
    return (
      <kit.CodeDiff
        before={before}
        after={after}
        language={language}
        title={title}
        beforeLabel={beforeLabel}
        afterLabel={afterLabel}
        context={context}
        highlight={highlight}
        copyable={copyable}
        className={className}
      />
    );
  }

  async function copy() {
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error("Clipboard unavailable");
      }
      await navigator.clipboard.writeText(copyText);
    } catch {
      const body = bodyRef.current;
      if (body) {
        const range = document.createRange();
        range.selectNodeContents(body);
        const selection = window.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
      }
    }
    setCopied(true);
  }

  return (
    <div data-slot="code-diff" className={cn("kt-code-diff", className)}>
      <div className="kt-code-diff-bar">
        <span className="kt-code-diff-title">{title}</span>
        <span
          className="kt-code-diff-stats"
          aria-label={`${added} added, ${removed} removed`}
        >
          <span data-kind="add">+{added}</span>
          <span data-kind="remove">-{removed}</span>
        </span>
        {copyable ? (
          <IconButton
            className="kt-code-diff-copy"
            label={copied ? "Copied" : "Copy diff"}
            onClick={() => void copy()}
          >
            {copied ? (
              <CheckIcon aria-hidden="true" />
            ) : (
              <CopyIcon aria-hidden="true" />
            )}
          </IconButton>
        ) : null}
        <span className="kt-sr-only" role="status">
          {copied ? "Copied to clipboard" : ""}
        </span>
      </div>
      <div
        ref={bodyRef}
        className="kt-code-diff-body"
        tabIndex={0}
        role="region"
        aria-label={`${title} diff`}
      >
        {rows.length === 0 ? (
          <div className="kt-code-diff-empty" role="status">
            No changes between {beforeLabel} and {afterLabel}.
          </div>
        ) : (
          <table className="kt-code-diff-table">
            <caption className="kt-sr-only">
              {beforeLabel} to {afterLabel} changes
            </caption>
            <tbody>
              {rows.map((row, rowIndex) =>
                row.kind === "gap" ? (
                  <tr className="kt-code-diff-gap" key={`gap-${rowIndex}`}>
                    <td colSpan={4}>
                      … {row.count} unchanged line
                      {row.count === 1 ? "" : "s"}
                    </td>
                  </tr>
                ) : (
                  <tr
                    className="kt-code-diff-row"
                    data-kind={row.kind}
                    key={`${row.kind}-${row.oldLine ?? ""}-${row.newLine ?? ""}-${rowIndex}`}
                  >
                    <td className="kt-code-diff-num" aria-hidden="true">
                      {"oldLine" in row ? row.oldLine : ""}
                    </td>
                    <td className="kt-code-diff-num" aria-hidden="true">
                      {"newLine" in row ? row.newLine : ""}
                    </td>
                    <td className="kt-code-diff-mark" aria-hidden="true">
                      {row.kind === "add"
                        ? "+"
                        : row.kind === "remove"
                          ? "-"
                          : " "}
                    </td>
                    <td className="kt-code-diff-code">
                      <code>
                        <span className="kt-sr-only">
                          {row.kind === "add"
                            ? "Added: "
                            : row.kind === "remove"
                              ? "Removed: "
                              : ""}
                        </span>
                        {renderTokens(
                          highlight
                            ? tokenizeCode(row.text ?? "", language)
                            : [{ kind: "plain", value: row.text ?? "" }],
                          `diff-${rowIndex}`,
                        )}
                      </code>
                    </td>
                  </tr>
                ),
              )}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

/* --------------------------------------------------------------------------
   JSON editor and preview
   -------------------------------------------------------------------------- */

export interface JsonEditorProps {
  label?: string;
  value: string;
  onChange: (value: string) => void;
  rows?: number;
  disabled?: boolean;
  hint?: React.ReactNode;
  mono?: boolean;
  /** Require a JSON object at the top level. Defaults to true. */
  objectOnly?: boolean;
  /** Additional validation after JSON parsing; return an error message or null. */
  validate?: (parsed: unknown) => string | null | undefined;
  className?: string;
  id?: string;
}

function validateJsonText(
  value: string,
  objectOnly: boolean,
  validate?: (parsed: unknown) => string | null | undefined,
): string | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch (caught) {
    return `Invalid JSON: ${caught instanceof Error ? caught.message : "Unable to parse."}`;
  }
  if (objectOnly && (!parsed || typeof parsed !== "object" || Array.isArray(parsed))) {
    return "The document must be a JSON object.";
  }
  const custom = validate?.(parsed);
  return custom ?? null;
}

/**
 * JSON textarea with synchronous parse validation and inline alert semantics.
 * Errors never rely on hardcoded colors; styling comes from design tokens.
 */
export function JsonEditor({
  label = "JSON document",
  value,
  onChange,
  rows = 16,
  disabled = false,
  hint,
  mono = true,
  objectOnly = true,
  validate,
  className,
  id,
}: JsonEditorProps) {
  const generated = React.useId();
  const inputId = id ?? `${generated}-json`;
  const error = validateJsonText(value, objectOnly, validate);
  const hintId = hint ? `${generated}-hint` : undefined;
  const errorId = error ? `${generated}-error` : undefined;
  return (
    <div
      data-slot="json-editor"
      className={cn("kt-field kt-json-editor", className)}
    >
      <label htmlFor={inputId} className="kt-field-label">
        {label}
      </label>
      <Textarea
        id={inputId}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        rows={rows}
        disabled={disabled}
        spellCheck={false}
        aria-label={label}
        aria-invalid={error ? true : undefined}
        aria-describedby={[hintId, errorId].filter(Boolean).join(" ") || undefined}
        className={cn(mono && "kt-mono")}
      />
      {hint ? (
        <small id={hintId} className="kt-field-note kt-muted">
          {hint}
        </small>
      ) : null}
      {error ? (
        <small
          id={errorId}
          role="alert"
          className="kt-field-note kt-error"
        >
          {error}
        </small>
      ) : null}
    </div>
  );
}

export interface JsonPreviewProps {
  value: unknown;
  title?: string;
  copyable?: boolean;
  highlight?: boolean;
  className?: string;
}

export function JsonPreview({
  value,
  title,
  copyable = true,
  highlight = true,
  className,
}: JsonPreviewProps) {
  const text = React.useMemo(() => {
    try {
      return JSON.stringify(value, null, 2);
    } catch {
      return String(value);
    }
  }, [value]);
  return (
    <CodeBlock
      code={text}
      language="json"
      title={title}
      copyable={copyable}
      highlight={highlight}
      className={className}
    />
  );
}
