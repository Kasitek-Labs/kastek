export type McpOAuthAppSource = "workspace" | "deployment" | "none";
export type McpOAuthAppCategory = "tools" | "channels";

export interface McpOAuthAppStatus {
  family: string;
  name: string;
  category?: McpOAuthAppCategory;
  description: string;
  setupNote: string;
  docsUrl: string;
  scopes: string[];
  providers: Array<{ id: string; name: string }>;
  configured: boolean;
  source: McpOAuthAppSource;
  workspaceConfigured: boolean;
  deploymentConfigured: boolean;
  callbackUrl: string;
  supportsEmbeddedSignup?: boolean;
  supportsWebhook?: boolean;
  embeddedSignupConfigId?: string | null;
  webhookUrl?: string | null;
  workspaceWebhookUrl?: string | null;
  webhookSecretConfigured?: boolean;
}

export interface McpOAuthAppAdmin extends McpOAuthAppStatus {
  clientId: string | null;
}

export type OAuthAppFormMode = "configure" | "edit" | "replace-secret";

export function maskClientId(clientId: string): string {
  const value = clientId.trim();
  if (!value) return "";
  if (value.length <= 8) return "•".repeat(Math.max(4, value.length));
  return `${value.slice(0, 4)}${"•".repeat(8)}${value.slice(-4)}`;
}

export function oauthAppStatusLabel(app: Pick<McpOAuthAppAdmin, "source">): string {
  if (app.source === "workspace") return "Configured by workspace";
  if (app.source === "deployment") return "Configured by deployment";
  return "Not configured";
}

export function oauthAppUseLabel(app: Pick<McpOAuthAppAdmin, "configured" | "source" | "name">): string {
  if (!app.configured || app.source === "none") return `${app.name} isn’t configured yet`;
  return `Uses ${app.source} ${app.name} OAuth app`;
}

const META_ID_PATTERN = /^[A-Za-z0-9_.-]{1,256}$/;

export function validateOAuthAppForm(input: {
  mode: OAuthAppFormMode;
  existingClientId?: string | null;
  clientId: string;
  clientSecret: string;
  supportsEmbeddedSignup?: boolean;
  embeddedSignupConfigId?: string;
}): string | null {
  const clientId = input.clientId.trim();
  const clientSecret = input.clientSecret.trim();
  if (!clientId) return "Client ID is required.";
  if (input.mode === "configure" && !clientSecret) return "Client secret is required.";
  if (input.mode === "replace-secret" && !clientSecret) return "Client secret is required.";
  if (input.clientSecret.length > 0 && !clientSecret) return "Client secret cannot be blank.";
  if (
    input.mode === "edit" &&
    input.existingClientId &&
    clientId !== input.existingClientId &&
    !clientSecret
  ) {
    return "Enter a new client secret for this client ID.";
  }
  if (input.supportsEmbeddedSignup && input.embeddedSignupConfigId !== undefined) {
    const configId = input.embeddedSignupConfigId.trim();
    if (configId && !META_ID_PATTERN.test(configId)) {
      return "Config ID may only contain letters, numbers, dot, underscore or hyphen.";
    }
  }
  return null;
}

export function oauthAppFormWarning(input: {
  mode: OAuthAppFormMode;
  existingClientId?: string | null;
  deploymentConfigured?: boolean;
  clientId: string;
}): string | null {
  if (input.mode === "replace-secret") return null;
  if (input.mode === "edit" && input.existingClientId && input.clientId.trim() !== input.existingClientId) {
    return "Existing connections will keep their tokens but must reconnect before they can refresh.";
  }
  if (input.mode === "configure" && input.deploymentConfigured) {
    return "Overriding the deployment app may require existing connections to reconnect if the client ID differs.";
  }
  return null;
}

export function oauthAppRemoveWarning(app: Pick<McpOAuthAppAdmin, "deploymentConfigured">): string {
  if (app.deploymentConfigured) {
    return "The deployment app will be used again. If its client ID differs, existing connections must reconnect before they can refresh.";
  }
  return "Connections using this app will keep their tokens but must reconnect after a matching app is configured.";
}
