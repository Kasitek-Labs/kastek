import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup as render } from "react-dom/server";
import * as design from "@kasitek/design";
import * as shell from "@kasitek/design/shell";
import { DesignPilotKitContext } from "../dist/pilot-kit.js";
import { Sidebar } from "../dist/sidebar.js";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../dist/tabs.js";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuPortal,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "../dist/dropdown-menu.js";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "../dist/tooltip.js";
import { ScrollArea, ScrollBar } from "../dist/scroll-area.js";
import {
  AppSwitcher,
  KasitekAppList,
  buildKasitekAppLinks,
  isSafeAppUrl,
} from "../dist/app-switcher.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function pilot(child, value = design) {
  return render(h(DesignPilotKitContext.Provider, { value }, child));
}

function source(file) {
  return fs.readFileSync(path.join(__dirname, "../src", file), "utf8");
}

function tagFor(html, slot) {
  const match = html.match(new RegExp(`<[^>]*data-slot="${slot}"[^>]*>`));
  return match?.[0] ?? "";
}

test("tabs keep the compound Radix API and adapt only inside pilot scope", () => {
  for (const Comp of [Tabs, TabsList, TabsTrigger, TabsContent]) {
    assert.equal(typeof Comp, "function");
  }

  const tree = h(
    Tabs,
    { defaultValue: "overview", className: "custom-tabs" },
    h(
      TabsList,
      { "aria-label": "Views", className: "w-full" },
      h(TabsTrigger, { value: "overview" }, "Overview"),
      h(TabsTrigger, { value: "activity", disabled: true }, "Activity"),
    ),
    h(TabsContent, { value: "overview", className: "pt-3" }, "Overview panel"),
    h(TabsContent, { value: "activity" }, "Activity panel"),
  );

  const flagOff = render(tree);
  assert.doesNotMatch(flagOff, /kt-nav-/);
  assert.doesNotMatch(flagOff, /data-kt-pilot-nav/);
  assert.match(flagOff, /data-slot="tabs"/);
  assert.match(flagOff, /data-slot="tabs-list"/);
  assert.match(flagOff, /data-slot="tabs-trigger"/);
  assert.match(flagOff, /data-slot="tabs-content"/);
  assert.match(flagOff, /role="tablist"/);
  assert.match(flagOff, /aria-label="Views"/);
  assert.match(flagOff, /aria-selected="true"/);
  assert.match(flagOff, /data-state="active"/);
  assert.match(flagOff, /aria-controls="[^"]+"/);
  assert.match(flagOff, /role="tabpanel"/);
  assert.match(flagOff, /disabled=""/);
  assert.match(flagOff, /class="[^"]*bg-muted/);
  assert.match(flagOff, /custom-tabs/);
  assert.match(flagOff, /w-full/);
  assert.match(flagOff, /pt-3/);
  assert.match(flagOff, /hidden=""/);

  const flagOn = pilot(tree);
  assert.doesNotMatch(flagOn, /data-kt-pilot-nav/);
  assert.match(tagFor(flagOn, "tabs"), /class="kt-nav-tabs custom-tabs"/);
  assert.match(tagFor(flagOn, "tabs-list"), /class="kt-nav-tabs-list w-full"/);
  assert.match(tagFor(flagOn, "tabs-trigger"), /class="kt-nav-tab"/);
  assert.match(tagFor(flagOn, "tabs-content"), /class="kt-nav-tab-panel pt-3"/);
  assert.doesNotMatch(flagOn, /bg-muted/);
  assert.match(flagOn, /role="tablist"/);
  assert.match(flagOn, /aria-selected="true"/);
  assert.match(flagOn, /aria-controls="[^"]+"/);
  assert.match(flagOn, /role="tabpanel"/);
  assert.match(flagOn, /disabled=""/);
  assert.match(flagOn, /hidden=""/);
});

test("tabs preserve orientation metadata and refs/props spread", () => {
  const vertical = pilot(
    h(
      Tabs,
      { orientation: "vertical", defaultValue: "one" },
      h(TabsList, null, h(TabsTrigger, { value: "one" }, "One")),
      h(TabsContent, { value: "one" }, "Panel"),
    ),
  );
  assert.match(vertical, /data-orientation="vertical"/);
  assert.match(vertical, /aria-orientation="vertical"/);
  assert.match(vertical, /kt-nav-tabs/);
  assert.match(vertical, /kt-nav-tabs-list/);

  const src = source("tabs.tsx");
  assert.match(src, /useDesignPilotKit/);
  assert.doesNotMatch(src, /data-kt-pilot-nav/);
  assert.equal((src.match(/\{\.\.\.props\}/g) ?? []).length, 4);
});

test("dropdown menu keeps compound exports and trigger semantics", () => {
  for (const Comp of [
    DropdownMenu,
    DropdownMenuPortal,
    DropdownMenuTrigger,
    DropdownMenuContent,
    DropdownMenuGroup,
    DropdownMenuLabel,
    DropdownMenuItem,
    DropdownMenuCheckboxItem,
    DropdownMenuRadioGroup,
    DropdownMenuRadioItem,
    DropdownMenuSeparator,
    DropdownMenuShortcut,
    DropdownMenuSub,
    DropdownMenuSubTrigger,
    DropdownMenuSubContent,
  ]) {
    assert.equal(typeof Comp, "function");
  }

  const trigger = h(
    DropdownMenu,
    null,
    h(
      DropdownMenuTrigger,
      { asChild: true },
      h("button", { type: "button", "aria-label": "Actions" }, "Open"),
    ),
  );

  const flagOff = render(trigger);
  assert.doesNotMatch(flagOff, /kt-nav-/);
  assert.doesNotMatch(flagOff, /data-kt-pilot-nav/);
  assert.match(flagOff, /data-slot="dropdown-menu-trigger"/);
  assert.match(flagOff, /aria-haspopup="menu"/);
  assert.match(flagOff, /aria-expanded="false"/);
  assert.match(flagOff, /aria-label="Actions"/);
  assert.equal(flagOff.match(/<button/g)?.length, 1);

  const flagOn = pilot(trigger);
  assert.doesNotMatch(flagOn, /data-kt-pilot-nav/);
  assert.match(flagOn, /aria-haspopup="menu"/);
  assert.match(flagOn, /aria-expanded="false"/);
  assert.match(flagOn, /aria-label="Actions"/);
  assert.equal(flagOn.match(/<button/g)?.length, 1);
});

test("dropdown menu content and items use canonical classes with logical indicators", () => {
  const src = source("dropdown-menu.tsx");
  assert.match(src, /useDesignPilotKit/);
  assert.doesNotMatch(src, /data-kt-pilot-nav/);
  assert.match(src, /kt-nav-menu\b/);
  assert.match(src, /kt-nav-menu-item/);
  assert.match(src, /kt-nav-menu-checkable/);
  assert.match(src, /kt-nav-menu-indicator/);
  assert.match(src, /kt-nav-menu-chevron/);
  assert.match(src, /kt-nav-menu-label/);
  assert.match(src, /kt-nav-menu-separator/);
  assert.match(src, /kt-nav-menu-shortcut/);
  assert.match(src, /kt-nav-menu-sub-trigger/);
  assert.match(src, /kt-nav-menu-sub\b/);
  assert.match(src, /sideOffset = 4/);
  assert.match(src, /variant = 'default'/);
  assert.match(src, /DropdownMenuPrimitive\.Portal/);
  assert.match(src, /DropdownMenuPrimitive\.Item/);
  assert.match(src, /DropdownMenuPrimitive\.CheckboxItem/);
  assert.match(src, /DropdownMenuPrimitive\.RadioItem/);
  assert.match(src, /DropdownMenuPrimitive\.SubContent/);
  assert.match(src, /kit \? "kt-nav-menu-indicator" : "left-2"/);
  assert.match(src, /kit \? "kt-nav-menu-chevron" : "ml-auto"/);
  assert.match(src, /bg-popover text-popover-foreground/);
  assert.match(src, /focus:bg-accent/);
  assert.match(src, /data-\[variant=destructive\]/);

  const css = source("nav-adapters.css");
  assert.match(css, /\.kt-design \.kt-nav-menu-indicator\s*\{\s*inset-inline-start:/);
  assert.match(css, /\.kt-design \.kt-nav-menu-chevron\s*\{\s*margin-inline-start:/);
});

test("tooltip keeps compound Radix API, portal and arrow while scoping pilot tokens", () => {
  for (const Comp of [
    Tooltip,
    TooltipTrigger,
    TooltipContent,
    TooltipProvider,
  ]) {
    assert.equal(typeof Comp, "function");
  }

  const tree = h(
    Tooltip,
    { defaultOpen: false },
    h(
      TooltipTrigger,
      { asChild: true },
      h("button", { type: "button" }, "Info"),
    ),
  );
  const flagOff = render(tree);
  assert.doesNotMatch(flagOff, /kt-nav-/);
  assert.doesNotMatch(flagOff, /data-kt-pilot-nav/);
  assert.match(flagOff, /data-slot="tooltip-trigger"/);
  assert.match(flagOff, /<button[^>]*>Info<\/button>/);
  const flagOn = pilot(tree);
  assert.equal(flagOn, flagOff);

  // A surrounding provider keeps its delayDuration instead of a nested default.
  const provided = pilot(
    h(
      TooltipProvider,
      { delayDuration: 300 },
      h(
        Tooltip,
        { defaultOpen: false },
        h(TooltipTrigger, { asChild: true }, h("button", { type: "button" }, "Info")),
      ),
    ),
  );
  assert.equal(provided, flagOff);

  const src = source("tooltip.tsx");
  assert.match(src, /useDesignPilotKit/);
  assert.match(src, /delayDuration = 0/);
  assert.match(src, /sideOffset = 0/);
  assert.match(src, /TooltipProviderContext/);
  assert.match(src, /hasProvider \? root : <TooltipProvider>\{root\}<\/TooltipProvider>/);
  assert.doesNotMatch(src, /data-kt-pilot-nav/);
  assert.match(src, /kt-nav-tooltip\b/);
  assert.match(src, /kt-nav-tooltip-arrow/);
  assert.match(src, /TooltipPrimitive\.Portal/);
  assert.match(src, /TooltipPrimitive\.Arrow/);
  assert.match(src, /bg-foreground text-background/);
});

test("scroll area retains Radix root, viewport, scrollbar and corner with pilot tokens", () => {
  for (const Comp of [ScrollArea, ScrollBar]) {
    assert.equal(typeof Comp, "function");
  }

  const tree = h(
    ScrollArea,
    { className: "h-40 w-60" },
    h("div", null, "Scrollable content"),
  );

  const flagOff = render(tree);
  assert.doesNotMatch(flagOff, /kt-nav-/);
  assert.doesNotMatch(flagOff, /data-kt-pilot-nav/);
  assert.match(flagOff, /data-slot="scroll-area"/);
  assert.match(flagOff, /data-slot="scroll-area-viewport"/);
  assert.match(flagOff, /class="relative h-40 w-60"/);
  assert.match(flagOff, /focus-visible:ring-ring/);
  assert.match(flagOff, /Scrollable content/);

  const flagOn = pilot(tree);
  assert.doesNotMatch(flagOn, /data-kt-pilot-nav/);
  assert.match(flagOn, /kt-nav-scroll-area/);
  assert.match(flagOn, /kt-nav-scroll-viewport/);
  assert.match(flagOn, /class="relative kt-nav-scroll-area h-40 w-60"/);
  assert.doesNotMatch(flagOn, /focus-visible:ring-ring/);
  assert.match(flagOn, /Scrollable content/);

  const src = source("scroll-area.tsx");
  assert.match(src, /useDesignPilotKit/);
  assert.doesNotMatch(src, /data-kt-pilot-nav/);
  assert.match(src, /kt-nav-scrollbar/);
  assert.match(src, /kt-nav-scrollbar-thumb/);
  assert.match(src, /kt-nav-scroll-corner/);
  assert.match(src, /data-slot="scroll-area-corner"/);
  assert.match(src, /orientation = "vertical"/);
  assert.match(src, /ScrollAreaPrimitive\.Corner/);
  assert.equal((src.match(/\{\.\.\.props\}/g) ?? []).length, 2);
});

test("app switcher preserves safe links and uses public Button/Badge primitives", () => {
  assert.equal(isSafeAppUrl("https://ok.example/path"), true);
  assert.equal(isSafeAppUrl("/workspace"), true);
  assert.equal(isSafeAppUrl("javascript:alert(1)"), false);
  assert.equal(isSafeAppUrl("data:text/html,<h1>x</h1>"), false);
  assert.equal(isSafeAppUrl("//evil.example"), false);
  assert.equal(isSafeAppUrl("https://ok.example\\evil"), false);

  const links = buildKasitekAppLinks({
    current: "growth",
    growthUrl: "https://growth.example.com/workspace",
    agencyUrl: "https://agency.example.com/",
  });
  const unsafe = buildKasitekAppLinks({
    current: "growth",
    agencyUrl: "javascript:alert(1)",
    agentsUrl: "//evil.example",
  });
  assert.deepEqual(
    unsafe.map((app) => app.id),
    ["growth"],
  );

  const listOff = render(h(KasitekAppList, { apps: links }));
  assert.doesNotMatch(listOff, /kt-nav-|data-kt-pilot-nav|kt-badge/);
  assert.match(listOff, /data-slot="badge"/);
  assert.match(listOff, /data-variant="outline"/);
  assert.match(listOff, /aria-current="page"/);
  assert.match(listOff, /href="https:\/\/agency\.example\.com"/);
  assert.match(listOff, /Current/);

  const listOn = pilot(h(KasitekAppList, { apps: links }));
  assert.doesNotMatch(listOn, /data-kt-pilot-nav/);
  assert.match(listOn, /kt-nav-app-list/);
  assert.match(listOn, /kt-nav-app-item kt-nav-app-item-current/);
  assert.match(listOn, /kt-nav-app-link/);
  assert.match(listOn, /kt-nav-app-mark kt-nav-app-mark-current/);
  assert.match(listOn, /kt-badge/);
  assert.match(listOn, /kt-nav-app-badge/);
  assert.match(listOn, /data-slot="badge"/);
  assert.match(listOn, /aria-current="page"/);
  assert.match(listOn, /href="https:\/\/agency\.example\.com"/);
  assert.match(listOn, /Current/);

  const switcher = h(AppSwitcher, {
    current: "agency",
    apps: buildKasitekAppLinks({
      current: "agency",
      agencyUrl: "https://agency.example.com/",
    }),
    className: "custom-trigger",
  });
  const switcherOff = render(switcher);
  assert.doesNotMatch(switcherOff, /kt-btn|kt-icon|data-kt-pilot-nav/);
  assert.match(switcherOff, /data-slot="button"/);
  assert.match(switcherOff, /aria-label="Switch apps, current app Vessel"/);
  assert.match(switcherOff, /title="Switch apps, current app Vessel"/);
  assert.match(switcherOff, /aria-haspopup="menu"/);
  assert.match(switcherOff, /aria-expanded="false"/);
  assert.match(switcherOff, /custom-trigger/);

  const switcherOn = pilot(switcher);
  assert.doesNotMatch(switcherOn, /data-kt-pilot-nav/);
  assert.match(switcherOn, /data-slot="button"/);
  assert.match(switcherOn, /class="[^"]*kt-btn[^"]*kt-ghost[^"]*kt-icon[^"]*custom-trigger/);
  assert.match(switcherOn, /aria-label="Switch apps, current app Vessel"/);
  assert.match(switcherOn, /title="Switch apps, current app Vessel"/);
  assert.equal(switcherOn.match(/<button/g)?.length, 1);

  const src = source("app-switcher.tsx");
  assert.match(src, /useDesignPilotKit/);
  assert.match(src, /import \{ Badge \} from "\.\/badge\.js"/);
  assert.match(src, /import \{ Button \} from "\.\/button\.js"/);
  assert.doesNotMatch(src, /kit\.IconButton|kit\.Badge|data-kt-pilot-nav/);
  assert.match(src, /isSafeAppUrl/);
  assert.match(src, /aria-current="page"/);
});

test("nav-adapters.css stays scoped to .kt-design inside @layer components", () => {
  const css = source("nav-adapters.css");
  assert.match(css, /@layer components\s*\{/);
  assert.match(css, /\.kt-design \.kt-nav-app-list\b/);
  assert.match(css, /\.kt-design \.kt-nav-tabs\b/);
  assert.match(css, /\.kt-design \.kt-nav-tabs-list\b/);
  assert.match(css, /\.kt-design \.kt-nav-menu\b/);
  assert.match(css, /\.kt-design \.kt-nav-tooltip\b/);
  assert.match(css, /\.kt-design \.kt-nav-scroll-viewport\b/);
  assert.match(css, /\.kt-design \.kt-nav-menu-indicator\s*\{\s*inset-inline-start:/);
  assert.match(css, /\.kt-design \.kt-nav-menu-chevron\s*\{\s*margin-inline-start:/);
  assert.match(
    css,
    /\.kt-design \.kt-nav-tab\[aria-selected="true"\]::after\s*\{[\s\S]*?inset-inline: 6px/,
  );
  assert.match(
    css,
    /\.kt-design \.kt-nav-tabs\[data-orientation="vertical"\] \.kt-nav-tab\[aria-selected="true"\]::after\s*\{[\s\S]*?inset-inline-end: -1px/,
  );
  assert.doesNotMatch(css, /data-kt-pilot/);
  assert.match(css, /var\(--kt-/);
  assert.match(css, /box-shadow: var\(--kt-shadow-2\)/);
  assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b/);
  assert.match(css, /prefers-reduced-motion:\s*reduce/);
  assert.match(css, /data-motion="reduce"/);
  assert.match(css, /forced-colors:\s*active/);
  assert.doesNotMatch(css, /!important/);
});

test("sidebar adapter keeps sections in one nav and handles collapsed groups outside and inside pilot", () => {
  const sections = [
    {
      id: "home",
      label: "Home",
      items: [{ id: "/one", label: "One", href: "/one", icon: h("span", null, "1") }],
    },
    {
      id: "work",
      label: "Work",
      collapsible: true,
      collapsed: true,
      onToggle() {},
      items: [{ id: "/two", label: "Two", href: "/two" }],
    },
  ];

  const off = render(
    h(Sidebar, {
      header: h("span", null, "Brand"),
      sections,
      activeId: "/one",
    }),
  );
  assert.doesNotMatch(off, /data-kt-pilot-nav|kt-nav-/);
  assert.match(off, /data-slot="sidebar"/);
  assert.match(off, /data-collapsed="false"/);
  assert.match(off, /aria-label="Sidebar"/);
  assert.match(off, /aria-label="Primary navigation"/);
  assert.match(off, /aria-expanded="false"/);
  assert.match(off, /aria-controls="[^"]+"/);
  assert.match(off, /<ul[^>]*hidden=""/);
  assert.match(off, /aria-current="page"/);

  const kit = { ...design, ...shell };
  const on = pilot(
    h(Sidebar, {
      header: h("span", null, "Brand"),
      sections,
      activeId: "/one",
      label: "Sidebar",
      navigationLabel: "Workspace",
    }),
    kit,
  );
  assert.match(on, /data-kt-pilot-nav=""/);
  assert.match(on, /class="kt-sidebar[^"]*"/);
  assert.match(on, /data-collapsed="false"/);
  assert.match(
    on,
    /<nav class="kt-sidebar-nav" aria-label="Workspace"><div class="kt-nav-section"/,
  );
  assert.match(on, /class="kt-nav-label kt-nav-group-toggle"/);
  assert.match(on, /aria-expanded="false"/);
  assert.match(on, /aria-controls="[^"]+"/);
  assert.match(on, /<ul[^>]*class="kt-nav-list"[^>]*hidden=""/);
  assert.match(on, /aria-current="page"/);

  // Whole-sidebar collapse must not drop group controls from the tree: the
  // library only hides them through data-collapsed on wide layouts while narrow
  // drawers ignore the collapsed prop.
  const collapsedOn = pilot(
    h(Sidebar, {
      header: h("span", null, "Brand"),
      sections,
      activeId: "/one",
      collapsed: true,
    }),
    kit,
  );
  assert.match(collapsedOn, /data-collapsed="true"/);
  assert.match(collapsedOn, /class="kt-nav-label kt-nav-group-toggle"/);
  assert.match(collapsedOn, /aria-expanded="false"/);
});

test("sidebar adapter avoids static design imports and scopes collapsed CSS", () => {
  const src = source("sidebar.tsx");
  assert.match(src, /import \{ useDesignPilotKit \} from "\.\/pilot-kit\.js"/);
  assert.doesNotMatch(src, /from ["']@kasitek\/design/);
  assert.match(src, /kit\.Sidebar/);

  const css = source("nav-adapters.css");
  assert.match(css, /\.kt-design \.kt-nav-list\[hidden\]\s*\{\s*display:\s*none;/);
  assert.match(
    css,
    /\.kt-design \.kt-sidebar\[data-collapsed="true"\] \.kt-nav-group-toggle\s*\{\s*display:\s*none;/,
  );
  assert.match(
    css,
    /\.kt-design[\s\S]*?\.kt-sidebar\[data-collapsed="true"\][\s\S]*?\.kt-nav-list\[hidden\]\s*\{\s*display:\s*flex;/,
  );
});
