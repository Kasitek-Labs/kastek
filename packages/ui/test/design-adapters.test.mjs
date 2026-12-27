import assert from "node:assert/strict";
import test from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup as render } from "react-dom/server";
import { SharedDesignProvider } from "@kasitek-labs/ui/design-provider";
import { Button } from "@kasitek-labs/ui/button";
import { Badge } from "@kasitek-labs/ui/badge";
import { Input } from "@kasitek-labs/ui/input";
import { Textarea } from "@kasitek-labs/ui/textarea";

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
