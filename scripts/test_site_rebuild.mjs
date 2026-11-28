// node --test scripts/test_site_rebuild.mjs
// Product edits in the admin portal start the site deploy workflow; nothing
// else does, and a failed trigger never affects the admin request.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { changesCatalogue, rebuildSiteAfter, WORKFLOW_URL } from '../store/site-rebuild.js';

const req = (method, path) => new Request('https://store.example' + path, { method });
const ok = new Response('{}', { status: 200 });

function github(status = 204) {
  const calls = [];
  const fetcher = async (url, init) => { calls.push({ url, init }); return new Response(null, { status }); };
  return { calls, fetcher };
}

test('only successful product writes count as catalogue changes', () => {
  for (const [method, path] of [['POST', '/api/inventory'], ['PUT', '/api/inventory/gate-v3'],
      ['DELETE', '/api/inventory/gate-v3'], ['POST', '/api/inventory/gate-v3/images'],
      ['DELETE', '/api/inventory/gate-v3/images/2'], ['POST', '/api/inventory/gate-v3/images/reorder'],
      ['POST', '/api/inventory/gate-v3/archive']]) {
    assert.equal(changesCatalogue(req(method, path), ok), true, `${method} ${path}`);
  }
  for (const [method, path] of [['GET', '/api/inventory'], ['GET', '/api/inventory/gate-v3/log'],
      ['POST', '/api/orders/distributor'], ['PUT', '/api/orders/12'], ['POST', '/checkout'],
      ['POST', '/api/inventoryx']]) {
    assert.equal(changesCatalogue(req(method, path), ok), false, `${method} ${path}`);
  }
  assert.equal(changesCatalogue(req('PUT', '/api/inventory/x'), new Response('', { status: 401 })), false);
  assert.equal(changesCatalogue(req('PUT', '/api/inventory/x'), new Response('', { status: 404 })), false);
});

test('a product edit dispatches the deploy workflow on main', async () => {
  const { calls, fetcher } = github();
  const waits = [];
  rebuildSiteAfter(req('PUT', '/api/inventory/gate-v3'), ok, { GITHUB_DEPLOY_TOKEN: 'tok' },
    { waitUntil: p => waits.push(p) }, fetcher);
  assert.equal(await waits[0], true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, WORKFLOW_URL);
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.headers.Authorization, 'Bearer tok');
  assert.deepEqual(JSON.parse(calls[0].init.body), { ref: 'main' });
});

test('reads, failed edits and a missing token trigger nothing', async () => {
  const { calls, fetcher } = github();
  rebuildSiteAfter(req('GET', '/api/inventory'), ok, { GITHUB_DEPLOY_TOKEN: 'tok' }, null, fetcher);
  rebuildSiteAfter(req('PUT', '/api/inventory/x'), new Response('', { status: 500 }), { GITHUB_DEPLOY_TOKEN: 'tok' }, null, fetcher);
  assert.equal(await rebuildSiteAfter(req('PUT', '/api/inventory/x'), ok, {}, null, fetcher), false);
  assert.equal(calls.length, 0);
});

test('GitHub errors are logged, never thrown', async () => {
  const quiet = console.error; const logged = []; console.error = (...a) => logged.push(a);
  try {
    assert.equal(await rebuildSiteAfter(req('POST', '/api/inventory'), ok, { GITHUB_DEPLOY_TOKEN: 'tok' }, null,
      github(403).fetcher), false);
    assert.equal(await rebuildSiteAfter(req('POST', '/api/inventory'), ok, { GITHUB_DEPLOY_TOKEN: 'tok' }, null,
      async () => { throw new Error('network'); }), false);
  } finally { console.error = quiet; }
  assert.equal(logged.length, 2);
});
