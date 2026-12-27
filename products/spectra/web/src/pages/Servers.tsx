import { useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Badge } from "@kasitek-labs/ui/badge";
import { BrandLockup } from "@kasitek-labs/ui/brand";
import { Button } from "@kasitek-labs/ui/button";
import { Card } from "@kasitek-labs/ui/card";
import { CodeBlock } from "@kasitek-labs/ui/code";
import { Input } from "@kasitek-labs/ui/input";
import { Label } from "@kasitek-labs/ui/label";
import { useSpectra } from "../state/session";
import { EmptyState, errorText, formatDate, Notice } from "../components/ui";
import { ConfirmDialog, PageIntro } from "../components/workflow";
import { DirectError, normalizeServerUrl } from "../lib/direct";
import type { DirectConnection } from "../lib/types";

function permissionLabel(permissions: string[]): string {
  if (permissions.includes("manage")) return "manage";
  if (permissions.includes("write")) return "write";
  if (permissions.includes("run")) return "run";
  return "read";
}

function SavedConnectionRow({ connection }: { connection: DirectConnection }) {
  const { activeDirect, activeDirectToken, reconnectDirect, forgetDirect, disconnectDirect, revokePairing } = useSpectra();
  const navigate = useNavigate();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmRevoke, setConfirmRevoke] = useState(false);
  const [confirmForget, setConfirmForget] = useState(false);
  const isActive = activeDirect?.id === connection.id && Boolean(activeDirectToken);

  const reconnect = async () => {
    setBusy("connect");
    setError(null);
    setNotice(null);
    try {
      await reconnectDirect(connection);
      navigate("/direct");
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(null);
    }
  };

  const revoke = async () => {
    setBusy("revoke");
    setError(null);
    setNotice(null);
    try {
      const result = await revokePairing(connection.id);
      setConfirmRevoke(false);
      if (!result.serverRevoked || !result.spectraRevoked) {
        setError(result.errors[0] ?? "Pairing was removed from this browser but one endpoint did not confirm revocation.");
      } else {
        setNotice("Pairing revoked on both sides.");
      }
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(null);
    }
  };

  return (
    <li>
      <Card className="connection-row flex min-w-0 flex-col gap-3 p-3">
        <div className="connection-main flex flex-wrap justify-between gap-3">
          <div>
            <strong>{connection.name}</strong>{" "}
            {isActive ? (
              <Badge variant="secondary" className="sample-badge">
                Connected
              </Badge>
            ) : null}
            <div>
              <code className="direct-url">{connection.baseUrl}</code>
            </div>
            <div className="muted small">
              {connection.workspaceName} · permissions {permissionLabel(connection.permissions)} · last connected {formatDate(connection.lastConnectedAt)}
            </div>
            <div className="muted small">
              server <code>{connection.serverId}</code> · key <code>{connection.serverKeyThumbprint.slice(0, 12)}…</code>
            </div>
          </div>
          <div className="page-actions">
            {isActive ? (
              <>
                <Button type="button" size="sm" onClick={() => navigate("/direct")}>
                  Open workspace
                </Button>
                <Button type="button" variant="outline" size="sm" onClick={() => disconnectDirect()}>
                  Disconnect
                </Button>
              </>
            ) : (
              <Button type="button" size="sm" onClick={() => void reconnect()} disabled={busy === "connect"}>
                {busy === "connect" ? "Connecting…" : "Connect"}
              </Button>
            )}
            <Button type="button" variant="destructive" size="sm" onClick={() => setConfirmRevoke(true)} disabled={busy !== null}>
              Revoke pairing
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => setConfirmForget(true)} disabled={busy !== null}>
              Forget
            </Button>
          </div>
        </div>
        {error ? <Notice tone="error">{error}</Notice> : null}
        {notice ? <Notice tone="success">{notice}</Notice> : null}
      </Card>
      {confirmRevoke ? (
        <ConfirmDialog
          title={`Revoke pairing "${connection.name}"?`}
          confirmLabel="Revoke pairing"
          danger
          busy={busy === "revoke"}
          onCancel={() => setConfirmRevoke(false)}
          onConfirm={() => void revoke()}
        >
          This removes the pairing on the evaluation server and in this Spectra workspace. The saved connection and browser key are deleted; pair again with a new one-time code.
        </ConfirmDialog>
      ) : null}
      {confirmForget ? (
        <ConfirmDialog
          title={`Forget "${connection.name}"?`}
          confirmLabel="Forget"
          danger
          onCancel={() => setConfirmForget(false)}
          onConfirm={() => {
            setConfirmForget(false);
            forgetDirect(connection.id);
          }}
        >
          Removes this browser’s saved pairing metadata and key. The pairing on the evaluation server is not revoked.
        </ConfirmDialog>
      ) : null}
    </li>
  );
}

export function ServersPage() {
  const {
    directConnections,
    activeDirect,
    activeDirectToken,
    activeWorkspace,
    connectDirect,
    disconnectDirect,
    unauthenticated,
    directRevoked,
    directNotice,
  } = useSpectra();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const revoked = params.get("revoked") === "1" || directRevoked;
  const pairingRevoked = params.get("revoked") === "2" || directNotice?.tone === "success";

  const [name, setName] = useState("");
  const [baseUrl, setBaseUrl] = useState("http://127.0.0.1:4320");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showAdvancedHelp, setShowAdvancedHelp] = useState(false);
  const directActive = Boolean(activeDirect && activeDirectToken);
  const issuerUrl = typeof window !== "undefined" ? window.location.origin : "https://spectra.example";
  const workspaceId = activeWorkspace?.id ?? "<workspace-id>";

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      normalizeServerUrl(baseUrl);
      await connectDirect({ name: name.trim() || undefined, baseUrl, code });
      navigate("/direct");
    } catch (caught) {
      setError(caught instanceof DirectError || caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="servers-page">
      <header className="servers-nav">
        <Link to={directActive ? "/direct" : unauthenticated ? "/" : "/overview"} className="sidebar-brand">
          <BrandLockup
            product="spectra"
            size={24}
            byline="by KasiTek"
            className="brand"
            markClassName="spectra-mark"
            nameClassName="brand-name"
            bylineClassName="brand-by"
          />
        </Link>
        <nav className="landing-nav-actions" aria-label="Spectra navigation">
          {directActive ? (
            <Button asChild size="sm">
              <Link to="/direct">Open direct workspace</Link>
            </Button>
          ) : null}
          {unauthenticated ? (
            <Button asChild variant="ghost">
              <Link to="/login">Hosted sign in</Link>
            </Button>
          ) : (
            <Button asChild variant="ghost">
              <Link to="/overview">Hosted workspace</Link>
            </Button>
          )}
        </nav>
      </header>

      <main className="servers-main">
        <PageIntro eyebrow="Direct mode" title="Pair a Spectra evaluation server">
          Pair this browser with an <code>evals serve</code> instance using a one-time code. Browser requests use short-lived DPoP-bound tokens issued by Spectra for your signed-in workspace identity.
        </PageIntro>

        {revoked ? (
          <Notice tone="warning">
            {directRevoked
              ? "This pairing was revoked or is no longer valid. Pair the server again with a new one-time code."
              : "Your Spectra session needs sign-in to renew the paired server. Sign in and connect the saved pairing again."}
          </Notice>
        ) : null}
        {pairingRevoked ? <Notice tone="success">{directNotice?.text ?? "Pairing revoked on both sides."}</Notice> : null}
        {directNotice && directNotice.tone !== "success" ? <Notice tone={directNotice.tone}>{directNotice.text}</Notice> : null}
        {directActive && activeDirect ? (
          <Notice tone="success">
            Direct workspace active: <strong>{activeDirect.name}</strong> at <code>{activeDirect.baseUrl}</code>.{" "}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                disconnectDirect();
              }}
            >
              Disconnect
            </Button>
          </Notice>
        ) : null}

        <div className="servers-grid">
          <Card className="panel min-w-0 gap-3.5 p-4">
            <div className="panel-head">
              <h2>New pairing</h2>
            </div>
            <div className="stack gap-3.5">
              <p className="muted small">Create a one-time code on the evaluation server, then enter it here while signed in to the target workspace.</p>
              {error ? <Notice tone="error">{error}</Notice> : null}
              <form className="form-stack" onSubmit={submit}>
                <div className="field">
                  <Label htmlFor="server-display-name">Display name (optional)</Label>
                  <Input
                    id="server-display-name"
                    type="text"
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    placeholder="Lab evals server"
                    maxLength={80}
                  />
                </div>
                <div className="field">
                  <Label htmlFor="server-url">Server URL</Label>
                  <Input
                    id="server-url"
                    type="url"
                    className="mono"
                    value={baseUrl}
                    onChange={(event) => setBaseUrl(event.target.value)}
                    required
                    placeholder="http://127.0.0.1:4320"
                  />
                  <small className="muted">Use HTTPS for remote servers. Loopback HTTP is allowed for local development.</small>
                </div>
                <div className="field">
                  <Label htmlFor="server-pairing-code">Pairing code</Label>
                  <Input
                    id="server-pairing-code"
                    type="password"
                    autoComplete="off"
                    value={code}
                    onChange={(event) => setCode(event.target.value)}
                    required
                    placeholder="spc_…"
                  />
                  <small className="muted">
                    One-time code from <code>evals pairing init</code>. Never stored.
                  </small>
                </div>
                <div className="page-actions">
                  <Button type="submit" size="lg" disabled={busy}>
                    {busy ? "Pairing server…" : "Pair server and open workspace"}
                  </Button>
                </div>
              </form>
            </div>
          </Card>

          <Card className="panel min-w-0 gap-3.5 p-4">
            <div className="panel-head">
              <h2>Saved pairings</h2>
              <span className="muted small">{directConnections.length} saved</span>
            </div>
            <div className="stack gap-3.5">
              <p className="muted small">
                Only non-secret pairing metadata is saved. The non-extractable browser key stays in IndexedDB; access tokens are memory-only and renew for this signed-in workspace.
              </p>
              {directConnections.length === 0 ? (
                <EmptyState title="No paired servers yet." />
              ) : (
                <ul className="connection-list">
                  {directConnections.map((connection) => (
                    <SavedConnectionRow key={connection.id} connection={connection} />
                  ))}
                </ul>
              )}
            </div>
          </Card>
        </div>

        <Card className="panel min-w-0 servers-help gap-3.5 p-4">
          <div className="panel-head">
            <h2>Run the server</h2>
            <Button type="button" variant="outline" size="sm" onClick={() => setShowAdvancedHelp((value) => !value)}>
              {showAdvancedHelp ? "Hide details" : "Pairing, CORS & limits"}
            </Button>
          </div>
          <div className="stack gap-3.5">
            <CodeBlock
              copyable={false}
              code={`# Evaluation server data root: ./spectra-workspace
EVALS_CORS_ORIGINS=${issuerUrl} \\
node packages/cli/dist/cli.js serve --data-dir ./spectra-workspace --port 4320

# In another terminal: approve the exact issuer, workspace and local ceiling
node packages/cli/dist/cli.js pairing init \\
  --issuer ${issuerUrl} \\
  --workspace ${workspaceId} \\
  --permissions read,run \\
  --data-dir ./spectra-workspace`}
            />
            <p className="muted small">The command prints a one-time code. The server needs no tunnel and no static console token.</p>
            {showAdvancedHelp ? (
              <div className="help-grid">
                <div>
                  <h3>Pairing</h3>
                  <p className="muted small">
                    Each code expires and works once. The evaluation server verifies Spectra&apos;s short-lived ES256 tokens against its pinned issuer, exact workspace and server identity, then enforces the local permission ceiling.
                  </p>
                </div>
                <div>
                  <h3>DPoP &amp; storage</h3>
                  <p className="muted small">
                    Requests carry a per-request DPoP proof signed by a non-extractable browser key. Refreshing or signing back in renews access without pasting a key; logout and server switches clear memory. Pairings are revoked on both sides manually or from <code>evals pairing revoke</code>.
                  </p>
                </div>
                <div>
                  <h3>CORS</h3>
                  <p className="muted small">
                    Add this page&apos;s origin to <code>EVALS_CORS_ORIGINS</code> (comma-separated). A CORS failure is reported as “could not reach the server”.
                  </p>
                </div>
                <div>
                  <h3>SDK keys</h3>
                  <p className="muted small">
                    <code>EVALS_API_TOKEN</code> remains for standalone SDK and CLI clients. The browser console no longer accepts static server API tokens; legacy saved console metadata is purged and requires pairing.
                  </p>
                </div>
              </div>
            ) : null}
          </div>
        </Card>
      </main>
    </div>
  );
}
