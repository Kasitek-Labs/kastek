"use client";

import { useRef, useState } from "react";
import { ImagePlus, Loader2, Trash2 } from "lucide-react";
import { tenantApiUrl } from "@/lib/api";
import { cn } from "@/lib/utils";

export function LogoUpload({
  label,
  value,
  onChange,
  uploadUrl,
  disabled = false,
  compact = false,
  onUploadingChange,
}: {
  label: string;
  value: string | null;
  onChange: (value: string | null) => void;
  uploadUrl: string;
  disabled?: boolean;
  compact?: boolean;
  onUploadingChange?: (uploading: boolean) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function upload(file: File) {
    if (!file.type.match(/^image\/(png|jpeg|webp|gif)$/)) {
      setError("Use a PNG, JPEG, WebP, or GIF image.");
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setError("Image must be 2 MB or smaller.");
      return;
    }
    setBusy(true);
    onUploadingChange?.(true);
    setError("");
    const body = new FormData();
    body.append("file", file);
    try {
      const response = await fetch(tenantApiUrl(uploadUrl), {
        method: "POST",
        body,
        credentials: "include",
      });
      const payload = (await response.json().catch(() => ({}))) as {
        url?: string;
        error?: string;
      };
      if (!response.ok || !payload.url)
        throw new Error(payload.error ?? "Upload failed.");
      onChange(payload.url);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Upload failed.");
    } finally {
      setBusy(false);
      onUploadingChange?.(false);
      if (input.current) input.current.value = "";
    }
  }

  return (
    <div>
      <p className="text-sm font-medium">{label}</p>
      <div className={cn(
        "mt-2 flex flex-wrap items-center gap-4",
        compact && "min-h-12 justify-between gap-2 rounded-md border border-input p-2",
      )}>
        {value ? (
          <img
            src={value}
            alt=""
            className={cn(
              "h-16 max-w-48 rounded-md border border-border bg-white object-contain p-1",
              compact && "h-8 max-w-24",
            )}
          />
        ) : (
          <div className={cn(
            "grid h-16 w-28 place-items-center rounded-md border border-dashed border-border text-xs text-muted-foreground",
            compact && "h-auto w-auto border-0 px-1",
          )}>
            No image
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => input.current?.click()}
            disabled={busy || disabled}
            aria-label={busy ? `Uploading ${label.toLowerCase()}` : `${value ? "Replace" : "Upload"} ${label.toLowerCase()}`}
            className={cn(
              "inline-flex items-center gap-2 rounded-md border border-input px-4 py-2.5 text-sm font-medium hover:bg-secondary disabled:opacity-50",
              compact && "min-h-8 px-3 py-1",
            )}
          >
            {busy ? (
              <Loader2 size={16} className="animate-spin" aria-hidden="true" />
            ) : !compact ? (
              <ImagePlus size={16} aria-hidden="true" />
            ) : null}
            {busy ? "Uploading…" : value ? "Replace" : "Upload"}
          </button>
          {value ? (
            <button
              type="button"
              onClick={() => onChange(null)}
              disabled={busy || disabled}
              aria-label={`Remove ${label.toLowerCase()}`}
              className={cn(
                "inline-flex items-center gap-2 rounded-md border border-input px-4 py-2.5 text-sm font-medium text-destructive hover:bg-destructive/10 disabled:opacity-50",
                compact && "size-8 justify-center px-0 py-0",
              )}
            >
              <Trash2 size={16} aria-hidden="true" />
              {!compact && "Remove"}
            </button>
          ) : null}
        </div>
        <input
          ref={input}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          className="sr-only"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void upload(file);
          }}
        />
      </div>
      {error ? (
        <p role="alert" className="mt-1 text-xs text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
