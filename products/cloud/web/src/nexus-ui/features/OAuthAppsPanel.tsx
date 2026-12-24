import { useEffect, useState } from "react";
import {
  AlertTriangle,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { useAgentsUi } from "../context";
import { apiV1, errorMessage } from "../api";
import { Badge, Button, Field, Modal, PasswordField } from "../primitives";
import {
  maskClientId,
  oauthAppFormWarning,
  oauthAppRemoveWarning,
  oauthAppStatusLabel,
  validateOAuthAppForm,
  type McpOAuthAppAdmin,
  type OAuthAppFormMode,
} from "../oauthApps";

interface OAuthAppFormState {
  mode: OAuthAppFormMode;
  target: McpOAuthAppAdmin;
}

export function OAuthAppsPanel() {
  const { pushToast } = useAgentsUi();
  const [apps, setApps] = useState<McpOAuthAppAdmin[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [revealed, setRevealed] = useState<Set<string>>(new Set());

  const [form, setForm] = useState<OAuthAppFormState | null>(null);
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [removeTarget, setRemoveTarget] = useState<McpOAuthAppAdmin | null>(null);
  const [removeError, setRemoveError] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const payload = await apiV1<{ apps?: McpOAuthAppAdmin[] }>("GET", "/v1/mcp/oauth-apps");
      setApps(payload.apps ?? []);
      setError(null);
    } catch (loadError) {
      setError(errorMessage(loadError));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const copyText = (value: string, toast: string) => {
    void navigator.clipboard?.writeText(value).then(() => pushToast(toast));
  };

  const toggleReveal = (family: string) => {
    setRevealed((current) => {
      const next = new Set(current);
      if (next.has(family)) next.delete(family);
      else next.add(family);
      return next;
    });
  };

  const openForm = (mode: OAuthAppFormMode, target: McpOAuthAppAdmin) => {
    setForm({ mode, target });
    setClientId(target.clientId ?? "");
    setClientSecret("");
    setFormError(null);
  };

  const closeForm = () => {
    if (saving) return;
    setForm(null);
    setClientId("");
    setClientSecret("");
    setFormError(null);
  };

  const saveOAuthApp = async () => {
    if (!form || saving) return;
    const validation = validateOAuthAppForm({
      mode: form.mode,
      existingClientId: form.mode === "configure" ? null : form.target.clientId,
      clientId,
      clientSecret,
    });
    if (validation) {
      setFormError(validation);
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      const result = await apiV1<{ app: McpOAuthAppAdmin }>(
        "PUT",
        `/v1/mcp/oauth-apps/${encodeURIComponent(form.target.family)}`,
        {
          clientId: clientId.trim(),
          ...(clientSecret.trim() ? { clientSecret } : {}),
        },
      );
      setApps((current) =>
        current.map((entry) => (entry.family === result.app.family ? result.app : entry)),
      );
      const name = form.target.name;
      const mode = form.mode;
      setForm(null);
      setClientId("");
      setClientSecret("");
      setFormError(null);
      pushToast(
        mode === "replace-secret"
          ? `${name} client secret replaced.`
          : `${name} OAuth app saved.`,
      );
    } catch (saveError) {
      setFormError(errorMessage(saveError));
    } finally {
      setSaving(false);
    }
  };

  const confirmRemove = async () => {
    if (!removeTarget || removing) return;
    setRemoving(true);
    setRemoveError(null);
    try {
      const result = await apiV1<{ app: McpOAuthAppAdmin; deleted: boolean }>(
        "DELETE",
        `/v1/mcp/oauth-apps/${encodeURIComponent(removeTarget.family)}`,
      );
      setApps((current) =>
        current.map((entry) => (entry.family === result.app.family ? result.app : entry)),
      );
      const name = removeTarget.name;
      setRemoveTarget(null);
      pushToast(`${name} workspace override removed.`);
    } catch (removeFailure) {
      setRemoveError(errorMessage(removeFailure));
    } finally {
      setRemoving(false);
    }
  };

  if (loading && apps.length === 0) {
    return (
      <div className="card card-pad stack" role="status" aria-label="Loading OAuth apps">
        <div className="ov-skeleton-line is-value" />
        <div className="ov-skeleton-line is-wide" />
        <div className="ov-skeleton-line is-short" />
      </div>
    );
  }

  if (error && apps.length === 0) {
    return (
      <div className="card card-pad stack">
        <div className="callout callout-danger" role="alert">
          <AlertTriangle size={16} />
          <div>{error}</div>
        </div>
        <div>
          <Button variant="secondary" onClick={() => void load()}>
            <RefreshCw size={14} /> Retry
          </Button>
        </div>
      </div>
    );
  }

  const formWarning = form
    ? oauthAppFormWarning({
        mode: form.mode,
        existingClientId: form.mode === "configure" ? null : form.target.clientId,
        deploymentConfigured: form.target.deploymentConfigured,
        clientId,
      })
    : null;

  return (
    <>
      {error ? (
        <div className="callout callout-danger" role="alert">
          <AlertTriangle size={16} />
          <div>{error}</div>
        </div>
      ) : null}
      <div className="stack">
        {apps.map((app) => {
          const clientIdValue = app.clientId ?? "";
          const showClientId = revealed.has(app.family);
          const statusTone =
            app.source === "workspace" ? "success" : app.source === "deployment" ? "info" : "neutral";
          return (
            <section key={app.family} className="card card-pad">
              <div className="row-between wrap" style={{ alignItems: "flex-start", gap: 12 }}>
                <div className="row" style={{ gap: 12, alignItems: "flex-start", minWidth: 0 }}>
                  <span className="provider-brand-tile" aria-hidden="true">
                    <KeyRound size={19} />
                  </span>
                  <div style={{ minWidth: 0 }}>
                    <div className="card-title">{app.name}</div>
                    <div className="cell-sub">{app.providers.map((provider) => provider.name).join(" · ")}</div>
                  </div>
                </div>
                <Badge tone={statusTone}>{oauthAppStatusLabel(app)}</Badge>
              </div>

              <p className="muted" style={{ fontSize: 12.5, margin: "12px 0 0" }}>
                {app.description}
              </p>

              <div className="stack" style={{ gap: 12, marginTop: 14 }}>
                <div>
                  <div className="field-label">Client ID</div>
                  {app.configured && clientIdValue ? (
                    <div className="row wrap" style={{ gap: 8, marginTop: 6 }}>
                      <input
                        className="text-input mono"
                        value={showClientId ? clientIdValue : maskClientId(clientIdValue)}
                        readOnly
                        aria-label={`${app.name} OAuth client ID`}
                      />
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => toggleReveal(app.family)}
                        aria-label={showClientId ? `Hide ${app.name} client ID` : `Reveal ${app.name} client ID`}
                        aria-pressed={showClientId}
                      >
                        {showClientId ? <EyeOff size={14} /> : <Eye size={14} />}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => copyText(clientIdValue, "Client ID copied.")}
                        aria-label={`Copy ${app.name} client ID`}
                      >
                        <Copy size={14} />
                      </Button>
                    </div>
                  ) : (
                    <div className="cell-sub" style={{ marginTop: 6 }}>Not configured</div>
                  )}
                </div>

                <Field label="Callback URL" hint="Register this exact redirect URI with the provider.">
                  <div className="row wrap" style={{ gap: 8 }}>
                    <input className="text-input mono" value={app.callbackUrl} readOnly />
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => copyText(app.callbackUrl, "Callback URL copied.")}
                    >
                      <Copy size={13} /> Copy
                    </Button>
                  </div>
                </Field>

                <div>
                  <div className="field-label">Scopes</div>
                  <div className="cell-sub" style={{ marginTop: 6 }}>
                    {app.scopes.length > 0
                      ? app.scopes.join(" ")
                      : "Scopes are defined by the provider connector"}
                  </div>
                </div>

                <div className="callout callout-info">
                  <ShieldCheck size={16} />
                  <div>
                    {app.setupNote}{" "}
                    {app.docsUrl ? (
                      <a href={app.docsUrl} target="_blank" rel="noreferrer">
                        Provider setup guide
                      </a>
                    ) : null}
                  </div>
                </div>
              </div>

              <div className="row wrap" style={{ gap: 8, marginTop: 14 }}>
                {app.source === "workspace" ? (
                  <>
                    <Button size="sm" variant="secondary" onClick={() => openForm("edit", app)}>
                      Edit
                    </Button>
                    <Button size="sm" variant="secondary" onClick={() => openForm("replace-secret", app)}>
                      Replace secret
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setRemoveError(null);
                        setRemoveTarget(app);
                      }}
                    >
                      <Trash2 size={13} /> Remove
                    </Button>
                  </>
                ) : (
                  <Button size="sm" variant="primary" onClick={() => openForm("configure", app)}>
                    <Plus size={13} /> {app.source === "deployment" ? "Override" : "Configure"}
                  </Button>
                )}
              </div>
            </section>
          );
        })}
      </div>

      <Modal
        open={form !== null}
        title={
          form?.mode === "replace-secret"
            ? `Replace ${form.target.name} secret`
            : form?.mode === "edit"
              ? `Edit ${form.target.name} OAuth app`
              : `Configure ${form?.target.name ?? ""} OAuth app`
        }
        description="The client secret is stored encrypted and never shown again."
        onClose={closeForm}
        footer={
          <>
            <Button variant="secondary" onClick={closeForm} disabled={saving}>
              Cancel
            </Button>
            <Button variant="primary" onClick={() => void saveOAuthApp()} disabled={saving}>
              {saving ? "Saving…" : "Save"}
            </Button>
          </>
        }
      >
        {formError ? (
          <div className="callout callout-danger" role="alert" style={{ marginBottom: 12 }}>
            <AlertTriangle size={16} />
            <div>{formError}</div>
          </div>
        ) : null}
        {formWarning ? (
          <div className="callout callout-warning" role="status" style={{ marginBottom: 12 }}>
            <AlertTriangle size={16} />
            <div>{formWarning}</div>
          </div>
        ) : null}
        {form?.mode === "replace-secret" ? (
          <div className="callout callout-info" style={{ marginBottom: 12 }}>
            <ShieldCheck size={16} />
            <div>Existing connections continue using the new secret while the client ID is unchanged.</div>
          </div>
        ) : null}
        <div className="stack" style={{ gap: 12 }}>
          <Field label="Client ID">
            <input
              className="text-input"
              value={clientId}
              onChange={(event) => setClientId(event.target.value)}
              readOnly={form?.mode === "replace-secret"}
              autoFocus={form?.mode !== "replace-secret"}
              placeholder="client_id"
            />
          </Field>
          <PasswordField
            id="oauth-app-client-secret"
            label={form?.mode === "replace-secret" ? "New client secret" : "Client secret"}
            value={clientSecret}
            onChange={setClientSecret}
            autoComplete="new-password"
            placeholder={form?.mode === "replace-secret" ? "New secret" : "client secret"}
            {...(form?.mode === "edit"
              ? { hint: "Leave blank to keep the current secret. Required if the client ID changes." }
              : {})}
          />
        </div>
      </Modal>

      <Modal
        open={removeTarget !== null}
        title={removeTarget ? `Remove ${removeTarget.name} override?` : "Remove OAuth app"}
        description="This removes the workspace OAuth app only. Connections and tokens are kept."
        onClose={() => {
          if (removing) return;
          setRemoveTarget(null);
          setRemoveError(null);
        }}
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => {
                setRemoveTarget(null);
                setRemoveError(null);
              }}
              disabled={removing}
            >
              Cancel
            </Button>
            <Button variant="danger" onClick={() => void confirmRemove()} disabled={removing}>
              {removing ? "Removing…" : "Remove"}
            </Button>
          </>
        }
      >
        {removeError ? (
          <div className="callout callout-danger" role="alert">
            <AlertTriangle size={16} />
            <div>{removeError}</div>
          </div>
        ) : removeTarget ? (
          <div className="callout callout-warning" role="status">
            <AlertTriangle size={16} />
            <div>{oauthAppRemoveWarning(removeTarget)}</div>
          </div>
        ) : null}
      </Modal>
    </>
  );
}
