import assert from "node:assert/strict";
import test from "node:test";
import {
  BROWSER_APPROVAL_PATH,
  grantedPermissions,
  validatedBrowserApprovalUrl,
} from "../src/app/connectFlow.ts";

const issuer = "https://cloud.example.test";
const token = "nxe_abcdef123456";
const origin = "http://127.0.0.1:4301";
const fragment = new URLSearchParams({ token, cloudIssuer: issuer }).toString();
const handoff = {
  origin,
  url: `${origin}${BROWSER_APPROVAL_PATH}#${fragment}`,
};

test("browser approval handoff keeps credentials in the exact server path fragment only", () => {
  assert.equal(BROWSER_APPROVAL_PATH, "/ui/nexus/connect");
  const accepted = validatedBrowserApprovalUrl(handoff, "http://127.0.0.1:4301/");
  assert.ok(accepted);
  const parsed = new URL(accepted);
  assert.equal(parsed.origin, origin);
  assert.equal(parsed.pathname, "/ui/nexus/connect");
  assert.equal(parsed.search, "");
  const acceptedFragment = new URLSearchParams(parsed.hash.slice(1));
  assert.equal(acceptedFragment.get("token"), token);
  assert.equal(acceptedFragment.get("cloudIssuer"), issuer);
});

test("browser approval handoff rejects query tokens, wrong origins, wrong paths and extra fragment fields", () => {
  assert.equal(validatedBrowserApprovalUrl(null, origin), null);
  assert.equal(validatedBrowserApprovalUrl(handoff, null), null);
  assert.equal(validatedBrowserApprovalUrl(handoff, "https://other.example.test"), null);
  assert.equal(
    validatedBrowserApprovalUrl(
      { origin, url: `${origin}/ui/other#${fragment}` },
      origin,
    ),
    null,
  );
  assert.equal(
    validatedBrowserApprovalUrl(
      { origin, url: `${origin}${BROWSER_APPROVAL_PATH}?token=${token}#${fragment}` },
      origin,
    ),
    null,
  );
  assert.equal(
    validatedBrowserApprovalUrl(
      { origin, url: `${origin}${BROWSER_APPROVAL_PATH}#${fragment}&extra=1` },
      origin,
    ),
    null,
  );
  assert.equal(
    validatedBrowserApprovalUrl(
      { origin, url: `${origin}${BROWSER_APPROVAL_PATH}#token=${token}` },
      origin,
    ),
    null,
  );
  assert.equal(validatedBrowserApprovalUrl({ origin, url: handoff.url }, "https://other.example.test"), null);
});

test("granted permissions are the intersection of requested and server-approved permissions", () => {
  assert.deepEqual(
    grantedPermissions({
      requestedPermissions: ["agents:read", "sessions:write", "runs:read"],
      approvedPermissions: ["runs:read", "agents:read", "providers:manage"],
    }),
    ["agents:read", "runs:read"],
  );
  assert.deepEqual(
    grantedPermissions({
      requestedPermissions: ["agents:read"],
      approvedPermissions: ["providers:manage"],
    }),
    [],
  );
});
