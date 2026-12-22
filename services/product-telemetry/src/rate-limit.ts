import { createHmac, randomBytes } from "node:crypto";

interface Bucket {
  count: number;
  resetAt: number;
}

/**
 * Ephemeral in-memory rate limiter.
 *
 * Uses a random per-process HMAC-SHA256 secret (never logged or persisted) so
 * client socket addresses are never stored in plain text or written to disk.
 */
export class EphemeralRateLimiter {
  private readonly key = randomBytes(32);
  private readonly buckets = new Map<string, Bucket>();
  private readonly windowMs: number;
  private readonly maxPerWindow: number;
  private lastPrune = 0;

  constructor(maxPerWindow: number, windowMs = 60_000) {
    this.maxPerWindow = maxPerWindow;
    this.windowMs = windowMs;
  }

  private hashKey(rawAddress: string): string {
    return createHmac("sha256", this.key).update(rawAddress).digest("hex");
  }

  private prune(now: number): void {
    if (now - this.lastPrune < this.windowMs) return;
    this.lastPrune = now;
    for (const [id, bucket] of this.buckets) {
      if (bucket.resetAt <= now) this.buckets.delete(id);
    }
  }

  allow(rawAddress: string, now = Date.now()): boolean {
    this.prune(now);
    const id = this.hashKey(rawAddress || "unknown");
    const existing = this.buckets.get(id);
    if (!existing || existing.resetAt <= now) {
      this.buckets.set(id, { count: 1, resetAt: now + this.windowMs });
      return true;
    }
    if (existing.count >= this.maxPerWindow) return false;
    existing.count += 1;
    return true;
  }
}
