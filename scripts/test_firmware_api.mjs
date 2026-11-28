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

const python = process.platform === 'win32' ? 'python' : 'python3';
const dir = fs.mkdtempSync('firmware-source-');
execFileSync(python, ['scripts/build_firmware_index.py', '--out', dir + '/api-source.json']);
const source = JSON.parse(fs.readFileSync(dir + '/api-source.json', 'utf8'));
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
                 all: async () => ({ results: db.prepare(sql).all(...args) }) };
      } };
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
  const worker = fs.readFileSync('analytics/worker.js', 'utf8');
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
