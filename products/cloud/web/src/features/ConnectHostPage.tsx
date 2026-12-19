import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { AlertTriangle, ArrowLeft, Plug } from "lucide-react";
import { Button, Field } from "@kasitek/agents-ui";
import { docsHelpUrl } from "@kasitek-labs/docs-help";
import { cloudApi, errorMessage } from "@/app/api";
import { useCloud } from "@/app/session";

export function ConnectHostPage() {
  const { activeWorkspace } = useCloud();
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [endpointUrl, setEndpointUrl] = useState("");
  const [credential, setCredential] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!activeWorkspace) return;
    if (!name.trim() || !endpointUrl.trim()) {
      setError("Name and server URL are required");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const result = await cloudApi.connectExternalHost(activeWorkspace.id, {
        name: name.trim(),
        endpointUrl: endpointUrl.trim(),
        ...(credential.trim() ? { credential: credential.trim() } : {}),
      });
      navigate(`/settings/connections/${result.host.id}`);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="cloud-stack">
      <div className="page-head">
        <div className="page-title-block">
          <div className="breadcrumbs">
            <Link to="/settings">Settings</Link>
            <span>/</span>
            <Link to="/settings/connections">Connections</Link>
          </div>
          <h1 className="page-title">Connect Agent Server</h1>
          <p className="page-subtitle">Nexus checks the server health endpoint and stores its credential encrypted.</p>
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

      <div className="card card-pad" style={{ maxWidth: 620 }}>
        <form className="cloud-form" onSubmit={submit}>
          <Field label="Name" hint="Shown in this workspace.">
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Production Agent Server"
              maxLength={80}
              autoFocus
            />
          </Field>
          <Field label="Server URL" hint="Origin of the Agent Server, for example https://agents.example.com">
            <input
              value={endpointUrl}
              onChange={(event) => setEndpointUrl(event.target.value)}
              placeholder="https://agents.example.com"
              inputMode="url"
            />
          </Field>
          <Field label="API credential" optional hint="Bearer token used for health checks and agent requests. Stored encrypted.">
            <input
              type="password"
              value={credential}
              onChange={(event) => setCredential(event.target.value)}
              placeholder="Optional for local development"
              autoComplete="off"
            />
          </Field>
          {error ? (
            <div className="callout callout-danger">
              <AlertTriangle size={16} />
              <div>{error}</div>
            </div>
          ) : null}
          <div className="row-between">
            <span className="faint" style={{ fontSize: 12 }}>
              <Plug size={13} style={{ verticalAlign: "-2px", marginRight: 4 }} />
              Uses the Agent Server /health and /v1/agents endpoints
            </span>
            <Button variant="primary" type="submit" disabled={submitting}>
              {submitting ? "Checking…" : "Connect"}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
