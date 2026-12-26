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

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const src = (name) => fs.readFileSync(path.join(__dirname, "../src", name), "utf8");

function pilot(child, value = design) {
  return render(h(DesignPilotKitContext.Provider, { value }, child));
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

test("dialog preserves its compound API and only adapts inside pilot scope", () => {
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
  assert.match(flagOff, /class="flex flex-col gap-2 text-center sm:text-left custom-header"/);
  assert.match(flagOff, /class="text-lg leading-none font-semibold custom-title"/);
  assert.match(flagOff, /class="text-muted-foreground text-sm custom-description"/);
  assert.match(flagOff, /data-slot="dialog-trigger"/);
  assert.match(flagOff, /data-slot="dialog-close"/);
  assert.match(flagOff, /type="button" data-slot="dialog-close"/);

  const flagOn = pilot(tree);
  assert.match(flagOn, /class="[^"]*kt-overlay-header custom-header"/);
  assert.match(flagOn, /class="kt-overlay-title custom-title"/);
  assert.match(flagOn, /class="kt-overlay-description custom-description"/);
  assert.match(flagOn, /class="[^"]*kt-overlay-footer custom-footer"/);
  assert.doesNotMatch(flagOn, /text-lg leading-none/);
  assert.doesNotMatch(flagOn, /text-muted-foreground text-sm/);

  const overlay = (className) =>
    h(Dialog, { open: true }, h(DialogOverlay, { className }));
  const overlayOff = render(overlay());
  assert.match(overlayOff, /bg-black\/50/);
  assert.doesNotMatch(overlayOff, /data-kt-pilot-overlay|kt-overlay-backdrop/);

  const overlayPilot = pilot(overlay());
  assert.match(overlayPilot, /data-kt-pilot-overlay=""/);
  assert.match(overlayPilot, /kt-overlay-backdrop/);
  assert.match(overlayPilot, /bg-\[var\(--overlay/);
  assert.match(overlayPilot, /backdrop-blur-\[2px\]/);

  const overlayOn = pilot(overlay("bg-transparent"));
  assert.match(overlayOn, /data-kt-pilot-overlay=""/);
  assert.match(overlayOn, /kt-overlay-backdrop/);
  assert.match(overlayOn, /bg-transparent/);
  assert.doesNotMatch(overlayOn, /bg-\[var\(--overlay/);

  const dialogSource = src("dialog.tsx");
  assert.match(dialogSource, /showCloseButton = true/);
  assert.match(dialogSource, /details\[data-dialog-disclosure\]\[open\]/);
  assert.match(dialogSource, /disclosure\.open = false/);
  assert.match(dialogSource, /disclosure\.querySelector\("summary"\)\?\.focus\(\)/);
  assert.match(dialogSource, /onEscapeKeyDown\?\.\(event\)/);
  assert.match(dialogSource, /<DialogPrimitive\.Close asChild data-slot="dialog-close">/);
  assert.match(dialogSource, /<kit\.IconButton label="Close"/);
  assert.match(dialogSource, /<span className="sr-only">Close<\/span>/);
  assert.match(dialogSource, /kt-overlay-content kt-overlay-dialog/);
  assert.match(dialogSource, /bg-\[var\(--kt-surface\)\]/);
  assert.match(dialogSource, /text-\[color:var\(--kt-ink\)\]/);
  assert.match(dialogSource, /rounded-\[10px\]/);
  assert.match(dialogSource, /duration-\[var\(--kt-motion-base\)\]/);
  // The kit dialog relies on the scoped adapter's --kt-shadow-3 (utilities override it).
  assert.doesNotMatch(dialogSource, /kt-overlay-dialog[\s\S]*?shadow-\[/);
  assert.match(dialogSource, /data-kt-pilot-overlay=\{kit \? "" : undefined\}/);
  assert.match(dialogSource, /className=\{cn\([\s\S]*?className,\s*\)\}/);
  assert.match(dialogSource, /<DialogPrimitive\.Content[\s\S]*?\{\.\.\.props\}/);
  assert.match(dialogSource, /onCloseAutoFocus\?\.\(event\)/);
  assert.match(dialogSource, /if \(event\.defaultPrevented\) return/);
  assert.match(dialogSource, /returnFocus\.current = active instanceof HTMLElement/);
  assert.match(dialogSource, /if \(target\?\.isConnected\) \{[\s\S]*?event\.preventDefault\(\)[\s\S]*?target\.focus\(\{ preventScroll: true \}\)/);
});

test("alert-dialog preserves actions, refs and button types with and without the kit", () => {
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
  assert.doesNotMatch(flagOff, /kt-btn|kt-overlay-/);
  assert.match(flagOff, /class="text-lg font-semibold custom-title"/);
  assert.match(flagOff, /class="text-muted-foreground text-sm custom-description"/);
  assert.match(flagOff, /type="button" class="[^"]*bg-primary[^"]*custom-action"/);
  assert.match(flagOff, /type="button" class="[^"]*border bg-background[^"]*custom-cancel"/);

  const flagOn = pilot(tree);
  assert.match(flagOn, /class="[^"]*kt-overlay-header custom-header"/);
  assert.match(flagOn, /class="kt-overlay-title custom-title"/);
  assert.match(flagOn, /class="kt-overlay-description custom-description"/);
  assert.match(flagOn, /class="[^"]*kt-overlay-footer custom-footer"/);
  assert.match(
    flagOn,
    /data-slot="alert-dialog-cancel" type="button" class="kt-btn kt-secondary custom-cancel"/,
  );
  assert.match(
    flagOn,
    /data-slot="alert-dialog-action" type="button" class="kt-btn kt-primary custom-action"/,
  );

  // Implicit button type must not be lost when adapting or falling back.
  assert.match(
    render(h(AlertDialog, { open: true }, h(AlertDialogAction, null, "Default"))),
    /^<button type="button"/,
  );
  assert.match(
    render(
      h(AlertDialog, { open: true }, h(AlertDialogAction, { type: "submit" }, "Submit")),
    ),
    /^<button type="submit"/,
  );
  assert.match(
    inAlertContent(h(AlertDialogCancel, null, "Cancel")),
    /<button type="button"/,
  );
  assert.match(
    inAlertContent(h(AlertDialogCancel, { type: "submit" }, "Cancel")),
    /<button type="submit"/,
  );
  assert.match(
    pilot(h(AlertDialog, { open: true }, h(AlertDialogAction, { type: "submit" }, "Submit"))),
    /type="submit" class="kt-btn kt-primary"/,
  );
  assert.match(
    inAlertContent(h(AlertDialogCancel, { type: "submit", className: "px-8" }, "Cancel"), design),
    /type="submit" class="kt-btn kt-secondary px-8"/,
  );

  // asChild keeps Radix Slot composition (design Button has no asChild prop).
  const actionLink = pilot(
    h(
      AlertDialog,
      { open: true },
      h(AlertDialogAction, { asChild: true }, h("a", { href: "#confirm" }, "Confirm link")),
    ),
  );
  assert.match(actionLink, /<a [^>]*href="#confirm"/);
  assert.doesNotMatch(actionLink, /kt-btn/);
  const cancelLink = inAlertContent(
    h(AlertDialogCancel, { asChild: true }, h("a", { href: "#cancel" }, "Cancel link")),
    design,
  );
  assert.match(cancelLink, /<a [^>]*href="#cancel"/);
  assert.doesNotMatch(cancelLink, /kt-btn/);

  const overlayOn = pilot(
    h(AlertDialog, { open: true }, h(AlertDialogOverlay, { className: "bg-transparent" })),
  );
  assert.match(overlayOn, /data-kt-pilot-overlay=""/);
  assert.match(overlayOn, /kt-overlay-backdrop/);
  assert.match(overlayOn, /bg-transparent/);
  assert.doesNotMatch(overlayOn, /bg-\[var\(--overlay/);

  const source = src("alert-dialog.tsx");
  assert.match(source, /<kit\.Button[\s\S]*?data-slot="alert-dialog-action"/);
  assert.match(source, /<kit\.Button[\s\S]*?data-slot="alert-dialog-cancel"/);
  assert.match(source, /variant="primary"/);
  assert.match(source, /variant="secondary"/);
  assert.match(source, /\.\.\.\(type !== undefined \? \{ type \} : \{\}\)/);
  assert.match(source, /\{\.\.\.props\}\s*\n\s*type=\{type \?\? "button"\}/);
  assert.match(source, /kt-overlay-content kt-overlay-alert/);
  assert.match(source, /bg-\[var\(--kt-surface\)\]/);
  assert.match(source, /rounded-\[14px\]/);
  assert.match(source, /shadow-\[var\(--kt-shadow-3\)\]/);
  assert.match(source, /<AlertDialogPrimitive\.Content[\s\S]*?\{\.\.\.props\}/);
  assert.match(source, /onCloseAutoFocus\?\.\(event\)/);
  assert.match(source, /if \(event\.defaultPrevented\) return/);
  assert.match(source, /if \(target\?\.isConnected\) \{[\s\S]*?event\.preventDefault\(\)[\s\S]*?target\.focus\(\{ preventScroll: true \}\)/);
});

test("sheet preserves compound API, all sides, close button and overrides", () => {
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
  assert.doesNotMatch(flagOff, /kt-overlay-/);
  assert.match(
    flagOff,
    /class="flex flex-col gap-1\.5 border-b p-5"/,
  );
  assert.match(
    flagOff,
    /class="text-foreground font-semibold sr-only"/,
  );
  assert.match(
    flagOff,
    /class="text-muted-foreground text-sm sr-only"/,
  );
  assert.match(flagOff, /class="mt-auto flex flex-col gap-2 p-0"/);

  const flagOn = pilot(tree);
  assert.match(
    flagOn,
    /class="flex flex-col gap-1\.5 kt-overlay-header kt-overlay-sheet-header border-b p-5"/,
  );
  assert.match(flagOn, /class="kt-overlay-title sr-only"/);
  assert.match(flagOn, /class="kt-overlay-description sr-only"/);
  assert.match(
    flagOn,
    /class="mt-auto flex flex-col gap-2 kt-overlay-footer kt-overlay-sheet-footer p-0"/,
  );
  assert.doesNotMatch(flagOn, /text-foreground font-semibold/);
  assert.doesNotMatch(flagOn, /text-muted-foreground text-sm/);

  const source = src("sheet.tsx");
  assert.match(source, /side\?: "top" \| "right" \| "bottom" \| "left"/);
  assert.match(source, /data-side=\{kit \? side : undefined\}/);
  assert.match(source, /side === "right" &&/);
  assert.match(source, /side === "left" &&/);
  assert.match(source, /side === "top" &&/);
  assert.match(source, /side === "bottom" &&/);
  assert.match(source, /<SheetPrimitive\.Close asChild>/);
  assert.match(source, /<kit\.IconButton label="Close"/);
  assert.match(source, /<span className="sr-only">Close<\/span>/);
  assert.match(source, /kt-overlay-content kt-overlay-sheet/);
  assert.match(source, /bg-\[var\(--kt-surface\)\]/);
  assert.match(source, /ease-\[var\(--kt-motion-ease\)\]/);
  assert.match(source, /duration-\[var\(--kt-motion-slow\)\]/);
  assert.match(source, /data-kt-pilot-overlay=\{kit \? "" : undefined\}/);
  assert.match(source, /<SheetPrimitive\.Content[\s\S]*?\{\.\.\.props\}/);
  assert.match(source, /className\s*\n\s*\)\}/);
  assert.match(source, /onCloseAutoFocus\?\.\(event\)/);
  assert.match(source, /if \(event\.defaultPrevented\) return/);
  assert.match(source, /if \(target\?\.isConnected\) \{[\s\S]*?event\.preventDefault\(\)[\s\S]*?target\.focus\(\{ preventScroll: true \}\)/);
});

test("confirmation-provider uses design ConfirmationDialog in pilot and preserves fallback", () => {
  function Consumer() {
    const ctx = useConfirmationDialog();
    assert.equal(typeof ctx.confirm, "function");
    assert.equal(typeof ctx.prompt, "function");
    return h("span", null, "ready");
  }

  const flagOff = render(h(ConfirmationProvider, null, h(Consumer)));
  assert.ok(flagOff.includes("ready"));
  assert.doesNotMatch(flagOff, /kt-confirm/);

  const flagOn = pilot(h(ConfirmationProvider, null, h(Consumer)), design);
  assert.ok(flagOn.includes("ready"));
  assert.match(
    flagOn,
    /<dialog[^>]*class="kt-confirm"[^>]*role="alertdialog"[^>]*aria-modal="true"/,
  );

  // A narrower kit without ConfirmationDialog must keep the Radix fallback.
  const { ConfirmationDialog: _omit, ...narrowKit } = design;
  const fallback = pilot(h(ConfirmationProvider, null, h(Consumer)), narrowKit);
  assert.ok(fallback.includes("ready"));
  assert.doesNotMatch(fallback, /kt-confirm/);

  const source = src("confirmation-provider.tsx");
  assert.match(source, /import \{ useDesignPilotKit \} from "\.\/pilot-kit\.js"/);
  assert.doesNotMatch(source, /from "@kasitek\/design"/);
  assert.match(source, /const PilotConfirmationDialog = kit\?\.ConfirmationDialog/);
  assert.match(source, /<PilotConfirmationDialog[\s\S]*?open=\{confirmOptions !== null\}/);
  assert.match(source, /onClose=\{\(\) => settleConfirm\(false\)\}/);
  assert.match(source, /onConfirm=\{\(\) => settleConfirm\(true\)\}/);
  assert.match(source, /closeOnConfirm=\{false\}/);
  assert.match(source, /confirmLabel=\{confirmOptions\?\.confirmLabel \?\? "Confirm"\}/);
  assert.match(source, /cancelLabel="Cancel"/);
  assert.match(source, /tone=\{confirmOptions\?\.variant === "destructive" \? "danger" : "default"\}/);
  assert.match(source, /<AlertDialog open=\{confirmOptions !== null\}/);
  assert.match(source, /<Dialog open=\{promptOptions !== null\}/);
  assert.match(source, /<DialogContent showCloseButton=\{false\}>/);
  assert.match(source, /event\.preventDefault\(\); settlePrompt\(promptValue\)/);
  assert.match(source, /<Textarea autoFocus/);
  assert.match(source, /<Input autoFocus/);
  assert.match(source, /<Button type="button" variant="outline" onClick=\{\(\) => settlePrompt\(null\)\}>Cancel<\/Button>/);
  assert.match(source, /<Button type="submit">/);
  assert.match(source, /requestAnimationFrame\(\(\) => \{[\s\S]*?requestAnimationFrame\(\(\) => \{[\s\S]*?target\.isConnected\) target\.focus\(\)/);
  assert.match(source, /confirmTrigger\.current =[\s\S]*?document\.activeElement/);
  assert.match(source, /promptTrigger\.current =[\s\S]*?document\.activeElement/);
  assert.match(source, /restoreFocus\(confirmTrigger\.current\)/);
  assert.match(source, /restoreFocus\(promptTrigger\.current\)/);
  assert.doesNotMatch(source, /\b(?:window\.)?(?:alert|confirm|prompt)\(/);
});

test("overlay adapters share design tokens only through the scoped CSS layer", () => {
  const css = src("overlay-adapters.css");
  assert.match(css, /@layer components\s*\{/);
  assert.match(css, /\.kt-design \.kt-overlay-content\[data-kt-pilot-overlay\]/);
  assert.match(css, /\.kt-design \.kt-overlay-backdrop\[data-kt-pilot-overlay\]/);
  assert.match(css, /\.kt-design \.kt-overlay-sheet\[data-kt-pilot-overlay\]\[data-side="left"\]/);
  assert.match(css, /\.kt-design \.kt-overlay-sheet\[data-kt-pilot-overlay\]\[data-side="right"\]/);
  assert.match(css, /\.kt-design \.kt-overlay-title/);
  assert.match(css, /\.kt-design \.kt-overlay-description/);
  assert.match(css, /\.kt-design \.kt-overlay-close:hover:not\(:disabled\)/);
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

  for (const file of [
    "dialog.tsx",
    "alert-dialog.tsx",
    "sheet.tsx",
    "confirmation-provider.tsx",
  ]) {
    const source = src(file);
    assert.match(source, /useDesignPilotKit/, file);
    assert.doesNotMatch(source, /import \* as \w+ from "@kasitek\/design"/, file);
    assert.doesNotMatch(source, /from "@kasitek\/design"/, file);
    assert.doesNotMatch(source, /#[0-9a-fA-F]{3,8}\b/, file);
  }
});
