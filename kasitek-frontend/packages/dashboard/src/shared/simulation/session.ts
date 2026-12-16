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
  try {
    storage?.setItem(SIM_SESSION_KEY, profiles.owner.id);
  } catch {
    // Storage can be blocked; the in-memory session still opens for this visit.
  }
  return { status: "signed-in", user: profiles.owner };
}

export function endEntrySession(
  storage: StoragePort | undefined = defaultStorage(),
): Session {
  try {
    storage?.removeItem(SIM_SESSION_KEY);
  } catch {
    // Storage can be blocked; the in-memory session still closes for this visit.
  }
  return { status: "signed-out" };
}
