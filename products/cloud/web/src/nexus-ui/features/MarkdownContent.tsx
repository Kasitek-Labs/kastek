import {
  Children,
  isValidElement,
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";
import { Button } from "@kasitek-labs/ui/button";
import { Checkbox } from "@kasitek-labs/ui/checkbox";
import { Icon } from "@kasitek-labs/ui/icons";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@kasitek-labs/ui/table";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

export type MarkdownUrlKind = "link" | "image";

const EXTERNAL_PROTOCOLS = /^https?:\/\//i;

/**
 * Returns a safe URL for Markdown links/images, or null when the URL uses an
 * unsafe protocol or contains control characters. Raw HTML is never rendered,
 * so only scheme filtering and image click-to-load are needed.
 */
export function sanitizeMarkdownUrl(raw: string, kind: MarkdownUrlKind): string | null {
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
    const allowed = kind === "image" ? scheme === "http" || scheme === "https" : scheme === "http" || scheme === "https" || scheme === "mailto";
    if (!allowed) return null;
    try {
      const parsed = new URL(trimmed);
      if (!parsed.protocol) return null;
      return trimmed;
    } catch {
      return null;
    }
  }
  return trimmed;
}

export function isExternalMarkdownUrl(url: string): boolean {
  return EXTERNAL_PROTOCOLS.test(url);
}

function imageHost(url: string): string {
  try {
    const parsed = new URL(url, "https://relative.invalid");
    return parsed.hostname === "relative.invalid" ? "" : parsed.hostname;
  } catch {
    return "";
  }
}

function reactNodeText(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(reactNodeText).join("");
  if (isValidElement(node)) {
    const props = node.props as { children?: ReactNode };
    return reactNodeText(props.children ?? "");
  }
  return "";
}

async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall back to a temporary selection below.
  }
  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    const copied = document.execCommand("copy");
    document.body.removeChild(textarea);
    return copied;
  } catch {
    return false;
  }
}

function MarkdownCodeBlock({ code, language }: { code: string; language: string | null }) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    },
    [],
  );
  const onCopy = async () => {
    const ok = await copyToClipboard(code);
    if (!ok) return;
    setCopied(true);
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setCopied(false), 1600);
  };
  return (
    <div className="pg-code-block">
      <div className="pg-code-head">
        <span className="pg-code-lang">{language || "Code"}</span>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="pg-code-copy"
          onClick={() => void onCopy()}
          aria-label={copied ? "Copied code" : "Copy code"}
        >
          {copied ? <Icon name="Check" size={13} /> : <Icon name="Copy" size={13} />}
          <span>{copied ? "Copied" : "Copy"}</span>
        </Button>
      </div>
      <pre>
        <code className={language ? `language-${language}` : undefined}>{code}</code>
      </pre>
    </div>
  );
}

function MarkdownPre({ children }: ComponentProps<"pre">) {
  const child = Children.toArray(children)[0];
  let code = "";
  let className = "";
  if (isValidElement(child)) {
    const props = child.props as { className?: string; children?: ReactNode };
    code = reactNodeText(props.children ?? "");
    className = typeof props.className === "string" ? props.className : "";
  } else {
    code = reactNodeText(children);
  }
  code = code.replace(/\n$/, "");
  const languageMatch = /(?:^|\s)language-([\w+#.-]+)/.exec(className);
  return <MarkdownCodeBlock code={code} language={languageMatch?.[1] ?? null} />;
}

function MarkdownInlineCode({ children }: ComponentProps<"code">) {
  return <code className="pg-inline-code">{children}</code>;
}

function MarkdownLink({ href, title, children }: ComponentProps<"a">) {
  const safe = typeof href === "string" ? sanitizeMarkdownUrl(href, "link") : null;
  if (!safe) return <span className="pg-link-blocked">{children}</span>;
  const external = isExternalMarkdownUrl(safe);
  return (
    <a
      href={safe}
      title={title}
      {...(external ? { target: "_blank", rel: "noopener noreferrer nofollow" } : {})}
    >
      {children}
    </a>
  );
}

function MarkdownImage({ src, alt }: ComponentProps<"img">) {
  const safe = typeof src === "string" ? sanitizeMarkdownUrl(src, "image") : null;
  const [state, setState] = useState<"idle" | "loaded" | "failed">("idle");
  useEffect(() => {
    setState("idle");
  }, [safe]);
  if (!safe) return <span className="pg-image-blocked">Image blocked</span>;
  const host = imageHost(safe);
  if (state === "loaded") {
    return (
      <span className="pg-image-loaded">
        <img
          src={safe}
          alt={alt ?? ""}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setState("failed")}
        />
        {alt ? <span className="pg-image-caption">{alt}</span> : null}
      </span>
    );
  }
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      className="pg-image-prompt"
      onClick={() => setState("loaded")}
      aria-label={alt ? `Load image: ${alt}` : "Load image"}
    >
      <Icon name="Eye" size={14} />
      <span>{state === "failed" ? "Image unavailable · Retry" : "Load image"}</span>
      {host ? <span className="pg-image-host">{host}</span> : null}
    </Button>
  );
}

function MarkdownTable({ children }: ComponentProps<"table">) {
  return (
    <div className="pg-table-scroll" tabIndex={0} role="region" aria-label="Scrollable table">
      <Table>{children}</Table>
    </div>
  );
}

const markdownComponents: Components = {
  pre: MarkdownPre,
  code: MarkdownInlineCode,
  a: MarkdownLink,
  img: MarkdownImage,
  table: MarkdownTable,
  thead: ({ node: _node, ...props }) => <TableHeader {...props} />,
  tbody: ({ node: _node, ...props }) => <TableBody {...props} />,
  tr: ({ node: _node, ...props }) => <TableRow {...props} />,
  th: ({ node: _node, ...props }) => <TableHead {...props} />,
  td: ({ node: _node, ...props }) => <TableCell {...props} />,
  input: ({ checked }) => (
    <Checkbox
      checked={Boolean(checked)}
      disabled
      className="pg-task-checkbox"
      aria-label="Task item"
    />
  ),
};

export function MarkdownContent({ content, className }: { content: string; className?: string }) {
  return (
    <div className={`pg-markdown${className ? ` ${className}` : ""}`}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        skipHtml
        urlTransform={(url, key) => sanitizeMarkdownUrl(url, key === "src" ? "image" : "link") ?? ""}
        components={markdownComponents}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
