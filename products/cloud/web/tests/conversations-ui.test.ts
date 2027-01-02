import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SharedDesignProvider } from "@kasitek-labs/ui/design-provider";
import { ConversationBrowser } from "../src/nexus-ui/features/conversations/ConversationBrowser.tsx";
import { EMPTY_CONVERSATION_FILTERS } from "../src/nexus-ui/features/conversationsApi.ts";

function emptyBrowser(search: string) {
  return renderToStaticMarkup(createElement(SharedDesignProvider, null,
    createElement(ConversationBrowser, {
      list: { items: [], nextCursor: null, loading: false, loadingMore: false, error: null, updatedAt: null },
      filters: { ...EMPTY_CONVERSATION_FILTERS, search },
      searchValue: search, messages: [], selectedId: null, detail: null,
      scrollRef: { current: null }, detailsOpen: false,
    } as unknown as Parameters<typeof ConversationBrowser>[0]),
  ));
}

test("empty conversation guidance distinguishes no activity from filtered results", () => {
  const empty = emptyBrowser("");
  assert.match(empty, /Customer conversations from connected channels will appear here/);
  assert.doesNotMatch(empty, /Clear filters/);
  const filtered = emptyBrowser("shipping");
  assert.match(filtered, /No customer conversations match these filters/);
  assert.match(filtered, /Clear filters/);
  assert.doesNotMatch(filtered, /checks every 15s/);
});
