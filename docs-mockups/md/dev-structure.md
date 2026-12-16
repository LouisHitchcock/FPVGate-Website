# Project structure

Repository entry points, firmware modules, web assets, targets and tests.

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
