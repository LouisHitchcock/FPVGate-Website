(() => {
    const page = '/admin/ui-preview';
    if (!location.pathname.startsWith(page)) return;

    const orders = [
        { id: 1042, invoice_number: 'FPVG-1042', tracking_number: 'DEMO-1042', customer_name: 'Alex Morgan', status: 'shipped', created_at: '2026-11-29T12:00:00Z', total: 92, items: [] },
        { id: 1041, invoice_number: 'FPVG-1041', tracking_number: 'DEMO-1041', customer_name: 'Robin Ellis', status: 'completed', created_at: '2026-11-28T12:00:00Z', total: 48, items: [] },
        { id: 1040, invoice_number: 'FPVG-1040', tracking_number: 'DEMO-1040', customer_name: 'Jamie Chen', status: 'label_created', created_at: '2026-11-27T12:00:00Z', total: 74, items: [] }
    ];
    const tracking = {
        1042: [{ status: 'TRANSIT', substatus_code: 'out_for_delivery', status_date: '2026-11-30T10:20:00Z', location_city: 'Bristol', location_country: 'GB' }],
        1041: [{ status: 'DELIVERED', status_date: '2026-11-29T14:15:00Z', status_details: 'Delivered to recipient', location_city: 'Leeds', location_country: 'GB' }],
        1040: []
    };
    const realFetch = window.fetch.bind(window);
    window.fetch = (input, options) => {
        const url = new URL(input instanceof Request ? input.url : input, location.href);
        if (!url.hostname.endsWith('.workers.dev') && url.origin !== location.origin) return realFetch(input, options);
        const method = (options?.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
        if (method !== 'GET') return Promise.resolve(Response.json({ error: 'This preview is read-only' }, { status: 403 }));
        const path = url.pathname;
        const order = path.match(/^\/api\/orders\/(\d+)(?:\/(\w+))?$/);
        if (path === '/stats/detailed') return Promise.resolve(Response.json({ success_rate: {successes: 240, failures: 10, rate: '96.00%'} }));
        if (path === '/stats/c5') return Promise.resolve(Response.json({
            days: Number(url.searchParams.get('days')), total_events: 84, unique_users: 35, flash_started: 42,
            connection_cancelled: 0, generated_at: new Date().toISOString(),
            success_rate: {successes: 39, failures: 3, rate: '92.86%'},
            recent_activity: [], board_stats: [], version_stats: [], flash_events: [], users_by_recency: [],
            country_stats: [], common_errors: [], rows: []
        }));
        if (path === '/api/tickets') {
            const category = url.searchParams.get('type');
            const totals = category === 'distributor' ? {new: 2, open: 1, resolved: 7} : {new: 5, open: 3, waiting: 2, resolved: 24};
            const counts = Object.entries(totals).map(([status, count]) => ({status, count}));
            return Promise.resolve(Response.json({counts, tickets: [], total: 0}));
        }
        if (path === '/auth/verify') return Promise.resolve(Response.json({ email: 'Read-only demo' }));
        if (path === '/api/orders') return Promise.resolve(Response.json({ orders, counts: [{status:'shipped',count:1},{status:'completed',count:1},{status:'label_created',count:1}] }));
        if (order) {
            const [, id, subpath] = order;
            const data = subpath === 'tracking' ? {events:tracking[id] || []}
                : subpath === 'return' ? {return:null}
                : subpath ? {[subpath]: []}
                : orders.find(item => item.id === Number(id)) || {error:'Order not found'};
            return Promise.resolve(Response.json(data));
        }
        return Promise.resolve(Response.json({products:[], tickets:[], emails:[], users:[]}));
    };

    // Prevent controls from initiating real navigation through the sign-in button.
    document.addEventListener('DOMContentLoaded', () => {
        document.querySelector('#auth-overlay button')?.remove();
        document.getElementById('sign-out-btn')?.removeAttribute('onclick');
        document.getElementById('sign-out-btn')?.setAttribute('hidden', '');
    });
})();
