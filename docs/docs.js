/* FPVGate docs: copy buttons, tabs, scroll-spy, accessible mobile drawer,
   and firmware-accurate browser beep & speech demos. */
(function () {
    'use strict';

    // Copy buttons for generated .code-block and .mk-code blocks (skipped if data-no-copy).
    document.querySelectorAll('.doc-article .code-block, .mk-code').forEach(function (block) {
        if (block.hasAttribute('data-no-copy')) return;
        var head = block.querySelector('.code-head, .mk-code-head');
        if (!head || head.querySelector('.mk-copy')) return;
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'mk-copy';
        btn.textContent = 'Copy';
        btn.addEventListener('click', function () {
            var pre = block.querySelector('[data-pane]:not([hidden])') || block.querySelector('pre');
            navigator.clipboard.writeText(pre.innerText).then(function () {
                btn.textContent = 'Copied';
                btn.classList.add('is-done');
                setTimeout(function () { btn.textContent = 'Copy'; btn.classList.remove('is-done'); }, 1500);
            }).catch(function () {});
        });
        head.appendChild(btn);
    });

    // Language tabs.
    document.querySelectorAll('[data-tabs]').forEach(function (block) {
        block.querySelectorAll('.mk-code-tab').forEach(function (tab) {
            tab.addEventListener('click', function () {
                block.querySelectorAll('.mk-code-tab').forEach(function (t) { t.setAttribute('aria-selected', String(t === tab)); });
                block.querySelectorAll('[data-pane]').forEach(function (p) { p.hidden = p.dataset.pane !== tab.dataset.tab; });
            });
        });
    });

    // Scroll spy for "On this page".
    var links = [].slice.call(document.querySelectorAll('.mk-toc a, .mk-toc-mobile a'));
    var targets = links.map(function (a) { return document.getElementById(a.getAttribute('href').slice(1)); }).filter(Boolean);
    if (targets.length && 'IntersectionObserver' in window) {
        var obs = new IntersectionObserver(function () {
            var current = targets[0];
            targets.forEach(function (t) { if (t.getBoundingClientRect().top < 160) current = t; });
            links.forEach(function (a) { a.classList.toggle('is-active', a.getAttribute('href') === '#' + current.id); });
        }, { rootMargin: '-140px 0px -65% 0px' });
        targets.forEach(function (t) { obs.observe(t); });
    }

    // Accessible mobile docs sidebar drawer with focus trap and scroll restore.
    var side = document.getElementById('doc-side');
    var backdrop = document.querySelector('.mk-side-backdrop');
    var menuToggle = document.querySelector('[data-doc-menu]');
    var closeBtn = side ? side.querySelector('[data-doc-menu-close]') : null;
    var savedScrollY = 0;

    function sideFocusables() {
        if (!side) return [];
        return [].slice.call(side.querySelectorAll('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])'))
            .filter(function (el) { return el.offsetParent !== null; });
    }

    function setNav(open, restoreFocus) {
        if (!side) return;
        if (open) {
            savedScrollY = window.scrollY;
            side.classList.add('is-open');
            document.body.classList.add('mk-nav-open');
            if (menuToggle) menuToggle.setAttribute('aria-expanded', 'true');
            if (backdrop) backdrop.hidden = false;
            var activeLink = side.querySelector('a[aria-current="page"]');
            if (activeLink) activeLink.scrollIntoView({ block: 'center' });
            if (closeBtn) closeBtn.focus();
        } else {
            side.classList.remove('is-open');
            document.body.classList.remove('mk-nav-open');
            if (menuToggle) menuToggle.setAttribute('aria-expanded', 'false');
            if (backdrop) backdrop.hidden = true;
            window.scrollTo(0, savedScrollY);
            if (restoreFocus && menuToggle) {
                try { menuToggle.focus({ preventScroll: true }); } catch (_) { menuToggle.focus(); }
            }
        }
    }

    if (menuToggle && side) {
        menuToggle.addEventListener('click', function () {
            setNav(!side.classList.contains('is-open'), true);
        });
    }
    document.querySelectorAll('[data-doc-menu-close]').forEach(function (b) {
        b.addEventListener('click', function () { setNav(false, true); });
    });
    if (side) {
        side.addEventListener('click', function (e) {
            if (e.target.closest('a')) setNav(false, false);
        });
    }
    document.addEventListener('keydown', function (e) {
        if (!side || !side.classList.contains('is-open')) return;
        if (e.key === 'Escape') {
            e.preventDefault();
            setNav(false, true);
        } else if (e.key === 'Tab') {
            var els = sideFocusables();
            if (!els.length) return;
            var first = els[0], last = els[els.length - 1];
            if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
            else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
        }
    });
    window.addEventListener('resize', function () {
        if (window.innerWidth > 900 && side && side.classList.contains('is-open')) setNav(false, false);
    });

    // Exact firmware browserBeepPattern parity (FPVGate v1.9.1 data/script.js lines 3522-3534):
    // [durationMs, frequencyHz, oscillatorType, onsetDelayMs]
    var BEEP_PATTERNS = {
        classic: [[100, 330, 'square', 0]],
        soft: [[120, 660, 'sine', 0]],
        high: [[90, 1100, 'sine', 0]],
        low: [[140, 220, 'triangle', 0]],
        double: [[65, 660, 'sine', 0], [65, 880, 'sine', 110]]
    };

    var audioCtx = null;
    function playFirmwareBeep(style) {
        var pattern = BEEP_PATTERNS[style];
        if (!pattern) return;
        var AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        if (!audioCtx) audioCtx = new AC();
        if (audioCtx.state === 'suspended') audioCtx.resume();
        var now = audioCtx.currentTime;
        pattern.forEach(function (step) {
            var lenMs = step[0], hz = step[1], wave = step[2], delayMs = step[3];
            var osc = audioCtx.createOscillator();
            var gain = audioCtx.createGain();
            osc.type = wave;
            osc.frequency.setValueAtTime(hz, now + delayMs / 1000);
            gain.gain.setValueAtTime(wave === 'square' ? 0.12 : 0.22, now + delayMs / 1000);
            osc.connect(gain);
            gain.connect(audioCtx.destination);
            var start = now + delayMs / 1000;
            osc.start(start);
            osc.stop(start + lenMs / 1000);
        });
    }

    document.querySelectorAll('[data-audio-demo]').forEach(function (btn) {
        var kind = btn.getAttribute('data-audio-demo');
        if (kind === 'callout' && !('speechSynthesis' in window)) {
            btn.textContent = 'Unavailable in this browser';
            btn.disabled = true;
            return;
        }
        btn.addEventListener('click', function () {
            if (BEEP_PATTERNS[kind]) {
                playFirmwareBeep(kind);
                btn.textContent = 'Played';
                setTimeout(function () { btn.textContent = 'Play sample'; }, 700);
            } else if (kind === 'callout' && 'speechSynthesis' in window) {
                if (window.speechSynthesis.speaking) {
                    window.speechSynthesis.cancel();
                    btn.textContent = 'Play sample';
                    return;
                }
                var u = new SpeechSynthesisUtterance('R 1, Lap 5, 12 point 3 4');
                u.rate = 1.05;
                btn.textContent = 'Stop';
                u.onend = u.onerror = function () { btn.textContent = 'Play sample'; };
                window.speechSynthesis.speak(u);
            }
        });
    });
})();
