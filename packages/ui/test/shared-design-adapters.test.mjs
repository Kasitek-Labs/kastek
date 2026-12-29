import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup as render } from "react-dom/server";
import { SharedDesignProvider } from "@kasitek-labs/ui/design-provider";
import { Popover } from "@kasitek-labs/ui/popover";
import { ConfirmDialog } from "@kasitek-labs/ui/confirm-dialog";
import { CopyField } from "@kasitek-labs/ui/copy-field";
import { Pagination } from "@kasitek-labs/ui/pagination";
import { CommandDialog, CommandPalette } from "@kasitek-labs/ui/command-palette";
import { DataTable } from "@kasitek-labs/ui/table";
import { AppearanceSettings } from "@kasitek-labs/ui/appearance-settings";
import {
  ApiKeyField,
  AppShell,
  OfflineState,
  SettingsLayout,
} from "@kasitek-labs/ui/shell";
import {
  MultiSelect,
  NumberInput,
  PasswordField,
  Slider,
  TextField,
} from "@kasitek-labs/ui/fields";
import {
  CodeBlock,
  CodeDiff,
  JsonEditor,
  JsonPreview,
  Markdown,
} from "@kasitek-labs/ui/code";
import {
  EmptyState,
  ErrorBanner,
  ErrorState,
  Loading,
  Notice,
  RolePill,
  Spinner,
  StatusPill,
  UnsupportedPanel,
} from "@kasitek-labs/ui/feedback";
import {
  BrandLockup,
  BrandMark,
  ProductMark,
  productBrands,
  productMarkSvg,
} from "@kasitek-labs/ui/brand";
import { Icon, Play, iconNames } from "@kasitek-labs/ui/icons";
import { Toaster } from "@kasitek-labs/ui/sonner";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const source = (name) => fs.readFileSync(path.join(__dirname, "../src", name), "utf8");
const packageJson = JSON.parse(
  fs.readFileSync(path.join(__dirname, "../package.json"), "utf8"),
);
const stripComments = (value) =>
  value.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

function provider(child, props = {}) {
  return render(
    h(
      SharedDesignProvider,
      { theme: "light", accent: "spectra", ...props },
      child,
    ),
  );
}

test("public export map exposes the shared Spectra adapter entries", () => {
  const entries = [
    "./design-appearance",
    "./brand",
    "./chat",
    "./icons",
    "./shell",
    "./fields",
    "./code",
    "./editor",
    "./feedback",
    "./popover",
    "./pagination",
    "./command-palette",
    "./confirm-dialog",
    "./copy-field",
    "./appearance-settings",
    "./data-table",
  ];
  for (const entry of entries) {
    assert.ok(packageJson.exports[entry], `${entry} export exists`);
    assert.match(packageJson.exports[entry].types, /^\.\/dist\/.+\.d\.ts$/);
    assert.match(packageJson.exports[entry].default, /^\.\/dist\/.+\.js$/);
  }
  assert.equal(
    packageJson.exports["./editor"].default,
    packageJson.exports["./code"].default,
  );
  assert.equal(packageJson.exports["./data-table"].default, "./dist/data-table.js");
});

test("new adapters avoid direct design runtime imports and unsafe overlay stacks", () => {
  const adapterFiles = [
    "popover.tsx",
    "confirm-dialog.tsx",
    "copy-field.tsx",
    "pagination.tsx",
    "command-palette.tsx",
    "fields.tsx",
    "code.tsx",
    "chat.tsx",
    "sidebar.tsx",
    "feedback.tsx",
    "data-table.tsx",
    "appearance-settings.tsx",
    "shell.tsx",
  ];
  for (const file of adapterFiles) {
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

  for (const file of [
    "dialog.tsx",
    "alert-dialog.tsx",
    "sheet.tsx",
    "select.tsx",
    "dropdown-menu.tsx",
    "tooltip.tsx",
  ]) {
    const src = source(file);
    assert.match(src, /useSharedDesignPortalContainer/, file);
    assert.match(src, /container=/, file);
  }
  assert.match(source("sonner.tsx"), /useSharedDesignContext/);
  assert.match(source("sonner.tsx"), /createPortal/);
  assert.match(source("design-provider.tsx"), /acquireSharedDesignPortal/);
  assert.match(source("design-provider.tsx"), /releaseSharedDesignPortal/);
  assert.match(
    source("design-provider.tsx"),
    /matchMedia\("\(prefers-color-scheme: dark\)"\)/,
  );
  assert.match(source("design-portal.ts"), /data-shared-design-portal-root/);
  assert.match(source("design-portal.ts"), /owners\.push/);
  assert.match(source("design-portal.ts"), /owners\.filter/);

  assert.doesNotMatch(source("popover.tsx"), /showPopover|popover=["']manual/);
  assert.doesNotMatch(source("fields.tsx"), /kit\.MultiSelect/);
  assert.doesNotMatch(source("data-table.tsx"), /kit\.DataTable/);
  assert.match(source("confirm-dialog.tsx"), /AlertDialogContent/);
  assert.match(source("confirm-dialog.tsx"), /defaultOpen = true/);
  assert.match(source("confirm-dialog.tsx"), /tone=\{isDanger \? "danger" : "default"\}/);
  assert.match(source("command-palette.tsx"), /DialogContent/);
  assert.match(source("command-palette.tsx"), /role="combobox"/);
  assert.match(source("command-palette.tsx"), /role="listbox"/);
  assert.match(source("data-table.tsx"), /<Pagination/);
  assert.match(source("data-table.tsx"), /<Popover/);
  assert.match(source("appearance-settings.tsx"), /kit\.AppearanceSettings/);
  assert.match(source("appearance-settings.tsx"), /resetAppearance/);
  assert.match(source("shell.tsx"), /useKeyboardShortcut/);
  assert.match(source("shell.tsx"), /kit\.AppShell/);
  for (const file of ["shell.tsx", "sidebar.tsx", "code.tsx"]) {
    const src = source(file);
    assert.match(src, /useDesignKit/, `${file} uses canonical provider hook`);
    assert.doesNotMatch(
      src,
      /useDesignPilotKit|data-kt-pilot|legacyClassName/,
      `${file} has no legacy fallback wiring`,
    );
  }
});

test("provider portal and overlay source preserves single-root semantics", () => {
  const portal = source("design-portal.ts");
  assert.match(portal, /root\.className = "kt-design"/);
  assert.match(portal, /root\.dataset\.mode = resolvedTheme/);
  assert.match(portal, /root\.style\.setProperty\("--kt-ui"/);
  assert.match(portal, /root\.style\.setProperty\("--kt-content"/);
  assert.match(portal, /root\.style\.setProperty\("--kt-code"/);
  assert.match(portal, /portalRoot\.remove\(\)/);

  const sonner = source("sonner.tsx");
  assert.match(sonner, /shared\?\.resolvedTheme \?\? documentTheme/);
  assert.match(sonner, /shared\?\.portalContainer/);
  assert.match(sonner, /--normal-bg/);
});

test("Popover renders an anchored trigger without a native top-layer surface", () => {
  const closed = render(
    h(
      Popover,
      { trigger: h("button", { type: "button" }, "Open") },
      h("div", null, "Menu"),
    ),
  );
  assert.match(closed, /data-slot="popover-anchor"/);
  assert.match(closed, /aria-haspopup="dialog"/);
  assert.match(closed, /aria-expanded="false"/);
  assert.doesNotMatch(closed, /data-slot="popover-content"/);

  const open = render(
    h(
      Popover,
      {
        open: true,
        role: "listbox",
        label: "Options",
        trigger: h("button", { type: "button" }, "Open"),
      },
      h("div", null, "Option"),
    ),
  );
  assert.match(open, /aria-haspopup="listbox"/);
  assert.match(open, /aria-expanded="true"/);
  assert.match(open, /aria-controls="kt-popover-/);
  assert.doesNotMatch(open, /showPopover|popover=/);
});

test("CopyField, Pagination and feedback primitives keep accessible markup", () => {
  const copy = render(h(CopyField, { value: "sk-live-secret", label: "API key" }));
  assert.match(copy, /data-slot="copy-field"/);
  assert.match(copy, />sk-live-secret</);
  assert.match(copy, />Copy API key</);
  assert.match(copy, /role="status"/);

  const pagination = provider(h(Pagination, { page: 2, pageCount: 5 }));
  assert.match(pagination, /data-slot="pagination"/);
  assert.match(pagination, /kt-pagination/);
  assert.match(pagination, /Page 2 of 5/);
  assert.equal((pagination.match(/Page 2 of 5/g) ?? []).length, 1);
  assert.match(pagination, /aria-current="page"/);
  assert.match(pagination, /aria-label="Previous page"/);
  assert.match(pagination, /aria-label="Next page"/);

  const notice = provider(
    h(Notice, { tone: "error", title: "Heads up" }, "Body"),
  );
  assert.match(notice, /role="alert"/);
  assert.match(notice, /data-tone="error"/);
  assert.match(notice, /Heads up/);
  assert.match(provider(h(StatusPill, { status: "failed" })), /data-tone="danger"/);
  assert.match(provider(h(RolePill, { role: "owner" })), /data-tone="accent"/);
  assert.match(provider(h(Loading)), /role="status"/);
  assert.match(provider(h(Loading)), /Loading…/);
  assert.match(provider(h(Spinner, { label: "Saving" })), /aria-label="Saving"/);
  assert.match(
    provider(h(EmptyState, { title: "Nothing", description: "No rows" })),
    /data-slot="empty-state"/,
  );
  assert.match(
    provider(h(ErrorState, { title: "Failed", description: "Try later" })),
    /data-slot="error-state"/,
  );
  assert.match(
    provider(h(ErrorBanner, { error: new Error("Boom") })),
    /Boom/,
  );
  assert.match(
    provider(h(UnsupportedPanel, { message: "No capability" })),
    /Not supported in this mode/,
  );

  const statusInProvider = provider(h(StatusPill, { status: "failed" }));
  assert.match(statusInProvider, /data-status="failed"/);
  assert.match(statusInProvider, /failed/);
  const noticeInProvider = provider(h(Notice, { tone: "error" }, "Body"));
  assert.match(noticeInProvider, /role="alert"/);
  assert.match(noticeInProvider, /kt-callout/);
});

test("field adapters validate props and keep the fixed-layer MultiSelect", () => {
  const text = provider(
    h(TextField, {
      label: "Name",
      name: "name",
      hint: "Hint",
      error: "Required",
    }),
  );
  assert.match(text, /data-slot="text-field"/);
  assert.match(text, /aria-invalid="true"/);
  assert.match(text, /role="alert"/);

  const password = provider(
    h(PasswordField, { label: "Password", name: "password" }),
  );
  assert.match(password, /type="password"/);
  assert.match(password, /data-slot="password-field"/);

  const number = provider(
    h(NumberInput, {
      label: "Count",
      value: 3,
      precision: 2,
      min: 0,
      max: 10,
      step: 1,
    }),
  );
  assert.match(number, /role="spinbutton"/);
  assert.match(number, /inputMode="decimal"/);
  assert.match(number, /aria-valuenow="3"/);
  assert.match(number, /value="3"/);
  assert.doesNotMatch(number, /precision=/);
  assert.doesNotMatch(number, /\slabel=/);

  const multi = provider(
    h(MultiSelect, {
      label: "Roles",
      options: [
        { value: "a", label: "Alpha" },
        { value: "b", label: "Beta" },
      ],
      defaultValue: ["a"],
    }),
  );
  assert.match(multi, /role="combobox"/);
  assert.match(multi, /Alpha/);
  assert.match(multi, /Remove Alpha/);
  assert.match(multi, /data-slot="popover-anchor"/);

  const slider = provider(
    h(Slider, { label: "Opacity", value: 50, min: 0, max: 100, showValue: true }),
  );
  assert.match(slider, /type="range"/);
  assert.match(slider, />50</);
});

test("code and JSON wrappers expose preview, diff and validation states", () => {
  const block = provider(
    h(CodeBlock, { code: "const x = 1;", language: "ts", title: "Example" }),
  );
  assert.match(block, /class="kt-codeblock"/);
  assert.match(block, /kt-codeblock-title">Example</);
  assert.match(block, /language-ts/);
  assert.match(block, /kt-tok-keyword/);
  assert.match(block, /role="region"/);
  assert.match(block, /aria-label="Example code"/);
  assert.match(block, /aria-label="Copy code"/);

  const diff = provider(
    h(CodeDiff, {
      before: "const x = 1;",
      after: "const x = 2;",
      title: "Changes",
      beforeLabel: "Old",
      afterLabel: "New",
      context: 1,
    }),
  );
  assert.match(diff, /class="kt-code-diff"/);
  assert.match(diff, /kt-code-diff-title">Changes</);
  assert.match(diff, /aria-label="1 added, 1 removed"/);
  assert.match(diff, /aria-label="Changes diff"/);
  assert.match(diff, /Old to New changes/);

  const preview = provider(h(JsonPreview, { value: { hello: "world" } }));
  assert.match(preview, /class="kt-codeblock"/);
  assert.match(preview, /language-json/);
  assert.match(preview, /kt-tok-property/);
  assert.match(preview, /hello/);

  const invalid = provider(
    h(JsonEditor, { value: "{bad", onChange: () => {} }),
  );
  assert.match(invalid, /data-slot="json-editor"/);
  assert.match(invalid, /role="alert"/);
  assert.match(invalid, /Invalid JSON/);
  const valid = provider(
    h(JsonEditor, { value: '{"ok":true}', onChange: () => {} }),
  );
  assert.doesNotMatch(valid, /role="alert"/);

  const markdown = provider(
    h(Markdown, {
      source:
        "# Title\n\n[unsafe](javascript:alert(1))\n\n![diagram](https://example.com/diagram.png)",
    }),
  );
  assert.match(markdown, /class="kt-markdown"/);
  assert.match(markdown, /<h1>Title<\/h1>/);
  assert.doesNotMatch(markdown, /# Title/);
  assert.doesNotMatch(markdown, /href="javascript:/);
  assert.match(markdown, /kt-md-link-blocked/);
  assert.match(markdown, /external image not loaded/);
});

test("shell adapters render canonically through the provider", () => {
  const shell = provider(
    h(
      AppShell,
      {
        sidebar: h("nav", { "aria-label": "Sidebar" }, "Sidebar"),
        header: h("header", null, "Header"),
      },
      h("p", null, "Content"),
    ),
  );
  assert.match(shell, /class="kt-app"/);
  assert.match(shell, /data-slot="app-shell"/);
  assert.match(shell, /kt-skip-link/);
  assert.match(shell, /kt-app-sidebar/);
  assert.match(shell, /kt-app-content/);
  assert.match(shell, /Content/);

  const apiKey = provider(
    h(ApiKeyField, {
      value: "sk-test",
      label: "Key",
      hint: "Hint",
      defaultRevealed: true,
      revealable: false,
      copyable: false,
    }),
  );
  assert.match(apiKey, /data-slot="api-key-field"/);
  assert.match(apiKey, /value="sk-test"/);
  assert.doesNotMatch(apiKey, /defaultRevealed|revealable|copyable/);
  assert.doesNotMatch(apiKey, /aria-label="Reveal API key"/);
  assert.doesNotMatch(apiKey, /aria-label="Copy API key"/);

  const maskedApiKey = provider(
    h(ApiKeyField, { value: "sk-live-secret", label: "Key" }),
  );
  assert.doesNotMatch(maskedApiKey, /sk-live-secret/);
  assert.match(maskedApiKey, /aria-label="Reveal API key"/);
  assert.match(maskedApiKey, /aria-label="Copy API key"/);

  const settings = provider(
    h(SettingsLayout, {
      tabs: [
        { id: "general", label: "General", content: "General panel" },
        { id: "appearance", label: "Appearance", content: "Appearance panel" },
      ],
    }),
  );
  assert.match(settings, /role="tablist"/);
  assert.match(settings, /aria-orientation="horizontal"/);
  assert.match(settings, /role="tab"/);
  assert.match(settings, /aria-selected="true"/);
  assert.match(settings, /aria-controls="[^"]+-panel-general"/);
  assert.match(settings, /role="tabpanel"/);
  assert.match(settings, /aria-labelledby="[^"]+-tab-general"/);
  assert.match(settings, /General panel/);

  const offline = provider(
    h(OfflineState, {
      status: "reconnecting",
      title: "Reconnecting",
      headingLevel: 2,
      retrying: true,
      compact: true,
    }),
  );
  assert.match(offline, /data-slot="offline-state"/);
  assert.match(offline, /data-status="reconnecting"/);
  assert.match(offline, /data-compact="true"/);
  assert.match(offline, /<h2[^>]*>Reconnecting<\/h2>/);
  assert.match(offline, /role="status"/);
  assert.doesNotMatch(offline, /\s(?:retrying|compact|headingLevel)=/);
});

test("DataTable uses shared semantic table and pagination adapters", () => {
  const rows = [
    { id: "a", name: "Alpha", status: "passed" },
    { id: "b", name: "Beta", status: "failed" },
    { id: "c", name: "Gamma", status: "passed" },
    { id: "d", name: "Delta", status: "passed" },
    { id: "e", name: "Epsilon", status: "failed" },
  ];
  const columns = [
    { key: "name", label: "Name", cell: (row) => row.name, sortable: true },
    { key: "status", label: "Status", cell: (row) => row.status },
  ];
  const table = provider(
    h(DataTable, {
      label: "Runs",
      rows,
      columns,
      rowKey: (row) => row.id,
      pagination: { page: 1, pageSize: 2, onPageChange: () => {} },
    }),
  );
  assert.match(table, /<table class="kt-table" aria-label="Runs">/);
  assert.match(table, /Alpha/);
  assert.match(table, /Beta/);
  assert.doesNotMatch(table, /Gamma/);
  assert.match(table, /Showing 1–2 of 5/);
  assert.equal((table.match(/Showing 1–2 of 5/g) ?? []).length, 1);
  assert.match(table, /data-slot="pagination"/);
  assert.doesNotMatch(table, /kt-pagination-status/);
  assert.doesNotMatch(table, /Page 1 of 3/);
  assert.match(table, /kt-table-shell/);

  const errorTable = provider(
    h(DataTable, {
      label: "Runs",
      rows: [],
      columns,
      rowKey: (row) => row.id,
      error: "Backend unavailable",
    }),
  );
  assert.match(errorTable, /role="alert"/);
  assert.match(errorTable, /Backend unavailable/);

  const selectedTable = provider(
    h(DataTable, {
      label: "Runs",
      rows,
      columns,
      rowKey: (row) => row.id,
      selection: {
        selectedKeys: new Set(["a"]),
        onChange: () => {},
      },
    }),
  );
  assert.match(selectedTable, /1 selected/);
  assert.match(selectedTable, /aria-label="Select all rows"/);
});

test("AppearanceSettings delegates to @kasitek/design and AccountMenu exposes trigger variants", async () => {
  const { AccountMenu } = await import("../dist/shell.js");
  const inProvider = provider(h(AppearanceSettings), {
    theme: "dark",
    accent: "spectra",
  });
  assert.match(inProvider, /data-slot="appearance-settings"/);
  assert.match(inProvider, /kt-preferences/);
  assert.match(inProvider, /kt-mode-cards/);
  assert.match(inProvider, /Colour mode/);
  assert.match(inProvider, /System/);
  assert.match(inProvider, /Light/);
  assert.match(inProvider, /Dark/);
  assert.match(inProvider, /kt-accent-swatches/);
  for (const label of ["Teal", "Nexus", "Spectra", "Ripple", "Vessel"]) {
    assert.match(inProvider, new RegExp(`>${label}<`));
  }
  assert.match(inProvider, /Layout &amp; text/);
  assert.match(inProvider, /Density/);
  assert.match(inProvider, /Text size/);
  assert.match(inProvider, /aria-label="Decrease interface size"/);
  assert.match(inProvider, /Accessibility/);
  assert.match(inProvider, /Contrast/);
  assert.match(inProvider, /Motion/);
  assert.match(inProvider, /Reset to defaults/);

  const detailed = provider(
    h(AccountMenu, {
      user: {
        name: "Lerato Kgosi",
        email: "lerato@example.com",
        avatarUrl: "https://example.com/avatar.png",
      },
      triggerVariant: "detailed",
      triggerLabel: "Workspace account",
      items: [{ id: "sign-out", label: "Sign out", tone: "danger", separatorBefore: true }],
    }),
  );
  assert.match(detailed, /data-slot="account-menu"/);
  assert.match(detailed, /data-variant="detailed"/);
  assert.match(detailed, /aria-label="Workspace account"/);
  assert.match(detailed, /lerato@example\.com/);
  assert.match(detailed, /kt-account-avatar-img/);

  const avatar = provider(
    h(AccountMenu, {
      user: { name: "Ari Smith", email: "ari@example.com" },
      triggerVariant: "avatar",
      triggerLabel: "Account",
      align: "end",
    }),
  );
  assert.match(avatar, /data-variant="avatar"/);
  assert.match(avatar, /aria-label="Account"/);
  assert.doesNotMatch(avatar, /kt-account-meta/);

  const tableSource = source("data-table.tsx");
  assert.doesNotMatch(
    tableSource,
    /className="kt-table-columns-item"[\s\S]{0,200}onClick=/,
    "DataTable column visibility label must rely on native Checkbox label association instead of a duplicate onClick handler",
  );

  const appearanceSource = source("appearance-settings.tsx");
  assert.match(appearanceSource, /kit\.AppearanceSettings/);
  assert.match(appearanceSource, /const controlled = value !== undefined;/);
  assert.match(
    appearanceSource,
    /if \(!controlled\) \{[\s\S]*shared\.setAppearance\(normalized\);[\s\S]*setInternal\(normalized\);[\s\S]*\}\s*onChange\?\.\(normalized\);/,
    "AppearanceSettings must update internal or provider state when uncontrolled even if onChange is supplied",
  );
  assert.match(
    appearanceSource,
    /shared\.resetAppearance\(\)/,
    "AppearanceSettings must call shared.resetAppearance() to clear persisted keys when uncontrolled",
  );
});

test("brand, icon and toast adapters use shared design exports", () => {
  const spectra = productBrands.find((brand) => brand.id === "spectra");
  assert.ok(spectra);
  assert.equal(spectra.darkHex.toUpperCase(), "#E9FA37");
  assert.match(productMarkSvg("spectra"), /<svg/);

  const mark = render(h(ProductMark, { product: "spectra", size: 24 }));
  assert.match(mark, /class="kt-mark"/);
  assert.match(mark, /role="img"/);
  assert.match(mark, /aria-label="Spectra"/);

  const brandMark = render(
    h(BrandMark, {
      product: "spectra",
      size: 24,
      decorative: true,
      className: "spectra-mark",
    }),
  );
  assert.match(brandMark, /data-slot="brand-mark"/);
  assert.match(brandMark, /data-product="spectra"/);
  assert.match(brandMark, /class="kt-brand-mark spectra-mark"/);
  assert.match(brandMark, /aria-hidden="true"/);
  assert.match(brandMark, /class="kt-mark"/);

  const lockup = render(
    h(BrandLockup, {
      product: "spectra",
      size: 24,
      byline: "by KasiTek",
      className: "brand",
      markClassName: "spectra-mark",
      nameClassName: "brand-name",
      bylineClassName: "brand-by",
    }),
  );
  assert.match(lockup, /data-slot="brand-lockup"/);
  assert.match(lockup, /data-product="spectra"/);
  assert.match(lockup, /class="kt-brand-lockup brand"/);
  assert.match(lockup, /class="kt-brand-mark kt-brand-lockup-mark spectra-mark"/);
  assert.match(lockup, /class="kt-brand-lockup-name brand-name">Spectra</);
  assert.match(lockup, /class="kt-brand-lockup-by brand-by">by KasiTek</);
  assert.match(lockup, /aria-hidden="true"/);

  const minimalLockup = render(h(BrandLockup, { product: "nexus" }));
  assert.match(minimalLockup, />Nexus</);
  assert.doesNotMatch(minimalLockup, /kt-brand-lockup-by/);

  const supplementalNames = [
    "BarChart3",
    "Blocks",
    "Brain",
    "Braces",
    "ChevronUp",
    "CircleDashed",
    "CircleX",
    "Clock",
    "CornerDownLeft",
    "Cpu",
    "Crosshair",
    "EllipsisVertical",
    "File",
    "Filter",
    "GitCompare",
    "Headphones",
    "History",
    "Import",
    "Info",
    "Library",
    "Link",
    "ListChecks",
    "LogOut",
    "Megaphone",
    "Pause",
    "PenLine",
    "Play",
    "Plug",
    "Target",
    "Telescope",
    "TrendingUp",
    "Upload",
    "User",
    "Wallet",
    "Workflow",
    "Wrench",
  ];
  for (const name of supplementalNames) {
    assert.ok(iconNames.includes(name), `${name} is exported by the shared icon adapter`);
  }
  assert.equal(new Set(iconNames).size, iconNames.length);

  assert.ok(iconNames.includes("Search"));
  const icon = render(h(Icon, { name: "Search", size: 20, "aria-label": "Search" }));
  assert.match(icon, /<svg/);
  assert.match(icon, /aria-label="Search"/);
  assert.doesNotMatch(icon, /aria-hidden="true"/);
  assert.match(icon, /width="20"/);
  assert.match(icon, /height="20"/);

  const decorativeIcon = render(h(Icon, { name: "Play", size: 20 }));
  assert.match(decorativeIcon, /<svg/);
  assert.match(decorativeIcon, /aria-hidden="true"/);
  assert.match(decorativeIcon, /stroke-width="1.75"/);
  assert.match(decorativeIcon, /width="20"/);
  assert.match(decorativeIcon, /height="20"/);
  assert.match(render(h(Play, { size: 18 })), /<svg/);
  assert.equal(render(h(Icon, { name: "MissingGlyph" })), "");

  const toast = provider(h(Toaster, { position: "bottom-center" }));
  assert.match(toast, /aria-label="Notifications alt\+T"/i);
  assert.match(toast, /aria-live="polite"/);

  assert.equal(CommandDialog, CommandPalette);
  assert.equal(typeof ConfirmDialog, "function");
});
