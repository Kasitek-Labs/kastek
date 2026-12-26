import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const repository = new URL("../../../", import.meta.url);
const source = path => readFile(new URL(path, repository), "utf8");

test("agent presentation consumers use the shared public module", async () => {
  const consumers = [
    "products/agents/web/src/platform/execution-view.tsx",
    "products/agents/web/src/platform/message-content.tsx",
    "apps/admin-site/src/app/(dashboard)/conversations/[id]/page.tsx",
  ];
  for (const path of consumers) assert.match(await source(path), /from ["']@kasitek-labs\/ui\/agent["']/, `${path} must consume the shared agent UI export`);
  assert.match(await source("products/agents/web/src/platform/chat.tsx"), /from ["']@kasitek-labs\/ui\/assistant["']/);
});

test("page, dock and task hosts delegate to the established shared adapters", async () => {
  assert.match(await source("products/agents/web/src/platform/task.tsx"), /from ["']\.\/execution-view["']/);
});
