import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  applyMigration,
  findServiceBlock,
  readinessIssues,
  updateCompose,
} from "./coolify-deploy.mjs";
import {
  buildSelectionOutputs,
  expandSelection,
  matchesGlob,
} from "./select-images.mjs";
import { imageGroups, migrationJobs } from "./deployment-images.mjs";

const sample = `services:
  analytics-api:
    image: ghcr.io/kasitek-labs/kastek-analytics-api:old
    restart: unless-stopped
    command:
    - node
    - dist/api-main.js
    env_file:
    - path: /opt/kasi-staging/env/analytics-api.env
      format: raw
    logging:
      driver: json-file
      options:
        max-size: 10m
        max-file: '3'
    expose:
    - '4300'
    volumes:
    - /data:/data
    networks:
      kasitek_stage_mesh:
        aliases:
        - analytics-api
  analytics-worker:
    image: ghcr.io/kasitek-labs/kastek-analytics-api:old
    restart: unless-stopped
    command:
    - node
    - dist/worker-main.js
    env_file:
    - path: /opt/kasi-staging/env/analytics-worker.env
      format: raw
    networks:
      kasitek_stage_mesh:
        aliases:
        - analytics-worker
networks:
  kasitek_stage_mesh:
    external: true
`;

const migration = {
  service: "analytics-migrate",
  command: ["node", "dist/migrate-main.js"],
};

test("applyMigration clones environment and network without runtime-only fields", () => {
  const { raw, service } = applyMigration(
    sample,
    ["analytics-api", "analytics-worker"],
    migration,
    "ghcr.io/kasitek-labs/kastek-analytics-api:new",
  );
  assert.equal(service, "analytics-migrate");
  const lines = raw.split("\n");
  const block = findServiceBlock(lines, "analytics-migrate");
  assert.ok(block, "migration service exists");
  const migrationText = lines.slice(block.start, block.end).join("\n");
  assert.match(migrationText, /image: ghcr\.io\/kasitek-labs\/kastek-analytics-api:new/);
  assert.match(migrationText, /restart: "no"/);
  assert.match(migrationText, /dist\/migrate-main\.js/);
  assert.match(migrationText, /analytics-api\.env/);
  assert.match(migrationText, /kasitek_stage_mesh:/);
  assert.doesNotMatch(migrationText, /dist\/api-main\.js/);
  assert.doesNotMatch(migrationText, /expose:/);
  assert.doesNotMatch(migrationText, /volumes:/);
  assert.doesNotMatch(migrationText, /depends_on:/);

  for (const name of ["analytics-api", "analytics-worker"]) {
    const app = findServiceBlock(lines, name);
    const text = lines.slice(app.start, app.end).join("\n");
    assert.match(
      text,
      /depends_on:\n      analytics-migrate:\n        condition: service_completed_successfully/,
    );
  }
  assert.ok(
    raw.indexOf("  analytics-migrate:") >= 0 &&
      raw.indexOf("  analytics-migrate:") < raw.indexOf("\nnetworks:"),
  );
});

test("applyMigration is idempotent for the same image and migration", () => {
  const first = applyMigration(
    sample,
    ["analytics-api", "analytics-worker"],
    migration,
    "ghcr.io/kasitek-labs/kastek-analytics-api:new",
  ).raw;
  const second = applyMigration(
    first,
    ["analytics-api", "analytics-worker"],
    migration,
    "ghcr.io/kasitek-labs/kastek-analytics-api:new",
  ).raw;
  assert.equal(second, first);
});

test("applyMigration supports images whose Dockerfile owns the migration command", () => {
  const { raw } = applyMigration(
    sample,
    ["analytics-api"],
    { service: "growth-migrate" },
    "ghcr.io/kasitek-labs/kastek-growth-migrate:new",
  );
  const block = findServiceBlock(raw.split("\n"), "growth-migrate");
  const text = raw.split("\n").slice(block.start, block.end).join("\n");
  assert.match(text, /kastek-growth-migrate:new/);
  assert.doesNotMatch(text, /command:/);
});

test("applyMigration refuses a missing parent service", () => {
  assert.throws(
    () => applyMigration(sample, ["missing-api"], migration, "image:new"),
    /not found/,
  );
});

test("updateCompose updates every listed service image", () => {
  const { raw, updatedNames } = updateCompose(
    sample,
    ["analytics-api", "analytics-worker"],
    "ghcr.io/kasitek-labs/kastek-analytics-api:new",
  );
  assert.deepEqual(updatedNames, ["analytics-api", "analytics-worker"]);
  assert.equal(
    raw.split("ghcr.io/kasitek-labs/kastek-analytics-api:new").length - 1,
    2,
  );
  assert.equal(raw.includes(":old"), false);
});

test("Growth migration image is selected together with the Growth API", () => {
  assert.ok(imageGroups["growth-migrate"]);
  const selected = expandSelection(["growth-migrate"]);
  assert.deepEqual(selected, ["growth-api", "growth-migrate"]);
  const fromApi = expandSelection(["growth-api"]);
  assert.deepEqual(fromApi, ["growth-api", "growth-migrate"]);
  assert.deepEqual(expandSelection(["analytics-api"]), ["analytics-api"]);
});

test("Ory image groups are excluded from the standard build matrix", () => {
  const selected = [
    "growth-api",
    "growth-migrate",
    "ory-kratos",
    "ory-hydra",
    "ory-bridge",
    "ory-ui",
    "ory-proxy",
  ];
  const outputs = buildSelectionOutputs(selected);
  assert.equal(outputs.any, "true");
  assert.equal(outputs.groups, "growth-api,growth-migrate");
  const matrix = JSON.parse(outputs.matrix);
  assert.deepEqual(
    matrix.include.map((entry) => entry.name),
    ["growth-api", "growth-migrate"],
  );
  assert.equal(outputs.production_any, "true");
  assert.equal(
    outputs.production_groups,
    "growth-api,growth-migrate,ory-kratos,ory-hydra,ory-bridge,ory-ui,ory-proxy",
  );
  assert.equal(
    outputs.production_ory_groups,
    "ory-kratos,ory-hydra,ory-bridge,ory-ui,ory-proxy",
  );
});

test("Ory-only selection skips standard build and staging deploy but allows production", () => {
  const outputs = buildSelectionOutputs(["ory-kratos", "ory-hydra"]);
  assert.equal(outputs.any, "false");
  assert.equal(outputs.groups, "");
  assert.deepEqual(JSON.parse(outputs.matrix), { include: [] });
  assert.equal(outputs.production_any, "true");
  assert.equal(outputs.production_groups, "ory-kratos,ory-hydra");
  assert.equal(outputs.production_ory_groups, "ory-kratos,ory-hydra");
});

test("Staging-only images do not request production deployment", () => {
  const outputs = buildSelectionOutputs(["staging-web"]);
  assert.equal(outputs.any, "true");
  assert.equal(outputs.groups, "staging-web");
  assert.equal(outputs.production_any, "false");
  assert.equal(outputs.production_groups, "");
  assert.equal(outputs.production_ory_groups, "");
});

test("readiness requires finished service activity and fresh container online time", () => {
  const startedAt = Date.parse("2026-12-16T14:01:33Z");
  const expected = new Map([["growth", "ghcr.io/x/growth:new"]]);
  const freshApp = {
    name: "growth",
    image: "ghcr.io/x/growth:new",
    status: "running:unknown",
    updated_at: "2026-12-16T14:02:01.000000Z",
    last_online_at: "2026-12-16 14:02:01",
  };
  assert.deepEqual(
    readinessIssues({ status: "running:unknown", applications: [freshApp] }, expected, startedAt),
    [],
  );
  const starting = readinessIssues(
    { status: "starting:unhealthy", applications: [freshApp] },
    expected,
    startedAt,
  );
  assert.match(starting.join("\n"), /service: status=starting:unhealthy/);
  const stale = readinessIssues(
    {
      status: "running:unknown",
      applications: [
        {
          ...freshApp,
          last_online_at: "2026-12-16 13:40:22",
        },
      ],
    },
    expected,
    startedAt,
  );
  assert.match(stale.join("\n"), /last_online_at=2026-12-16 13:40:22/);
});

test("product-telemetry-api group matches watch paths and configures migration job", () => {
  const group = imageGroups["product-telemetry-api"];
  assert.ok(group);
  assert.equal(group.image, "kastek-product-telemetry-api");
  assert.deepEqual(group.composeServices, ["product-telemetry-api"]);
  assert.deepEqual(group.watchServices, ["product-telemetry-api"]);
  assert.deepEqual(group.health, {
    production: ["https://telemetry-api.kasitek.co.za/health"],
  });
  assert.equal(group.dockerfile, "infra/backend/Dockerfile");
  assert.deepEqual(group.buildArgs, {
    SERVICE_PACKAGE: "@kasitek/product-telemetry",
    SERVICE_PATH: "services/product-telemetry",
  });

  const watchConfig = JSON.parse(
    readFileSync(new URL("../../infra/railway/watch-paths.json", import.meta.url), "utf8"),
  );
  const patterns = watchConfig.services["product-telemetry-api"];
  assert.ok(Array.isArray(patterns) && patterns.length > 0);
  assert.ok(patterns.some((pattern) => matchesGlob("services/product-telemetry/src/app.ts", pattern)));
  assert.ok(
    patterns.some((pattern) =>
      matchesGlob("services/product-telemetry/migrations/001_product_telemetry.sql", pattern),
    ),
  );
  assert.ok(watchConfig.imageOnlyServices.includes("product-telemetry-db"));

  const telemetryMigration = migrationJobs["product-telemetry-api"];
  assert.deepEqual(telemetryMigration, {
    service: "product-telemetry-migrate",
    command: ["node", "dist/migrate-main.js"],
  });

  const telemetrySample = `services:
  product-telemetry-api:
    image: ghcr.io/kasitek-labs/kastek-product-telemetry-api:old
    restart: unless-stopped
    command:
    - node
    - dist/api-main.js
    env_file:
    - path: /opt/kasi/product-telemetry-api.env
      format: raw
    expose:
    - '4190'
    networks:
      ygseeqtvxaf6ddvk7oflalhf: null
networks:
  ygseeqtvxaf6ddvk7oflalhf:
    external: true
`;
  const { raw, service } = applyMigration(
    telemetrySample,
    group.composeServices,
    telemetryMigration,
    "ghcr.io/kasitek-labs/kastek-product-telemetry-api:new",
  );
  assert.equal(service, "product-telemetry-migrate");
  const lines = raw.split("\n");
  const migrateBlock = findServiceBlock(lines, "product-telemetry-migrate");
  assert.ok(migrateBlock);
  const migrateText = lines.slice(migrateBlock.start, migrateBlock.end).join("\n");
  assert.match(migrateText, /image: ghcr\.io\/kasitek-labs\/kastek-product-telemetry-api:new/);
  assert.match(migrateText, /dist\/migrate-main\.js/);
  assert.match(migrateText, /product-telemetry-api\.env/);
  assert.doesNotMatch(migrateText, /expose:/);
});
