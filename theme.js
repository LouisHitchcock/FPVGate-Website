/**
 * Theme, motion accessibility (WCAG 2.2.2), and navigation behaviour.
 *
 * The initial theme is applied by a small inline snippet in each page's
 * <head> so there is no flash of the wrong palette before this file loads.
 * This script handles the theme toggle, the site-wide Reduce Motion control,
 * hover-replay for the logo blades when motion is allowed, and the mobile menu.
 */
(function () {
    'use strict';

    var THEME_KEY = 'fpvgate-theme';
    var MOTION_KEY = 'fpvgate-motion';
    var reducedMotionQuery = typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;
    var staticLogoPromise = null;

    function currentTheme() {
        return document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
    }

    function applyTheme(theme) {
        document.documentElement.setAttribute('data-theme', theme);
        document.querySelectorAll('[data-theme-toggle]').forEach(function (btn) {
            btn.setAttribute('aria-label', theme === 'light' ? 'Switch to dark theme' : 'Switch to light theme');
            btn.setAttribute('aria-pressed', theme === 'light' ? 'true' : 'false');
        });
    }

    function readSavedMotion() {
        try {
            var saved = localStorage.getItem(MOTION_KEY);
            if (saved === 'reduced' || saved === 'full') return saved;
        } catch (e) { /* private mode */ }
        return null;
    }

    function currentMotion() {
        var attr = document.documentElement.getAttribute('data-motion');
        if (attr === 'reduced' || attr === 'full') return attr;
        var saved = readSavedMotion();
        if (saved) return saved;
        return reducedMotionQuery && reducedMotionQuery.matches ? 'reduced' : 'full';
    }

    function swapLogoImages(reduced) {
        document.querySelectorAll('img[src*="LogoAnimated.svg"], img[src*="LogoStatic.svg"], img[data-animated-src]').forEach(function (img) {
            var currentSrc = img.getAttribute('src') || '';
            if (!img.dataset.animatedSrc && currentSrc.indexOf('LogoAnimated.svg') !== -1) {
                img.dataset.animatedSrc = currentSrc;
            }
            var animatedSrc = img.dataset.animatedSrc || currentSrc.replace('LogoStatic.svg', 'LogoAnimated.svg');
            var staticSrc = animatedSrc.replace('LogoAnimated.svg', 'LogoStatic.svg');
            var target = reduced ? staticSrc : animatedSrc;
            if (currentSrc !== target) img.setAttribute('src', target);
        });
        if (reduced) {
            document.querySelectorAll('.fpvgate-blades.is-spinning').forEach(function (blades) {
                blades.classList.remove('is-spinning');
            });
        }
    }

    function syncMotionButtons(reduced) {
        document.querySelectorAll('[data-motion-toggle]').forEach(function (btn) {
            var label = reduced ? 'Resume animations (currently reduced)' : 'Pause animations (reduce motion)';
            btn.setAttribute('aria-pressed', reduced ? 'true' : 'false');
            btn.setAttribute('aria-label', label);
            btn.setAttribute('title', reduced ? 'Motion reduced — click to allow animations' : 'Reduce motion / stop animations');
            if (btn.classList.contains('footer-motion-toggle')) {
                btn.textContent = reduced ? 'Motion: Reduced' : 'Reduce motion';
            }
        });
    }

    function applyMotion(motion) {
        var reduced = motion === 'reduced';
        document.documentElement.setAttribute('data-motion', reduced ? 'reduced' : 'full');
        swapLogoImages(reduced);
        syncMotionButtons(reduced);
    }

    function injectNavMotionToggle() {
        document.querySelectorAll('.nav-actions').forEach(function (actions) {
            if (actions.querySelector('[data-motion-toggle]')) return;
            var btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'motion-toggle';
            btn.setAttribute('data-motion-toggle', '');
            btn.setAttribute('aria-pressed', 'false');
            btn.innerHTML =
                '<svg class="icon-motion-pause" viewBox="0 0 24 24" aria-hidden="true">' +
                '<rect x="6" y="5" width="4" height="14" rx="1"></rect>' +
                '<rect x="14" y="5" width="4" height="14" rx="1"></rect>' +
                '</svg>' +
                '<svg class="icon-motion-play" viewBox="0 0 24 24" aria-hidden="true">' +
                '<polygon points="7,5 19,12 7,19"></polygon>' +
                '</svg>';
            var themeBtn = actions.querySelector('[data-theme-toggle]');
            if (themeBtn) actions.insertBefore(btn, themeBtn);
            else actions.prepend(btn);
        });
    }

    function loadStaticLogoTemplate(src) {
        if (staticLogoPromise) return staticLogoPromise;
        var url = (src || 'images/LogoStatic.svg').replace('LogoAnimated.svg', 'LogoStatic.svg');
        staticLogoPromise = fetch(url)
            .then(function (r) { if (!r.ok) throw new Error('Logo fetch failed'); return r.text(); })
            .then(function (svgText) {
                var doc = new DOMParser().parseFromString(svgText, 'image/svg+xml');
                var svg = doc.querySelector('svg');
                if (!svg || doc.querySelector('parsererror')) throw new Error('Invalid logo SVG');
                return svg;
            })
            .catch(function () {
                staticLogoPromise = null;
                return null;
            });
        return staticLogoPromise;
    }

    function triggerBladeSpin(svg) {
        if (currentMotion() === 'reduced') return;
        var blades = svg.querySelector('.fpvgate-blades');
        if (!blades || blades.classList.contains('is-spinning')) return;
        blades.classList.add('is-spinning');
        blades.addEventListener('animationend', function onEnd() {
            blades.classList.remove('is-spinning');
            blades.removeEventListener('animationend', onEnd);
        });
    }

    function bindLogoHoverSpin() {
        var logos = document.querySelectorAll('img.nav-logo, img.hero-logo, img.distributor-mark');
        logos.forEach(function (img) {
            var src = img.getAttribute('src') || '';
            if (src.indexOf('LogoAnimated.svg') === -1 && src.indexOf('LogoStatic.svg') === -1) return;
            var trigger = img.closest('a') || img;
            var currentEl = img;
            var inlining = false;

            trigger.addEventListener('mouseenter', function () {
                if (currentMotion() === 'reduced' || inlining) return;
                if (currentEl.tagName.toLowerCase() === 'svg') {
                    triggerBladeSpin(currentEl);
                    return;
                }
                inlining = true;
                loadStaticLogoTemplate(currentEl.dataset.animatedSrc || currentEl.getAttribute('src')).then(function (template) {
                    inlining = false;
                    if (!template || !currentEl.parentNode || currentMotion() === 'reduced') return;
                    var clone = template.cloneNode(true);
                    clone.removeAttribute('id');
                    clone.setAttribute('class', (currentEl.className ? currentEl.className + ' ' : '') + 'fpvgate-logo-inline');
                    var alt = currentEl.getAttribute('alt');
                    if (alt) {
                        clone.setAttribute('role', 'img');
                        clone.setAttribute('aria-label', alt);
                    } else {
                        clone.setAttribute('aria-hidden', 'true');
                    }
                    if (currentEl.getAttribute('width')) clone.setAttribute('width', currentEl.getAttribute('width'));
                    if (currentEl.getAttribute('height')) clone.setAttribute('height', currentEl.getAttribute('height'));
                    // Make clipPath IDs unique per inline SVG instance so multiple logos on one page never clash
                    var uid = 'fpvgate-clip-' + Math.random().toString(36).slice(2, 9);
                    var clip = clone.querySelector('clipPath');
                    var clipped = clone.querySelector('[clip-path]');
                    if (clip && clipped) {
                        clip.setAttribute('id', uid);
                        clipped.setAttribute('clip-path', "url('#" + uid + "')");
                    }
                    currentEl.parentNode.replaceChild(clone, currentEl);
                    currentEl = clone;
                    // Force reflow before starting spin so CSS animation always triggers cleanly
                    void clone.getBoundingClientRect();
                    triggerBladeSpin(clone);
                });
            });
        });
    }

    // Apply saved/OS motion preference immediately so LogoAnimated.svg stops as early as possible
    applyMotion(currentMotion());

    function init() {
        applyTheme(currentTheme());
        injectNavMotionToggle();
        applyMotion(currentMotion());
        bindLogoHoverSpin();

        document.querySelectorAll('[data-theme-toggle]').forEach(function (btn) {
            btn.addEventListener('click', function () {
                var next = currentTheme() === 'light' ? 'dark' : 'light';
                applyTheme(next);
                try { localStorage.setItem(THEME_KEY, next); } catch (e) { /* private mode */ }
            });
        });

        document.querySelectorAll('[data-motion-toggle]').forEach(function (btn) {
            btn.addEventListener('click', function () {
                var next = currentMotion() === 'reduced' ? 'full' : 'reduced';
                applyMotion(next);
                try { localStorage.setItem(MOTION_KEY, next); } catch (e) { /* private mode */ }
            });
        });

        if (reducedMotionQuery && typeof reducedMotionQuery.addEventListener === 'function') {
            reducedMotionQuery.addEventListener('change', function (e) {
                if (!readSavedMotion()) applyMotion(e.matches ? 'reduced' : 'full');
            });
        }

        // Mobile menu
        document.querySelectorAll('[data-nav-toggle]').forEach(function (btn) {
            var links = document.querySelector('.nav-links');
            if (!links) return;
            btn.addEventListener('click', function () {
                var open = btn.classList.toggle('active');
                links.classList.toggle('nav-open', open);
                btn.setAttribute('aria-expanded', open ? 'true' : 'false');
            });
        });

        // Mark the current page in the nav
        var here = location.pathname.split('/').pop() || 'index.html';
        document.querySelectorAll('.nav-links a').forEach(function (a) {
            if (a.getAttribute('href') === here) a.setAttribute('aria-current', 'page');
        });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
