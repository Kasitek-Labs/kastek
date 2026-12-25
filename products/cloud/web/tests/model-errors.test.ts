import test from "node:test";
import assert from "node:assert/strict";
import {
  MODEL_CREDITS_MESSAGE,
  MODEL_PLAN_MESSAGE,
  modelBillingAction,
  modelErrorMessage,
} from "../src/nexus-ui/features/modelErrors.ts";

test("model error messages map billing gateway errors to concise actions", () => {
  assert.equal(
    modelErrorMessage(
      JSON.stringify({
        error: { code: "INSUFFICIENT_CREDITS", message: "Insufficient AI credits for this model" },
      }),
    ),
    MODEL_CREDITS_MESSAGE,
  );
  assert.equal(
    modelErrorMessage(
      JSON.stringify({
        error: { code: "PLAN_REQUIRED", message: "Upgrade to a paid plan to use this model" },
      }),
    ),
    MODEL_PLAN_MESSAGE,
  );
  assert.equal(
    modelErrorMessage("Request failed: INSUFFICIENT_CREDITS (HTTP 402)"),
    MODEL_CREDITS_MESSAGE,
  );
  assert.equal(
    modelErrorMessage("upstream returned HTTP 402", "PLAN_REQUIRED"),
    MODEL_PLAN_MESSAGE,
  );
  assert.equal(
    modelErrorMessage(
      JSON.stringify({
        error: { code: "BILLING_NOT_CONFIGURED", message: "Billing is not configured" },
      }),
    ),
    "Paid models are not configured on this gateway.",
  );
  assert.equal(
    modelErrorMessage(
      JSON.stringify({ error: { code: "BILLING_UNAVAILABLE", message: "Unavailable" } }),
    ),
    "Billing is temporarily unavailable. Try again.",
  );
});

test("model error messages preserve existing free-model guidance and truncate raw text", () => {
  assert.equal(
    modelErrorMessage(JSON.stringify({ error: { code: "MODEL_NOT_ALLOWED", message: "nope" } })),
    "This model is not available for Nexus Default.",
  );
  assert.equal(
    modelErrorMessage(
      JSON.stringify({
        error: { code: "INFERENCE_UPSTREAM_REJECTED", message: "The free model could not complete this request" },
      }),
    ),
    "OpenRouter could not serve this model right now. Try another free model or openrouter/free.",
  );
  assert.equal(
    modelErrorMessage("Model provider returned transient HTTP 503"),
    "The model is temporarily unavailable. Try again or switch to openrouter/free.",
  );
  assert.equal(
    modelErrorMessage(JSON.stringify({ error: { code: "SOMETHING_ELSE", message: "Try again soon" } })),
    "Try again soon",
  );
  assert.equal(
    modelErrorMessage(null),
    "The model request failed. Try another model or openrouter/free.",
  );
  const long = "x".repeat(300);
  const truncated = modelErrorMessage(long);
  assert.equal(truncated.length, 241);
  assert.ok(truncated.endsWith("…"));
});

test("billing actions identify top-up and upgrade messages", () => {
  assert.equal(modelBillingAction(MODEL_CREDITS_MESSAGE), "credits");
  assert.equal(modelBillingAction(MODEL_PLAN_MESSAGE), "upgrade");
  assert.equal(modelBillingAction("Something else"), null);
  assert.equal(modelBillingAction(null), null);
});
