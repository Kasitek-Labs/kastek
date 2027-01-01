import type { FastifyReply, FastifyRequest } from "fastify";
import type { CoreContext } from "../context.js";
import { ApiError } from "../error.js";
import { CONSOLE_SESSION_PREFIX, extractUser, sha256 } from "../identity/session.js";

export interface ConsoleOryIdentity {
  issuer: string;
  subject: string;
}

export interface AgencyPartnerContext {
  id: string;
  name: string;
  slug: string;
  logo: null;
  ownerId: null;
  reportingTimezone: "UTC";
  createdAt: null;
  updatedAt: null;
  role: "OWNER" | "ADMIN" | "MEMBER";
  kind: "agency_partner";
  product: "agency";
}

function bridgeConfig(context: CoreContext): { url: string; token: string } | null {
  const url = context.config.agencyApiUrl;
  const token = context.config.agencyServiceToken;
  if (!url || !token) return null;
  return { url, token };
}

/**
 * Resolve the Ory issuer/subject from the actual Console session. This never
 * looks up an identity by email or accepts a browser-supplied subject.
 */
export async function consoleOryIdentity(
  request: FastifyRequest,
  context: CoreContext,
  userId: string,
): Promise<ConsoleOryIdentity | null> {
  const header = request.headers.authorization;
  if (typeof header !== "string") return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  const token = match?.[1]?.trim();
  if (!token) return null;
  const row = await context.pool.query<{ refreshToken: string }>(
    `SELECT "refreshToken" FROM "Session"
      WHERE "sessionToken"=$1 AND "userId"=$2 AND expires>NOW()
      LIMIT 1`,
    [sha256(token), userId],
  );
  const refreshToken = row.rows[0]?.refreshToken;
  if (
    typeof refreshToken !== "string" ||
    !refreshToken.startsWith(CONSOLE_SESSION_PREFIX)
  ) {
    return null;
  }
  const subject = refreshToken.slice(CONSOLE_SESSION_PREFIX.length).trim();
  const issuer = context.config.env.OIDC_ISSUER_URL?.trim().replace(/\/$/, "");
  if (!subject || subject.length > 255 || !issuer) return null;
  return { issuer, subject };
}

function identityHeader(identity: ConsoleOryIdentity): string {
  return Buffer.from(JSON.stringify(identity), "utf8").toString("base64url");
}

export async function listAgencyPartnerContexts(
  request: FastifyRequest,
  context: CoreContext,
  userId: string,
): Promise<AgencyPartnerContext[]> {
  const bridge = bridgeConfig(context);
  if (!bridge) return [];
  const identity = await consoleOryIdentity(request, context, userId);
  if (!identity) return [];
  let response: Response;
  try {
    response = await fetch(`${bridge.url}/internal/console/partner-contexts`, {
      method: "GET",
      headers: {
        accept: "application/json",
        authorization: `Bearer ${bridge.token}`,
        "x-kasitek-console-identity": identityHeader(identity),
      },
      signal: AbortSignal.timeout(5000),
    });
  } catch {
    throw new ApiError(
      503,
      "service_unavailable",
      "Agency partner billing is unavailable",
    );
  }
  if (!response.ok) {
    throw new ApiError(
      response.status === 503 ? 503 : 403,
      response.status === 503 ? "service_unavailable" : "forbidden",
      response.status === 503
        ? "Agency partner billing is unavailable"
        : "Agency partner access could not be verified",
    );
  }
  const body = (await response.json().catch(() => null)) as
    | { contexts?: Array<Record<string, unknown>> }
    | null;
  if (!body || !Array.isArray(body.contexts)) {
    throw new ApiError(
      503,
      "service_unavailable",
      "Agency partner billing returned an invalid response",
    );
  }
  const contexts: AgencyPartnerContext[] = [];
  for (const entry of body.contexts) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const id = typeof entry.id === "string" ? entry.id.trim() : "";
    if (!/^agency_partner:[A-Za-z0-9_-]{1,120}$/.test(id)) continue;
    const name =
      typeof entry.name === "string" && entry.name.trim()
        ? entry.name.trim().slice(0, 200)
        : "Vessel partner";
    if (
      entry.role !== "OWNER" &&
      entry.role !== "ADMIN" &&
      entry.role !== "MEMBER"
    ) {
      continue;
    }
    const role = entry.role;
    contexts.push({
      id,
      name,
      slug: id,
      logo: null,
      ownerId: null,
      reportingTimezone: "UTC",
      createdAt: null,
      updatedAt: null,
      role,
      kind: "agency_partner",
      product: "agency",
    });
  }
  return contexts;
}

export async function proxyAgencyPartnerBilling(
  request: FastifyRequest,
  reply: FastifyReply,
  context: CoreContext,
  orgId: string,
): Promise<void> {
  const bridge = bridgeConfig(context);
  if (!bridge) {
    throw new ApiError(403, "forbidden", "Organization access denied");
  }
  const user = await extractUser(request, context);
  const identity = await consoleOryIdentity(request, context, user.id);
  if (!identity) {
    throw new ApiError(403, "forbidden", "Organization access denied");
  }
  const path = request.url.split("?")[0] ?? "";
  if (!path.startsWith("/api/billing/")) {
    throw new ApiError(403, "forbidden", "Organization access denied");
  }
  const method = request.method.toUpperCase();
  const headers: Record<string, string> = {
    accept: "application/json",
    authorization: `Bearer ${bridge.token}`,
    "x-kasitek-console-identity": identityHeader(identity),
    "x-kasitek-console-context": orgId,
  };
  let body: string | undefined;
  if (!["GET", "HEAD"].includes(method) && request.body !== undefined && request.body !== null) {
    body = JSON.stringify(request.body);
    headers["content-type"] = "application/json";
  }
  let response: Response;
  try {
    response = await fetch(`${bridge.url}/internal/console${request.url}`, {
      method,
      headers,
      body,
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new ApiError(
      503,
      "service_unavailable",
      "Agency partner billing is unavailable",
    );
  }
  if (response.status === 401) {
    throw new ApiError(
      503,
      "service_unavailable",
      "Agency partner billing is unavailable",
    );
  }
  const contentType = response.headers.get("content-type") ?? "";
  if (contentType.includes("application/pdf")) {
    const bytes = Buffer.from(await response.arrayBuffer());
    reply
      .code(response.status)
      .header("content-type", "application/pdf")
      .header("cache-control", "no-store");
    const disposition = response.headers.get("content-disposition");
    if (disposition) reply.header("content-disposition", disposition);
    return reply.send(bytes);
  }
  const text = await response.text();
  if (!text) return reply.code(response.status).send();
  try {
    const parsed = JSON.parse(text) as unknown;
    return reply.code(response.status).send(parsed);
  } catch {
    return reply
      .code(response.status)
      .type(contentType || "text/plain; charset=utf-8")
      .send(text);
  }
}
