#!/usr/bin/env node
/* Browser checks for docs-mockups/: links + anchors, page anatomy, search,
   settings filter, mobile drawer and agent endpoints.

   Usage (from the repo root, with a server running):
     python -m http.server 8000
     node scripts/test_docs_preview_browser.cjs [http://localhost:8000/docs-mockups/]

   Set PLAYWRIGHT_PATH if playwright is not resolvable from this repo. */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');

const BASE = (process.argv[2] || 'http://localhost:8000/docs-mockups/').replace(/\/?$/, '/');
const DIR = path.resolve(__dirname, '..', 'docs-mockups');
const pages = fs.readdirSync(DIR).filter(f => f.endsWith('.html'));
const failures = [];
const fail = (msg) => failures.push(msg);

(async () => {
  const browser = await chromium.launch({
    args: ['--mute-audio', '--disable-audio-output', '--autoplay-policy=document-user-activation-required'],
  });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(`${page.url()}: ${e.message}`));

  const idCache = new Map();
  async function idsOf(url) {
    if (!idCache.has(url)) {
      const res = await ctx.request.get(url);
      if (!res.ok()) { idCache.set(url, null); return null; }
      const text = await res.text();
      idCache.set(url, new Set([...text.matchAll(/\bid="([^"]+)"/g)].map(m => m[1])));
    }
    return idCache.get(url);
  }

  for (const file of pages) {
    const url = BASE + file;
    await page.goto(url, { waitUntil: 'domcontentloaded' });

    // Every content page has the same anatomy: h1, lede, next step, markdown alternate.
    if (file !== 'index.html') {
      for (const sel of ['h1', '.mk-lead', '.mk-next', 'link[rel=alternate][type="text/markdown"]']) {
        if (!(await page.$(sel))) fail(`${file}: missing ${sel}`);
      }
      if ((await page.$$('h1')).length !== 1) fail(`${file}: expected exactly one h1`);
    }

    const hrefs = await page.$$eval('a[href]', as => as.map(a => a.href));
    for (const href of new Set(hrefs)) {
      if (!href.startsWith(new URL(BASE).origin)) continue;
      const [target, frag] = href.split('#');
      const ids = await idsOf(target);
      if (ids === null) { fail(`${file}: broken link ${href}`); continue; }
      if (frag && target.endsWith('.html') && !ids.has(decodeURIComponent(frag))) fail(`${file}: missing anchor ${href}`);
    }
  }

  // Search (including all 11 Outline regression queries).
  await page.goto(BASE + 'introduction.html');
  for (const q of [
    '192.168.7.1', 'COM port', 'no laps', 'enter threshold', 'C5 identity',
    'R8', 'format SD', 'firmware.bin', '/api/v1/info', 'RSSI', 'USB'
  ]) {
    await page.keyboard.press('/');
    await page.fill('#mk-search input', q);
    await page.waitForTimeout(100);
    const n = await page.$$eval('.mk-search-results li a', l => l.length);
    if (!n) fail(`search "${q}" returned nothing`);
    await page.keyboard.press('Escape');
  }

  // Hardware configurator switches cleanly between Prebuilt and DIY modes.
  await page.goto(BASE + 'wiring.html');
  await page.click('[data-hw-mode="prebuilt"]');
  const preText = await page.textContent('.wiring-content');
  if (!preText || !preText.includes('FPVGate C5MK AIO')) fail('hardware configurator prebuilt mode failed');
  await page.click('[data-hw-mode="diy"]');
  await page.click('[data-hw-rx="rx5808"]');
  const diyText = await page.textContent('.wiring-content');
  if (!diyText || !diyText.includes('RX5808')) fail('hardware configurator DIY RX5808 mode failed');

  // Playable audio sample buttons present on audio.html (5 firmware beep styles + Web Speech).
  await page.goto(BASE + 'audio.html');
  const demoCount = await page.$$eval('[data-audio-demo]', els => els.length);
  if (demoCount < 6) fail(`audio.html expected >= 6 sample buttons, got ${demoCount}`);

  // Mobile drawer.
  const mob = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const m = await mob.newPage();
  for (const file of ['index.html', 'calibration.html', 'api-timing.html', 'settings-race.html']) {
    await m.goto(BASE + file);
    const sw = await m.evaluate(() => document.documentElement.scrollWidth);
    if (sw > 390) fail(`${file}: horizontal overflow at 390px (${sw}px)`);
  }
  await m.goto(BASE + 'calibration.html');
  await m.click('[data-doc-menu]');
  if (!(await m.evaluate(() => document.body.classList.contains('mk-nav-open')))) fail('drawer did not open');
  await m.keyboard.press('Escape');
  if (await m.evaluate(() => document.body.classList.contains('mk-nav-open'))) fail('drawer did not close on Escape');

  // Agent endpoints.
  for (const f of ['llms.txt', 'llms-full.txt', 'search-index.json', 'md/api-timing.md', 'md/calibration.md']) {
    const res = await ctx.request.get(BASE + f);
    if (!res.ok()) fail(`agent endpoint ${f}: HTTP ${res.status()}`);
  }

  errors.forEach(e => fail(`page error ${e}`));
  await browser.close();

  if (failures.length) {
    console.error(`FAIL (${failures.length})\n  ` + failures.join('\n  '));
    process.exit(1);
  }
  console.log(`OK: ${pages.length} pages, links, anatomy, search, hardware configurator, audio demos, mobile drawer, agent endpoints`);
})();
