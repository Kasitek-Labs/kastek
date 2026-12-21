import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { AlertTriangle, CircleHelp, X } from "lucide-react";
import { Button, Field } from "@/nexus-ui";
import { docsHelpUrl } from "@kasitek-labs/docs-help";
import { cloudApi, errorMessage } from "@/app/api";
import { getDeviceId } from "@/app/nexusTransport";
import {
  normalizeEndpointInput,
  routingModeForEndpoint,
  validateEndpointForRouting,
} from "@/app/hostVerification";
import {
  cloudAbsoluteUrl,
  completeAgentServerPairing,
  createDpopKey,
  createDpopProof,
  errorMessageForPairing,
  inspectAgentServerPairing,
} from "@/app/nexusPairing";
import { useCloud } from "@/app/session";

export function ConnectHostPage() {
  const { activeWorkspace } = useCloud();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [name, setName] = useState(() => searchParams.get("name") ?? "");
  const [endpointUrl, setEndpointUrl] = useState(
    () => searchParams.get("endpoint") ?? "http://127.0.0.1:4301",
  );
  const [pairingCode, setPairingCode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setError(null);
  }, [endpointUrl, pairingCode, name]);

  const connect = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!activeWorkspace) return;
    if (!name.trim() || !endpointUrl.trim() || !pairingCode.trim()) {
      setError("Name, server URL and pairing code are required.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const normalized = normalizeEndpointInput(endpointUrl);
      const routingMode = routingModeForEndpoint(normalized);
      validateEndpointForRouting(normalized, routingMode);
      const code = pairingCode.trim();
      let hostId: string | null = null;
      if (routingMode === "direct") {
        const key = await createDpopKey();
        const inspected = await inspectAgentServerPairing(normalized, code);
        const startPath = `/api/v1/workspaces/${encodeURIComponent(activeWorkspace.id)}/hosts/pairing/start`;
        const proof = await createDpopProof(key, {
          method: "POST",
          url: cloudAbsoluteUrl(startPath),
        });
        const started = await cloudApi.startHostPairing(
          activeWorkspace.id,
          {
            name: name.trim(),
            endpointUrl: normalized,
            routingMode: "direct",
            code,
            deviceId: getDeviceId(),
            serverInfo: inspected.serverInfo,
          },
          proof,
        );
        if (!started.pendingId || !started.grantToken) {
          throw new Error("Nexus did not return a pairing grant.");
        }
        const completed = await completeAgentServerPairing({
          endpointUrl: normalized,
          code,
          grantToken: started.grantToken,
          key,
        });
        const finalized = await cloudApi.finalizeHostPairing(activeWorkspace.id, {
          pendingId: started.pendingId,
          receipt: completed.receipt,
        });
        hostId = finalized.host.id;
      } else {
        const started = await cloudApi.startHostPairing(activeWorkspace.id, {
          name: name.trim(),
          endpointUrl: normalized,
          routingMode: "proxy",
          code,
          deviceId: getDeviceId(),
        });
        hostId = started.host?.id ?? null;
      }
      if (!hostId) throw new Error("Nexus did not return the paired server.");
      navigate(`/settings/connections/${hostId}/workspace/overview`);
    } catch (cause) {
      setError(errorMessageForPairing(cause) || errorMessage(cause));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="connect-page">
      <div className="card connect-panel">
        <header className="row-between">
          <h1 className="page-title">Connect Nexus server</h1>
          <div className="row">
            <a
              className="btn btn-ghost"
              href={docsHelpUrl("nexus", "connect-server")}
              target="_blank"
              rel="noreferrer noopener"
              aria-label="Connection guide"
              title="Connection guide"
            >
              <CircleHelp size={17} />
            </a>
            <Link
              className="btn btn-ghost"
              to="/settings/connections"
              aria-label="Back to connections"
              title="Back to connections"
            >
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
          <Field label="Pairing code" hint="Single-use code from the server administrator.">
            <input
              type="password"
              required
              value={pairingCode}
              onChange={(event) => setPairingCode(event.target.value)}
              placeholder="nxp_…"
              autoComplete="off"
            />
          </Field>

          {error ? (
            <div className="callout callout-danger" role="alert">
              <AlertTriangle size={16} />
              <div>{error}</div>
            </div>
          ) : null}
          <div className="connect-actions">
            <Button
              variant="primary"
              type="submit"
              disabled={submitting || !name.trim() || !endpointUrl.trim() || !pairingCode.trim()}
            >
              {submitting ? "Connecting…" : "Connect"}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
