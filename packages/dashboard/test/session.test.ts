import assert from "node:assert/strict";
import test from "node:test";
import {
  SIM_SESSION_KEY,
  endEntrySession,
  enterDemoSession,
  readEntrySession,
} from "../src/shared/simulation/session";

function memory() {
  const values = new Map<string, string>();
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
    removeItem: (key: string) => {
      values.delete(key);
    },
  };
}

test("public entry starts signed out and Try demo restores the seeded owner", () => {
  const storage = memory();
  assert.equal(readEntrySession(storage).status, "signed-out");

  const opened = enterDemoSession(storage);
  assert.equal(opened.status, "signed-in");
  assert.equal(storage.values.get(SIM_SESSION_KEY), "user_enoch");
  assert.equal(readEntrySession(storage).status, "signed-in");

  endEntrySession(storage);
  assert.equal(storage.values.has(SIM_SESSION_KEY), false);
  assert.equal(readEntrySession(storage).status, "signed-out");
});

test("unknown stored identities and blocked storage stay signed out without clearing workspace keys", () => {
  const storage = memory();
  storage.setItem(SIM_SESSION_KEY, "unknown-user");
  storage.setItem("kasitek:selection:v1:growth:user_enoch", "e2e");
  assert.equal(readEntrySession(storage).status, "signed-out");

  const blocked = () => {
    throw new Error("blocked");
  };
  const unavailable = { getItem: blocked, setItem: blocked, removeItem: blocked };
  assert.equal(readEntrySession(unavailable).status, "signed-out");
  assert.equal(enterDemoSession(unavailable).status, "signed-in");
  assert.equal(endEntrySession(unavailable).status, "signed-out");
  assert.equal(storage.values.get("kasitek:selection:v1:growth:user_enoch"), "e2e");
});
