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

export async function getFirmwareApiSettings(env) {
  const settings = { auto_approve: false, email_enabled: true };
  if (!env?.DB) return settings;
  try {
    const { results } = await env.DB.prepare(
      `SELECT key, value FROM firmware_api_settings WHERE key IN ('auto_approve', 'email_enabled')`
    ).all();
    for (const row of results || []) {
      if (row.key === 'auto_approve') settings.auto_approve = row.value === '1' || row.value === 'true';
      if (row.key === 'email_enabled') settings.email_enabled = row.value !== '0' && row.value !== 'false';
    }
  } catch (_) {
    // Table may not exist yet before migration
  }
  return settings;
}

export async function handleAdminGetSettings(env, { corsHeaders }) {
  const settings = await getFirmwareApiSettings(env);
  return json(200, settings, corsHeaders);
}

export async function handleAdminUpdateSettings(request, env, { corsHeaders }) {
  let body;
  try {
    body = await request.json();
  } catch (_) {
    return json(400, { error: 'Invalid JSON body' }, corsHeaders);
  }
  const current = await getFirmwareApiSettings(env);
  const next = {
    auto_approve: typeof body.auto_approve === 'boolean' ? body.auto_approve : current.auto_approve,
    email_enabled: typeof body.email_enabled === 'boolean' ? body.email_enabled : current.email_enabled,
  };
  const now = new Date().toISOString();
  for (const [k, v] of Object.entries(next)) {
    await env.DB.prepare(
      `INSERT INTO firmware_api_settings (key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
    ).bind(k, v ? '1' : '0', now).run();
  }
  return json(200, { ok: true, ...next }, corsHeaders);
}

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
  const html = `<!DOCTYPE html>
<html>
<head></head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif; font-size: 14px; color: #2d3748; margin: 0; padding: 0; background-color: #f5f7fa;">
    <center>
        <table width="100%" cellpadding="0" cellspacing="0" style="background-color: #f5f7fa; padding: 20px 0;">
            <tr>
                <td align="center">
                    <table width="600" cellpadding="0" cellspacing="0" style="background: #ffffff; border-radius: 8px; overflow: hidden; box-shadow: 0 1px 3px rgba(0,0,0,0.1);">
                        <tr>
                            <td style="background: #0b1120; padding: 30px 40px; text-align: center;">
                                <h1 style="color: #00d4ff; margin: 0; font-size: 22px; font-weight: 600; letter-spacing: 1px;">FPVGate</h1>
                            </td>
                        </tr>
                        <tr>
                            <td style="padding: 30px 40px 10px;">
                                <h2 style="margin: 0 0 10px; font-size: 20px; color: #1a202c;">Firmware API Key Approved</h2>
                                <p style="margin: 0; color: #4a5568; line-height: 1.6;">
                                    Your developer API key for <strong style="color: #1a202c;">${escHtml(projectName)}</strong> is active and ready to use with <strong>api.fpvgate.xyz</strong>.
                                </p>
                            </td>
                        </tr>
                        <tr>
                            <td style="padding: 15px 40px;">
                                <table width="100%" cellpadding="0" cellspacing="0" style="background: #f7fafc; border: 1px solid #e2e8f0; border-radius: 6px;">
                                    <tr>
                                        <td style="padding: 15px; border-bottom: 1px solid #e2e8f0;">
                                            <span style="color: #718096; font-size: 12px; text-transform: uppercase; letter-spacing: 0.5px;">Tool ID (src)</span><br />
                                            <strong style="font-size: 16px; color: #1a202c; font-family: monospace;">${escHtml(src)}</strong>
                                        </td>
                                        <td align="right" style="padding: 15px; border-bottom: 1px solid #e2e8f0;">
                                            <span style="color: #718096; font-size: 12px; text-transform: uppercase; letter-spacing: 0.5px;">Status</span><br />
                                            <strong style="font-size: 15px; color: #2f855a;">Active</strong>
                                        </td>
                                    </tr>
                                    <tr>
                                        <td colspan="2" style="padding: 15px;">
                                            <span style="color: #718096; font-size: 12px; text-transform: uppercase; letter-spacing: 0.5px;">API Key</span><br />
                                            <strong style="font-size: 14px; color: #1a202c; font-family: monospace; word-break: break-all;">${escHtml(apiKey)}</strong>
                                        </td>
                                    </tr>
                                </table>
                            </td>
                        </tr>
                        <tr>
                            <td style="padding: 5px 40px 25px;">
                                <h3 style="font-size: 13px; text-transform: uppercase; letter-spacing: 0.5px; color: #718096; margin: 0 0 10px; font-weight: 600;">Quick Usage</h3>
                                <p style="margin: 0 0 10px; color: #4a5568; line-height: 1.5;">
                                    Include <code style="background: #edf2f7; padding: 2px 5px; border-radius: 3px;">src</code> and <code style="background: #edf2f7; padding: 2px 5px; border-radius: 3px;">key</code> on download requests (or pass an <code style="background: #edf2f7; padding: 2px 5px; border-radius: 3px;">X-API-Key</code> header):
                                </p>
                                <div style="background: #0b1120; color: #e2e8f0; padding: 14px 16px; border-radius: 6px; font-family: monospace; font-size: 12px; line-height: 1.6; overflow-x: auto;">
                                    GET https://api.fpvgate.xyz/firmware<br />
                                    GET https://api.fpvgate.xyz/firmware/c5mk<br />
                                    GET &lt;part.url&gt;?src=${escHtml(src)}&amp;key=${escHtml(apiKey)}
                                </div>
                                <p style="margin: 14px 0 0; font-size: 13px; color: #718096; line-height: 1.5;">
                                    Read the full reference at <a href="${SITE}/firmware/API.md" style="color: #00a3cc; text-decoration: none;">fpvgate.xyz/firmware/API.md</a>. Please keep this key tied to your tool and cache downloaded binaries for offline field use.
                                </p>
                            </td>
                        </tr>
                        <tr>
                            <td style="background: #f7fafc; padding: 25px 40px; text-align: center; border-top: 1px solid #e2e8f0;">
                                <p style="margin: 0; color: #a0aec0; font-size: 12px;">
                                    Need help? Visit <a href="https://fpvgate.xyz/docs.html" style="color: #00d4ff; text-decoration: none;">our documentation</a> or open an <a href="https://github.com/LouisHitchcock/FPVGate/issues" style="color: #00d4ff; text-decoration: none;">issue on GitHub</a>.
                                </p>
                                <p style="margin: 10px 0 0; color: #cbd5e0; font-size: 11px;">Made with care for the FPV community</p>
                            </td>
                        </tr>
                    </table>
                </td>
            </tr>
        </table>
    </center>
</body>
</html>`;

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

export async function notifyDiscordRequest(env, { src, projectName, email, projectUrl, notes, status = 'pending' }, fetchImpl = fetch) {
  const rawUrl = (env?.DISCORD_WEBHOOK_URL || '').trim();
  if (!rawUrl) return { sent: false, reason: 'DISCORD_WEBHOOK_URL not configured' };
  let webhook;
  try {
    webhook = new URL(rawUrl);
    if (webhook.protocol !== 'https:' || webhook.hostname !== 'discord.com' || webhook.port ||
        !/^\/api(?:\/v\d+)?\/webhooks\/\d+\/[\w.-]+\/?$/.test(webhook.pathname)) {
      return { sent: false, reason: 'invalid webhook URL' };
    }
  } catch (_) {
    return { sent: false, reason: 'invalid webhook URL' };
  }

  const userId = /^\d{15,22}$/.test(env?.DISCORD_MENTION_USER_ID || '') ? env.DISCORD_MENTION_USER_ID : null;
  const roleId = /^\d{15,22}$/.test(env?.DISCORD_MENTION_ROLE_ID || '') ? env.DISCORD_MENTION_ROLE_ID : null;
  const mentions = [];
  if (userId) mentions.push(`<@${userId}>`);
  if (roleId) mentions.push(`<@&${roleId}>`);

  const fields = [
    { name: 'Tool ID (src)', value: `\`${src}\``, inline: true },
    { name: 'Project', value: projectName || src, inline: true },
    { name: 'Status', value: status === 'active' ? 'Auto-approved' : 'Pending review', inline: true },
    { name: 'Email', value: email || '-', inline: true },
  ];
  if (projectUrl) fields.push({ name: 'Project URL', value: projectUrl, inline: false });
  if (notes) fields.push({ name: 'Notes', value: notes.slice(0, 300), inline: false });

  try {
    const res = await fetchImpl(webhook.toString(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...(mentions.length ? { content: mentions.join(' ') } : {}),
        allowed_mentions: {
          parse: [],
          ...(userId ? { users: [userId] } : {}),
          ...(roleId ? { roles: [roleId] } : {}),
        },
        embeds: [{
          title: status === 'active' ? 'Auto-Approved Firmware API Key' : 'New Firmware API Key Request',
          description: status === 'active'
            ? `Key was auto-approved and emailed. View in ${SITE}/admin/`
            : `Open **Firmware API** in ${SITE}/admin/ to approve or reject.`,
          color: status === 'active' ? 0x48bb78 : 0xed8936,
          fields,
          timestamp: new Date().toISOString(),
        }],
      }),
    });
    return { sent: res.ok };
  } catch (err) {
    console.error('Discord key request notification failed:', err);
    return { sent: false, reason: err.message || 'network error' };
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
  const settings = await getFirmwareApiSettings(env);
  const canAutoApprove = settings.auto_approve && settings.email_enabled && Boolean(env?.RESEND_API_KEY);

  let autoKey = null;
  let keyHash = null;
  let keyPrefix = null;
  if (canAutoApprove) {
    autoKey = generateApiKey();
    keyHash = await hashApiKey(autoKey);
    keyPrefix = autoKey.slice(0, 12);
  }

  let status = canAutoApprove ? 'active' : 'pending';
  let emailed = false;
  if (canAutoApprove) {
    const emailResult = await sendApiKeyEmail(
      env, { to: email, src, projectName, apiKey: autoKey }, fetchImpl
    );
    if (emailResult.sent) {
      emailed = true;
    } else {
      // Fall back to pending if email failed so the developer isn't locked out.
      status = 'pending';
      keyHash = null;
      keyPrefix = null;
    }
  }

  if (existing) {
    if (existing.status === 'rejected') {
      await env.DB.prepare(
        `UPDATE firmware_api_keys
         SET project_name = ?, contact_email = ?, project_url = ?, notes = ?,
             status = ?, key_hash = ?, key_prefix = ?, created_at = ?,
             approved_at = ?, revoked_at = NULL, request_ip_hash = ?
         WHERE id = ?`
      ).bind(
        projectName, email, projectUrl || null, notes || null,
        status, keyHash, keyPrefix, now,
        status === 'active' ? now : null, ipHash, existing.id
      ).run();
    } else {
      return json(409, { error: `Tool ID "${src}" is already registered or pending review.` }, corsHeaders);
    }
  } else {
    await env.DB.prepare(
      `INSERT INTO firmware_api_keys
       (src, project_name, contact_email, project_url, notes, status, key_hash, key_prefix, created_at, approved_at, request_ip_hash)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(
      src, projectName, email, projectUrl || null, notes || null,
      status, keyHash, keyPrefix, now, status === 'active' ? now : null, ipHash
    ).run();
  }

  const notify = notifyDiscordRequest(env, { src, projectName, email, projectUrl, notes, status }, fetchImpl);
  if (ctx && ctx.waitUntil) ctx.waitUntil(notify); else await notify;

  return json(201, {
    ok: true,
    status,
    src,
    emailed,
    message: status === 'active'
      ? 'Approved! Your API key has been emailed to you.'
      : 'Request received. Once approved, your API key will be emailed to you.',
  }, corsHeaders);
}

// Admin: GET /admin/firmware-keys?archived=0|1
export async function handleAdminListKeys(env, { corsHeaders, showArchived = false }) {
  const filter = showArchived ? 'WHERE archived_at IS NOT NULL' : 'WHERE archived_at IS NULL';
  const { results: keys } = await env.DB.prepare(
    `SELECT id, src, project_name, contact_email, project_url, notes, status,
            key_prefix, created_at, approved_at, revoked_at, last_used_at, archived_at
     FROM firmware_api_keys
     ${filter}
     ORDER BY CASE status WHEN 'pending' THEN 0 WHEN 'active' THEN 1 ELSE 2 END, created_at DESC`
  ).all();

  const archivedRow = await env.DB.prepare(
    `SELECT COUNT(*) AS count FROM firmware_api_keys WHERE archived_at IS NOT NULL`
  ).first().catch(() => ({ count: 0 }));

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
  return json(200, {
    keys: enriched,
    archived_count: Number(archivedRow?.count || 0),
    exempt_sources: [...EXEMPT_SOURCES],
  }, corsHeaders);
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

  const settings = await getFirmwareApiSettings(env);
  const row = await env.DB.prepare(`SELECT id FROM firmware_api_keys WHERE src = ? LIMIT 1`).bind(src).first();
  const shouldEmail = sendEmail && settings.email_enabled;
  const emailResult = shouldEmail
    ? await sendApiKeyEmail(env, { to: email, src, projectName: projectName || src, apiKey: rawKey }, fetchImpl)
    : { sent: false, reason: !settings.email_enabled ? 'email sending disabled' : 'not requested' };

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

    const settings = await getFirmwareApiSettings(env);
    let sendEmail = settings.email_enabled;
    try {
      const body = await request.json();
      if (body && typeof body.send_email === 'boolean') sendEmail = body.send_email && settings.email_enabled;
    } catch (_) {
      // empty body is fine
    }
    const emailResult = sendEmail && row.contact_email
      ? await sendApiKeyEmail(env, { to: row.contact_email, src: row.src, projectName: row.project_name, apiKey: rawKey }, fetchImpl)
      : { sent: false, reason: !settings.email_enabled ? 'email sending disabled' : 'not requested' };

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

  if (action === 'archive') {
    if (row.status !== 'revoked' && row.status !== 'rejected') {
      return json(409, { error: 'Only revoked or rejected keys can be archived' }, corsHeaders);
    }
    await env.DB.prepare(
      `UPDATE firmware_api_keys SET archived_at = ? WHERE id = ?`
    ).bind(now, keyId).run();
    return json(200, { ok: true, id: keyId, src: row.src, archived: true }, corsHeaders);
  }

  if (action === 'unarchive') {
    await env.DB.prepare(
      `UPDATE firmware_api_keys SET archived_at = NULL WHERE id = ?`
    ).bind(keyId).run();
    return json(200, { ok: true, id: keyId, src: row.src, archived: false }, corsHeaders);
  }

  return json(404, { error: 'Unknown action' }, corsHeaders);
}

const C5MK_BOARDS = new Set(['c5mkaio', 'c5zero', 'xiaoc5']);

// Admin: GET /admin/firmware-api/analytics?days=30|7|90|365|all
export async function handleAdminFirmwareAnalytics(request, env, { corsHeaders }) {
  const url = new URL(request.url);
  const rawDays = url.searchParams.get('days');
  let days = 30;
  if (rawDays === 'all') {
    days = null;
  } else if (rawDays !== null) {
    const parsed = Number.parseInt(rawDays, 10);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 3650) {
      return json(400, { error: 'days must be all or an integer from 1 to 3650' }, corsHeaders);
    }
    days = parsed;
  }

  const cutoff = days ? new Date(Date.now() - days * 86400 * 1000).toISOString() : null;
  const whereTime = cutoff ? ' AND timestamp >= ?' : '';
  const bindArgs = cutoff ? [cutoff] : [];

  const apiEvents = "event_name IN ('firmware_download','api_flash_started','api_flash_complete','api_flash_failed')";

  const [
    summaryRow,
    dailyRes,
    bySourceRes,
    byBoardRes,
    byVersionRes,
    byCountryRes,
    recentRes,
    keyCountsRes,
  ] = await Promise.all([
    env.DB.prepare(
      `SELECT
         SUM(CASE WHEN event_name = 'firmware_download' THEN 1 ELSE 0 END) AS downloads,
         COUNT(DISTINCT CASE WHEN event_name = 'firmware_download' THEN ip_hash END) AS unique_users,
         SUM(CASE WHEN event_name = 'api_flash_started' THEN 1 ELSE 0 END) AS started,
         SUM(CASE WHEN event_name = 'api_flash_complete' THEN 1 ELSE 0 END) AS completed,
         SUM(CASE WHEN event_name = 'api_flash_failed' THEN 1 ELSE 0 END) AS failed
       FROM analytics_events
       WHERE ${apiEvents}${whereTime}`
    ).bind(...bindArgs).first(),

    env.DB.prepare(
      `SELECT substr(timestamp, 1, 10) AS date,
              SUM(CASE WHEN event_name = 'firmware_download' THEN 1 ELSE 0 END) AS downloads,
              COUNT(DISTINCT CASE WHEN event_name = 'firmware_download' THEN ip_hash END) AS users,
              SUM(CASE WHEN event_name = 'api_flash_complete' THEN 1 ELSE 0 END) AS completed,
              SUM(CASE WHEN event_name = 'api_flash_failed' THEN 1 ELSE 0 END) AS failed
       FROM analytics_events
       WHERE ${apiEvents}${whereTime}
       GROUP BY date
       ORDER BY date ASC`
    ).bind(...bindArgs).all(),

    env.DB.prepare(
      `SELECT COALESCE(json_extract(event_data, '$.source'), 'unknown') AS source,
              SUM(CASE WHEN event_name = 'firmware_download' THEN 1 ELSE 0 END) AS downloads,
              COUNT(DISTINCT CASE WHEN event_name = 'firmware_download' THEN ip_hash END) AS users,
              SUM(CASE WHEN event_name = 'api_flash_started' THEN 1 ELSE 0 END) AS started,
              SUM(CASE WHEN event_name = 'api_flash_complete' THEN 1 ELSE 0 END) AS completed,
              SUM(CASE WHEN event_name = 'api_flash_failed' THEN 1 ELSE 0 END) AS failed,
              MAX(timestamp) AS last_seen
       FROM analytics_events
       WHERE ${apiEvents}${whereTime}
       GROUP BY source
       ORDER BY downloads DESC, completed DESC`
    ).bind(...bindArgs).all(),

    env.DB.prepare(
      `SELECT COALESCE(board, 'unknown') AS board,
              COUNT(*) AS downloads,
              COUNT(DISTINCT ip_hash) AS users
       FROM analytics_events
       WHERE event_name = 'firmware_download'${whereTime}
       GROUP BY board
       ORDER BY downloads DESC`
    ).bind(...bindArgs).all(),

    env.DB.prepare(
      `SELECT COALESCE(version, 'unknown') AS version,
              COUNT(*) AS downloads,
              COUNT(DISTINCT ip_hash) AS users
       FROM analytics_events
       WHERE event_name = 'firmware_download'${whereTime}
       GROUP BY version
       ORDER BY downloads DESC`
    ).bind(...bindArgs).all(),

    env.DB.prepare(
      `SELECT COALESCE(country, 'Unknown') AS country,
              COUNT(*) AS downloads,
              COUNT(DISTINCT ip_hash) AS users
       FROM analytics_events
       WHERE event_name = 'firmware_download'${whereTime}
       GROUP BY country
       ORDER BY downloads DESC
       LIMIT 15`
    ).bind(...bindArgs).all(),

    env.DB.prepare(
      `SELECT timestamp, event_name, board, version, country, error_message,
              COALESCE(json_extract(event_data, '$.source'), 'unknown') AS source,
              json_extract(event_data, '$.client_version') AS client_version
       FROM analytics_events
       WHERE ${apiEvents}${whereTime}
       ORDER BY timestamp DESC
       LIMIT 25`
    ).bind(...bindArgs).all(),

    env.DB.prepare(
      `SELECT status, COUNT(*) AS count FROM firmware_api_keys GROUP BY status`
    ).all().catch(() => ({ results: [] })),
  ]);

  const keyCounts = { active: 0, pending: 0, revoked: 0, rejected: 0 };
  for (const row of keyCountsRes.results || []) {
    keyCounts[row.status] = Number(row.count || 0);
  }

  const completed = Number(summaryRow?.completed || 0);
  const failed = Number(summaryRow?.failed || 0);
  const totalOutcomes = completed + failed;

  return json(200, {
    days,
    summary: {
      downloads: Number(summaryRow?.downloads || 0),
      unique_users: Number(summaryRow?.unique_users || 0),
      started: Number(summaryRow?.started || 0),
      completed,
      failed,
      success_rate: totalOutcomes > 0 ? `${((completed / totalOutcomes) * 100).toFixed(1)}%` : 'N/A',
      active_keys: keyCounts.active,
      pending_requests: keyCounts.pending,
      revoked_keys: keyCounts.revoked,
    },
    daily: (dailyRes.results || []).map(r => ({
      date: r.date,
      downloads: Number(r.downloads || 0),
      users: Number(r.users || 0),
      completed: Number(r.completed || 0),
      failed: Number(r.failed || 0),
    })),
    by_source: (bySourceRes.results || []).map(r => ({
      source: r.source,
      downloads: Number(r.downloads || 0),
      users: Number(r.users || 0),
      started: Number(r.started || 0),
      completed: Number(r.completed || 0),
      failed: Number(r.failed || 0),
      last_seen: r.last_seen,
    })),
    by_board: (byBoardRes.results || []).map(r => ({
      board: r.board,
      target: C5MK_BOARDS.has(r.board) ? 'c5mk' : 's3',
      downloads: Number(r.downloads || 0),
      users: Number(r.users || 0),
    })),
    by_version: (byVersionRes.results || []).map(r => ({
      version: r.version,
      downloads: Number(r.downloads || 0),
      users: Number(r.users || 0),
    })),
    by_country: (byCountryRes.results || []).map(r => ({
      country: r.country,
      downloads: Number(r.downloads || 0),
      users: Number(r.users || 0),
    })),
    recent: recentRes.results || [],
  }, corsHeaders);
}
