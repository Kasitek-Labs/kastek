import { useEffect, useState } from "react";
import { AlertTriangle, BarChart3 } from "lucide-react";
import type { CloudEntitlementSummary, CloudUsageSummary } from "@kasitek-labs/contracts";
import { Badge, EmptyState } from "@kasitek/agents-ui";
import { cloudApi, errorMessage } from "@/app/api";
import { useCloud } from "@/app/session";
import { formatDate } from "./common";

export function UsagePage() {
  const { activeWorkspace, refreshVersion } = useCloud();
  const [usage, setUsage] = useState<CloudUsageSummary | null>(null);
  const [entitlements, setEntitlements] = useState<CloudEntitlementSummary | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!activeWorkspace) return;
    let cancelled = false;
    setError(null);
    Promise.all([cloudApi.usage(activeWorkspace.id), cloudApi.entitlements(activeWorkspace.id)])
      .then(([usageResult, entitlementResult]) => {
        if (cancelled) return;
        setUsage(usageResult.usage);
        setEntitlements(entitlementResult.entitlements);
      })
      .catch((cause) => {
        if (!cancelled) setError(errorMessage(cause));
      });
    return () => {
      cancelled = true;
    };
  }, [activeWorkspace, refreshVersion]);

  if (error) {
    return (
      <div className="callout callout-danger">
        <AlertTriangle size={16} />
        <div>{error}</div>
      </div>
    );
  }

  return (
    <div className="cloud-stack">
      <div className="page-head">
        <div className="page-title-block">
          <h1 className="page-title">Usage</h1>
          <p className="page-subtitle">Metered usage and plan entitlements for this workspace.</p>
        </div>
      </div>

      <div className="cloud-detail-grid">
        <div className="list-panel">
          <div className="list-panel-head">This period</div>
          {!usage ? (
            <div className="cloud-empty-loading">Loading usage…</div>
          ) : usage.metrics.length === 0 ? (
            <EmptyState
              icon={<BarChart3 size={20} />}
              title="No usage recorded yet"
              description={`Period starting ${formatDate(usage.periodStart)}.`}
            />
          ) : (
            usage.metrics.map((metric) => (
              <div key={`${metric.metric}:${metric.unit}`} className="list-row">
                <div className="list-row-title">
                  <span>{metric.metric}</span>
                  <Badge tone="neutral">
                    {metric.total.toLocaleString()} {metric.unit}
                  </Badge>
                </div>
              </div>
            ))
          )}
        </div>

        <div className="card card-pad">
          <h2 className="card-title" style={{ marginBottom: 12 }}>
            Plan
          </h2>
          {!entitlements ? (
            <div className="muted">Loading plan…</div>
          ) : (
            <div className="kv-list">
              <div className="kv-row">
                <span className="kv-key">Billing service</span>
                <span className="kv-val">{entitlements.configured ? "Connected" : "Not connected"}</span>
              </div>
              <div className="kv-row">
                <span className="kv-key">Plan</span>
                <span className="kv-val">{entitlements.planName ?? "None"}</span>
              </div>
              <div className="kv-row">
                <span className="kv-key">Features</span>
                <span className="kv-val">{entitlements.features.length > 0 ? entitlements.features.join(", ") : "None"}</span>
              </div>
            </div>
          )}
          {entitlements && !entitlements.configured ? (
            <div className="callout callout-info" style={{ marginTop: 14 }}>
              <div>Configure services/billing to enable plan checks and usage limits.</div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
