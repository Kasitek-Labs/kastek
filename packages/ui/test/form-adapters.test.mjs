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

function provider(child) {
  return render(h(SharedDesignProvider, { accent: "ripple", theme: "light" }, child));
}

test("checkbox preserves Radix button semantics and mixed state", () => {
  const checkbox = h(Checkbox, {
    id: "contact-opt-in",
    name: "optIn",
    required: true,
    checked: true,
    "aria-invalid": true,
    onCheckedChange: () => {},
    className: "size-5",
  });

  const html = provider(checkbox);
  assert.match(html, /<button[^>]*role="checkbox"/);
  assert.match(html, /data-slot="checkbox"/);
  assert.match(html, /data-slot="checkbox-indicator"/);
  assert.match(html, /class="peer kt-form-checkbox size-5"/);
  assert.match(html, /aria-checked="true"/);
  assert.match(html, /aria-required="true"/);
  assert.match(html, /aria-invalid="true"/);
  assert.match(html, /id="contact-opt-in"/);
  assert.doesNotMatch(html, /border-input|bg-primary/);

  assert.match(provider(h(Checkbox, { defaultChecked: true })), /aria-checked="true"/);
  for (const prop of ["checked", "defaultChecked"]) {
    const mixed = provider(h(Checkbox, { [prop]: "indeterminate" }));
    assert.match(mixed, /aria-checked="mixed"/);
    assert.match(mixed, /data-state="indeterminate"/);
  }
  const slot = provider(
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

  const html = provider(off);
  assert.match(html, /<button[^>]*type="button"/);
  assert.match(html, /role="switch"/);
  assert.match(html, /aria-checked="false"/);
  assert.match(html, /data-state="unchecked"/);
  assert.match(html, /data-slot="switch"/);
  assert.match(html, /class="kt-form-switch ml-auto"/);
  assert.match(html, /data-slot="switch-thumb"/);
  assert.match(html, /class="kt-form-switch-thumb"/);
  assert.match(html, /aria-label="Campaign enabled"/);
  assert.doesNotMatch(html, /bg-input|translate-x/);

  const checked = provider(
    h(Switch, { checked: true, onCheckedChange: () => {}, "aria-label": "Enabled" }),
  );
  assert.match(checked, /aria-checked="true"/);
  assert.match(checked, /data-state="checked"/);
  assert.match(checked, /class="kt-form-switch"/);
  assert.doesNotMatch(checked, /bg-primary/);

  const disabled = provider(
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
  assert.match(labelVariants(), /kt-form-label/);

  const label = h(Label, { htmlFor: "contact-name", className: "mb-1" }, "Name");
  const html = provider(label);
  assert.match(html, /<label[^>]*for="contact-name"/);
  assert.match(html, /data-slot="label"/);
  assert.match(html, /class="kt-form-label mb-1"/);
  assert.doesNotMatch(html, /text-sm font-medium leading-none/);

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

  const html = provider(group);
  assert.match(html, /role="radiogroup"/);
  assert.match(html, /aria-required="true"/);
  assert.match(html, /data-slot="radio-group"/);
  assert.match(html, /class="kt-form-radio-group gap-4"/);
  assert.match(html, /role="radio"/);
  assert.match(html, /aria-checked="true"/);
  assert.match(html, /data-state="checked"/);
  assert.match(html, /data-slot="radio-group-item"/);
  assert.match(html, /class="kt-form-radio-item size-5"/);
  assert.match(html, /data-slot="radio-group-indicator"/);
  assert.match(html, /class="kt-form-radio-indicator"/);
  assert.match(html, /class="kt-form-radio-dot"/);
  assert.doesNotMatch(html, /border-input/);

  const disabled = provider(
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

  const html = provider(select);
  assert.match(html, /role="combobox"/);
  assert.match(html, /data-slot="select-trigger"/);
  assert.match(html, /data-size="default"/);
  assert.match(html, /class="kt-form-select-trigger lab-select w-40"/);
  assert.match(html, /data-slot="select-value"/);
  assert.match(html, /class="kt-form-select-chevron"/);
  assert.match(html, /aria-label="Overview date range"/);
  assert.doesNotMatch(html, /border-input|size-4 opacity-50/);

  const small = provider(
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
  assert.doesNotMatch(selectSource, /kit\.Select\b/);
});

test("field shell composes describedby and invalid state into custom controls", () => {
  const html = provider(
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

test("field group composes description and note ids", () => {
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
  const html = provider(group);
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
});

test("text and password fields preserve labels, describedby and data slots", () => {
  const text = h(TextField, {
    id: "name-field",
    label: "Name",
    name: "name",
    hint: "Hint",
    error: "Required",
    "aria-describedby": "external",
  });
  const textHtml = provider(text);
  assert.match(textHtml, /data-slot="text-field"/);
  assert.match(textHtml, /class="kt-field"/);
  assert.match(textHtml, /data-slot="input"/);
  assert.match(textHtml, /<label[^>]*for="name-field"[^>]*>Name<\/label>/);
  assert.match(textHtml, /id="name-field"/);
  assert.match(textHtml, /aria-invalid="true"/);
  assert.match(textHtml, /aria-describedby="external name-field-note"/);
  assert.match(textHtml, /id="name-field-note"/);
  assert.match(textHtml, /role="alert"/);
  assert.match(textHtml, />Required</);

  const password = h(PasswordField, {
    id: "pw",
    label: "Password",
    name: "password",
    hint: "Secret",
  });
  const passwordHtml = provider(password);
  assert.match(passwordHtml, /data-slot="password-field"/);
  assert.match(passwordHtml, /data-slot="input"/);
  assert.match(passwordHtml, /type="password"/);
  assert.match(passwordHtml, /id="pw"/);
  assert.match(passwordHtml, /aria-label="Show password"/);
  assert.match(passwordHtml, /aria-controls="pw"/);
  assert.match(passwordHtml, /aria-describedby="pw-note"/);

  const disabled = h(PasswordField, {
    id: "pw2",
    label: "Password",
    disabled: true,
  });
  const disabledHtml = provider(disabled);
  const button = disabledHtml.match(/<button[^>]*aria-label="Show password"[^>]*>/)?.[0] ?? "";
  assert.match(button, /disabled=""/);
});

test("number input keeps spinbutton, step, affix and precision behavior", () => {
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
  const html = provider(number);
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
});

test("search field keeps clear, loading and status behavior", () => {
  const search = h(SearchField, {
    id: "search",
    label: "Search",
    value: "query",
    loading: true,
    size: "sm",
    hint: "Find",
    "aria-describedby": "external",
  });
  const html = provider(search);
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
});

test("validated field keeps async validation hooks, error and clear behavior", () => {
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
  const html = provider(field);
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

  const fieldsSource = source("fields.tsx");
  assert.match(fieldsSource, /useDesignKit/);
  for (const component of [
    "FieldGroup",
    "TextField",
    "PasswordField",
    "NumberInput",
    "SearchField",
    "ValidatedField",
    "TagInput",
    "Slider",
  ]) {
    assert.match(fieldsSource, new RegExp(`kit\\.${component}\\b`), component);
  }
  assert.doesNotMatch(fieldsSource, /Fallback/);
});

test("tag input keeps chips, hidden values, clear and suggestions", () => {
  const tags = h(TagInput, {
    id: "tags",
    label: "Tags",
    value: ["alpha", "beta"],
    name: "tags",
    suggestions: ["gamma"],
    hint: "Use commas",
    "aria-describedby": "external",
  });
  const html = provider(tags);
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
});

test("slider keeps fill marks, output and aria contract", () => {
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
  const html = provider(slider);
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

  const invalid = provider(h(Slider, { label: "Opacity", value: 10, error: "Too low" }));
  assert.match(invalid, /aria-invalid="true"/);
  assert.match(invalid, /role="alert"/);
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
  const html = provider(multi);
  assert.match(html, /data-slot="multi-select"/);
  assert.match(html, /role="combobox"/);
  assert.match(html, /id="roles-trigger"/);
  assert.match(html, /aria-describedby="external [^"]+"/);
  assert.match(html, /Alpha/);
  assert.match(html, /Remove Alpha/);
  assert.match(html, /data-slot="popover-anchor"/);
  assert.match(html, /type="hidden" name="roles" value="a"/);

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
  assert.doesNotMatch(css, /(^|\n)\s*\.kt-form-/);
});
