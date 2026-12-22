import test from "node:test";
import assert from "node:assert/strict";
import {
  captionAssistConfig,
  generateCaptionDrafts,
  localCaptionDrafts,
  transcribeCaptionDirection,
  type CaptionAssistRequest,
} from "../src/services/caption-assist.js";

function context(env: Record<string, string | undefined> = {}) {
  return {
    config: {
      environment: "test",
      frontendUrl: "http://localhost:3032",
      env,
    },
    pool: {},
  } as never;
}

const request: CaptionAssistRequest = {
  mode: "tailor",
  direction: "friendly launch post",
  baseCaption: "Cold brew season starts Monday.",
  accounts: [
    { accountId: "ig", handle: "@coffee", platform: "INSTAGRAM", format: "Carousel" },
    { accountId: "x", handle: "@coffee_x", platform: "X", format: "Post" },
  ],
  media: [{ assetId: "m1", name: "Iced coffee", altText: "Cold brew over ice" }],
  campaign: { name: "Summer launch", offer: "Free delivery" },
};

test("caption assistant configuration is explicit and uses OpenRouter-compatible env", () => {
  assert.equal(captionAssistConfig({}), null);
  const config = captionAssistConfig({ OPENROUTER_API_KEY: "secret" });
  assert.equal(config?.url, "https://openrouter.ai/api/v1");
  assert.equal(config?.model, "openai/gpt-4o-mini");
});

test("caption generation falls back locally when no model is configured", async () => {
  const result = await generateCaptionDrafts(context(), "org_1", request);
  assert.equal(result.provider, "local");
  assert.equal(result.captions.length, 2);
  assert.deepEqual(
    result.captions.map((caption) => caption.accountId),
    ["ig", "x"],
  );
  assert.match(result.captions[0]!.caption, /Swipe for more/i);
  assert.ok(Array.from(result.captions[1]!.caption).length <= 280);
});

test("local tailoring respects the requested single account", () => {
  const captions = localCaptionDrafts({ ...request, targetAccountId: "x" });
  assert.equal(captions.length, 1);
  assert.equal(captions[0]!.accountId, "x");
});

test("model captions are aligned to the selected accounts", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response(
      JSON.stringify({
        choices: [
          {
            message: {
              content: JSON.stringify({
                captions: [{ caption: "Instagram version" }, { caption: "X version" }],
              }),
            },
          },
        ],
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    )) as typeof fetch;
  try {
    const result = await generateCaptionDrafts(
      context({ OPENROUTER_API_KEY: "test-key" }),
      "org_1",
      { ...request, media: [] },
    );
    assert.equal(result.provider, "model");
    assert.deepEqual(result.captions.map((caption) => caption.accountId), ["ig", "x"]);
    assert.deepEqual(result.captions.map((caption) => caption.caption), [
      "Instagram version",
      "X version",
    ]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("voice direction reports a clear unavailable state when no transcription backend is configured", async () => {
  await assert.rejects(
    () => transcribeCaptionDirection(context(), Buffer.from("audio"), "audio/webm"),
    (error: unknown) =>
      error instanceof Error &&
      (error as { code?: string }).code === "caption_transcription_unavailable",
  );
});
