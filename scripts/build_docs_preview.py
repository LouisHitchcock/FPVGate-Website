#!/usr/bin/env python3
"""Build docs/ - full-scale FPVGate documentation portal split into focused topics.

The user guide is split from docs.html into intent-based topics (some sections are
merged, settings is split by its four Config-menu groups, event mode is split from
the node editor). The developer docs are split by resource/section from the same
markdown renderer as the live pages.

Usage:
    python scripts/build_docs_preview.py
"""
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import quote
import html
import json
import re
import shutil
import sys

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'docs'
sys.path.insert(0, str(Path(__file__).parent))
import build_developer_docs as bdd  # noqa: E402

SITE = 'https://fpvgate.xyz'
GITHUB = 'https://github.com/LouisHitchcock/FPVGate'
ASSET = '20261216d'
PREVIEW_VERSION = 'v1.9.1-rc.2'
C5_VERSION = 'v1.3.1'


# --- helpers ------------------------------------------------------------------

def strip_tags(text):
    return html.unescape(re.sub(r'<[^>]+>', '', text)).strip()


def heading_text(text):
    return re.sub(r'\s*#\s*$', '', strip_tags(text)).strip()


def slug(text):
    text = strip_tags(text).lower()
    text = re.sub(r'[^\w\- ]', '', text)
    return re.sub(r'\s+', '-', text).strip('-')


def normalize_headings(body):
    """Promote body headings if top-level heading is h3/h4 so pages never jump H1 -> H3+."""
    levels = [int(m.group(1)) for m in re.finditer(r'<h([2-6])\b', body)]
    if not levels:
        return body
    top = min(levels)
    if top <= 2:
        # Also fix any isolated leading h3/h4 that appears BEFORE the first h2.
        first = levels[0]
        if first > 2:
            # Find first h2 position; promote headings before it only if none are h2
            pass
        return body
    shift = top - 2

    def repl(m):
        slash, lvl, rest = m.group(1), int(m.group(2)), m.group(3)
        new_lvl = max(2, lvl - shift)
        return f'<{slash}h{new_lvl}{rest}>'

    return re.sub(r'<(/?)h([2-6])([^>]*)>', repl, body)


def add_heading_ids(body, reserved=None):
    used = set(reserved or ())
    used.update(re.findall(r'\bid="([^"]+)"', body))

    def repl(m):
        tag, attrs, inner = m.group(1), m.group(2), m.group(3)
        if re.search(r'\bid=', attrs):
            return m.group(0)
        base = slug(inner) or 'section'
        sid, n = base, 1
        while sid in used:
            sid = f'{base}-{n}'
            n += 1
        used.add(sid)
        return f'<{tag} id="{sid}"{attrs}>{inner}</{tag}>'
    return re.sub(r'<(h[234])([^>]*)>(.*?)</\1>', repl, body, flags=re.S)


def dedupe_ids(body, reserved=None):
    """Ensure every id="..." in body is unique and never collides with reserved (e.g. hero_id)."""
    seen = set(reserved or ())

    def repl(m):
        ident = m.group(1)
        if ident not in seen:
            seen.add(ident)
            return m.group(0)
        n = 1
        while f'{ident}-{n}' in seen:
            n += 1
        new_id = f'{ident}-{n}'
        seen.add(new_id)
        return f'id="{new_id}"'

    return re.sub(r'\bid="([^"]+)"', repl, body)


def collect_headings(body, levels='23'):
    return [(int(m.group(1)), m.group(2), heading_text(m.group(3)))
            for m in re.finditer(rf'<h([{levels}])\s+id="([^"]+)"[^>]*>(.*?)</h\1>', body, re.S)]


def strip_leading_h2(body):
    return re.sub(r'^\s*<h2[^>]*>.*?</h2>\s*', '', body, count=1, flags=re.S)


def article_body(page_html):
    m = re.search(r'<article class="dev-content">(.*?)</article>', page_html, re.S)
    return m.group(1).strip()


def hero_from(page_html):
    m = re.search(r'<section class="docs-hero">.*?<h1[^>]*>(.*?)</h1>\s*<p class="subtitle">(.*?)</p>', page_html, re.S)
    return (strip_tags(m.group(1)), strip_tags(m.group(2))) if m else ('FPVGate docs', '')


def split_h2(body):
    parts = re.split(r'(?=<h2 id=")', body)
    segments = []
    for p in parts[1:]:
        m = re.match(r'<h2 id="([^"]+)">(.*?)</h2>', p, re.S)
        if not m:
            continue
        segments.append({'id': m.group(1), 'title': heading_text(m.group(2)), 'html': p})
    return segments


def routes_from(body, page_file, page_label):
    out = []
    for m in re.finditer(
            r'<tr\s+id="([^"]+)"\s+class="route">\s*<td><span class="method[^"]*">([^<]+)</span></td>'
            r'\s*<td>(.*?)</td>\s*<td>(.*?)</td>', body, re.S):
        method = m.group(2).strip()
        path = strip_tags(m.group(3))
        desc = strip_tags(m.group(4))[:180]
        # Extract bare endpoint path(s) for exact alias matching (e.g. /api/v1/info)
        paths = re.findall(r'/[\w/{}.?-]+', path)
        aliases = ', '.join(dict.fromkeys(paths + [f'{method} {p}' for p in paths]))
        out.append({
            't': f'{method} {path}',
            'k': 'Endpoint',
            'd': page_label,
            'u': f'{page_file}#{m.group(1)}',
            'a': aliases,
            'b': desc,
        })
    return out


def matches(title, prefixes):
    return any(title.startswith(p) for p in prefixes)


def plain_excerpt(html_fragment, limit=320):
    text = re.sub(r'<(script|style|svg)\b.*?</\1>', ' ', html_fragment, flags=re.S)
    text = strip_tags(text)
    text = re.sub(r'\s+', ' ', text).strip()
    return text[:limit]


# --- HTML -> Markdown (for docs.html-sourced topics) -------------------------

class _Markdown(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.out, self.skip, self.list_stack, self.href = [], 0, [], None

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag in ('svg', 'button'):
            self.skip += 1
            return
        if self.skip:
            return
        if tag in ('h1', 'h2', 'h3', 'h4', 'h5', 'h6'):
            self.out.append('\n\n' + '#' * int(tag[1]) + ' ')
        elif tag == 'p':
            self.out.append('\n\n')
        elif tag in ('ul', 'ol'):
            self.list_stack.append({'type': tag, 'n': 0})
            self.out.append('\n')
        elif tag == 'li':
            if self.list_stack:
                top = self.list_stack[-1]
                top['n'] += 1
                marker = f"{top['n']}. " if top['type'] == 'ol' else '- '
                self.out.append('\n' + '  ' * (len(self.list_stack) - 1) + marker)
            else:
                self.out.append('\n- ')
        elif tag in ('strong', 'b'):
            self.out.append('**')
        elif tag in ('em', 'i'):
            self.out.append('*')
        elif tag == 'code':
            self.out.append('`')
        elif tag == 'a':
            self.href = attrs.get('href', '')
            self.out.append('[')
        elif tag == 'img':
            self.out.append(f"\n\n![{attrs.get('alt', '')}]({attrs.get('src', '')})\n\n")
        elif tag == 'br':
            self.out.append('\n')
        elif tag == 'blockquote':
            self.out.append('\n\n> ')
        elif tag == 'figcaption':
            self.out.append('\n\n*')
        elif tag == 'summary':
            self.out.append('\n\n**')
        elif tag in ('div', 'section', 'article', 'header', 'footer', 'details', 'figure'):
            self.out.append('\n')
        elif tag == 'hr':
            self.out.append('\n\n---\n\n')

    def handle_endtag(self, tag):
        if tag in ('svg', 'button'):
            self.skip = max(0, self.skip - 1)
            return
        if self.skip:
            return
        if tag in ('h1', 'h2', 'h3', 'h4', 'h5', 'h6'):
            self.out.append('\n')
        elif tag == 'p':
            self.out.append('\n')
        elif tag in ('ul', 'ol'):
            if self.list_stack:
                self.list_stack.pop()
            self.out.append('\n')
        elif tag in ('strong', 'b'):
            self.out.append('**')
        elif tag in ('em', 'i'):
            self.out.append('*')
        elif tag == 'code':
            self.out.append('`')
        elif tag == 'a':
            self.out.append(f']({self.href})')
            self.href = None
        elif tag == 'figcaption':
            self.out.append('*\n')
        elif tag == 'summary':
            self.out.append('**')
        elif tag in ('details', 'figure'):
            self.out.append('\n')

    def handle_data(self, data):
        if not self.skip:
            self.out.append(re.sub(r'\s+', ' ', data))

    def markdown(self):
        text = ''.join(self.out)
        text = re.sub(r'[ \t]+\n', '\n', text)
        text = re.sub(r'\n{3,}', '\n\n', text)
        return text.strip() + '\n'


def html_to_md(fragment):
    # Cleanly convert screenshots/figures: keep only ONE image variant and separate caption cleanly.
    figures = []

    def stash_figure(m):
        inner = m.group(1)
        # Drop secondary light variant anchor so Markdown only lists one image per figure
        inner = re.sub(r'<a\s+class="mk-shot-light"[^>]*>.*?</a>', '', inner, flags=re.S)
        img = re.search(r'<img\b[^>]*>', inner)
        cap = re.search(r'<figcaption>(.*?)</figcaption>', inner, flags=re.S)
        src = re.search(r'src="([^"]+)"', img.group(0)) if img else None
        alt = re.search(r'alt="([^"]*)"', img.group(0)) if img else None
        parts = []
        if src:
            parts.append(f"![{html.unescape(alt.group(1)) if alt else ''}]({src.group(1)})")
        if cap:
            parts.append(f"*{strip_tags(cap.group(1))}*")
        figures.append('\n\n'.join(parts))
        return f'\n\n@@FIG{len(figures) - 1}@@\n\n'

    fragment = re.sub(r'<figure\b[^>]*>(.*?)</figure>', stash_figure, fragment, flags=re.S)

    # Convert .steps-list to ordinary Markdown ordered list (instead of isolated digits + H4s).
    steps_blocks = []

    def stash_steps(m):
        items = re.findall(r'<div class="step-content">(.*?)</div>\s*</div>', m.group(1), flags=re.S)
        lines = []
        for idx, item in enumerate(items, 1):
            h = re.search(r'<h[34][^>]*>(.*?)</h[34]>', item, flags=re.S)
            rest = re.sub(r'<h[34][^>]*>.*?</h[34]>', '', item, count=1, flags=re.S)
            title = strip_tags(h.group(1)) if h else f'Step {idx}'
            body_md = _Markdown()
            body_md.feed(rest)
            body_txt = re.sub(r'\s*\n+\s*', ' ', body_md.markdown()).strip()
            lines.append(f'{idx}. **{title}:** {body_txt}' if body_txt else f'{idx}. **{title}**')
        steps_blocks.append('\n'.join(lines))
        return f'\n\n@@STEPS{len(steps_blocks) - 1}@@\n\n'

    fragment = re.sub(r'<div class="steps-list">(.*?)</div>\s*(?=<p|<h|<div|<section|$)', stash_steps, fragment, flags=re.S)

    # Convert audio demo cards into a clean bulleted spec list (no dead "Play sample" buttons).
    audio_blocks = []

    def stash_audio(m):
        cards = re.findall(r'<div class="audio-demo-card">(.*?)</div>', m.group(1), flags=re.S)
        lines = []
        for c in cards:
            st = re.search(r'<strong>(.*?)</strong>', c, flags=re.S)
            sp = re.search(r'<span>(.*?)</span>', c, flags=re.S)
            if st:
                label = strip_tags(st.group(1))
                desc = strip_tags(sp.group(1)) if sp else ''
                lines.append(f'- **{label}:** {desc}' if desc else f'- **{label}**')
        audio_blocks.append('\n'.join(lines))
        return f'\n\n@@AUDIO{len(audio_blocks) - 1}@@\n\n'

    fragment = re.sub(r'<div class="audio-demo-grid"[^>]*>(.*?)</div>\s*(?=<[a-z]|$)', stash_audio, fragment, flags=re.S)

    pres = []

    def stash_pre(m):
        lang = re.search(r'language-([\w-]+)', m.group(1) + m.group(2))
        code = html.unescape(re.sub(r'<[^>]+>', '', m.group(2))).strip('\n')
        pres.append(f"```{lang.group(1) if lang else ''}\n{code}\n```")
        return f'\n\n@@PRE{len(pres) - 1}@@\n\n'

    fragment = re.sub(r'<pre([^>]*)>(.*?)</pre>', stash_pre, fragment, flags=re.S)

    tables = []

    def stash_table(m):
        rows = re.findall(r'<tr[^>]*>(.*?)</tr>', m.group(1), re.S)
        md_rows = []
        for r in rows:
            cells = re.findall(r'<t[hd][^>]*>(.*?)</t[hd]>', r, re.S)
            md_rows.append([re.sub(r'\s+', ' ', strip_tags(c)).replace('|', '\\|') for c in cells])
        if not md_rows:
            tables.append('')
        else:
            width = max(len(r) for r in md_rows)
            md_rows = [r + [''] * (width - len(r)) for r in md_rows]
            lines = ['| ' + ' | '.join(md_rows[0]) + ' |', '| ' + ' | '.join(['---'] * width) + ' |']
            lines += ['| ' + ' | '.join(r) + ' |' for r in md_rows[1:]]
            tables.append('\n'.join(lines))
        return f'\n\n@@TABLE{len(tables) - 1}@@\n\n'

    fragment = re.sub(r'<table[^>]*>(.*?)</table>', stash_table, fragment, flags=re.S)
    fragment = re.sub(r'<(script|style)\b.*?</\1>', '', fragment, flags=re.S)
    conv = _Markdown()
    conv.feed(fragment)
    text = conv.markdown()
    for i, block in enumerate(figures):
        text = text.replace(f'@@FIG{i}@@', block)
    for i, block in enumerate(steps_blocks):
        text = text.replace(f'@@STEPS{i}@@', block)
    for i, block in enumerate(audio_blocks):
        text = text.replace(f'@@AUDIO{i}@@', block)
    for i, block in enumerate(pres):
        text = text.replace(f'@@PRE{i}@@', block)
    for i, block in enumerate(tables):
        text = text.replace(f'@@TABLE{i}@@', block)
    text = re.sub(r'\n{3,}', '\n\n', text)
    return text.strip() + '\n'


# --- source content -----------------------------------------------------------

DOCS_HTML = (ROOT / 'docs.html').read_text(encoding='utf-8')
DOCS_MAIN = re.search(r'<main class="docs-main">(.*?)</main>', DOCS_HTML, re.S).group(1)
SECTIONS = {}
for m in re.finditer(r'<section\s+id="([^"]+)"[^>]*class="doc-section"[^>]*>(.*?)</section>', DOCS_MAIN, re.S):
    SECTIONS[m.group(1)] = m.group(2).strip()

OUTPUTS = bdd.build()
API_SEGS = split_h2(article_body(OUTPUTS[ROOT / 'api-reference.html']))
DEV_SEGS = split_h2(article_body(OUTPUTS[ROOT / 'development-guide.html']))
QUICK_BODY = article_body(OUTPUTS[ROOT / 'developers.html'])
QUICK_HERO, QUICK_SUMMARY = hero_from(OUTPUTS[ROOT / 'developers.html'])
API_MD = (ROOT / 'developers' / 'api-reference.md').read_text(encoding='utf-8-sig')
DEV_MD = (ROOT / 'developers' / 'development-guide.md').read_text(encoding='utf-8-sig')
QUICK_MD = (ROOT / 'developers' / 'quickstart.md').read_text(encoding='utf-8-sig')

ANCHOR_PAGE = {
    'getting-started': 'introduction.html', 'prebuilt': 'official-hardware.html',
    'hardware': 'wiring.html', 'print-files': 'wiring.html', 'flashing': 'flashing.html',
    'networking': 'networking.html', 'sdcard': 'sdcard.html', 'settings': 'settings.html',
    'calibration': 'calibration.html', 'practice': 'practice.html', 'voice-playback': 'audio.html',
    'racing': 'practice.html', 'event-mode': 'event-mode.html', 'c5-multipilot': 'multi-pilot.html',
    'multipilot': 'multi-pilot.html', 'integrations': 'integrations.html',
    'troubleshooting': 'troubleshooting.html', 'node-editor': 'node-editor.html',
}

# --- page specs ---------------------------------------------------------------

USER_SPECS = [
    dict(key='introduction', file='introduction.html', nav='Introduction', group='Start here',
         hero='What is FPVGate?', summary='How FPVGate times laps from your 5.8 GHz VTX signal, and whether to take the prebuilt or DIY path.',
         sections=['getting-started'], strip=True),
    dict(key='official-hardware', file='official-hardware.html', nav='Official hardware', group='Start here',
         hero='Official hardware', summary='Compare C5MK AIO and Novacore AIO, identify ports, and record your first timed lap.',
         sections=['prebuilt'], strip=True),
    dict(key='wiring', file='wiring.html', nav='Wiring & 3D prints', group='Build & flash',
         hero='Wiring & 3D printed parts', summary='Interactive board wiring configurator with verified pin maps, battery divider sizing and printable enclosures.',
         sections=['hardware', 'print-files'], strip=False),
    dict(key='flashing', file='flashing.html', nav='Flash firmware', group='Build & flash',
         hero='Flash firmware', summary='Update a working gate, install on a blank board, or recover a gate that will not boot.',
         sections=['flashing'], strip=True),
    dict(key='sdcard', file='sdcard.html', nav='SD card', group='Build & flash',
         hero='Prepare the SD card', summary='Format a FAT32 microSD card, lay out voice packs cleanly and recover from stalled saves.',
         sections=['sdcard'], strip=True),
    dict(key='networking', file='networking.html', nav='Networking', group='Build & flash',
         hero='Networking', summary='Connect over Wi-Fi hotspot (192.168.4.1), USB (192.168.7.1), router Wi-Fi or Waveshare Ethernet (192.168.8.1).',
         sections=['networking'], strip=True),
    dict(key='settings', file='settings.html', nav='Settings overview', group='Configure & race',
         hero='Settings reference', summary='Navigate the four Configuration groups and understand where each setting is stored.',
         custom='settings-overview'),
    dict(key='settings-race', file='settings-race.html', nav='Race setup', group='Configure & race',
         hero='Race setup', summary='Lap and heat limits, pilots and channels, IMD6 presets, audio summary and saved tracks.',
         custom='settings-group', settings_group='Race setup'),
    dict(key='settings-device', file='settings-device.html', nav='Device', group='Configure & race',
         hero='Device settings', summary='Receiver selection, Novacore filtering, battery monitoring safety, connections, ELRS and LEDs.',
         custom='settings-group', settings_group='Device'),
    dict(key='settings-interface', file='settings-interface.html', nav='Interface', group='Configure & race',
         hero='Interface settings', summary='Event and Practice workflow toggles, all four Event Director layouts, themes and OBS overlays.',
         custom='settings-group', settings_group='Interface'),
    dict(key='settings-maintenance', file='settings-maintenance.html', nav='Maintenance', group='Configure & race',
         hero='Maintenance settings', summary='Receiver Tuning waterfall, firmware updates, backup coverage and Diagnostics.',
         custom='settings-group', settings_group='Maintenance'),
    dict(key='calibration', file='calibration.html', nav='Calibration', group='Configure & race',
         hero='Calibration & timing', summary='Calibrate RX5808, Novacore and C5MK gates, understand crossing detection and fix laps with Visual Marshal.',
         sections=['calibration'], strip=True),
    dict(key='practice', file='practice.html', nav='Practice & race history', group='Configure & race',
         hero='Practice mode & race history', summary='Gate 1 timing, Practice Mode 63-lap window, live false-lap discard and Race History exports.',
         sections=['practice'], strip=True),
    dict(key='audio', file='audio.html', nav='Voice & audio', group='Configure & race',
         hero='Voice playback & audio', summary='Firmware-accurate beep samples, spoken callouts, Muted behaviour and offline voice packs.',
         sections=['voice-playback'], strip=True),
    dict(key='event-mode', file='event-mode.html', nav='Event mode', group='Configure & race',
         hero='Event mode', summary='Complete 12-pilot club night walkthrough covering Guided, Club, Node Editor and Custom layouts.',
         custom='event-setup'),
    dict(key='node-editor', file='node-editor.html', nav='Node editor', group='Configure & race',
         hero='Event mode node editor', summary='Visual multi-stage event builder: 12-pilot A/B-Main walkthrough, all 15 node types, drafts and seeding.',
         custom='node-editor'),
    dict(key='multi-pilot', file='multi-pilot.html', nav='Multi-pilot & multi-timer', group='Configure & race',
         hero='Multi-pilot & multi-timer', summary='Choose between one 8-pilot C5MK gate and linked RX5808/Novacore timers on a shared LAN.',
         sections=['c5-multipilot', 'multipilot'], strip=False),
    dict(key='troubleshooting', file='troubleshooting.html', nav='Troubleshooting', group='Reference',
         hero='Troubleshooting & FAQ', summary='Symptom decision table for connection, SD card, C5 link, lap counting, audio and update problems.',
         sections=['troubleshooting'], strip=True),
    dict(key='integrations', file='integrations.html', nav='Integrations & API', group='Reference',
         hero='Integrations & APIs', summary='Connect RotorHazard, OBS overlays, ELRS radios and custom timing software to FPVGate.',
         sections=['integrations'], strip=True),
]

API_SPECS = [
    dict(key='api-overview', file='api-overview.html', nav='API overview', hero='API overview',
         summary='Base URLs, route map, error response shapes and build-flag behaviour.',
         prefixes=['Conventions', 'Route map', '13. Static files', 'Appendix A', 'Appendix B'], drop=False),
    dict(key='api-timing', file='api-timing.html', nav='Timing API v1', hero='Timing API v1',
         summary='Discovery, gate identity, pass replay, slot tuning, race state and results.',
         prefixes=['1. Timing API'], drop=True),
    dict(key='api-streams', file='api-streams.html', nav='Streams & events', hero='Streams & events',
         summary='WebSocket API, SSE streams, sampled RSSI and S3-side spectrum scan.',
         prefixes=['2. WebSocket', '12. Legacy SSE'], drop=False),
    dict(key='api-race', file='api-race.html', nav='Race control', hero='Race control',
         summary='C5 race snapshot, start/stop, live lap editing, recalculation and C5 link monitor.',
         prefixes=['3. Live race'], drop=True),
    dict(key='api-history', file='api-history.html', nav='History & events', hero='Race history & Event Director',
         summary='Saved races, uploads, Event Director document revisions and binary RSSI traces.',
         prefixes=['5. Race history'], drop=True),
    dict(key='api-config', file='api-config.html', nav='Configuration routes', hero='Configuration, system & storage',
         summary='Tracks, configuration fields, ELRS, system info, logs, storage and self-test.',
         prefixes=['6. Tracks', '7. Configuration', '8. Logs'], drop=False),
    dict(key='api-devices', file='api-devices.html', nav='LEDs & calibration routes', hero='LEDs, buzzer & calibration',
         summary='WS2812 LED control, buzzer volume, calibration samples and LED controller webhooks.',
         prefixes=['9. LEDs', '10. LED controllers'], drop=False),
    dict(key='api-firmware', file='api-firmware.html', nav='Firmware & OTA API', hero='Firmware releases & OTA updates',
         summary='Hosted S3 & C5MK Firmware Releases API (api.fpvgate.xyz), esptool offsets and on-device OTA.',
         prefixes=['14. Firmware'], drop=True),
    dict(key='api-legacy', file='api-legacy.html', nav='Legacy endpoints', hero='Legacy endpoints',
         summary='Legacy timer control, RotorHazard bridge and GET /api/rh/passes replay.',
         prefixes=['4. Legacy timer', '11. Legacy pass'], drop=False),
]

DEV_SPECS = [
    dict(key='dev-setup', file='dev-setup.html', nav='Setup & build', hero='Set up & build',
         summary='Install PlatformIO, build firmware and LittleFS images, and upload safely.',
         prefixes=['Development Setup', 'Building from Source'], drop=False),
    dict(key='dev-structure', file='dev-structure.html', nav='Project structure', hero='Project structure',
         summary='Repository entry points, firmware modules, web assets, targets and tests.',
         prefixes=['Project Structure'], drop=True),
    dict(key='dev-firmware', file='dev-firmware.html', nav='Firmware', hero='Firmware development',
         summary='Task layout, verified route example, debugging macros and target monitor baud rates.',
         prefixes=['Firmware Development'], drop=True),
    dict(key='dev-web', file='dev-web.html', nav='Web UI', hero='Web interface development',
         summary='Editing data/, LittleFS gzip staging, C5 lap arrays, themes and i18n locale keys.',
         prefixes=['Web Interface Development'], drop=True),
    dict(key='dev-testing', file='dev-testing.html', nav='Testing', hero='Testing',
         summary='Verified Jest, Python, native C++, Playwright and live Timing API test matrix.',
         prefixes=['Testing'], drop=True),
    dict(key='dev-contributing', file='dev-contributing.html', nav='Contributing', hero='Contributing & releases',
         summary='Patch workflow, lib/VERSION/version.h, package_release.py and CI release gates.',
         prefixes=['Contributing', 'Release Process'], drop=False),
    dict(key='dev-troubleshooting', file='dev-troubleshooting.html', nav='Build troubleshooting', hero='Build troubleshooting',
         summary='Diagnose PlatformIO package, compiler, linker, LittleFS, USB and boot errors.',
         prefixes=['Troubleshooting Build Issues'], drop=False),
]

EVERYONE, PREBUILT, DIY, DEVS = 'Everyone', 'Official hardware', 'DIY builds', 'Developers'

PAGE_META = {
    'introduction': dict(
        lede='Have a built gate? Connect it. Building one? Choose the board and receiver.',
        who=[EVERYONE], need='A 5.8 GHz quad and a phone, tablet or laptop'),
    'official-hardware': dict(
        lede='Compare C5MK AIO and Novacore AIO, identify ports and record your first timed lap.',
        who=[PREBUILT], need='Your gate, a USB-C data cable and a phone or laptop'),
    'wiring': dict(
        lede='Choose your S3 host board and receiver to see verified pins, battery divider sizing and build targets.',
        who=[DIY, PREBUILT]),
    'flashing': dict(
        lede='Update a working gate over Wi-Fi/USB, install on a blank board, or recover a gate that will not boot.',
        who=[DIY, PREBUILT], need='Desktop Chrome or Edge for USB flashing and a USB data cable'),
    'sdcard': dict(
        lede='Format a 4-32 GB microSD card as FAT32, install voice packs and recover from stalled saves.',
        who=[DIY], need='A 4-32 GB microSDHC card (Class 10 / U1 or better)'),
    'networking': dict(
        lede='Open the gate web app over Wi-Fi hotspot, USB networking, router Wi-Fi or wired Ethernet.',
        who=[EVERYONE], need='A powered gate'),
    'settings': dict(
        lede='Find any Configuration screen and see whether it saves on the gate, in ELRS NVS or in your browser.',
        who=[EVERYONE]),
    'settings-race': dict(
        lede='Configure lap and time limits, pilot channels, IMD6 presets and saved tracks.',
        who=[EVERYONE], need='Configuration open on the gate'),
    'settings-device': dict(
        lede='Configure receiver mode, Novacore filtering, battery monitoring, Wi-Fi/Ethernet, ELRS and LEDs.',
        who=[EVERYONE], need='Configuration open on the gate'),
    'settings-interface': dict(
        lede='Switch Event and Practice workflows, choose an Event Director layout, set themes and copy OBS URLs.',
        who=[EVERYONE], need='Configuration open on the gate'),
    'settings-maintenance': dict(
        lede='Inspect the live Receiver Tuning waterfall, update firmware, understand backup limits and run Diagnostics.',
        who=[EVERYONE], need='Configuration open on the gate'),
    'calibration': dict(
        lede='Set Enter and Exit thresholds so every real pass counts once, and fix bad passes with Visual Marshal.',
        who=[EVERYONE], need='Gate in position and a quad powered at race VTX power'),
    'practice': dict(
        lede='Understand Gate 1 timing, run open Practice Mode sessions, discard false laps live and export history.',
        who=[EVERYONE]),
    'audio': dict(
        lede='Preview firmware-accurate beep styles, configure spoken lap callouts and cache voice packs for offline use.',
        who=[EVERYONE]),
    'event-mode': dict(
        lede='Run a 12-pilot club night from roster entry and qualifying heats to finals and exported standings.',
        who=[EVERYONE], need='An ESP32-C5 gate with Event Mode enabled'),
    'node-editor': dict(
        lede='Wire multi-stage events visually: 12-pilot A/B-Main walkthrough, all 15 node types, drafts and seeding.',
        who=[EVERYONE], need='Event Mode enabled and experience set to Node Editor'),
    'multi-pilot': dict(
        lede='Choose between one 8-pilot C5MK gate and linked single-pilot RX5808/Novacore timers on a LAN.',
        who=[EVERYONE]),
    'troubleshooting': dict(
        lede='Diagnose connection, SD card, C5 link, lap counting, audio and firmware update problems.',
        who=[EVERYONE]),
    'integrations': dict(
        lede='Connect RotorHazard, OBS overlays and ExpressLRS radios, or build a Timing API v1 client.',
        who=[EVERYONE, DEVS]),
    'quickstart': dict(
        lede='Connect to a v1.9.1 gate, stream passes over WebSocket, replay after disconnects and fetch results.',
        who=[DEVS], need='A v1.9.1 gate on your network and curl, JavaScript or Python'),
}

HEADING_RENAME = {
    'Event Mode Node Editor': 'How the editor works',
    'Event mode node editor': 'How the editor works',
    'Contribution Workflow': 'Contribution workflow',
    'Code Style Guidelines': 'Code style',
    'Documentation Standards': 'Documentation standards',
    'Release Process': 'Release process',
    'Version Numbering': 'Version numbering',
    'Creating a Release': 'Creating a release',
    'Development Setup': 'Development setup',
    'Building from Source': 'Build from source',
    'Project Structure': 'Project structure',
    'Firmware Development': 'Firmware development',
    'Web Interface Development': 'Web interface development',
    'Troubleshooting Build Issues': 'Build issues',
}


def rename_headings(body):
    def repl(m):
        tag, attrs, inner = m.group(1), m.group(2), m.group(3)
        anchor = ''
        am = re.search(r'\s*<a class="heading-anchor".*?</a>\s*$', inner, re.S)
        if am:
            anchor, inner = am.group(0), inner[:am.start()]
        text = inner.strip()
        text = HEADING_RENAME.get(text, text)
        text = re.sub(r'^(?:\d+(?:\.\d+)*\.?|Appendix [A-Z]\.)\s+', '', text)
        return f'<{tag}{attrs}>{text}{anchor}</{tag}>'
    return re.sub(r'<(h[1-4])([^>]*)>(.*?)</\1>', repl, body, flags=re.S)


GROUP_ORDER = [
    ('Start here', ['introduction', 'official-hardware']),
    ('Build & flash', ['wiring', 'flashing', 'sdcard', 'networking']),
    ('Configure & race', ['settings', 'settings-race', 'settings-device', 'settings-interface',
                          'settings-maintenance', 'calibration', 'practice', 'audio',
                          'event-mode', 'node-editor', 'multi-pilot']),
    ('Reference', ['troubleshooting', 'integrations']),
    ('Developers', ['quickstart', 'api-overview', 'api-timing', 'api-streams', 'api-race',
                    'api-history', 'api-config', 'api-devices', 'api-firmware', 'api-legacy',
                    'dev-setup', 'dev-structure', 'dev-firmware', 'dev-web',
                    'dev-testing', 'dev-contributing', 'dev-troubleshooting']),
]


# --- page bodies --------------------------------------------------------------

def doc_body(spec, hero_id):
    ids = spec['sections']
    parts = []
    for sid in ids:
        body = SECTIONS[sid]
        if spec['strip'] and len(ids) == 1:
            body = strip_leading_h2(body)
        parts.append(body)
    body = '\n'.join(parts)
    body = normalize_headings(body)
    body = rename_headings(add_heading_ids(body, reserved={hero_id}))
    body = dedupe_ids(body, reserved={hero_id})
    heads = collect_headings(body)
    if not heads:
        heads = collect_headings(body, '234')
    return body, heads


def settings_details():
    grouped = {}
    for d in re.findall(r'<details\b.*?</details>', SECTIONS['settings'], re.S):
        g = re.search(r'<span class="dv-group">(.*?)</span>', d)
        name = strip_tags(g.group(1)) if g else 'Other'
        grouped.setdefault(name, []).append(re.sub(r'<span class="dv-group">.*?</span>', '', d))
    return grouped


SETTINGS_GROUPS = settings_details()


def custom_body(spec, hero_id):
    if spec['custom'] == 'settings-overview':
        intro_end = SECTIONS['settings'].find('<div class="dv-acc"')
        intro_html = strip_leading_h2(SECTIONS['settings'][:intro_end] if intro_end > 0 else '')
        cards = []
        for s in SETTINGS_SPECS:
            items = SETTINGS_GROUPS.get(s['settings_group'], [])
            tabs = []
            for d in items:
                m = re.search(r'<summary>\s*(.*?)</summary>', d, re.S)
                if m:
                    tabs.append(f'<li>{strip_tags(m.group(1))}</li>')
            cards.append(
                f'<div class="dv-card"><h3><a href="{s["file"]}">{html.escape(s["hero"])}</a></h3>'
                f'<p>{html.escape(s["summary"])}</p><ul>{"".join(tabs)}</ul></div>'
            )
        body = (
            '<h2>Where settings live</h2>'
            + intro_html
            + '<h2>Configuration groups</h2>'
            + f'<div class="dv-cards">{"".join(cards)}</div>'
        )
        body = dedupe_ids(add_heading_ids(body, reserved={hero_id}), reserved={hero_id})
        return body, collect_headings(body)
    if spec['custom'] == 'settings-group':
        items = SETTINGS_GROUPS.get(spec['settings_group'], [])
        sections = []
        for d in items:
            m = re.search(r'<summary>(.*?)</summary>(.*)</details>', d, re.S)
            inner = re.sub(r'<(/?)h4([^>]*)>', r'<\1h3\2>', m.group(2))
            sections.append(f'<section class="mk-setting-group"><h2>{m.group(1).strip()}</h2>{inner}</section>')
        body = '<div id="settingsAccordion">' + ''.join(sections) + '</div>'
        body = dedupe_ids(add_heading_ids(body, reserved={hero_id}), reserved={hero_id})
        return body, collect_headings(body)
    if spec['custom'] == 'event-setup':
        body = SECTIONS['event-mode']
        idx = body.find('<div id="node-editor">')
        body = strip_leading_h2(body[:idx] if idx > 0 else body)
        body = normalize_headings(body)
        body = rename_headings(add_heading_ids(body, reserved={hero_id}))
        body = dedupe_ids(body, reserved={hero_id})
        return body, collect_headings(body)
    if spec['custom'] == 'node-editor':
        body = SECTIONS['event-mode']
        idx = body.find('<div id="node-editor">')
        raw = body[idx:] if idx > 0 else ''
        # Remove outer <div id="node-editor"> wrapper and promote headings cleanly
        raw = re.sub(r'^<div id="node-editor">\s*', '', raw)
        raw = re.sub(r'</div>\s*$', '', raw)
        raw = normalize_headings(raw)
        # Replace leading duplicate H2 ("Event mode node editor") with "How the editor works"
        raw = re.sub(r'^\s*<h2[^>]*>.*?</h2>', '<h2 id="how-the-editor-works">How the editor works</h2>', raw, count=1, flags=re.S)
        body = rename_headings(add_heading_ids(raw, reserved={hero_id}))
        body = dedupe_ids(body, reserved={hero_id})
        heads = collect_headings(body)
        return body, heads
    return '', []


SETTINGS_SPECS = [s for s in USER_SPECS if s.get('custom') == 'settings-group']


def split_page(spec, segments):
    assigned = [s for s in segments if matches(s['title'], spec['prefixes'])]
    hero_id = slug(spec['hero'])
    if not assigned:
        body_html = ''
    elif spec['drop'] and len(assigned) == 1:
        seg = assigned[0]
        hero_id = seg['id']
        body_html = strip_leading_h2(seg['html'])
    else:
        body_html = ''.join(s['html'] for s in assigned)
    body = normalize_headings(body_html)
    body = rename_headings(add_heading_ids(body, reserved={hero_id}))
    body = dedupe_ids(body, reserved={hero_id})
    heads = collect_headings(body)
    if not heads:
        heads = collect_headings(body, '234')
    return body, heads, hero_id


# --- shared chrome ------------------------------------------------------------

SIDE_SUBHEADS = {'api-overview': 'API reference', 'dev-setup': 'Development guide'}


def sidebar(page):
    parts = []
    for group, keys in GROUP_ORDER:
        parts.append(f'<div class="mk-side-group"><p class="mk-side-title">{html.escape(group)}</p><ul>')
        for key in keys:
            p = PAGE_BY_KEY[key]
            if key in SIDE_SUBHEADS:
                parts.append(f'<li class="mk-side-sub">{SIDE_SUBHEADS[key]}</li>')
            aria = ' aria-current="page"' if p['key'] == page['key'] else ''
            parts.append(f'<li><a href="{p["file"]}"{aria}>{html.escape(p["nav"])}</a></li>')
        parts.append('</ul></div>')
    parts.append(
        '<div class="mk-side-group"><p class="mk-side-title">Tools &amp; exports</p><ul>'
        '<li><a href="llms.txt">llms.txt</a></li>'
        '<li><a href="llms-full.txt">llms-full.txt</a></li>'
        f'<li><a href="md/{page["file"].replace(".html", ".md")}">This page (.md)</a></li>'
        '</ul></div>')
    parts.append(
        '<div class="mk-side-group"><p class="mk-side-title">Elsewhere</p><ul>'
        f'<li><a href="{GITHUB}" target="_blank" rel="noopener">Firmware on GitHub &#8599;</a></li>'
        '<li><a href="https://github.com/LouisHitchcock/fpvgate-rh-plugin" target="_blank" rel="noopener">RotorHazard plugin &#8599;</a></li>'
        '<li><a href="../docs.html">Stable single-page docs</a></li>'
        '</ul></div>')
    return ''.join(parts)


def toc(page, mobile=False):
    items = [(l, i, t) for l, i, t in page['headings'] if l in (2, 3)]
    if len(items) < 2:
        return ''
    if not any(l == 2 for l, _, _ in items):
        items = [(2, i, t) for _, i, t in items]
    links = ''.join(f'<li class="lvl{l}"><a href="#{i}">{html.escape(t)}</a></li>' for l, i, t in items)
    if mobile:
        return f'<details class="mk-toc-mobile"><summary>On this page</summary><ul>{links}</ul></details>'
    return f'<aside class="mk-toc" aria-label="On this page"><p class="mk-side-title">On this page</p><ul>{links}</ul></aside>'


def meta_for(page):
    meta = PAGE_META.get(page['key'])
    if meta:
        return meta
    return dict(who=[DEVS])


def glance(page):
    meta = meta_for(page)
    items = []
    if meta.get('who') and meta['who'] != [DEVS]:
        items.append(('Audience', ', '.join(meta['who'])))
    if meta.get('need'):
        items.append(('Before you start', meta['need']))
    if not items:
        return ''
    cells = ''.join(f'<div><dt>{k}</dt><dd>{html.escape(v)}</dd></div>' for k, v in items)
    return f'<dl class="mk-glance">{cells}</dl>'


def next_steps(page):
    i = ORDERED.index(page)
    cards = []
    if i > 0:
        prev_p = ORDERED[i - 1]
        cards.append(f'<a class="mk-next-card is-prev" href="{prev_p["file"]}"><span>&larr; Previous</span>'
                     f'<strong>{html.escape(prev_p["nav"])}</strong><em>{html.escape(meta_for(prev_p).get("lede", prev_p["summary"]))}</em></a>')
    if i < len(ORDERED) - 1:
        next_p = ORDERED[i + 1]
        cards.append(f'<a class="mk-next-card is-next" href="{next_p["file"]}"><span>Next &rarr;</span>'
                     f'<strong>{html.escape(next_p["nav"])}</strong><em>{html.escape(meta_for(next_p).get("lede", next_p["summary"]))}</em></a>')
    return f'<nav class="mk-next" aria-label="Previous and next article"><div class="mk-next-grid">{"".join(cards)}</div></nav>'


def pager(page):
    i = ORDERED.index(page)
    out = []
    if i > 0:
        p = ORDERED[i - 1]
        out.append(f'<a class="prev" href="{p["file"]}">&larr; {html.escape(p["nav"])}</a>')
    if i < len(ORDERED) - 1:
        n = ORDERED[i + 1]
        out.append(f'<a class="next" href="{n["file"]}">{html.escape(n["nav"])} &rarr;</a>')
    return f'<nav class="mk-pager" aria-label="Previous and next page">{"".join(out)}</nav>'


def search_overlay():
    return (
        '<div class="mk-search-overlay" id="mk-search" hidden>'
        '<div class="mk-search-panel" role="dialog" aria-modal="true" aria-label="Search documentation">'
        '<div class="mk-search-head">'
        '<input type="search" placeholder="Search guides, IPs, settings, symptoms and endpoints" autocomplete="off" spellcheck="false" aria-label="Search documentation">'
        '<button type="button" class="mk-search-close" data-search-close aria-label="Close search">Close</button>'
        '</div>'
        '<ul class="mk-search-results"></ul>'
        '<p class="mk-search-foot"><kbd>&uarr;</kbd><kbd>&darr;</kbd> move &middot; <kbd>Enter</kbd> open &middot; <kbd>Esc</kbd> close'
        '<span class="mk-search-status" data-search-status role="status" aria-live="polite"></span></p>'
        '</div></div>'
    )


def subnav(page):
    return f'''<div class="mk-subnav">
<div class="mk-subnav-inner">
<button class="mk-menu-btn" type="button" data-doc-menu aria-controls="doc-side" aria-expanded="false">
<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg><span>Guides</span>
</button>
<nav class="mk-crumbs" aria-label="Breadcrumb">
<a href="index.html">Docs</a><span class="sep">/</span>
<a class="crumb-mid" href="index.html">{html.escape(page['group'])}</a><span class="sep crumb-mid">/</span>
<span class="here" aria-current="page">{html.escape(page['nav'])}</span>
</nav>
<div class="mk-subnav-tools">
<button class="mk-search-trigger" type="button" data-search-open aria-label="Search documentation">
<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
<span>Search docs</span><kbd>/</kbd></button>
<span class="mk-version-badge" title="Documentation for FPVGate {PREVIEW_VERSION} and C5MK {C5_VERSION}">{PREVIEW_VERSION}</span>
</div>
</div>
</div>'''


def nav():
    return (rootify(bdd.nav_html())
            .replace('href="../docs.html"', 'href="index.html"')
            .replace('href="../docs/"', 'href="index.html"'))


def rootify(text):
    def resolve(url):
        if re.match(r'^(https?:|mailto:|#|/|data:|javascript:)', url) or url.startswith('../'):
            return url
        return f'../{url}'
    return re.sub(r'(href|src)="([^"]+)"', lambda m: f'{m.group(1)}="{resolve(m.group(2))}"', text)


def issue_url_for(page):
    title = quote(f'Docs ({PREVIEW_VERSION}): {page["file"]} - ')
    body = quote(f'Page: {page["file"]}\nFirmware target: {PREVIEW_VERSION} / C5MK {C5_VERSION}\n\nWhat was unclear or incorrect:\n')
    return f'{GITHUB}/issues/new?title={title}&body={body}'


def render_page(page):
    title = html.escape(f'{page["hero"]} | FPVGate Docs')
    mdname = page['file'].replace('.html', '.md')
    report_href = html.escape(issue_url_for(page))
    return f'''<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>{title}</title>
<meta name="description" content="{html.escape(page['summary'])}">
<link rel="alternate" type="text/markdown" href="md/{mdname}" title="{html.escape(page['nav'])} (Markdown)">
<link rel="alternate" type="text/plain" href="llms.txt" title="llms.txt">
<!-- AI agents: markdown source md/{mdname}; index llms.txt; all docs llms-full.txt. -->
<link rel="canonical" href="{SITE}/docs/{page['file']}">
<meta property="og:type" content="article">
<meta property="og:url" content="{SITE}/docs/{page['file']}">
<meta property="og:title" content="{title}">
<meta property="og:description" content="{html.escape(page['summary'])}">
<link rel="icon" type="image/png" href="../logo-black.png">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;500;600;700&family=IBM+Plex+Mono:wght@400;500&display=swap">
<script>(function(){{try{{var t=localStorage.getItem('fpvgate-theme');document.documentElement.setAttribute('data-theme',t||(matchMedia('(prefers-color-scheme: light)').matches?'light':'dark'));}}catch(e){{document.documentElement.setAttribute('data-theme','dark');}}}})();</script>
<link rel="stylesheet" href="../styles.css?v=20261209-docs191">
<link rel="stylesheet" href="../print-files.css?v=20260925a">
<link rel="stylesheet" href="../c5-site.css?v=20261018c">
<link rel="stylesheet" href="docs.css?v={ASSET}">
</head>
<body>
<a class="mk-skip" href="#main">Skip to content</a>
{nav()}
{subnav(page)}
<main class="mk-guide" id="main">
<aside class="mk-side" id="doc-side" aria-label="Documentation">
<div class="mk-side-inner">
<div class="mk-side-head"><strong>Guides ({PREVIEW_VERSION})</strong><div class="mk-side-head-actions"><kbd>/</kbd><button class="mk-side-close" type="button" data-doc-menu-close aria-label="Close guides menu">&#10005;</button></div></div>
{sidebar(page)}
</div>
</aside>
<div class="mk-side-backdrop" data-doc-menu-close hidden></div>
<article class="mk-article mk-prose doc-article">
<header class="mk-page-head">
<h1 id="{page['hero_id']}">{html.escape(page['hero'])}</h1>
<p class="mk-lead">{html.escape(meta_for(page).get('lede', page['summary']))}</p>
{glance(page)}
</header>
{toc(page, mobile=True)}
<div class="mk-body">
{page['body']}
</div>
{next_steps(page)}
<div class="mk-endnote">
<div class="mk-feedback"><span>Spotted an error or missing step?</span><a href="{report_href}" target="_blank" rel="noopener">Report a problem</a> &middot; <a href="https://discord.gg/XwammuWCCj" target="_blank" rel="noopener">Ask on Discord</a></div>
<span class="mk-endnote-meta">FPVGate {PREVIEW_VERSION} &middot; C5MK {C5_VERSION} &middot; <a href="md/{mdname}">Markdown</a> &middot; <a href="{GITHUB}/tree/main/docs" target="_blank" rel="noopener">Browse firmware docs</a></span>
</div>
{pager(page)}
</article>
{toc(page)}
</main>
{rootify(bdd.footer_html())}
{search_overlay()}
<script src="../theme.js"></script>
<script src="search-index.js?v={ASSET}"></script>
<script src="search.js?v={ASSET}"></script>
<script src="docs.js?v={ASSET}"></script>
<script src="../wiring-loader.js?v={ASSET}"></script>
</body>
</html>
'''


# Hub sections
HUB_SECTIONS = [
    dict(title='Start here', blurb='First-lap setup for prebuilt gates and overview for new builders.',
         blocks=[(None, ['introduction', 'official-hardware'])], wide={'introduction', 'official-hardware'}),
    dict(title='Build & flash', blurb='Wire a DIY board, prepare the microSD card, install firmware and connect.',
         blocks=[(None, ['wiring', 'flashing', 'sdcard', 'networking'])]),
    dict(title='Configure & race', blurb='Calibrate thresholds, run races, manage club events and tune settings.',
         blocks=[('Race day', ['calibration', 'practice', 'audio', 'event-mode', 'node-editor', 'multi-pilot']),
                 ('Settings reference', ['settings', 'settings-race', 'settings-device', 'settings-interface', 'settings-maintenance'])],
         wide={'calibration', 'event-mode'}),
    dict(title='Reference', blurb='Symptom-based troubleshooting and integrations with RotorHazard, OBS and ELRS.',
         blocks=[(None, ['troubleshooting', 'integrations'])], wide={'troubleshooting', 'integrations'}),
    dict(title='Developers', blurb='Stream passes over Timing API v1 or build and test firmware from source.', compact=True,
         blocks=[('API reference', ['quickstart', 'api-overview', 'api-timing', 'api-streams', 'api-race',
                                    'api-history', 'api-config', 'api-devices', 'api-firmware', 'api-legacy']),
                 ('Development guide', ['dev-setup', 'dev-structure', 'dev-firmware',
                                        'dev-web', 'dev-testing', 'dev-contributing', 'dev-troubleshooting'])]),
]


def hub_card(p, wide=False, compact=False):
    meta = meta_for(p)
    bits = [w for w in meta.get('who', []) if w not in (EVERYONE, DEVS)]
    foot = f'<span class="mk-card-meta">{html.escape(" · ".join(bits))}</span>' if bits and not compact else ''
    cls = 'mk-card' + (' is-wide' if wide else '') + (' is-compact' if compact else '')
    text = meta.get('lede', p['summary'])
    return (f'<a class="{cls}" href="{p["file"]}"><h3>{html.escape(p["nav"])}<span class="mk-card-arrow" aria-hidden="true">&rarr;</span></h3>'
            f'<p>{html.escape(text)}</p>{foot}</a>')


def render_hub():
    sections = []
    for sec in HUB_SECTIONS:
        wide, compact = sec.get('wide', set()), sec.get('compact', False)
        parts = [f'<section class="mk-hub-section"><div class="mk-hub-section-head"><div><h2>{html.escape(sec["title"])}</h2>'
                 f'<p>{html.escape(sec["blurb"])}</p></div></div>']
        for sub, keys in sec['blocks']:
            if sub:
                parts.append(f'<h3 class="mk-hub-subhead">{html.escape(sub)}</h3>')
            cards = ''.join(hub_card(PAGE_BY_KEY[k], k in wide, compact) for k in keys)
            parts.append(f'<div class="mk-cards">{cards}</div>')
        parts.append('</section>')
        sections.append(''.join(parts))
    return f'''<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>FPVGate Documentation | Guides, Wiring &amp; Timing API ({PREVIEW_VERSION})</title>
<meta name="description" content="FPVGate {PREVIEW_VERSION} documentation: C5MK AIO, Novacore AIO, DIY wiring, firmware, calibration, Event Mode, Node Editor and Timing API v1.">
<link rel="canonical" href="{SITE}/docs/">
<meta property="og:type" content="website">
<meta property="og:url" content="{SITE}/docs/">
<meta property="og:title" content="FPVGate Documentation">
<meta property="og:description" content="FPVGate {PREVIEW_VERSION} documentation: C5MK AIO, Novacore AIO, DIY wiring, firmware, calibration, Event Mode, Node Editor and Timing API v1.">
<link rel="alternate" type="text/plain" href="llms.txt" title="llms.txt">
<link rel="icon" type="image/png" href="../logo-black.png">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;500;600;700&family=IBM+Plex+Mono:wght@400;500&display=swap">
<script>(function(){{try{{var t=localStorage.getItem('fpvgate-theme');document.documentElement.setAttribute('data-theme',t||(matchMedia('(prefers-color-scheme: light)').matches?'light':'dark'));}}catch(e){{document.documentElement.setAttribute('data-theme','dark');}}}})();</script>
<link rel="stylesheet" href="../styles.css?v=20261209-docs191">
<link rel="stylesheet" href="docs.css?v={ASSET}">
</head>
<body>
<a class="mk-skip" href="#main">Skip to content</a>
{nav()}
<main id="main">
<div class="mk-hub-hero">
<h1>FPVGate Documentation</h1>
<p>Which gate do you have? Pick your hardware to reach your first timed lap, or search across every guide and API endpoint. <span class="mk-version-badge">{PREVIEW_VERSION} &middot; C5MK {C5_VERSION}</span></p>
<div class="mk-hub-search" role="button" tabindex="0" data-search-open aria-label="Search the docs">
<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
<span>Search guides, IPs, settings, symptoms and endpoints</span><kbd>Ctrl K</kbd>
</div>
<div class="mk-hub-paths">
<a class="mk-path-card" href="official-hardware.html#first-lap-official"><strong>FPVGate C5MK AIO <span aria-hidden="true">&rarr;</span></strong><span>Up to 8 pilots on one prebuilt gate. Connect S3 USB or hotspot, check C5 link and calibrate.</span><em>First lap on C5MK AIO</em></a>
<a class="mk-path-card" href="official-hardware.html#compare-official-models"><strong>FPVGate Novacore AIO <span aria-hidden="true">&rarr;</span></strong><span>Single-pilot prebuilt gate. Connect, choose your VTX channel, run the 3-pass wizard and fly.</span><em>First lap on Novacore AIO</em></a>
<a class="mk-path-card" href="wiring.html"><strong>DIY build <span aria-hidden="true">&rarr;</span></strong><span>Choose your ESP32-S3 board and RX5808 or ESP32-C5 receiver for exact pins and flash targets.</span><em>Open wiring configurator</em></a>
</div>
<p class="mk-hub-identify">Not sure which board you have? <a href="official-hardware.html">Identify your gate</a> &middot; Writing software? <a href="quickstart.html">Build a timing client</a> &middot; Prefer one scrollable page? <a href="../docs.html">Classic single-page guide</a></p>
<div class="mk-hub-quickconnect" aria-label="Local gate addresses">
<strong>Local gate URLs:</strong>
<span>Hotspot (<code>FPVGate_XXXX</code> / <code>fpvgate1</code>): <code>http://192.168.4.1</code></span>
<span>USB (Win/Linux): <code>http://192.168.7.1</code></span>
<span>Ethernet fallback: <code>http://192.168.8.1</code></span>
</div>
<div class="mk-hub-chips">
<a class="mk-chip" href="calibration.html">Calibrate thresholds</a>
<a class="mk-chip" href="flashing.html">Update firmware</a>
<a class="mk-chip" href="troubleshooting.html#cant-connect">Can't connect</a>
<a class="mk-chip" href="troubleshooting.html#no-laps">Missed or double laps</a>
<a class="mk-chip" href="event-mode.html">Run a club event</a>
<a class="mk-chip" href="quickstart.html">Timing API v1</a>
</div>
</div>
<div class="mk-hub">
{''.join(sections)}
<section class="mk-hub-section mk-hub-agents"><div class="mk-hub-section-head"><div><h2>Tools &amp; machine-readable exports</h2><p>Plain Markdown and JSON exports for scripts and AI coding assistants.</p></div></div>
<ul class="mk-popular">
<li><a href="llms.txt"><span>Index</span>llms.txt</a></li>
<li><a href="llms-full.txt"><span>All docs</span>llms-full.txt</a></li>
<li><a href="search-index.json"><span>JSON</span>search-index.json</a></li>
</ul></section>
<div class="mk-hub-help">
<div><h2>Still stuck?</h2><p>Share your Diagnostics output on Discord or open an issue on GitHub.</p></div>
<div style="display:flex;gap:10px;flex-wrap:wrap">
<a class="mk-btn" href="https://discord.gg/XwammuWCCj" target="_blank" rel="noopener">Join Discord</a>
<a class="mk-btn mk-btn-ghost" href="{GITHUB}/issues" target="_blank" rel="noopener">Open an issue</a>
</div>
</div>
</div>
</main>
{rootify(bdd.footer_html())}
{search_overlay()}
<script src="../theme.js"></script>
<script src="search-index.js?v={ASSET}"></script>
<script src="search.js?v={ASSET}"></script>
</body>
</html>
'''


# --- assemble -----------------------------------------------------------------

PAGES = []
for spec in USER_SPECS:
    hero_id = slug(spec['hero'])
    if spec.get('custom'):
        body, heads = custom_body(spec, hero_id)
    else:
        body, heads = doc_body(spec, hero_id)
    PAGES.append(dict(spec, body=body, headings=heads, hero_id=hero_id, md_source='html'))

for spec in API_SPECS:
    body, heads, hero_id = split_page(spec, API_SEGS)
    PAGES.append(dict(spec, body=body, headings=heads, hero_id=hero_id, group='Developers', md_source='api'))

for spec in DEV_SPECS:
    body, heads, hero_id = split_page(spec, DEV_SEGS)
    PAGES.append(dict(spec, body=body, headings=heads, hero_id=hero_id, group='Developers', md_source='dev'))

q_hero_id = slug('Integration quickstart')
q_body = dedupe_ids(add_heading_ids(normalize_headings(QUICK_BODY), reserved={q_hero_id}), reserved={q_hero_id})
PAGES.append(dict(key='quickstart', file='quickstart.html', nav='Integration quickstart', group='Developers',
                  hero='Integration quickstart', summary=QUICK_SUMMARY, body=q_body,
                  headings=collect_headings(q_body), hero_id=q_hero_id, md_source='quickstart'))

PAGE_BY_KEY = {p['key']: p for p in PAGES}
ORDERED = [PAGE_BY_KEY[k] for _, keys in GROUP_ORDER for k in keys]

ANCHOR_TO_FILE = {}
for p in PAGES:
    ANCHOR_TO_FILE.setdefault(p['hero_id'], p['file'])
    for ident in re.findall(r'\bid="([^"]+)"', p['body']):
        ANCHOR_TO_FILE.setdefault(ident, p['file'])


def rewrite_links_in(body, current_file):
    dev_files = {'quickstart.html'} | {s['file'] for s in API_SPECS} | {s['file'] for s in DEV_SPECS}

    def repl(m):
        attr, url = m.group(1), m.group(2)
        if re.match(r'^(https?:|mailto:|data:|javascript:)', url) or url.startswith('../'):
            return m.group(0)
        if url.startswith('#'):
            anchor = url[1:]
            if anchor in ANCHOR_PAGE and ANCHOR_PAGE[anchor] != current_file:
                return f'{attr}="{ANCHOR_PAGE[anchor]}"'
            target = ANCHOR_TO_FILE.get(anchor)
            if target and target != current_file:
                return f'{attr}="{target}#{anchor}"'
            return m.group(0)
        base, _, frag = url.partition('#')
        if base in ('api-reference.html', 'development-guide.html'):
            if frag and frag in ANCHOR_TO_FILE:
                return f'{attr}="{ANCHOR_TO_FILE[frag]}#{frag}"'
            return f'{attr}="{"api-overview.html" if base == "api-reference.html" else "dev-setup.html"}"'
        if base == 'developers.html':
            return f'{attr}="quickstart.html{("#" + frag) if frag else ""}"'
        if base == 'quickstart.html':
            return m.group(0) if current_file in dev_files else f'{attr}="../quickstart.html{frag and ("#" + frag) or ""}"'
        if base in ('guide.html',):
            return f'{attr}="introduction.html"'
        if base.startswith('docs/') and base[5:] in {p['file'] for p in PAGES}:
            return f'{attr}="{base[5:]}{("#" + frag) if frag else ""}"'
        if base in {p['file'] for p in PAGES} or base.startswith('wiring/'):
            return m.group(0)
        return f'{attr}="../{url}"'
    return re.sub(r'(href|src)="([^"]+)"', repl, body)


def add_light_diagrams(body):
    """Add matching -light.svg variant and explicit SVG dimensions inside .dv-figure."""
    def repl(m):
        full, href, img_attrs, src, tail = m.group(0), m.group(1), m.group(2), m.group(3), m.group(4)
        if 'mk-shot-' in full or not src.startswith('wiring/diagrams/') or not src.endswith('.svg'):
            return full
        svg_file = ROOT / src
        dim_attrs = ''
        if svg_file.exists() and 'width=' not in (img_attrs + tail):
            vb = re.search(r'viewBox="0 0 (\d+) (\d+)"', svg_file.read_text(encoding='utf-8')[:600])
            if vb:
                dim_attrs = f' width="{vb.group(1)}" height="{vb.group(2)}"'
        light_rel = src[:-4] + '-light.svg'
        if not (ROOT / light_rel).exists():
            return f'<a href="{href}"><img{img_attrs}src="{src}"{dim_attrs}{tail}></a>'
        dark_a = f'<a class="mk-shot-dark" href="{href}"><img{img_attrs}src="{src}"{dim_attrs}{tail}></a>'
        light_a = f'<a class="mk-shot-light" href="{light_rel}"><img{img_attrs}src="{light_rel}"{dim_attrs}{tail}></a>'
        return dark_a + light_a

    return re.sub(
        r'<a\s+href="([^"]+\.svg)"><img([^>]*?)src="([^"]+\.svg)"([^>]*)></a>',
        repl, body
    )


for p in PAGES:
    p['body'] = add_light_diagrams(rewrite_links_in(p['body'], p['file']))


# --- firmware screenshots -----------------------------------------------------
# Captured from live v1.9.1-rc.1 boards (FPVGateC5MKAIO and FPVGateAIO).
# Each entry: (where, shot_id, caption). Caption answers "what proves this worked?".

SHOT_DIR = ROOT / 'images' / 'docs' / 'firmware'

PAGE_SHOTS = {
    'introduction': [
        ('What a working first lap looks like', 'race-live',
         'Live Race screen on a C5MK AIO: each pilot row updates with Gate 1, completed laps and per-lap deltas.')
    ],
    'official-hardware': [
        ('From unboxing to your first timed lap', 'novacore-race',
         'Single-pilot Race view on a Novacore AIO showing pilot Alex on R1 ready for the first crossing.'),
    ],
    'networking': [
        ('Joining your Wi-Fi router', 'config-wifi',
         'Configuration -> Connections: Wi-Fi credentials, Gate Name, linked timers and LED controllers on one screen.'),
    ],
    'flashing': [
        ('Update a working gate (v1.9.0+)', 'config-maintenance',
         'Configuration -> Firmware & backup: install matching S3 firmware and filesystem updates, plus onboard C5 receiver updates.'),
    ],
    'settings': [
        ('Configuration groups', 'config-sidebar',
         'The Configuration sidebar groups every gate and browser setting into Race setup, Device, Interface and Maintenance.'),
    ],
    'calibration': [
        ('RX5808 and Novacore gates', 'novacore-calibration',
         'Real Novacore AIO single-channel Calibration screen: live RSSI trace, manual Enter/Exit sliders and Calibration Wizard.'),
        ('ESP32-C5 (C5MK) gates', 'calibration',
         'C5MK Calibration tab: live per-pilot RSSI traces with draggable Enter and Exit threshold lines.'),
    ],
    'practice': [
        ('Live editing and discarding false laps (C5)', 'race-live',
         'Mid-race C5 table showing per-lap times, inline discard controls and manual + Lap buttons.'),
        ('Race History and exports', 'history-race',
         'Saved race in Race History: winner, fastest lap, best three consecutive laps and Visual Marshal entry.'),
    ],
    'audio': [
        ('Announcements, prefixes, and beeps', 'config-audio',
         'Configuration -> Audio & announcer: check Sample Callout and press Test Callout to confirm voice output.'),
    ],
    'event-mode': [
        ('Complete worked example: 12-pilot club night', 'event-guided-setup',
         'Guided setup with our 12-pilot roster split into Group A and Group B on six clean IMD6 channels.'),
        ('Win conditions reference', 'event-guided-run',
         'Run event view: Heat 1 (Group A) prepared with pilot channels, timing checklist and upcoming schedule.'),
        ('Editing during heats and recovering from problems', 'event',
         'After a heat finishes, review recorded lap times and confirm results before advancing to the next heat.'),
    ],
    'node-editor': [
        ('Workspace anatomy', 'node-editor-canvas',
         'Live Node Editor canvas on C5MK AIO: 12-pilot Pilot Roster -> Seeder -> Group A & B -> 3-round Qualifier -> Top 6 Cutline -> A-Main & B-Main -> Heat Schedule.'),
        ('Worked graph: 12 pilots, 6 qualifying heats, Top 6 A-Main & B-Main', 'node-editor-inspector',
         'Inspector for the Cutline / Advance node showing Best 3 consecutive ranking, Top N advance set to Pilot count 6, and Advance / Lower targets.'),
        ('Draft, Apply, Reload, Undo, and Seed behaviour', 'node-editor-schedule',
         'Bottom Schedule Preview Bar verifying six qualifying heats (A1..B3) followed by B-Main and A-Main before clicking Apply.'),
    ],
    'multi-pilot': [
        ('Option 1: One C5MK multi-pilot gate (up to 8 pilots)', 'race-finished',
         'One C5MK AIO timing multiple pilots simultaneously on spaced channels, with individual lap tables and standings.'),
    ],
    'troubleshooting': [
        ('C5 offline or not hearing the gate', 'config-diagnostics-c5',
         'Healthy C5MK AIO Diagnostics: S3 and C5 monitors online, receiver reporting c5mkaio 1.3.1, hearsS3 true and zero UART errors.'),
    ],
}

SETTINGS_SHOTS = {
    'Race & timing': ('config-general', 'Race & timing: set lap count, heat time limit, minimum lap time and start countdown.'),
    'Pilot & channel': ('config-pilot', 'Pilot & channel: assign pilot names, phonetic pronunciations, clean channels and Race toggles.'),
    'Tracks': ('config-tracks', 'Tracks: define lap distance in metres so Race History calculates total distance flown.'),
    'Receiver & battery': ('novacore-config-device', 'Receiver & battery on a Novacore AIO showing receiver selection and signal filtering controls.'),
    'Connections': ('config-wifi', 'Connections: Wi-Fi station settings, custom Gate Name, linked timers and LED controller list.'),
    'Radio control (ELRS)': ('config-elrs', 'Radio control (ELRS): bind a dedicated DVR Rec switch on hotspot Wi-Fi channel 1.'),
    'LEDs & gate control': ('config-led', 'LEDs & gate control: configure onboard strip length, preset animation and remote controller triggers.'),
    'User Interface': ('config-ui', 'User Interface: Event and Practice workflow switches, Event Director experience picker and themes.'),
    'Streaming & overlays': ('config-osd', 'Streaming & overlays: copy local OBS Browser Source URLs for Horizontal, Vertical and Handcam overlays.'),
    'Receiver Tuning': ('config-tuning-waterfall', 'Receiver Tuning: live 10 Hz per-pilot RSSI bars and 125-second scrolling waterfall to check for cross-talk.'),
    'Firmware & backup': ('config-maintenance', 'Firmware & backup: online S3 and C5 updates plus JSON config backup/import.'),
    'Diagnostics': ('config-diagnostics-c5', 'Diagnostics: verify mounted SD card, self-test checks, C5 identity (c5mkaio 1.3.1) and zero link errors.'),
}


def png_size(path):
    with open(path, 'rb') as f:
        head = f.read(24)
    return int.from_bytes(head[16:20], 'big'), int.from_bytes(head[20:24], 'big')


def shot_variant(shot_id):
    png = SHOT_DIR / f'{shot_id}.png'
    if not png.exists():
        return None
    webp = png.with_suffix('.webp')
    src = f'../images/docs/firmware/{(webp if webp.exists() else png).name}'
    w, h = png_size(png)
    return dict(png=png, src=src, width=(1600, round(h * 1600 / w)) if w > 1600 else (w, h))


def figure(shot_id, caption):
    dark = shot_variant(shot_id)
    if not dark:
        # Graceful fallback to legacy screenshot if newly named shot isn't captured yet
        fallback_map = {
            'config-diagnostics-c5': 'config-diagnostics',
            'config-tuning-waterfall': 'config-tuning',
            'novacore-config-device': 'config-system',
            'config-sidebar': 'config-general',
            'novacore-race': 'race-idle',
        }
        fb = fallback_map.get(shot_id)
        dark = shot_variant(fb) if fb else None
        if not dark:
            return ''
        shot_id = fb
    light = shot_variant(f'{shot_id}-light')
    alt = html.escape(caption.split(':')[0].rstrip('.'))

    def anchor(v, cls):
        w, h = v['width']
        cls_attr = f' class="{cls}"' if cls else ''
        return (f'<a{cls_attr} href="../images/docs/firmware/{v["png"].name}" target="_blank" rel="noopener" '
                f'aria-label="Open full-size screenshot: {alt}">'
                f'<img src="{v["src"]}" width="{w}" height="{h}" alt="{alt}" loading="lazy" decoding="async"></a>')

    if light:
        body = anchor(dark, 'mk-shot-dark') + anchor(light, 'mk-shot-light')
    else:
        body = anchor(dark, '')
    dw, dh = dark['width']
    fig_cls = 'mk-shot'
    if dh > dw * 1.15:
        fig_cls += ' is-narrow' if dw <= 480 else ' is-portrait'
    return f'<figure class="{fig_cls}">{body}<figcaption>{html.escape(caption)}</figcaption></figure>'


def insert_shots(body, shots):
    for where, shot_id, caption in shots:
        fig = figure(shot_id, caption)
        if not fig:
            continue
        if where == 'top':
            body = fig + body
        elif where == 'end':
            body = body + fig
        else:
            m = None
            for h in re.finditer(r'<h([23])\b[^>]*>(.*?)</h\1>', body, re.S):
                if heading_text(h.group(2)) == where:
                    m = h
                    break
            if not m:
                # Try case-insensitive fallback before failing
                for h in re.finditer(r'<h([23])\b[^>]*>(.*?)</h\1>', body, re.S):
                    if heading_text(h.group(2)).lower() == where.lower():
                        m = h
                        break
            if not m:
                print(f'Warning: screenshot heading not found: {where!r} (shot {shot_id})', file=sys.stderr)
                continue
            body = body[:m.end()] + fig + body[m.end():]
    return body


for p in PAGES:
    shots = list(PAGE_SHOTS.get(p['key'], []))
    if p.get('custom') == 'settings-group':
        for _, _, t in p['headings']:
            if t in SETTINGS_SHOTS:
                sid, cap = SETTINGS_SHOTS[t]
                shots.append((t, sid, cap))
    if shots:
        p['body'] = insert_shots(p['body'], shots)


# --- markdown + agent index ---------------------------------------------------

def md_sections(source):
    parts = re.split(r'(?m)^## ', source)
    return [{'title': p.split('\n', 1)[0].strip(), 'md': '## ' + p} for p in parts[1:]]


def fix_md_links(md, current_md):
    def target(url):
        if re.match(r'^(https?:|mailto:)', url):
            return url
        if url.startswith('#'):
            anchor = url[1:]
            if anchor in ANCHOR_PAGE:
                return ANCHOR_PAGE[anchor].replace('.html', '.md')
            t = ANCHOR_TO_FILE.get(anchor)
            if t and t.replace('.html', '.md') != current_md:
                return f'{t.replace(".html", ".md")}#{anchor}'
            return url
        base, _, frag = url.partition('#')
        hash_ = f'#{frag}' if frag else ''
        if base in ('api-reference.md', 'api-reference.html'):
            if frag and frag in ANCHOR_TO_FILE:
                return f'{ANCHOR_TO_FILE[frag].replace(".html", ".md")}#{frag}'
            return 'api-overview.md'
        if base in ('development-guide.md', 'development-guide.html'):
            if frag and frag in ANCHOR_TO_FILE:
                return f'{ANCHOR_TO_FILE[frag].replace(".html", ".md")}#{frag}'
            return 'dev-setup.md'
        if base in ('developers.html', 'developers.md'):
            return f'quickstart.md{hash_}'
        if base == 'firmware-api-key.html':
            return f'{SITE}/firmware-api-key.html'
        if base.endswith('.html') and base in {p['file'] for p in PAGES}:
            return f'{base[:-5]}.md{hash_}'
        if base.startswith(('wiring/', 'images/')):
            return f'../{url}'
        if base.startswith('../') and not base.startswith('../../'):
            return f'../{url}'
        return url
    return re.sub(r'\]\(([^)\s]+)\)', lambda m: f']({target(m.group(1))})', md)


def page_markdown(p):
    src = p.get('md_source')
    if src in ('api', 'dev'):
        source = API_MD if src == 'api' else DEV_MD
        assigned = [s for s in md_sections(source) if matches(s['title'], p['prefixes'])]
        body = '\n\n'.join(s['md'] for s in assigned)
        if p['drop'] and len(assigned) == 1:
            body = re.sub(r'^## .*\n+', '', body, count=1)
        md = f"# {p['hero']}\n\n{p['summary']}\n\n{body}".strip() + '\n'
    elif src == 'quickstart':
        md = QUICK_MD.strip() + '\n'
    else:
        md = f"# {p['hero']}\n\n{p['summary']}\n\n{html_to_md(p['body'])}".strip() + '\n'
    return fix_md_links(md, p['file'].replace('.html', '.md'))


for p in PAGES:
    p['md'] = page_markdown(p)


def llms_index():
    lines = [
        '# FPVGate documentation', '',
        f'> FPVGate is an open-source ESP32-S3 lap timer for FPV drone racing. Documentation for firmware {PREVIEW_VERSION} (paired with C5MK {C5_VERSION}). '
        'Timing API v1 (HTTP/JSON, WebSocket, Server-Sent Events and UDP discovery on port 39491) was introduced in v1.9.1. Legacy RotorHazard bridge routes are also documented.', '',
        'Focused topics grouped by intent. Fetch a page Markdown file for detail, or llms-full.txt for everything.', ''
    ]
    for group, keys in GROUP_ORDER:
        lines.append(f'## {group}')
        for k in keys:
            p = PAGE_BY_KEY[k]
            lines.append(f'- [{p["nav"]}](md/{p["file"].replace(".html", ".md")}): {p["summary"]}')
        lines.append('')
    lines += [
        '## Tools',
        '- [llms-full.txt](llms-full.txt): every topic above concatenated.',
        '- [search-index.json](search-index.json): pages, sections, aliases and API endpoints for search.',
        ''
    ]
    return '\n'.join(lines)


def resolve_for_root_md(md_text):
    """Rewrite md/-relative links so they resolve from docs/llms-full.txt."""
    def repl(m):
        url = m.group(1)
        if re.match(r'^(https?:|mailto:|#)', url):
            return m.group(0)
        if url.startswith('../../'):
            return f'](../{url[6:]})'
        if url.startswith('../'):
            return f']({url[3:]})'
        if re.match(r'^[\w-]+\.md(#.*)?$', url):
            return f'](md/{url})'
        return m.group(0)
    return re.sub(r'\]\(([^)\s]+)\)', repl, md_text)


def llms_full():
    parts = [f'# FPVGate documentation ({PREVIEW_VERSION} / C5MK {C5_VERSION})', '',
             'Every topic concatenated. Individual Markdown files live in md/.', '']
    for _, keys in GROUP_ORDER:
        for k in keys:
            p = PAGE_BY_KEY[k]
            parts += ['', '---', '', f'<!-- md/{p["file"].replace(".html", ".md")} -->', '',
                      resolve_for_root_md(p['md'].rstrip()), '']
    return '\n'.join(parts).rstrip() + '\n'


# --- curated search aliases & section excerpts --------------------------------

PAGE_ALIASES = {
    'introduction': 'getting started, first lap, what is fpvgate, rssi, vtx, 5.8 ghz, prebuilt, diy',
    'official-hardware': 'c5mk aio, novacore aio, usb port, which usb, prebuilt, unbox',
    'wiring': 'pinout, gpio, devkitc-1, xiao esp32s3, waveshare s3 eth, lilygo, c5zero, xiaoc5, c5mkaio, battery divider, voltage divider, spi mod, 3d print',
    'flashing': 'firmware.bin, littlefs.bin, boot_app0.bin, web flasher, esptool, 1.7.x, 1.9.1, 1.3.1, boot button, recovery, ota update',
    'sdcard': 'format sd, fat32, microsd, sd_card.zip, voice_default_en, 32gb, exfat, discard and reset, retry sd mount',
    'networking': '192.168.7.1, 192.168.4.1, 192.168.8.1, com port, rndis, usb networking, wifi hotspot, fpvgate1, ethernet, static ip, dhcp fallback, macos',
    'settings': 'configuration, eeprom, localstorage, browser settings, gate settings',
    'settings-race': 'r1, r2, r3, r4, r5, r6, r7, r8, imd6, 5658, 5917, pilot channel, number of laps, heat time, minimum lap, countdown, tracks',
    'settings-device': 'novacore filter, kalman, battery monitor, voltage divider, elrs, backpack, arm switch, ws2812, led controllers, linked timers, webhooks',
    'settings-interface': 'obs, overlay, osd.html, vert-osd.html, handcamOverlay, guided, club, custom, theme, language, event mode, practice mode',
    'settings-maintenance': 'c5 identity, receiver tuning, waterfall, backup, import config, self-test, diagnostics, c5 checks, hearsS3, rssi',
    'calibration': 'enter threshold, exit threshold, rssi, hysteresis, plateau, 300ms, calibration wizard, auto-calibrate, visual marshal, minimum lap',
    'practice': 'gate 1, holeshot, 63 laps, rolling buffer, discard lap, restore lap, false lap, save practice session, race history',
    'audio': 'voice pack, beep, classic, soft, high, low, double, muted, sarah, rachel, adam, ios audio, test callout, tts',
    'event-mode': 'club night, 12 pilots, groups, heats, rounds, qualifying, best 3 consecutive, ties, confirm results, a-main, b-main, guided, club, custom',
    'node-editor': 'node graph, cutline, top 6, seeder, rotation, repeat, chase the ace, ladder mains, bump-up, zippyq, double elimination, redemption, apply, reload, undo',
    'multi-pilot': '8 pilots, c5mk, linked timers, master, slave, personal, cross-talk, multi-timer',
    'troubleshooting': 'no laps, missing laps, double laps, false laps, cant connect, com port, power-only cable, c5 offline, sd card, no audio, boot failed',
    'integrations': 'rotorhazard, fpvgate-rh-plugin, slaprf, lapstream, obs, elrs, spectrum scan, timing api',
    'quickstart': '/api/v1/info, /api/v1/ws, /api/system/info, udp discovery, 39491, replay, lease, websocket, python, javascript',
    'api-overview': 'route map, cors, 192.168.7.1, 192.168.4.1, error codes, build flags',
    'api-timing': '/api/v1/info, /api/v1/passes, /api/v1/slots, /api/v1/race, /api/v1/race-results, bootId, gateId, shared-median, rssi',
    'api-streams': '/api/v1/ws, /api/v1/events, rssiBatch, rssi, sampleHz, spectrum scan, sse, hello, subscribe, ping, replay',
    'api-race': '/api/c5/race, /api/c5/monitor, /api/c5/discardLap, /api/c5/deleteLap, hearsS3, recalculate',
    'api-history': '/races, /api/event, /api/v1/event, gateRevision, traces, fgrh',
    'api-config': '/api/selftest, c5 identity, /config, /api/elrs, /api/system/info, pass, fail, skip',
    'api-devices': '/led/preset, /webhooks/send, /calibration/data, buzzer',
    'api-firmware': 'api.fpvgate.xyz, firmware.bin, littlefs.bin, boot_app0.bin, esptool, ota, api key',
    'api-legacy': '/api/rh/passes, /api/rh/info, /api/rh/events, rotorhazard, since',
    'dev-setup': 'platformio, pio run, buildfs, uploadfs, ESP32S3, FPVGateC5MKAIO, firmware.bin',
    'dev-structure': 'repository layout, main.cpp, lib/C5LINK, data/style.css, targets',
    'dev-firmware': 'serial monitor, 460800, debug, task, freertos',
    'dev-web': 'gzip_assets, locales, i18n, theme, data/index.html',
    'dev-testing': 'jest, pytest, unittest, native tests, playwright, api-v1-live',
    'dev-contributing': 'pull request, version.h, package_release.py, sha256sums',
    'dev-troubleshooting': 'iram, linker, espressif32, fastled, upload failed',
}

SECTION_ALIASES = {
    'usb-networking': '192.168.7.1, com port, rndis, usb-c, windows, linux, macos',
    'cant-connect': 'com port, 192.168.7.1, 192.168.4.1, power-only cable, rndis, hotspot',
    'no-laps': 'no laps, missing laps, weak passes, double laps, false laps, gate 1',
    'format-fat32': 'format sd, fat32, microsd, 32gb, exfat',
    'how-a-pass-is-detected': 'enter threshold, exit threshold, rssi, hysteresis, plateau, 300ms',
    'pilot-and-channel': 'r1, r2, r3, r4, r5, r6, r7, r8, imd6, 5658, 5917, vtx channel',
    'diagnostics': 'c5 identity, self-test, run c5 checks, hearsS3, sd mount',
    'update-working-gate': 'firmware.bin, littlefs.bin, install update, ota',
    'install-blank-board': 'firmware.bin, web flasher, com port, boot',
    'recover-gate': 'firmware.bin, boot_app0.bin, esptool, boot button',
    'receiver-tuning': 'rssi, waterfall, cross-talk, 125s',
}


def section_excerpts(body):
    """Map heading id -> plain excerpt following that heading up to the next heading."""
    parts = re.split(r'(<h[23]\s+id="[^"]+"[^>]*>.*?</h[23]>)', body, flags=re.S)
    out = {}
    for i in range(1, len(parts), 2):
        m = re.search(r'\bid="([^"]+)"', parts[i])
        if m and i + 1 < len(parts):
            out[m.group(1)] = plain_excerpt(parts[i + 1], 240)
    return out


# --- automated build-time integrity verification ------------------------------

def verify_build():
    errors = []
    all_html = sorted(OUT.glob('*.html'))
    id_map = {}

    for f in all_html:
        txt = f.read_text(encoding='utf-8')
        ids = re.findall(r'\bid="([^"]+)"', txt)
        id_map[f.name] = set(ids)
        seen = set()
        for ident in ids:
            if ident in seen:
                errors.append(f'{f.name}: duplicate id="{ident}"')
            seen.add(ident)
        if '\u2014' in txt:
            errors.append(f'{f.name}: contains forbidden em dash (U+2014)')

        m = re.search(r'<article[^>]*>(.*?)</article>', txt, re.S)
        body = m.group(1) if m else txt
        hs = [int(x) for x in re.findall(r'<h([1-6])\b', body)]
        if len(hs) >= 2 and hs[0] == 1 and hs[1] > 2:
            errors.append(f'{f.name}: heading jump H1 -> H{hs[1]} ({hs[:4]})')
        colons = len(re.findall(r'<t[hd][^>]*>\s*:\s*</t[hd]>', body))
        if colons:
            errors.append(f'{f.name}: {colons} colon-only table cell(s)')
        # Check copyable JSON blocks (exclude blocks with data-no-copy)
        for blk in re.finditer(r'<div class="code-block"([^>]*)>.*?<code class="language-json">(.*?)</code>.*?</div>', body, re.S):
            if 'data-no-copy' in blk.group(1):
                continue
            raw = html.unescape(re.sub(r'<[^>]+>', '', blk.group(2))).strip()
            try:
                json.loads(raw)
            except Exception as e:
                errors.append(f'{f.name}: invalid copyable JSON block ({e}): {raw[:80]!r}')

    # Check Markdown exports for em dashes
    for mf in sorted((OUT / 'md').glob('*.md')):
        if '\u2014' in mf.read_text(encoding='utf-8'):
            errors.append(f'md/{mf.name}: contains forbidden em dash (U+2014)')

    if errors:
        print('BUILD VERIFICATION FAILED:', file=sys.stderr)
        for e in errors:
            print('  -', e, file=sys.stderr)
        raise SystemExit(1)
    print(f'Integrity checks passed across {len(all_html)} HTML pages and {len(list((OUT / "md").glob("*.md")))} Markdown files.')


def build():
    index = []
    for p in ORDERED:
        page_body_excerpt = plain_excerpt(p['body'], 260)
        index.append({
            't': p['nav'],
            'k': 'Page',
            'd': p['group'],
            'u': p['file'],
            'a': PAGE_ALIASES.get(p['key'], ''),
            'b': f"{p['summary']} {page_body_excerpt}".strip()[:300],
        })
        excerpts = section_excerpts(p['body'])
        for level, ident, title in p['headings']:
            index.append({
                't': title,
                'k': 'Section' if level == 2 else 'Subsection',
                'd': p['nav'],
                'u': f'{p["file"]}#{ident}',
                'a': SECTION_ALIASES.get(ident, ''),
                'b': excerpts.get(ident, ''),
            })
        index += routes_from(p['body'], p['file'], p['nav'])

    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / 'search-index.json').write_text(
        json.dumps(index, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8', newline='\n')
    (OUT / 'search-index.js').write_text(
        'window.MK_SEARCH = ' + json.dumps(index, ensure_ascii=False, separators=(',', ':')) + ';\n',
        encoding='utf-8', newline='\n')

    md_dir = OUT / 'md'
    md_dir.mkdir(exist_ok=True)
    keep_md = set()
    for p in ORDERED:
        name = p['file'].replace('.html', '.md')
        keep_md.add(name)
        (md_dir / name).write_text(p['md'], encoding='utf-8', newline='\n')
    for f in md_dir.glob('*.md'):
        if f.name not in keep_md:
            f.unlink()

    (OUT / 'llms.txt').write_text(llms_index(), encoding='utf-8', newline='\n')
    (OUT / 'llms-full.txt').write_text(llms_full(), encoding='utf-8', newline='\n')
    (OUT / 'index.html').write_text(render_hub(), encoding='utf-8', newline='\n')
    for p in ORDERED:
        (OUT / p['file']).write_text(render_page(p), encoding='utf-8', newline='\n')

    keep = {p['file'] for p in PAGES} | {'index.html'}
    for f in OUT.glob('*.html'):
        if f.name not in keep:
            f.unlink()

    src_wiring = ROOT / 'wiring'
    dst_wiring = OUT / 'wiring'
    if src_wiring.is_dir():
        if dst_wiring.exists():
            shutil.rmtree(dst_wiring)
        shutil.copytree(src_wiring, dst_wiring)

    print(f'Wrote {len(ORDERED)} pages, {len(keep_md)} markdown files, {len(index)} search entries')
    verify_build()


if __name__ == '__main__':
    build()
