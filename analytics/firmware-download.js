// The firmware API for tools: GET /firmware and GET /dl/<version>/<board>/<file>.
//
// Every download through this API is counted. The index served here lists only
// download URLs on this Worker, and the Worker streams the bytes itself, so
// nothing a tool gets from the API leads to an uncounted copy. (The files are
// still public on the site and on GitHub; the API is meant to be the easy route,
// not the only one.)
//
// Downloads must name the tool with ?src=<tool> (optionally &cv=<tool version>).
// Only firmware.bin is counted: every flash fetches it exactly once, so one
// flash is one row however many parts it has.

export const SITE = 'https://fpvgate.xyz';
// Built on each site deploy by scripts/build_firmware_index.py. It carries the
// site paths the Worker reads from; the public index served by /firmware doesn't.
export const SOURCE_URL = SITE + '/firmware/api-source.json';
export const C5MK_SOURCE_URL = SITE + '/firmware/c5mk-api-source.json';
const COUNTED_FILE = 'firmware.bin';
const SOURCE_RE = /^[a-z0-9][a-z0-9_-]{0,31}$/;
const CLIENT_VERSION_RE = /^[a-z0-9][a-z0-9._+-]{0,31}$/;

const own = (object, key) => object != null && Object.prototype.hasOwnProperty.call(object, key);

export function parseDownloadPath(pathname, prefix = '/dl') {
  const escaped = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(`^${escaped}/([^/]+)/([^/]+)/([^/]+)$`).exec(pathname);
  if (!match) return null;
  try {
    const [version, board, file] = match.slice(1).map(decodeURIComponent);
    return { version, board, file };
  } catch (_) {
    return null;
  }
}

// The published part, or null when the source doesn't list it. Only parts inside
// the site's firmware folder are ever served, whatever the source says.
export function resolvePart(source, { version, board, file }) {
  const versions = source && source.versions;
  if (!own(versions, version) || !own(versions[version].boards, board)) return null;
  const part = versions[version].boards[board].parts.find(p => p.file === file);
  if (part?.r2_key === `releases/${version}/${board}/${file}`) return part;
  if (!part || typeof part.path !== 'string' || !/^\/firmware\/[\w./-]+\.bin$/.test(part.path)
      || part.path.includes('..')) return null;
  return part;
}

// The public index: the source with every site path replaced by a counted URL on
// whichever host this Worker answers on.
export function publicIndex(source, origin, dlPrefix = '/dl') {
  const versions = {};
  for (const [version, entry] of Object.entries(source.versions)) {
    const boards = {};
    for (const [board, info] of Object.entries(entry.boards)) {
      boards[board] = {
        ...info,
        parts: info.parts.map(({ path, r2_key, ...part }) => ({
          ...part,
          url: `${origin}${dlPrefix}/${encodeURIComponent(version)}/${encodeURIComponent(board)}/${encodeURIComponent(part.file)}`
        }))
      };
    }
    versions[version] = { ...entry, boards };
  }
  return { ...source, download: `${origin}${dlPrefix}/<version>/<board>/<file>?src=<your tool>`, versions };
}

const json = (status, body, headers, extra = {}) => new Response(JSON.stringify(body, null, 2), {
  status, headers: { ...headers, 'Content-Type': 'application/json', ...extra }
});

async function load(loadSource, corsHeaders) {
  try {
    return { source: await loadSource() };
  } catch (_) {
    return { error: json(503, { error: 'Firmware index unavailable, try again shortly' }, corsHeaders) };
  }
}

export async function handleIndex(request, { loadSource, corsHeaders, dlPrefix = '/dl' }) {
  const { source, error } = await load(loadSource, corsHeaders);
  if (error) return error;
  return json(200, publicIndex(source, new URL(request.url).origin, dlPrefix), corsHeaders,
              { 'Cache-Control': 'public, max-age=300' });
}

export async function handleDownload(request, env, ctx, { loadSource, fetchFile, fetchR2, hashIP, corsHeaders, dlPrefix = '/dl', verifyKey, touchKey }) {
  const url = new URL(request.url);
  const target = parseDownloadPath(url.pathname, dlPrefix);
  if (!target) return json(404, { error: 'Use the part URLs from /firmware' }, corsHeaders);

  const tool = (url.searchParams.get('src') || '').trim().toLowerCase();
  if (!SOURCE_RE.test(tool)) {
    return json(400, { error: 'Name your tool with ?src=<tool>, e.g. ?src=rotorhazard '
      + '(lowercase letters, digits, - and _, up to 32 characters). See ' + SITE + '/firmware/API.md' }, corsHeaders);
  }

  let verifiedKeyId = null;
  if (verifyKey) {
    const rawKey = url.searchParams.get('key') || request.headers.get('X-API-Key') || '';
    const access = await verifyKey(tool, rawKey);
    if (!access.ok) {
      return json(access.status || 403, { error: access.error }, corsHeaders);
    }
    verifiedKeyId = access.keyId || null;
  }

  const { source, error } = await load(loadSource, corsHeaders);
  if (error) return error;
  const part = resolvePart(source, target);
  if (!part) return json(404, { error: 'Not a published firmware file', ...target }, corsHeaders);

  let upstream;
  try {
    upstream = part.r2_key ? await fetchR2(part.r2_key, request.method) : await fetchFile(SITE + part.path);
  } catch (_) {
    upstream = null;
  }
  if (!upstream || !upstream.ok) {
    return json(502, { error: 'Could not fetch the firmware file, try again shortly' }, corsHeaders);
  }

  if (request.method === 'GET' && target.file === COUNTED_FILE) {
    const raw = (url.searchParams.get('cv') || '').trim().toLowerCase();
    const data = CLIENT_VERSION_RE.test(raw) ? { source: tool, client_version: raw } : { source: tool };
    const record = async () => env.DB.prepare(
      `INSERT INTO analytics_events
       (event_name, board, version, user_agent, country, ip_hash, timestamp, event_data)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(
      'firmware_download',
      target.board,
      target.version,
      request.headers.get('User-Agent') || null,
      (request.cf && request.cf.country) || null,
      await hashIP(request.headers.get('CF-Connecting-IP')),
      new Date().toISOString(),
      JSON.stringify(data)
    ).run();
    // A database outage is a gap in the counts, not a reason to stop someone flashing.
    const pending = record().catch(err => console.error('firmware_download insert failed', err));
    if (ctx && ctx.waitUntil) ctx.waitUntil(pending); else await pending;
  }

  if (verifiedKeyId && touchKey) {
    const touched = touchKey(verifiedKeyId).catch(err => console.error('firmware_api_keys touch failed', err));
    if (ctx && ctx.waitUntil) ctx.waitUntil(touched); else await touched;
  }

  const headers = {
    ...corsHeaders,
    'Content-Type': 'application/octet-stream',
    'Content-Disposition': `attachment; filename="${target.file}"`,
    'Cache-Control': 'no-store',
    'X-Firmware-SHA256': part.sha256
  };
  const length = upstream.headers.get('Content-Length');
  if (length) headers['Content-Length'] = length;
  return new Response(request.method === 'HEAD' ? null : upstream.body, { status: 200, headers });
}

// Read through Cloudflare's cache so downloads don't hit Pages every time.
export async function fetchSource(url = SOURCE_URL) {
  const response = await fetch(url, { cf: { cacheTtl: 300, cacheEverything: true } });
  if (!response.ok) throw new Error('source ' + response.status);
  return response.json();
}

export function fetchC5mkSource() {
  return fetchSource(C5MK_SOURCE_URL);
}

export function fetchSiteFile(url) {
  return fetch(url, { cf: { cacheTtl: 300, cacheEverything: true } });
}
