import { SANITIZE_MAX_TOOLS, MANAGED_INFERENCE_CODE_UNITS_PER_TOKEN } from "./constraints.js";
import { createHash, randomBytes } from "node:crypto";
import type { CloudInferenceConfig, CloudInferenceLimitsConfig } from "../config.js";
import type { InferenceLimits, InferencePolicyRecord } from "./types.js";

export const MANAGED_INFERENCE_PRESET_ID = "kasitek-auto";
export const MANAGED_INFERENCE_MODEL = "openrouter/free";
export const MANAGED_INFERENCE_LABEL = "Nexus Default";
export const OPENROUTER_UPSTREAM_URL = "https://openrouter.ai/api/v1/chat/completions";

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function generateInferenceGrantToken(): { token: string; tokenHash: string; tokenPrefix: string } {
  const token = `ksi_${randomBytes(32).toString("base64url")}`;
  return {
    token,
    tokenHash: sha256Hex(token),
    tokenPrefix: token.slice(0, 12),
  };
}

export function effectiveInferenceLimits(
  config: CloudInferenceConfig,
  policy: InferencePolicyRecord | null,
): InferenceLimits {
  const merge = (defaultValue: number, maximum: number, override: number | null | undefined) => {
    const value = typeof override === "number" && Number.isFinite(override) ? Math.trunc(override) : defaultValue;
    return Math.max(1, Math.min(maximum, value));
  };
  return {
    dailyRequestLimit: merge(
      config.workspaceDefaults.dailyRequestLimit,
      config.workspaceMax.dailyRequestLimit,
      policy?.overrides.dailyRequestLimit,
    ),
    dailyTokenLimit: merge(
      config.workspaceDefaults.dailyTokenLimit,
      config.workspaceMax.dailyTokenLimit,
      policy?.overrides.dailyTokenLimit,
    ),
    requestsPerMinute: merge(
      config.workspaceDefaults.requestsPerMinute,
      config.workspaceMax.requestsPerMinute,
      policy?.overrides.requestsPerMinute,
    ),
    maxConcurrent: merge(
      config.workspaceDefaults.maxConcurrent,
      config.workspaceMax.maxConcurrent,
      policy?.overrides.maxConcurrent,
    ),
  };
}

export interface SanitizedInferenceRequest {
  model: string;
  upstreamBody: Record<string, unknown>;
  stream: boolean;
  /**
   * Explicit caller output limit in tokens, or 0 when the caller did not set
   * one. Zero means the request is forwarded without `max_tokens`, so the
   * upstream provider applies its own model default.
   */
  maxOutputTokens: number;
  estimatedInputTokens: number;
}

export interface InferenceModelCapabilities {
  /** Explicit reasoning effort levels advertised for this model. */
  reasoningEfforts?: readonly string[];
}

export type SanitizeInferenceResult =
  | { ok: true; request: SanitizedInferenceRequest }
  | { ok: false; status: number; code: string; message: string; details?: Record<string, unknown> };

const FORBIDDEN_TOP_LEVEL_FIELDS = [
  "provider",
  "models",
  "route",
  "transforms",
  "plugins",
  "endpoint",
  "base_url",
  "api_base",
  "api_key",
  "fallbacks",
] as const;

const ALLOWED_MESSAGE_ROLES = new Set(["system", "user", "assistant", "tool", "developer"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function cloneJson(value: unknown, maxLength = 200_000): unknown {
  const serialized = JSON.stringify(value);
  if (serialized === undefined || serialized.length > maxLength) return undefined;
  try {
    return JSON.parse(serialized) as unknown;
  } catch {
    return undefined;
  }
}

export function estimateTokens(value: unknown): number {
  let text = "";
  try {
    text = typeof value === "string" ? value : JSON.stringify(value);
  } catch {
    text = "";
  }
  return Math.max(1, Math.ceil(text.length / MANAGED_INFERENCE_CODE_UNITS_PER_TOKEN));
}

function sanitizeMessages(
  raw: unknown,
  maxMessages: number,
): { ok: true; messages: Array<Record<string, unknown>> } | { ok: false; message: string } {
  if (!Array.isArray(raw)) return { ok: false, message: "messages must be an array" };
  if (raw.length === 0) return { ok: false, message: "messages must not be empty" };
  if (raw.length > maxMessages) return { ok: false, message: `messages must contain at most ${maxMessages} entries` };
  const messages: Array<Record<string, unknown>> = [];
  for (const [index, entry] of raw.entries()) {
    if (!isRecord(entry)) return { ok: false, message: `messages[${index}] must be an object` };
    const role = typeof entry.role === "string" ? entry.role : "";
    if (!ALLOWED_MESSAGE_ROLES.has(role)) return { ok: false, message: `messages[${index}].role is not supported` };
    const message: Record<string, unknown> = { role };
    if (entry.content !== undefined) {
      if (typeof entry.content === "string") {
        if (entry.content.length > 200_000) return { ok: false, message: `messages[${index}].content is too long` };
        message.content = entry.content;
      } else if (entry.content === null) {
        message.content = null;
      } else if (Array.isArray(entry.content)) {
        if (entry.content.length > 200) return { ok: false, message: `messages[${index}].content has too many parts` };
        const parts: Array<Record<string, unknown>> = [];
        for (const part of entry.content) {
          if (!isRecord(part)) return { ok: false, message: `messages[${index}].content parts must be objects` };
          if (part.type === "text" && typeof part.text === "string" && part.text.length <= 200_000) {
            parts.push({ type: "text", text: part.text });
          } else if (
            part.type === "image_url" &&
            isRecord(part.image_url) &&
            typeof part.image_url.url === "string" &&
            part.image_url.url.length <= 8_000
          ) {
            parts.push({ type: "image_url", image_url: { url: part.image_url.url } });
          } else {
            return { ok: false, message: `messages[${index}].content contains an unsupported part` };
          }
        }
        message.content = parts;
      } else {
        return { ok: false, message: `messages[${index}].content must be a string, null or content parts` };
      }
    } else {
      message.content = null;
    }
    if (typeof entry.name === "string" && entry.name.length <= 200) message.name = entry.name;
    if (typeof entry.tool_call_id === "string" && entry.tool_call_id.length <= 200) {
      message.tool_call_id = entry.tool_call_id;
    }
    if (entry.tool_calls !== undefined) {
      if (!Array.isArray(entry.tool_calls) || entry.tool_calls.length > 64) {
        return { ok: false, message: `messages[${index}].tool_calls is invalid` };
      }
      const toolCalls: Array<Record<string, unknown>> = [];
      for (const call of entry.tool_calls) {
        if (!isRecord(call) || !isRecord(call.function)) {
          return { ok: false, message: `messages[${index}].tool_calls is invalid` };
        }
        const id = typeof call.id === "string" ? call.id.slice(0, 200) : "";
        const name = typeof call.function.name === "string" ? call.function.name.slice(0, 200) : "";
        const args = typeof call.function.arguments === "string" ? call.function.arguments.slice(0, 200_000) : "{}";
        if (!id || !name) return { ok: false, message: `messages[${index}].tool_calls requires id and function name` };
        toolCalls.push({ id, type: "function", function: { name, arguments: args } });
      }
      message.tool_calls = toolCalls;
    }
    messages.push(message);
  }
  return { ok: true, messages };
}

function sanitizeTools(raw: unknown): { ok: true; tools: Array<Record<string, unknown>> } | { ok: false; message: string } {
  if (!Array.isArray(raw)) return { ok: false, message: "tools must be an array" };
  if (raw.length > SANITIZE_MAX_TOOLS) return { ok: false, message: `tools must contain at most ${SANITIZE_MAX_TOOLS} entries` };
  const tools: Array<Record<string, unknown>> = [];
  for (const [index, entry] of raw.entries()) {
    if (!isRecord(entry) || !isRecord(entry.function)) return { ok: false, message: `tools[${index}] is invalid` };
    const fn = entry.function;
    if (typeof fn.name !== "string" || !fn.name.trim() || fn.name.length > 200) {
      return { ok: false, message: `tools[${index}].function.name is invalid` };
    }
    const parameters = fn.parameters === undefined ? { type: "object" } : cloneJson(fn.parameters, 100_000);
    if (!isRecord(parameters)) return { ok: false, message: `tools[${index}].function.parameters is invalid` };
    const tool: Record<string, unknown> = {
      type: "function",
      function: {
        name: fn.name,
        ...(typeof fn.description === "string" ? { description: fn.description.slice(0, 4_000) } : {}),
        parameters,
      },
    };
    tools.push(tool);
  }
  return { ok: true, tools };
}

/**
 * Validate and narrow an OpenAI-compatible chat completion request to the
 * fields the hosted gateway understands. Only models in `allowedModels` (plus
 * the configured default model) are accepted; request payloads cannot select
 * arbitrary upstream models, provider routing, endpoints or extra credentials.
 */
export function sanitizeInferenceChatRequest(
  body: unknown,
  config: CloudInferenceConfig,
  allowedModels?: ReadonlySet<string>,
  modelCapabilities?: ReadonlyMap<string, InferenceModelCapabilities>,
): SanitizeInferenceResult {
  if (!isRecord(body)) {
    return { ok: false, status: 400, code: "INVALID_REQUEST", message: "Request body must be a JSON object" };
  }
  for (const key of FORBIDDEN_TOP_LEVEL_FIELDS) {
    if (key in body && body[key] !== undefined) {
      return {
        ok: false,
        status: 400,
        code: "UNSUPPORTED_INFERENCE_FIELD",
        message: `field "${key}" is not accepted by this gateway`,
        details: { field: key },
      };
    }
  }
  let requestedModel = MANAGED_INFERENCE_MODEL;
  if (body.model !== undefined) {
    const candidate = typeof body.model === "string" ? body.model.trim() : "";
    if (!candidate || candidate.length > 200) {
      return {
        ok: false,
        status: 400,
        code: "MODEL_NOT_ALLOWED",
        message: "This model is not available on the managed gateway",
        details: { allowedModel: MANAGED_INFERENCE_MODEL },
      };
    }
    if (candidate !== MANAGED_INFERENCE_MODEL && !allowedModels?.has(candidate)) {
      return {
        ok: false,
        status: 400,
        code: "MODEL_NOT_ALLOWED",
        message: "This model is not available on the managed gateway",
        details: { allowedModel: MANAGED_INFERENCE_MODEL },
      };
    }
    requestedModel = candidate;
  }
  let reasoningEffort: string | undefined;
  if (body.reasoning_effort !== undefined && body.reasoning_effort !== null) {
    if (typeof body.reasoning_effort !== "string") {
      return { ok: false, status: 400, code: "INVALID_REQUEST", message: "reasoning_effort must be a string" };
    }
    const candidate = body.reasoning_effort.trim();
    if (!candidate || candidate.length > 64) {
      return { ok: false, status: 400, code: "INVALID_REQUEST", message: "reasoning_effort is invalid" };
    }
    if (candidate.toLowerCase() !== "auto") {
      reasoningEffort = candidate;
    }
  }
  if (reasoningEffort !== undefined) {
    const supported = modelCapabilities?.get(requestedModel)?.reasoningEfforts;
    if (!supported || !supported.includes(reasoningEffort)) {
      return {
        ok: false,
        status: 400,
        code: "INVALID_REASONING_EFFORT",
        message: `model "${requestedModel}" does not support reasoning effort "${reasoningEffort}"`,
        details: {
          model: requestedModel,
          requested: reasoningEffort,
          supportedReasoningEfforts: supported ? [...supported] : [],
        },
      };
    }
  }
  const messagesResult = sanitizeMessages(body.messages, config.maxMessages);
  if (!messagesResult.ok) {
    return { ok: false, status: 400, code: "INVALID_REQUEST", message: messagesResult.message };
  }
  let stream = false;
  if (body.stream !== undefined) {
    if (typeof body.stream !== "boolean") {
      return { ok: false, status: 400, code: "INVALID_REQUEST", message: "stream must be a boolean" };
    }
    stream = body.stream;
  }
  const requestedMax =
    typeof body.max_tokens === "number"
      ? body.max_tokens
      : typeof body.max_completion_tokens === "number"
        ? body.max_completion_tokens
        : undefined;
  if (
    requestedMax !== undefined &&
    (!Number.isInteger(requestedMax) || requestedMax < 1)
  ) {
    return { ok: false, status: 400, code: "INVALID_REQUEST", message: "max_tokens must be a positive integer" };
  }
  // Honor an explicit caller limit exactly (including limits below any
  // historical platform default). When the caller does not set one, omit the
  // field and let the upstream model apply its own output behaviour.
  const maxOutputTokens = requestedMax !== undefined ? Math.trunc(requestedMax) : 0;
  const upstreamBody: Record<string, unknown> = {
    model: requestedModel,
    messages: messagesResult.messages,
    stream,
    ...(maxOutputTokens > 0 ? { max_tokens: maxOutputTokens } : {}),
  };
  if (stream) {
    upstreamBody.stream_options = { include_usage: true };
  }
  if (reasoningEffort !== undefined) {
    upstreamBody.reasoning = { effort: reasoningEffort };
  }
  let tools: Array<Record<string, unknown>> | undefined;
  if (body.tools !== undefined) {
    const toolsResult = sanitizeTools(body.tools);
    if (!toolsResult.ok) return { ok: false, status: 400, code: "INVALID_REQUEST", message: toolsResult.message };
    tools = toolsResult.tools;
    upstreamBody.tools = tools;
  }
  if (body.tool_choice !== undefined) {
    if (typeof body.tool_choice === "string") {
      if (!["auto", "none", "required"].includes(body.tool_choice)) {
        return { ok: false, status: 400, code: "INVALID_REQUEST", message: "tool_choice is invalid" };
      }
      upstreamBody.tool_choice = body.tool_choice;
    } else if (
      isRecord(body.tool_choice) &&
      body.tool_choice.type === "function" &&
      isRecord(body.tool_choice.function) &&
      typeof body.tool_choice.function.name === "string"
    ) {
      upstreamBody.tool_choice = {
        type: "function",
        function: { name: body.tool_choice.function.name.slice(0, 200) },
      };
    } else {
      return { ok: false, status: 400, code: "INVALID_REQUEST", message: "tool_choice is invalid" };
    }
  }
  if (body.temperature !== undefined) {
    if (typeof body.temperature !== "number" || !Number.isFinite(body.temperature) || body.temperature < 0 || body.temperature > 2) {
      return { ok: false, status: 400, code: "INVALID_REQUEST", message: "temperature must be between 0 and 2" };
    }
    upstreamBody.temperature = body.temperature;
  }
  if (body.response_format !== undefined) {
    if (!isRecord(body.response_format)) {
      return { ok: false, status: 400, code: "INVALID_REQUEST", message: "response_format is invalid" };
    }
    if (body.response_format.type === "json_object") {
      upstreamBody.response_format = { type: "json_object" };
    } else if (body.response_format.type === "json_schema" && isRecord(body.response_format.json_schema)) {
      const schema = cloneJson(body.response_format.json_schema, 100_000);
      if (!isRecord(schema)) {
        return { ok: false, status: 400, code: "INVALID_REQUEST", message: "response_format.json_schema is invalid" };
      }
      upstreamBody.response_format = {
        type: "json_schema",
        json_schema: {
          name: typeof schema.name === "string" ? schema.name.slice(0, 120) : "output",
          schema: schema.schema ?? { type: "object" },
          strict: schema.strict !== false,
        },
      };
    } else {
      return { ok: false, status: 400, code: "INVALID_REQUEST", message: "response_format is invalid" };
    }
  }
  const estimatedInputTokens = estimateTokens({
    messages: messagesResult.messages,
    ...(tools ? { tools } : {}),
  });
  if (estimatedInputTokens > config.maxInputTokens) {
    return {
      ok: false,
      status: 413,
      code: "INPUT_TOO_LARGE",
      message: "Request input exceeds the Nexus Default input limit",
      details: { limit: config.maxInputTokens, estimated: estimatedInputTokens },
    };
  }
  return {
    ok: true,
    request: { model: requestedModel, upstreamBody, stream, maxOutputTokens, estimatedInputTokens },
  };
}

export function upstreamInferenceHeaders(apiKey: string, stream: boolean): Record<string, string> {
  return {
    authorization: `Bearer ${apiKey}`,
    "content-type": "application/json",
    accept: stream ? "text/event-stream" : "application/json",
    "x-title": "KasiTek Nexus",
  };
}

export interface InferenceUsageTokens {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
}

function nonNegativeInt(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value) && value >= 0) return Math.trunc(value);
  if (typeof value === "string" && /^\d+$/.test(value)) {
    const parsed = Number(value);
    if (Number.isSafeInteger(parsed) && parsed >= 0) return parsed;
  }
  return undefined;
}

export function parseUpstreamCostUsd(usage: unknown): number | null {
  if (!isRecord(usage)) return null;
  const raw = usage.cost;
  if (typeof raw === "number" && Number.isFinite(raw) && raw >= 0) return raw;
  if (typeof raw === "string" && /^\d+(?:\.\d+)?$/.test(raw.trim())) {
    const parsed = Number(raw.trim());
    if (Number.isFinite(parsed) && parsed >= 0) return parsed;
  }
  return null;
}

export function parseUpstreamUsage(usage: unknown): InferenceUsageTokens | null {
  if (!isRecord(usage)) return null;
  const inputTokens = nonNegativeInt(usage.prompt_tokens ?? usage.input_tokens);
  const outputTokens = nonNegativeInt(usage.completion_tokens ?? usage.output_tokens);
  const total = nonNegativeInt(usage.total_tokens);
  if (inputTokens === undefined && outputTokens === undefined && total === undefined) return null;
  const input = inputTokens ?? 0;
  const output = outputTokens ?? 0;
  return {
    inputTokens: input,
    outputTokens: output,
    totalTokens: Math.max(total ?? input + output, input + output),
  };
}

export function extractActualModel(payload: unknown, fallback: string): string {
  if (!isRecord(payload)) return fallback;
  const raw = payload.model;
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (trimmed && trimmed.length <= 200 && !/[\u0000-\u001f\u007f]/.test(trimmed)) return trimmed;
  }
  return fallback;
}

export function estimateResponseOutputChars(payload: unknown): number {
  if (!isRecord(payload) || !Array.isArray(payload.choices)) return 0;
  let chars = 0;
  for (const choice of payload.choices) {
    if (!isRecord(choice)) continue;
    const message = isRecord(choice.message) ? choice.message : undefined;
    if (typeof message?.content === "string") chars += message.content.length;
    if (Array.isArray(message?.tool_calls)) {
      for (const call of message.tool_calls) {
        if (isRecord(call) && isRecord(call.function)) {
          if (typeof call.function.name === "string") chars += call.function.name.length;
          if (typeof call.function.arguments === "string") chars += call.function.arguments.length;
        }
      }
    }
  }
  return chars;
}

export function mapUpstreamStatus(status: number): {
  httpStatus: number;
  code: string;
  message: string;
  errorCode: string;
  retryable: boolean;
} {
  if (status === 400 || status === 404 || status === 422) {
    return {
      httpStatus: 502,
      code: "INFERENCE_UPSTREAM_REJECTED",
      message: "The free model could not complete this request",
      errorCode: "UPSTREAM_REJECTED",
      retryable: false,
    };
  }
  if (status === 401 || status === 403) {
    return {
      httpStatus: 502,
      code: "INFERENCE_UPSTREAM_AUTH_FAILED",
      message: "Platform inference upstream authentication failed",
      errorCode: "UPSTREAM_AUTH_FAILED",
      retryable: false,
    };
  }
  if (status === 402) {
    return {
      httpStatus: 503,
      code: "INFERENCE_FREE_MODEL_UNAVAILABLE",
      message: "The free model is temporarily unavailable; no paid fallback was used",
      errorCode: "UPSTREAM_PAYMENT_REQUIRED",
      retryable: true,
    };
  }
  if (status === 429) {
    return {
      httpStatus: 429,
      code: "UPSTREAM_RATE_LIMITED",
      message: "The free model upstream is rate limited; retry later",
      errorCode: "UPSTREAM_RATE_LIMITED",
      retryable: true,
    };
  }
  return {
    httpStatus: 502,
    code: "INFERENCE_UPSTREAM_UNAVAILABLE",
    message: "The free model upstream is unavailable",
    errorCode: "UPSTREAM_UNAVAILABLE",
    retryable: true,
  };
}

/** Incrementally inspects pass-through SSE bytes without retaining prompt or response content. */
export class InferenceStreamInspector {
  model: string | null = null;
  usage: InferenceUsageTokens | null = null;
  costUsd: number | null = null;
  outputChars = 0;
  upstreamError: string | null = null;
  sawPayload = false;
  private readonly decoder = new TextDecoder();
  private buffer = "";

  push(bytes: Uint8Array): void {
    this.buffer += this.decoder.decode(bytes, { stream: true });
    this.drainLines();
  }

  finish(): void {
    this.buffer += this.decoder.decode();
    this.drainLines();
    if (this.buffer.trim()) {
      this.handleLine(this.buffer.replace(/\r$/, ""));
      this.buffer = "";
    }
  }

  private drainLines(): void {
    let index = this.buffer.indexOf("\n");
    while (index >= 0) {
      const line = this.buffer.slice(0, index).replace(/\r$/, "");
      this.buffer = this.buffer.slice(index + 1);
      this.handleLine(line);
      index = this.buffer.indexOf("\n");
    }
  }

  private handleLine(line: string): void {
    if (!line.startsWith("data:")) return;
    const payload = line.slice(5).trim();
    if (!payload || payload === "[DONE]") return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(payload);
    } catch {
      return;
    }
    if (!isRecord(parsed)) return;
    this.sawPayload = true;
    if (typeof parsed.model === "string" && parsed.model.trim()) {
      const model = extractActualModel(parsed, this.model ?? "");
      if (model) this.model = model;
    }
    if (isRecord(parsed.error)) {
      const code = typeof parsed.error.code === "string" || typeof parsed.error.code === "number"
        ? String(parsed.error.code)
        : "UPSTREAM_ERROR";
      this.upstreamError = code.slice(0, 80);
    }
    const usage = parseUpstreamUsage(parsed.usage);
    if (usage) this.usage = usage;
    const costUsd = parseUpstreamCostUsd(parsed.usage);
    if (costUsd !== null) this.costUsd = costUsd;
    if (Array.isArray(parsed.choices)) {
      for (const choice of parsed.choices) {
        if (!isRecord(choice) || !isRecord(choice.delta)) continue;
        if (typeof choice.delta.content === "string") this.outputChars += choice.delta.content.length;
        if (Array.isArray(choice.delta.tool_calls)) {
          for (const call of choice.delta.tool_calls) {
            if (!isRecord(call) || !isRecord(call.function)) continue;
            if (typeof call.function.name === "string") this.outputChars += call.function.name.length;
            if (typeof call.function.arguments === "string") this.outputChars += call.function.arguments.length;
          }
        }
      }
    }
  }
}

export function resolveTokenAccounting(
  usage: InferenceUsageTokens | null,
  estimatedInputTokens: number,
  estimatedOutputChars: number,
): InferenceUsageTokens {
  const outputFromChars = estimatedOutputChars > 0 ? Math.ceil(estimatedOutputChars / 4) : 0;
  const inputTokens = usage?.inputTokens ?? Math.max(0, estimatedInputTokens);
  const outputTokens = usage?.outputTokens ?? outputFromChars;
  const totalTokens = Math.max(usage?.totalTokens ?? 0, inputTokens + outputTokens, outputFromChars);
  return { inputTokens, outputTokens, totalTokens };
}
