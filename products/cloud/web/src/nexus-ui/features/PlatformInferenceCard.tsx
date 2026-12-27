import { useState } from "react";
import { Button } from "@kasitek-labs/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@kasitek-labs/ui/card";
import { Checkbox } from "@kasitek-labs/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@kasitek-labs/ui/dialog";
import {
  DescriptionList,
  DescriptionListItem,
} from "@kasitek-labs/ui/description-list";
import { Loading, Notice, StatusPill } from "@kasitek-labs/ui/feedback";
import { Icon } from "@kasitek-labs/ui/icons";
import { Label } from "@kasitek-labs/ui/label";
import type { ProviderConnection } from "../providerConnections";
import { inferenceFailureLabel, usePlatformInference } from "../platformInference";

const MANAGED_PRESET = "kasitek-auto";

function formatCreditUsd(value: string | null | undefined): string {
  if (value == null) return "—";
  try {
    const micro = BigInt(value);
    const negative = micro < 0n;
    const absolute = negative ? -micro : micro;
    const cents = (absolute + 5_000n) / 10_000n;
    return `${negative ? "−" : ""}$${(cents / 100n).toString()}.${(cents % 100n).toString().padStart(2, "0")}`;
  } catch {
    return "—";
  }
}

function formatCount(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(value % 1_000_000 === 0 ? 0 : 1)}M`;
  if (value >= 1_000) return value.toLocaleString("en-US");
  return String(value);
}

export function PlatformInferenceCard({
  connections,
  canManageServer,
  onChanged,
}: {
  connections: ProviderConnection[];
  canManageServer: boolean;
  onChanged: () => void;
}) {
  const platform = usePlatformInference();
  const [consentOpen, setConsentOpen] = useState(false);
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<string | null>(null);

  if (!platform) return null;
  const { status, loading, error, busy, actionError, canManageCloud, hostKind } = platform;
  const connection = connections.find((entry) => entry.presetId === MANAGED_PRESET);
  const connectionActive = connection?.status === "active";
  const activeGrants = status?.grants.filter((grant) => grant.status === "active") ?? [];
  const lastRequest = status?.lastRequest ?? null;
  const failureCode =
    lastRequest && (lastRequest.status !== "completed" || lastRequest.errorCode)
      ? lastRequest.errorCode ?? lastRequest.status
      : null;

  const runEnable = async (makeDefault: boolean) => {
    setLocalError(null);
    try {
      await platform.enableNexusDefault({
        makeDefault,
        label: hostKind === "managed" ? "Nexus Default" : "Nexus Default (self-hosted)",
      });
      onChanged();
    } catch {
      setLocalError("Couldn’t update Nexus Default. Try again.");
    }
  };

  const revoke = async (grantId: string) => {
    setLocalError(null);
    setPendingAction(grantId);
    try {
      await platform.revokeGrant(grantId);
      platform.notifyServerChanged();
    } catch {
      setLocalError("Couldn’t update Nexus Default. Try again.");
    } finally {
      setPendingAction(null);
    }
  };

  return (
    <Card role="region" aria-label="Nexus Default">
      <CardHeader>
        <div className="row-between wrap" style={{ gap: 10 }}>
          <div>
            <CardTitle role="heading" aria-level={2}>Nexus Default</CardTitle>
            <CardDescription>
              {status?.billing?.canUsePaidModels
                ? `${status.billing.planName ?? "Paid"} · `
                : "Free · "}
              <span className="mono">{status?.model.id ?? "openrouter/free"}</span>
            </CardDescription>
          </div>
          <div className="provider-badge-row">
            {connectionActive ? <StatusPill status="active" tone="success" label="Active" /> : null}
            {connection?.isDefault ? <StatusPill status="default" tone="accent" label="Default" /> : null}
            {status && !status.available ? (
              <StatusPill
                status={status.configured ? "unavailable" : "not-configured"}
                tone="warning"
                label={status.configured ? "Unavailable" : "Not configured"}
              />
            ) : null}
            {status?.available && !connectionActive ? (
              <StatusPill status="available" tone="info" label="Available" />
            ) : null}
          </div>
        </div>
      </CardHeader>
      <CardContent>
        {loading && !status ? <Loading label="Loading…" /> : null}

        {error ? (
          <Notice tone="warning" role="alert">
            <div className="stack" style={{ gap: 8 }}>
              <div>Couldn’t load Nexus Default.</div>
              <div>
                <Button type="button" size="sm" variant="outline" onClick={() => void platform.refresh()}>
                  <Icon name="RefreshCw" size={13} /> Retry
                </Button>
              </div>
            </div>
          </Notice>
        ) : null}

        {status ? (
          <>
            {!status.available && status.configured ? (
              <Notice tone="warning" role="alert">
                {inferenceFailureLabel(status.error?.code)}
              </Notice>
            ) : null}

            {status.available || connectionActive ? (
              <DescriptionList className="provider-allowance-grid">
                <DescriptionListItem term="Requests today">
                  {formatCount(status.allowance.requests.used)} / {formatCount(status.allowance.requests.limit)}
                </DescriptionListItem>
                <DescriptionListItem term="Tokens today">
                  {formatCount(status.allowance.tokens.used)} / {formatCount(status.allowance.tokens.limit)}
                </DescriptionListItem>
                {lastRequest?.actualModel ? (
                  <DescriptionListItem term="Last model">
                    <span className="mono">{lastRequest.actualModel}</span>
                  </DescriptionListItem>
                ) : null}
                <DescriptionListItem term="Rate">
                  {status.allowance.requestsPerMinute.used} / {status.allowance.requestsPerMinute.limit} per min ·{" "}
                  {status.allowance.concurrency.active} / {status.allowance.concurrency.limit} active
                </DescriptionListItem>
                {status.billing?.credits ? (
                  <DescriptionListItem term="AI credits">
                    {formatCreditUsd(status.billing.credits.totalAvailable)}
                  </DescriptionListItem>
                ) : null}
                {status.billing ? (
                  <DescriptionListItem term="Web search">
                    {status.billing.canUseManagedSearch ? "Included" : "Not included"}
                  </DescriptionListItem>
                ) : null}
              </DescriptionList>
            ) : null}

            {status.billing?.configured ? (
              <div className="row wrap" style={{ marginTop: 10 }}>
                <Button variant="ghost" size="sm" asChild>
                  <a href="/usage">Billing &amp; usage</a>
                </Button>
              </div>
            ) : null}

            {status.available && failureCode ? (
              <Notice tone="warning" role="alert">
                {inferenceFailureLabel(failureCode)}
              </Notice>
            ) : null}

            {actionError ? (
              <Notice tone="error" role="alert">
                {actionError}
              </Notice>
            ) : null}
            {localError && !actionError ? (
              <Notice tone="error" role="alert">
                {localError}
              </Notice>
            ) : null}

            {status.available && !connectionActive ? (
              <div className="row wrap" style={{ marginTop: 12, alignItems: "center" }}>
                <Button type="button"
                  variant="default"
                  size="sm"
                  disabled={busy || !canManageCloud || !canManageServer}
                  onClick={() => {
                    setLocalError(null);
                    if (hostKind === "managed") void runEnable(connections.length === 0);
                    else {
                      setConsentAccepted(false);
                      setConsentOpen(true);
                    }
                  }}
                >
                  {busy ? "Enabling…" : "Enable Nexus Default"}
                </Button>
                {!canManageCloud ? <span className="cell-sub">Workspace owner or admin required.</span> : null}
                {!canManageServer ? <span className="cell-sub">Agent Server admin required.</span> : null}
              </div>
            ) : null}

            {connectionActive ? (
              <>
                {activeGrants.length === 0 ? (
                  <Notice tone="warning" role="alert">
                    No active grant.
                  </Notice>
                ) : (
                  <div className="stack" style={{ gap: 6, marginTop: 12 }}>
                    <div className="field-label">Grants</div>
                    {status.grants.slice(0, 5).map((grant) => (
                      <div key={grant.id} className="row-between wrap" style={{ gap: 8 }}>
                        <span className="cell-sub">
                          <span className="mono">{grant.tokenPrefix}…</span> · {grant.label}
                          {grant.status === "active" ? "" : ` · ${grant.status}`}
                        </span>
                        {grant.status === "active" && canManageCloud ? (
                          <Button type="button"
                            size="sm"
                            variant="ghost"
                            disabled={busy || pendingAction === grant.id}
                            onClick={() => void revoke(grant.id)}
                          >
                            {pendingAction === grant.id ? "Revoking…" : "Revoke"}
                          </Button>
                        ) : null}
                      </div>
                    ))}
                  </div>
                )}
                <div className="row wrap" style={{ marginTop: 12 }}>
                  <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => void platform.refresh()}>
                    <Icon name="RefreshCw" size={13} /> Refresh
                  </Button>
                </div>
              </>
            ) : null}
          </>
        ) : null}
      </CardContent>

      <Dialog
        open={consentOpen}
        onOpenChange={(next) => {
          if (!next && busy) return;
          setConsentOpen(next);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Enable Nexus Default</DialogTitle>
            <DialogDescription>Self-hosted opt-in</DialogDescription>
          </DialogHeader>
          <div className="stack" style={{ gap: 10 }}>
            <p className="muted" style={{ fontSize: 12.5, margin: 0 }}>
              Prompts and tool results are sent to KasiTek Cloud and routed to OpenRouter&apos;s{" "}
              <span className="mono">openrouter/free</span> model.
            </p>
            <div className="row" style={{ gap: 8, alignItems: "flex-start", fontSize: 13 }}>
              <Checkbox
                id="platform-inference-consent"
                checked={consentAccepted}
                onCheckedChange={(checked) => setConsentAccepted(checked === true)}
              />
              <Label htmlFor="platform-inference-consent">
                I understand prompt routing and want a revocable workspace grant stored on this server.
              </Label>
            </div>
            <p className="muted" style={{ fontSize: 12.5, margin: 0 }}>
              Existing agents, workspace defaults and connected providers are not changed.
            </p>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={busy} onClick={() => setConsentOpen(false)}>
              Cancel
            </Button>
            <Button type="button"
              variant="default"
              disabled={busy || !consentAccepted || !canManageCloud || !canManageServer}
              onClick={() => {
                setConsentOpen(false);
                void runEnable(connections.length === 0);
              }}
            >
              {busy ? "Enabling…" : "Enable Nexus Default"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
