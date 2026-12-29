import test from "node:test";
import assert from "node:assert/strict";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PlainMessageContent, numberedCitations } from "../src/components/admin/plain-message-content";

test("plain message content numbers citations without a shared design provider", () => {
  const html = renderToStaticMarkup(
    React.createElement(PlainMessageContent, { text: "Hello [E123] [E123] [E0123456789abcdef0123456789abcdef]" }),
  );

  assert.match(html, /^<p class="[^"]*whitespace-pre-wrap[^"]*">Hello \[1\] \[1\] \[2\]<\/p>$/);
  assert.doesNotMatch(html, /kt-design|data-slot="dialog/);
  assert.equal(numberedCitations("No citations here"), "No citations here");
});
