import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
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
  const html = renderToStaticMarkup(createElement(WebSearchView, baseProps(UNCONNECTED_STATE)));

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
  const html = renderToStaticMarkup(createElement(WebSearchView, baseProps(CONNECTED_STATE)));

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

test("connect modal shows provider options, enabled checked, API key input, test and save", () => {
  const html = renderToStaticMarkup(
    createElement(WebSearchView, baseProps(UNCONNECTED_STATE, { modalMode: "connect" })),
  );

  assert.match(html, /Connect web search/);
  assert.match(html, /<option[^>]*value="tavily"[^>]*>Tavily<\/option>/);
  assert.match(html, /<option[^>]*value="brave"[^>]*>Brave<\/option>/);
  assert.match(html, /<input[^>]*type="checkbox"[^>]*checked=""/);
  assert.match(html, /id="web-search-api-key"/);
  assert.match(html, /Test connection/);
  assert.match(html, /Save &amp; connect/);
});

test("edit modal keeps saved key collapsed behind Replace key", () => {
  const html = renderToStaticMarkup(
    createElement(WebSearchView, baseProps(CONNECTED_STATE, { modalMode: "edit" })),
  );

  assert.match(html, /Edit web search/);
  assert.match(html, /API key saved/);
  assert.match(html, /Replace key/);
  assert.match(html, /Save changes/);
  assert.doesNotMatch(html, /id="web-search-api-key"/);
});

test("replace modal opens directly to the API key input", () => {
  const html = renderToStaticMarkup(
    createElement(WebSearchView, baseProps(CONNECTED_STATE, { modalMode: "replace" })),
  );

  assert.match(html, /Replace web search API key/);
  assert.match(html, /id="web-search-api-key"/);
  assert.match(html, /Save changes/);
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

test("WebSearchModalDialog renders loading and load-error states cleanly", () => {
  const loadingHtml = renderToStaticMarkup(
    createElement(WebSearchModalDialog, {
      open: true,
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

  const errorHtml = renderToStaticMarkup(
    createElement(WebSearchModalDialog, {
      open: true,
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
