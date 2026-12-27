import { createHash, createSign, generateKeyPairSync, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer, type Server } from "node:https";
import { join } from "node:path";
import type { AddressInfo } from "node:net";

export const ORY_TEST_CERT_DIR = process.env.SPECTRA_ORY_TEST_CERT_DIR || "/tmp/opencode/spectra-ory-test/certs";
export const ORY_TEST_PORT = 4443;
export const ORY_TEST_ISSUER = `https://127.0.0.1:${ORY_TEST_PORT}/ory`;
export const ORY_TEST_CORE_URL = `https://127.0.0.1:${ORY_TEST_PORT}/core`;
export const ORY_TEST_CLIENT_ID = "spectra-browser";
export const ORY_TEST_CLIENT_SECRET = "spectra-browser-secret";
export const ORY_TEST_CORE_TOKEN = "browser-core-service-token";

export interface BrowserIdentity {
  sub: string;
  email: string;
  name: string;
}

export interface OryStubScenario {
  user: BrowserIdentity;
  orgsBySubject: Record<string, Array<Record<string, unknown>>>;
  cancelNext: boolean;
  expireIdToken: boolean;
  coreFailure: boolean;
  tokenRequests: number;
  authorizeRequests: number;
}

export interface OryBrowserStub {
  scenario: OryStubScenario;
  close(): Promise<void>;
}

export async function startOryBrowserStub(): Promise<OryBrowserStub> {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: "jwk" }), kid: "browser-key", alg: "RS256", use: "sig" };
  const codes = new Map<
    string,
    { nonce: string; challenge: string; redirectUri: string; clientId: string; user: BrowserIdentity }
  >();
  const scenario: OryStubScenario = {
    user: { sub: "ory-browser-alice", email: "alice.browser@example.com", name: "Alice Browser" },
    orgsBySubject: {
      "ory-browser-alice": [
        {
          id: "org-browser-acme",
          name: "Acme Browser Org",
          role: "owner",
          entitlements: { spectra: { enabled: true, role: "editor", limits: { maxCasesPerRun: 9, maxCostUsd: 5 } } },
        },
        {
          id: "org-browser-disabled",
          name: "Disabled Browser Org",
          role: "owner",
          entitlements: { spectra: { enabled: false } },
        },
      ],
    },
    cancelNext: false,
    expireIdToken: false,
    coreFailure: false,
    tokenRequests: 0,
    authorizeRequests: 0,
  };

  const signToken = (claims: Record<string, unknown>) => {
    const header = Buffer.from(JSON.stringify({ alg: "RS256", kid: "browser-key", typ: "JWT" })).toString("base64url");
    const payload = Buffer.from(JSON.stringify(claims)).toString("base64url");
    const signer = createSign("RSA-SHA256");
    signer.update(`${header}.${payload}`);
    signer.end();
    return `${header}.${payload}.${signer.sign(privateKey).toString("base64url")}`;
  };

  const readBody = (request: import("node:http").IncomingMessage): Promise<string> =>
    new Promise((resolve) => {
      let body = "";
      request.on("data", (chunk) => {
        body += chunk.toString();
      });
      request.on("end", () => resolve(body));
    });

  const server: Server = createServer(
    {
      cert: readFileSync(join(ORY_TEST_CERT_DIR, "cert.pem")),
      key: readFileSync(join(ORY_TEST_CERT_DIR, "key.pem")),
    },
    async (request, response) => {
      const url = new URL(request.url ?? "/", ORY_TEST_ISSUER);
      const sendJson = (status: number, payload: unknown) => {
        response.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
        response.end(JSON.stringify(payload));
      };
      if (url.pathname === "/__test/scenario" && request.method === "POST") {
        try {
          const raw = await readBody(request);
          const update = JSON.parse(raw) as Partial<OryStubScenario> & { user?: Partial<BrowserIdentity> };
          if (update.user) {
            scenario.user = {
              sub: typeof update.user.sub === "string" ? update.user.sub : scenario.user.sub,
              email: typeof update.user.email === "string" ? update.user.email : scenario.user.email,
              name: typeof update.user.name === "string" ? update.user.name : scenario.user.name,
            };
          }
          if (typeof update.cancelNext === "boolean") scenario.cancelNext = update.cancelNext;
          if (typeof update.expireIdToken === "boolean") scenario.expireIdToken = update.expireIdToken;
          if (typeof update.coreFailure === "boolean") scenario.coreFailure = update.coreFailure;
          if (update.orgsBySubject && typeof update.orgsBySubject === "object") {
            scenario.orgsBySubject = update.orgsBySubject as Record<string, Array<Record<string, unknown>>>;
          }
          return sendJson(200, { ok: true });
        } catch (error) {
          return sendJson(400, { error: error instanceof Error ? error.message : "invalid scenario update" });
        }
      }
      if (url.pathname === "/__test/ping") {
        return sendJson(200, { ok: true });
      }
      if (url.pathname === "/ory/.well-known/openid-configuration") {
        return sendJson(200, {
          issuer: ORY_TEST_ISSUER,
          authorization_endpoint: `${ORY_TEST_ISSUER}/oauth2/auth`,
          token_endpoint: `${ORY_TEST_ISSUER}/oauth2/token`,
          jwks_uri: `${ORY_TEST_ISSUER}/.well-known/jwks.json`,
          end_session_endpoint: `${ORY_TEST_ISSUER}/oauth2/logout`,
          response_types_supported: ["code"],
          subject_types_supported: ["public"],
          id_token_signing_alg_values_supported: ["RS256"],
          scopes_supported: ["openid", "profile", "email"],
        });
      }
      if (url.pathname === "/ory/.well-known/jwks.json") return sendJson(200, { keys: [jwk] });
      if (url.pathname === "/ory/oauth2/auth" && request.method === "GET") {
        scenario.authorizeRequests += 1;
        const clientId = url.searchParams.get("client_id") ?? "";
        const redirectUri = url.searchParams.get("redirect_uri") ?? "";
        const state = url.searchParams.get("state") ?? "";
        const nonce = url.searchParams.get("nonce") ?? "";
        const challenge = url.searchParams.get("code_challenge") ?? "";
        const redirect = (() => {
          try {
            return new URL(redirectUri);
          } catch {
            return null;
          }
        })();
        const configuredOrigin = (() => {
          try {
            return process.env.SPECTRA_TEST_WEB_ORIGIN
              ? new URL(process.env.SPECTRA_TEST_WEB_ORIGIN).origin
              : null;
          } catch {
            return null;
          }
        })();
        const allowedRedirectOrigins = new Set([
          "https://127.0.0.1:3180",
          "http://127.0.0.1:3180",
          "https://localhost:3180",
          "http://localhost:3180",
          ...(configuredOrigin ? [configuredOrigin] : []),
        ]);
        if (
          clientId !== ORY_TEST_CLIENT_ID ||
          url.searchParams.get("response_type") !== "code" ||
          url.searchParams.get("code_challenge_method") !== "S256" ||
          !redirect ||
          !allowedRedirectOrigins.has(redirect.origin) ||
          redirect.pathname !== "/api/auth/callback" ||
          !state ||
          !nonce ||
          !challenge
        ) {
          return sendJson(400, { error: "invalid_request" });
        }
        const target = redirect;
        if (scenario.cancelNext) {
          scenario.cancelNext = false;
          target.searchParams.set("error", "access_denied");
          target.searchParams.set("state", state);
          response.writeHead(302, { location: target.toString(), "cache-control": "no-store" });
          response.end();
          return;
        }
        const code = `ory-code-${randomBytes(12).toString("hex")}`;
        codes.set(code, { nonce, challenge, redirectUri, clientId, user: { ...scenario.user } });
        target.searchParams.set("code", code);
        target.searchParams.set("state", state);
        response.writeHead(302, { location: target.toString(), "cache-control": "no-store" });
        response.end();
        return;
      }
      if (url.pathname === "/ory/oauth2/token" && request.method === "POST") {
        scenario.tokenRequests += 1;
        const form = new URLSearchParams(await readBody(request));
        const code = form.get("code") ?? "";
        const context = codes.get(code);
        if (!context) return sendJson(400, { error: "invalid_grant" });
        codes.delete(code);
        if (
          form.get("grant_type") !== "authorization_code" ||
          form.get("client_id") !== ORY_TEST_CLIENT_ID ||
          form.get("client_secret") !== ORY_TEST_CLIENT_SECRET ||
          form.get("redirect_uri") !== context.redirectUri
        ) {
          return sendJson(400, { error: "invalid_client" });
        }
        const verifier = form.get("code_verifier") ?? "";
        if (createHash("sha256").update(verifier).digest("base64url") !== context.challenge) {
          return sendJson(400, { error: "invalid_grant", error_description: "PKCE verification failed" });
        }
        const now = Math.floor(Date.now() / 1000);
        const idToken = signToken({
          iss: ORY_TEST_ISSUER,
          aud: [context.clientId, "other-audience"],
          sub: context.user.sub,
          email: context.user.email,
          name: context.user.name,
          exp: now + (scenario.expireIdToken ? -90 : 300),
          iat: now,
          nonce: context.nonce,
        });
        return sendJson(200, {
          id_token: idToken,
          access_token: `ory-browser-access-${context.user.sub}`,
          token_type: "Bearer",
          expires_in: 300,
          scope: "openid profile email",
        });
      }
      if (url.pathname.startsWith("/core/v1/identities/")) {
        if (request.headers.authorization !== `Bearer ${ORY_TEST_CORE_TOKEN}`) return sendJson(401, { error: "unauthorized" });
        if (scenario.coreFailure) return sendJson(500, { error: "core unavailable" });
        const rest = url.pathname.slice("/core/v1/identities/".length);
        const [encodedIssuer, encodedSubject] = rest.split("/organisations")[0]!.split("/");
        if (decodeURIComponent(encodedIssuer ?? "") !== ORY_TEST_ISSUER) return sendJson(404, { error: "identity not found" });
        const subject = decodeURIComponent(encodedSubject ?? "");
        return sendJson(200, { organisations: scenario.orgsBySubject[subject] ?? [] });
      }
      return sendJson(404, { error: "not_found" });
    },
  );
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(ORY_TEST_PORT, "127.0.0.1", () => resolve());
  });
  const address = server.address() as AddressInfo;
  if (address.port !== ORY_TEST_PORT) throw new Error(`Ory browser stub bound unexpectedly to ${address.port}`);
  return {
    scenario,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}
