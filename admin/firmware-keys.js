// Dedicated Firmware API tab: real usage analytics + developer API key management.
(function () {
  let firmwareApiDays = 30;
  let showArchivedKeys = false;
  const fwCharts = { daily: null, board: null, version: null };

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

  function updatePendingBadge(pendingCount) {
    const badge = document.getElementById('api-pending-badge');
    if (!badge) return;
    const count = Number(pendingCount || 0);
    if (count > 0) {
      badge.textContent = String(count);
      badge.style.display = 'inline';
    } else {
      badge.style.display = 'none';
    }
  }

  window.refreshFirmwareApiBadge = async function () {
    if (!adminToken) return;
    try {
      const data = await keysApi('/admin/firmware-keys');
      const pending = (data.keys || []).filter((k) => k.status === 'pending').length;
      updatePendingBadge(pending);
    } catch (_) {
      // non-fatal on dashboard load
    }
  };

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

  function fmtDate(iso) {
    if (!iso) return '-';
    try { return new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }); }
    catch (_) { return iso; }
  }

  function fmtDateTime(iso) {
    if (!iso) return '-';
    try {
      return new Date(iso).toLocaleString('en-GB', {
        day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit',
      });
    } catch (_) { return iso; }
  }

  function destroyChart(key) {
    if (fwCharts[key]) {
      fwCharts[key].destroy();
      fwCharts[key] = null;
    }
  }

  function renderAnalytics(data) {
    const s = data.summary || {};
    document.getElementById('fwapi-kpi-downloads').textContent = Number(s.downloads || 0).toLocaleString();
    document.getElementById('fwapi-kpi-users').textContent = Number(s.unique_users || 0).toLocaleString();
    document.getElementById('fwapi-kpi-keys').textContent = Number(s.active_keys || 0).toLocaleString();
    document.getElementById('fwapi-kpi-pending-sub').textContent =
      s.pending_requests > 0 ? `${s.pending_requests} pending approval` : 'No pending requests';
    document.getElementById('fwapi-kpi-rate').textContent = s.success_rate || 'N/A';
    document.getElementById('fwapi-kpi-outcomes-sub').textContent =
      `${Number(s.completed || 0)} ok / ${Number(s.failed || 0)} failed`;
    updatePendingBadge(s.pending_requests);

    // Daily downloads chart
    destroyChart('daily');
    const daily = data.daily || [];
    const dailyCanvas = document.getElementById('fwapi-daily-chart');
    if (dailyCanvas && typeof Chart !== 'undefined') {
      fwCharts.daily = new Chart(dailyCanvas, {
        type: 'line',
        data: {
          labels: daily.length ? daily.map((d) => d.date) : ['No data'],
          datasets: [{
            label: 'Downloads',
            data: daily.length ? daily.map((d) => d.downloads) : [0],
            borderColor: '#4299e1',
            backgroundColor: 'rgba(66,153,225,0.12)',
            fill: true,
            tension: 0.3,
            pointRadius: 3,
            borderWidth: 2,
          }],
        },
        options: {
          responsive: true,
          plugins: { legend: { display: false } },
          scales: { y: { beginAtZero: true, ticks: { precision: 0 } }, x: { grid: { display: false } } },
        },
      });
    }

    // Boards chart
    destroyChart('board');
    const boards = data.by_board || [];
    const boardCanvas = document.getElementById('fwapi-board-chart');
    if (boardCanvas && typeof Chart !== 'undefined') {
      fwCharts.board = new Chart(boardCanvas, {
        type: 'doughnut',
        data: {
          labels: boards.length ? boards.map((b) => `${b.board} (${b.target.toUpperCase()})`) : ['No downloads'],
          datasets: [{
            data: boards.length ? boards.map((b) => b.downloads) : [1],
            backgroundColor: boards.length
              ? ['#4299e1', '#48bb78', '#ed8936', '#9f7aea', '#f56565', '#38b2ac', '#ecc94b']
              : ['#e2e8f0'],
          }],
        },
        options: { responsive: true, plugins: { legend: { position: 'bottom' } } },
      });
    }

    // Versions chart
    destroyChart('version');
    const versions = data.by_version || [];
    const verCanvas = document.getElementById('fwapi-version-chart');
    if (verCanvas && typeof Chart !== 'undefined') {
      fwCharts.version = new Chart(verCanvas, {
        type: 'bar',
        data: {
          labels: versions.length ? versions.map((v) => v.version) : ['No downloads'],
          datasets: [{
            label: 'Downloads',
            data: versions.length ? versions.map((v) => v.downloads) : [0],
            backgroundColor: '#48bb78',
            borderRadius: 4,
          }],
        },
        options: {
          responsive: true,
          plugins: { legend: { display: false } },
          scales: { y: { beginAtZero: true, ticks: { precision: 0 } }, x: { grid: { display: false } } },
        },
      });
    }

    // Usage by tool table
    const srcBody = document.querySelector('#fwapi-source-table tbody');
    const sources = data.by_source || [];
    if (srcBody) {
      srcBody.innerHTML = sources.length
        ? sources.map((r) => `<tr>
            <td><strong><code>${escHtml(r.source)}</code></strong></td>
            <td>${Number(r.downloads || 0).toLocaleString()}</td>
            <td>${Number(r.users || 0).toLocaleString()}</td>
            <td>${Number(r.started || 0)}</td>
            <td>${Number(r.completed || 0)}</td>
            <td>${Number(r.failed || 0)}</td>
            <td>${fmtDateTime(r.last_seen)}</td>
          </tr>`).join('')
        : '<tr><td colspan="7" style="text-align:center;color:#a0aec0">No API downloads in this period</td></tr>';
    }

    // Top countries table
    const countryBody = document.querySelector('#fwapi-country-table tbody');
    const countries = data.by_country || [];
    if (countryBody) {
      countryBody.innerHTML = countries.length
        ? countries.map((c) => `<tr>
            <td><strong>${escHtml(c.country)}</strong></td>
            <td>${Number(c.downloads || 0).toLocaleString()}</td>
            <td>${Number(c.users || 0).toLocaleString()}</td>
          </tr>`).join('')
        : '<tr><td colspan="3" style="text-align:center;color:#a0aec0">No country data yet</td></tr>';
    }

    // Recent activity table
    const recentBody = document.querySelector('#fwapi-recent-table tbody');
    const recent = data.recent || [];
    if (recentBody) {
      recentBody.innerHTML = recent.length
        ? recent.map((e) => {
            const label = e.event_name.replace(/^api_flash_/, 'flash ').replace('firmware_download', 'download');
            const toolStr = e.client_version ? `${e.source} (${e.client_version})` : e.source;
            const target = [e.board, e.version].filter(Boolean).join(' · ') || '-';
            return `<tr>
              <td style="white-space:nowrap">${fmtDateTime(e.timestamp)}</td>
              <td>${escHtml(label)}</td>
              <td><code>${escHtml(toolStr)}</code></td>
              <td>${escHtml(target)}</td>
              <td>${escHtml(e.country || '-')}</td>
            </tr>`;
          }).join('')
        : '<tr><td colspan="5" style="text-align:center;color:#a0aec0">No recent API activity</td></tr>';
    }
  }

  window.toggleArchivedFirmwareKeys = function () {
    const el = document.getElementById('fwapi-show-archived');
    showArchivedKeys = Boolean(el && el.checked);
    void loadFirmwareApiKeys();
  };

  window.loadFirmwareApiKeys = async function () {
    const tbody = document.querySelector('#fl-keys-table tbody');
    const errEl = document.getElementById('fl-keys-error');
    const archLabel = document.getElementById('fwapi-archived-label');
    if (!tbody) return;
    if (errEl) errEl.textContent = '';
    try {
      const data = await keysApi('/admin/firmware-keys' + (showArchivedKeys ? '?archived=1' : ''));
      const keys = data.keys || [];
      if (archLabel) archLabel.textContent = `Show Archived (${Number(data.archived_count || 0)})`;
      if (!showArchivedKeys) {
        updatePendingBadge(keys.filter((k) => k.status === 'pending').length);
      }
      if (!keys.length) {
        tbody.innerHTML = showArchivedKeys
          ? '<tr><td colspan="7" style="text-align:center;color:#a0aec0">No archived keys</td></tr>'
          : '<tr><td colspan="7" style="text-align:center;color:#a0aec0">No developer API keys or requests yet</td></tr>';
        return;
      }
      tbody.innerHTML = keys.map((k) => {
        const projectLink = k.project_url
          ? `<a href="${escHtml(k.project_url)}" target="_blank" rel="noopener">${escHtml(k.project_name)}</a>`
          : escHtml(k.project_name);
        const notesLine = k.notes ? `<div style="font-size:11px;color:#718096;margin-top:2px">${escHtml(k.notes)}</div>` : '';
        let actions = '';
        if (k.archived_at) {
          actions = `<button type="button" class="btn btn-sm btn-secondary" onclick="firmwareKeyAction(${k.id},'unarchive','${escHtml(k.src)}')">Unarchive</button>`;
        } else if (k.status === 'pending') {
          actions =
            `<button type="button" class="btn btn-sm btn-primary" onclick="firmwareKeyAction(${k.id},'approve','${escHtml(k.src)}')">Approve &amp; Email</button> ` +
            `<button type="button" class="btn btn-sm btn-secondary" onclick="firmwareKeyAction(${k.id},'reject','${escHtml(k.src)}')">Reject</button>`;
        } else if (k.status === 'active') {
          actions =
            `<button type="button" class="btn btn-sm btn-secondary" onclick="firmwareKeyAction(${k.id},'rotate','${escHtml(k.src)}')">Rotate &amp; Email</button> ` +
            `<button type="button" class="btn btn-sm btn-danger" onclick="firmwareKeyAction(${k.id},'revoke','${escHtml(k.src)}')">Revoke</button>`;
        } else if (k.status === 'revoked' || k.status === 'rejected') {
          actions = `<button type="button" class="btn btn-sm btn-secondary" onclick="firmwareKeyAction(${k.id},'archive','${escHtml(k.src)}')">Archive</button>`;
        }
        return `<tr>
          <td><strong><code>${escHtml(k.src)}</code></strong></td>
          <td>${projectLink}${notesLine}</td>
          <td>${escHtml(k.contact_email || '-')}</td>
          <td>${statusBadge(k.status)}${k.key_prefix ? `<div style="font-size:11px;color:#718096;margin-top:2px"><code>${escHtml(k.key_prefix)}...</code></div>` : ''}</td>
          <td>${Number(k.downloads || 0).toLocaleString()}</td>
          <td>${fmtDate(k.last_used_at || k.created_at)}</td>
          <td style="white-space:nowrap">${actions || '-'}</td>
        </tr>`;
      }).join('');
    } catch (err) {
      if (errEl) errEl.textContent = 'Failed to load API keys: ' + err.message;
    }
  };

  window.setFirmwareApiDateFilter = function (days, btn) {
    firmwareApiDays = days;
    const wrap = btn && btn.parentElement;
    if (wrap) wrap.querySelectorAll('.filter-btn').forEach((b) => b.classList.remove('active'));
    if (btn) btn.classList.add('active');
    void loadFirmwareApiSection();
  };

  async function loadFirmwareApiSettings() {
    const autoEl = document.getElementById('fwapi-toggle-auto-approve');
    const emailEl = document.getElementById('fwapi-toggle-email-enabled');
    if (!autoEl && !emailEl) return;
    try {
      const s = await keysApi('/admin/firmware-api/settings');
      if (autoEl) autoEl.checked = Boolean(s.auto_approve);
      if (emailEl) emailEl.checked = s.email_enabled !== false;
    } catch (_) {
      // non-fatal
    }
  }

  window.updateFirmwareApiSettings = async function () {
    if (exampleReadOnly()) return;
    const autoEl = document.getElementById('fwapi-toggle-auto-approve');
    const emailEl = document.getElementById('fwapi-toggle-email-enabled');
    const statusEl = document.getElementById('fwapi-settings-status');
    const payload = {
      auto_approve: Boolean(autoEl && autoEl.checked),
      email_enabled: Boolean(emailEl && emailEl.checked),
    };
    if (statusEl) statusEl.textContent = 'Saving...';
    try {
      const saved = await keysApi('/admin/firmware-api/settings', 'POST', payload);
      if (autoEl) autoEl.checked = Boolean(saved.auto_approve);
      if (emailEl) emailEl.checked = saved.email_enabled !== false;
      if (statusEl) {
        statusEl.textContent = saved.auto_approve && !saved.email_enabled
          ? 'Saved (auto-approve needs Resend Email on)'
          : 'Saved';
        setTimeout(() => { if (statusEl.textContent.startsWith('Saved')) statusEl.textContent = ''; }, 3000);
      }
    } catch (err) {
      if (statusEl) statusEl.textContent = 'Save failed: ' + err.message;
    }
  };

  window.loadFirmwareApiSection = async function () {
    const ld = document.getElementById('fwapi-loading');
    const ct = document.getElementById('fwapi-content');
    const errEl = document.getElementById('fwapi-error');
    if (ld) ld.style.display = 'block';
    if (ct) ct.style.display = 'none';
    if (errEl) errEl.textContent = '';
    try {
      const q = firmwareApiDays === 'all' ? '?days=all' : `?days=${firmwareApiDays}`;
      const [analytics] = await Promise.all([
        keysApi('/admin/firmware-api/analytics' + q),
        loadFirmwareApiKeys(),
        loadFirmwareApiSettings(),
      ]);
      renderAnalytics(analytics);
      if (ld) ld.style.display = 'none';
      if (ct) ct.style.display = 'block';
    } catch (err) {
      if (ld) ld.style.display = 'none';
      if (errEl) errEl.textContent = 'Failed to load Firmware API analytics: ' + err.message;
    }
  };

  window.firmwareKeyAction = async function (id, action, src) {
    if (exampleReadOnly()) return;
    const labels = {
      approve: `Approve "${src}" and generate/email an API key?`,
      reject: `Reject the API key request for "${src}"?`,
      rotate: `Rotate the API key for "${src}"? The previous key will stop working immediately.`,
      revoke: `Revoke the API key for "${src}"? Downloads using this key will immediately fail.`,
      archive: `Archive "${src}"? It will move out of the main list into Archived.`,
      unarchive: `Move "${src}" back to the main list?`,
    };
    if (!confirm(labels[action] || `Run ${action}?`)) return;
    try {
      const res = await keysApi(`/admin/firmware-keys/${id}/${action}`, 'POST', {});
      if (res.key) showIssuedKey(res);
      await loadFirmwareApiSection();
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
      await loadFirmwareApiSection();
    } catch (err) {
      alert('Could not create key: ' + err.message);
    }
  };
})();
