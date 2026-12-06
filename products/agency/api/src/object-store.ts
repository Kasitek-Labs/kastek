import { createHash, createHmac } from 'node:crypto';
import type { TenantContext } from './context.js';
import { TenantError } from './error.js';

const sha = (input: string | Uint8Array) =>
  createHash('sha256').update(input).digest('hex');
const hmac = (key: string | Uint8Array, value: string) =>
  createHmac('sha256', key).update(value).digest();
const encode = (value: string) =>
  encodeURIComponent(value).replace(/[!'()*]/g, (character) =>
    `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
  );

export interface AgencyObjectStoreConfig {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  publicBaseUrl?: string | null;
  maxBytes?: number;
}

export class AgencyObjectStore {
  readonly maxBytes: number;
  private readonly endpoint: URL;

  constructor(
    private readonly config: AgencyObjectStoreConfig,
    private readonly fetcher: typeof fetch = fetch,
  ) {
    this.endpoint = new URL(config.endpoint);
    if (
      this.endpoint.username ||
      this.endpoint.password ||
      this.endpoint.search ||
      this.endpoint.hash ||
      this.endpoint.pathname !== '/'
    )
      throw new TenantError(503, 'Image storage endpoint is invalid');
    if (
      this.endpoint.protocol !== 'https:' &&
      !(
        this.endpoint.protocol === 'http:' &&
        ['localhost', '127.0.0.1', '[::1]'].includes(this.endpoint.hostname)
      )
    )
      throw new TenantError(503, 'Image storage requires HTTPS');
    if (
      !/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(config.bucket) ||
      !/^[a-z0-9-]{1,32}$/.test(config.region)
    )
      throw new TenantError(503, 'Image storage location is invalid');
    this.maxBytes = config.maxBytes ?? 2 * 1024 * 1024;
  }

  private async request(
    method: 'GET' | 'PUT' | 'DELETE',
    key: string,
    content?: Uint8Array,
    contentType?: string,
  ): Promise<Buffer> {
    if (
      !/^[a-zA-Z0-9][a-zA-Z0-9/._-]{0,511}$/.test(key) ||
      key.split('/').some((part) => !part || part === '.' || part === '..')
    )
      throw new TenantError(400, 'Invalid image reference');
    if (content && content.byteLength > this.maxBytes)
      throw new TenantError(413, 'Image is too large');
    const date = new Date().toISOString().replace(/[:-]|\.\d{3}/g, ''),
      day = date.slice(0, 8);
    const path = `/${encode(this.config.bucket)}/${key
      .split('/')
      .map(encode)
      .join('/')}`;
    const payload = sha(content ?? new Uint8Array());
    const signedHeaders = 'host;x-amz-content-sha256;x-amz-date';
    const canonicalHeaders = `host:${this.endpoint.host}\nx-amz-content-sha256:${payload}\nx-amz-date:${date}\n`;
    const canonicalRequest = [
      method,
      path,
      '',
      canonicalHeaders,
      signedHeaders,
      payload,
    ].join('\n');
    const scope = `${day}/${this.config.region}/s3/aws4_request`;
    const stringToSign = `AWS4-HMAC-SHA256\n${date}\n${scope}\n${sha(canonicalRequest)}`;
    const signingKey = hmac(
      hmac(hmac(hmac(`AWS4${this.config.secretAccessKey}`, day), this.config.region), 's3'),
      'aws4_request',
    );
    const signature = createHmac('sha256', signingKey)
      .update(stringToSign)
      .digest('hex');
    let response: Response;
    try {
      response = await this.fetcher(new URL(path, this.endpoint), {
        method,
        redirect: 'error',
        signal: AbortSignal.timeout(15_000),
        headers: {
          'x-amz-date': date,
          'x-amz-content-sha256': payload,
          authorization: `AWS4-HMAC-SHA256 Credential=${this.config.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
          ...(contentType ? { 'content-type': contentType } : {}),
        },
        ...(content ? { body: Buffer.from(content) } : {}),
      });
    } catch {
      throw new TenantError(503, 'Image storage is unavailable');
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw new TenantError(
        response.status === 404 ? 404 : 503,
        response.status === 404 ? 'Image not found' : 'Image storage is unavailable',
      );
    }
    if (method !== 'GET') {
      await response.body?.cancel();
      return Buffer.alloc(0);
    }
    return Buffer.from(await response.arrayBuffer());
  }

  put(key: string, content: Uint8Array, contentType: string) {
    return this.request('PUT', key, content, contentType);
  }

  get(key: string) {
    return this.request('GET', key);
  }

  delete(key: string) {
    return this.request('DELETE', key);
  }

  presignUrl(
    method: 'GET' | 'PUT',
    key: string,
    opts?: { expiresSeconds?: number },
  ): string {
    if (
      !/^[a-zA-Z0-9][a-zA-Z0-9/._-]{0,511}$/.test(key) ||
      key.split('/').some((part) => !part || part === '.' || part === '..')
    ) {
      throw new TenantError(400, 'Invalid image reference');
    }
    const expiresSeconds = Math.max(60, Math.min(7 * 24 * 3600, opts?.expiresSeconds ?? 900));
    const date = new Date().toISOString().replace(/[:-]|\.\d{3}/g, '');
    const day = date.slice(0, 8);
    const path = `/${encode(this.config.bucket)}/${key
      .split('/')
      .map(encode)
      .join('/')}`;
    const scope = `${day}/${this.config.region}/s3/aws4_request`;
    const queryEntries: Array<[string, string]> = [
      ['X-Amz-Algorithm', 'AWS4-HMAC-SHA256'],
      ['X-Amz-Credential', `${this.config.accessKeyId}/${scope}`],
      ['X-Amz-Date', date],
      ['X-Amz-Expires', String(expiresSeconds)],
      ['X-Amz-SignedHeaders', 'host'],
    ];
    queryEntries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    const canonicalQuery = queryEntries
      .map(([k, v]) => `${encode(k)}=${encode(v)}`)
      .join('&');
    const canonicalRequest = [
      method,
      path,
      canonicalQuery,
      `host:${this.endpoint.host}\n`,
      'host',
      'UNSIGNED-PAYLOAD',
    ].join('\n');
    const stringToSign = `AWS4-HMAC-SHA256\n${date}\n${scope}\n${sha(canonicalRequest)}`;
    const signingKey = hmac(
      hmac(hmac(hmac(`AWS4${this.config.secretAccessKey}`, day), this.config.region), 's3'),
      'aws4_request',
    );
    const signature = createHmac('sha256', signingKey)
      .update(stringToSign)
      .digest('hex');
    const url = new URL(path, this.endpoint);
    url.search = `${canonicalQuery}&X-Amz-Signature=${signature}`;
    return url.toString();
  }

  publicUrl(key: string) {
    return this.config.publicBaseUrl
      ? `${this.config.publicBaseUrl}/${key}`
      : null;
  }
}

export const DEFAULT_S3_MEDIA_MAX_BYTES = 25 * 1024 * 1024;

export function agencyObjectStore(
  context: TenantContext,
  maxBytes?: number,
): AgencyObjectStore | null {
  const config = context.config;
  if (
    !config.s3_endpoint ||
    !config.s3_region ||
    !config.s3_bucket ||
    !config.s3_access_key_id ||
    !config.s3_secret_access_key
  )
    return null;
  return new AgencyObjectStore({
    endpoint: config.s3_endpoint,
    region: config.s3_region,
    bucket: config.s3_bucket,
    accessKeyId: config.s3_access_key_id,
    secretAccessKey: config.s3_secret_access_key,
    publicBaseUrl: config.s3_public_base_url,
    maxBytes,
  });
}
