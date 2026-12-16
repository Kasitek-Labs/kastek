import { createInitialSimState, SIM_FIXTURE_VERSION } from "./fixtures";
import type { SimState } from "./types";

export const SIM_STATE_KEY = "kasitek:sim-state:v2";
export const SIM_STATE_VERSION = 2;

type StoragePort = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function defaultStorage(): StoragePort | undefined {
  if (typeof window === "undefined") return undefined;
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

export type LoadedSimState = {
  state: SimState;
  problem: "corrupt" | "version" | "storage" | null;
};

export function loadSimState(
  storage: StoragePort | undefined = defaultStorage(),
  now = Date.parse("2026-12-07T10:45:00+02:00"),
): LoadedSimState {
  if (!storage) return { state: createInitialSimState(now), problem: "storage" };
  let raw: string | null;
  try {
    raw = storage.getItem(SIM_STATE_KEY);
  } catch {
    return { state: createInitialSimState(now), problem: "storage" };
  }
  if (raw === null) return { state: createInitialSimState(now), problem: null };
  try {
    const parsed = JSON.parse(raw) as Partial<SimState> | null;
    if (!parsed || typeof parsed !== "object") {
      return { state: createInitialSimState(now), problem: "corrupt" };
    }
    if (parsed.version !== SIM_STATE_VERSION || parsed.fixtureVersion !== SIM_FIXTURE_VERSION) {
      return { state: createInitialSimState(now), problem: "version" };
    }
    const initial = createInitialSimState(now);
    const state: SimState = {
      ...initial,
      ...parsed,
      version: SIM_STATE_VERSION,
      accounts: Array.isArray(parsed.accounts) ? parsed.accounts : initial.accounts,
      workspaces: Array.isArray(parsed.workspaces) ? parsed.workspaces : initial.workspaces,
      memberships: Array.isArray(parsed.memberships) ? parsed.memberships : initial.memberships,
      invitations: Array.isArray(parsed.invitations) ? parsed.invitations : initial.invitations,
      clients: Array.isArray(parsed.clients) ? parsed.clients : initial.clients,
      subscriptions: Array.isArray(parsed.subscriptions)
        ? parsed.subscriptions
        : initial.subscriptions,
      paymentMethods: Array.isArray(parsed.paymentMethods)
        ? parsed.paymentMethods
        : initial.paymentMethods,
      invoices: Array.isArray(parsed.invoices) ? parsed.invoices : initial.invoices,
      quotes: Array.isArray(parsed.quotes) ? parsed.quotes : initial.quotes,
      operations: Array.isArray(parsed.operations) ? parsed.operations : initial.operations,
      upgradeRequests: Array.isArray(parsed.upgradeRequests)
        ? parsed.upgradeRequests
        : initial.upgradeRequests,
      ownershipTransfers: Array.isArray(parsed.ownershipTransfers)
        ? parsed.ownershipTransfers
        : initial.ownershipTransfers,
      challenges: Array.isArray(parsed.challenges) ? parsed.challenges : initial.challenges,
      pendingSignup: parsed.pendingSignup ?? null,
      clockOffsetMs:
        typeof parsed.clockOffsetMs === "number" && Number.isFinite(parsed.clockOffsetMs)
          ? parsed.clockOffsetMs
          : 0,
      injections: { ...initial.injections, ...(parsed.injections ?? {}) },
      scenario: typeof parsed.scenario === "string" ? parsed.scenario : initial.scenario,
    };
    return { state, problem: null };
  } catch {
    return { state: createInitialSimState(now), problem: "corrupt" };
  }
}

export function saveSimState(
  state: SimState,
  storage: StoragePort | undefined = defaultStorage(),
): boolean {
  if (!storage) return false;
  try {
    storage.setItem(SIM_STATE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

export function clearSimState(storage: StoragePort | undefined = defaultStorage()) {
  try {
    storage?.removeItem(SIM_STATE_KEY);
  } catch {
    // Ignore blocked storage.
  }
}

export function resetSimState(
  storage: StoragePort | undefined = defaultStorage(),
  now = Date.parse("2026-12-07T10:45:00+02:00"),
): SimState {
  const state = createInitialSimState(now);
  saveSimState(state, storage);
  return state;
}
