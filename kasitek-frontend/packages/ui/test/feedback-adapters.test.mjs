import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup as render } from "react-dom/server";
import * as design from "@kasitek/design";
import { DesignPilotKitContext } from "../dist/pilot-kit.js";
import { Progress } from "../dist/progress.js";
import { Skeleton } from "../dist/skeleton.js";
import { Toaster } from "../dist/sonner.js";
import { MotionReveal } from "../dist/motion-reveal.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function pilot(child, value = design) {
  return render(h(DesignPilotKitContext.Provider, { value }, child));
}

test("Progress keeps Radix behavior when the flag is off and uses design when compatible", () => {
  const legacy = render(h(Progress, { value: 40, className: "h-2" }));
  assert.match(legacy, /data-slot="progress"/);
  assert.match(legacy, /data-slot="progress-indicator"/);
  assert.match(legacy, /role="progressbar"/);
  assert.match(legacy, /aria-valuenow="40"/);
  assert.match(legacy, /bg-primary\/20/);
  assert.match(legacy, /h-2/);
  assert.doesNotMatch(legacy, /kt-progress-field/);
  assert.doesNotMatch(legacy, /kt-feedback-progress/);

  const adapted = pilot(
    h(Progress, {
      value: 62,
      max: 100,
      className: "h-2",
      "aria-label": "Delivery progress",
    }),
  );
  assert.match(adapted, /kt-progress-field/);
  assert.match(adapted, /kt-progress/);
  assert.match(adapted, /role="progressbar"/);
  assert.match(adapted, /aria-label="Delivery progress"/);
  assert.match(adapted, /aria-valuenow="62"/);
  assert.match(adapted, /aria-valuemax="100"/);
  assert.match(adapted, /h-2/);
  assert.match(adapted, /data-slot="progress"/);
  assert.doesNotMatch(adapted, /data-slot="progress-indicator"/);

  const indeterminate = pilot(h(Progress, { "aria-label": "Loading" }));
  assert.match(indeterminate, /data-indeterminate/);
  assert.doesNotMatch(indeterminate, /aria-valuenow=/);
});

test("Progress falls back to Radix semantics inside the pilot for custom labelling", () => {
  const custom = pilot(
    h(Progress, {
      value: 5,
      max: 10,
      className: "h-2",
      getValueLabel: (value, max) => `${value} of ${max}`,
    }),
  );
  assert.match(custom, /kt-feedback-progress/);
  assert.match(custom, /data-slot="progress-indicator"/);
  assert.match(custom, /role="progressbar"/);
  assert.match(custom, /aria-valuetext="5 of 10"/);
  assert.ok(custom.includes("translateX(-50%)"));
});

test("Skeleton keeps legacy markup off and adapts to design block skeleton inside the pilot", () => {
  const legacy = render(h(Skeleton, { className: "h-4 w-full", "data-testid": "row" }));
  assert.match(legacy, /<div[^>]*aria-hidden="true"[^>]*data-slot="skeleton"/);
  assert.match(legacy, /bg-accent/);
  assert.match(legacy, /animate-pulse/);
  assert.match(legacy, /rounded-md/);
  assert.match(legacy, /h-4 w-full/);
  assert.match(legacy, /data-testid="row"/);
  assert.doesNotMatch(legacy, /kt-skeleton/);

  const adapted = pilot(h(Skeleton, { className: "h-4 w-full", "data-testid": "row" }));
  assert.match(adapted, /kt-skeleton/);
  assert.match(adapted, /data-variant="rect"/);
  assert.match(adapted, /aria-hidden="true"/);
  assert.match(adapted, /data-slot="skeleton"/);
  assert.match(adapted, /h-4 w-full/);
  assert.match(adapted, /data-testid="row"/);
  assert.doesNotMatch(adapted, /animate-pulse/);
  assert.doesNotMatch(adapted, /bg-accent/);
});

test("Toaster preserves its public props and scopes pilot styling through the body portal", () => {
  const source = fs.readFileSync(path.join(__dirname, "../src/sonner.tsx"), "utf8");
  assert.match(source, /useDocumentTheme/);
  assert.match(source, /useBodyDesignPilotScope/);
  assert.match(source, /classList\.contains\("kt-design"\)/);
  assert.match(source, /kasitek-design-pilot-portal-root/);
  assert.match(source, /--normal-bg/);
  assert.match(source, /--normal-text/);
  assert.match(source, /--normal-border/);
  assert.match(source, /--border-radius/);
  assert.match(source, /var\(--kt-surface\)/);
  assert.match(source, /var\(--kt-ink\)/);
  assert.match(source, /var\(--kt-line\)/);
  assert.doesNotMatch(source, /useDesignPilotKit/);

  const html = render(h(Toaster, { position: "bottom-center" }));
  assert.match(html, /aria-label="Notifications alt\+T"/i);
  assert.match(html, /aria-live="polite"/);
  assert.doesNotMatch(html, /kt-feedback-toaster/);
});

test("MotionReveal keeps legacy defaults off and adopts design motion tokens in the pilot", () => {
  const legacy = render(
    h(MotionReveal, { className: "card" }, h("span", null, "Content")),
  );
  assert.match(legacy, /card/);
  assert.match(legacy, /Content/);
  assert.doesNotMatch(legacy, /kt-feedback-motion/);
  assert.doesNotMatch(legacy, /data-kt-pilot-feedback/);

  const adapted = pilot(
    h(
      MotionReveal,
      { className: "card", reducedMotion: "always" },
      h("span", null, "Content"),
    ),
  );
  assert.match(adapted, /kt-feedback-motion/);
  assert.match(adapted, /data-kt-pilot-feedback="motion"/);
  assert.match(adapted, /card/);
  assert.match(adapted, /Content/);

  const source = fs.readFileSync(path.join(__dirname, "../src/motion-reveal.tsx"), "utf8");
  assert.match(source, /MotionConfig reducedMotion=\{reducedMotion\}/);
  assert.match(source, /DESIGN_DURATION = 0\.16/);
  assert.match(source, /DESIGN_EASE/);
  assert.match(source, /\.\.\.props/);
});

test("feedback-adapters.css stays scoped to pilot body and design layers", () => {
  const css = fs.readFileSync(path.join(__dirname, "../src/feedback-adapters.css"), "utf8");
  assert.match(css, /@layer components\s*\{/);
  assert.match(css, /body\.kt-design\.kasitek-design-pilot-portal-root \[data-sonner-toaster\]/);
  assert.match(css, /body\.kt-design\.kasitek-design-pilot-portal-root \[data-sonner-toast\]/);
  assert.match(css, /\.kt-design \[data-sonner-toast\]/);
  assert.match(css, /\.kt-design \[data-kt-pilot-feedback="motion"\]/);
  assert.match(css, /var\(--kt-surface\)/);
  assert.match(css, /var\(--kt-ink\)/);
  assert.match(css, /var\(--kt-line\)/);
  assert.match(css, /var\(--kt-motion-base\)/);
  assert.match(css, /var\(--kt-motion-ease\)/);
  assert.match(css, /prefers-reduced-motion:\s*reduce/);
  assert.match(css, /data-motion="reduce"/);
  assert.match(css, /forced-colors:\s*active/);
  assert.doesNotMatch(css, /!important/);
});
