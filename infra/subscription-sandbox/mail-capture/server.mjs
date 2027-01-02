#!/usr/bin/env node
/**
 * Local mail capture bridge for the subscription sandbox.
 *
 * - Accepts Resend-shaped requests at POST /emails (Growth identity email).
 * - Accepts Mailpit-shaped requests at POST /api/v1/send (application mail).
 * - Accepts Ory Kratos HTTP courier requests at POST /internal/identity/email.
 * - Proxies read-only/clear inbox calls under /api/v1/* to Mailpit.
 * - Refuses any recipient outside the configured test allowlist.
 *
 * Environment:
 *   MAIL_BRIDGE_HOST          default 127.0.0.1
 *   MAIL_BRIDGE_PORT          default 4500
 *   MAILPIT_URL               default http://127.0.0.1:8025
 *   MAIL_ALLOWED_DOMAINS      comma-separated, default kasitek.test,example.test,local.test
 *   MAIL_ALLOWED_RECIPIENTS   comma-separated exact addresses
 *   IDENTITY_EMAIL_SECRET     default development-identity-email-secret (matches kratos.yml)
 */
import http from "node:http";
import { timingSafeEqual } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const DEFAULT_ALLOWED_DOMAINS = ["kasitek.test", "example.test", "local.test"];

function positiveInteger(value, fallback) {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function parseList(value) {
  return String(value ?? "")
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
}

export function recipientAllowed(recipient, options) {
  const email = String(recipient ?? "").trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return false;
  if (options.allowedRecipients.has(email)) return true;
  const domain = email.slice(email.lastIndexOf("@") + 1);
  for (const allowed of options.allowedDomains) {
    if (domain === allowed || domain.endsWith(`.${allowed}`)) return true;
  }
  return false;
}

function parseAddress(value) {
  const raw = String(value ?? "").trim();
  const match = /^(.*)<([^<>]+)>$/.exec(raw);
  if (match) {
    return {
      Email: match[2].trim(),
      ...(match[1].trim() ? { Name: match[1].trim() } : {}),
    };
  }
  return { Email: raw };
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function textValue(value) {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export function renderIdentityEmail(payload) {
  const data = payload.template_data && typeof payload.template_data === "object"
    ? payload.template_data
    : {};
  const code =
    textValue(data.recovery_code) ??
    textValue(data.verification_code) ??
    textValue(data.code);
  const url = textValue(data.recovery_url) ?? textValue(data.verification_url);
  const title =
    payload.template_type === "recovery"
      ? "Reset your password"
      : payload.template_type === "verification" || payload.template_type === "registration_code"
        ? "Verify your email"
        : "Confirm your email";
  const subject = textValue(payload.subject) ?? title;
  const body = textValue(payload.body) ?? title;
  const providedHtml = textValue(payload.html_body);
  const action = code
    ? `<div style="border:1px solid #e4e2dc;border-radius:8px;padding:16px;text-align:center;font-size:24px;letter-spacing:.22em;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;color:#1c1c1a">${escapeHtml(code)}</div>`
    : url
      ? `<a href="${escapeHtml(url)}" style="display:inline-block;background:#1c1c1a;color:#f7f6f3;text-decoration:none;padding:12px 18px;border-radius:8px;font-size:14px">${escapeHtml(title)}</a>`
      : "";
  const html = providedHtml ??
    `<!doctype html><html><body style="margin:0;background:#f7f6f3;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;color:#1c1c1a"><div style="max-width:520px;margin:0 auto;padding:40px 24px"><div style="font-size:12px;letter-spacing:.12em;text-transform:uppercase;color:#6b6b66">KasiTek</div><h1 style="font-size:22px;font-weight:600;line-height:1.3;margin:18px 0 10px">${escapeHtml(title)}</h1><p style="font-size:15px;line-height:1.6;color:#3a3a36;margin:0 0 20px">${escapeHtml(body)}</p>${action}<p style="font-size:13px;line-height:1.6;color:#6b6b66;margin:22px 0 0">This link or code expires. If you did not request it, ignore this email.</p></div></body></html>`;
  return { subject, text: body, html };
}

async function readJson(request, maxBytes = 1_000_000) {
  const chunks = [];
  let total = 0;
  for await (const chunk of request) {
    total += chunk.length;
    if (total > maxBytes) throw Object.assign(new Error("Body too large"), { status: 413 });
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
  } catch {
    throw Object.assign(new Error("Invalid JSON"), { status: 400 });
  }
}

function sendJson(response, status, body) {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify(body));
}

function secretMatches(provided, expected) {
  if (typeof provided !== "string" || !expected) return false;
  const left = Buffer.from(provided);
  const right = Buffer.from(expected);
  return left.length === right.length && timingSafeEqual(left, right);
}

async function forwardToMailpit(options, payload) {
  const response = await fetch(`${options.mailpitUrl}/api/v1/send`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(options.timeoutMs),
  });
  const body = await response.text();
  return { status: response.status, body };
}

export function createMailBridgeServer(environment = process.env) {
  const options = {
    mailpitUrl: (environment.MAILPIT_URL ?? "http://127.0.0.1:8025").replace(/\/+$/, ""),
    allowedDomains: new Set(
      parseList(environment.MAIL_ALLOWED_DOMAINS).length
        ? parseList(environment.MAIL_ALLOWED_DOMAINS)
        : DEFAULT_ALLOWED_DOMAINS,
    ),
    allowedRecipients: new Set(parseList(environment.MAIL_ALLOWED_RECIPIENTS)),
    identityEmailSecret:
      environment.IDENTITY_EMAIL_SECRET ?? "development-identity-email-secret",
    timeoutMs: Number(environment.MAIL_BRIDGE_TIMEOUT_MS ?? 5000),
    dedupFile:
      environment.MAIL_BRIDGE_DEDUP_FILE?.trim() ||
      join(tmpdir(), "kasitek-mail-capture-dedup.json"),
    dedupTtlMs: positiveInteger(environment.MAIL_BRIDGE_DEDUP_TTL_MS, 86_400_000),
    dedupMaxEntries: positiveInteger(environment.MAIL_BRIDGE_DEDUP_MAX_ENTRIES, 1000),
  };

  // Resend-shaped accepted deliveries are deduplicated by Idempotency-Key.
  // The bounded map is persisted so an accepted delivery survives a bridge
  // restart and a retried billing attempt does not forward a second message.
  const dedup = new Map();
  const inFlight = new Map();
  const pruneDedup = (now = Date.now()) => {
    for (const [key, entry] of dedup) {
      if (entry.expiresAt <= now) dedup.delete(key);
    }
  };
  try {
    if (existsSync(options.dedupFile)) {
      const state = JSON.parse(readFileSync(options.dedupFile, "utf8"));
      const entries =
        state && typeof state === "object" && state.entries && typeof state.entries === "object"
          ? state.entries
          : {};
      for (const [key, value] of Object.entries(entries)) {
        if (!key || key.length > 256) continue;
        const id = typeof value?.id === "string" ? value.id : null;
        const expiresAt = Number(value?.expiresAt);
        if (!id || !Number.isFinite(expiresAt)) continue;
        dedup.set(key, { id, expiresAt });
      }
      pruneDedup();
    }
  } catch {
    // Ignore an unreadable state file; delivery still works with in-memory dedup.
  }
  const persistDedup = () => {
    try {
      mkdirSync(dirname(options.dedupFile), { recursive: true });
      const temp = `${options.dedupFile}.${process.pid}.tmp`;
      writeFileSync(temp, JSON.stringify({ version: 1, entries: Object.fromEntries(dedup) }), {
        mode: 0o600,
      });
      renameSync(temp, options.dedupFile);
    } catch {
      // The delivery was already accepted; keep in-memory dedup for this process.
    }
  };
  const storeDedup = (key, id) => {
    const now = Date.now();
    pruneDedup(now);
    while (dedup.size >= options.dedupMaxEntries) {
      let oldestKey = null;
      let oldestExpiry = Infinity;
      for (const [entryKey, entry] of dedup) {
        if (entry.expiresAt < oldestExpiry) {
          oldestExpiry = entry.expiresAt;
          oldestKey = entryKey;
        }
      }
      if (!oldestKey) break;
      dedup.delete(oldestKey);
    }
    dedup.set(key, { id, expiresAt: now + options.dedupTtlMs });
    persistDedup();
  };

  const rejectRecipients = (recipients) => {
    const rejected = recipients.filter((recipient) => !recipientAllowed(recipient, options));
    return rejected.length > 0;
  };

  return http.createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    try {
      if (request.method === "GET" && url.pathname === "/health") {
        try {
          const upstream = await fetch(`${options.mailpitUrl}/api/v1/info`, {
            signal: AbortSignal.timeout(1000),
          });
          if (!upstream.ok) return sendJson(response, 503, { ok: false, mailpit: "unavailable" });
          return sendJson(response, 200, { ok: true, mailpit: "ok" });
        } catch {
          return sendJson(response, 503, { ok: false, mailpit: "unavailable" });
        }
      }

      if (request.method === "POST" && url.pathname === "/emails") {
        const body = await readJson(request);
        const rawTo = Array.isArray(body.to) ? body.to : body.to ? [body.to] : [];
        const to = rawTo.map((value) => parseAddress(value)).filter((item) => item.Email);
        if (!to.length) return sendJson(response, 400, { error: "Missing recipient" });
        if (rejectRecipients(to.map((item) => item.Email))) {
          return sendJson(response, 403, { error: "Recipient is not allowed in the test mail capture" });
        }
        const from = parseAddress(body.from ?? "KasiTek Sandbox <sandbox@kasitek.test>");
        const payload = {
          From: from,
          To: to,
          Subject: String(body.subject ?? ""),
          Text: String(body.text ?? ""),
          HTML: String(body.html ?? ""),
        };
        const rawKey = request.headers["idempotency-key"];
        const idempotencyKey =
          typeof rawKey === "string" && rawKey.trim() && rawKey.trim().length <= 256
            ? rawKey.trim()
            : null;
        if (idempotencyKey) {
          pruneDedup();
          const cached = dedup.get(idempotencyKey);
          if (cached) return sendJson(response, 200, { id: cached.id });
          let pending = inFlight.get(idempotencyKey);
          if (!pending) {
            pending = (async () => {
              try {
                const result = await forwardToMailpit(options, payload);
                if (result.status < 200 || result.status >= 300) return { ok: false };
                const id = `local-capture-${Date.now()}`;
                storeDedup(idempotencyKey, id);
                return { ok: true, id };
              } catch {
                return { ok: false };
              }
            })();
            inFlight.set(idempotencyKey, pending);
            void pending.finally(() => {
              if (inFlight.get(idempotencyKey) === pending) inFlight.delete(idempotencyKey);
            });
          }
          const result = await pending;
          if (!result.ok) return sendJson(response, 502, { error: "Mailpit delivery failed" });
          return sendJson(response, 200, { id: result.id });
        }
        const result = await forwardToMailpit(options, payload);
        if (result.status < 200 || result.status >= 300) {
          return sendJson(response, 502, { error: "Mailpit delivery failed" });
        }
        return sendJson(response, 200, { id: `local-capture-${Date.now()}` });
      }

      if (request.method === "POST" && url.pathname === "/api/v1/send") {
        const body = await readJson(request);
        const rawTo = Array.isArray(body.To) ? body.To : body.To ? [body.To] : [];
        const to = rawTo.map((value) =>
          typeof value === "string" ? parseAddress(value) : parseAddress(value?.Email ?? ""),
        ).filter((item) => item.Email);
        if (!to.length) return sendJson(response, 400, { error: "Missing recipient" });
        if (rejectRecipients(to.map((item) => item.Email))) {
          return sendJson(response, 403, { error: "Recipient is not allowed in the test mail capture" });
        }
        const result = await forwardToMailpit(options, { ...body, To: to });
        response.writeHead(result.status, { "content-type": "application/json" });
        response.end(result.body);
        return;
      }

      if (request.method === "POST" && url.pathname === "/internal/identity/email") {
        if (
          !secretMatches(
            request.headers["x-identity-email-secret"],
            options.identityEmailSecret,
          )
        ) {
          return sendJson(response, 401, { error: "Unauthorized" });
        }
        const body = await readJson(request);
        const recipient = String(body.recipient ?? "").trim();
        if (!recipient) return sendJson(response, 400, { error: "Missing recipient" });
        if (rejectRecipients([recipient])) {
          return sendJson(response, 403, { error: "Recipient is not allowed in the test mail capture" });
        }
        const rendered = renderIdentityEmail(body);
        const result = await forwardToMailpit(options, {
          From: { Email: "sandbox@kasitek.test", Name: "KasiTek Sandbox" },
          To: [{ Email: recipient }],
          Subject: rendered.subject,
          Text: rendered.text,
          HTML: rendered.html,
        });
        if (result.status < 200 || result.status >= 300) {
          return sendJson(response, 502, { error: "Mailpit delivery failed" });
        }
        return sendJson(response, 200, { ok: true });
      }

      if (
        (request.method === "GET" || request.method === "DELETE") &&
        (url.pathname === "/api/v1/messages" ||
          url.pathname.startsWith("/api/v1/messages/") ||
          url.pathname.startsWith("/api/v1/message/") ||
          url.pathname === "/api/v1/info")
      ) {
        const upstream = await fetch(`${options.mailpitUrl}${url.pathname}${url.search}`, {
          method: request.method,
          signal: AbortSignal.timeout(options.timeoutMs),
        });
        const contentType = upstream.headers.get("content-type") ?? "application/json";
        const body = Buffer.from(await upstream.arrayBuffer());
        response.writeHead(upstream.status, { "content-type": contentType });
        response.end(body);
        return;
      }

      sendJson(response, 404, { error: "Not found" });
    } catch (error) {
      const status = typeof error?.status === "number" ? error.status : 502;
      sendJson(response, status, {
        error: status === 502 ? "Mail capture upstream failed" : String(error.message),
      });
    }
  });
}

if (process.argv[1] && new URL(import.meta.url).pathname === process.argv[1]) {
  const host = process.env.MAIL_BRIDGE_HOST ?? "127.0.0.1";
  const port = Number(process.env.MAIL_BRIDGE_PORT ?? 4500);
  const server = createMailBridgeServer(process.env);
  server.listen(port, host, () => {
    console.log(JSON.stringify({ event: "mail_bridge.ready", host, port }));
  });
  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.once(signal, () => server.close(() => process.exit(0)));
  }
}
