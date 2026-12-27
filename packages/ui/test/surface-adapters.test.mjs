import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup as render } from "react-dom/server";
import { SharedDesignProvider } from "../dist/design-provider.js";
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

function provider(child) {
  return render(
    h(SharedDesignProvider, { accent: "ripple", theme: "light" }, child),
  );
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

  const html = provider(card("p-4"));
  assert.match(html, /data-slot="card"[^>]*data-testid="card"/);
  assert.match(html, /class="[^"]*\bkt-card\b[^"]*\bkt-surface-card\b[^"]*\bp-4\b/);
  assert.doesNotMatch(html, /\bv-card\b/);
  assert.doesNotMatch(html, /bg-card|text-card-foreground|shadow-card/);
  assert.doesNotMatch(html, /density-card-padding/);
  assert.match(html, /data-slot="card-header" class="[^"]*pb-3/);
  assert.match(html, /data-slot="card-title" data-size="sm" class="kt-heading[^"]*text-base"/);
  assert.match(html, /data-slot="card-description"/);
  assert.match(html, /data-slot="card-content" class="[^"]*space-y-2"/);
  assert.match(html, /data-slot="card-footer" class="[^"]*justify-end"/);

  // Direct children (e.g. media cards) keep their layout without design padding.
  const mediaCard = provider(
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

  const html = provider(header);
  assert.match(html, /data-slot="page-header" class="kt-page-header gap-4"/);
  assert.match(html, /data-slot="page-header-content" class="kt-page-header-main"/);
  assert.match(
    html,
    /<h1 data-slot="page-header-title" class="kt-heading kt-page-header-title text-2xl" data-level="1" data-size="display">Campaigns<\/h1>/,
  );
  assert.match(html, /data-slot="page-header-description" class="kt-page-header-description"/);
  assert.match(html, /data-slot="page-header-actions" class="kt-page-header-actions sm:ml-0"/);
  assert.match(html, /<button type="button">New<\/button>/);

  const levelTwo = provider(h(PageHeaderTitle, { level: 2 }, "Section"));
  assert.match(
    levelTwo,
    /<h2 data-slot="page-header-title" class="kt-heading kt-page-header-title" data-level="2" data-size="display">Section<\/h2>/,
  );
});

test("separator preserves Radix semantics, asChild composition, and refs", () => {
  assert.ok(Separator);
  assert.equal(Separator.displayName, "Separator");

  const html = provider(h(Separator, { className: "my-4" }));
  assert.match(html, /class="kt-divider[^"]*\bmy-4\b/);
  assert.match(html, /data-orientation="horizontal"/);
  assert.match(html, /data-spacing="none"/);
  assert.match(html, /data-slot="separator"/);
  assert.match(html, /role="presentation"/);

  const vertical = provider(
    h(Separator, { orientation: "vertical", decorative: false, "aria-label": "Divider" }),
  );
  assert.match(vertical, /data-orientation="vertical"/);
  assert.match(vertical, /role="separator"/);
  assert.match(vertical, /aria-orientation="vertical"/);
  assert.match(vertical, /aria-label="Divider"/);

  const asChild = provider(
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

  const html = provider(table);
  assert.match(
    html,
    /data-slot="table-container" class="relative w-full overflow-x-auto kt-table-shell kt-scroll kt-table-scroll"/,
  );
  assert.match(html, /data-slot="table" class="kt-table kt-surface-table w-full caption-bottom"/);
  assert.match(html, /<table data-slot="table"[^>]*aria-label="Campaigns"/);
  assert.match(html, /<caption data-slot="table-caption" class="kt-surface-table-caption"/);
  assert.match(html, /<thead data-slot="table-header">/);
  assert.match(html, /<tbody data-slot="table-body" class="align-top"/);
  assert.match(html, /<tfoot data-slot="table-footer" class="kt-surface-table-footer">/);
  assert.match(html, /data-slot="table-row"[^>]*data-state="selected"/);
  assert.match(html, /data-slot="table-row"[^>]*data-selected="true"[^>]*aria-selected="true"/);
  assert.match(html, /data-slot="table-row" class="kt-surface-table-row transition-colors"/);
  assert.match(html, /data-slot="table-head" class="[^"]*w-12"/);
  assert.match(html, /data-slot="table-cell" class="[^"]*font-medium"/);
  assert.match(html, /colspan="2"|<td data-slot="table-cell"[^>]*colSpan="2"/i);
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

  const html = provider(empty);
  assert.match(html, /data-slot="empty" class="kt-empty-state[^"]*border"/);
  assert.match(html, /data-slot="empty-icon" data-variant="icon" class="kt-empty-icon /);
  assert.doesNotMatch(html, /bg-muted|size-10/);
  assert.match(html, /data-slot="empty-header" class="kt-empty-header"/);
  assert.match(html, /<h3 data-slot="empty-title" class="kt-empty-title">/);
  assert.match(html, /<p data-slot="empty-description" class="kt-empty-desc">/);
  assert.match(html, /data-slot="empty-content" class="kt-empty-actions gap-2"/);
  assert.match(html, /<button type="button">New campaign<\/button>/);

  const defaultMedia = provider(
    h(Empty, null, h(EmptyMedia, null, h("span", null, "badge"))),
  );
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

  const html = provider(avatar);
  assert.match(html, /data-slot="avatar" class="kt-avatar relative rounded-md border"/);
  assert.match(
    html,
    /data-slot="avatar-fallback" class="kt-avatar-fallback bg-surface-2 text-\[10px\]">LO<\/span>/,
  );
  assert.doesNotMatch(html, /bg-muted/);
  assert.match(html, />LO</);

  const defaultAvatar = provider(h(Avatar, null, h(AvatarFallback, null, "AB")));
  assert.match(defaultAvatar, /data-slot="avatar" class="kt-avatar relative"/);
  assert.doesNotMatch(defaultAvatar, /bg-muted/);

  const image = provider(h(Avatar, null, h(AvatarImage, { src: "/a.png", alt: "A" })));
  assert.match(image, /data-slot="avatar" class="kt-avatar relative"/);
  const avatarSource = source("avatar.tsx");
  assert.match(avatarSource, /<AvatarPrimitive\.Image[\s\S]*?data-slot="avatar-image"/);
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
    assert.doesNotMatch(text, /from\s+["']@kasitek\/design["']/, file);
  }
  for (const file of ["card.tsx", "page-header.tsx", "separator.tsx"]) {
    const text = source(file);
    assert.match(text, /useDesignKit/, file);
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
