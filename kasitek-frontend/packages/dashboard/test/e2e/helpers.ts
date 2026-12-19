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
