import test from "node:test";
import assert from "node:assert/strict";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AgentMessageContent } from "@kasitek-labs/ui/agent";

test("plain AgentMessageContent renders without a shared design provider", () => {
  const html = renderToStaticMarkup(
    React.createElement(AgentMessageContent, { text: "Hello [E123]", format: "plain" }),
  );

  assert.match(html, /^<p class="[^"]*whitespace-pre-wrap[^"]*">Hello \[1\]<\/p>$/);
  assert.doesNotMatch(html, /kt-design|data-slot="dialog/);
});
