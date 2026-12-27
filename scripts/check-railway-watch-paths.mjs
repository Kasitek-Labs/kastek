import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { matchesGlob } from 'node:path';

const matrix = JSON.parse(await readFile(new URL('../infra/railway/watch-paths.json', import.meta.url), 'utf8'));
const services = Object.keys(matrix.services).sort();
const nodeServices = services.filter(name => !['restate', 'otel-collector'].includes(name));
const sharedNodeServices = nodeServices.filter(name => !name.startsWith('spectra-'));
const selected = file => services.filter(name => matrix.services[name].some(pattern => matchesGlob('/' + file, pattern)));
const expect = (file, names) => assert.deepEqual(selected(file), [...names].sort(), file);
assert.equal(matrix.schemaVersion, 1);
assert.equal(services.length, 17);
assert.equal(matrix.imageOnlyServices.length, 9);
for (const patterns of Object.values(matrix.services)) {
  assert.ok(patterns.length > 0);
  assert.ok(patterns.every(pattern => pattern.startsWith('/') && !pattern.includes('VERSION')));
}
expect('products/growth/api/src/operations/mcp.ts', ['growth-api', 'growth-analytics-worker']);
expect('products/growth/api/sql/20261102190000_content_agent_workflows.sql', ['growth-api', 'growth-analytics-worker']);
expect('products/growth/database/prisma/migrations/example/migration.sql', ['growth-api', 'growth-analytics-worker']);
expect('products/agents/api/src/composition/server.ts', ['agents-api', 'agents-worker']);
expect('products/agents/api/schema/001_platform.sql', ['agents-api', 'agents-worker']);
expect('products/spectra/api/src/composition/server.ts', ['spectra-api', 'spectra-worker']);
expect('products/spectra/api/schema/001_init.sql', ['spectra-api', 'spectra-worker']);
expect('products/spectra/worker/src/index.ts', ['spectra-worker']);
expect('products/spectra/vendor/kasitek-evals-host-0.2.0.tgz', ['spectra-api', 'spectra-worker']);
expect('products/spectra/web/src/App.tsx', ['spectra-web']);
expect('products/spectra/web/hosting/default.conf.template', ['spectra-web']);
expect('products/cloud/api/src/composition/server.ts', ['cloud-api']);
expect('products/cloud/api/schema/001_init.sql', ['cloud-api']);
expect('products/cloud/api/Dockerfile', ['cloud-api']);
expect('products/cloud/api/tests/app.test.ts', []);
expect('products/agency/api/src/server.ts', ['agency-api', 'agency-analytics-worker']);
expect('services/analytics/src/server.ts', ['analytics-api', 'analytics-worker']);
expect('services/analytics/metrics/domains/agents/runtime.yaml', ['analytics-api', 'analytics-worker']);
expect('services/operations/src/server.ts', ['operations-api', 'operations-worker']);
expect('packages/contracts/src/growth-operations.ts', sharedNodeServices);
expect('pnpm-lock.yaml', nodeServices);
expect(
  'infra/backend/Dockerfile',
  sharedNodeServices.filter(name => !name.startsWith('agents-') && name !== 'cloud-api'),
);
expect('.dockerignore', ['agents-api', 'agents-worker', 'cloud-api', 'spectra-api', 'spectra-worker', 'spectra-web']);
expect('infra/agents-runtime/production/restate.toml', ['restate']);
expect('infra/observability/otel-collector/config.production.template.yaml', ['otel-collector']);
for (const file of ['VERSION', 'AGENTS.md', 'docs/operations/hosting-cutover.md',
  'products/growth/docs/features/README.md', 'products/growth/web/src/app/page.tsx',
  'products/growth/api/tests/growth-mcp-2026.test.ts', 'products/agents/api/test/product-capabilities.test.ts',
  'infra/identity-ory/README.md', 'infra/observability/otel-collector/compose.yaml', 'infra/railway/watch-paths.json']) expect(file, []);
console.log('Railway watch-path matrix passed: 17 Git services, 9 image-only services, runtime/shared inputs and excluded changes.');
