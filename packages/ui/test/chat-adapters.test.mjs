import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup as render } from "react-dom/server";
import { SharedDesignProvider } from "@kasitek-labs/ui/design-provider";
import {
  ChatMessageContent,
  ConversationComposer,
  ConversationDivider,
  ConversationLayout,
  ExecutionActivity,
  ExecutionTrace,
  MessageBubble,
  ModelPicker,
  ToolApproval,
} from "@kasitek-labs/ui/chat";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "../../..");
const source = (rel) => fs.readFileSync(path.join(repoRoot, rel), "utf8");
const stripComments = (value) =>
  value.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

function provider(child, props = {}) {
  return render(
    h(
      SharedDesignProvider,
      { theme: "light", accent: "nexus", ...props },
      child,
    ),
  );
}

test("chat adapter keeps runtime @kasitek/design imports confined to design-provider", () => {
  const chatSrc = source("packages/ui/src/chat.tsx");
  assert.doesNotMatch(
    chatSrc,
    /^import\s+(?!type\b)[^;]*from\s+"@kasitek\/design(?:\/|")/m,
    "chat.tsx must not runtime-import @kasitek/design",
  );
  assert.doesNotMatch(
    stripComments(chatSrc),
    /<dialog[\s>]|showPopover|popover=["']manual/,
    "chat.tsx must not use native dialogs or popover APIs",
  );

  const providerSrc = source("packages/ui/src/design-provider.tsx");
  assert.match(providerSrc, /floatingMode="fixed"/);
  assert.match(providerSrc, /portalContainer=\{portalContainer\}/);
  assert.match(providerSrc, /import \* as chat from "@kasitek\/design\/chat"/);
});

test("chat primitives render through SharedDesignProvider and throw loudly without it", () => {
  assert.throws(
    () => render(h(ConversationDivider, null, "Break")),
    /useDesignKit must be used within SharedDesignProvider/,
  );

  const layout = provider(
    h(
      ConversationLayout,
      {
        label: "Chat",
        resetKey: "c1",
        leading: h("button", { type: "button" }, "Load older"),
      },
      h(ConversationDivider, null, "Updated to Live v2"),
      h(MessageBubble, { role: "assistant" }, "Hello world"),
    ),
  );
  assert.match(layout, /Load older/);
  assert.match(layout, /Updated to Live v2/);
  assert.match(layout, /Hello world/);

  const composer = provider(
    h(ConversationComposer, {
      value: "draft",
      onChange: () => {},
      onSend: () => {},
      maxLength: 400,
    }),
  );
  assert.match(composer, /maxLength="400"/);

  const picker = provider(
    h(ModelPicker, {
      models: [{ id: "m1", name: "Model 1", provider: "openai" }],
      value: "m1",
      onChange: () => {},
    }),
  );
  assert.match(picker, /Model 1/);

  const activity = provider(
    h(ExecutionActivity, {
      open: true,
      steps: [
        {
          id: "s1",
          name: "Search",
          status: "success",
          input: "HIDDEN_INPUT",
          output: "HIDDEN_OUTPUT",
        },
      ],
    }),
  );
  assert.match(activity, /Search/);
  assert.doesNotMatch(activity, /HIDDEN_INPUT|HIDDEN_OUTPUT/);

  const trace = provider(
    h(ExecutionTrace, {
      steps: [
        {
          id: "t1",
          name: "Step 1",
          status: "success",
          defaultOpen: true,
          details: h("div", null, "Trace details body"),
        },
      ],
    }),
  );
  assert.match(trace, /Trace details body/);

  const approval = provider(
    h(ToolApproval, {
      title: "Send email",
      status: "expired",
      expiredText: "Expired",
    }),
  );
  assert.match(approval, /Expired/);
});

test("ChatMessageContent plain mode requires no provider and markdown sanitizes links", () => {
  const plain = render(
    h(ChatMessageContent, {
      format: "plain",
      content: "<b>literal</b> [link](javascript:alert(1))",
    }),
  );
  assert.match(plain, /data-format="plain"/);
  assert.match(plain, /&lt;b&gt;literal&lt;\/b&gt;/);
  assert.doesNotMatch(plain, /<b>literal<\/b>/);

  const md = render(
    h(ChatMessageContent, {
      content:
        "[unsafe](javascript:alert(1)) [docs](https://example.com/docs) ![img](https://example.com/a.png)",
    }),
  );
  assert.match(md, /kt-md-link-blocked/);
  assert.doesNotMatch(md, /href="javascript:/);
  assert.match(md, /rel="noopener noreferrer nofollow"/);
  assert.match(md, /\[image: img\]/);

  const resolved = render(
    h(ChatMessageContent, {
      content: "[docs](https://example.com/a) [drop](https://drop.invalid/b)",
      resolveLink: (href) =>
        href.startsWith("https://example.com/")
          ? { href: "/safe", external: false }
          : null,
    }),
  );
  assert.match(resolved, /href="\/safe"/);
  assert.doesNotMatch(resolved, /href="\/safe"[^>]*target="_blank"/);
  assert.match(resolved, /kt-md-link-blocked/);
});

test("Nexus, Dashboard and Spectra consume @kasitek-labs/ui/chat without direct @kasitek/design/chat runtime imports", () => {
  const consumers = [
    "products/cloud/web/src/nexus-ui/features/AgentChat.tsx",
    "products/cloud/web/src/nexus-ui/features/ActivityTrace.tsx",
    "products/cloud/web/src/nexus-ui/features/PlaygroundModelPicker.tsx",
    "packages/dashboard/src/shared/agents/contextual-assistant.tsx",
    "products/spectra/web/src/components/trial-trajectory.tsx",
    "products/spectra/web/src/components/run-inspection.tsx",
    "products/spectra/web/src/components/SpectraChatPanel.tsx",
  ];
  for (const rel of consumers) {
    const src = stripComments(source(rel));
    assert.match(
      src,
      /from\s+"@kasitek-labs\/ui\/chat"/,
      `${rel} must import from @kasitek-labs/ui/chat`,
    );
    assert.doesNotMatch(
      src,
      /(?:^|\n)\s*import\s+(?!type\b)[^;\n]*from\s+["']@kasitek\/design\/chat["']/,
      `${rel} must not runtime-import @kasitek/design/chat directly`,
    );
  }
});
