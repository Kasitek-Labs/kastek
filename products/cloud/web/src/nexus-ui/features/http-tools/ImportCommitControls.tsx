"use client";

import type { Dispatch, SetStateAction } from "react";
import { Field } from "@kasitek-labs/ui/fields";
import { Input } from "@kasitek-labs/ui/input";
import type { ConnectionFormState } from "./connectionHelpers";
import { InlineConnectionForm } from "./InlineConnectionForm";
import type { HttpConnectionView } from "./types";

export interface InlineConnectionControlsState {
  form: ConnectionFormState;
  errors: Record<string, string>;
  onChange: Dispatch<SetStateAction<ConnectionFormState>>;
}

export interface ImportCommitControlsProps {
  connections: HttpConnectionView[];
  connectionId: string;
  onConnectionChange: (id: string) => void;
  connectionMode?: "existing" | "inline";
  onConnectionModeChange?: (mode: "existing" | "inline") => void;
  inlineConnection?: InlineConnectionControlsState;
  writeRetry: "manual" | "deduplicated";
  onWriteRetryChange: (mode: "manual" | "deduplicated") => void;
  idempotencyHeader: string;
  onIdempotencyHeaderChange: (value: string) => void;
  writeCount: number;
  disabled?: boolean;
}

const INLINE_CONNECTION_OPTION = "__inline__";

export function ImportCommitControls({
  connections,
  connectionId,
  onConnectionChange,
  connectionMode = "existing",
  onConnectionModeChange,
  inlineConnection,
  writeRetry,
  onWriteRetryChange,
  idempotencyHeader,
  onIdempotencyHeaderChange,
  writeCount,
  disabled = false,
}: ImportCommitControlsProps) {
  const inlineMode = connectionMode === "inline";
  const canCreateInline = inlineConnection !== undefined && onConnectionModeChange !== undefined;
  const hasConnection = inlineMode || connectionId.trim().length > 0;
  return (
    <div className="http-tools-import-controls">
      <div className="http-tools-grid-2">
        <Field label="Destination connection" className="http-tools-field">
          <select
            className="http-tools-select"
            value={inlineMode ? INLINE_CONNECTION_OPTION : connectionId}
            disabled={disabled}
            aria-label="Destination connection"
            onChange={(event) => {
              const next = event.target.value;
              if (next === INLINE_CONNECTION_OPTION) {
                onConnectionModeChange?.("inline");
                return;
              }
              onConnectionModeChange?.("existing");
              onConnectionChange(next);
            }}
          >
            <option value="">No named connection (use server URL from import)</option>
            {canCreateInline ? (
              <option value={INLINE_CONNECTION_OPTION}>
                Create named connection inline (saved with import)
              </option>
            ) : null}
            {connections.map((connection) => {
              const isDisabled =
                connection.status === "disabled" ||
                connection.verificationState === "disabled";
              return (
                <option
                  key={connection.id}
                  value={connection.id}
                  disabled={isDisabled && connection.id !== connectionId}
                >
                  {connection.name} — {connection.baseUrl}
                  {isDisabled ? " (disabled)" : ""}
                </option>
              );
            })}
          </select>
        </Field>
        <Field label="Retry behavior for imported writes" className="http-tools-field">
          <select
            className="http-tools-select"
            value={writeRetry}
            disabled={disabled}
            aria-label="Retry behavior for imported writes"
            onChange={(event) =>
              onWriteRetryChange(event.target.value as "manual" | "deduplicated")
            }
          >
            <option value="manual">Manual reconciliation (approval required)</option>
            <option value="deduplicated">Deduplicated with idempotency header</option>
          </select>
        </Field>
      </div>
      {inlineMode && inlineConnection ? (
        <InlineConnectionForm
          form={inlineConnection.form}
          errors={inlineConnection.errors}
          disabled={disabled}
          onChange={inlineConnection.onChange}
        />
      ) : null}
      {writeRetry === "deduplicated" && writeCount > 0 ? (
        <Field label="Idempotency header" className="http-tools-field">
          <Input
            value={idempotencyHeader}
            disabled={disabled}
            placeholder="Idempotency-Key"
            aria-label="Idempotency header"
            onChange={(event) => onIdempotencyHeaderChange(event.target.value)}
          />
        </Field>
      ) : null}
      <div className="http-tools-hint">
        {inlineMode
          ? "A new named connection is created atomically with the import. Imported actions call through it and inherit its stored authentication; imported URLs are resolved against its base URL."
          : hasConnection
            ? "Imported actions call through the selected named connection and inherit its stored authentication; imported URLs are resolved against its base URL."
            : "No connection selected: imported actions keep the absolute URL from the import. Named connections are recommended for authenticated APIs and credential rotation."}
        {writeCount > 0
          ? ` ${writeCount} non-read operation${writeCount === 1 ? " requires" : "s require"} retry configuration.`
          : ""}
      </div>
    </div>
  );
}
