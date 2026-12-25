import { useState } from "react";
import { AlertTriangle, RefreshCw } from "lucide-react";
import { Badge, Button, Modal } from "../primitives";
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
    <section className="card card-pad" aria-label="Nexus Default">
      <div className="card-head">
        <div>
          <h2 className="card-title">Nexus Default</h2>
          <p className="card-subtitle">
            {status?.billing?.canUsePaidModels
              ? `${status.billing.planName ?? "Paid"} · `
              : "Free · "}
            <span className="mono">{status?.model.id ?? "openrouter/free"}</span>
          </p>
        </div>
        <div className="provider-badge-row">
          {connectionActive ? <Badge tone="success">Active</Badge> : null}
          {connection?.isDefault ? <Badge tone="accent">Default</Badge> : null}
          {status && !status.available ? (
            <Badge tone="warning">{status.configured ? "Unavailable" : "Not configured"}</Badge>
          ) : null}
          {status?.available && !connectionActive ? <Badge tone="info">Available</Badge> : null}
        </div>
      </div>

      {loading && !status ? (
        <p className="muted" role="status" style={{ fontSize: 12.5 }}>
          Loading…
        </p>
      ) : null}

      {error ? (
        <div className="callout callout-warning" role="alert">
          <AlertTriangle size={16} />
          <div className="stack" style={{ gap: 8 }}>
            <div>Couldn’t load Nexus Default.</div>
            <div>
              <Button size="sm" variant="secondary" onClick={() => void platform.refresh()}>
                <RefreshCw size={13} /> Retry
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {status ? (
        <>
          {!status.available && status.configured ? (
            <div className="callout callout-warning" role="alert" style={{ marginBottom: 12 }}>
              <AlertTriangle size={16} />
              <div>{inferenceFailureLabel(status.error?.code)}</div>
            </div>
          ) : null}

          {status.available || connectionActive ? (
            <div className="provider-allowance-grid">
              <div className="provider-allowance-item">
                <span className="kv-key">Requests today</span>
                <span className="kv-val">
                  {formatCount(status.allowance.requests.used)} / {formatCount(status.allowance.requests.limit)}
                </span>
              </div>
              <div className="provider-allowance-item">
                <span className="kv-key">Tokens today</span>
                <span className="kv-val">
                  {formatCount(status.allowance.tokens.used)} / {formatCount(status.allowance.tokens.limit)}
                </span>
              </div>
              {lastRequest?.actualModel ? (
                <div className="provider-allowance-item">
                  <span className="kv-key">Last model</span>
                  <span className="kv-val mono">{lastRequest.actualModel}</span>
                </div>
              ) : null}
              <div className="provider-allowance-item">
                <span className="kv-key">Rate</span>
                <span className="kv-val">
                  {status.allowance.requestsPerMinute.used} / {status.allowance.requestsPerMinute.limit} per min ·{" "}
                  {status.allowance.concurrency.active} / {status.allowance.concurrency.limit} active
                </span>
              </div>
              {status.billing?.credits ? (
                <div className="provider-allowance-item">
                  <span className="kv-key">AI credits</span>
                  <span className="kv-val">{formatCreditUsd(status.billing.credits.totalAvailable)}</span>
                </div>
              ) : null}
              {status.billing ? (
                <div className="provider-allowance-item">
                  <span className="kv-key">Web search</span>
                  <span className="kv-val">
                    {status.billing.canUseManagedSearch ? "Included" : "Not included"}
                  </span>
                </div>
              ) : null}
            </div>
          ) : null}

          {status.billing?.configured ? (
            <div className="row wrap" style={{ marginTop: 10 }}>
              <a className="btn btn-ghost btn-sm" href="/usage">
                Billing &amp; usage
              </a>
            </div>
          ) : null}

          {status.available && failureCode ? (
            <div className="callout callout-warning" role="alert" style={{ marginTop: 10 }}>
              <AlertTriangle size={16} />
              <div>{inferenceFailureLabel(failureCode)}</div>
            </div>
          ) : null}

          {actionError ? (
            <div className="callout callout-danger" role="alert" style={{ marginTop: 10 }}>
              <AlertTriangle size={16} />
              <div>{actionError}</div>
            </div>
          ) : null}
          {localError && !actionError ? (
            <div className="callout callout-danger" role="alert" style={{ marginTop: 10 }}>
              <AlertTriangle size={16} />
              <div>{localError}</div>
            </div>
          ) : null}

          {status.available && !connectionActive ? (
            <div className="row wrap" style={{ marginTop: 12, alignItems: "center" }}>
              <Button
                variant="primary"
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
                <div className="callout callout-warning" role="alert" style={{ marginTop: 12 }}>
                  <AlertTriangle size={16} />
                  <div>No active grant.</div>
                </div>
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
                        <Button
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
                <Button variant="ghost" size="sm" disabled={busy} onClick={() => void platform.refresh()}>
                  <RefreshCw size={13} /> Refresh
                </Button>
              </div>
            </>
          ) : null}
        </>
      ) : null}

      <Modal
        open={consentOpen}
        title="Enable Nexus Default"
        description="Self-hosted opt-in"
        onClose={() => {
          if (busy) return;
          setConsentOpen(false);
        }}
        footer={
          <>
            <Button variant="secondary" disabled={busy} onClick={() => setConsentOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              disabled={busy || !consentAccepted || !canManageCloud || !canManageServer}
              onClick={() => {
                setConsentOpen(false);
                void runEnable(connections.length === 0);
              }}
            >
              {busy ? "Enabling…" : "Enable Nexus Default"}
            </Button>
          </>
        }
      >
        <div className="stack" style={{ gap: 10 }}>
          <p className="muted" style={{ fontSize: 12.5, margin: 0 }}>
            Prompts and tool results are sent to KasiTek Cloud and routed to OpenRouter&apos;s{" "}
            <span className="mono">openrouter/free</span> model.
          </p>
          <label className="row" style={{ gap: 8, alignItems: "flex-start", fontSize: 13 }}>
            <input
              type="checkbox"
              checked={consentAccepted}
              onChange={(event) => setConsentAccepted(event.target.checked)}
            />
            <span>I understand prompt routing and want a revocable workspace grant stored on this server.</span>
          </label>
          <p className="muted" style={{ fontSize: 12.5, margin: 0 }}>
            Existing agents, workspace defaults and connected providers are not changed.
          </p>
        </div>
      </Modal>
    </section>
  );
}
