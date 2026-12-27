import { useEffect, useState } from "react";
import { Button } from "@kasitek-labs/ui/button";
import { Card, CardContent } from "@kasitek-labs/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@kasitek-labs/ui/dialog";
import { Notice, StatusPill } from "@kasitek-labs/ui/feedback";
import { Field, PasswordField, TextField } from "@kasitek-labs/ui/fields";
import { Icon } from "@kasitek-labs/ui/icons";
import { Input } from "@kasitek-labs/ui/input";
import { Skeleton } from "@kasitek-labs/ui/skeleton";
import { useAgentsUi } from "../context";
import { apiV1, errorMessage } from "../api";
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
      <Card role="status" aria-label="Loading OAuth apps">
        <CardContent>
          <div className="stack" style={{ gap: 10 }}>
            <Skeleton height={16} width="40%" />
            <Skeleton height={16} width="85%" />
            <Skeleton height={16} width="60%" />
          </div>
        </CardContent>
      </Card>
    );
  }

  if (error && apps.length === 0) {
    return (
      <Card>
        <CardContent>
          <div className="stack" style={{ gap: 12 }}>
            <Notice tone="error" role="alert">
              {error}
            </Notice>
            <div>
              <Button type="button" variant="outline" onClick={() => void load()}>
                <Icon name="RefreshCw" size={14} /> Retry
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>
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
        <Notice tone="error" role="alert">
          {error}
        </Notice>
      ) : null}
      <div className="stack">
        {apps.map((app) => {
          const clientIdValue = app.clientId ?? "";
          const showClientId = revealed.has(app.family);
          const statusTone =
            app.source === "workspace" ? "success" : app.source === "deployment" ? "info" : "neutral";
          return (
            <Card key={app.family}>
              <CardContent>
                <div className="row-between wrap" style={{ alignItems: "flex-start", gap: 12 }}>
                  <div className="row" style={{ gap: 12, alignItems: "flex-start", minWidth: 0 }}>
                    <span className="provider-brand-tile" aria-hidden="true">
                      <Icon name="KeyRound" size={19} />
                    </span>
                    <div style={{ minWidth: 0 }}>
                      <div className="card-title">{app.name}</div>
                      <div className="cell-sub">{app.providers.map((provider) => provider.name).join(" · ")}</div>
                    </div>
                  </div>
                  <StatusPill status={app.source} tone={statusTone} label={oauthAppStatusLabel(app)} />
                </div>

                <p className="muted" style={{ fontSize: 12.5, margin: "12px 0 0" }}>
                  {app.description}
                </p>

                <div className="stack" style={{ gap: 12, marginTop: 14 }}>
                  <div>
                    <div className="field-label">Client ID</div>
                    {app.configured && clientIdValue ? (
                      <div className="row wrap" style={{ gap: 8, marginTop: 6 }}>
                        <Input
                          className="mono"
                          value={showClientId ? clientIdValue : maskClientId(clientIdValue)}
                          readOnly
                          aria-label={`${app.name} OAuth client ID`}
                        />
                        <Button type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => toggleReveal(app.family)}
                          aria-label={showClientId ? `Hide ${app.name} client ID` : `Reveal ${app.name} client ID`}
                          aria-pressed={showClientId}
                        >
                          <Icon name={showClientId ? "EyeOff" : "Eye"} size={14} />
                        </Button>
                        <Button type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => copyText(clientIdValue, "Client ID copied.")}
                          aria-label={`Copy ${app.name} client ID`}
                        >
                          <Icon name="Copy" size={14} />
                        </Button>
                      </div>
                    ) : (
                      <div className="cell-sub" style={{ marginTop: 6 }}>Not configured</div>
                    )}
                  </div>

                  <Field
                    label="Callback URL"
                    hint="Register this exact redirect URI with the provider."
                    htmlFor={`oauth-callback-${app.family}`}
                  >
                    <div className="row wrap" style={{ gap: 8 }}>
                      <Input
                        id={`oauth-callback-${app.family}`}
                        className="mono"
                        value={app.callbackUrl}
                        readOnly
                      />
                      <Button type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => copyText(app.callbackUrl, "Callback URL copied.")}
                      >
                        <Icon name="Copy" size={13} /> Copy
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

                  <Notice tone="info">
                    <span className="inline-flex items-start gap-2">
                      <Icon name="ShieldCheck" size={16} />
                      <span>
                        {app.setupNote}{" "}
                        {app.docsUrl ? (
                          <a href={app.docsUrl} target="_blank" rel="noreferrer">
                            Provider setup guide
                          </a>
                        ) : null}
                      </span>
                    </span>
                  </Notice>
                </div>

                <div className="row wrap" style={{ gap: 8, marginTop: 14 }}>
                  {app.source === "workspace" ? (
                    <>
                      <Button type="button" size="sm" variant="outline" onClick={() => openForm("edit", app)}>
                        Edit
                      </Button>
                      <Button type="button" size="sm" variant="outline" onClick={() => openForm("replace-secret", app)}>
                        Replace secret
                      </Button>
                      <Button type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          setRemoveError(null);
                          setRemoveTarget(app);
                        }}
                      >
                        <Icon name="Trash2" size={13} /> Remove
                      </Button>
                    </>
                  ) : (
                    <Button type="button" size="sm" variant="default" onClick={() => openForm("configure", app)}>
                      <Icon name="Plus" size={13} /> {app.source === "deployment" ? "Override" : "Configure"}
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      <Dialog
        open={form !== null}
        onOpenChange={(next) => {
          if (!next) closeForm();
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {form?.mode === "replace-secret"
                ? `Replace ${form.target.name} secret`
                : form?.mode === "edit"
                  ? `Edit ${form.target.name} OAuth app`
                  : `Configure ${form?.target.name ?? ""} OAuth app`}
            </DialogTitle>
            <DialogDescription>
              The client secret is stored encrypted and never shown again.
            </DialogDescription>
          </DialogHeader>
          {formError ? (
            <Notice tone="error" role="alert">
              {formError}
            </Notice>
          ) : null}
          {formWarning ? (
            <Notice tone="warning" role="status">
              {formWarning}
            </Notice>
          ) : null}
          {form?.mode === "replace-secret" ? (
            <Notice tone="info">
              Existing connections continue using the new secret while the client ID is unchanged.
            </Notice>
          ) : null}
          <div className="stack" style={{ gap: 12 }}>
            <TextField
              id="oauth-app-client-id"
              label="Client ID"
              value={clientId}
              onChange={(event) => setClientId(event.target.value)}
              readOnly={form?.mode === "replace-secret"}
              autoFocus={form?.mode !== "replace-secret"}
              placeholder="client_id"
            />
            <PasswordField
              id="oauth-app-client-secret"
              label={form?.mode === "replace-secret" ? "New client secret" : "Client secret"}
              value={clientSecret}
              onChange={(event) => setClientSecret(event.target.value)}
              autoComplete="new-password"
              placeholder={form?.mode === "replace-secret" ? "New secret" : "client secret"}
              hint={
                form?.mode === "edit"
                  ? "Leave blank to keep the current secret. Required if the client ID changes."
                  : undefined
              }
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={closeForm} disabled={saving}>
              Cancel
            </Button>
            <Button type="button" variant="default" onClick={() => void saveOAuthApp()} disabled={saving}>
              {saving ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={removeTarget !== null}
        onOpenChange={(next) => {
          if (!next) {
            if (removing) return;
            setRemoveTarget(null);
            setRemoveError(null);
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {removeTarget ? `Remove ${removeTarget.name} override?` : "Remove OAuth app"}
            </DialogTitle>
            <DialogDescription>
              This removes the workspace OAuth app only. Connections and tokens are kept.
            </DialogDescription>
          </DialogHeader>
          {removeError ? (
            <Notice tone="error" role="alert">
              {removeError}
            </Notice>
          ) : removeTarget ? (
            <Notice tone="warning" role="status">
              {oauthAppRemoveWarning(removeTarget)}
            </Notice>
          ) : null}
          <DialogFooter>
            <Button type="button"
              variant="outline"
              onClick={() => {
                setRemoveTarget(null);
                setRemoveError(null);
              }}
              disabled={removing}
            >
              Cancel
            </Button>
            <Button type="button" variant="destructive" onClick={() => void confirmRemove()} disabled={removing}>
              {removing ? "Removing…" : "Remove"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
