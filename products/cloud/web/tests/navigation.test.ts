import assert from "node:assert/strict";
import test from "node:test";
import { nexusNavigation, serverTarget } from "../src/app/navigation";

test("workspace settings preserve the server sidebar and link back to the selected server", () => {
  let target = "";
  const go = (url: string) => { target = url; };
  const items = (cloudPath: string, path: string) =>
    nexusNavigation(cloudPath, go, { path, go: next => go(serverTarget("local", next)) }).flatMap(g => g.items);
  const settings = items("/settings", "");
  assert.deepEqual(settings.map(i => i.id), items("", "/agents").map(i => i.id));
  assert.deepEqual(settings.filter(i => i.active).map(i => i.id), ["settings"]);
  settings.find(i => i.id === "agents")!.onSelect();
  assert.equal(target, "/settings/connections/local/workspace/agents");
});

test("without a server only workspace destinations remain", () => {
  assert.deepEqual(nexusNavigation("/overview", () => {}).flatMap(g => g.items.map(i => i.id)),
    ["overview", "servers", "deployments", "settings", "help"]);
});

test("changing servers retains the section and drops private resource IDs", () => {
  assert.equal(serverTarget("other", "/agents/123/playground"), "/settings/connections/other/workspace/agents");
  assert.equal(serverTarget("other", "/unknown"), "/settings/connections/other/workspace/overview");
});
