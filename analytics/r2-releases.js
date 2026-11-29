import { fetchSource } from './firmware-download.js';

const ROOT = 'releases/';
const VERSION = /^v\d+\.\d+\.\d+$/;
const BOARD = /^[a-z0-9]+$/;
const PARTS = ['bootloader.bin', 'partitions.bin', 'firmware.bin', 'littlefs.bin'];
let cache;

function compareVersion(left, right) {
  const a = left.slice(1).split('.').map(Number);
  const b = right.slice(1).split('.').map(Number);
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}

export async function loadR2Release(bucket, version) {
  if (!VERSION.test(version)) return null;
  const prefix = ROOT + version + '/';
  const object = await bucket.get(prefix + 'manifest.json');
  if (!object) return null;
  const manifest = await object.json();
  if (manifest.schema !== 1 || manifest.version !== version || !manifest.boards) {
    throw new Error(`Invalid R2 manifest for ${version}`);
  }
  const expectedParts = new Set(PARTS);
  if (compareVersion(version, 'v1.9.0') >= 0) expectedParts.add('boot_app0.bin');
  const boards = {};
  for (const [board, info] of Object.entries(manifest.boards)) {
    if (!BOARD.test(board) || info.chip !== 'esp32s3' || !Array.isArray(info.parts) ||
        new Set(info.parts.map(part => part.file)).size !== expectedParts.size ||
        info.parts.length !== expectedParts.size) {
      throw new Error(`Invalid R2 board entry for ${version}/${board}`);
    }
    const parts = info.parts.map(({ file, key, size, sha256, offset }) => {
      if (!expectedParts.has(file) || key !== prefix + board + '/' + file ||
          !Number.isSafeInteger(size) || size <= 0 ||
          !Number.isSafeInteger(offset) || offset < 0 || !/^[a-f0-9]{64}$/.test(sha256)) {
        throw new Error(`Invalid R2 part for ${version}/${board}`);
      }
      return { file, r2_key: key, size, sha256, offset, offset_hex: '0x' + offset.toString(16) };
    });
    boards[board] = { name: info.name, chip: info.chip, parts };
  }
  if (!Object.keys(boards).length) throw new Error(`No boards in R2 manifest for ${version}`);
  return { boards, release_notes: manifest.release_notes };
}

async function listR2Releases(bucket) {
  const versions = {};
  let cursor;
  do {
    const page = await bucket.list({ prefix: ROOT, delimiter: '/', cursor });
    for (const prefix of page.delimitedPrefixes) {
      const version = prefix.slice(ROOT.length, -1);
      try {
        const release = await loadR2Release(bucket, version);
        if (release) versions[version] = release;
      } catch (error) {
        console.error('Ignoring unavailable R2 firmware manifest', version, error.message);
      }
    }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return versions;
}

export async function loadFirmwareSource(bucket) {
  if (!bucket) return fetchSource();
  if (cache?.bucket === bucket && cache.until > Date.now()) return cache.source;
  const source = Promise.allSettled([fetchSource(), listR2Releases(bucket)]).then(([site, r2]) => {
    const legacy = site.status === 'fulfilled' ? site.value : {};
    const versions = { ...legacy.versions, ...(r2.status === 'fulfilled' ? r2.value : {}) };
    const latest = Object.keys(versions).sort(compareVersion).at(-1);
    if (!latest) throw new Error('No release index available');
    return { schema: 1, ...legacy, versions, latest };
  });
  cache = { bucket, source, until: Date.now() + 60_000 };
  return source.catch(error => {
    if (cache?.source === source) cache = undefined;
    throw error;
  });
}

export async function fetchR2Part(bucket, key, method) {
  const object = method === 'HEAD' ? await bucket.head(key) : await bucket.get(key);
  if (!object) return new Response(null, { status: 404 });
  return new Response(method === 'HEAD' ? null : object.body, {
    headers: { 'Content-Length': String(object.size) },
  });
}
