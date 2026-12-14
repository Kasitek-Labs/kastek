import assert from "node:assert/strict";
import test from "node:test";
import config from "../next.config.ts";

test("retired Labs URLs send visitors to the product section", async () => {
  const redirects = await config.redirects();
  for (const source of ["/pricing", "/playground", "/demo"]) {
    const redirect = redirects.find((entry) => entry.source === source);
    assert.equal(redirect?.destination, "/#products");
    assert.equal(redirect.permanent, false);
  }
});
