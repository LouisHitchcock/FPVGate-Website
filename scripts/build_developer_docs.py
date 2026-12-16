"""Build the FPVGate developer docs from markdown. No runtime or package dependencies.

Markdown in developers/*.md is the source of truth on the website. This script renders
it into static, crawlable HTML pages plus the files AI agents and tools use:

    developers.html              Integration quickstart (developers/quickstart.md)
    api-reference.html           API reference          (developers/api-reference.md)
    development-guide.html       Development guide      (developers/development-guide.md)
    developers/search-index.json Endpoint + heading search index for the docs UI
    llms.txt                     llmstxt.org index pointing at the markdown
    llms-full.txt                Every developer doc concatenated as one markdown file

Usage:
    python scripts/build_developer_docs.py                 # render from developers/*.md
    python scripts/build_developer_docs.py --import ../FPVGate/docs
                                                           # copy API_REFERENCE.md and
                                                           # DEVELOPMENT.md in first
    python scripts/build_developer_docs.py --check         # fail if outputs are stale

Run `python scripts/sync_footer.py` afterwards if partials/footer.html changed.
"""
import argparse
import html
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / 'developers'
SITE = 'https://fpvgate.xyz'
GITHUB = 'https://github.com/LouisHitchcock/FPVGate'
ASSET_VERSION = '20261211b'

DOCS = [
    {
        'key': 'quickstart', 'md': 'quickstart.md', 'html': 'developers.html',
        'nav': 'Quickstart',
        'title': 'FPVGate Developer Docs | Integration Quickstart',
        'description': 'Connect timing, scoring and overlay software to FPVGate: UDP discovery, '
                       'the v1 WebSocket and SSE streams, pass replay, slot tuning, race control and results.',
        'summary': 'Discover a gate, stream passes over WebSocket, replay missed passes, tune slots, '
                   'control races and fetch results, with curl, JavaScript and Python examples.',
    },
    {
        'key': 'api', 'md': 'api-reference.md', 'html': 'api-reference.html',
        'nav': 'API Reference', 'import': 'API_REFERENCE.md',
        'title': 'FPVGate API Reference | HTTP, WebSocket & SSE Routes',
        'description': 'Every HTTP, SSE and WebSocket route exposed by FPVGate v1.9.1: '
                       'Timing API v1, C5 race control, history, tracks, configuration, LEDs, ELRS and diagnostics.',
        'summary': 'Every HTTP, Server-Sent Events and WebSocket route on the gate, with parameters, '
                   'response shapes, status codes and the version each route appeared in.',
    },
    {
        'key': 'dev', 'md': 'development-guide.md', 'html': 'development-guide.html',
        'nav': 'Development Guide', 'import': 'DEVELOPMENT.md',
        'title': 'FPVGate Development Guide | Build & Contribute',
        'description': 'Build FPVGate firmware and its web interface from source with PlatformIO, '
                       'understand the project structure, test and contribute changes.',
        'summary': 'Build the ESP32 firmware and filesystem from source; project '
                   'structure, debugging, testing, contributing and the release process.',
    },
]
BY_MD = {d['md']: d for d in DOCS}
BY_IMPORT = {d['import']: d for d in DOCS if 'import' in d}
METHODS = {'GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', '*'}


# --- Importing from the firmware repository ----------------------------------------

def import_docs(source: Path):
    """Copy firmware docs in, rewriting relative links so they work from the website."""
    for name, doc in BY_IMPORT.items():
        text = (source / name).read_text(encoding='utf-8-sig')

        def relink(match):
            label, target = match.group(1), match.group(2)
            if re.match(r'^[a-z]+:|^#', target):
                return match.group(0)
            path, _, anchor = target.partition('#')
            anchor = '#' + anchor if anchor else ''
            base = Path(path).name
            if base in BY_IMPORT:
                return f'[{label}]({BY_IMPORT[base]["md"]}{anchor})'
            repo_path = 'README.md' if path.startswith('../') and base == 'README.md' else (
                path[3:] if path.startswith('../') else f'docs/{path}')
            return f'[{label}]({GITHUB}/blob/main/{repo_path}{anchor})'

        text = re.sub(r'\[([^\]]+)\]\(([^)\s]+)\)', relink, text)
        text = re.sub(r'(?m)^\*\* +', '**', text)  # "** Navigation:**" left by a stripped emoji
        (SRC / doc['md']).write_text(text.rstrip() + '\n', encoding='utf-8')
        print(f'Imported {name} -> developers/{doc["md"]}')


# --- Markdown rendering -----------------------------------------------------------

def slugify(text):
    """GitHub-compatible heading slug, so anchors match the repository's markdown."""
    text = re.sub(r'<[^>]+>', '', text)
    text = re.sub(r'\[([^\]]+)\]\([^)]+\)', r'\1', text).strip().lower()
    text = re.sub(r'[^\w\- ]', '', text)
    return text.replace(' ', '-')


def anchor_id(text):
    """Compact anchor for a table row, e.g. 'GET /api/v1/info' -> 'get-api-v1-info'."""
    return re.sub(r'-{2,}', '-', slugify(re.sub(r'[/{}.]+', ' ', text))).strip('-')


def plain(text):
    """Markdown inline -> plain text."""
    text = re.sub(r'\[([^\]]+)\]\([^)]+\)', r'\1', text)
    return re.sub(r'[`*]', '', text).strip()


class Renderer:
    def __init__(self, doc):
        self.doc = doc
        self.ids = {}
        self.headings = []   # (level, id, plain text)
        self.index = []      # search entries
        self.section = ''

    def unique(self, base):
        base = base or 'section'
        count = self.ids.get(base, 0)
        self.ids[base] = count + 1
        return base if count == 0 else f'{base}-{count}'

    # Inline ---------------------------------------------------------------------
    def link_target(self, url):
        if re.match(r'^[a-z]+:', url) or url.startswith('#'):
            return url
        path, _, anchor = url.partition('#')
        if path in BY_MD:
            return BY_MD[path]['html'] + ('#' + anchor if anchor else '')
        return url

    def inline(self, text):
        codes = []

        def stash_code(m):
            codes.append(f'<code>{html.escape(m.group(1))}</code>')
            return f'\x00{len(codes) - 1}\x00'

        text = re.sub(r'`([^`]+)`', stash_code, text)
        text = html.escape(text, quote=False)

        def image(m):
            alt = m.group(1)
            url = self.link_target(html.unescape(m.group(2)))
            return f'<img src="{html.escape(url)}" alt="{alt}" loading="lazy">'

        def link(m):
            url = self.link_target(html.unescape(m.group(2)))
            external = re.match(r'^https?:', url) and not url.startswith(SITE)
            attrs = ' target="_blank" rel="noopener"' if external else ''
            return f'<a href="{html.escape(url)}"{attrs}>{m.group(1)}</a>'

        text = re.sub(r'!\[([^\]]*)\]\(([^)\s]+)\)', image, text)
        text = re.sub(r'\[([^\]]+)\]\(([^)\s]+)\)', link, text)
        text = re.sub(r'\*\*(.+?)\*\*', r'<strong>\1</strong>', text)
        text = re.sub(r'(?<![\w*])\*(?!\s)(.+?)(?<!\s)\*(?![\w*])', r'<em>\1</em>', text)
        text = re.sub(r' {2,}\n', '<br>\n', text)
        return re.sub(r'\x00(\d+)\x00', lambda m: codes[int(m.group(1))], text)

    # Blocks -----------------------------------------------------------------------
    FENCE = re.compile(r'^(\s*)(`{3,}|~{3,})\s*([\w+-]*)')
    HEADING = re.compile(r'^(#{1,6})\s+(.*?)\s*#*\s*$')
    HR = re.compile(r'^\s*([-*_])(\s*\1){2,}\s*$')
    LIST = re.compile(r'^(\s*)([-*+]|\d+[.)])\s+')
    TABLE_SEP = re.compile(r'^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$')

    def starts_block(self, lines, i):
        line = lines[i]
        return bool(self.FENCE.match(line) or self.HEADING.match(line) or self.HR.match(line)
                    or self.LIST.match(line) or line.lstrip().startswith('>')
                    or (line.lstrip().startswith('|') and i + 1 < len(lines)
                        and self.TABLE_SEP.match(lines[i + 1])))

    def blocks(self, lines):
        out, i, n = [], 0, len(lines)
        while i < n:
            line = lines[i]
            if not line.strip():
                i += 1
                continue
            m = self.FENCE.match(line)
            if m:
                indent, fence, lang = len(m.group(1)), m.group(2), m.group(3).lower()
                body, i = [], i + 1
                while i < n and not lines[i].strip().startswith(fence):
                    body.append(lines[i][indent:] if lines[i][:indent].strip() == '' else lines[i])
                    i += 1
                out.append(self.code('\n'.join(body), lang))
                i += 1
                continue
            m = self.HEADING.match(line)
            if m:
                out.append(self.heading(len(m.group(1)), m.group(2)))
                i += 1
                continue
            if self.HR.match(line):
                out.append('<hr>')
                i += 1
                continue
            if line.lstrip().startswith('|') and i + 1 < n and self.TABLE_SEP.match(lines[i + 1]):
                rows, i = [line], i + 2
                while i < n and lines[i].lstrip().startswith('|'):
                    rows.append(lines[i])
                    i += 1
                out.append(self.table(rows))
                continue
            if line.lstrip().startswith('>'):
                quote = []
                while i < n and lines[i].strip() and (lines[i].lstrip().startswith('>') or not self.starts_block(lines, i)):
                    quote.append(re.sub(r'^\s*> ?', '', lines[i]))
                    i += 1
                out.append(f'<blockquote>{self.blocks(quote)}</blockquote>')
                continue
            if self.LIST.match(line):
                html_list, i = self.list_block(lines, i)
                out.append(html_list)
                continue
            para = []
            while i < n and lines[i].strip() and (not para or not self.starts_block(lines, i)):
                para.append(lines[i].strip() if not lines[i].endswith('  ') else lines[i].strip() + '  ')
                i += 1
            joined = '\n'.join(para)
            im = re.fullmatch(r'!\[([^\]]*)\]\(([^)\s]+)\)', joined)
            if im:
                alt = html.escape(im.group(1), quote=True)
                url = self.link_target(im.group(2))
                out.append(f'<figure class="dv-figure"><a href="{html.escape(url)}"><img src="{html.escape(url)}" alt="{alt}" loading="lazy"></a></figure>')
            else:
                out.append(f'<p>{self.inline(joined)}</p>')
        return '\n'.join(out)

    def list_block(self, lines, i):
        first = self.LIST.match(lines[i])
        base_indent = len(first.group(1))
        ordered = first.group(2)[0].isdigit()
        items, n = [], len(lines)
        while i < n:
            m = self.LIST.match(lines[i])
            if not m or len(m.group(1)) != base_indent or m.group(2)[0].isdigit() != ordered:
                break
            content_indent = len(m.group(0))
            item = [lines[i][content_indent:]]
            i += 1
            while i < n:
                line = lines[i]
                if not line.strip():
                    j = i
                    while j < n and not lines[j].strip():
                        j += 1
                    if j < n and len(lines[j]) - len(lines[j].lstrip()) >= content_indent:
                        item.extend([''] * (j - i))
                        i = j
                        continue
                    break
                indent = len(line) - len(line.lstrip())
                if indent >= content_indent:
                    item.append(line[content_indent:])
                elif self.starts_block(lines, i):
                    break
                elif item[-1].strip():
                    item.append(line.strip())   # lazy paragraph continuation
                else:
                    break
                i += 1
            items.append(item)
        rendered = []
        for item in items:
            check = re.match(r'^\[([ xX])\]\s+', item[0])
            if check:
                item[0] = item[0][check.end():]
            body = self.blocks(item)
            if body.startswith('<p>') and body.count('<p>') == 1 and body.endswith('</p>'):
                body = body[3:-4]
            elif body.startswith('<p>') and '\n' in body:
                head, rest = body.split('\n', 1)
                if head.endswith('</p>') and head.count('<p>') == 1:
                    body = head[3:-4] + '\n' + rest
            rendered.append(f'<li>{body}</li>')
        tag = 'ol' if ordered else 'ul'
        start = int(first.group(2)[:-1]) if ordered else 1
        start_attr = f' start="{start}"' if ordered and start != 1 else ''
        return f'<{tag}{start_attr}>' + ''.join(rendered) + f'</{tag}>', i

    def heading(self, level, text):
        anchor = self.unique(slugify(text))
        label = plain(text)
        inner = self.inline(text)
        inner = re.sub(r'\s*\((v\d+\.\d+\.\d+)\)', r' <span class="ver-badge">\1</span>', inner)
        if level == 1:
            return f'<h1 id="{anchor}">{inner}</h1>'
        self.headings.append((level, anchor, re.sub(r'\s*\(v\d+\.\d+\.\d+\)', '', label)))
        if level <= 3:
            self.section = re.sub(r'\s*\(v\d+\.\d+\.\d+\)', '', label)
            self.index.append({'t': self.section, 'k': 'section', 'd': self.doc['nav'],
                               'u': f'{self.doc["html"]}#{anchor}'})
        return (f'<h{level} id="{anchor}">{inner}'
                f'<a class="heading-anchor" href="#{anchor}" aria-label="Link to this section">#</a></h{level}>')

    @staticmethod
    def split_row(row):
        row = row.strip()
        if row.startswith('|'):
            row = row[1:]
        if row.endswith('|') and not row.endswith('\\|'):
            row = row[:-1]
        cells, buf, in_code = [], '', False
        for ch in row:
            if ch == '`':
                in_code = not in_code
            if ch == '|' and not in_code and not buf.endswith('\\'):
                cells.append(buf.strip())
                buf = ''
            else:
                buf += ch
        cells.append(buf.strip())
        return [c.replace('\\|', '|') for c in cells]

    def table(self, rows):
        head = self.split_row(rows[0])
        out = ['<div class="table-wrap"><table><thead><tr>']
        out += [f'<th>{self.inline(c)}</th>' for c in head]
        out.append('</tr></thead><tbody>')
        for row in rows[1:]:
            cells = self.split_row(row)
            row_id = ''
            first = re.fullmatch(r'`([^`]+)`', cells[0]) if cells else None
            if first and len(cells) > 1:
                value = first.group(1)
                if value in METHODS:
                    paths = re.findall(r'`([^`]+)`', cells[1])
                    if paths:
                        title = f'{value} {paths[0]}'
                        rest = ' '.join(plain(c) for c in cells[2:])
                        row_id = self.unique(anchor_id(f'{value} {paths[0]}'))
                        self.index.append({'t': title, 'k': 'route', 'm': value, 'd': self.doc['nav'],
                                           's': self.section, 'x': rest[:180], 'u': f'{self.doc["html"]}#{row_id}'})
                elif self.doc['key'] == 'api':
                    rest = ' '.join(plain(c) for c in cells[1:])
                    row_id = self.unique(anchor_id(f'{self.section} {value}'))
                    self.index.append({'t': value, 'k': 'field', 'd': self.doc['nav'], 's': self.section,
                                       'x': rest[:180], 'u': f'{self.doc["html"]}#{row_id}'})
            is_route = bool(first and first.group(1) in METHODS)
            attrs = (f' id="{row_id}"' if row_id else '') + (' class="route"' if is_route else '')
            out.append(f'<tr{attrs}>')
            for idx, cell in enumerate(cells):
                method = re.fullmatch(r'`([A-Z*]+)`', cell)
                if idx == 0 and method and method.group(1) in METHODS:
                    m = method.group(1)
                    cls = 'any' if m == '*' else m.lower()
                    out.append(f'<td><span class="method method-{cls}">{html.escape(m)}</span></td>')
                else:
                    cell_html = re.sub(r'\s*\((v\d+\.\d+\.\d+)\)', r' <span class="ver-badge">\1</span>', self.inline(cell))
                    out.append(f'<td>{cell_html}</td>')
            out.append('</tr>')
        out.append('</tbody></table></div>')
        return ''.join(out)

    # Code -------------------------------------------------------------------------
    TOKENS = {
        'json': re.compile(r'(?P<key>"(?:\\.|[^"\\])*"(?=\s*:))|(?P<str>"(?:\\.|[^"\\])*")'
                           r'|(?P<num>-?\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b)|(?P<kw>\b(?:true|false|null)\b)'),
        'c': re.compile(r'(?P<com>//[^\n]*|/\*.*?\*/)|(?P<str>"(?:\\.|[^"\\\n])*"|\'(?:\\.|[^\'\\\n])*\'|`(?:\\.|[^`\\])*`)'
                        r'|(?P<kw>\b(?:const|let|var|function|return|if|else|for|while|switch|case|break|async|await|'
                        r'new|class|public|private|void|int|unsigned|long|char|bool|true|false|null|static|'
                        r'include|define|ifdef|endif|import|from|require|try|catch|of|in|typeof)\b)'
                        r'|(?P<num>\b\d+(?:\.\d+)?\b)', re.S),
        'py': re.compile(r'(?P<com>#[^\n]*)|(?P<str>[fb]?"(?:\\.|[^"\\\n])*"|[fb]?\'(?:\\.|[^\'\\\n])*\')'
                         r'|(?P<kw>\b(?:import|from|def|async|await|with|as|for|in|while|if|elif|else|try|except|'
                         r'return|break|pass|True|False|None|not|and|or)\b)|(?P<num>\b\d+(?:\.\d+)?\b)'),
        'sh': re.compile(r'(?P<com>(?:^|(?<=\s))#[^\n]*)|(?P<str>"(?:\\.|[^"\\\n])*"|\'[^\'\n]*\')'
                         r'|(?P<kw>(?:^|(?<=\n))\s*(?:curl|pio|python|pip|git|cd|npm|cp|xcode-select)\b)'
                         r'|(?P<flag>(?<=\s)--?[\w-]+)', re.M),
    }
    LANG = {'json': 'json', 'javascript': 'c', 'js': 'c', 'cpp': 'c', 'c': 'c', 'css': 'c',
            'python': 'py', 'py': 'py', 'bash': 'sh', 'sh': 'sh', 'shell': 'sh', 'ini': 'sh'}
    LABEL = {'json': 'JSON', 'javascript': 'JavaScript', 'js': 'JavaScript', 'cpp': 'C++', 'c': 'C',
             'python': 'Python', 'py': 'Python', 'bash': 'Shell', 'sh': 'Shell', 'shell': 'Shell',
             'ini': 'INI', 'css': 'CSS', 'html': 'HTML', 'markdown': 'Markdown'}

    def highlight(self, code, lang):
        pattern = self.TOKENS.get(self.LANG.get(lang, ''))
        if not pattern:
            return html.escape(code, quote=False)
        out, pos = [], 0
        for m in pattern.finditer(code):
            if m.start() == m.end():
                continue
            out.append(html.escape(code[pos:m.start()], quote=False))
            out.append(f'<span class="tok-{m.lastgroup}">{html.escape(m.group(0), quote=False)}</span>')
            pos = m.end()
        out.append(html.escape(code[pos:], quote=False))
        return ''.join(out)

    def code(self, code, lang):
        no_copy = False
        if lang.endswith('-nocopy') or lang.endswith('+nocopy'):
            no_copy = True
            lang = re.sub(r'[-+]nocopy$', '', lang)
        label = self.LABEL.get(lang, lang.upper() if lang else 'Text')
        if no_copy:
            label = f'{label} (excerpt)'
        attrs = ' data-no-copy' if no_copy else ''
        return (f'<div class="code-block"{attrs}><div class="code-head"><span>{html.escape(label)}</span></div>'
                f'<pre><code class="language-{html.escape(lang or "text")}">{self.highlight(code, lang)}</code></pre></div>')


# --- Page template ------------------------------------------------------------------

def nav_html():
    path = ROOT / 'help.html'
    source = path.read_text(encoding='utf-8')
    m = re.search(r'<nav class="navbar">.*?</nav>', source, re.S)
    return m.group(0)


def footer_html():
    return (ROOT / 'partials/footer.html').read_text(encoding='utf-8').strip()


def sidebar(current, renders):
    parts = ['<div class="dev-side-group"><p class="dev-side-title">Docs</p><ul>']
    for doc in DOCS:
        active = doc is current
        aria = ' aria-current="page"' if active else ''
        parts.append(f'<li><a class="dev-side-doc" href="{doc["html"]}"{aria}>{doc["nav"]}</a>')
        if active:
            sections = [(a, t) for level, a, t in renders[doc['key']].headings if level == 2]
            if sections:
                parts.append('<ul class="dev-side-sections">')
                parts += [f'<li><a href="#{a}">{html.escape(t)}</a></li>' for a, t in sections]
                parts.append('</ul>')
        parts.append('</li>')
    parts.append('</ul></div>')
    parts.append('<div class="dev-side-group"><p class="dev-side-title">For AI agents</p><ul>'
                 '<li><a href="llms.txt">llms.txt</a></li>'
                 '<li><a href="llms-full.txt">llms-full.txt</a></li>'
                 + ''.join(f'<li><a href="developers/{d["md"]}">{d["md"]}</a></li>' for d in DOCS)
                 + '</ul></div>')
    parts.append('<div class="dev-side-group"><p class="dev-side-title">Elsewhere</p><ul>'
                 f'<li><a href="{GITHUB}" target="_blank" rel="noopener">Firmware on GitHub &#8599;</a></li>'
                 '<li><a href="https://github.com/LouisHitchcock/fpvgate-rh-plugin" target="_blank" rel="noopener">RotorHazard plugin &#8599;</a></li>'
                 '<li><a href="firmware-api-key.html">Request API key</a></li>'
                 '<li><a href="docs.html">User documentation</a></li>'
                 '</ul></div>')
    return ''.join(parts)


def page(doc, body, render, renders):
    md_url = f'developers/{doc["md"]}'
    url = f'{SITE}/{doc["html"]}'
    title = html.escape(doc['title'])
    desc = html.escape(doc['description'])
    # Lift the markdown H1 into the page hero, matching docs.html, so the article
    # begins with its sections instead of a second page title.
    h1 = re.search(r'<h1 id="([^"]+)">(.*?)</h1>', body, re.S)
    if h1:
        hero_id, hero_title = h1.group(1), h1.group(2)
        body = (body[:h1.start()] + body[h1.end():]).strip('\n')
    else:
        hero_id, hero_title = doc['key'], html.escape(doc['nav'])
    ld = json.dumps({
        '@context': 'https://schema.org', '@type': 'TechArticle', 'headline': doc['title'],
        'description': doc['description'], 'url': url, 'inLanguage': 'en',
        'encoding': {'@type': 'MediaObject', 'encodingFormat': 'text/markdown', 'contentUrl': f'{SITE}/{md_url}'},
        'isPartOf': {'@type': 'WebSite', 'name': 'FPVGate', 'url': SITE},
    }, indent=1)
    return f'''<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>{title}</title>
<meta name="description" content="{desc}">
<link rel="canonical" href="{url}">
<!-- AI agents and tools: this page is generated from markdown. Fetch {SITE}/{md_url} for the source,
     {SITE}/llms.txt for the index of developer docs, or {SITE}/llms-full.txt for all of them in one file. -->
<link rel="alternate" type="text/markdown" href="{md_url}" title="{html.escape(doc['nav'])} (Markdown)">
<link rel="alternate" type="text/plain" href="llms.txt" title="llms.txt">
<meta property="og:type" content="article">
<meta property="og:title" content="{title}">
<meta property="og:description" content="{desc}">
<meta property="og:url" content="{url}">
<meta property="og:image" content="{SITE}/images/social/docs.png">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="{title}">
<meta name="twitter:description" content="{desc}">
<meta name="twitter:image" content="{SITE}/images/social/docs.png">
<link rel="icon" type="image/png" href="logo-black.png">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;500;600;700&family=IBM+Plex+Mono:wght@400;500&display=swap">
<script>(function(){{try{{var t=localStorage.getItem('fpvgate-theme');document.documentElement.setAttribute('data-theme',t||(matchMedia('(prefers-color-scheme: light)').matches?'light':'dark'));}}catch(e){{document.documentElement.setAttribute('data-theme','dark');}}}})();</script>
<link rel="stylesheet" href="styles.css?v=20261209-docs191">
<link rel="stylesheet" href="developers.css?v={ASSET_VERSION}">
<script type="application/ld+json">
{ld}
</script>
</head>
<body class="dev-page" data-doc="{doc['key']}" data-markdown="{md_url}">
{nav_html()}
<section class="docs-hero">
<div class="container">
<h1 id="{hero_id}">{hero_title}</h1>
<p class="subtitle">{html.escape(doc['summary'])}</p>
</div>
</section>
<div class="dev-shell">
<aside class="dev-side" id="dev-side" aria-label="Developer docs">
<div class="dev-side-inner">{sidebar(doc, renders)}</div>
</aside>
<main class="dev-main" id="main">
<div class="dev-toolbar">
<button class="dev-menu-btn" type="button" data-dev-menu aria-controls="dev-side" aria-expanded="false">Menu</button>
<button class="dev-search-btn" type="button" data-dev-search>
<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
<span>Search endpoints &amp; docs</span><kbd>/</kbd></button>
<div class="dev-actions" role="group" aria-label="Markdown">
<button type="button" class="dev-action" data-copy-md>Copy Markdown</button>
<a class="dev-action" href="{md_url}">View .md</a>
<a class="dev-action" href="{md_url}" download>Download</a>
</div>
</div>
<article class="dev-content">
{body}
</article>
<nav class="dev-pager" aria-label="Pages">{pager(doc)}</nav>
</main>
</div>
<div class="dev-search" id="dev-search" hidden>
<div class="dev-search-panel" role="dialog" aria-modal="true" aria-label="Search developer docs">
<input type="search" id="dev-search-input" placeholder="Search routes, events, fields and sections" autocomplete="off" spellcheck="false" aria-controls="dev-search-results">
<ul id="dev-search-results" role="listbox"></ul>
<p class="dev-search-foot"><kbd>&uarr;</kbd><kbd>&darr;</kbd> to move &middot; <kbd>Enter</kbd> to open &middot; <kbd>Esc</kbd> to close</p>
</div>
</div>
{footer_html()}
<script src="developers.js?v={ASSET_VERSION}"></script>
<script src="theme.js"></script>
</body>
</html>
'''


def pager(doc):
    i = DOCS.index(doc)
    out = []
    if i > 0:
        p = DOCS[i - 1]
        out.append(f'<a class="prev" href="{p["html"]}"><span>Previous</span>{p["nav"]}</a>')
    if i < len(DOCS) - 1:
        n = DOCS[i + 1]
        out.append(f'<a class="next" href="{n["html"]}"><span>Next</span>{n["nav"]}</a>')
    return ''.join(out)


def llms_txt(texts):
    lines = [
        '# FPVGate',
        '',
        '> FPVGate is an open-source ESP32 lap timer for FPV drone racing. Each gate serves a local, '
        'unauthenticated HTTP/JSON, WebSocket and Server-Sent Events API (Timing API v1 in v1.9.1) for timing, '
        'scoring, overlay and race-control integrations. Legacy bridge routes are also documented for older clients.',
        '',
        'Start with the quickstart, then use the API reference for exact routes, fields and status codes. '
        'Reach the gate at http://192.168.4.1 on its hotspot, http://192.168.7.1 over USB on Windows/Linux, '
        'or discover it via UDP broadcast FPVGATE_DISCOVER_V1 on port 39491.',
        '',
        '## Developer docs',
        '',
    ]
    for d in DOCS:
        lines.append(f'- [{d["nav"]}]({SITE}/developers/{d["md"]}): {d["summary"]}')
    lines += [
        '',
        '## Optional',
        '',
        f'- [All developer docs in one file]({SITE}/llms-full.txt): the three documents above, concatenated.',
        f'- [Firmware source]({GITHUB}): ESP32 firmware, web UI and the authoritative docs folder.',
        f'- [User documentation]({SITE}/docs.html): hardware, wiring, settings and calibration for gate owners.',
        '',
    ]
    full = ['# FPVGate developer documentation', '',
            f'Source: {SITE}/llms.txt. Each section below is a separate document.', '']
    for d in DOCS:
        full += ['', '---', '', f'<!-- {SITE}/developers/{d["md"]} -->', '', texts[d['key']].rstrip(), '']
    return '\n'.join(lines), '\n'.join(full).rstrip() + '\n'


def build():
    outputs, renders, bodies, texts = {}, {}, {}, {}
    for doc in DOCS:
        text = (SRC / doc['md']).read_text(encoding='utf-8-sig')
        texts[doc['key']] = text
        render = Renderer(doc)
        bodies[doc['key']] = render.blocks(text.replace('\r\n', '\n').split('\n'))
        renders[doc['key']] = render
    index = []
    for doc in DOCS:
        outputs[ROOT / doc['html']] = page(doc, bodies[doc['key']], renders[doc['key']], renders)
        index += renders[doc['key']].index
    outputs[SRC / 'search-index.json'] = json.dumps(index, separators=(',', ':'), ensure_ascii=False) + '\n'
    short, full = llms_txt(texts)
    outputs[ROOT / 'llms.txt'] = short
    outputs[ROOT / 'llms-full.txt'] = full
    return outputs


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--import', dest='source', type=Path, help='FPVGate docs folder to import from')
    parser.add_argument('--check', action='store_true', help='exit 1 if generated files are out of date')
    args = parser.parse_args()
    if args.source:
        import_docs(args.source)
    stale = []
    for path, content in build().items():
        current = path.read_text(encoding='utf-8') if path.exists() else None
        if current != content:
            stale.append(path.relative_to(ROOT).as_posix())
            if not args.check:
                path.write_text(content, encoding='utf-8', newline='\n')
    if args.check:
        print('Developer docs out of date: ' + ', '.join(stale) if stale else 'Developer docs up to date.')
        return 1 if stale else 0
    print(f'Wrote {len(stale)} file(s).' if stale else 'Developer docs already up to date.')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
