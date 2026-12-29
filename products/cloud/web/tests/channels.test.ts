import assert from "node:assert/strict";
import test from "node:test";
import { ApiError } from "../src/nexus-ui/api.ts";
import {
  channelConflictRevision,
  channelErrorMessage,
  channelFieldErrorMap,
  channelFieldErrors,
  isChannelRevisionConflict,
} from "../src/nexus-ui/features/channels/channelsApi.ts";
import {
  buildPreviewDocument,
  formatLastEvent,
  limitBoundHint,
  limitFieldMeta,
  readinessLabel,
  readinessTone,
} from "../src/nexus-ui/features/channels/channelUtils.ts";

test("maps structured channel field errors and revision conflicts", () => {
  const invalid = new ApiError(400, "INVALID_CHANNEL_APPEARANCE", "Channel appearance is invalid.", {
    details: {
      fieldErrors: [
        { fieldPath: "appearance.accent", message: "Invalid hex color" },
        { fieldPath: "allowedOrigins[0]", message: "Allowed origin must use https" },
        { fieldPath: "appearance.accent", message: "Duplicate path" },
      ],
    },
  });
  assert.deepEqual(channelFieldErrors(invalid), [
    { fieldPath: "appearance.accent", message: "Invalid hex color" },
    { fieldPath: "allowedOrigins[0]", message: "Allowed origin must use https" },
    { fieldPath: "appearance.accent", message: "Duplicate path" },
  ]);
  assert.deepEqual(channelFieldErrorMap(invalid), {
    "appearance.accent": "Invalid hex color",
    "allowedOrigins[0]": "Allowed origin must use https",
  });
  assert.equal(isChannelRevisionConflict(invalid), false);

  const conflict = new ApiError(409, "REVISION_CONFLICT", "channel was updated concurrently", {
    details: { currentRevision: 4 },
  });
  assert.equal(isChannelRevisionConflict(conflict), true);
  assert.equal(channelConflictRevision(conflict), 4);
  assert.equal(channelErrorMessage(conflict), "Channel changed since it was loaded.");
  assert.equal(channelFieldErrors(conflict).length, 0);
});

test("derives readiness labels and limit metadata from server catalogue values", () => {
  assert.equal(readinessLabel(null), "Ready");
  assert.equal(readinessLabel("AGENT_NOT_DEPLOYED"), "Agent not deployed");
  assert.equal(readinessLabel("MISSING_ORIGINS"), "Add an allowed origin");
  assert.equal(readinessLabel("PUBLIC_URL_UNSET"), "Public URL not configured");
  assert.equal(readinessTone("AGENT_NOT_DEPLOYED"), "warning");
  assert.equal(readinessTone("CHANNEL_PAUSED"), "info");
  assert.equal(readinessTone(null), "success");

  assert.equal(limitFieldMeta("maxMessageChars").label, "Message length");
  assert.equal(limitFieldMeta("customFieldKey").label, "Custom Field Key");
  assert.equal(limitBoundHint({ min: 1, max: 32768, default: 4000 }), "1–32768");
  assert.equal(
    limitBoundHint({ min: 0, max: 100000, default: null, nullable: true }),
    "0–100000 · empty for no cap",
  );
});

test("wraps the server preview script in an isolated document without unescaped script tags", () => {
  const doc = buildPreviewDocument('window.x = "</script><script>alert(1)</script>";');
  assert.match(doc, /^<!doctype html>/);
  assert.match(doc, /<body><script>/);
  assert.match(doc, /<\\\/script>/);
  assert.equal((doc.match(/<\/script>/gi) ?? []).length, 1);
  assert.equal(doc.includes("</script><script>alert(1)"), false);
});

test("formats empty and invalid last-event timestamps safely", () => {
  assert.equal(formatLastEvent(null), "Never");
  assert.equal(formatLastEvent("not-a-date"), "not-a-date");
});
