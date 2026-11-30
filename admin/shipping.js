const shippingPageSize = 12;
const shippingStatusNames = {
    PRE_TRANSIT: 'Label created',
    TRANSIT: 'In transit',
    OUT_FOR_DELIVERY: 'Out for delivery',
    DELIVERED: 'Delivered',
    RETURNED: 'Returned',
    FAILURE: 'Delivery exception',
    UNKNOWN: 'Carrier status unknown'
};
let shippingOrders = [];
let shippingPage = 0;
let shippingRequest = 0;

const shippingElement = name => document.getElementById('shipping-' + name);

function latestCarrierEvent(events) {
    const time = event => Date.parse(event.status_date) || 0;
    return events.reduce((latest, event) => !latest || time(event) >= time(latest) ? event : latest, null);
}

function shippingRow(order, event, unavailable) {
    const row = document.createElement('tr');
    const orderCell = row.insertCell();
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'shipping-order-link';
    button.textContent = order.invoice_number || 'Order #' + order.id;
    button.addEventListener('click', () => openDetail(order.id));
    orderCell.append(button);
    row.insertCell().textContent = order.tracking_number;

    const statusCell = row.insertCell();
    const badge = document.createElement('span');
    badge.className = 'shipping-status-badge';
    const carrierStatus = String(event?.status || '').toUpperCase();
    const code = carrierStatus === 'TRANSIT' && event.substatus_code === 'out_for_delivery'
        ? 'OUT_FOR_DELIVERY'
        : carrierStatus;
    badge.dataset.status = code;
    badge.textContent = unavailable ? 'Tracking unavailable' :
        event ? (shippingStatusNames[code] || code.replaceAll('_', ' ').toLowerCase() || 'Carrier status unknown') :
        'Awaiting carrier update';
    statusCell.append(badge);

    const update = row.insertCell();
    if (!event) {
        update.textContent = '—';
        return row;
    }
    const when = Date.parse(event.status_date);
    update.textContent = Number.isFinite(when)
        ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(when)
        : 'Date unavailable';
    const details = [event.status_details, event.location_city, event.location_country].filter(Boolean).join(' · ');
    if (details) {
        const description = document.createElement('div');
        description.className = 'shipping-carrier-detail';
        description.textContent = details;
        update.append(description);
    }
    return row;
}

async function showShippingPage(page) {
    const request = ++shippingRequest;
    shippingPage = page;
    const rows = shippingOrders.slice(page * shippingPageSize, (page + 1) * shippingPageSize);
    const tbody = shippingElement('body');
    tbody.replaceChildren();
    shippingElement('table-wrap').hidden = rows.length === 0;
    shippingElement('pagination').hidden = shippingOrders.length <= shippingPageSize;
    shippingElement('previous').disabled = page === 0;
    shippingElement('next').disabled = (page + 1) * shippingPageSize >= shippingOrders.length;
    shippingElement('page').textContent = (page + 1) + ' of ' + Math.ceil(shippingOrders.length / shippingPageSize);
    shippingElement('status').textContent = rows.length ? 'Loading carrier updates…' : 'No tracked shipments in recent orders.';

    for (let i = 0; i < rows.length; i += 3) {
        const batch = await Promise.all(rows.slice(i, i + 3).map(async order => {
            try {
                const tracking = await storeApi('/api/orders/' + order.id + '/tracking');
                if (!Array.isArray(tracking.events)) throw new Error('No tracking response');
                const currentEvents = tracking.events.filter(event => !event.tracking_number ||
                    event.tracking_number === order.tracking_number);
                return shippingRow(order, latestCarrierEvent(currentEvents), false);
            } catch {
                return shippingRow(order, null, true);
            }
        }));
        if (request !== shippingRequest) return;
        tbody.append(...batch);
    }
    if (rows.length) shippingElement('status').textContent = shippingOrders.length + ' tracked shipments';
}

async function loadShipping() {
    const request = ++shippingRequest;
    shippingElement('table-wrap').hidden = true;
    shippingElement('pagination').hidden = true;
    shippingElement('status').textContent = 'Loading shipments…';
    try {
        const data = await storeApi('/api/orders?limit=50');
        if (request !== shippingRequest) return;
        if (!Array.isArray(data.orders)) throw new Error('No orders response');
        shippingOrders = data.orders.slice(0, 50).filter(order => order.tracking_number && Number.isSafeInteger(order.id));
        await showShippingPage(0);
    } catch {
        if (request === shippingRequest) shippingElement('status').textContent = 'Could not load shipments. Try Refresh.';
    }
}

shippingElement('refresh').addEventListener('click', loadShipping);
shippingElement('previous').addEventListener('click', () => showShippingPage(shippingPage - 1));
shippingElement('next').addEventListener('click', () => showShippingPage(shippingPage + 1));
