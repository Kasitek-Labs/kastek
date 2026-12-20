import { useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useSpectra } from "../state/session";
import { Brand, errorText, formatDate, Notice } from "../components/ui";
import { ConfirmDialog } from "../components/workflow";
import { DirectError } from "../lib/direct";
import type { DirectConnection } from "../lib/types";

function SavedConnectionRow({ connection }: { connection: DirectConnection }) {
  const { activeDirect, activeDirectToken, reconnectDirect, forgetDirect, disconnectDirect } = useSpectra();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmForget, setConfirmForget] = useState(false);
  const isActive = activeDirect?.id === connection.id && Boolean(activeDirectToken);

  const reconnect = async (event: FormEvent) => {
    event.preventDefault();
    setBusy("reconnect");
    setError(null);
    try {
      await reconnectDirect(connection, token);
      navigate("/direct");
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(null);
    }
  };

  return (
    <li className="connection-row">
      <div className="connection-main">
        <div>
          <strong>{connection.name}</strong> {isActive ? <span className="sample-badge">Connected</span> : null}
          <div>
            <code className="direct-url">{connection.baseUrl}</code>
          </div>
          <div className="muted small">
            {connection.workspaceName} · API {connection.apiVersion}
            {connection.serverVersion ? ` · server ${connection.serverVersion}` : ""} · last connected {formatDate(connection.lastConnectedAt)}
          </div>
        </div>
        <div className="page-actions">
          {isActive ? (
            <>
              <button type="button" className="btn btn-small btn-primary" onClick={() => navigate("/direct")}>
                Open workspace
              </button>
              <button type="button" className="btn btn-small" onClick={() => disconnectDirect()}>
                Disconnect
              </button>
            </>
          ) : (
            <button type="button" className="btn btn-small btn-primary" onClick={() => setOpen((value) => !value)}>
              {open ? "Cancel" : "Reconnect…"}
            </button>
          )}
          <button
            type="button"
            className="btn btn-small btn-ghost"
            onClick={() => setConfirmForget(true)}
          >
            Forget
          </button>
        </div>
      </div>
      {open && !isActive ? (
        <form className="run-form run-form-inline reconnect-form" onSubmit={reconnect}>
          {error ? <Notice tone="error">{error}</Notice> : null}
          <label className="field field-grow">
            <span>API token for {connection.name}</span>
            <input
              type="password"
              autoComplete="off"
              value={token}
              onChange={(event) => setToken(event.target.value)}
              placeholder="Required if EVALS_API_TOKEN is set; left blank otherwise"
            />
          </label>
          <button type="submit" className="btn btn-primary" disabled={busy === "reconnect"}>
            {busy === "reconnect" ? "Testing…" : "Test & reconnect"}
          </button>
          <span className="muted small">Token stays in memory for this tab only.</span>
        </form>
      ) : null}
      {confirmForget ? (
        <ConfirmDialog
          title={`Forget saved connection "${connection.name}"?`}
          confirmLabel="Forget connection"
          danger
          onCancel={() => setConfirmForget(false)}
          onConfirm={() => {
            setConfirmForget(false);
            forgetDirect(connection.id);
          }}
        >
          Server data is not deleted. Only saved non-secret metadata in this browser is removed.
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
    connectDirect,
    disconnectDirect,
    unauthenticated,
    account,
    directRevoked,
  } = useSpectra();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const revoked = params.get("revoked") === "1" || directRevoked;

  const [name, setName] = useState("");
  const [baseUrl, setBaseUrl] = useState("http://127.0.0.1:4320");
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showAdvancedHelp, setShowAdvancedHelp] = useState(false);
  const directActive = Boolean(activeDirect && activeDirectToken);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      // Explicit test: /api/capabilities and /api/workspace must both succeed before saving metadata or opening the workspace.
      await connectDirect({ name: name.trim() || undefined, baseUrl, token });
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
          <Brand />
        </Link>
        <nav className="landing-nav-actions" aria-label="Spectra navigation">
          {directActive ? (
            <Link className="btn btn-small btn-primary" to="/direct">
              Open direct workspace
            </Link>
          ) : null}
          {unauthenticated ? (
            <Link className="btn btn-ghost" to="/login">
              Hosted sign in
            </Link>
          ) : (
            <Link className="btn btn-ghost" to="/overview">
              Hosted workspace
            </Link>
          )}
        </nav>
      </header>

      <main className="servers-main">
        <div className="page-head">
          <div>
            <span className="eyebrow">Direct mode</span>
            <h1>Connect a self-hosted Spectra server</h1>
            <p className="muted">
              Run the open-source <code>evals serve</code> server on your own machine or network and connect this browser to it. In direct mode
              the browser talks only to your server: suites, runs, baselines, credentials and exports stay on your infrastructure.
            </p>
          </div>
        </div>

        {revoked ? (
          <Notice tone="warning">
            The self-hosted server rejected the saved credentials, so the direct session was closed. Reconnect below with a valid API token.
          </Notice>
        ) : null}
        {directActive && activeDirect ? (
          <Notice tone="success">
            Direct workspace active: <strong>{activeDirect.name}</strong> at <code>{activeDirect.baseUrl}</code>.{" "}
            <button
              type="button"
              className="btn btn-small"
              onClick={() => {
                disconnectDirect();
              }}
            >
              Disconnect
            </button>
          </Notice>
        ) : null}

        <div className="servers-grid">
          <section className="panel">
            <div className="panel-head">
              <h2>New connection</h2>
            </div>
            <p className="muted small">
              The connection is tested explicitly before anything is saved: Spectra checks API version 1.0, required capabilities and workspace
              access.
            </p>
            {error ? <Notice tone="error">{error}</Notice> : null}
            <form className="form-stack" onSubmit={submit}>
              <label className="field">
                <span>Display name (optional)</span>
                <input type="text" value={name} onChange={(event) => setName(event.target.value)} placeholder="Lab evals server" maxLength={80} />
              </label>
              <label className="field">
                <span>Server URL</span>
                <input
                  type="url"
                  className="mono"
                  value={baseUrl}
                  onChange={(event) => setBaseUrl(event.target.value)}
                  required
                  placeholder="http://127.0.0.1:4320"
                />
                <small className="muted">Use HTTPS for remote servers. Loopback HTTP is allowed for local development.</small>
              </label>
              <label className="field">
                <span>API token</span>
                <input
                  type="password"
                  autoComplete="off"
                  value={token}
                  onChange={(event) => setToken(event.target.value)}
                  placeholder="Required when EVALS_API_TOKEN is set"
                />
                <small className="muted">Held in memory for this tab only. Never written to browser storage or cookies.</small>
              </label>
              <div className="page-actions">
                <button type="submit" className="btn btn-primary btn-large" disabled={busy}>
                  {busy ? "Testing connection…" : "Test connection and open workspace"}
                </button>
              </div>
            </form>
          </section>

          <section className="panel">
            <div className="panel-head">
              <h2>Saved connections</h2>
              <span className="muted small">{directConnections.length} saved</span>
            </div>
            <p className="muted small">
              Only non-secret metadata is saved (server URL, version, capability list, workspace name). Tokens are memory-only, so after a page
              reload you reconnect explicitly.
            </p>
            {directConnections.length === 0 ? (
              <p className="muted">No self-hosted servers saved yet.</p>
            ) : (
              <ul className="connection-list">
                {directConnections.map((connection) => (
                  <SavedConnectionRow key={connection.id} connection={connection} />
                ))}
              </ul>
            )}
          </section>
        </div>

        <section className="panel servers-help">
          <div className="panel-head">
            <h2>Run the server</h2>
            <button type="button" className="btn btn-small" onClick={() => setShowAdvancedHelp((value) => !value)}>
              {showAdvancedHelp ? "Hide details" : "CORS, auth & permissions"}
            </button>
          </div>
          <pre className="code-block">{`# In a checkout of Kasitek-Labs/evals (open-source, account-free)
pnpm --filter @kasitek/evals-server build
EVALS_API_TOKEN=choose-a-token \\
EVALS_CORS_ORIGINS=${typeof window !== "undefined" ? window.location.origin : "http://localhost:3180"} \\
node packages/cli/dist/cli.js serve --data-dir ./spectra-workspace --port 4320`}</pre>
          <p className="muted small">
            The server prints its URL. Existing workspaces, profiles, regression plans and results are served from <code>--data-dir</code>; no
            account or KasiTek session is required to run it.
          </p>
          {showAdvancedHelp ? (
            <div className="help-grid">
              <div>
                <h3>Authentication</h3>
                <p className="muted small">
                  Set <code>EVALS_API_TOKEN</code> on the server and paste the same value as the API token here. Requests send{" "}
                  <code>Authorization: Bearer …</code>. Revoking or rotating the token makes the next direct request fail with 401 and closes
                  the direct session; reconnect with the new token.
                </p>
              </div>
              <div>
                <h3>CORS</h3>
                <p className="muted small">
                  The browser calls your server directly, so add this page’s origin to <code>EVALS_CORS_ORIGINS</code> (comma-separated). A CORS
                  failure is reported as “could not reach the server”.
                </p>
              </div>
              <div>
                <h3>Privacy boundary</h3>
                <p className="muted small">
                  The hosted API never receives direct workspace content and never proxies requests to your localhost. Disconnecting or forgetting
                  a connection does not delete anything on the server.
                </p>
              </div>
              <div>
                <h3>Browser network permission</h3>
                <p className="muted small">
                  When this page is served over HTTPS, browsers may ask for local network access before connecting to a loopback or LAN server.
                  Allow it for the origin you trust; the connection test fails closed if permission is denied.
                </p>
              </div>
            </div>
          ) : null}
        </section>
      </main>
    </div>
  );
}
