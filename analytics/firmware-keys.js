// Developer API keys for the Firmware API (api.fpvgate.xyz).
//
// - Built-in sources in EXEMPT_SOURCES (gate-ota) stay keyless so shipped
//   firmware continues OTA updates without breaking.
// - Third-party tools request a key via POST /firmware/keys/request, creating
//   a pending row in D1. Admins approve/reject/revoke/rotate keys from the
//   admin portal; approving generates a random fgk_... token, stores only its
//   SHA-256 hash in D1, emails the developer via Resend (when RESEND_API_KEY
//   is configured), and returns the token once for manual copy if needed.

export const SITE = 'https://fpvgate.xyz';
export const KEY_REQUEST_URL = SITE + '/firmware-api-key.html';
export const SOURCE_RE = /^[a-z0-9][a-z0-9_-]{0,31}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const URL_RE = /^https?:\/\/\S{3,300}$/i;

// Shipped clients that cannot send an API key.
export const EXEMPT_SOURCES = new Set(['gate-ota']);
const RESERVED_SOURCES = new Set(['gate-ota', 'web-flasher', 'unknown', 'admin', 'system', 'fpvgate']);

const json = (status, body, headers) => new Response(JSON.stringify(body, null, 2), {
  status,
  headers: { ...headers, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
});

function escHtml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export async function hashApiKey(rawKey) {
  const bytes = new TextEncoder().encode(String(rawKey));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}

export function generateApiKey() {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
  return 'fgk_' + hex;
}

export async function verifyDownloadKey(env, src, rawKey) {
  if (EXEMPT_SOURCES.has(src)) {
    return { ok: true, exempt: true };
  }
  const key = (rawKey || '').trim();
  if (!key) {
    return {
      ok: false,
      status: 401,
      error: `An API key is required for third-party downloads. Pass ?key=<key> or X-API-Key header. Request a free key at ${KEY_REQUEST_URL}`,
    };
  }
  if (!env?.DB) {
    return { ok: false, status: 503, error: 'Key verification unavailable, try again shortly' };
  }
  const keyHash = await hashApiKey(key);
  let row;
  try {
    row = await env.DB.prepare(
      `SELECT id, status FROM firmware_api_keys WHERE src = ? AND key_hash = ? LIMIT 1`
    ).bind(src, keyHash).first();
  } catch (err) {
    console.error('firmware_api_keys lookup failed', err);
    return { ok: false, status: 503, error: 'Key verification unavailable, try again shortly' };
  }
  if (!row || row.status !== 'active') {
    return {
      ok: false,
      status: 403,
      error: `Invalid or revoked API key for src="${src}". See ${SITE}/firmware/API.md`,
    };
  }
  return { ok: true, keyId: row.id };
}

export async function touchKeyUsage(env, keyId) {
  if (!env?.DB || !keyId) return;
  await env.DB.prepare(
    `UPDATE firmware_api_keys SET last_used_at = ? WHERE id = ?`
  ).bind(new Date().toISOString(), keyId).run();
}

export async function sendApiKeyEmail(env, { to, src, projectName, apiKey }, fetchImpl = fetch) {
  if (!env?.RESEND_API_KEY || !to) {
    return { sent: false, reason: !env?.RESEND_API_KEY ? 'RESEND_API_KEY not configured' : 'missing recipient' };
  }
  const from = env.FROM_EMAIL || 'FPVGate <noreply@fpvgate.xyz>';
  const subject = `Your FPVGate Firmware API key (${src})`;
  const html = `
    <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:600px;margin:0 auto;padding:24px;color:#1a202c">
      <h2 style="margin-top:0;color:#1a202c">FPVGate Firmware API Key Approved</h2>
      <p>Hi,</p>
      <p>Your Firmware API key request for <strong>${escHtml(projectName)}</strong> has been approved.</p>
      <div style="background:#f7fafc;border:1px solid #e2e8f0;border-radius:8px;padding:16px;margin:16px 0">
        <div style="font-size:12px;color:#718096;text-transform:uppercase;letter-spacing:.05em">Tool ID (src)</div>
        <div style="font-family:monospace;font-size:15px;font-weight:600;margin:4px 0 12px">${escHtml(src)}</div>
        <div style="font-size:12px;color:#718096;text-transform:uppercase;letter-spacing:.05em">API Key</div>
        <div style="font-family:monospace;font-size:14px;font-weight:600;word-break:break-all;margin-top:4px">${escHtml(apiKey)}</div>
      </div>
      <p>Pass your <code>src</code> and <code>key</code> when downloading firmware parts (or send <code>X-API-Key</code> header):</p>
      <pre style="background:#1a202c;color:#edf2f7;padding:12px;border-radius:6px;overflow-x:auto;font-size:12px">GET https://api.fpvgate.xyz/firmware
GET https://api.fpvgate.xyz/firmware/c5mk
GET &lt;part.url&gt;?src=${escHtml(src)}&amp;key=${escHtml(apiKey)}</pre>
      <p style="font-size:13px;color:#4a5568">Full documentation: <a href="${SITE}/firmware/API.md">${SITE}/firmware/API.md</a>. Please keep this key tied to your tool and cache downloaded binaries for offline field use.</p>
      <p style="font-size:13px;color:#718096;margin-top:24px">&mdash; FPVGate</p>
    </div>
  `.trim();

  try {
    const res = await fetchImpl('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ from, to, subject, html }),
    });
    if (!res.ok) {
      const errText = await res.text();
      console.error(`Resend API key email error (${res.status}):`, errText);
      return { sent: false, reason: `Resend error ${res.status}` };
    }
    return { sent: true };
  } catch (err) {
    console.error('Resend API key email failed:', err);
    return { sent: false, reason: err.message || 'network error' };
  }
}

async function notifyDiscordRequest(env, { src, projectName, email, projectUrl }, fetchImpl = fetch) {
  if (!env?.DISCORD_WEBHOOK_URL) return;
  try {
    await fetchImpl(env.DISCORD_WEBHOOK_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        content: `New Firmware API key request: **${src}** (${projectName}) from ${email}${projectUrl ? ' — ' + projectUrl : ''}\nApprove in ${SITE}/admin/`,
      }),
    });
  } catch (err) {
    console.error('Discord key request notification failed:', err);
  }
}

// Public: POST /firmware/keys/request
export async function handleKeyRequest(request, env, ctx, { hashIP, corsHeaders, fetchImpl = fetch }) {
  let body;
  try {
    body = await request.json();
  } catch (_) {
    return json(400, { error: 'Invalid JSON body' }, corsHeaders);
  }
  // Honeypot field for bots: pretend success without storing.
  if (body.website && String(body.website).trim() !== '') {
    return json(201, { ok: true, status: 'pending' }, corsHeaders);
  }

  const src = String(body.src || '').trim().toLowerCase();
  const projectName = String(body.project_name || '').trim();
  const email = String(body.email || '').trim().toLowerCase();
  const projectUrl = String(body.project_url || '').trim();
  const notes = String(body.notes || '').trim();

  if (!SOURCE_RE.test(src)) {
    return json(400, { error: 'Tool ID (src) must be 1–32 lowercase letters, digits, - or _' }, corsHeaders);
  }
  if (RESERVED_SOURCES.has(src)) {
    return json(400, { error: `Tool ID "${src}" is reserved. Please choose a different name.` }, corsHeaders);
  }
  if (projectName.length < 2 || projectName.length > 80) {
    return json(400, { error: 'Project name must be 2–80 characters' }, corsHeaders);
  }
  if (!EMAIL_RE.test(email) || email.length > 160) {
    return json(400, { error: 'Please enter a valid email address' }, corsHeaders);
  }
  if (projectUrl && !URL_RE.test(projectUrl)) {
    return json(400, { error: 'Project URL must start with http:// or https://' }, corsHeaders);
  }
  if (notes.length > 500) {
    return json(400, { error: 'Notes must be 500 characters or fewer' }, corsHeaders);
  }

  const existing = await env.DB.prepare(
    `SELECT id, status FROM firmware_api_keys WHERE src = ? LIMIT 1`
  ).bind(src).first();

  const now = new Date().toISOString();
  const ipHash = hashIP ? await hashIP(request.headers.get('CF-Connecting-IP')) : null;

  if (existing) {
    if (existing.status === 'rejected') {
      await env.DB.prepare(
        `UPDATE firmware_api_keys
         SET project_name = ?, contact_email = ?, project_url = ?, notes = ?,
             status = 'pending', created_at = ?, request_ip_hash = ?
         WHERE id = ?`
      ).bind(projectName, email, projectUrl || null, notes || null, now, ipHash, existing.id).run();
    } else {
      return json(409, { error: `Tool ID "${src}" is already registered or pending review.` }, corsHeaders);
    }
  } else {
    await env.DB.prepare(
      `INSERT INTO firmware_api_keys
       (src, project_name, contact_email, project_url, notes, status, created_at, request_ip_hash)
       VALUES (?, ?, ?, ?, ?, 'pending', ?, ?)`
    ).bind(src, projectName, email, projectUrl || null, notes || null, now, ipHash).run();
  }

  const notify = notifyDiscordRequest(env, { src, projectName, email, projectUrl }, fetchImpl);
  if (ctx && ctx.waitUntil) ctx.waitUntil(notify); else await notify;

  return json(201, {
    ok: true,
    status: 'pending',
    src,
    message: 'Request received. Once approved, your API key will be emailed to you.',
  }, corsHeaders);
}

// Admin: GET /admin/firmware-keys
export async function handleAdminListKeys(env, { corsHeaders }) {
  const { results: keys } = await env.DB.prepare(
    `SELECT id, src, project_name, contact_email, project_url, notes, status,
            key_prefix, created_at, approved_at, revoked_at, last_used_at
     FROM firmware_api_keys
     ORDER BY CASE status WHEN 'pending' THEN 0 WHEN 'active' THEN 1 ELSE 2 END, created_at DESC`
  ).all();

  let countsBySrc = {};
  try {
    const { results: counts } = await env.DB.prepare(
      `SELECT COALESCE(json_extract(event_data, '$.source'), 'unknown') as src,
              COUNT(*) as downloads
       FROM analytics_events
       WHERE event_name = 'firmware_download'
       GROUP BY src`
    ).all();
    for (const row of counts || []) {
      countsBySrc[row.src] = Number(row.downloads || 0);
    }
  } catch (_) {
    // analytics_events may not have rows yet
  }

  const enriched = (keys || []).map(k => ({
    ...k,
    downloads: countsBySrc[k.src] || 0,
  }));
  return json(200, { keys: enriched, exempt_sources: [...EXEMPT_SOURCES] }, corsHeaders);
}

// Admin: POST /admin/firmware-keys (issue a key directly)
export async function handleAdminCreateKey(request, env, { corsHeaders, fetchImpl = fetch }) {
  let body;
  try {
    body = await request.json();
  } catch (_) {
    return json(400, { error: 'Invalid JSON body' }, corsHeaders);
  }
  const src = String(body.src || '').trim().toLowerCase();
  const projectName = String(body.project_name || src).trim();
  const email = String(body.email || '').trim().toLowerCase();
  const projectUrl = String(body.project_url || '').trim();
  const notes = String(body.notes || '').trim();
  const sendEmail = body.send_email !== false && Boolean(email);

  if (!SOURCE_RE.test(src)) {
    return json(400, { error: 'Tool ID (src) must be 1–32 lowercase letters, digits, - or _' }, corsHeaders);
  }
  if (EXEMPT_SOURCES.has(src)) {
    return json(400, { error: `"${src}" is built-in and exempt from API keys.` }, corsHeaders);
  }
  if (email && !EMAIL_RE.test(email)) {
    return json(400, { error: 'Invalid email address' }, corsHeaders);
  }

  const existing = await env.DB.prepare(
    `SELECT id FROM firmware_api_keys WHERE src = ? LIMIT 1`
  ).bind(src).first();
  if (existing) {
    return json(409, { error: `Tool ID "${src}" already exists.` }, corsHeaders);
  }

  const rawKey = generateApiKey();
  const keyHash = await hashApiKey(rawKey);
  const keyPrefix = rawKey.slice(0, 12);
  const now = new Date().toISOString();

  await env.DB.prepare(
    `INSERT INTO firmware_api_keys
     (src, project_name, contact_email, project_url, notes, status, key_hash, key_prefix, created_at, approved_at)
     VALUES (?, ?, ?, ?, ?, 'active', ?, ?, ?, ?)`
  ).bind(src, projectName || src, email || '', projectUrl || null, notes || null, keyHash, keyPrefix, now, now).run();

  const row = await env.DB.prepare(`SELECT id FROM firmware_api_keys WHERE src = ? LIMIT 1`).bind(src).first();
  const emailResult = sendEmail
    ? await sendApiKeyEmail(env, { to: email, src, projectName: projectName || src, apiKey: rawKey }, fetchImpl)
    : { sent: false, reason: 'not requested' };

  return json(201, {
    ok: true,
    id: row?.id,
    src,
    key: rawKey,
    key_prefix: keyPrefix,
    emailed: emailResult.sent,
    email_note: emailResult.reason || null,
  }, corsHeaders);
}

// Admin: POST /admin/firmware-keys/:id/(approve|reject|revoke|rotate)
export async function handleAdminKeyAction(id, action, request, env, { corsHeaders, fetchImpl = fetch }) {
  const keyId = Number.parseInt(id, 10);
  if (!Number.isInteger(keyId) || keyId <= 0) {
    return json(400, { error: 'Invalid key ID' }, corsHeaders);
  }
  const row = await env.DB.prepare(
    `SELECT id, src, project_name, contact_email, status FROM firmware_api_keys WHERE id = ? LIMIT 1`
  ).bind(keyId).first();
  if (!row) {
    return json(404, { error: 'API key not found' }, corsHeaders);
  }

  const now = new Date().toISOString();
  if (action === 'approve' || action === 'rotate') {
    if (action === 'approve' && row.status !== 'pending') {
      return json(409, { error: `Cannot approve key in status "${row.status}"` }, corsHeaders);
    }
    if (action === 'rotate' && row.status !== 'active') {
      return json(409, { error: `Cannot rotate key in status "${row.status}"` }, corsHeaders);
    }
    const rawKey = generateApiKey();
    const keyHash = await hashApiKey(rawKey);
    const keyPrefix = rawKey.slice(0, 12);
    await env.DB.prepare(
      `UPDATE firmware_api_keys
       SET status = 'active', key_hash = ?, key_prefix = ?, approved_at = COALESCE(approved_at, ?), revoked_at = NULL
       WHERE id = ?`
    ).bind(keyHash, keyPrefix, now, keyId).run();

    let sendEmail = true;
    try {
      const body = await request.json();
      if (body && body.send_email === false) sendEmail = false;
    } catch (_) {
      // empty body is fine
    }
    const emailResult = sendEmail && row.contact_email
      ? await sendApiKeyEmail(env, { to: row.contact_email, src: row.src, projectName: row.project_name, apiKey: rawKey }, fetchImpl)
      : { sent: false, reason: 'not requested' };

    return json(200, {
      ok: true,
      id: keyId,
      src: row.src,
      key: rawKey,
      key_prefix: keyPrefix,
      emailed: emailResult.sent,
      email_note: emailResult.reason || null,
    }, corsHeaders);
  }

  if (action === 'reject') {
    if (row.status !== 'pending') {
      return json(409, { error: `Cannot reject key in status "${row.status}"` }, corsHeaders);
    }
    await env.DB.prepare(
      `UPDATE firmware_api_keys SET status = 'rejected', revoked_at = ? WHERE id = ?`
    ).bind(now, keyId).run();
    return json(200, { ok: true, id: keyId, src: row.src, status: 'rejected' }, corsHeaders);
  }

  if (action === 'revoke') {
    await env.DB.prepare(
      `UPDATE firmware_api_keys SET status = 'revoked', key_hash = NULL, revoked_at = ? WHERE id = ?`
    ).bind(now, keyId).run();
    return json(200, { ok: true, id: keyId, src: row.src, status: 'revoked' }, corsHeaders);
  }

  return json(404, { error: 'Unknown action' }, corsHeaders);
}
