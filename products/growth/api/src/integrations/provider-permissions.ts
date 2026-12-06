import {
  ChannelProviderError,
  PERMISSION_DEFINITIONS,
  adapterFor,
  authMode,
  providerName,
  capability,
  requiredScopes,
  type ProviderAdapter,
  type CapabilityRule,
  type PermissionDefinition,
  type PermissionSnapshot,
  type Metadata,
} from "@kasitek-labs/channel-providers";
import { ApiError } from "../error.js";

export {
  PERMISSION_DEFINITIONS,
  adapterFor,
  authMode,
  providerName,
  capability,
  requiredScopes,
  type ProviderAdapter,
  type CapabilityRule,
  type PermissionDefinition,
  type PermissionSnapshot,
  type Metadata,
};

export function toApiError(error: unknown): never {
  if (error instanceof ChannelProviderError) {
    throw new ApiError(error.status, error.code, error.message);
  }
  throw error;
}

export function withProviderErrors<T>(fn: () => T): T {
  try {
    return fn();
  } catch (error) {
    return toApiError(error);
  }
}

export async function withProviderErrorsAsync<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    return toApiError(error);
  }
}
