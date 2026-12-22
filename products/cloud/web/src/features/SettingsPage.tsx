import { useSearchParams } from "react-router-dom";
import { useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Plus } from "lucide-react";
import { Button, Field } from "@/nexus-ui";
import { cloudApi, errorMessage, type ProductTelemetryStatus } from "@/app/api";
import { useCloud } from "@/app/session";
import { SettingsTabs } from "./SettingsTabs";

export function SettingsPage({ serverId }: { serverId?: string }) {
  const { account, workspaces, activeWorkspace, createWorkspace, refresh, theme, setTheme, logout } =
    useCloud();
  const [params, setParams] = useSearchParams();
  const nameInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!params.has("newWorkspace")) return;
    nameInput.current?.focus();
    const next = new URLSearchParams(params);
    next.delete("newWorkspace");
    setParams(next, { replace: true });
  }, [params, setParams]);
  const [name, setName] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [telemetry, setTelemetry] = useState<ProductTelemetryStatus | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    cloudApi
      .getTelemetryStatus(controller.signal)
      .then((status) => setTelemetry(status))
      .catch(() => setTelemetry(null));
    return () => controller.abort();
  }, []);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!name.trim()) {
      setError("Workspace name is required");
      return;
    }
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const workspace = await createWorkspace(name.trim());
      setName("");
      setNotice(`Created ${workspace.name}`);
      await refresh();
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
          <h1 className="page-title">Settings</h1>
        </div>
      </div>

      <SettingsTabs serverId={serverId} />

      <div className="section-grid">
        <div className="card card-pad">
          <h2 className="card-title" style={{ marginBottom: 12 }}>
            Account
          </h2>
          <div className="kv-list">
            <div className="kv-row">
              <span className="kv-key">Name</span>
              <span className="kv-val">{account?.displayName ?? "Unknown"}</span>
            </div>
            <div className="kv-row">
              <span className="kv-key">Email</span>
              <span className="kv-val">{account?.email ?? "Unknown"}</span>
            </div>
            <div className="kv-row">
              <span className="kv-key">Workspaces</span>
              <span className="kv-val">{workspaces.length}</span>
            </div>
            <div className="kv-row">
              <span className="kv-key">Theme</span>
              <span className="kv-val">
                <Button variant="secondary" size="sm" onClick={() => setTheme(theme === "dark" ? "light" : "dark")}>
                  {theme === "dark" ? "Dark" : "Light"}
                </Button>
              </span>
            </div>
            <div className="kv-row">
              <span className="kv-key">Session</span>
              <span className="kv-val">
                <Button variant="secondary" size="sm" onClick={() => void logout()}>
                  Sign out
                </Button>
              </span>
            </div>
          </div>
          <div className="callout callout-info" style={{ marginTop: 14 }}>
            <div>Signed in with KasiTek Identity.</div>
          </div>
        </div>

        <div className="card card-pad">
          <h2 className="card-title" style={{ marginBottom: 12 }}>
            New workspace
          </h2>
          <form className="cloud-form" onSubmit={submit}>
            <Field label="Workspace name">
              <input ref={nameInput} value={name} onChange={(event) => setName(event.target.value)} placeholder="Acme Support" maxLength={80} />
            </Field>
            {error ? (
              <div className="callout callout-danger">
                <AlertTriangle size={16} />
                <div>{error}</div>
              </div>
            ) : null}
            {notice ? (
              <div className="callout callout-success">
                <CheckCircle2 size={16} />
                <div>{notice}</div>
              </div>
            ) : null}
            <div>
              <Button variant="primary" type="submit" disabled={submitting}>
                <Plus size={14} />
                {submitting ? "Creating…" : "Create workspace"}
              </Button>
            </div>
          </form>
          {activeWorkspace ? (
            <p className="muted" style={{ marginTop: 12, fontSize: 12 }}>
              Active: {activeWorkspace.name} ({activeWorkspace.slug})
            </p>
          ) : null}
        </div>
      </div>

      <div className="card card-pad">
        <h2 className="card-title" style={{ marginBottom: 12 }}>
          Product telemetry &amp; privacy
        </h2>
        {telemetry ? (
          <div className="kv-list" style={{ marginBottom: 12 }}>
            <div className="kv-row">
              <span className="kv-key">Status</span>
              <span className="kv-val">
                {telemetry.active
                  ? telemetry.debug
                    ? "Active (debug mode — local stderr only)"
                    : "Active"
                  : telemetry.enabled
                    ? "Inactive (no endpoint configured)"
                    : `Disabled (${telemetry.reason ?? "opt-out"})`}
              </span>
            </div>
            <div className="kv-row">
              <span className="kv-key">Opt-out</span>
              <span className="kv-val">
                <code>{telemetry.optOutEnvVars.join(", ")}</code>
              </span>
            </div>
          </div>
        ) : null}
        <p className="muted" style={{ fontSize: 13 }}>
          Anonymous product telemetry collects only coarse usage, feature flags, token/cost totals, and scrubbed error
          diagnostics — never prompts, outputs, secrets, workspace names, raw local paths, or IP addresses. Self-hosted
          operators can audit payloads locally with <code>KASITEK_TELEMETRY_DEBUG=1</code> or opt out with{" "}
          <code>KASITEK_TELEMETRY=0</code> / <code>DO_NOT_TRACK=1</code>.{" "}
          <a href={telemetry?.docsUrl ?? "https://docs.kasitek.co.za/platform/telemetry/"} target="_blank" rel="noreferrer">
            Schema &amp; privacy docs
          </a>
        </p>
      </div>
    </div>
  );
}
