import assert from "node:assert/strict";
import { test } from "node:test";
import {
  assertNexusManagedAdmission,
  nexusMembershipPolicy,
} from "../src/organizations/membership-policy.js";
import type { WorkspaceOrganizationLink } from "../src/store/types.js";
import { CloudHttpError } from "../src/http/errors.js";
import { testConfig } from "./helpers.js";

const CORE_URL = "http://core.example.test";
const CORE_TOKEN = "core-identity-service-token-value";

function coreConfig() {
  return testConfig({
    CLOUD_CORE_API_URL: CORE_URL,
    CLOUD_CORE_SERVICE_TOKEN: CORE_TOKEN,
  });
}

const link: WorkspaceOrganizationLink = {
  workspaceId: "workspace-1",
  organizationId: "org-1",
  organizationName: "Acme",
  linkedByAccountId: "account-1",
  linkedAt: "2027-01-01T00:00:00.000Z",
  updatedAt: "2027-01-01T00:00:00.000Z",
};

test("Nexus membership policy keeps standalone workspaces independent and fails closed managed independent admission until canonical linkage", () => {
  const standalone = testConfig();
  assert.equal(nexusMembershipPolicy(standalone, null), "standalone_independent");
  assert.doesNotThrow(() => assertNexusManagedAdmission(standalone, null));

  const managed = coreConfig();
  assert.equal(nexusMembershipPolicy(managed, null), "managed_independent_link_required");
  assert.throws(
    () => assertNexusManagedAdmission(managed, null),
    (error: unknown) =>
      error instanceof CloudHttpError &&
      error.statusCode === 409 &&
      error.code === "ORGANIZATION_LINK_REQUIRED",
  );
  assert.equal(nexusMembershipPolicy(managed, link), "core_derived");
  assert.doesNotThrow(() => assertNexusManagedAdmission(managed, link));
});
