import assert from "node:assert/strict";
import test from "node:test";
import {
  AGENTS_SERVICES,
  ENGINE_SERVICES,
  currentServiceImages,
  formatPinnedImage,
  parseArgs,
  readinessIssues,
  resolveGhcrDigest,
  updateServiceCompose,
} from "./deploy-nexus-runtime.mjs";

const SAMPLE_COMPOSE = `services:
  nexus-agents-db:
    image: pgvector/pgvector:pg16
    restart: unless-stopped
  nexus-execution-db:
    image: postgres:17@sha256:97fb53376be3e4fb1a8a61421daa69dcc3bf2fa39bda3259f5245f9a455af1a9
    restart: unless-stopped
  engine:
    image: ghcr.io/kasitek-labs/execution:sha-oldengine
    restart: unless-stopped
  engine-ticker:
    image: curlimages/curl:8.12.1
    restart: unless-stopped
  migrate:
    image: ghcr.io/kasitek-labs/agents:sha-oldagents
    restart: "no"
  api:
    image: ghcr.io/kasitek-labs/agents:sha-oldagents
    restart: unless-stopped
  worker:
    image: ghcr.io/kasitek-labs/agents:sha-oldagents
    restart: unless-stopped
  knowledge-worker:
    image: ghcr.io/kasitek-labs/agents:sha-oldagents
    restart: unless-stopped
volumes:
  kasi_nexus_agents_pg:
    name: kasi_nexus_agents_pg
`;

const DIGEST_A = `sha256:${"a".repeat(64)}`;
const DIGEST_B = `sha256:${"b".repeat(64)}`;

test("parseArgs validates required tags and flags", () => {
  assert.throws(() => parseArgs([]), /At least one of/);
  assert.throws(() => parseArgs(["--agents-tag"]), /requires a value/);
  assert.throws(() => parseArgs(["--agents-tag", "main", "--bogus"]), /Unknown argument/);

  const parsed = parseArgs([
    "--service-uuid",
    "svc-123",
    "--agents-tag",
    "main",
    "--engine-tag",
    "v0.2.0",
    "--health-base-url",
    "https://nexus-agents.kasitek.co.za/",
    "--dry-run",
  ]);
  assert.equal(parsed.serviceUuid, "svc-123");
  assert.equal(parsed.agentsTag, "main");
  assert.equal(parsed.engineTag, "v0.2.0");
  assert.equal(parsed.healthBaseUrl, "https://nexus-agents.kasitek.co.za");
  assert.equal(parsed.dryRun, true);
});

test("formatPinnedImage validates repository, tag, and sha256 digest", () => {
  assert.equal(
    formatPinnedImage("agents", "main", DIGEST_A.toUpperCase()),
    `ghcr.io/kasitek-labs/agents:main@${DIGEST_A}`,
  );
  assert.throws(() => formatPinnedImage("agents/bad", "main", DIGEST_A));
  assert.throws(() => formatPinnedImage("agents", "bad tag", DIGEST_A));
  assert.throws(() => formatPinnedImage("agents", "main", "sha256:short"));
});

test("updateServiceCompose updates agents services only and preserves DBs/ticker/engine", () => {
  const nextAgents = formatPinnedImage("agents", "main", DIGEST_A);
  const { raw, updatedServices } = updateServiceCompose(SAMPLE_COMPOSE, {
    agentsImage: nextAgents,
  });
  assert.deepEqual(updatedServices, AGENTS_SERVICES);
  const images = currentServiceImages(raw);
  for (const name of AGENTS_SERVICES) {
    assert.equal(images.get(name), nextAgents);
  }
  assert.equal(images.get("engine"), "ghcr.io/kasitek-labs/execution:sha-oldengine");
  assert.equal(images.get("nexus-agents-db"), "pgvector/pgvector:pg16");
  assert.equal(images.get("engine-ticker"), "curlimages/curl:8.12.1");
  assert.equal(
    images.get("nexus-execution-db"),
    "postgres:17@sha256:97fb53376be3e4fb1a8a61421daa69dcc3bf2fa39bda3259f5245f9a455af1a9",
  );
});

test("updateServiceCompose updates engine only and both together", () => {
  const nextAgents = formatPinnedImage("agents", "sha-1234", DIGEST_A);
  const nextEngine = formatPinnedImage("execution", "main", DIGEST_B);

  const engineOnly = updateServiceCompose(SAMPLE_COMPOSE, { engineImage: nextEngine });
  assert.deepEqual(engineOnly.updatedServices, ENGINE_SERVICES);
  assert.equal(currentServiceImages(engineOnly.raw).get("engine"), nextEngine);
  assert.equal(
    currentServiceImages(engineOnly.raw).get("api"),
    "ghcr.io/kasitek-labs/agents:sha-oldagents",
  );

  const both = updateServiceCompose(SAMPLE_COMPOSE, {
    agentsImage: nextAgents,
    engineImage: nextEngine,
  });
  assert.deepEqual(both.updatedServices, [...AGENTS_SERVICES, ...ENGINE_SERVICES]);
  const images = currentServiceImages(both.raw);
  assert.equal(images.get("api"), nextAgents);
  assert.equal(images.get("engine"), nextEngine);
  assert.equal(images.get("engine-ticker"), "curlimages/curl:8.12.1");
});

test("resolveGhcrDigest fetches anonymous pull token and reads docker-content-digest", async () => {
  const calls = [];
  const fakeFetch = async (url, init = {}) => {
    calls.push({ url, method: init.method || "GET", headers: init.headers });
    if (url.includes("/token?")) {
      return new Response(JSON.stringify({ token: "tok-test" }), { status: 200 });
    }
    return new Response(null, {
      status: 200,
      headers: { "docker-content-digest": DIGEST_B },
    });
  };
  const digest = await resolveGhcrDigest("execution", "main", fakeFetch);
  assert.equal(digest, DIGEST_B);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].method, "HEAD");
  assert.equal(calls[1].headers.Authorization, "Bearer tok-test");
});

test("readinessIssues checks fresh timestamps, running status, and image match", () => {
  const now = Date.parse("2026-12-27T10:00:00Z");
  const expectedImage = `ghcr.io/kasitek-labs/agents:main@${DIGEST_A}`;
  const healthy = {
    status: "running:healthy",
    applications: [
      {
        name: "api",
        status: "running:healthy",
        image: expectedImage,
        updated_at: "2026-12-27 10:00:05",
        last_online_at: "2026-12-27 10:00:05",
      },
    ],
  };
  assert.deepEqual(readinessIssues(healthy, [["api", expectedImage]], now), []);

  const stale = {
    status: "running:healthy",
    applications: [
      {
        name: "api",
        status: "running:healthy",
        image: "ghcr.io/kasitek-labs/agents:old",
        updated_at: "2026-12-27 09:50:00",
        last_online_at: "2026-12-27 09:50:00",
      },
    ],
  };
  assert.equal(readinessIssues(stale, [["api", expectedImage]], now).length, 1);
});
