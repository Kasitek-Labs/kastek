import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup as render } from "react-dom/server";
import { SharedDesignProvider } from "@kasitek-labs/ui/design-provider";
import { Checkbox } from "@kasitek-labs/ui/checkbox";
import { RadioGroup, RadioGroupItem } from "@kasitek-labs/ui/radio-group";
import { Switch } from "@kasitek-labs/ui/switch";
import { Label, labelVariants } from "@kasitek-labs/ui/label";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectScrollDownButton,
  SelectScrollUpButton,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@kasitek-labs/ui/select";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const source = (name) => fs.readFileSync(path.join(__dirname, "../src", name), "utf8");

function pilot(child) {
  return render(h(SharedDesignProvider, { accent: "ripple", theme: "light" }, child));
}

test("checkbox preserves button semantics and mixed state in pilot scope", () => {
  const checkbox = h(Checkbox, {
    id: "contact-opt-in",
    name: "optIn",
    required: true,
    checked: true,
    "aria-invalid": true,
    onCheckedChange: () => {},
    className: "size-5",
  });

  const flagOff = render(checkbox);
  assert.match(flagOff, /<button[^>]*role="checkbox"/);
  assert.match(flagOff, /data-slot="checkbox"/);
  assert.match(flagOff, /data-slot="checkbox-indicator"/);
  assert.match(flagOff, /data-state="checked"/);
  assert.match(flagOff, /aria-invalid="true"/);
  assert.match(flagOff, /size-5/);
  assert.doesNotMatch(flagOff, /kt-checkbox-input/);

  const flagOn = pilot(checkbox);
  assert.match(flagOn, /<button[^>]*role="checkbox"/);
  assert.match(flagOn, /kt-form-checkbox size-5/);
  assert.match(flagOn, /aria-checked="true"/);
  assert.match(flagOn, /aria-required="true"/);
  assert.match(flagOn, /aria-invalid="true"/);
  assert.match(flagOn, /id="contact-opt-in"/);
  assert.doesNotMatch(flagOff, /kt-form-checkbox/);
  for (const prop of ["checked", "defaultChecked"]) {
    const mixed = pilot(h(Checkbox, { [prop]: "indeterminate" }));
    assert.match(mixed, /aria-checked="mixed"/);
    assert.match(mixed, /data-state="indeterminate"/);
  }
  assert.match(pilot(h(Checkbox, { defaultChecked: true })), /aria-checked="true"/);
  const slot = pilot(
    h(Checkbox, { asChild: true, checked: true }, h("span", { "data-custom": "slot" }, "Custom")),
  );
  assert.match(slot, /role="checkbox"/);
  assert.doesNotMatch(slot, /kt-checkbox-input/);

  const legacySource = source("checkbox.tsx");
  assert.match(legacySource, /<CheckboxPrimitive\.Root/);
  assert.match(legacySource, /<CheckboxPrimitive\.Indicator/);
});

test("switch keeps the button switch API and scoped design tokens", () => {
  const off = h(Switch, {
    checked: false,
    onCheckedChange: () => {},
    "aria-label": "Campaign enabled",
    className: "ml-auto",
  });

  const flagOff = render(off);
  assert.match(flagOff, /<button[^>]*type="button"/);
  assert.match(flagOff, /role="switch"/);
  assert.match(flagOff, /aria-checked="false"/);
  assert.match(flagOff, /data-state="unchecked"/);
  assert.match(flagOff, /class="inline-flex h-5 w-9[^"]*bg-input ml-auto"/);
  assert.match(flagOff, /class="pointer-events-none block size-4[^"]*translate-x-0"/);
  assert.match(flagOff, /aria-label="Campaign enabled"/);
  assert.doesNotMatch(flagOff, /kt-form-switch/);

  const flagOn = pilot(off);
  assert.match(flagOn, /<button[^>]*type="button"/);
  assert.match(flagOn, /role="switch"/);
  assert.match(flagOn, /aria-checked="false"/);
  assert.match(flagOn, /data-state="unchecked"/);
  assert.match(flagOn, /class="kt-form-switch ml-auto"/);
  assert.match(flagOn, /class="kt-form-switch-thumb"/);
  assert.match(flagOn, /aria-label="Campaign enabled"/);
  assert.doesNotMatch(flagOn, /bg-input/);
  assert.doesNotMatch(flagOn, /translate-x/);

  const checked = pilot(h(Switch, { checked: true, onCheckedChange: () => {}, "aria-label": "Enabled" }));
  assert.match(checked, /aria-checked="true"/);
  assert.match(checked, /data-state="checked"/);
  assert.match(checked, /class="kt-form-switch"/);
  assert.doesNotMatch(checked, /bg-primary/);

  const switchSource = source("switch.tsx");
  assert.match(switchSource, /onCheckedChange\?\.\(!checked\)/);
  assert.match(switchSource, /data-state=\{checked \? "checked" : "unchecked"\}/);
  assert.doesNotMatch(switchSource, /kit\.Switch/);
});

test("label keeps Radix association, refs and variants with scoped design tokens", () => {
  assert.ok(Label);
  assert.equal(typeof labelVariants, "function");
  assert.match(labelVariants(), /text-sm font-medium leading-none/);

  const label = h(Label, { htmlFor: "contact-name", className: "mb-1" }, "Name");
  const flagOff = render(label);
  assert.match(flagOff, /<label[^>]*for="contact-name"/);
  assert.match(flagOff, /class="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70 mb-1"/);
  assert.doesNotMatch(flagOff, /kt-form-label/);

  const flagOn = pilot(label);
  assert.match(flagOn, /<label[^>]*for="contact-name"/);
  assert.match(flagOn, /class="kt-form-label mb-1"/);
  assert.doesNotMatch(flagOn, /text-sm font-medium leading-none/);

  const labelSource = source("label.tsx");
  assert.match(labelSource, /React\.forwardRef/);
  assert.match(labelSource, /ref=\{ref\}/);
  assert.match(labelSource, /<LabelPrimitive\.Root/);
});

test("radio group retains compound Radix semantics with scoped design classes", () => {
  for (const Comp of [RadioGroup, RadioGroupItem]) {
    assert.equal(typeof Comp, "function");
  }

  const group = h(
    RadioGroup,
    { name: "plan", value: "pro", required: true, onValueChange: () => {}, className: "gap-4" },
    h(RadioGroupItem, { value: "pro", id: "plan-pro", className: "size-5" }),
  );

  const flagOff = render(group);
  assert.match(flagOff, /role="radiogroup"/);
  assert.match(flagOff, /aria-required="true"/);
  assert.match(flagOff, /data-slot="radio-group"/);
  assert.match(flagOff, /class="grid gap-4"/);
  assert.match(flagOff, /role="radio"/);
  assert.match(flagOff, /data-state="checked"/);
  assert.match(flagOff, /data-slot="radio-group-item"/);
  assert.match(flagOff, /class="border-input text-primary/);
  assert.match(flagOff, /data-slot="radio-group-indicator"/);
  assert.doesNotMatch(flagOff, /kt-form-radio/);

  const flagOn = pilot(group);
  assert.match(flagOn, /role="radiogroup"/);
  assert.match(flagOn, /aria-required="true"/);
  assert.match(flagOn, /data-slot="radio-group"/);
  assert.match(flagOn, /class="kt-form-radio-group gap-4"/);
  assert.match(flagOn, /role="radio"/);
  assert.match(flagOn, /aria-checked="true"/);
  assert.match(flagOn, /data-state="checked"/);
  assert.match(flagOn, /data-slot="radio-group-item"/);
  assert.match(flagOn, /class="kt-form-radio-item size-5"/);
  assert.match(flagOn, /data-slot="radio-group-indicator"/);
  assert.match(flagOn, /class="kt-form-radio-indicator"/);
  assert.match(flagOn, /class="kt-form-radio-dot"/);
  assert.doesNotMatch(flagOn, /border-input/);

  const radioSource = source("radio-group.tsx");
  assert.match(radioSource, /<RadioGroupPrimitive\.Root/);
  assert.match(radioSource, /<RadioGroupPrimitive\.Item/);
  assert.match(radioSource, /<RadioGroupPrimitive\.Indicator/);
  assert.doesNotMatch(radioSource, /kit\.Radio/);
});

test("select preserves the compound Radix exports and adapts only its styling", () => {
  for (const Comp of [
    Select,
    SelectContent,
    SelectGroup,
    SelectItem,
    SelectLabel,
    SelectScrollDownButton,
    SelectScrollUpButton,
    SelectSeparator,
    SelectTrigger,
    SelectValue,
  ]) {
    assert.equal(typeof Comp, "function");
  }

  const select = h(
    Select,
    { value: "30", onValueChange: () => {} },
    h(
      SelectTrigger,
      { className: "lab-select w-40", "aria-label": "Overview date range" },
      h(SelectValue, { placeholder: "Range" }),
    ),
    h(
      SelectContent,
      null,
      h(SelectGroup, null, h(SelectLabel, null, "Range"), h(SelectItem, { value: "30" }, "Last 30 days")),
    ),
  );

  const flagOff = render(select);
  assert.match(flagOff, /role="combobox"/);
  assert.match(flagOff, /data-slot="select-trigger"/);
  assert.match(flagOff, /data-size="default"/);
  assert.match(flagOff, /class="border-input[^"]*lab-select w-40"/);
  assert.match(flagOff, /data-slot="select-value"/);
  assert.match(flagOff, /class="size-4 opacity-50"/);
  assert.match(flagOff, /aria-label="Overview date range"/);
  assert.doesNotMatch(flagOff, /kt-form-select/);

  const flagOn = pilot(select);
  assert.match(flagOn, /role="combobox"/);
  assert.match(flagOn, /data-slot="select-trigger"/);
  assert.match(flagOn, /data-size="default"/);
  assert.match(flagOn, /class="kt-form-select-trigger lab-select w-40"/);
  assert.match(flagOn, /data-slot="select-value"/);
  assert.match(flagOn, /class="kt-form-select-chevron"/);
  assert.match(flagOn, /aria-label="Overview date range"/);
  assert.doesNotMatch(flagOn, /border-input/);
  assert.doesNotMatch(flagOn, /size-4 opacity-50/);

  const small = pilot(
    h(Select, { value: "30" }, h(SelectTrigger, { size: "sm", "aria-label": "Compact" }, h(SelectValue))),
  );
  assert.match(small, /data-size="sm"/);
  assert.match(small, /class="kt-form-select-trigger"/);

  const selectSource = source("select.tsx");
  assert.match(selectSource, /<SelectPrimitive\.Root/);
  assert.match(selectSource, /<SelectPrimitive\.Portal\b[^>]*container=\{container\}/);
  assert.match(selectSource, /<SelectPrimitive\.Content/);
  assert.match(selectSource, /<SelectPrimitive\.Viewport/);
  assert.match(selectSource, /<SelectPrimitive\.ItemText>/);
  assert.match(selectSource, /kt-form-select-content/);
  assert.match(selectSource, /kt-form-select-viewport/);
  assert.match(selectSource, /kt-form-select-label/);
  assert.match(selectSource, /kt-form-select-item/);
  assert.match(selectSource, /kt-form-select-item-indicator/);
  assert.match(selectSource, /kt-form-select-check/);
  assert.match(selectSource, /kt-form-select-separator/);
  assert.match(selectSource, /kt-form-select-scroll/);
  assert.doesNotMatch(selectSource, /kit\.Select\b/);
});

test("form-adapters.css stays scoped to .kt-design inside @layer components", () => {
  const css = source("form-adapters.css");
  assert.match(css, /@layer components\s*\{/);
  for (const selector of [
    ".kt-design .kt-form-label",
    ".kt-design .kt-form-switch",
    ".kt-design .kt-form-switch[data-state=\"checked\"]",
    ".kt-design .kt-form-switch-thumb",
    ".kt-design .kt-form-radio-group",
    ".kt-design .kt-form-radio-item[data-state=\"checked\"]",
    ".kt-design .kt-form-select-trigger",
    ".kt-design .kt-form-select-trigger [data-slot=\"select-value\"]",
    ".kt-design .kt-form-select-content",
    ".kt-design .kt-form-select-item[data-highlighted]",
    ".kt-design .kt-form-select-item[data-disabled]",
    ".kt-design .kt-form-select-label",
    ".kt-design .kt-form-select-separator",
    ".kt-design .kt-form-select-scroll",
  ]) {
    assert.ok(css.includes(selector), selector);
  }
  assert.match(css, /prefers-reduced-motion:\s*reduce/);
  assert.match(css, /data-motion="reduce"/);
  assert.match(css, /forced-colors:\s*active/);
  assert.match(css, /box-shadow: var\(--kt-shadow-3\)/);
  assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b/);
  assert.doesNotMatch(css, /!important/);
  assert.doesNotMatch(css, /(^|\n)\s*\.kt-form-/);
});
