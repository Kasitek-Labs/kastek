import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { AlertTriangle, CheckCircle2, CircleHelp, X } from "lucide-react";
import type { ClientHostVerification, CloudHostCheckCategory } from "@kasitek-labs/contracts";
import { Button, Field } from "@/nexus-ui";
import { docsHelpUrl } from "@kasitek-labs/docs-help";
import { cloudApi, errorMessage } from "@/app/api";
import { getDeviceId, setDirectCredential } from "@/app/nexusTransport";
import {
  normalizeEndpointInput,
  testHostConnection,
  validateEndpointForRouting,
} from "@/app/hostVerification";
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
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<ClientHostVerification | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setTestResult(null);
    setError(null);
  }, [endpointUrl, credential]);

  const testConnection = async () => {
    if (!credential.trim() || !activeWorkspace) return;
    if (!endpointUrl.trim()) {
      setError("Enter the Agent Server URL first.");
      return;
    }
    setTesting(true);
    setError(null);
    setTestResult(null);
    try {
      const normalized = normalizeEndpointInput(endpointUrl);
      validateEndpointForRouting(normalized, "direct");
      const result = await testHostConnection(activeWorkspace.id, {
        endpointUrl: normalized,
        routingMode: "direct",
        credential: credential.trim(),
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
      validateEndpointForRouting(normalized, "direct");
      const result = await cloudApi.connectExternalHost(activeWorkspace.id, {
        name: name.trim(),
        endpointUrl: normalized,
        routingMode: "direct",
        deviceId: getDeviceId(),
        clientVerification: testResult,
      });
      setDirectCredential(activeWorkspace.id, result.host.id, credential.trim());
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
    <div className="connect-page">
      <div className="card connect-panel">
        <header className="row-between">
          <h1 className="page-title">Connect Nexus server</h1>
          <div className="row">
            <a className="btn btn-ghost" href={docsHelpUrl("nexus", "connect-server")}
              target="_blank" rel="noreferrer noopener" aria-label="Connection guide" title="Connection guide">
              <CircleHelp size={17} />
            </a>
            <Link className="btn btn-ghost" to="/settings/connections" aria-label="Back to connections" title="Back to connections">
              <X size={17} />
            </Link>
          </div>
        </header>
        <form className="cloud-form" onSubmit={connect}>
          <Field label="Name">
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Local Nexus"
              maxLength={80}
              autoFocus
            />
          </Field>
          <Field label="Server URL">
            <input
              value={endpointUrl}
              onChange={(event) => setEndpointUrl(event.target.value)}
              placeholder="http://127.0.0.1:4301"
              inputMode="url"
            />
          </Field>
          <Field label="API key" hint="Only kept in this tab until reload.">
            <input
              type="password"
              required
              value={credential}
              onChange={(event) => setCredential(event.target.value)}
              placeholder="Bearer API key or login token"
              autoComplete="off"
            />
          </Field>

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
          <div className="connect-actions">
            <Button type="button" variant="secondary" onClick={() => void testConnection()} disabled={testing || submitting || !credential.trim()}>
              {testing ? "Testing…" : "Test connection"}
            </Button>
            <Button variant="primary" type="submit" disabled={submitting || testing || !credential.trim() || !testResult?.ok}>
              {submitting ? "Connecting…" : "Connect"}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
