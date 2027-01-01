import assert from "node:assert/strict";
import test from "node:test";
import { resolveWidgetScriptUrl } from "../src/lib/site-config.ts";

test("resolveWidgetScriptUrl accepts trimmed http and https URLs", () => {
  assert.equal(
    resolveWidgetScriptUrl("  http://127.0.0.1:4301/v1/public/widgets/wk_test/widget.js  "),
    "http://127.0.0.1:4301/v1/public/widgets/wk_test/widget.js",
  );
  assert.equal(
    resolveWidgetScriptUrl("https://nexus-agents.kasitek.co.za/v1/public/widgets/wk_live/widget.js"),
    "https://nexus-agents.kasitek.co.za/v1/public/widgets/wk_live/widget.js",
  );
});

test("resolveWidgetScriptUrl rejects empty, malformed, and non-http URLs", () => {
  assert.equal(resolveWidgetScriptUrl(undefined), null);
  assert.equal(resolveWidgetScriptUrl(""), null);
  assert.equal(resolveWidgetScriptUrl("   "), null);
  assert.equal(resolveWidgetScriptUrl("/relative/widget.js"), null);
  assert.equal(resolveWidgetScriptUrl("not a url"), null);
  assert.equal(resolveWidgetScriptUrl("javascript:alert(1)"), null);
});
