import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createHash, createHmac, randomUUID } from "node:crypto";
import { decryptSecret, encryptSecret } from "./crypto.js";
import type { SpectraConfig, SpectraObjectStorageConfig } from "./config.js";

export interface EvidenceStore {
  write(workspaceId: string, content: Buffer | string, contentType: string): Promise<{ storageKey: string; sizeBytes: number }>;
  read(storageKey: string): Promise<Buffer>;
  remove(storageKey: string): Promise<void>;
}

function safeSegment(value: string): string {
  if (!/^[a-zA-Z0-9_-]+$/.test(value)) throw new Error("Invalid storage key segment");
  return value;
}

/**
 * Private on-disk evidence storage. Keys are never exposed publicly: downloads
 * always pass through the authenticated, workspace-scoped API. When a secret key
 * is configured evidence is encrypted at rest with AES-256-GCM and files are
 * written with owner-only permissions.
 */
export class FileEvidenceStore implements EvidenceStore {
  constructor(
    private readonly directory: string,
    private readonly secretKey: Buffer | null,
  ) {}

  private pathFor(storageKey: string): string {
    const segments = storageKey.split("/").map(safeSegment);
    const root = resolve(this.directory);
    const target = resolve(join(root, ...segments));
    if (!target.startsWith(`${root}/`)) throw new Error("Invalid storage key");
    return target;
  }

  async write(workspaceId: string, content: Buffer | string, _contentType: string): Promise<{ storageKey: string; sizeBytes: number }> {
    const buffer = Buffer.isBuffer(content) ? content : Buffer.from(content, "utf8");
    const storageKey = `${safeSegment(workspaceId)}/${randomUUID()}`;
    const target = this.pathFor(storageKey);
    await mkdir(resolve(target, ".."), { recursive: true, mode: 0o700 });
    const payload = this.secretKey ? Buffer.from(encryptSecret(buffer.toString("base64"), this.secretKey), "utf8") : buffer;
    await writeFile(target, payload, { mode: 0o600 });
    return { storageKey, sizeBytes: buffer.byteLength };
  }

  async read(storageKey: string): Promise<Buffer> {
    const target = this.pathFor(storageKey);
    const payload = await readFile(target);
    if (!this.secretKey) return payload;
    return Buffer.from(decryptSecret(payload.toString("utf8"), this.secretKey), "base64");
  }

  async remove(storageKey: string): Promise<void> {
    await rm(this.pathFor(storageKey), { force: true });
  }
}

const MAX_EVIDENCE_OBJECT_BYTES = 64 * 1024 * 1024;
const sha256Hex = (input: string | Uint8Array) => createHash("sha256").update(input).digest("hex");
const hmac = (key: string | Buffer, value: string) => createHmac("sha256", key).update(value).digest();
const encodePathSegment = (value: string) => encodeURIComponent(value).replace(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);

/**
 * Private S3-compatible object storage for hosted evidence. Uses the same
 * application-layer encryption as FileEvidenceStore so operators of the bucket
 * never see plaintext evidence, and buckets are never exposed directly: every
 * read, write and delete goes through the authenticated API/worker.
 */
export class S3EvidenceStore implements EvidenceStore {
  private readonly endpoint: URL;

  constructor(
    private readonly config: SpectraObjectStorageConfig,
    private readonly secretKey: Buffer | null,
    private readonly fetcher: typeof fetch = fetch,
  ) {
    this.endpoint = new URL(config.endpoint);
    if (this.endpoint.protocol !== "https:" && !(this.endpoint.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(this.endpoint.hostname))) {
      throw new Error("Evidence object storage requires HTTPS (HTTP is allowed only for loopback development)");
    }
    this.endpoint = new URL(this.endpoint.origin);
  }

  private objectUrl(storageKey: string): { url: URL; canonicalUri: string } {
    const key = storageKey.split("/");
    if (key.length === 0 || key.some((part) => !/^[a-zA-Z0-9_-]+$/.test(part))) throw new Error("Invalid storage key");
    const canonicalUri = `/${encodePathSegment(this.config.bucket)}/${key.map(encodePathSegment).join("/")}`;
    return { url: new URL(canonicalUri, this.endpoint), canonicalUri };
  }

  private async request(method: "GET" | "PUT" | "DELETE", storageKey: string, content?: Buffer, contentType?: string): Promise<Response> {
    const { url, canonicalUri } = this.objectUrl(storageKey);
    const amzDate = new Date().toISOString().replace(/[:-]|\.\d{3}/g, "");
    const day = amzDate.slice(0, 8);
    const payloadHash = sha256Hex(content ?? new Uint8Array());
    const signedHeaders = contentType ? "content-type;host;x-amz-content-sha256;x-amz-date" : "host;x-amz-content-sha256;x-amz-date";
    const canonicalHeaders =
      (contentType ? `content-type:${contentType}\n` : "") +
      `host:${this.endpoint.host}\nx-amz-content-sha256:${payloadHash}\nx-amz-date:${amzDate}\n`;
    const canonicalRequest = [method, canonicalUri, "", canonicalHeaders, signedHeaders, payloadHash].join("\n");
    const scope = `${day}/${this.config.region}/s3/aws4_request`;
    const stringToSign = `AWS4-HMAC-SHA256\n${amzDate}\n${scope}\n${sha256Hex(canonicalRequest)}`;
    const signingKey = hmac(hmac(hmac(hmac(`AWS4${this.config.secretAccessKey}`, day), this.config.region), "s3"), "aws4_request");
    const signature = createHmac("sha256", signingKey).update(stringToSign).digest("hex");
    let response: Response;
    try {
      response = await this.fetcher(url, {
        method,
        redirect: "error",
        signal: AbortSignal.timeout(15_000),
        headers: {
          "x-amz-date": amzDate,
          "x-amz-content-sha256": payloadHash,
          authorization: `AWS4-HMAC-SHA256 Credential=${this.config.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
          ...(contentType ? { "content-type": contentType } : {}),
        },
        ...(content ? { body: content as unknown as BodyInit } : {}),
      });
    } catch {
      throw new Error("Evidence object storage is unavailable");
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      throw new Error(`Evidence object storage returned ${response.status}`);
    }
    return response;
  }

  async write(workspaceId: string, content: Buffer | string, contentType: string): Promise<{ storageKey: string; sizeBytes: number }> {
    const buffer = Buffer.isBuffer(content) ? content : Buffer.from(content, "utf8");
    if (!/^[a-zA-Z0-9_-]+$/.test(workspaceId)) throw new Error("Invalid storage key segment");
    const storageKey = `${workspaceId}/${randomUUID()}`;
    const payload = this.secretKey ? Buffer.from(encryptSecret(buffer.toString("base64"), this.secretKey), "utf8") : buffer;
    const response = await this.request("PUT", storageKey, payload, contentType);
    await response.body?.cancel().catch(() => undefined);
    return { storageKey, sizeBytes: buffer.byteLength };
  }

  async read(storageKey: string): Promise<Buffer> {
    const response = await this.request("GET", storageKey);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.byteLength > MAX_EVIDENCE_OBJECT_BYTES) throw new Error("Evidence object exceeds the read limit");
    if (!this.secretKey) return bytes;
    return Buffer.from(decryptSecret(bytes.toString("utf8"), this.secretKey), "base64");
  }

  async remove(storageKey: string): Promise<void> {
    try {
      const response = await this.request("DELETE", storageKey);
      await response.body?.cancel().catch(() => undefined);
    } catch (error) {
      if (error instanceof Error && error.message === "Evidence object storage returned 404") return;
      throw error;
    }
  }
}

export function createEvidenceStore(config: SpectraConfig, secretKey: Buffer | null, fetchImpl: typeof fetch = fetch): EvidenceStore {
  if (config.objectStorage) return new S3EvidenceStore(config.objectStorage, secretKey, fetchImpl);
  return new FileEvidenceStore(config.artifactDir, secretKey);
}
