// node --test scripts/test_firmware_api.mjs
// The firmware API: public index, required tool name, streamed and counted
// downloads, and the admin stats query, against a real SQLite database with
// the D1 schema.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { handleIndex, handleDownload, resolvePart, parseDownloadPath } from '../analytics/firmware-download.js';
import {
  verifyDownloadKey,
  touchKeyUsage,
  handleKeyRequest,
  handleAdminListKeys,
  handleAdminKeyAction,
  handleAdminFirmwareAnalytics,
  handleAdminGetSettings,
  handleAdminUpdateSettings,
} from '../analytics/firmware-keys.js';

const python = process.platform === 'win32' ? 'python' : 'python3';
const dir = fs.mkdtempSync('firmware-source-');
execFileSync(python, ['scripts/build_firmware_index.py', '--out', dir + '/api-source.json', '--c5mk-out', dir + '/c5mk-api-source.json']);
const source = JSON.parse(fs.readFileSync(dir + '/api-source.json', 'utf8'));
const c5mkSource = JSON.parse(fs.readFileSync(dir + '/c5mk-api-source.json', 'utf8'));
fs.rmSync(dir, { recursive: true });

function database() {
  const db = new DatabaseSync(':memory:');
  db.exec(fs.readFileSync('analytics/schema.sql', 'utf8'));
  for (const file of fs.readdirSync('analytics').filter(f => /^migration_.*\.sql$/.test(f))) {
    try { db.exec(fs.readFileSync('analytics/' + file, 'utf8')); } catch (_) { /* already in schema */ }
  }
  // Minimal D1 binding over node:sqlite.
  const binding = {
    prepare(sql) {
      return { bind(...args) {
        return { run: async () => db.prepare(sql).run(...args),
                 first: async () => db.prepare(sql).get(...args) || null,
                 all: async () => ({ results: db.prepare(sql).all(...args) }) };
      }, first: async () => db.prepare(sql).get() || null,
         all: async () => ({ results: db.prepare(sql).all() }) };
    }
  };
  return { db, binding };
}

// Serve site files from the working tree, recording what the Worker asked for.
const fetched = [];
const fetchFile = async url => {
  fetched.push(url);
  const local = '.' + new URL(url).pathname;
  if (!fs.existsSync(local)) return new Response('missing', { status: 404 });
  return new Response(fs.readFileSync(local), { headers: { 'Content-Length': String(fs.statSync(local).size) } });
};
const deps = { loadSource: async () => source, fetchFile, hashIP: async ip => ip ? 'h-' + ip : null, corsHeaders: {} };
const ORIGIN = 'https://dl.example';
const request = (path, headers = {}, method = 'GET') => new Request(ORIGIN + path, { method, headers });
const rows = db => db.prepare('SELECT event_name, board, version, ip_hash, event_data FROM analytics_events')
  .all().map(r => ({ ...r }));
const aioSource = () => source.versions['v1.9.0'].boards.fpvgateaio;

test('source lists every part with offsets, hashes and the site path', () => {
  assert.equal(source.schema, 1);
  assert.equal(source.latest, 'v1.9.0');
  const aio = aioSource();
  assert.equal(aio.chip, 'esp32s3');
  assert.deepEqual(aio.parts.map(p => [p.file, p.offset_hex]), [
    ['bootloader.bin', '0x0'], ['partitions.bin', '0x8000'], ['boot_app0.bin', '0xe000'],
    ['firmware.bin', '0x10000'], ['littlefs.bin', '0x410000']]);
  for (const part of aio.parts) {
    assert.match(part.sha256, /^[0-9a-f]{64}$/);
    assert.equal(fs.statSync('.' + part.path).size, part.size, part.path);
  }
  assert.equal(source.versions['v1.8.4'].boards.xiaos3plus.parts.at(-1).offset, 0x610000);
});

test('the public index only offers counted URLs on the Worker host', async () => {
  const response = await handleIndex(request('/firmware'), deps);
  assert.equal(response.status, 200);
  const index = await response.json();
  assert.doesNotMatch(JSON.stringify(index), /"path"|fpvgate\.xyz\/firmware\/[^"]*\.bin/);
  const parts = index.versions['v1.9.0'].boards.fpvgateaio.parts;
  assert.deepEqual(parts.map(p => p.url),
    ['bootloader.bin', 'partitions.bin', 'boot_app0.bin', 'firmware.bin', 'littlefs.bin']
      .map(f => `${ORIGIN}/dl/v1.9.0/fpvgateaio/${f}`));
  assert.equal(parts[3].sha256, aioSource().parts[3].sha256);
});

test('firmware.bin is streamed by the Worker and counted once with the tool', async () => {
  const { db, binding } = database();
  const waits = [];
  const response = await handleDownload(
    request('/dl/v1.9.0/fpvgateaio/firmware.bin?src=RotorHazard&cv=1.2.0', { 'CF-Connecting-IP': '1.2.3.4' }),
    { DB: binding }, { waitUntil: p => waits.push(p) }, deps);
  await Promise.all(waits);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Location'), null);
  const body = Buffer.from(await response.arrayBuffer());
  assert.ok(body.equals(fs.readFileSync('./firmware/v1.9.0/FPVGateAIO/firmware.bin')));
  assert.equal(response.headers.get('X-Firmware-SHA256'), aioSource().parts[3].sha256);
  assert.equal(fetched.at(-1), 'https://fpvgate.xyz/firmware/v1.9.0/FPVGateAIO/firmware.bin');
  assert.deepEqual(rows(db), [{ event_name: 'firmware_download', board: 'fpvgateaio', version: 'v1.9.0',
    ip_hash: 'h-1.2.3.4', event_data: '{"source":"rotorhazard","client_version":"1.2.0"}' }]);
});

test('downloads without a valid tool name are refused and not counted', async () => {
  const { db, binding } = database();
  const before = fetched.length;
  for (const query of ['', '?src=', '?src=%3Cscript%3E', '?src=' + 'a'.repeat(33), '?cv=1.0']) {
    const response = await handleDownload(request('/dl/v1.9.0/fpvgateaio/firmware.bin' + query),
      { DB: binding }, null, deps);
    assert.equal(response.status, 400, query);
    assert.match((await response.json()).error, /src=/);
  }
  assert.equal(fetched.length, before);
  assert.equal(rows(db).length, 0);
});

test('other parts and HEAD requests are served without counting', async () => {
  const { db, binding } = database();
  for (const [path, method] of [['/dl/v1.9.0/fpvgateaio/bootloader.bin', 'GET'],
                                ['/dl/v1.9.0/fpvgateaio/boot_app0.bin', 'GET'],
                                ['/dl/v1.9.0/fpvgateaio/firmware.bin', 'HEAD']]) {
    const response = await handleDownload(request(path + '?src=rotorhazard', {}, method), { DB: binding }, null, deps);
    assert.equal(response.status, 200, path);
  }
  assert.equal(fetched.at(-2), 'https://fpvgate.xyz/firmware/v1.9.0/boot_app0.bin');
  assert.equal(rows(db).length, 0);
});

test('unknown files are refused and never counted or fetched', async () => {
  const { db, binding } = database();
  const before = fetched.length;
  for (const path of ['/dl/v9.9.9/fpvgateaio/firmware.bin', '/dl/v1.9.0/fpvgatesolo/firmware.bin',
                      '/dl/v1.9.0/fpvgateaio/secret.bin', '/dl/v1.9.0/__proto__/firmware.bin',
                      '/dl/v1.9.0/fpvgateaio', '/dl/%E0%A4%A/x/y']) {
    const response = await handleDownload(request(path + '?src=rotorhazard'), { DB: binding }, null, deps);
    assert.equal(response.status, 404, path);
  }
  assert.equal(fetched.length, before);
  assert.equal(rows(db).length, 0);
  const evil = { versions: { v1: { boards: { b: { parts: [{ file: 'x.bin', path: 'https://evil.example/x.bin' }] } } } } };
  assert.equal(resolvePart(evil, parseDownloadPath('/dl/v1/b/x.bin')), null);
});

test('a failed insert still serves the file; a missing source or file is an error, not a download', async () => {
  const url = '/dl/v1.9.0/fpvgateaio/firmware.bin?src=rotorhazard';
  const broken = { prepare: () => ({ bind: () => ({ run: async () => { throw new Error('D1 down'); } }) }) };
  const quiet = console.error; console.error = () => {};
  const ok = await handleDownload(request(url), { DB: broken }, null, deps);
  console.error = quiet;
  assert.equal(ok.status, 200);
  const offline = { ...deps, loadSource: async () => { throw new Error('offline'); } };
  assert.equal((await handleDownload(request(url), {}, null, offline)).status, 503);
  assert.equal((await handleIndex(request('/firmware'), offline)).status, 503);
  const { db, binding } = database();
  const gone = { ...deps, fetchFile: async () => new Response('', { status: 404 }) };
  assert.equal((await handleDownload(request(url), { DB: binding }, null, gone)).status, 502);
  assert.equal(rows(db).length, 0);
});

test('admin stats split downloads and reported outcomes by tool', async () => {
  const { db, binding } = database();
  const worker = fs.readFileSync('analytics/worker.js', 'utf8').replace(/\r\n/g, '\n');
  const fn = worker.slice(worker.indexOf('async function getFirmwareApiStats'));
  const getFirmwareApiStats = new Function(fn.slice(0, fn.indexOf('\n}\n') + 2) + '\nreturn getFirmwareApiStats;')();
  const add = db.prepare('INSERT INTO analytics_events(event_name, board, version, ip_hash, timestamp, event_data) VALUES (?,?,?,?,?,?)');
  const now = new Date().toISOString();
  add.run('firmware_download', 'fpvgateaio', 'v1.9.0', 'a', now, '{"source":"rotorhazard"}');
  add.run('firmware_download', 'esp32s3', 'v1.9.0', 'b', now, '{"source":"rotorhazard"}');
  add.run('api_flash_complete', 'fpvgateaio', 'v1.9.0', 'a', now, '{"source":"rotorhazard"}');
  add.run('firmware_download', 'esp32s3', 'v1.8.4', 'c', now, null);
  add.run('flash_complete', 'fpvgateaio', 'v1.9.0', 'd', now, null);
  add.run('firmware_download', 'esp32s3', 'v1.8.4', 'e', '2020-01-01T00:00:00Z', null);
  const stats = await getFirmwareApiStats(binding, 30);
  assert.deepEqual(stats.by_source.map(r => ({ ...r })), [
    { source: 'rotorhazard', downloads: 2, started: 0, completed: 1, failed: 0, users: 2 },
    { source: 'unknown', downloads: 1, started: 0, completed: 0, failed: 0, users: 1 }]);
  assert.deepEqual(stats.by_version.map(r => ({ ...r })), [{ version: 'v1.9.0', count: 2 }, { version: 'v1.8.4', count: 1 }]);
  assert.equal((await getFirmwareApiStats(binding, null)).by_source[1].downloads, 2);
});

test('c5mk index and counted downloads expose c5mkaio, c5zero and xiaoc5', async () => {
  assert.equal(c5mkSource.schema, 1);
  assert.equal(c5mkSource.latest, 'v1.3.0');
  const boards = c5mkSource.versions['v1.3.0'].boards;
  assert.deepEqual(Object.keys(boards).sort(), ['c5mkaio', 'c5zero', 'xiaoc5']);
  assert.equal(boards.c5zero.chip, 'esp32c5');
  assert.deepEqual(boards.c5zero.parts.map(p => [p.file, p.offset_hex]), [
    ['bootloader.bin', '0x2000'], ['partitions.bin', '0x8000'],
    ['ota_data_initial.bin', '0xf000'], ['firmware.bin', '0x20000']]);

  const c5Deps = { ...deps, loadSource: async () => c5mkSource, dlPrefix: '/dl/c5mk' };
  const idxResp = await handleIndex(request('/firmware/c5mk'), c5Deps);
  assert.equal(idxResp.status, 200);
  const idx = await idxResp.json();
  assert.doesNotMatch(JSON.stringify(idx), /"path"|fpvgate\.xyz\/firmware\/c5\/[^"]*\.bin/);
  assert.equal(idx.download, `${ORIGIN}/dl/c5mk/<version>/<board>/<file>?src=<your tool>`);
  assert.equal(idx.versions['v1.3.0'].boards.c5zero.parts[3].url,
    `${ORIGIN}/dl/c5mk/v1.3.0/c5zero/firmware.bin`);

  const { db, binding } = database();
  const waits = [];
  const dlResp = await handleDownload(
    request('/dl/c5mk/v1.3.0/c5zero/firmware.bin?src=c5mk-android&cv=1.0.0', { 'CF-Connecting-IP': '5.6.7.8' }),
    { DB: binding }, { waitUntil: p => waits.push(p) }, c5Deps);
  await Promise.all(waits);
  assert.equal(dlResp.status, 200);
  assert.equal(dlResp.headers.get('X-Firmware-SHA256'), boards.c5zero.parts[3].sha256);
  const body = Buffer.from(await dlResp.arrayBuffer());
  assert.ok(body.equals(fs.readFileSync('./firmware/c5/c5mk-v1.3.0/mk-zero/firmware.bin')));
  assert.deepEqual(rows(db), [{ event_name: 'firmware_download', board: 'c5zero', version: 'v1.3.0',
    ip_hash: 'h-5.6.7.8', event_data: '{"source":"c5mk-android","client_version":"1.0.0"}' }]);

  const badResp = await handleDownload(request('/dl/c5mk/v1.3.0/c5zero/firmware.bin'),
    { DB: binding }, null, c5Deps);
  assert.equal(badResp.status, 400);
});

test('developer API key lifecycle: exempt gate-ota, request, approve+email, enforce, revoke', async () => {
  const { db, binding } = database();
  const env = { DB: binding, RESEND_API_KEY: 're_test_key' };
  const keyDeps = {
    ...deps,
    loadSource: async () => c5mkSource,
    dlPrefix: '/dl/c5mk',
    verifyKey: (src, key) => verifyDownloadKey(env, src, key),
    touchKey: (keyId) => touchKeyUsage(env, keyId),
  };

  // 1. gate-ota stays exempt without a key
  const otaResp = await handleDownload(
    request('/dl/v1.9.0/fpvgateaio/firmware.bin?src=gate-ota'),
    env, null, { ...deps, verifyKey: (src, key) => verifyDownloadKey(env, src, key) });
  assert.equal(otaResp.status, 200);

  // 2. Third-party tool without key gets 401
  const noKey = await handleDownload(
    request('/dl/c5mk/v1.3.0/c5zero/firmware.bin?src=c5mk-android'),
    env, null, keyDeps);
  assert.equal(noKey.status, 401);

  // 3. Developer submits public request
  const reqBody = {
    src: 'c5mk-android',
    project_name: 'C5MK Android',
    email: 'mathieu@example.com',
    project_url: 'https://github.com/example/c5mk-android',
    notes: 'Unofficial Android companion app',
  };
  const submit = await handleKeyRequest(
    new Request(ORIGIN + '/firmware/keys/request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '9.8.7.6' },
      body: JSON.stringify(reqBody),
    }),
    env, null, { hashIP: deps.hashIP, corsHeaders: {}, fetchImpl: async () => new Response('ok') });
  assert.equal(submit.status, 201);

  // Duplicate pending request is rejected with 409
  const dup = await handleKeyRequest(
    new Request(ORIGIN + '/firmware/keys/request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(reqBody),
    }),
    env, null, { hashIP: deps.hashIP, corsHeaders: {}, fetchImpl: async () => new Response('ok') });
  assert.equal(dup.status, 409);

  // 4. Admin lists pending requests and approves (mocking Resend email)
  const listed = await (await handleAdminListKeys(env, { corsHeaders: {} })).json();
  assert.equal(listed.keys.length, 1);
  assert.equal(listed.keys[0].status, 'pending');
  const keyId = listed.keys[0].id;

  const sentEmails = [];
  const approveResp = await handleAdminKeyAction(
    String(keyId), 'approve',
    new Request(ORIGIN + `/admin/firmware-keys/${keyId}/approve`, { method: 'POST', body: '{}' }),
    env,
    {
      corsHeaders: {},
      fetchImpl: async (url, opts) => {
        sentEmails.push({ url, body: JSON.parse(opts.body) });
        return new Response(JSON.stringify({ id: 'email_123' }), { status: 200 });
      },
    });
  assert.equal(approveResp.status, 200);
  const approved = await approveResp.json();
  assert.match(approved.key, /^fgk_[0-9a-f]{48}$/);
  assert.equal(approved.emailed, true);
  assert.equal(sentEmails.length, 1);
  assert.equal(sentEmails[0].body.to, 'mathieu@example.com');
  assert.ok(sentEmails[0].body.html.includes(approved.key));

  // 5. Download with ?key= succeeds and updates last_used_at
  const okQuery = await handleDownload(
    request(`/dl/c5mk/v1.3.0/c5zero/firmware.bin?src=c5mk-android&key=${approved.key}`),
    env, null, keyDeps);
  assert.equal(okQuery.status, 200);

  // 6. Download with X-API-Key header also succeeds
  const okHeader = await handleDownload(
    request('/dl/c5mk/v1.3.0/c5zero/bootloader.bin?src=c5mk-android', { 'X-API-Key': approved.key }),
    env, null, keyDeps);
  assert.equal(okHeader.status, 200);

  // 7. Key cannot be used with a different src
  const wrongSrc = await handleDownload(
    request(`/dl/c5mk/v1.3.0/c5zero/firmware.bin?src=other-tool&key=${approved.key}`),
    env, null, keyDeps);
  assert.equal(wrongSrc.status, 403);

  const usedRow = db.prepare('SELECT last_used_at FROM firmware_api_keys WHERE id = ?').get(keyId);
  assert.ok(usedRow.last_used_at);

  // 8. Revoking immediately blocks downloads
  const revResp = await handleAdminKeyAction(
    String(keyId), 'revoke',
    new Request(ORIGIN + `/admin/firmware-keys/${keyId}/revoke`, { method: 'POST' }),
    env, { corsHeaders: {} });
  assert.equal(revResp.status, 200);
  const blocked = await handleDownload(
    request(`/dl/c5mk/v1.3.0/c5zero/firmware.bin?src=c5mk-android&key=${approved.key}`),
    env, null, keyDeps);
  assert.equal(blocked.status, 403);

  // 9. Admin analytics endpoint returns real breakdowns across S3 + C5MK
  const analyticsResp = await handleAdminFirmwareAnalytics(
    request('/admin/firmware-api/analytics?days=30'), env, { corsHeaders: {} });
  assert.equal(analyticsResp.status, 200);
  const analytics = await analyticsResp.json();
  assert.equal(analytics.summary.downloads, 2); // gate-ota + c5mk-android firmware.bin
  assert.equal(analytics.summary.revoked_keys, 1);
  assert.equal(analytics.by_board.find(b => b.board === 'c5zero').target, 'c5mk');
  assert.equal(analytics.by_board.find(b => b.board === 'fpvgateaio').target, 's3');
  assert.ok(analytics.daily.length >= 1);
  assert.ok(analytics.recent.length >= 2);
});

test('auto_approve and email_enabled toggles control automatic approval and Resend emails', async () => {
  const { binding } = database();
  const env = { DB: binding, RESEND_API_KEY: 're_test_key' };

  // Defaults: auto_approve=false, email_enabled=true
  const def = await (await handleAdminGetSettings(env, { corsHeaders: {} })).json();
  assert.deepEqual(def, { auto_approve: false, email_enabled: true });

  // Enable auto_approve
  const upd = await (await handleAdminUpdateSettings(
    new Request(ORIGIN + '/admin/firmware-api/settings', {
      method: 'POST', body: JSON.stringify({ auto_approve: true, email_enabled: true }),
    }),
    env, { corsHeaders: {} })).json();
  assert.equal(upd.auto_approve, true);
  assert.equal(upd.email_enabled, true);

  // Incoming request is auto-approved and emailed immediately (without exposing raw key in HTTP body)
  const sent = [];
  const autoResp = await handleKeyRequest(
    new Request(ORIGIN + '/firmware/keys/request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ src: 'auto-tool', project_name: 'Auto Tool', email: 'dev@example.com' }),
    }),
    env, null, {
      hashIP: deps.hashIP,
      corsHeaders: {},
      fetchImpl: async (url, opts) => {
        if (String(url).includes('resend')) sent.push(JSON.parse(opts.body));
        return new Response(JSON.stringify({ id: 'em_auto' }), { status: 200 });
      },
    });
  assert.equal(autoResp.status, 201);
  const autoData = await autoResp.json();
  assert.equal(autoData.status, 'active');
  assert.equal(autoData.emailed, true);
  assert.equal(autoData.key, undefined);
  assert.equal(sent.length, 1);

  // Disable Resend Email: auto_approve falls back to pending so developer isn't locked out
  await handleAdminUpdateSettings(
    new Request(ORIGIN + '/admin/firmware-api/settings', {
      method: 'POST', body: JSON.stringify({ auto_approve: true, email_enabled: false }),
    }),
    env, { corsHeaders: {} });
  const fallbackResp = await handleKeyRequest(
    new Request(ORIGIN + '/firmware/keys/request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ src: 'no-email-tool', project_name: 'No Email Tool', email: 'dev2@example.com' }),
    }),
    env, null, { hashIP: deps.hashIP, corsHeaders: {}, fetchImpl: async () => new Response('ok') });
  assert.equal((await fallbackResp.json()).status, 'pending');
});

test('revoked keys can be archived/unarchived and Discord webhook tags user ID', async () => {
  const { binding } = database();
  const env = {
    DB: binding,
    DISCORD_WEBHOOK_URL: 'https://discord.com/api/webhooks/123456789012345678/test-token',
    DISCORD_MENTION_USER_ID: '123456789012345678',
  };

  const discordCalls = [];
  const reqResp = await handleKeyRequest(
    new Request(ORIGIN + '/firmware/keys/request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ src: 'tag-test', project_name: 'Tag Test', email: 'tag@example.com' }),
    }),
    env, null, {
      hashIP: deps.hashIP,
      corsHeaders: {},
      fetchImpl: async (url, opts) => {
        discordCalls.push({ url, body: JSON.parse(opts.body) });
        return new Response(null, { status: 204 });
      },
    });
  assert.equal(reqResp.status, 201);
  assert.equal(discordCalls.length, 1);
  assert.equal(discordCalls[0].body.content, '<@123456789012345678>');
  assert.deepEqual(discordCalls[0].body.allowed_mentions, { parse: [], users: ['123456789012345678'] });
  assert.equal(discordCalls[0].body.embeds[0].title, 'New Firmware API Key Request');

  const list1 = await (await handleAdminListKeys(env, { corsHeaders: {} })).json();
  const id = list1.keys[0].id;
  // Cannot archive pending key
  const badArch = await handleAdminKeyAction(String(id), 'archive', new Request(ORIGIN + '/x', { method: 'POST' }), env, { corsHeaders: {} });
  assert.equal(badArch.status, 409);

  // Revoke then archive
  await handleAdminKeyAction(String(id), 'revoke', new Request(ORIGIN + '/x', { method: 'POST' }), env, { corsHeaders: {} });
  const arch = await handleAdminKeyAction(String(id), 'archive', new Request(ORIGIN + '/x', { method: 'POST' }), env, { corsHeaders: {} });
  assert.equal(arch.status, 200);

  const mainList = await (await handleAdminListKeys(env, { corsHeaders: {}, showArchived: false })).json();
  assert.equal(mainList.keys.length, 0);
  assert.equal(mainList.archived_count, 1);

  const archList = await (await handleAdminListKeys(env, { corsHeaders: {}, showArchived: true })).json();
  assert.equal(archList.keys.length, 1);

  // Unarchive restores to main list
  await handleAdminKeyAction(String(id), 'unarchive', new Request(ORIGIN + '/x', { method: 'POST' }), env, { corsHeaders: {} });
  const restored = await (await handleAdminListKeys(env, { corsHeaders: {}, showArchived: false })).json();
  assert.equal(restored.keys.length, 1);
  assert.equal(restored.archived_count, 0);
});
