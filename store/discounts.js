// Discount codes engine, validation, redemption logging, and admin analytics

const VALID_TYPES = new Set(['percent', 'fixed', 'free_shipping']);
const CODE_PATTERN = /^[A-Z0-9_-]{2,40}$/;

function json(data, corsHeaders, status = 200) {
    return new Response(JSON.stringify(data), {
        status,
        headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
    });
}

export function normalizeDiscountCode(raw) {
    return String(raw || '').trim().toUpperCase().replace(/\s+/g, '');
}

export function formatDiscountLabel(type, value) {
    const n = Number(value) || 0;
    if (type === 'free_shipping') return 'Free shipping';
    if (type === 'percent') {
        const clean = Number.isInteger(n) ? String(n) : Number(n.toFixed(2)).toString();
        return `${clean}% off`;
    }
    return `£${n.toFixed(2)} off`;
}

function parseIsoOrNull(raw) {
    if (raw === undefined || raw === null || String(raw).trim() === '') return null;
    const d = new Date(raw);
    if (Number.isNaN(d.getTime())) return undefined; // invalid sentinel
    return d.toISOString();
}

function parseOptionalPositiveInt(raw) {
    if (raw === undefined || raw === null || String(raw).trim() === '') return null;
    const n = Number(raw);
    if (!Number.isInteger(n) || n < 1 || n > 1000000) return undefined;
    return n;
}

function parseProductIds(raw) {
    if (raw === undefined || raw === null) return [];
    let arr = raw;
    if (typeof raw === 'string') {
        try { arr = JSON.parse(raw); } catch { return []; }
    }
    if (!Array.isArray(arr)) return undefined;
    const cleaned = [...new Set(arr.map(v => String(v || '').trim()).filter(Boolean))];
    return cleaned;
}

export function computeDiscountStatus(row, redemptionCount = 0, now = new Date()) {
    if (!row.active) return 'disabled';
    if (row.starts_at && new Date(row.starts_at) > now) return 'scheduled';
    if (row.expires_at && new Date(row.expires_at) <= now) return 'expired';
    if (row.max_uses !== null && row.max_uses !== undefined && redemptionCount >= Number(row.max_uses)) return 'exhausted';
    return 'active';
}

export function parseDiscountRow(row, stats = null, now = new Date()) {
    if (!row) return null;
    const productIds = parseProductIds(row.product_ids) || [];
    const redemptions = stats ? Number(stats.redemption_count || 0) : Number(row.redemption_count || 0);
    const totalDiscountGiven = stats ? Number(stats.total_discount_given || 0) : Number(row.total_discount_given || 0);
    const attributedRevenue = stats ? Number(stats.attributed_revenue || 0) : Number(row.attributed_revenue || 0);
    const lastUsedAt = stats ? (stats.last_used_at || null) : (row.last_used_at || null);
    return {
        id: row.id,
        code: row.code,
        description: row.description || '',
        type: row.type,
        value: Number(row.value || 0),
        label: formatDiscountLabel(row.type, row.value),
        min_order_amount: Number(row.min_order_amount || 0),
        max_uses: row.max_uses === null || row.max_uses === undefined ? null : Number(row.max_uses),
        max_uses_per_customer: row.max_uses_per_customer === null || row.max_uses_per_customer === undefined ? null : Number(row.max_uses_per_customer),
        product_ids: productIds,
        starts_at: row.starts_at || null,
        expires_at: row.expires_at || null,
        active: Boolean(row.active),
        status: computeDiscountStatus(row, redemptions, now),
        redemption_count: redemptions,
        total_discount_given: Number(totalDiscountGiven.toFixed(2)),
        attributed_revenue: Number(attributedRevenue.toFixed(2)),
        last_used_at: lastUsedAt,
        created_at: row.created_at || null,
        updated_at: row.updated_at || null
    };
}

export function validateDiscountPayload(body, existing = null) {
    if (!body || typeof body !== 'object') return { error: 'Invalid discount payload' };

    const code = body.code !== undefined
        ? normalizeDiscountCode(body.code)
        : (existing ? existing.code : '');
    if (!CODE_PATTERN.test(code)) {
        return { error: 'Code must be 2-40 characters using letters, numbers, hyphens, or underscores' };
    }

    const type = body.type !== undefined ? String(body.type).trim() : (existing ? existing.type : '');
    if (!VALID_TYPES.has(type)) {
        return { error: 'Type must be percent, fixed, or free_shipping' };
    }

    let value = body.value !== undefined ? Number(body.value) : (existing ? Number(existing.value) : 0);
    if (type === 'free_shipping') {
        value = 0;
    } else if (type === 'percent') {
        if (!Number.isFinite(value) || value <= 0 || value > 100) {
            return { error: 'Percentage discount must be between 1 and 100' };
        }
        value = Number(value.toFixed(2));
    } else if (type === 'fixed') {
        if (!Number.isFinite(value) || value <= 0 || value > 10000) {
            return { error: 'Fixed discount must be greater than £0.00' };
        }
        value = Number(value.toFixed(2));
    }

    const minOrderAmount = body.min_order_amount !== undefined
        ? (body.min_order_amount === '' || body.min_order_amount === null ? 0 : Number(body.min_order_amount))
        : (existing ? Number(existing.min_order_amount || 0) : 0);
    if (!Number.isFinite(minOrderAmount) || minOrderAmount < 0 || minOrderAmount > 100000) {
        return { error: 'Minimum order amount must be £0 or more' };
    }

    const maxUses = body.max_uses !== undefined
        ? parseOptionalPositiveInt(body.max_uses)
        : (existing ? existing.max_uses : null);
    if (maxUses === undefined) {
        return { error: 'Max uses must be a whole number of at least 1, or left blank for unlimited' };
    }

    const maxUsesPerCustomer = body.max_uses_per_customer !== undefined
        ? parseOptionalPositiveInt(body.max_uses_per_customer)
        : (existing ? existing.max_uses_per_customer : null);
    if (maxUsesPerCustomer === undefined) {
        return { error: 'Per-customer limit must be a whole number of at least 1, or left blank for unlimited' };
    }

    const productIds = body.product_ids !== undefined
        ? parseProductIds(body.product_ids)
        : (existing ? parseProductIds(existing.product_ids) : []);
    if (productIds === undefined) {
        return { error: 'product_ids must be an array of product IDs' };
    }

    const startsAt = body.starts_at !== undefined
        ? parseIsoOrNull(body.starts_at)
        : (existing ? existing.starts_at : null);
    if (startsAt === undefined) {
        return { error: 'Invalid start date' };
    }

    const expiresAt = body.expires_at !== undefined
        ? parseIsoOrNull(body.expires_at)
        : (existing ? existing.expires_at : null);
    if (expiresAt === undefined) {
        return { error: 'Invalid expiry date' };
    }

    if (startsAt && expiresAt && new Date(expiresAt) <= new Date(startsAt)) {
        return { error: 'Expiry date must be after the start date' };
    }

    const active = body.active !== undefined
        ? (body.active === true || body.active === 1 || body.active === '1' ? 1 : 0)
        : (existing ? (existing.active ? 1 : 0) : 1);

    const description = body.description !== undefined
        ? String(body.description || '').trim().slice(0, 240)
        : (existing ? (existing.description || '') : '');

    return {
        value: {
            code,
            description,
            type,
            value,
            min_order_amount: Number(minOrderAmount.toFixed(2)),
            max_uses: maxUses,
            max_uses_per_customer: maxUsesPerCustomer,
            product_ids: JSON.stringify(productIds),
            starts_at: startsAt,
            expires_at: expiresAt,
            active
        }
    };
}

export async function evaluateDiscountCode(db, { code, items = [], shippingAmount = 0, customerEmail = '', now = new Date() }) {
    const normalized = normalizeDiscountCode(code);
    if (!normalized) return { valid: false, error: 'Please enter a discount code' };

    const row = await db.prepare('SELECT * FROM discount_codes WHERE code = ?').bind(normalized).first();
    if (!row) return { valid: false, error: 'Discount code not found' };
    if (!row.active) return { valid: false, error: 'This discount code is no longer active' };

    if (row.starts_at && new Date(row.starts_at) > now) {
        return { valid: false, error: 'This discount code is not active yet' };
    }
    if (row.expires_at && new Date(row.expires_at) <= now) {
        return { valid: false, error: 'This discount code has expired' };
    }

    if (row.max_uses !== null && row.max_uses !== undefined) {
        const usage = await db.prepare(
            'SELECT COUNT(*) as cnt FROM discount_redemptions WHERE discount_code_id = ?'
        ).bind(row.id).first();
        if (Number(usage?.cnt || 0) >= Number(row.max_uses)) {
            return { valid: false, error: 'This discount code has reached its usage limit' };
        }
    }

    const normalizedEmail = String(customerEmail || '').trim().toLowerCase();
    if (row.max_uses_per_customer !== null && row.max_uses_per_customer !== undefined && normalizedEmail) {
        const emailUsage = await db.prepare(
            'SELECT COUNT(*) as cnt FROM discount_redemptions WHERE discount_code_id = ? AND LOWER(customer_email) = ?'
        ).bind(row.id, normalizedEmail).first();
        if (Number(emailUsage?.cnt || 0) >= Number(row.max_uses_per_customer)) {
            return { valid: false, error: 'You have already used this discount code the maximum number of times' };
        }
    }

    const allowedProducts = parseProductIds(row.product_ids) || [];
    const eligibleItems = allowedProducts.length > 0
        ? items.filter(item => allowedProducts.includes(String(item.id || '')))
        : items;

    if (allowedProducts.length > 0 && eligibleItems.length === 0) {
        return { valid: false, error: 'This discount code does not apply to the items in your cart' };
    }

    const cartSubtotalPence = items.reduce((sum, item) => {
        const line = item.totalPrice !== undefined ? Number(item.totalPrice) : (Number(item.price || 0) * Number(item.quantity || 1));
        return sum + Math.max(0, Math.round(line * 100));
    }, 0);

    const eligibleSubtotalPence = eligibleItems.reduce((sum, item) => {
        const line = item.totalPrice !== undefined ? Number(item.totalPrice) : (Number(item.price || 0) * Number(item.quantity || 1));
        return sum + Math.max(0, Math.round(line * 100));
    }, 0);

    const minSpendPence = Math.round(Number(row.min_order_amount || 0) * 100);
    const spendBasisPence = allowedProducts.length > 0 ? eligibleSubtotalPence : cartSubtotalPence;
    if (minSpendPence > 0 && spendBasisPence < minSpendPence) {
        return {
            valid: false,
            error: `Minimum spend of £${Number(row.min_order_amount).toFixed(2)} required for this code`
        };
    }

    const shippingPence = Math.max(0, Math.round((Number(shippingAmount) || 0) * 100));
    let productDiscountPence = 0;
    let shippingDiscountPence = 0;

    if (row.type === 'percent') {
        productDiscountPence = Math.min(eligibleSubtotalPence, Math.round(eligibleSubtotalPence * (Number(row.value) / 100)));
    } else if (row.type === 'fixed') {
        productDiscountPence = Math.min(eligibleSubtotalPence, Math.round(Number(row.value) * 100));
    } else if (row.type === 'free_shipping') {
        shippingDiscountPence = shippingPence;
    }

    const totalDiscountPence = productDiscountPence + shippingDiscountPence;

    return {
        valid: true,
        discount: parseDiscountRow(row),
        code: row.code,
        discountCodeId: row.id,
        type: row.type,
        value: Number(row.value || 0),
        label: formatDiscountLabel(row.type, row.value),
        freeShipping: row.type === 'free_shipping',
        productDiscountPence,
        shippingDiscountPence,
        totalDiscountPence,
        productDiscount: Number((productDiscountPence / 100).toFixed(2)),
        shippingDiscount: Number((shippingDiscountPence / 100).toFixed(2)),
        totalDiscount: Number((totalDiscountPence / 100).toFixed(2)),
        eligibleSubtotal: Number((eligibleSubtotalPence / 100).toFixed(2)),
        cartSubtotal: Number((cartSubtotalPence / 100).toFixed(2))
    };
}

export async function recordDiscountRedemption(db, {
    discountCodeId = null,
    code,
    orderId = null,
    invoiceNumber = null,
    stripeSessionId = null,
    customerEmail = '',
    discountAmount = 0,
    orderSubtotal = 0,
    orderTotal = 0,
    source = 'checkout'
}) {
    const normalized = normalizeDiscountCode(code);
    if (!normalized) return;

    let resolvedId = discountCodeId ? Number(discountCodeId) : null;
    if (!resolvedId) {
        const found = await db.prepare('SELECT id FROM discount_codes WHERE code = ?').bind(normalized).first();
        resolvedId = found?.id || null;
    }

    await db.prepare(`
        INSERT OR IGNORE INTO discount_redemptions
        (discount_code_id, code, order_id, invoice_number, stripe_session_id, customer_email, discount_amount, order_subtotal, order_total, source)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
        resolvedId,
        normalized,
        orderId,
        invoiceNumber,
        stripeSessionId,
        String(customerEmail || '').trim().toLowerCase(),
        Number((Number(discountAmount) || 0).toFixed(2)),
        Number((Number(orderSubtotal) || 0).toFixed(2)),
        Number((Number(orderTotal) || 0).toFixed(2)),
        source === 'manual' ? 'manual' : 'checkout'
    ).run();
}

export async function handleValidateDiscount(request, env, corsHeaders) {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
        return json({ valid: false, error: 'Invalid request' }, corsHeaders, 400);
    }

    const rawItems = Array.isArray(body.items) ? body.items : [];
    if (rawItems.length === 0) {
        return json({ valid: false, error: 'Your cart is empty' }, corsHeaders, 400);
    }

    // Always resolve prices server-side from inventory so clients cannot spoof totals
    const resolvedItems = [];
    for (const item of rawItems) {
        const product = await env.DB.prepare(
            "SELECT * FROM inventory WHERE product_id = ? AND active = 1 AND publication_status != 'draft' AND (publication_status != 'scheduled' OR julianday(release_at) <= julianday('now'))"
        ).bind(item.id).first();
        if (!product) {
            return json({ valid: false, error: `Product not found: ${item.id}` }, corsHeaders, 400);
        }
        const variants = JSON.parse(product.variants || '[]');
        const variant = variants.find(v => v.id === item.variantId);
        if ((variants.length && !variant) || (!variants.length && item.variantId)) {
            return json({ valid: false, error: 'Please select a valid product variant' }, corsHeaders, 400);
        }
        const price = variant ? Number(variant.price) : Number(product.price);
        const qty = Math.max(1, Number.parseInt(item.quantity, 10) || 1);
        resolvedItems.push({
            id: product.product_id,
            variantId: variant?.id || null,
            name: variant ? `${product.product_name} - ${variant.name}` : product.product_name,
            price,
            quantity: qty,
            totalPrice: Number((price * qty).toFixed(2))
        });
    }

    const result = await evaluateDiscountCode(env.DB, {
        code: body.code,
        items: resolvedItems,
        shippingAmount: Number(body.shippingAmount) || 0,
        customerEmail: body.customerEmail || ''
    });

    if (!result.valid) {
        return json({ valid: false, error: result.error }, corsHeaders, 400);
    }

    return json({
        valid: true,
        code: result.code,
        type: result.type,
        value: result.value,
        label: result.label,
        freeShipping: result.freeShipping,
        productDiscount: result.productDiscount,
        shippingDiscount: result.shippingDiscount,
        totalDiscount: result.totalDiscount,
        eligibleSubtotal: result.eligibleSubtotal,
        cartSubtotal: result.cartSubtotal
    }, corsHeaders);
}

export async function handleAdminDiscounts(request, env, corsHeaders) {
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method;

    // GET /api/discounts/analytics?days=30
    if (path === '/api/discounts/analytics' && method === 'GET') {
        const daysParam = url.searchParams.get('days') || '30';
        let redemptionDateFilter = '';
        let orderDateFilter = '';
        if (daysParam !== 'all') {
            const d = Math.max(1, Math.min(3650, Number.parseInt(daysParam, 10) || 30));
            redemptionDateFilter = ` WHERE created_at >= datetime('now', '-${d} days')`;
            orderDateFilter = ` AND created_at >= datetime('now', '-${d} days')`;
        }

        const codesResult = await env.DB.prepare('SELECT * FROM discount_codes ORDER BY created_at DESC').all();
        const allUsageResult = await env.DB.prepare(
            'SELECT discount_code_id, COUNT(*) as redemption_count FROM discount_redemptions GROUP BY discount_code_id'
        ).all();
        const allUsageMap = new Map((allUsageResult.results || []).map(r => [r.discount_code_id, Number(r.redemption_count || 0)]));

        const now = new Date();
        const activeCodesCount = (codesResult.results || []).filter(
            row => computeDiscountStatus(row, allUsageMap.get(row.id) || 0, now) === 'active'
        ).length;

        const periodSummary = await env.DB.prepare(`
            SELECT
                COUNT(*) as total_redemptions,
                COALESCE(SUM(discount_amount), 0) as total_discount_given,
                COALESCE(SUM(order_total), 0) as attributed_revenue,
                COALESCE(AVG(discount_amount), 0) as avg_discount
            FROM discount_redemptions${redemptionDateFilter}
        `).first();

        const validOrderStatuses = "('new','label_created','shipped','completed')";
        const orderStats = await env.DB.prepare(`
            SELECT
                COUNT(*) as total_orders,
                SUM(CASE WHEN discount_code IS NOT NULL AND discount_code != '' THEN 1 ELSE 0 END) as discounted_orders
            FROM orders
            WHERE status IN ${validOrderStatuses}
              AND (labels NOT LIKE '%"test"%' OR labels IS NULL)${orderDateFilter}
        `).first();

        const totalOrders = Number(orderStats?.total_orders || 0);
        const discountedOrders = Number(orderStats?.discounted_orders || 0);
        const discountedOrderRate = totalOrders > 0 ? Number(((discountedOrders / totalOrders) * 100).toFixed(1)) : 0;

        const timeSeries = await env.DB.prepare(`
            SELECT
                date(created_at) as date,
                COUNT(*) as redemptions,
                COALESCE(SUM(discount_amount), 0) as discount_given,
                COALESCE(SUM(order_total), 0) as revenue
            FROM discount_redemptions${redemptionDateFilter}
            GROUP BY date(created_at)
            ORDER BY date ASC
        `).all();

        const perCode = await env.DB.prepare(`
            SELECT
                code,
                discount_code_id,
                COUNT(*) as redemptions,
                COALESCE(SUM(discount_amount), 0) as discount_given,
                COALESCE(SUM(order_total), 0) as attributed_revenue,
                MAX(created_at) as last_used_at
            FROM discount_redemptions${redemptionDateFilter}
            GROUP BY code, discount_code_id
            ORDER BY redemptions DESC, attributed_revenue DESC
            LIMIT 25
        `).all();

        const recent = await env.DB.prepare(`
            SELECT id, discount_code_id, code, order_id, invoice_number, customer_email, discount_amount, order_subtotal, order_total, source, created_at
            FROM discount_redemptions${redemptionDateFilter}
            ORDER BY created_at DESC, id DESC
            LIMIT 40
        `).all();

        return json({
            days: daysParam,
            summary: {
                total_codes: (codesResult.results || []).length,
                active_codes: activeCodesCount,
                total_redemptions: Number(periodSummary?.total_redemptions || 0),
                total_discount_given: Number(Number(periodSummary?.total_discount_given || 0).toFixed(2)),
                attributed_revenue: Number(Number(periodSummary?.attributed_revenue || 0).toFixed(2)),
                avg_discount: Number(Number(periodSummary?.avg_discount || 0).toFixed(2)),
                total_orders: totalOrders,
                discounted_orders: discountedOrders,
                discounted_order_rate: discountedOrderRate
            },
            time_series: (timeSeries.results || []).map(r => ({
                date: r.date,
                redemptions: Number(r.redemptions || 0),
                discount_given: Number(Number(r.discount_given || 0).toFixed(2)),
                revenue: Number(Number(r.revenue || 0).toFixed(2))
            })),
            top_codes: (perCode.results || []).map(r => ({
                code: r.code,
                discount_code_id: r.discount_code_id,
                redemptions: Number(r.redemptions || 0),
                discount_given: Number(Number(r.discount_given || 0).toFixed(2)),
                attributed_revenue: Number(Number(r.attributed_revenue || 0).toFixed(2)),
                last_used_at: r.last_used_at
            })),
            recent_redemptions: (recent.results || []).map(r => ({
                ...r,
                discount_amount: Number(Number(r.discount_amount || 0).toFixed(2)),
                order_subtotal: Number(Number(r.order_subtotal || 0).toFixed(2)),
                order_total: Number(Number(r.order_total || 0).toFixed(2))
            }))
        }, corsHeaders);
    }

    // GET /api/discounts
    if (path === '/api/discounts' && method === 'GET') {
        const codes = await env.DB.prepare('SELECT * FROM discount_codes ORDER BY created_at DESC, id DESC').all();
        const stats = await env.DB.prepare(`
            SELECT
                discount_code_id,
                COUNT(*) as redemption_count,
                COALESCE(SUM(discount_amount), 0) as total_discount_given,
                COALESCE(SUM(order_total), 0) as attributed_revenue,
                MAX(created_at) as last_used_at
            FROM discount_redemptions
            GROUP BY discount_code_id
        `).all();
        const statsMap = new Map((stats.results || []).map(s => [s.discount_code_id, s]));
        const now = new Date();
        return json({
            discounts: (codes.results || []).map(row => parseDiscountRow(row, statsMap.get(row.id) || null, now))
        }, corsHeaders);
    }

    // POST /api/discounts
    if (path === '/api/discounts' && method === 'POST') {
        const body = await request.json().catch(() => null);
        const validated = validateDiscountPayload(body, null);
        if (validated.error) return json({ error: validated.error }, corsHeaders, 400);
        const d = validated.value;

        const dup = await env.DB.prepare('SELECT id FROM discount_codes WHERE code = ?').bind(d.code).first();
        if (dup) return json({ error: `Discount code "${d.code}" already exists` }, corsHeaders, 409);

        const res = await env.DB.prepare(`
            INSERT INTO discount_codes
            (code, description, type, value, min_order_amount, max_uses, max_uses_per_customer, product_ids, starts_at, expires_at, active)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).bind(
            d.code, d.description, d.type, d.value, d.min_order_amount,
            d.max_uses, d.max_uses_per_customer, d.product_ids,
            d.starts_at, d.expires_at, d.active
        ).run();

        const created = await env.DB.prepare('SELECT * FROM discount_codes WHERE id = ?')
            .bind(res.meta?.last_row_id).first();
        return json({ success: true, discount: parseDiscountRow(created) }, corsHeaders, 201);
    }

    // PUT /api/discounts/:id
    const idMatch = path.match(/^\/api\/discounts\/(\d+)$/);
    if (idMatch && method === 'PUT') {
        const id = Number(idMatch[1]);
        const existing = await env.DB.prepare('SELECT * FROM discount_codes WHERE id = ?').bind(id).first();
        if (!existing) return json({ error: 'Discount code not found' }, corsHeaders, 404);

        const body = await request.json().catch(() => null);
        const validated = validateDiscountPayload(body, existing);
        if (validated.error) return json({ error: validated.error }, corsHeaders, 400);
        const d = validated.value;

        if (d.code !== existing.code) {
            const dup = await env.DB.prepare('SELECT id FROM discount_codes WHERE code = ? AND id != ?').bind(d.code, id).first();
            if (dup) return json({ error: `Discount code "${d.code}" already exists` }, corsHeaders, 409);
        }

        await env.DB.prepare(`
            UPDATE discount_codes
            SET code = ?, description = ?, type = ?, value = ?, min_order_amount = ?,
                max_uses = ?, max_uses_per_customer = ?, product_ids = ?,
                starts_at = ?, expires_at = ?, active = ?, updated_at = datetime('now')
            WHERE id = ?
        `).bind(
            d.code, d.description, d.type, d.value, d.min_order_amount,
            d.max_uses, d.max_uses_per_customer, d.product_ids,
            d.starts_at, d.expires_at, d.active, id
        ).run();

        const updated = await env.DB.prepare('SELECT * FROM discount_codes WHERE id = ?').bind(id).first();
        const stats = await env.DB.prepare(`
            SELECT COUNT(*) as redemption_count, COALESCE(SUM(discount_amount), 0) as total_discount_given,
                   COALESCE(SUM(order_total), 0) as attributed_revenue, MAX(created_at) as last_used_at
            FROM discount_redemptions WHERE discount_code_id = ?
        `).bind(id).first();
        return json({ success: true, discount: parseDiscountRow(updated, stats) }, corsHeaders);
    }

    // DELETE /api/discounts/:id
    if (idMatch && method === 'DELETE') {
        const id = Number(idMatch[1]);
        const existing = await env.DB.prepare('SELECT * FROM discount_codes WHERE id = ?').bind(id).first();
        if (!existing) return json({ error: 'Discount code not found' }, corsHeaders, 404);

        const usage = await env.DB.prepare(
            'SELECT COUNT(*) as cnt FROM discount_redemptions WHERE discount_code_id = ?'
        ).bind(id).first();
        if (Number(usage?.cnt || 0) > 0) {
            return json({
                error: 'This code has already been redeemed on orders. Disable it instead to preserve usage analytics.'
            }, corsHeaders, 409);
        }

        await env.DB.prepare('DELETE FROM discount_codes WHERE id = ?').bind(id).run();
        return json({ success: true }, corsHeaders);
    }

    return null;
}
