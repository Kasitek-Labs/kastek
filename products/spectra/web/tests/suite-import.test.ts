import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { parseSuiteFile } from "../src/lib/suite-import";
import { managedInputFromCanonicalSuite } from "../src/lib/workflow";

test("imports the actual public assistant YAML suite and equivalent JSON", () => {
  const text = readFileSync(new URL("../../../../docs/agents/public/kasitek-public-assistant/evals/spectra-suite.yaml", import.meta.url), "utf8");
  const suite = parseSuiteFile(text, "spectra-suite.yaml");
  assert.equal((suite.tasks as unknown[]).length, 20);
  assert.deepEqual(parseSuiteFile(text, "suite.yml"), suite);
  assert.deepEqual(parseSuiteFile(JSON.stringify(suite), "suite.json"), suite);
  const converted = managedInputFromCanonicalSuite(suite);
  assert.deepEqual(converted.issues, []);
  assert.equal(converted.input.cases.length, 20);
});

test("reports invalid suite syntax and rejects non-object documents", () => {
  assert.throws(() => parseSuiteFile("tasks: [", "bad.yaml"), /Invalid YAML/);
  assert.throws(() => parseSuiteFile("{", "bad.json"), /Invalid JSON/);
  assert.throws(() => parseSuiteFile("- item", "array.yaml"), /must contain an object/);
});
