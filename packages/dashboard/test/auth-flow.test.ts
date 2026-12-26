import assert from "node:assert/strict";
import test from "node:test";
import {
  changePassword,
  findAccountByEmail,
  requestPasswordReset,
  resendVerification,
  resetPassword,
  signIn,
  signUp,
  verifyEmail,
} from "../src/shared/simulation/actions";
import { createInitialSimState } from "../src/shared/simulation/fixtures";
import { DEMO_PASSWORD } from "../src/shared/simulation/identity";
import { loadSimState, saveSimState, SIM_STATE_KEY } from "../src/shared/simulation/persistence";

const NOW = Date.parse("2026-12-07T10:45:00+02:00");

test("signup, resend, old link rejection and verification", () => {
  let state = createInitialSimState(NOW);
  const result = signUp(
    state,
    {
      product: "growth",
      name: "New Creator",
      email: "new@example.com",
      password: "demo-password-123",
      planId: "growth",
      cadence: "annual",
    },
    NOW,
  );
  assert.equal(result.error, undefined);
  assert.ok(result.challenge);
  assert.equal(result.state.pendingSignup?.cadence, "annual");
  state = result.state;
  assert.equal(findAccountByEmail(state, "new@example.com")?.emailVerified, false);

  // Raw passwords are never stored in the local simulation.
  const account = findAccountByEmail(state, "new@example.com")!;
  assert.notEqual(account.passwordHash, "demo-password-123");

  const firstToken = result.challenge!.token;
  const resent = resendVerification(state, "new@example.com", NOW + 1000);
  assert.ok(resent.challenge);
  state = resent.state;
  assert.notEqual(firstToken, resent.challenge!.token);

  const oldLink = verifyEmail(state, firstToken, NOW + 2000);
  assert.equal(oldLink.error, "used_token");
  state = oldLink.state;

  const verified = verifyEmail(state, resent.challenge!.token, NOW + 3000);
  assert.equal(verified.error, undefined);
  assert.equal(verified.userId, account.id);
  state = verified.state;
  assert.equal(findAccountByEmail(state, "new@example.com")?.emailVerified, true);
  assert.equal(verifyEmail(state, resent.challenge!.token, NOW + 4000).error, "already_verified");
});

test("expired verification links and duplicate signup addresses are rejected", () => {
  let state = createInitialSimState(NOW);
  const result = signUp(
    state,
    { product: "growth", name: "Late", email: "late@example.com", password: "demo-password-123" },
    NOW,
  );
  state = result.state;
  const expired = verifyEmail(state, result.challenge!.token, NOW + 16 * 60_000);
  assert.equal(expired.error, "expired_token");
  const duplicate = signUp(
    state,
    { product: "growth", name: "Late Again", email: "late@example.com", password: "demo-password-123" },
    NOW,
  );
  assert.equal(duplicate.error, "email_in_use");
});

test("sign in distinguishes invalid credentials, unverified accounts and valid presets", () => {
  let state = createInitialSimState(NOW);
  const signedUp = signUp(
    state,
    { product: "growth", name: "Pending", email: "pending@example.com", password: "demo-password-123" },
    NOW,
  );
  state = signedUp.state;
  assert.equal(signIn(state, "pending@example.com", "demo-password-123", NOW).error, "verification_required");
  assert.equal(signIn(state, "pending@example.com", "wrong-password", NOW).error, "invalid_credentials");
  assert.equal(signIn(state, "missing@example.com", "demo-password-123", NOW).error, "invalid_credentials");
  const owner = signIn(state, "iamenochchirima@gmail.com", DEMO_PASSWORD, NOW);
  assert.equal(owner.error, undefined);
  assert.equal(owner.userId, "user_enoch");
});

test("password recovery is neutral, single-use, expiring and invalidates earlier links", () => {
  let state = createInitialSimState(NOW);
  const unknown = requestPasswordReset(state, "nobody@example.com", NOW);
  assert.equal(unknown.challenge, undefined);
  state = unknown.state;

  const first = requestPasswordReset(state, "ari@example.com", NOW);
  assert.ok(first.challenge);
  state = first.state;
  const second = requestPasswordReset(state, "ari@example.com", NOW + 1000);
  assert.ok(second.challenge);
  state = second.state;
  assert.equal(resetPassword(state, first.challenge!.token, "new-password-123", NOW + 2000).error, "used_token");

  const reset = resetPassword(state, second.challenge!.token, "new-password-123", NOW + 3000);
  assert.equal(reset.error, undefined);
  state = reset.state;
  assert.equal(resetPassword(state, second.challenge!.token, "another-password-1", NOW + 4000).error, "used_token");
  assert.equal(signIn(state, "ari@example.com", DEMO_PASSWORD, NOW + 5000).error, "invalid_credentials");
  assert.equal(signIn(state, "ari@example.com", "new-password-123", NOW + 5000).error, undefined);

  const late = requestPasswordReset(state, "ari@example.com", NOW + 6000);
  assert.equal(
    resetPassword(late.state, late.challenge!.token, "new-password-456", NOW + 6000 + 16 * 60_000).error,
    "expired_token",
  );
  const changed = changePassword(state, "user_enoch", DEMO_PASSWORD, "owner-password-1");
  assert.equal(changed.error, undefined);
  assert.equal(changePassword(changed.state, "user_enoch", "wrong", "owner-password-2").error, "invalid_credentials");
});

test("persistence round-trips state and reports corrupt or stale versions without overwriting", () => {
  const values = new Map<string, string>();
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
    removeItem: (key: string) => {
      values.delete(key);
    },
  };
  const state = createInitialSimState(NOW);
  state.clockOffsetMs = 1234;
  assert.equal(saveSimState(state, storage), true);
  const loaded = loadSimState(storage, NOW);
  assert.equal(loaded.problem, null);
  assert.equal(loaded.state.clockOffsetMs, 1234);

  values.set(SIM_STATE_KEY, "{bad json");
  const corrupt = loadSimState(storage, NOW);
  assert.equal(corrupt.problem, "corrupt");
  assert.equal(values.get(SIM_STATE_KEY), "{bad json");

  values.set(SIM_STATE_KEY, JSON.stringify({ ...state, version: 1 }));
  assert.equal(loadSimState(storage, NOW).problem, "version");
});
