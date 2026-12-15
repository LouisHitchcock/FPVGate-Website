/* FPVGate developer docs: copy buttons, markdown actions, scroll spy, search. */
(function () {
    'use strict';
    const body = document.body;

    async function copyText(text, button, doneLabel) {
        const label = button.textContent;
        try {
            await navigator.clipboard.writeText(text);
            button.textContent = doneLabel || 'Copied';
            button.classList.add('is-done');
        } catch {
            button.textContent = 'Copy failed';
        }
        setTimeout(() => { button.textContent = label; button.classList.remove('is-done'); }, 1600);
    }

    // Code block copy buttons
    document.querySelectorAll('.code-block').forEach(block => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'code-copy';
        button.textContent = 'Copy';
        button.addEventListener('click', () => copyText(block.querySelector('code').textContent, button));
        block.querySelector('.code-head').appendChild(button);
    });

    // Copy the whole page as markdown
    const mdButton = document.querySelector('[data-copy-md]');
    if (mdButton) mdButton.addEventListener('click', async () => {
        try {
            const response = await fetch(body.dataset.markdown, { cache: 'no-cache' });
            if (!response.ok) throw new Error(response.status);
            await copyText(await response.text(), mdButton, 'Markdown copied');
        } catch {
            mdButton.textContent = 'Copy failed';
        }
    });

    // Mobile sidebar
    const side = document.getElementById('dev-side');
    const menu = document.querySelector('[data-dev-menu]');
    function setMenu(open) {
        side.classList.toggle('is-open', open);
        menu.setAttribute('aria-expanded', String(open));
    }
    if (menu) menu.addEventListener('click', () => setMenu(!side.classList.contains('is-open')));
    side.addEventListener('click', event => { if (event.target.closest('a')) setMenu(false); });

    // Scroll spy for the sidebar sections and the "on this page" list
    const links = [...document.querySelectorAll('.dev-toc a, .dev-side-sections a')];
    const targets = [...new Set(links.map(a => a.getAttribute('href').slice(1)))]
        .map(id => document.getElementById(id)).filter(Boolean);
    if (targets.length && 'IntersectionObserver' in window) {
        const visible = new Set();
        const observer = new IntersectionObserver(entries => {
            entries.forEach(e => e.isIntersecting ? visible.add(e.target) : visible.delete(e.target));
            let current = targets[0];
            for (const t of targets) { if (t.getBoundingClientRect().top < 120) current = t; }
            links.forEach(a => a.classList.toggle('is-active', a.getAttribute('href') === '#' + current.id));
        }, { rootMargin: '-80px 0px -60% 0px' });
        targets.forEach(t => observer.observe(t));
    }

    // Search
    const overlay = document.getElementById('dev-search');
    const input = document.getElementById('dev-search-input');
    const results = document.getElementById('dev-search-results');
    let index = null, selected = 0, shown = [], lastFocus = null;

    async function loadIndex() {
        if (index) return index;
        try {
            const response = await fetch('developers/search-index.json');
            index = await response.json();
        } catch {
            index = [];
        }
        return index;
    }

    function score(entry, terms) {
        const title = entry.t.toLowerCase();
        const hay = (entry.t + ' ' + (entry.s || '') + ' ' + (entry.x || '') + ' ' + entry.d).toLowerCase();
        let total = 0;
        for (const term of terms) {
            if (!hay.includes(term)) return 0;
            total += title === term ? 40 : title.startsWith(term) ? 20 : title.includes(term) ? 10 : 2;
        }
        return total + (entry.k === 'route' ? 3 : entry.k === 'section' ? 2 : 0);
    }

    function escapeHtml(text) {
        return String(text).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    }

    function render() {
        const query = input.value.trim().toLowerCase();
        const terms = query.split(/\s+/).filter(Boolean);
        shown = !terms.length
            ? index.filter(e => e.k === 'section' && e.d === 'Quickstart').concat(index.filter(e => e.k === 'route')).slice(0, 12)
            : index.map(e => [score(e, terms), e]).filter(([s]) => s > 0).sort((a, b) => b[0] - a[0]).slice(0, 40).map(([, e]) => e);
        selected = 0;
        if (!shown.length) {
            results.innerHTML = '<li class="empty">No matches. Try a path like <code>/api/v1/race</code> or an event like <code>pass</code>.</li>';
            return;
        }
        results.innerHTML = shown.map((e, i) => {
            const tag = e.k === 'route'
                ? `<span class="method method-${e.m === '*' ? 'any' : e.m.toLowerCase()} r-kind">${escapeHtml(e.m)}</span>`
                : `<span class="r-tag r-kind">${e.k === 'section' ? 'Doc' : 'Field'}</span>`;
            const title = e.k === 'route' ? e.t.replace(/^\S+\s/, '') : e.t;
            const meta = [e.d, e.s, e.x].filter(Boolean).join(' · ');
            return `<li role="option"><a href="${escapeHtml(e.u)}" aria-selected="${i === 0}" data-i="${i}">${tag}<span class="r-title">${escapeHtml(title)}</span><span class="r-meta">${escapeHtml(meta)}</span></a></li>`;
        }).join('');
    }

    function select(i) {
        const items = results.querySelectorAll('a');
        if (!items.length) return;
        selected = (i + items.length) % items.length;
        items.forEach((a, n) => a.setAttribute('aria-selected', String(n === selected)));
        items[selected].scrollIntoView({ block: 'nearest' });
    }

    async function openSearch() {
        lastFocus = document.activeElement;
        overlay.hidden = false;
        input.value = '';
        input.focus();
        await loadIndex();
        render();
    }

    function closeSearch() {
        overlay.hidden = true;
        if (lastFocus) lastFocus.focus();
    }

    document.querySelector('[data-dev-search]').addEventListener('click', openSearch);
    overlay.addEventListener('click', event => {
        if (event.target === overlay) closeSearch();
        if (event.target.closest('a')) overlay.hidden = true;
    });
    input.addEventListener('input', render);
    input.addEventListener('keydown', event => {
        if (event.key === 'ArrowDown') { event.preventDefault(); select(selected + 1); }
        else if (event.key === 'ArrowUp') { event.preventDefault(); select(selected - 1); }
        else if (event.key === 'Enter') {
            const link = results.querySelectorAll('a')[selected];
            if (link) { overlay.hidden = true; location.href = link.href; }
        } else if (event.key === 'Escape') closeSearch();
    });
    document.addEventListener('keydown', event => {
        const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName) || document.activeElement.isContentEditable;
        if ((event.key === '/' && !typing) || (event.key.toLowerCase() === 'k' && (event.metaKey || event.ctrlKey))) {
            event.preventDefault();
            if (overlay.hidden) openSearch();
        } else if (event.key === 'Escape') {
            if (!overlay.hidden) closeSearch();
            else if (side.classList.contains('is-open')) setMenu(false);
        }
    });
})();
