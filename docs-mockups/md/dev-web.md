# Web interface development

Editing data/, LittleFS gzip staging, C5 lap arrays, themes and i18n locale keys.

### How `data/` is packaged into LittleFS

All HTML, CSS, JavaScript and locale JSON files in `data/` remain uncompressed
in Git. Whenever you run `pio run -e <ENV> -t buildfs` or `-t uploadfs`,
`scripts/gzip_assets.py` automatically compresses eligible text assets larger
than 1 KB into `.pio/build/<ENV>/data_gz/` with `mtime=0` (for reproducible
builds) and points LittleFS at that staged directory. You never need to create
or commit `.gz` files by hand.

### Iterating on the web UI

1. **Fastest full-stack test against hardware:** edit files in `data/`, run
   the relevant Jest test locally (`npm test --prefix tests`), then upload the
   filesystem to your bench gate (back up config first):

```bash
pio run -e FPVGateC5MKAIO -t uploadfs
```

   Hard-refresh the browser (`Ctrl+Shift+R`) on `http://192.168.7.1`.

2. **Local iteration without editing request URLs:** do not add a temporary
   `const API_BASE = ...` constant inside `data/script.js` (relative requests
   and SSE paths in `data/` do not read it, and temporary URL edits are easy to
   commit by mistake). Instead, serve `data/` behind a tiny local reverse proxy
   that forwards `/api/*`, `/config`, `/events`, `/timer/*`, `/races`,
   `/tracks` and `/led/*` to `http://192.168.7.1`, or run `tests/` with JSDOM
   fixtures for pure UI logic. Always verify at least one live request and SSE
   event against a real gate before opening a pull request.

### Working with C5 lap arrays and Gate 1

In C5 mode, `data/c5-multipilot.js` stores laps **per pilot slot** rather than
in a single global array, and index `0` is always **Gate 1** (holeshot), not
Lap 1. Counted lap times begin at index `1`, and discarded crossings are
tracked separately so folding a false crossing preserves total elapsed time:

```javascript
/**
 * Sum completed lap times (excluding Gate 1) for one pilot slot.
 * Raw laps are milliseconds; index 0 is Gate 1.
 */
function sumCompletedLapMs(slotLapsMs, discardedIndices = new Set()) {
  if (!Array.isArray(slotLapsMs) || slotLapsMs.length <= 1) {
    return 0;
  }
  let total = 0;
  for (let i = 1; i < slotLapsMs.length; i++) {
    if (!discardedIndices.has(i)) {
      total += Number(slotLapsMs[i]) || 0;
    }
  }
  return total;
}

// Normal slot: Gate 1 = 2000 ms, Lap 1 = 10200 ms, Lap 2 = 9800 ms -> 20000 ms
// Empty or Gate-1-only slot ([2000]) -> 0 ms
// Multi-pilot heat: call sumCompletedLapMs() per slot in race.pilots
```

### Adding or editing a theme

All 23 built-in themes live in `data/style.css` (there is no `data/themes.css`)
as `[data-theme="<id>"]` blocks overriding the CSS custom properties defined on
`:root`:

```css
/* Add inside data/style.css */
[data-theme="dark-slate"] {
  --primary-color: #38bdf8;
  --primary-color-dark: #0284c7;
  --secondary-color: #64748b;
  --background-color: #0f172a;
  --bg-primary: #0f172a;
  --bg-secondary: #1e293b;
  --text-color: #e2e8f0;
  --border-color: #334155;
  --table-even-bg: #162032;
  --tabcontent-bg: #162032;
}
```

Then add `<option value="dark-slate">Dark Slate</option>` inside
`#themeSelect` in `data/index.html`, and verify theme preload behaviour with
`npx --prefix tests jest preload-theme.test.js`.

### Adding a translated UI string (`data-i18n`)

1. Add a `data-i18n` attribute to the element in `data/index.html`, for
   example:

```html
<span data-i18n="settings.eth.identity_title">Gate Identity</span>
```

2. Add the matching key to `data/locales/en.json` and the four translated
   locales (`de.json`, `es.json`, `fr.json`, `zh-CN.json`).
3. Run the locale verification test from the repository root:

```bash
npx --prefix tests jest locales.test.js
```

`tests/locales.test.js` parses every JSON file in `data/locales/` and fails if
any `data-i18n*` attribute in `data/index.html` or `settings.redesign.*` key in
`data/settings-ui.js` is missing from `en.json`.

---
