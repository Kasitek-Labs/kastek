#!/usr/bin/env node
/**
 * Local Resend-compatible mail capture for development.
 *
 * Point TENANT_RESEND_BASE_URL at this server and set any non-empty
 * TENANT_RESEND_API_KEY. The Agency API posts the same payload it would send to
 * Resend, and the captured message is visible at http://localhost:8026.
 */
import http from "node:http";
import { randomUUID } from "node:crypto";

const port = Number(process.env.MAIL_PORT || 8026);
const host = process.env.MAIL_HOST || "127.0.0.1";
const messages = [];

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
      character
    ],
  );
}

function readBody(request) {
  return new Promise((resolve, reject) => {
    let body = "";
    request.on("data", (chunk) => {
      body += chunk;
      if (body.length > 2_000_000) reject(new Error("payload too large"));
    });
    request.on("end", () => resolve(body));
    request.on("error", reject);
  });
}

function send(response, status, type, body) {
  response.writeHead(status, { "content-type": type });
  response.end(body);
}

function layout(title, body) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title><style>
  body{margin:0;background:#f5f4ef;color:#171a22;font:14px/1.5 ui-sans-serif,system-ui,sans-serif}
  header{padding:18px 24px;border-bottom:1px solid #d9d6cc;background:#fff}
  main{max-width:900px;margin:0 auto;padding:24px}
  a{color:#0f766e}
  .row{display:block;padding:12px 0;border-bottom:1px solid #e5e2d9;text-decoration:none;color:inherit}
  .row:hover{background:#faf9f5}
  .muted{color:#626874}
  .message{background:#fff;border:1px solid #d9d6cc;border-radius:8px;padding:24px;margin-top:16px}
  pre{white-space:pre-wrap;word-break:break-word}
  </style></head><body><header><strong>Agency local mail</strong> <span class="muted">${messages.length} captured</span></header><main>${body}</main></body></html>`;
}

const server = http.createServer(async (request, response) => {
  const url = new URL(request.url || "/", `http://${request.headers.host}`);
  try {
    if (request.method === "POST" && url.pathname === "/emails") {
      const raw = await readBody(request);
      const payload = JSON.parse(raw || "{}");
      if (!payload || typeof payload !== "object")
        return send(response, 400, "application/json", '{"error":"invalid body"}');
      const message = {
        id: randomUUID(),
        from: payload.from ?? null,
        to: Array.isArray(payload.to) ? payload.to : [payload.to].filter(Boolean),
        replyTo: payload.reply_to ?? null,
        subject: payload.subject ?? "(no subject)",
        text: typeof payload.text === "string" ? payload.text : "",
        html: typeof payload.html === "string" ? payload.html : "",
        createdAt: new Date().toISOString(),
      };
      messages.unshift(message);
      if (messages.length > 200) messages.length = 200;
      console.log(
        `[mail] ${message.to.join(", ")} <- ${message.subject} (${message.id})`,
      );
      return send(response, 200, "application/json", JSON.stringify({ id: message.id }));
    }

    if (request.method === "GET" && url.pathname === "/api/messages") {
      return send(
        response,
        200,
        "application/json",
        JSON.stringify(
          messages.map(({ text, html, ...summary }) => summary),
          null,
          2,
        ),
      );
    }

    if (request.method === "GET" && url.pathname === "/api/messages/raw") {
      return send(response, 200, "application/json", JSON.stringify(messages, null, 2));
    }

    if (request.method === "DELETE" && url.pathname === "/api/messages") {
      messages.length = 0;
      return send(response, 200, "application/json", '{"cleared":true}');
    }

    if (request.method === "GET" && url.pathname === "/") {
      const rows = messages.length
        ? messages
            .map(
              (message) =>
                `<a class="row" href="/messages/${message.id}"><strong>${escapeHtml(message.subject)}</strong><br><span class="muted">${escapeHtml(message.to.join(", "))} · ${escapeHtml(message.from ?? "")} · ${escapeHtml(message.createdAt)}</span></a>`,
            )
            .join("")
        : `<p class="muted">No messages yet. Trigger a signup, verification, or invite.</p>`;
      return send(response, 200, "text/html; charset=utf-8", layout("Local mail", rows));
    }

    if (request.method === "GET" && url.pathname.startsWith("/messages/")) {
      const id = url.pathname.slice("/messages/".length);
      const message = messages.find((entry) => entry.id === id);
      if (!message) return send(response, 404, "text/plain", "Not found");
      const body = message.html
        ? `<div class="message">${message.html}</div>`
        : `<div class="message"><pre>${escapeHtml(message.text)}</pre></div>`;
      const text = message.text
        ? `<details><summary>Text version</summary><pre>${escapeHtml(message.text)}</pre></details>`
        : "";
      return send(
        response,
        200,
        "text/html; charset=utf-8",
        layout(
          message.subject,
          `<p><a href="/">← Inbox</a></p><h1>${escapeHtml(message.subject)}</h1><p class="muted">From ${escapeHtml(message.from ?? "")} to ${escapeHtml(message.to.join(", "))}</p>${body}${text}`,
        ),
      );
    }

    return send(response, 404, "text/plain", "Not found");
  } catch (error) {
    return send(
      response,
      500,
      "application/json",
      JSON.stringify({ error: error instanceof Error ? error.message : "failure" }),
    );
  }
});

server.listen(port, host, () => {
  console.log(`Agency local mail ready at http://${host}:${port}`);
});
