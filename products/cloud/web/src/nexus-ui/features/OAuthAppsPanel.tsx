import { useEffect, useState } from "react";
import { Button } from "@kasitek-labs/ui/button";
import { Card, CardContent } from "@kasitek-labs/ui/card";
import { ConfirmDialog } from "@kasitek-labs/ui/confirm-dialog";
import { CopyField } from "@kasitek-labs/ui/copy-field";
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
import { useTransportEpoch } from "../providerConnections";
import { ToolIcon } from "../ToolIcon";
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

const FAMILY_TINTS: Record<string, string> = {
  meta: "#1877f2",
  google: "#4285f4",
  slack: "#4a154b",
  github: "#24292f",
  asana: "#f06a6a",
  paypal: "#003087",
  box: "#0061d5",
};

const OAUTH_APP_TOOL_ICONS = new Set([
  "google",
  "slack",
  "github",
  "asana",
  "paypal",
  "box",
]);

function OAuthAppIcon({ family, name }: { family: string; name: string }) {
  if (family === "meta") {
    return (
      <span className="oauth-app-tile" data-family="meta" aria-hidden="true">
        <svg width={18} height={18} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M6.915 4.03c-1.968 0-3.683 1.28-4.871 3.113C.704 9.208 0 11.883 0 14.449c0 .706.07 1.369.21 1.973a6.624 6.624 0 0 0 .265.86 5.297 5.297 0 0 0 .371.761c.696 1.159 1.818 1.927 3.593 1.927 1.497 0 2.633-.671 3.965-2.444.76-1.012 1.144-1.626 2.663-4.32l.756-1.339.186-.325c.061.1.121.196.183.3l2.152 3.595c.724 1.21 1.665 2.556 2.47 3.314 1.046.987 1.992 1.22 3.06 1.22 1.075 0 1.876-.355 2.455-.843a3.743 3.743 0 0 0 .81-.973c.542-.939.861-2.127.861-3.745 0-2.72-.681-5.357-2.084-7.45-1.282-1.912-2.957-2.93-4.716-2.93-1.047 0-2.088.467-3.053 1.308-.652.57-1.257 1.29-1.82 2.05-.69-.875-1.335-1.547-1.958-2.056-1.182-.966-2.315-1.303-3.454-1.303zm10.16 2.053c1.147 0 2.188.758 2.992 1.999 1.132 1.748 1.647 4.195 1.647 6.4 0 1.548-.368 2.9-1.839 2.9-.58 0-1.027-.23-1.664-1.004-.496-.601-1.343-1.878-2.832-4.358l-.617-1.028a44.908 44.908 0 0 0-1.255-1.98c.07-.109.141-.224.211-.327 1.12-1.667 2.118-2.602 3.358-2.602zm-10.201.553c1.265 0 2.058.791 2.675 1.446.307.327.737.871 1.234 1.579l-1.02 1.566c-.757 1.163-1.882 3.017-2.837 4.338-1.191 1.649-1.81 1.817-2.486 1.817-.524 0-1.038-.237-1.383-.794-.263-.426-.464-1.13-.464-2.046 0-2.221.63-4.535 1.66-6.088.454-.687.964-1.226 1.533-1.533a2.264 2.264 0 0 1 1.088-.285z" />
        </svg>
      </span>
    );
  }
  if (OAUTH_APP_TOOL_ICONS.has(family)) {
    return (
      <span className="oauth-app-tile" data-family={family} aria-hidden="true">
        <ToolIcon id={family} name={name} size={18} />
      </span>
    );
  }
  const color = FAMILY_TINTS[family] ?? "#52525b";
  return (
    <span
      className="oauth-app-tile"
      data-family={family}
      style={{ color }}
      aria-hidden="true"
    >
      <span className="oauth-app-tile-letter">{name.slice(0, 1).toUpperCase()}</span>
    </span>
  );
}

function shortStatusLabel(source: McpOAuthAppAdmin["source"]): string {
  if (source === "workspace") return "Workspace override";
  if (source === "deployment") return "Deployment default";
  return "Not configured";
}

export function OAuthAppsPanel() {
  const { pushToast } = useAgentsUi();
  const epoch = useTransportEpoch();
  const [apps, setApps] = useState<McpOAuthAppAdmin[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [form, setForm] = useState<OAuthAppFormState | null>(null);
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [embeddedSignupConfigId, setEmbeddedSignupConfigId] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [oneTimeToken, setOneTimeToken] = useState<{ family: string; token: string } | null>(null);
  const [rotating, setRotating] = useState(false);
  const [rotateConfirmFamily, setRotateConfirmFamily] = useState<string | null>(null);

  const [removeTarget, setRemoveTarget] = useState<McpOAuthAppAdmin | null>(null);
  const [removeError, setRemoveError] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);

  const load = async (signal?: AbortSignal) => {
    setLoading(true);
    try {
      const payload = await apiV1<{ apps?: McpOAuthAppAdmin[] }>(
        "GET",
        "/v1/mcp/oauth-apps",
        undefined,
        { signal },
      );
      if (signal?.aborted) return;
      setApps(payload.apps ?? []);
      setError(null);
    } catch (loadError) {
      if (signal?.aborted) return;
      setError(errorMessage(loadError));
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  };

  useEffect(() => {
    // Drop connection-scoped apps and any one-time verify token when switching servers.
    setApps([]);
    setOneTimeToken(null);
    setForm(null);
    setRemoveTarget(null);
    setRotateConfirmFamily(null);
    setClientSecret("");
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [epoch]);

  const openForm = (target: McpOAuthAppAdmin, mode?: OAuthAppFormMode) => {
    const resolvedMode: OAuthAppFormMode =
      mode ?? (target.source === "workspace" ? "edit" : "configure");
    setForm({ mode: resolvedMode, target });
    setClientId(target.clientId ?? "");
    setClientSecret("");
    setEmbeddedSignupConfigId(target.embeddedSignupConfigId ?? "");
    setFormError(null);
  };

  const closeForm = () => {
    if (saving || rotating) return;
    setForm(null);
    setClientId("");
    setClientSecret("");
    setEmbeddedSignupConfigId("");
    setFormError(null);
  };

  const saveOAuthApp = async () => {
    if (!form || saving) return;
    const validation = validateOAuthAppForm({
      mode: form.mode,
      existingClientId: form.mode === "configure" ? null : form.target.clientId,
      clientId,
      clientSecret,
      supportsEmbeddedSignup: form.target.supportsEmbeddedSignup,
      embeddedSignupConfigId: form.target.supportsEmbeddedSignup
        ? embeddedSignupConfigId
        : undefined,
    });
    if (validation) {
      setFormError(validation);
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      const payload: Record<string, unknown> = {
        clientId: clientId.trim(),
        ...(clientSecret.trim() ? { clientSecret } : {}),
        ...(form.target.supportsEmbeddedSignup
          ? { embeddedSignupConfigId: embeddedSignupConfigId.trim() || null }
          : {}),
      };
      const result = await apiV1<{
        app: McpOAuthAppAdmin;
        webhookVerifyToken?: string;
      }>("PUT", `/v1/mcp/oauth-apps/${encodeURIComponent(form.target.family)}`, payload);
      setApps((current) =>
        current.map((entry) => (entry.family === result.app.family ? result.app : entry)),
      );
      const name = form.target.name;
      const mode = form.mode;
      if (result.webhookVerifyToken) {
        setOneTimeToken({ family: result.app.family, token: result.webhookVerifyToken });
        setForm({ mode: "edit", target: result.app });
        setClientId(result.app.clientId ?? "");
        setClientSecret("");
        setEmbeddedSignupConfigId(result.app.embeddedSignupConfigId ?? "");
        pushToast(`${name} app saved. Copy the verify token now.`);
      } else {
        setForm(null);
        setClientId("");
        setClientSecret("");
        setEmbeddedSignupConfigId("");
        setFormError(null);
        pushToast(
          mode === "replace-secret"
            ? `${name} client secret replaced.`
            : `${name} OAuth app saved.`,
        );
      }
    } catch (saveError) {
      setFormError(errorMessage(saveError));
    } finally {
      setSaving(false);
    }
  };

  const rotateWebhookSecret = async (family: string) => {
    setRotating(true);
    setFormError(null);
    try {
      const result = await apiV1<{
        app: McpOAuthAppAdmin;
        webhookVerifyToken: string;
      }>("POST", `/v1/mcp/oauth-apps/${encodeURIComponent(family)}/rotate-webhook-secret`);
      setApps((current) =>
        current.map((entry) => (entry.family === result.app.family ? result.app : entry)),
      );
      setForm((current) =>
        current && current.target.family === result.app.family
          ? { ...current, target: result.app }
          : current,
      );
      setOneTimeToken({ family: result.app.family, token: result.webhookVerifyToken });
      pushToast("Webhook verify token rotated. Copy it now.");
    } catch (rotateError) {
      const message = errorMessage(rotateError);
      setFormError(message);
      throw new Error(message);
    } finally {
      setRotating(false);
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
      if (oneTimeToken?.family === removeTarget.family) setOneTimeToken(null);
      if (form?.target.family === removeTarget.family) setForm(null);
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
      <div className="oauth-apps-grid" role="status" aria-label="Loading OAuth apps">
        {[0, 1, 2, 3].map((item) => (
          <Card key={item}>
            <CardContent>
              <div className="stack" style={{ gap: 10 }}>
                <Skeleton height={16} width="50%" />
                <Skeleton height={12} width="80%" />
                <Skeleton height={28} width="40%" />
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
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

  const channelApps = apps.filter((app) => app.category === "channels");
  const toolApps = apps.filter((app) => app.category !== "channels");

  const renderGrid = (items: McpOAuthAppAdmin[]) => (
    <div className="oauth-apps-grid">
      {items.map((app) => {
        const statusTone =
          app.source === "workspace" ? "success" : app.source === "deployment" ? "info" : "neutral";
        const actionLabel =
          app.source === "workspace"
            ? "Manage"
            : app.source === "deployment"
              ? "Override"
              : "Configure";
        return (
          <div key={app.family} className="oauth-app-card">
            <div className="row-between" style={{ gap: 10, alignItems: "flex-start" }}>
              <div className="row" style={{ gap: 10, alignItems: "center", minWidth: 0 }}>
                <OAuthAppIcon family={app.family} name={app.name} />
                <div style={{ minWidth: 0 }}>
                  <div className="oauth-app-name">{app.name}</div>
                  <div className="cell-sub truncate">
                    {app.providers.map((provider) => provider.name).join(" · ")}
                  </div>
                </div>
              </div>
              <StatusPill
                status={app.source}
                tone={statusTone}
                label={shortStatusLabel(app.source)}
                title={oauthAppStatusLabel(app)}
              />
            </div>
            <div className="row-between" style={{ gap: 10, alignItems: "center", marginTop: 12 }}>
              <span className="oauth-app-id mono truncate">
                {app.configured && app.clientId ? maskClientId(app.clientId) : "Not configured"}
              </span>
              <Button
                type="button"
                size="sm"
                variant={app.source === "none" ? "default" : "outline"}
                onClick={() => openForm(app)}
              >
                {actionLabel}
              </Button>
            </div>
          </div>
        );
      })}
    </div>
  );

  const activeToken =
    form && oneTimeToken && oneTimeToken.family === form.target.family ? oneTimeToken.token : null;
  const activeWebhookUrl =
    form?.target.supportsWebhook
      ? form.target.source === "deployment"
        ? form.target.webhookUrl
        : form.target.workspaceWebhookUrl ?? form.target.webhookUrl
      : null;

  return (
    <>
      {error ? (
        <Notice tone="error" role="alert">
          {error}
        </Notice>
      ) : null}

      <div className="stack" style={{ gap: 18 }}>
        {channelApps.length > 0 ? (
          <section className="stack" style={{ gap: 10 }}>
            <div className="field-label">Messaging</div>
            {renderGrid(channelApps)}
          </section>
        ) : null}

        {toolApps.length > 0 ? (
          <section className="stack" style={{ gap: 10 }}>
            <div className="field-label">Tools</div>
            {renderGrid(toolApps)}
          </section>
        ) : null}
      </div>

      <Dialog
        open={form !== null}
        onOpenChange={(next) => {
          if (!next) closeForm();
        }}
      >
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle className="row" style={{ gap: 8, alignItems: "center" }}>
              {form ? <OAuthAppIcon family={form.target.family} name={form.target.name} /> : null}
              <span>
                {form?.mode === "replace-secret"
                  ? `Replace ${form.target.name} secret`
                  : form?.mode === "edit"
                    ? `${form.target.name} OAuth app`
                    : form?.target.source === "deployment"
                      ? `Override ${form.target.name} app`
                      : `Configure ${form?.target.name ?? ""} OAuth app`}
              </span>
            </DialogTitle>
            <DialogDescription>
              {form?.target.source === "deployment" && form.mode === "configure"
                ? "Using the deployment default. Saving adds a workspace override."
                : "Secrets are encrypted at rest and never shown again."}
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
          {activeToken ? (
            <Notice tone="success">
              <div className="stack" style={{ gap: 8 }}>
                <div>Verify token generated — shown once. Copy it into your provider app.</div>
                <CopyField value={activeToken} label="verify token" copyLabel="Copy token" />
              </div>
            </Notice>
          ) : null}

          {form ? (
            <div className="stack" style={{ gap: 12 }}>
              <TextField
                id="oauth-app-client-id"
                label={form.target.family === "meta" ? "App ID" : "Client ID"}
                value={clientId}
                onChange={(event) => setClientId(event.target.value)}
                readOnly={form.mode === "replace-secret"}
                autoFocus={form.mode !== "replace-secret"}
                placeholder={form.target.family === "meta" ? "Meta App ID" : "client_id"}
              />
              <PasswordField
                id="oauth-app-client-secret"
                label={
                  form.mode === "replace-secret"
                    ? form.target.family === "meta"
                      ? "New App secret"
                      : "New client secret"
                    : form.target.family === "meta"
                      ? "App secret"
                      : "Client secret"
                }
                value={clientSecret}
                onChange={(event) => setClientSecret(event.target.value)}
                autoComplete="new-password"
                placeholder={form.mode === "replace-secret" ? "New secret" : "Secret"}
                hint={
                  form.mode === "edit"
                    ? "Leave blank to keep the current secret."
                    : undefined
                }
              />

              {form.target.supportsEmbeddedSignup ? (
                <TextField
                  id="oauth-app-config-id"
                  label="Embedded Signup Config ID"
                  value={embeddedSignupConfigId}
                  onChange={(event) => setEmbeddedSignupConfigId(event.target.value)}
                  placeholder="Optional · from Facebook Login for Business"
                  hint="Enables 1-click Continue with Facebook for WhatsApp."
                />
              ) : null}

              {form.target.supportsWebhook ? (
                <div className="stack" style={{ gap: 8 }}>
                  <CopyField
                    value={form.target.callbackUrl}
                    label="OAuth redirect URI"
                    copyLabel="Copy URI"
                  />
                  {activeWebhookUrl ? (
                    <CopyField
                      value={activeWebhookUrl}
                      label="webhook URL"
                      copyLabel="Copy URL"
                    />
                  ) : (
                    <Notice tone="warning">
                      Set PUBLIC_BASE_URL on the server to generate the webhook URL.
                    </Notice>
                  )}
                  {form.target.source === "workspace" ? (
                    <div className="row-between wrap" style={{ gap: 8 }}>
                      <span className="muted" style={{ fontSize: 12 }}>
                        Verify token:{" "}
                        {form.target.webhookSecretConfigured ? "Configured" : "Not configured"}
                      </span>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={saving || rotating}
                        onClick={() => setRotateConfirmFamily(form.target.family)}
                      >
                        Rotate verify token
                      </Button>
                    </div>
                  ) : null}
                </div>
              ) : (
                <Field
                  label="Callback URL"
                  hint="Register this redirect URI with the provider."
                  htmlFor={`oauth-callback-${form.target.family}`}
                >
                  <div className="row wrap" style={{ gap: 8 }}>
                    <Input
                      id={`oauth-callback-${form.target.family}`}
                      className="mono"
                      value={form.target.callbackUrl}
                      readOnly
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        void navigator.clipboard
                          ?.writeText(form.target.callbackUrl)
                          .then(() => pushToast("Callback URL copied."));
                      }}
                    >
                      <Icon name="Copy" size={13} /> Copy
                    </Button>
                  </div>
                </Field>
              )}

              <div className="muted" style={{ fontSize: 12 }}>
                {form.target.setupNote}{" "}
                {form.target.docsUrl ? (
                  <a href={form.target.docsUrl} target="_blank" rel="noreferrer">
                    Setup guide
                  </a>
                ) : null}
              </div>
            </div>
          ) : null}

          <DialogFooter className="row-between wrap" style={{ gap: 8 }}>
            <div className="row" style={{ gap: 6 }}>
              {form?.target.source === "workspace" ? (
                <>
                  {form.mode !== "replace-secret" ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={saving || rotating}
                      onClick={() => openForm(form.target, "replace-secret")}
                    >
                      Replace secret
                    </Button>
                  ) : null}
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={saving || rotating}
                    onClick={() => {
                      setRemoveError(null);
                      setRemoveTarget(form.target);
                    }}
                  >
                    <Icon name="Trash2" size={13} /> Remove override
                  </Button>
                </>
              ) : null}
            </div>
            <div className="row" style={{ gap: 8 }}>
              <Button type="button" variant="outline" onClick={closeForm} disabled={saving || rotating}>
                Close
              </Button>
              <Button
                type="button"
                variant="default"
                onClick={() => void saveOAuthApp()}
                disabled={saving || rotating}
              >
                {saving ? "Saving…" : "Save"}
              </Button>
            </div>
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
              This removes the workspace OAuth app override only. Existing connections are kept.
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
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setRemoveTarget(null);
                setRemoveError(null);
              }}
              disabled={removing}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => void confirmRemove()}
              disabled={removing}
            >
              {removing ? "Removing…" : "Remove"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={rotateConfirmFamily !== null}
        onOpenChange={(next) => {
          if (!next) setRotateConfirmFamily(null);
        }}
        title="Rotate webhook verify token?"
        description="The previous verify token stops working immediately. Update the Meta App webhook settings with the new token."
        confirmLabel="Rotate token"
        busyLabel="Rotating…"
        danger
        onConfirm={async () => {
          if (!rotateConfirmFamily) return;
          await rotateWebhookSecret(rotateConfirmFamily);
        }}
      />
    </>
  );
}
