import * as React from "react";
import {
  Cable,
  Facebook,
  Instagram,
  Mail,
  MessageCircle,
  MoreHorizontal,
  Music2,
  Plus,
  RefreshCw,
  SearchX,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@kasitek-labs/ui/button";
import { useConfirmationDialog } from "@kasitek-labs/ui/confirmation-provider";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@kasitek-labs/ui/select";

import { BrandIcon, type BrandKey } from "@/shared/components/brand-icon";
import {
  LabDetailSheet,
  LabEmptyState,
  LabPill,
} from "@/shared/components/lab-page";
import {
  BlueskyBrand,
  LinkedinBrand,
  TelegramBrand,
  ThreadsBrand,
  XBrand,
} from "@/shared/icons";

import { useMarketingStore } from "./marketing-store";
import { isDemoLabMode } from "../lab-mode";
import type { ConnectionHealth, WorkspaceConnection } from "./marketing-types";

export type MarketingConnectionFilter = "ALL" | ConnectionHealth;

const providerBrands: Record<string, BrandKey> = {
  whatsapp: "whatsapp",
  instagram: "instagram",
  facebook: "facebook",
  tiktok: "tiktok",
  gmail: "gmail",
  google: "gmail",
};

const statusLabel: Record<ConnectionHealth, string> = {
  connected: "Connected",
  expired: "Expired access",
  disconnected: "Not connected",
};

const statusTone: Record<ConnectionHealth, "success" | "warning" | "neutral"> = {
  connected: "success",
  expired: "warning",
  disconnected: "neutral",
};

export function ProviderIcon({
  provider,
  kind,
}: {
  provider: string;
  kind: WorkspaceConnection["kind"];
}) {
  const key = provider.trim().toLowerCase();
  const brand = providerBrands[key];
  if (brand) {
    return (
      <span className="lab-connection-brand is-large">
        <BrandIcon brand={brand} className="is-large" />
      </span>
    );
  }
  const Icon =
    key === "linkedin"
      ? LinkedinBrand
      : key === "threads"
        ? ThreadsBrand
        : key === "x"
          ? XBrand
          : key === "bluesky"
            ? BlueskyBrand
            : key === "telegram"
              ? TelegramBrand
              : key === "instagram"
                ? Instagram
                : key === "facebook"
                  ? Facebook
                  : key === "tiktok"
                    ? Music2
                    : key === "email" || key === "microsoft" || key === "outlook"
                      ? Mail
                      : kind === "Messaging"
                        ? MessageCircle
                        : Cable;
  const color =
    key === "linkedin" ? "#0a66c2" : key === "microsoft" || key === "outlook" ? "#2563eb" : undefined;
  return (
    <span className="lab-connection-brand is-large">
      <Icon className="size-8" style={color ? { color } : undefined} />
    </span>
  );
}

export function MarketingConnectionsList({
  filter = "ALL",
  workspaceLabel,
  isAgencyClient = false,
  onClearFilter,
}: {
  filter?: MarketingConnectionFilter;
  workspaceLabel: string;
  isAgencyClient?: boolean;
  onClearFilter?: () => void;
}) {
  const { confirm } = useConfirmationDialog();
  const { connections, updateConnection, deliverables, actor } = useMarketingStore();
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const selected = connections.find((c) => c.id === selectedId) ?? null;
  const readOnly = actor === "reviewer" || actor === "client";
  const labMode = isDemoLabMode("demo");

  const filtered = connections.filter((c) => filter === "ALL" || c.status === filter);
  const groups = [
    { label: "Social accounts & pages", items: filtered.filter((c) => c.kind === "Social") },
    { label: "Messaging & email", items: filtered.filter((c) => c.kind === "Messaging") },
  ].filter((g) => g.items.length > 0);

  function countImpactedItems(conn: WorkspaceConnection) {
    return deliverables.filter((d) => {
      if (conn.format === "whatsapp" || conn.format === "email") return d.format === conn.format;
      return d.destinations?.some((dest) => dest.provider === conn.provider);
    }).length;
  }

  function connectOrReconnect(conn: WorkspaceConnection) {
    if (updateConnection(conn.id, { status: "connected" })) {
      toast.success(
        conn.status === "expired"
          ? `${conn.name} reconnected (${conn.selectedAccount}).`
          : `${conn.name} connected (${conn.selectedAccount}).`,
      );
    }
  }

  function simulateExpired(conn: WorkspaceConnection) {
    if (
      updateConnection(conn.id, {
        status: "expired",
        reason: "Access expired · Reconnect to publish",
      })
    ) {
      toast.warning(`${conn.name} marked as expired access.`);
    }
  }

  async function disconnect(conn: WorkspaceConnection) {
    const impacted = countImpactedItems(conn);
    const confirmed = await confirm({
      title: `Disconnect ${conn.name} for ${workspaceLabel}?`,
      description: `${impacted ? `${impacted} content item${impacted === 1 ? "" : "s"} in this workspace use ${conn.name}. ` : ""}Scheduled publishing for ${conn.name} will pause until reconnected.${isAgencyClient ? " Other client workspaces are unaffected." : ""}`,
      confirmLabel: "Disconnect",
      variant: "destructive",
    });
    if (confirmed && updateConnection(conn.id, { status: "disconnected" })) {
      toast.success(`${conn.name} disconnected for ${workspaceLabel}.`);
    }
  }

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-secondary/20 px-3 py-2 text-xs text-muted-foreground">
        <div className="flex flex-wrap items-center gap-2">
          <LabPill tone="neutral">Local demo accounts</LabPill>
          <span>
            Accounts for <strong className="font-medium text-foreground">{workspaceLabel}</strong>.
          </span>
        </div>
      </div>

      {groups.length ? (
        groups.map((group) => (
          <section className="lab-section lab-connection-group" key={group.label}>
            <header className="lab-connection-group-head">
              <h2>{group.label}</h2>
              <span>{group.items.length}</span>
            </header>
            <div className="lab-connection-list">
              {group.items.map((conn) => {
                const impacted = countImpactedItems(conn);
                return (
                  <button
                    key={conn.id}
                    type="button"
                    className="lab-connection-row"
                    onClick={() => setSelectedId(conn.id)}
                  >
                    <ProviderIcon provider={conn.provider} kind={conn.kind} />
                    <span className="lab-connection-copy">
                      <span className="lab-connection-name">{conn.name}</span>
                      <span className="lab-connection-detail">
                        {conn.status === "disconnected"
                          ? "No active account selected"
                          : conn.selectedAccount}
                      </span>
                      <span className="lab-connection-meta">
                        {conn.reason
                          ? conn.reason
                          : impacted
                            ? `Used by ${impacted} item${impacted === 1 ? "" : "s"} · ${conn.availableAccounts.length} page${conn.availableAccounts.length === 1 ? "" : "s"} available`
                            : `${conn.availableAccounts.length} account${conn.availableAccounts.length === 1 ? "" : "s"} available`}
                      </span>
                    </span>
                    <span className="lab-connection-side">
                      <span
                        className="lab-connection-status"
                        data-tone={statusTone[conn.status]}
                      >
                        {statusLabel[conn.status]}
                      </span>
                      <span className="lab-connection-checked">Checked {conn.lastChecked}</span>
                    </span>
                    <span className="lab-connection-action" aria-hidden="true">
                      {conn.status === "disconnected" ? (
                        <Plus className="size-4" />
                      ) : (
                        <MoreHorizontal className="size-4" />
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        ))
      ) : (
        <LabEmptyState
          icon={SearchX}
          title="No connections in this view"
          description="Try a different connection status."
          action={
            onClearFilter ? (
              <Button variant="outline" onClick={onClearFilter}>
                Show all
              </Button>
            ) : undefined
          }
        />
      )}

      <LabDetailSheet
        open={Boolean(selected)}
        onOpenChange={(open) => {
          if (!open) setSelectedId(null);
        }}
        title={selected?.name ?? "Connection"}
        description={
          selected ? `${workspaceLabel} · ${selected.kind}` : undefined
        }
        footer={
          selected ? (
            <div className="flex flex-wrap justify-between gap-2">
              {selected.status === "connected" ? (
                <>
                  {labMode && (
                    <Button
                      variant="outline"
                      disabled={readOnly}
                      onClick={() => simulateExpired(selected)}
                    >
                      <RefreshCw className="size-3.5" />
                      Simulate expired access
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    className="text-destructive"
                    disabled={readOnly}
                    onClick={() => void disconnect(selected)}
                  >
                    Disconnect
                  </Button>
                </>
              ) : (
                <>
                  <Button disabled={readOnly} onClick={() => connectOrReconnect(selected)}>
                    {selected.status === "expired" ? "Reconnect account" : "Connect account"}
                  </Button>
                  {selected.status === "expired" ? (
                    <Button
                      variant="ghost"
                      className="text-destructive"
                      disabled={readOnly}
                      onClick={() => void disconnect(selected)}
                    >
                      Disconnect
                    </Button>
                  ) : null}
                </>
              )}
            </div>
          ) : null
        }
      >
        {selected ? (
          <div className="space-y-5">
            <div className="flex items-center gap-3">
              <ProviderIcon provider={selected.provider} kind={selected.kind} />
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <LabPill tone={statusTone[selected.status]}>
                    {statusLabel[selected.status]}
                  </LabPill>
                  <span className="text-xs text-muted-foreground">
                    Checked {selected.lastChecked}
                  </span>
                </div>
                <p className="text-xs text-muted-foreground">
                  Local mock connection · No external provider calls
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <label
                htmlFor="mock-account-select"
                className="text-[11px] font-medium uppercase tracking-[0.04em] text-muted-foreground"
              >
                {selected.kind === "Social" ? "Selected social account / page" : "Selected sender"}
              </label>
              <Select
                disabled={readOnly}
                value={selected.selectedAccount}
                onValueChange={(next) => {
                  if (updateConnection(selected.id, { selectedAccount: next })) {
                    toast.success(`Switched ${selected.name} to ${next}.`);
                  }
                }}
              >
                <SelectTrigger
                  id="mock-account-select"
                  aria-label="Selected account or page"
                  className="w-full"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {selected.availableAccounts.map((acc) => (
                    <SelectItem key={acc} value={acc}>
                      {acc}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                Switching the account updates future and draft publication destinations in{" "}
                {workspaceLabel}.
              </p>
            </div>

            <div className="rounded-lg border bg-secondary/20 p-3 text-xs leading-5 text-muted-foreground">
              {selected.status === "expired"
                ? `${selected.reason || "Access expired."} Publishing to ${selected.name} is paused until you reconnect.`
                : selected.status === "disconnected"
                  ? `Connect ${selected.name} to select an account and enable scheduled publishing for ${workspaceLabel}.`
                  : `${selected.selectedAccount} is healthy and ready for publishing in ${workspaceLabel}.`}
            </div>
          </div>
        ) : null}
      </LabDetailSheet>
    </>
  );
}
