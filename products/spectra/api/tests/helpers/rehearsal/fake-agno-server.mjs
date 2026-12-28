#!/usr/bin/env node
/**
 * Minimal deterministic Agno AgentOS-compatible server used only by Spectra's
 * hermetic environment-runner tests behind the fake container CLI. It speaks
 * the real AgentOS component/config and AgentOS run endpoints (multipart POST)
 * and can emit OTLP JSON spans to verify per-trial correlation injection.
 */
import { appendFileSync, mkdirSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";

const port = Number(process.env.EVALS_FAKE_AGNO_PORT ?? "0");
const stateDir = process.env.EVALS_FAKE_AGNO_STATE ?? "";
const securityKey = process.env.OS_SECURITY_KEY ?? "";
const otlpEndpoint = process.env.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT || process.env.OTEL_EXPORTER_OTLP_ENDPOINT || "";
const otlpHeaders = process.env.OTEL_EXPORTER_OTLP_HEADERS || "";

if (stateDir) mkdirSync(join(stateDir, "logs"), { recursive: true });

const components = new Map();
let counter = 0;

function log(event, detail = {}) {
  if (!stateDir) return;
  appendFileSync(
    join(stateDir, "logs", "agno-requests.jsonl"),
    `${JSON.stringify({ at: new Date().toISOString(), event, ...detail })}\n`,
  );
}

function sendJson(response, status, payload) {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify(payload));
}

async function readBody(request) {
  const chunks = [];
  for await (const chunk of request) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks);
}

function parseOtlpHeaders(raw) {
  const headers = {};
  for (const part of raw.split(",")) {
    const separator = part.indexOf("=");
    if (separator > 0) headers[part.slice(0, separator).trim()] = part.slice(separator + 1).trim();
  }
  return headers;
}

function attr(key, value) {
  if (typeof value === "string") return { key, value: { stringValue: value } };
  if (typeof value === "number") return { key, value: Number.isInteger(value) ? { intValue: String(value) } : { doubleValue: value } };
  if (typeof value === "boolean") return { key, value: { boolValue: value } };
  return { key, value: { stringValue: JSON.stringify(value) } };
}

async function emitOtlpSpans(input) {
  if (!otlpEndpoint) return;
  const now = Date.now();
  const traceId = "b".repeat(32);
  const rootSpan = "1111111111111111";
  const modelSpan = "2222222222222222";
  const payload = {
    resourceSpans: [{
      resource: { attributes: [attr("service.name", process.env.OTEL_SERVICE_NAME || "agno-agentos")] },
      scopeSpans: [{
        scope: { name: "openinference.instrumentation.agno", version: "1.2.9" },
        spans: [
          {
            traceId,
            spanId: rootSpan,
            name: "Agent.run",
            kind: 1,
            startTimeUnixNano: String((now - 900) * 1_000_000),
            endTimeUnixNano: String(now * 1_000_000),
            attributes: [
              attr("openinference.span.kind", "AGENT"),
              attr("gen_ai.agent.name", input.agentId),
              attr("input.value", input.message),
              attr("output.value", input.output),
            ],
            status: { code: 1 },
          },
          {
            traceId,
            spanId: modelSpan,
            parentSpanId: rootSpan,
            name: "ChatOpenAI",
            kind: 3,
            startTimeUnixNano: String((now - 800) * 1_000_000),
            endTimeUnixNano: String((now - 100) * 1_000_000),
            attributes: [
              attr("openinference.span.kind", "LLM"),
              attr("gen_ai.operation.name", "chat"),
              attr("gen_ai.request.model", process.env.AGNO_MODEL_ID || "openai/gpt-4o-mini"),
              attr("gen_ai.response.model", process.env.AGNO_MODEL_ID || "openai/gpt-4o-mini"),
              attr("gen_ai.provider.name", "openai"),
              attr("gen_ai.response.id", "resp_fake_agno"),
              attr("gen_ai.usage.input_tokens", 209),
              attr("gen_ai.usage.output_tokens", 19),
              attr("gen_ai.output.messages", input.output),
            ],
            status: { code: 1 },
          },
        ],
      }],
    }],
  };
  try {
    const response = await fetch(otlpEndpoint, {
      method: "POST",
      headers: {
        ...parseOtlpHeaders(otlpHeaders),
        "content-type": "application/json",
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(5_000),
    });
    log("otlp_export", { status: response.status, ok: response.ok });
  } catch (error) {
    log("otlp_export_error", { message: error instanceof Error ? error.message : String(error) });
  }
}

function parseMultipart(body, contentType) {
  const match = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(contentType ?? "");
  const boundary = match?.[1] ?? match?.[2];
  if (!boundary) return {};
  const fields = {};
  const parts = body.toString("utf8").split(`--${boundary}`);
  for (const part of parts) {
    const index = part.indexOf("\r\n\r\n");
    if (index < 0) continue;
    const headers = part.slice(0, index);
    const nameMatch = /name="([^"]+)"/.exec(headers);
    if (!nameMatch) continue;
    let value = part.slice(index + 4);
    if (value.endsWith("\r\n")) value = value.slice(0, -2);
    fields[nameMatch[1]] = value;
  }
  return fields;
}

const server = createServer(async (request, response) => {
  const url = new URL(request.url ?? "/", "http://127.0.0.1");
  const pathname = url.pathname;
  const method = request.method ?? "GET";
  const body = await readBody(request);
  log("request", { method, path: pathname });
  if (method === "GET" && pathname === "/health") {
    sendJson(response, 200, { status: "ok", instantiated_at: "2026-01-01T00:00:00Z" });
    return;
  }
  if (securityKey && request.headers.authorization !== `Bearer ${securityKey}`) {
    sendJson(response, 401, { detail: "Invalid authentication token" });
    return;
  }
  if (method === "GET" && pathname === "/registry") {
    sendJson(response, 200, {
      data: [
        {
          name: "calculator",
          type: "tool",
          metadata: {
            is_toolkit: true,
            functions: [{ name: "multiply", has_entrypoint: true }],
          },
        },
      ],
      meta: { page: 1, total_pages: 1, total_count: 1 },
    });
    return;
  }
  if (method === "GET" && pathname === "/agents") {
    sendJson(response, 200, [...components.entries()].map(([id, value]) => ({ id, name: value.name })));
    return;
  }
  if (method === "GET" && pathname === "/components") {
    sendJson(response, 200, {
      data: [...components.entries()].map(([id, value]) => ({
        component_id: id,
        component_type: "agent",
        name: value.name,
        current_version: value.version,
        created_at: 1,
      })),
      meta: { page: 1, limit: 20, total_pages: 1, total_count: components.size },
    });
    return;
  }
  if (method === "POST" && pathname === "/components") {
    const parsed = JSON.parse(body.toString("utf8") || "{}");
    const id = String(parsed.component_id ?? "");
    if (!id) { sendJson(response, 400, { detail: "component_id required" }); return; }
    if (components.has(id)) { sendJson(response, 409, { detail: "already exists" }); return; }
    components.set(id, {
      name: String(parsed.name ?? id),
      description: typeof parsed.description === "string" ? parsed.description : "",
      version: 1,
      stage: String(parsed.stage ?? "draft"),
      config: parsed.config ?? {},
    });
    sendJson(response, 201, { component_id: id, component_type: "agent", name: String(parsed.name ?? id), current_version: 1, created_at: 1 });
    return;
  }
  const configCurrent = /^\/components\/([^/]+)\/configs\/current$/.exec(pathname);
  if (method === "GET" && configCurrent) {
    const id = decodeURIComponent(configCurrent[1]);
    const component = components.get(id);
    if (!component) { sendJson(response, 404, { detail: "not found" }); return; }
    sendJson(response, 200, { component_id: id, version: component.version, stage: component.stage, config: component.config });
    return;
  }
  const configs = /^\/components\/([^/]+)\/configs$/.exec(pathname);
  if (method === "POST" && configs) {
    const id = decodeURIComponent(configs[1]);
    const component = components.get(id);
    if (!component) { sendJson(response, 404, { detail: "not found" }); return; }
    const parsed = JSON.parse(body.toString("utf8") || "{}");
    component.version += 1;
    component.stage = String(parsed.stage ?? "draft");
    component.config = parsed.config ?? {};
    sendJson(response, 201, { component_id: id, version: component.version, stage: component.stage, config: component.config });
    return;
  }
  const componentMatch = /^\/components\/([^/]+)$/.exec(pathname);
  if (componentMatch) {
    const id = decodeURIComponent(componentMatch[1]);
    const component = components.get(id);
    if (!component) { sendJson(response, 404, { detail: "not found" }); return; }
    if (method === "GET") {
      sendJson(response, 200, {
        component_id: id,
        component_type: "agent",
        name: component.name,
        ...(component.description ? { description: component.description } : {}),
        current_version: component.version,
        created_at: 1,
      });
      return;
    }
    if (method === "PATCH") {
      const parsed = JSON.parse(body.toString("utf8") || "{}");
      if (typeof parsed.name === "string") component.name = parsed.name;
      if (typeof parsed.description === "string") component.description = parsed.description;
      sendJson(response, 200, { component_id: id, component_type: "agent", name: component.name, current_version: component.version });
      return;
    }
  }
  const runMatch = /^\/agents\/([^/]+)\/runs$/.exec(pathname);
  if (method === "POST" && runMatch) {
    const id = decodeURIComponent(runMatch[1]);
    const component = components.get(id);
    if (!component) { sendJson(response, 404, { detail: `Agent ${id} not found` }); return; }
    const fields = parseMultipart(body, String(request.headers["content-type"] ?? ""));
    const message = String(fields.message ?? "");
    counter += 1;
    const multiplication = /(\d+)\s*\*\s*(\d+)/.exec(message);
    const output = multiplication ? String(Number(multiplication[1]) * Number(multiplication[2])) : "ok";
    const toolArgs = multiplication ? { a: Number(multiplication[1]), b: Number(multiplication[2]) } : {};
    const tools = component.config.tools && Array.isArray(component.config.tools) && component.config.tools.length > 0
      ? [{
          tool_call_id: `call_fake_${counter}`,
          tool_name: String(component.config.tools[0].name ?? "tool"),
          tool_args: toolArgs,
          tool_call_error: false,
          result: JSON.stringify({ result: Number(output) }),
        }]
      : [];
    await emitOtlpSpans({ agentId: id, message, output });
    sendJson(response, 200, {
      run_id: `run_fake_${counter}`,
      agent_id: id,
      session_id: String(fields.session_id ?? `session_fake_${counter}`),
      content: output,
      status: "COMPLETED",
      metrics: {
        input_tokens: 209,
        output_tokens: 19,
        total_tokens: 228,
        cost: 0.00004275,
        duration: 0.5,
        details: { model: [{ id: process.env.AGNO_MODEL_ID || "openai/gpt-4o-mini" }] },
      },
      messages: [
        { role: "user", content: message },
        ...(tools.length > 0
          ? [{ role: "assistant", tool_calls: [{ id: tools[0].tool_call_id, type: "function", function: { name: tools[0].tool_name, arguments: JSON.stringify(toolArgs) } }] }]
          : []),
        ...(tools.length > 0 ? [{ role: "tool", tool_call_id: tools[0].tool_call_id, content: tools[0].result }] : []),
        { role: "assistant", content: output, metrics: { total_tokens: 126 } },
      ],
      tools,
    });
    return;
  }
  sendJson(response, 404, { detail: `${method} ${pathname} not found` });
});

server.listen(port, "127.0.0.1", () => {
  log("started", {
    port,
    securityKeyConfigured: Boolean(securityKey),
    hasModelKey: Boolean(process.env.AGNO_MODEL_API_KEY),
    hasModelBaseUrl: Boolean(process.env.AGNO_MODEL_BASE_URL),
    hasModelId: Boolean(process.env.AGNO_MODEL_ID),
    hasOtlpEndpoint: Boolean(otlpEndpoint),
    otlpProtocol: process.env.OTEL_EXPORTER_OTLP_PROTOCOL ?? "",
    otlpService: process.env.OTEL_SERVICE_NAME ?? "",
  });
});
