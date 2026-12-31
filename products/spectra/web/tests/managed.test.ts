import assert from "node:assert/strict";
import { test } from "node:test";
import { ApiError, errorMessage, hasRole } from "../src/lib/managed";
import { safeReturnTo } from "../src/lib/returnTo";

test("hasRole ranks owner > editor > runner > viewer", () => {
  assert.equal(hasRole("owner", "owner"), true);
  assert.equal(hasRole("owner", "editor"), true);
  assert.equal(hasRole("editor", "owner"), false);
  assert.equal(hasRole("editor", "runner"), true);
  assert.equal(hasRole("runner", "editor"), false);
  assert.equal(hasRole("runner", "runner"), true);
  assert.equal(hasRole("runner", "viewer"), true);
  assert.equal(hasRole("viewer", "runner"), false);
  assert.equal(hasRole("viewer", "viewer"), true);
  assert.equal(hasRole(undefined, "viewer"), false);
});

test("errorMessage includes validation issues and falls back for unknown errors", () => {
  const validation = new ApiError(400, "VALIDATION_ERROR", "Invalid request", [
    { path: "name", message: "Name is required" },
    { path: "cases.0.id", message: "Case id must be unique" },
  ]);
  assert.equal(errorMessage(validation), "Invalid request: name: Name is required; cases.0.id: Case id must be unique");
  assert.equal(errorMessage(new ApiError(409, "CONFLICT", "Already exists")), "Already exists");
  assert.equal(errorMessage(new Error("plain failure")), "plain failure");
  assert.equal(errorMessage("text failure"), "text failure");
});

test("safeReturnTo only allows same-origin absolute paths", () => {
  assert.equal(safeReturnTo(null), "/overview");
  assert.equal(safeReturnTo("/runs/abc?tab=1"), "/runs/abc?tab=1");
  assert.equal(safeReturnTo("//evil.example/path"), "/overview");
  assert.equal(safeReturnTo("https://evil.example/path"), "/overview");
  assert.equal(safeReturnTo("/\\evil.example"), "/overview");
  assert.equal(safeReturnTo("/ok\nSet-Cookie: x=1"), "/overview");
  assert.equal(safeReturnTo("relative/path"), "/overview");
  // A crafted returnTo cannot smuggle an invite link to a different URL shape than allowed.
  assert.equal(safeReturnTo("/settings?invite=abc&tab=members"), "/settings?invite=abc&tab=members");
});
