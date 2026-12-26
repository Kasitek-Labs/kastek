import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup as render } from "react-dom/server";
import * as design from "@kasitek/design";
import { DesignPilotKitContext } from "../dist/pilot-kit.js";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "../dist/card.js";
import {
  PageHeader,
  PageHeaderActions,
  PageHeaderContent,
  PageHeaderDescription,
  PageHeaderTitle,
} from "../dist/page-header.js";
import { Separator } from "../dist/separator.js";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "../dist/table.js";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "../dist/empty.js";
import { Avatar, AvatarFallback, AvatarImage } from "../dist/avatar.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function pilot(child, value = design) {
  return render(h(DesignPilotKitContext.Provider, { value }, child));
}

function source(name) {
  return fs.readFileSync(path.join(__dirname, `../src/${name}`), "utf8");
}

test("card uses the design Card surface while keeping compound parts and overrides", () => {
  for (const Comp of [
    Card,
    CardAction,
    CardContent,
    CardDescription,
    CardFooter,
    CardHeader,
    CardTitle,
  ]) {
    assert.equal(typeof Comp, "function");
  }

  const card = (extraClass = "") =>
    h(
      Card,
      { className: extraClass, "data-testid": "card" },
      h(
        CardHeader,
        { className: "pb-3" },
        h(CardTitle, { className: "text-base" }, "Overview"),
        h(CardDescription, null, "Summary"),
        h(CardAction, null, h("button", { type: "button" }, "Edit")),
      ),
      h(CardContent, { className: "space-y-2" }, h("p", null, "Body")),
      h(CardFooter, { className: "justify-end" }, h("button", { type: "button" }, "Open")),
    );

  const flagOff = render(card("p-4"));
  assert.doesNotMatch(flagOff, /kt-card|kt-surface-card|kt-heading/);
  assert.match(flagOff, /class="v-card bg-card text-card-foreground flex flex-col gap-6 rounded-xl border shadow-card p-4"/);
  assert.match(flagOff, /px-\[var\(--density-card-padding\)\]/);
  assert.match(flagOff, /data-slot="card-title" class="font-semibold text-base">Overview/);
  assert.match(flagOff, /text-muted-foreground text-sm/);
  assert.match(flagOff, /data-slot="card-header"/);
  assert.match(flagOff, /data-slot="card-title"/);
  assert.match(flagOff, /data-slot="card-description"/);
  assert.match(flagOff, /data-slot="card-action"/);
  assert.match(flagOff, /data-slot="card-content"/);
  assert.match(flagOff, /data-slot="card-footer"/);

  const flagOn = pilot(card("p-4"));
  assert.match(flagOn, /class="[^"]*\bkt-card\b[^"]*\bv-card\b[^"]*\bkt-surface-card\b[^"]*\bp-4\b/);
  assert.match(flagOn, /data-slot="card"/);
  assert.match(flagOn, /data-slot="card-header" class="[^"]*pb-3/);
  assert.doesNotMatch(flagOn, /density-card-padding/);
  assert.match(flagOn, /data-slot="card-title" data-size="sm" class="kt-heading text-base"/);
  assert.match(flagOn, /data-slot="card-content" class="space-y-2"/);
  assert.match(flagOn, /data-slot="card-footer" class="flex items-center \[\.border-t\]:pt-6 justify-end"/);
  assert.match(flagOn, /data-slot="card-description"/);

  // Direct children (e.g. media cards) keep their layout without design padding.
  const mediaCard = pilot(
    h(Card, { className: "flex flex-col overflow-hidden" }, h("div", { className: "p-4" }, "Media")),
  );
  assert.match(mediaCard, /class="[^"]*\bkt-card\b[^"]*\bv-card\b[^"]*\bkt-surface-card\b[^"]*flex flex-col overflow-hidden/);
  assert.match(mediaCard, /<div class="p-4">Media<\/div>/);
});

test("page header keeps compound semantics and adopts design layout and heading", () => {
  for (const Comp of [
    PageHeader,
    PageHeaderActions,
    PageHeaderContent,
    PageHeaderDescription,
    PageHeaderTitle,
  ]) {
    assert.equal(typeof Comp, "function");
  }

  const header = h(
    PageHeader,
    { className: "gap-4" },
    h(
      PageHeaderContent,
      null,
      h(PageHeaderTitle, { className: "text-2xl" }, "Campaigns"),
      h(PageHeaderDescription, null, "Manage campaigns."),
    ),
    h(PageHeaderActions, { className: "sm:ml-0" }, h("button", { type: "button" }, "New")),
  );

  const flagOff = render(header);
  assert.doesNotMatch(flagOff, /kt-page-header|kt-heading/);
  assert.match(flagOff, /data-slot="page-header" class="flex flex-wrap items-center gap-4"/);
  assert.match(flagOff, /data-slot="page-header-content" class="min-w-0 flex-1"/);
  assert.match(flagOff, /<h1 data-slot="page-header-title" class="[^"]*font-semibold[^"]*text-ink-1 text-2xl">Campaigns<\/h1>/);
  assert.match(flagOff, /data-slot="page-header-description" class="mt-0\.5 text-\[13px\] text-ink-2"/);
  assert.match(flagOff, /\[&amp;_svg\]:size-4/);
  assert.match(flagOff, /sm:ml-0/);

  const flagOn = pilot(header);
  assert.match(flagOn, /data-slot="page-header" class="kt-page-header gap-4"/);
  assert.match(flagOn, /data-slot="page-header-content" class="kt-page-header-main"/);
  assert.match(flagOn, /<h1 data-slot="page-header-title" class="kt-heading kt-page-header-title text-2xl" data-level="1" data-size="display">Campaigns<\/h1>/);
  assert.match(flagOn, /data-slot="page-header-description" class="kt-page-header-description"/);
  assert.match(flagOn, /data-slot="page-header-actions" class="kt-page-header-actions sm:ml-0"/);
  assert.match(flagOn, /<button type="button">New<\/button>/);
});

test("separator renders kit.Divider in pilot scope and preserves Radix semantics asChild and ref", () => {
  assert.ok(Separator);
  assert.equal(Separator.displayName, "Separator");

  const flagOff = render(h(Separator, { className: "my-4" }));
  assert.match(flagOff, /class="shrink-0 bg-border h-\[1px\] w-full my-4"/);
  assert.match(flagOff, /role="none"/);
  assert.doesNotMatch(flagOff, /kt-divider/);

  const flagOn = pilot(h(Separator, { className: "my-4" }));
  assert.match(flagOn, /class="kt-divider my-4"/);
  assert.match(flagOn, /data-orientation="horizontal"/);
  assert.match(flagOn, /data-spacing="none"/);
  assert.match(flagOn, /data-slot="separator"/);
  assert.match(flagOn, /role="presentation"/);
  assert.doesNotMatch(flagOn, /bg-border/);

  const vertical = pilot(
    h(Separator, { orientation: "vertical", decorative: false, "aria-label": "Divider" }),
  );
  assert.match(vertical, /data-orientation="vertical"/);
  assert.match(vertical, /role="separator"/);
  assert.match(vertical, /aria-orientation="vertical"/);
  assert.match(vertical, /aria-label="Divider"/);

  const asChild = pilot(
    h(Separator, { asChild: true, decorative: false }, h("a", { href: "#section" }, "Jump")),
  );
  assert.match(asChild, /<a [^>]*href="#section"/);
  assert.match(asChild, /role="separator"/);
  assert.doesNotMatch(asChild, /kt-divider/);

  const text = source("separator.tsx");
  assert.match(text, /React\.forwardRef/);
  assert.match(text, /ref=\{ref\}/);
  assert.match(text, /useDesignPilotKit/);
});

test("table compound primitives borrow design table styles without changing markup or APIs", () => {
  for (const Comp of [
    Table,
    TableBody,
    TableCaption,
    TableCell,
    TableFooter,
    TableHead,
    TableHeader,
    TableRow,
  ]) {
    assert.equal(typeof Comp, "function");
  }

  const table = h(
    Table,
    { "aria-label": "Campaigns" },
    h(TableCaption, null, "Recent campaigns"),
    h(
      TableHeader,
      null,
      h(TableRow, null, h(TableHead, { className: "w-12" }, "ID"), h(TableHead, null, "Name")),
    ),
    h(
      TableBody,
      { className: "align-top" },
      h(
        TableRow,
        { "data-state": "selected" },
        h(TableCell, { className: "font-medium" }, "1"),
        h(TableCell, null, "Spring renewal"),
      ),
    ),
    h(TableFooter, null, h(TableRow, null, h(TableCell, { colSpan: 2 }, "Total"))),
  );

  const flagOff = render(table);
  assert.doesNotMatch(flagOff, /kt-table|kt-surface-table/);
  assert.match(flagOff, /data-slot="table-container" class="relative w-full overflow-x-auto"/);
  assert.match(flagOff, /data-slot="table" class="w-full caption-bottom text-sm"/);
  assert.match(flagOff, /data-slot="table-header" class="\[&amp;_tr\]:border-b"/);
  assert.match(flagOff, /data-slot="table-body" class="\[&amp;_tr:last-child\]:border-0 align-top"/);
  assert.match(flagOff, /data-slot="table-row" class="hover:bg-muted\/50 data-\[state=selected\]:bg-muted border-b transition-colors"/);
  assert.match(flagOff, /data-slot="table-head" class="text-foreground h-10 px-2 text-left/);
  assert.match(flagOff, /data-slot="table-cell" class="p-2 align-middle/);
  assert.match(flagOff, /data-slot="table-footer" class="bg-muted\/50 border-t font-medium/);
  assert.match(flagOff, /data-slot="table-caption" class="text-muted-foreground mt-4 text-sm"/);
  assert.match(flagOff, /<table[^>]*aria-label="Campaigns"/);

  const flagOn = pilot(table);
  assert.match(flagOn, /data-slot="table-container" class="relative w-full overflow-x-auto kt-table-shell kt-scroll kt-table-scroll"/);
  assert.match(flagOn, /data-slot="table" class="kt-table kt-surface-table w-full caption-bottom"/);
  assert.doesNotMatch(flagOn, /data-slot="table" class="[^"]*text-sm/);
  assert.doesNotMatch(flagOn, /\[&amp;_tr\]:border-b/);
  assert.match(flagOn, /data-slot="table-body" class="align-top"/);
  assert.doesNotMatch(flagOn, /\[&amp;_tr:last-child\]:border-0/);
  assert.match(flagOn, /data-slot="table-row" class="kt-surface-table-row transition-colors"/);
  assert.doesNotMatch(flagOn, /hover:bg-muted/);
  assert.match(flagOn, /data-slot="table-head" class="text-left align-middle whitespace-nowrap[^"]*w-12"/);
  assert.doesNotMatch(flagOn, /\bh-10 px-2\b/);
  assert.match(flagOn, /data-slot="table-cell" class="align-middle whitespace-nowrap[^"]*font-medium"/);
  assert.doesNotMatch(flagOn, /\bp-2 align-middle\b/);
  assert.match(flagOn, /data-slot="table-footer" class="kt-surface-table-footer"/);
  assert.match(flagOn, /data-slot="table-caption" class="kt-surface-table-caption"/);
  assert.match(flagOn, /data-state="selected"/);
  assert.match(flagOn, /<table[^>]*aria-label="Campaigns"/);
});

test("empty state keeps compound slots and uses design empty classes where compatible", () => {
  for (const Comp of [
    Empty,
    EmptyContent,
    EmptyDescription,
    EmptyHeader,
    EmptyMedia,
    EmptyTitle,
  ]) {
    assert.equal(typeof Comp, "function");
  }

  const empty = h(
    Empty,
    { className: "border" },
    h(EmptyMedia, { variant: "icon" }, h("span", { "aria-hidden": "true" }, "icon")),
    h(
      EmptyHeader,
      null,
      h(EmptyTitle, null, "No campaigns yet"),
      h(EmptyDescription, null, "Create the first campaign."),
    ),
    h(EmptyContent, { className: "gap-2" }, h("button", { type: "button" }, "New campaign")),
  );

  const flagOff = render(empty);
  assert.doesNotMatch(flagOff, /kt-empty/);
  assert.match(flagOff, /data-slot="empty" class="flex min-w-0 flex-1 flex-col items-center justify-center gap-6 text-balance rounded-lg border-dashed p-6 text-center md:p-12 border"/);
  assert.match(flagOff, /data-slot="empty-icon" data-variant="icon" class="[^"]*size-10[^"]*bg-muted text-foreground/);
  assert.match(flagOff, /data-slot="empty-title" class="text-lg font-medium tracking-tight"/);
  assert.match(flagOff, /data-slot="empty-description" class="text-sm\/relaxed text-muted-foreground/);
  assert.match(flagOff, /data-slot="empty-content" class="flex w-full min-w-0 max-w-sm flex-col items-center[^"]*text-balance text-sm gap-2"/);
  assert.match(flagOff, /data-slot="empty-header"/);
  assert.match(flagOff, /<button type="button">New campaign<\/button>/);

  const flagOn = pilot(empty);
  assert.match(flagOn, /data-slot="empty" class="kt-empty-state flex-1 justify-center text-balance rounded-lg border-dashed border"/);
  assert.match(flagOn, /data-slot="empty-icon" data-variant="icon" class="kt-empty-icon /);
  assert.doesNotMatch(flagOn, /size-10|bg-muted/);
  assert.match(flagOn, /data-slot="empty-title" class="kt-empty-title"/);
  assert.match(flagOn, /data-slot="empty-description" class="kt-empty-desc"/);
  assert.match(flagOn, /data-slot="empty-content" class="kt-empty-actions gap-2"/);
  assert.match(flagOn, /data-slot="empty-header" class="flex max-w-sm flex-col items-center gap-2 text-center"/);
  assert.match(flagOn, /<button type="button">New campaign<\/button>/);

  const defaultMedia = pilot(h(Empty, null, h(EmptyMedia, null, h("span", null, "badge"))));
  assert.match(defaultMedia, /data-slot="empty-icon" data-variant="default" class="mb-2 flex shrink-0/);
  assert.doesNotMatch(defaultMedia, /kt-empty-icon/);
});

test("avatar keeps Radix compound behavior and adopts design avatar tokens", () => {
  for (const Comp of [Avatar, AvatarFallback, AvatarImage]) {
    assert.equal(typeof Comp, "function");
  }

  const avatar = h(
    Avatar,
    { className: "rounded-md border" },
    h(AvatarFallback, { className: "bg-surface-2 text-[10px]" }, "LO"),
  );

  const flagOff = render(avatar);
  assert.doesNotMatch(flagOff, /kt-avatar/);
  assert.match(flagOff, /data-slot="avatar" class="relative flex size-8 shrink-0 overflow-hidden rounded-md border"/);
  assert.match(flagOff, /data-slot="avatar-fallback" class="flex size-full items-center justify-center rounded-full bg-surface-2 text-\[10px\]">LO<\/span>/);
  assert.match(flagOff, />LO</);

  const flagOn = pilot(avatar);
  assert.match(flagOn, /data-slot="avatar" class="kt-avatar relative rounded-md border"/);
  assert.match(flagOn, /data-slot="avatar-fallback" class="bg-surface-2 text-\[10px\]">LO<\/span>/);
  assert.doesNotMatch(flagOn, /bg-muted/);
  assert.match(flagOn, />LO</);

  const defaultAvatarOff = render(h(Avatar, null, h(AvatarFallback, null, "AB")));
  assert.match(defaultAvatarOff, /bg-muted flex size-full items-center justify-center rounded-full/);
  const defaultAvatarOn = pilot(h(Avatar, null, h(AvatarFallback, null, "AB")));
  assert.match(defaultAvatarOn, /data-slot="avatar" class="kt-avatar relative"/);
  assert.doesNotMatch(defaultAvatarOn, /bg-muted/);

  const text = source("avatar.tsx");
  assert.match(text, /AvatarPrimitive\.Root/);
  assert.match(text, /AvatarPrimitive\.Image/);
  assert.match(text, /AvatarPrimitive\.Fallback/);
  assert.match(text, /data-slot="avatar-image"/);
  assert.match(text, /!kit && 'aspect-square size-full'/);
  assert.match(text, /\{\.\.\.props\}/);
  assert.match(text, /useDesignPilotKit/);
});

test("surface adapters keep the design runtime lazy and scope tokens in the components layer", () => {
  for (const file of [
    "card.tsx",
    "page-header.tsx",
    "separator.tsx",
    "table.tsx",
    "empty.tsx",
    "avatar.tsx",
  ]) {
    const text = source(file);
    assert.match(text, /useDesignPilotKit/, file);
    assert.doesNotMatch(text, /from\s+["']@kasitek\/design["']/, file);
  }

  const css = source("surface-adapters.css");
  assert.match(css, /@layer components\s*\{/);
  assert.match(css, /\.kt-design \.kt-card\.kt-surface-card\[data-slot="card"\]/);
  assert.match(css, /\.kt-design \.kt-surface-card\[data-slot="card"\] > \[data-slot="card-header"\]/);
  assert.match(css, /\.kt-design \.kt-surface-card \[data-slot="card-description"\]/);
  assert.match(css, /\.kt-design \.kt-table\.kt-surface-table tbody tr\[data-state="selected"\] td/);
  assert.match(css, /\.kt-design \.kt-surface-table-caption/);
  assert.match(css, /\.kt-design \.kt-empty-desc a/);
  assert.match(css, /var\(--kt-pad\)/);
  assert.match(css, /var\(--kt-inset\)/);
  assert.match(css, /var\(--kt-accent\)/);
  assert.doesNotMatch(css, /!important/);
  assert.doesNotMatch(css, /^[^{}]*\.(?!kt-)[a-z-]+\s*\{/m);
});
