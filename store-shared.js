const STORE_API = 'https://fpvgate-store.fpvgate-analytics.workers.dev';


// Preview credentials stay in this tab and are sent only to the store API.
const previewFragment = new URLSearchParams(location.hash.slice(1)).get('store-preview');
if (previewFragment) {
 sessionStorage.setItem('fpvgate_preview_token', previewFragment);
 history.replaceState(null, '', location.pathname + location.search);
}
const storePreview = new URLSearchParams(location.search).get('preview') === '1';
async function storeFetch(input) {
 const url = new URL(input);const headers = {};
 if (storePreview) {url.searchParams.set('preview', '1');headers.Authorization = 'Bearer ' + (sessionStorage.getItem('fpvgate_preview_token') || '');}
 const response = await fetch(url.toString(), { headers, cache: 'no-store' });
 if (!response.ok) throw new Error(storePreview ? 'Open preview again from the admin product editor.' : 'Could not load products');
 return response;
}
if (storePreview) {
 const banner=document.createElement('div');banner.style.cssText='position:sticky;top:0;z-index:99999;padding:14px;background:#ffe08a;color:#111;text-align:center';
 banner.textContent='Admin preview - includes drafts and scheduled releases. Purchases are disabled. ';
 const exit=document.createElement('a');exit.href=location.pathname;exit.textContent='Exit preview';exit.onclick=()=>sessionStorage.removeItem('fpvgate_preview_token');banner.append(exit);document.body.prepend(banner);
}

const CATEGORY_LABELS = {
    'fpvgate': 'FPVGate Hardware',
    'components': 'Components',
    'misc': 'Tools & Accessories'
};

const CATEGORY_LINKS = {
    'fpvgate': 'shop-fpvgate.html',
    'components': 'shop-components.html',
    'misc': 'shop-misc.html'
};

// Product-specific presentation metadata (spec chips, contextual setup tabs &
// links, concise card summaries, and safe copy polish that yields to any future
// edits made in the store admin).
const STORE_PRODUCT_PROFILES = {
    'FPVGate-C5MK-AIO-0-7': {
        eyebrow: '8-Pilot Lap Timer',
        cardSummary: '8-pilot all-in-one RSSI lap timer with Wi-Fi, USB-C, SD logging, and RotorHazard support.',
        shortLead: 'Time up to 8 FPV pilots at full resolution from a single box. Uses each quad\u2019s 5.8 GHz video signal with no transponders required\u2014connect over Wi-Fi or USB-C for solo sessions, club heats, or 8-node RotorHazard timing.',
        chips: ['Up to 8 pilots', 'Analogue & Digital RSSI', 'Wi-Fi & USB-C', 'RotorHazard USB', 'SD Logging'],
        setupTab: 'Setup & Firmware',
        setupBody: '<h3>Pre-flashed &amp; ready to fly</h3><p>Your C5MK AIO ships pre-flashed with FPVGate firmware. Power it via USB-C, connect to the web interface over Wi-Fi or direct USB, set your pilots&rsquo; channels, and fly.</p><ul><li><strong>Browser updates</strong> &ndash; Connect over USB-C in Chrome or Edge to update anytime with the <a href="flasher.html">Web Flasher</a>.</li><li><strong>RotorHazard mode</strong> &ndash; Connect via USB with the FPVGate plugin to run all 8 timing channels in RotorHazard.</li><li><strong>3D mounts</strong> &ndash; Free printable RaceGOW-compatible gate mounts are available on the <a href="print-files.html">3D Print Files</a> page.</li></ul>',
        links: [
            ['Web Firmware Flasher', 'flasher.html', 'FLASHER'],
            ['C5 Multi-Pilot Guide', 'c5.html', 'C5 DOCS'],
            ['3D Print Files', 'print-files.html', 'STL'],
            ['Getting Started', 'quickstart.html', 'GUIDE']
        ]
    },
    'FPVGate-AIO': {
        eyebrow: 'Single-Pilot Lap Timer',
        cardSummary: 'Dedicated single-pilot RSSI lap timer with RGB LEDs, buzzer, and multi-unit linking up to 8 pilots.',
        shortLead: 'Pre-flashed, single-pilot FPV lap timer built for accurate solo practice. Features built-in RGB LEDs, a buzzer, and extended Wi-Fi range\u2014with support for linking up to 8 units together for group racing.',
        chips: ['Single pilot', 'Link up to 8 units', 'RGB LEDs & Buzzer', 'Pre-flashed', 'Wi-Fi & USB-C'],
        setupTab: 'Setup & Firmware',
        setupBody: '<h3>Plug in, calibrate, fly</h3><p>Ships pre-flashed with the latest stable FPVGate firmware. Connect over Wi-Fi or USB-C to configure your channel, calibrate RSSI threshold, and review lap history in any browser.</p><ul><li><strong>Group racing</strong> &ndash; Link up to 8 Novacore AIO units together for synchronised multi-pilot sessions.</li><li><strong>Firmware updates</strong> &ndash; Flash new releases directly over USB-C using the <a href="flasher.html">Web Flasher</a>.</li></ul>',
        links: [
            ['Web Firmware Flasher', 'flasher.html', 'FLASHER'],
            ['Getting Started', 'quickstart.html', 'GUIDE'],
            ['Documentation', 'docs.html', 'DOCS'],
            ['3D Print Files', 'print-files.html', 'STL']
        ]
    },
    'C5VRX Backpack Edition': {
        eyebrow: '5.8 GHz Receiver',
        cardSummary: 'Pre-assembled experimental 5.8 GHz ESP32-C5 receiver with ELRS Backpack control and USB / Fat Shark power.',
        shortLead: 'Pre-assembled 5.8 GHz experimental FPV receiver module built on the Seeed Studio XIAO ESP32-C5. Supports ExpressLRS Backpack control with a physical switch for USB-C or Fat Shark goggle power\u2014no soldering required.',
        chips: ['5.8 GHz Receiver', 'XIAO ESP32-C5', 'ELRS Backpack', 'USB / Fat Shark Power', 'Experimental'],
        setupTab: 'Firmware & Support',
        setupBody: '<h3>Community-supported firmware</h3><p>The C5VRX hardware ships fully assembled, but its firmware ecosystem is experimental and maintained independently of FPVGate.</p><ul><li><strong>Firmware &amp; troubleshooting</strong> &ndash; Visit the C5VRX Discord community for current firmware builds, goggle setup notes, and support.</li><li><strong>Power switch</strong> &ndash; Flip to USB mode when flashing or bench testing, and Fat Shark mode when installed in compatible goggles.</li></ul>',
        links: [
            ['FPVGate Discord', 'https://discord.gg/XwammuWCCj', 'DISCORD', true],
            ['Shipping Policy', 'shipping.html', 'INFO'],
            ['Order Support', 'support.html', 'HELP']
        ]
    },
    'SeedStudio XIAO C5': {
        displayNameMatch: 'SeedStudio XIAO C5',
        displayName: 'Seeed Studio XIAO ESP32-C5',
        cardSummary: 'Compact RISC-V dev board for DIY C5MK and C5RX radio builds.',
        shortLead: 'Compact ESP32-C5 development board used for DIY FPVGate C5MK (8-pilot) and C5RX receiver builds. Features a RISC-V MCU with 2.4 GHz & 5 GHz dual-band Wi-Fi 6, Bluetooth 5 LE, and Zigbee/Thread.',
        chips: ['ESP32-C5 RISC-V', '2.4 & 5 GHz Wi-Fi 6', 'BLE 5 & Zigbee', 'USB-C'],
        setupTab: 'Flashing & Wiring',
        setupBody: '<h3>Flash for FPVGate C5 Radio</h3><p>Connect the XIAO ESP32-C5 over USB-C and use the <a href="c5.html#flasher">C5 Radio flasher</a> to install C5MK (8-pilot UART/USB) or C5RX (single-pilot SPI) firmware.</p><ul><li><strong>Board wiring</strong> &ndash; Pinouts and UART/SPI wiring diagrams for the XIAO C5 are documented on the <a href="c5.html">C5 Radio guide</a>.</li></ul>',
        links: [
            ['C5 Radio Flasher', 'c5.html#flasher', 'FLASHER'],
            ['C5 Wiring Guide', 'c5.html', 'WIRING'],
            ['3D Print Files', 'print-files.html', 'STL']
        ]
    },
    'seedstudio XIAO S3': {
        displayNameMatch: 'seedstudio XIAO S3',
        displayName: 'Seeed Studio XIAO ESP32-S3',
        cardSummary: 'Compact ESP32-S3R8 controller board for DIY FPVGate timers.',
        shortLead: 'Thumb-sized Espressif ESP32-S3R8 development board with 2.4 GHz Wi-Fi and Bluetooth 5 LE. Ideal as the main controller for compact DIY FPVGate lap timer builds.',
        chips: ['ESP32-S3R8', '2.4 GHz Wi-Fi & BLE 5', 'XIAO-S3 Target', 'USB-C'],
        setupTab: 'Flashing & Wiring',
        setupBody: '<h3>Flash for DIY FPVGate builds</h3><p>Select the <strong>XIAO-S3</strong> board in the <a href="flasher.html">FPVGate Web Flasher</a> to install firmware directly over USB-C in Chrome or Edge.</p><ul><li><strong>Hardware wiring</strong> &ndash; Follow the <a href="docs.html#hardware">wiring guide</a> to pair your XIAO S3 with an RX5808 or C5 receiver.</li><li><strong>Enclosures</strong> &ndash; Download free XIAO enclosure STLs from the <a href="print-files.html">3D Print Files</a> page.</li></ul>',
        links: [
            ['Web Firmware Flasher', 'flasher.html', 'FLASHER'],
            ['Wiring Diagrams', 'docs.html#hardware', 'DOCS'],
            ['3D Print Files', 'print-files.html', 'STL']
        ]
    },
    '3.3v Micro SD Card Reader': {
        displayNameMatch: '3.3v Micro SD Card Reader',
        displayName: '3.3V MicroSD Card Module',
        cardSummary: '3.3V SPI MicroSD breakout for lap logs and voice packs.',
        shortLead: 'Compact 3.3V SPI MicroSD card breakout module for adding local storage to DIY ESP32 and FPVGate lap timer builds.',
        longMatch: 'SCM system',
        longOverride: 'A straightforward 3.3V SPI MicroSD card reader module for self-built FPVGate timers and ESP32 projects. Wire it to your board\u2019s SPI pins to enable local lap history logging, race exports, and custom audio storage.\n\nKEY DETAILS\n- 3.3V logic compatible \u2013 Connects directly to ESP32-S3 and ESP32-C5 GPIO without level shifting.\n- Standard 6-pin SPI interface \u2013 3V3, GND, CS, MOSI, MISO, and SCK.\n- Compact breakout PCB \u2013 Push-push MicroSD socket ready for DIY builds.',
        chips: ['3.3V Logic', 'SPI Interface', 'MicroSD Slot'],
        setupTab: null,
        links: [
            ['Hardware Wiring Docs', 'docs.html#hardware', 'DOCS'],
            ['Shipping Policy', 'shipping.html', 'INFO'],
            ['Order Support', 'support.html', 'HELP']
        ]
    },
    'FPVGate Solder Practice Board': {
        cardSummary: 'Reusable training PCB with varied pad sizes for building soldering confidence.',
        shortLead: 'Compact practice PCB with mixed pad shapes, through-holes, and wire points\u2014built for practising clean joints before soldering flight controllers or DIY timers.',
        chips: ['Bare Training PCB', 'Mixed Pad Sizes', 'No Parts Required'],
        setupTab: null,
        links: [
            ['DIY Build Guide', 'docs.html', 'DOCS'],
            ['Shipping Policy', 'shipping.html', 'INFO'],
            ['Order Support', 'support.html', 'HELP']
        ]
    }
};

function getProductProfile(p) {
    if (!p) return {};
    return STORE_PRODUCT_PROFILES[p.id] || {};
}

function getDisplayProductName(p) {
    const prof = getProductProfile(p);
    if (prof.displayName && (!prof.displayNameMatch || String(p.name || '').toLowerCase() === prof.displayNameMatch.toLowerCase())) return prof.displayName;
    return p.name;
}

// --- Cart (localStorage) ---
function getCart() { return JSON.parse(localStorage.getItem('fpvgate_cart') || '[]'); }
function saveCart(cart) { localStorage.setItem('fpvgate_cart', JSON.stringify(cart)); updateCartUI(); }

function updateCartUI() {
    const cart = getCart();
    const count = cart.reduce((s, i) => s + i.quantity, 0);
    const countEl = document.getElementById('cart-count');
    if (countEl) {
        countEl.textContent = count;
        countEl.style.display = count > 0 ? 'inline-flex' : 'none';
    }
    const itemsEl = document.getElementById('cart-items');
    const footer = document.getElementById('cart-footer');
    if (!itemsEl) return;
    if (cart.length === 0) {
        itemsEl.innerHTML = '<div style="text-align:center;padding:40px;color:var(--text-secondary)">Your cart is empty</div>';
        if (footer) footer.style.display = 'none';
        return;
    }
    if (footer) footer.style.display = 'block';
    let subtotal = 0;
    itemsEl.innerHTML = cart.map((item, idx) => {
        subtotal += item.price * item.quantity;
        return `<div class="cart-item">
            <div class="cart-item-img">${item.image ? `<img src="${item.image}" alt="${escHtml(item.name)}">` : ''}</div>
            <div class="cart-item-info">
                <div class="cart-item-name">${escHtml(item.name)}</div>
                <div class="cart-item-price">&pound;${item.price.toFixed(2)}</div>
                ${cartLinePreorderQty(item) > 0 ? `<div class="cart-item-preorder">Pre-order &middot; ships ${formatShipDate(item.preorderShipDate)}</div>` : ''}
                <div class="cart-item-qty">
                    <button onclick="changeQty(${idx},-1)">-</button>
                    <span>${item.quantity}</span>
                    <button onclick="changeQty(${idx},1)">+</button>
                </div>
            </div>
            <button class="cart-item-remove" onclick="removeFromCart(${idx})">&times;</button>
        </div>`;
    }).join('');
    if (typeof enhanceStoreImages === 'function') enhanceStoreImages(itemsEl);
    const subtotalEl = document.getElementById('cart-subtotal');
    if (subtotalEl) subtotalEl.innerHTML = '&pound;' + subtotal.toFixed(2);
}

function addToCart(product) {
 if (storePreview || !product) return;
 if (product.variants?.length && !product.variantId) {window._variantProduct=[product];openProductModal(0,'_variantProduct');return;}
    const cart = getCart();
    const maxQuantity = Math.min(product.maxQuantity || 5, availableQty(product));
    if (maxQuantity <= 0 || cart.filter(i => i.id === product.id).reduce((sum,i) => sum+i.quantity,0) >= maxQuantity) return;
    const existing = cart.find(i => i.id === product.id && (i.variantId || null) === (product.variantId || null));
    if (existing) {
        existing.maxQuantity = maxQuantity;
        existing.inStock = product.stock;
        existing.preorderShipDate = product.preorderShipDate || null;
        if (existing.quantity < maxQuantity) existing.quantity++;
    } else {
        cart.push({ id: product.id, variantId: product.variantId || null, name: product.name, price: product.price, quantity: 1, image: product.image || '', maxQuantity, inStock: product.stock, preorderShipDate: product.preorderShipDate || null });
    }
    saveCart(cart);
    if (window.fpvgateAnalytics) window.fpvgateAnalytics.track('cart_add', { product_id: product.id, product_name: product.name, price: product.price, category: product.category || '' });
    if (!document.getElementById('cart-panel').classList.contains('open')) toggleCart();
}

function removeFromCart(idx) {
    const cart = getCart(); cart.splice(idx, 1); saveCart(cart);
}

function changeQty(idx, dir) {
    const cart = getCart();
    const remaining = Math.max(0, cart[idx].maxQuantity - cart.reduce((sum,item,i) => sum + (i !== idx && item.id === cart[idx].id ? item.quantity : 0), 0));
    cart[idx].quantity = Math.min(cart[idx].quantity + dir, remaining);
    if (cart[idx].quantity <= 0) cart.splice(idx, 1);
    else if (cart[idx].quantity > cart[idx].maxQuantity) cart[idx].quantity = cart[idx].maxQuantity;
    saveCart(cart);
}

function toggleCart() {
    const panel = document.getElementById('cart-panel');
    const overlay = document.getElementById('cart-overlay');
    const isOpen = panel.classList.toggle('open');
    overlay.classList.toggle('open', isOpen);
    const pdpOpen = document.getElementById('product-modal')?.classList.contains('active');
    document.body.style.overflow = (isOpen || pdpOpen) ? 'hidden' : '';
    if (isOpen && window.fpvgateAnalytics) window.fpvgateAnalytics.track('cart_open', {});
}

// --- Recently Viewed ---
function getRecentlyViewed() { return JSON.parse(localStorage.getItem('fpvgate_recent') || '[]'); }

function addRecentlyViewed(product) {
    let recent = getRecentlyViewed();
    recent = recent.filter(p => p.id !== product.id);
    recent.unshift({ id: product.id, name: getDisplayProductName(product), price: product.price, image: product.image, category: product.category });
    if (recent.length > 12) recent.pop();
    localStorage.setItem('fpvgate_recent', JSON.stringify(recent));
}

function renderRecentlyViewed() {
    const container = document.getElementById('recently-viewed');
    if (!container) return;
    const recent = getRecentlyViewed();
    const section = container.closest('.recently-viewed-section') || container.parentElement;
    if (recent.length === 0) {
        section.style.display = 'none';
        return;
    }
    section.style.display = '';
    container.innerHTML = recent.map(p => `
        <div class="strip-card" onclick="viewRecentProduct('${escHtml(p.id)}', '${escHtml(p.category || 'fpvgate')}')" style="cursor:pointer">
            <div class="strip-card-img">
                ${p.image ? `<img src="${p.image}" alt="${escHtml(p.name)}">` : '<div class="strip-card-placeholder"><span>No Image</span></div>'}
            </div>
            <div class="strip-card-info">
                <span class="strip-card-name">${escHtml(p.name)}</span>
                <span class="strip-card-price">${p.variants?.length ? 'From ' : ''}&pound;${p.price.toFixed(2)}</span>
            </div>
        </div>
    `).join('');
    if (typeof enhanceStoreImages === 'function') enhanceStoreImages(container);
}

function viewRecentProduct(id, category) {
    const page = CATEGORY_LINKS[category] || 'shop-fpvgate.html';
    window.location.href = page + (storePreview ? '?preview=1&id=' : '?id=') + encodeURIComponent(id);
}

// --- Search ---
let searchDebounce = null;
function initSearch() {
    const input = document.getElementById('store-search');
    if (!input) return;
    input.addEventListener('input', function() {
        clearTimeout(searchDebounce);
        searchDebounce = setTimeout(() => {
            const q = input.value.trim();
            if (q.length >= 2) {
                performSearch(q);
            } else if (q.length === 0) {
                hideSearchResults();
                const defaultGrid = document.getElementById('search-default-content');
                if (defaultGrid) defaultGrid.style.display = '';
            }
        }, 300);
    });
}

async function performSearch(q) {
    const resultsEl = document.getElementById('search-results');
    const defaultGrid = document.getElementById('search-default-content');
    if (!resultsEl) return;

    const target = resultsEl.querySelector('.container') || resultsEl;
    target.innerHTML = '<div class="search-loading">Searching...</div>';
    resultsEl.style.display = 'block';
    if (defaultGrid) defaultGrid.style.display = 'none';

    try {
        const resp = await storeFetch(STORE_API + '/products?q=' + encodeURIComponent(q));
        const products = await resp.json();
        if (!products.length) {
            target.innerHTML = '<div class="search-empty">No products found for "' + escHtml(q) + '".</div>';
            return;
        }
        window._searchProducts = products;
        target.innerHTML = '<div class="search-results-header">Results for "' + escHtml(q) + '" (' + products.length + ')</div>' +
            '<div class="product-grid">' +
            products.map((p, pi) => renderProductCard(p, pi, '_searchProducts')).join('') +
            '</div>';

        target.querySelectorAll('.product-card').forEach((card, i) => {
            card.addEventListener('click', () => openProductModal(i, '_searchProducts'));
        });
        if (typeof enhanceStoreImages === 'function') enhanceStoreImages(target);
    } catch (e) {
        target.innerHTML = '<div class="search-error">Failed to search. Please try again.</div>';
    }
}

function hideSearchResults() {
    const resultsEl = document.getElementById('search-results');
    if (resultsEl) resultsEl.style.display = 'none';
}

// --- Pre-orders ---
// When a product sells out and pre-orders are enabled, the API reports
// stock: 0 with a preorderShipDate, and available counts the pre-order places
// left. Buyers must see the dispatch date before they commit.
function availableQty(p) { return p.available !== undefined ? p.available : p.stock; }
function isPreorder(p) { return p.stock <= 0 && !!p.preorderShipDate && availableQty(p) > 0; }
function buyButtonLabel(p) { if (p.variants?.length) return availableQty(p) <= 0 ? 'Out of Stock' : 'Choose variant'; return isPreorder(p) ? 'Pre-order' : availableQty(p) <= 0 ? 'Out of Stock' : 'Add to Cart'; }

function cartLinePreorderQty(item) {
    if (!item.preorderShipDate) return 0;
    return Math.max(0, item.quantity - (item.inStock || 0));
}

function formatShipDate(isoDate) {
    if (!isoDate) return '';
    const d = new Date(isoDate + 'T00:00:00Z');
    if (isNaN(d)) return isoDate;
    return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
}

function renderStockNotice(p) {
    if (isPreorder(p)) {
        return `<div class="preorder-notice">
            <strong>Pre-order</strong>
            <p>Expected dispatch from <strong>${formatShipDate(p.preorderShipDate)}</strong>. Orders with pre-order items ship together once stock arrives.</p>
        </div>`;
    }
    if (availableQty(p) <= 0) return '<span class="stock-status-out">Out of Stock</span>';
    // A cart can spill past the remaining stock into pre-order units
    if (p.preorderShipDate && p.stock > 0 && p.stock < (p.maxQuantity || 5)) {
        return `<div class="preorder-notice preorder-notice-quiet">
            <p>Only ${p.stock} in stock. Additional units are pre-orders shipping from <strong>${formatShipDate(p.preorderShipDate)}</strong>.</p>
        </div>`;
    }
    return '';
}

// The API orders featured products by most recently updated. Only explicitly
// featured products qualify; an empty selection leaves the normal shop header.
function renderFeaturedHero(products) {
    const section = document.getElementById('store-featured');
    if (!section) return;
    const product = products.find(p => p.featured === true);
    section.hidden = !product;
    window._heroProducts = product ? [product] : [];
    if (!product) return;
    const avail = product.available !== undefined ? product.available : product.stock;
    const preorder = product.stock <= 0 && !!product.preorderShipDate && avail > 0;
    const prof = typeof getProductProfile === 'function' ? getProductProfile(product) : {};
    const displayName = typeof getDisplayProductName === 'function' ? getDisplayProductName(product) : product.name;
    const eyebrowEl = document.getElementById('featured-product-eyebrow');
    if (eyebrowEl) eyebrowEl.textContent = prof.eyebrow || 'Featured hardware';
    document.getElementById('featured-product-name').textContent = displayName;
    document.getElementById('featured-product-description').textContent = prof.shortLead || product.shortDescription || product.description || '';
    document.getElementById('featured-product-price').textContent = (product.variants?.length ? 'From ' : '') + '\u00a3' + product.price.toFixed(2);
    const stockEl = document.getElementById('featured-product-stock');
    if (stockEl) {
        stockEl.innerHTML = avail <= 0 ? '<span class="stock-status-out">Out of stock</span>' : '';
    }
    const buyButton = document.getElementById('featured-product-buy');
    if (buyButton) {
        const label = typeof buyButtonLabel === 'function' ? buyButtonLabel(product) : (preorder ? 'Pre-order' : avail <= 0 ? 'Out of Stock' : 'Add to Cart');
        buyButton.textContent = label;
        buyButton.disabled = avail <= 0 || (typeof storePreview !== 'undefined' && storePreview);
        buyButton.onclick = () => { if (typeof addToCart === 'function') addToCart(product); };
    }
    const viewButton = document.getElementById('featured-product-view');
    if (viewButton) {
        viewButton.textContent = buyButton ? 'Full details' : (preorder ? 'Pre-order' : 'Full details');
    }
    const imageButton = document.getElementById('featured-product-image');
    imageButton.replaceChildren();
    if (product.image) {
        const image = document.createElement('img');
        image.src = product.image;image.alt = displayName;image.fetchPriority = 'high';
        imageButton.append(image);
    } else {
        const placeholder = document.createElement('span');placeholder.textContent = 'No image available';imageButton.append(placeholder);
    }
    imageButton.setAttribute('aria-label', (preorder ? 'Pre-order ' : 'View ') + displayName);
    imageButton.onclick = viewButton.onclick = () => openProductModal(0, '_heroProducts');
    if (typeof enhanceStoreImages === 'function') enhanceStoreImages(imageButton);
}

// --- Product Rendering ---
function renderProductCard(p, pi, sourceKey, options) {
    const arrKey = sourceKey || '_products';
    const compact = !!(options && options.compact);
    const cid = arrKey.replace(/[^a-z0-9_-]/gi, '') + '-' + pi;
    const outOfStock = availableQty(p) <= 0;
    const prof = getProductProfile(p);
    const displayName = getDisplayProductName(p);
    const summary = prof.cardSummary || p.shortDescription || p.description || '';
    return `<div class="product-card${compact ? ' product-card-compact' : ''}" data-pi="${pi}" style="cursor:pointer">
        <div class="product-image">
            ${!compact && p.images && p.images.length > 1
                ? `<div class="carousel" id="carousel-${cid}">
                    <div class="carousel-track" style="transform:translateX(0)">${p.images.map(img => `<div class="carousel-slide"><img src="${img}" alt="${escHtml(displayName)}"></div>`).join('')}</div>
                    <button class="carousel-btn carousel-prev" type="button" aria-label="Previous image" onclick="event.stopPropagation();moveCarousel('${cid}',-1)">&#8249;</button>
                    <button class="carousel-btn carousel-next" type="button" aria-label="Next image" onclick="event.stopPropagation();moveCarousel('${cid}',1)">&#8250;</button>
                    <div class="carousel-dots">${p.images.map((_,i) => `<button class="carousel-dot${i===0?' active':''}" type="button" aria-label="Image ${i+1}" onclick="event.stopPropagation();goToSlide('${cid}',${i})"></button>`).join('')}</div>
                </div>`
                : p.images && p.images.length >= 1
                    ? `<img src="${p.images[0]}" alt="${escHtml(displayName)}">`
                    : p.image
                        ? `<img src="${p.image}" alt="${escHtml(displayName)}">`
                        : `<div class="product-image-placeholder">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
                                <rect x="2" y="3" width="20" height="14" rx="2" ry="2"></rect>
                                <line x1="8" y1="21" x2="16" y2="21"></line>
                                <line x1="12" y1="17" x2="12" y2="21"></line>
                            </svg>
                            <span>Product Image</span>
                        </div>`
            }
        </div>
        <div class="product-info">
            <h2 class="product-name">${escHtml(displayName)}</h2>
            ${summary ? `<p class="product-description">${escHtml(summary)}</p>` : ''}
            <div class="product-price-row">
                <div class="product-price-stack">
                    <span class="product-price">${p.variants?.length ? 'From ' : ''}&pound;${p.price.toFixed(2)}</span>
                    ${outOfStock ? '<span class="product-meta-note product-meta-out">Out of stock</span>' : ''}
                </div>
                <button class="btn btn-primary" type="button" onclick="event.stopPropagation();addToCart(window['${arrKey}'][${pi}])"
                    ${outOfStock ? 'disabled' : ''}>
                    ${buyButtonLabel(p)}
                </button>
            </div>
        </div>
    </div>`;
}

// --- Product Modal ---
let modalCarouselState = 0;
let activeProductLink = '';
let productLinkRequest = 0;
let linkedProductsPromise = null;
let productPreviewLinks = null;
let productPreviewPromise = null;
let activePdpProduct = null;
let activePdpTabContent = { overview: '', setup: '', shipping: '' };

function loadProductPreviewLinks() {
    if (!productPreviewPromise) {
        const url = new URL('product-previews.json', window.location.href);
        productPreviewPromise = fetch(url.href, { cache: 'no-cache' }).then(response => {
            if (!response.ok) throw new Error('Preview links unavailable');
            return response.json();
        }).then(links => { productPreviewLinks = links; }).catch(() => {
            productPreviewPromise = null;
        });
    }
    return productPreviewPromise;
}

function productShareUrl(id) {
    if (productPreviewLinks && Object.hasOwn(productPreviewLinks, id)) {
        const preview = new URL(productPreviewLinks[id], window.location.href);
        if (preview.origin === new URL(window.location.href).origin) return preview.href;
    }
    const url = new URL('shop.html', window.location.href);
    url.searchParams.set('id', id);
    return url.href;
}

function setProductUrl(id) {
    const url = new URL(window.location.href);
    if (id === null) url.searchParams.delete('id');
    else url.searchParams.set('id', id);
    if (url.href !== window.location.href) window.history.pushState(null, '', url.href);
}

async function copyProductLink(button) {
    if (!activeProductLink) return;
    const id = new URL(window.location.href).searchParams.get('id');
    const fallback = activeProductLink;
    await loadProductPreviewLinks();
    const link = id ? productShareUrl(id) : fallback;
    try {
        await navigator.clipboard.writeText(link);
        button.textContent = 'Link copied!';
        setTimeout(() => { button.textContent = 'Copy link'; }, 2000);
    } catch (e) {
        window.prompt('Copy this product link:', link);
    }
}

function showProductLinkMessage(message, retry) {
    let notice = document.getElementById('product-link-message');
    if (!notice) {
        notice = document.createElement('div');
        notice.id = 'product-link-message';
        notice.className = 'search-empty';
        notice.setAttribute('role', 'status');
        (document.querySelector('.store-hero .container') || document.querySelector('.store-toolbar .container') || document.body).appendChild(notice);
    }
    notice.textContent = message;
    if (retry) {
        const button = document.createElement('button');
        button.className = 'btn btn-secondary';
        button.textContent = 'Try again';
        button.addEventListener('click', openProductFromUrl);
        notice.appendChild(button);
    }
}

async function openProductFromUrl() {
    const request = ++productLinkRequest;
    const id = new URL(window.location.href).searchParams.get('id');
    document.getElementById('product-link-message')?.remove();
    closeProductModal(false);
    if (!id) return;
    try {
        if (!linkedProductsPromise) {
            linkedProductsPromise = storeFetch(STORE_API + '/products').then(response => {
                if (!response.ok) throw new Error('Could not load products');
                return response.json();
            }).catch(error => { linkedProductsPromise = null; throw error; });
        }
        const products = await linkedProductsPromise;
        if (request !== productLinkRequest) return;
        const index = products.findIndex(product => product.id === id);
        if (index < 0) {
            showProductLinkMessage('This product is unavailable or no longer listed. You can browse the store below.');
            return;
        }
        window._linkedProducts = products;
        openProductModal(index, '_linkedProducts', false);
    } catch (e) {
        if (request === productLinkRequest) showProductLinkMessage('Unable to load this product. Please try again.', true);
    }
}

window.addEventListener('popstate', openProductFromUrl);

function switchPdpTab(tabName) {
    const tabsEl = document.getElementById('modal-tabs');
    const descEl = document.getElementById('modal-description');
    if (!descEl) return;
    if (tabsEl && typeof tabsEl.querySelectorAll === 'function') {
        tabsEl.querySelectorAll('[data-pdp-tab]').forEach(btn => {
            const active = btn.dataset.pdpTab === tabName;
            btn.classList.toggle('active', active);
            btn.setAttribute('aria-selected', active ? 'true' : 'false');
        });
    }
    const html = activePdpTabContent[tabName] || activePdpTabContent.overview || '';
    descEl.innerHTML = '<div class="modal-product-details">' + html + '</div>';
}

function positionPdpBelowNavbar(modal) {
    if (!modal || !modal.style || typeof document.querySelector !== 'function') return;
    const nav = document.querySelector('.navbar');
    if (nav && typeof nav.getBoundingClientRect === 'function') {
        const bottom = Math.max(0, Math.round(nav.getBoundingClientRect().bottom));
        if (bottom > 0) modal.style.top = bottom + 'px';
    }
}

function openProductModal(pi, sourceArray, updateUrl = true) {
    const arr = sourceArray || '_products';
    const p = window[arr]?.[pi];
    if (!p) return;
    activePdpProduct = p;
    if (updateUrl) { ++productLinkRequest; setProductUrl(p.id); }
    activeProductLink = productShareUrl(p.id);
    document.getElementById('product-link-message')?.remove();

    if (!storePreview) { addRecentlyViewed(p); renderRecentlyViewed(); }

    if (window.fpvgateAnalytics) {
        window.fpvgateAnalytics.track('product_view', {
            product_id: p.id,
            product_name: p.name,
            price: p.price,
            category: p.category || ''
        });
    }

    const prof = typeof getProductProfile === 'function' ? getProductProfile(p) : {};
    const displayName = typeof getDisplayProductName === 'function' ? getDisplayProductName(p) : p.name;
    const modal = document.getElementById('product-modal');
    const imgEl = document.getElementById('modal-image');
    const thumbsEl = document.getElementById('modal-thumbs');
    imgEl.classList?.remove('is-cutout');

    if (p.images && p.images.length > 1) {
        imgEl.innerHTML = `<div class="carousel" id="modal-carousel">
            <div class="carousel-track" style="transform:translateX(0)">${p.images.map(img => `<div class="carousel-slide"><img src="${img}" alt="${escHtml(displayName)}"></div>`).join('')}</div>
            <button class="carousel-btn carousel-prev" type="button" aria-label="Previous image" onclick="event.stopPropagation();moveModalCarousel(-1)">&#8249;</button>
            <button class="carousel-btn carousel-next" type="button" aria-label="Next image" onclick="event.stopPropagation();moveModalCarousel(1)">&#8250;</button>
            <div class="carousel-dots">${p.images.map((_,i) => `<button class="carousel-dot${i===0?' active':''}" type="button" aria-label="Image ${i+1}" onclick="event.stopPropagation();goToModalSlide(${i})"></button>`).join('')}</div>
        </div>`;
        modalCarouselState = 0;
        if (thumbsEl) {
            thumbsEl.innerHTML = p.images.map((img, i) => `<button class="modal-thumb${i === 0 ? ' active' : ''}" type="button" aria-label="View image ${i + 1}" onclick="goToModalSlide(${i})"><img src="${img}" alt=""></button>`).join('');
            thumbsEl.hidden = false;
            if (typeof enhanceStoreImages === 'function') enhanceStoreImages(thumbsEl);
        }
    } else {
        if (thumbsEl) { thumbsEl.innerHTML = ''; thumbsEl.hidden = true; }
        if ((p.images && p.images.length === 1) || p.image) {
            const src = (p.images && p.images[0]) || p.image;
            imgEl.innerHTML = `<img src="${src}" alt="${escHtml(displayName)}">`;
        } else {
            imgEl.innerHTML = `<div class="product-image-placeholder" style="height:100%"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="2" y="3" width="20" height="14" rx="2" ry="2"></rect><line x1="8" y1="21" x2="16" y2="21"></line><line x1="12" y1="17" x2="12" y2="21"></line></svg><span>No Image</span></div>`;
        }
    }
    if (typeof enhanceStoreImages === 'function') enhanceStoreImages(imgEl);

    document.getElementById('modal-name').textContent = displayName;
    document.getElementById('modal-price').innerHTML = '&pound;' + p.price.toFixed(2);
    document.getElementById('modal-stock').innerHTML = renderStockNotice(p);
    document.getElementById('modal-actions').innerHTML = `
        <button class="btn btn-primary" onclick="addToCart(${arr}[${pi}])"
            ${availableQty(p) <= 0 ? 'disabled' : ''}>
            ${buyButtonLabel(p)}
        </button>
        <button type="button" class="btn btn-secondary" onclick="copyProductLink(this)">Copy link</button>`;

    if (p.variants?.length) {
        window._selectedVariantProduct=null;
        const select=document.createElement('select');select.id='product-variant';select.setAttribute('aria-label','Product variant');select.className='product-variant-select';
        const placeholder=document.createElement('option');placeholder.value='';placeholder.textContent='Choose a variant';select.append(placeholder);
        p.variants.forEach(v=>{const option=document.createElement('option');option.value=v.id;option.textContent=v.name+' - \u00a3'+v.price.toFixed(2);select.append(option)});
        const buy=document.querySelector('#modal-actions .btn-primary');buy.disabled=true;buy.removeAttribute('onclick');buy.onclick=()=>{if(window._selectedVariantProduct)addToCart(window._selectedVariantProduct)};
        select.onchange=()=>{const v=p.variants.find(v=>v.id===select.value);window._selectedVariantProduct=v?{...p,variantId:v.id,name:p.name+' - '+v.name,price:v.price}:null;buy.disabled=storePreview||!v||availableQty(p)<=0;buy.textContent=v?buyButtonLabel({...p,variants:[]}):'Choose variant';document.getElementById('modal-price').textContent='\u00a3'+(v?v.price:p.price).toFixed(2)};
        document.getElementById('modal-actions').prepend(select);
    }
    if(storePreview){const buy=document.querySelector('#modal-actions .btn-primary');if(buy)buy.disabled=true;}

    const catLabels = { fpvgate: 'FPVGate Hardware', components: 'Components', misc: 'Tools & Accessories' };
    const catLabel = catLabels[p.category] || 'FPVGate Shop';
    const catEl = document.getElementById('modal-category');
    if (catEl) catEl.textContent = catLabel;
    const eyebrowEl = document.getElementById('modal-eyebrow');
    if (eyebrowEl) eyebrowEl.textContent = catLabel;

    const chipsEl = document.getElementById('modal-chips');
    if (chipsEl) {
        const chips = prof.chips || [];
        if (chips.length) {
            chipsEl.innerHTML = chips.map(c => `<span class="pdp-chip">${escHtml(c)}</span>`).join('');
            chipsEl.hidden = false;
        } else {
            chipsEl.innerHTML = '';
            chipsEl.hidden = true;
        }
    }

    const leadEl = document.getElementById('modal-lead');
    const detailsSection = document.getElementById('modal-details-section');
    const descEl = document.getElementById('modal-description');
    const rawShort = (p.shortDescription || p.description || '').trim();
    const shortText = prof.shortLead || rawShort;
    const rawLong = (p.longDescription || '').trim();
    const longText = (prof.longOverride && prof.longMatch && rawLong.includes(prof.longMatch)) ? prof.longOverride : rawLong;
    const overviewSource = longText || shortText;
    const overviewHtml = overviewSource
        ? (/<[a-z][\s\S]*>/i.test(overviewSource) ? overviewSource : formatPlainProductDetails(overviewSource))
        : '';

    const isPo = typeof isPreorder === 'function' && isPreorder(p);
    const shipDateStr = typeof formatShipDate === 'function' ? formatShipDate(p.preorderShipDate) : (p.preorderShipDate || '');
    const shippingHtml = '<h3>Dispatch &amp; delivery</h3>' +
        '<p>In-stock orders normally dispatch within <strong>3&ndash;5 business days</strong>. Available delivery services and costs are shown at checkout, and tracking is emailed once shipped where available.</p>' +
        (isPo ? '<p><strong>Pre-orders:</strong> Expected dispatch from <strong>' + escHtml(shipDateStr) + '</strong>. Orders containing pre-order items ship together once stock arrives.</p>' : '') +
        '<p>For full details on delivery, international orders, or returns, see our <a href="shipping.html">Shipping policy</a> and <a href="returns.html">Returns &amp; replacements</a> pages.</p>';

    activePdpTabContent = {
        overview: overviewHtml,
        setup: prof.setupBody || '',
        shipping: shippingHtml
    };

    if (leadEl) {
        leadEl.textContent = shortText || longText;
        leadEl.hidden = !(shortText || longText);
    }

    const tabsEl = document.getElementById('modal-tabs');
    if (tabsEl) {
        const tabs = [{ id: 'overview', label: 'Overview' }];
        if (prof.setupTab && prof.setupBody) tabs.push({ id: 'setup', label: prof.setupTab });
        tabs.push({ id: 'shipping', label: 'Shipping & Returns' });
        tabsEl.innerHTML = tabs.map((t, idx) =>
            `<button class="pdp-tab${idx === 0 ? ' active' : ''}" type="button" role="tab" aria-selected="${idx === 0 ? 'true' : 'false'}" data-pdp-tab="${t.id}" onclick="switchPdpTab('${t.id}')">${escHtml(t.label)}</button>`
        ).join('');
        tabsEl.hidden = false;
    }

    if (overviewHtml) {
        descEl.innerHTML = '<div class="modal-product-details">' + overviewHtml + '</div>';
        if (detailsSection) detailsSection.hidden = false;
    } else {
        descEl.textContent = shortText || longText;
        if (detailsSection) detailsSection.hidden = !tabsEl;
    }

    const asideEl = document.getElementById('modal-aside');
    if (asideEl) {
        const defaultLinks = [
            ['Documentation', 'docs.html', 'DOCS'],
            ['Web Firmware Flasher', 'flasher.html', 'FLASHER'],
            ['Shipping Policy', 'shipping.html', 'INFO'],
            ['Order Support', 'support.html', 'HELP']
        ];
        const links = (prof.links && prof.links.length) ? prof.links : defaultLinks;
        asideEl.innerHTML = `<h4>Guides &amp; Links</h4><div class="pdp-aside-links">${links.map(item => {
            const [label, href, tag, ext] = item;
            const target = ext ? ' target="_blank" rel="noopener noreferrer"' : '';
            return `<a class="pdp-aside-link" href="${escHtml(href)}"${target}>${escHtml(label)}<span>${escHtml(tag)} &rarr;</span></a>`;
        }).join('')}</div>`;
        asideEl.hidden = false;
    }

    const relatedSection = document.getElementById('modal-related-section');
    const relatedGrid = document.getElementById('modal-related');
    if (relatedSection && relatedGrid && typeof renderProductCard === 'function') {
        const pool = (window._allShopProducts && window._allShopProducts.length ? window._allShopProducts : window[arr] || []).filter(item => item && item.id !== p.id);
        if (pool.length) {
            window._pdpRelated = pool.slice(0, 4);
            relatedGrid.innerHTML = window._pdpRelated.map((rp, rpi) => renderProductCard(rp, rpi, '_pdpRelated', { compact: true })).join('');
            if (typeof relatedGrid.querySelectorAll === 'function') {
                relatedGrid.querySelectorAll('.product-card').forEach((card, i) => {
                    card.addEventListener('click', () => openProductModal(i, '_pdpRelated'));
                });
            }
            const countEl = document.getElementById('modal-related-count');
            if (countEl) countEl.textContent = window._pdpRelated.length + ' items';
            relatedSection.hidden = false;
            if (typeof enhanceStoreImages === 'function') enhanceStoreImages(relatedGrid);
        } else {
            relatedSection.hidden = true;
        }
    }

    positionPdpBelowNavbar(modal);
    const scroller = modal.querySelector?.('.product-modal-scroll');
    if (scroller) scroller.scrollTop = 0;
    if (typeof modal.scrollTop === 'number') modal.scrollTop = 0;

    modal.classList.add('active');
    document.body.style.overflow = 'hidden';
}

function formatPlainProductDetails(text) {
    const lines = text.replace(/\r\n?/g, '\n').split('\n');
    const out = [];
    let inList = false;
    const closeList = () => { if (inList) { out.push('</ul>'); inList = false; } };
    const formatInline = s => {
        const safe = escHtml(s);
        // Highlight "Lead label – body" or "Lead label: body" when short and crisp
        const dashMatch = safe.match(/^([^–—]{2,48}?)(\s+[–—]\s+)(.+)$/);
        if (dashMatch) return '<strong>' + dashMatch[1] + '</strong>' + dashMatch[2] + dashMatch[3];
        const colonMatch = safe.match(/^([A-Z][A-Za-z0-9 &/-]{1,28}:)(\s+.+)$/);
        if (colonMatch) return '<strong>' + colonMatch[1] + '</strong>' + colonMatch[2];
        return safe;
    };
    for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line) { closeList(); continue; }
        if (/^[-•*]\s+/.test(line)) {
            if (!inList) { out.push('<ul>'); inList = true; }
            out.push('<li>' + formatInline(line.replace(/^[-•*]\s+/, '')) + '</li>');
            continue;
        }
        closeList();
        const isAllCapsHeading = line.length >= 4 && line.length <= 64 && /[A-Z]/.test(line) && line === line.toUpperCase() && !/[.!]/.test(line);
        if (isAllCapsHeading) {
            out.push('<h3>' + escHtml(line) + '</h3>');
        } else {
            out.push('<p>' + formatInline(line) + '</p>');
        }
    }
    closeList();
    return out.join('');
}

function closeProductModal(updateUrl = true) {
    if (updateUrl) { ++productLinkRequest; setProductUrl(null); }
    activeProductLink = '';
    activePdpProduct = null;
    document.getElementById('product-modal').classList.remove('active');
    const cartOpen = document.getElementById('cart-panel')?.classList?.contains('open');
    document.body.style.overflow = cartOpen ? 'hidden' : '';
}
function moveModalCarousel(dir) { const c=document.getElementById('modal-carousel');if(!c)return;const t=c.querySelectorAll('.carousel-slide').length;modalCarouselState+=dir;if(modalCarouselState<0)modalCarouselState=t-1;if(modalCarouselState>=t)modalCarouselState=0;goToModalSlide(modalCarouselState); }
function goToModalSlide(idx) { const c=document.getElementById('modal-carousel');if(!c)return;modalCarouselState=idx;c.querySelector('.carousel-track').style.transform='translateX(-'+idx*100+'%)';c.querySelectorAll('.carousel-dot').forEach((d,i)=>d.classList.toggle('active',i===idx));const thumbs=document.getElementById('modal-thumbs');if(thumbs)thumbs.querySelectorAll('.modal-thumb').forEach((t,i)=>t.classList.toggle('active',i===idx)); }
document.addEventListener('keydown', function(e) { if(!document.getElementById('product-modal').classList.contains('active'))return;if(e.key==='Escape')closeProductModal();if(e.key==='ArrowLeft')moveModalCarousel(-1);if(e.key==='ArrowRight')moveModalCarousel(1); });
const carouselState={};
function moveCarousel(cid,dir){const c=document.getElementById('carousel-'+cid);if(!c)return;const total=c.querySelectorAll('.carousel-slide').length;carouselState[cid]=(carouselState[cid]||0)+dir;if(carouselState[cid]<0)carouselState[cid]=total-1;if(carouselState[cid]>=total)carouselState[cid]=0;goToSlide(cid,carouselState[cid])}
function goToSlide(cid,idx){const c=document.getElementById('carousel-'+cid);if(!c)return;carouselState[cid]=idx;c.querySelector('.carousel-track').style.transform='translateX(-'+idx*100+'%)';c.querySelectorAll('.carousel-dot').forEach((d,i)=>d.classList.toggle('active',i===idx))}

// --- Utility ---
function escHtml(s){if(!s)return'';const d=document.createElement('div');d.textContent=s;return d.innerHTML}

// --- Smart Product Image Framing & Baked-Letterbox Trimming ---
// Distinguishes studio white-background cutouts (keep centered & uncropped on a
// soft studio stage) from full-bleed photos (edge-to-edge cover), and trims
// baked-in horizontal white letterbox bars left by earlier 4:3 upload padding.
const _storeImgAnalysisCache = new Map();

function analyzeStoreImage(url) {
    if (!url || typeof document === 'undefined' || typeof Image === 'undefined') {
        return Promise.resolve({ type: 'photo' });
    }
    if (_storeImgAnalysisCache.has(url)) return _storeImgAnalysisCache.get(url);

    const task = new Promise(resolve => {
        const probe = new Image();
        probe.crossOrigin = 'anonymous';
        probe.onload = () => {
            try {
                const nw = probe.naturalWidth, nh = probe.naturalHeight;
                if (!nw || !nh) return resolve({ type: 'photo' });

                const sw = Math.min(nw, 160);
                const sh = Math.max(1, Math.round((nh / nw) * sw));
                const canvas = document.createElement('canvas');
                canvas.width = sw;
                canvas.height = sh;
                const ctx = canvas.getContext('2d', { willReadFrequently: true });
                if (!ctx) return resolve({ type: 'photo' });
                ctx.drawImage(probe, 0, 0, sw, sh);
                const data = ctx.getImageData(0, 0, sw, sh).data;

                const isNearWhite = (x, y, threshold) => {
                    const idx = (y * sw + x) * 4;
                    return data[idx + 3] < 16 || (data[idx] >= threshold && data[idx + 1] >= threshold && data[idx + 2] >= threshold);
                };
                const rowWhite = (y, threshold) => {
                    let count = 0, total = 0;
                    for (let x = 0; x < sw; x += 2) { total++; if (isNearWhite(x, y, threshold)) count++; }
                    return total > 0 && (count / total) >= 0.96;
                };
                const colWhite = (x, yStart, yEnd, threshold) => {
                    let count = 0, total = 0;
                    for (let y = yStart; y < yEnd; y += 2) { total++; if (isNearWhite(x, y, threshold)) count++; }
                    return total > 0 && (count / total) >= 0.94;
                };

                // Detect studio cutouts on white (all 4 borders white)
                const allFourWhite =
                    rowWhite(1, 242) &&
                    rowWhite(sh - 2, 242) &&
                    colWhite(1, 0, sh, 242) &&
                    colWhite(sw - 2, 0, sh, 242);
                if (allFourWhite) {
                    return resolve({ type: 'cutout' });
                }

                // Detect baked pure-white horizontal letterbox bars on top/bottom
                let top = 0;
                const maxBar = Math.floor(sh * 0.35);
                while (top < maxBar && rowWhite(top, 248)) top++;
                let bot = sh - 1;
                const minBot = Math.ceil(sh * 0.65);
                while (bot > minBot && rowWhite(bot, 248)) bot--;

                const topFrac = top / sh;
                const botFrac = (sh - 1 - bot) / sh;
                const midStart = Math.min(top + 2, Math.floor(sh * 0.25));
                const midEnd = Math.max(bot - 1, Math.ceil(sh * 0.75));
                const sidesArePhoto = !colWhite(1, midStart, midEnd, 245) && !colWhite(sw - 2, midStart, midEnd, 245);

                if ((topFrac > 0.015 || botFrac > 0.015) && sidesArePhoto) {
                    const padPx = Math.max(2, Math.ceil((2 / sh) * nh));
                    const cropTop = topFrac > 0.015 ? Math.round(topFrac * nh) + padPx : 0;
                    const cropBot = botFrac > 0.015 ? Math.round(botFrac * nh) + padPx : 0;
                    const cropH = nh - cropTop - cropBot;
                    if (cropH > nh * 0.35 && cropH < nh) {
                        const out = document.createElement('canvas');
                        out.width = nw;
                        out.height = cropH;
                        const octx = out.getContext('2d');
                        if (octx) {
                            octx.drawImage(probe, 0, cropTop, nw, cropH, 0, 0, nw, cropH);
                            if (typeof out.toBlob === 'function') {
                                out.toBlob(blob => {
                                    if (blob) resolve({ type: 'photo', croppedUrl: URL.createObjectURL(blob) });
                                    else resolve({ type: 'photo' });
                                }, 'image/jpeg', 0.92);
                                return;
                            }
                        }
                    }
                }
                resolve({ type: 'photo' });
            } catch (e) {
                resolve({ type: 'photo' });
            }
        };
        probe.onerror = () => resolve({ type: 'photo' });
        probe.src = url;
    });

    _storeImgAnalysisCache.set(url, task);
    return task;
}

function enhanceStoreImages(root) {
    const scope = root || document;
    if (!scope || typeof scope.querySelectorAll !== 'function') return;
    const imgs = scope.querySelectorAll('.store-featured-image img, .product-image img, .strip-card-img img, .product-modal-image img, .modal-thumb img, .cart-item-img img');
    imgs.forEach(img => {
        if (img.dataset.enhanced === '1') return;
        const src = img.getAttribute('src');
        if (!src || src.startsWith('blob:') || src.startsWith('data:')) return;
        img.dataset.enhanced = '1';
        analyzeStoreImage(src).then(info => {
            const stage = img.closest('.carousel-slide') || img.parentElement;
            if (info.type === 'cutout') {
                if (stage) stage.classList.add('is-cutout');
            } else if (info.croppedUrl) {
                img.src = info.croppedUrl;
                if (stage) stage.classList.add('is-trimmed');
            }
        });
    });
}

// --- Init ---
updateCartUI();
renderRecentlyViewed();
initSearch();
loadProductPreviewLinks();
openProductFromUrl();

if(storePreview)document.querySelectorAll('a[href]').forEach(link=>{const url=new URL(link.href,location.href);if(url.origin===location.origin&&/\/shop(?:-[a-z]+)?\.html$/.test(url.pathname)){url.searchParams.set('preview','1');link.href=url.toString()}});
