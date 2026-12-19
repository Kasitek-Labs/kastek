import type { FastifyRequest } from "fastify";
import type { Pool } from "pg";
import {
  CHANNELS_AUTHORITY_HEADER,
  verifyChannelsAuthority,
  type ChannelsAuthority,
} from "@kasitek-labs/server-support/channels-authority";
import type { ChannelsConfig } from "./config.js";
import { unauthorized } from "./util.js";

export interface RawBodyRequest extends FastifyRequest {
  rawBody?: string;
}

export async function rememberNonce(
  pool: Pool,
  nonce: string,
  issuer: string,
  expiresAt: number,
): Promise<boolean> {
  await pool.query(`DELETE FROM channels.request_nonces WHERE expires_at <= now()`);
  const result = await pool.query(
    `INSERT INTO channels.request_nonces(nonce, issuer, expires_at)
     VALUES($1, $2, to_timestamp($3 / 1000.0))
     ON CONFLICT (nonce) DO NOTHING`,
    [nonce, issuer, expiresAt],
  );
  return (result.rowCount ?? 0) === 1;
}

export async function requireProductAuthority(
  request: RawBodyRequest,
  pool: Pool,
  config: ChannelsConfig,
): Promise<ChannelsAuthority> {
  const token = request.headers[CHANNELS_AUTHORITY_HEADER];
  if (typeof token !== "string" || !token) {
    throw unauthorized("Channels product authority is required");
  }
  try {
    return await verifyChannelsAuthority(token, {
      secret: config.internalSecret,
      method: request.method,
      path: request.url.split("?")[0]!,
      body: request.rawBody ?? "",
      nonceStore: {
        remember: (nonce, expiresAt) =>
          rememberNonce(pool, nonce, "product", expiresAt),
      },
    });
  } catch (error) {
    throw unauthorized(
      error instanceof Error ? error.message : "Invalid channels authority",
    );
  }
}
