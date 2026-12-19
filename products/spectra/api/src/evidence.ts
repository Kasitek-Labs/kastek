import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { decryptSecret, encryptSecret } from "./crypto.js";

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
