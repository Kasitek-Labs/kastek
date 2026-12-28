import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup as render } from "react-dom/server";
import { SharedDesignProvider, useDesignKit } from "@kasitek-labs/ui/design-provider";
import { Button } from "@kasitek-labs/ui/button";
import { Badge } from "@kasitek-labs/ui/badge";
import { Input } from "@kasitek-labs/ui/input";
import { Textarea } from "@kasitek-labs/ui/textarea";
import { Separator } from "@kasitek-labs/ui/separator";
import * as shell from "@kasitek/design/shell";

function provider(child) {
  return render(h(SharedDesignProvider, { accent: "ripple", theme: "light" }, child));
}

test("shared UI renders canonical classes inside the provider", () => {
  const form = h(
    "form",
    null,
    h(Input, { name: "name" }),
    h(Textarea, { name: "notes" }),
    h(Badge, { variant: "destructive" }, "Failed"),
    h(Button, null, "Save"),
  );
  const html = provider(form);
  assert.match(html, /kt-btn kt-primary/);
  assert.match(html, /type="submit"/);
  assert.match(html, /kt-badge/);
  assert.equal(html.match(/kt-input/g)?.length, 2);
});

test("shared buttons retain composition, explicit type and loading behaviour", () => {
  const link = provider(h(Button, { asChild: true }, h("a", { href: "/help" }, "Help")));
  assert.match(link, /<a href="\/help"/);
  assert.doesNotMatch(link, /<button/);
  assert.match(link, /kt-btn kt-primary/);
  assert.doesNotMatch(link, /bg-primary|text-primary-foreground/);
  assert.match(
    provider(
      h(
        Button,
        { asChild: true, variant: "outline", size: "sm" },
        h("a", { href: "/help" }, "Help"),
      ),
    ),
    /kt-btn kt-secondary kt-outline bg-transparent kt-sm/,
  );
  assert.match(provider(h(Button, { "aria-busy": true }, "Wait")), /kt-btn kt-primary/);
  const button = provider(
    h(
      Button,
      { type: "button", loading: true, loadingLabel: "Saving", variant: "destructive" },
      "Delete",
    ),
  );
  for (const part of [
    'type="button"',
    'disabled=""',
    'aria-busy="true"',
    "kt-danger",
    "Saving",
  ]) {
    assert.ok(button.includes(part), part);
  }
});

test("optional form attributes and utility overrides survive adaptation", () => {
  assert.match(provider(h(Button, { type: undefined }, "Save")), /type="submit"/);
  assert.match(provider(h(Button, { "aria-busy": true }, "Wait")), /aria-busy="true"/);
  assert.match(provider(h(Badge, { variant: "outline" }, "Tag")), /border/);
  assert.match(provider(h(Textarea, { className: "min-h-36" })), /field-sizing-content min-h-36/);
  assert.match(provider(h(Input, { className: "w-auto" })), /w-auto/);
});

test("button variants, disabled composition and loading/aria-busy stay canonical", () => {
  assert.equal(Button.$$typeof, Symbol.for("react.forward_ref"));

  for (const [variant, token] of [
    ["default", "kt-primary"],
    ["destructive", "kt-danger"],
    ["ghost", "kt-ghost"],
    ["secondary", "kt-secondary"],
  ]) {
    const html = provider(h(Button, { variant }, "Action"));
    assert.match(html, new RegExp(`kt-btn ${token}`), variant);
    assert.doesNotMatch(html, /bg-primary|text-primary-foreground/);
  }

  const outline = provider(h(Button, { variant: "outline" }, "Outline"));
  const secondary = provider(h(Button, { variant: "secondary" }, "Secondary"));
  assert.match(outline, /kt-btn kt-secondary kt-outline/);
  assert.match(outline, /bg-transparent/);
  assert.match(secondary, /kt-btn kt-secondary/);
  assert.doesNotMatch(secondary, /kt-outline/);
  assert.notEqual(outline, secondary);

  const linkVariant = provider(h(Button, { variant: "link" }, "Learn more"));
  assert.match(linkVariant, /kt-btn kt-ghost kt-link/);
  assert.match(linkVariant, /text-\[var\(--kt-accent\)\]/);
  assert.doesNotMatch(linkVariant, /kt-primary|text-primary|bg-primary/);

  for (const size of ["icon", "icon-sm", "icon-lg"]) {
    const icon = provider(h(Button, { size, "aria-label": "Close" }, "x"));
    const sizeToken = size === "icon-sm" ? " kt-sm" : size === "icon-lg" ? " kt-lg" : "";
    assert.match(
      icon,
      new RegExp(`kt-btn kt-primary${sizeToken} kt-icon size-\\[var\\(--kt-control\\)\\]`),
    );
  }

  const override = provider(
    h(Button, { className: "bg-transparent px-8 h-auto w-40" }, "Go"),
  );
  for (const part of ["bg-transparent", "px-8", "h-auto", "w-40"]) {
    assert.ok(override.includes(part), part);
  }

  const disabledAnchor = provider(
    h(Button, { asChild: true, disabled: true }, h("a", { href: "/help" }, "Help")),
  );
  assert.match(disabledAnchor, /<a [^>]*href="\/help"/);
  assert.match(disabledAnchor, /aria-disabled="true"/);
  assert.doesNotMatch(disabledAnchor, /\sdisabled=/);
  assert.doesNotMatch(disabledAnchor, /<button/);

  const loadingAnchor = provider(
    h(
      Button,
      { asChild: true, loading: true, loadingLabel: "Saving" },
      h("a", { href: "/help" }, "Help"),
    ),
  );
  assert.match(loadingAnchor, /<a [^>]*href="\/help"/);
  assert.match(loadingAnchor, /aria-busy="true"/);
  assert.match(loadingAnchor, /aria-disabled="true"/);
  assert.match(loadingAnchor, /class="kt-spinner"/);
  assert.match(loadingAnchor, /Saving/);
  assert.doesNotMatch(loadingAnchor, /Help/);
  assert.doesNotMatch(loadingAnchor, /\sdisabled=/);

  const slotButton = provider(
    h(Button, { asChild: true, type: "reset" }, h("button", null, "Native")),
  );
  assert.match(slotButton, /<button [^>]*type="reset"/);
  assert.match(slotButton, /kt-btn kt-primary/);

  const busyFalseLoading = provider(
    h(Button, { loading: true, "aria-busy": false, loadingLabel: "Working" }, "Save"),
  );
  assert.match(busyFalseLoading, /aria-busy="true"/);
  assert.match(busyFalseLoading, /disabled=""/);
  assert.match(busyFalseLoading, /kt-spinner/);
  assert.match(busyFalseLoading, /Working/);

  const busyOnly = provider(h(Button, { "aria-busy": true }, "Wait"));
  assert.match(busyOnly, /aria-busy="true"/);
  assert.doesNotMatch(busyOnly, /kt-spinner|disabled=""/);

  assert.match(provider(h(Button, { type: "reset" }, "Reset")), /type="reset"/);
  assert.match(provider(h(Button, null, "Save")), /type="submit"/);
});

test("badges map variants to canonical tones and support asChild composition", () => {
  const defaultBadge = provider(h(Badge, null, "Default"));
  assert.match(defaultBadge, /kt-badge kt-badge-default/);
  assert.match(defaultBadge, /data-slot="badge"/);
  assert.match(defaultBadge, /data-variant="default"/);
  assert.match(defaultBadge, /data-tone="neutral"/);
  assert.match(defaultBadge, /bg-\[var\(--kt-ink\)\]/);
  assert.doesNotMatch(defaultBadge, /bg-primary|text-primary-foreground/);

  const secondary = provider(h(Badge, { variant: "secondary" }, "Secondary"));
  assert.match(secondary, /kt-badge kt-badge-secondary/);
  assert.match(secondary, /data-variant="secondary"/);
  assert.match(secondary, /data-tone="neutral"/);
  assert.doesNotMatch(secondary, /bg-\[var\(--kt-ink\)\]/);
  assert.notEqual(defaultBadge, secondary);

  const destructive = provider(h(Badge, { variant: "destructive" }, "Failed"));
  assert.match(destructive, /kt-badge kt-badge-destructive/);
  assert.match(destructive, /data-variant="destructive"/);
  assert.match(destructive, /data-tone="danger"/);
  assert.doesNotMatch(destructive, /bg-destructive/);

  const outline = provider(h(Badge, { variant: "outline" }, "Tag"));
  assert.match(outline, /kt-badge kt-badge-outline/);
  assert.match(outline, /data-variant="outline"/);
  assert.match(outline, /data-tone="neutral"/);
  assert.match(outline, /border-\[1px_solid_var\(--kt-line\)\]/);
  assert.match(outline, /bg-transparent/);
  assert.match(outline, /text-\[var\(--kt-ink\)\]/);
  assert.doesNotMatch(outline, /text-foreground|border-border|bg-primary/);

  const asChild = provider(
    h(Badge, { asChild: true, variant: "secondary" }, h("a", { href: "/tags" }, "Tag")),
  );
  assert.match(asChild, /<a [^>]*href="\/tags"/);
  assert.doesNotMatch(asChild, /<span/);
  assert.match(asChild, /kt-badge kt-badge-secondary/);
  assert.match(asChild, /data-slot="badge"/);
  assert.match(asChild, /data-variant="secondary"/);
  assert.doesNotMatch(asChild, /bg-primary|text-primary-foreground/);

  const outlineLink = provider(
    h(Badge, { asChild: true, variant: "outline" }, h("a", { href: "/tags" }, "Tag")),
  );
  assert.match(outlineLink, /<a [^>]*href="\/tags"/);
  assert.match(outlineLink, /kt-badge kt-badge-outline/);
  assert.match(outlineLink, /border-\[1px_solid_var\(--kt-line\)\]/);

  const override = provider(h(Badge, { className: "bg-transparent px-3" }, "Default"));
  assert.ok(override.includes("bg-transparent"));
  assert.ok(override.includes("px-3"));
});

test("separators keep canonical divider classes, Radix roles and safe labels", () => {
  assert.equal(Separator.$$typeof, Symbol.for("react.forward_ref"));
  assert.equal(Separator.displayName, "Separator");

  const horizontal = provider(h(Separator, { className: "my-4" }));
  assert.match(horizontal, /class="kt-divider my-4"/);
  assert.match(horizontal, /data-slot="separator"/);
  assert.match(horizontal, /data-orientation="horizontal"/);
  assert.match(horizontal, /data-spacing="none"/);
  assert.match(horizontal, /role="presentation"/);
  assert.doesNotMatch(horizontal, /bg-border/);

  const vertical = provider(
    h(Separator, { orientation: "vertical", decorative: false, "aria-label": "Divider" }),
  );
  assert.match(vertical, /data-orientation="vertical"/);
  assert.match(vertical, /role="separator"/);
  assert.match(vertical, /aria-orientation="vertical"/);
  assert.match(vertical, /aria-label="Divider"/);

  const labelled = provider(h(Separator, { label: "Section", spacing: "sm" }));
  assert.match(labelled, /class="kt-divider kt-divider-labelled"/);
  assert.match(labelled, /data-spacing="sm"/);
  assert.match(labelled, /kt-divider-label/);
  assert.match(labelled, />Section</);

  const asChild = provider(
    h(
      Separator,
      { asChild: true, decorative: false, orientation: "vertical" },
      h("a", { href: "#section" }, "Jump"),
    ),
  );
  assert.match(asChild, /<a [^>]*href="#section"/);
  assert.match(asChild, /role="separator"/);
  assert.match(asChild, /aria-orientation="vertical"/);
  assert.match(asChild, /data-orientation="vertical"/);
  assert.match(asChild, /data-slot="separator"/);
  assert.match(asChild, /data-spacing="none"/);
  assert.match(asChild, /kt-divider/);
  assert.doesNotMatch(asChild, /bg-border/);

  const decorativeLink = provider(
    h(Separator, { asChild: true }, h("a", { href: "#section" }, "Jump")),
  );
  assert.match(decorativeLink, /role="presentation"/);
  assert.match(decorativeLink, /kt-divider/);

  const asChildLabelled = provider(
    h(Separator, { asChild: true, label: "Section" }, h("a", { href: "#section" }, "Jump")),
  );
  assert.doesNotMatch(asChildLabelled, /label="Section"/);
  assert.doesNotMatch(asChildLabelled, /kt-divider-label/);
});

test("canonical design kit hook exposes shell primitives inside the provider", () => {
  function Probe() {
    const kit = useDesignKit();
    for (const name of [
      "AppShell",
      "Sidebar",
      "WorkspaceSwitcher",
      "ProductSwitcher",
      "AccountMenu",
    ]) {
      assert.equal(kit[name], shell[name], name);
    }
    return "provider";
  }
  assert.match(provider(h(Probe)), />provider</);
  assert.throws(() => render(h(Probe)), /useDesignKit must be used within/);
});

test("anchor button hover/disabled and adapter hover CSS do not rely on :enabled", () => {
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const readCss = (name) => fs.readFileSync(path.join(__dirname, "../src", name), "utf8");
  const sharedCss = readCss("shared-adapters.css");
  assert.match(
    sharedCss,
    /\.kt-design \.kt-btn:is\(\.kt-secondary, \.kt-ghost\):not\(\.kt-link\):hover:not\(:disabled\):not\(\[aria-disabled="true"\]\)/,
  );
  assert.match(
    sharedCss,
    /\.kt-design \.kt-btn:is\(\.kt-primary, \.kt-danger\):hover:not\(:disabled\):not\(\[aria-disabled="true"\]\)/,
  );
  assert.match(sharedCss, /\.kt-design \.kt-btn\[aria-disabled="true"\]/);
  assert.doesNotMatch(readCss("form-adapters.css"), /:hover:enabled/);
  assert.doesNotMatch(readCss("nav-adapters.css"), /:hover:enabled/);
});
