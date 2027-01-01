import { createHmac } from "node:crypto";
import { loadCloudConfig, type CloudConfig } from "../src/config.js";
import type { CloudStore } from "../src/store/types.js";

export const TEST_ISSUER = "https://auth.example.test";
export const TEST_CLIENT_ID = "cloud-client";
export const TEST_CLIENT_SECRET = "cloud-client-secret";
export const TEST_SESSION_SECRET = "test-session-secret-with-at-least-32-chars";

export function testConfig(
  overrides: Record<string, string> = {},
  secretKey = "a".repeat(64),
): CloudConfig {
  return loadCloudConfig({
    NODE_ENV: "test",
    CLOUD_STORE: "memory",
    CLOUD_SECRET_KEY: secretKey,
    CLOUD_ORY_ISSUER: TEST_ISSUER,
    CLOUD_ORY_CLIENT_ID: TEST_CLIENT_ID,
    CLOUD_ORY_CLIENT_SECRET: TEST_CLIENT_SECRET,
    CLOUD_ORY_REDIRECT_URI: "http://localhost:4160/api/auth/callback",
    CLOUD_SESSION_SECRET: TEST_SESSION_SECRET,
    CLOUD_INFERENCE_ALLOW_UNBILLED: "true",
    ...overrides,
  });
}

export interface TestSessionOptions {
  issuer?: string;
  secret?: string;
}

export function sessionCookie(
  email: string,
  displayName = email,
  options: TestSessionOptions = {},
): string {
  const secret = options.secret ?? TEST_SESSION_SECRET;
  const normalizedEmail = email.trim().toLowerCase();
  const payload = {
    iss: options.issuer ?? TEST_ISSUER,
    sub: normalizedEmail,
    email: normalizedEmail,
    name: displayName,
    exp: Math.floor(Date.now() / 1000) + 60 * 60,
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const signature = createHmac("sha256", secret).update(encoded).digest("base64url");
  return `kasitek_cloud_session=${encodeURIComponent(`v1.${encoded}.${signature}`)}`;
}

export function sessionHeaders(
  email: string,
  displayName = email,
  extra: Record<string, string> = {},
  options: TestSessionOptions = {},
): Record<string, string> {
  return { cookie: sessionCookie(email, displayName, options), ...extra };
}

export async function testAccount(store: CloudStore, email: string, displayName = email) {
  const normalizedEmail = email.trim().toLowerCase();
  return store.ensureAccount({
    issuer: TEST_ISSUER,
    subject: normalizedEmail,
    email: normalizedEmail,
    displayName,
  });
}
