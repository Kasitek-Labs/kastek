import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DEFAULT_RUN_CONCURRENCY,
  MAX_RUN_CONCURRENCY,
  MIN_RUN_CONCURRENCY,
  parseRunConcurrency,
  runConcurrency,
} from "../src/lib/run-concurrency";
import { managedApi } from "../src/lib/managed";

test("parseRunConcurrency accepts integers from 1 to 50 and rejects everything else", () => {
  assert.equal(DEFAULT_RUN_CONCURRENCY, 4);
  assert.equal(MIN_RUN_CONCURRENCY, 1);
  assert.equal(MAX_RUN_CONCURRENCY, 50);

  assert.equal(parseRunConcurrency("1"), 1);
  assert.equal(parseRunConcurrency(" 12 "), 12);
  assert.equal(parseRunConcurrency("50"), 50);
  assert.equal(parseRunConcurrency(4), 4);

  assert.equal(parseRunConcurrency("0"), null);
  assert.equal(parseRunConcurrency("51"), null);
  assert.equal(parseRunConcurrency("2.5"), null);
  assert.equal(parseRunConcurrency("-3"), null);
  assert.equal(parseRunConcurrency("four"), null);
  assert.equal(parseRunConcurrency(""), null);
  assert.equal(parseRunConcurrency(null), null);
  assert.equal(parseRunConcurrency(undefined), null);
});

test("runConcurrency preserves a stored job value and falls back to the new-job default", () => {
  assert.equal(runConcurrency({ concurrency: 1 }), 1);
  assert.equal(runConcurrency({ concurrency: 17 }), 17);
  assert.equal(runConcurrency({ concurrency: 0 }), DEFAULT_RUN_CONCURRENCY);
  assert.equal(runConcurrency({ concurrency: 99 }), DEFAULT_RUN_CONCURRENCY);
  assert.equal(runConcurrency(null), DEFAULT_RUN_CONCURRENCY);
});

test("managed submitRun sends job concurrency for saved and local suites", async () => {
  const originalFetch = globalThis.fetch;
  const bodies: Array<Record<string, unknown>> = [];
  globalThis.fetch = (async (_input: RequestInfo | URL, init: RequestInit = {}) => {
    bodies.push(JSON.parse(String(init.body)) as Record<string, unknown>);
    return new Response(JSON.stringify({ run: { id: "run-1" }, created: true }), {
      status: 201,
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;
  try {
    await managedApi.submitRun("ws-1", "suite-1", "target-1", "key-1", { concurrency: 4 });
    await managedApi.submitRun("ws-1", "", "target-1", "key-2", {
      concurrency: 12,
      suite: { name: "Local suite", tasks: [] },
    });

    assert.equal(bodies[0]?.suiteId, "suite-1");
    assert.equal(bodies[0]?.concurrency, 4);
    assert.equal(bodies[1]?.suiteId, undefined);
    assert.equal(bodies[1]?.concurrency, 12);
    assert.deepEqual(bodies[1]?.suite, { name: "Local suite", tasks: [] });
  } finally {
    globalThis.fetch = originalFetch;
  }
});
