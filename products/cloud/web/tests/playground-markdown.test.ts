import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MarkdownContent, sanitizeMarkdownUrl } from "../src/nexus-ui/features/MarkdownContent.tsx";

function renderMarkdown(content: string): string {
  return renderToStaticMarkup(createElement(MarkdownContent, { content }));
}

test("renders CommonMark and GFM elements without exposing raw markup syntax", () => {
  const markdown = [
    "# Plan heading",
    "",
    "Paragraph with **bold**, *italic*, ~~strike~~, `inline`, [safe link](https://example.com/docs), and [anchor](#section).  ",
    "Hard break follows.",
    "",
    "- bullet item",
    "- [x] finished task",
    "- [ ] open task",
    "",
    "1. first step",
    "2. second step",
    "",
    "> quoted guidance",
    "",
    "```ts",
    "const x = 1 < 2;",
    "```",
    "",
    "| Day | Focus |",
    "| --- | --- |",
    "| 1 | Reconnect |",
    "| 2 | Follow up |",
    "",
    "---",
    "",
    "Footnote reference[^1].",
    "",
    "[^1]: Footnote detail.",
    "",
    "![Tracking pixel](https://tracker.example/pixel.png)",
  ].join("\n");
  const html = renderMarkdown(markdown);
  assert.match(html, /<h1>Plan heading<\/h1>/);
  assert.match(html, /<strong>bold<\/strong>/);
  assert.match(html, /<em>italic<\/em>/);
  assert.match(html, /<del>strike<\/del>/);
  assert.match(html, /<code class="pg-inline-code">inline<\/code>/);
  assert.match(html, /<a href="https:\/\/example\.com\/docs" target="_blank" rel="noopener noreferrer nofollow">safe link<\/a>/);
  assert.match(html, /<a href="#section">anchor<\/a>/);
  assert.match(html, /<br\/>/);
  assert.match(html, /<ul[^>]*>/);
  assert.match(html, /<ol>/);
  assert.match(html, /role="checkbox"/);
  assert.match(html, /aria-label="Task item"/);
  assert.match(html, /<blockquote>/);
  assert.match(html, /pg-code-block/);
  assert.match(html, /<span class="pg-code-lang">ts<\/span>/);
  assert.match(html, /aria-label="Copy code"/);
  assert.match(html, /const x = 1 &lt; 2;/);
  assert.match(html, /pg-table-scroll/);
  assert.match(html, /<table[^>]*data-slot="table"/);
  assert.match(html, /<th[^>]*>Day<\/th>/);
  assert.match(html, /<th[^>]*>Focus<\/th>/);
  assert.match(html, /<td[^>]*>Reconnect<\/td>/);
  assert.doesNotMatch(html, /\snode="/);
  assert.match(html, /<hr\/>/);
  assert.match(html, /data-footnotes|<section[^>]*footnotes/);
  assert.match(html, /Footnote reference/);
  assert.match(html, /Footnote detail\./);
  assert.match(html, /pg-image-prompt/);
  assert.match(html, /Load image/);
  assert.match(html, /tracker\.example/);
  // External images are click-to-load: no img request is rendered up front.
  assert.equal(html.includes("<img"), false);
  assert.equal(html.includes("src=\"https://tracker.example/pixel.png\""), false);
  // Raw Markdown syntax must not leak into the rendered text.
  assert.equal(html.includes("**bold**"), false);
  assert.equal(html.includes("| --- |"), false);
  assert.equal(html.includes("`inline`"), false);
});

test("does not render raw HTML or unsafe link and image protocols", () => {
  const markdown = [
    "<script>alert('xss')</script>",
    "",
    "<img src=x onerror=\"alert('xss')\">",
    "",
    "<a href=\"javascript:alert(1)\">raw html link</a>",
    "",
    "[js](javascript:alert(1)) [data](data:text/html,<script>alert(1)</script>) [vb](vbscript:msgbox(1)) [ok](https://ok.example)",
    "",
    "![bad](javascript:alert(1)) ![data](data:image/svg+xml;base64,AAAA)",
  ].join("\n");
  const html = renderMarkdown(markdown);
  assert.equal(html.includes("<script"), false);
  assert.equal(html.toLowerCase().includes("onerror"), false);
  assert.equal(html.includes("javascript:"), false);
  assert.equal(html.includes("data:text/html"), false);
  assert.equal(html.includes("src=\"data:image"), false);
  assert.equal(html.includes("vbscript:"), false);
  assert.equal(html.includes("<img"), false);
  assert.equal(html.includes("href=\"\""), false);
  assert.match(html, /pg-link-blocked/);
  assert.match(html, /Image blocked/);
  assert.match(html, /href="https:\/\/ok\.example"/);
});

test("sanitizes Markdown URLs by context", () => {
  assert.equal(sanitizeMarkdownUrl("https://example.com/a.png", "image"), "https://example.com/a.png");
  assert.equal(sanitizeMarkdownUrl("//cdn.example.com/a.png", "image"), "https://cdn.example.com/a.png");
  assert.equal(sanitizeMarkdownUrl("http://example.com", "link"), "http://example.com");
  assert.equal(sanitizeMarkdownUrl("mailto:test@example.com", "link"), "mailto:test@example.com");
  assert.equal(sanitizeMarkdownUrl("#footnote-1", "link"), "#footnote-1");
  assert.equal(sanitizeMarkdownUrl("/relative/path", "link"), "/relative/path");
  assert.equal(sanitizeMarkdownUrl("mailto:test@example.com", "image"), null);
  assert.equal(sanitizeMarkdownUrl("javascript:alert(1)", "link"), null);
  assert.equal(sanitizeMarkdownUrl("JaVaScRiPt:alert(1)", "link"), null);
  assert.equal(sanitizeMarkdownUrl("data:text/html,<script>", "link"), null);
  assert.equal(sanitizeMarkdownUrl("vbscript:msgbox(1)", "link"), null);
  assert.equal(sanitizeMarkdownUrl("file:///etc/passwd", "link"), null);
  assert.equal(sanitizeMarkdownUrl("java\nscript:alert(1)", "link"), null);
  assert.equal(sanitizeMarkdownUrl("data:image/png;base64,AAAA", "image"), null);
  assert.equal(sanitizeMarkdownUrl("", "link"), null);
});
