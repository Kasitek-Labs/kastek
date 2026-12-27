import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup as render } from "react-dom/server";
import { SharedDesignProvider } from "../dist/design-provider.js";
import { Progress } from "../dist/progress.js";
import { Skeleton } from "../dist/skeleton.js";
import { Toaster } from "../dist/sonner.js";
import { MotionReveal } from "../dist/motion-reveal.js";
import {
  Callout,
  EmptyState,
  ErrorBanner,
  ErrorState,
  Loading,
  Notice,
  PermissionDenied,
  RolePill,
  Spinner,
  StatusPill,
  UnsupportedPanel,
} from "../dist/feedback.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const source = (name) =>
  fs.readFileSync(path.join(__dirname, "../src", name), "utf8");

function provider(child, props = {}) {
  return render(
    h(
      SharedDesignProvider,
      { theme: "light", accent: "ripple", ...props },
      child,
    ),
  );
}

test("Progress uses Radix semantics with tokenized classes and consistent className/aria", () => {
  const progress = render(h(Progress, { value: 40, className: "h-2", "aria-label": "Delivery progress" }));
  assert.match(progress, /role="progressbar"/);
  assert.match(progress, /data-slot="progress"/);
  assert.match(progress, /data-slot="progress-indicator"/);
  assert.match(progress, /data-size="md"/);
  assert.match(progress, /aria-valuenow="40"/);
  assert.match(progress, /aria-valuemax="100"/);
  assert.match(progress, /aria-label="Delivery progress"/);
  assert.match(progress, /class="kt-progress kt-feedback-progress h-2"/);
  assert.match(progress, /class="kt-progress-bar"/);
  assert.match(progress, /width:40%/);
  assert.doesNotMatch(progress, /bg-primary|kt-progress-field/);

  const adapted = provider(
    h(Progress, {
      value: 62,
      max: 100,
      className: "h-2",
      "aria-label": "Delivery progress",
    }),
  );
  assert.match(adapted, /role="progressbar"/);
  assert.match(adapted, /data-slot="progress"/);
  assert.match(adapted, /aria-label="Delivery progress"/);
  assert.match(adapted, /aria-valuenow="62"/);
  assert.match(adapted, /aria-valuemax="100"/);
  assert.match(adapted, /class="kt-progress kt-feedback-progress h-2"/);
  assert.match(adapted, /width:62%/);
  assert.doesNotMatch(adapted, /bg-primary|kt-progress-field/);

  const indeterminate = provider(h(Progress, { "aria-label": "Loading" }));
  assert.match(indeterminate, /data-indeterminate="true"/);
  assert.match(indeterminate, /data-slot="progress-indicator"/);
  assert.doesNotMatch(indeterminate, /aria-valuenow=/);
});

test("Progress keeps custom Radix semantics, refs/asChild source contract and aria wiring", () => {
  const custom = provider(
    h(Progress, {
      value: 5,
      max: 10,
      className: "h-2",
      "aria-label": "Custom progress",
      getValueLabel: (value, max) => `${value} of ${max}`,
    }),
  );
  assert.match(custom, /class="kt-progress kt-feedback-progress h-2"/);
  assert.match(custom, /data-slot="progress-indicator"/);
  assert.match(custom, /role="progressbar"/);
  assert.match(custom, /aria-valuetext="5 of 10"/);
  assert.match(custom, /width:50%/);
  assert.doesNotMatch(custom, /bg-primary/);

  const labelled = provider(
    h(Progress, { value: 30, "aria-labelledby": "progress-label" }),
  );
  assert.match(labelled, /role="progressbar"/);
  assert.match(labelled, /aria-labelledby="progress-label"/);

  const valued = provider(
    h(Progress, { value: 50, "aria-valuetext": "Almost done" }),
  );
  assert.match(valued, /aria-valuetext="Almost done"/);

  const customChildren = provider(
    h(Progress, { value: 20 }, h("div", { "data-testid": "custom-progress" }, "Custom")),
  );
  assert.match(customChildren, /data-testid="custom-progress"/);
  assert.match(customChildren, /Custom/);
  assert.doesNotMatch(customChildren, /data-slot="progress-indicator"/);

  const progressSource = source("progress.tsx");
  assert.match(progressSource, /React\.forwardRef/);
  assert.doesNotMatch(progressSource, /bg-primary/);
  assert.doesNotMatch(progressSource, /useDesignPilotKit/);
});

test("Skeleton renders canonical design markup with aria, variant and sizing parity", () => {
  const skeleton = render(
    h(Skeleton, {
      className: "h-4 w-full",
      "data-testid": "row",
      width: 120,
      height: "1rem",
    }),
  );
  assert.match(skeleton, /^<span /);
  assert.match(skeleton, /aria-hidden="true"/);
  assert.match(skeleton, /data-slot="skeleton"/);
  assert.match(skeleton, /data-variant="rect"/);
  assert.match(skeleton, /class="kt-skeleton h-4 w-full"/);
  assert.match(skeleton, /style="width:120px;height:1rem"/);
  assert.match(skeleton, /data-testid="row"/);
  assert.doesNotMatch(skeleton, /bg-accent|animate-pulse|rounded-md|<div/);

  const adapted = provider(
    h(Skeleton, { className: "h-4 w-full", variant: "line", "data-testid": "row" }),
  );
  assert.match(adapted, /aria-hidden="true"/);
  assert.match(adapted, /data-slot="skeleton"/);
  assert.match(adapted, /data-variant="line"/);
  assert.match(adapted, /class="kt-skeleton h-4 w-full"/);
  assert.match(adapted, /data-testid="row"/);
  assert.doesNotMatch(adapted, /animate-pulse|bg-accent/);

  const circle = render(h(Skeleton, { variant: "circle" }));
  assert.match(circle, /data-variant="circle"/);
  assert.match(circle, /aria-hidden="true"/);

  const exposed = render(h(Skeleton, { "aria-hidden": false }));
  assert.match(exposed, /aria-hidden="false"/);

  const styled = render(
    h(Skeleton, { width: 10, height: 20, style: { width: "50%" } }),
  );
  assert.match(styled, /style="width:50%;height:20px"/);

  const skeletonSource = source("skeleton.tsx");
  assert.doesNotMatch(skeletonSource, /bg-accent|animate-pulse|useDesignPilotKit/);
});

test("Toaster preserves public props and scopes styling through the body portal until dashboard migration", () => {
  const toasterSource = source("sonner.tsx");
  assert.match(toasterSource, /useDocumentTheme/);
  assert.doesNotMatch(toasterSource, /useBodyDesignPilotScope/);
  assert.doesNotMatch(toasterSource, /useDesignPilotKit/);

  const css = source("feedback-adapters.css");
  assert.ok(css.includes(".kt-design [data-sonner-toast]"));
  assert.ok(css.includes("body.kt-design.kasitek-design-pilot-portal-root [data-sonner-toaster]"));
  assert.ok(css.includes("body.kt-design.kasitek-design-pilot-portal-root [data-sonner-toast]"));
  assert.ok(css.includes("--normal-bg: var(--kt-surface)"));
  assert.ok(css.includes("--normal-text: var(--kt-ink)"));
  assert.ok(css.includes("--normal-border: var(--kt-line)"));

  const html = render(h(Toaster, { position: "bottom-center" }));
  assert.match(html, /aria-label="Notifications alt\+T"/i);
  assert.match(html, /aria-live="polite"/);
  assert.doesNotMatch(html, /kt-feedback-toaster/);
});

test("MotionReveal uses design timing and wires provider reduced motion", () => {
  const legacy = render(
    h(MotionReveal, { className: "card" }, h("span", null, "Content")),
  );
  assert.match(legacy, /kt-feedback-motion/);
  assert.match(legacy, /card/);
  assert.match(legacy, /Content/);
  assert.doesNotMatch(legacy, /data-kt-pilot-feedback/);

  const adapted = provider(
    h(
      MotionReveal,
      { className: "card", reducedMotion: "always" },
      h("span", null, "Content"),
    ),
    { motion: "reduce" },
  );
  assert.match(adapted, /kt-feedback-motion/);
  assert.match(adapted, /card/);
  assert.match(adapted, /Content/);
  assert.doesNotMatch(adapted, /data-kt-pilot-feedback/);

  const reduced = provider(
    h(MotionReveal, { className: "card" }, h("span", null, "Content")),
    { motion: "reduce" },
  );
  assert.match(reduced, /kt-feedback-motion/);
  assert.doesNotMatch(reduced, /data-kt-pilot-feedback/);

  const motionSource = source("motion-reveal.tsx");
  assert.match(motionSource, /useSharedDesignContext/);
  assert.match(motionSource, /effectiveAppearance\.motion === "reduce"/);
  assert.match(motionSource, /MotionConfig reducedMotion=\{resolvedReducedMotion\}/);
  assert.match(motionSource, /reducedMotion \?\? \(providerReducedMotion \? "always" : "user"\)/);
  assert.match(motionSource, /DESIGN_DURATION = 0\.16/);
  assert.match(motionSource, /DESIGN_EASE/);
  assert.match(motionSource, /\.\.\.props/);
  assert.doesNotMatch(motionSource, /LEGACY_DURATION|data-kt-pilot-feedback|useDesignPilotKit/);
});

test("feedback primitives keep canonical semantics, tone aliases and data-slots in both modes", () => {
  for (const html of [
    render(h(Notice, { tone: "error", title: "Heads up" }, "Body")),
    provider(h(Notice, { tone: "error", title: "Heads up" }, "Body")),
  ]) {
    assert.match(html, /role="alert"/);
    assert.match(html, /data-slot="notice"/);
    assert.match(html, /data-tone="error"/);
    assert.match(html, /class="kt-callout kt-notice kt-notice-error"/);
    assert.match(html, /Heads up/);
    assert.match(html, /Body/);
  }

  for (const html of [
    render(h(Callout, { tone: "danger", title: "Careful" }, "Details")),
    provider(h(Callout, { tone: "danger", title: "Careful" }, "Details")),
  ]) {
    assert.match(html, /data-slot="callout"/);
    assert.match(html, /data-tone="danger"/);
    assert.match(html, /class="kt-callout"/);
    assert.match(html, /Careful/);
    assert.match(html, /Details/);
  }

  for (const html of [
    render(h(StatusPill, { status: "failed" })),
    provider(h(StatusPill, { status: "failed" })),
  ]) {
    assert.match(html, /data-slot="status-pill"/);
    assert.match(html, /data-status="failed"/);
    assert.match(html, /data-tone="danger"/);
    assert.match(html, /kt-status-pill kt-status-pill-danger/);
    assert.match(html, /failed/);
  }

  for (const html of [
    render(h(RolePill, { role: "owner" })),
    provider(h(RolePill, { role: "owner" })),
  ]) {
    assert.match(html, /data-tone="accent"/);
    assert.match(html, /kt-status-pill kt-status-pill-accent/);
    assert.match(html, /kt-role-pill/);
    assert.match(html, /owner/);
    assert.doesNotMatch(html, /data-tone="info"/);
  }

  for (const html of [render(h(Loading)), provider(h(Loading))]) {
    assert.match(html, /role="status"/);
    assert.match(html, /aria-live="polite"/);
    assert.match(html, /data-slot="loading"/);
    assert.match(html, /class="kt-spinner-wrap kt-loading"/);
    assert.match(html, /class="kt-spinner" data-size="sm" aria-hidden="true"/);
    assert.match(html, /class="kt-spinner-text">Loading…/);
  }

  for (const html of [
    render(h(Spinner, { label: "Saving" })),
    provider(h(Spinner, { label: "Saving" })),
  ]) {
    assert.match(html, /role="status"/);
    assert.match(html, /aria-label="Saving"/);
    assert.match(html, /data-slot="spinner"/);
    assert.match(html, /class="kt-spinner-wrap"/);
  }

  for (const html of [
    render(
      h(
        EmptyState,
        {
          title: "Nothing",
          description: "No rows",
          headingLevel: 2,
          tone: "warning",
          icon: h("span", { "data-testid": "empty-icon" }),
          actions: h("button", { type: "button" }, "Create"),
        },
      ),
    ),
    provider(
      h(
        EmptyState,
        {
          title: "Nothing",
          description: "No rows",
          headingLevel: 2,
          tone: "warning",
          icon: h("span", { "data-testid": "empty-icon" }),
          actions: h("button", { type: "button" }, "Create"),
        },
      ),
    ),
  ]) {
    assert.match(html, /data-slot="empty-state"/);
    assert.match(html, /class="kt-empty-state"/);
    assert.match(html, /class="kt-empty-icon" data-tone="warning" aria-hidden="true"/);
    assert.match(html, /<h2 class="kt-empty-title">Nothing<\/h2>/);
    assert.match(html, /<p class="kt-empty-desc">No rows<\/p>/);
    assert.match(html, /class="kt-empty-actions"/);
    assert.match(html, /Create/);
  }

  for (const html of [
    render(h(EmptyState, { title: "No icon", icon: null })),
    provider(h(EmptyState, { title: "No icon", icon: null })),
  ]) {
    assert.match(html, /<h3 class="kt-empty-title">No icon<\/h3>/);
    assert.doesNotMatch(html, /kt-empty-icon/);
  }

  for (const html of [
    render(
      h(ErrorState, {
        title: "Failed",
        description: "Try later",
        code: "E_FAIL",
        headingLevel: 2,
        onRetry: () => {},
      }),
    ),
    provider(
      h(ErrorState, {
        title: "Failed",
        description: "Try later",
        code: "E_FAIL",
        headingLevel: 2,
        onRetry: () => {},
      }),
    ),
  ]) {
    assert.match(html, /data-slot="error-state"/);
    assert.match(html, /class="kt-error-state"/);
    assert.match(html, /class="kt-empty-icon" data-tone="danger" aria-hidden="true"/);
    assert.match(html, /class="kt-error-copy"/);
    assert.match(html, /<h2 class="kt-empty-title">Failed<\/h2>/);
    assert.match(html, /<p class="kt-empty-desc">Try later<\/p>/);
    assert.match(html, /class="kt-error-code">E_FAIL/);
    assert.match(html, /class="kt-error-actions"/);
    assert.match(html, /Retry/);
  }

  for (const html of [
    render(h(ErrorState, { title: "No icon", icon: null })),
    provider(h(ErrorState, { title: "No icon", icon: null })),
  ]) {
    assert.doesNotMatch(html, /kt-empty-icon/);
  }

  for (const html of [
    render(
      h(PermissionDenied, {
        description: "Sign in with another account",
        meta: ["Workspace", "Owner"],
        actions: h("button", { type: "button" }, "Switch account"),
      }),
    ),
    provider(
      h(PermissionDenied, {
        description: "Sign in with another account",
        meta: ["Workspace", "Owner"],
        actions: h("button", { type: "button" }, "Switch account"),
      }),
    ),
  ]) {
    assert.match(html, /data-slot="permission-denied"/);
    assert.match(html, /class="kt-denied"/);
    assert.match(html, /aria-labelledby="kt-denied-/);
    assert.match(html, /class="kt-empty-icon" data-tone="info" aria-hidden="true"/);
    assert.match(html, /class="kt-denied-title">Access required<\/h3>/);
    assert.match(html, /class="kt-denied-desc">Sign in with another account/);
    assert.match(html, /class="kt-denied-meta"/);
    assert.match(html, /class="kt-denied-sep"/);
    assert.match(html, /Switch account/);
  }

  for (const html of [
    render(h(PermissionDenied, { icon: null, headingLevel: 2, "aria-labelledby": "custom-label" })),
    provider(h(PermissionDenied, { icon: null, headingLevel: 2, "aria-labelledby": "custom-label" })),
  ]) {
    assert.match(html, /aria-labelledby="custom-label"/);
    assert.match(html, /<h2[^>]*class="kt-denied-title">Access required<\/h2>/);
    assert.doesNotMatch(html, /kt-empty-icon/);
  }

  const banner = render(h(ErrorBanner, { error: new Error("Boom") }));
  assert.match(banner, /role="alert"/);
  assert.match(banner, /data-slot="notice"/);
  assert.match(banner, /Boom/);

  const unsupported = render(h(UnsupportedPanel, { message: "No capability" }));
  assert.match(unsupported, /role="status"/);
  assert.match(unsupported, /data-slot="notice"/);
  assert.match(unsupported, /Not supported in this mode/);
});

test("feedback adapter CSS stays scoped, tokenized and canonical", () => {
  const css = source("feedback-adapters.css");
  assert.match(css, /@layer components\s*\{/);
  assert.match(css, /body\.kt-design\.kasitek-design-pilot-portal-root \[data-sonner-toaster\]/);
  assert.match(css, /body\.kt-design\.kasitek-design-pilot-portal-root \[data-sonner-toast\]/);
  assert.match(css, /\.kt-design \[data-sonner-toast\]/);
  assert.match(css, /\.kt-design \.kt-feedback-motion/);
  assert.match(css, /\.kt-design \.kt-feedback-progress/);
  assert.doesNotMatch(css, /data-kt-pilot-feedback/);
  assert.match(css, /var\(--kt-surface\)/);
  assert.match(css, /var\(--kt-ink\)/);
  assert.match(css, /var\(--kt-line\)/);
  assert.match(css, /var\(--kt-motion-base\)/);
  assert.match(css, /var\(--kt-motion-ease\)/);
  assert.match(css, /prefers-reduced-motion:\s*reduce/);
  assert.match(css, /data-motion="reduce"/);
  assert.match(css, /forced-colors:\s*active/);
  assert.doesNotMatch(css, /!important/);
  assert.doesNotMatch(css, /bg-primary/);

  const shared = source("shared-adapters.css");
  assert.match(shared, /@layer components\s*\{/);
  assert.match(shared, /\.kt-design \.kt-callout\[data-tone="error"\]/);
  assert.match(shared, /\.kt-design \.kt-badge\.kt-status-pill\.kt-status-pill-accent/);
  assert.match(shared, /\.kt-design \.kt-badge\.kt-status-pill\.kt-status-pill-success/);
  assert.match(shared, /\.kt-design \.kt-badge\.kt-status-pill\.kt-status-pill-warning/);
  assert.match(shared, /\.kt-design \.kt-badge\.kt-status-pill\.kt-status-pill-info/);
  assert.match(shared, /\.kt-design \.kt-badge\.kt-status-pill\.kt-status-pill-danger/);
  assert.doesNotMatch(shared, /data-kt-pilot|!important/);
});
