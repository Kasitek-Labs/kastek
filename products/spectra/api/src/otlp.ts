import { OtlpTraceIngestor, type OtlpScopeTokenInput, type IssuedOtlpScopeToken } from "@kasitek/evals-core";
import type { SpectraConfig } from "./config.js";

/**
 * OTLP signing secret shared by the API ingest route and the worker's
 * per-trial token issuer. Never persisted in run/trial evidence.
 */
export function resolveSpectraOtlpSecret(config: SpectraConfig, secretKey?: Buffer | null): string {
  const configured =
    process.env.SPECTRA_OTLP_SECRET?.trim()
    || (secretKey && secretKey.length > 0 ? secretKey.toString("hex") : "")
    || config.sessionSecret
    || "";
  if (configured) return configured;
  if (config.nodeEnv === "production") {
    throw new Error("SPECTRA_OTLP_SECRET, SPECTRA_SECRET_KEY, or SPECTRA_SESSION_SECRET is required in production");
  }
  return "spectra-local-otlp-secret";
}

export function createSpectraOtlpIngestor(config: SpectraConfig, secretKey?: Buffer | null): OtlpTraceIngestor {
  return new OtlpTraceIngestor({ secret: resolveSpectraOtlpSecret(config, secretKey) });
}

export function spectraOtlpPublicBaseUrl(config: SpectraConfig, env: NodeJS.ProcessEnv = process.env): string {
  const configured = config.otlpPublicUrl ?? env.SPECTRA_OTLP_PUBLIC_URL?.trim();
  if (configured) return configured.replace(/\/+$/, "");
  return `http://127.0.0.1:${config.port}`;
}

export function issueSpectraOtlpToken(
  ingestor: OtlpTraceIngestor,
  config: SpectraConfig,
  input: OtlpScopeTokenInput,
  env: NodeJS.ProcessEnv = process.env,
): { token: string; authorizationHeader: string; endpoint: string; issuedAt: string; expiresAt: string } {
  const issued: IssuedOtlpScopeToken = ingestor.issueScopeToken(input);
  const base = spectraOtlpPublicBaseUrl(config, env);
  return {
    token: issued.token,
    authorizationHeader: issued.authorizationHeader,
    endpoint: `${base}${issued.endpoint}`,
    issuedAt: issued.issuedAt,
    expiresAt: issued.expiresAt,
  };
}
