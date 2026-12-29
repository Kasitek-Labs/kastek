import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup as render } from "react-dom/server";
import { SharedDesignProvider } from "../dist/design-provider.js";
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

function provider(child, props = {}) {
  return render(
    h(
      SharedDesignProvider,
      { accent: "ripple", theme: "light", ...props },
      child,
    ),
  );
}

function source(file) {
  return fs.readFileSync(path.join(__dirname, "../src", file), "utf8");
}

function tagFor(html, slot) {
  const match = html.match(new RegExp(`<[^>]*data-slot="${slot}"[^>]*>`));
  return match?.[0] ?? "";
}

test("tabs keep the compound Radix API with canonical classes", () => {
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

  const html = provider(tree);
  assert.doesNotMatch(html, /data-kt-pilot-nav/);
  assert.match(html, /data-slot="tabs"/);
  assert.match(html, /data-slot="tabs-list"/);
  assert.match(html, /data-slot="tabs-trigger"/);
  assert.match(html, /data-slot="tabs-content"/);
  assert.match(html, /role="tablist"/);
  assert.match(html, /aria-label="Views"/);
  assert.match(html, /aria-selected="true"/);
  assert.match(html, /data-state="active"/);
  assert.match(html, /aria-controls="[^"]+"/);
  assert.match(html, /role="tabpanel"/);
  assert.match(html, /disabled=""/);
  assert.match(tagFor(html, "tabs"), /class="kt-nav-tabs custom-tabs"/);
  assert.match(tagFor(html, "tabs-list"), /class="kt-nav-tabs-list w-full"/);
  assert.match(tagFor(html, "tabs-trigger"), /class="kt-nav-tab"/);
  assert.match(tagFor(html, "tabs-content"), /class="kt-nav-tab-panel pt-3"/);
  assert.doesNotMatch(html, /bg-muted/);
  assert.match(html, /hidden=""/);
});

test("tabs preserve orientation metadata and refs/props spread", () => {
  const vertical = provider(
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
  assert.doesNotMatch(src, /useDesignPilotKit|useDesignKit|data-kt-pilot-nav/);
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

  const html = provider(trigger);
  assert.doesNotMatch(html, /data-kt-pilot-nav/);
  assert.match(html, /data-slot="dropdown-menu-trigger"/);
  assert.match(html, /aria-haspopup="menu"/);
  assert.match(html, /aria-expanded="false"/);
  assert.match(html, /aria-label="Actions"/);
  assert.equal(html.match(/<button/g)?.length, 1);
});

test("dropdown menu content and items use canonical classes with logical indicators", () => {
  const src = source("dropdown-menu.tsx");
  assert.doesNotMatch(src, /useDesignPilotKit|useDesignKit|data-kt-pilot-nav/);
  assert.doesNotMatch(src, /kit \?|kit &&|!kit/);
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
  assert.doesNotMatch(src, /bg-popover text-popover-foreground/);
  assert.doesNotMatch(src, /focus:bg-accent/);
  assert.doesNotMatch(src, /data-\[variant=destructive\]/);

  const css = source("nav-adapters.css");
  assert.match(css, /\.kt-design \.kt-nav-menu-indicator\s*\{\s*inset-inline-start:/);
  assert.match(css, /\.kt-design \.kt-nav-menu-chevron\s*\{\s*margin-inline-start:/);
});

test("tooltip keeps compound Radix API, portal and arrow with canonical tokens", () => {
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
  const html = provider(tree);
  assert.doesNotMatch(html, /kt-nav-|data-kt-pilot-nav/);
  assert.match(html, /data-slot="tooltip-trigger"/);
  assert.match(html, /<button[^>]*>Info<\/button>/);

  // A surrounding provider keeps its delayDuration instead of a nested default.
  const provided = provider(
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
  assert.equal(provided, html);

  const src = source("tooltip.tsx");
  assert.doesNotMatch(src, /useDesignPilotKit|useDesignKit|data-kt-pilot-nav/);
  assert.match(src, /delayDuration = 0/);
  assert.match(src, /sideOffset = 0/);
  assert.match(src, /TooltipProviderContext/);
  assert.match(src, /hasProvider \? root : <TooltipProvider>\{root\}<\/TooltipProvider>/);
  assert.match(src, /kt-nav-tooltip\b/);
  assert.match(src, /kt-nav-tooltip-arrow/);
  assert.match(src, /TooltipPrimitive\.Portal/);
  assert.match(src, /TooltipPrimitive\.Arrow/);
  assert.doesNotMatch(src, /bg-foreground text-background/);
});

test("scroll area retains Radix root, viewport, scrollbar and corner with canonical tokens", () => {
  for (const Comp of [ScrollArea, ScrollBar]) {
    assert.equal(typeof Comp, "function");
  }

  const tree = h(
    ScrollArea,
    { className: "h-40 w-60" },
    h("div", null, "Scrollable content"),
  );

  const html = provider(tree);
  assert.doesNotMatch(html, /data-kt-pilot-nav/);
  assert.match(html, /data-slot="scroll-area"/);
  assert.match(html, /data-slot="scroll-area-viewport"/);
  assert.match(html, /class="relative kt-nav-scroll-area h-40 w-60"/);
  assert.match(html, /class="kt-nav-scroll-viewport size-full"/);
  assert.doesNotMatch(html, /focus-visible:ring-ring/);
  assert.match(html, /Scrollable content/);

  const src = source("scroll-area.tsx");
  assert.doesNotMatch(src, /useDesignPilotKit|useDesignKit|data-kt-pilot-nav/);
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
    growthUrl: "//evil.example",
  });
  assert.deepEqual(
    unsafe.map((app) => app.id),
    ["growth"],
  );

  const list = provider(h(KasitekAppList, { apps: links }));
  assert.doesNotMatch(list, /data-kt-pilot-nav/);
  assert.match(list, /kt-nav-app-list/);
  assert.match(list, /kt-nav-app-item kt-nav-app-item-current/);
  assert.match(list, /kt-nav-app-link/);
  assert.match(list, /kt-nav-app-mark kt-nav-app-mark-current/);
  assert.match(list, /kt-badge/);
  assert.match(list, /kt-nav-app-badge/);
  assert.match(list, /data-slot="badge"/);
  assert.match(list, /data-variant="outline"/);
  assert.match(list, /aria-current="page"/);
  assert.match(list, /href="https:\/\/agency\.example\.com"/);
  assert.match(list, /Current/);

  const switcher = h(AppSwitcher, {
    current: "agency",
    apps: buildKasitekAppLinks({
      current: "agency",
      agencyUrl: "https://agency.example.com/",
    }),
    className: "custom-trigger",
  });
  const switcherHtml = provider(switcher);
  assert.doesNotMatch(switcherHtml, /data-kt-pilot-nav/);
  assert.match(switcherHtml, /data-slot="button"/);
  assert.match(switcherHtml, /class="[^"]*kt-btn[^"]*kt-ghost[^"]*kt-icon[^"]*custom-trigger/);
  assert.match(switcherHtml, /aria-label="Switch apps, current app Vessel"/);
  assert.match(switcherHtml, /title="Switch apps, current app Vessel"/);
  assert.match(switcherHtml, /aria-haspopup="menu"/);
  assert.match(switcherHtml, /aria-expanded="false"/);
  assert.equal(switcherHtml.match(/<button/g)?.length, 1);

  const src = source("app-switcher.tsx");
  assert.doesNotMatch(src, /useDesignPilotKit|useDesignKit|data-kt-pilot-nav/);
  assert.match(src, /import \{ Badge \} from "\.\/badge\.js"/);
  assert.match(src, /import \{ Button \} from "\.\/button\.js"/);
  assert.doesNotMatch(src, /kit\.IconButton|kit\.Badge/);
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
  assert.doesNotMatch(css, /data-kt-pilot|design pilot|lazy|body\.kt-design/);
  assert.match(css, /var\(--kt-/);
  assert.match(css, /box-shadow: var\(--kt-shadow-2\)/);
  assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b/);
  assert.match(css, /prefers-reduced-motion:\s*reduce/);
  assert.match(css, /data-motion="reduce"/);
  assert.match(css, /forced-colors:\s*active/);
  assert.doesNotMatch(css, /!important/);
});

test("sidebar adapter keeps sections in one nav and expands groups on a collapsed rail", () => {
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

  const plain = provider(
    h(Sidebar, {
      header: h("span", null, "Brand"),
      sections: [
        {
          id: "home",
          label: "Home",
          items: [{ id: "/one", label: "One", href: "/one" }],
        },
      ],
      activeId: "/one",
    }),
  );
  assert.match(plain, /data-slot="sidebar"/);
  assert.match(plain, /class="kt-sidebar"/);
  assert.match(plain, /data-collapsed="false"/);
  assert.match(plain, /aria-label="Sidebar"/);
  assert.match(plain, /aria-label="Primary navigation"/);
  assert.match(plain, /aria-current="page"/);
  assert.doesNotMatch(plain, /data-kt-pilot-nav/);

  const html = provider(
    h(Sidebar, {
      header: h("span", null, "Brand"),
      sections,
      activeId: "/one",
      label: "Sidebar",
      navigationLabel: "Workspace",
    }),
  );
  assert.doesNotMatch(html, /data-kt-pilot-nav/);
  assert.match(html, /class="kt-sidebar"/);
  assert.match(html, /data-collapsed="false"/);
  assert.match(html, /aria-label="Sidebar"/);
  assert.match(html, /aria-label="Workspace"/);
  assert.match(html, /class="kt-nav-section"/);
  assert.match(html, /class="kt-nav-label kt-nav-group-toggle"/);
  assert.match(html, /aria-expanded="false"/);
  assert.match(html, /aria-controls="[^"]+"/);
  assert.match(html, /<ul[^>]*class="kt-nav-list"[^>]*hidden=""/);
  assert.match(html, /aria-current="page"/);

  // Whole-sidebar collapse must not drop group controls from the tree: the
  // library only hides them through data-collapsed on wide layouts while narrow
  // drawers ignore the collapsed prop. Groups on a collapsed rail stay expanded
  // so ARIA and rendered items agree.
  const collapsedOn = provider(
    h(Sidebar, {
      header: h("span", null, "Brand"),
      sections,
      activeId: "/one",
      collapsed: true,
    }),
  );
  assert.match(collapsedOn, /data-collapsed="true"/);
  assert.match(collapsedOn, /class="kt-nav-label kt-nav-group-toggle"/);
  assert.match(collapsedOn, /aria-expanded="true"/);
  assert.doesNotMatch(collapsedOn, /<ul[^>]*hidden=""/);
});

test("sidebar adapter avoids static design imports and scopes collapsed CSS", () => {
  const src = source("sidebar.tsx");
  assert.match(src, /import \{ useDesignKit \} from "\.\/pilot-kit\.js"/);
  assert.doesNotMatch(src, /useDesignPilotKit|data-kt-pilot-nav/);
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
