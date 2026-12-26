import { profiles, type Session } from "./identity";

export const SIM_SESSION_KEY = "kasitek:sim-session:v1";

type StoragePort = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function defaultStorage(): StoragePort | undefined {
  if (typeof window === "undefined") return undefined;
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

export type StoredSession = {
  userId: string;
  expiresAt: number | null;
};

export function readStoredSessionRecord(
  storage: StoragePort | undefined = defaultStorage(),
): StoredSession | null {
  try {
    const raw = storage?.getItem(SIM_SESSION_KEY);
    if (!raw) return null;
    if (raw.startsWith("{")) {
      const parsed = JSON.parse(raw) as { userId?: unknown; expiresAt?: unknown } | null;
      if (!parsed || typeof parsed.userId !== "string" || !parsed.userId) return null;
      return {
        userId: parsed.userId,
        expiresAt: typeof parsed.expiresAt === "number" ? parsed.expiresAt : null,
      };
    }
    return { userId: raw, expiresAt: null };
  } catch {
    return null;
  }
}

export function writeStoredSession(
  userId: string,
  expiresAt: number | null = null,
  storage: StoragePort | undefined = defaultStorage(),
): void {
  try {
    if (expiresAt === null) {
      storage?.setItem(SIM_SESSION_KEY, userId);
    } else {
      storage?.setItem(SIM_SESSION_KEY, JSON.stringify({ userId, expiresAt }));
    }
  } catch {
    // Storage can be blocked; the in-memory session still opens for this visit.
  }
}

export function clearStoredSession(storage: StoragePort | undefined = defaultStorage()): void {
  try {
    storage?.removeItem(SIM_SESSION_KEY);
  } catch {
    // Storage can be blocked; the in-memory session still closes for this visit.
  }
}

// The seeded showcase identity is the only account until the simulated
// account lifecycle lands. A stored value never grants membership;
// identity fixtures resolve permissions separately.
export function readEntrySession(
  storage: StoragePort | undefined = defaultStorage(),
): Session {
  try {
    return storage?.getItem(SIM_SESSION_KEY) === profiles.owner.id
      ? { status: "signed-in", user: profiles.owner }
      : { status: "signed-out" };
  } catch {
    return { status: "signed-out" };
  }
}

export function enterDemoSession(
  storage: StoragePort | undefined = defaultStorage(),
): Session {
  writeStoredSession(profiles.owner.id, null, storage);
  return { status: "signed-in", user: profiles.owner };
}

export function endEntrySession(
  storage: StoragePort | undefined = defaultStorage(),
): Session {
  clearStoredSession(storage);
  return { status: "signed-out" };
}
