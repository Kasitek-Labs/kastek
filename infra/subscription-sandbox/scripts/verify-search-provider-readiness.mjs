#!/usr/bin/env node
/**
 * Managed search supported-provider readiness report (1.3 / 7.5).
 *
 * Read-only. It never prints or stores credential values. It checks whether
 * the ignored sandbox env provides an actual supported Tavily, Brave or Exa
 * gateway credential (CLOUD_SEARCH_PROVIDER + CLOUD_SEARCH_API_KEY), rejects
 * known fixture/placeholder values and Node preload fetch interceptors, and
 * records local env key names/paths plus empty/set state only.
 *
 * A pass here only means configuration is ready for one bounded real query;
 * external provider verification stays pending until that query is actually
 * executed through the unmodified Cloud route with no fetch interceptor.
 */
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL("../../..", import.meta.url)));
const workspace = resolve(root, "..");
const runtimeDir = resolve(root, ".runtime/subscription-sandbox");
const envFile = resolve(runtimeDir, "env");
const reportFile = resolve(runtimeDir, "search-provider-readiness.json");

const SUPPORTED_PROVIDERS = ["tavily", "brave", "exa"];
const PROVIDER_VARIABLE_PATTERN =
  /^(CLOUD_SEARCH_[A-Z0-9_]+|(TAVILY|BRAVE|EXA|PARALLEL)[A-Z0-9_]*|SEARCH_API_KEY)$/;
const PLACEHOLDER_PATTERN =
  /(keyless|masquerad|parallel-search-adapter|fixture|fake|placeholder|dummy|example)/i;

function parseEnvFile(path) {
  if (!existsSync(path)) return {};
  const values = {};
  for (const raw of readFileSync(path, "utf8").split(/\r?\n/)) {
    const match = /^\s*(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.*)$/.exec(raw);
    if (!match) continue;
    let value = match[2].trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    values[match[1]] = value;
  }
  return values;
}

function writePrivateJson(path, value) {
  mkdirSync(runtimeDir, { recursive: true });
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
  chmodSync(path, 0o600);
}

function envInventory(path, values, present = existsSync(path)) {
  const entries = Object.entries(values)
    .filter(([name]) => PROVIDER_VARIABLE_PATTERN.test(name))
    .map(([name, value]) => ({
      name,
      state: value ? "set" : "empty",
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return {
    path,
    present,
    variables: entries,
  };
}

const candidateFiles = [
  ["runtime sandbox env", envFile],
  ["workspace root .env.local", resolve(root, ".env.local")],
  ["Billing .env", resolve(root, "services/billing/.env")],
  ["Cloud API .env", resolve(root, "products/cloud/api/.env")],
  ["Growth API .env", resolve(root, "products/growth/api/.env")],
  ["Growth .env", resolve(root, "products/growth/.env")],
  ["Growth .env.local", resolve(root, "products/growth/.env.local")],
  ["Agency API .env", resolve(root, "products/agency/api/.env")],
  ["Spectra API .env", resolve(root, "products/spectra/api/.env")],
  ["marketing-local-env", resolve(workspace, "marketing-local-env/local.env")],
  ["sibling agents .env.local", resolve(workspace, "agents/.env.local")],
];
const parsedFiles = candidateFiles.map(([label, path]) => ({
  label,
  path,
  values: parseEnvFile(path),
}));

function displayPath(path) {
  if (path.startsWith(`${root}/`)) return path.slice(root.length + 1);
  if (path.startsWith(`${workspace}/`)) return `../${path.slice(workspace.length + 1)}`;
  return path;
}

const env = { ...parseEnvFile(envFile), ...process.env };
const provider = (env.CLOUD_SEARCH_PROVIDER ?? "").trim().toLowerCase() || null;
const apiKey = (env.CLOUD_SEARCH_API_KEY ?? "").trim();
const nodeOptions = (env.NODE_OPTIONS ?? "").trim();
const keyPresent = apiKey.length > 0;
const placeholderKey = keyPresent && PLACEHOLDER_PATTERN.test(apiKey);
const preloadInterceptor =
  /(?:^|\s)(?:--import|--require|--loader)(?:=|\s|$)/.test(nodeOptions);

const blockingIssues = [];
if (!provider) blockingIssues.push("missing_provider");
else if (!SUPPORTED_PROVIDERS.includes(provider))
  blockingIssues.push("unsupported_provider");
if (!keyPresent) blockingIssues.push("missing_api_key");
else if (placeholderKey) blockingIssues.push("placeholder_or_fixture_key");
if (preloadInterceptor) blockingIssues.push("node_preload_interceptor_present");

const configurationReady = blockingIssues.length === 0;
const report = {
  generatedAt: new Date().toISOString(),
  scope: "Supported managed-search provider readiness (1.3 / 7.5)",
  overall: configurationReady ? "config_ready_external_verification_pending" : "fail",
  configurationReady,
  externalVerification: "pending_owner_provider_credential",
  acceptedAsExternalVerification: false,
  supportedProviders: SUPPORTED_PROVIDERS,
  configuredProvider: provider,
  credential: {
    variable: "CLOUD_SEARCH_API_KEY",
    present: keyPresent,
    placeholderLike: placeholderKey,
  },
  fetchInterceptor: {
    nodeOptionsPreloadDetected: preloadInterceptor,
    accepted: false,
  },
  blockingIssues,
  boundedExternalProbe: {
    performed: false,
    reason: configurationReady
      ? "Run one explicitly authorized bounded Cloud /v1/search query after starting Cloud without NODE_OPTIONS interceptors."
      : "No supported provider credential is configured locally.",
    requirements: [
      "CLOUD_SEARCH_PROVIDER is tavily, brave or exa.",
      "CLOUD_SEARCH_API_KEY is an owner-provided provider credential, not a fixture/placeholder.",
      "Cloud starts with no NODE_OPTIONS --import/--require fetch interceptor.",
      "At most one POST /v1/search through the unmodified Cloud route.",
      "Verify response provider/header and result count, Billing web_search count and wallet debit, and configured price basis label/metadata.",
    ],
  },
  priorEvidence: {
    path: ".runtime/subscription-sandbox/cloud-search-result.evidence.json",
    classification:
      "fixture_keyless_fetch_interceptor_masquerading_as_exa_not_supported_provider_verification",
    acceptedAsSupportedProviderEvidence: false,
    reason:
      "The prior run set CLOUD_SEARCH_PROVIDER=exa with a placeholder key and NODE_OPTIONS preloaded a fetch interceptor that redirected api.exa.ai to keyless Parallel MCP. It is fixture evidence only.",
  },
  localInventory: parsedFiles.map((file) =>
    envInventory(displayPath(file.path), file.values, existsSync(file.path)),
  ),
  processEnvironmentInventory: envInventory(
    "process.env",
    Object.fromEntries(
      Object.entries(process.env).filter(
        ([name, value]) => PROVIDER_VARIABLE_PATTERN.test(name) && typeof value === "string",
      ),
    ),
    true,
  ),
  requiredOwnerInput: {
    variables: ["CLOUD_SEARCH_PROVIDER", "CLOUD_SEARCH_API_KEY"],
    placement: "ignored .runtime/subscription-sandbox/env (or owner secret injection)",
    noCredentialValuesRecorded: true,
  },
  notes: [
    "Only variable names and empty/set states are recorded; no credential values are printed or written.",
    "Unit HTTP contract fixtures cover Tavily/Brave/Exa auth headers and payload parsing but do not replace a real provider query.",
    "No Google or MCP provider substitution is accepted for supported-provider verification.",
  ],
};

writePrivateJson(reportFile, report);
console.log(
  JSON.stringify(
    {
      overall: report.overall,
      configurationReady,
      externalVerification: report.externalVerification,
      configuredProvider: report.configuredProvider,
      credentialPresent: keyPresent,
      placeholderKey,
      preloadInterceptor,
      blockingIssues,
      reportFile: displayPath(reportFile),
    },
    null,
    2,
  ),
);
process.exitCode = configurationReady ? 0 : 1;
