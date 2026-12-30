import { createHash } from "node:crypto";
import {
  AGENT_TOOL_CATALOGUE_SOURCE,
  AGENT_TOOL_CATALOGUE_SNAPSHOT,
} from "./tool-catalogue.generated.js";

export const BUILTIN_CATALOGUE_PREFIX = "builtin:";
export const INTEGRATION_CATALOGUE_PREFIX = "integration:";

export const BUILTIN_INSTALLATION_MAPPING = "builtinTools";
export const INTEGRATION_INSTALLATION_MAPPING = "mcpCatalogueIds";

export interface ToolCatalogueConfigurationField {
  name: string;
  label: string;
  required: boolean;
  type: string;
}

export interface ToolCatalogueCredentialSlot {
  name: string;
  label: string;
  required: boolean;
}

export interface ToolCatalogueEntry {
  id: string;
  name: string;
  description: string;
  kind: "builtin" | "integration";
  icon?: string;
  installation: {
    runtime: "agent-server";
    mapping: string;
  };
  configurationFields?: ToolCatalogueConfigurationField[];
  credentialSlots?: ToolCatalogueCredentialSlot[];
  inputSchema?: Record<string, unknown>;
  outputSchema?: Record<string, unknown>;
}

export interface ToolCatalogueResponse {
  version: string;
  tools: ToolCatalogueEntry[];
}

export interface ResolvedToolCatalogueSelection {
  builtinTools: string[];
  mcpCatalogueIds: string[];
  unknownIds: string[];
}

function builtinEntries(): ToolCatalogueEntry[] {
  return AGENT_TOOL_CATALOGUE_SNAPSHOT.builtins.map((entry) => ({
    id: `${BUILTIN_CATALOGUE_PREFIX}${entry.id}`,
    name: entry.label,
    description: entry.description,
    kind: "builtin",
    installation: {
      runtime: "agent-server",
      mapping: BUILTIN_INSTALLATION_MAPPING,
    },
    inputSchema: structuredClone(entry.inputSchema) as Record<string, unknown>,
  }));
}

function integrationEntries(): ToolCatalogueEntry[] {
  return AGENT_TOOL_CATALOGUE_SNAPSHOT.integrations.map((entry) => ({
    id: `${INTEGRATION_CATALOGUE_PREFIX}${entry.id}`,
    name: entry.name,
    description: `${entry.description} Tools are discovered on the destination Agent Server during installation.`,
    kind: "integration",
    icon: entry.icon.text,
    installation: {
      runtime: "agent-server",
      mapping: INTEGRATION_INSTALLATION_MAPPING,
    },
    configurationFields: [
      {
        name: "connection",
        label: `${entry.name} connection`,
        required: true,
        type: "mcp_connection",
      },
    ],
    ...(entry.auth === "oauth"
      ? {
          credentialSlots: [
            {
              name: "oauth",
              label: `${entry.name} account authorization`,
              required: true,
            },
          ],
        }
      : {}),
  }));
}

const TOOLS: readonly ToolCatalogueEntry[] = [...builtinEntries(), ...integrationEntries()];
const TOOLS_BY_ID = new Map(TOOLS.map((entry) => [entry.id, entry]));
const VERSION = `agents-tools-${createHash("sha256")
  .update(JSON.stringify(TOOLS))
  .digest("hex")
  .slice(0, 16)}`;

/** Stable, credential-free catalogue of profile tool declarations owned by Spectra. */
export function toolCatalogue(): ToolCatalogueResponse {
  return {
    version: VERSION,
    tools: structuredClone(TOOLS) as ToolCatalogueEntry[],
  };
}

export function toolCatalogueEntry(id: string): ToolCatalogueEntry | undefined {
  const entry = TOOLS_BY_ID.get(id);
  return entry ? (structuredClone(entry) as ToolCatalogueEntry) : undefined;
}

export function toolCatalogueSource() {
  return { ...AGENT_TOOL_CATALOGUE_SOURCE };
}

/**
 * Resolve portable catalogue selections into existing Agent Server profile
 * fields. Unknown IDs are returned explicitly so installation can block.
 */
export function resolveToolCatalogueSelection(ids: readonly string[]): ResolvedToolCatalogueSelection {
  const builtinTools: string[] = [];
  const mcpCatalogueIds: string[] = [];
  const unknownIds: string[] = [];
  for (const rawId of ids) {
    const id = rawId.trim();
    if (!id) continue;
    if (id.startsWith(BUILTIN_CATALOGUE_PREFIX)) {
      const target = id.slice(BUILTIN_CATALOGUE_PREFIX.length);
      if (AGENT_TOOL_CATALOGUE_SNAPSHOT.builtins.some((entry) => entry.id === target)) {
        if (!builtinTools.includes(target)) builtinTools.push(target);
      } else if (!unknownIds.includes(id)) unknownIds.push(id);
      continue;
    }
    if (id.startsWith(INTEGRATION_CATALOGUE_PREFIX)) {
      const target = id.slice(INTEGRATION_CATALOGUE_PREFIX.length);
      if (AGENT_TOOL_CATALOGUE_SNAPSHOT.integrations.some((entry) => entry.id === target)) {
        if (!mcpCatalogueIds.includes(target)) mcpCatalogueIds.push(target);
      } else if (!unknownIds.includes(id)) unknownIds.push(id);
      continue;
    }
    if (!unknownIds.includes(id)) unknownIds.push(id);
  }
  return { builtinTools, mcpCatalogueIds, unknownIds };
}
