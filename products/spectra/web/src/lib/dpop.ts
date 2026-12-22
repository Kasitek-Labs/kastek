export interface DpopPublicJwk {
  kty: "EC";
  crv: "P-256";
  x: string;
  y: string;
  alg?: string;
  use?: string;
}

export interface DpopKeyRecord {
  pairingId: string;
  privateKey: CryptoKey;
  publicJwk: DpopPublicJwk;
  createdAt: string;
}

export interface DpopKeyStore {
  get(pairingId: string): Promise<DpopKeyRecord | null>;
  set(pairingId: string, record: DpopKeyRecord): Promise<void>;
  delete(pairingId: string): Promise<void>;
  clear(): Promise<void>;
  listIds?(): Promise<string[]>;
}

const DB_NAME = "spectra.dpop.v1";
const STORE_NAME = "keys";

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB request failed"));
  });
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error("IndexedDB transaction failed"));
    transaction.onabort = () => reject(transaction.error ?? new Error("IndexedDB transaction aborted"));
  });
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const factory = globalThis.indexedDB;
    if (!factory) {
      reject(new Error("IndexedDB is unavailable"));
      return;
    }
    const request = factory.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "pairingId" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB open failed"));
    request.onblocked = () => reject(new Error("IndexedDB open blocked"));
  });
}

class MemoryDpopKeyStore implements DpopKeyStore {
  private readonly entries = new Map<string, DpopKeyRecord>();

  async get(pairingId: string): Promise<DpopKeyRecord | null> {
    return this.entries.get(pairingId) ?? null;
  }

  async set(pairingId: string, record: DpopKeyRecord): Promise<void> {
    this.entries.set(pairingId, record);
  }

  async delete(pairingId: string): Promise<void> {
    this.entries.delete(pairingId);
  }

  async clear(): Promise<void> {
    this.entries.clear();
  }

  async listIds(): Promise<string[]> {
    return [...this.entries.keys()];
  }
}

class IndexedDbDpopKeyStore implements DpopKeyStore {
  private dbPromise: Promise<IDBDatabase> | null = null;

  private db(): Promise<IDBDatabase> {
    this.dbPromise ??= openDatabase().catch((error) => {
      this.dbPromise = null;
      throw error;
    });
    return this.dbPromise;
  }

  async get(pairingId: string): Promise<DpopKeyRecord | null> {
    try {
      const db = await this.db();
      const tx = db.transaction(STORE_NAME, "readonly");
      const result = await requestToPromise(tx.objectStore(STORE_NAME).get(pairingId));
      return result && typeof result === "object" && result.privateKey instanceof CryptoKey ? (result as DpopKeyRecord) : null;
    } catch {
      return null;
    }
  }

  async set(pairingId: string, record: DpopKeyRecord): Promise<void> {
    const db = await this.db();
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).put({ ...record, pairingId });
    await transactionDone(tx);
  }

  async delete(pairingId: string): Promise<void> {
    try {
      const db = await this.db();
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).delete(pairingId);
      await transactionDone(tx);
    } catch {
      // Storage unavailable: memory token state is already cleared by the caller.
    }
  }

  async clear(): Promise<void> {
    try {
      const db = await this.db();
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).clear();
      await transactionDone(tx);
    } catch {
      // Ignore storage errors.
    }
  }

  async listIds(): Promise<string[]> {
    try {
      const db = await this.db();
      const tx = db.transaction(STORE_NAME, "readonly");
      const keys = await requestToPromise(tx.objectStore(STORE_NAME).getAllKeys());
      return keys.map(String);
    } catch {
      return [];
    }
  }
}

const memoryFallback = new MemoryDpopKeyStore();
const indexedDbStore = new IndexedDbDpopKeyStore();
let activeStore: DpopKeyStore | null = null;

export function setDpopKeyStore(store: DpopKeyStore | null): void {
  activeStore = store;
}

export function createMemoryDpopKeyStore(): DpopKeyStore {
  return new MemoryDpopKeyStore();
}

export function dpopKeyStore(): DpopKeyStore {
  if (activeStore) return activeStore;
  if (typeof indexedDB !== "undefined" && typeof CryptoKey !== "undefined") return indexedDbStore;
  return memoryFallback;
}

function base64url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function randomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  globalThis.crypto.getRandomValues(bytes);
  return bytes;
}

function utf8(value: string): Uint8Array<ArrayBuffer> {
  return new TextEncoder().encode(value) as Uint8Array<ArrayBuffer>;
}

async function sha256base64url(value: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest("SHA-256", utf8(value));
  return base64url(new Uint8Array(digest));
}

export function publicJwkFrom(raw: JsonWebKey): DpopPublicJwk {
  if (raw.kty !== "EC" || raw.crv !== "P-256" || typeof raw.x !== "string" || typeof raw.y !== "string") {
    throw new Error("Browser DPoP key is not an EC P-256 key");
  }
  return { kty: "EC", crv: "P-256", x: raw.x, y: raw.y };
}

/**
 * Generate a non-extractable browser ECDSA P-256 key pair. The private key can
 * sign DPoP proofs in memory/IndexedDB but cannot be exported as raw key bytes.
 */
export async function generateDpopKey(): Promise<{ privateKey: CryptoKey; publicJwk: DpopPublicJwk }> {
  if (!globalThis.crypto?.subtle) throw new Error("Web Crypto is unavailable in this browser");
  const pair = await globalThis.crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign", "verify"],
  );
  const publicKey = pair.publicKey as CryptoKey;
  const privateKey = pair.privateKey as CryptoKey;
  let exported: JsonWebKey;
  try {
    exported = await globalThis.crypto.subtle.exportKey("jwk", publicKey);
  } catch {
    // Some engines tie extractability to the pair; re-export a public-only key handle.
    const publicJwkRaw = await exportPublicKey(publicKey);
    exported = publicJwkRaw;
  }
  const publicJwk = publicJwkFrom(exported);
  if (privateKey.extractable) throw new Error("Browser DPoP private key must be non-extractable");
  return { privateKey, publicJwk };
}

async function exportPublicKey(publicKey: CryptoKey): Promise<JsonWebKey> {
  // Public keys are always exportable in compliant Web Crypto implementations.
  return await globalThis.crypto.subtle.exportKey("jwk", publicKey);
}

export function stripUrl(url: string): string {
  const parsed = new URL(url, typeof location !== "undefined" ? location.origin : "http://127.0.0.1");
  return `${parsed.origin}${parsed.pathname}`;
}

export async function createDpopProof(options: {
  privateKey: CryptoKey;
  publicJwk: DpopPublicJwk;
  method: string;
  url: string;
  accessToken?: string | null;
  nonce?: string;
}): Promise<string> {
  const header = {
    typ: "dpop+jwt",
    alg: "ES256",
    jwk: { kty: "EC", crv: "P-256", x: options.publicJwk.x, y: options.publicJwk.y },
  };
  const payload: Record<string, unknown> = {
    jti: base64url(randomBytes(18)),
    htm: options.method.toUpperCase(),
    htu: stripUrl(options.url),
    iat: Math.floor(Date.now() / 1000),
  };
  if (options.accessToken) payload.ath = await sha256base64url(options.accessToken);
  if (options.nonce) payload.nonce = options.nonce;
  const signingInput = `${base64url(utf8(JSON.stringify(header)))}.${base64url(utf8(JSON.stringify(payload)))}`;
  const signature = await globalThis.crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    options.privateKey,
    utf8(signingInput),
  );
  return `${signingInput}.${base64url(new Uint8Array(signature))}`;
}

export async function storeDpopKey(record: DpopKeyRecord): Promise<void> {
  await dpopKeyStore().set(record.pairingId, record);
}

export async function loadDpopKey(pairingId: string): Promise<DpopKeyRecord | null> {
  return await dpopKeyStore().get(pairingId);
}

export async function deleteDpopKey(pairingId: string): Promise<void> {
  await dpopKeyStore().delete(pairingId);
}

export async function clearDpopKeys(): Promise<void> {
  await dpopKeyStore().clear();
}

export async function purgeOrphanedDpopKeys(validPairingIds: string[]): Promise<void> {
  const store = dpopKeyStore();
  if (!store.listIds) return;
  const valid = new Set(validPairingIds);
  for (const id of await store.listIds()) {
    if (!valid.has(id)) await store.delete(id);
  }
}
