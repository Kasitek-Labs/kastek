import * as React from "react";
import {
  Cable,
  Facebook,
  Instagram,
  Mail,
  MessageCircle,
  Music2,
  RefreshCw,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@kasitek-labs/ui/button";
import { useConfirmationDialog } from "@kasitek-labs/ui/confirmation-provider";
import { LabPill } from "@/shared/components/lab-page";
import { ConnectionListSection, type SharedConnection } from "@kasitek-labs/ui/screens/connections";
import "@kasitek-labs/ui/screens/connections.css";

import { BrandIcon, type BrandKey } from "@/shared/components/brand-icon";
import { LinkedinBrand } from "@/shared/icons";

import { useMarketingStore } from "./marketing-store";
import type { ConnectionHealth, WorkspaceConnection } from "./marketing-types";

export type MarketingConnectionFilter = "ALL" | ConnectionHealth;

const providerBrands: Record<string, BrandKey> = {
  whatsapp: "whatsapp",
  instagram: "instagram",
  facebook: "facebook",
  tiktok: "tiktok",
};

function ProviderIcon({ provider, kind }: { provider: string; kind: WorkspaceConnection["kind"] }) {
  const brand = providerBrands[provider];
  if (brand) {
    return <BrandIcon brand={brand} className="is-large" />;
  }
  const Icon =
    provider === "linkedin"
      ? LinkedinBrand
      : provider === "instagram"
        ? Instagram
        : provider === "facebook"
          ? Facebook
          : provider === "tiktok"
            ? Music2
            : provider === "email"
              ? Mail
              : kind === "Messaging"
                ? MessageCircle
                : Cable;
  const color = provider === "linkedin" ? "#0a66c2" : undefined;
  return <Icon className="size-8" style={color ? { color } : undefined} />;
}

/**
 * Lab marketing connections adapter: marketing-store connections
 * (simulated provider accounts) mapped onto the shared
 * @kasitek-labs/ui ConnectionListSection — the same list production
 * renders through its real connection adapters. Connect/reconnect,
 * simulated expiry, account switching, and disconnect impact checks
 * stay here as adapter handlers.
 */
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
  const readOnly = actor === "reviewer" || actor === "client";

  const filtered = connections.filter((c) => filter === "ALL" || c.status === filter);

  function countImpactedItems(conn: WorkspaceConnection) {
    return deliverables.filter((d) => {
      if (conn.format === "whatsapp" || conn.format === "email") return d.format === conn.format;
      return d.destinations?.some((dest) => dest.provider === conn.provider);
    }).length;
  }

  function connectOrReconnect(conn: WorkspaceConnection) {
    if (readOnly) return;
    if (updateConnection(conn.id, { status: "connected" })) {
      toast.success(
        conn.status === "expired"
          ? `${conn.name} reconnected (${conn.selectedAccount}).`
          : `${conn.name} connected (${conn.selectedAccount}).`,
      );
    }
  }

  function simulateExpired(conn: WorkspaceConnection) {
    if (readOnly) return;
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
    if (readOnly) return;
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

  function toItem(conn: WorkspaceConnection): SharedConnection {
    const impacted = countImpactedItems(conn);
    return {
      id: conn.id,
      name: conn.name,
      providerLabel: conn.provider,
      accountLabel: conn.selectedAccount,
      metaLabel: conn.reason
        ? conn.reason
        : impacted
          ? `Used by ${impacted} item${impacted === 1 ? "" : "s"} · ${conn.availableAccounts.length} page${conn.availableAccounts.length === 1 ? "" : "s"} available`
          : `${conn.availableAccounts.length} account${conn.availableAccounts.length === 1 ? "" : "s"} available`,
      status:
        conn.status === "connected"
          ? "CONNECTED"
          : conn.status === "expired"
            ? "EXPIRED"
            : "DISCONNECTED",
      statusLabel: conn.status === "expired" ? "Expired access" : undefined,
      lastCheckedLabel: conn.lastChecked,
      description:
        conn.status === "expired"
          ? `${conn.reason || "Access expired."} Publishing to ${conn.name} is paused until you reconnect.`
          : conn.status === "disconnected"
            ? `Connect ${conn.name} to select an account and enable scheduled publishing for ${workspaceLabel}.`
            : `${conn.selectedAccount} is healthy and ready for publishing in ${workspaceLabel}.`,
      icon: <ProviderIcon provider={conn.provider} kind={conn.kind} />,
      accounts: {
        label: conn.kind === "Social" ? "Selected social account / page" : "Selected sender",
        options: conn.availableAccounts,
        value: conn.selectedAccount,
        onChange: (value) => {
          if (readOnly) return;
          if (updateConnection(conn.id, { selectedAccount: value })) {
            toast.success(`Switched ${conn.name} to ${value}.`);
          }
        },
      },
    };
  }

  const groups = [
    { label: "Social accounts & pages", items: filtered.filter((c) => c.kind === "Social").map(toItem) },
    { label: "Messaging & email", items: filtered.filter((c) => c.kind === "Messaging").map(toItem) },
  ].filter((g) => g.items.length > 0);

  const byId = new Map(connections.map((conn) => [conn.id, conn]));

  return (
    <ConnectionListSection
      groups={groups}
      filter={{
        options: [{ value: "ALL", label: "All connections" }],
        value: filter,
        onChange: () => onClearFilter?.(),
      }}
      banner={
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-secondary/20 px-3 py-2 text-xs text-muted-foreground">
          <div className="flex flex-wrap items-center gap-2">
            <LabPill tone="neutral">Simulation · Local mock accounts</LabPill>
            <span>
              Select pages, test expired access, reconnect or disconnect accounts for{" "}
              <strong className="font-medium text-foreground">{workspaceLabel}</strong>.
              {isAgencyClient ? " Changes stay isolated to this client workspace." : ""}
            </span>
          </div>
        </div>
      }
      onConnect={(item) => {
        const conn = byId.get(item.id);
        if (conn) connectOrReconnect(conn);
      }}
      onDisconnect={(item) => {
        const conn = byId.get(item.id);
        if (conn) void disconnect(conn);
      }}
      extraActions={(item) => {
        const conn = byId.get(item.id);
        if (!conn || conn.status !== "connected") return null;
        return (
          <Button variant="outline" disabled={readOnly} onClick={() => simulateExpired(conn)}>
            <RefreshCw className="size-3.5" />
            Simulate expired access
          </Button>
        );
      }}
    />
  );
}
