import type { McpAuthType, McpTransportType } from "../../toolBindings";
import type { CreateMcpConnectionInput } from "./types";
export interface McpCustomHeaderRow {
  id: string;
  name: string;
  value: string;
}

let mcpHeaderRowSequence = 0;

function nextMcpHeaderRowId(): string {
  mcpHeaderRowSequence += 1;
  return `mcp-header-${mcpHeaderRowSequence}`;
}

export function emptyMcpCustomHeaderRow(): McpCustomHeaderRow {
  return { id: nextMcpHeaderRowId(), name: "", value: "" };
}

export type McpCustomHeaderAction =
  | { type: "add" }
  | {
      type: "update";
      id: string;
      patch: Partial<Pick<McpCustomHeaderRow, "name" | "value">>;
    }
  | { type: "remove"; id: string }
  | { type: "reset" };

/** Keep custom MCP header values in memory only; cancel, save and target/server switches reset the rows. */
export function mcpCustomHeadersReducer(
  state: readonly McpCustomHeaderRow[],
  action: McpCustomHeaderAction,
): McpCustomHeaderRow[] {
  switch (action.type) {
    case "add":
      return [...state, emptyMcpCustomHeaderRow()];
    case "update":
      return state.map((row) =>
        row.id === action.id ? { ...row, ...action.patch } : row,
      );
    case "remove":
      return state.filter((row) => row.id !== action.id);
    case "reset":
      return [];
  }
}

const MCP_HEADER_NAME_RE = /^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/;

export interface CustomMcpHeaderValidation {
  headers: Record<string, string>;
  rowErrors: Record<string, string>;
  formError: string | null;
}

/** Validate headers against the managed `POST /v1/mcp/connections` `headers` payload rules. */
export function validateCustomMcpHeaders(
  rows: readonly McpCustomHeaderRow[],
  authType: McpAuthType,
): CustomMcpHeaderValidation {
  const headers: Record<string, string> = {};
  const rowErrors: Record<string, string> = {};
  const seen = new Map<string, string>();
  for (const row of rows) {
    const name = row.name.trim();
    const rawValue = row.value;
    const value = rawValue.trim();
    if (!name && !value) continue;
    if (!name) {
      rowErrors[`${row.id}:name`] = "Header name is required.";
      continue;
    }
    if (!MCP_HEADER_NAME_RE.test(name)) {
      rowErrors[`${row.id}:name`] = "Invalid header name.";
      continue;
    }
    const lower = name.toLowerCase();
    if (authType === "oauth" && lower === "authorization") {
      rowErrors[`${row.id}:name`] =
        "OAuth connections manage the Authorization header automatically.";
      continue;
    }
    if (authType === "bearer" && lower === "authorization") {
      rowErrors[`${row.id}:name`] = "Use the bearer token field for Authorization.";
      continue;
    }
    if (seen.has(lower)) {
      rowErrors[`${row.id}:name`] = "Duplicate header.";
      continue;
    }
    seen.set(lower, row.id);
    if (!value) {
      rowErrors[`${row.id}:value`] = "Header value is required.";
      continue;
    }
    if (/[\r\n]/.test(rawValue)) {
      rowErrors[`${row.id}:value`] = "Value contains invalid characters.";
      continue;
    }
    headers[name] = value;
  }
  const formError = Object.values(rowErrors)[0] ?? null;
  return { headers, rowErrors, formError };
}

export function buildCustomMcpConnectionInput(input: {
  name: string;
  description: string;
  serverUrl: string;
  transport: McpTransportType;
  authType: McpAuthType;
  token: string;
  scope: string;
  headers: Record<string, string>;
}): CreateMcpConnectionInput {
  const headers: Record<string, string> = {};
  for (const [name, value] of Object.entries(input.headers)) {
    headers[name] = value;
  }
  return {
    name: input.name.trim(),
    serverUrl: input.serverUrl.trim(),
    transport: input.transport,
    authType: input.authType,
    includeTools: [],
    ...(input.description.trim() ? { description: input.description.trim() } : {}),
    ...(input.authType === "bearer" && input.token.trim()
      ? { token: input.token.trim() }
      : {}),
    ...(input.authType === "oauth" && input.scope.trim() ? { scope: input.scope.trim() } : {}),
    ...(Object.keys(headers).length > 0 ? { headers } : {}),
  };
}
