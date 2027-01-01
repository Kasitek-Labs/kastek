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

test("legacy product slugs permanently redirect to canonical product pages", async () => {
  const redirects = await config.redirects();
  const expected = {
    "/products/growth": "/products/ripple",
    "/products/agents": "/products/nexus",
    "/products/agencies": "/products/vessel",
    "/products/agency": "/products/vessel",
  };
  for (const [source, destination] of Object.entries(expected)) {
    const redirect = redirects.find((entry) => entry.source === source);
    assert.equal(redirect?.destination, destination);
    assert.equal(redirect?.permanent, true);
  }
});
