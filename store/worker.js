// Cloudflare Worker - FPVGate Shop API
// Handles Stripe Checkout, webhooks, Shippo shipping, and admin API

import { handleDistributorEnquiry } from './distributors.js';
import { handleSupportAdmin } from './support.js';
import { allocateOrderNumber } from './order-numbers.js';
import { runStoreRetention } from './retention.js';
import { handleOrderDocuments } from './order-documents.js';
import { rebuildSiteAfter } from './site-rebuild.js';
import { evaluateDiscountCode, recordDiscountRedemption, handleValidateDiscount, handleAdminDiscounts } from './discounts.js';

import {
    getShippingRates,
    buildParcelFromItems,
    getReturnRates,
    purchaseLabel,
    DEFAULT_LABEL_FILE_TYPE,
    transformRatesForStripe,
    getFallbackShippingOptions
} from './shippo.js';

import {
    sendEmail,
    orderConfirmationEmail,
    orderShippedEmail,
    trackingNumberEmail,
    orderCommentEmail,
    refundEmail,
    returnLabelEmail,
    normalizeOrder
} from './email.js';

export default {
    async scheduled(controller, env, context) {
        context.waitUntil(runStoreRetention(env.DB));
    },
    async fetch(request, env, ctx) {
        const response = await handleStoreRequest(request, env);
        // Product edits redeploy the site so preview pages stay current.
        if (env.GITHUB_DEPLOY_TOKEN) rebuildSiteAfter(request, response, env, ctx);
        return response;
    }
};

async function handleStoreRequest(request, env) {
        const corsHeaders = {
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
            'Access-Control-Allow-Headers': 'Content-Type, Authorization',
        };

        if (request.method === 'OPTIONS') {
            return new Response(null, { headers: corsHeaders });
        }

        const url = new URL(request.url);

        try {
            if (url.pathname === '/distributor-enquiry' && request.method === 'POST') {
                return await handleDistributorEnquiry(request, env, corsHeaders);
            }
            if (url.pathname === '/support-enquiry' && request.method === 'POST') {
                return await handleDistributorEnquiry(request, env, corsHeaders, 'support');
            }
            // --- Public: Stripe Checkout ---

            if (url.pathname === '/checkout' && request.method === 'POST') {
                return await handleCheckout(request, env, corsHeaders);
            }

            // POST /webhook/stripe - Stripe webhook handler
            if (url.pathname === '/webhook/stripe' && request.method === 'POST') {
                return await handleStripeWebhook(request, env, corsHeaders);
            }

            // POST /webhook/shippo - Shippo tracking webhook handler
            if (url.pathname === '/webhook/shippo' && request.method === 'POST') {
                return await handleShippoWebhook(request, env, corsHeaders);
            }

            // --- Public Image Serve ---
            const imageMatch = url.pathname.match(/^\/images\/(.+)$/);
            if (imageMatch && request.method === 'GET') {
                const obj = await env.IMAGES.get(decodeURIComponent(imageMatch[1]));
                if (!obj) return new Response('Not Found', { status: 404, headers: corsHeaders });
                const headers = new Headers(corsHeaders);
                headers.set('Content-Type', obj.httpMetadata?.contentType || 'image/jpeg');
                headers.set('Cache-Control', 'public, max-age=31536000');
                return new Response(obj.body, { headers });
            }

            // --- Public Products API (for shop page) ---

            if (url.pathname === '/products' && request.method === 'GET') {
                return await handleProducts(request, env, corsHeaders);
            }

            if (url.pathname === '/products/categories' && request.method === 'GET') {
                const result = await env.DB.prepare(
                    "SELECT category, COUNT(*) as count FROM inventory WHERE active = 1 AND publication_status != 'draft' AND (publication_status != 'scheduled' OR julianday(release_at) <= julianday('now')) GROUP BY category ORDER BY category ASC"
                ).all();
                const categories = (result.results || []).map(r => ({
                    slug: r.category,
                    label: formatCategoryLabel(r.category),
                    count: r.count
                }));
                return jsonResponse(categories, corsHeaders);
            }

            // --- Public: Shipping Rates Lookup ---

            if (url.pathname === '/shipping-rates' && request.method === 'POST') {
                return await handleShippingRatesLookup(request, env, corsHeaders);
            }

            // --- Public: Discount Code Validation ---

            if (url.pathname === '/discounts/validate' && request.method === 'POST') {
                return await handleValidateDiscount(request, env, corsHeaders);
            }

            // --- Public: Order Session Lookup (for success page) ---

            if (url.pathname === '/order-status' && request.method === 'GET') {
                const sessionId = url.searchParams.get('session_id');
                if (!sessionId) return jsonResponse({ error: 'Missing session_id' }, corsHeaders, 400);

                const order = await env.DB.prepare(
                    'SELECT * FROM orders WHERE stripe_session_id = ?'
                ).bind(sessionId).first();

                if (!order) return jsonResponse({ error: 'Order not found' }, corsHeaders, 404);
                return jsonResponse({
                    invoiceNumber: order.invoice_number,
                    customerName: order.customer_name,
                    email: order.customer_email,
                    items: tryParseJson(order.items),
                    subtotal: order.subtotal,
                    shippingFees: order.shipping_fees,
                    discountCode: order.discount_code || null,
                    discountAmount: Number(order.discount_amount || 0),
                    total: order.total,
                    currency: order.currency,
                    shippingMethod: order.shipping_method,
                    status: order.status,
                    createdAt: order.created_at
                }, corsHeaders);
            }

            // --- Google OAuth ---

            if (url.pathname === '/auth/google' && request.method === 'GET') {
                const redirectUri = `${url.origin}/auth/callback`;
                const params = new URLSearchParams({
                    client_id: env.GOOGLE_CLIENT_ID,
                    redirect_uri: redirectUri,
                    response_type: 'code',
                    scope: 'openid email profile',
                    access_type: 'online',
                    prompt: 'select_account'
                });
                return Response.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params}`, 302);
            }

            if (url.pathname === '/auth/callback' && request.method === 'GET') {
                const code = url.searchParams.get('code');
                const error = url.searchParams.get('error');
                if (error || !code) {
                    return new Response('Authentication failed: ' + (error || 'no code'), { status: 400, headers: corsHeaders });
                }

                try {
                    // Exchange code for tokens
                    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                        body: new URLSearchParams({
                            code,
                            client_id: env.GOOGLE_CLIENT_ID,
                            client_secret: env.GOOGLE_CLIENT_SECRET,
                            redirect_uri: `${url.origin}/auth/callback`,
                            grant_type: 'authorization_code'
                        })
                    });
                    const tokenData = await tokenRes.json();
                    if (!tokenData.access_token) {
                        return new Response('Token exchange failed', { status: 400, headers: corsHeaders });
                    }

                    // Get user info
                    const userRes = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
                        headers: { 'Authorization': `Bearer ${tokenData.access_token}` }
                    });
                    const user = await userRes.json();
                    const email = (user.email || '').toLowerCase();

                    // Check allowed emails: env var (owner override) + database
                    const envAllowed = (env.ALLOWED_EMAILS || '').toLowerCase().split(',').map(e => e.trim()).filter(Boolean);
                    const dbUser = await env.DB.prepare('SELECT email FROM allowed_users WHERE email = ?').bind(email).first();
                    if (!envAllowed.includes(email) && !dbUser) {
                        return new Response(`Access denied for ${email}. This account is not authorized.`, { status: 403, headers: corsHeaders });
                    }

                    // Issue JWT
                    const jwt = await signJWT({ email, name: user.name || email, picture: user.picture || '' }, env.JWT_SECRET, 86400);

                    // Redirect to admin with token
                    const adminUrl = env.ADMIN_URL || 'https://fpvgate.xyz/admin/';
                    return Response.redirect(`${adminUrl}?token=${jwt}`, 302);
                } catch (e) {
                    return new Response('OAuth error: ' + e.message, { status: 500, headers: corsHeaders });
                }
            }

            if (url.pathname === '/auth/verify' && request.method === 'GET') {
                const authHeader = request.headers.get('Authorization');
                if (!authHeader) return jsonResponse({ error: 'No token' }, corsHeaders, 401);
                const token = authHeader.replace('Bearer ', '');
                const payload = await verifyJWT(token, env.JWT_SECRET);
                if (!payload) return jsonResponse({ error: 'Invalid or expired token' }, corsHeaders, 401);
                return jsonResponse({ email: payload.email, name: payload.name, picture: payload.picture }, corsHeaders);
            }

            // --- Admin API (requires auth) ---

            if (url.pathname.startsWith('/api/')) {
                const authError = await validateAdminAuth(request, env);
                if (authError) {
                    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
                        status: 401,
                        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
                    });
                }

                if (url.pathname === '/api/tickets' || url.pathname.startsWith('/api/tickets/')) {
                    return await handleSupportAdmin(request, env, corsHeaders);
                }

                if (url.pathname === '/api/discounts' || url.pathname.startsWith('/api/discounts/')) {
                    const discountResponse = await handleAdminDiscounts(request, env, corsHeaders);
                    if (discountResponse) return discountResponse;
                }

                // GET /api/orders
                if (url.pathname === '/api/orders' && request.method === 'GET') {
                    return await handleListOrders(request, env, corsHeaders);
                }

                if (url.pathname === '/api/orders/distributor' && request.method === 'POST') {
                    return await handleCreateManualOrder(request, env, corsHeaders, true);
                }

                const documentMatch = url.pathname.match(/^\/api\/orders\/(\d+)\/documents(?:\/(agreement|invoice)(?:\/([a-f0-9-]{36}))?)?$/);
                if (documentMatch) {
                    return await handleOrderDocuments(documentMatch, request, env, corsHeaders, jsonResponse);
                }

                const orderMatch = url.pathname.match(/^\/api\/orders\/(\d+)$/);
                if (orderMatch && request.method === 'GET') {
                    return await handleGetOrder(orderMatch[1], env, corsHeaders, url.searchParams.has('shippingHistory'));
                }
                if (orderMatch && request.method === 'PUT') {
                    return await handleUpdateOrder(orderMatch[1], request, env, corsHeaders);
                }

                const labelMatch = url.pathname.match(/^\/api\/orders\/(\d+)\/label$/);
                if (labelMatch && request.method === 'POST') {
                    return await handleCreateLabel(labelMatch[1], request, env, corsHeaders);
                }

                const uploadLabelMatch = url.pathname.match(/^\/api\/orders\/(\d+)\/upload-label$/);
                if (uploadLabelMatch && request.method === 'POST') {
                    return await handleUploadLabel(uploadLabelMatch[1], request, env, corsHeaders);
                }

                const statusMatch = url.pathname.match(/^\/api\/orders\/(\d+)\/status$/);
                if (statusMatch && request.method === 'PUT') {
                    return await handleUpdateStatus(statusMatch[1], request, env, corsHeaders);
                }

                const ratesMatch = url.pathname.match(/^\/api\/orders\/(\d+)\/rates$/);
                if (ratesMatch && request.method === 'POST') {
                    return await handleGetOrderRates(ratesMatch[1], request, env, corsHeaders);
                }

                const commentsGetMatch = url.pathname.match(/^\/api\/orders\/(\d+)\/comments$/);
                if (commentsGetMatch && request.method === 'GET') {
                    return await handleGetComments(commentsGetMatch[1], env, corsHeaders);
                }

                const commentsPostMatch = url.pathname.match(/^\/api\/orders\/(\d+)\/comments$/);
                if (commentsPostMatch && request.method === 'POST') {
                    return await handleAddComment(commentsPostMatch[1], request, env, corsHeaders);
                }

                const refundMatch = url.pathname.match(/^\/api\/orders\/(\d+)\/refund$/);
                if (refundMatch && request.method === 'POST') {
                    return await handleRefundOrder(refundMatch[1], request, env, corsHeaders);
                }

                const sendEmailMatch = url.pathname.match(/^\/api\/orders\/(\d+)\/send-email$/);
                if (sendEmailMatch && request.method === 'POST') {
                    return await handleSendEmail(sendEmailMatch[1], request, env, corsHeaders);
                }

                const trackingMatch = url.pathname.match(/^\/api\/orders\/(\d+)\/tracking$/);
                if (trackingMatch && request.method === 'GET') {
                    return await handleGetTracking(trackingMatch[1], env, corsHeaders);
                }

                const refundsListMatch = url.pathname.match(/^\/api\/orders\/(\d+)\/refunds$/);
                if (refundsListMatch && request.method === 'GET') {
                    return await handleGetRefunds(refundsListMatch[1], env, corsHeaders);
                }

                const cancelMatch = url.pathname.match(/^\/api\/orders\/(\d+)\/cancel$/);
                if (cancelMatch && request.method === 'POST') {
                    return await handleCancelOrder(cancelMatch[1], request, env, corsHeaders);
                }

                // Manual order (review/test)
                if (url.pathname === '/api/orders/test' && request.method === 'POST') {
                    return await handleCreateManualOrder(request, env, corsHeaders);
                }

                // Labels
                const labelsMatch = url.pathname.match(/^\/api\/orders\/(\d+)\/labels$/);
                if (labelsMatch && request.method === 'PUT') {
                    return await handleUpdateLabels(labelsMatch[1], request, env, corsHeaders);
                }

                // Archive
                const archiveOrderMatch = url.pathname.match(/^\/api\/orders\/(\d+)\/archive$/);
                if (archiveOrderMatch && request.method === 'POST') {
                    return await handleArchiveOrder(archiveOrderMatch[1], request, env, corsHeaders);
                }

                // Return endpoints
                const returnCreateMatch = url.pathname.match(/^\/api\/orders\/(\d+)\/return$/);
                if (returnCreateMatch && request.method === 'POST') {
                    return await handleCreateReturn(returnCreateMatch[1], request, env, corsHeaders);
                }
                if (returnCreateMatch && request.method === 'GET') {
                    return await handleGetReturn(returnCreateMatch[1], env, corsHeaders);
                }

                const returnRatesMatch = url.pathname.match(/^\/api\/orders\/(\d+)\/return\/rates$/);
                if (returnRatesMatch && request.method === 'POST') {
                    return await handleGetReturnRates(returnRatesMatch[1], env, corsHeaders);
                }

                const returnLabelMatch = url.pathname.match(/^\/api\/orders\/(\d+)\/return\/label$/);
                if (returnLabelMatch && request.method === 'POST') {
                    return await handleCreateReturnLabel(returnLabelMatch[1], request, env, corsHeaders);
                }

                const returnStatusMatch = url.pathname.match(/^\/api\/orders\/(\d+)\/return\/status$/);
                if (returnStatusMatch && request.method === 'PUT') {
                    return await handleUpdateReturnStatus(returnStatusMatch[1], request, env, corsHeaders);
                }

                // Analytics
                if (url.pathname === '/api/analytics' && request.method === 'GET') {
                    return await handleAnalytics(request, env, corsHeaders);
                }

                // User management
                if (url.pathname === '/api/users' && request.method === 'GET') {
                    const result = await env.DB.prepare('SELECT id, email, name, added_at FROM allowed_users ORDER BY added_at DESC').all();
                    const envEmails = (env.ALLOWED_EMAILS || '').toLowerCase().split(',').map(e => e.trim()).filter(Boolean);
                    return jsonResponse({ users: result.results, owner_emails: envEmails }, corsHeaders);
                }
                if (url.pathname === '/api/users' && request.method === 'POST') {
                    const body = await request.json();
                    const email = (body.email || '').toLowerCase().trim();
                    const name = (body.name || '').trim();
                    if (!email || !email.includes('@')) return jsonResponse({ error: 'Valid email is required' }, corsHeaders, 400);
                    try {
                        await env.DB.prepare('INSERT INTO allowed_users (email, name) VALUES (?, ?)').bind(email, name || null).run();
                        return jsonResponse({ success: true }, corsHeaders);
                    } catch (e) {
                        if (e.message.includes('UNIQUE')) return jsonResponse({ error: 'User already exists' }, corsHeaders, 409);
                        throw e;
                    }
                }
                const userDeleteMatch = url.pathname.match(/^\/api\/users\/(.+)$/);
                if (userDeleteMatch && request.method === 'DELETE') {
                    const email = decodeURIComponent(userDeleteMatch[1]).toLowerCase();
                    const result = await env.DB.prepare('DELETE FROM allowed_users WHERE email = ?').bind(email).run();
                    if (result.meta.changes === 0) return jsonResponse({ error: 'User not found' }, corsHeaders, 404);
                    return jsonResponse({ success: true }, corsHeaders);
                }

                // URL Shortener
                if (url.pathname === '/api/urls' && request.method === 'GET') {
                    const result = await env.DB.prepare('SELECT slug, url, clicks, created_at FROM short_urls ORDER BY created_at DESC').all();
                    return jsonResponse({ urls: result.results || [] }, corsHeaders);
                }
                if (url.pathname === '/api/urls' && request.method === 'POST') {
                    const body = await request.json();
                    const slug = (body.slug || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
                    const destUrl = (body.url || '').trim();
                    if (!slug) return jsonResponse({ error: 'Slug is required' }, corsHeaders, 400);
                    if (!destUrl) return jsonResponse({ error: 'URL is required' }, corsHeaders, 400);
                    try { new URL(destUrl); } catch { return jsonResponse({ error: 'Invalid URL' }, corsHeaders, 400); }
                    const reserved = ['checkout', 'webhook', 'auth', 'api', 'products', 'images', 'shipping-rates', 'order-status', 'admin', 'shop', 'store', 'quickstart', 'docs', 'flasher'];
                    if (reserved.includes(slug)) return jsonResponse({ error: 'This slug is reserved' }, corsHeaders, 400);
                    try {
                        await env.DB.prepare('INSERT INTO short_urls (slug, url) VALUES (?, ?)').bind(slug, destUrl).run();
                        return jsonResponse({ slug, url: destUrl }, corsHeaders);
                    } catch (e) {
                        if (e.message.includes('UNIQUE')) return jsonResponse({ error: 'Slug already exists' }, corsHeaders, 409);
                        throw e;
                    }
                }
                const urlDeleteMatch = url.pathname.match(/^\/api\/urls\/(.+)$/);
                if (urlDeleteMatch && request.method === 'DELETE') {
                    const slug = decodeURIComponent(urlDeleteMatch[1]).toLowerCase();
                    const result = await env.DB.prepare('DELETE FROM short_urls WHERE slug = ?').bind(slug).run();
                    if (result.meta.changes === 0) return jsonResponse({ error: 'Short URL not found' }, corsHeaders, 404);
                    return jsonResponse({ success: true }, corsHeaders);
                }

                // Email log
                if (url.pathname === '/api/emails' && request.method === 'GET') {
                    return await handleListEmails(request, env, corsHeaders);
                }

                // Inventory endpoints
                if (url.pathname === '/api/inventory' && request.method === 'GET') {
                    return await handleListInventory(env, corsHeaders);
                }

                const inventoryGetMatch = url.pathname.match(/^\/api\/inventory\/([^/]+)$/);
                if (inventoryGetMatch && request.method === 'GET') {
                    const product = await env.DB.prepare('SELECT * FROM inventory WHERE product_id = ?').bind(decodeURIComponent(inventoryGetMatch[1])).first();
                    if (!product) return jsonResponse({ error: 'Product not found' }, corsHeaders, 404);
                    return jsonResponse(product, corsHeaders);
                }

                const inventoryUpdateMatch = url.pathname.match(/^\/api\/inventory\/([^/]+)$/);
                if (inventoryUpdateMatch && request.method === 'PUT') {
                    return await handleUpdateInventory(decodeURIComponent(inventoryUpdateMatch[1]), request, env, corsHeaders);
                }

                if (url.pathname === '/api/inventory' && request.method === 'POST') {
                    return await handleAddInventoryProduct(request, env, corsHeaders);
                }

                const inventoryLogMatch = url.pathname.match(/^\/api\/inventory\/([^/]+)\/log$/);
                if (inventoryLogMatch && request.method === 'GET') {
                    return await handleGetInventoryLog(decodeURIComponent(inventoryLogMatch[1]), env, corsHeaders);
                }

                const imgUploadMatch = url.pathname.match(/^\/api\/inventory\/([^/]+)\/images$/);
                if (imgUploadMatch && request.method === 'POST') {
                    return await handleImageUpload(decodeURIComponent(imgUploadMatch[1]), request, env, corsHeaders);
                }

                const imgDeleteMatch = url.pathname.match(/^\/api\/inventory\/([^/]+)\/images\/(\d+)$/);
                if (imgDeleteMatch && request.method === 'DELETE') {
                    return await handleImageDelete(decodeURIComponent(imgDeleteMatch[1]), parseInt(imgDeleteMatch[2]), env, corsHeaders);
                }

                const imgReorderMatch = url.pathname.match(/^\/api\/inventory\/([^/]+)\/images\/reorder$/);
                if (imgReorderMatch && request.method === 'POST') {
                    return await handleImageReorder(decodeURIComponent(imgReorderMatch[1]), request, env, corsHeaders);
                }

                const archiveMatch = url.pathname.match(/^\/api\/inventory\/([^/]+)\/archive$/);
                if (archiveMatch && request.method === 'POST') {
                    return await handleArchiveProduct(decodeURIComponent(archiveMatch[1]), request, env, corsHeaders);
                }

                const deleteMatch = url.pathname.match(/^\/api\/inventory\/([^/]+)$/);
                if (deleteMatch && request.method === 'DELETE') {
                    return await handleDeleteProduct(decodeURIComponent(deleteMatch[1]), env, corsHeaders);
                }
            }

            // Public short URL lookup (for 404.html redirect)
            const slugLookup = url.pathname.match(/^\/s\/([a-z0-9_-]+)$/i);
            if (slugLookup && request.method === 'GET') {
                const row = await env.DB.prepare('SELECT url FROM short_urls WHERE slug = ?').bind(slugLookup[1].toLowerCase()).first();
                if (row) {
                    await env.DB.prepare('UPDATE short_urls SET clicks = clicks + 1 WHERE slug = ?').bind(slugLookup[1].toLowerCase()).run();
                    return jsonResponse({ url: row.url }, corsHeaders);
                }
                return jsonResponse({ error: 'Not found' }, corsHeaders, 404);
            }

            // Public short URL redirect (direct worker access)
            const slugMatch = url.pathname.match(/^\/([a-z0-9_-]+)$/i);
            if (slugMatch && request.method === 'GET') {
                const row = await env.DB.prepare('SELECT url FROM short_urls WHERE slug = ?').bind(slugMatch[1].toLowerCase()).first();
                if (row) {
                    env.DB.prepare('UPDATE short_urls SET clicks = clicks + 1 WHERE slug = ?').bind(slugMatch[1].toLowerCase()).run();
                    return Response.redirect(row.url, 302);
                }
            }

            return new Response('Not Found', { status: 404, headers: corsHeaders });

        } catch (error) {
            console.error('Error:', error);
            return new Response(JSON.stringify({ error: error.message }), {
                status: 500,
                headers: { ...corsHeaders, 'Content-Type': 'application/json' }
            });
        }
}

// --- Auth ---

async function validateAdminAuth(request, env) {
    const authHeader = request.headers.get('Authorization');
    if (!authHeader) return true;
    const token = authHeader.replace('Bearer ', '');

    // Try JWT first
    if (token.includes('.')) {
        const payload = await verifyJWT(token, env.JWT_SECRET);
        if (payload) return false; // valid JWT
    }

    // Fallback to legacy ADMIN_TOKEN
    if (token === env.ADMIN_TOKEN) return false;

    return true;
}

// --- JWT ---

async function signJWT(payload, secret, expiresInSeconds) {
    const header = { alg: 'HS256', typ: 'JWT' };
    const now = Math.floor(Date.now() / 1000);
    const claims = { ...payload, iat: now, exp: now + expiresInSeconds };

    const enc = new TextEncoder();
    const headerB64 = base64url(JSON.stringify(header));
    const payloadB64 = base64url(JSON.stringify(claims));
    const signingInput = `${headerB64}.${payloadB64}`;

    const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const sig = await crypto.subtle.sign('HMAC', key, enc.encode(signingInput));
    const sigB64 = base64url(String.fromCharCode(...new Uint8Array(sig)));

    return `${signingInput}.${sigB64}`;
}

async function verifyJWT(token, secret) {
    try {
        const parts = token.split('.');
        if (parts.length !== 3) return null;

        const enc = new TextEncoder();
        const signingInput = `${parts[0]}.${parts[1]}`;
        const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);

        const sigBytes = Uint8Array.from(atob(parts[2].replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
        const valid = await crypto.subtle.verify('HMAC', key, sigBytes, enc.encode(signingInput));
        if (!valid) return null;

        const payload = JSON.parse(atob(parts[1].replace(/-/g, '+').replace(/_/g, '/')));
        if (payload.exp && payload.exp < Math.floor(Date.now() / 1000)) return null;

        return payload;
    } catch {
        return null;
    }
}

function base64url(str) {
    return btoa(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// --- Stripe Helpers ---

async function stripeRequest(secretKey, endpoint, method = 'POST', params = {}) {
    const body = new URLSearchParams();
    flattenParams(params, body, '');

    const options = {
        method,
        headers: {
            'Authorization': `Bearer ${secretKey}`,
            'Content-Type': 'application/x-www-form-urlencoded',
        }
    };

    if (method !== 'GET') {
        options.body = body.toString();
    }

    const response = await fetch(`https://api.stripe.com/v1${endpoint}`, options);
    const data = await response.json();

    if (!response.ok) {
        throw new Error(data.error?.message || `Stripe API error (${response.status})`);
    }

    return data;
}

function flattenParams(obj, params, prefix) {
    for (const [key, value] of Object.entries(obj)) {
        const fullKey = prefix ? `${prefix}[${key}]` : key;
        if (value === undefined || value === null) continue;
        if (Array.isArray(value)) {
            value.forEach((item, i) => {
                if (typeof item === 'object') {
                    flattenParams(item, params, `${fullKey}[${i}]`);
                } else {
                    params.append(`${fullKey}[${i}]`, item);
                }
            });
        } else if (typeof value === 'object') {
            flattenParams(value, params, fullKey);
        } else {
            params.append(fullKey, String(value));
        }
    }
}

async function verifyStripeSignature(payload, sigHeader, secret) {
    const parts = {};
    sigHeader.split(',').forEach(part => {
        const [k, v] = part.split('=');
        if (k === 't') parts.t = v;
        if (k === 'v1') parts.v1 = parts.v1 || v;
    });

    if (!parts.t || !parts.v1) return false;

    const signedPayload = `${parts.t}.${payload}`;
    const key = await crypto.subtle.importKey(
        'raw',
        new TextEncoder().encode(secret),
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['sign']
    );
    const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(signedPayload));
    const expected = Array.from(new Uint8Array(sig)).map(b => b.toString(16).padStart(2, '0')).join('');

    if (expected.length !== parts.v1.length) return false;
    let result = 0;
    for (let i = 0; i < expected.length; i++) {
        result |= expected.charCodeAt(i) ^ parts.v1.charCodeAt(i);
    }
    return result === 0;
}

// --- Shipping Rates Lookup ---

async function handleShippingRatesLookup(request, env, corsHeaders) {
    const body = await request.json();
    const { shipping } = body;

    if (!shipping || !shipping.country) {
        return jsonResponse({ error: 'Shipping address with country is required' }, corsHeaders, 400);
    }

    let rates = [];
    try {
        const shipment = await getShippingRates(env.SHIPPO_API_TOKEN, {
            name: shipping.name || 'Customer',
            address1: shipping.address1,
            address2: shipping.address2 || '',
            city: shipping.city,
            province: shipping.province || '',
            postalCode: shipping.postalCode,
            country: shipping.country,
            phone: shipping.phone || ''
        });
        rates = (shipment.rates || []).filter(r => r.amount && parseFloat(r.amount) > 0).map(r => ({
            id: r.object_id,
            provider: r.provider,
            service: r.servicelevel?.name || 'Standard',
            amount: parseFloat(r.amount),
            currency: r.currency,
            estimatedDays: r.estimated_days,
            durationTerms: r.duration_terms || ''
        })).sort((a, b) => a.amount - b.amount);
    } catch (e) {
        console.error('Shippo failed:', e.message);
    }

    if (rates.length === 0) {
        // Fallback rates
        const c = shipping.country;
        if (c === 'GB') {
            rates = [{ id: 'fallback_uk', provider: 'Royal Mail', service: 'UK Standard', amount: 1.85, currency: 'GBP', estimatedDays: 3 }];
        } else {
            const eu = ['IE','FR','DE','DK','AT','BE','BG','HR','CY','CZ','EE','FI','GR','HU','IT','LV','LT','LU','MT','NL','PL','PT','RO','SK','SI','ES','SE','NO','CH'];
            if (eu.includes(c)) {
                rates = [{ id: 'fallback_eu', provider: 'Royal Mail', service: 'International Standard (Europe)', amount: 3.80, currency: 'GBP', estimatedDays: 5 }];
            } else {
                rates = [{ id: 'fallback_ww', provider: 'Royal Mail', service: 'International Standard (Worldwide)', amount: 4.60, currency: 'GBP', estimatedDays: 7 }];
            }
        }
    }

    return jsonResponse({ rates }, corsHeaders);
}

// --- Stripe Checkout ---

async function handleCheckout(request, env, corsHeaders) {
    const body = await request.json();
    const { items, shipping, selectedShippingRate, successUrl, cancelUrl, discountCode } = body;

    if (!items || !items.length) {
        return jsonResponse({ error: 'No items provided' }, corsHeaders, 400);
    }

    if (!shipping || !shipping.country) {
        return jsonResponse({ error: 'Shipping address with country is required' }, corsHeaders, 400);
    }
    const shippingEmail = String(shipping.email || '').trim();
    const shippingPhone = String(shipping.phone || '').trim();
    if (!shippingEmail) {
        return jsonResponse({ error: 'Email is required for checkout' }, corsHeaders, 400);
    }
    if (!shippingPhone) {
        return jsonResponse({ error: 'Phone number is required for checkout' }, corsHeaders, 400);
    }
    if (!shippingEmail.includes('@')) {
        return jsonResponse({ error: 'Please provide a valid email address' }, corsHeaders, 400);
    }
    shipping.email = shippingEmail;
    shipping.phone = shippingPhone;

    const lineItems = [];
    const orderItems = [];
    // [product_id, pre-ordered quantity, ship date, optional variant ID] for each line that dips into pre-order stock
    const preorderLines = [];

    const requested = new Map();
    for (const item of items) {
        const product = await env.DB.prepare(
            "SELECT * FROM inventory WHERE product_id = ? AND active = 1 AND publication_status != 'draft' AND (publication_status != 'scheduled' OR julianday(release_at) <= julianday('now'))"
        ).bind(item.id).first();

        if (!product) {
            return jsonResponse({ error: `Product not found: ${item.id}` }, corsHeaders, 400);
        }

        const variants = JSON.parse(product.variants || '[]');
        const variant = variants.find(v => v.id === item.variantId);
        if ((variants.length && !variant) || (!variants.length && item.variantId)) return jsonResponse({ error: 'Please select a valid product variant' }, corsHeaders, 400);
        if (variant) { product.price = variant.price; product.product_name += ' - ' + variant.name; }
        const qty = Number(item.quantity);
        const totalQty = (requested.get(item.id) || 0) + qty;
        if (!Number.isInteger(qty) || qty < 1 || totalQty > (product.max_quantity || 5)) return jsonResponse({ error: 'Invalid product quantity' }, corsHeaders, 400);
        const availability = getAvailability({ ...product, stock_quantity: product.stock_quantity - (requested.get(item.id) || 0) });
        requested.set(item.id, totalQty);
        if (availability.available < qty) {
            if (availability.available > 0) {
                return jsonResponse({ error: `Only ${availability.available} of ${product.product_name} left. Please reduce the quantity in your cart.` }, corsHeaders, 400);
            }
            return jsonResponse({ error: `${product.product_name} is out of stock` }, corsHeaders, 400);
        }

        const preorderQty = Math.max(0, qty - availability.inStock);
        if (preorderQty > 0) preorderLines.push([product.product_id, preorderQty, availability.preorderShipDate, variant?.id || null]);

        const imgs = JSON.parse(product.images || '[]');
        const imageUrl = resolveStripeProductImageUrl(request.url, imgs, product.image_url);
        const stripeDescription = preorderQty > 0
            ? `PRE-ORDER: will not be shipped until ${formatShipDate(availability.preorderShipDate)}.${product.description ? ' ' + product.description : ''}`
            : product.description || undefined;

        lineItems.push({
            price_data: {
                currency: 'gbp',
                product_data: {
                    name: product.product_name,
                    description: stripeDescription,
                    images: imageUrl ? [imageUrl] : undefined,
                },
                unit_amount: Math.round(product.price * 100),
            },
            quantity: qty,
        });

        orderItems.push({
            id: product.product_id,
            ...(variant ? { variantId: variant.id } : {}),
            name: product.product_name,
            price: product.price,
            quantity: qty,
            totalPrice: product.price * qty,
            weight: product.weight || 100
        });
    }

    // The checkout page makes the buyer tick a box acknowledging the dispatch
    // date. Enforce it here too so an out-of-date page can't skip it.
    const preorderShipDate = latestShipDate(preorderLines.map(l => l[2]));
    if (preorderLines.length > 0 && body.preorderAcknowledged !== true) {
        return jsonResponse({
            error: `Your cart contains pre-order items that will not be shipped until ${formatShipDate(preorderShipDate)}. Please confirm you understand this before paying.`,
            preorderRequired: true
        }, corsHeaders, 400);
    }

    // Use pre-selected rate if provided, otherwise fetch from Shippo
    let shippingOptions;
    if (selectedShippingRate) {
        shippingOptions = [{
            shipping_rate_data: {
                type: 'fixed_amount',
                fixed_amount: { amount: Math.round(selectedShippingRate.amount * 100), currency: 'gbp' },
                display_name: selectedShippingRate.name || 'Shipping',
                delivery_estimate: selectedShippingRate.estimatedDays ? {
                    minimum: { unit: 'business_day', value: Math.max(1, selectedShippingRate.estimatedDays - 1) },
                    maximum: { unit: 'business_day', value: selectedShippingRate.estimatedDays + 1 }
                } : undefined
            }
        }];
    } else {
        try {
            const shipment = await getShippingRates(env.SHIPPO_API_TOKEN, {
                name: shipping.name || 'Customer',
                address1: shipping.address1,
                address2: shipping.address2 || '',
                city: shipping.city,
                province: shipping.province || '',
                postalCode: shipping.postalCode,
                country: shipping.country,
                phone: shipping.phone || ''
            });
            shippingOptions = transformRatesForStripe(shipment.rates || []);
        } catch (e) {
            console.error('Shippo failed, using fallback:', e.message);
        }

        if (!shippingOptions || shippingOptions.length === 0) {
            shippingOptions = getFallbackShippingOptions(shipping.country);
        }
    }

    let appliedDiscount = null;
    if (discountCode && String(discountCode).trim() && typeof evaluateDiscountCode === 'function') {
        const firstShipPence = shippingOptions?.[0]?.shipping_rate_data?.fixed_amount?.amount || 0;
        const evalResult = await evaluateDiscountCode(env.DB, {
            code: discountCode,
            items: orderItems,
            shippingAmount: firstShipPence / 100,
            customerEmail: shipping.email
        });
        if (!evalResult.valid) {
            return jsonResponse({ error: evalResult.error, discountError: true }, corsHeaders, 400);
        }
        appliedDiscount = evalResult;
        if (evalResult.freeShipping && Array.isArray(shippingOptions)) {
            shippingOptions = shippingOptions.map(opt => {
                if (!opt?.shipping_rate_data?.fixed_amount) return opt;
                return {
                    ...opt,
                    shipping_rate_data: {
                        ...opt.shipping_rate_data,
                        fixed_amount: { ...opt.shipping_rate_data.fixed_amount, amount: 0 },
                        display_name: `${opt.shipping_rate_data.display_name || 'Shipping'} (Free Shipping - ${evalResult.code})`
                    }
                };
            });
        }
    }

    const origin = new URL(request.url).origin;

    const sessionParams = {
        mode: 'payment',
        currency: 'gbp',
        line_items: lineItems,
        shipping_options: shippingOptions,
        success_url: successUrl || `${origin}/order-success.html?session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: cancelUrl || `${origin}/shop.html`,
        metadata: {
            order_items: JSON.stringify(orderItems),
            shipping_address: JSON.stringify(shipping),
            // Kept separate from order_items, which is already close to
            // Stripe's 500-character metadata value limit.
            preorder_items: preorderLines.length ? JSON.stringify(preorderLines) : undefined,
            ...(appliedDiscount ? {
                discount_code: appliedDiscount.code,
                discount_code_id: String(appliedDiscount.discountCodeId),
                discount_amount: appliedDiscount.totalDiscount.toFixed(2),
                discount_type: appliedDiscount.type
            } : {})
        }
    };

    if (appliedDiscount && appliedDiscount.productDiscountPence > 0) {
        const stripeCoupon = await stripeRequest(env.STRIPE_SECRET_KEY, '/coupons', 'POST', {
            amount_off: appliedDiscount.productDiscountPence,
            currency: 'gbp',
            duration: 'once',
            name: `Discount ${appliedDiscount.code}`
        });
        sessionParams.discounts = [{ coupon: stripeCoupon.id }];
    }

    if (preorderLines.length > 0) {
        sessionParams.custom_text = {
            submit: {
                message: `This order contains pre-order items. It will not be shipped until ${formatShipDate(preorderShipDate)}.`
            }
        };
    }

    const session = await stripeRequest(env.STRIPE_SECRET_KEY, '/checkout/sessions', 'POST', sessionParams);

    return jsonResponse({ url: session.url, sessionId: session.id }, corsHeaders);
}

// --- Stripe Webhook ---

async function handleStripeWebhook(request, env, corsHeaders) {
    const payload = await request.text();
    const sigHeader = request.headers.get('stripe-signature');

    if (env.STRIPE_WEBHOOK_SECRET) {
        const valid = !!sigHeader && await verifyStripeSignature(payload, sigHeader, env.STRIPE_WEBHOOK_SECRET);
        if (!valid) {
            return new Response(JSON.stringify({ error: 'Invalid signature' }), {
                status: 400,
                headers: { ...corsHeaders, 'Content-Type': 'application/json' }
            });
        }
    }

    const event = JSON.parse(payload);

    if (event.type === 'checkout.session.completed') {
        try {
            await processCompletedCheckout(event.data.object, env, event.created ? new Date(event.created * 1000) : new Date());
            console.log('Order processed successfully');
        } catch (e) {
            console.error('processCompletedCheckout FAILED:', e.message, e.stack);
            return jsonResponse({ error: e.message }, corsHeaders, 500);
        }
    }

    return jsonResponse({ received: true }, corsHeaders);
}

async function processCompletedCheckout(session, env, placedAt = new Date()) {
    const existingOrder = await env.DB.prepare('SELECT id, invoice_number FROM orders WHERE stripe_session_id = ?').bind(session.id).first();
    if (existingOrder) return;
    const metadata = session.metadata || {};
    const items = tryParseJson(metadata.order_items) || [];
    const shippingAddress = tryParseJson(metadata.shipping_address) || {};

    const preorderLines = tryParseJson(metadata.preorder_items) || [];
    for (const [productId, quantity, shipDate, variantId] of preorderLines) {
        const item = items.find(i => i.id === productId && (!variantId || i.variantId === variantId));
        if (item) {
            item.preorderQuantity = quantity;
            item.preorderShipDate = shipDate;
        }
    }
    const preorderShipDate = latestShipDate(preorderLines.map(l => l[2]));
    const labels = preorderLines.length ? ['preorder'] : [];

    const shippingCost = session.shipping_cost?.amount_total ? session.shipping_cost.amount_total / 100 : 0;
    const shippingMethod = session.shipping_cost?.shipping_rate ? 'Shippo Rate' : 'Standard';
    const subtotal = items.reduce((s, i) => s + (i.totalPrice || i.price * i.quantity), 0);
    const total = (session.amount_total || 0) / 100;
    const discountCode = metadata.discount_code ? String(metadata.discount_code).trim().toUpperCase() : null;
    const discountCodeId = metadata.discount_code_id ? Number(metadata.discount_code_id) : null;
    const discountAmount = metadata.discount_amount !== undefined
        ? Number(Number(metadata.discount_amount).toFixed(2))
        : (session.total_details?.amount_discount ? Number((session.total_details.amount_discount / 100).toFixed(2)) : 0);

    const invoiceNumber = await allocateOrderNumber(env.DB, session.id, placedAt);

    console.log('Processing checkout:', session.id, 'items:', items.length, 'total:', total);

    try {
    await env.DB.prepare(`
        INSERT INTO orders
        (stripe_session_id, stripe_payment_intent, invoice_number, customer_name, customer_email,
         shipping_address, billing_address, items, subtotal, shipping_fees,
         total, currency, shipping_method, status, labels)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'new', ?)
    `).bind(
        session.id,
        session.payment_intent || null,
        invoiceNumber,
        shippingAddress.name || session.customer_details?.name || 'Unknown',
        session.customer_details?.email || shippingAddress.email || '',
        JSON.stringify(shippingAddress),
        JSON.stringify(session.customer_details || {}),
        JSON.stringify(items),
        subtotal,
        shippingCost,
        total,
        session.currency || 'gbp',
        shippingMethod,
        JSON.stringify(labels)
    ).run();

    } catch (error) {
        const duplicate = await env.DB.prepare('SELECT id FROM orders WHERE stripe_session_id = ?').bind(session.id).first();
        if (duplicate) return;
        throw error;
    }

    if (discountCode) {
        try {
            const savedOrder = await env.DB.prepare('SELECT id FROM orders WHERE stripe_session_id = ?').bind(session.id).first();
            if (savedOrder?.id) {
                await env.DB.prepare('UPDATE orders SET discount_code = ?, discount_amount = ? WHERE id = ?')
                    .bind(discountCode, discountAmount, savedOrder.id).run();
            }
            if (typeof recordDiscountRedemption === 'function') {
                await recordDiscountRedemption(env.DB, {
                    discountCodeId,
                    code: discountCode,
                    orderId: savedOrder?.id || null,
                    invoiceNumber,
                    stripeSessionId: session.id,
                    customerEmail: session.customer_details?.email || shippingAddress.email || '',
                    discountAmount,
                    orderSubtotal: subtotal,
                    orderTotal: total,
                    source: 'checkout'
                });
            }
        } catch (e) {
            console.error('Discount redemption log failed:', e.message);
        }
    }

    // Auto-decrement inventory. Pre-ordered units take stock below zero.
    try {
        for (const item of items) {
            if (item.id) {
                await env.DB.prepare(
                    'UPDATE inventory SET stock_quantity = stock_quantity - ?, updated_at = datetime(\'now\') WHERE product_id = ?'
                ).bind(item.quantity || 1, item.id).run();

                await env.DB.prepare(
                    'INSERT INTO inventory_log (product_id, change_amount, reason) VALUES (?, ?, ?)'
                ).bind(item.id, -(item.quantity || 1), `Order #${invoiceNumber}`).run();
            }
        }
    } catch (e) {
        console.error('Inventory update failed:', e.message);
    }

    // Send order confirmation email
    try {
        const customerEmail = session.customer_details?.email || shippingAddress.email || '';
        if (customerEmail) {
            const emailData = {
                invoiceNumber,
                customerName: shippingAddress.name || session.customer_details?.name || 'Customer',
                customerEmail,
                items,
                subtotal,
                discountCode,
                discountAmount,
                shippingFees: shippingCost,
                shippingMethod,
                total,
                currency: session.currency || 'gbp',
                createdAt: new Date().toISOString(),
                shippingAddress,
                billingAddress: session.customer_details || {},
                preorderShipDate
            };
            const email = orderConfirmationEmail(emailData);
            await sendEmail(env, customerEmail, email.subject, email.html, { type: 'confirmation', invoiceNumber });
        }
    } catch (e) {
        console.error('Confirmation email failed:', e.message);
    }

    // Discord notification
    if (env.DISCORD_WEBHOOK_URL) {
        try {
            await sendDiscordNotification(env.DISCORD_WEBHOOK_URL, {
                invoiceNumber, items, total,
                currency: session.currency || 'gbp',
                shippingAddress,
                customerEmail: session.customer_details?.email || ''
            });
        } catch (e) {
            console.error('Discord notification failed:', e.message);
        }
    }
}

// --- Admin: Manual Orders ---

async function handleCreateManualOrder(request, env, corsHeaders, distributor = false) {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') return jsonResponse({ error: 'Invalid order details' }, corsHeaders, 400);

    const selectedProducts = Array.isArray(body.selectedProducts) ? body.selectedProducts : [];
    const parcelWeight = body.parcelWeight;
    let manualSessionId = 'manual_' + crypto.randomUUID();
    if (distributor) {
        if (!/^[a-f0-9-]{36}$/.test(body.requestId || '')) {
            return jsonResponse({ error: 'Invalid distributor order reference' }, corsHeaders, 400);
        }
        manualSessionId = 'distributor_' + body.requestId;
        const existing = await env.DB.prepare('SELECT * FROM orders WHERE stripe_session_id = ?').bind(manualSessionId).first();
        if (existing) return jsonResponse({ success: true, order: parseOrderJson(existing) }, corsHeaders);
        if (!validParcelWeight(parcelWeight)) {
            return jsonResponse({ error: 'Enter the packed parcel weight in whole grams' }, corsHeaders, 400);
        }
        const validProducts = selectedProducts.length > 0 && selectedProducts.length <= 30 &&
            selectedProducts.every(item => typeof item?.id === 'string' && item.id.trim() &&
                Number.isSafeInteger(item.quantity) && item.quantity > 0 && item.quantity <= 100000 &&
                Number.isSafeInteger(item.unitPricePence) && item.unitPricePence >= 0 && item.unitPricePence <= 100000000) &&
            new Set(selectedProducts.map(item => item.id.trim())).size === selectedProducts.length;
        if (!validProducts || !Number.isSafeInteger(body.shippingPence) || body.shippingPence < 0 || body.shippingPence > 100000000) {
            return jsonResponse({ error: 'Enter a quantity and GBP unit price for each distinct product, and a valid shipping charge' }, corsHeaders, 400);
        }
    }

    const toFiniteNumber = (value, fallback = 0) => {
        const parsed = Number.parseFloat(value);
        return Number.isFinite(parsed) ? parsed : fallback;
    };

    const customerName = String(body.customerName || '').trim() || 'Review Recipient';
    const customerEmail = String(body.customerEmail || '').trim();
    if (!customerEmail || !customerEmail.includes('@')) {
        return jsonResponse({ error: 'customerEmail must be a valid email address' }, corsHeaders, 400);
    }

    const incomingShipping = body.shippingAddress && typeof body.shippingAddress === 'object' ? body.shippingAddress : {};
    const shippingAddress = {
        name: String(incomingShipping.name || customerName).trim(),
        company: String(incomingShipping.company || '').trim(),
        address1: String(incomingShipping.address1 || incomingShipping.street1 || '').trim(),
        address2: String(incomingShipping.address2 || incomingShipping.street2 || '').trim(),
        city: String(incomingShipping.city || '').trim(),
        province: String(incomingShipping.province || incomingShipping.state || '').trim(),
        postalCode: String(incomingShipping.postalCode || incomingShipping.zip || '').trim(),
        country: String(incomingShipping.country || incomingShipping.countryCode || 'GB').trim().toUpperCase(),
        phone: String(incomingShipping.phone || '').trim(),
        email: String(incomingShipping.email || customerEmail).trim()
    };

    if (distributor && (!String(body.customerName || '').trim() || !shippingAddress.company ||
        !/^[A-Z]{2}$/.test(shippingAddress.country) || (shippingAddress.country === 'US' && !shippingAddress.province))) {
        return jsonResponse({ error: 'Enter the distributor, recipient, country code and state for US addresses' }, corsHeaders, 400);
    }
    if (!shippingAddress.name || !shippingAddress.address1 || !shippingAddress.city || !shippingAddress.postalCode || !shippingAddress.country) {
        return jsonResponse({ error: 'shippingAddress must include name, address1, city, postalCode, and country' }, corsHeaders, 400);
    }
    if (shippingAddress.country.length !== 2) {
        return jsonResponse({ error: 'shippingAddress.country must be a 2-letter country code' }, corsHeaders, 400);
    }

    const zeroValue = !distributor && body.zeroValue !== false;
    const parseQuantity = (value) => Math.max(1, Number.parseInt(value, 10) || 1);
    const items = [];

    if (selectedProducts.length > 0) {
        const mergedSelections = new Map();
        for (const selected of selectedProducts) {
            const productId = String(selected?.id || selected?.productId || '').trim();
            if (!productId) continue;
            const quantity = parseQuantity(selected?.quantity);
            mergedSelections.set(productId, (mergedSelections.get(productId) || 0) + quantity);
        }

        if (mergedSelections.size === 0) {
            return jsonResponse({ error: 'selectedProducts must include at least one valid product ID' }, corsHeaders, 400);
        }

        for (const [productId, quantity] of mergedSelections.entries()) {
            const product = await env.DB.prepare('SELECT * FROM inventory WHERE product_id = ?').bind(productId).first();
            if (!product) {
                return jsonResponse({ error: `Selected product not found: ${productId}` }, corsHeaders, 400);
            }
            if (product.active === 0) {
                return jsonResponse({ error: `Selected product is archived: ${product.product_name || productId}` }, corsHeaders, 400);
            }

            const basePrice = Math.max(0, toFiniteNumber(product.price, 0));
            const wholesalePrice = distributor ? selectedProducts.find(item => item.id.trim() === productId).unitPricePence / 100 : basePrice;
            const unitPrice = zeroValue ? 0 : wholesalePrice;
            const lineTotal = zeroValue ? 0 : Number((unitPrice * quantity).toFixed(2));
            const weight = Math.max(1, Number.parseInt(product.weight, 10) || 100);
            const lineItem = {
                id: String(product.product_id || productId).trim(),
                name: String(product.product_name || productId).trim(),
                price: unitPrice,
                quantity,
                totalPrice: lineTotal,
                weight
            };

            const length = toFiniteNumber(product.length_cm ?? product.length ?? product.parcel_length_cm, 0);
            const width = toFiniteNumber(product.width_cm ?? product.width ?? product.parcel_width_cm, 0);
            const height = toFiniteNumber(product.height_cm ?? product.height ?? product.parcel_height_cm, 0);
            if (length > 0) lineItem.length = length;
            if (width > 0) lineItem.width = width;
            if (height > 0) lineItem.height = height;

            items.push(lineItem);
        }
    } else {
        const rawItems = Array.isArray(body.items) && body.items.length > 0 ? body.items : [{
            id: 'review-unit',
            name: 'FPVGate Review Unit',
            price: 0,
            quantity: 1,
            totalPrice: 0,
            weight: 100
        }];
        rawItems.forEach((item, index) => {
            const quantity = parseQuantity(item?.quantity);
            const unitPrice = zeroValue ? 0 : Math.max(0, toFiniteNumber(item?.price, 0));
            const computedTotal = zeroValue ? 0 : Number((unitPrice * quantity).toFixed(2));
            const lineItem = {
                id: String(item?.id || `manual-item-${index + 1}`).trim(),
                name: String(item?.name || `Manual Item ${index + 1}`).trim(),
                price: unitPrice,
                quantity,
                totalPrice: computedTotal,
                weight: Math.max(1, Number.parseInt(item?.weight, 10) || 100)
            };
            const length = toFiniteNumber(item?.length, 0);
            const width = toFiniteNumber(item?.width, 0);
            const height = toFiniteNumber(item?.height, 0);
            if (length > 0) lineItem.length = length;
            if (width > 0) lineItem.width = width;
            if (height > 0) lineItem.height = height;
            items.push(lineItem);
        });
    }

    const subtotal = zeroValue ? 0 : Number(items.reduce((sum, item) => sum + (item.totalPrice || 0), 0).toFixed(2));
    let shippingFees = distributor ? body.shippingPence / 100 : zeroValue ? 0 : Math.max(0, toFiniteNumber(body.shippingFees, 0));
    let appliedManualDiscount = null;
    if (body.discountCode && String(body.discountCode).trim() && typeof evaluateDiscountCode === 'function') {
        const evalManual = await evaluateDiscountCode(env.DB, {
            code: body.discountCode,
            items,
            shippingAmount: shippingFees,
            customerEmail
        });
        if (!evalManual.valid) {
            return jsonResponse({ error: evalManual.error }, corsHeaders, 400);
        }
        appliedManualDiscount = evalManual;
        if (!zeroValue && evalManual.freeShipping) {
            shippingFees = 0;
        }
    }
    const rawTotal = zeroValue ? 0 : (!distributor && body.total !== undefined ? toFiniteNumber(body.total, subtotal + shippingFees) : subtotal + shippingFees);
    const manualProductDiscount = (!zeroValue && appliedManualDiscount) ? appliedManualDiscount.productDiscount : 0;
    const total = zeroValue ? 0 : Number(Math.max(0, rawTotal - manualProductDiscount).toFixed(2));

    const incomingLabels = Array.isArray(body.labels) ? body.labels : [];
    const labels = distributor ? ['wholesale'] : [...new Set(incomingLabels.map((value) => String(value || '').trim().toLowerCase()).filter(Boolean))].slice(0, 10);
    if (labels.length === 0 && zeroValue) labels.push('review');

    const defaultShippingMethod = distributor ? 'Distributor Shipment' : zeroValue ? 'Review Unit Shipment' : 'Manual Shipment';
    const shippingMethod = String(body.shippingMethod || defaultShippingMethod).trim() || defaultShippingMethod;
    const notePrefix = distributor ? 'DISTRIBUTOR STOCK ORDER' : zeroValue ? 'REVIEW ORDER' : 'MANUAL ORDER';
    const noteText = String(body.notes || '').trim();
    const notes = noteText ? `${notePrefix}: ${noteText}` : notePrefix;

    const invoiceNumber = await allocateOrderNumber(env.DB, manualSessionId);

    const distributorFields = distributor ? ['distributor_stock', parcelWeight] : [];
    const insertion = await env.DB.prepare(`
        INSERT INTO orders
        (stripe_session_id, stripe_payment_intent, invoice_number, customer_name, customer_email,
         shipping_address, billing_address, items, subtotal, shipping_fees,
         total, currency, shipping_method, status, labels, notes${distributor ? ', order_type, parcel_weight_g' : ''})
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'new', ?, ?${distributor ? ', ?, ?' : ''})
        ON CONFLICT(stripe_session_id) DO NOTHING
    `).bind(
        manualSessionId,
        null,
        invoiceNumber,
        customerName,
        customerEmail,
        JSON.stringify(shippingAddress),
        JSON.stringify({}),
        JSON.stringify(items),
        subtotal,
        shippingFees,
        total,
        'gbp',
        shippingMethod,
        JSON.stringify(labels),
        notes,
        ...distributorFields
    ).run();

    let order = await env.DB.prepare('SELECT * FROM orders WHERE invoice_number = ?').bind(invoiceNumber).first();

    if (appliedManualDiscount && order?.id) {
        try {
            await env.DB.prepare('UPDATE orders SET discount_code = ?, discount_amount = ? WHERE id = ?')
                .bind(appliedManualDiscount.code, appliedManualDiscount.totalDiscount, order.id).run();
            if (typeof recordDiscountRedemption === 'function') {
                await recordDiscountRedemption(env.DB, {
                    discountCodeId: appliedManualDiscount.discountCodeId,
                    code: appliedManualDiscount.code,
                    orderId: order.id,
                    invoiceNumber,
                    stripeSessionId: manualSessionId,
                    customerEmail,
                    discountAmount: appliedManualDiscount.totalDiscount,
                    orderSubtotal: subtotal,
                    orderTotal: total,
                    source: 'manual'
                });
            }
            order = await env.DB.prepare('SELECT * FROM orders WHERE id = ?').bind(order.id).first();
        } catch (e) {
            console.error('Manual order discount update failed:', e.message);
        }
    }

    let discordStatus = 'not_configured';
    if (env.DISCORD_WEBHOOK_URL && (insertion.meta?.changes ?? insertion.changes) > 0) {
        try {
            await sendDiscordNotification(env.DISCORD_WEBHOOK_URL, {
                invoiceNumber, items, total, currency: 'gbp', shippingAddress, customerEmail,
                orderKind: distributor ? 'Distributor Stock Order' : labels.includes('test') ? 'Test Order' : zeroValue ? 'Review Order' : 'Manual Order'
            });
            discordStatus = 'sent';
        } catch {
            discordStatus = 'failed';
            console.error('Manual order saved; Discord notification failed:', invoiceNumber);
        }
    }
    return jsonResponse({ success: true, order: parseOrderJson(order), discord_notification_status: discordStatus }, corsHeaders);
}

// --- Admin: Orders ---

async function handleListOrders(request, env, corsHeaders) {
    const url = new URL(request.url);
    const status = url.searchParams.get('status');
    const showArchived = url.searchParams.get('archived') === '1';
    const label = url.searchParams.get('label');
    const limit = parseInt(url.searchParams.get('limit') || '50');
    const offset = parseInt(url.searchParams.get('offset') || '0');

    let query = 'SELECT * FROM orders';
    const conditions = [];
    const params = [];

    if (showArchived) {
        conditions.push('archived = 1');
    } else {
        conditions.push('(archived = 0 OR archived IS NULL)');
    }

    if (status) {
        conditions.push('status = ?');
        params.push(status);
    }

    if (label) {
        conditions.push("labels LIKE '%" + label.replace(/'/g, "''") + "%'");
    }

    if (conditions.length > 0) {
        query += ' WHERE ' + conditions.join(' AND ');
    }

    query += ' ORDER BY created_at DESC LIMIT ? OFFSET ?';
    params.push(limit, offset);

    const result = await env.DB.prepare(query).bind(...params).all();
    const counts = await env.DB.prepare('SELECT status, COUNT(*) as count FROM orders WHERE (archived = 0 OR archived IS NULL) GROUP BY status').all();
    const archivedCount = await env.DB.prepare('SELECT COUNT(*) as count FROM orders WHERE archived = 1').first();

    return jsonResponse({
        orders: result.results.map(parseOrderJson),
        total: result.results.length,
        counts: counts.results,
        archivedCount: archivedCount?.count || 0
    }, corsHeaders);
}

async function handleUpdateLabels(orderId, request, env, corsHeaders) {
    const body = await request.json();
    const { labels } = body;
    if (!Array.isArray(labels)) return jsonResponse({ error: 'labels must be an array' }, corsHeaders, 400);
    const cleaned = labels.map(l => String(l).trim()).filter(Boolean).slice(0, 10);
    await env.DB.prepare("UPDATE orders SET labels = ?, updated_at = datetime('now') WHERE id = ?").bind(JSON.stringify(cleaned), orderId).run();
    return jsonResponse({ success: true, labels: cleaned }, corsHeaders);
}

async function handleArchiveOrder(orderId, request, env, corsHeaders) {
    const body = await request.json();
    const archived = body.archived ? 1 : 0;
    const result = await env.DB.prepare("UPDATE orders SET archived = ?, updated_at = datetime('now') WHERE id = ?").bind(archived, orderId).run();
    if (result.meta.changes === 0) return jsonResponse({ error: 'Order not found' }, corsHeaders, 404);
    return jsonResponse({ success: true, archived: !!archived }, corsHeaders);
}

async function handleGetOrder(orderId, env, corsHeaders, includeShippingHistory) {
    const order = await env.DB.prepare('SELECT * FROM orders WHERE id = ?').bind(orderId).first();
    if (!order) return jsonResponse({ error: 'Order not found' }, corsHeaders, 404);
    const detail = parseOrderJson(order);
    if (includeShippingHistory) {
        const history = await env.DB.prepare(`
            SELECT previous_tracking_number, previous_label_url, created_at, transaction_id IS NULL AS pending
            FROM order_reshipments WHERE order_id = ? ORDER BY rowid DESC
        `).bind(orderId).all();
        detail.shipping_history = history.results.filter(shipment => !shipment.pending);
        detail.reship_pending = history.results.some(shipment => shipment.pending);
    }
    return jsonResponse(detail, corsHeaders);
}

async function handleUpdateOrder(orderId, request, env, corsHeaders) {
    const order = await env.DB.prepare('SELECT * FROM orders WHERE id = ?').bind(orderId).first();
    if (!order) return jsonResponse({ error: 'Order not found' }, corsHeaders, 404);

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
        return jsonResponse({ error: 'Invalid JSON body' }, corsHeaders, 400);
    }

    const parsedShipping = tryParseJson(order.shipping_address);
    const currentShipping = parsedShipping && typeof parsedShipping === 'object' && !Array.isArray(parsedShipping) ? parsedShipping : {};
    const incomingShipping = body.shipping_address && typeof body.shipping_address === 'object' && !Array.isArray(body.shipping_address) ? body.shipping_address : {};
    const mergedShipping = { ...currentShipping, ...incomingShipping };

    if (body.phone !== undefined) mergedShipping.phone = body.phone;
    if (mergedShipping.street1 && !mergedShipping.address1) mergedShipping.address1 = mergedShipping.street1;
    if (mergedShipping.street2 && !mergedShipping.address2) mergedShipping.address2 = mergedShipping.street2;
    if (mergedShipping.state && !mergedShipping.province) mergedShipping.province = mergedShipping.state;
    if (mergedShipping.zip && !mergedShipping.postalCode) mergedShipping.postalCode = mergedShipping.zip;
    if (mergedShipping.countryCode && !mergedShipping.country) mergedShipping.country = mergedShipping.countryCode;

    const customerName = (typeof body.customer_name === 'string' ? body.customer_name : (mergedShipping.name || order.customer_name || '')).trim();
    const customerEmail = (typeof body.customer_email === 'string' ? body.customer_email : (mergedShipping.email || order.customer_email || '')).trim();

    if (!customerName) return jsonResponse({ error: 'customer_name is required' }, corsHeaders, 400);
    if (!customerEmail) return jsonResponse({ error: 'customer_email is required' }, corsHeaders, 400);
    if (!customerEmail.includes('@')) return jsonResponse({ error: 'customer_email must be valid' }, corsHeaders, 400);

    const shippingAddress = {
        name: String(mergedShipping.name || customerName).trim(),
        company: String(mergedShipping.company || '').trim(),
        address1: String(mergedShipping.address1 || '').trim(),
        address2: String(mergedShipping.address2 || '').trim(),
        city: String(mergedShipping.city || '').trim(),
        province: String(mergedShipping.province || '').trim(),
        postalCode: String(mergedShipping.postalCode || '').trim(),
        country: String(mergedShipping.country || '').trim().toUpperCase(),
        phone: String(mergedShipping.phone || '').trim(),
        email: String(mergedShipping.email || customerEmail).trim()
    };

    if (!shippingAddress.name || !shippingAddress.address1 || !shippingAddress.city || !shippingAddress.postalCode || !shippingAddress.country) {
        return jsonResponse({ error: 'shipping_address must include name, address1, city, postalCode, and country' }, corsHeaders, 400);
    }

    await env.DB.prepare(
        "UPDATE orders SET customer_name = ?, customer_email = ?, shipping_address = ?, updated_at = datetime('now') WHERE id = ?"
    ).bind(
        customerName,
        customerEmail,
        JSON.stringify(shippingAddress),
        orderId
    ).run();

    const updated = await env.DB.prepare('SELECT * FROM orders WHERE id = ?').bind(orderId).first();
    return jsonResponse({ success: true, order: parseOrderJson(updated) }, corsHeaders);
}

function validParcelWeight(weight) {
    return Number.isSafeInteger(weight) && weight > 0 && weight <= 1000000;
}

function canReship(order) {
    return ['label_created', 'shipped', 'completed'].includes(order.status)
        && Boolean(order.tracking_number || order.label_url);
}

async function reshipVersion(order) {
    const snapshot = JSON.stringify([
        order.id, order.updated_at, order.shipping_address, order.items,
        order.status, order.tracking_number, order.label_url
    ]);
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(snapshot));
    return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
}

const RESHIP_PENDING_MESSAGE = 'A reship label purchase is pending or needs verification. Check Shippo before buying another label.';

async function handleGetOrderRates(orderId, request, env, corsHeaders) {
    const order = await env.DB.prepare('SELECT * FROM orders WHERE id = ?').bind(orderId).first();
    if (!order) return jsonResponse({ error: 'Order not found' }, corsHeaders, 404);

    const body = await request.json().catch(() => null);
    const reship = body?.reship === true;
    if (reship && !canReship(order)) {
        return jsonResponse({ error: 'This order cannot be reshipped' }, corsHeaders, 409);
    }
    if (reship && await env.DB.prepare(
        'SELECT 1 FROM order_reshipments WHERE order_id = ? AND transaction_id IS NULL'
    ).bind(orderId).first()) {
        return jsonResponse({ error: RESHIP_PENDING_MESSAGE }, corsHeaders, 409);
    }
    const shippingAddress = JSON.parse(order.shipping_address);
    const orderItems = tryParseJson(order.items) || [];
    let parcel = null;
    if (order.order_type === 'distributor_stock') {
        const weight = body?.parcelWeight ?? order.parcel_weight_g;
        if (!validParcelWeight(weight)) {
            return jsonResponse({ error: 'Enter the packed parcel weight in whole grams' }, corsHeaders, 400);
        }
        parcel = { ...buildParcelFromItems(orderItems), weight };
    }

    try {
        const shipment = await getShippingRates(env.SHIPPO_API_TOKEN, shippingAddress, parcel, orderItems, env.EORI_NUMBER || '');

        if (!reship && parcel) {
            await env.DB.prepare("UPDATE orders SET shippo_shipment_id = ?, parcel_weight_g = ?, updated_at = datetime('now') WHERE id = ?")
                .bind(shipment.object_id, parcel.weight, orderId).run();
        } else if (!reship) {
            await env.DB.prepare(
                'UPDATE orders SET shippo_shipment_id = ?, updated_at = datetime(\'now\') WHERE id = ?'
            ).bind(shipment.object_id, orderId).run();
        }

        const rates = (shipment.rates || []).map(rate => ({
            objectId: rate.object_id,
            amount: rate.amount,
            currency: rate.currency,
            provider: rate.provider,
            serviceName: rate.servicelevel?.name || 'Standard',
            estimatedDays: rate.estimated_days,
            durationTerms: rate.duration_terms || ''
        }));

        return jsonResponse({
            rates, shipmentId: shipment.object_id,
            ...(reship ? {
                reshipVersion: await reshipVersion(order),
                parcelWeight: parcel?.weight
            } : {})
        }, corsHeaders);
    } catch (error) {
        return jsonResponse({ error: `Failed to get rates: ${error.message}` }, corsHeaders, 500);
    }
}

async function handleCreateLabel(orderId, request, env, corsHeaders) {
    const order = await env.DB.prepare('SELECT * FROM orders WHERE id = ?').bind(orderId).first();
    if (!order) return jsonResponse({ error: 'Order not found' }, corsHeaders, 404);

    const body = await request.json();
    const reship = body?.reship === true;
    if (order.label_url && !reship) {
        return jsonResponse({ error: 'Label already created', labelUrl: order.label_url, trackingNumber: order.tracking_number }, corsHeaders, 400);
    }

    if (!body?.rateId) return jsonResponse({ error: 'rateId is required' }, corsHeaders, 400);

    if (reship) {
        if (typeof body.shipmentId !== 'string' || !body.shipmentId
            || (order.order_type === 'distributor_stock' && !validParcelWeight(body.parcelWeight))) {
            return jsonResponse({ error: 'Get fresh reship rates before purchasing a label' }, corsHeaders, 400);
        }
        if (!canReship(order) || body.reshipVersion !== await reshipVersion(order)) {
            return jsonResponse({ error: 'The order changed. Reload it and get fresh reship rates.' }, corsHeaders, 409);
        }
        const claim = await env.DB.prepare(`
            INSERT OR IGNORE INTO order_reshipments
                (rate_id, order_id, previous_tracking_number, previous_label_url, previous_transaction_id)
            SELECT ?, id, tracking_number, label_url, shippo_transaction_id FROM orders
            WHERE id = ? AND updated_at IS ? AND shipping_address = ? AND items = ?
                AND status = ? AND tracking_number IS ? AND label_url IS ?
        `).bind(body.rateId, orderId, order.updated_at, order.shipping_address, order.items,
            order.status, order.tracking_number, order.label_url).run();
        if (!claim.meta.changes) {
            return jsonResponse({ error: 'The order or quote already changed, or a reship label purchase is pending. Reload the order.' }, corsHeaders, 409);
        }
    }

    let label;
    try {
        const labelFileType = resolveShippoLabelFileType(env, body.labelFileType);
        label = await purchaseLabel(env.SHIPPO_API_TOKEN, body.rateId, labelFileType);
    } catch (error) {
        if (reship) {
            if (error.transactionStatus !== 'ERROR' && ![400, 401, 403, 404, 422].includes(error.httpStatus)) {
                return jsonResponse({ error: RESHIP_PENDING_MESSAGE }, corsHeaders, 502);
            }
            await env.DB.prepare('DELETE FROM order_reshipments WHERE rate_id = ? AND order_id = ?')
                .bind(body.rateId, orderId).run();
        }
        return jsonResponse({ error: `Label creation failed: ${error.message}` }, corsHeaders, 500);
    }

    try {
        const update = env.DB.prepare(`
            UPDATE orders SET tracking_number = ?, shippo_transaction_id = ?, label_url = ?,
                ${reship ? 'shippo_shipment_id = ?, parcel_weight_g = COALESCE(?, parcel_weight_g),' : ''}
                status = CASE WHEN status IN ('cancelled', 'refunded') THEN status ELSE 'label_created' END,
                updated_at = datetime('now') WHERE id = ?
        `).bind(label.trackingNumber, label.transactionId, label.labelUrl,
            ...(reship ? [body.shipmentId, order.order_type === 'distributor_stock' ? body.parcelWeight : null] : []),
            orderId);
        if (reship) {
            await env.DB.batch([
                update,
                env.DB.prepare('UPDATE order_reshipments SET transaction_id = ? WHERE rate_id = ? AND order_id = ?')
                    .bind(label.transactionId, body.rateId, orderId)
            ]);
        } else {
            await update.run();
        }

        // Send tracking number email
        try {
            const updatedOrder = await env.DB.prepare('SELECT * FROM orders WHERE id = ?').bind(orderId).first();
            if (updatedOrder?.customer_email && !['cancelled', 'refunded'].includes(updatedOrder.status)) {
                const emailData = normalizeOrder(updatedOrder);
                emailData.trackingUrl = label.trackingUrlProvider || '';
                const email = trackingNumberEmail(emailData);
                await sendEmail(env, updatedOrder.customer_email, email.subject, email.html, { type: 'tracking', orderId, invoiceNumber: updatedOrder.invoice_number });
            }
        } catch (e) {
            console.error('Tracking email failed:', e.message);
        }

        return jsonResponse({ success: true, trackingNumber: label.trackingNumber, labelUrl: label.labelUrl, labelFileType: label.labelFileType, transactionId: label.transactionId }, corsHeaders);
    } catch (error) {
        if (reship) return jsonResponse({ error: RESHIP_PENDING_MESSAGE }, corsHeaders, 502);
        return jsonResponse({ error: `Label creation failed: ${error.message}` }, corsHeaders, 500);
    }
}

async function handleUploadLabel(orderId, request, env, corsHeaders) {
    const order = await env.DB.prepare('SELECT * FROM orders WHERE id = ?').bind(orderId).first();
    if (!order) return jsonResponse({ error: 'Order not found' }, corsHeaders, 404);

    const formData = await request.formData();
    const file = formData.get('label');
    if (!file) return jsonResponse({ error: 'No file provided' }, corsHeaders, 400);
    if (file.size > 10 * 1024 * 1024) return jsonResponse({ error: 'File must be under 10MB' }, corsHeaders, 400);

    const key = `labels/order-${orderId}-${Date.now()}.pdf`;
    await env.IMAGES.put(key, file.stream(), { httpMetadata: { contentType: 'application/pdf' } });

    const origin = new URL(request.url).origin;
    const labelUrl = `${origin}/images/${key}`;

    await env.DB.prepare(`
        UPDATE orders SET label_url = ?, status = CASE WHEN status = 'new' THEN 'label_created' ELSE status END,
            updated_at = datetime('now') WHERE id = ?
    `).bind(labelUrl, orderId).run();

    return jsonResponse({ success: true, labelUrl }, corsHeaders);
}

async function handleUpdateStatus(orderId, request, env, corsHeaders) {
    const body = await request.json();
    const { status, trackingNumber, notes } = body;

    const validStatuses = ['new', 'label_created', 'shipped', 'completed', 'cancelled', 'refunded'];
    if (!validStatuses.includes(status)) {
        return jsonResponse({ error: `Invalid status. Must be one of: ${validStatuses.join(', ')}` }, corsHeaders, 400);
    }

    let query = 'UPDATE orders SET status = ?, updated_at = datetime(\'now\')';
    const params = [status];

    if (trackingNumber !== undefined) { query += ', tracking_number = ?'; params.push(trackingNumber); }
    if (notes !== undefined) { query += ', notes = ?'; params.push(notes); }

    query += ' WHERE id = ?';
    params.push(orderId);

    const result = await env.DB.prepare(query).bind(...params).run();
    if (result.meta.changes === 0) return jsonResponse({ error: 'Order not found' }, corsHeaders, 404);

    // Send tracking number email when tracking is set manually
    if (trackingNumber) {
        try {
            const order = await env.DB.prepare('SELECT * FROM orders WHERE id = ?').bind(orderId).first();
            if (order && order.customer_email) {
                const emailData = normalizeOrder(order);
                emailData.trackingUrl = '';
                const email = trackingNumberEmail(emailData);
                await sendEmail(env, order.customer_email, email.subject, email.html, { type: 'tracking', orderId, invoiceNumber: order.invoice_number });
            }
        } catch (e) {
            console.error('Tracking email failed:', e.message);
        }
    }

    // Send shipped notification email
    if (status === 'shipped') {
        try {
            const order = await env.DB.prepare('SELECT * FROM orders WHERE id = ?').bind(orderId).first();
            if (order && order.customer_email) {
                const emailData = normalizeOrder(order);
                const email = orderShippedEmail(emailData);
                await sendEmail(env, order.customer_email, email.subject, email.html, { type: 'shipped', orderId, invoiceNumber: order.invoice_number });
            }
        } catch (e) {
            console.error('Shipped email failed:', e.message);
        }
    }

    return jsonResponse({ success: true, status }, corsHeaders);
}

// --- Manual Email Send ---

async function handleSendEmail(orderId, request, env, corsHeaders) {
    const order = await env.DB.prepare('SELECT * FROM orders WHERE id = ?').bind(orderId).first();
    if (!order) return jsonResponse({ error: 'Order not found' }, corsHeaders, 404);
    if (!order.customer_email) return jsonResponse({ error: 'No customer email on this order' }, corsHeaders, 400);

    const body = await request.json();
    const { type } = body;

    const emailData = normalizeOrder(order);

    try {
        const emailMeta = { orderId, invoiceNumber: order.invoice_number };

        if (type === 'tracking') {
            if (!order.tracking_number) return jsonResponse({ error: 'No tracking number set' }, corsHeaders, 400);
            emailData.trackingUrl = '';
            const email = trackingNumberEmail(emailData);
            await sendEmail(env, order.customer_email, email.subject, email.html, { ...emailMeta, type: 'tracking' });
        } else if (type === 'shipped') {
            const email = orderShippedEmail(emailData);
            await sendEmail(env, order.customer_email, email.subject, email.html, { ...emailMeta, type: 'shipped' });
        } else if (type === 'confirmation') {
            const email = orderConfirmationEmail(emailData);
            await sendEmail(env, order.customer_email, email.subject, email.html, { ...emailMeta, type: 'confirmation' });
        } else {
            return jsonResponse({ error: 'Invalid email type. Must be: tracking, shipped, or confirmation' }, corsHeaders, 400);
        }

        return jsonResponse({ success: true, type, sentTo: order.customer_email }, corsHeaders);
    } catch (e) {
        return jsonResponse({ error: `Failed to send email: ${e.message}` }, corsHeaders, 500);
    }
}

// --- Shippo Tracking Webhook ---

async function handleShippoWebhook(request, env, corsHeaders) {
    let payload;
    try {
        payload = await request.json();
    } catch {
        return jsonResponse({ error: 'Invalid JSON' }, corsHeaders, 400);
    }

    if (payload.event !== 'track_updated' || !payload.data) {
        return jsonResponse({ received: true, skipped: true }, corsHeaders);
    }

    const data = payload.data;
    const trackingNumber = data.tracking_number;
    if (!trackingNumber) return jsonResponse({ received: true }, corsHeaders);

    // Find the order or return by tracking number
    const order = await env.DB.prepare('SELECT id, status FROM orders WHERE tracking_number = ?').bind(trackingNumber).first();
    const ret = await env.DB.prepare('SELECT id, order_id, status FROM returns WHERE tracking_number = ?').bind(trackingNumber).first();
    const previous = !order && !ret ? await env.DB.prepare(`
        SELECT order_id FROM order_reshipments
        WHERE previous_tracking_number = ? AND transaction_id IS NOT NULL ORDER BY rowid DESC LIMIT 1
    `).bind(trackingNumber).first() : null;
    const orderId = order?.id ?? ret?.order_id ?? previous?.order_id ?? null;

    // Clear existing events for this tracking number and re-insert full history
    await env.DB.prepare('DELETE FROM tracking_events WHERE tracking_number = ?').bind(trackingNumber).run();

    const history = data.tracking_history || [];
    for (const evt of history) {
        const loc = evt.location || {};
        await env.DB.prepare(
            `INSERT INTO tracking_events (order_id, tracking_number, carrier, status, substatus_code, substatus_text, status_details, location_city, location_state, location_country, location_zip, status_date)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).bind(
            orderId,
            trackingNumber,
            data.carrier || null,
            evt.status || 'UNKNOWN',
            evt.substatus?.code || null,
            evt.substatus?.text || null,
            evt.status_details || null,
            loc.city || null,
            loc.state || null,
            loc.country || null,
            loc.zip || null,
            evt.status_date || null
        ).run();
    }

    // Auto-complete order when delivered
    if (order && data.tracking_status?.status === 'DELIVERED' && order.status === 'shipped') {
        await env.DB.prepare("UPDATE orders SET status = 'completed', updated_at = datetime('now') WHERE id = ? AND tracking_number = ? AND status = 'shipped'")
            .bind(orderId, trackingNumber).run();
        console.log(`Order ${orderId} auto-completed (tracking DELIVERED)`);
    }

    // Auto-update return status based on tracking
    if (ret) {
        const latestStatus = data.tracking_status?.status;
        if (latestStatus === 'TRANSIT' && ret.status === 'label_created') {
            await env.DB.prepare("UPDATE returns SET status = 'in_transit', updated_at = datetime('now') WHERE id = ?").bind(ret.id).run();
            console.log(`Return ${ret.id} now in_transit`);
        } else if (latestStatus === 'DELIVERED' && (ret.status === 'label_created' || ret.status === 'in_transit')) {
            await env.DB.prepare("UPDATE returns SET status = 'received', updated_at = datetime('now') WHERE id = ?").bind(ret.id).run();
            console.log(`Return ${ret.id} received`);
        }
    }

    console.log(`Tracking updated: ${trackingNumber} - ${data.tracking_status?.status || 'unknown'} (${history.length} events)`);
    return jsonResponse({ received: true }, corsHeaders);
}

// --- Tracking ---

async function handleGetTracking(orderId, env, corsHeaders) {
    const result = await env.DB.prepare(
        'SELECT * FROM tracking_events WHERE order_id = ? ORDER BY status_date ASC'
    ).bind(orderId).all();

    // Also get the order's tracking number for context
    const order = await env.DB.prepare('SELECT tracking_number FROM orders WHERE id = ?').bind(orderId).first();

    return jsonResponse({
        trackingNumber: order?.tracking_number || null,
        events: result.results || []
    }, corsHeaders);
}

// --- Returns ---

async function handleCreateReturn(orderId, request, env, corsHeaders) {
    const order = await env.DB.prepare('SELECT * FROM orders WHERE id = ?').bind(orderId).first();
    if (!order) return jsonResponse({ error: 'Order not found' }, corsHeaders, 404);

    // Check no active return already exists
    const existing = await env.DB.prepare("SELECT id FROM returns WHERE order_id = ? AND status NOT IN ('cancelled', 'refunded', 'replaced')").bind(orderId).first();
    if (existing) return jsonResponse({ error: 'An active return already exists for this order' }, corsHeaders, 400);

    const body = await request.json();
    const { reason, items } = body;

    const orderItems = tryParseJson(order.items) || [];
    const resolution = body.resolution || 'refund';
    if (!['refund','replacement'].includes(resolution)) return jsonResponse({error:'Invalid return resolution'},corsHeaders,400);
    const requestedItems = items === undefined ? orderItems : items;
    if (!Array.isArray(requestedItems) || !requestedItems.length) return jsonResponse({error:'Select the items being returned'},corsHeaders,400);
    const seen = new Set(), returnItems = [];
    for (const selected of requestedItems) {
        const original = orderItems.find(item => item.id === selected.id && (item.variantId || null) === (selected.variantId || null));
        const quantity = Number(selected.quantity);
        const key = JSON.stringify([selected.id,selected.variantId || null]);
        if (!original || seen.has(key) || !Number.isInteger(quantity) || quantity <= 0 || quantity > Number(original.quantity)) return jsonResponse({error:'Invalid return item or quantity'},corsHeaders,400);
        seen.add(key);
        returnItems.push({...original, quantity, totalPrice:Number(original.price) * quantity});
    }
    const refundAmount = resolution === 'refund' ? returnItems.reduce((total,item)=>total+item.totalPrice,0) : 0;
    await env.DB.prepare(
        'INSERT INTO returns (order_id, reason, items, refund_amount, resolution) VALUES (?, ?, ?, ?, ?)'
    ).bind(orderId, String(reason || '').slice(0,4000), JSON.stringify(returnItems), refundAmount, resolution).run();

    const ret = await env.DB.prepare('SELECT * FROM returns WHERE order_id = ? ORDER BY id DESC LIMIT 1').bind(orderId).first();
    return jsonResponse({ success: true, return: ret }, corsHeaders);
}

async function handleGetReturn(orderId, env, corsHeaders) {
    const ret = await env.DB.prepare("SELECT * FROM returns WHERE order_id = ? ORDER BY id DESC LIMIT 1").bind(orderId).first();
    if (!ret) return jsonResponse({ return: null }, corsHeaders);
    ret.items = tryParseJson(ret.items);
    return jsonResponse({ return: ret }, corsHeaders);
}

async function handleGetReturnRates(orderId, env, corsHeaders) {
    const order = await env.DB.prepare('SELECT * FROM orders WHERE id = ?').bind(orderId).first();
    if (!order) return jsonResponse({ error: 'Order not found' }, corsHeaders, 404);

    const ret = await env.DB.prepare("SELECT * FROM returns WHERE order_id = ? AND status = 'requested' ORDER BY id DESC LIMIT 1").bind(orderId).first();
    if (!ret) return jsonResponse({ error: 'No pending return found' }, corsHeaders, 404);

    const shippingAddress = JSON.parse(order.shipping_address);

    try {
        const shipment = await getReturnRates(env.SHIPPO_API_TOKEN, shippingAddress);

        await env.DB.prepare(
            "UPDATE returns SET shippo_shipment_id = ?, updated_at = datetime('now') WHERE id = ?"
        ).bind(shipment.object_id, ret.id).run();

        const rates = (shipment.rates || []).map(rate => ({
            objectId: rate.object_id,
            amount: rate.amount,
            currency: rate.currency,
            provider: rate.provider,
            serviceName: rate.servicelevel?.name || 'Standard',
            estimatedDays: rate.estimated_days,
            durationTerms: rate.duration_terms || ''
        }));

        return jsonResponse({ rates, shipmentId: shipment.object_id }, corsHeaders);
    } catch (error) {
        return jsonResponse({ error: `Failed to get return rates: ${error.message}` }, corsHeaders, 500);
    }
}

async function handleCreateReturnLabel(orderId, request, env, corsHeaders) {
    const order = await env.DB.prepare('SELECT * FROM orders WHERE id = ?').bind(orderId).first();
    if (!order) return jsonResponse({ error: 'Order not found' }, corsHeaders, 404);

    const ret = await env.DB.prepare("SELECT * FROM returns WHERE order_id = ? AND status = 'requested' ORDER BY id DESC LIMIT 1").bind(orderId).first();
    if (!ret) return jsonResponse({ error: 'No pending return found' }, corsHeaders, 404);
    if (ret.label_url) return jsonResponse({ error: 'Return label already created' }, corsHeaders, 400);

    const body = await request.json();
    if (!body.rateId) return jsonResponse({ error: 'rateId is required' }, corsHeaders, 400);

    try {
        const labelFileType = resolveShippoLabelFileType(env, body.labelFileType);
        const label = await purchaseLabel(env.SHIPPO_API_TOKEN, body.rateId, labelFileType);

        await env.DB.prepare(`
            UPDATE returns SET tracking_number = ?, shippo_transaction_id = ?, label_url = ?,
                status = 'label_created', updated_at = datetime('now') WHERE id = ?
        `).bind(label.trackingNumber, label.transactionId, label.labelUrl, ret.id).run();

        // Email the customer with the return label
        let emailSent = false;
        try {
            if (order.customer_email) {
                const shippingAddress = tryParseJson(order.shipping_address) || {};
                const emailData = {
                    invoiceNumber: order.invoice_number,
                    customerName: shippingAddress.name || order.customer_name || 'Customer',
                    customerEmail: order.customer_email,
                    items: tryParseJson(order.items) || [],
                    returnItems: tryParseJson(ret.items) || [],
                    reason: ret.reason,
                    trackingNumber: label.trackingNumber,
                    labelUrl: label.labelUrl
                };
                const email = returnLabelEmail(emailData);
                emailSent = await sendEmail(env, order.customer_email, email.subject, email.html, { type: 'return_label', orderId, invoiceNumber: order.invoice_number });
            }
        } catch (e) {
            console.error('Return label email failed:', e.message);
        }

        return jsonResponse({ success: true, trackingNumber: label.trackingNumber, labelUrl: label.labelUrl, labelFileType: label.labelFileType, emailSent }, corsHeaders);
    } catch (error) {
        return jsonResponse({ error: `Return label creation failed: ${error.message}` }, corsHeaders, 500);
    }
}

async function handleUpdateReturnStatus(orderId, request, env, corsHeaders) {
    const ret = await env.DB.prepare("SELECT * FROM returns WHERE order_id = ? ORDER BY id DESC LIMIT 1").bind(orderId).first();
    if (!ret) return jsonResponse({ error: 'No return found' }, corsHeaders, 404);

    const body = await request.json();
    const { status } = body;

    const transitions = {requested:['in_transit','cancelled'],label_created:['in_transit','received','cancelled'],in_transit:['received'],received:[ret.resolution === 'replacement' ? 'replaced' : 'refunded'],refunded:[],replaced:[],cancelled:[]};
    if (status === ret.status) return jsonResponse({success:true,status},corsHeaders);
    if (!transitions[ret.status]?.includes(status)) return jsonResponse({error:'This return cannot move from '+ret.status+' to '+status},corsHeaders,400);
    if (ret.status === 'requested' && status === 'in_transit') {
        const note = typeof body.postageNote === 'string' ? body.postageNote.trim() : '';
        const cost = body.postageCost === null || body.postageCost === undefined ? null : Number(body.postageCost);
        if (body.postagePaid !== true || !note || note.length > 2000 || (cost !== null && (!Number.isFinite(cost) || cost < 0 || cost > 10000))) return jsonResponse({error:'Record the agreed FPVGate-paid return postage arrangement'},corsHeaders,400);
        await env.DB.prepare('UPDATE returns SET return_postage_note = ?, return_postage_cost = ?, tracking_number = COALESCE(?,tracking_number) WHERE id = ?').bind(note,cost,String(body.trackingNumber || '').trim().slice(0,200) || null,ret.id).run();
    }
    if (status === 'replaced') {
        const tracking = typeof body.replacementTrackingNumber === 'string' ? body.replacementTrackingNumber.trim() : '';
        if (!tracking || tracking.length > 200) return jsonResponse({error:'Enter the replacement tracking number'},corsHeaders,400);
        await env.DB.prepare("UPDATE returns SET replacement_tracking_number = ?, replacement_dispatched_at = datetime('now'), status = 'replaced', updated_at = datetime('now') WHERE id = ? AND status = 'received'").bind(tracking,ret.id).run();
        return jsonResponse({success:true,status},corsHeaders);
    }

    // If marking as refunded, process the refund + restore inventory
    if (status === 'refunded' && ret.status === 'received') {
        const order = await env.DB.prepare('SELECT * FROM orders WHERE id = ?').bind(orderId).first();
        if (!order) return jsonResponse({ error: 'Order not found' }, corsHeaders, 404);

        const refundAmount = ret.refund_amount || parseFloat(order.total);

        // Stripe refund
        let stripeRefundId = null;
        if (env.STRIPE_SECRET_KEY && order.stripe_payment_intent) {
            try {
                const refund = await stripeRequest(env.STRIPE_SECRET_KEY, '/refunds', 'POST', {
                    payment_intent: order.stripe_payment_intent,
                    amount: Math.round(refundAmount * 100),
                    reason: 'requested_by_customer'
                });
                stripeRefundId = refund.id;
            } catch (e) {
                return jsonResponse({ error: `Stripe refund failed: ${e.message}` }, corsHeaders, 502);
            }
        }

        // Record refund
        await env.DB.prepare(
            'INSERT INTO order_refunds (order_id, stripe_refund_id, amount, comment, refunded_by_gateway) VALUES (?, ?, ?, ?, ?)'
        ).bind(orderId, stripeRefundId, refundAmount, `Return #${ret.id}`, stripeRefundId ? 1 : 0).run();

        // Restore inventory
        try {
            const returnItems = tryParseJson(ret.items) || [];
            for (const item of returnItems) {
                if (item.id) {
                    await env.DB.prepare('UPDATE inventory SET stock_quantity = stock_quantity + ?, updated_at = datetime(\'now\') WHERE product_id = ?').bind(item.quantity || 1, item.id).run();
                    await env.DB.prepare('INSERT INTO inventory_log (product_id, change_amount, reason) VALUES (?, ?, ?)').bind(item.id, item.quantity || 1, `Return #${ret.id} for order #${order.invoice_number || orderId}`).run();
                }
            }
        } catch (e) {
            console.error('Inventory restore on return failed:', e.message);
        }

        // Send refund email
        try {
            if (order.customer_email) {
                const emailData = normalizeOrder(order);
                const allRefundsResult = await env.DB.prepare('SELECT * FROM order_refunds WHERE order_id = ? ORDER BY created_at DESC').bind(orderId).all();
                const refundInfo = { amount: refundAmount, comment: `Return #${ret.id}` };
                const email = refundEmail(emailData, refundInfo, allRefundsResult.results || []);
                await sendEmail(env, order.customer_email, email.subject, email.html, { type: 'refund', orderId, invoiceNumber: order.invoice_number });
            }
        } catch (e) {
            console.error('Return refund email failed:', e.message);
        }
    }

    await env.DB.prepare("UPDATE returns SET status = ?, updated_at = datetime('now') WHERE id = ?").bind(status, ret.id).run();
    return jsonResponse({ success: true, status }, corsHeaders);
}

// --- Comments ---

async function handleGetComments(orderId, env, corsHeaders) {
    const result = await env.DB.prepare('SELECT * FROM order_comments WHERE order_id = ? ORDER BY created_at ASC').bind(orderId).all();
    return jsonResponse({ comments: result.results }, corsHeaders);
}

async function handleAddComment(orderId, request, env, corsHeaders) {
    const body = await request.json();
    if (!body.comment || !body.comment.trim()) return jsonResponse({ error: 'Comment text is required' }, corsHeaders, 400);
    const result = await env.DB.prepare('INSERT INTO order_comments (order_id, comment) VALUES (?, ?)').bind(orderId, body.comment.trim()).run();

    // Send comment notification email
    try {
        const order = await env.DB.prepare('SELECT * FROM orders WHERE id = ?').bind(orderId).first();
        if (order && order.customer_email) {
            const emailData = normalizeOrder(order);
            const email = orderCommentEmail(emailData, body.comment.trim());
            await sendEmail(env, order.customer_email, email.subject, email.html, { type: 'comment', orderId, invoiceNumber: order.invoice_number });
        }
    } catch (e) {
        console.error('Comment email failed:', e.message);
    }

    return jsonResponse({ success: true, id: result.meta.last_row_id }, corsHeaders);
}

// --- Refunds ---

async function handleRefundOrder(orderId, request, env, corsHeaders) {
    const order = await env.DB.prepare('SELECT * FROM orders WHERE id = ?').bind(orderId).first();
    if (!order) return jsonResponse({ error: 'Order not found' }, corsHeaders, 404);

    const body = await request.json();
    const { amount, comment } = body;

    if (!amount || amount <= 0) return jsonResponse({ error: 'Valid refund amount is required' }, corsHeaders, 400);
    if (amount > parseFloat(order.total)) return jsonResponse({ error: 'Refund amount exceeds order total' }, corsHeaders, 400);

    let stripeRefundId = null;
    let refundedByGateway = false;

    if (env.STRIPE_SECRET_KEY && order.stripe_payment_intent) {
        try {
            const refund = await stripeRequest(env.STRIPE_SECRET_KEY, '/refunds', 'POST', {
                payment_intent: order.stripe_payment_intent,
                amount: Math.round(amount * 100),
                reason: 'requested_by_customer'
            });
            stripeRefundId = refund.id;
            refundedByGateway = refund.status === 'succeeded';
        } catch (e) {
            return jsonResponse({ error: `Stripe refund failed: ${e.message}` }, corsHeaders, 502);
        }
    }

    await env.DB.prepare(
        'INSERT INTO order_refunds (order_id, stripe_refund_id, amount, comment, refunded_by_gateway) VALUES (?, ?, ?, ?, ?)'
    ).bind(orderId, stripeRefundId, amount, comment || '', refundedByGateway ? 1 : 0).run();

    const totalRefunds = await env.DB.prepare('SELECT SUM(amount) as total FROM order_refunds WHERE order_id = ?').bind(orderId).first();
    if (totalRefunds.total >= parseFloat(order.total)) {
        await env.DB.prepare('UPDATE orders SET status = \'refunded\', updated_at = datetime(\'now\') WHERE id = ?').bind(orderId).run();
    }

    // Send refund notification email
    try {
        if (order.customer_email) {
            const emailData = normalizeOrder(order);
            const allRefundsResult = await env.DB.prepare('SELECT * FROM order_refunds WHERE order_id = ? ORDER BY created_at DESC').bind(orderId).all();
            const refundInfo = { amount, comment: comment || '' };
            const email = refundEmail(emailData, refundInfo, allRefundsResult.results || []);
            await sendEmail(env, order.customer_email, email.subject, email.html, { type: 'refund', orderId, invoiceNumber: order.invoice_number });
        }
    } catch (e) {
        console.error('Refund email failed:', e.message);
    }

    return jsonResponse({ success: true, stripeRefundId, refundedByGateway, amount }, corsHeaders);
}

async function handleGetRefunds(orderId, env, corsHeaders) {
    const result = await env.DB.prepare('SELECT * FROM order_refunds WHERE order_id = ? ORDER BY created_at DESC').bind(orderId).all();
    return jsonResponse({ refunds: result.results }, corsHeaders);
}

// --- Cancellation ---

async function handleCancelOrder(orderId, request, env, corsHeaders) {
    const order = await env.DB.prepare('SELECT * FROM orders WHERE id = ?').bind(orderId).first();
    if (!order) return jsonResponse({ error: 'Order not found' }, corsHeaders, 404);
    if (order.status === 'cancelled') return jsonResponse({ error: 'Order is already cancelled' }, corsHeaders, 400);

    // Full refund via Stripe
    if (env.STRIPE_SECRET_KEY && order.stripe_payment_intent) {
        try {
            await stripeRequest(env.STRIPE_SECRET_KEY, '/refunds', 'POST', {
                payment_intent: order.stripe_payment_intent,
                reason: 'requested_by_customer'
            });
        } catch (e) {
            console.error('Stripe refund on cancel failed:', e.message);
        }
    }

    await env.DB.prepare('UPDATE orders SET status = \'cancelled\', updated_at = datetime(\'now\') WHERE id = ?').bind(orderId).run();

    if (order.order_type === 'distributor_stock') {
        return jsonResponse({ success: true, status: 'cancelled' }, corsHeaders);
    }

    // Restore inventory
    try {
        const items = JSON.parse(order.items);
        for (const item of items) {
            if (item.id) {
                await env.DB.prepare('UPDATE inventory SET stock_quantity = stock_quantity + ?, updated_at = datetime(\'now\') WHERE product_id = ?').bind(item.quantity || 1, item.id).run();
                await env.DB.prepare('INSERT INTO inventory_log (product_id, change_amount, reason) VALUES (?, ?, ?)').bind(item.id, item.quantity || 1, `Cancelled order #${order.invoice_number || order.id}`).run();
            }
        }
    } catch (e) {
        console.error('Inventory restore on cancel failed:', e.message);
    }

    return jsonResponse({ success: true, status: 'cancelled' }, corsHeaders);
}

// --- Email Log ---

async function handleListEmails(request, env, corsHeaders) {
    const url = new URL(request.url);
    const limit = parseInt(url.searchParams.get('limit') || '100');
    const offset = parseInt(url.searchParams.get('offset') || '0');
    const emailType = url.searchParams.get('type');
    const status = url.searchParams.get('status');

    let query = 'SELECT * FROM email_log';
    const conditions = [];
    const params = [];

    if (emailType) { conditions.push('email_type = ?'); params.push(emailType); }
    if (status) { conditions.push('status = ?'); params.push(status); }

    if (conditions.length > 0) query += ' WHERE ' + conditions.join(' AND ');
    query += ' ORDER BY created_at DESC LIMIT ? OFFSET ?';
    params.push(limit, offset);

    const result = await env.DB.prepare(query).bind(...params).all();
    const total = await env.DB.prepare('SELECT COUNT(*) as count FROM email_log').first();

    return jsonResponse({
        emails: result.results,
        total: total?.count || 0
    }, corsHeaders);
}

// --- Inventory ---

async function handleListInventory(env, corsHeaders) {
    const result = await env.DB.prepare('SELECT * FROM inventory ORDER BY active DESC, product_name ASC').all();
    return jsonResponse({ products: result.results }, corsHeaders);
}

async function handleUpdateInventory(productId, request, env, corsHeaders) {
    const body = await request.json();
    const { stock_quantity, low_stock_threshold, reason, product_name, sku, price, description, short_description, long_description, image_url, weight, max_quantity, unit_cost, category, featured, preorder_enabled, preorder_ship_date, preorder_limit } = body;

    const existing = await env.DB.prepare('SELECT * FROM inventory WHERE product_id = ?').bind(productId).first();
    if (!existing) return jsonResponse({ error: 'Product not found' }, corsHeaders, 404);

    let release;
    try { release = validateProductRelease({ ...existing, ...body }); }
    catch (e) { return jsonResponse({ error: e.message }, corsHeaders, 400); }
    const updates = ['publication_status = ?', 'release_at = ?', 'variants = ?'];
    const params = [release.status, release.at, JSON.stringify(release.variants)];

    if (preorder_enabled !== undefined || preorder_ship_date !== undefined || preorder_limit !== undefined) {
        const enabled = preorder_enabled !== undefined ? !!preorder_enabled : existing.preorder_enabled === 1;
        const shipDate = preorder_ship_date !== undefined ? (preorder_ship_date || null) : existing.preorder_ship_date;
        const limit = preorder_limit !== undefined ? parseInt(preorder_limit, 10) || 0 : existing.preorder_limit || 0;
        if (shipDate && !/^\d{4}-\d{2}-\d{2}$/.test(shipDate)) return jsonResponse({ error: 'Pre-order ship date must be YYYY-MM-DD' }, corsHeaders, 400);
        if (limit < 0) return jsonResponse({ error: 'Pre-order quantity cannot be negative' }, corsHeaders, 400);
        if (enabled && !shipDate) return jsonResponse({ error: 'Set a ship date before enabling pre-orders' }, corsHeaders, 400);
        if (enabled && limit === 0) return jsonResponse({ error: 'Set how many units can be pre-ordered before enabling pre-orders' }, corsHeaders, 400);
        updates.push('preorder_enabled = ?', 'preorder_ship_date = ?', 'preorder_limit = ?');
        params.push(enabled ? 1 : 0, shipDate, limit);
    }

    if (stock_quantity !== undefined) {
        updates.push('stock_quantity = ?');
        params.push(stock_quantity);
        const changeAmount = stock_quantity - existing.stock_quantity;
        await env.DB.prepare('INSERT INTO inventory_log (product_id, change_amount, reason) VALUES (?, ?, ?)').bind(productId, changeAmount, reason || 'Manual adjustment').run();
    }

    if (low_stock_threshold !== undefined) { updates.push('low_stock_threshold = ?'); params.push(low_stock_threshold); }
    if (product_name !== undefined) { updates.push('product_name = ?'); params.push(product_name); }
    if (sku !== undefined) { updates.push('sku = ?'); params.push(sku); }
    if (price !== undefined) { updates.push('price = ?'); params.push(price); }
    if (description !== undefined) { updates.push('description = ?'); params.push(description); }
    if (short_description !== undefined) { updates.push('short_description = ?'); params.push(short_description); }
    if (long_description !== undefined) { updates.push('long_description = ?'); params.push(long_description); }
    if (image_url !== undefined) { updates.push('image_url = ?'); params.push(image_url); }
    if (weight !== undefined) { updates.push('weight = ?'); params.push(weight); }
    if (max_quantity !== undefined) { updates.push('max_quantity = ?'); params.push(max_quantity); }
    if (unit_cost !== undefined) { updates.push('unit_cost = ?'); params.push(unit_cost); }
    if (category !== undefined) { updates.push('category = ?'); params.push(category); }
    if (featured !== undefined) { updates.push('featured = ?'); params.push(featured ? 1 : 0); }

    if (updates.length === 0) return jsonResponse({ error: 'No fields to update' }, corsHeaders, 400);

    updates.push('updated_at = datetime(\'now\')');
    params.push(productId);

    await env.DB.prepare(`UPDATE inventory SET ${updates.join(', ')} WHERE product_id = ?`).bind(...params).run();
    return jsonResponse({ success: true }, corsHeaders);
}

async function handleAddInventoryProduct(request, env, corsHeaders) {
    const body = await request.json();
    const { product_id, product_name, sku, stock_quantity, low_stock_threshold, price, description, short_description, long_description, image_url, unit_cost, category, featured, preorder_enabled, preorder_ship_date, preorder_limit } = body;

    if (!product_id || !product_name) return jsonResponse({ error: 'product_id and product_name are required' }, corsHeaders, 400);
    if (!price) return jsonResponse({ error: 'Price is required' }, corsHeaders, 400);

    let release;
    try { release = validateProductRelease(body); } catch (e) { return jsonResponse({ error: e.message }, corsHeaders, 400); }
    const enabled = !!preorder_enabled;
    const shipDate = preorder_ship_date || null;
    const limit = parseInt(preorder_limit, 10) || 0;
    if (shipDate && !/^\d{4}-\d{2}-\d{2}$/.test(shipDate)) return jsonResponse({ error: 'Pre-order ship date must be YYYY-MM-DD' }, corsHeaders, 400);
    if (limit < 0) return jsonResponse({ error: 'Pre-order quantity cannot be negative' }, corsHeaders, 400);
    if (enabled && !shipDate) return jsonResponse({ error: 'Set a ship date before enabling pre-orders' }, corsHeaders, 400);
    if (enabled && limit === 0) return jsonResponse({ error: 'Set how many units can be pre-ordered before enabling pre-orders' }, corsHeaders, 400);

    try {
        await env.DB.prepare(
            'INSERT INTO inventory (product_id, product_name, sku, stock_quantity, low_stock_threshold, price, description, short_description, long_description, image_url, unit_cost, category, featured, preorder_enabled, preorder_ship_date, preorder_limit, publication_status, release_at, variants) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        ).bind(product_id, product_name, sku || null, stock_quantity || 0, low_stock_threshold || 5, price || 0, description || null, short_description || null, long_description || null, image_url || null, unit_cost || 0, category || 'fpvgate', featured ? 1 : 0, enabled ? 1 : 0, shipDate, limit, release.status, release.at, JSON.stringify(release.variants)).run();

        if (stock_quantity && stock_quantity > 0) {
            await env.DB.prepare('INSERT INTO inventory_log (product_id, change_amount, reason) VALUES (?, ?, ?)').bind(product_id, stock_quantity, 'Initial stock').run();
        }

        return jsonResponse({ success: true }, corsHeaders);
    } catch (e) {
        if (e.message.includes('UNIQUE')) return jsonResponse({ error: 'Product already exists' }, corsHeaders, 409);
        throw e;
    }
}

async function handleGetInventoryLog(productId, env, corsHeaders) {
    const result = await env.DB.prepare('SELECT * FROM inventory_log WHERE product_id = ? ORDER BY created_at DESC LIMIT 50').bind(productId).all();
    return jsonResponse({ log: result.results }, corsHeaders);
}

// --- Image Management ---

async function handleImageUpload(productId, request, env, corsHeaders) {
    const product = await env.DB.prepare('SELECT images FROM inventory WHERE product_id = ?').bind(productId).first();
    if (!product) return jsonResponse({ error: 'Product not found' }, corsHeaders, 404);

    const images = JSON.parse(product.images || '[]');
    if (images.length >= 8) return jsonResponse({ error: 'Maximum 8 images per product' }, corsHeaders, 400);

    const formData = await request.formData();
    const file = formData.get('image');
    if (!file) return jsonResponse({ error: 'No image provided' }, corsHeaders, 400);
    if (file.size > 5 * 1024 * 1024) return jsonResponse({ error: 'Image must be under 5MB' }, corsHeaders, 400);

    const ext = file.name.split('.').pop().toLowerCase();
    const key = `${productId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;

    await env.IMAGES.put(key, file.stream(), { httpMetadata: { contentType: file.type } });

    images.push(key);
    await env.DB.prepare('UPDATE inventory SET images = ?, updated_at = datetime(\'now\') WHERE product_id = ?').bind(JSON.stringify(images), productId).run();

    return jsonResponse({ success: true, key, index: images.length - 1 }, corsHeaders);
}

async function handleImageDelete(productId, index, env, corsHeaders) {
    const product = await env.DB.prepare('SELECT images FROM inventory WHERE product_id = ?').bind(productId).first();
    if (!product) return jsonResponse({ error: 'Product not found' }, corsHeaders, 404);

    const images = JSON.parse(product.images || '[]');
    if (index < 0 || index >= images.length) return jsonResponse({ error: 'Invalid image index' }, corsHeaders, 400);

    await env.IMAGES.delete(images[index]);
    images.splice(index, 1);

    await env.DB.prepare('UPDATE inventory SET images = ?, updated_at = datetime(\'now\') WHERE product_id = ?').bind(JSON.stringify(images), productId).run();
    return jsonResponse({ success: true }, corsHeaders);
}

async function handleImageReorder(productId, request, env, corsHeaders) {
    const product = await env.DB.prepare('SELECT images FROM inventory WHERE product_id = ?').bind(productId).first();
    if (!product) return jsonResponse({ error: 'Product not found' }, corsHeaders, 404);

    const images = JSON.parse(product.images || '[]');
    const { order } = await request.json();
    if (!Array.isArray(order) || order.length !== images.length || new Set(order).size !== images.length || order.some(i => !Number.isInteger(i) || i < 0 || i >= images.length)) return jsonResponse({ error: 'Invalid order array' }, corsHeaders, 400);

    const reordered = order.map(i => images[i]);
    await env.DB.prepare('UPDATE inventory SET images = ?, updated_at = datetime(\'now\') WHERE product_id = ?').bind(JSON.stringify(reordered), productId).run();
    return jsonResponse({ success: true }, corsHeaders);
}

async function handleArchiveProduct(productId, request, env, corsHeaders) {
    const body = await request.json();
    const active = body.active !== undefined ? (body.active ? 1 : 0) : 0;
    const result = await env.DB.prepare('UPDATE inventory SET active = ?, updated_at = datetime(\'now\') WHERE product_id = ?').bind(active, productId).run();
    if (result.meta.changes === 0) return jsonResponse({ error: 'Product not found' }, corsHeaders, 404);
    return jsonResponse({ success: true, active: !!active }, corsHeaders);
}

async function handleDeleteProduct(productId, env, corsHeaders) {
    await env.DB.prepare('DELETE FROM inventory_log WHERE product_id = ?').bind(productId).run();
    const result = await env.DB.prepare('DELETE FROM inventory WHERE product_id = ?').bind(productId).run();
    if (result.meta.changes === 0) return jsonResponse({ error: 'Product not found' }, corsHeaders, 404);
    return jsonResponse({ success: true }, corsHeaders);
}

// --- Analytics ---

async function handleAnalytics(request, env, corsHeaders) {
    const url = new URL(request.url);
    const days = url.searchParams.get('days') || '30';

    const validStatuses = "('new','label_created','shipped','completed')";
    const excludeTest = " AND (labels NOT LIKE '%\"test\"%' OR labels IS NULL)";
    let dateFilter = '';
    let dateParam = null;
    if (days !== 'all') {
        const d = parseInt(days) || 30;
        dateFilter = ` AND created_at >= datetime('now', '-${d} days')`;
        dateParam = d;
    }

    // Revenue summary
    const summary = await env.DB.prepare(
        `SELECT COUNT(*) as total_orders, COALESCE(SUM(total), 0) as total_revenue, COALESCE(AVG(total), 0) as avg_order_value, COALESCE(SUM(shipping_fees), 0) as total_shipping FROM orders WHERE status IN ${validStatuses}${excludeTest}${dateFilter}`
    ).first();

    // Total refunds
    const refundResult = await env.DB.prepare(
        `SELECT COALESCE(SUM(r.amount), 0) as total_refunds FROM order_refunds r JOIN orders o ON r.order_id = o.id WHERE o.status IN ${validStatuses}${excludeTest.replace('labels', 'o.labels')}${dateFilter ? dateFilter.replace('created_at', 'o.created_at') : ''}`
    ).first();
    const totalRefunds = refundResult?.total_refunds || 0;

    // Daily time series (include shipping_fees for per-day shipping cost)
    const timeSeries = await env.DB.prepare(
        `SELECT date(created_at) as date, COUNT(*) as orders, COALESCE(SUM(total), 0) as revenue, COALESCE(SUM(shipping_fees), 0) as shipping FROM orders WHERE status IN ${validStatuses}${excludeTest}${dateFilter} GROUP BY date(created_at) ORDER BY date ASC`
    ).all();

    // Product breakdown - parse items JSON from orders and join with inventory for unit_cost
    const allOrders = await env.DB.prepare(
        `SELECT items FROM orders WHERE status IN ${validStatuses}${excludeTest}${dateFilter}`
    ).all();

    const productMap = {};
    for (const row of allOrders.results) {
        let items;
        try { items = JSON.parse(row.items); } catch { continue; }
        if (!Array.isArray(items)) continue;
        for (const item of items) {
            const pid = item.id || item.name;
            if (!productMap[pid]) {
                productMap[pid] = { product_id: pid, name: item.name || pid, units_sold: 0, revenue: 0 };
            }
            const qty = item.quantity || 1;
            productMap[pid].units_sold += qty;
            productMap[pid].revenue += item.totalPrice || (item.price * qty) || 0;
        }
    }

    // Get unit costs from inventory
    const inventory = await env.DB.prepare('SELECT product_id, product_name, unit_cost FROM inventory').all();
    const costMap = {};
    for (const inv of inventory.results) {
        costMap[inv.product_id] = { unit_cost: inv.unit_cost || 0, name: inv.product_name };
    }

    const products = Object.values(productMap).map(p => {
        const cost = costMap[p.product_id];
        const unitCost = cost ? cost.unit_cost : 0;
        const totalCost = unitCost * p.units_sold;
        const profit = p.revenue - totalCost;
        const margin = p.revenue > 0 ? (profit / p.revenue) * 100 : 0;
        return {
            product_id: p.product_id,
            name: cost ? cost.name : p.name,
            units_sold: p.units_sold,
            revenue: Math.round(p.revenue * 100) / 100,
            total_cost: Math.round(totalCost * 100) / 100,
            profit: Math.round(profit * 100) / 100,
            margin: Math.round(margin * 10) / 10
        };
    }).sort((a, b) => b.revenue - a.revenue);

    const totalManufactureCost = products.reduce((s, p) => s + p.total_cost, 0);
    const totalShippingCost = summary.total_shipping || 0;
    const totalCost = totalManufactureCost + totalShippingCost;
    const netRevenue = (summary.total_revenue || 0) - totalRefunds;
    const grossProfit = netRevenue - totalCost;
    const grossMargin = netRevenue > 0 ? (grossProfit / netRevenue) * 100 : 0;

    // Country breakdown from shipping_address JSON
    const countryOrders = await env.DB.prepare(
        `SELECT shipping_address FROM orders WHERE status IN ${validStatuses}${excludeTest}${dateFilter}`
    ).all();

    const countryMap = {};
    for (const row of countryOrders.results) {
        let addr;
        try { addr = JSON.parse(row.shipping_address); } catch { continue; }
        const country = addr?.country || 'Unknown';
        if (!countryMap[country]) countryMap[country] = { country, orders: 0, revenue: 0 };
        countryMap[country].orders++;
    }
    // Re-read with totals for revenue per country
    const countryRevOrders = await env.DB.prepare(
        `SELECT shipping_address, total FROM orders WHERE status IN ${validStatuses}${excludeTest}${dateFilter}`
    ).all();
    for (const row of countryRevOrders.results) {
        let addr;
        try { addr = JSON.parse(row.shipping_address); } catch { continue; }
        const country = addr?.country || 'Unknown';
        if (countryMap[country]) countryMap[country].revenue += row.total || 0;
    }
    const countries = Object.values(countryMap).sort((a, b) => b.orders - a.orders).map(c => ({
        ...c, revenue: Math.round(c.revenue * 100) / 100
    }));

    // Add cost to time series for profit chart
    // Build per-day cost from order items
    const dailyOrders = await env.DB.prepare(
        `SELECT date(created_at) as date, items FROM orders WHERE status IN ${validStatuses}${excludeTest}${dateFilter}`
    ).all();
    const dailyCostMap = {};
    for (const row of dailyOrders.results) {
        let items;
        try { items = JSON.parse(row.items); } catch { continue; }
        if (!Array.isArray(items)) continue;
        let dayCost = 0;
        for (const item of items) {
            const pid = item.id || item.name;
            const uc = costMap[pid]?.unit_cost || 0;
            dayCost += uc * (item.quantity || 1);
        }
        dailyCostMap[row.date] = (dailyCostMap[row.date] || 0) + dayCost;
    }

    const timeSeriesWithProfit = (timeSeries.results || []).map(d => {
        const mfgCost = dailyCostMap[d.date] || 0;
        const shipCost = d.shipping || 0;
        const totalDayCost = mfgCost + shipCost;
        return {
            date: d.date,
            orders: d.orders,
            revenue: Math.round(d.revenue * 100) / 100,
            manufacture_cost: Math.round(mfgCost * 100) / 100,
            shipping_cost: Math.round(shipCost * 100) / 100,
            cost: Math.round(totalDayCost * 100) / 100,
            profit: Math.round((d.revenue - totalDayCost) * 100) / 100
        };
    });

    return jsonResponse({
        summary: {
            total_orders: summary.total_orders || 0,
            total_revenue: Math.round((summary.total_revenue || 0) * 100) / 100,
            avg_order_value: Math.round((summary.avg_order_value || 0) * 100) / 100,
            total_shipping: Math.round((summary.total_shipping || 0) * 100) / 100,
            total_refunds: Math.round(totalRefunds * 100) / 100,
            net_revenue: Math.round(netRevenue * 100) / 100,
            manufacture_cost: Math.round(totalManufactureCost * 100) / 100,
            shipping_cost: Math.round(totalShippingCost * 100) / 100,
            total_cost: Math.round(totalCost * 100) / 100,
            gross_profit: Math.round(grossProfit * 100) / 100,
            gross_margin: Math.round(grossMargin * 10) / 10
        },
        time_series: timeSeriesWithProfit,
        products,
        countries
    }, corsHeaders);
}

// --- Helpers ---

async function sendDiscordNotification(webhookUrl, orderData) {
    const { invoiceNumber, items, total, currency, shippingAddress, customerEmail, orderKind } = orderData;
    const currencyUpper = (currency || 'GBP').toUpperCase();
    const itemList = items.map(item => `${item.name} x${item.quantity}${item.preorderQuantity ? ` (${item.preorderQuantity} pre-order, ships ${formatShipDate(item.preorderShipDate)})` : ''}`).join(', ');

    const address = [
        shippingAddress.address1, shippingAddress.address2,
        shippingAddress.city, shippingAddress.province,
        shippingAddress.postalCode, shippingAddress.country
    ].filter(Boolean).join(', ');

    const target = new URL(webhookUrl);
    target.searchParams.set('wait', 'true');
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
    const response = await fetch(target.toString(), {
        method: 'POST',
        redirect: 'manual',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            allowed_mentions: { parse: [] },
            embeds: [{
                title: orderKind ? `${orderKind} #${invoiceNumber}` : items.some(i => i.preorderQuantity) ? `New Pre-order #${invoiceNumber}` : `New Order #${invoiceNumber}`,
                color: 0x48bb78,
                fields: [
                    { name: 'Customer', value: (shippingAddress.name || customerEmail || 'Not provided').slice(0, 1024), inline: true },
                    { name: 'Total', value: `${currencyUpper} ${parseFloat(total).toFixed(2)}`, inline: true },
                    { name: 'Items', value: (itemList || 'No items').slice(0, 1024), inline: false },
                    { name: 'Ship To', value: (address || 'Not provided').slice(0, 1024), inline: false }
                ],
                footer: { text: 'FPVGate Shop' },
                timestamp: new Date().toISOString()
            }]
        })
    });
    if (!response.ok) throw new Error('Discord delivery was not accepted');
    const result = await response.json();
    if (!/^\d+$/.test(result.id || '')) throw new Error('Discord delivery was not confirmed');
    return result.id;
    } finally { clearTimeout(timeout); }
}

function parseOrderJson(order) {
    return {
        ...order,
        shipping_address: tryParseJson(order.shipping_address),
        billing_address: tryParseJson(order.billing_address),
        items: tryParseJson(order.items),
        labels: tryParseJson(order.labels) || []
    };
}

function tryParseJson(str) {
    try { return JSON.parse(str); } catch { return str; }
}

function resolveShippoLabelFileType(env, requestedLabelFileType) {
    const value = requestedLabelFileType || env.SHIPPO_LABEL_FILE_TYPE || DEFAULT_LABEL_FILE_TYPE;
    return String(value || '').trim() || DEFAULT_LABEL_FILE_TYPE;
}

function resolveStripeProductImageUrl(requestUrl, imageKeys, fallbackImageUrl) {
    const origin = new URL(requestUrl).origin;

    if (Array.isArray(imageKeys) && imageKeys.length > 0) {
        const key = String(imageKeys[0] || '').trim();
        if (key) {
            const encodedKey = key
                .split('/')
                .map(segment => encodeURIComponent(segment))
                .join('/');
            return `${origin}/images/${encodedKey}`;
        }
    }

    if (!fallbackImageUrl) return undefined;

    try {
        const absolute = new URL(String(fallbackImageUrl).trim(), origin);
        if (absolute.protocol === 'http:' || absolute.protocol === 'https:') {
            return absolute.toString();
        }
    } catch (_) {}

    return undefined;
}

async function handleProducts(request, env, corsHeaders) {
    const url = new URL(request.url);
    const category = url.searchParams.get('category');
    const search = url.searchParams.get('q');
    const featured = url.searchParams.get('featured');
    const sort = url.searchParams.get('sort');

    const preview = url.searchParams.get('preview') === '1';
    if (preview && await validateAdminAuth(request, env)) return jsonResponse({ error: 'Admin access required' }, corsHeaders, 401);
    corsHeaders = { ...corsHeaders, 'Cache-Control': 'no-store' };
    const conditions = ['active = 1'];
    if (!preview) conditions.push("publication_status != 'draft' AND (publication_status != 'scheduled' OR julianday(release_at) <= julianday('now'))");
    const params = [];

    if (category) {
        conditions.push('category = ?');
        params.push(category);
    }

    if (featured === '1') {
        conditions.push('featured = 1');
    }

    if (search) {
        conditions.push('(product_name LIKE ? OR short_description LIKE ? OR description LIKE ?)');
        const like = `%${search}%`;
        params.push(like, like, like);
    }

    let orderBy = 'product_name ASC';
    if (sort === 'newest') orderBy = 'updated_at DESC';
    else if (sort === 'price_asc' || sort === 'price_desc') {
        const effectivePrice = "CASE WHEN json_array_length(variants) > 0 THEN (SELECT MIN(CAST(json_extract(value, '$.price') AS REAL)) FROM json_each(inventory.variants)) ELSE price END";
        orderBy = effectivePrice + (sort === 'price_asc' ? ' ASC' : ' DESC');
    }
    else if (sort === 'featured') orderBy = 'featured DESC, updated_at DESC';

    const query = `SELECT * FROM inventory WHERE ${conditions.join(' AND ')} ORDER BY ${orderBy}`;

    const result = await env.DB.prepare(query).bind(...params).all();

    const baseUrl = url.origin;
    const products = (result.results || []).map(p => {
        const imgs = JSON.parse(p.images || '[]');
        const availability = getAvailability(p);
        return {
            id: p.product_id,
            name: p.product_name,
            price: JSON.parse(p.variants || '[]').length ? Math.min(...JSON.parse(p.variants).map(v => v.price)) : p.price,
            variants: JSON.parse(p.variants || '[]'),
            url: '/products',
            description: p.description || '',
            shortDescription: p.short_description || p.description || '',
            longDescription: p.long_description || '',
            image: imgs.length > 0 ? `${baseUrl}/images/${imgs[0]}` : (p.image_url || ''),
            images: imgs.map(k => `${baseUrl}/images/${k}`),
            // In-stock units only; pre-order units are reported separately
            stock: availability.inStock,
            available: availability.available,
            preorderShipDate: availability.preorderRemaining > 0 ? availability.preorderShipDate : null,
            lowStockThreshold: p.low_stock_threshold,
            weight: p.weight || 100,
            maxQuantity: p.max_quantity || 5,
            category: p.category || 'fpvgate',
            featured: p.featured === 1
        };
    });

    return jsonResponse(products, corsHeaders);
}

function formatCategoryLabel(slug) {
    const labels = {
        'fpvgate': 'FPVGate Hardware',
        'components': 'Components',
        'misc': 'Misc'
    };
    return labels[slug] || slug.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
}

// --- Pre-orders ---
// While pre-orders are enabled a product keeps selling after its stock reaches
// zero, up to preorder_limit extra units. Those sales take stock_quantity below
// zero, so cancellations and refunds (which add stock back) free up a pre-order
// place with no extra bookkeeping, and -stock_quantity is the number owed.
function getAvailability(product) {
    const stock = Number(product.stock_quantity) || 0;
    const enabled = product.preorder_enabled === 1 && !!product.preorder_ship_date;
    const limit = enabled ? Math.max(0, Number(product.preorder_limit) || 0) : 0;
    return {
        inStock: Math.max(0, stock),
        available: Math.max(0, stock + limit),
        preorderRemaining: Math.max(0, Math.min(limit, stock + limit)),
        preorderShipDate: enabled ? product.preorder_ship_date : null
    };
}

function latestShipDate(dates) {
    // YYYY-MM-DD strings sort chronologically
    return dates.filter(Boolean).sort().pop() || null;
}

function formatShipDate(isoDate) {
    if (!isoDate) return 'the stated date';
    const d = new Date(isoDate + 'T00:00:00Z');
    if (isNaN(d)) return isoDate;
    return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
}

function jsonResponse(data, corsHeaders, status = 200) {
    return new Response(JSON.stringify(data), {
        status,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    });
}

// Release dates are stored in UTC; public visibility is evaluated on each request.
function validateProductRelease(body) {
    const status = body.publication_status || 'published';
    if (!['published', 'draft', 'scheduled'].includes(status)) throw new Error('Invalid publication status');
    const at = body.release_at ? new Date(body.release_at) : null;
    if (at && !Number.isFinite(at.getTime())) throw new Error('Invalid release date');
    if (status === 'scheduled' && !at) throw new Error('Choose a release date and time');
    const variants = typeof body.variants === 'string' ? JSON.parse(body.variants) : (body.variants || []);
    if (!Array.isArray(variants) || variants.length > 30) throw new Error('Use up to 30 variants');
    const ids = new Set();
    for (const v of variants) {
        if (!v || typeof v.id !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(v.id) || ids.has(v.id) || typeof v.name !== 'string' || !v.name.trim() || v.name.length > 100 || typeof v.price !== 'number' || !Number.isFinite(v.price) || v.price <= 0 || Math.abs(Math.round(v.price * 100) - v.price * 100) > 0.000001) throw new Error('Each variant needs a unique ID, name and positive price with up to two decimal places');
        ids.add(v.id);
    }
    return { status, at: at ? at.toISOString() : null, variants: variants.map(v => ({ id: v.id, name: v.name.trim(), price: v.price })) };
}
