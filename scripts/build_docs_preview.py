#!/usr/bin/env python3
"""Build docs-mockups/ - full-scale docs preview split into focused topics.

The user guide is split from docs.html into intent-based topics (some sections are
merged, settings is split by its four Config-menu groups, event mode is split from
the node editor). The developer docs are split by resource/section from the same
markdown renderer as the live pages.

Usage:
    python scripts/build_docs_preview.py
"""
from pathlib import Path
import html
import json
import re
import shutil
import sys

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'docs-mockups'
sys.path.insert(0, str(Path(__file__).parent))
import build_developer_docs as bdd  # noqa: E402

SITE = 'https://fpvgate.xyz'
GITHUB = 'https://github.com/LouisHitchcock/FPVGate'
ASSET = '20261211i'


# --- helpers ------------------------------------------------------------------

def strip_tags(text):
    return html.unescape(re.sub(r'<[^>]+>', '', text)).strip()


def heading_text(text):
    return re.sub(r'\s*#\s*$', '', strip_tags(text)).strip()


def slug(text):
    text = strip_tags(text).lower()
    text = re.sub(r'[^\w\- ]', '', text)
    return re.sub(r'\s+', '-', text).strip('-')


def add_heading_ids(body):
    used = set(re.findall(r'id="([^"]+)"', body))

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
            r'\s*<td>(.*?)</td>', body, re.S):
        out.append({'t': f'{m.group(2)} {strip_tags(m.group(3))}', 'k': 'API',
                    'd': page_label, 'u': f'{page_file}#{m.group(1)}'})
    return out


def matches(title, prefixes):
    return any(title.startswith(p) for p in prefixes)


# --- HTML -> Markdown (for docs.html-sourced topics) -------------------------

from html.parser import HTMLParser  # noqa: E402


class _Markdown(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.out, self.skip, self.list_stack, self.href = [], 0, [], None

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == 'svg':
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
            self.out.append(f"![{attrs.get('alt', '')}]({attrs.get('src', '')})")
        elif tag == 'br':
            self.out.append('\n')
        elif tag == 'blockquote':
            self.out.append('\n\n> ')
        elif tag == 'summary':
            self.out.append('\n\n**')
        elif tag in ('div', 'section', 'article', 'header', 'footer', 'details'):
            self.out.append('\n')
        elif tag == 'hr':
            self.out.append('\n\n---\n\n')

    def handle_endtag(self, tag):
        if tag == 'svg':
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
        elif tag == 'summary':
            self.out.append('**')
        elif tag == 'details':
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
    for i, block in enumerate(pres):
        text = text.replace(f'@@PRE{i}@@', block)
    for i, block in enumerate(tables):
        text = text.replace(f'@@TABLE{i}@@', block)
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

# Old docs anchors -> the page that now owns them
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
         hero='What is FPVGate?', summary='What FPVGate does, the parts you need and the five steps from unboxing to a race.',
         sections=['getting-started'], strip=True),
    dict(key='official-hardware', file='official-hardware.html', nav='Official Hardware', group='Start here',
         hero='Official Hardware', summary='C5MK AIO and Novacore AIO: what ships in the box and how to get racing.',
         sections=['prebuilt'], strip=True),
    dict(key='wiring', file='wiring.html', nav='Wiring & 3D prints', group='Build & flash',
         hero='Wiring & 3D printed parts', summary='Pick your board for a pin map, plus printable enclosures.',
         sections=['hardware', 'print-files'], strip=False),
    dict(key='flashing', file='flashing.html', nav='Flash firmware', group='Build & flash',
         hero='Flash firmware', summary='Install or update FPVGate firmware with the web flasher.',
         sections=['flashing'], strip=True),
    dict(key='sdcard', file='sdcard.html', nav='SD card', group='Build & flash',
         hero='Prepare the SD card', summary='Format the card and lay out the folders FPVGate expects.',
         sections=['sdcard'], strip=True),
    dict(key='networking', file='networking.html', nav='Networking', group='Build & flash',
         hero='Networking', summary='Wi-Fi hotspot, USB networking, Ethernet and static IPs.',
         sections=['networking'], strip=True),
    dict(key='settings', file='settings.html', nav='Settings overview', group='Configure & race',
         hero='Settings reference', summary='The Configuration menu, grouped the way the firmware groups it.',
         custom='settings-overview'),
    dict(key='settings-race', file='settings-race.html', nav='Race setup', group='Configure & race',
         hero='Race setup', summary='Race format, pilots and channels, audio and tracks.',
         custom='settings-group', settings_group='Race setup'),
    dict(key='settings-device', file='settings-device.html', nav='Device', group='Configure & race',
         hero='Device settings', summary='Receiver, battery, connections, ELRS and LEDs.',
         custom='settings-group', settings_group='Device'),
    dict(key='settings-interface', file='settings-interface.html', nav='Interface', group='Configure & race',
         hero='Interface settings', summary='User interface, streaming and overlays.',
         custom='settings-group', settings_group='Interface'),
    dict(key='settings-maintenance', file='settings-maintenance.html', nav='Maintenance', group='Configure & race',
         hero='Maintenance settings', summary='Receiver tuning, firmware and backup, diagnostics.',
         custom='settings-group', settings_group='Maintenance'),
    dict(key='calibration', file='calibration.html', nav='Calibration', group='Configure & race',
         hero='Calibration & timing', summary='Calibrate RX5808, C5MK and Visual Marshal thresholds.',
         sections=['calibration'], strip=True),
    dict(key='practice', file='practice.html', nav='Practice & race history', group='Configure & race',
         hero='Practice mode & race history', summary='Practice mode, live lap editing and reviewing saved races.',
         sections=['practice', 'racing'], strip=False),
    dict(key='audio', file='audio.html', nav='Voice & audio', group='Configure & race',
         hero='Voice playback & audio', summary='Announcer voices, beeps and sample callouts.',
         sections=['voice-playback'], strip=True),
    dict(key='event-mode', file='event-mode.html', nav='Event mode', group='Configure & race',
         hero='Event mode', summary='Pilots, groups, race formats and heat order for club events.',
         custom='event-setup'),
    dict(key='node-editor', file='node-editor.html', nav='Node editor', group='Configure & race',
         hero='Event mode node editor', summary='Build multi-stage events by wiring nodes left to right.',
         custom='node-editor'),
    dict(key='multi-pilot', file='multi-pilot.html', nav='Multi-pilot & multi-timer', group='Configure & race',
         hero='Multi-pilot & multi-timer', summary='C5MK multi-pilot gates and linked timers.',
         sections=['c5-multipilot', 'multipilot'], strip=False),
    dict(key='troubleshooting', file='troubleshooting.html', nav='Troubleshooting', group='Reference',
         hero='Troubleshooting & FAQ', summary='Fix common boot, SD card, C5, lap and audio problems.',
         sections=['troubleshooting'], strip=True),
    dict(key='integrations', file='integrations.html', nav='Integrations & API', group='Reference',
         hero='Integrations & APIs', summary='Connect RotorHazard, overlays and timing software to FPVGate.',
         sections=['integrations'], strip=True),
]

API_SPECS = [
    dict(key='api-overview', file='api-overview.html', nav='API overview', hero='API overview',
         summary='Conventions, the full route map and appendices.',
         prefixes=['Conventions', 'Route map', '13. Static files', 'Appendix A', 'Appendix B'], drop=False),
    dict(key='api-timing', file='api-timing.html', nav='Timing API v1', hero='Timing API v1',
         summary='Discovery, passes, replay, slots, race state and results.',
         prefixes=['1. Timing API'], drop=True),
    dict(key='api-streams', file='api-streams.html', nav='Streams & events', hero='Streams & events',
         summary='The WebSocket API, SSE streams, sampled RSSI and spectrum scan.',
         prefixes=['2. WebSocket', '12. Legacy SSE'], drop=False),
    dict(key='api-race', file='api-race.html', nav='Race control', hero='Race control',
         summary='C5 race snapshot, start/stop, live lap editing and timing traces.',
         prefixes=['3. Live race'], drop=True),
    dict(key='api-history', file='api-history.html', nav='History & events', hero='Race history & Event Director',
         summary='Saved races, uploads, lap edits and the Event Director document.',
         prefixes=['5. Race history'], drop=True),
    dict(key='api-config', file='api-config.html', nav='Configuration routes', hero='Configuration, system & storage',
         summary='Tracks, configuration, system, logs, storage and diagnostics routes.',
         prefixes=['6. Tracks', '7. Configuration', '8. Logs'], drop=False),
    dict(key='api-devices', file='api-devices.html', nav='LEDs & calibration routes', hero='LEDs, buzzer & calibration',
         summary='LED control, buzzer, calibration and LED-controller webhooks.',
         prefixes=['9. LEDs', '10. LED controllers'], drop=False),
    dict(key='api-firmware', file='api-firmware.html', nav='Firmware & OTA API', hero='Firmware releases & OTA updates',
         summary='Official S3 & C5MK Firmware Releases API (api.fpvgate.xyz), developer keys and on-device OTA routes.',
         prefixes=['14. Firmware'], drop=True),
    dict(key='api-legacy', file='api-legacy.html', nav='Legacy endpoints', hero='Legacy endpoints',
         summary='Legacy timer, synchronization and pass/RSSI bridge routes.',
         prefixes=['4. Legacy timer', '11. Legacy pass'], drop=False),
]

DEV_SPECS = [
    dict(key='dev-setup', file='dev-setup.html', nav='Setup & build', hero='Set up & build',
         summary='Development setup and building the firmware, filesystem and web UI.',
         prefixes=['Development Setup', 'Building from Source'], drop=False),
    dict(key='dev-structure', file='dev-structure.html', nav='Project structure', hero='Project structure',
         summary='How the firmware, web UI, data and tooling are laid out.',
         prefixes=['Project Structure'], drop=True),
    dict(key='dev-firmware', file='dev-firmware.html', nav='Firmware', hero='Firmware development',
         summary='Firmware architecture, tasks, configuration and debugging.',
         prefixes=['Firmware Development'], drop=True),
    dict(key='dev-web', file='dev-web.html', nav='Web UI', hero='Web interface development',
         summary='The browser UI, tabs, i18n and the web flasher.',
         prefixes=['Web Interface Development'], drop=True),
    dict(key='dev-testing', file='dev-testing.html', nav='Testing', hero='Testing',
         summary='Unit, integration and hardware test workflows.',
         prefixes=['Testing'], drop=True),
    dict(key='dev-contributing', file='dev-contributing.html', nav='Contributing', hero='Contributing & releases',
         summary='Contribution guidelines, the release process and changelog.',
         prefixes=['Contributing', 'Release Process', '[1.3.0]'], drop=False),
    dict(key='dev-troubleshooting', file='dev-troubleshooting.html', nav='Build troubleshooting', hero='Build troubleshooting',
         summary='Fix common build and environment problems.',
         prefixes=['Troubleshooting Build Issues', 'Next Steps'], drop=False),
]

# --- the 30-second layer ------------------------------------------------------
# Every page answers, above the fold: what will I do here (lede), is it for me
# (who), what does it cost (time / need), and where do I go after (next).

EVERYONE, PREBUILT, DIY, DEVS = 'Everyone', 'Official hardware', 'DIY builds', 'Developers'

PAGE_META = {
    'introduction': dict(
        lede='What FPVGate is, what you need, and which path to follow.',
        who=[EVERYONE], time='3 min read',
        next=[('official-hardware', 'I have official hardware'), ('wiring', 'I am building my own')]),
    'official-hardware': dict(
        lede='Get a C5MK AIO or Novacore AIO from the box to your first timed lap.',
        who=[PREBUILT], time='10 min', need='The gate, a USB-C cable and a phone or laptop',
        next=[('networking', 'Connect to the gate'), ('calibration', 'Calibrate')]),
    'wiring': dict(
        lede='Wire a community ESP32-S3 board to its receiver, SD card, LEDs and buzzer.',
        who=[DIY], time='30-60 min', need='ESP32-S3 board, RX5808 or ESP32-C5, soldering iron',
        next=[('sdcard', 'Prepare the SD card')]),
    'flashing': dict(
        lede='Install or update FPVGate firmware from your browser.',
        who=[DIY, PREBUILT], time='5 min', need='Desktop Chrome or Edge and a USB data cable',
        next=[('networking', 'Connect to the gate')]),
    'sdcard': dict(
        lede='Format the microSD card so FPVGate can save races and play voice.',
        who=[DIY], time='5 min', need='A microSD card up to 32 GB',
        next=[('flashing', 'Flash the firmware')]),
    'networking': dict(
        lede='Connect a phone or laptop to the gate over Wi-Fi, USB or Ethernet.',
        who=[EVERYONE], time='2 min', need='A powered gate',
        next=[('settings-race', 'Set up your race'), ('calibration', 'Calibrate')]),
    'settings': dict(
        lede='Find any option in the Configuration menu, grouped the way the firmware groups it.',
        who=[EVERYONE], time='Reference',
        next=[('settings-race', 'Race setup')]),
    'settings-race': dict(
        lede='Set the race format, pilots, channels, voice and tracks.',
        who=[EVERYONE], time='Reference', need='Configuration menu open on the gate',
        next=[('calibration', 'Calibrate')]),
    'settings-device': dict(
        lede='Configure the receiver, battery, connections, ELRS and LEDs.',
        who=[EVERYONE], time='Reference', need='Configuration menu open on the gate',
        next=[('calibration', 'Calibrate')]),
    'settings-interface': dict(
        lede='Change the interface, streaming and overlay options.',
        who=[EVERYONE], time='Reference', need='Configuration menu open on the gate',
        next=[('integrations', 'Connect overlays and tools')]),
    'settings-maintenance': dict(
        lede='Tune receivers, update firmware, back up and run diagnostics.',
        who=[EVERYONE], time='Reference', need='Configuration menu open on the gate',
        next=[('troubleshooting', 'Troubleshooting')]),
    'calibration': dict(
        lede='Set Enter and Exit thresholds so every pass counts once, and only once.',
        who=[EVERYONE], time='10 min', need='The gate in position and a quad on its race channel',
        next=[('practice', 'Fly a practice session')]),
    'practice': dict(
        lede='Fly practice sessions, fix laps live and review saved races.',
        who=[EVERYONE], time='5 min read',
        next=[('event-mode', 'Run a club event'), ('audio', 'Set up voice')]),
    'audio': dict(
        lede='Choose the announcer voice, callouts and beeps.',
        who=[EVERYONE], time='5 min',
        next=[('practice', 'Fly a practice session')]),
    'event-mode': dict(
        lede='Run a club event: pilots, groups, race formats and heat order.',
        who=[EVERYONE], time='15 min', need='An ESP32-C5 gate with Event Mode turned on',
        next=[('node-editor', 'Build multi-stage events')]),
    'node-editor': dict(
        lede='Build a multi-stage event by wiring nodes from left to right.',
        who=[EVERYONE], time='Reference', need='Event Mode set up',
        next=[('practice', 'Review races')]),
    'multi-pilot': dict(
        lede='Time up to eight pilots from one C5MK gate, or link several timers.',
        who=[EVERYONE], time='10 min read',
        next=[('calibration', 'Calibrate each pilot')]),
    'troubleshooting': dict(
        lede='Fix connection, SD card, C5, lap counting, audio and update problems.',
        who=[EVERYONE], time='Find your symptom',
        next=[]),
    'integrations': dict(
        lede='Connect FPVGate to RotorHazard, SlapRF, Lapstream, ELRS and OBS.',
        who=[EVERYONE, DEVS], time='Overview',
        next=[('quickstart', 'Integration quickstart')]),
    'quickstart': dict(
        lede='Stream passes from a gate into your own software, step by step.',
        who=[DEVS], time='15 min', need='A gate on your network and curl, JavaScript or Python',
        next=[('api-timing', 'Timing API v1')]),
}

# Headings carried over from the single-page docs that read badly on their own.
HEADING_RENAME = {
    'DIY Wiring Guide (Community Boards)': 'Pin maps',
    '3D Print Files': '3D printed parts',
    'FPVGate C5MK Multi-Pilot': 'C5MK multi-pilot',
    'Multi-Timer Sync (SPI Receivers)': 'Multi-timer sync (RX5808)',
    'Practice Mode &amp; Live Race Editing': 'Practice mode and live editing',
    'Practice Mode & Live Race Editing': 'Practice mode and live editing',
    'Racing &amp; History': 'Racing and race history',
    'Racing & History': 'Racing and race history',
    'Event Mode Node Editor': 'How the editor works',
    'Participants &amp; Flow Nodes': 'Participants and flow nodes',
    'Race Format &amp; Stage Block Nodes': 'Race format and stage block nodes',
    'Announcements &amp; Prefixes': 'Announcements and prefixes',
    'Beeps &amp; Offline Voice Packs': 'Beeps and offline voice packs',
    'Contribution Workflow': 'Contribution workflow', 'Code Style Guidelines': 'Code style',
    'Documentation Standards': 'Documentation standards', 'Release Process': 'Release process',
    'Version Numbering': 'Version numbering', 'Creating a Release': 'Creating a release',
    'Adding a New Feature': 'Adding a feature', 'Debugging Techniques': 'Debugging',
    'Memory Optimization': 'Memory optimisation', 'Development Setup': 'Development setup',
    'Installing PlatformIO': 'Install PlatformIO', 'Installing Python Dependencies': 'Install Python dependencies',
    'Cloning the Repository': 'Clone the repository', 'Building from Source': 'Build from source',
    'Quick Build': 'Quick build', 'Uploading Firmware': 'Upload firmware', 'Build Targets': 'Build targets',
    'Building Filesystem': 'Build the filesystem', 'Firmware Architecture': 'Firmware architecture',
    'Key Files': 'Key files', 'Unit Tests (Future)': 'Unit tests (planned)',
    'Integration Testing': 'Integration testing', 'Hardware-in-Loop Testing': 'Hardware-in-the-loop testing',
    'Troubleshooting Build Issues': 'Build issues', 'PlatformIO Issues': 'PlatformIO',
    'Compilation Errors': 'Compilation errors', 'Filesystem Upload Issues': 'Filesystem upload',
    'Next Steps': 'Next steps', 'Live Development Workflow': 'Live development workflow',
    'Adding a New UI Component': 'Adding a UI component', 'Theme Development': 'Themes',
}

# User pages whose content lives in cards / trouble items: promote those to real
# sections so the page has an outline and an "On this page" list.
FLATTEN = {'troubleshooting', 'integrations', 'official-hardware', 'audio'}


def restructure_calibration(body):
    """Lead with the procedure for your gate; the theory moves below it."""
    idx = body.find('<h3')
    if idx < 0:
        return body
    theory, steps = body[:idx], body[idx:]
    steps = re.sub(r'<h3([^>]*)>(.*?)</h3>', r'<h2\1>\2</h2>', steps, flags=re.S)
    return steps + '<h2>How a pass is detected</h2>' + theory


RESTRUCTURE = {'calibration': restructure_calibration}
HEADING_RENAME.update({
    'RX5808 / Novacore': 'RX5808 and Novacore gates',
    'ESP32-C5': 'ESP32-C5 (C5MK) gates',
    'Visual Marshal': 'Fix laps afterwards with Visual Marshal',
})


def rename_headings(body):
    def repl(m):
        tag, attrs, inner = m.group(1), m.group(2), m.group(3)
        anchor = ''
        am = re.search(r'\s*<a class="heading-anchor".*?</a>\s*$', inner, re.S)
        if am:
            anchor, inner = am.group(0), inner[:am.start()]
        text = inner.strip()
        text = HEADING_RENAME.get(text, text)
        # "1.4 Slot tuning" / "6. Tracks" / "Appendix A. Error responses" -> plain title
        text = re.sub(r'^(?:\d+(?:\.\d+)*\.?|Appendix [A-Z]\.)\s+', '', text)
        return f'<{tag}{attrs}>{text}{anchor}</{tag}>'
    return re.sub(r'<(h[1-4])([^>]*)>(.*?)</\1>', repl, body, flags=re.S)


def flatten_cards(body):
    """Turn dv-card / trouble-item blocks headed by an h4 into h2 sections."""
    def section(m):
        inner = m.group(2)
        h = re.search(r'<h4[^>]*>(.*?)</h4>', inner, re.S)
        if not h:
            return m.group(0)
        rest = inner[:h.start()] + inner[h.end():]
        return f'<h2>{h.group(1).strip()}</h2>{rest}'
    body = re.sub(r'<div class="(dv-card[^"]*|trouble-item)">(.*?)</div>', section, body, flags=re.S)
    body = re.sub(r'<div class="dv-cards">(.*?)</div>', r'\1', body, flags=re.S)
    return body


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

def doc_body(spec):
    ids = spec['sections']
    parts = []
    for sid in ids:
        body = SECTIONS[sid]
        if spec['strip'] and len(ids) == 1:
            body = strip_leading_h2(body)
        parts.append(body)
    body = '\n'.join(parts)
    if spec['key'] in RESTRUCTURE:
        body = RESTRUCTURE[spec['key']](body)
    if spec['key'] in FLATTEN:
        body = flatten_cards(body)
    body = rename_headings(add_heading_ids(body))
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


def settings_filter():
    return ('<label class="dv-search"><span>Filter settings</span>'
            '<input type="search" id="settingsFilter" placeholder="e.g. prefix, static IP, gain, practice" autocomplete="off"></label>'
            '<p id="settingsFilterEmpty" class="dv-note" hidden>No settings match that filter.</p>')


def custom_body(spec):
    if spec['custom'] == 'settings-overview':
        intro = re.search(r'</h2>\s*(<p>.*?</p>)', SECTIONS['settings'], re.S)
        cards = ''.join(
            f'<div class="dv-card"><h4><a href="{s["file"]}">{html.escape(s["hero"])}</a></h4>'
            f'<p>{html.escape(s["summary"])}</p></div>'
            for s in SETTINGS_SPECS)
        body = (intro.group(1) if intro else '') + f'<div class="dv-cards">{cards}</div>'
        return add_heading_ids(body), collect_headings(body)
    if spec['custom'] == 'settings-group':
        items = SETTINGS_GROUPS.get(spec['settings_group'], [])
        sections = []
        for d in items:
            m = re.search(r'<summary>(.*?)</summary>(.*)</details>', d, re.S)
            sections.append(f'<section class="mk-setting-group"><h2>{m.group(1).strip()}</h2>{m.group(2)}</section>')
        body = add_heading_ids(settings_filter() + '<div id="settingsAccordion">' + ''.join(sections) + '</div>')
        return body, collect_headings(body)
    if spec['custom'] == 'event-setup':
        body = SECTIONS['event-mode']
        idx = body.find('<h3')
        body = strip_leading_h2(body[:idx] if idx > 0 else body)
        body = rename_headings(add_heading_ids(body))
        heads = collect_headings(body)
        return body, heads
    if spec['custom'] == 'node-editor':
        body = SECTIONS['event-mode']
        idx = body.find('<h3')
        body = rename_headings(add_heading_ids(body[idx:] if idx > 0 else ''))
        heads = collect_headings(body)
        if len(heads) < 2:
            heads = collect_headings(body, '234')
        return body, heads
    return '', []


SETTINGS_SPECS = [s for s in USER_SPECS if s.get('custom') == 'settings-group']


def split_page(spec, segments, group):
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
    body = rename_headings(add_heading_ids(body_html))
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
        '<div class="mk-side-group"><p class="mk-side-title">For AI agents</p><ul>'
        '<li><a href="llms.txt">llms.txt</a></li>'
        '<li><a href="llms-full.txt">llms-full.txt</a></li>'
        f'<li><a href="md/{page["file"].replace(".html", ".md")}">{page["file"].replace(".html", ".md")}</a></li>'
        '</ul></div>')
    parts.append(
        '<div class="mk-side-group"><p class="mk-side-title">Elsewhere</p><ul>'
        f'<li><a href="{GITHUB}" target="_blank" rel="noopener">Firmware on GitHub &#8599;</a></li>'
        '<li><a href="https://github.com/LouisHitchcock/fpvgate-rh-plugin" target="_blank" rel="noopener">RotorHazard plugin &#8599;</a></li>'
        '<li><a href="../docs.html">Live docs</a></li>'
        '</ul></div>')
    return ''.join(parts)


def toc(page, mobile=False):
    items = [(l, i, t) for l, i, t in page['headings'] if l in (2, 3)]
    if len(items) < 2:
        return ''
    if not any(l == 2 for l, _, _ in items):
        items = [(2, i, t) for _, i, t in items]  # no parent h2: don't indent
    links = ''.join(f'<li class="lvl{l}"><a href="#{i}">{html.escape(t)}</a></li>' for l, i, t in items)
    if mobile:
        return f'<details class="mk-toc-mobile"><summary>On this page</summary><ul>{links}</ul></details>'
    return f'<aside class="mk-toc" aria-label="On this page"><p class="mk-side-title">On this page</p><ul>{links}</ul></aside>'


def meta_for(page):
    """30-second metadata; developer reference pages get sensible defaults."""
    meta = PAGE_META.get(page['key'])
    if meta:
        return meta
    i = ORDERED.index(page)
    nxt = [(ORDERED[i + 1]['key'], ORDERED[i + 1]['nav'])] if i < len(ORDERED) - 1 else []
    return dict(who=[DEVS], time='Reference', next=nxt)


def glance(page):
    meta = meta_for(page)
    items = [('For', ', '.join(meta['who']))]
    if meta.get('time'):
        t = meta['time']
        items.append(('Time' if re.search(r'\d', t) else 'Type', t))
    if meta.get('need'):
        items.append(('You need', meta['need']))
    cells = ''.join(f'<div><dt>{k}</dt><dd>{html.escape(v)}</dd></div>' for k, v in items)
    return f'<dl class="mk-glance">{cells}</dl>'


def next_steps(page):
    meta = meta_for(page)
    cards = []
    for key, label in meta.get('next', []):
        p = PAGE_BY_KEY[key]
        cards.append(f'<a class="mk-next-card" href="{p["file"]}"><span>{html.escape(label)}</span>'
                     f'<strong>{html.escape(p["hero"])}</strong><em>{html.escape(meta_for(p).get("lede", p["summary"]))}</em></a>')
    if not cards:
        cards.append('<a class="mk-next-card" href="https://discord.gg/XwammuWCCj" target="_blank" rel="noopener">'
                     '<span>Still stuck?</span><strong>Ask on Discord</strong>'
                     '<em>Post your board, firmware version and what you tried.</em></a>')
    return f'<nav class="mk-next" aria-label="Next step"><h2 class="mk-next-title">Next step</h2><div class="mk-next-grid">{"".join(cards)}</div></nav>'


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
    return ('<div class="mk-search-overlay" id="mk-search" hidden>'
            '<div class="mk-search-panel" role="dialog" aria-modal="true" aria-label="Search documentation">'
            '<input type="search" placeholder="Search guides, settings and endpoints" autocomplete="off" spellcheck="false" aria-label="Search documentation">'
            '<ul class="mk-search-results" role="listbox"></ul>'
            '<p class="mk-search-foot"><kbd>&uarr;</kbd><kbd>&darr;</kbd> to move &middot; <kbd>Enter</kbd> to open &middot; <kbd>Esc</kbd> to close</p>'
            '</div></div>')


def subnav(page):
    return f'''<div class="mk-subnav">
<div class="mk-subnav-inner">
<button class="mk-menu-btn" type="button" data-doc-menu aria-controls="doc-side" aria-expanded="false">
<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg><span>Menu</span>
</button>
<nav class="mk-crumbs" aria-label="Breadcrumb">
<a href="index.html">Docs</a><span class="sep">/</span>
<a class="crumb-mid" href="index.html">{html.escape(page['group'])}</a><span class="sep crumb-mid">/</span>
<span class="here" aria-current="page">{html.escape(page['nav'])}</span>
</nav>
<div class="mk-subnav-tools">
<button class="mk-search-trigger" type="button" data-search-open>
<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
<span>Search docs</span><kbd>/</kbd></button>
<label class="mk-version">v<select aria-label="Documentation version"><option>1.9.1</option><option>1.9.0</option><option>1.8.3</option></select></label>
</div>
</div>
</div>'''


def nav():
    return rootify(bdd.nav_html()).replace('href="../docs.html"', 'href="index.html"')


def rootify(text):
    def resolve(url):
        if re.match(r'^(https?:|mailto:|#|/|data:|javascript:)', url) or url.startswith('../'):
            return url
        return f'../{url}'
    return re.sub(r'(href|src)="([^"]+)"', lambda m: f'{m.group(1)}="{resolve(m.group(2))}"', text)


def render_page(page):
    title = html.escape(f'{page["hero"]} | FPVGate Docs')
    mdname = page['file'].replace('.html', '.md')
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
<link rel="canonical" href="{SITE}/docs-mockups/{page['file']}">
<meta property="og:type" content="article">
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
<div class="mk-side-head"><strong>Documentation</strong><div class="mk-side-head-actions"><kbd>/</kbd><button class="mk-side-close" type="button" data-doc-menu-close aria-label="Close menu">&#10005;</button></div></div>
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
<div class="mk-feedback" aria-label="Was this page helpful?"><span>Was this page helpful?</span><button type="button" data-feedback>Yes</button><button type="button" data-feedback>No</button></div>
<span class="mk-endnote-meta">Firmware v1.9.1 &middot; <a href="md/{mdname}">Markdown</a> &middot; <a href="https://github.com/LouisHitchcock/FPVGate/tree/main/docs" target="_blank" rel="noopener">Edit on GitHub</a></span>
</div>
{pager(page)}
</article>
{toc(page)}
</main>
{rootify(bdd.footer_html())}
<a class="mk-mockup-tag" href="index.html"><span class="dot"></span>Docs preview</a>
{search_overlay()}
<script src="../theme.js"></script>
<script src="search-index.js"></script>
<script src="search.js"></script>
<script src="docs.js"></script>
<script src="../wiring-loader.js?v=20261211-links"></script>
</body>
</html>
'''


# Hub: grouped cards. Each section fills whole rows of a 4-column grid; "wide"
# cards span two columns so short groups don't leave holes.
HUB_SECTIONS = [
    dict(title='Start here', blurb='New to FPVGate? Find out what you need and which path to follow.',
         blocks=[(None, ['introduction', 'official-hardware'])], wide={'introduction', 'official-hardware'}),
    dict(title='Build & flash', blurb='Get a DIY gate wired, flashed and online.',
         blocks=[(None, ['wiring', 'sdcard', 'flashing', 'networking'])]),
    dict(title='Configure & race', blurb='Calibrate the gate, run races and change settings.',
         blocks=[('Race day', ['calibration', 'practice', 'audio', 'event-mode', 'node-editor', 'multi-pilot']),
                 ('Settings', ['settings-race', 'settings-device', 'settings-interface', 'settings-maintenance'])],
         wide={'calibration', 'practice'}),
    dict(title='Reference', blurb='Fixes for common problems, and connections to other tools.',
         blocks=[(None, ['troubleshooting', 'integrations'])], wide={'troubleshooting', 'integrations'}),
    dict(title='Developers', blurb='Integrate with the gate API or work on the firmware.', compact=True,
         blocks=[('API reference', ['api-overview', 'api-timing', 'api-streams', 'api-race',
                                    'api-history', 'api-config', 'api-devices', 'api-firmware', 'api-legacy']),
                 ('Guides', ['quickstart', 'dev-setup', 'dev-structure', 'dev-firmware',
                             'dev-web', 'dev-testing', 'dev-contributing', 'dev-troubleshooting'])]),
]


def hub_card(p, wide=False, compact=False):
    meta = meta_for(p)
    bits = [meta['time']] if meta.get('time') else []
    bits += [w for w in meta.get('who', []) if w not in (EVERYONE, DEVS)]
    foot = f'<span class="mk-card-meta">{html.escape(" · ".join(bits))}</span>' if bits and not compact else ''
    cls = 'mk-card' + (' is-wide' if wide else '') + (' is-compact' if compact else '')
    text = meta.get('lede', p['summary'])
    return (f'<a class="{cls}" href="{p["file"]}"><h3>{html.escape(p["nav"])}<span class="mk-card-arrow" aria-hidden="true">&rarr;</span></h3>'
            f'<p>{html.escape(text)}</p>{foot}</a>')


def render_hub():
    sections = []
    for sec in HUB_SECTIONS:
        wide, compact = sec.get('wide', set()), sec.get('compact', False)
        count = sum(len(keys) for _, keys in sec['blocks'])
        parts = [f'<section class="mk-hub-section"><div class="mk-hub-section-head"><div><h2>{html.escape(sec["title"])}</h2>'
                 f'<p>{html.escape(sec["blurb"])}</p></div><span class="mk-hub-count">{count} topics</span></div>']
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
<title>FPVGate Documentation | Docs Preview</title>
<meta name="description" content="FPVGate documentation preview: hardware, firmware, racing, settings and the Timing API.">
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
<p>Guides for building, flashing, calibrating and racing with FPVGate, plus the developer API.</p>
<div class="mk-hub-search" role="button" tabindex="0" data-search-open aria-label="Search the docs">
<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
<span>Search the docs</span><kbd>Ctrl K</kbd>
</div>
<div class="mk-hub-chips">
<a class="mk-chip" href="calibration.html">Calibrate</a>
<a class="mk-chip" href="flashing.html">Update firmware</a>
<a class="mk-chip" href="networking.html">Connect to the gate</a>
<a class="mk-chip" href="troubleshooting.html">Troubleshooting</a>
<a class="mk-chip" href="quickstart.html">API quickstart</a>
</div>
</div>
<div class="mk-hub">
{''.join(sections)}
<section class="mk-hub-section mk-hub-agents"><div class="mk-hub-section-head"><h2>For AI agents</h2></div>
<ul class="mk-popular">
<li><a href="llms.txt"><span>Index</span>llms.txt</a></li>
<li><a href="llms-full.txt"><span>All docs</span>llms-full.txt</a></li>
<li><a href="search-index.json"><span>JSON</span>search-index.json</a></li>
</ul></section>
<div class="mk-hub-help">
<div><h2>Still stuck?</h2><p>Ask the community on Discord, or open an issue on GitHub.</p></div>
<div style="display:flex;gap:10px;flex-wrap:wrap">
<a class="mk-btn" href="https://discord.gg/XwammuWCCj" target="_blank" rel="noopener">Join Discord</a>
<a class="mk-btn mk-btn-ghost" href="https://github.com/LouisHitchcock/FPVGate/issues" target="_blank" rel="noopener">Open an issue</a>
</div>
</div>
</div>
</main>
{rootify(bdd.footer_html())}
{search_overlay()}
<script src="../theme.js"></script>
<script src="search-index.js"></script>
<script src="search.js"></script>
</body>
</html>
'''


# --- assemble -----------------------------------------------------------------

PAGES = []
for spec in USER_SPECS:
    if spec.get('custom'):
        body, heads = custom_body(spec)
        hero_id = slug(spec['hero'])
    else:
        body, heads = doc_body(spec)
        hero_id = slug(spec['hero'])
    PAGES.append(dict(spec, body=body, headings=heads, hero_id=hero_id, md_source='html'))

for spec in API_SPECS:
    body, heads, hero_id = split_page(spec, API_SEGS, 'Developers')
    PAGES.append(dict(spec, body=body, headings=heads, hero_id=hero_id, group='Developers', md_source='api'))

for spec in DEV_SPECS:
    body, heads, hero_id = split_page(spec, DEV_SEGS, 'Developers')
    PAGES.append(dict(spec, body=body, headings=heads, hero_id=hero_id, group='Developers', md_source='dev'))

PAGES.append(dict(key='quickstart', file='quickstart.html', nav='Integration quickstart', group='Developers',
                  hero='Integration quickstart', summary=QUICK_SUMMARY, body=add_heading_ids(QUICK_BODY),
                  headings=collect_headings(QUICK_BODY), hero_id=slug('Integration quickstart'), md_source='quickstart'))

PAGE_BY_KEY = {p['key']: p for p in PAGES}
ORDERED = [PAGE_BY_KEY[k] for _, keys in GROUP_ORDER for k in keys]

# Anchor -> page, for cross-topic links inside developer content.
ANCHOR_TO_FILE = {}
for p in PAGES:
    for ident in re.findall(r'id="([^"]+)"', p['body']):
        ANCHOR_TO_FILE.setdefault(ident, p['file'])


def rewrite_links_in(body, current_file):
    dev_files = {'quickstart.html'} | {s['file'] for s in API_SPECS} | {s['file'] for s in DEV_SPECS}

    def repl(m):
        attr, url = m.group(1), m.group(2)
        if re.match(r'^(https?:|mailto:|data:|javascript:)', url) or url.startswith('../'):
            return m.group(0)
        if url.startswith('#'):
            anchor = url[1:]
            if anchor in ANCHOR_PAGE:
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
        if base in {p['file'] for p in PAGES} or base.startswith('wiring/'):
            return m.group(0)
        return f'{attr}="../{url}"'
    return re.sub(r'(href|src)="([^"]+)"', repl, body)


for p in PAGES:
    p['body'] = rewrite_links_in(p['body'], p['file'])


# --- firmware screenshots -----------------------------------------------------
# Captured from a real gate by scripts/capture_docs_screenshots.cjs; web copies
# by scripts/optimize_docs_images.py. Each entry: (where, shot id, caption).
# where = 'top', 'end', or the text of an h2 on that page.

SHOT_DIR = ROOT / 'images' / 'docs' / 'firmware'

PAGE_SHOTS = {
    'introduction': [('top', 'race-live', 'The Race screen during a four-pilot heat on a C5MK AIO.')],
    'official-hardware': [('top', 'race-finished', 'Four pilots timed by one C5MK AIO, with results and per-pilot laps.')],
    'networking': [('top', 'config-wifi', 'Configuration → Connections: Wi-Fi network, gate name, linked timers and LED controllers.')],
    'flashing': [('end', 'config-maintenance', 'Configuration → Firmware & backup: install updates for the gate and its C5 receiver.')],
    'settings': [('top', 'config-general', 'The Configuration menu. Groups on the left, settings on the right.')],
    'calibration': [('ESP32-C5 (C5MK) gates', 'calibration', 'The Calibration tab on a C5MK gate: live RSSI for every pilot, with Enter and Exit lines you can drag.')],
    'practice': [('Practice mode and live editing', 'race-live', 'Mid-race: lap table with per-lap deltas, and the analysis panel with a + Lap button per pilot.'),
                 ('Racing and race history', 'history-race', 'A saved race in Race History: winner, fastest lap, best three consecutive and per-pilot results.')],
    'audio': [('top', 'config-audio', 'Configuration → Audio & announcer: voices, beeps and lap callouts.')],
    'event-mode': [('top', 'event', 'The Event tab after a heat: review the results, then confirm them before the next race.')],
    'multi-pilot': [('C5MK multi-pilot', 'race-finished', 'Four pilots timed by one C5MK gate.')],
    'troubleshooting': [('C5 offline or not hearing the gate', 'config-diagnostics', 'Configuration → Diagnostics: SD card, self-test, the C5 link and live system monitors.')],
}

# Settings group pages: each group's h2 gets its Configuration screenshot.
SETTINGS_SHOTS = {
    'Race & timing': 'config-general', 'Pilot & channel': 'config-pilot', 'Audio & announcer': 'config-audio',
    'Tracks': 'config-tracks', 'Receiver & battery': 'config-system', 'Connections': 'config-wifi',
    'Radio control (ELRS)': 'config-elrs', 'LEDs & gate control': 'config-led', 'User Interface': 'config-ui',
    'Streaming & overlays': 'config-osd', 'Receiver Tuning': 'config-tuning', 'Firmware & backup': 'config-maintenance',
    'Diagnostics': 'config-diagnostics',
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
        return ''
    light = shot_variant(f'{shot_id}-light')
    alt = html.escape(caption.split(':')[0].rstrip('.'))

    def anchor(v, cls):
        w, h = v['width']
        return (f'<a class="{cls}" href="../images/docs/firmware/{v["png"].name}" target="_blank" rel="noopener">'
                f'<img src="{v["src"]}" width="{w}" height="{h}" alt="{alt}" loading="lazy" decoding="async"></a>')

    if light:
        body = anchor(dark, 'mk-shot-dark') + anchor(light, 'mk-shot-light')
    else:
        body = anchor(dark, '')
    return f'<figure class="mk-shot">{body}<figcaption>{html.escape(caption)}</figcaption></figure>'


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
            for h in re.finditer(r'<h2\b[^>]*>(.*?)</h2>', body, re.S):
                if heading_text(h.group(1)) == where:
                    m = h
                    break
            if not m:
                raise SystemExit(f'screenshot heading not found: {where!r}')
            body = body[:m.end()] + fig + body[m.end():]
    return body


for p in PAGES:
    shots = list(PAGE_SHOTS.get(p['key'], []))
    if p.get('custom') == 'settings-group':
        shots += [(t, sid, f'Configuration → {t}.') for _, _, t in p['headings'] if (sid := SETTINGS_SHOTS.get(t))]
    if shots:
        p['body'] = insert_shots(p['body'], shots)


# --- markdown + agent index ---------------------------------------------------

def md_sections(source):
    parts = re.split(r'(?m)^## ', source)
    return [{'title': p.split('\n', 1)[0].strip(), 'md': '## ' + p} for p in parts[1:]]


PREVIEW_MD = {p['file'].replace('.html', '.md') for p in PAGES}


def fix_md_links(md, current_md):
    """Point markdown links at md/ siblings, or up two levels for site pages."""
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
        if base.endswith('.html') and base in {p['file'] for p in PAGES}:
            return f'{base[:-5]}.md{hash_}'
        if base.startswith(('wiring/', 'images/')):
            return f'../{url}'
        if base.startswith('../') and not base.startswith('../../'):
            return f'../{url}'  # site page linked from an HTML page; md/ sits one level deeper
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
        '> FPVGate is an open-source ESP32 lap timer for FPV drone racing. Each gate serves a local, '
        'unauthenticated HTTP/JSON, WebSocket and Server-Sent Events API (Timing API v1) for timing, '
        'scoring, overlay and race-control integrations. Docs cover firmware v1.9.1 and v1.9.0.', '',
        'Focused topics grouped by intent. Fetch a page markdown for detail, or llms-full.txt for everything.', ''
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
        '- [search-index.json](search-index.json): pages, sections and API routes for search.',
        ''
    ]
    return '\n'.join(lines)


def llms_full():
    parts = ['# FPVGate documentation', '',
             'Every topic concatenated. Individual files live in md/.', '']
    for _, keys in GROUP_ORDER:
        for k in keys:
            p = PAGE_BY_KEY[k]
            parts += ['', '---', '', f'<!-- md/{p["file"].replace(".html", ".md")} -->', '', p['md'].rstrip(), '']
    return '\n'.join(parts).rstrip() + '\n'


def build():
    index = []
    for p in ORDERED:
        index.append({'t': p['nav'], 'k': 'Page', 'd': p['group'], 'u': p['file']})
        for level, ident, title in p['headings']:
            index.append({'t': title, 'k': 'Section' if level == 2 else 'Subsection',
                          'd': p['nav'], 'u': f'{p["file"]}#{ident}'})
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
    if src_wiring.is_dir():
        shutil.copytree(src_wiring, OUT / 'wiring', dirs_exist_ok=True)

    print(f'Wrote {len(ORDERED)} pages, {len(keep_md)} markdown files, {len(index)} search entries')


if __name__ == '__main__':
    build()
