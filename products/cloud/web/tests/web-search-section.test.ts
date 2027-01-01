import assert from "node:assert/strict";
import test from "node:test";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SharedDesignProvider } from "@kasitek-labs/ui/design-provider";
import {
  WebSearchModalBody,
  WebSearchModalDialog,
  WebSearchView,
  initialWebSearchModalDraft,
  resolveWebSearchModalMode,
  type WebSearchModalDraft,
  type WebSearchState,
  type WebSearchViewProps,
} from "../src/nexus-ui/features/WebSearchSection.tsx";
import { isWebSearchBuiltinTool } from "../src/nexus-ui/toolBindings.ts";

const UNCONNECTED_STATE: WebSearchState = {
  provider: "tavily",
  enabled: false,
  providers: [
    { id: "tavily", name: "Tavily", hasApiKey: false },
    { id: "brave", name: "Brave", hasApiKey: false },
  ],
};

const CONNECTED_STATE: WebSearchState = {
  provider: "tavily",
  enabled: true,
  providers: [
    { id: "tavily", name: "Tavily", hasApiKey: true },
    { id: "brave", name: "Brave", hasApiKey: false },
  ],
};

const NOOP = () => {};

function renderWithDesign(node: ReactNode) {
  return renderToStaticMarkup(
    createElement(
      SharedDesignProvider,
      { defaultValue: { theme: "light" } },
      node,
    ),
  );
}

function baseProps(
  webSearch: WebSearchState,
  overrides: Partial<WebSearchViewProps> = {},
): WebSearchViewProps {
  const draft: WebSearchModalDraft = initialWebSearchModalDraft(
    webSearch,
    overrides.modalMode ?? "connect",
  );
  return {
    webSearch,
    cardError: null,
    cardStatus: "",
    cardBusy: null,
    modalMode: null,
    draft,
    modalBusy: null,
    modalError: null,
    modalStatus: "",
    onOpenModal: NOOP,
    onCloseModal: NOOP,
    onProviderChange: NOOP,
    onEnabledChange: NOOP,
    onApiKeyChange: NOOP,
    onStartReplaceKey: NOOP,
    onSave: NOOP,
    onTestCard: NOOP,
    onTestModal: NOOP,
    onToggleEnabled: NOOP,
    ...overrides,
  };
}

test("initialWebSearchModalDraft sets mode-appropriate defaults", () => {
  assert.deepEqual(initialWebSearchModalDraft(UNCONNECTED_STATE, "connect"), {
    provider: "tavily",
    enabled: true,
    apiKey: "",
    replacingKey: false,
  });

  assert.deepEqual(initialWebSearchModalDraft(CONNECTED_STATE, "edit"), {
    provider: "tavily",
    enabled: true,
    apiKey: "",
    replacingKey: false,
  });

  assert.deepEqual(
    initialWebSearchModalDraft({ ...CONNECTED_STATE, enabled: false }, "edit"),
    {
      provider: "tavily",
      enabled: false,
      apiKey: "",
      replacingKey: false,
    },
  );

  assert.deepEqual(initialWebSearchModalDraft(CONNECTED_STATE, "replace"), {
    provider: "tavily",
    enabled: true,
    apiKey: "",
    replacingKey: true,
  });

  assert.deepEqual(initialWebSearchModalDraft(UNCONNECTED_STATE, "replace"), {
    provider: "tavily",
    enabled: false,
    apiKey: "",
    replacingKey: false,
  });
});

test("unconnected card keeps setup closed behind a Connect web search button", () => {
  const html = renderWithDesign(createElement(WebSearchView, baseProps(UNCONNECTED_STATE)));

  assert.match(html, /Web search/);
  assert.match(html, /Give agents live web results and page fetch\./);
  assert.match(html, /Connect web search/);
  assert.doesNotMatch(html, /Not connected/);
  assert.doesNotMatch(html, /No web search provider connected/);
  assert.doesNotMatch(html, /web-search-api-key/);
  assert.doesNotMatch(html, /<select/);
  assert.doesNotMatch(html, /<input/);
});

test("connected card shows summary without inline key field or encryption label", () => {
  const html = renderWithDesign(createElement(WebSearchView, baseProps(CONNECTED_STATE)));

  assert.match(html, /Connected/);
  assert.match(html, /Tavily/);
  assert.match(html, /••••••••••••••••/);
  assert.match(html, /API key saved/);
  assert.match(html, /Test connection/);
  assert.match(html, />\s*Edit\s*</);
  assert.match(html, /Replace key/);
  assert.match(html, /Disable/);
  assert.doesNotMatch(html, /web-search-api-key/);
  assert.doesNotMatch(html, /Encrypted at rest/i);
});

test("connect modal body exposes provider combobox, enabled checkbox, API key input and actions", () => {
  const props = baseProps(UNCONNECTED_STATE, { modalMode: "connect" });
  const html = renderWithDesign(
    createElement(WebSearchModalBody, {
      mode: "connect",
      webSearch: props.webSearch,
      draft: props.draft,
      busy: null,
      error: null,
      status: "",
      onClose: NOOP,
      onProviderChange: NOOP,
      onEnabledChange: NOOP,
      onApiKeyChange: NOOP,
      onStartReplaceKey: NOOP,
      onSave: NOOP,
      onTest: NOOP,
    }),
  );

  assert.match(html, /role="combobox"/);
  assert.match(html, /aria-label="Provider"/);
  assert.match(html, /id="web-search-provider"/);
  assert.match(html, /role="checkbox"/);
  assert.match(html, /aria-checked="true"/);
  assert.match(html, /id="web-search-api-key"/);
  assert.match(html, /type="password"/);
  assert.match(html, /Test connection/);
  assert.match(html, /Save &amp; connect/);
});

test("edit modal body keeps saved key collapsed behind Replace key", () => {
  const props = baseProps(CONNECTED_STATE, { modalMode: "edit" });
  const html = renderWithDesign(
    createElement(WebSearchModalBody, {
      mode: "edit",
      webSearch: props.webSearch,
      draft: props.draft,
      busy: null,
      error: null,
      status: "",
      onClose: NOOP,
      onProviderChange: NOOP,
      onEnabledChange: NOOP,
      onApiKeyChange: NOOP,
      onStartReplaceKey: NOOP,
      onSave: NOOP,
      onTest: NOOP,
    }),
  );

  assert.match(html, /API key saved/);
  assert.match(html, /Replace key/);
  assert.match(html, /Save changes/);
  assert.doesNotMatch(html, /id="web-search-api-key"/);
});

test("replace modal body opens directly to the API key input", () => {
  const props = baseProps(CONNECTED_STATE, { modalMode: "replace" });
  const html = renderWithDesign(
    createElement(WebSearchModalBody, {
      mode: "replace",
      webSearch: props.webSearch,
      draft: props.draft,
      busy: null,
      error: null,
      status: "",
      onClose: NOOP,
      onProviderChange: NOOP,
      onEnabledChange: NOOP,
      onApiKeyChange: NOOP,
      onStartReplaceKey: NOOP,
      onSave: NOOP,
      onTest: NOOP,
    }),
  );

  assert.match(html, /id="web-search-api-key"/);
  assert.match(html, /type="password"/);
  assert.match(html, /Save changes/);
});

test("WebSearchModalDialog stays closed until open and portals through Radix", () => {
  const props = baseProps(UNCONNECTED_STATE, { modalMode: "connect" });
  const closed = renderToStaticMarkup(
    createElement(WebSearchModalDialog, {
      open: false,
      mode: "connect",
      webSearch: props.webSearch,
      draft: props.draft,
      busy: null,
      error: null,
      status: "",
      onClose: NOOP,
      onProviderChange: NOOP,
      onEnabledChange: NOOP,
      onApiKeyChange: NOOP,
      onStartReplaceKey: NOOP,
      onSave: NOOP,
      onTest: NOOP,
    }),
  );
  assert.equal(closed, "");
});

test("resolveWebSearchModalMode picks connect or edit and respects explicit override", () => {
  assert.equal(resolveWebSearchModalMode(UNCONNECTED_STATE), "connect");
  assert.equal(resolveWebSearchModalMode(CONNECTED_STATE), "edit");
  assert.equal(resolveWebSearchModalMode(CONNECTED_STATE, "replace"), "replace");
  assert.equal(resolveWebSearchModalMode(UNCONNECTED_STATE, "edit"), "edit");
});

test("initialWebSearchModalDraft enables web search when defaultEnabled is requested", () => {
  assert.deepEqual(
    initialWebSearchModalDraft({ ...CONNECTED_STATE, enabled: false }, "edit", { defaultEnabled: true }),
    {
      provider: "tavily",
      enabled: true,
      apiKey: "",
      replacingKey: false,
    },
  );
});

test("WebSearchModalBody renders loading and load-error states cleanly", () => {
  const loadingHtml = renderWithDesign(
    createElement(WebSearchModalBody, {
      mode: "connect",
      webSearch: null,
      loading: true,
      draft: initialWebSearchModalDraft(UNCONNECTED_STATE, "connect"),
      busy: null,
      error: null,
      status: "",
      onClose: NOOP,
      onProviderChange: NOOP,
      onEnabledChange: NOOP,
      onApiKeyChange: NOOP,
      onStartReplaceKey: NOOP,
      onSave: NOOP,
      onTest: NOOP,
    }),
  );
  assert.match(loadingHtml, /Loading web search settings…/);
  assert.doesNotMatch(loadingHtml, /id="web-search-api-key"/);

  const errorHtml = renderWithDesign(
    createElement(WebSearchModalBody, {
      mode: "connect",
      webSearch: null,
      loading: false,
      loadError: "network failed",
      draft: initialWebSearchModalDraft(UNCONNECTED_STATE, "connect"),
      busy: null,
      error: null,
      status: "",
      onRetryLoad: NOOP,
      onClose: NOOP,
      onProviderChange: NOOP,
      onEnabledChange: NOOP,
      onApiKeyChange: NOOP,
      onStartReplaceKey: NOOP,
      onSave: NOOP,
      onTest: NOOP,
    }),
  );
  assert.match(errorHtml, /Web search unavailable: network failed/);
  assert.match(errorHtml, /Retry/);
  assert.doesNotMatch(errorHtml, /id="web-search-api-key"/);
});

test("isWebSearchBuiltinTool matches only web_search and web_fetch", () => {
  assert.equal(isWebSearchBuiltinTool("web_search"), true);
  assert.equal(isWebSearchBuiltinTool("web_fetch"), true);
  assert.equal(isWebSearchBuiltinTool("calculator"), false);
  assert.equal(isWebSearchBuiltinTool("current_time"), false);
});


test("built-in web tools expose the same management entry whether configured or awaiting setup", async () => {
  const { BuiltinToolsSection } = await import("../src/nexus-ui/features/tool-discovery/BuiltinToolsSection.tsx");
  const { AgentsUiProvider } = await import("../src/nexus-ui/context.tsx");
  const base = {
    builtins: [
      { id: "web_search", label: "Web search", description: "Search", configured: true },
      { id: "web_fetch", label: "Web fetch", description: "Fetch", configured: false },
      { id: "calculate", label: "Calculator", description: "Calculate", configured: true },
    ],
    loading: false, error: null, source: "server" as const, includeMetadata: true,
    onReload: NOOP, navigate: NOOP,
  };
  const render = (canConfigureWebSearch: boolean) => renderWithDesign(
    createElement(AgentsUiProvider, { value: { pushToast: NOOP } as never,
      children: createElement(BuiltinToolsSection, { ...base, canConfigureWebSearch }) }),
  );
  const allowed = render(true);
  assert.match(allowed, /aria-label="Manage Web search"/);
  assert.match(allowed, /aria-label="Manage Web fetch"/);
  assert.doesNotMatch(allowed, /aria-label="Manage Calculator"/);
  assert.doesNotMatch(render(false), /aria-label="Manage Web/);
});

const MANAGED_STATE: WebSearchState = {
  provider: "remote",
  enabled: true,
  providers: [
    { id: "tavily", name: "Tavily", hasApiKey: false },
    { id: "remote", name: "Nexus Search", hasApiKey: true, managed: true },
  ],
};

test("managed web search card and editor require no provider key entry", () => {
  const html = renderWithDesign(createElement(WebSearchView, baseProps(MANAGED_STATE)));
  assert.match(html, /Nexus Search/);
  assert.match(html, /Managed by KasiTek/);
  assert.match(html, /Workspace grant/);
  assert.doesNotMatch(html, /API key saved/);
  assert.doesNotMatch(html, /Replace key/);

  const props = baseProps(MANAGED_STATE, { modalMode: "edit" });
  const modal = renderWithDesign(
    createElement(WebSearchModalBody, {
      mode: "edit",
      webSearch: props.webSearch,
      draft: props.draft,
      busy: null,
      error: null,
      status: "",
      onClose: NOOP,
      onProviderChange: NOOP,
      onEnabledChange: NOOP,
      onApiKeyChange: NOOP,
      onStartReplaceKey: NOOP,
      onSave: NOOP,
      onTest: NOOP,
    }),
  );
  assert.match(modal, /Managed by KasiTek/);
  assert.match(modal, /Save changes/);
  assert.doesNotMatch(modal, /id="web-search-api-key"/);
  assert.doesNotMatch(modal, /Replace key/);
});
