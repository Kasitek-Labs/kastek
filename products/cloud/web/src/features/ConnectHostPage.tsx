import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { AlertTriangle, ArrowLeft, CheckCircle2, Plug, ShieldCheck } from "lucide-react";
import type { ClientHostVerification, CloudHostCheckCategory, CloudHostRoutingMode } from "@kasitek-labs/contracts";
import { Button, Field } from "@/nexus-ui";
import { docsHelpUrl } from "@kasitek-labs/docs-help";
import { cloudApi, errorMessage } from "@/app/api";
import { getDeviceId, setDirectCredential } from "@/app/nexusTransport";
import {
  isLoopbackHost,
  isPrivateHost,
  normalizeEndpointInput,
  testHostConnection,
  validateEndpointForRouting,
} from "@/app/hostVerification";
import { routingLabel } from "@/app/nav";
import { useCloud } from "@/app/session";

const categoryLabel: Record<CloudHostCheckCategory, string> = {
  ok: "Connection verified",
  unauthorized: "Credential rejected",
  forbidden: "Credential not permitted",
  incompatible: "Incompatible server version",
  wrong_service: "Not a Nexus Agent Server",
  timeout: "Server timed out",
  unavailable: "Server unavailable",
  invalid_config: "Invalid connection configuration",
};

function originLabel(value: string): string {
  try {
    return new URL(value).origin;
  } catch {
    return value;
  }
}

export function ConnectHostPage() {
  const { activeWorkspace } = useCloud();
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [endpointUrl, setEndpointUrl] = useState("");
  const [credential, setCredential] = useState("");
  const [routingMode, setRoutingMode] = useState<CloudHostRoutingMode>("direct");
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<ClientHostVerification | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setTestResult(null);
    setError(null);
  }, [endpointUrl, credential, routingMode]);

  const localOrPrivate = useMemo(() => {
    try {
      const parsed = new URL(endpointUrl.trim());
      return isLoopbackHost(parsed.hostname) || isPrivateHost(parsed.hostname);
    } catch {
      return false;
    }
  }, [endpointUrl]);

  useEffect(() => {
    if (localOrPrivate && routingMode === "proxy") setRoutingMode("direct");
  }, [localOrPrivate, routingMode]);

  const testConnection = async () => {
    if (!activeWorkspace) return;
    if (!endpointUrl.trim()) {
      setError("Enter the Agent Server URL first.");
      return;
    }
    setTesting(true);
    setError(null);
    setTestResult(null);
    try {
      const normalized = normalizeEndpointInput(endpointUrl);
      validateEndpointForRouting(normalized, routingMode);
      const result = await testHostConnection(activeWorkspace.id, {
        endpointUrl: normalized,
        routingMode,
        credential: credential.trim() || null,
      });
      setTestResult(result);
    } catch (cause) {
      setTestResult({
        ok: false,
        category: "invalid_config",
        message: errorMessage(cause),
        checkedAt: new Date().toISOString(),
      });
    } finally {
      setTesting(false);
    }
  };

  const connect = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!activeWorkspace) return;
    if (!name.trim() || !endpointUrl.trim()) {
      setError("Name and server URL are required.");
      return;
    }
    if (!testResult?.ok) {
      setError("Test the connection successfully before connecting.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const normalized = normalizeEndpointInput(endpointUrl);
      validateEndpointForRouting(normalized, routingMode);
      const result = await cloudApi.connectExternalHost(activeWorkspace.id, {
        name: name.trim(),
        endpointUrl: normalized,
        routingMode,
        deviceId: getDeviceId(),
        ...(routingMode === "proxy" && credential.trim() ? { credential: credential.trim() } : {}),
        ...(routingMode === "direct" ? { clientVerification: testResult } : {}),
      });
      if (routingMode === "direct" && credential.trim()) {
        setDirectCredential(activeWorkspace.id, result.host.id, credential);
      }
      navigate(`/settings/connections/${result.host.id}/workspace/overview`);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setSubmitting(false);
    }
  };

  const verifiedOrigin = (() => {
    try {
      return originLabel(normalizeEndpointInput(endpointUrl));
    } catch {
      return originLabel(endpointUrl);
    }
  })();

  return (
    <div className="cloud-stack">
      <div className="page-head">
        <div className="page-title-block">
          <div className="breadcrumbs">
            <Link to="/settings">Settings</Link>
            <span>/</span>
            <Link to="/settings/connections">Connections</Link>
          </div>
          <h1 className="page-title">Connect Nexus server</h1>
          <p className="page-subtitle">
            Link an existing local or remote Nexus Agent Server. Test it before saving; nothing is created on the
            server.
          </p>
        </div>
        <div className="page-actions">
          <a
            href={docsHelpUrl("nexus", "connect-server")}
            target="_blank"
            rel="noreferrer noopener"
            className="btn btn-ghost"
          >
            Connection guide
          </a>
          <Link to="/settings/connections" className="btn btn-ghost">
            <ArrowLeft size={15} />
            Back
          </Link>
        </div>
      </div>

      <div className="card card-pad" style={{ maxWidth: 680 }}>
        <form className="cloud-form" onSubmit={connect}>
          <Field label="Name" hint="Shown in workspace navigation.">
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Local development server"
              maxLength={80}
              autoFocus
            />
          </Field>
          <Field
            label="Server URL"
            hint="Origin of the Agent Server, for example http://127.0.0.1:4300 or https://agents.example.com"
          >
            <input
              value={endpointUrl}
              onChange={(event) => setEndpointUrl(event.target.value)}
              placeholder="http://127.0.0.1:4300"
              inputMode="url"
            />
          </Field>
          <Field label="Routing" hint="Browser-direct keeps traffic on this device; cloud proxy only supports public HTTPS servers.">
            <select
              value={routingMode}
              onChange={(event) => setRoutingMode(event.target.value as CloudHostRoutingMode)}
            >
              <option value="direct">Browser-direct (recommended)</option>
              <option value="proxy" disabled={localOrPrivate}>
                Cloud proxy (public HTTPS only)
              </option>
            </select>
          </Field>
          <Field
            label="Server API credential"
            optional
            hint={
              routingMode === "direct"
                ? "Kept in this browser tab's memory only. Never sent to hosted Nexus or stored in browser storage."
                : "Encrypted and stored by hosted Nexus so this workspace can reach the remote server."
            }
          >
            <input
              type="password"
              value={credential}
              onChange={(event) => setCredential(event.target.value)}
              placeholder="Bearer API key or login token"
              autoComplete="off"
            />
          </Field>

          <div className="cloud-route-summary">
            <span className="badge badge-neutral">{routingLabel(routingMode)}</span>
            {verifiedOrigin ? <span className="mono faint">{verifiedOrigin}</span> : null}
          </div>
          <div className="callout callout-info">
            <ShieldCheck size={16} />
            <div>
              {routingMode === "direct"
                ? "Hosted Nexus saves the name, URL, routing mode, device scope and verified server identity. The credential stays in this browser tab and is requested again after reload."
                : "Hosted Nexus saves the connection and encrypts the credential. The credential is only sent to this server URL, and local or private endpoints cannot use the proxy."}
            </div>
          </div>

          {testResult ? (
            <div className={`cloud-test-result ${testResult.ok ? "ok" : "fail"}`} role="status">
              <div className="cloud-test-head">
                {testResult.ok ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />}
                <span>{categoryLabel[testResult.category]}</span>
              </div>
              {testResult.message ? <div className="muted">{testResult.message}</div> : null}
              <dl className="cloud-test-meta">
                <div>
                  <dt>Target</dt>
                  <dd className="mono">{verifiedOrigin || "—"}</dd>
                </div>
                <div>
                  <dt>Server version</dt>
                  <dd>{testResult.version ?? "Not reported"}</dd>
                </div>
                <div>
                  <dt>Identity</dt>
                  <dd>
                    {testResult.serverIdentity
                      ? `${testResult.serverIdentity.tenantId} · ${testResult.serverIdentity.principalId} (${testResult.serverIdentity.role})`
                      : "Not verified"}
                  </dd>
                </div>
                <div>
                  <dt>Capabilities</dt>
                  <dd>
                    {testResult.capabilities && testResult.capabilities.length > 0
                      ? testResult.capabilities.join(", ")
                      : "None reported"}
                  </dd>
                </div>
              </dl>
            </div>
          ) : null}

          {error ? (
            <div className="callout callout-danger">
              <AlertTriangle size={16} />
              <div>{error}</div>
            </div>
          ) : null}
          <div className="row-between">
            <span className="faint" style={{ fontSize: 12 }}>
              <Plug size={13} style={{ verticalAlign: "-2px", marginRight: 4 }} />
              Uses the Agent Server /v1/capabilities contract
            </span>
            <div className="row">
              <Button type="button" variant="secondary" onClick={() => void testConnection()} disabled={testing || submitting}>
                {testing ? "Testing…" : "Test connection"}
              </Button>
              <Button variant="primary" type="submit" disabled={submitting || testing || !testResult?.ok}>
                {submitting ? "Connecting…" : "Connect"}
              </Button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
