import { useState } from "react";
import { AlertTriangle, RefreshCw, ShieldCheck } from "lucide-react";
import { Badge, Button, Modal } from "../primitives";
import { errorMessage } from "../api";
import type { ProviderConnection } from "../providerConnections";
import { inferenceFailureLabel, usePlatformInference } from "../platformInference";

function describeError(error: unknown): string {
  const record = error && typeof error === "object" ? (error as { code?: unknown; retryAfterSeconds?: unknown }) : null;
  const code = typeof record?.code === "string" ? record.code : null;
  const base = errorMessage(error);
  const retry =
    typeof record?.retryAfterSeconds === "number" && record.retryAfterSeconds > 0
      ? ` Retry in ${record.retryAfterSeconds}s.`
      : "";
  return `${base}${code && !base.includes(code) ? ` (${code})` : ""}${retry}`;
}

const MANAGED_PRESET = "kasitek-auto";

function formatCount(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(value % 1_000_000 === 0 ? 0 : 1)}M`;
  if (value >= 1_000) return value.toLocaleString("en-US");
  return String(value);
}

export function PlatformInferenceCard({
  connections,
  canManageServer,
  onChanged,
  onAddByok,
}: {
  connections: ProviderConnection[];
  canManageServer: boolean;
  onChanged: () => void;
  onAddByok: () => void;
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
      await platform.enableKasiTekAuto({
        makeDefault,
        label: hostKind === "managed" ? "Nexus hosted auto" : "Nexus self-hosted opt-in",
      });
      onChanged();
    } catch (cause) {
      setLocalError(describeError(cause));
    }
  };

  const revoke = async (grantId: string) => {
    setLocalError(null);
    setPendingAction(grantId);
    try {
      await platform.revokeGrant(grantId);
      platform.notifyServerChanged();
    } catch (cause) {
      setLocalError(describeError(cause));
    } finally {
      setPendingAction(null);
    }
  };

  return (
    <section className="card card-pad" aria-label="KasiTek Auto managed inference">
      <div className="card-head">
        <div>
          <h2 className="card-title">KasiTek Auto (Free)</h2>
          <p className="card-subtitle">
            Hosted free model. Prompts and tool results route through KasiTek Cloud to OpenRouter{" "}
            <span className="mono">{status?.model.id ?? "openrouter/free"}</span>. No paid fallback.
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
          Loading platform allowance…
        </p>
      ) : null}

      {error ? (
        <div className="callout callout-warning" role="alert">
          <AlertTriangle size={16} />
          <div className="stack" style={{ gap: 8 }}>
            <div>Platform inference status unavailable: {error}</div>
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
          {!status.available ? (
            <div className="callout callout-warning" role="alert" style={{ marginBottom: 12 }}>
              <AlertTriangle size={16} />
              <div>
                <strong>{inferenceFailureLabel(status.error?.code)}.</strong>{" "}
                {status.error?.message ? `${status.error.message}.` : null} Connect your own provider key to use Nexus.
                {status.error?.code ? <span className="mono"> ({status.error.code})</span> : null}
              </div>
            </div>
          ) : null}

          <div className="provider-capability-row" style={{ marginBottom: 10 }}>
            <Badge tone="neutral">Model: {status.model.id}</Badge>
            <Badge tone="success">Free</Badge>
            <Badge tone="neutral">No paid fallback</Badge>
          </div>

          <div className="kv-list provider-connection-meta">
            <div className="kv-row">
              <span className="kv-key">Requests today</span>
              <span className="kv-val">
                {formatCount(status.allowance.requests.used)} / {formatCount(status.allowance.requests.limit)}
                <span className="cell-sub"> · {formatCount(status.allowance.requests.remaining)} remaining</span>
              </span>
            </div>
            <div className="kv-row">
              <span className="kv-key">Tokens today</span>
              <span className="kv-val">
                {formatCount(status.allowance.tokens.used)} / {formatCount(status.allowance.tokens.limit)}
                <span className="cell-sub"> · {formatCount(status.allowance.tokens.remaining)} remaining</span>
              </span>
            </div>
            <div className="kv-row">
              <span className="kv-key">Last served model</span>
              <span className="kv-val mono">
                {lastRequest?.actualModel ?? "—"}
                {lastRequest?.actualModel ? (
                  <span className="cell-sub"> · requested {lastRequest.requestedModel}</span>
                ) : (
                  <span className="cell-sub"> · shown after the next response</span>
                )}
              </span>
            </div>
            <div className="kv-row">
              <span className="kv-key">Rate / concurrency</span>
              <span className="kv-val">
                {status.allowance.requestsPerMinute.used} / {status.allowance.requestsPerMinute.limit} per minute ·{" "}
                {status.allowance.concurrency.active} / {status.allowance.concurrency.limit} active
              </span>
            </div>
          </div>

          {failureCode ? (
            <div className="callout callout-warning" role="alert" style={{ marginTop: 10 }}>
              <AlertTriangle size={16} />
              <div>
                {inferenceFailureLabel(failureCode)}
                {lastRequest?.errorCode ? <span className="mono"> ({lastRequest.errorCode})</span> : null}
              </div>
            </div>
          ) : null}

          {actionError ? (
            <div className="callout callout-danger" role="alert" style={{ marginTop: 10 }}>
              <AlertTriangle size={16} />
              <div>{actionError}</div>
            </div>
          ) : null}
          {localError ? (
            <div className="callout callout-danger" role="alert" style={{ marginTop: 10 }}>
              <AlertTriangle size={16} />
              <div>{localError}</div>
            </div>
          ) : null}

          {status.available && !connectionActive ? (
            <div className="row wrap" style={{ marginTop: 12 }}>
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
                {busy ? "Enabling…" : "Enable KasiTek Auto"}
              </Button>
              <Button variant="secondary" size="sm" disabled={!canManageServer} onClick={onAddByok}>
                Connect your own provider
              </Button>
              {!canManageCloud ? <span className="cell-sub">Workspace owner or admin required.</span> : null}
              {!canManageServer ? <span className="cell-sub">Agent Server admin required.</span> : null}
            </div>
          ) : null}

          {connectionActive ? (
            <>
              {activeGrants.length === 0 ? (
                <div className="callout callout-warning" role="alert" style={{ marginTop: 10 }}>
                  <AlertTriangle size={16} />
                  <div>
                    No active grant. KasiTek Auto requests will fail until you create a new grant or reconnect the
                    model provider.
                  </div>
                </div>
              ) : (
                <div className="stack" style={{ gap: 6, marginTop: 12 }}>
                  <div className="field-label">Grants</div>
                  {status.grants.slice(0, 5).map((grant) => (
                    <div key={grant.id} className="row-between wrap" style={{ gap: 8 }}>
                      <span className="cell-sub">
                        <span className="mono">{grant.tokenPrefix}…</span> · {grant.label} ·{" "}
                        {grant.status === "active" ? "Active" : grant.status}
                        {grant.lastUsedAt ? ` · last used ${new Date(grant.lastUsedAt).toLocaleString()}` : ""}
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
                <Button variant="secondary" size="sm" disabled={!canManageServer} onClick={onAddByok}>
                  Connect your own provider
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busy}
                  onClick={() => void platform.refresh()}
                >
                  <RefreshCw size={13} /> Refresh allowance
                </Button>
              </div>
            </>
          ) : null}

          {!connectionActive ? (
            <div className="row wrap" style={{ marginTop: 10 }}>
              <Button
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() => void platform.refresh()}
              >
                <RefreshCw size={13} /> Refresh allowance
              </Button>
              <span className="cell-sub">
                <ShieldCheck size={12} aria-hidden="true" /> Scoped revocable workspace grant. BYOK stays available.
              </span>
            </div>
          ) : null}
        </>
      ) : null}

      <Modal
        open={consentOpen}
        title="Enable KasiTek Auto (Free)"
        description="Explicit self-hosted opt-in"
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
              {busy ? "Enabling…" : "Enable KasiTek Auto"}
            </Button>
          </>
        }
      >
        <div className="stack" style={{ gap: 10 }}>
          <p className="muted" style={{ fontSize: 12.5, margin: 0 }}>
            Prompts, tool calls and tool results from this Agent Server are sent to KasiTek Cloud and routed to
            OpenRouter&apos;s <span className="mono">openrouter/free</span> model. No paid fallback is used.
          </p>
          <label className="row" style={{ gap: 8, alignItems: "flex-start", fontSize: 13 }}>
            <input
              type="checkbox"
              checked={consentAccepted}
              onChange={(event) => setConsentAccepted(event.target.checked)}
            />
            <span>
              I understand prompt routing and want a scoped, revocable workspace grant stored on this server. The
              upstream provider key is never sent to the server or browser.
            </span>
          </label>
          <p className="muted" style={{ fontSize: 12.5, margin: 0 }}>
            Existing agents, workspace defaults and BYOK providers are not changed. New drafts use KasiTek Auto by
            default only when this workspace has no existing agents or provider configuration.
          </p>
        </div>
      </Modal>
    </section>
  );
}
