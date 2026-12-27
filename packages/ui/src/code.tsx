"use client";

import * as React from "react";

import { useDesignPilotKit } from "./pilot-kit.js";
import { Textarea } from "./textarea.js";
import { cn } from "./utils.js";

export interface MarkdownProps {
  source?: string;
  children?: React.ReactNode;
  className?: string;
}

export function Markdown({ source, children, className }: MarkdownProps) {
  const kit = useDesignPilotKit();
  if (kit) return <kit.Markdown source={source} className={className}>{children}</kit.Markdown>;
  return (
    <div data-slot="markdown" className={cn("kt-markdown", className)}>
      {source ?? children}
    </div>
  );
}

export interface CodeBlockProps {
  code: string;
  language?: string;
  title?: string;
  copyable?: boolean;
  highlight?: boolean;
  className?: string;
}

export function CodeBlock(props: CodeBlockProps) {
  const kit = useDesignPilotKit();
  if (kit) return <kit.CodeBlock {...props} />;
  const { code, language, title, className } = props;
  return (
    <div data-slot="code-block" className={cn("kt-codeblock", className)}>
      {title ? <div className="kt-codeblock-bar">{title}</div> : null}
      <pre
        className="kt-codeblock-pre"
        tabIndex={0}
        role="region"
        aria-label={title ? `${title} code` : language ? `${language} code` : "Code sample"}
      >
        <code className={cn("kt-codeblock-code", language && `language-${language}`)}>
          {code}
        </code>
      </pre>
    </div>
  );
}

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

export function CodeDiff(props: CodeDiffProps) {
  const kit = useDesignPilotKit();
  if (kit) return <kit.CodeDiff {...props} />;
  const { before, after, title = "Code changes", className } = props;
  return (
    <div data-slot="code-diff" className={cn("kt-code-diff", className)}>
      <div className="kt-code-diff-bar">
        <span className="kt-code-diff-title">{title}</span>
      </div>
      <pre className="kt-codeblock-pre">
        <code>{before}</code>
      </pre>
      <pre className="kt-codeblock-pre">
        <code>{after}</code>
      </pre>
    </div>
  );
}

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

export function Editor(props: EditorProps) {
  const kit = useDesignPilotKit();
  if (kit) return <kit.Editor {...props} />;
  const {
    value,
    defaultValue = "",
    onChange,
    title,
    className,
    id,
  } = props;
  const [internal, setInternal] = React.useState(defaultValue);
  const current = value ?? internal;
  return (
    <div data-slot="editor" className={cn("kt-editor", className)}>
      {title ? <div className="kt-editor-bar">{title}</div> : null}
      <textarea
        id={id}
        className="kt-editor-textarea kt-input"
        value={current}
        onChange={(event) => {
          if (value === undefined) setInternal(event.target.value);
          onChange?.(event.target.value);
        }}
      />
    </div>
  );
}

export const CodeEditor = Editor;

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
