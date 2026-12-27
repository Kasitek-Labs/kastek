"use client";

import * as React from "react";

import { useDesignKit } from "./pilot-kit.js";
import { Textarea } from "./textarea.js";
import { cn } from "./utils.js";

export interface MarkdownProps {
  source?: string;
  children?: React.ReactNode;
  className?: string;
}

/**
 * Renders Markdown with raw HTML skipped, external images replaced by a text
 * placeholder and unsafe link protocols stripped.
 */
export function Markdown(props: MarkdownProps) {
  const kit = useDesignKit();
  return <kit.Markdown {...props} />;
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
  const kit = useDesignKit();
  return <kit.CodeBlock {...props} />;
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
  const kit = useDesignKit();
  return <kit.Editor {...props} />;
}

export const CodeEditor = Editor;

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
  const kit = useDesignKit();
  return <kit.CodeDiff {...props} />;
}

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
