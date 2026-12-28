"use client";

import { Field } from "@kasitek-labs/ui/fields";
import { Input } from "@kasitek-labs/ui/input";
import type { HttpConnectionView } from "./types";

export interface ImportCommitControlsProps {
  connections: HttpConnectionView[];
  connectionId: string;
  onConnectionChange: (id: string) => void;
  writeRetry: "manual" | "deduplicated";
  onWriteRetryChange: (mode: "manual" | "deduplicated") => void;
  idempotencyHeader: string;
  onIdempotencyHeaderChange: (value: string) => void;
  writeCount: number;
  disabled?: boolean;
}

export function ImportCommitControls({
  connections,
  connectionId,
  onConnectionChange,
  writeRetry,
  onWriteRetryChange,
  idempotencyHeader,
  onIdempotencyHeaderChange,
  writeCount,
  disabled = false,
}: ImportCommitControlsProps) {
  const hasConnection = connectionId.trim().length > 0;
  return (
    <div className="http-tools-import-controls">
      <div className="http-tools-grid-2">
        <Field label="Destination connection" className="http-tools-field">
          <select
            className="http-tools-select"
            value={connectionId}
            disabled={disabled}
            aria-label="Destination connection"
            onChange={(event) => onConnectionChange(event.target.value)}
          >
            <option value="">No named connection (use server URL from import)</option>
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
        {hasConnection
          ? "Imported actions call through the selected named connection and inherit its stored authentication; imported URLs are resolved against its base URL."
          : "No connection selected: imported actions keep the absolute URL from the import. Named connections are recommended for authenticated APIs and credential rotation."}
        {writeCount > 0
          ? ` ${writeCount} non-read operation${writeCount === 1 ? " requires" : "s require"} retry configuration.`
          : ""}
      </div>
    </div>
  );
}
