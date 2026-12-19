import type { ProductId } from "../data/types";
import { selectableWorkspaces, type Session } from "./identity";

type StoragePort = Pick<Storage, "getItem" | "setItem" | "removeItem">;

// A selection is a preference, never a membership grant. Recheck it on every restore.
export function workspaceSelection(session: Session, product: ProductId, storage?: StoragePort) {
  const choices = selectableWorkspaces(session, product);
  const key = session.status === "signed-in" && choices.length
    ? "kasitek:selection:v1:" + product + ":" + session.user.id
    : null;
  let active = choices.at(0);
  let persistent = Boolean(key && storage);
  if (key && storage) {
    try {
      const saved = storage.getItem(key);
      active = choices.find(w => w.id === saved) ?? active;
    } catch {
      persistent = false;
    }
  }

  function select(id: string) {
    const next = choices.find(w => w.id === id);
    if (!next || !key) return false;
    active = next;
    try {
      storage?.setItem(key, id);
    } catch {
      persistent = false;
    }
    return true;
  }

  function reset() {
    active = choices.at(0);
    try {
      if (key) storage?.removeItem(key);
    } catch {
      persistent = false;
    }
  }

  return {
    choices, select, reset,
    get current() { return active; },
    get persistent() { return persistent; },
  };
}
