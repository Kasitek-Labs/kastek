import type {
  ProviderCatalogue,
  ProviderCatalogueBrand,
  ProviderCataloguePreset,
  ProviderConnection,
  ProviderConnectionCreateInput,
  ProviderConnectionUpdateInput,
  ProviderDefaultBinding,
} from "./providerConnections";
import { endpointHost } from "./providerConnections";

export const MANAGED_INFERENCE_PRESET = "kasitek-auto";
export const MANAGED_INFERENCE_MODEL = "openrouter/free";

export interface ProviderAccountGroup {
  brandId: string;
  brandName: string;
  accounts: ProviderConnection[];
}

export interface ProviderPickerSections {
  groups: ProviderAccountGroup[];
  unconnected: ProviderCatalogueBrand[];
}

export interface ConnectionFormPayload {
  kind: "connect" | "edit";
  connectionId?: string;
  name: string;
  presetId: string;
  baseUrl: string;
  apiKey: string;
  settings: Record<string, string>;
  model?: string;
  idempotencyKey?: string;
}

function presetMap(catalogue: ProviderCatalogue | null | undefined): Map<string, ProviderCataloguePreset> {
  const map = new Map<string, ProviderCataloguePreset>();
  if (catalogue) for (const preset of catalogue.presets) map.set(preset.id, preset);
  return map;
}

export function isManagedPreset(preset: ProviderCataloguePreset | undefined): boolean {
  if (!preset) return false;
  return (
    preset.id === MANAGED_INFERENCE_PRESET ||
    preset.managedInference === true ||
    preset.brandId === "kasitek" ||
    preset.brandId === "nexus"
  );
}

export function isManagedBrand(
  brand: ProviderCatalogueBrand,
  catalogue: ProviderCatalogue | null | undefined,
): boolean {
  if (brand.id === "kasitek" || brand.id === "nexus") return true;
  const presets = presetMap(catalogue);
  return brand.presetIds.some((id) => {
    const preset = presets.get(id);
    return isManagedPreset(preset) || preset?.brandId === "kasitek" || preset?.brandId === "nexus";
  });
}

export function connectionName(connection: ProviderConnection): string {
  if (connection.presetId === MANAGED_INFERENCE_PRESET) return "Nexus Default";
  return connection.name?.trim() || connection.displayName || connection.brandName || connection.id;
}

export function preferredModelForConnection(
  connection: ProviderConnection,
  defaultBinding: ProviderDefaultBinding | null,
): string {
  if (defaultBinding && defaultBinding.connectionId === connection.id && defaultBinding.model) {
    return defaultBinding.model;
  }
  if (connection.presetId === MANAGED_INFERENCE_PRESET) return MANAGED_INFERENCE_MODEL;
  return connection.defaultModel ?? "";
}

function modelNameTokens(value: string): string[] {
  return value.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
}

function compactModelToken(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "");
}

/** Secondary model label only when it adds information beyond the model ID. */
export function modelSecondaryName(id: string, name?: string | null): string | null {
  if (!name || id === MANAGED_INFERENCE_MODEL) return null;
  let cleaned = name.trim().replace(/\s*\(free\)\s*$/i, "").trim();
  const providerSeparator = cleaned.indexOf(": ");
  if (providerSeparator > 0) cleaned = cleaned.slice(providerSeparator + 2).trim();
  if (!cleaned) return null;
  const idCompact = compactModelToken(id);
  const slug = id.includes("/") ? id.slice(id.lastIndexOf("/") + 1) : id;
  const slugCompact = compactModelToken(slug.replace(/:free$/i, ""));
  const cleanedCompact = compactModelToken(cleaned);
  if (!cleanedCompact) return null;
  if (
    cleanedCompact === idCompact ||
    idCompact.includes(cleanedCompact) ||
    slugCompact.includes(cleanedCompact) ||
    cleanedCompact.includes(slugCompact)
  ) {
    return null;
  }
  const idTokens = new Set(modelNameTokens(id));
  if (modelNameTokens(cleaned).some((token) => token.length >= 3 && idTokens.has(token))) {
    return null;
  }
  return cleaned;
}

export function providerBrandIdForConnection(
  connection: ProviderConnection,
  catalogue: ProviderCatalogue | null | undefined,
): string {
  const preset = presetMap(catalogue).get(connection.presetId);
  return (connection.brandId || preset?.brandId || connection.presetId || "custom").trim();
}

export function connectionOptionSubtitle(connection: ProviderConnection): string {
  if (connection.presetId === MANAGED_INFERENCE_PRESET) return "Managed inference";
  const parts: string[] = [];
  const variant = connection.variantName?.trim();
  if (variant) parts.push(variant);
  else if (connection.displayName && connection.displayName !== connectionName(connection)) {
    parts.push(connection.displayName);
  }
  const host = endpointHost(connection.baseUrl);
  if (host) parts.push(host);
  return parts.join(" · ") || connection.displayName || connection.brandName || "";
}

export function groupConnectedAccounts(
  connections: ProviderConnection[],
  catalogue: ProviderCatalogue | null | undefined,
): ProviderAccountGroup[] {
  const presets = presetMap(catalogue);
  const brands = new Map<string, ProviderCatalogueBrand>();
  if (catalogue) for (const brand of catalogue.brands) brands.set(brand.id, brand);
  const groups = new Map<string, ProviderAccountGroup>();
  for (const connection of connections) {
    const preset = presets.get(connection.presetId);
    const brandId = providerBrandIdForConnection(connection, catalogue);
    const brand = brands.get(brandId);
    const brandName =
      brand?.name ||
      connection.brandName ||
      preset?.brandName ||
      (brandId === "kasitek" || brandId === "nexus" ? "Nexus" : brandId);
    let group = groups.get(brandId);
    if (!group) {
      group = { brandId, brandName, accounts: [] };
      groups.set(brandId, group);
    }
    group.accounts.push(connection);
  }
  return [...groups.values()];
}

export function connectablePresetsForBrand(
  catalogue: ProviderCatalogue | null | undefined,
  brand: ProviderCatalogueBrand,
): ProviderCataloguePreset[] {
  if (!catalogue) return [];
  const presets = presetMap(catalogue);
  return brand.presetIds
    .map((id) => presets.get(id))
    .filter((preset): preset is ProviderCataloguePreset => Boolean(preset) && !isManagedPreset(preset));
}

export function primaryConnectPreset(
  brand: ProviderCatalogueBrand,
  presets: ProviderCataloguePreset[],
): ProviderCataloguePreset | undefined {
  return presets.find((preset) => preset.id === brand.primaryPresetId) ?? presets[0];
}

export function isBrandConnectable(
  brand: ProviderCatalogueBrand,
  catalogue: ProviderCatalogue | null | undefined,
): boolean {
  if (isManagedBrand(brand, catalogue)) return false;
  return connectablePresetsForBrand(catalogue, brand).length > 0;
}

export function unconnectedCatalogueBrands(
  catalogue: ProviderCatalogue | null | undefined,
  connections: ProviderConnection[],
): ProviderCatalogueBrand[] {
  if (!catalogue) return [];
  const connectedBrandIds = new Set<string>();
  for (const connection of connections) connectedBrandIds.add(providerBrandIdForConnection(connection, catalogue));
  return catalogue.brands.filter(
    (brand) => isBrandConnectable(brand, catalogue) && !connectedBrandIds.has(brand.id),
  );
}

export function searchTerms(query: string): string[] {
  return query.trim().toLowerCase().split(/\s+/).filter(Boolean);
}

export function matchesSearchTerms(haystack: string, terms: string[]): boolean {
  if (terms.length === 0) return true;
  const normalized = haystack.toLowerCase();
  return terms.every((term) => normalized.includes(term));
}

function brandHaystack(catalogue: ProviderCatalogue, brand: ProviderCatalogueBrand): string {
  const presets = presetMap(catalogue);
  const brandPresets = brand.presetIds
    .map((id) => presets.get(id))
    .filter((preset): preset is ProviderCataloguePreset => Boolean(preset));
  return [
    brand.id,
    brand.name,
    brand.description,
    ...brandPresets.flatMap((preset) => [
      preset.id,
      preset.displayName,
      preset.variantName,
      preset.protocol,
      preset.description,
    ]),
  ].join(" ");
}

/** Searchable, connectable provider brands shared by the provider chooser and picker. */
export function filterConnectableBrands(
  catalogue: ProviderCatalogue | null | undefined,
  query = "",
): ProviderCatalogueBrand[] {
  if (!catalogue) return [];
  const terms = searchTerms(query);
  return catalogue.brands.filter(
    (brand) =>
      isBrandConnectable(brand, catalogue) &&
      matchesSearchTerms(brandHaystack(catalogue, brand), terms),
  );
}

function accountHaystack(connection: ProviderConnection, catalogue: ProviderCatalogue): string {
  return [
    connection.id,
    connection.name,
    connection.brandId,
    connection.brandName,
    connection.variantName,
    connection.displayName,
    connection.presetId,
    connection.protocol,
    connectionName(connection),
    endpointHost(connection.baseUrl),
    connection.status === "disabled" ? "disabled" : "active",
    connection.isDefault ? "default" : "",
    brandHaystack(
      catalogue,
      catalogue.brands.find((brand) => brand.id === providerBrandIdForConnection(connection, catalogue)) ?? {
        id: providerBrandIdForConnection(connection, catalogue),
        name: connection.brandName,
        description: "",
        primaryPresetId: connection.presetId,
        presetIds: [connection.presetId],
      },
    ),
  ].join(" ");
}

export function filterProviderPicker({
  catalogue,
  connections,
  query,
}: {
  catalogue: ProviderCatalogue | null;
  connections: ProviderConnection[];
  query: string;
}): ProviderPickerSections {
  const terms = searchTerms(query);
  if (!catalogue) {
    const groups = groupConnectedAccounts(connections, null)
      .map((group) => ({
        ...group,
        accounts: terms.length === 0 ? group.accounts : group.accounts.filter((account) =>
          matchesSearchTerms(
            [
              connectionName(account),
              account.name,
              account.brandName,
              account.variantName,
              account.displayName,
              account.presetId,
              account.protocol,
              endpointHost(account.baseUrl),
            ].join(" "),
            terms,
          ),
        ),
      }))
      .filter((group) => group.accounts.length > 0);
    return { groups, unconnected: [] };
  }
  const connectedBrandIds = new Set(
    connections.map((connection) => providerBrandIdForConnection(connection, catalogue)),
  );
  const groups = groupConnectedAccounts(connections, catalogue)
    .map((group) => {
      const brand = catalogue.brands.find((entry) => entry.id === group.brandId);
      const brandMatches = brand
        ? matchesSearchTerms(brandHaystack(catalogue, brand), terms)
        : matchesSearchTerms(group.brandName, terms);
      const accounts = terms.length === 0 || brandMatches
        ? group.accounts
        : group.accounts.filter((account) => matchesSearchTerms(accountHaystack(account, catalogue), terms));
      return { ...group, accounts };
    })
    .filter((group) => group.accounts.length > 0);
  const unconnected = catalogue.brands.filter((brand) => {
    if (!isBrandConnectable(brand, catalogue) || connectedBrandIds.has(brand.id)) return false;
    return terms.length === 0 || matchesSearchTerms(brandHaystack(catalogue, brand), terms);
  });
  return { groups, unconnected };
}

export function buildConnectionCreateInput(
  payload: ConnectionFormPayload,
  defaultBinding: ProviderDefaultBinding | null,
): ProviderConnectionCreateInput {
  return {
    name: payload.name,
    presetId: payload.presetId,
    ...(payload.baseUrl.trim() ? { baseUrl: payload.baseUrl.trim() } : {}),
    ...(payload.apiKey.trim() ? { apiKey: payload.apiKey.trim() } : {}),
    ...(Object.keys(payload.settings).length ? { settings: payload.settings } : {}),
    ...(payload.model?.trim()
      ? { model: payload.model.trim(), setDefault: !defaultBinding }
      : {}),
  };
}

export function buildConnectionUpdateInput(
  payload: ConnectionFormPayload,
  existing: ProviderConnection | null,
): ProviderConnectionUpdateInput {
  return {
    name: payload.name,
    baseUrl: payload.baseUrl,
    ...(payload.apiKey.trim() ? { apiKey: payload.apiKey.trim() } : {}),
    settings: payload.settings,
    ...(existing ? { version: existing.version } : {}),
  };
}
