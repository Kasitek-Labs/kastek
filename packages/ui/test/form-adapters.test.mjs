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
import { Input } from "@kasitek-labs/ui/input";
import {
  Field,
  FieldGroup,
  MultiSelect,
  NumberInput,
  PasswordField,
  SearchField,
  Slider,
  TagInput,
  TextField,
  ValidatedField,
} from "@kasitek-labs/ui/fields";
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
const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function pilot(child) {
  return render(h(SharedDesignProvider, { accent: "ripple", theme: "light" }, child));
}

function bothModes(child) {
  return [render(child), pilot(child)];
}

test("checkbox preserves Radix button semantics and mixed state in both modes", () => {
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
  assert.match(flagOff, /aria-checked="true"/);
  assert.match(flagOff, /aria-invalid="true"/);
  assert.match(flagOff, /size-5/);
  assert.doesNotMatch(flagOff, /kt-form-checkbox/);

  const flagOn = pilot(checkbox);
  assert.match(flagOn, /<button[^>]*role="checkbox"/);
  assert.match(flagOn, /data-slot="checkbox"/);
  assert.match(flagOn, /data-slot="checkbox-indicator"/);
  assert.match(flagOn, /class="peer kt-form-checkbox size-5"/);
  assert.match(flagOn, /aria-checked="true"/);
  assert.match(flagOn, /aria-required="true"/);
  assert.match(flagOn, /aria-invalid="true"/);
  assert.match(flagOn, /id="contact-opt-in"/);
  assert.doesNotMatch(flagOn, /border-input|bg-primary/);

  for (const html of bothModes(h(Checkbox, { defaultChecked: true }))) {
    assert.match(html, /aria-checked="true"/);
  }
  for (const prop of ["checked", "defaultChecked"]) {
    for (const html of bothModes(h(Checkbox, { [prop]: "indeterminate" }))) {
      assert.match(html, /aria-checked="mixed"/);
      assert.match(html, /data-state="indeterminate"/);
    }
  }
  const slot = pilot(
    h(Checkbox, { asChild: true, checked: true }, h("span", { "data-custom": "slot" }, "Custom")),
  );
  assert.match(slot, /role="checkbox"/);
  assert.match(slot, /kt-form-checkbox/);
  assert.match(slot, /data-custom="slot"/);

  const checkboxSource = source("checkbox.tsx");
  assert.match(checkboxSource, /<CheckboxPrimitive\.Root/);
  assert.match(checkboxSource, /<CheckboxPrimitive\.Indicator/);
  assert.doesNotMatch(checkboxSource, /kit\.Checkbox/);
});

test("switch composes caller clicks with its toggle and keeps scoped tokens", () => {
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
  assert.match(flagOff, /data-slot="switch"/);
  assert.match(flagOff, /aria-label="Campaign enabled"/);
  assert.match(flagOff, /data-slot="switch-thumb"/);
  assert.doesNotMatch(flagOff, /kt-form-switch/);

  const flagOn = pilot(off);
  assert.match(flagOn, /<button[^>]*type="button"/);
  assert.match(flagOn, /role="switch"/);
  assert.match(flagOn, /aria-checked="false"/);
  assert.match(flagOn, /data-state="unchecked"/);
  assert.match(flagOn, /data-slot="switch"/);
  assert.match(flagOn, /class="kt-form-switch ml-auto"/);
  assert.match(flagOn, /data-slot="switch-thumb"/);
  assert.match(flagOn, /class="kt-form-switch-thumb"/);
  assert.match(flagOn, /aria-label="Campaign enabled"/);
  assert.doesNotMatch(flagOn, /bg-input|translate-x/);

  const checked = pilot(
    h(Switch, { checked: true, onCheckedChange: () => {}, "aria-label": "Enabled" }),
  );
  assert.match(checked, /aria-checked="true"/);
  assert.match(checked, /data-state="checked"/);
  assert.match(checked, /class="kt-form-switch"/);
  assert.doesNotMatch(checked, /bg-primary/);

  const disabled = pilot(
    h(Switch, { checked: false, disabled: true, "aria-label": "Disabled" }),
  );
  assert.match(disabled, /disabled=""/);

  const switchSource = source("switch.tsx");
  assert.match(switchSource, /onClick\?\.\(event\)/);
  assert.match(switchSource, /event\.defaultPrevented/);
  assert.match(switchSource, /onCheckedChange\?\.\(!checked\)/);
  assert.match(switchSource, /\{\.\.\.props\}\s+onClick=/);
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
  assert.match(flagOff, /data-slot="label"/);
  assert.match(flagOff, /class="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70 mb-1"/);
  assert.doesNotMatch(flagOff, /kt-form-label/);

  const flagOn = pilot(label);
  assert.match(flagOn, /<label[^>]*for="contact-name"/);
  assert.match(flagOn, /data-slot="label"/);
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

  const disabled = pilot(
    h(
      RadioGroup,
      { name: "plan", defaultValue: "free" },
      h(RadioGroupItem, { value: "free", disabled: true }),
    ),
  );
  assert.match(disabled, /role="radio"/);
  assert.match(disabled, /disabled=""/);

  const radioSource = source("radio-group.tsx");
  assert.match(radioSource, /<RadioGroupPrimitive\.Root/);
  assert.match(radioSource, /<RadioGroupPrimitive\.Item/);
  assert.match(radioSource, /<RadioGroupPrimitive\.Indicator/);
  assert.doesNotMatch(radioSource, /kit\.Radio/);
});

test("select preserves the compound Radix exports, portal and canonical styling", () => {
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
  assert.match(flagOff, /class="[^"]*lab-select w-40"/);
  assert.match(flagOff, /data-slot="select-value"/);
  assert.match(flagOff, /aria-label="Overview date range"/);
  assert.doesNotMatch(flagOff, /kt-form-select/);
  assert.doesNotMatch(flagOff, /data-kt-pilot-form/);

  const flagOn = pilot(select);
  assert.match(flagOn, /role="combobox"/);
  assert.match(flagOn, /data-slot="select-trigger"/);
  assert.match(flagOn, /data-size="default"/);
  assert.match(flagOn, /class="kt-form-select-trigger lab-select w-40"/);
  assert.match(flagOn, /data-slot="select-value"/);
  assert.match(flagOn, /class="kt-form-select-chevron"/);
  assert.match(flagOn, /aria-label="Overview date range"/);
  assert.doesNotMatch(flagOn, /border-input|size-4 opacity-50/);
  assert.doesNotMatch(flagOn, /data-kt-pilot-form/);

  const small = pilot(
    h(Select, { value: "30" }, h(SelectTrigger, { size: "sm", "aria-label": "Compact" }, h(SelectValue))),
  );
  assert.match(small, /data-size="sm"/);
  assert.match(small, /class="kt-form-select-trigger"/);

  const selectSource = source("select.tsx");
  assert.match(selectSource, /<SelectPrimitive\.Root/);
  assert.match(selectSource, /useSharedDesignPortalContainer/);
  assert.match(selectSource, /<SelectPrimitive\.Portal\b[^>]*container=\{container\}/);
  assert.match(selectSource, /<SelectPrimitive\.Content/);
  assert.match(selectSource, /<SelectPrimitive\.Viewport/);
  assert.match(selectSource, /<SelectPrimitive\.ItemText>/);
  assert.match(selectSource, /kt-form-select-trigger/);
  assert.match(selectSource, /kt-form-select-content/);
  assert.match(selectSource, /kt-form-select-viewport/);
  assert.match(selectSource, /kt-form-select-label/);
  assert.match(selectSource, /kt-form-select-item/);
  assert.match(selectSource, /kt-form-select-item-indicator/);
  assert.match(selectSource, /kt-form-select-check/);
  assert.match(selectSource, /kt-form-select-separator/);
  assert.match(selectSource, /kt-form-select-scroll/);
  assert.match(selectSource, /data-slot="select-trigger"/);
  assert.match(selectSource, /data-slot="select-content"/);
  assert.doesNotMatch(selectSource, /data-kt-pilot-form/);
  assert.doesNotMatch(selectSource, /kit\.Select\b/);
});

test("field shell composes describedby and invalid state into custom controls", () => {
  const html = render(
    h(
      Field,
      { label: "Email", htmlFor: "email", hint: "Help", error: "Required" },
      h(Input, { id: "email", "aria-describedby": "existing" }),
    ),
  );
  assert.match(html, /data-slot="field"/);
  assert.match(html, /class="kt-field"/);
  assert.match(html, /<label[^>]*for="email"[^>]*>Email<\/label>/);
  const note = html.match(/<span id="([^"]+)" role="alert" class="kt-field-note kt-error">Required<\/span>/);
  assert.ok(note, "field error note renders with an id");
  assert.match(
    html,
    new RegExp(`aria-describedby="existing ${escapeRegExp(note[1])}"`),
  );
  assert.match(html, /aria-invalid="true"/);
});

test("field group composes description and note ids in both modes", () => {
  const group = h(
    FieldGroup,
    {
      label: "Profile",
      description: "Details",
      hint: "Help",
      error: "Fix",
      columns: 2,
      "aria-describedby": "caller",
    },
    h(Input, { name: "profile-name" }),
  );
  for (const html of bothModes(group)) {
    assert.match(html, /data-slot="field-group"/);
    assert.match(html, /data-columns="2"/);
    assert.match(html, /class="kt-fieldgroup"/);
    assert.match(html, /<legend[^>]*>Profile<\/legend>/);
    assert.match(html, /Details/);
    assert.match(html, /role="alert"/);
    const described = html.match(/aria-describedby="([^"]+)"/);
    assert.ok(described, "field group has aria-describedby");
    const ids = described[1].split(" ");
    assert.ok(ids.includes("caller"));
    assert.ok(ids.length >= 3);
    for (const id of ids.slice(1)) {
      assert.ok(html.includes(`id="${id}"`), `missing id ${id}`);
    }
  }
});

test("text and password fields preserve labels, describedby and data slots in both modes", () => {
  const text = h(TextField, {
    id: "name-field",
    label: "Name",
    name: "name",
    hint: "Hint",
    error: "Required",
    "aria-describedby": "external",
  });
  for (const html of bothModes(text)) {
    assert.match(html, /data-slot="text-field"/);
    assert.match(html, /class="kt-field"/);
    assert.match(html, /data-slot="input"/);
    assert.match(html, /<label[^>]*for="name-field"[^>]*>Name<\/label>/);
    assert.match(html, /id="name-field"/);
    assert.match(html, /aria-invalid="true"/);
    assert.match(html, /aria-describedby="external name-field-note"/);
    assert.match(html, /id="name-field-note"/);
    assert.match(html, /role="alert"/);
    assert.match(html, />Required</);
  }

  const password = h(PasswordField, {
    id: "pw",
    label: "Password",
    name: "password",
    hint: "Secret",
  });
  for (const html of bothModes(password)) {
    assert.match(html, /data-slot="password-field"/);
    assert.match(html, /data-slot="input"/);
    assert.match(html, /type="password"/);
    assert.match(html, /id="pw"/);
    assert.match(html, /aria-label="Show password"/);
    assert.match(html, /aria-controls="pw"/);
    assert.match(html, /aria-describedby="pw-note"/);
  }

  const disabled = h(PasswordField, {
    id: "pw2",
    label: "Password",
    disabled: true,
  });
  for (const html of bothModes(disabled)) {
    const button = html.match(/<button[^>]*aria-label="Show password"[^>]*>/)?.[0] ?? "";
    assert.match(button, /disabled=""/);
  }
});

test("number input keeps spinbutton, step, affix and precision behavior in both modes", () => {
  const number = h(NumberInput, {
    id: "count",
    name: "count",
    label: "Count",
    value: 3,
    precision: 2,
    min: 0,
    max: 10,
    step: 1,
    prefix: "$",
    suffix: "kg",
    hint: "Whole",
    "aria-describedby": "external",
  });
  for (const html of bothModes(number)) {
    assert.match(html, /data-slot="number-input"/);
    assert.match(html, /data-slot="input"/);
    assert.match(html, /role="spinbutton"/);
    assert.match(html, /inputmode="decimal"/i);
    assert.match(html, /type="text"/);
    assert.match(html, /value="3"/);
    assert.match(html, /aria-valuenow="3"/);
    assert.match(html, /aria-valuemin="0"/);
    assert.match(html, /aria-valuemax="10"/);
    assert.match(html, /aria-valuetext="3"/);
    assert.match(html, /aria-describedby="external [^"]+"/);
    assert.match(html, /kt-numberinput-affix[^>]*>\$/);
    assert.match(html, /kt-numberinput-suffix[^>]*>kg</);
    assert.match(html, /aria-label="Decrease count"/);
    assert.match(html, /aria-label="Increase count"/);
    assert.match(html, /type="hidden" name="count" value="3"/);
  }
});

test("search field keeps clear, loading and status behavior in both modes", () => {
  const search = h(SearchField, {
    id: "search",
    label: "Search",
    value: "query",
    loading: true,
    size: "sm",
    hint: "Find",
    "aria-describedby": "external",
  });
  for (const html of bothModes(search)) {
    assert.match(html, /data-slot="search-field"/);
    assert.match(html, /data-slot="input"/);
    assert.match(html, /data-size="sm"/);
    assert.match(html, /data-loading="true"/);
    assert.match(html, /type="search"/);
    assert.match(html, /value="query"/);
    assert.match(html, /aria-busy="true"/);
    assert.match(html, /aria-label="Clear search"/);
    assert.match(html, /kt-searchfield-spinner/);
    assert.match(html, /role="status"[^>]*>Searching/);
    assert.match(html, /aria-describedby="external [^"]+"/);
  }
});

test("validated field keeps async validation hooks, error and clear behavior in both modes", () => {
  const field = h(ValidatedField, {
    id: "email-v",
    label: "Email",
    value: "a@b",
    required: true,
    clearable: true,
    error: "Bad",
    validMessage: "Looks good",
    containerClassName: "extra",
    "aria-describedby": "external",
  });
  for (const html of bothModes(field)) {
    assert.match(html, /data-slot="validated-field"/);
    assert.match(html, /class="kt-field kt-validated extra"/);
    assert.match(html, /data-slot="input"/);
    assert.match(html, /data-status="invalid"/);
    assert.match(html, /id="email-v"/);
    assert.match(html, /aria-invalid="true"/);
    assert.match(html, /aria-required="true"/);
    assert.match(html, /aria-label="Clear field"/);
    assert.match(html, /aria-describedby="external [^"]+"/);
    assert.match(html, /role="alert"/);
    assert.match(html, /role="status"/);
    assert.match(html, /aria-live="polite"/);
  }

  const fieldsSource = source("fields.tsx");
  for (const part of [
    "AbortController",
    "validateOn",
    "debounce",
    "onValidate",
    "validMessage",
    "validating",
    "Checking…",
  ]) {
    assert.ok(fieldsSource.includes(part), part);
  }
});

test("tag input keeps chips, hidden values, clear and suggestions in both modes", () => {
  const tags = h(TagInput, {
    id: "tags",
    label: "Tags",
    value: ["alpha", "beta"],
    name: "tags",
    suggestions: ["gamma"],
    hint: "Use commas",
    "aria-describedby": "external",
  });
  for (const html of bothModes(tags)) {
    assert.match(html, /data-slot="tag-input"/);
    assert.match(html, /data-slot="input"/);
    assert.match(html, /role="combobox"/);
    assert.match(html, /aria-autocomplete="list"/);
    assert.match(html, /aria-label="Remove alpha"/);
    assert.match(html, /aria-label="Remove beta"/);
    assert.match(html, /aria-label="Clear all tags"/);
    assert.match(html, /type="hidden" name="tags" value="alpha"/);
    assert.match(html, /type="hidden" name="tags" value="beta"/);
    assert.match(html, /aria-describedby="external [^"]+"/);
  }
});

test("slider keeps fill marks, output and aria contract in both modes", () => {
  const slider = h(Slider, {
    id: "opacity",
    label: "Opacity",
    value: 50,
    min: 0,
    max: 100,
    step: 5,
    showValue: true,
    formatValue: (value) => `${value}%`,
    marks: [
      { value: 0, label: "Min" },
      { value: 100, label: "Max" },
    ],
    hint: "Adjust",
    "aria-describedby": "external",
  });
  for (const html of bothModes(slider)) {
    assert.match(html, /data-slot="slider"/);
    assert.match(html, /data-slot="slider-input"/);
    assert.match(html, /type="range"/);
    assert.match(html, /value="50"/);
    assert.match(html, /min="0"/);
    assert.match(html, /max="100"/);
    assert.match(html, /step="5"/);
    assert.match(html, /aria-valuetext="50%"/);
    assert.match(html, /aria-describedby="external [^"]+"/);
    assert.match(html, /kt-slider-marks/);
    assert.match(html, /data-edge="min"/);
    assert.match(html, /data-edge="max"/);
    assert.match(html, />Min</);
    assert.match(html, />Max</);
    assert.match(html, />50%</);
  }

  const invalid = h(Slider, { label: "Opacity", value: 10, error: "Too low" });
  for (const html of bothModes(invalid)) {
    assert.match(html, /aria-invalid="true"/);
    assert.match(html, /role="alert"/);
  }
});

test("multi-select keeps its bespoke Radix listbox, unstyled popover and hidden values", () => {
  const multi = h(MultiSelect, {
    id: "roles-trigger",
    label: "Roles",
    options: [
      { value: "a", label: "Alpha" },
      { value: "b", label: "Beta" },
    ],
    defaultValue: ["a"],
    name: "roles",
    hint: "Pick",
    "aria-describedby": "external",
  });
  for (const html of bothModes(multi)) {
    assert.match(html, /data-slot="multi-select"/);
    assert.match(html, /role="combobox"/);
    assert.match(html, /id="roles-trigger"/);
    assert.match(html, /aria-describedby="external [^"]+"/);
    assert.match(html, /Alpha/);
    assert.match(html, /Remove Alpha/);
    assert.match(html, /data-slot="popover-anchor"/);
    assert.match(html, /type="hidden" name="roles" value="a"/);
  }

  const fieldsSource = source("fields.tsx");
  assert.doesNotMatch(fieldsSource, /kit\.MultiSelect/);
  assert.match(fieldsSource, /unstyled/);
  assert.match(fieldsSource, /kt-multiselect-menu/);
});

test("form-adapters.css stays scoped to .kt-design inside @layer components", () => {
  const css = source("form-adapters.css");
  assert.match(css, /@layer components\s*\{/);
  for (const selector of [
    ".kt-design .kt-form-checkbox",
    ".kt-design .kt-form-label",
    ".kt-design .kt-form-switch",
    ".kt-design .kt-form-switch[data-state=\"checked\"]",
    ".kt-design .kt-form-switch-thumb",
    ".kt-design .kt-form-radio-group",
    ".kt-design .kt-form-radio-item[data-state=\"checked\"]",
    ".kt-design .kt-form-select-trigger",
    ".kt-design .kt-form-select-trigger[data-size=\"sm\"]",
    ".kt-design .kt-form-select-trigger [data-slot=\"select-value\"]",
    ".kt-design .kt-form-select-chevron",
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
  assert.doesNotMatch(css, /data-kt-pilot/);
  assert.doesNotMatch(css, /(^|\n)\s*\.kt-form-/);
});
