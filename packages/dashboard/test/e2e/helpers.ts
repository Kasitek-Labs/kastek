import type { Page } from "@playwright/test";

export const SEEDED_SESSION_ID = "user_enoch";
export const SESSION_KEY = "kasitek:sim-session:v1";

export async function signInSeeded(page: Page) {
  await page.addInitScript(
    ({ key, userId }: { key: string; userId: string }) => {
      try {
        window.localStorage.setItem(key, userId);
      } catch {
        // Storage can be blocked; the app's in-memory session is not needed for seeded routes.
      }
    },
    { key: SESSION_KEY, userId: SEEDED_SESSION_ID },
  );
}

const TENANT_CONTEXT = {
  workspace: { id: "ws_e2e", slug: "e2e-workspace", displayName: "E2E Workspace" },
  branding: {
    displayName: "E2E Workspace",
    primaryColor: "#1f6f5c",
    secondaryColor: null,
    logoUrl: null,
    widgetConfig: {},
    customDomain: null,
  },
};

export const AGENCY_CLIENT_ID = "client_e2e";
export const AGENCY_CLIENT_NAME = "E2E Client Co";

const AGENCY_CLIENT_USER = {
  id: "client_user_e2e",
  workspaceId: "ws_e2e",
  workspaceSlug: "e2e-workspace",
  tenantClientId: AGENCY_CLIENT_ID,
  tenantClientName: AGENCY_CLIENT_NAME,
  email: "reviewer@e2e.test",
  name: "E2E Reviewer",
  roles: ["reviewer"],
};

function json(status: number, body: unknown) {
  return {
    status,
    contentType: "application/json",
    body: JSON.stringify(body),
  };
}

/**
 * Stubs the Growth and Agency session bootstrap endpoints so standalone app tests
 * never depend on local backend processes. Routes are matched by pathname, so a
 * test may navigate between standalone and Demo hosts on the same page.
 */
export async function mockStandaloneAuth(
  page: Page,
  options: {
    growth?: "signed-out" | "signed-in";
    growthOrgRole?: string;
    agency?: "signed-out" | "signed-in" | "client";
  } = {},
) {
  if (options.growth === "signed-in") {
    await page.route("**/api/auth/me", (route) =>
      route.fulfill(
        json(200, {
          user: {
            id: "user_e2e",
            name: "E2E User",
            email: "e2e@example.test",
            image: null,
            emailVerified: "2026-01-01T00:00:00.000Z",
            createdAt: "2026-01-01T00:00:00.000Z",
            updatedAt: "2026-01-01T00:00:00.000Z",
          },
        }),
      ),
    );
    await page.route("**/api/orgs", (route) =>
      route.fulfill(
        json(200, {
          orgs: [
            {
              id: "org_e2e",
              name: "E2E Growth Workspace",
              slug: "e2e-growth-workspace",
              logo: null,
              ownerId: "user_e2e",
              reportingTimezone: "UTC",
              role: options.growthOrgRole ?? "OWNER",
              createdAt: "2026-01-01T00:00:00.000Z",
              updatedAt: "2026-01-01T00:00:00.000Z",
            },
          ],
          activeOrgId: "org_e2e",
        }),
      ),
    );
  } else {
    await page.route("**/api/auth/me", (route) =>
      route.fulfill(json(401, { error: "unauthorized" })),
    );
    await page.route("**/api/orgs", (route) =>
      route.fulfill(json(401, { error: "unauthorized" })),
    );
  }
  await page.route("**/api/auth/activity", (route) => route.fulfill({ status: 204 }));

  await page.route("**/api/tenant/api/public/tenant-context", (route) =>
    route.fulfill(json(200, TENANT_CONTEXT)),
  );
  if (options.agency === "signed-in") {
    await page.route("**/api/tenant/api/auth/session", (route) =>
      route.fulfill(
        json(200, {
          audience: "tenant",
          user: {
            id: "tenant_user_e2e",
            workspaceId: "ws_e2e",
            workspaceSlug: "e2e-workspace",
            email: "staff@e2e.test",
            name: "E2E Staff",
            roles: ["owner"],
            agencyPartner: false,
          },
        }),
      ),
    );
  } else if (options.agency === "client") {
    await page.route("**/api/tenant/api/auth/session", (route) =>
      route.fulfill(
        json(200, {
          audience: "client",
          clientUser: AGENCY_CLIENT_USER,
        }),
      ),
    );
  } else {
    await page.route("**/api/tenant/api/auth/session", (route) =>
      route.fulfill(json(401, { error: "unauthorized" })),
    );
  }
}
