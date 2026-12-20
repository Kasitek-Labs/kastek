import { AlertTriangle } from "lucide-react";
import { Link } from "react-router-dom";
import type { CloudInferenceStatus } from "@kasitek-labs/contracts";
import { Badge, inferenceFailureLabel } from "@/nexus-ui";

function count(value: number): string {
  return value.toLocaleString("en-US");
}

export function PlatformInferenceSummary({ status }: { status: CloudInferenceStatus | null }) {
  if (!status) return null;
  const lastRequest = status.lastRequest;
  const failureCode =
    lastRequest && (lastRequest.status !== "completed" || lastRequest.errorCode)
      ? lastRequest.errorCode ?? lastRequest.status
      : null;
  return (
    <section className="card card-pad" aria-label="KasiTek Auto (Free)">
      <div className="card-head">
        <div>
          <h2 className="card-title">KasiTek Auto (Free)</h2>
          <p className="card-subtitle">
            No BYOK required for new workspaces. Prompts route to OpenRouter{" "}
            <span className="mono">{status.model.id}</span> through KasiTek Cloud. No paid fallback.
          </p>
        </div>
        <div className="provider-badge-row">
          {status.available ? <Badge tone="success">Available</Badge> : <Badge tone="warning">Unavailable</Badge>}
          <Badge tone="neutral">Free</Badge>
        </div>
      </div>
      {!status.available ? (
        <div className="callout callout-warning" role="alert" style={{ marginBottom: 10 }}>
          <AlertTriangle size={15} />
          <div>
            {inferenceFailureLabel(status.error?.code)}. {status.error?.message ?? ""}
            {status.error?.code ? <span className="mono"> ({status.error.code})</span> : null}
          </div>
        </div>
      ) : null}
      <div className="provider-capability-row">
        <Badge tone="neutral">
          Requests {count(status.allowance.requests.used)}/{count(status.allowance.requests.limit)} today
        </Badge>
        <Badge tone="neutral">
          Tokens {count(status.allowance.tokens.used)}/{count(status.allowance.tokens.limit)} today
        </Badge>
        {lastRequest?.actualModel ? (
          <Badge tone="info">Last served {lastRequest.actualModel}</Badge>
        ) : null}
      </div>
      {failureCode ? (
        <div className="callout callout-warning" role="alert" style={{ marginTop: 10 }}>
          <AlertTriangle size={15} />
          <div>
            {inferenceFailureLabel(failureCode)}
            {lastRequest?.errorCode ? ` (${lastRequest.errorCode})` : ""}
          </div>
        </div>
      ) : null}
      <div className="row wrap" style={{ marginTop: 10 }}>
        <Link to="/settings/connections" className="btn btn-secondary btn-sm">
          Open workspaces
        </Link>
        <span className="cell-sub">Keep using your own provider keys any time.</span>
      </div>
    </section>
  );
}
