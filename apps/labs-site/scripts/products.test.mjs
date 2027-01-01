import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { products } from "../src/components/landing/products.ts";
import { productUrls } from "../src/lib/site-config.ts";

const publicDir = join(dirname(fileURLToPath(import.meta.url)), "..", "public");

const expected = [
  ["ripple", "Ripple", "https://ripple.kasitek.co.za"],
  ["nexus", "Nexus", "https://nexus.kasitek.co.za"],
  ["vessel", "Vessel", "https://vessel.kasitek.co.za"],
  ["spectra", "Spectra", "https://spectra.kasitek.co.za"],
];

test("landing products use canonical slugs, names and URLs", () => {
  assert.equal(products.length, expected.length);
  for (const [slug, name, url] of expected) {
    const product = products.find((item) => item.slug === slug);
    assert.ok(product, `missing product ${slug}`);
    assert.equal(product.name, name);
    assert.equal(product.url, url);
    assert.equal(productUrls[slug], url);
    assert.ok(existsSync(join(publicDir, product.image)), `missing image ${product.image}`);
    for (const step of product.steps) {
      assert.ok(existsSync(join(publicDir, step.image)), `missing step image ${step.image}`);
      assert.ok(!step.image.endsWith(".webp") || !step.image.includes("studio"), "outdated Studio image");
    }
  }
});

test("product pages do not invent pricing endpoints", () => {
  for (const product of products) {
    assert.equal("pricingUrl" in product, false);
    assert.ok(!product.url.includes("pricing"));
  }
});
