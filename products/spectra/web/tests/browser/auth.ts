import https from "node:https";
import type { Page } from "@playwright/test";

const ORY_STUB_ORIGIN = "https://127.0.0.1:4443";

export interface OryTestUser {
  sub?: string;
  email: string;
  name: string;
}

async function updateOryScenario(body: Record<string, unknown>): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const request = https.request(
      `${ORY_STUB_ORIGIN}/__test/scenario`,
      {
        method: "POST",
        rejectUnauthorized: false,
        headers: { "content-type": "application/json" },
      },
      (response) => {
        response.resume();
        response.on("end", () => {
          if (response.statusCode === 200) resolve();
          else reject(new Error(`Ory test scenario update failed with HTTP ${response.statusCode}`));
        });
      },
    );
    request.on("error", reject);
    request.end(JSON.stringify(body));
  });
}

export async function setOryUser(user: OryTestUser): Promise<void> {
  await updateOryScenario({
    user: {
      sub: user.sub ?? `ory-${user.email}`,
      email: user.email,
      name: user.name,
    },
  });
}

export async function signIn(page: Page, email: string, name: string, returnTo = "/overview"): Promise<void> {
  await setOryUser({ email, name });
  await page.goto(`/login?returnTo=${encodeURIComponent(returnTo)}`);
  await page.getByRole("link", { name: "Continue with KasiTek" }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
}
