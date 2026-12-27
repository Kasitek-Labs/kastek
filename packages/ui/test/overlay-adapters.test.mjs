import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup as render } from "react-dom/server";
import * as design from "@kasitek/design";
import * as AlertDialogPrimitive from "@radix-ui/react-alert-dialog";
import { DesignPilotKitContext } from "../dist/pilot-kit.js";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
} from "../dist/dialog.js";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogOverlay,
  AlertDialogPortal,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "../dist/alert-dialog.js";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "../dist/sheet.js";
import {
  ConfirmationProvider,
  useConfirmationDialog,
} from "../dist/confirmation-provider.js";
import { Popover } from "../dist/popover.js";
import { Pagination } from "../dist/pagination.js";
import { CommandDialog, CommandPalette } from "../dist/command-palette.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const src = (name) => fs.readFileSync(path.join(__dirname, "../src", name), "utf8");

function pilot(child, value = design) {
  return render(h(DesignPilotKitContext.Provider, { value }, child));
}

function tagFor(html, slot) {
  const match = html.match(new RegExp(`<[^>]*data-slot="${slot}"[^>]*>`));
  return match?.[0] ?? "";
}

// AlertDialogCancel requires the AlertDialogContent context provider from Radix.
// Radix's portal does not render during SSR, so use the primitive content with
// forceMount to execute the public cancel wrapper on the server.
function inAlertContent(child, value) {
  const tree = h(
    AlertDialogPrimitive.Root,
    { open: true },
    h(AlertDialogPrimitive.Content, { forceMount: true }, child),
  );
  return value === undefined ? render(tree) : pilot(tree, value);
}

test("dialog preserves compound API, focus return, Escape disclosure and canonical close action", () => {
  for (const Comp of [
    Dialog,
    DialogClose,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogOverlay,
    DialogPortal,
    DialogTitle,
    DialogTrigger,
  ]) {
    assert.equal(typeof Comp, "function");
  }

  const tree = h(
    Dialog,
    { open: false },
    h(DialogTrigger, { asChild: true }, h("button", { type: "button" }, "Open")),
    h(
      DialogHeader,
      { className: "custom-header" },
      h(DialogTitle, { className: "custom-title" }, "Title"),
      h(DialogDescription, { className: "custom-description" }, "Description"),
    ),
    h(DialogFooter, { className: "custom-footer" }, h(DialogClose, { type: "button" }, "Done")),
  );

  const flagOff = render(tree);
  assert.doesNotMatch(flagOff, /kt-overlay-/);
  assert.doesNotMatch(flagOff, /data-kt-pilot-overlay/);
  for (const slot of [
    "dialog-trigger",
    "dialog-close",
    "dialog-header",
    "dialog-title",
    "dialog-description",
    "dialog-footer",
  ]) {
    assert.match(flagOff, new RegExp(`data-slot="${slot}"`));
  }
  const closeOff = tagFor(flagOff, "dialog-close");
  assert.match(closeOff, /type="button"/);
  assert.match(flagOff, /<button[^>]*data-slot="dialog-close"[^>]*>Done<\/button>/);
  assert.match(tagFor(flagOff, "dialog-header"), /custom-header/);
  assert.match(tagFor(flagOff, "dialog-title"), /custom-title/);
  assert.match(tagFor(flagOff, "dialog-description"), /custom-description/);
  assert.match(tagFor(flagOff, "dialog-footer"), /custom-footer/);

  const flagOn = pilot(tree);
  assert.doesNotMatch(flagOn, /data-kt-pilot-overlay/);
  assert.match(tagFor(flagOn, "dialog-header"), /kt-overlay-header/);
  assert.match(tagFor(flagOn, "dialog-header"), /custom-header/);
  assert.match(tagFor(flagOn, "dialog-title"), /kt-overlay-title/);
  assert.match(tagFor(flagOn, "dialog-title"), /custom-title/);
  assert.match(tagFor(flagOn, "dialog-description"), /kt-overlay-description/);
  assert.match(tagFor(flagOn, "dialog-description"), /custom-description/);
  assert.match(tagFor(flagOn, "dialog-footer"), /kt-overlay-footer/);
  assert.match(tagFor(flagOn, "dialog-footer"), /custom-footer/);
  assert.doesNotMatch(tagFor(flagOn, "dialog-title"), /text-lg leading-none/);
  assert.doesNotMatch(tagFor(flagOn, "dialog-description"), /text-muted-foreground text-sm/);

  const overlay = (className) =>
    h(Dialog, { open: true }, h(DialogOverlay, { className }));
  const overlayOff = render(overlay());
  assert.match(overlayOff, /data-slot="dialog-overlay"/);
  assert.match(overlayOff, /bg-black\/50/);
  assert.doesNotMatch(overlayOff, /data-kt-pilot-overlay|kt-overlay-backdrop/);

  const overlayPilot = pilot(overlay());
  assert.match(overlayPilot, /data-slot="dialog-overlay"/);
  assert.match(overlayPilot, /kt-overlay-backdrop/);
  assert.match(overlayPilot, /bg-\[var\(--overlay/);
  assert.match(overlayPilot, /backdrop-blur-\[2px\]/);
  assert.doesNotMatch(overlayPilot, /bg-black\/50/);
  assert.doesNotMatch(overlayPilot, /data-kt-pilot-overlay/);

  const overlayOn = pilot(overlay("bg-transparent"));
  assert.match(overlayOn, /kt-overlay-backdrop/);
  assert.match(overlayOn, /bg-transparent/);
  assert.doesNotMatch(overlayOn, /bg-\[var\(--overlay/);

  const dialogSource = src("dialog.tsx");
  assert.match(dialogSource, /showCloseButton = true/);
  assert.match(dialogSource, /details\[data-dialog-disclosure\]\[open\]/);
  assert.match(dialogSource, /disclosure\.open = false/);
  assert.match(dialogSource, /disclosure\.querySelector\("summary"\)\?\.focus\(\)/);
  assert.match(dialogSource, /onEscapeKeyDown\?\.\(event\)/);
  assert.match(dialogSource, /import \{ Button \} from "\.\/button\.js"/);
  assert.doesNotMatch(dialogSource, /buttonVariants/);
  assert.match(dialogSource, /<DialogPrimitive\.Close asChild>/);
  assert.match(dialogSource, /<Button[\s\S]*?type="button"[\s\S]*?variant="ghost"[\s\S]*?size="icon"/);
  assert.match(dialogSource, /aria-label="Close"/);
  assert.match(dialogSource, /<span className="sr-only">Close<\/span>/);
  assert.match(dialogSource, /data-slot="dialog-close"/);
  assert.match(dialogSource, /data-slot="dialog-content"/);
  assert.match(dialogSource, /useSharedDesignPortalContainer/);
  assert.match(dialogSource, /container=\{container \?\? sharedContainer\}/);
  assert.match(dialogSource, /kt-overlay-content kt-overlay-dialog/);
  assert.match(dialogSource, /bg-\[var\(--kt-surface\)\]/);
  assert.match(dialogSource, /text-\[color:var\(--kt-ink\)\]/);
  assert.match(dialogSource, /rounded-\[10px\]/);
  assert.match(dialogSource, /duration-\[var\(--kt-motion-base\)\]/);
  // The kit dialog relies on the scoped adapter's --kt-shadow-3 (utilities override it).
  assert.doesNotMatch(dialogSource, /kt-overlay-dialog[\s\S]*?shadow-\[/);
  assert.doesNotMatch(dialogSource, /data-kt-pilot-overlay/);
  assert.match(dialogSource, /onCloseAutoFocus\?\.\(event\)/);
  assert.match(dialogSource, /if \(event\.defaultPrevented\) return/);
  assert.match(dialogSource, /returnFocus\.current = active instanceof HTMLElement/);
  assert.match(
    dialogSource,
    /if \(target\?\.isConnected\) \{[\s\S]*?event\.preventDefault\(\)[\s\S]*?target\.focus\(\{ preventScroll: true \}\)/,
  );
});

test("alert-dialog preserves public Button composition, aria-busy, asChild and button types", () => {
  for (const Comp of [
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogOverlay,
    AlertDialogPortal,
    AlertDialogTitle,
    AlertDialogTrigger,
  ]) {
    assert.equal(typeof Comp, "function");
  }

  const tree = h(
    AlertDialogPrimitive.Root,
    { open: true },
    h(
      AlertDialogPrimitive.Content,
      { forceMount: true },
      h(
        AlertDialogHeader,
        { className: "custom-header" },
        h(AlertDialogTitle, { className: "custom-title" }, "Delete?"),
        h(AlertDialogDescription, { className: "custom-description" }, "Cannot be undone."),
      ),
      h(
        AlertDialogFooter,
        { className: "custom-footer" },
        h(AlertDialogCancel, { className: "custom-cancel" }, "Cancel"),
        h(AlertDialogAction, { className: "custom-action" }, "Delete"),
      ),
    ),
  );

  const flagOff = render(tree);
  assert.doesNotMatch(flagOff, /kt-btn|kt-overlay-|data-kt-pilot-overlay/);
  assert.match(tagFor(flagOff, "alert-dialog-title"), /custom-title/);
  assert.match(tagFor(flagOff, "alert-dialog-description"), /custom-description/);
  const actionOff = tagFor(flagOff, "alert-dialog-action");
  assert.match(actionOff, /type="button"/);
  assert.match(actionOff, /custom-action/);
  assert.match(actionOff, /data-variant="default"/);
  const cancelOff = tagFor(flagOff, "alert-dialog-cancel");
  assert.match(cancelOff, /type="button"/);
  assert.match(cancelOff, /custom-cancel/);
  assert.match(cancelOff, /data-variant="outline"/);

  const flagOn = pilot(tree);
  assert.doesNotMatch(flagOn, /data-kt-pilot-overlay/);
  assert.match(tagFor(flagOn, "alert-dialog-header"), /kt-overlay-header/);
  assert.match(tagFor(flagOn, "alert-dialog-header"), /custom-header/);
  assert.match(tagFor(flagOn, "alert-dialog-title"), /kt-overlay-title/);
  assert.match(tagFor(flagOn, "alert-dialog-title"), /custom-title/);
  assert.match(tagFor(flagOn, "alert-dialog-description"), /kt-overlay-description/);
  assert.match(tagFor(flagOn, "alert-dialog-description"), /custom-description/);
  assert.match(tagFor(flagOn, "alert-dialog-footer"), /kt-overlay-footer/);
  assert.match(tagFor(flagOn, "alert-dialog-footer"), /custom-footer/);
  const actionOn = tagFor(flagOn, "alert-dialog-action");
  assert.match(actionOn, /type="button"/);
  assert.match(actionOn, /custom-action/);
  assert.match(actionOn, /kt-btn/);
  assert.match(actionOn, /kt-primary/);
  assert.match(actionOn, /data-variant="default"/);
  const cancelOn = tagFor(flagOn, "alert-dialog-cancel");
  assert.match(cancelOn, /type="button"/);
  assert.match(cancelOn, /custom-cancel/);
  assert.match(cancelOn, /kt-btn/);
  assert.match(cancelOn, /kt-secondary/);
  assert.match(cancelOn, /data-variant="outline"/);

  // Implicit button type must not be lost when adapting or falling back.
  const defaultAction = render(
    h(AlertDialog, { open: true }, h(AlertDialogAction, null, "Default")),
  );
  assert.match(tagFor(defaultAction, "alert-dialog-action"), /type="button"/);
  const submitAction = render(
    h(AlertDialog, { open: true }, h(AlertDialogAction, { type: "submit" }, "Submit")),
  );
  assert.match(tagFor(submitAction, "alert-dialog-action"), /type="submit"/);
  const defaultCancel = inAlertContent(h(AlertDialogCancel, null, "Cancel"));
  assert.match(tagFor(defaultCancel, "alert-dialog-cancel"), /type="button"/);
  const submitCancel = inAlertContent(
    h(AlertDialogCancel, { type: "submit" }, "Cancel"),
  );
  assert.match(tagFor(submitCancel, "alert-dialog-cancel"), /type="submit"/);
  const submitPilot = pilot(
    h(AlertDialog, { open: true }, h(AlertDialogAction, { type: "submit" }, "Submit")),
  );
  const submitPilotTag = tagFor(submitPilot, "alert-dialog-action");
  assert.match(submitPilotTag, /type="submit"/);
  assert.match(submitPilotTag, /kt-btn kt-primary/);
  const cancelPilot = inAlertContent(
    h(AlertDialogCancel, { type: "submit", className: "px-8" }, "Cancel"),
    design,
  );
  const cancelPilotTag = tagFor(cancelPilot, "alert-dialog-cancel");
  assert.match(cancelPilotTag, /type="submit"/);
  assert.match(cancelPilotTag, /kt-btn/);
  assert.match(cancelPilotTag, /kt-secondary/);
  assert.match(cancelPilotTag, /px-8/);

  // Destructive tone maps to the public Button destructive variant in both modes.
  const dangerOff = render(
    h(AlertDialog, { open: true }, h(AlertDialogAction, { tone: "danger" }, "Delete")),
  );
  const dangerOffTag = tagFor(dangerOff, "alert-dialog-action");
  assert.match(dangerOffTag, /data-variant="destructive"/);
  assert.match(dangerOffTag, /bg-destructive/);
  const dangerOn = pilot(
    h(AlertDialog, { open: true }, h(AlertDialogAction, { tone: "danger" }, "Delete")),
  );
  const dangerOnTag = tagFor(dangerOn, "alert-dialog-action");
  assert.match(dangerOnTag, /data-variant="destructive"/);
  assert.match(dangerOnTag, /kt-btn/);
  assert.match(dangerOnTag, /kt-danger/);

  // Caller aria-busy/disabled survive the canonical Button composition.
  const busy = inAlertContent(
    h(
      AlertDialogAction,
      { "aria-busy": true, disabled: true, className: "custom-busy" },
      "Working",
    ),
    design,
  );
  const busyTag = tagFor(busy, "alert-dialog-action");
  assert.match(busyTag, /aria-busy="true"/);
  assert.match(busyTag, /disabled=""/);
  assert.match(busyTag, /kt-btn/);
  assert.match(busyTag, /kt-primary/);
  assert.match(busyTag, /custom-busy/);

  // asChild keeps nested Slot composition and canonical kit classes.
  const actionLink = pilot(
    h(
      AlertDialog,
      { open: true },
      h(AlertDialogAction, { asChild: true }, h("a", { href: "#confirm" }, "Confirm link")),
    ),
  );
  const actionLinkTag = actionLink.match(/<a[^>]*>/)?.[0] ?? "";
  assert.match(actionLinkTag, /href="#confirm"/);
  assert.match(actionLinkTag, /data-slot="alert-dialog-action"/);
  assert.match(actionLinkTag, /kt-btn/);
  assert.match(actionLinkTag, /kt-primary/);
  assert.doesNotMatch(actionLinkTag, /type="button"/);
  const cancelLink = inAlertContent(
    h(AlertDialogCancel, { asChild: true }, h("a", { href: "#cancel" }, "Cancel link")),
    design,
  );
  const cancelLinkTag = cancelLink.match(/<a[^>]*>/)?.[0] ?? "";
  assert.match(cancelLinkTag, /href="#cancel"/);
  assert.match(cancelLinkTag, /data-slot="alert-dialog-cancel"/);
  assert.match(cancelLinkTag, /kt-btn/);
  assert.match(cancelLinkTag, /kt-secondary/);
  assert.doesNotMatch(cancelLinkTag, /type="button"/);

  const overlayOn = pilot(
    h(AlertDialog, { open: true }, h(AlertDialogOverlay, { className: "bg-transparent" })),
  );
  assert.match(overlayOn, /kt-overlay-backdrop/);
  assert.match(overlayOn, /bg-transparent/);
  assert.doesNotMatch(overlayOn, /bg-\[var\(--overlay/);
  assert.doesNotMatch(overlayOn, /data-kt-pilot-overlay/);

  const source = src("alert-dialog.tsx");
  assert.match(source, /import \{ Button \} from "\.\/button\.js"/);
  assert.doesNotMatch(source, /buttonVariants/);
  assert.match(source, /<AlertDialogPrimitive\.Action asChild>/);
  assert.match(source, /<AlertDialogPrimitive\.Cancel asChild>/);
  assert.match(source, /data-slot="alert-dialog-action"/);
  assert.match(source, /data-slot="alert-dialog-cancel"/);
  assert.match(source, /tone === "danger" \? "destructive" : "default"/);
  assert.match(source, /variant="outline"/);
  assert.match(source, /data-slot="alert-dialog-content"/);
  assert.match(source, /kt-overlay-content kt-overlay-alert/);
  assert.match(source, /bg-\[var\(--kt-surface\)\]/);
  assert.match(source, /rounded-\[14px\]/);
  assert.match(source, /shadow-\[var\(--kt-shadow-3\)\]/);
  assert.doesNotMatch(source, /data-kt-pilot-overlay/);
  assert.match(source, /useSharedDesignPortalContainer/);
  assert.match(source, /container=\{container \?\? sharedContainer\}/);
  assert.match(source, /onCloseAutoFocus\?\.\(event\)/);
  assert.match(source, /if \(event\.defaultPrevented\) return/);
  assert.match(
    source,
    /if \(target\?\.isConnected\) \{[\s\S]*?event\.preventDefault\(\)[\s\S]*?target\.focus\(\{ preventScroll: true \}\)/,
  );
});

test("sheet preserves compound API, all sides, close action and overrides", () => {
  for (const Comp of [
    Sheet,
    SheetClose,
    SheetContent,
    SheetDescription,
    SheetFooter,
    SheetHeader,
    SheetTitle,
    SheetTrigger,
  ]) {
    assert.equal(typeof Comp, "function");
  }

  const tree = h(
    Sheet,
    { open: false },
    h(SheetTrigger, { asChild: true }, h("button", { type: "button" }, "Menu")),
    h(
      SheetHeader,
      { className: "border-b p-5" },
      h(SheetTitle, { className: "sr-only" }, "Workspace navigation"),
      h(SheetDescription, { className: "sr-only" }, "Navigate between sections."),
    ),
    h(SheetFooter, { className: "p-0" }, h(SheetClose, { type: "button" }, "Close")),
  );

  const flagOff = render(tree);
  assert.doesNotMatch(flagOff, /kt-overlay-|data-kt-pilot-overlay/);
  assert.match(tagFor(flagOff, "sheet-header"), /border-b p-5/);
  assert.match(tagFor(flagOff, "sheet-title"), /sr-only/);
  assert.match(tagFor(flagOff, "sheet-description"), /sr-only/);
  assert.match(tagFor(flagOff, "sheet-footer"), /p-0/);
  assert.match(flagOff, /data-slot="sheet-trigger"/);
  assert.match(flagOff, /data-slot="sheet-close"/);

  const flagOn = pilot(tree);
  assert.match(tagFor(flagOn, "sheet-header"), /kt-overlay-header/);
  assert.match(tagFor(flagOn, "sheet-header"), /border-b p-5/);
  assert.match(tagFor(flagOn, "sheet-title"), /kt-overlay-title/);
  assert.match(tagFor(flagOn, "sheet-title"), /sr-only/);
  assert.match(tagFor(flagOn, "sheet-description"), /kt-overlay-description/);
  assert.match(tagFor(flagOn, "sheet-description"), /sr-only/);
  assert.match(tagFor(flagOn, "sheet-footer"), /kt-overlay-footer/);
  assert.match(tagFor(flagOn, "sheet-footer"), /p-0/);
  assert.doesNotMatch(flagOn, /kt-overlay-sheet-header|kt-overlay-sheet-footer/);
  assert.doesNotMatch(flagOn, /text-foreground font-semibold/);
  assert.doesNotMatch(flagOn, /text-muted-foreground text-sm/);

  const source = src("sheet.tsx");
  assert.match(source, /side\?: "top" \| "right" \| "bottom" \| "left"/);
  assert.match(source, /data-side=\{side\}/);
  assert.match(source, /side === "right" &&/);
  assert.match(source, /side === "left" &&/);
  assert.match(source, /side === "top" &&/);
  assert.match(source, /side === "bottom" &&/);
  assert.match(source, /import \{ Button \} from "\.\/button\.js"/);
  assert.doesNotMatch(source, /buttonVariants/);
  assert.match(source, /<SheetPrimitive\.Close asChild>/);
  assert.match(source, /<Button[\s\S]*?type="button"[\s\S]*?variant="ghost"[\s\S]*?size="icon"/);
  assert.match(source, /aria-label="Close"/);
  assert.match(source, /data-slot="sheet-close"/);
  assert.match(source, /<span className="sr-only">Close<\/span>/);
  assert.match(source, /data-slot="sheet-content"/);
  assert.match(source, /kt-overlay-content kt-overlay-sheet/);
  assert.match(source, /bg-\[var\(--kt-surface\)\]/);
  assert.match(source, /ease-\[var\(--kt-motion-ease\)\]/);
  assert.match(source, /duration-\[var\(--kt-motion-slow\)\]/);
  assert.doesNotMatch(source, /data-kt-pilot-overlay/);
  assert.doesNotMatch(source, /kt-overlay-sheet-header|kt-overlay-sheet-footer/);
  assert.match(source, /useSharedDesignPortalContainer/);
  assert.match(source, /container=\{container \?\? sharedContainer\}/);
  assert.match(source, /onCloseAutoFocus\?\.\(event\)/);
  assert.match(source, /if \(event\.defaultPrevented\) return/);
  assert.match(
    source,
    /if \(target\?\.isConnected\) \{[\s\S]*?event\.preventDefault\(\)[\s\S]*?target\.focus\(\{ preventScroll: true \}\)/,
  );
});

test("confirmation-provider keeps Radix dialogs, destructive tone and focus restore in both modes", () => {
  function Consumer() {
    const ctx = useConfirmationDialog();
    assert.equal(typeof ctx.confirm, "function");
    assert.equal(typeof ctx.prompt, "function");
    return h("span", null, "ready");
  }

  const flagOff = render(h(ConfirmationProvider, null, h(Consumer)));
  assert.ok(flagOff.includes("ready"));
  assert.doesNotMatch(flagOff, /kt-confirm/);

  // Native design dialogs sit outside Radix portals and cannot be layered with them.
  const flagOn = pilot(h(ConfirmationProvider, null, h(Consumer)), design);
  assert.ok(flagOn.includes("ready"));
  assert.doesNotMatch(flagOn, /kt-confirm/);

  const source = src("confirmation-provider.tsx");
  assert.doesNotMatch(source, /useDesignPilotKit|PilotConfirmationDialog|@kasitek\/design/);
  assert.match(source, /<AlertDialog open=\{confirmOptions !== null\}/);
  assert.match(source, /onClick=\{\(\) => settleConfirm\(true\)\}/);
  assert.match(source, /\{confirmOptions\?\.confirmLabel \?\? "Confirm"\}/);
  assert.match(source, /<AlertDialogCancel>Cancel<\/AlertDialogCancel>/);
  assert.match(
    source,
    /tone=\{confirmOptions\?\.variant === "destructive" \? "danger" : "default"\}/,
  );
  assert.doesNotMatch(source, /bg-destructive|text-foreground/);
  assert.match(source, /<Dialog open=\{promptOptions !== null\}/);
  assert.match(source, /<DialogContent showCloseButton=\{false\}>/);
  assert.match(source, /event\.preventDefault\(\); settlePrompt\(promptValue\)/);
  assert.match(source, /<Textarea autoFocus/);
  assert.match(source, /<Input autoFocus/);
  assert.match(
    source,
    /<Button type="button" variant="outline" onClick=\{\(\) => settlePrompt\(null\)\}>Cancel<\/Button>/,
  );
  assert.match(source, /<Button type="submit">/);
  assert.match(
    source,
    /requestAnimationFrame\(\(\) => \{[\s\S]*?requestAnimationFrame\(\(\) => \{[\s\S]*?target\.isConnected\) target\.focus\(\)/,
  );
  assert.match(source, /confirmTrigger\.current =[\s\S]*?document\.activeElement/);
  assert.match(source, /promptTrigger\.current =[\s\S]*?document\.activeElement/);
  assert.match(source, /restoreFocus\(confirmTrigger\.current\)/);
  assert.match(source, /restoreFocus\(promptTrigger\.current\)/);
  assert.doesNotMatch(source, /\b(?:window\.)?(?:alert|confirm|prompt)\(/);
});

test("confirm-dialog keeps initialFocus on the action slot and separates content/action classes", () => {
  const source = src("confirm-dialog.tsx");
  assert.match(source, /if \(initialFocus === "confirm"\)/);
  assert.match(source, /'\[data-slot="alert-dialog-action"\]'/);
  assert.match(source, /action\.focus\(\{ preventScroll: true \}\)/);
  assert.match(
    source,
    /className=\{cn\("kt-confirm-dialog", className, contentClassName\)\}/,
  );
  assert.match(source, /className=\{cancelClassName\}/);
  assert.match(source, /className=\{actionClassName\}/);
  assert.match(
    source,
    /<AlertDialogDescription asChild>\s*<div>\{description\}<\/div>\s*<\/AlertDialogDescription>/,
  );
  assert.match(source, /tone=\{isDanger \? "danger" : "default"\}/);
  assert.match(source, /aria-busy=\{pending \|\| undefined\}/);
  assert.match(source, /disabled=\{pending\}/);
  assert.match(source, /onEscapeKeyDown/);
  assert.match(source, /if \(pendingRef\.current\) \{\s*event\.preventDefault\(\)/);
  assert.doesNotMatch(source, /\b(?:window\.)?(?:alert|confirm|prompt)\(/);

  // The action slot queried above is a real button in both kit and fallback markup.
  const off = render(
    h(AlertDialog, { open: true }, h(AlertDialogAction, null, "Confirm")),
  );
  const on = pilot(
    h(AlertDialog, { open: true }, h(AlertDialogAction, null, "Confirm")),
  );
  for (const html of [off, on]) {
    const actionTag = tagFor(html, "alert-dialog-action");
    assert.match(actionTag, /^<button/);
    assert.match(actionTag, /type="button"/);
  }
});

test("overlay adapters share design tokens only through the scoped CSS layer", () => {
  const css = src("overlay-adapters.css");
  assert.match(css, /@layer components\s*\{/);
  assert.match(css, /\.kt-design \.kt-overlay-content\s*\{/);
  assert.match(css, /\.kt-design \.kt-overlay-backdrop\s*\{/);
  assert.match(css, /\.kt-design \.kt-overlay-sheet\[data-side="left"\]/);
  assert.match(css, /\.kt-design \.kt-overlay-sheet\[data-side="right"\]/);
  assert.match(css, /\.kt-design \.kt-overlay-title/);
  assert.match(css, /\.kt-design \.kt-overlay-description/);
  assert.match(css, /\.kt-design \.kt-overlay-close:hover:not\(:disabled\)/);
  assert.doesNotMatch(css, /data-kt-pilot-overlay/);
  assert.match(css, /var\(--kt-surface\)/);
  assert.match(css, /var\(--kt-ink\)/);
  assert.match(css, /var\(--kt-line\)/);
  assert.match(css, /box-shadow: var\(--kt-shadow-3\)/);
  assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b/);
  assert.match(css, /prefers-reduced-motion:\s*reduce/);
  assert.match(css, /data-motion="reduce"/);
  assert.match(css, /forced-colors:\s*active/);
  assert.match(css, /CanvasText/);
  assert.doesNotMatch(css, /!important/);
  assert.doesNotMatch(css, /^\s*(?:body|html|:root|\*)\b/m);

  for (const file of ["dialog.tsx", "alert-dialog.tsx", "sheet.tsx"]) {
    const source = src(file);
    assert.match(source, /useDesignPilotKit/, file);
    assert.match(source, /import \{ Button \} from "\.\/button\.js"/, file);
    assert.doesNotMatch(source, /buttonVariants/, file);
    assert.doesNotMatch(source, /data-kt-pilot-overlay/, file);
    assert.doesNotMatch(source, /import \* as \w+ from "@kasitek\/design"/, file);
    assert.doesNotMatch(source, /from "@kasitek\/design"/, file);
    assert.doesNotMatch(source, /#[0-9a-fA-F]{3,8}\b/, file);
  }

  // ConfirmationProvider composes the shared Radix adapters directly so it can
  // stack above drawers and dialogs without native-modal inert conflicts.
  const confirmation = src("confirmation-provider.tsx");
  assert.doesNotMatch(confirmation, /@kasitek\/design|useDesignPilotKit/);
  assert.doesNotMatch(confirmation, /#[0-9a-fA-F]{3,8}\b/);
});

test("popover keeps fixed-layer semantics and applies unstyled consistently", () => {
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

  const popoverSource = src("popover.tsx");
  assert.match(popoverSource, /unstyled\s*\?\s*"kt-floating"/);
  assert.match(popoverSource, /contentClassName/);
  assert.match(popoverSource, /\.\.\.contentRest/);
  assert.match(popoverSource, /createPortal/);
  assert.match(popoverSource, /useSharedDesignPortalContainer/);
  assert.match(popoverSource, /role = "dialog"/);
  assert.match(popoverSource, /pointerdown/);
  assert.match(popoverSource, /Escape/);
});

test("pagination exposes data-slot in both modes and normalizes sibling counts", () => {
  const fallback = render(h(Pagination, { page: 2, pageCount: 5 }));
  assert.match(fallback, /data-slot="pagination"/);
  assert.match(fallback, /Page 2 of 5/);
  assert.match(fallback, /aria-current="page"/);
  assert.match(fallback, /aria-label="Previous page"/);
  assert.match(fallback, /aria-label="Next page"/);

  const fallbackDisabled = render(
    h(Pagination, { page: 1, pageCount: 1, disabled: true }),
  );
  assert.match(fallbackDisabled, /data-slot="pagination"/);
  assert.match(fallbackDisabled, /disabled=""/);

  const fractional = render(
    h(Pagination, { page: 5, pageCount: 10, siblingCount: 2.9 }),
  );
  assert.match(fractional, /aria-label="Page 3"/);
  assert.match(fractional, /aria-label="Page 7"/);
  assert.doesNotMatch(fractional, /aria-label="Page 2"/);
  assert.doesNotMatch(fractional, /aria-label="Page 8"/);

  const derived = render(h(Pagination, { page: 1, total: 25, pageSize: 10 }));
  assert.match(derived, /Page 1 of 3/);

  const kitPagination = pilot(h(Pagination, { page: 2, pageCount: 5 }));
  assert.match(kitPagination, /data-slot="pagination"/);
  assert.match(kitPagination, /kt-pagination/);
  assert.match(kitPagination, /Page 2 of 5/);
  assert.match(kitPagination, /aria-current="page"/);
  assert.match(kitPagination, /aria-label="Previous page"/);
  assert.match(kitPagination, /aria-label="Next page"/);
});

test("command palette keeps the dialog-content slot contract and canonical flex layout", () => {
  assert.equal(CommandDialog, CommandPalette);
  const paletteSource = src("command-palette.tsx");
  const contentStart = paletteSource.indexOf("<DialogContent");
  assert.notEqual(contentStart, -1);
  const contentOpen = paletteSource.slice(
    contentStart,
    paletteSource.indexOf("<DialogTitle", contentStart),
  );
  assert.doesNotMatch(contentOpen, /data-slot=/);
  assert.match(paletteSource, /data-slot="command-palette"/);
  assert.match(paletteSource, /kt-cmd kt-command flex flex-col/);
  assert.match(paletteSource, /showCloseButton=\{false\}/);
  assert.match(paletteSource, /role="combobox"/);
  assert.match(paletteSource, /role="listbox"/);
  assert.match(paletteSource, /aria-activedescendant/);
  assert.match(paletteSource, /onCloseAutoFocus/);
  assert.match(paletteSource, /returnFocus/);

  // Assistant panel outside-click/Escape logic still recognizes dialog content.
  assert.match(src("dialog.tsx"), /data-slot="dialog-content"/);
  assert.match(src("assistant/assistant-panel.tsx"), /\[data-slot="dialog-content"\]/);
});
