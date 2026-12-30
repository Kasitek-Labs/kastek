import test from "node:test";
import assert from "node:assert/strict";
import {
  maskClientId,
  oauthAppFormWarning,
  oauthAppRemoveWarning,
  oauthAppStatusLabel,
  oauthAppUseLabel,
  validateOAuthAppForm,
} from "../src/nexus-ui/oauthApps.ts";

test("maskClientId hides middle characters and handles short values", () => {
  assert.equal(maskClientId("1234567890abcdef"), "1234••••••••cdef");
  assert.equal(maskClientId("short"), "•••••");
  assert.equal(maskClientId(""), "");
});

test("OAuth app status and usage labels stay concise", () => {
  assert.equal(oauthAppStatusLabel({ source: "workspace" }), "Configured by workspace");
  assert.equal(oauthAppStatusLabel({ source: "deployment" }), "Configured by deployment");
  assert.equal(oauthAppStatusLabel({ source: "none" }), "Not configured");
  assert.equal(
    oauthAppUseLabel({ configured: true, source: "workspace", name: "Google" }),
    "Uses workspace Google OAuth app",
  );
  assert.equal(
    oauthAppUseLabel({ configured: true, source: "deployment", name: "GitHub" }),
    "Uses deployment GitHub OAuth app",
  );
  assert.equal(
    oauthAppUseLabel({ configured: false, source: "none", name: "Slack" }),
    "Slack isn’t configured yet",
  );
});

test("validateOAuthAppForm requires both fields on create and a new secret on client ID change", () => {
  assert.equal(
    validateOAuthAppForm({ mode: "configure", clientId: "", clientSecret: "secret" }),
    "Client ID is required.",
  );
  assert.equal(
    validateOAuthAppForm({ mode: "configure", clientId: "client-id", clientSecret: "" }),
    "Client secret is required.",
  );
  assert.equal(
    validateOAuthAppForm({
      mode: "configure",
      clientId: "client-id",
      clientSecret: "secret",
    }),
    null,
  );
  assert.equal(
    validateOAuthAppForm({
      mode: "edit",
      existingClientId: "client-id",
      clientId: "client-id",
      clientSecret: "",
    }),
    null,
  );
  assert.equal(
    validateOAuthAppForm({
      mode: "edit",
      existingClientId: "client-id",
      clientId: "new-client-id",
      clientSecret: "",
    }),
    "Enter a new client secret for this client ID.",
  );
  assert.equal(
    validateOAuthAppForm({
      mode: "edit",
      existingClientId: "client-id",
      clientId: "new-client-id",
      clientSecret: "new-secret",
    }),
    null,
  );
  assert.equal(
    validateOAuthAppForm({
      mode: "replace-secret",
      existingClientId: "client-id",
      clientId: "client-id",
      clientSecret: "",
    }),
    "Client secret is required.",
  );
  assert.equal(
    validateOAuthAppForm({
      mode: "edit",
      existingClientId: "client-id",
      clientId: "client-id",
      clientSecret: "   ",
    }),
    "Client secret cannot be blank.",
  );
});

test("OAuth app warnings explain reconnect and fallback consequences", () => {
  assert.equal(
    oauthAppFormWarning({
      mode: "replace-secret",
      existingClientId: "client-id",
      clientId: "client-id",
    }),
    null,
  );
  assert.match(
    oauthAppFormWarning({
      mode: "edit",
      existingClientId: "client-id",
      clientId: "new-client-id",
    }) ?? "",
    /must reconnect/,
  );
  assert.match(
    oauthAppFormWarning({
      mode: "configure",
      deploymentConfigured: true,
      clientId: "workspace-id",
    }) ?? "",
    /reconnect/,
  );
  assert.match(oauthAppRemoveWarning({ deploymentConfigured: true }), /deployment app/);
  assert.match(oauthAppRemoveWarning({ deploymentConfigured: false }), /must reconnect/);
});

test("validateOAuthAppForm validates optional Meta Embedded Signup Config ID", () => {
  assert.equal(
    validateOAuthAppForm({
      mode: "configure",
      clientId: "meta-app-id",
      clientSecret: "meta-secret",
      supportsEmbeddedSignup: true,
      embeddedSignupConfigId: "1234567890_cfg",
    }),
    null,
  );
  assert.match(
    validateOAuthAppForm({
      mode: "configure",
      clientId: "meta-app-id",
      clientSecret: "meta-secret",
      supportsEmbeddedSignup: true,
      embeddedSignupConfigId: "bad config id!",
    }) ?? "",
    /Config ID/,
  );
});
