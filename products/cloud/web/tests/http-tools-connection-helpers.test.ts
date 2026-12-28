import test from "node:test";
import assert from "node:assert/strict";
import {
  HTTP_CONNECTION_SIGNING_NOTICE,
  emptyConnectionForm,
  isUncertainWriteError,
  suggestedConnectionFromCurl,
  testOutcomeGuidance,
  validateConnectionTestPath,
} from "../src/nexus-ui/features/http-tools/connectionHelpers.ts";
import type { CurlDetectedAuth } from "../src/nexus-ui/features/http-tools/types.ts";

test("ad-hoc connection test paths are optional and stay relative", () => {
  assert.equal(validateConnectionTestPath(""), null);
  assert.equal(validateConnectionTestPath("   "), null);
  assert.equal(validateConnectionTestPath("/status"), null);
  assert.equal(validateConnectionTestPath("/v1/me?verbose=1"), null);
  assert.match(validateConnectionTestPath("status") ?? "", /start with/i);
  assert.match(validateConnectionTestPath("//evil.example/health") ?? "", /origin/i);
  assert.match(validateConnectionTestPath("/bad path") ?? "", /whitespace/i);
  assert.match(validateConnectionTestPath("/bad\npath") ?? "", /invalid characters/i);
});

test("uncertain write guidance covers timeouts, network errors, and 5xx responses", () => {
  assert.equal(isUncertainWriteError("HTTP_TIMEOUT"), true);
  assert.equal(isUncertainWriteError("HTTP_503"), true);
  assert.equal(isUncertainWriteError("HTTP_429"), true);
  assert.equal(isUncertainWriteError("HTTP_400"), false);

  const timeoutWrite = testOutcomeGuidance({
    mode: "live",
    ok: false,
    risk: "write",
    errorCode: "HTTP_TIMEOUT",
  });
  assert.equal(timeoutWrite?.uncertainWrite, true);
  assert.match(timeoutWrite?.message ?? "", /may have reached/i);
  assert.match(timeoutWrite?.message ?? "", /do not retry automatically/i);
  assert.match(timeoutWrite?.message ?? "", /verify|reconcil/i);

  const networkWrite = testOutcomeGuidance({
    mode: "live",
    ok: false,
    risk: "destructive",
    errorCode: "HTTP_NETWORK_ERROR",
  });
  assert.equal(networkWrite?.uncertainWrite, true);

  const serverErrorWrite = testOutcomeGuidance({
    mode: "live",
    ok: false,
    risk: "write",
    errorCode: "HTTP_502",
    statusCode: 502,
  });
  assert.equal(serverErrorWrite?.uncertainWrite, true);

  const timeoutRead = testOutcomeGuidance({
    mode: "live",
    ok: false,
    risk: "read",
    errorCode: "HTTP_TIMEOUT",
  });
  assert.equal(timeoutRead?.uncertainWrite, false);
  assert.match(timeoutRead?.message ?? "", /timed out|interrupted/i);

  assert.equal(
    testOutcomeGuidance({
      mode: "live",
      ok: true,
      risk: "write",
      errorCode: null,
      statusCode: 201,
    }),
    null,
  );
  assert.equal(
    testOutcomeGuidance({
      mode: "preview",
      ok: false,
      risk: "write",
      errorCode: "HTTP_TIMEOUT",
    }),
    null,
  );
});

test("cURL detected auth guides inline named connection setup without retaining secrets", () => {
  const detected = (
    overrides: Partial<CurlDetectedAuth> & Pick<CurlDetectedAuth, "type" | "name">,
  ): CurlDetectedAuth => ({
    location: "header",
    secretRedacted: true,
    ...overrides,
  });

  const seeded = {
    ...emptyConnectionForm(),
    name: "Billing",
    baseUrl: "",
    auth: {
      ...emptyConnectionForm().auth,
      secret: "should-not-survive",
      password: "should-not-survive",
      headers: [
        { id: "h1", name: "X-Key", value: "should-not-survive", secretRefId: "", mode: "inline" as const },
      ],
    },
  };

  const bearer = suggestedConnectionFromCurl(
    seeded,
    [detected({ type: "bearer", name: "authorization", prefix: "Bearer " })],
    "https://api.example.com/v1/tickets?x=1",
  );
  assert.equal(bearer.name, "Billing");
  assert.equal(bearer.baseUrl, "https://api.example.com");
  assert.equal(bearer.authType, "bearer");
  assert.equal(bearer.auth.secret, "");
  assert.equal(bearer.auth.password, "");
  assert.equal(bearer.auth.headers[0]?.value, "");
  assert.equal(bearer.auth.headerName, "");
  assert.equal(bearer.auth.prefix, "Bearer");

  const basic = suggestedConnectionFromCurl(
    emptyConnectionForm(),
    [detected({ type: "basic", name: "-u", location: "flag", username: "alice" })],
    "https://api.example.com/v1",
  );
  assert.equal(basic.authType, "basic");
  assert.equal(basic.auth.username, "alice");
  assert.equal(basic.auth.password, "");

  const apiKeyQuery = suggestedConnectionFromCurl(
    emptyConnectionForm(),
    [detected({ type: "api_key", name: "api_key", location: "query" })],
    "https://api.example.com/v1",
  );
  assert.equal(apiKeyQuery.authType, "api_key");
  assert.equal(apiKeyQuery.auth.location, "query");
  assert.equal(apiKeyQuery.auth.paramName, "api_key");
  assert.equal(apiKeyQuery.auth.secret, "");

  const apiKeyHeader = suggestedConnectionFromCurl(
    emptyConnectionForm(),
    [detected({ type: "api_key", name: "x-api-key", location: "header" })],
    "https://api.example.com/v1",
  );
  assert.equal(apiKeyHeader.authType, "api_key");
  assert.equal(apiKeyHeader.auth.location, "header");
  assert.equal(apiKeyHeader.auth.headerName, "x-api-key");

  const customAuthorization = suggestedConnectionFromCurl(
    emptyConnectionForm(),
    [detected({ type: "custom", name: "authorization" })],
    "https://api.example.com/v1",
  );
  assert.equal(customAuthorization.authType, "bearer");
  assert.equal(customAuthorization.auth.headerName, "Authorization");
});

test("signing notice names action-level signing and the exact connection API limitation", () => {
  assert.match(HTTP_CONNECTION_SIGNING_NOTICE, /signingSecretRef/);
  assert.match(HTTP_CONNECTION_SIGNING_NOTICE, /x-signature/i);
  assert.match(HTTP_CONNECTION_SIGNING_NOTICE, /x-timestamp/i);
  assert.match(HTTP_CONNECTION_SIGNING_NOTICE, /per HTTP action/i);
  assert.match(HTTP_CONNECTION_SIGNING_NOTICE, /connection auth/i);
});
