import assert from "node:assert/strict";
import test from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup as render } from "react-dom/server";
import { SharedDesignProvider } from "@kasitek-labs/ui/design-provider";
import { Button } from "@kasitek-labs/ui/button";
import { Badge } from "@kasitek-labs/ui/badge";
import { Input } from "@kasitek-labs/ui/input";
import { Textarea } from "@kasitek-labs/ui/textarea";
import { Separator } from "@kasitek-labs/ui/separator";

function pilot(child) {
  return render(h(SharedDesignProvider, { accent: "ripple", theme: "light" }, child));
}

test("the same UI imports switch only inside an opted-in tree", () => {
  const form = h("form", null, h(Input, {name:"name"}), h(Textarea, {name:"notes"}),
    h(Badge, {variant:"destructive"}, "Failed"), h(Button, null, "Save"));
  assert.doesNotMatch(render(form), /kt-(btn|input|badge)/);
  const html = pilot(form);
  assert.match(html, /kt-btn kt-primary/);
  assert.match(html, /type="submit"/);
  assert.match(html, /kt-badge/);
  assert.equal(html.match(/kt-input/g)?.length, 2);
  assert.doesNotMatch(render(form), /kt-(btn|input|badge)/);
});

test("shared buttons retain composition, explicit type and loading behaviour", () => {
  const link = pilot(h(Button, {asChild:true}, h("a", {href:"/help"}, "Help")));
  assert.match(link, /<a href="\/help"/);
  assert.doesNotMatch(link, /<button/);
  assert.match(link, /kt-btn kt-primary/);
  assert.doesNotMatch(link, /bg-primary|text-primary-foreground/);
  assert.match(pilot(h(Button, { asChild: true, variant: "outline", size: "sm" }, h("a", { href: "/help" }, "Help"))), /kt-btn kt-secondary kt-sm/);
  assert.match(pilot(h(Button, { "aria-busy": true }, "Wait")), /kt-btn kt-primary/);
  const button = pilot(h(Button, {type:"button", loading:true, loadingLabel:"Saving", variant:"destructive"}, "Delete"));
  for (const part of ['type="button"', 'disabled=""', 'aria-busy="true"', 'kt-danger', 'Saving'])
    assert.ok(button.includes(part), part);
});

test("optional form attributes and utility overrides survive adaptation", () => {
  assert.match(pilot(h(Button, { type: undefined }, "Save")), /type="submit"/);
  assert.match(pilot(h(Button, { "aria-busy": true }, "Wait")), /aria-busy="true"/);
  assert.match(pilot(h(Badge, { variant: "outline" }, "Tag")), /border/);
  assert.match(pilot(h(Textarea, { className: "min-h-36" })), /field-sizing-content min-h-36/);
  assert.match(pilot(h(Input, { className: "w-auto" })), /w-auto/);
});

test("button variants, disabled composition and loading/aria-busy stay canonical", () => {
  assert.equal(Button.$$typeof, Symbol.for("react.forward_ref"));

  for (const [variant, token] of [
    ["default", "kt-primary"],
    ["destructive", "kt-danger"],
    ["ghost", "kt-ghost"],
    ["secondary", "kt-secondary"],
  ]) {
    const html = pilot(h(Button, { variant }, "Action"));
    assert.match(html, new RegExp(`kt-btn ${token}`), variant);
    assert.doesNotMatch(html, /bg-primary|text-primary-foreground/);
  }

  const outline = pilot(h(Button, { variant: "outline" }, "Outline"));
  const secondary = pilot(h(Button, { variant: "secondary" }, "Secondary"));
  assert.match(outline, /kt-btn kt-secondary kt-outline/);
  assert.match(outline, /bg-transparent/);
  assert.match(secondary, /kt-btn kt-secondary/);
  assert.doesNotMatch(secondary, /kt-outline/);
  assert.notEqual(outline, secondary);

  const linkVariant = pilot(h(Button, { variant: "link" }, "Learn more"));
  assert.match(linkVariant, /kt-btn kt-ghost kt-link/);
  assert.match(linkVariant, /text-\[var\(--kt-accent\)\]/);
  assert.doesNotMatch(linkVariant, /kt-primary|text-primary|bg-primary/);

  for (const size of ["icon", "icon-sm", "icon-lg"]) {
    const icon = pilot(h(Button, { size, "aria-label": "Close" }, "x"));
    const sizeToken = size === "icon-sm" ? " kt-sm" : size === "icon-lg" ? " kt-lg" : "";
    assert.match(icon, new RegExp(`kt-btn kt-primary${sizeToken} kt-icon size-\\[var\\(--kt-control\\)\\]`));
  }

  const override = pilot(h(Button, { className: "bg-transparent px-8 h-auto w-40" }, "Go"));
  for (const part of ["bg-transparent", "px-8", "h-auto", "w-40"])
    assert.ok(override.includes(part), part);

  const disabledAnchor = pilot(h(Button, { asChild: true, disabled: true }, h("a", { href: "/help" }, "Help")));
  assert.match(disabledAnchor, /<a [^>]*href="\/help"/);
  assert.match(disabledAnchor, /aria-disabled="true"/);
  assert.doesNotMatch(disabledAnchor, /\sdisabled=/);
  assert.doesNotMatch(disabledAnchor, /<button/);

  const loadingAnchor = pilot(h(Button, { asChild: true, loading: true, loadingLabel: "Saving" }, h("a", { href: "/help" }, "Help")));
  assert.match(loadingAnchor, /<a [^>]*href="\/help"/);
  assert.match(loadingAnchor, /aria-busy="true"/);
  assert.match(loadingAnchor, /aria-disabled="true"/);
  assert.match(loadingAnchor, /class="kt-spinner"/);
  assert.match(loadingAnchor, /Saving/);
  assert.doesNotMatch(loadingAnchor, /Help/);
  assert.doesNotMatch(loadingAnchor, /\sdisabled=/);

  const slotButton = pilot(h(Button, { asChild: true, type: "reset" }, h("button", null, "Native")));
  assert.match(slotButton, /<button [^>]*type="reset"/);
  assert.match(slotButton, /kt-btn kt-primary/);

  const busyFalseLoading = pilot(h(Button, { loading: true, "aria-busy": false, loadingLabel: "Working" }, "Save"));
  assert.match(busyFalseLoading, /aria-busy="true"/);
  assert.match(busyFalseLoading, /disabled=""/);
  assert.match(busyFalseLoading, /kt-spinner/);
  assert.match(busyFalseLoading, /Working/);

  const busyOnly = pilot(h(Button, { "aria-busy": true }, "Wait"));
  assert.match(busyOnly, /aria-busy="true"/);
  assert.doesNotMatch(busyOnly, /kt-spinner|disabled=""/);

  assert.match(pilot(h(Button, { type: "reset" }, "Reset")), /type="reset"/);
  assert.match(pilot(h(Button, null, "Save")), /type="submit"/);

  const fallback = render(h(Button, { loading: true, loadingLabel: "Working" }, "Save"));
  assert.match(fallback, /type="submit"/);
  assert.match(fallback, /disabled=""/);
  assert.match(fallback, /aria-busy="true"/);
  assert.match(fallback, /Working/);
  assert.doesNotMatch(fallback, /kt-btn/);

  const fallbackAnchor = render(h(Button, { asChild: true, disabled: true }, h("a", { href: "/help" }, "Help")));
  assert.match(fallbackAnchor, /aria-disabled="true"/);
  assert.doesNotMatch(fallbackAnchor, /\sdisabled=/);
  assert.match(fallbackAnchor, /bg-primary/);
});

test("badges map variants to canonical tones and support asChild composition", () => {
  const defaultBadge = pilot(h(Badge, null, "Default"));
  assert.match(defaultBadge, /kt-badge kt-badge-default/);
  assert.match(defaultBadge, /data-slot="badge"/);
  assert.match(defaultBadge, /data-variant="default"/);
  assert.match(defaultBadge, /data-tone="neutral"/);
  assert.match(defaultBadge, /bg-\[var\(--kt-ink\)\]/);
  assert.doesNotMatch(defaultBadge, /bg-primary|text-primary-foreground/);

  const secondary = pilot(h(Badge, { variant: "secondary" }, "Secondary"));
  assert.match(secondary, /kt-badge kt-badge-secondary/);
  assert.match(secondary, /data-variant="secondary"/);
  assert.match(secondary, /data-tone="neutral"/);
  assert.doesNotMatch(secondary, /bg-\[var\(--kt-ink\)\]/);
  assert.notEqual(defaultBadge, secondary);

  const destructive = pilot(h(Badge, { variant: "destructive" }, "Failed"));
  assert.match(destructive, /kt-badge kt-badge-destructive/);
  assert.match(destructive, /data-variant="destructive"/);
  assert.match(destructive, /data-tone="danger"/);
  assert.doesNotMatch(destructive, /bg-destructive/);

  const outline = pilot(h(Badge, { variant: "outline" }, "Tag"));
  assert.match(outline, /kt-badge kt-badge-outline/);
  assert.match(outline, /data-variant="outline"/);
  assert.match(outline, /data-tone="neutral"/);
  assert.match(outline, /border-\[1px_solid_var\(--kt-line\)\]/);
  assert.match(outline, /bg-transparent/);
  assert.match(outline, /text-\[var\(--kt-ink\)\]/);
  assert.doesNotMatch(outline, /text-foreground|border-border|bg-primary/);

  const asChild = pilot(h(Badge, { asChild: true, variant: "secondary" }, h("a", { href: "/tags" }, "Tag")));
  assert.match(asChild, /<a [^>]*href="\/tags"/);
  assert.doesNotMatch(asChild, /<span/);
  assert.match(asChild, /kt-badge kt-badge-secondary/);
  assert.match(asChild, /data-slot="badge"/);
  assert.match(asChild, /data-variant="secondary"/);
  assert.doesNotMatch(asChild, /bg-primary|text-primary-foreground/);

  const outlineLink = pilot(h(Badge, { asChild: true, variant: "outline" }, h("a", { href: "/tags" }, "Tag")));
  assert.match(outlineLink, /<a [^>]*href="\/tags"/);
  assert.match(outlineLink, /kt-badge kt-badge-outline/);
  assert.match(outlineLink, /border-\[1px_solid_var\(--kt-line\)\]/);

  const override = pilot(h(Badge, { className: "bg-transparent px-3" }, "Default"));
  assert.ok(override.includes("bg-transparent"));
  assert.ok(override.includes("px-3"));

  const fallback = render(h(Badge, { variant: "destructive" }, "Failed"));
  assert.match(fallback, /data-slot="badge"/);
  assert.match(fallback, /data-variant="destructive"/);
  assert.match(fallback, /bg-destructive/);
  assert.doesNotMatch(fallback, /kt-badge/);
});

test("separators keep canonical divider classes, Radix roles and safe labels", () => {
  assert.equal(Separator.$$typeof, Symbol.for("react.forward_ref"));
  assert.equal(Separator.displayName, "Separator");

  const horizontal = pilot(h(Separator, { className: "my-4" }));
  assert.match(horizontal, /class="kt-divider my-4"/);
  assert.match(horizontal, /data-slot="separator"/);
  assert.match(horizontal, /data-orientation="horizontal"/);
  assert.match(horizontal, /data-spacing="none"/);
  assert.match(horizontal, /role="presentation"/);
  assert.doesNotMatch(horizontal, /bg-border/);

  const vertical = pilot(h(Separator, { orientation: "vertical", decorative: false, "aria-label": "Divider" }));
  assert.match(vertical, /data-orientation="vertical"/);
  assert.match(vertical, /role="separator"/);
  assert.match(vertical, /aria-orientation="vertical"/);
  assert.match(vertical, /aria-label="Divider"/);

  const labelled = pilot(h(Separator, { label: "Section", spacing: "sm" }));
  assert.match(labelled, /class="kt-divider kt-divider-labelled"/);
  assert.match(labelled, /data-spacing="sm"/);
  assert.match(labelled, /kt-divider-label/);
  assert.match(labelled, />Section</);

  const asChild = pilot(h(Separator, { asChild: true, decorative: false, orientation: "vertical" }, h("a", { href: "#section" }, "Jump")));
  assert.match(asChild, /<a [^>]*href="#section"/);
  assert.match(asChild, /role="separator"/);
  assert.match(asChild, /aria-orientation="vertical"/);
  assert.match(asChild, /data-orientation="vertical"/);
  assert.match(asChild, /data-slot="separator"/);
  assert.match(asChild, /data-spacing="none"/);
  assert.match(asChild, /kt-divider/);
  assert.doesNotMatch(asChild, /bg-border/);

  const decorativeLink = pilot(h(Separator, { asChild: true }, h("a", { href: "#section" }, "Jump")));
  assert.match(decorativeLink, /role="presentation"/);
  assert.match(decorativeLink, /kt-divider/);

  const asChildLabelled = pilot(h(Separator, { asChild: true, label: "Section" }, h("a", { href: "#section" }, "Jump")));
  assert.doesNotMatch(asChildLabelled, /label="Section"/);
  assert.doesNotMatch(asChildLabelled, /kt-divider-label/);

  const fallback = render(h(Separator, { label: "Section", spacing: "sm", className: "my-4" }));
  assert.match(fallback, /class="shrink-0 bg-border h-\[1px\] w-full my-4"/);
  assert.match(fallback, /role="none"/);
  assert.match(fallback, /data-slot="separator"/);
  assert.doesNotMatch(fallback, /label=|spacing=/);
  assert.doesNotMatch(fallback, /kt-divider/);
});

import { useDesignPilotKit } from "@kasitek-labs/ui/pilot-kit";
import * as shell from "@kasitek/design/shell";

test("shell primitives share the opt-in provider", () => {
  function Probe() {
    const kit = useDesignPilotKit();
    if (!kit) return "legacy";
    for (const name of ["AppShell", "Sidebar", "WorkspaceSwitcher", "ProductSwitcher", "AccountMenu"]) {
      assert.equal(kit[name], shell[name], name);
    }
    return "pilot";
  }
  assert.equal(render(h(Probe)), "legacy");
  assert.match(pilot(h(Probe)), />pilot</);
});
