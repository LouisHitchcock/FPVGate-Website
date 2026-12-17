/* FPVGate docs search modal ("/" or Ctrl+K):
   Ranks exact endpoints/IPs/paths > titles > aliases > excerpts, preserves
   punctuation, traps keyboard focus inside the modal, announces result count,
   and restores focus to the opener on close. */
(function () {
    'use strict';
    var overlay = document.getElementById('mk-search');
    if (!overlay) return;
    var panel = overlay.querySelector('.mk-search-panel');
    var input = overlay.querySelector('input');
    var list = overlay.querySelector('.mk-search-results');
    var statusEl = overlay.querySelector('[data-search-status]');
    var closeBtn = overlay.querySelector('[data-search-close]');
    var selected = 0, shown = [], lastTrigger = null;

    function escapeHtml(text) {
        return String(text).replace(/[&<>"]/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
        });
    }

    var index;
    if (Array.isArray(window.MK_SEARCH)) {
        index = window.MK_SEARCH.slice();
    } else {
        index = [];
        document.querySelectorAll('.mk-prose h2[id], .mk-prose h3[id]').forEach(function (h) {
            index.push({
                t: h.textContent.replace(/#\s*$/, '').trim(),
                k: 'Section',
                d: document.title.split('|')[0].trim(),
                u: '#' + h.id
            });
        });
    }

    function stem(w) { return w.replace(/(ations?|ating|ated|ate|ing|ed|es|s)$/, ''); }

    function scoreEntry(e, q, terms) {
        var title = (e.t || '').toLowerCase();
        var desc = (e.d || '').toLowerCase();
        var kind = (e.k || '').toLowerCase();
        var aliases = (e.a || '').toLowerCase();
        var body = (e.b || '').toLowerCase();
        var all = title + ' ' + aliases + ' ' + desc + ' ' + kind + ' ' + body;
        var words = all.split(/[^a-z0-9/._:-]+/).filter(Boolean);

        var ok = terms.every(function (term) {
            if (all.indexOf(term) !== -1) return true;
            var st = stem(term);
            return words.some(function (w) {
                return w.indexOf(term) === 0 || (st.length >= 3 && stem(w).indexOf(st) === 0);
            });
        });
        if (!ok) return 0;

        var score = 1;
        if (title === q) score += 140;
        else if (aliases.split(/\s*,\s*/).indexOf(q) !== -1) score += 120;
        else if (title.indexOf(q) === 0) score += 90;
        else if (title.indexOf(q) !== -1) score += 65;
        if (aliases.indexOf(q) !== -1) score += 55;
        if (desc.indexOf(q) !== -1) score += 30;
        if (body.indexOf(q) !== -1) score += 15;
        terms.forEach(function (term) {
            if (title.indexOf(term) !== -1) score += 18;
            if (aliases.indexOf(term) !== -1) score += 14;
            if (desc.indexOf(term) !== -1) score += 6;
        });
        // Prefer user-facing pages slightly on ambiguous queries unless query starts with /api
        if (q.indexOf('/api') === 0 && kind === 'endpoint') score += 40;
        return score;
    }

    function render() {
        var q = input.value.trim().toLowerCase();
        var terms = q.split(/\s+/).filter(Boolean);
        if (!terms.length) {
            shown = index.slice(0, 10);
        } else {
            var ranked = [];
            for (var i = 0; i < index.length; i++) {
                var s = scoreEntry(index[i], q, terms);
                if (s > 0) ranked.push({ e: index[i], s: s, idx: i });
            }
            ranked.sort(function (a, b) { return (b.s - a.s) || (a.idx - b.idx); });
            shown = ranked.slice(0, 30).map(function (r) { return r.e; });
        }
        selected = 0;
        if (!shown.length) {
            list.innerHTML =
                '<li class="mk-search-empty">No matches for &ldquo;' + escapeHtml(input.value.trim()) + '&rdquo;. Try a common shortcut: ' +
                '<a href="troubleshooting.html">Troubleshooting</a> &middot; ' +
                '<a href="networking.html">Networking (192.168.7.1)</a> &middot; ' +
                '<a href="calibration.html">Calibration</a> &middot; ' +
                '<a href="api-timing.html">Timing API</a></li>';
            if (statusEl) statusEl.textContent = '0 results';
            return;
        }
        if (statusEl) statusEl.textContent = shown.length + (shown.length === 1 ? ' result' : ' results');
        list.innerHTML = shown.map(function (e, i) {
            return '<li><a href="' + escapeHtml(e.u) + '" class="' + (i === 0 ? 'is-active' : '') + '" data-i="' + i + '">' +
                '<span class="r-kind">' + escapeHtml(e.k || '') + '</span>' +
                '<span class="r-title">' + escapeHtml(e.t) + '</span>' +
                '<span class="r-meta">' + escapeHtml(e.d || '') + '</span></a></li>';
        }).join('');
    }

    function move(delta) {
        var items = list.querySelectorAll('a[data-i]');
        if (!items.length) return;
        selected = (selected + delta + items.length) % items.length;
        items.forEach(function (a, n) { a.classList.toggle('is-active', n === selected); });
        items[selected].scrollIntoView({ block: 'nearest' });
    }

    function getFocusable() {
        return [].slice.call(panel.querySelectorAll('input, button, a[href], [tabindex]:not([tabindex="-1"])'))
            .filter(function (el) { return !el.disabled && el.offsetParent !== null; });
    }

    function open(trigger) {
        lastTrigger = trigger || document.activeElement;
        overlay.hidden = false;
        input.value = '';
        render();
        input.focus();
    }

    function close() {
        input.blur();
        overlay.hidden = true;
        if (lastTrigger && lastTrigger !== document.body && typeof lastTrigger.focus === 'function') {
            lastTrigger.focus();
        }
        lastTrigger = null;
    }

    document.querySelectorAll('[data-search-open]').forEach(function (b) {
        b.addEventListener('click', function () { open(b); });
        b.addEventListener('keydown', function (e) {
            if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(b); }
        });
    });
    if (closeBtn) closeBtn.addEventListener('click', close);

    document.addEventListener('keydown', function (e) {
        var el = document.activeElement;
        var typing = el && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable);
        if ((e.key === '/' && !typing) || (e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey))) {
            e.preventDefault();
            if (overlay.hidden) open(el); else close();
            return;
        }
        if (overlay.hidden) return;
        if (e.key === 'Escape') {
            e.preventDefault();
            close();
        } else if (e.key === 'Tab') {
            var focusables = getFocusable();
            if (!focusables.length) return;
            var first = focusables[0], last = focusables[focusables.length - 1];
            if (e.shiftKey && document.activeElement === first) {
                e.preventDefault(); last.focus();
            } else if (!e.shiftKey && document.activeElement === last) {
                e.preventDefault(); first.focus();
            }
        }
    });

    overlay.addEventListener('click', function (e) { if (e.target === overlay) close(); });
    list.addEventListener('click', function (e) { if (e.target.closest('a')) close(); });
    input.addEventListener('input', render);
    input.addEventListener('keydown', function (e) {
        if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
        else if (e.key === 'Enter') {
            var link = list.querySelectorAll('a[data-i]')[selected];
            if (link) { overlay.hidden = true; location.href = link.getAttribute('href'); }
        }
    });
})();
