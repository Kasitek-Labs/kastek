import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { matchesGlob } from 'node:path';

const matrix = JSON.parse(await readFile(new URL('../infra/railway/watch-paths.json', import.meta.url), 'utf8'));
const services = Object.keys(matrix.services).sort();
const nodeServices = services.filter(name => name !== 'otel-collector');
const selected = file => services.filter(name => matrix.services[name].some(pattern => matchesGlob('/' + file, pattern)));
const expect = (file, names) => assert.deepEqual(selected(file), [...names].sort(), file);
assert.equal(matrix.schemaVersion, 1);
assert.equal(services.length, 9);
assert.equal(matrix.imageOnlyServices.length, 5);
for (const patterns of Object.values(matrix.services)) {
  assert.ok(patterns.length > 0);
  assert.ok(patterns.every(pattern => pattern.startsWith('/') && !pattern.includes('VERSION')));
}
expect('products/growth/database/prisma/migrations/example/migration.sql', ['growth-api', 'growth-analytics-worker']);
expect('products/agency/api/src/server.ts', ['agency-api', 'agency-analytics-worker']);
expect('services/analytics/src/server.ts', ['analytics-api', 'analytics-worker']);
expect('services/operations/src/server.ts', ['operations-api', 'operations-worker']);
expect('pnpm-lock.yaml', nodeServices);
expect('infra/backend/Dockerfile', nodeServices);
expect('infra/observability/otel-collector/config.production.template.yaml', ['otel-collector']);
for (const file of ['VERSION', 'AGENTS.md', 'docs/operations/hosting-cutover.md',
  'products/growth/docs/features/README.md', 'products/growth/web/src/app/page.tsx',
  'infra/identity-ory/README.md', 'infra/observability/otel-collector/compose.yaml', 'infra/railway/watch-paths.json']) expect(file, []);
console.log('Railway watch-path matrix passed: 10 Git services, 5 image-only services, runtime/shared inputs and excluded changes.');
