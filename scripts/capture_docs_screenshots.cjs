#!/usr/bin/env node
/* Capture docs screenshots from a real FPVGate gate.

   Drives the gate's own web UI with Playwright, after putting the gate into a
   realistic demo state (named pilots, races run in real time with believable lap
   times). Captures use the firmware's default theme (oceanic), hide the footer
   version label so shots don't date, and mask network names.

   Usage (from fpvgate-website):
     node scripts/capture_docs_screenshots.cjs [--gate http://192.168.7.1] [--phase all|setup|race|shots|event|restore]
                                                [--backup <dir>] [--races 2]
                                                [--theme oceanic|lighter] [--suffix -light]

   Phases:
     setup    clears saved races and applies demo config (min lap, theme, names)
     race     runs real-time races and adds laps at realistic, randomised times
     shots    captures tabs, every Configuration group and phone views
     event    turns Event Mode on and captures the Event tab
     restore  restores config + Event document from --backup (races are not restored)

   Theme variants: the dark screenshots use the firmware's default oceanic theme.
   Run the same phase with --theme lighter --suffix -light to produce the light
   variants consumed by the docs generator. --suffix is appended to every filename.

   Always take a backup first (GET /config, /api/event, /races/download).
   Set PLAYWRIGHT_PATH if playwright is not resolvable from this repo. */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : true]);
    return acc;
}, []));
const GATE = (args.gate || 'http://192.168.7.1').replace(/\/$/, '');
const PHASE = args.phase || 'all';
const THEME = typeof args.theme === 'string' ? args.theme : '';
const SUFFIX = typeof args.suffix === 'string' ? args.suffix : '';
const OUT = path.resolve(__dirname, '..', 'images', 'docs', 'firmware');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const log = (...m) => console.log(new Date().toISOString().slice(11, 19), ...m);

// --- realistic data ----------------------------------------------------------

// Seeded PRNG so reruns produce comparable (not identical) races.
let seed = Number(args.seed || Date.now() % 100000);
function rand() { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }
function gauss() { let u = 0, v = 0; while (!u) u = rand(); while (!v) v = rand(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }

// Pilot pace (s) and consistency (sd, s). Club-level whoop/5" mix on a ~20 s track.
const PACE = [
    { base: 19.6, sd: 0.55 },
    { base: 20.4, sd: 0.75 },
    { base: 21.3, sd: 0.9 },
    { base: 22.8, sd: 1.2 },
];

function lapPlan(pilot, raceMs) {
    const p = PACE[pilot % PACE.length];
    const times = [];
    let t = 3800 + rand() * 1800; // holeshot: first gate crossing after the start
    times.push(t);
    while (true) {
        let lap = p.base + gauss() * p.sd;
        if (rand() < 0.12) lap += 2.5 + rand() * 4;        // clipped a gate / wide line
        t += Math.max(p.base - 1.2, lap) * 1000;
        if (t > raceMs - 400) break;
        times.push(t);
    }
    return times;
}

// --- gate API ----------------------------------------------------------------

async function api(method, route, body, form) {
    const opts = { method, headers: {} };
    if (form) {
        opts.body = new URLSearchParams(form).toString();
        opts.headers['Content-Type'] = 'application/x-www-form-urlencoded';
    } else if (body !== undefined) {
        opts.body = typeof body === 'string' ? body : JSON.stringify(body);
        opts.headers['Content-Type'] = 'application/json';
    }
    const res = await fetch(GATE + route, opts);
    const text = await res.text();
    if (!res.ok) throw new Error(`${method} ${route} -> ${res.status} ${text.slice(0, 200)}`);
    try { return JSON.parse(text); } catch { return text; }
}

async function setup() {
    log('clearing saved races');
    await api('POST', '/races/clear');
    const cfg = await api('GET', '/config');
    Object.assign(cfg, {
        theme: 'oceanic',      // firmware default
        minLap: 50,            // 5.0 s
        maxLaps: 0,
        name: 'Race Director', pilotCallsign: 'RD', pilotPhonetic: 'R D',
        eventMode: 0,          // an Event heat must be confirmed before the next start
    });
    log('applying demo config');
    await api('POST', '/config', cfg);
}

async function waitState(want, timeoutMs) {
    const end = Date.now() + timeoutMs;
    while (Date.now() < end) {
        const s = await api('GET', '/api/v1/race');
        if (want.includes(s.state)) return s;
        await sleep(250);
    }
    throw new Error(`race did not reach ${want} within ${timeoutMs} ms`);
}

async function runRace(onTick) {
    const state = await api('GET', '/api/v1/race');
    const raceMs = (state.timeLimitS || 120) * 1000;
    const active = state.slots.filter((_, i) => i < 4).map(s => s.slot);
    log(`starting race (${raceMs / 1000}s, slots ${active.join(',')})`);
    // Pass the wall clock like the UI does, or the race is saved as 1970.
    await api('POST', `/timer/start?timestamp=${Math.floor(Date.now() / 1000)}`);
    await waitState(['running'], 20000);
    const t0 = Date.now();
    const events = [];
    for (const slot of active) for (const at of lapPlan(slot, raceMs)) events.push({ slot, at });
    events.sort((a, b) => a.at - b.at);
    for (const e of events) {
        const wait = t0 + e.at - Date.now();
        if (wait > 0) await sleep(wait);
        if (onTick) await onTick(Date.now() - t0);
        try { await api('POST', `/api/c5/addLap?pilot=${e.slot}`, undefined, {}); }
        catch (err) { log('lap failed', e.slot, err.message); }
    }
    log('waiting for the heat timer to stop the race');
    await waitState(['finished', 'idle'], raceMs + 30000);
    await sleep(3000); // let the save complete
    log('race saved');
}

// --- browser -----------------------------------------------------------------

// Hide things that date a screenshot or leak a network.
const CAPTURE_CSS = `#footerVersion, #raceVoiceStatus, #voicePackStatus { visibility: hidden !important; }`;

async function applyTheme(page, theme) {
    if (!theme) return;
    await page.evaluate((t) => {
        document.documentElement.setAttribute('data-theme', t);
        try { localStorage.setItem('theme', t); } catch (e) { /* private mode */ }
        if (typeof window.updateThemeLogos === 'function') window.updateThemeLogos(t);
    }, theme);
    await page.waitForTimeout(300);
}

async function openUi(browser, viewport) {
    const ctx = await browser.newContext({ viewport: viewport || { width: 1440, height: 900 }, deviceScaleFactor: 2 });
    await ctx.addInitScript((theme) => { try { localStorage.setItem('theme', theme); } catch (e) {} }, THEME || 'oceanic');
    const page = await ctx.newPage();
    await page.goto(GATE + '/', { waitUntil: 'load', timeout: 30000 });
    await page.addStyleTag({ content: CAPTURE_CSS });
    await page.waitForTimeout(3000);
    await applyTheme(page, THEME);
    return { ctx, page };
}

async function maskNetwork(page) {
    await page.evaluate(() => {
        document.querySelectorAll('input').forEach(i => {
            const id = (i.id + ' ' + i.name).toLowerCase();
            if (/ssid/.test(id)) i.value = 'ClubField';
            if (/pwd|pass/.test(id)) i.value = 'racing1234';
        });
    });
}

// The gate's real Wi-Fi name also appears in status text, not just the input.
let REAL_SSID = null;
async function scrubText(page) {
    if (REAL_SSID === null) {
        try { REAL_SSID = (await api('GET', '/config')).ssid || ''; } catch (e) { REAL_SSID = ''; }
    }
    await page.evaluate((ssid) => {
        const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        while (w.nextNode()) {
            const n = w.currentNode;
            let t = n.textContent;
            if (ssid && t.includes(ssid)) t = t.split(ssid).join('ClubField');
            // Unit-specific identifiers: C5 factory serial and the gate's MAC-derived uid.
            t = t.replace(/C5MK-[0-9A-F]{8,}/g, 'C5MK-0123456789AB').replace(/\b[0-9a-f]{12}\b/g, '0123456789ab');
            if (t !== n.textContent) n.textContent = t;
        }
        document.querySelectorAll('input').forEach(i => { if (i.value === ssid) i.value = 'ClubField'; });
    }, REAL_SSID);
}

async function shot(page, id, opts = {}) {
    fs.mkdirSync(OUT, { recursive: true });
    await scrubText(page);
    const file = path.join(OUT, `${id}${opts.suffix === undefined ? SUFFIX : opts.suffix}.png`);
    if (opts.selector) {
        const el = page.locator(opts.selector).first();
        await el.scrollIntoViewIfNeeded();
        await el.screenshot({ path: file });
    } else {
        await page.screenshot({ path: file, fullPage: !!opts.fullPage });
    }
    log('captured', path.relative(process.cwd(), file));
}

async function captureShots(browser) {
    const originalCfg = await api('GET', '/config');
    const hadEventMode = !!originalCfg.eventMode;
    if (hadEventMode) { originalCfg.eventMode = 0; await api('POST', '/config', originalCfg); await sleep(2000); }
    try {
        // Desktop: tabs.
        const { ctx, page } = await openUi(browser);
        await shot(page, 'race-idle');
        await page.click('#nav-link-history'); await page.waitForTimeout(2500);
        await shot(page, 'history');
        await page.locator('#history').getByText(/^Heat \d|^Race \d/).first().click({ timeout: 5000 }).catch(e => log('history card click failed', e.message));
        await page.waitForTimeout(2500);
        await shot(page, 'history-race');
        await shot(page, 'history-race-full', { fullPage: true });
        await page.click('#nav-link-calib'); await page.waitForTimeout(6000); // let the RSSI chart fill
        await shot(page, 'calibration');
        await shot(page, 'calibration-full', { fullPage: true });

        // Configuration modal, one shot per group.
        await page.goto(GATE + '/', { waitUntil: 'load' }); await page.addStyleTag({ content: CAPTURE_CSS }); await page.waitForTimeout(2500);
        await applyTheme(page, THEME);
        await page.click('#nav-link-config'); await page.waitForTimeout(1500);
        const sections = await page.$$eval('.settings-nav-item', els => els.map(e => e.dataset.settingsSection));
        for (const sec of sections) {
            await page.click(`.settings-nav-item[data-settings-section="${sec}"]`);
            await page.waitForTimeout(sec === 'diagnostics' || sec === 'maintenance' ? 2500 : 800);
            await maskNetwork(page);
            await shot(page, `config-${sec}`, { selector: '#settingsModal .settings-modal-container' });
        }
        await ctx.close();

        // Phone.
        const m = await openUi(browser, { width: 390, height: 844 });
        await shot(m.page, 'mobile-race');
        await m.page.click('#nav-link-calib').catch(() => {}); await m.page.waitForTimeout(5000);
        await shot(m.page, 'mobile-calibration');
        await m.ctx.close();
    } finally {
        if (hadEventMode) {
            const cfg = await api('GET', '/config');
            cfg.eventMode = 1;
            await api('POST', '/config', cfg);
            await sleep(1500);
        }
    }
}

// Event tab: needs Event Mode on (the race phase runs with it off, because an
// Event heat must be confirmed before another race can start).
async function captureEvent(browser) {
    const cfg = await api('GET', '/config');
    if (!cfg.eventMode) { cfg.eventMode = 1; await api('POST', '/config', cfg); await sleep(2000); }
    const { ctx, page } = await openUi(browser);
    await page.click('#nav-link-event'); await page.waitForTimeout(2500);
    await shot(page, 'event');
    await shot(page, 'event-full', { fullPage: true });
    await page.click('#nav-link-race'); await page.waitForTimeout(1500);
    await shot(page, 'race-event-idle');
    await ctx.close();
}

async function restore(dir) {
    if (!dir) throw new Error('--backup <dir> is required for restore');
    const cfg = JSON.parse(fs.readFileSync(path.join(dir, 'config.json'), 'utf8'));
    log('restoring config');
    await api('POST', '/config', cfg);
    const ev = path.join(dir, 'event.json');
    if (fs.existsSync(ev)) {
        // An Event with an unconfirmed heat refuses a new document; that's reported, not fatal.
        try { await api('POST', '/api/event', fs.readFileSync(ev, 'utf8')); log('restored Event document'); }
        catch (e) { log('Event document not restored:', e.message); }
    }
    log('saved races were not restored (demo races remain; /races/upload can reload races.json)');
}

module.exports = { api, setup, runRace, openUi, shot, maskNetwork, lapPlan, log, sleep, GATE, OUT };

// --- main --------------------------------------------------------------------

if (require.main === module) {
    (async () => {
        const browser = await chromium.launch();
        try {
            if (PHASE === 'all' || PHASE === 'setup') await setup();
            if (PHASE === 'all' || PHASE === 'race') {
                const { page } = await openUi(browser);
                let midShot = false;
                await runRace(async (t) => {
                    if (!midShot && t > 70000) { midShot = true; await shot(page, 'race-live'); }
                });
                await page.waitForTimeout(2000);
                await shot(page, 'race-finished');
                await shot(page, 'race-finished-full', { fullPage: true });
            }
            if (PHASE === 'all' || PHASE === 'shots') await captureShots(browser);
            if (PHASE === 'all' || PHASE === 'event') await captureEvent(browser);
            if (PHASE === 'restore' || (PHASE === 'all' && args.backup)) await restore(args.backup);
        } finally {
            await browser.close();
        }
    })().catch(e => { console.error(e); process.exit(1); });
}
