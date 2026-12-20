import test from 'node:test';
import assert from 'node:assert/strict';
import type pg from 'pg';
import {buildApp} from '../src/app.js';
import {readConfig} from '../src/config.js';
import {registerMarketingUnavailableRoutes} from '../src/controllers/marketing-unavailable.js';

test('Agency marketing endpoints fail closed with 501 capability_unavailable and zero database access', async () => {
  let queries = 0;
  const pool = {
    query: () => {
      queries += 1;
      throw new Error('Agency marketing unavailable routes must not access PostgreSQL');
    },
  } as unknown as pg.Pool;
  const config = readConfig({TENANT_DATABASE_URL: 'postgres://unused', LOG_LEVEL: 'silent'});
  const app = await buildApp({config, pool}, [registerMarketingUnavailableRoutes]);
  try {
    const cases = [
      ['GET', '/api/marketing'],
      ['GET', '/api/marketing/campaigns'],
      ['POST', '/api/marketing/campaigns'],
      ['PATCH', '/api/marketing/campaigns/camp_1'],
      ['PUT', '/api/marketing/contacts/contact_1'],
      ['DELETE', '/api/marketing/campaigns/camp_1'],
      ['POST', '/api/marketing/occurrences/occ_1/dispatch'],
    ] as const;
    for (const [method, url] of cases) {
      const response = await app.inject({method, url});
      assert.equal(response.statusCode, 501, `${method} ${url}: ${response.body}`);
      assert.deepEqual(response.json(), {
        error: 'Agency marketing is not available in this product yet.',
        code: 'capability_unavailable',
      });
    }
    assert.equal(queries, 0);
  } finally {
    await app.close();
  }
});
