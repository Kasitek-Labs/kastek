import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  extractPathPlaceholders,
  inferPathInputRows,
} from "../src/nexus-ui/features/http-tools/HttpActionEditor.tsx";
import {
  emptyInputRow,
  type SimpleInputRow,
} from "../src/nexus-ui/features/http-tools/actionHelpers.ts";

function inputRow(overrides: Partial<SimpleInputRow> = {}): SimpleInputRow {
  return emptyInputRow({
    name: "id",
    type: "string",
    required: true,
    description: "",
    ...overrides,
  });
}

test("extractPathPlaceholders reads unique identifiers from the path part only", () => {
  assert.deepEqual(extractPathPlaceholders("/orders/{id}/items/{item_id}"), [
    "id",
    "item_id",
  ]);
  assert.deepEqual(extractPathPlaceholders("/orders/{id}/items/{id}"), ["id"]);
  assert.deepEqual(
    extractPathPlaceholders("https://api.example.com/orders/{id}?expand={expand}#{hash}"),
    ["id"],
  );
  assert.deepEqual(
    extractPathPlaceholders("/orders/{}/x/{bad-name}/{__proto__}/{{id}}"),
    [],
  );
});

test("inferPathInputRows adds missing placeholder rows and removes no user fields", () => {
  const manual = inputRow({
    name: "manual",
    type: "boolean",
    required: false,
    description: "Keep me",
  });
  const existing = inputRow({
    name: "id",
    type: "integer",
    required: true,
    description: "Order id",
    constraints: {
      enum: [1, 2, 3],
      default: 1,
      properties: [{ name: "nested", type: "string" }],
      items: { type: "string" },
    },
  });
  const inputs = [manual, existing];
  const next = inferPathInputRows(inputs, "/orders/{id}/{slug}");
  assert.equal(next[0], manual);
  assert.equal(next[1], existing);
  assert.deepEqual(next[1]?.constraints, existing.constraints);
  assert.equal(next[1]?.type, "integer");
  assert.equal(next[1]?.description, "Order id");
  assert.equal(next.length, 3);
  assert.equal(next[2]?.name, "slug");
  assert.equal(next[2]?.type, "string");
  assert.equal(next[2]?.required, true);
  assert.equal(next[2]?.description, "");
  assert.equal(next[2]?.constraints, undefined);
});

test("inferPathInputRows keeps manual rows when placeholders disappear and avoids re-adding known ones", () => {
  const manual = inputRow({ name: "id", type: "number", description: "Manual edit" });
  const next = inferPathInputRows([manual], "/orders/{customer_id}");
  assert.deepEqual(next.map((row) => row.name), ["id", "customer_id"]);
  assert.equal(next[0], manual);
  assert.equal(next[0]?.type, "number");

  const known = new Set(["id"]);
  const rows = [manual];
  const unchanged = inferPathInputRows(rows, "/orders/{id}", known);
  assert.equal(unchanged, rows);
  assert.deepEqual(unchanged.map((row) => row.name), ["id"]);
  assert.equal(unchanged[0], manual);
});

test("inferPathInputRows returns the original array when nothing is missing", () => {
  const rows = [inputRow({ name: "id" })];
  assert.equal(inferPathInputRows(rows, "/orders/{id}"), rows);
  assert.equal(inferPathInputRows(rows, "/orders"), rows);
});

test("HttpActionEditor source wires inline connection creation and path inference", () => {
  const source = readFileSync(
    new URL(
      "../src/nexus-ui/features/http-tools/HttpActionEditor.tsx",
      import.meta.url,
    ),
    "utf8",
  );
  assert.match(
    source,
    /onConnectionCreated\?: \(connection: HttpConnectionView\) => void \| Promise<void>;/,
  );
  assert.match(source, /import \{\s*HttpConnectionEditor,/);
  assert.match(source, /<DialogContent/);
  assert.match(source, /<HttpConnectionEditor/);
  assert.match(source, /mode="create"/);
  assert.match(source, /api\.createConnection\(submit\.payload\)/);
  assert.match(source, /onConnectionCreated\?\.\(created\)/);
  assert.match(source, /setLocalConnections\(/);
  assert.match(source, /onChange=\{\(event\) => updatePathTemplate\(event\.target\.value\)\}/);
  assert.match(source, /inferPathInputRows\(current\.inputs, pathTemplate, previousPlaceholders\)/);
  assert.match(source, /serializeActionDraft\(\{ \.\.\.parsed\.draft, connectionId \}\)/);
});

test("HttpActionEditor source wires collapsed action signing and secret-reference creation", () => {
  const source = readFileSync(
    new URL(
      "../src/nexus-ui/features/http-tools/HttpActionEditor.tsx",
      import.meta.url,
    ),
    "utf8",
  );
  assert.match(source, /<summary>Request signing<\/summary>/);
  assert.match(source, /aria-label="Signing secret reference"/);
  assert.match(source, /api\.listSecretRefs\(\)/);
  assert.match(source, /api\.createSecretRef\(\{/);
  assert.match(source, /signingSecretRef: created\.id/);
  assert.match(source, /provider: secretProvider/);
  assert.match(source, /no raw secret|never sent|secret reference ID/i);
  assert.doesNotMatch(source, /\bsigningSecret\s*:/);
});
