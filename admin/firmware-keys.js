// Admin UI for Firmware API developer keys (requests, approval, manual issue, rotate, revoke).
(function () {
  async function keysApi(path, method = 'GET', body = null) {
    const opts = {
      method,
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
    };
    if (body !== null) opts.body = JSON.stringify(body);
    const res = await fetch(`${ANALYTICS_API}${path}`, opts);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    return data;
  }

  function showIssuedKey(res) {
    const banner = document.getElementById('fl-key-issued');
    if (!banner) return;
    const emailMsg = res.emailed
      ? 'Emailed to the developer automatically.'
      : `Not emailed (${res.email_note || 'copy and send manually'}).`;
    banner.style.display = 'block';
    banner.innerHTML =
      `<div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap">` +
      `<div><strong>Key issued for <code>${escHtml(res.src)}</code></strong> &mdash; ${escHtml(emailMsg)}<br>` +
      `<code id="fl-issued-raw-key" style="font-size:13px;word-break:break-all">${escHtml(res.key)}</code></div>` +
      `<button type="button" class="btn btn-sm btn-primary" onclick="copyIssuedFirmwareKey()">Copy Key</button>` +
      `</div>`;
  }

  window.copyIssuedFirmwareKey = async function () {
    const el = document.getElementById('fl-issued-raw-key');
    if (!el) return;
    try {
      await navigator.clipboard.writeText(el.textContent);
      alert('API key copied to clipboard.');
    } catch (_) {
      prompt('Copy API key:', el.textContent);
    }
  };

  function statusBadge(status) {
    const colors = {
      pending: '#ed8936',
      active: '#48bb78',
      rejected: '#718096',
      revoked: '#e53e3e',
    };
    const bg = colors[status] || '#718096';
    return `<span style="display:inline-block;padding:2px 8px;border-radius:999px;font-size:11px;font-weight:600;color:#fff;background:${bg}">${escHtml(status)}</span>`;
  }

  function fmtTs(iso) {
    if (!iso) return '-';
    try { return new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }); }
    catch (_) { return iso; }
  }

  window.loadFirmwareApiKeys = async function () {
    const tbody = document.querySelector('#fl-keys-table tbody');
    const errEl = document.getElementById('fl-keys-error');
    if (!tbody) return;
    if (errEl) errEl.textContent = '';
    try {
      const data = await keysApi('/admin/firmware-keys');
      const keys = data.keys || [];
      if (!keys.length) {
        tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;color:#a0aec0">No developer API keys or requests yet</td></tr>';
        return;
      }
      tbody.innerHTML = keys.map((k) => {
        const projectLink = k.project_url
          ? `<a href="${escHtml(k.project_url)}" target="_blank" rel="noopener">${escHtml(k.project_name)}</a>`
          : escHtml(k.project_name);
        const notesLine = k.notes ? `<div style="font-size:11px;color:#718096;margin-top:2px">${escHtml(k.notes)}</div>` : '';
        let actions = '';
        if (k.status === 'pending') {
          actions =
            `<button type="button" class="btn btn-sm btn-primary" onclick="firmwareKeyAction(${k.id},'approve','${escHtml(k.src)}')">Approve &amp; Email</button> ` +
            `<button type="button" class="btn btn-sm btn-secondary" onclick="firmwareKeyAction(${k.id},'reject','${escHtml(k.src)}')">Reject</button>`;
        } else if (k.status === 'active') {
          actions =
            `<button type="button" class="btn btn-sm btn-secondary" onclick="firmwareKeyAction(${k.id},'rotate','${escHtml(k.src)}')">Rotate</button> ` +
            `<button type="button" class="btn btn-sm btn-danger" onclick="firmwareKeyAction(${k.id},'revoke','${escHtml(k.src)}')">Revoke</button>`;
        }
        return `<tr>
          <td><strong><code>${escHtml(k.src)}</code></strong></td>
          <td>${projectLink}${notesLine}</td>
          <td>${escHtml(k.contact_email || '-')}</td>
          <td>${statusBadge(k.status)}${k.key_prefix ? `<div style="font-size:11px;color:#718096;margin-top:2px"><code>${escHtml(k.key_prefix)}...</code></div>` : ''}</td>
          <td>${Number(k.downloads || 0).toLocaleString()}</td>
          <td>${fmtTs(k.last_used_at || k.created_at)}</td>
          <td style="white-space:nowrap">${actions || '-'}</td>
        </tr>`;
      }).join('');
    } catch (err) {
      if (errEl) errEl.textContent = 'Failed to load API keys: ' + err.message;
    }
  };

  window.firmwareKeyAction = async function (id, action, src) {
    if (exampleReadOnly()) return;
    const labels = {
      approve: `Approve "${src}" and generate/email an API key?`,
      reject: `Reject the API key request for "${src}"?`,
      rotate: `Rotate the API key for "${src}"? The previous key will stop working immediately.`,
      revoke: `Revoke the API key for "${src}"? Downloads using this key will immediately fail.`,
    };
    if (!confirm(labels[action] || `Run ${action}?`)) return;
    try {
      const res = await keysApi(`/admin/firmware-keys/${id}/${action}`, 'POST', {});
      if (res.key) showIssuedKey(res);
      await loadFirmwareApiKeys();
    } catch (err) {
      alert('Action failed: ' + err.message);
    }
  };

  window.createFirmwareApiKey = async function (event) {
    event.preventDefault();
    if (exampleReadOnly()) return;
    const form = event.target;
    const payload = {
      src: form.src.value.trim().toLowerCase(),
      project_name: form.project_name.value.trim(),
      email: form.email.value.trim(),
      project_url: form.project_url.value.trim(),
      send_email: form.send_email.checked,
    };
    try {
      const res = await keysApi('/admin/firmware-keys', 'POST', payload);
      form.reset();
      showIssuedKey(res);
      await loadFirmwareApiKeys();
    } catch (err) {
      alert('Could not create key: ' + err.message);
    }
  };
})();
