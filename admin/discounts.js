// Admin Discount Code Manager & Usage Analytics

let allDiscountCodes = [];
let discountProductsCache = [];
let discountDateRange = '30';
let discountStatusFilter = 'all';
let discountSearchQuery = '';
let discountChartInstance = null;
let editingDiscountId = null;

function setDiscountDateRange(days, btn) {
    discountDateRange = String(days);
    document.querySelectorAll('#section-discounts .discount-range-btn').forEach(b => b.classList.remove('active'));
    if (btn) btn.classList.add('active');
    loadDiscountAnalytics();
}

function setDiscountStatusFilter(status, btn) {
    discountStatusFilter = status;
    document.querySelectorAll('#section-discounts .discount-status-btn').forEach(b => b.classList.remove('active'));
    if (btn) btn.classList.add('active');
    renderDiscountTable();
}

function onDiscountSearchInput(val) {
    discountSearchQuery = String(val || '').trim().toLowerCase();
    renderDiscountTable();
}

async function loadDiscounts() {
    await Promise.all([loadDiscountList(), loadDiscountAnalytics()]);
}

async function loadDiscountList() {
    const ld = document.getElementById('discounts-loading');
    const tb = document.getElementById('discounts-table');
    const em = document.getElementById('discounts-empty');
    if (ld) ld.style.display = 'block';
    if (tb) tb.style.display = 'none';
    if (em) em.style.display = 'none';
    try {
        const d = await storeApi('/api/discounts');
        allDiscountCodes = Array.isArray(d.discounts) ? d.discounts : [];
        if (ld) ld.style.display = 'none';
        renderDiscountTable();
    } catch (e) {
        if (ld) ld.innerHTML = '<div class="error-text">Failed to load discount codes: ' + escHtml(e.message) + '</div>';
    }
}

async function loadDiscountAnalytics() {
    const errEl = document.getElementById('discount-analytics-error');
    if (errEl) errEl.textContent = '';
    try {
        const d = await storeApi('/api/discounts/analytics?days=' + encodeURIComponent(discountDateRange));
        const s = d.summary || {};
        const set = (id, html) => { const el = document.getElementById(id); if (el) el.innerHTML = html; };
        const setTxt = (id, txt) => { const el = document.getElementById(id); if (el) el.textContent = txt; };

        setTxt('disc-kpi-active', String(s.active_codes ?? 0));
        setTxt('disc-kpi-total-sub', `${s.total_codes ?? 0} total code${s.total_codes === 1 ? '' : 's'}`);
        setTxt('disc-kpi-redemptions', String(s.total_redemptions ?? 0));
        setTxt('disc-kpi-rate-sub', `${s.discounted_order_rate ?? 0}% of orders (${s.discounted_orders ?? 0}/${s.total_orders ?? 0})`);
        set('disc-kpi-saved', '&pound;' + Number(s.total_discount_given || 0).toFixed(2));
        set('disc-kpi-avg-sub', s.total_redemptions > 0 ? 'Avg &pound;' + Number(s.avg_discount || 0).toFixed(2) + ' / use' : 'No redemptions in period');
        set('disc-kpi-revenue', '&pound;' + Number(s.attributed_revenue || 0).toFixed(2));

        renderDiscountChart(d.time_series || []);
        renderTopCodesTable(d.top_codes || []);
        renderRecentRedemptions(d.recent_redemptions || []);
    } catch (e) {
        if (errEl) errEl.textContent = 'Analytics unavailable: ' + e.message;
    }
}

function formatDiscountStatusBadge(status) {
    const map = {
        active: ['status-shipped', 'Active'],
        scheduled: ['status-label_created', 'Scheduled'],
        expired: ['status-cancelled', 'Expired'],
        exhausted: ['status-refunded', 'Limit Reached'],
        disabled: ['status-completed', 'Disabled']
    };
    const [cls, label] = map[status] || ['status-completed', status || 'Unknown'];
    return `<span class="status-badge ${cls}">${escHtml(label)}</span>`;
}

function formatDiscountDateShort(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

function renderDiscountTable() {
    const tb = document.getElementById('discounts-table');
    const bd = document.getElementById('discounts-body');
    const em = document.getElementById('discounts-empty');
    if (!tb || !bd || !em) return;

    const filtered = allDiscountCodes.filter(c => {
        if (discountStatusFilter !== 'all' && c.status !== discountStatusFilter) return false;
        if (discountSearchQuery) {
            const hay = `${c.code} ${c.description || ''} ${c.label || ''}`.toLowerCase();
            if (!hay.includes(discountSearchQuery)) return false;
        }
        return true;
    });

    if (filtered.length === 0) {
        tb.style.display = 'none';
        em.style.display = 'block';
        em.textContent = allDiscountCodes.length === 0
            ? 'No discount codes yet. Click "+ New Discount Code" to create one.'
            : 'No discount codes match your current filter.';
        return;
    }

    em.style.display = 'none';
    tb.style.display = 'table';
    bd.innerHTML = filtered.map(c => {
        const rules = [];
        if (c.min_order_amount > 0) rules.push(`Min £${c.min_order_amount.toFixed(2)}`);
        if (c.max_uses_per_customer) rules.push(`${c.max_uses_per_customer}/customer`);
        if (Array.isArray(c.product_ids) && c.product_ids.length > 0) {
            rules.push(`${c.product_ids.length} product${c.product_ids.length === 1 ? '' : 's'}`);
        } else {
            rules.push('All products');
        }
        const usagePct = c.max_uses ? Math.min(100, Math.round((c.redemption_count / c.max_uses) * 100)) : 0;
        const usageHtml = c.max_uses
            ? `<div><strong>${c.redemption_count}</strong> / ${c.max_uses}</div><div class="discount-usage-bar"><span style="width:${usagePct}%"></span></div>`
            : `<strong>${c.redemption_count}</strong> <span style="color:#a0aec0;font-size:11px">/ &infin;</span>`;
        const dates = [];
        if (c.starts_at) dates.push('From ' + formatDiscountDateShort(c.starts_at));
        if (c.expires_at) dates.push('Ends ' + formatDiscountDateShort(c.expires_at));
        const datesHtml = dates.length ? dates.join('<br>') : '<span style="color:#a0aec0">No expiry</span>';

        return `<tr style="${c.status === 'disabled' ? 'opacity:0.65' : ''}">
            <td>
                <div style="display:flex;align-items:center;gap:6px">
                    <code class="discount-code-pill" onclick="copyDiscountCode('${escHtml(c.code)}', this)" title="Click to copy code">${escHtml(c.code)}</code>
                </div>
                ${c.description ? `<div style="font-size:12px;color:#718096;margin-top:3px">${escHtml(c.description)}</div>` : ''}
            </td>
            <td>
                <strong>${escHtml(c.label)}</strong>
                <div style="font-size:11px;color:#718096;margin-top:2px">${escHtml(rules.join(' · '))}</div>
            </td>
            <td>${usageHtml}</td>
            <td>&pound;${Number(c.total_discount_given || 0).toFixed(2)}</td>
            <td>&pound;${Number(c.attributed_revenue || 0).toFixed(2)}</td>
            <td>${formatDiscountStatusBadge(c.status)}</td>
            <td style="font-size:12px">${datesHtml}</td>
            <td style="white-space:nowrap">
                <button class="btn btn-sm btn-secondary" onclick="openDiscountModal(${c.id})">Edit</button>
                <button class="btn btn-sm ${c.active ? 'btn-secondary' : 'btn-success'}" onclick="toggleDiscountActive(${c.id}, ${!c.active})">${c.active ? 'Disable' : 'Enable'}</button>
                ${c.redemption_count === 0 ? `<button class="btn btn-sm btn-danger" onclick="deleteDiscountCode(${c.id}, '${escHtml(c.code)}')">Delete</button>` : ''}
            </td>
        </tr>`;
    }).join('');
}

function copyDiscountCode(code, el) {
    if (navigator.clipboard) navigator.clipboard.writeText(code).catch(() => {});
    if (el) {
        const orig = el.textContent;
        el.textContent = 'Copied!';
        setTimeout(() => { el.textContent = orig; }, 1100);
    }
}

function renderDiscountChart(series) {
    const ctx = document.getElementById('disc-usage-chart');
    if (!ctx || typeof Chart === 'undefined') return;
    if (discountChartInstance) { discountChartInstance.destroy(); discountChartInstance = null; }
    const emptyEl = document.getElementById('disc-chart-empty');
    if (!series.length) {
        if (emptyEl) emptyEl.style.display = 'block';
        ctx.style.display = 'none';
        return;
    }
    if (emptyEl) emptyEl.style.display = 'none';
    ctx.style.display = 'block';
    discountChartInstance = new Chart(ctx, {
        type: 'bar',
        data: {
            labels: series.map(d => d.date),
            datasets: [
                {
                    type: 'bar',
                    label: 'Redemptions',
                    data: series.map(d => d.redemptions),
                    backgroundColor: 'rgba(66, 153, 225, 0.72)',
                    borderRadius: 4,
                    yAxisID: 'y'
                },
                {
                    type: 'line',
                    label: 'Discount Given (£)',
                    data: series.map(d => d.discount_given),
                    borderColor: '#48bb78',
                    backgroundColor: 'rgba(72, 187, 120, 0.12)',
                    fill: true,
                    tension: 0.3,
                    borderWidth: 2,
                    pointRadius: 3,
                    yAxisID: 'y1'
                }
            ]
        },
        options: {
            responsive: true,
            interaction: { mode: 'index', intersect: false },
            scales: {
                y: { beginAtZero: true, ticks: { precision: 0 }, title: { display: true, text: 'Redemptions' } },
                y1: { beginAtZero: true, position: 'right', grid: { drawOnChartArea: false }, ticks: { callback: v => '£' + v }, title: { display: true, text: 'GBP (£)' } },
                x: { grid: { display: false } }
            }
        }
    });
}

function renderTopCodesTable(rows) {
    const tb = document.getElementById('disc-top-body');
    const tbl = document.getElementById('disc-top-table');
    const em = document.getElementById('disc-top-empty');
    if (!tb || !tbl || !em) return;
    if (!rows.length) {
        tbl.style.display = 'none';
        em.style.display = 'block';
        return;
    }
    em.style.display = 'none';
    tbl.style.display = 'table';
    tb.innerHTML = rows.map(r => `<tr>
        <td><code class="discount-code-pill">${escHtml(r.code)}</code></td>
        <td><strong>${r.redemptions}</strong></td>
        <td>&pound;${Number(r.discount_given || 0).toFixed(2)}</td>
        <td>&pound;${Number(r.attributed_revenue || 0).toFixed(2)}</td>
        <td style="font-size:12px;color:#718096">${r.last_used_at ? escHtml(new Date(r.last_used_at).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })) : '-'}</td>
    </tr>`).join('');
}

function renderRecentRedemptions(rows) {
    const tb = document.getElementById('disc-recent-body');
    const tbl = document.getElementById('disc-recent-table');
    const em = document.getElementById('disc-recent-empty');
    if (!tb || !tbl || !em) return;
    if (!rows.length) {
        tbl.style.display = 'none';
        em.style.display = 'block';
        return;
    }
    em.style.display = 'none';
    tbl.style.display = 'table';
    tb.innerHTML = rows.map(r => {
        const dt = r.created_at ? new Date(r.created_at).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '-';
        const orderCell = r.order_id
            ? `<a href="#" onclick="event.preventDefault();openDetail(${r.order_id})">#${escHtml(r.invoice_number || String(r.order_id))}</a>`
            : (r.invoice_number ? '#' + escHtml(r.invoice_number) : '-');
        return `<tr>
            <td style="font-size:12px;white-space:nowrap">${escHtml(dt)}</td>
            <td><code class="discount-code-pill">${escHtml(r.code)}</code></td>
            <td>${orderCell}</td>
            <td style="font-size:12px">${escHtml(r.customer_email || '-')}</td>
            <td style="color:#2f855a;font-weight:600">-&pound;${Number(r.discount_amount || 0).toFixed(2)}</td>
            <td>&pound;${Number(r.order_total || 0).toFixed(2)}</td>
            <td><span class="status-badge ${r.source === 'manual' ? 'status-label_created' : 'status-completed'}">${escHtml(r.source || 'checkout')}</span></td>
        </tr>`;
    }).join('');
}

function toDatetimeLocalValue(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const pad = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function generateRandomDiscountCode() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let out = 'FPV-';
    for (let i = 0; i < 6; i++) out += chars[Math.floor(Math.random() * chars.length)];
    document.getElementById('disc-form-code').value = out;
}

function onDiscountTypeChange() {
    const type = document.getElementById('disc-form-type').value;
    const wrap = document.getElementById('disc-form-value-wrap');
    const lbl = document.getElementById('disc-form-value-label');
    const input = document.getElementById('disc-form-value');
    if (type === 'free_shipping') {
        wrap.hidden = true;
        input.value = '0';
    } else if (type === 'percent') {
        wrap.hidden = false;
        lbl.textContent = 'Percentage Off (%)';
        input.max = '100';
        input.placeholder = 'e.g. 15';
    } else {
        wrap.hidden = false;
        lbl.textContent = 'Fixed Amount Off (£)';
        input.removeAttribute('max');
        input.placeholder = 'e.g. 5.00';
    }
}

async function ensureDiscountProductsLoaded() {
    if (discountProductsCache.length) return discountProductsCache;
    try {
        const res = await storeApi('/api/inventory');
        discountProductsCache = (res.products || []).filter(p => p && p.active !== 0 && p.active !== false);
    } catch (e) {
        discountProductsCache = [];
    }
    return discountProductsCache;
}

function renderDiscountProductChecklist(selectedIds) {
    const container = document.getElementById('disc-form-products');
    if (!container) return;
    const selected = new Set(selectedIds || []);
    if (!discountProductsCache.length) {
        container.innerHTML = '<div style="font-size:12px;color:#718096">No products loaded. Leave unchecked to apply to all products.</div>';
        return;
    }
    container.innerHTML = discountProductsCache.map(p => `
        <label class="discount-product-option">
            <input type="checkbox" value="${escHtml(p.product_id)}" ${selected.has(p.product_id) ? 'checked' : ''}>
            <span>${escHtml(p.product_name)} <small style="color:#718096">(&pound;${Number(p.price || 0).toFixed(2)})</small></span>
        </label>
    `).join('');
}

async function openDiscountModal(id = null) {
    if (typeof exampleReadOnly === 'function' && exampleReadOnly()) return;
    editingDiscountId = id;
    const existing = id ? allDiscountCodes.find(c => c.id === id) : null;
    document.getElementById('disc-modal-title').textContent = existing ? `Edit Discount: ${existing.code}` : 'New Discount Code';
    document.getElementById('disc-form-submit').textContent = existing ? 'Save Changes' : 'Create Discount Code';
    document.getElementById('disc-form-error').textContent = '';

    document.getElementById('disc-form-code').value = existing ? existing.code : '';
    document.getElementById('disc-form-desc').value = existing ? (existing.description || '') : '';
    document.getElementById('disc-form-type').value = existing ? existing.type : 'percent';
    document.getElementById('disc-form-value').value = existing ? String(existing.value || '') : '10';
    document.getElementById('disc-form-min').value = existing && existing.min_order_amount > 0 ? String(existing.min_order_amount) : '';
    document.getElementById('disc-form-max-uses').value = existing && existing.max_uses ? String(existing.max_uses) : '';
    document.getElementById('disc-form-per-cust').value = existing && existing.max_uses_per_customer ? String(existing.max_uses_per_customer) : '';
    document.getElementById('disc-form-starts').value = existing ? toDatetimeLocalValue(existing.starts_at) : '';
    document.getElementById('disc-form-expires').value = existing ? toDatetimeLocalValue(existing.expires_at) : '';
    document.getElementById('disc-form-active').checked = existing ? Boolean(existing.active) : true;
    onDiscountTypeChange();

    document.getElementById('discount-modal').classList.add('open');
    document.body.classList.add('no-scroll');

    await ensureDiscountProductsLoaded();
    renderDiscountProductChecklist(existing ? existing.product_ids : []);
}

function closeDiscountModal() {
    document.getElementById('discount-modal').classList.remove('open');
    document.body.classList.remove('no-scroll');
}

async function saveDiscountCode() {
    if (typeof exampleReadOnly === 'function' && exampleReadOnly()) return;
    const err = document.getElementById('disc-form-error');
    const btn = document.getElementById('disc-form-submit');
    err.textContent = '';

    const code = document.getElementById('disc-form-code').value.trim().toUpperCase();
    const description = document.getElementById('disc-form-desc').value.trim();
    const type = document.getElementById('disc-form-type').value;
    const value = type === 'free_shipping' ? 0 : parseFloat(document.getElementById('disc-form-value').value);
    const minRaw = document.getElementById('disc-form-min').value.trim();
    const maxUsesRaw = document.getElementById('disc-form-max-uses').value.trim();
    const perCustRaw = document.getElementById('disc-form-per-cust').value.trim();
    const startsRaw = document.getElementById('disc-form-starts').value.trim();
    const expiresRaw = document.getElementById('disc-form-expires').value.trim();
    const active = document.getElementById('disc-form-active').checked;
    const product_ids = Array.from(document.querySelectorAll('#disc-form-products input[type="checkbox"]:checked')).map(cb => cb.value);

    const payload = {
        code,
        description,
        type,
        value: Number.isFinite(value) ? value : 0,
        min_order_amount: minRaw === '' ? 0 : parseFloat(minRaw),
        max_uses: maxUsesRaw === '' ? null : parseInt(maxUsesRaw, 10),
        max_uses_per_customer: perCustRaw === '' ? null : parseInt(perCustRaw, 10),
        starts_at: startsRaw ? new Date(startsRaw).toISOString() : null,
        expires_at: expiresRaw ? new Date(expiresRaw).toISOString() : null,
        product_ids,
        active
    };

    btn.disabled = true;
    const prevLabel = btn.textContent;
    btn.textContent = 'Saving...';
    try {
        const path = editingDiscountId ? `/api/discounts/${editingDiscountId}` : '/api/discounts';
        const method = editingDiscountId ? 'PUT' : 'POST';
        const res = await storeApi(path, method, payload);
        if (res.error) throw new Error(res.error);
        closeDiscountModal();
        await loadDiscounts();
    } catch (e) {
        err.textContent = e.message || 'Failed to save discount code';
    } finally {
        btn.disabled = false;
        btn.textContent = prevLabel;
    }
}

async function toggleDiscountActive(id, nextActive) {
    if (typeof exampleReadOnly === 'function' && exampleReadOnly()) return;
    try {
        const res = await storeApi(`/api/discounts/${id}`, 'PUT', { active: nextActive });
        if (res.error) throw new Error(res.error);
        await loadDiscounts();
    } catch (e) {
        alert('Failed to update discount: ' + e.message);
    }
}

async function deleteDiscountCode(id, code) {
    if (typeof exampleReadOnly === 'function' && exampleReadOnly()) return;
    if (!confirm(`Delete unused discount code "${code}"?`)) return;
    try {
        const res = await storeApi(`/api/discounts/${id}`, 'DELETE');
        if (res.error) throw new Error(res.error);
        await loadDiscounts();
    } catch (e) {
        alert('Failed to delete discount: ' + e.message);
    }
}
