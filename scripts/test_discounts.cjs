const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { DatabaseSync } = require('node:sqlite');

const discountsSource = fs.readFileSync('store/discounts.js', 'utf8')
    .replace(/export\s+(async\s+)?function\s+/g, '$1function ');

const workerSource = fs.readFileSync('store/worker.js', 'utf8')
    .replace(/import\s*\{[\s\S]*?\}\s*from\s*'[^']+';/g, '')
    .replace('export default {', 'const worker = {');

function setup() {
    const db = new DatabaseSync(':memory:');
    db.exec(`
        CREATE TABLE inventory (
            product_id TEXT PRIMARY KEY, product_name TEXT, sku TEXT, price REAL,
            description TEXT, short_description TEXT, long_description TEXT,
            image_url TEXT, images TEXT DEFAULT '[]', stock_quantity INTEGER DEFAULT 20,
            low_stock_threshold INTEGER DEFAULT 5, weight INTEGER DEFAULT 100,
            max_quantity INTEGER DEFAULT 5, unit_cost REAL DEFAULT 10,
            category TEXT DEFAULT 'fpvgate', featured INTEGER DEFAULT 0,
            active INTEGER DEFAULT 1, preorder_enabled INTEGER DEFAULT 0,
            preorder_ship_date TEXT, preorder_limit INTEGER DEFAULT 0,
            updated_at TEXT
        );
        CREATE TABLE inventory_log (product_id TEXT, change_amount INTEGER, reason TEXT);
        CREATE TABLE orders (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            stripe_session_id TEXT UNIQUE, stripe_payment_intent TEXT,
            invoice_number TEXT UNIQUE, customer_name TEXT, customer_email TEXT,
            shipping_address TEXT, billing_address TEXT, items TEXT,
            subtotal REAL, shipping_fees REAL, total REAL, currency TEXT,
            shipping_method TEXT, status TEXT, labels TEXT, notes TEXT,
            order_type TEXT DEFAULT 'retail', parcel_weight_g INTEGER,
            created_at TEXT DEFAULT (datetime('now'))
        );
    `);
    db.exec(fs.readFileSync('store/migrations/0006_product_releases_variants.sql', 'utf8'));
    db.exec(fs.readFileSync('store/migrations/0014_discount_codes.sql', 'utf8'));

    const env = {
        ADMIN_TOKEN: 'secret',
        STRIPE_SECRET_KEY: 'sk_test_123',
        DB: {
            prepare(sql) {
                const statement = db.prepare(sql);
                const wrap = (params) => ({
                    first: async () => statement.get(...params),
                    all: async () => ({ results: statement.all(...params) }),
                    run: async () => {
                        const info = statement.run(...params);
                        return { meta: { changes: info.changes, last_row_id: Number(info.lastInsertRowid) }, changes: info.changes };
                    }
                });
                return { ...wrap([]), bind: (...params) => wrap(params) };
            }
        }
    };

    const stripeCalls = [];
    let orderSeq = 1;
    const context = vm.createContext({
        Request, Response, URL, Headers, console, Date, crypto,
        allocateOrderNumber: async () => `20261208-${String(orderSeq++).padStart(4, '0')}`,
        orderConfirmationEmail: () => ({ subject: 'Order Confirmed', html: '<p>Thanks</p>' }),
        sendEmail: async () => true,
        sendDiscordNotification: async () => true,
        validParcelWeight: (w) => Number.isInteger(w) && w >= 1 && w <= 1000000
    });

    vm.runInContext(discountsSource + '\n' + workerSource, context);
    context._stripeCapture = (endpoint, method, params) => {
        stripeCalls.push({ endpoint, method, params });
        if (endpoint === '/coupons') return { id: 'cpn_test_' + stripeCalls.length };
        return { url: 'https://checkout.stripe.test/session', id: 'cs_test_' + stripeCalls.length };
    };
    vm.runInContext('stripeRequest = async (key, endpoint, method, params) => _stripeCapture(endpoint, method, params)', context);

    const call = async (path, method = 'GET', body = null, auth = null) => {
        const headers = {};
        if (auth) headers.Authorization = 'Bearer ' + auth;
        if (body !== null) headers['Content-Type'] = 'application/json';
        const res = await vm.runInContext('worker', context).fetch(
            new Request('https://store.test' + path, { method, headers, body: body !== null ? JSON.stringify(body) : undefined }),
            env
        );
        return { status: res.status, data: await res.json() };
    };

    const addProduct = (id, name, price) => {
        db.prepare("INSERT INTO inventory (product_id, product_name, price, publication_status) VALUES (?, ?, ?, 'published')")
            .run(id, name, price);
    };

    return { db, env, context, call, addProduct, stripeCalls };
}

test('admin CRUD validates discount codes, enforces auth, and prevents deleting redeemed codes', async () => {
    const s = setup();
    assert.equal((await s.call('/api/discounts')).status, 401);

    const created = await s.call('/api/discounts', 'POST', {
        code: ' launch10 ',
        description: 'Launch promo',
        type: 'percent',
        value: 10,
        min_order_amount: 20,
        max_uses: 50,
        max_uses_per_customer: 1
    }, 'secret');
    assert.equal(created.status, 201);
    assert.equal(created.data.discount.code, 'LAUNCH10');
    assert.equal(created.data.discount.label, '10% off');
    assert.equal(created.data.discount.status, 'active');

    // Duplicate rejected
    const dup = await s.call('/api/discounts', 'POST', { code: 'LAUNCH10', type: 'percent', value: 5 }, 'secret');
    assert.equal(dup.status, 409);

    // Invalid payloads rejected
    for (const bad of [
        { code: 'A', type: 'percent', value: 10 },
        { code: 'BADPCT', type: 'percent', value: 150 },
        { code: 'BADFIX', type: 'fixed', value: -5 },
        { code: 'BADTYPE', type: 'bogo', value: 10 },
        { code: 'BADDATE', type: 'percent', value: 10, starts_at: '2026-12-20T00:00:00Z', expires_at: '2026-12-10T00:00:00Z' }
    ]) {
        assert.equal((await s.call('/api/discounts', 'POST', bad, 'secret')).status, 400);
    }

    // Update & delete unused code
    const id = created.data.discount.id;
    const upd = await s.call(`/api/discounts/${id}`, 'PUT', { value: 15, active: false }, 'secret');
    assert.equal(upd.status, 200);
    assert.equal(upd.data.discount.value, 15);
    assert.equal(upd.data.discount.status, 'disabled');

    const del = await s.call(`/api/discounts/${id}`, 'DELETE', null, 'secret');
    assert.equal(del.status, 200);
});

test('public validation enforces type math, min spend, product scope, dates, and usage limits', async () => {
    const s = setup();
    s.addProduct('c5mk', 'FPVGate C5MK AIO', 40);
    s.addProduct('xiao', 'XIAO ESP32-C5', 9);

    // Product-restricted 25% off C5MK with £30 min spend
    await s.call('/api/discounts', 'POST', {
        code: 'C5ONLY',
        type: 'percent',
        value: 25,
        min_order_amount: 30,
        product_ids: ['c5mk']
    }, 'secret');

    // Wrong product only -> rejected
    const wrongProd = await s.call('/discounts/validate', 'POST', {
        code: 'c5only',
        items: [{ id: 'xiao', quantity: 2 }]
    });
    assert.equal(wrongProd.status, 400);
    assert.match(wrongProd.data.error, /does not apply/i);

    // Mixed cart -> 25% applies ONLY to c5mk (£40 -> £10 off), NOT xiao
    const mixed = await s.call('/discounts/validate', 'POST', {
        code: 'c5only',
        items: [{ id: 'c5mk', quantity: 1 }, { id: 'xiao', quantity: 1 }]
    });
    assert.equal(mixed.status, 200);
    assert.equal(mixed.data.productDiscount, 10);
    assert.equal(mixed.data.eligibleSubtotal, 40);

    // Fixed £100 off caps at cart subtotal (£9)
    await s.call('/api/discounts', 'POST', { code: 'BIG100', type: 'fixed', value: 100 }, 'secret');
    const capped = await s.call('/discounts/validate', 'POST', {
        code: 'BIG100',
        items: [{ id: 'xiao', quantity: 1 }]
    });
    assert.equal(capped.status, 200);
    assert.equal(capped.data.productDiscount, 9);

    // Free shipping code
    await s.call('/api/discounts', 'POST', { code: 'FREESHIP', type: 'free_shipping' }, 'secret');
    const ship = await s.call('/discounts/validate', 'POST', {
        code: 'FREESHIP',
        items: [{ id: 'xiao', quantity: 1 }],
        shippingAmount: 4.5
    });
    assert.equal(ship.status, 200);
    assert.equal(ship.data.freeShipping, true);
    assert.equal(ship.data.shippingDiscount, 4.5);

    // Expired & scheduled codes rejected
    await s.call('/api/discounts', 'POST', { code: 'OLD', type: 'percent', value: 10, expires_at: '2020-01-01T00:00:00Z' }, 'secret');
    await s.call('/api/discounts', 'POST', { code: 'FUTURE', type: 'percent', value: 10, starts_at: '2099-01-01T00:00:00Z' }, 'secret');
    assert.equal((await s.call('/discounts/validate', 'POST', { code: 'OLD', items: [{ id: 'c5mk', quantity: 1 }] })).status, 400);
    assert.equal((await s.call('/discounts/validate', 'POST', { code: 'FUTURE', items: [{ id: 'c5mk', quantity: 1 }] })).status, 400);
});

test('checkout applies Stripe coupon or free shipping, webhook logs idempotent redemption, and analytics aggregate usage', async () => {
    const s = setup();
    s.addProduct('c5mk', 'FPVGate C5MK AIO', 40);

    const pctCode = await s.call('/api/discounts', 'POST', {
        code: 'SAVE20',
        type: 'percent',
        value: 20,
        max_uses: 2,
        max_uses_per_customer: 1
    }, 'secret');
    const codeId = pctCode.data.discount.id;

    // 1. Checkout with percentage code creates Stripe coupon + session
    const checkoutRes = await s.call('/checkout', 'POST', {
        items: [{ id: 'c5mk', quantity: 1 }],
        discountCode: 'save20',
        shipping: { name: 'Pilot One', email: 'pilot@example.com', phone: '07000000000', country: 'GB', address1: '1 Track', city: 'London', postalCode: 'SW1A 1AA' },
        selectedShippingRate: { amount: 4, name: 'Evri Standard' }
    });
    assert.equal(checkoutRes.status, 200);
    assert.equal(s.stripeCalls.length, 2);
    assert.equal(s.stripeCalls[0].endpoint, '/coupons');
    assert.equal(s.stripeCalls[0].params.amount_off, 800); // 20% of £40 = £8.00
    assert.equal(s.stripeCalls[1].endpoint, '/checkout/sessions');
    assert.equal(s.stripeCalls[1].params.discounts[0].coupon, 'cpn_test_1');
    assert.equal(s.stripeCalls[1].params.metadata.discount_code, 'SAVE20');
    assert.equal(s.stripeCalls[1].params.metadata.discount_amount, '8.00');

    // 2. Simulate Stripe checkout.session.completed webhook (called twice to test idempotency)
    const sessionObj = {
        id: 'cs_live_paid_1',
        payment_intent: 'pi_1',
        amount_total: 3600, // £40 - £8 + £4
        currency: 'gbp',
        shipping_cost: { amount_total: 400, shipping_rate: 'shr_1' },
        customer_details: { email: 'pilot@example.com', name: 'Pilot One' },
        metadata: s.stripeCalls[1].params.metadata
    };
    await s.context.processCompletedCheckout(sessionObj, s.env, new Date());
    await s.context.processCompletedCheckout(sessionObj, s.env, new Date());

    // Order status reflects discount
    const statusRes = await s.call('/order-status?session_id=cs_live_paid_1');
    assert.equal(statusRes.status, 200);
    assert.equal(statusRes.data.discountCode, 'SAVE20');
    assert.equal(statusRes.data.discountAmount, 8);

    // Same customer cannot reuse code (per-customer limit = 1)
    const reuse = await s.call('/discounts/validate', 'POST', {
        code: 'SAVE20',
        items: [{ id: 'c5mk', quantity: 1 }],
        customerEmail: 'PILOT@example.com'
    });
    assert.equal(reuse.status, 400);
    assert.match(reuse.data.error, /already used/i);

    // Cannot delete redeemed code
    assert.equal((await s.call(`/api/discounts/${codeId}`, 'DELETE', null, 'secret')).status, 409);

    // 3. Free shipping checkout zeros shipping_options without creating a Stripe coupon
    await s.call('/api/discounts', 'POST', { code: 'FREEPOST', type: 'free_shipping' }, 'secret');
    const prevCount = s.stripeCalls.length;
    const freeRes = await s.call('/checkout', 'POST', {
        items: [{ id: 'c5mk', quantity: 1 }],
        discountCode: 'FREEPOST',
        shipping: { name: 'Pilot Two', email: 'two@example.com', phone: '07000000001', country: 'GB', address1: '2 Track', city: 'London', postalCode: 'SW1A 1AA' },
        selectedShippingRate: { amount: 4.99, name: 'Royal Mail' }
    });
    assert.equal(freeRes.status, 200);
    assert.equal(s.stripeCalls.length, prevCount + 1); // no /coupons call
    assert.equal(s.stripeCalls[prevCount].params.shipping_options[0].shipping_rate_data.fixed_amount.amount, 0);

    // 4. Manual distributor order with discount code reduces total and logs manual redemption
    const distRes = await s.call('/api/orders/distributor', 'POST', {
        requestId: '11111111-1111-4111-8111-111111111111',
        customerName: 'Club Shop',
        customerEmail: 'buyer@club.example',
        shippingAddress: { name: 'Club Shop', company: 'Club FPV', address1: '9 Gate', city: 'Bristol', postalCode: 'BS1 1AA', country: 'GB' },
        selectedProducts: [{ id: 'c5mk', quantity: 2, unitPricePence: 3000 }],
        parcelWeight: 400,
        shippingPence: 500,
        discountCode: 'SAVE20'
    }, 'secret');
    assert.equal(distRes.status, 200);
    // Subtotal £60, 20% off = £12 off, + £5 shipping = £53 total
    assert.equal(distRes.data.order.discount_code, 'SAVE20');
    assert.equal(distRes.data.order.discount_amount, 12);
    assert.equal(distRes.data.order.total, 53);

    // 5. Usage analytics reflect both redemptions (total saved £20, attributed revenue £89)
    const analytics = await s.call('/api/discounts/analytics?days=30', 'GET', null, 'secret');
    assert.equal(analytics.status, 200);
    assert.equal(analytics.data.summary.total_redemptions, 2);
    assert.equal(analytics.data.summary.total_discount_given, 20);
    assert.equal(analytics.data.summary.attributed_revenue, 89);
    assert.equal(analytics.data.summary.discounted_order_rate, 100);
    assert.equal(analytics.data.top_codes[0].code, 'SAVE20');
    assert.equal(analytics.data.top_codes[0].redemptions, 2);
    assert.equal(analytics.data.recent_redemptions.length, 2);

    // SAVE20 now exhausted (2/2 uses)
    const exhausted = await s.call('/discounts/validate', 'POST', {
        code: 'SAVE20',
        items: [{ id: 'c5mk', quantity: 1 }],
        customerEmail: 'third@example.com'
    });
    assert.equal(exhausted.status, 400);
    assert.match(exhausted.data.error, /usage limit/i);
});

test('WCAG 2.2.2 animated logo plays once (5s), respects prefers-reduced-motion, and has static fallback', () => {
    const animated = fs.readFileSync('images/LogoAnimated.svg', 'utf8');
    const staticSvg = fs.readFileSync('images/LogoStatic.svg', 'utf8');
    assert.doesNotMatch(animated, /repeatCount="indefinite"/);
    assert.doesNotMatch(animated, /infinite/);
    assert.match(animated, /5000ms/);
    assert.match(animated, /prefers-reduced-motion:\s*reduce/);
    assert.doesNotMatch(staticSvg, /<animateTransform|@keyframes|animation:/);
});
