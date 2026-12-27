import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup as render } from "react-dom/server";
import { Disclosure } from "@kasitek-labs/ui/disclosure";
import {
  DescriptionDetails,
  DescriptionList,
  DescriptionListItem,
  DescriptionTerm,
} from "@kasitek-labs/ui/description-list";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const source = (name) => fs.readFileSync(path.join(__dirname, "../src", name), "utf8");
const packageJson = JSON.parse(
  fs.readFileSync(path.join(__dirname, "../package.json"), "utf8"),
);
const stripComments = (value) =>
  value.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

test("public export map exposes Disclosure and DescriptionList entries", () => {
  for (const entry of ["./disclosure", "./description-list"]) {
    assert.ok(packageJson.exports[entry], `${entry} export exists`);
    assert.match(packageJson.exports[entry].types, /^\.\/dist\/.+\.d\.ts$/);
    assert.match(packageJson.exports[entry].default, /^\.\/dist\/.+\.js$/);
  }
  assert.equal(packageJson.exports["./disclosure"].default, "./dist/disclosure.js");
  assert.equal(packageJson.exports["./description-list"].default, "./dist/description-list.js");
  assert.match(source("index.ts"), /export \* from "\.\/disclosure\.js"/);
  assert.match(source("index.ts"), /export \* from "\.\/description-list\.js"/);
});

test("Disclosure and DescriptionList adapters stay runtime-free and token scoped", () => {
  for (const file of ["disclosure.tsx", "description-list.tsx"]) {
    const src = source(file);
    assert.doesNotMatch(
      src,
      /^import\s+(?!type\b)[^;]*from\s+"@kasitek\/design(?:\/|")/m,
      `${file} must not runtime-import @kasitek/design`,
    );
    assert.doesNotMatch(
      stripComments(src),
      /<dialog[\s>]/,
      `${file} must not use native dialog elements`,
    );
  }
  const css = source("disclosure-adapters.css");
  assert.match(css, /@layer components\s*\{/);
  assert.match(css, /\.kt-design \.kt-disclosure/);
  assert.match(css, /\.kt-design \.kt-description-list/);
  assert.match(source("design.css"), /@import "\.\/disclosure-adapters\.css";/);
});

test("Disclosure preserves native details semantics, attributes and summary classes", () => {
  const html = render(
    h(
      Disclosure,
      {
        summary: "Transcript / turns (2)",
        summaryClassName: "muted small",
        className: "run-log",
        "data-testid": "trial-trajectory-details",
      },
      h("p", null, "Evidence"),
    ),
  );
  const detailsTag = html.match(/<details[^>]*>/)?.[0] ?? "";
  const summaryTag = html.match(/<summary[^>]*>/)?.[0] ?? "";
  assert.match(detailsTag, /class="kt-disclosure run-log"/);
  assert.match(detailsTag, /data-testid="trial-trajectory-details"/);
  assert.match(summaryTag, /class="kt-disclosure-summary muted small"/);
  assert.match(html, />Transcript \/ turns \(2\)<\/summary>/);
  assert.match(html, /<p>Evidence<\/p><\/details>$/);
  assert.doesNotMatch(html, /kt-disclosure-content/);

  const open = render(
    h(
      Disclosure,
      {
        summary: h("strong", null, "Run events"),
        open: true,
        summaryProps: { "aria-live": "polite" },
      },
      h("ol", null, h("li", null, "event")),
    ),
  );
  assert.match(open, /<details[^>]*open=""/);
  assert.match(open, /<summary[^>]*aria-live="polite"/);
  assert.match(open, /<strong>Run events<\/strong>/);
});

test("DescriptionList supports compound grid items and raw semantic children", () => {
  const list = render(
    h(
      DescriptionList,
      { className: "extra" },
      h(
        DescriptionListItem,
        { term: "Server", className: "cell" },
        h("code", null, "s-1"),
      ),
    ),
  );
  assert.match(list, /<dl[^>]*class="kt-description-list extra"/);
  assert.match(list, /<div[^>]*class="kt-description-list-item cell"/);
  assert.match(list, /<dt[^>]*class="kt-description-term"[^>]*>Server<\/dt>/);
  assert.match(list, /<dd[^>]*class="kt-description-details"[^>]*><code>s-1<\/code><\/dd>/);

  const compound = render(
    h(
      DescriptionList,
      null,
      h(DescriptionTerm, null, "Status"),
      h(DescriptionDetails, null, h("span", null, "passed")),
    ),
  );
  assert.match(compound, /<dl[^>]*class="kt-description-list"/);
  assert.match(compound, />Status<\/dt>/);
  assert.match(compound, /<span>passed<\/span><\/dd>/);
});
