import { Readable } from "node:stream";
import type { FastifyInstance } from "fastify";
import type { CloudConfig } from "../config.js";
import type { CloudStore } from "../store/types.js";
import type { PrincipalResolver } from "../accounts/session.js";
import { requireWorkspace } from "../accounts/session.js";
import { CloudHttpError } from "../http/errors.js";
import { NotFoundError } from "../store/errors.js";
import { hostVisibleTo, requestDeviceId } from "./routes.js";
import { validateEndpointForRouting, type FetchLike } from "./verify.js";
import type { CloudTokenAuthority } from "../pairing/tokens.js";
import type { CloudBillingClient } from "../billing/client.js";
import { agentServerRequest, liveWorkspace, requireActivePairedHost } from "../pairing/delegation.js";

const FORWARD_REQUEST_HEADERS = [
  "content-type",
  "accept",
  "prefer",
  "x-project-id",
  "x-environment-id",
  "x-workspace-tenant-id",
  "if-match",
  "idempotency-key",
  "last-event-id",
  "range",
] as const;

const FORWARD_RESPONSE_HEADERS = [
  "content-type",
  "content-disposition",
  "cache-control",
  "retry-after",
  "etag",
  "x-request-id",
] as const;

function rejectUnsafePath(rest: string): void {
  let decoded: string;
  try {
    decoded = decodeURIComponent(rest);
  } catch {
    throw new CloudHttpError(400, "INVALID_PATH", "Malformed upstream path");
  }
  if (decoded.includes("..") || decoded.includes("\\") || decoded.includes("\0") || decoded.startsWith("/")) {
    throw new CloudHttpError(400, "INVALID_PATH", "Unsupported upstream path");
  }
}

interface ProxyTarget {
  path: string;
  search: string;
}

export function resolveUpstreamTarget(rest: string, search: string, searchParams: URLSearchParams): ProxyTarget {
  const clean = rest.replace(/^\/+/, "");
  rejectUnsafePath(clean);
  if (clean.startsWith("ui/api/v1/")) {
    return { path: clean.slice("ui/api/".length), search };
  }
  if (clean === "ui/run-events/stream") {
    const runId = searchParams.get("runId");
    if (!runId) throw new CloudHttpError(400, "INVALID_RUN", "runId is required");
    const view = searchParams.get("view");
    return {
      path: `v1/runs/${encodeURIComponent(runId)}/events/stream`,
      search: view === "activity" ? "?view=activity" : "",
    };
  }
  const timeline = /^ui\/run-timelines\/([^/]+)\/stream$/.exec(clean);
  if (timeline?.[1]) {
    return { path: `v1/run-timelines/${timeline[1]}/stream`, search };
  }
  const evaluation = /^ui\/evaluations\/runs\/([^/]+)\/events\/stream$/.exec(clean);
  if (evaluation?.[1]) {
    return { path: `v1/evaluations/runs/${evaluation[1]}/events/stream`, search };
  }
  if (clean === "ui/activity/stream") {
    return { path: "v1/activity/stream", search };
  }
  if (clean.startsWith("v1/")) {
    return { path: clean, search };
  }
  throw new CloudHttpError(404, "UNSUPPORTED_HOST_PATH", "Unsupported Agent Server path");
}

export function registerHostProxyRoutes(
  app: FastifyInstance,
  options: {
    config: CloudConfig;
    store: CloudStore;
    principalFor: PrincipalResolver;
    fetchImpl: FetchLike;
    tokens: CloudTokenAuthority;
    billing?: CloudBillingClient | null;
  },
): void {
  const { config, store, principalFor, fetchImpl, tokens, billing } = options;

  app.all("/api/v1/workspaces/:workspaceId/hosts/:hostId/server/*", async (request, reply) => {
    const account = await principalFor(request);
    const { workspaceId, hostId } = request.params as { workspaceId: string; hostId: string };
    const workspace = await liveWorkspace(store, account.id, workspaceId);
    const host = await store.getHost(workspaceId, hostId);
    if (!host || !hostVisibleTo(host, account.id, requestDeviceId(request))) {
      throw new NotFoundError(`Host ${hostId} was not found`);
    }
    if (!host.endpointUrl) throw new CloudHttpError(409, "HOST_NOT_CONNECTABLE", "Host has no endpoint URL");
    if (host.routingMode !== "proxy") {
      throw new CloudHttpError(409, "HOST_DIRECT_ONLY", "This connection uses browser-direct transport and cannot be proxied");
    }
    requireActivePairedHost(host);
    try {
      validateEndpointForRouting(host.endpointUrl, "proxy");
    } catch (error) {
      throw new CloudHttpError(
        409,
        "INVALID_HOST_CONFIG",
        error instanceof Error ? error.message : "Invalid routing configuration",
      );
    }

    const rawUrl = request.raw.url ?? request.url;
    const prefix = `/api/v1/workspaces/${workspaceId}/hosts/${hostId}/server/`;
    const markerIndex = rawUrl.indexOf(prefix);
    if (markerIndex < 0) throw new CloudHttpError(400, "INVALID_PATH", "Unsupported proxy path");
    const tail = rawUrl.slice(markerIndex + prefix.length);
    const queryIndex = tail.indexOf("?");
    const rest = queryIndex >= 0 ? tail.slice(0, queryIndex) : tail;
    const search = queryIndex >= 0 ? tail.slice(queryIndex) : "";
    const searchParams = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
    const target = resolveUpstreamTarget(rest, search, searchParams);

    const base = new URL(host.endpointUrl);
    if (base.protocol !== "http:" && base.protocol !== "https:") {
      throw new CloudHttpError(400, "INVALID_HOST_URL", "Host URL must use http or https");
    }
    const basePath = base.pathname.replace(/\/+$/, "");
    const targetUrl = new URL(base.toString());
    targetUrl.pathname = `${basePath}/${target.path.replace(/^\/+/, "")}`;
    targetUrl.search = target.search;

    const headers = new Headers();
    for (const name of FORWARD_REQUEST_HEADERS) {
      const value = request.headers[name];
      if (typeof value === "string" && value) headers.set(name, value);
    }

    const method = request.method.toUpperCase();
    const hasBody = !["GET", "HEAD"].includes(method) && request.body !== undefined && request.body !== null;
    let body: BodyInit | undefined;
    if (hasBody) {
      const rawBody = request.body as unknown;
      if (typeof rawBody === "string") body = rawBody;
      else if (Buffer.isBuffer(rawBody)) body = new Uint8Array(rawBody) as unknown as BodyInit;
      else if (rawBody instanceof Uint8Array) body = rawBody as unknown as BodyInit;
      else body = JSON.stringify(rawBody);
    }

    const controller = new AbortController();
    const abort = () => controller.abort();
    request.raw.once("aborted", abort);
    reply.raw.once("close", () => {
      if (!reply.raw.writableEnded) abort();
    });

    const streaming = targetUrl.pathname.endsWith("/stream") || headers.get("accept")?.includes("text/event-stream");
    const signal = streaming
      ? controller.signal
      : AbortSignal.any([controller.signal, AbortSignal.timeout(30_000)]);

    let upstream: Response;
    try {
      // Every proxied request is issued under the signed-in account's own
      // short-lived, sender-constrained (DPoP) delegated token. The control
      // plane never stores or uses a shared Agent Server key.
      const result = await agentServerRequest(fetchImpl, tokens, store, {
        account,
        workspaceId: workspace.id,
        host,
        method,
        url: targetUrl.toString(),
        headers,
        ...(body !== undefined ? { body } : {}),
        signal,
        redirect: "error",
        config,
        billing,
      });
      upstream = result.response;
    } catch (error) {
      if (reply.sent) return;
      if (controller.signal.aborted) throw new CloudHttpError(499, "REQUEST_ABORTED", "Request was aborted");
      throw new CloudHttpError(
        502,
        "HOST_UNREACHABLE",
        error instanceof Error ? error.message : "Could not reach Agent Server",
      );
    }

    reply.code(upstream.status);
    for (const name of FORWARD_RESPONSE_HEADERS) {
      const value = upstream.headers.get(name);
      if (value) reply.header(name, value);
    }
    if (streaming) reply.header("x-accel-buffering", "no");
    if (!upstream.body || method === "HEAD") {
      return reply.send();
    }
    const stream = Readable.fromWeb(upstream.body as Parameters<typeof Readable.fromWeb>[0]);
    return reply.send(stream);
  });
}
