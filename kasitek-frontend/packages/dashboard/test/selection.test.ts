import assert from "node:assert/strict";
import test from "node:test";
import { profiles, type Session } from "../src/shared/simulation/identity";
import { workspaceSelection } from "../src/shared/simulation/selection";

const owner: Session = { status: "signed-in", user: profiles.owner };
const creator: Session = { status: "signed-in", user: profiles.creator };

function memory() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  };
}

test("selections restore independently by user and product, with a repeatable local reset", () => {
  const storage = memory();
  const growth = () => workspaceSelection(owner, "growth", storage);
  const personal = () => workspaceSelection(creator, "growth", storage);
  assert.ok(growth().select("e2e"));
  assert.ok(personal().select("personal-ari"));
  assert.equal(growth().current?.id, "e2e");
  assert.equal(workspaceSelection(owner, "agency", storage).current?.id, "agency-studio");
  growth().reset();
  growth().reset();
  assert.equal(growth().current?.id, "labs");
  assert.equal(personal().current?.id, "personal-ari");
});

test("missing, unauthorized and stale preferences never select a foreign workspace", () => {
  const storage = { ...memory(), getItem: () => "personal-ari" };
  const selection = workspaceSelection(owner, "growth", storage);
  assert.equal(selection.select("personal-ari"), false);
  assert.equal(selection.current?.id, "labs");
  const guest = workspaceSelection({ status: "signed-out" }, "growth", storage);
  assert.equal(guest.current, undefined);
  assert.equal(guest.select("labs"), false);
});

test("blocked storage still permits in-memory switching", () => {
  const blocked = () => { throw new Error("blocked"); };
  const selection = workspaceSelection(owner, "growth", {
    getItem: blocked, setItem: blocked, removeItem: blocked,
  });
  assert.equal(selection.persistent, false);
  assert.ok(selection.select("e2e"));
  assert.equal(selection.current?.id, "e2e");
  selection.reset();
  assert.equal(selection.current?.id, "labs");
});
