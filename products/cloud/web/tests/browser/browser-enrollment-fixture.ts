// Cross-repo browser acceptance fixture for Nexus Connect -> Agent Server
// approval. Starts the real Cloud API (in-memory disposable store) and the real
// Agent Server against the isolated disposable test database. Never logs the
// database URL or passwords.
import { createHmac } from "node:crypto";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const agentsDir = process.env.AGENTS_DIR;
const databaseUrl =
  process.env.BROWSER_ENROLLMENT_E2E_DATABASE_URL ?? process.env.DATABASE_URL;
const webOrigin = (process.env.BROWSER_ENROLLMENT_WEB_ORIGIN ?? "").replace(/\/+$/, "");
const cloudPort = Number(process.env.BROWSER_ENROLLMENT_CLOUD_PORT);
const agentPort = Number(process.env.BROWSER_ENROLLMENT_AGENT_PORT);

if (
  !agentsDir ||
  !databaseUrl ||
  !webOrigin ||
  !Number.isInteger(cloudPort) ||
  !Number.isInteger(agentPort)
) {
  throw new Error(
    "AGENTS_DIR, BROWSER_ENROLLMENT_E2E_DATABASE_URL (or DATABASE_URL), " +
      "BROWSER_ENROLLMENT_WEB_ORIGIN, BROWSER_ENROLLMENT_CLOUD_PORT and " +
      "BROWSER_ENROLLMENT_AGENT_PORT are required",
  );
}

let databaseName = "";
try {
  databaseName = decodeURIComponent(new URL(databaseUrl).pathname.replace(/^\/+/, ""));
} catch {
  throw new Error("The disposable database URL is invalid");
}
if (
  !databaseName ||
  /kasitek_agent_server/i.test(databaseName) ||
  ["postgres", "template0", "template1"].includes(databaseName.toLowerCase())
) {
  throw new Error(
    "Refusing to reset a non-disposable database; provide an isolated test database",
  );
}

const cloudApiRoot = join(fileURLToPath(new URL("../../../../../", import.meta.url)), "products/cloud/api");
const resolvedAgentsDir = resolve(agentsDir);
const fromCloud = (relative: string) =>
  import(pathToFileURL(join(cloudApiRoot, relative)).href);
const fromAgents = (relative: string) =>
  import(pathToFileURL(join(resolvedAgentsDir, relative)).href);

const { buildCloudApp } = await fromCloud("src/app.ts");
const { loadCloudConfig } = await fromCloud("src/config.ts");
const { createCloudStore } = await fromCloud("src/store/index.ts");
const { buildApp } = await fromAgents("apps/api/src/app.ts");
const { createDatabase, migrate, resetDatabase } = await fromAgents("packages/db/src/db.ts");
const { seedIdentity } = await fromAgents("packages/core/src/auth.ts");
const { createScriptedModelAdapter } = await fromAgents(
  "node_modules/@kasitek/runtime/dist/index.js",
);

const cloudOrigin = `http://127.0.0.1:${cloudPort}`;
const agentOrigin = `http://127.0.0.1:${agentPort}`;
const cloudSessionSecret = "browser-enrollment-cloud-session-secret-0123456789";
const cloudOryIssuer = "https://identity.browser-enrollment.test";
const sessionEmail = "owner@browser-enrollment.test";
const sessionSubject = "browser-enrollment-owner";

const cloudConfig = loadCloudConfig({
  NODE_ENV: "test",
  CLOUD_STORE: "memory",
  HOST: "127.0.0.1",
  PORT: String(cloudPort),
  CLOUD_FRONTEND_URL: webOrigin,
  CLOUD_PUBLIC_URL: cloudOrigin,
  CLOUD_SESSION_SECRET: cloudSessionSecret,
  CLOUD_SECRET_KEY: "b".repeat(64),
  CLOUD_ORY_ISSUER: cloudOryIssuer,
  CLOUD_ORY_CLIENT_ID: "browser-enrollment-client",
  CLOUD_ORY_CLIENT_SECRET: "browser-enrollment-client-secret",
  CLOUD_ORY_REDIRECT_URI: `${webOrigin}/api/auth/callback`,
  CLOUD_INFERENCE_ENABLED: "false",
});

const cloudStore = await createCloudStore(cloudConfig);
const cloudApp = await buildCloudApp({ config: cloudConfig, store: cloudStore });

const db = createDatabase(databaseUrl, 4);
await migrate(db);
await resetDatabase(db);

const agentAdminKey = "browser-enrollment-agent-admin-key";
const agentTenantId = "tenant-browser-enrollment-e2e";
const agentPrincipalId = "principal-browser-enrollment-e2e";
await seedIdentity(db, {
  tenantId: agentTenantId,
  tenantName: "Browser Enrollment E2E",
  principalId: agentPrincipalId,
  principalName: "Browser Enrollment API Administrator",
  role: "admin",
  grants: ["*"],
  apiKey: agentAdminKey,
});

const agentConfig = {
  port: agentPort,
  databaseUrl,
  apiKey: agentAdminKey,
  tenantId: agentTenantId,
  principalId: agentPrincipalId,
  tenantName: "Browser Enrollment E2E",
  principalName: "Browser Enrollment API Administrator",
  role: "admin" as const,
  executionMode: "inline" as const,
  model: { mode: "deterministic" as const, apiKey: "", model: "scripted" },
  workerId: "browser-enrollment-e2e",
  rateLimitPerMinute: 100_000,
  rateLimitStore: "memory" as const,
  maxConcurrentRequests: 200,
  maxRequestsPerSocket: 1_000,
  requestTimeoutMs: 30_000,
  dbPoolMax: 4,
  registrationMode: "setup" as const,
  secretsKey: "browser-enrollment-secrets-key-0123456789",
  ui: {
    sessionSecret: "browser-enrollment-ui-session-secret-0123456789",
    sessionTtlSeconds: 28_800,
    secureCookies: false,
  },
  corsAllowedOrigins: [webOrigin],
  publicBaseUrl: agentOrigin,
};

const agentApp = buildApp({
  db,
  config: agentConfig as never,
  modelFactory: () =>
    createScriptedModelAdapter([{ content: "Ready" }]),
});

const seededAgentName = "Enrollment Browser Agent";
const seeded = await agentApp.inject({
  method: "POST",
  url: "/v1/workspace/agents",
  headers: { authorization: `Bearer ${agentAdminKey}` },
  payload: {
    name: seededAgentName,
    config: {
      instructions: "Connected through browser enrollment approval.",
      model: { model: "scripted" },
    },
  },
});
if (seeded.statusCode !== 201) {
  throw new Error(`Agent seed failed with HTTP ${seeded.statusCode}`);
}

await cloudApp.listen({ port: cloudPort, host: "127.0.0.1" });
await agentApp.listen({ port: agentPort, host: "127.0.0.1" });

const sessionPayload = {
  iss: cloudOryIssuer,
  sub: sessionSubject,
  email: sessionEmail,
  name: "Browser Enrollment Owner",
  exp: Math.floor(Date.now() / 1000) + 60 * 60,
};
const encodedSession = Buffer.from(JSON.stringify(sessionPayload), "utf8").toString("base64url");
const sessionSignature = createHmac("sha256", cloudSessionSecret)
  .update(encodedSession)
  .digest("base64url");
const cloudSessionCookie = `v1.${encodedSession}.${sessionSignature}`;

console.log(
  `BROWSER_ENROLLMENT_FIXTURE_READY ${JSON.stringify({
    cloudOrigin,
    cloudIssuer: cloudOrigin,
    agentOrigin,
    agentAdminKey,
    seededAgentName,
    cloudSessionCookie,
  })}`,
);

const close = async () => {
  await agentApp.close().catch(() => undefined);
  await cloudApp.close().catch(() => undefined);
  await cloudStore.close().catch(() => undefined);
  await db.pool.end().catch(() => undefined);
  process.exit(0);
};
process.on("SIGTERM", () => void close());
process.on("SIGINT", () => void close());
