# FPVGate Development Guide

Build, test and contribute to FPVGate firmware (`v1.9.1`) and its embedded web
interface. Every command, target name and file path on this page is verified
against the `v1.9.1-rc.2` source tree (`b88c114b`).

---

## Development Setup

### Prerequisites

Install the tools required for the part of the codebase you are changing:

| Tool | Verified version | Used for |
| --- | --- | --- |
| **PlatformIO Core** | `6.1.18` (CLI or VS Code extension) | Building S3 firmware and LittleFS images |
| **Git** | `2.30+` | Cloning and branching the repository |
| **Python** | `3.11+` | Packaging scripts, Python unit tests and optional audio tools |
| **Node.js** | `24+` (includes `npm`) | Jest frontend tests, native `node --test` checks and live API smoke tests |
| **C++17 compiler (`g++`)** | GCC `11+` (MinGW-w64 / MSYS2 on Windows, `g++` on Linux/macOS) | Host-side C++ timing, Event Director and config tests |

### Clone the repository first

Clone the repository and move into the working directory before installing any
dependencies or running build commands:

```bash
git clone https://github.com/LouisHitchcock/FPVGate.git
cd FPVGate
```

### Install PlatformIO Core

Use either the VS Code extension or the standalone CLI:

- **VS Code:** install the **PlatformIO IDE** extension, open the `FPVGate`
  folder, and wait for PlatformIO to finish initialising.
- **CLI (matches CI):**

```bash
python -m pip install platformio==6.1.18
```

On Windows, run PlatformIO commands from **PowerShell** (or Command Prompt),
not Git Bash. PlatformIO's `esptool` package installation and `buildfs` steps
fail under MSYS/Git Bash.

### Install test and optional tool dependencies

Firmware compilation needs only PlatformIO. Install additional dependencies
only for the workflows you run:

```bash
# Frontend and config test suite (Jest + jsdom)
npm install --prefix tests

# Optional: voice-pack generation and serial flashing scripts
python -m pip install esptool pyserial elevenlabs
```

---

## Building from Source

### Choose the right PlatformIO environment

PlatformIO environments live in `targets/*.ini` and are included automatically
by `platformio.ini`. Do not replace the checked-in target definitions with a
generic `[env:...]` block: each target pins tested framework, library and USB
driver settings (`espressif32@6.9.0`, `AsyncTCP@3.5.0`,
`ESPAsyncWebServer@3.12.1`, `ArduinoJson@7.2.0`, `ElegantOTA@3.1.7`,
`FastLED@3.10.3`).

Note that an environment name (such as `ESP32S3`) is distinct from the
PlatformIO board identifier inside it (`esp32-s3-devkitc-1`).

| PlatformIO environment (`-e`) | Board identifier | Flash | Scope |
| --- | --- | --- | --- |
| `FPVGateC5MKAIO` | `seeed_xiao_esp32s3` | 8 MB | Shipping prebuilt (C5MK multi-pilot AIO) |
| `FPVGateAIO` | `seeed_xiao_esp32s3` | 8 MB | Shipping prebuilt (Novacore AIO) |
| `SeeedXIAOESP32S3` | `seeed_xiao_esp32s3` | 8 MB | Shipping DIY target |
| `ESP32S3` | `esp32-s3-devkitc-1` | 8 MB (N8, no PSRAM) | Shipping DIY target (DevKitC-1 N8) |
| `WaveshareS3ETH` | `esp32-s3-devkitc-1` | 16 MB (8 MB OPI PSRAM) | Shipping DIY target (W5500 Ethernet) |
| `XIAOS3Plus` | `seeed_xiao_esp32s3` | 16 MB | Community target (build from source, no USB net) |
| `LilyGOTEnergyS3` | `esp32-s3-devkitc-1` | 8 MB | Community target (build from source, no USB net) |

If you already have a working gate connected, query `GET /api/system/info` and
read the `board` field to confirm which environment to build:

```bash
curl http://192.168.7.1/api/system/info
```

### Build application and filesystem images

Compiling locally does not touch any connected hardware. From the repository
root, build both the application binary and the matching compressed LittleFS
filesystem image:

```bash
# Example: 8 MB ESP32-S3 DevKitC-1 N8
pio run -e ESP32S3
pio run -e ESP32S3 -t buildfs

# Example: FPVGate C5MK AIO
pio run -e FPVGateC5MKAIO
pio run -e FPVGateC5MKAIO -t buildfs
```

A successful build writes both artefacts under `.pio/build/<ENV>/`:

- `.pio/build/<ENV>/firmware.bin` (application image)
- `.pio/build/<ENV>/littlefs.bin` (pre-gzipped web interface from `data/`)
- `.pio/build/<ENV>/bootloader.bin` and `.pio/build/<ENV>/partitions.bin`

### Upload to a connected board

> **Back up before running `uploadfs`:** uploading a LittleFS image replaces
> the internal flash filesystem (which holds LittleFS-stored web assets and
> any fallback config or history stored in internal flash when no microSD card
> is fitted). Download a configuration backup from **Configuration -> Firmware
> & backup** and export any saved races or events before flashing.

```bash
# Upload application firmware only (keeps existing LittleFS image)
pio run -e FPVGateC5MKAIO -t upload

# Upload matching LittleFS web interface
pio run -e FPVGateC5MKAIO -t uploadfs

# Specify a serial port explicitly when more than one board is attached
pio run -e FPVGateC5MKAIO -t upload --upload-port COM18
pio run -e FPVGateC5MKAIO -t uploadfs --upload-port COM18
```

When you change files in `data/`, run `-t uploadfs` for the same `-e <ENV>` so
the web UI stays matched to the application binary.

### Full wired recovery with `esptool`

Do **not** run `erase_flash` followed by writing `firmware.bin` to `0x0`. On
ESP32-S3, `0x0` holds the second-stage bootloader (`bootloader.bin`), while the
application starts at `0x10000`. Writing `firmware.bin` to `0x0` leaves the
board unable to boot.

If you need a clean recovery flash (or an upgrade from `v1.7.x`), back up your
config first, keep a known-good official release bundle on hand, and flash all
five matching images (`bootloader`, `partitions`, `boot_app0.bin`, `firmware`,
and `littlefs`) at the exact board offsets listed in
[Firmware releases and OTA updates](api-reference.md#14-firmware-releases-and-ota-updates).

---

## Project Structure

### Repository entry points

The active `v1.9.1` codebase splits firmware into focused PlatformIO libraries
under `lib/`, uncompressed web sources under `data/`, board definitions under
`targets/` and automated host tests under `tests/`:

```text-nocopy
FPVGate/
├── src/
│   └── main.cpp                  # FreeRTOS setup, main loop and subsystem wiring
├── lib/
│   ├── VERSION/version.h         # Authoritative FPVGATE_VERSION and stage macros
│   ├── CONFIG/                   # Pin maps per board, EEPROM config (v26) and JSON I/O
│   ├── C5LINK/                   # ESP32-C5 UART protocol (921600 8N1) & multi-pilot detector
│   ├── RX5808/                   # RX5808 SPI tuner and Novacore receiver filtering
│   ├── LAPTIMER/                 # Single-pilot RSSI crossing detector and calibration
│   ├── RACECONTROL/              # C5 gate-managed race lifecycle, Practice Mode & lap edits
│   ├── EVENTDIRECTOR/            # /event.json (schema v3), schedule progression & review
│   ├── RACEHISTORY/              # Saved race store, pagination and binary RSSI traces
│   ├── WEBSERVER/                # webserver.cpp (UI/legacy routes) & api_v1.cpp (Timing API v1)
│   ├── USBNET/                   # TinyUSB RNDIS + CDC composite networking (192.168.7.1)
│   ├── ETHNET/                   # W5500 wired Ethernet stack (WaveshareS3ETH only)
│   ├── STORAGE/                  # microSD + LittleFS mount, atomic file replacement & logs
│   ├── SELFTEST/                 # 18 baseline + conditional C5 identity self-test suite
│   ├── ELRSBACKPACK/             # ExpressLRS backpack binding & race switch control (NVS)
│   ├── RGBLED/ & WEBHOOK/        # Onboard WS2812 strips and remote LED controller triggers
│   ├── BUZZER/, LED/, BATTERY/, TRACKMANAGER/, TRANSPORT/, DEBUG/
│   └── Optional / disabled: LCD_UI (Waveshare LCD), AUDIO (I2S disabled), NODEMODE (disabled)
├── data/                         # Uncompressed web UI (gzipped at buildfs time)
│   ├── index.html                # Main single-page app shell
│   ├── style.css                 # Layout + all 23 [data-theme="..."] definitions
│   ├── script.js                 # Core UI, audio beeps, SSE client and legacy calibration
│   ├── c5-multipilot.js          # C5 multi-pilot race table, live edits and calibration
│   ├── event.js, event-director-ui.js, event-graph.js, event-graph.css
│   ├── settings-ui.js, receiver-tuning.js, race-trace.js, history-ui.js, audio-announcer.js
│   ├── osd.html, vert-osd.html, handcamOverlay.html, rssi-debug.html
│   └── locales/{en,de,es,fr,zh-CN}.json
├── scripts/
│   ├── gzip_assets.py            # Pre-compresses data/ into .pio/build/<ENV>/data_gz/
│   └── patch_async_sse_modern.py # Cross-task SSE locking patch for ESPAsyncWebServer
├── targets/                      # Per-board PlatformIO .ini files and partition CSVs
├── tests/                        # Jest, Node, Python, Playwright and native C++17 harnesses
└── tools/                        # package_release.py, soak tests and diagnostics utilities
```

### Data path from RF sample to browser and API

1. **Receiver input:** on C5 boards, `lib/C5LINK` reads 921600-baud UART1
   frames from the ESP32-C5 scanner (`C5Link`), applies the board filter
   (`shared-median` 95 ms on `FPVGateC5MKAIO`), and feeds `C5MultiPilot`. On
   single-pilot boards, `RX5808` samples the ADC and feeds `LapTimer`.
2. **Crossing detection:** when a slot crosses above `enter`, tracks peak or
   plateau midpoint, and stays below `exit` (for 300 ms on C5), the detector
   finalises a pass with microsecond timestamps (`us`, `levelUs`, `enterUs`,
   `exitUs`).
3. **Race state and storage:** `C5RaceControl` (or `LapTimer`) records the lap,
   updates `EventDirector` when an Event Mode heat is running, and writes the
   finished race and optional binary RSSI trace through `RaceHistory` and
   `Storage` (SD card first, LittleFS fallback).
4. **Live delivery:** `lib/WEBSERVER/api_v1.cpp` appends finalised passes to
   the 64-entry Timing API v1 ring and streams `pass`, `enter`, `exit`, `rssi`,
   `rssiBatch` and `race` frames over WebSocket (`/api/v1/ws`) and SSE
   (`/api/v1/events`). Legacy UI views subscribe to `/events` (`webserver.cpp`).

### USB networking vs serial transport

Do not confuse the two USB interfaces exposed by shipping ESP32-S3 targets:

- **USB networking (`lib/USBNET`):** exposes a TinyUSB RNDIS network adapter on
  Windows and Linux so the browser and API clients talk standard HTTP,
  WebSocket and SSE to `http://192.168.7.1`.
- **USB serial CDC (`lib/TRANSPORT`):** provides serial debug output at
  `460800` baud and an optional line-delimited JSON command/event channel over
  the COM port.

Serial CDC command lines are single-line JSON objects; outbound events use an
`EVENT:` text prefix followed by a JSON object on the same line:

```text-nocopy
{"method":"POST","path":"/timer/start","data":{}}
EVENT:{"type":"raceState","data":{"state":"running","elapsedMs":0}}
```

---

## Firmware Development

### Task layout and runtime boundaries

- The Arduino `loopTask` runs on core 1 with a 16 KB stack
  (`SET_LOOP_TASK_STACK_SIZE(16384)` in `src/main.cpp`).
- `AsyncTCP` runs on core 0 (`-DCONFIG_ASYNC_TCP_RUNNING_CORE=0`, queue size
  `256`).
- All audio callouts and browser crossing beeps are rendered in the **browser**
  (`data/script.js` and `data/audio-announcer.js`), not on the ESP32-S3. The
  gate itself only drives its onboard passive piezo buzzer (`lib/BUZZER`,
  2700 Hz PWM when `BUZZER_PASSIVE=1`) and serves recorded MP3 voice clips from
  the microSD card.

### Worked example: expose a field in `GET /api/system/info`

This walkthrough traces a real route in the `v1.9.1-rc.2` tree so you can see
how firmware data flows from C++ to the web UI without inventing APIs:

1. **Inspect the owning module:** system health and flash slot metadata are
   assembled in `lib/WEBSERVER/webserver.cpp` inside the `/api/system/info`
   handler using ArduinoJson 7 (`JsonDocument`).
2. **Add a read-only field in `lib/WEBSERVER/webserver.cpp`** (partial excerpt,
   not standalone):

```cpp-nocopy
server.on("/api/system/info", HTTP_GET, [this](AsyncWebServerRequest *request) {
    JsonDocument doc;
    doc["version"] = FPVGATE_VERSION_STRING();
    doc["board"] = BOARD_NAME;
    doc["heapFree"] = ESP.getFreeHeap();
    doc["heapLargest"] = ESP.getMaxAllocHeap();
    // Add your new read-only diagnostic field here:
    doc["buildStage"] = FPVGATE_VERSION_STAGE;

    String out;
    serializeJson(doc, out);
    request->send(200, "application/json", out);
});
```

3. **Consume it in Diagnostics (`data/script.js`):** the Diagnostics tab polls
   `/api/system/info` every 1.5 seconds and renders the response inside
   `#diagS3Body`. Display the new field defensively with a fallback
   (`info.buildStage || 'release'`) so older firmware builds do not break the
   UI.
4. **Build, upload and verify before/after output:**

```bash
pio run -e FPVGateC5MKAIO -t upload
curl -s http://192.168.7.1/api/system/info
```

Before your change, the JSON object begins with `"version":"1.9.1-rc.2"`. After
uploading, the same request includes `"buildStage":"rc.2"`, and the Diagnostics
card shows the new value on the next 1.5-second poll.

### Serial monitor and baud rates

Shipping ESP32-S3 targets configure `SERIAL_BAUD 460800` in
`lib/DEBUG/debug.h` and `monitor_speed = 460800` in `targets/*.ini`. Always
pass `-e <ENV>` so PlatformIO selects the target's configured speed instead of
defaulting to `9600` or `115200`:

```bash
# Application logs on S3 targets (460800 baud)
pio device monitor -e FPVGateC5MKAIO --port COM18

# ESP32-S3 ROM bootloader or ESP32-C5 receiver console (115200 baud)
pio device monitor -b 115200 --port COM18
```

Boot ROM messages (`ESP-ROM:esp32s3-...`) always print at `115200` baud before
`setup()` switches the serial port to `460800` baud, so brief garbled bytes at
reset are normal when monitoring at `460800`.

### Logging and memory checks

- Use the `DEBUG(...)` macro defined in `lib/DEBUG/debug.h` (backed by
  `debuglogger.h`) rather than raw `Serial.println()` calls. Messages go to
  both serial and the in-memory ring buffer read by `GET /api/log` and the
  Diagnostics Live Event Monitor.
- Watch internal heap and fragmentation directly via `GET /api/system/info`
  (`heapFree`, `heapLow`, `heapLargest`, `psramFree`, `busyRefusals`). For
  example, if `heapLargest` drops below `24576` bytes, `/api/v1/ws` refuses new
  WebSocket clients with close code `1013`, telling you to reduce stack or
  temporary buffer allocations before chasing a networking bug.
- Prefer fixed buffers and `JsonDocument` (ArduinoJson 7) scoped inside request
  handlers rather than growing global `String` objects.

---

## Web Interface Development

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

## Testing

### Automated test matrix

FPVGate ships host-side tests across Jest, Node, Python and native C++17, plus
optional live-gate and browser checks. Run all commands from the repository
root:

| Suite | Command | Dependencies | Hardware needed? | What it covers |
| --- | --- | --- | --- | --- |
| **Jest frontend & C++ config/storage** | `npm test --prefix tests -- --runInBand` | Node 24+, `npm install --prefix tests`, `g++` | No | Browser beeps, locales, Event Director, lap discard, C5 calibration preview, OTA size guard, `config-c5mk-aio.test.js` (compiles `Config` for all 6 shipping boards), `storage-replacement.test.js` |
| **FPVScores offline export** | `node --test tests/event-fpvscores.test.mjs` | Node 24+ | No | Event JSON to FPVScores export payload |
| **Python uploader & release contracts** | `python -m unittest discover -s tests -p "test_*release.py" -v` and `python -m unittest discover -s tests -p test_fpvscores_uploader.py -v` | Python 3.11+ | No | `package_release.py` manifest/offsets, R2 delivery checks, FPVScores uploader |
| **Native C++ eight-slot C5 test** | `bash tests/native/build_c5_slot_test.sh` | `g++` (C++17), Bash | No | Eight clock-mapped C5 slots with legacy EMA and 95 ms shared-median filters |
| **Native C++ lap discard** | `./tests/native/build_lap_discard.ps1` | `g++`, PowerShell | No | Production `C5RaceControl` lap discard/restore folding |
| **Native C++ race control & Event Director** | `./tests/native/build_race_control.ps1` and `./tests/native/build_event_director.ps1` | `g++`, PowerShell, ArduinoJson headers | No | Gate completion, RH pass continuation, Event schedule progression and journal recovery |
| **Native RH timing simulator** | `bash tests/native/build_rh_timing_sim.sh` | `g++`, Bash | No | Runs production `lib/C5LINK/c5multipilot.*` on PC for RotorHazard timing parity |
| **Post-soak Python diagnostics** | `python -m unittest discover -s tests/native -p test_post_soak_diagnostics.py -v` | Python 3.11+ | No | Post-soak trace diagnostics (cross-repo cases skip unless `RH_SOURCE`/`C5_SOURCE` are set) |
| **Live Timing API v1 smoke test** | `node tests/api-v1-live.mjs http://192.168.7.1` | Node 24+ | **Yes (live v1.9.1 gate)** | End-to-end `/api/v1/info`, WebSocket `hello`/`ping`/`replay`, slots and pass checks |
| **Browser UI checks** | `node tests/browser/history-ui.cjs` and `node tests/browser/mobile-ui.cjs` | Node 24+, Playwright | Optional / mock or live gate | History filters and responsive mobile layouts |

### Quick first test: browser beep parity

Running a single isolated Jest file takes under two seconds and is a good check
that your local test environment works:

```bash
npx --prefix tests jest browser-beep.test.js
```

Expected passing output:

```text-nocopy
PASS tests/browser-beep.test.js
  ✓ default and unknown style null preserve the classic crossing beep
  ✓ soft preset is scheduled and does not change the race start tone
  ✓ preview and crossing tones wait for suspended browser audio to resume
  ✓ muted style silences crossing beeps and the race start tone
```

If someone accidentally changed the `classic` crossing frequency in
`data/script.js` from `330` Hz to `880` Hz, Jest fails immediately with
`Expected: 330 / Received: 880` on the classic crossing beep assertion.

### Hardware bench verification cases

Before merging firmware changes that affect hardware, timing or storage, verify
each case on a connected board and confirm its explicit pass proof:

1. **Connectivity:** open `http://192.168.4.1` (hotspot) and `http://192.168.7.1`
   (Windows/Linux USB). Pass proof: `GET /api/system/info` returns HTTP `200`
   with the expected `version` and `board`.
2. **Self-test and C5 link:** run `Run all tests` and `Run C5 Checks` in
   **Configuration -> Diagnostics**. Pass proof: zero `fail` statuses, C5
   reports `online: true`, `hearsS3: true` and `0` UART errors.
3. **Lap detection (real VTX):** fly three passes at race power after
   calibration. Pass proof: crossing 1 records Gate 1, crossings 2 and 3 record
   Lap 1 and Lap 2 with zero double counts.
4. **Configuration persistence:** change `minLap`, save and reboot the gate.
   Pass proof: `GET /config` returns the saved value after reboot.
5. **History and traces:** stop a timed race and open **Race History**. Pass
   proof: the race appears with accurate lap times, exports cleanly to JSON,
   and opens in Visual Marshal when a trace was recorded.
6. **Offline voice pack:** download a voice pack, disconnect from the internet
   and press `Test Callout`. Pass proof: spoken audio plays from IndexedDB
   without network errors.

### Detector simulation vs synthetic API tests

Separate the three levels of timing verification:

- **Host C++ detector tests (`tests/native/`):** feed deterministic RSSI curves
  directly into the production detector. Always start and end each simulated
  pass cleanly **below `exit`** and include dwell time below `exit` (at least
  300 ms on C5) so the crossing closes cleanly before the next pass begins:

```cpp-nocopy
// Example RSSI sweep for enter = 72, exit = 68 (0-255 display scale).
// Starts at noise floor 45 (below exit), peaks at 155, returns to 45 and
// dwells below exit for 400 ms before the next pass.
const uint8_t kFloor = 45;
const uint8_t kPeak = 155;
uint64_t tUs = 1000000;

for (int pass = 0; pass < 5; pass++) {
    for (int r = kFloor; r <= kPeak; r += 10) {
        feedSample(slot, tUs, r);
        tUs += 20000; // 20 ms step
    }
    for (int r = kPeak; r >= kFloor; r -= 10) {
        feedSample(slot, tUs, r);
        tUs += 20000;
    }
    for (int dwell = 0; dwell < 20; dwell++) {
        feedSample(slot, tUs, kFloor); // 400 ms dwell below exit (68)
        tUs += 20000;
    }
}
// Assert: 5 finalised crossings (Gate 1 + 4 timed laps).
```

- **Synthetic Timing API events (`POST /api/v1/passes/test`):** tests your
  external client's WebSocket, SSE and replay handling without touching the RF
  receiver or the gate's internal race table.
- **Physical RF testing:** required to qualify antenna placement, adjacent-slot
  cross-talk, real VTX power levels and microSD write latency.

---

## Contributing

### Contributor pull request workflow

1. **Fork and clone** the repository, then enter the directory before creating
   your branch:

```bash
git clone https://github.com/YOUR_USERNAME/FPVGate.git
cd FPVGate
git checkout -b fix/your-short-topic
```

2. **Make a focused change** and run the matching checks before committing. For
   example, for a web UI or locale fix:
   - Edit the specific file(s) in `data/` (for example `data/index.html` and
     `data/locales/*.json`).
   - Run `npm test --prefix tests -- --runInBand`.
   - Build both `ESP32S3` and `FPVGateC5MKAIO` (app + `buildfs`) if you touched
     firmware or shared headers.
3. **Commit and push** to your fork:

```bash
git add <changed-files>
git commit -m "Fix: concise description of the change"
git push origin fix/your-short-topic
```

4. **Open a pull request against `main`.** The `Contributor validation` GitHub
   Actions workflow (`.github/workflows/contributor-validation.yml`)
   automatically runs:
   - Jest (`npm test --prefix tests -- --runInBand`),
   - native C++ checks (`build_c5_slot_test.sh`, `build_lap_discard.ps1`),
   - Node and Python contract tests (`event-fpvscores.test.mjs`,
     `test_fpvscores_uploader.py`, `test_*release.py`), and
   - full application + LittleFS builds for `ESP32S3` and `FPVGateC5MKAIO`.

Include in your PR description which board(s) you tested on (if hardware was
involved), the commands you ran and before/after behaviour.

### Code style

- **C++ (`src/`, `lib/`):** `PascalCase` for classes and structs, `camelCase`
  for functions and variables, `UPPER_SNAKE_CASE` for macros and compile-time
  constants. Keep interrupt and high-rate receiver paths free of heap
  allocations.
- **JavaScript (`data/`):** `camelCase` for functions and variables, plain ES
  syntax without an external bundler step so `data/` stays directly readable
  and gzippable by `scripts/gzip_assets.py`.
- **Documentation:** British English, sentence-case headings, exact on-screen
  labels and API field names, and verified commands only.

---

## Release Process

### Version numbering and source of truth

FPVGate follows semantic versioning (`MAJOR.MINOR.PATCH`, with optional stage
tags such as `rc.2`). The single source of truth for the firmware version is
`lib/VERSION/version.h` (not `platformio.ini`):

```cpp-nocopy
#define FPVGATE_VERSION "1.9.1"
#define FPVGATE_VERSION_STAGE "rc.2"
```

When `FPVGATE_VERSION_STAGE` is empty (`""`), `FPVGATE_VERSION_STRING()`
resolves to `"1.9.1"`. When set to `"rc.2"`, it resolves to `"1.9.1-rc.2"`.
ESP32-C5 receiver firmware (`FPVGateC5MK`, e.g. `v1.3.1`) is versioned and
released in its own repository independently of the S3 firmware number.

### Packaging a release locally or in CI

Maintainers build and assemble all six shipping boards with
`tools/package_release.py` (which stays in step with
`.github/workflows/manual-release-build.yml` and
`.github/workflows/publish-firmware-r2.yml`):

```bash
# Build all 6 shipping boards (app + littlefs) and generate manifests/checksums
python tools/package_release.py --version v1.9.1

# Re-package already-built .pio/build/<ENV> outputs without recompiling
python tools/package_release.py --version v1.9.1 --skip-build
```

The packaging script builds the shipping release targets (including `ESP32S3`,
`FPVGateAIO`, `FPVGateC5MKAIO`, `SeeedXIAOESP32S3`, `WaveshareS3ETH`) and
writes:

- Matched `bootloader`, `partitions`, `firmware` and `littlefs` binaries plus
  `boot_app0.bin`.
- Board-specific flash instructions generated directly from each target's
  partition CSV (preventing hardcoded offset drift between 8 MB and 16 MB
  boards).
- `SHA256SUMS` digests checked against the staged binaries before upload.

Release acceptance requires exact commit SHA provenance, passing host and CI
builds, matched `firmware.bin` + `littlefs.bin` pairs, SHA-256 verification and
live hardware checks before maintainers publish to Cloudflare R2 and GitHub
Releases. Contributors do not need to run publication workflows.

---

## Troubleshooting Build Issues

Diagnose build and upload failures by stage rather than changing board memory
modes or partition tables blindly. Always start by noting your exact `-e <ENV>`
name, current `git rev-parse --short HEAD` and the **first** error line printed
by PlatformIO.

### Package resolution errors

- **Symptom:** `Error: Could not find the package with 'espressif32' requirements`
  or library version mismatch.
- **Cause:** stale PlatformIO cache or running under MSYS/Git Bash on Windows.
- **Fix:** run from PowerShell (Windows) or a standard shell (Linux/macOS),
  keep the exact pinned versions declared in `targets/*.ini`
  (`espressif32@6.9.0`, `FastLED@3.10.3`, `AsyncTCP@3.5.0`,
  `ESPAsyncWebServer@3.12.1`, `ArduinoJson@7.2.0`, `ElegantOTA@3.1.7`), and
  refresh the environment dependencies:

```bash
pio pkg install -e FPVGateC5MKAIO
```

- **Success signal:** `pio run -e FPVGateC5MKAIO` proceeds directly to
  compiling `.pio/build/FPVGateC5MKAIO/src/main.cpp.o`.

### Compiler errors

- **Symptom:** `fatal error: ArduinoJson.h: No such file or directory` or
  missing header under `lib/`.
- **Cause:** building without `-e <ENV>` (or editing `platformio.ini` instead
  of selecting a checked-in target).
- **Fix:** pass an explicit target (`pio run -e ESP32S3`), and confirm the
  missing file exists in the repository before modifying build flags.
- **Success signal:** zero compiler errors and a clean `Linking .pio/build/<ENV>/firmware.elf` line.

### Linker and memory overflow errors

- **Symptom:** `region 'iram0_0_seg' overflowed` or `section '.flash.text' will not fit`.
- **Do not** add `board_build.arduino.memory_type = qio_opi` or swap partition
  tables as a blanket fix. `ESP32S3` (DevKitC-1 N8) has **no PSRAM**; forcing
  `qio_opi` on an N8 module stops it from booting, and flash partition size is
  a separate constraint from instruction RAM (`iram0_0_seg`).
- **Fix:** inspect what changed since the last clean commit, remove unnecessary
  `IRAM_ATTR` placements from non-ISR functions, and inspect the memory summary
  printed by PlatformIO (`RAM:` and `Flash:` percentages) or the `.map` file.
- **Success signal:** `Checking size .pio/build/<ENV>/firmware.elf` completes
  with `SUCCESS` and `firmware.bin` stays within the 2 MB (`2097152` byte) app
  slot verified by `tests/ota-size-guard.test.js`.

### LittleFS filesystem build or upload errors

- **Symptom:** `Error: File system image not found` or `gzip_assets` fails
  under Git Bash on Windows.
- **Fix:** run from PowerShell and build the filesystem explicitly for the same
  environment before uploading:

```bash
pio run -e FPVGateC5MKAIO -t buildfs
pio run -e FPVGateC5MKAIO -t uploadfs
```

- **Success signal:** `gzip_assets:` prints the compressed KB savings and
  PlatformIO outputs `Building .pio/build/<ENV>/littlefs.bin`.

### USB enumeration and upload errors

- **Symptom:** `A fatal error occurred: Failed to connect to ESP32-S3: No serial data received`
  or `could not open port 'COM18'`.
- **Cause:** charge-only USB cable, plugging into the C5 socket instead of the
  S3 socket on a C5MK AIO, another terminal holding the COM port open, or the
  board not entering download mode.
- **Fix:** close any open serial monitor, confirm you are connected to the S3
  USB-C port with a data cable, pass `--upload-port <PORT>` explicitly, and if
  the port still refuses sync, hold **BOOT**, tap **RESET**, release **BOOT**
  and retry.
- **Success signal:** `Hash of data verified.` followed by `Hard resetting via RTS pin...`.

### Board fails to boot after flashing

- **Symptom:** `Upload` reported `Hash of data verified.`, but no hotspot or
  `192.168.7.1` adapter appears.
- **Cause:** flashing a PSRAM environment (`FPVGateC5MKAIO` / `WaveshareS3ETH`)
  onto a non-PSRAM DevKitC-1 N8, or missing `boot_app0.bin` / `partitions.bin`
  after a chip erase.
- **Fix:** open `pio device monitor -b 115200` and press **RESET** to read the
  ROM boot message, confirm your target matches the physical board, and perform
  a full five-part recovery flash from
  [Firmware releases and OTA updates](api-reference.md#14-firmware-releases-and-ota-updates).

### What to include in a build issue report

When opening a GitHub issue for a build problem, include:

1. Your operating system, shell (for example PowerShell 5.1 on Windows 11) and
   `pio --version`.
2. The commit hash (`git rev-parse --short HEAD`) and exact `-e <ENV>` target.
3. The full command you ran and the **first** error block (not only the final
   `[FAILED]` summary line).
