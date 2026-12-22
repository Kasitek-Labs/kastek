"use client";

import { useCallback, useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import type { ProductTelemetrySummary } from "@/lib/product-telemetry-api";

type LoadState =
  | { kind: "loading" }
  | { kind: "unconfigured" }
  | { kind: "error"; message: string }
  | { kind: "ready"; summary: ProductTelemetrySummary };

const WINDOWS = [7, 14, 30, 90] as const;

function CountTable({ title, counts }: { title: string; counts: Record<string, number> }) {
  const entries = Object.entries(counts);
  return (
    <section className="rounded-lg border border-border bg-card p-4">
      <h2 className="mb-3 text-sm font-semibold text-foreground">{title}</h2>
      {entries.length === 0 ? (
        <p className="text-xs text-muted-foreground">No events in this window.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-border text-muted-foreground">
                <th className="py-1.5 pr-3 font-medium">Value</th>
                <th className="py-1.5 text-right font-medium">Count</th>
              </tr>
            </thead>
            <tbody>
              {entries.map(([key, count]) => (
                <tr key={key} className="border-b border-border/50 last:border-0">
                  <td className="py-1.5 pr-3 font-mono text-foreground">{key}</td>
                  <td className="py-1.5 text-right tabular-nums text-foreground">{count.toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export function ProductTelemetryDashboard() {
  const [days, setDays] = useState<number>(30);
  const [state, setState] = useState<LoadState>({ kind: "loading" });

  const load = useCallback(async (windowDays: number) => {
    setState({ kind: "loading" });
    try {
      const response = await fetch(`/api/telemetry/summary?days=${windowDays}`, { cache: "no-store" });
      const body = (await response.json()) as {
        configured?: boolean;
        summary?: ProductTelemetrySummary;
        error?: string;
      };
      if (!response.ok) {
        setState({ kind: "error", message: body.error ?? `Request failed (HTTP ${response.status})` });
        return;
      }
      if (body.configured === false) {
        setState({ kind: "unconfigured" });
        return;
      }
      if (!body.summary) {
        setState({ kind: "error", message: "Telemetry summary response was empty" });
        return;
      }
      setState({ kind: "ready", summary: body.summary });
    } catch (error) {
      setState({
        kind: "error",
        message: error instanceof Error ? error.message : "Failed to load product telemetry summary",
      });
    }
  }, []);

  useEffect(() => {
    void load(days);
  }, [days, load]);

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">Product telemetry</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Aggregate anonymous usage metrics from KasiTek products. No IP addresses, accounts, prompts, or secrets are stored.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-md border border-border bg-card p-0.5">
            {WINDOWS.map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => setDays(option)}
                className={`rounded px-2.5 py-1 text-xs font-medium ${
                  days === option
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {option}d
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => void load(days)}
            className="inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground hover:bg-secondary"
          >
            <RefreshCw className="size-3.5" />
            Refresh
          </button>
        </div>
      </header>

      {state.kind === "loading" ? (
        <section className="rounded-lg border border-border bg-card p-6 text-sm text-muted-foreground">
          Loading anonymous telemetry summary…
        </section>
      ) : null}

      {state.kind === "unconfigured" ? (
        <section className="rounded-lg border border-border bg-card p-6">
          <h2 className="text-base font-semibold text-foreground">Telemetry service not connected yet</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            No standalone <code>telemetry.kasitek.co.za</code> endpoint is configured yet. Deploy{" "}
            <code>services/product-telemetry</code> with its own database when ready, then set{" "}
            <code>PRODUCT_TELEMETRY_URL</code> and <code>PRODUCT_TELEMETRY_ADMIN_SECRET</code> on this admin site.
          </p>
        </section>
      ) : null}

      {state.kind === "error" ? (
        <section className="rounded-lg border border-destructive/40 bg-destructive/5 p-6 text-sm text-destructive">
          Could not load telemetry summary: {state.message}
        </section>
      ) : null}

      {state.kind === "ready" ? (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <div className="rounded-lg border border-border bg-card p-4">
              <p className="text-xs text-muted-foreground">Active installs</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums text-foreground">
                {state.summary.totals.activeInstalls.toLocaleString()}
              </p>
            </div>
            <div className="rounded-lg border border-border bg-card p-4">
              <p className="text-xs text-muted-foreground">Total events</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums text-foreground">
                {state.summary.totals.events.toLocaleString()}
              </p>
            </div>
            <div className="rounded-lg border border-border bg-card p-4">
              <p className="text-xs text-muted-foreground">Total tokens</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums text-foreground">
                {state.summary.totals.totalTokens.toLocaleString()}
              </p>
            </div>
            <div className="rounded-lg border border-border bg-card p-4">
              <p className="text-xs text-muted-foreground">Reported cost (USD)</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums text-foreground">
                ${state.summary.totals.costUsd.toFixed(4)}
              </p>
            </div>
            <div className="rounded-lg border border-border bg-card p-4">
              <p className="text-xs text-muted-foreground">Error events</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums text-foreground">
                {state.summary.totals.errorEvents.toLocaleString()}
              </p>
            </div>
          </div>

          <section className="rounded-lg border border-border bg-card p-4">
            <h2 className="mb-3 text-sm font-semibold text-foreground">Daily activity (UTC)</h2>
            {state.summary.daily.length === 0 ? (
              <p className="text-xs text-muted-foreground">No events recorded in the last {days} days.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-border text-muted-foreground">
                      <th className="py-1.5 pr-4 font-medium">Day</th>
                      <th className="py-1.5 pr-4 text-right font-medium">Events</th>
                      <th className="py-1.5 text-right font-medium">Active installs</th>
                    </tr>
                  </thead>
                  <tbody>
                    {state.summary.daily.map((row) => (
                      <tr key={row.day} className="border-b border-border/50 last:border-0">
                        <td className="py-1.5 pr-4 font-mono text-foreground">{row.day}</td>
                        <td className="py-1.5 pr-4 text-right tabular-nums text-foreground">{row.events.toLocaleString()}</td>
                        <td className="py-1.5 text-right tabular-nums text-foreground">{row.activeInstalls.toLocaleString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            <CountTable title="By product" counts={state.summary.byProduct} />
            <CountTable title="By version" counts={state.summary.byVersion} />
            <CountTable title="By deployment" counts={state.summary.byDeployment} />
            <CountTable title="By OS" counts={state.summary.byOs} />
            <CountTable title="By Node version" counts={state.summary.byNodeVersion} />
            <CountTable title="By adapter" counts={state.summary.byAdapter} />
            <CountTable title="By model family" counts={state.summary.byModelFamily} />
            <CountTable title="By provider type" counts={state.summary.byProviderType} />
            <CountTable title="Feature adoption" counts={state.summary.featureAdoption} />
          </div>

          <section className="rounded-lg border border-border bg-card p-4">
            <h2 className="mb-3 text-sm font-semibold text-foreground">Top scrubbed errors</h2>
            {state.summary.topErrors.length === 0 ? (
              <p className="text-xs text-muted-foreground">No error events in this window.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-border text-muted-foreground">
                      <th className="py-1.5 pr-3 font-medium">Code</th>
                      <th className="py-1.5 pr-3 font-medium">Name</th>
                      <th className="py-1.5 pr-3 font-medium">Scrubbed message</th>
                      <th className="py-1.5 pr-3 text-right font-medium">Count</th>
                      <th className="py-1.5 font-medium">Last seen</th>
                    </tr>
                  </thead>
                  <tbody>
                    {state.summary.topErrors.map((err, idx) => (
                      <tr key={`${err.errorCode}:${err.errorName}:${idx}`} className="border-b border-border/50 last:border-0">
                        <td className="py-1.5 pr-3 font-mono text-foreground">{err.errorCode}</td>
                        <td className="py-1.5 pr-3 font-mono text-foreground">{err.errorName}</td>
                        <td className="py-1.5 pr-3 text-muted-foreground">{err.errorMessage || "—"}</td>
                        <td className="py-1.5 pr-3 text-right tabular-nums text-foreground">{err.count.toLocaleString()}</td>
                        <td className="py-1.5 font-mono text-muted-foreground">{err.lastSeen.slice(0, 19).replace("T", " ")}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      ) : null}
    </div>
  );
}
