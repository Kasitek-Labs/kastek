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

test("card uses the canonical design surface while keeping compound parts and overrides", () => {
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
  assert.match(flagOff, /data-slot="card"[^>]*data-testid="card"/);
  assert.match(flagOff, /data-slot="card"[^>]*class="[^"]*\bp-4\b/);
  assert.match(flagOff, /data-slot="card-header"/);
  assert.match(flagOff, /data-slot="card-title"/);
  assert.match(flagOff, /data-slot="card-description"/);
  assert.match(flagOff, /data-slot="card-action"/);
  assert.match(flagOff, /data-slot="card-content"/);
  assert.match(flagOff, /data-slot="card-footer"/);

  const flagOn = pilot(card("p-4"));
  assert.match(flagOn, /data-slot="card"[^>]*data-testid="card"/);
  assert.match(flagOn, /class="[^"]*\bkt-card\b[^"]*\bkt-surface-card\b[^"]*\bp-4\b/);
  assert.doesNotMatch(flagOn, /\bv-card\b/);
  assert.doesNotMatch(flagOn, /bg-card|text-card-foreground|shadow-card/);
  assert.doesNotMatch(flagOn, /density-card-padding/);
  assert.match(flagOn, /data-slot="card-header" class="[^"]*pb-3/);
  assert.match(flagOn, /data-slot="card-title" data-size="sm" class="kt-heading[^"]*text-base"/);
  assert.match(flagOn, /data-slot="card-description"/);
  assert.match(flagOn, /data-slot="card-content" class="[^"]*space-y-2"/);
  assert.match(flagOn, /data-slot="card-footer" class="[^"]*justify-end"/);

  // Direct children (e.g. media cards) keep their layout without design padding.
  const mediaCard = pilot(
    h(Card, { className: "flex flex-col overflow-hidden" }, h("div", { className: "p-4" }, "Media")),
  );
  assert.match(mediaCard, /class="[^"]*\bkt-card\b[^"]*\bkt-surface-card\b[^"]*flex flex-col overflow-hidden/);
  assert.match(mediaCard, /<div class="p-4">Media<\/div>/);
});

test("page header keeps compound semantics and canonical heading levels", () => {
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
  assert.match(flagOff, /data-slot="page-header" class="[^"]*gap-4/);
  assert.match(flagOff, /data-slot="page-header-content"/);
  assert.match(flagOff, /<h1 data-slot="page-header-title"[^>]*class="[^"]*text-2xl"[^>]*>Campaigns<\/h1>/);
  assert.match(flagOff, /data-slot="page-header-description"/);
  assert.match(flagOff, /data-slot="page-header-actions" class="[^"]*sm:ml-0"/);
  assert.match(flagOff, /<button type="button">New<\/button>/);

  const flagOn = pilot(header);
  assert.match(flagOn, /data-slot="page-header" class="kt-page-header gap-4"/);
  assert.match(flagOn, /data-slot="page-header-content" class="kt-page-header-main"/);
  assert.match(
    flagOn,
    /<h1 data-slot="page-header-title" class="kt-heading kt-page-header-title text-2xl" data-level="1" data-size="display">Campaigns<\/h1>/,
  );
  assert.match(flagOn, /data-slot="page-header-description" class="kt-page-header-description"/);
  assert.match(flagOn, /data-slot="page-header-actions" class="kt-page-header-actions sm:ml-0"/);
  assert.match(flagOn, /<button type="button">New<\/button>/);

  const levelTwo = pilot(h(PageHeaderTitle, { level: 2 }, "Section"));
  assert.match(
    levelTwo,
    /<h2 data-slot="page-header-title" class="kt-heading kt-page-header-title" data-level="2" data-size="display">Section<\/h2>/,
  );
});

test("separator preserves Radix semantics, asChild composition, and refs", () => {
  assert.ok(Separator);
  assert.equal(Separator.displayName, "Separator");

  const flagOff = render(h(Separator, { className: "my-4" }));
  assert.match(flagOff, /class="[^"]*\bmy-4\b/);
  assert.match(flagOff, /role="none"/);
  assert.doesNotMatch(flagOff, /kt-divider/);

  const flagOn = pilot(h(Separator, { className: "my-4" }));
  assert.match(flagOn, /class="kt-divider[^"]*\bmy-4\b/);
  assert.match(flagOn, /data-orientation="horizontal"/);
  assert.match(flagOn, /data-spacing="none"/);
  assert.match(flagOn, /data-slot="separator"/);
  assert.match(flagOn, /role="presentation"/);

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
});

test("table compound primitives preserve native semantics, data-slot, and both selected contracts", () => {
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
      h(
        TableRow,
        { "data-selected": "true", "aria-selected": "true" },
        h(TableCell, null, "2"),
        h(TableCell, null, "Summer launch"),
      ),
    ),
    h(TableFooter, null, h(TableRow, null, h(TableCell, { colSpan: 2 }, "Total"))),
  );

  const flagOff = render(table);
  assert.doesNotMatch(flagOff, /kt-table|kt-surface-table/);
  assert.match(flagOff, /<div data-slot="table-container"/);
  assert.match(flagOff, /<table data-slot="table"[^>]*aria-label="Campaigns"/);
  assert.match(flagOff, /<caption data-slot="table-caption"/);
  assert.match(flagOff, /<thead data-slot="table-header"/);
  assert.match(flagOff, /<tbody data-slot="table-body" class="[^"]*align-top"/);
  assert.match(flagOff, /<tfoot data-slot="table-footer"/);
  assert.match(flagOff, /data-slot="table-row"[^>]*data-state="selected"/);
  assert.match(flagOff, /data-slot="table-row"[^>]*data-selected="true"[^>]*aria-selected="true"/);
  assert.match(flagOff, /<th data-slot="table-head" class="[^"]*w-12"/);
  assert.match(flagOff, /<td data-slot="table-cell" class="[^"]*font-medium"/);
  assert.match(flagOff, /colspan="2"|<td data-slot="table-cell"[^>]*colSpan="2"/i);

  const flagOn = pilot(table);
  assert.match(
    flagOn,
    /data-slot="table-container" class="relative w-full overflow-x-auto kt-table-shell kt-scroll kt-table-scroll"/,
  );
  assert.match(flagOn, /data-slot="table" class="kt-table kt-surface-table w-full caption-bottom"/);
  assert.match(flagOn, /<table data-slot="table"[^>]*aria-label="Campaigns"/);
  assert.match(flagOn, /data-slot="table-body" class="align-top"/);
  assert.match(flagOn, /<thead data-slot="table-header">/);
  assert.match(flagOn, /<tbody data-slot="table-body"/);
  assert.match(flagOn, /<tfoot data-slot="table-footer" class="kt-surface-table-footer">/);
  assert.match(flagOn, /data-slot="table-row"[^>]*data-state="selected"/);
  assert.match(flagOn, /data-slot="table-row"[^>]*data-selected="true"[^>]*aria-selected="true"/);
  assert.match(flagOn, /data-slot="table-head" class="[^"]*w-12"/);
  assert.match(flagOn, /data-slot="table-cell" class="[^"]*font-medium"/);
  assert.match(flagOn, /data-slot="table-caption" class="kt-surface-table-caption"/);
  assert.match(flagOn, /data-slot="table-row" class="kt-surface-table-row transition-colors"/);
});

test("empty state keeps compound slots, canonical media/header, and heading semantics", () => {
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
  assert.match(flagOff, /data-slot="empty"[^>]*class="[^"]*\bborder\b/);
  assert.match(flagOff, /data-slot="empty-icon" data-variant="icon"/);
  assert.match(flagOff, /<h3 data-slot="empty-title"/);
  assert.match(flagOff, /<p data-slot="empty-description"/);
  assert.match(flagOff, /data-slot="empty-content" class="[^"]*gap-2"/);
  assert.match(flagOff, /data-slot="empty-header"/);
  assert.match(flagOff, /<button type="button">New campaign<\/button>/);

  const flagOn = pilot(empty);
  assert.match(flagOn, /data-slot="empty" class="kt-empty-state[^"]*border"/);
  assert.match(flagOn, /data-slot="empty-icon" data-variant="icon" class="kt-empty-icon /);
  assert.doesNotMatch(flagOn, /bg-muted|size-10/);
  assert.match(flagOn, /data-slot="empty-header" class="kt-empty-header"/);
  assert.match(flagOn, /<h3 data-slot="empty-title" class="kt-empty-title">/);
  assert.match(flagOn, /<p data-slot="empty-description" class="kt-empty-desc">/);
  assert.match(flagOn, /data-slot="empty-content" class="kt-empty-actions gap-2"/);
  assert.match(flagOn, /<button type="button">New campaign<\/button>/);

  const defaultMedia = pilot(h(Empty, null, h(EmptyMedia, null, h("span", null, "badge"))));
  assert.match(defaultMedia, /data-slot="empty-icon" data-variant="default" class="kt-empty-media /);
  assert.doesNotMatch(defaultMedia, /kt-empty-icon/);
  assert.doesNotMatch(defaultMedia, /bg-muted|bg-transparent/);
});

test("avatar keeps Radix compound behavior and fills/centers canonical fallbacks", () => {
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
  assert.match(flagOff, /data-slot="avatar" class="[^"]*rounded-md border"/);
  assert.match(flagOff, /data-slot="avatar-fallback" class="[^"]*bg-surface-2 text-\[10px\]">LO<\/span>/);
  assert.match(flagOff, />LO</);

  const flagOn = pilot(avatar);
  assert.match(flagOn, /data-slot="avatar" class="kt-avatar relative rounded-md border"/);
  assert.match(
    flagOn,
    /data-slot="avatar-fallback" class="kt-avatar-fallback bg-surface-2 text-\[10px\]">LO<\/span>/,
  );
  assert.doesNotMatch(flagOn, /bg-muted/);
  assert.match(flagOn, />LO</);

  const defaultAvatarOff = render(h(Avatar, null, h(AvatarFallback, null, "AB")));
  assert.match(defaultAvatarOff, /data-slot="avatar-fallback"/);
  const defaultAvatarOn = pilot(h(Avatar, null, h(AvatarFallback, null, "AB")));
  assert.match(defaultAvatarOn, /data-slot="avatar" class="kt-avatar relative"/);
  assert.doesNotMatch(defaultAvatarOn, /bg-muted/);

  const image = pilot(h(Avatar, null, h(AvatarImage, { src: "/a.png", alt: "A" })));
  assert.match(image, /data-slot="avatar-image"/);
});

test("surface adapters keep the design runtime lazy and scope canonical tokens in the components layer", () => {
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
  assert.match(css, /\.kt-design \.kt-table\.kt-surface-table tbody tr\[data-selected="true"\] td/);
  assert.match(css, /\.kt-design \.kt-surface-table-caption/);
  assert.match(css, /\.kt-design \.kt-empty-header/);
  assert.match(css, /\.kt-design \.kt-empty-media/);
  assert.match(css, /\.kt-design \.kt-empty-desc a/);
  assert.match(css, /\.kt-design \.kt-avatar > \[data-slot="avatar-fallback"\]/);
  assert.match(css, /var\(--kt-pad\)/);
  assert.match(css, /var\(--kt-inset\)/);
  assert.match(css, /var\(--kt-accent\)/);
  assert.doesNotMatch(css, /!important/);
  assert.doesNotMatch(css, /^[^{}]*\.(?!kt-)[a-z-]+\s*\{/m);
});
