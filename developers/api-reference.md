# FPVGate API Reference

Unified reference for every HTTP, Server-Sent Events (SSE) and WebSocket route
exposed by FPVGate. This document covers **FPVGate v1.9.1** and the legacy
routes carried forward from **v1.9.0**.

- **Applies to:** FPVGate v1.9.1 (`1.9.1-rc.2` and later) and v1.9.0 (legacy
  routes only).
- **Source of truth:** the `v1.9.1` branch at commit `b88c114b` (`1.9.1-rc.2`).
  Routes, parameters and response shapes are taken directly from that revision.
- **Version tags:** routes marked `v1.9.0` exist in both v1.9.0 and v1.9.1.
  Routes marked `v1.9.1` were added or changed in v1.9.1.
- Build-flag routes are noted inline and summarised in
  [Appendix B. Build-flag routes](#appendix-b-build-flag-routes).

**Where to start:**

- **New timing or scoring client:** start with
  [1. Timing API v1](#1-timing-api-v1-v191) and
  [2. WebSocket and SSE streams](#2-websocket-and-sse-streams-v191).
- **Built-in UI or race-control automation:** see
  [3. Live race and C5 endpoints](#3-live-race-and-c5-endpoints) and
  [5. Race history and Event Director](#5-race-history-and-event-director).
- **Existing RotorHazard or v1.9.0 bridge client:** see
  [11. Legacy pass and RSSI bridge](#11-legacy-pass-and-rssi-bridge).
- **Download official binaries or automate flashing:** see
  [14. Firmware releases and OTA updates](#14-firmware-releases-and-ota-updates).

---

## Conventions

### Base URLs and authentication

| Surface | Base URL | Authentication |
| --- | --- | --- |
| Local gate (Wi-Fi hotspot) | `http://192.168.4.1/` | None; keep on a trusted local network |
| Local gate (USB networking, Windows and Linux) | `http://192.168.7.1/` | None; shipping v1.9.1 ESP32-S3 boards |
| Local gate (Ethernet fallback, Waveshare S3-ETH) | `http://192.168.8.1/` | None; active when no DHCP server responds |
| Local gate (Router LAN / mDNS) | `http://fpvgate.local/` or DHCP IP | None |
| Hosted Firmware Releases API | `https://api.fpvgate.xyz/` | Release index is public; binary downloads require a registered `src` and developer API key |

### Wire conventions

| Item | Behaviour |
| --- | --- |
| Request bodies | JSON (`application/json`) unless a route specifies `application/x-www-form-urlencoded` or raw binary. |
| Response bodies | JSON unless stated. Error shapes vary by route family; see [Appendix A. Error responses](#appendix-a-error-responses). |
| Gate identity (v1.9.1) | `bootId` is an 8-character lowercase hex string (`%08lx`, e.g. `"0b9716c0"`), `uid` is a 12-character lowercase hex string (`%012llx`, e.g. `"a1b2c3d4e5f6"`), and `gateId` is `"fpvgate-" + uid` (e.g. `"fpvgate-a1b2c3d4e5f6"`). |
| Slots | Zero-based. A C5 receiver exposes 8 slots (`0` to `7`); a single-pilot RX5808 or Novacore receiver exposes slot `0`. |
| Clock | Timestamps named `us` or ending in `Us` use the gate's monotonic microsecond clock. `bootId` changes on every reboot. |
| CORS (v1.9.1) | Default headers are attached to **every** HTTP response from the gate (not only `/api` routes): `Access-Control-Allow-Origin: *`, `Access-Control-Allow-Methods: GET,POST,PUT,PATCH,DELETE,OPTIONS`, `Access-Control-Allow-Headers: *`, `Access-Control-Max-Age: 600`, `Access-Control-Allow-Private-Network: true`. Every `OPTIONS` preflight returns `204`. |
| UDP network discovery (v1.9.1) | Broadcast `FPVGATE_DISCOVER_V1` to UDP port `39491` on the local subnet. Each gate replies (rate-limited to once per 20 ms) with JSON containing `uid`, `gateId`, `gateName`, `bootId`, `version`, `board`, `nodesMax`, `rawMax`, `httpPort` and `wsPath`. |

---

## Route map

| Area | Full paths |
| --- | --- |
| [Timing API v1](#1-timing-api-v1-v191) | `/api/v1/info`, `/api/v1/clock`, `/api/v1/passes`, `/api/v1/passes/test`, `/api/v1/slots`, `/api/v1/slots/{n}`, `/api/v1/race`, `/api/v1/race/countdown`, `/api/v1/race/start`, `/api/v1/race/stop`, `/api/v1/race/clear`, `/api/v1/event`, `/api/v1/diagnostics`, `/api/v1/traces`, `/api/v1/traces/{timestamp}`, `/api/v1/race-results` |
| [WebSocket and SSE streams](#2-websocket-and-sse-streams-v191) | `/api/v1/ws` (WebSocket), `/api/v1/events` (SSE), `/events` (legacy SSE) |
| [Live race and C5](#3-live-race-and-c5-endpoints) | `/api/c5/race`, `/api/c5/race/discard`, `/api/c5/race/save`, `/api/c5/race/recalculate`, `/api/c5/race/setLaps`, `/api/c5/addLap`, `/api/c5/discardLap`, `/api/c5/deleteLap`, `/api/c5/trace`, `/api/c5/trace.bin`, `/api/c5/firmware`, `/api/c5/update`, `/api/c5/monitor`, `/api/c5/diagState`, `/api/c5/diagPriority` |
| [Legacy timer](#4-legacy-timer-and-synchronisation-endpoints) | `/timer/start`, `/timer/countdown`, `/timer/stop`, `/timer/lap`, `/timer/addLap`, `/timer/playbackStart`, `/timer/playbackLap`, `/timer/playbackStop`, `/timer/clearLaps`, `/timer/syncStatus`, `/timer/ping`, `/timer/testSlaveToMaster`, `/timer/remoteLap`, `/timer/rssiStart`, `/timer/rssiStop`, `/timer/distance` |
| [Race history and Event Director](#5-race-history-and-event-director) | `/races`, `/races/download`, `/races/downloadOne`, `/races/save`, `/races/upload`, `/races/delete`, `/races/clear`, `/races/update`, `/races/updateLaps`, `/api/event`, `/api/marshal/rssi` |
| [Tracks](#6-tracks) | `/tracks`, `/tracks/create`, `/tracks/update`, `/tracks/delete`, `/tracks/select`, `/tracks/clear` |
| [Configuration, system and ELRS](#7-configuration-system-and-networking) | `/config`, `/api/elrs`, `/status`, `/version`, `/api/system/info`, `/api/system/reboot`, `/reboot`, `/api/wifi` |
| [Logs, storage and diagnostics](#8-logs-storage-and-diagnostics) | `/api/debuglog`, `/api/log/recent`, `/api/log/status`, `/api/log/sd`, `/api/log/file`, `/storage/initsd`, `/storage/sdtest`, `/api/storage/sd-retry`, `/api/selftest`, `/api/spitest`, `/api/coredump`, `/api/coredump/summary`, `/api/coredump/erase`, `/api/usbnet/status`, `/api/usbnet/regs` |
| [LEDs, buzzer and calibration](#9-leds-buzzer-and-calibration) | `/led/color`, `/led/mode`, `/led/brightness`, `/led/preset`, `/led/override`, `/led/error`, `/led/speed`, `/led/count`, `/led/fadecolor`, `/led/strobecolor`, `/led/racecolor`, `/led/debug`, `/api/buzzer/test`, `/buzzer/volume`, `/calibration/start`, `/calibration/stop`, `/calibration/data` |
| [LED controllers (webhooks)](#10-led-controllers-webhooks) | `/webhooks`, `/webhooks/add`, `/webhooks/update`, `/webhooks/remove`, `/webhooks/clear`, `/webhooks/enable`, `/webhooks/send`, `/webhooks/trigger/flash`, `/webhooks/trigger/off`, `/api/network/devices`, `/api/network/devices/scan` |
| [Legacy pass and RSSI bridge](#11-legacy-pass-and-rssi-bridge) | `/api/rh/info`, `/api/rh/clock`, `/api/rh/passes`, `/api/rh/testPass`, `/api/rh/node`, `/api/rh/events` |
| [Static files and updater](#13-static-files-audio-and-updater) | `/`, `/vert-OSD`, `/handcamOverlay`, `/voice_*/*`, `/sounds_*/*`, `/update` |
| [Firmware releases and OTA](#14-firmware-releases-and-ota-updates) | `/ota/start`, `/ota/upload`, `/update`, `/api/c5/firmware`, `/api/c5/update`, `https://api.fpvgate.xyz/firmware`, `https://api.fpvgate.xyz/firmware/c5mk`, `https://api.fpvgate.xyz/dl/{version}/{board}/{file}`, `https://api.fpvgate.xyz/dl/c5mk/{version}/{board}/{file}`, `https://api.fpvgate.xyz/firmware/keys/request`, `https://api.fpvgate.xyz/track` |

---

## 1. Timing API v1 (v1.9.1)

Use these routes for new external timing, scoring and overlay clients. Timing
API v1 was introduced in **v1.9.1**: a gate running v1.9.0 returns `404` on
`/api/v1/*`. Probe `GET /api/v1/info` and fall back to `GET /api/system/info`
on `404` to inspect the installed firmware version.

The event objects (`enter`, `exit`, `pass`, `race`, `slot`, `effect`) have
identical fields across WebSocket, SSE and HTTP pass replay.

### 1.1 Reading gate info (`GET /api/v1/info`)

Network discovery finds gate IP addresses on the LAN via UDP port `39491` (see
[Conventions](#conventions)). Once you know a gate's address, call
`GET /api/v1/info` to inspect its identity, receiver type, filter configuration,
slot table, race state and capabilities.

Captured `FPVGateC5MKAIO` response (all 8 slots shown; identity values aligned
with other examples):

```json
{
  "us": 994665719,
  "bootId": "0b9716c0",
  "latestPassSeq": 17,
  "schemaVersion": 1,
  "gateId": "fpvgate-a1b2c3d4e5f6",
  "uid": "a1b2c3d4e5f6",
  "gateName": "FPVGate 0",
  "hostname": "fpvgate.local",
  "version": "1.9.1-rc.2",
  "board": "FPVGateC5MKAIO",
  "capabilities": [
    "ws",
    "sse",
    "passes",
    "edges",
    "rssi",
    "replay",
    "volatileSlots",
    "raceResults",
    "raceControl",
    "eventDirector",
    "diagnostics",
    "traces"
  ],
  "radio": {
    "type": "c5",
    "id": 2,
    "nodesMax": 8,
    "rawMax": 1023,
    "rssiMax": 255,
    "maxRssiHz": 50,
    "minMhz": 5180,
    "maxMhz": 5917,
    "parkMhz": 0,
    "gain": {
      "value": 30,
      "min": 0,
      "max": 89
    },
    "filter": {
      "kind": "shared-median",
      "medianMs": 95
    },
    "maxSampleHz": 100
  },
  "slots": [
    {"slot": 0, "frequencyMhz": 5658, "enabled": true, "enter": 72, "exit": 68, "name": "Viper", "phonetic": "Viper", "color": "#FF6B6B", "racing": true, "inside": false},
    {"slot": 1, "frequencyMhz": 5695, "enabled": true, "enter": 72, "exit": 68, "name": "", "phonetic": "", "color": "#F7B32B", "racing": false, "inside": false},
    {"slot": 2, "frequencyMhz": 5732, "enabled": true, "enter": 72, "exit": 68, "name": "", "phonetic": "", "color": "#06D6A0", "racing": false, "inside": false},
    {"slot": 3, "frequencyMhz": 5769, "enabled": true, "enter": 72, "exit": 68, "name": "", "phonetic": "", "color": "#4CC9F0", "racing": false, "inside": false},
    {"slot": 4, "frequencyMhz": 5806, "enabled": true, "enter": 72, "exit": 68, "name": "", "phonetic": "", "color": "#A78BFA", "racing": false, "inside": false},
    {"slot": 5, "frequencyMhz": 5843, "enabled": true, "enter": 72, "exit": 68, "name": "", "phonetic": "", "color": "#F78C6B", "racing": false, "inside": false},
    {"slot": 6, "frequencyMhz": 5880, "enabled": true, "enter": 72, "exit": 68, "name": "", "phonetic": "", "color": "#7BD389", "racing": false, "inside": false},
    {"slot": 7, "frequencyMhz": 5917, "enabled": true, "enter": 72, "exit": 68, "name": "", "phonetic": "", "color": "#F472B6", "racing": false, "inside": false}
  ],
  "race": {
    "state": "idle",
    "eventMode": false,
    "groupName": "",
    "activeStep": null
  }
}
```

Key receiver and scale notes:

- **RSSI scales:** `rssi`, `enter`, `exit` and pass `peak` always use the
  normalised `0` to `255` scale (`rssiMax: 255`). On C5 receivers, full-resolution
  `raw` and `rawPeak` values use a 10-bit `0` to `1023` scale (`rawMax: 1023`,
  where `rssi = floor(raw / 4)`). On single-pilot receivers (RX5808 and
  Novacore), `rawMax` is `255`.
- **Timestamps:** `us` and `peakUs` on a `pass` event record the gate's
  monotonic microsecond clock at the crossing peak, not the wall time when the
  frame arrives over the network. `elapsedMs` on `/api/v1/race` is elapsed race
  time since the race started.
- **`radio.filter`:** `FPVGateC5MKAIO` builds set `C5_SHARED_MEDIAN_MS=95` and
  report `{"kind": "shared-median", "medianMs": 95}`. Other C5 boards with a
  0 ms median window report `{"kind": "legacy-ema", "medianMs": 0}`.
  Single-pilot builds report `{"kind": "novacore"}` or `{"kind": "rx5808"}` with
  no `medianMs` field.
- **`radio.gain` (advanced/internal API parameter):** Emitted only when
  `radio.type` is `"c5"`, and omitted on RX5808 and Novacore boards. C5 Gain
  controls are intentionally removed from the web UI (Calibration,
  `Configuration -> Pilot & channel`, and Receiver Tuning) to prevent
  accidental mis-tuning; ordinary timing clients should leave receiver gain at
  the gate's default and omit `gain` from routine slot writes.

### 1.2 Clock and keepalive

`GET /api/v1/clock` returns the current gate clock and renews the 15-second
timing lease for HTTP-only clients:

```json
{
  "us": 995020471,
  "bootId": "0b9716c0",
  "latestPassSeq": 17
}
```

### 1.3 Passes and replay

| Method | Path | Parameters | Response |
| --- | --- | --- | --- |
| `GET` | `/api/v1/passes` | `since` (unsigned integer sequence cursor, default `0`) | `{"latestSeq":N,"bootId":"...","truncated":bool,"passes":[...]}` |

The gate buffers the latest **64 finalised passes**. `truncated: true` means
passes newer than `since` were already overwritten before the request arrived.
Only finalised `pass` events are replayable here; edge events (`enter`, `exit`)
are live-only. A malformed or out-of-range `since` returns `400`
(`{"error":"invalid since parameter"}`), and a response overflow returns `503`
(`{"error":"pass replay response too large"}`).

### 1.4 Slot tuning

| Method | Path | Body | Response |
| --- | --- | --- | --- |
| `POST` | `/api/v1/slots` | `{"slots":[...],"persist":false}` | `200 {"ok":true}`, `400` invalid, `503` write failed |
| `POST` | `/api/v1/slots/{n}` | Partial slot object for slot `n` | `200 {"ok":true}`, `400` invalid, `503` write failed |

- A batch accepts 1 to 8 distinct slots on C5, or slot `0` on a single-pilot
  receiver.
- Supported per-slot fields: `slot`, `frequencyMhz` (`5180` to `5917` on C5;
  `5645` to `5945` on single-pilot; `0` parks the slot), `enabled`, `enter`,
  `exit`, `name`, `phonetic`, `color` (`#RRGGBB`) and `racing`.
- Thresholds are `0` to `255` and `enter` must be strictly greater than `exit`.
  Names are capped at 20 UTF-8 bytes.
- Optional C5 advanced/internal field: `gain` (`0` to `89`) is accepted only in
  C5 mode (not exposed in the web UI) and returns `400` on RX5808 or Novacore
  boards.
- Writes default to a volatile RAM overlay (`persist: false`) that resets on
  reboot. Set `persist: true` to write through to saved configuration. Batch
  validation is atomic: if any slot entry is invalid, nothing is applied.

### 1.5 Synthetic passes

`POST /api/v1/passes/test` with `{"slot":0,"peak":120}` emits `enter`, `pass`
and `exit` in order. It consumes a real `seq` number and enters the 64-pass
replay ring, but does not add a lap to the gate's internal race table or alter
saved history. Keep synthetic passes out of live scoring sessions. Returns
`200 {"ok":true}`, or `400 {"error":"invalid slot or peak"}` for an invalid
slot or peak.

### 1.6 Race state and control

| Method | Path | Response |
| --- | --- | --- |
| `GET` | `/api/v1/race` | `state`, `elapsedMs`, `maxLaps`, `timeLimitS`, `groupName`, `activeStep`, `heatStep`, `slots[]` |
| `POST` | `/api/v1/race/countdown` | Requests the countdown cue (`200 {"ok":true}`) |
| `POST` | `/api/v1/race/start` | Starts the race; `200 {"ok":true}` on single-pilot, `202 {"ok":true,"queued":true,"gateManaged":true}` on C5, `409 {"ok":false,"error":"..."}` if busy, unsaved, no racers, lap limit exceeds 63, or SD mount in progress |
| `POST` | `/api/v1/race/stop` | Stops and saves through the normal path; `200 {"ok":true}` on single-pilot, `202 {"ok":true,"queued":true,"gateManaged":true}` on C5 |
| `POST` | `/api/v1/race/clear` | Clears the live lap table; `200 {"ok":true}` on single-pilot, `202 {"ok":true,"queued":true,"gateManaged":true}` on C5 (race must be stopped and saved first), `409 {"ok":false,"error":"Stop and save the race before clearing laps"}` if busy |

Each `slots[]` entry contains `slot`, `laps[]`, `bestLapMs` and `lastLapMs`.
`state` is `idle`, `countdown`, `running` or `finished`.

> These four `POST` routes use dedicated Timing API v1 handlers returning
> `{"ok":true}`, `{"ok":true,"queued":true,"gateManaged":true}` (`202` on C5),
> or `{"ok":false,"error":"..."}` (`409` on conflict), while legacy `/timer/*`
> routes continue returning `{"status":"OK"}`. On C5 gates, poll
> `GET /api/c5/race` or `GET /api/v1/race` after a `202` response to confirm
> completion.

### 1.7 Event Director document

`GET /api/v1/event` wraps the stored Event Director document (schema version 3)
in a v1 envelope. Captured response from a gate with an initialised empty event:

```json
{
  "schemaVersion": 1,
  "gateId": "fpvgate-a1b2c3d4e5f6",
  "event": {
    "version": 3,
    "nextId": 2,
    "races": [],
    "name": "Club Night",
    "gateRevision": 13,
    "pilots": [],
    "formats": [
      {
        "id": 1,
        "name": "3 laps",
        "maxLaps": 3,
        "timeLimitS": 0,
        "win": "first_to",
        "countdown": 1,
        "minLapS": 3
      }
    ],
    "band": "R",
    "groups": [],
    "seed": "roster",
    "groupSize": 4,
    "active": null,
    "schedule": {
      "blocks": [],
      "autoChannels": true,
      "auto": true,
      "requireReview": true,
      "pos": 0
    }
  }
}
```

Returns `404 {"error":"no event"}` when no event is stored, or
`503 {"error":"event storage busy or recovery required"}` when event storage is
busy. To write an event document, use `POST /api/event` (see
[5.2 Event Director](#52-event-director)).

### 1.8 Diagnostics

`GET /api/v1/diagnostics` returns a single JSON summary covering receiver,
memory, power, network and connected timing clients:

- Receiver: `c5Online`, `c5Connected`, `c5Version`, `scanRateHz`, `scanRecords`,
  `sweepHz` (`null` when no spectrum scan is running)
- UART and passes: `uartErrors.frame`, `uartErrors.parity`,
  `passCounts.latestSeq`, `passCounts.c5QueueFull`
- Hardware and network: `batteryV`, `vbatMv`, `heapFree`, `uptimeS`,
  `wifiRssi`, `ethLink`
- Clients: `linkedClients.ws`, `linkedClients.sse`, `linkedClients.lease`

### 1.9 Saved traces

| Method | Path | Response |
| --- | --- | --- |
| `GET` | `/api/v1/traces` | `{"schemaVersion":1,"gateId":"...","traces":[...]}`; `503 {"error":"trace index unavailable"}` if indexing fails |
| `GET` | `/api/v1/traces/{timestamp}` | Trace payload for the saved race |

Inspect the `Content-Type` response header before decoding:

- `application/octet-stream`: v2 binary trace (`FGRH` format, used by C5
  multi-pilot recordings).
- `application/json`: legacy single-pilot JSON trace.

Example legacy JSON trace (3 samples = 60 ms at 20 ms intervals):

```json
{
  "timestamp": 1796169600,
  "intervalMs": 20,
  "sampleCount": 3,
  "truncated": false,
  "samples": [12, 14, 13]
}
```

The wire-level `truncated` flag indicates whether the gate hit its recording
buffer limit during the race (independent of how many samples a client chooses
to display). For full-resolution C5 peaks and threshold edges, use the live
WebSocket stream.

### 1.10 Saved race results

`GET /api/v1/race-results` returns up to four saved races per page, newest
first. Pass `nextBefore` as the exclusive `before` query parameter while
`hasMore` is `true`.

Page 1 (`GET /api/v1/race-results`, 2 races shown out of 3 stored for brevity;
in production each full page holds up to 4 races):

```json
{
  "schemaVersion": 1,
  "races": [
    {
      "timestamp": 1796169900,
      "name": "Heat A2",
      "trackName": "Club track",
      "runs": [
        {
          "name": "Viper",
          "callsign": "Viper",
          "slot": 0,
          "frequencyMhz": 5658,
          "gate1Ms": 1400,
          "lapTimesMs": [8100, 7900, 8050]
        }
      ]
    },
    {
      "timestamp": 1796169600,
      "name": "Heat A1",
      "trackName": "Club track",
      "runs": [
        {
          "name": "Viper",
          "callsign": "Viper",
          "slot": 0,
          "frequencyMhz": 5658,
          "gate1Ms": 1520,
          "lapTimesMs": [8320, 8010, 7980]
        }
      ]
    }
  ],
  "hasMore": true,
  "nextBefore": 1796169600,
  "total": 3
}
```

Final page (`GET /api/v1/race-results?before=1796169600`):

```json
{
  "schemaVersion": 1,
  "races": [
    {
      "timestamp": 1796169000,
      "name": "Practice 1",
      "trackName": "Club track",
      "runs": [
        {
          "name": "Viper",
          "callsign": "Viper",
          "slot": 0,
          "frequencyMhz": 5658,
          "gate1Ms": 1800,
          "lapTimesMs": [9100, 8800]
        }
      ]
    }
  ],
  "hasMore": false,
  "nextBefore": 0,
  "total": 3
}
```

Empty store (or a cursor older than all saved races):

```json
{
  "schemaVersion": 1,
  "races": [],
  "hasMore": false,
  "nextBefore": 0,
  "total": 0
}
```

- `timestamp` is the saved race's Unix timestamp in seconds and its local
  history key.
- `slot` is zero-based when known; `slot` and `frequencyMhz` are `null` when
  unknown.
- `gate1Ms` is the first crossing's elapsed time in milliseconds, or `null`
  when there were no crossings. `lapTimesMs` holds subsequent timed lap
  durations.
- A malformed `before` cursor returns `400`. A busy history store returns `503`
  with `Retry-After: 1`.
- Pagination re-reads saved history on each request. Start a fresh walk without
  `before` to pick up new or edited races.

---

## 2. WebSocket and SSE streams (v1.9.1)

Connect to `ws://<gate>/api/v1/ws`. The server accepts up to **4 concurrent
WebSocket clients** when at least `24576` bytes of internal heap are free:

- Close `1013` (Try Again Later): client limit reached or internal heap below
  24 KB.
- Close `1003` (Unsupported Data): non-text frame or frame larger than 4096
  bytes.
- Close `1007` (Invalid Payload): malformed JSON command.

The first text frame after connect is `hello`:

```json
{
  "type": "hello",
  "us": 994665719,
  "bootId": "0b9716c0",
  "latestPassSeq": 17,
  "schemaVersion": 1,
  "gateId": "fpvgate-a1b2c3d4e5f6",
  "uid": "a1b2c3d4e5f6",
  "gateName": "FPVGate 0",
  "sampleHzMax": 100,
  "capabilities": ["rssiBatch", "rssiReplay", "set_nodes", "identify", "health", "scan"],
  "discoveryPort": 39491,
  "nodesMax": 8,
  "rawMax": 1023,
  "rssiHz": 30,
  "maxRssiHz": 50
}
```

### WebSocket lifecycle, 15 s lease and 64-pass ring

![FPVGate WebSocket API v1 lifecycle: connect, hello, subscribe with no ack, 15-second ping lease, disconnect buffering up to 64 passes, reconnect, replay, and replayEnd](wiring/diagrams/api-ws-sequence.svg)

```text-nocopy
Client                                           FPVGate (/api/v1/ws)
  | --- WebSocket upgrade ---------------------> |  starts 15 s timing lease
  | <--- {"type":"hello","bootId":"0b9716c0",    |
  |       "latestPassSeq":17,...} -------------- |
  | --- {"op":"subscribe","events":["pass"],     |  no ack on success
  |      "rssiHz":0} --------------------------> |  ({"type":"error"} only on failure)
  | --- {"op":"ping","t":1700000000} ----------> |  renews 15 s lease (send <= 10 s)
  | <--- {"type":"pong","gateUs":...} ---------- |
  | <--- {"type":"pass","seq":18,...} ---------- |  also appended to 64-pass ring
  |                                              |
  |   [network drop; passes 19..21 occur and     |  ring holds latest 64 finalised
  |    stay buffered in the 64-pass ring]        |  passes; lease expires at 15 s
  |                                              |
  | --- reconnect /api/v1/ws ------------------> |  restarts 15 s lease
  | <--- {"type":"hello","bootId":"0b9716c0",    |  same bootId -> keep lastSeq = 18
  |       "latestPassSeq":21,...} -------------- |  (new bootId -> reset lastSeq = 0)
  | --- {"op":"replay","since":18} ------------> |
  | <--- {"type":"pass","seq":19,...} ---------- |
  | <--- {"type":"pass","seq":20,...} ---------- |
  | <--- {"type":"pass","seq":21,...} ---------- |
  | <--- {"type":"replayEnd","latestSeq":21,     |  truncated:true if > 64 passes
  |       "truncated":false} ------------------- |  occurred while disconnected
```

The **15-second timing lease** controls whether the gate actively streams
timing telemetry for external clients; it is independent of the **64-pass ring
buffer**, which keeps finalised passes across short disconnects until a reboot
or overwrite.

Commands accept `op` or `cmd` interchangeably. An optional `id` field is echoed
on replies and error frames.

### 2.1 Commands

| Command | Fields | Reply |
| --- | --- | --- |
| `ping` | Optional `t` (or `clientTs`) | `{"type":"pong","t":...,"clientTs":...,"us":...,"gateUs":...,"bootId":"...","latestPassSeq":N}` |
| `subscribe` | Optional `events[]`, `rssiHz` (`0` to `50`), `sampleHz` (`0`, `50` or `100`), `batchSize` (`2` to `4`) | **No acknowledgement on success**; `{"type":"error",...}` on validation failure. Omitted fields keep their current value. |
| `replay` | `since` (integer `>= 0`) | Buffered `pass` frames, then `{"type":"replayEnd","latestSeq":N,"truncated":bool}` |
| `rssi_replay` | `since` (integer `>= 0`) | Buffered `rssiBatch` frames, then `{"type":"rssiReplayEnd","latestSeq":N,"truncated":bool}` |
| `set_nodes` | `nodes[]`, optional `gain` (C5 only), `persist` | `{"type":"set_nodes","ok":bool,"status":N}` |
| `health` | None | `{"type":"health",...}` with C5 status, scan rate, link state, battery, heap and uptime |
| `identify` | `on` (boolean) | Acknowledgement; pulses LEDs and chirps the buzzer for 15 s |
| `race_state` | `state`: `countdown`, `running`, `finished` or `idle` | Acknowledgement; cues local hardware |
| `lap_fx` | Optional `lapMs`, `slot`, `color` (`#RRGGBB`) | Acknowledgement; flashes lap LEDs (uses `color`, else the slot's pilot colour, else white) |
| `scan` | `mode`, optional `startMhz`, `stopMhz`, `stepMhz` | Scan acknowledgement; see [2.4 Spectrum scan](#24-spectrum-scan-v191) |

The default subscription enables `rssi`, `enter`, `exit`, `pass`, `race` and
`slot` with `rssiHz: 30` and `sampleHz: 0`. Add `"effect"` to `events` to opt
in to accepted cue requests (`identify`, `race_state`, `lap_fx`).

`set_nodes` accepts one entry per slot (`nodesMax` entries). Each entry accepts
`slot` (defaults to array index), `frequencyMhz` (or `freqMhz`), `enabled`,
`enter`, `exit`, `name`, `phonetic`, `color` (`#RRGGBB`) and `racing`.
`enabled: false` or `frequencyMhz: 0` parks a slot. Changes are volatile unless
`persist: true`. Antenna and dBm fields are not available.

### 2.2 Event objects

| Event | Fields |
| --- | --- |
| `rssi` | `us`, `rssi[]`, `raw[]`, `peakAge[]`, `inMask` |
| `enter` | `bootId`, `slot`, `frequencyMhz`, `us`, `rssi`, `raw`, `threshold` |
| `exit` | Same as `enter`, plus `peak` and `rawPeak` |
| `pass` | `bootId`, `seq`, `slot`, `frequencyMhz`, `us`, `levelUs`, `enterUs`, `exitUs`, `peak`, `rawPeak`, `node`, `freqMhz`, `peakUs`, `floorRaw` |
| `race` | `state`, `us`, `elapsedMs`, `groupName`, `activeStep` |
| `slot` | `slot`, `frequencyMhz`, `enabled`, `enter`, `exit`, `name`, `phonetic`, `color`, `racing`, `inside`, `gain` (C5 only), `persisted` |
| `effect` | Accepted `identify`, `race_state` and `lap_fx` cue requests |

On C5, `raw` is the highest admitted 10-bit sample (`0` to `1023`) and `rssi`
is `floor(raw / 4)` (`0` to `255`). A pass commits after 300 ms below `exit`;
re-entering within that 300 ms window can emit extra `enter`/`exit` edges for
the same pass before the single `pass` commits. `us` (`peakUs`) is the midpoint
of the full-resolution peak and `levelUs` is the midpoint at the 0 to 255
scale.

### 2.3 Sampled RSSI stream

Send `subscribe` with `sampleHz` set to `50` or `100` to receive `rssiBatch`
frames (the permitted set for `sampleHz` is strictly `{0, 50, 100}`; other
values such as `25` return an error):

- At `sampleHz: 100`, `batchSize` may be `2`, `3` or `4`.
- At `sampleHz: 50`, `batchSize` **must be `2`**.

Each `rssiBatch` frame contains `type`, `seq`, `seqStep`, `bootId`, `gateUs`,
`dtUs`, `rawMax` (`1023` on C5, `255` on single-pilot), `offsetUs[]`,
`enabledMask[]`, `samples[][]`, `truncated` and `replay`.

Sequence and timing arithmetic:

- The underlying sampler increments `sampleSeq` by `1` every `10000 us`
  (`100 Hz`).
- `stride = (sampleHz == 100) ? 1 : 2`, so `seqStep = stride` and
  `dtUs = 10000 * stride`.
- The timestamp of row `i` is `gateUs + offsetUs[i]`.
- The sequence number of the last row in a frame is
  `seq + (samples.length - 1) * seqStep`. For example, a `50 Hz` batch with
  `seq: 100`, `seqStep: 2` and 2 rows covers rows `100` and `102`.

Sampled RSSI replay (`rssi_replay`) is separate from finalised pass replay
(`replay`):

- The sample ring capacity (`sampleCapacity`) is **256 rows** (~2.56 s at
  100 Hz) on PSRAM boards and **64 rows** (~0.64 s at 100 Hz) on boards without
  PSRAM.
- Disabled slots report `0` in `samples`. Resume `rssi_replay` from the last
  row's computed sequence (`seq + (samples.length - 1) * seqStep`).

### 2.4 Spectrum scan (v1.9.1)

Sweeps the 5.8 GHz band by temporarily retuning the C5 receiver's eight slots
in batches, then restoring the normal pilot slots. Requires the C5 receiver to
be online and refuses to run while a race is active.

Request for a 3-bin sweep (`5180` to `5190 MHz` in `5 MHz` steps):

```json
{"cmd": "scan", "mode": "once", "startMhz": 5180, "stopMhz": 5190, "stepMhz": 5, "id": 7}
```

| Field | Default | Meaning |
| --- | --- | --- |
| `mode` | `once` | `once`, `live` or `stop` |
| `startMhz` | `5180` | Clamped to `5180` minimum |
| `stopMhz` | `5917` | Clamped to `5917` maximum |
| `stepMhz` | `5` | `1` to `50 MHz` |

Bin count formula (maximum `160` bins):

```text-nocopy
bins = floor((stopMhz - startMhz) / stepMhz) + 1
```

With the default full-band parameters (`startMhz: 5180`, `stopMhz: 5917`,
`stepMhz: 5`), integer stepping yields **148 bins** with the final bin centred
at **5915 MHz**.

Acknowledgement for the 3-bin request above:

```json
{
  "type": "scan",
  "id": 7,
  "ok": true,
  "status": 200,
  "mode": "once",
  "startMhz": 5180,
  "stopMhz": 5190,
  "stepMhz": 5,
  "bins": 3
}
```

Completed 3-bin sweep (delivered only to the requesting client):

```json
{
  "type": "scan",
  "startMhz": 5180,
  "stopMhz": 5190,
  "stepMhz": 5,
  "passMs": 115,
  "values": [12, 14, 13]
}
```

`values[i]` is the RSSI at `startMhz + i * stepMhz`. Stopping a live scan with
`{"cmd":"scan","mode":"stop"}` replies:

```json
{"type": "scan", "ok": true, "status": 200, "mode": "stop"}
```

Error statuses on the acknowledgement: `503` (C5 offline), `409` (race
running), `400` (invalid range, mode or `> 160` bins).

**Slot restoration:** the gate restores the normal pilot frequencies as soon as
a `once` sweep finishes, when the client sends `mode: "stop"`, if a race
starts, if the requesting WebSocket closes, or if the C5 link drops.

### 2.5 SSE equivalent (v1.9.1)

`GET /api/v1/events` is an EventSource stream carrying the same named events:
`hello`, `rssi` (30 Hz), `enter`, `exit`, `pass`, `race`, `slot` and `effect`
(`effect` is included automatically on SSE). Connecting starts and renews the
15-second timing lease. Because SSE is server-to-client only, use HTTP
endpoints (`POST /api/v1/slots`, `GET /api/v1/passes?since=...`,
`GET /api/v1/clock`) for commands and replay.

Listen for named events explicitly (the default `onmessage` handler does not
fire for named SSE events):

```javascript
const es = new EventSource("http://192.168.4.1/api/v1/events");

es.addEventListener("hello", (ev) => {
  const hello = JSON.parse(ev.data);
  console.log("Connected to", hello.gateId, "bootId", hello.bootId);
});

es.addEventListener("pass", (ev) => {
  const pass = JSON.parse(ev.data);
  console.log(`slot ${pass.slot} seq=${pass.seq} peak=${pass.peak}`);
});

es.addEventListener("race", (ev) => {
  const race = JSON.parse(ev.data);
  console.log("race", race.state, race.elapsedMs);
});
```

---

## 3. Live race and C5 endpoints

### 3.1 C5 race snapshot

`GET /api/c5/race` (base route `v1.9.0`; `rawLaps`, `discarded`, `practiceMode`,
`practiceUnsaved`, `stopReason` and `eventManaged` added or extended in
`v1.9.1`) returns the active or most recently completed race.

Key encoding conventions:

- `racers` and `finished` are **8-bit slot bitmasks** (bit `0` = slot `0`, bit
  `1` = slot `1`, so `racers: 3` means slots `0` and `1` are racing).
- `pilots[].laps[0]` is **Gate 1** (the start crossing after race start);
  `laps[1]` is Lap 1, `laps[2]` is Lap 2, and `totalLaps` counts timed laps
  excluding Gate 1.
- `pilots[].name`, `pilots[].phonetic` and `pilots[].color` (a `uint32_t` RGB
  integer, e.g. `33023` = `#0080FF`) are emitted when a race is active or has a
  non-zero `timestamp`.
- `rawLaps` and `discarded` appear only on pilots that have at least one
  discarded crossing. `discarded` holds zero-based indices into `rawLaps`.

**Before discarding a false crossing** (slot 0 had a false mid-lap crossing
splitting a 10.0 s Lap 2 into `3000 ms` at raw index `2` and `7000 ms` at raw
index `3`; 2 of 8 slots shown):

```json-nocopy
{
  "running": true,
  "racers": 3,
  "multi": true,
  "gateManaged": true,
  "eventManaged": false,
  "eventFailed": false,
  "error": "",
  "busy": false,
  "timestamp": 1796169600,
  "savedTimestamp": 0,
  "saveFailed": false,
  "practiceMode": false,
  "practiceUnsaved": false,
  "stopReason": "",
  "finished": 0,
  "pilots": [
    {
      "slot": 0,
      "frequency": 5658,
      "name": "Viper",
      "phonetic": "Viper",
      "color": 33023,
      "totalLaps": 4,
      "bestLapMs": 3000,
      "best3Ms": 19800,
      "laps": [1800, 9800, 3000, 7000, 9900]
    },
    {
      "slot": 1,
      "frequency": 5695,
      "name": "Nova",
      "phonetic": "Nova",
      "color": 16233259,
      "totalLaps": 2,
      "bestLapMs": 10200,
      "best3Ms": 0,
      "laps": [2100, 10500, 10200]
    }
  ]
}
```

**After calling `POST /api/c5/discardLap` with `pilot=0&index=2&discard=1`**
(raw index `2` is folded into the following crossing `7000 ms` to restore a
`10000 ms` Lap 2; `totalLaps` becomes `3`, `bestLapMs` becomes `9800`, and
`best3Ms` becomes `9800 + 10000 + 9900 = 29700`):

```json-nocopy
{
  "running": true,
  "racers": 3,
  "multi": true,
  "gateManaged": true,
  "eventManaged": false,
  "eventFailed": false,
  "error": "",
  "busy": false,
  "timestamp": 1796169600,
  "savedTimestamp": 0,
  "saveFailed": false,
  "practiceMode": false,
  "practiceUnsaved": false,
  "stopReason": "",
  "finished": 0,
  "pilots": [
    {
      "slot": 0,
      "frequency": 5658,
      "name": "Viper",
      "phonetic": "Viper",
      "color": 33023,
      "totalLaps": 3,
      "bestLapMs": 9800,
      "best3Ms": 29700,
      "laps": [1800, 9800, 10000, 9900],
      "rawLaps": [1800, 9800, 3000, 7000, 9900],
      "discarded": [2]
    },
    {
      "slot": 1,
      "frequency": 5695,
      "name": "Nova",
      "phonetic": "Nova",
      "color": 16233259,
      "totalLaps": 2,
      "bestLapMs": 10200,
      "best3Ms": 0,
      "laps": [2100, 10500, 10200]
    }
  ]
}
```

If you discard the final crossing in `rawLaps` (when there is no following lap
to fold its time into), that trailing crossing is omitted from `laps` until a
later crossing arrives or you restore it with `discard=0`.

### 3.2 Race control

| Method | Path | Parameters | Response |
| --- | --- | --- | --- |
| `POST` | `/api/c5/race/discard` | None | `202` queued, `409` busy or running, `404` no C5 race control (v1.9.1) |
| `POST` | `/api/c5/race/save` | None | `202` queued, `409` no unsaved practice session (v1.9.1) |
| `POST` | `/api/c5/race/recalculate` | Optional form `pilot` (`0` to `7`) | `200 {"status":"OK"}`; `409` if no race running or no live RSSI capture (v1.9.1) |
| `POST` | `/api/c5/race/setLaps` | JSON `{"minLapMs":...,"pilots":[{"slot":0,"lapTimes":[...]}]}` | `200 {"status":"OK"}`; `409` if no race running or no active pilot updated (v1.9.1) |

- `/api/c5/race/recalculate` requires a **running race with an active live RSSI
  capture**; it re-runs threshold detection against the live capture using the
  current thresholds and `minLap`.
- `/api/c5/race/setLaps` is used by mid-race Visual Marshal edits to replace
  active slot lap arrays directly.
- `/api/c5/race/save` commits an unsaved Practice Mode session to race history.

### 3.3 Live lap editing

| Method | Path | Parameters (form-encoded) | Response |
| --- | --- | --- | --- |
| `POST` | `/api/c5/addLap` | `pilot` (`0` to `7`) | `200 {"status":"OK"}`; `400` missing pilot, `409` no running race (v1.9.0) |
| `POST` | `/api/c5/discardLap` | `pilot`, `index`, optional `discard` (`1` discard, `0` restore) | `200 {"status":"OK"}`; `400` or `409` on error (v1.9.1) |
| `POST` | `/api/c5/deleteLap` | `pilot`, `index`, optional `merge` (`1` folds time into next lap) | `200 {"status":"OK"}`; `400` or `409` on error (v1.9.0) |

#### Comparing discard lap, delete lap and discard unsaved race

| Action | Route and request | Scope | Undoable? | Completion check |
| --- | --- | --- | --- | --- |
| Discard one lap | `POST /api/c5/discardLap` (`pilot=0&index=2&discard=1`) | Single raw crossing on one pilot | Yes (`discard=0` restores it) | Synchronous `200`; verify `discarded` in `GET /api/c5/race` |
| Delete one lap | `POST /api/c5/deleteLap` (`pilot=0&index=2&merge=1`) | Single crossing on one pilot | No (removed from live race) | Synchronous `200`; verify `laps` in `GET /api/c5/race` |
| Discard unsaved race | `POST /api/c5/race/discard` (empty body) | Entire unsaved or failed-save race | No (clears pending race state) | Returns `202` queued; poll `GET /api/c5/race` until `busy: false`, `saveFailed: false`, `practiceUnsaved: false` |

```bash
# 1. Mark raw crossing index 2 as discarded (reversible)
curl -X POST http://192.168.4.1/api/c5/discardLap -d "pilot=0&index=2&discard=1"

# 2. Permanently delete crossing index 2 and fold its time into the next lap
curl -X POST http://192.168.4.1/api/c5/deleteLap -d "pilot=0&index=2&merge=1"

# 3. Clear an unsaved practice race or recover after saveFailed=true (returns 202)
curl -X POST http://192.168.4.1/api/c5/race/discard
```

### 3.4 C5 timing trace

These routes exist only on builds compiled with `C5_TIMING_TRACE`.

| Method | Path | Parameters | Response |
| --- | --- | --- | --- |
| `POST` | `/api/c5/trace` | `node` (`0` to `7`), `ms` (`1` to `180000`) | `200 "Armed"`, `409` if busy, invalid or no PSRAM |
| `DELETE` | `/api/c5/trace` | None | `200 "Stopped"` |
| `GET` | `/api/c5/trace` | None | `active`, `full`, `count`, `firstUs`, `pilot`, `recordBytes` |
| `GET` | `/api/c5/trace.bin` | None | `application/octet-stream` sample dump; `409` while trace is active |

### 3.5 C5 firmware and link health

| Method | Path | Parameters | Response |
| --- | --- | --- | --- |
| `POST` | `/api/c5/firmware` | Raw ESP32-C5 application `.bin` body | `200 {"board":...,"version":...,"size":...}`, `400` invalid image, `409` busy or race running |
| `POST` | `/api/c5/update` | None | `200 {"status":"OK"}`; `409` with `error` if offline, too old, wrong board, race running or update busy |
| `GET` | `/api/c5/update` | Optional `releaseRx` (bench) | `c5`, `image`, `link`, `releasedRx`, `sent`, `size`, `state`, `error` |
| `GET` | `/api/c5/monitor` | None | Identity, UART link counters, live RSSI and on-demand health (v1.9.1) |
| `GET` | `/api/c5/diagState` | None | `eventActive`, `eventError`, `eventLocked` (build flag `C5_UART_TRACE`) |
| `POST` | `/api/c5/diagPriority` | `priority` | Sets UART diagnostic priority; `400` or `409` on error (build flag `C5_UART_TRACE`) |

`/api/c5/update` `state` progresses through `idle`, `starting`, `sending`,
`finishing`, `restarting`, `done` or `failed`.

#### Interpreting `/api/c5/monitor` link flags

Three fields separate physical UART reception from two-way command delivery:

- `online`: `true` when the S3 received a valid line from the C5 within the
  last 5 seconds.
- `hearingKnown`: `true` when C5MK firmware (`> 1.3.0`, such as `1.3.1`)
  reports its received command counter back to the S3.
- `hearsS3`: `true` when the link is healthy (or when `!online` /
  `!hearingKnown` so older firmware does not false-alarm); flips to `false`
  when `online && hearingKnown` and at least 3 commands go unacknowledged over
  at least 3 seconds (indicating a broken S3-TX to C5-RX wire or pin mismatch).

Healthy captured snapshot (`FPVGateC5MKAIO` + `c5mkaio` v1.3.1; poll twice 1 s
apart and verify `rxBytes`, `acceptedSamples` and `scanRecords` increase while
`heartbeatAgeMs` stays low):

```json
{
  "enabled": true,
  "present": true,
  "online": true,
  "hearsS3": true,
  "hearingKnown": true,
  "state": "SCAN",
  "scanMode": true,
  "firmware": 3,
  "version": "1.3.1",
  "board": "c5mkaio",
  "serial": "C5MK-14C19F65A360",
  "gain": 30,
  "enabledPilots": 8,
  "heartbeatAgeMs": 40,
  "link": {
    "rxBytes": 43422454,
    "txBytes": 10008,
    "acceptedSamples": 8253104,
    "scanRecords": 1031638,
    "sampleSequenceGaps": 0,
    "sampleQueueDrops": 0,
    "badRecords": 0,
    "badCrcs": 0,
    "badLengths": 0,
    "badShapes": 0,
    "uartFifoOverflows": 0,
    "uartBufferFull": 0,
    "uartFrameErrors": 0,
    "maxPollGapUs": 1820,
    "deafEvents": 0,
    "echoLines": 0
  },
  "rssi": [149, 142, 134, 141, 143, 134, 128, 127],
  "health": {
    "supported": false
  }
}
```

Stale or one-way link example (S3 receives C5 telemetry, so `online` is `true`,
but S3 commands are not reaching the C5):

```json
{
  "enabled": true,
  "present": true,
  "online": true,
  "hearsS3": false,
  "hearingKnown": true,
  "state": "SCAN",
  "scanMode": true,
  "firmware": 3,
  "version": "1.3.1",
  "board": "c5mkaio",
  "serial": "C5MK-14C19F65A360",
  "gain": 30,
  "enabledPilots": 8,
  "heartbeatAgeMs": 95,
  "link": {
    "rxBytes": 184200,
    "txBytes": 640,
    "acceptedSamples": 32100,
    "scanRecords": 4012,
    "sampleSequenceGaps": 0,
    "sampleQueueDrops": 0,
    "badRecords": 0,
    "badCrcs": 0,
    "badLengths": 0,
    "badShapes": 0,
    "uartFifoOverflows": 0,
    "uartBufferFull": 0,
    "uartFrameErrors": 0,
    "maxPollGapUs": 2100,
    "deafEvents": 1,
    "echoLines": 0
  },
  "rssi": [52, 49, 50, 48, 51, 49, 47, 50],
  "health": {
    "supported": false
  }
}
```

On non-C5 boards (or when C5 mode is disabled), `/api/c5/monitor` returns
`{"enabled":false,"present":false}`. When `health.supported` is `true`, the
`health` object adds `uptimeSec`, `freeHeap`, `minFreeHeap`, `largestBlock`,
`tempC`, `resetReason`, `cycles`, `abortedCycles`, `radioTimeouts`,
`radioIncomplete`, `uartBadLines`, `uartDriverErrors` and `ageMs`.

---

## 4. Legacy timer and synchronisation endpoints

These routes drive the built-in UI and multi-gate LAN synchronisation
(`v1.9.0`, retained in `v1.9.1`). For new external timing clients, use
[1.6 Race state and control](#16-race-state-and-control).

| Method | Path | Parameters | Response |
| --- | --- | --- | --- |
| `OPTIONS` | `/timer/start`, `/timer/countdown`, `/timer/stop`, `/timer/clearLaps`, `/timer/remoteLap` | None | `204` with CORS headers (all routes also respond `204` to `OPTIONS` in v1.9.1) |
| `POST` | `/timer/start` | Optional `timestamp` | `{"status":"OK"}`; on C5 `202 {"status":"OK","gateManaged":true}` or `409` (`{"error":"SD mount in progress"}` if mounting SD) |
| `POST` | `/timer/countdown` | None | `{"status":"OK"}` |
| `POST` | `/timer/stop` | None | `{"status":"OK"}`; on C5 `202 {"status":"OK","gateManaged":true}` |
| `POST` | `/timer/lap` | None | Flashes the lap LED and returns `{"status":"OK"}` |
| `POST` | `/timer/addLap` | JSON `{"lapTime":...}` | Broadcasts a lap; `{"status":"OK"}` |
| `POST` | `/timer/playbackStart` | None | Broadcasts `started`; `{"status":"OK"}` |
| `POST` | `/timer/playbackLap` | JSON `{"lapTime":...}` | Broadcasts a lap; `{"status":"OK"}` |
| `POST` | `/timer/playbackStop` | None | Broadcasts `stopped`; `{"status":"OK"}` |
| `POST` | `/timer/clearLaps` | None | Clears laps; on C5 `202` queued or `409` |
| `GET` | `/timer/syncStatus` | None | `timerNumber`, `raceSyncMode`, `hostname` |
| `GET` | `/timer/ping` | None | `status`, `hostname`, `raceSyncMode` |
| `POST` | `/timer/testSlaveToMaster` | None | `status`, `raceSyncMode`, `masterHostname`, `testLapTime` |
| `POST` | `/timer/remoteLap` | JSON `{"lapTimeMs":...,"pilotName":"...","pilotPhonetic":"...","pilotColor":...,"slaveHostname":"..."}` | `{"status":"OK"}`; `409` on C5 |
| `POST` | `/timer/rssiStart` | None | Starts the single-pilot RSSI stream; `{"status":"OK"}` |
| `POST` | `/timer/rssiStop` | None | Stops the single-pilot RSSI stream; `{"status":"OK"}` |
| `GET` | `/timer/distance` | None | `totalDistance`, `distanceRemaining`, `trackId`, `trackName`, `trackDistance` |

---

## 5. Race history and Event Director

### Choosing the right history or event route

| Route | Intended consumer | Response wrapper | Pagination | Write semantics |
| --- | --- | --- | --- | --- |
| `GET /races` | Built-in web UI | `{"races":[...]}` (adds `hasMore`, `nextBefore`, `total` when `page` or `before` is passed) | Optional (`page` or `before`) | Read-only (mutations via `/races/*`) |
| `GET /api/v1/race-results` | External scoring clients | `{"schemaVersion":1,"races":[...],"hasMore":bool,"nextBefore":N,"total":N}` | Always paginated (up to 4 races per page) | Read-only |
| `GET` / `POST /api/event` | Built-in Event Director UI and full event sync | Raw Event Director JSON (schema version `3`) | None (single document) | Optimistic lock via `gateRevision` (`409` on conflict) |
| `GET /api/v1/event` | External read-only overlays and clients | `{"schemaVersion":1,"gateId":"...","event":{...}}` | None (single document) | Read-only (`404` / `503` JSON `{"error":"..."}`) |

### 5.1 History

> **Back up before destructive history operations:** `POST /races/upload`
> replaces the stored race history, `POST /races/delete` permanently removes
> that race (and its associated trace), and `POST /races/clear` wipes all saved
> races and traces. Download a backup from `GET /races/download` first.

| Method | Path | Parameters | Response |
| --- | --- | --- | --- |
| `GET` | `/races` | Optional `page`, `before` (Unix seconds, exclusive, newest first) | `{"races":[...]}` (plus `hasMore`, `nextBefore`, `total` when paginated); `503` with `Retry-After: 1` when busy |
| `GET` | `/races/download` | None | `application/octet-stream` attachment `races.json` |
| `GET` | `/races/downloadOne` | `timestamp` (Unix seconds) | One saved race JSON; `400` missing, `404` not found |
| `POST` | `/races/save` | JSON race object | `{"status":"OK"}` or `{"status":"ERROR"}`; on C5 races are gate-managed (`200` or `409`) |
| `POST` | `/races/upload` | JSON full history (replaces existing history) | `{"status":"OK"}` or `{"status":"ERROR"}` |
| `POST` | `/races/delete` | Form `timestamp` | `{"status":"OK"}`; `400` missing |
| `POST` | `/races/clear` | None | `{"status":"OK"}` or `{"status":"ERROR"}` |
| `POST` | `/races/update` | Form `timestamp`, `name`, `tag`, optional `totalDistance`, `notes` | `{"status":"OK"}`; `400` missing |
| `POST` | `/races/updateLaps` | JSON `{"timestamp":...,"lapTimes":[...]}` or `{"timestamp":...,"pilots":[...]}` | `{"status":"OK"}`; `400` invalid |

An empty `/races` response is `{"races":[]}` (or
`{"races":[],"hasMore":false,"nextBefore":0,"total":0}` when `before` or `page`
is supplied).

The `/races/save` race object accepts `timestamp` (Unix seconds), `fastestLap`,
`medianLap`, `best3LapsTotal`, `pilotName`, `pilotCallsign`, `frequency`,
`band`, `channel`, `notes`, `name`, `tag`, `trackId`, `trackName`,
`totalDistance`, `syncMode`, `lapTimes[]` and `pilots[]`. Each pilot entry may
include `name`, `callsign`, `color`, `fastestLap`, `isLocal`, `slot`,
`frequency`, `enter`, `exit`, `lapTimes[]` and `discardedPasses[]`.

### 5.2 Event Director

| Method | Path | Body | Response |
| --- | --- | --- | --- |
| `GET` | `/api/event` | None | Raw Event Director JSON (schema version `3`); `404 {"error":"no event"}`, `503` storage busy |
| `POST` | `/api/event` | Raw JSON body (`Content-Type: application/json`) | `200 {"status":"OK","revision":N}`; `409` stale `gateRevision` or active race, `413` too large, `500` incomplete write |

Upload rules and optimistic locking:

- Send the Event Director JSON directly as the raw HTTP request body with
  `Content-Type: application/json` (do not wrap it in `multipart/form-data` or
  URL-encoded form parameters).
- Size limits: **512 KB** total event document, **48 KB** metadata section.
- **Optimistic concurrency (`gateRevision`):** read the current `gateRevision`
  from `GET /api/event`, include it in your updated JSON payload, and POST back.
  If another browser or tool saved a newer revision first, the gate rejects the
  stale write with `409`. To recover without overwriting the other operator's
  changes, re-fetch `GET /api/event`, reapply your changes onto the newer
  document and retry.

Tested request example:

```bash
curl -X POST http://192.168.4.1/api/event \
  -H "Content-Type: application/json" \
  -d '{"version":3,"nextId":2,"races":[],"name":"Club Night","gateRevision":13,"pilots":[],"formats":[{"id":1,"name":"3 laps","maxLaps":3,"timeLimitS":0,"win":"first_to","countdown":1,"minLapS":3}],"band":"R","groups":[],"seed":"roster","groupSize":4,"active":null,"schedule":{"blocks":[],"autoChannels":true,"auto":true,"requireReview":true,"pos":0}}'
```

Success response:

```json
{"status": "OK", "revision": 14}
```

### 5.3 Saved and live RSSI traces

`GET /api/marshal/rssi`:

- `?timestamp=<unix>` returns the saved trace for that race. Branch on
  `Content-Type`: `application/octet-stream` for v2 binary `FGRH` traces, or
  `application/json` for legacy v1 single-pilot traces.
- `?live` returns the active 8-channel recording as `application/octet-stream`.
  Returns `409` when no live capture is active, and `404` when a capture is
  active but no samples have been written yet.

---

## 6. Tracks

| Method | Path | Parameters / Body | Response |
| --- | --- | --- | --- |
| `GET` | `/tracks` | None | `{"tracks":[...]}` |
| `POST` | `/tracks/create` | JSON `{"trackId":...,"name":"...","tags":"...","distance":...,"notes":"..."}` | `{"status":"OK"}` or `{"status":"ERROR"}` |
| `POST` | `/tracks/update` | JSON `{"trackId":...,"name":"...","tags":"...","distance":...,"notes":"..."}` | `{"status":"OK"}`; `400` missing `trackId` |
| `POST` | `/tracks/delete` | Form `trackId` | `{"status":"OK"}` or `{"status":"ERROR"}`; `400` missing |
| `POST` | `/tracks/select` | Form `trackId` (`0` deselects) | `{"status":"OK"}`; `404` not found, `400` missing |
| `POST` | `/tracks/clear` | None | `{"status":"OK"}` or `{"status":"ERROR"}` |

Track objects use `trackId`, `name`, `notes`, `tags` and `distance`.

---

## 7. Configuration, system and networking

### 7.1 Read-only system and network status

| Method | Path | Parameters | Response |
| --- | --- | --- | --- |
| `GET` | `/config` | None | Full configuration JSON; `503` if a snapshot is unavailable |
| `GET` | `/api/elrs` | None | ELRS Backpack state and counters (`Cache-Control: no-store`, v1.9.1) |
| `GET` | `/status` | None | `text/plain` heap, storage, chip, network and config dump |
| `GET` | `/version` | None | `text/plain` firmware version string |
| `GET` | `/api/system/info` | Optional `resetHeapLow=1` | Build, memory, temperature, partitions and network JSON |
| `GET` | `/api/wifi` | None | `mode`, `ssid`, `ip`, `clients`, `rssi`, `connected`, optional `ethernet` |

### 7.2 Mutating configuration and reboot actions

| Method | Path | Parameters / Body | Side effect and response |
| --- | --- | --- | --- |
| `POST` | `/config` | Configuration JSON | Persists gate configuration; `200 {"status":"OK"}`, `409` if switching `receiverRadio` during a race |
| `POST` | `/api/elrs` | Form `enabled`, `raceControl`, `invert`, `phrase`, `forget` | Persists ELRS Backpack settings and **schedules a reboot in 2 s**; `400` invalid or missing binding phrase, `409` race running or restart pending (v1.9.1) |
| `POST` | `/api/system/reboot` | None | Defers a full ESP32-S3 reboot; `200 {"status":"OK","message":"Rebooting"}` |
| `POST` | `/reboot` | None | Defers a full ESP32-S3 reboot; `200 {"status":"OK","message":"Rebooting..."}` |

### 7.3 `/config` field contract

`POST /config` accepts partial or full JSON objects using the keys returned by
`GET /config`, with four important boundaries:

- **Read-only fields (returned by `GET /config`, ignored on `POST`):** `board`,
  `hasI2SAudio`, `hasEthernet`, `batteryVoltage` (present only on boards with
  an active battery monitor), `webhookCount` and `syncedTimerCount`.
- **Plaintext credential caveat:** `GET /config` returns the Wi-Fi station
  password (`pwd`) in plaintext so the built-in Configuration form can save
  unchanged values. Keep the gate on a trusted local network and redact `pwd`
  before sharing diagnostics.
- **Separate settings stores:** ELRS Backpack settings are stored in NVS and
  managed exclusively via `/api/elrs`, not `/config`. Browser-only UI
  preferences (such as client-side language override, custom theme colour hex
  values in `themeCustomColors`, browser beep style, or table filter choices)
  live in browser `localStorage` and are not posted to `/config`, whereas
  `theme`, `selectedVoice`, `lapFormat`, `lapPrefix` and `beepVolume` are
  synced and stored on the gate in EEPROM.
- **Race-locked fields:** during a C5 race, switching `receiverRadio` returns
  `409`. Threshold, lap-limit, gain, channel and pilot changes are accepted and
  written to storage after the race stops.

Smallest safe `POST /config` example (update only the gate display name and
confirm via readback):

```bash
curl -X POST http://192.168.4.1/config \
  -H "Content-Type: application/json" \
  -d '{"gateName":"Start Gate"}'

curl http://192.168.4.1/config | python -c "import json,sys; print(json.load(sys.stdin)['gateName'])"
```

### 7.4 ELRS Backpack (`/api/elrs`, v1.9.1)

`GET /api/elrs` returns live ESP-NOW backpack status:

```json
{
  "enabled": true,
  "raceControl": true,
  "invert": false,
  "configured": true,
  "active": true,
  "apMode": true,
  "frames": 14,
  "foreign": 0,
  "other": 0,
  "switchMessages": 3,
  "switchState": 0,
  "lastCommand": "start",
  "lastResult": "ok",
  "lastCommandAgoMs": 4200,
  "restartPending": false
}
```

`POST /api/elrs` accepts `application/x-www-form-urlencoded` fields:

- `enabled` (`0` or `1`), `raceControl` (`0` or `1`), `invert` (`0` or `1`).
- `phrase`: 1 to 63 characters. The gate hashes
  `-DMY_BINDING_PHRASE="<phrase>"` with MD5 to derive the 6-byte ELRS UID and
  stores only the derived UID (the plaintext phrase is never stored or returned).
- `forget=1`: clears the stored UID.

### 7.5 `/api/system/info` example

Captured response from `FPVGateC5MKAIO` identifying firmware version, board,
running OTA slot (`app0`/`app1`) and LittleFS offset/size:

```json
{
  "version": "1.9.1-rc.2",
  "board": "FPVGateC5MKAIO",
  "chip": "ESP32-S3",
  "chipRevision": 0,
  "flashSize": 8388608,
  "sdkVersion": "v4.4.7-dirty",
  "uptimeSec": 994,
  "tempC": 58.2,
  "heapFree": 77648,
  "heapLow": 69708,
  "heapLargest": 61428,
  "psramSize": 8385767,
  "psramFree": 8268863,
  "busyRefusals": 0,
  "requestsNow": 1,
  "rhPasses": {
    "sent": 0,
    "discarded": 0,
    "noClient": 0,
    "queueFull": 0,
    "unlinked": 0,
    "linkLost": 0,
    "c5QueueFull": 0
  },
  "ethSupported": false,
  "app": {
    "running": "app0",
    "size": 2097152,
    "used": 1610288,
    "updateSlot": "app1",
    "updateSize": 2097152
  },
  "filesystem": {
    "offset": 4259840,
    "size": 4063232
  },
  "hasCoredumpPartition": true
}
```

---

## 8. Logs, storage and diagnostics

### 8.1 Read-only diagnostics and logs

| Method | Path | Parameters | Response |
| --- | --- | --- | --- |
| `GET` | `/api/debuglog` | None | `{"logs":[{"seq":...,"timestamp":...,"message":"..."}]}`; `503` busy |
| `GET` | `/api/log/recent` | None | `text/plain` in-RAM log ring buffer; `503` busy |
| `GET` | `/api/log/status` | None | `sdAvailable`, `sdEnabled`, `boot`, `recoveredPrevious`, `unsaved`, `lost`, `savedBytes`, `writeFailures`, `lastWriteAgoMs`, `fileBytes`, `oldFileBytes` |
| `GET` | `/api/log/file` | `part=0` or `part=1` | `text/plain` SD log download; `404` no log |
| `GET` | `/storage/sdtest` | None | `text/plain` SD directory and file listing (build flag `HAS_SD_CARD_SUPPORT`) |
| `GET` | `/api/storage/sd-retry` | None | `{"state":"idle\|pending\|mounted\|failed\|busy"}` (v1.9.1) |
| `GET` | `/api/selftest` | None | Hardware self-test JSON; see [8.3 Self-test](#83-self-test-get-apiselftest) |
| `GET` | `/api/spitest` | None | `{"passed":bool,"spread":N,"min":N,"max":N,"channels":[{"label":"R1","freq":5658,"rssi":N}]}`; `409` in C5 mode, `500` no RX5808 |
| `GET` | `/api/coredump/summary` | None | `present`, `size`, `cause`, `pc`, `task`, `backtrace`, `btCorrupted`, `resetReason`, `elfSha256`, `summary`, `vaddr` |
| `GET` | `/api/coredump` | None | Raw core dump binary; `404` none, `500` read error |
| `GET` | `/api/usbnet/status` | None | USB networking counters and heap state (build flag `FPVGATE_USB_NET`) |
| `GET` | `/api/usbnet/regs` | None | USB register and transfer counters (build flag `FPVGATE_USB_NET`) |

### 8.2 Mutating storage, log and repair actions

| Method | Path | Parameters | Side effect and response |
| --- | --- | --- | --- |
| `POST` | `/api/log/sd` | Form `enabled=0\|1` | Enables or disables persistent SD logging; `{"sdEnabled":bool}`, `400` missing, `409` no SD, `500` write failed |
| `POST` | `/storage/initsd` | None | Re-initialises the SD card bus synchronously; `{"status":"OK","message":"SD card initialized"}` or `500` |
| `POST` | `/api/storage/sd-retry` | None | Triggers an asynchronous SD mount retry; `202 {"state":"pending"}`, `200 {"state":"mounted"}`, `409 {"state":"busy"}`, `501 {"state":"unsupported"}` (v1.9.1) |
| `POST` | `/api/coredump/erase` | None | Permanently erases the stored crash core dump partition; `200 {"status":"OK"}` |
| `GET` | `/api/usbnet/status` | `repair=1` | Attempts a live USB networking link repair and returns updated counters (build flag `FPVGATE_USB_NET`) |

### 8.3 Self-test (`GET /api/selftest`)

`GET /api/selftest` runs **18 base checks** in order (`RX5808`, `LapTimer`,
`Audio`, `Config`, `RaceHistory`, `WebServer`, `OTA`, `Storage`, `LittleFS`,
`EEPROM`, `WiFi`, `Battery`, `TrackManager`, `Webhooks`, `Transport`,
`RGB LED`, `SD Card`, `USB`). When `receiverRadio == 2` (C5 mode), the gate
inserts a **19th check** (`"C5 identity"`) directly after `RX5808` and adds a
top-level `"c5"` object (`serial`, `firmware`, `board`).

Status encoding rules:

- `status` is **lowercase**: `"pass"`, `"fail"` or `"skip"`.
- `skipped` is a boolean: `true` when `status` is `"skip"`, and `false` for
  `"pass"` or `"fail"`.
- `passed` is `true` for `"pass"`, `false` for `"fail"`, and `null` for
  `"skip"`.
- Unsupported features on a given board (such as `RX5808` on a C5 board, or
  `Battery` on a board without a voltage divider) return
  `"status": "skip", "passed": null, "skipped": true`.

Excerpt from a healthy `FPVGateC5MKAIO` self-test (3 of 19 rows shown to
illustrate `skip`, `pass` and the top-level `c5` object):

```json-nocopy
{
  "tests": [
    {"name": "RX5808", "status": "skip", "passed": null, "skipped": true, "details": "Disabled in C5 mode", "duration": 0},
    {"name": "C5 identity", "status": "pass", "passed": true, "skipped": false, "details": "C5MK-14C19F65A360 | 1.3.1 | c5mkaio", "duration": 0},
    {"name": "Battery", "status": "skip", "passed": null, "skipped": true, "details": "Not fitted on this board", "duration": 0}
  ],
  "c5": {
    "serial": "C5MK-14C19F65A360",
    "firmware": "1.3.1",
    "board": "c5mkaio"
  }
}
```

Offline C5 receiver failure row (when the S3 cannot read identity from the C5):

```json-nocopy
{
  "tests": [
    {"name": "RX5808", "status": "skip", "passed": null, "skipped": true, "details": "Disabled in C5 mode", "duration": 0},
    {"name": "C5 identity", "status": "fail", "passed": false, "skipped": false, "details": "C5 firmware status unavailable", "duration": 0}
  ],
  "c5": {
    "serial": "",
    "firmware": "",
    "board": ""
  }
}
```

---

## 9. LEDs, buzzer and calibration

### 9.1 Onboard RGB LEDs (build flag `HAS_RGB_LED`)

All `/led/*` routes are compiled only when `HAS_RGB_LED` is defined for the
board (all six shipping v1.9.1 boards enable it). `POST` endpoints accept
`application/x-www-form-urlencoded` bodies and return `200 {"status":"OK"}`.
A `400` response is returned **only when the required parameter is missing**;
out-of-range numeric values are converted or clamped rather than rejected.

| Method | Path | Parameter and allowed values | Persisted? | Behaviour |
| --- | --- | --- | --- | --- |
| `POST` | `/led/color` | `color`: 6-digit hex `RRGGBB` (no `#`) | Yes | Sets manual base colour |
| `POST` | `/led/mode` | `mode`: `0` off, `1` solid, `2` pulse, `3` rainbow wave | No | Sets active effect mode immediately |
| `POST` | `/led/brightness` | `brightness`: `0` to `255` | Yes | Sets LED brightness |
| `POST` | `/led/preset` | `preset`: `0` off, `1` solid colour, `2` rainbow, `3` colour fade, `4` fire, `5` ocean, `6` police, `7` strobe, `8` comet, `9` pilot colour | Yes | Applies a built-in LED preset |
| `POST` | `/led/override` | `enable`: `0` or `1` | Yes | Enables manual LED override over race status LEDs |
| `POST` | `/led/error` | `code`: `0` to `255` | No | Blinks an error pattern |
| `POST` | `/led/speed` | `speed`: `1` to `20` | Yes | Sets animation speed |
| `POST` | `/led/count` | `count`: `1` to `64` (clamped to `1..MAX_RGB_LEDS`) | Yes | Sets active WS2812 LED count (v1.9.1) |
| `POST` | `/led/fadecolor` | `color`: `RRGGBB` (no `#`) | Yes | Colour for preset `3` (colour fade) |
| `POST` | `/led/strobecolor` | `color`: `RRGGBB` (no `#`) | Yes | Colour for preset `7` (strobe) |
| `POST` | `/led/racecolor` | `color`: `RRGGBB` (no `#`) | No | Sets solid race colour and forwards to enabled LED webhooks |
| `GET` | `/led/debug` | None | Read-only | Returns `{"preset":N,"mode":N,"override":bool,"color":"#RRGGBB"}` |

Tested form-encoded colour call (note `RRGGBB` without a leading `#`):

```bash
curl -X POST http://192.168.4.1/led/color -d "color=0080FF"
```

### 9.2 Buzzer and calibration

| Method | Path | Parameter | Response |
| --- | --- | --- | --- |
| `POST` | `/api/buzzer/test` | None | `200`, `409` while a race runs, `503` unavailable |
| `POST` | `/buzzer/volume` | Form `volume` (`0` to `100`) | `{"status":"OK"}` or `400` |
| `POST` | `/calibration/start` | None | Starts single-pilot calibration capture; `409` if unavailable |
| `POST` | `/calibration/stop` | None | Stops calibration capture |
| `GET` | `/calibration/data` | None | Calibration sample buffer JSON |

`GET /calibration/data` applies to single-pilot receivers (RX5808 and Novacore)
and returns samples on the `0` to `255` RSSI scale with millisecond timestamps:

```json
{
  "count": 3,
  "data": [
    {"rssi": 48, "time": 12040},
    {"rssi": 112, "time": 12090},
    {"rssi": 51, "time": 12140}
  ]
}
```

For C5 multi-pilot calibration, read live RSSI from `/api/v1/ws` (`rssi` or
`rssiBatch`) or `/events` (`c5Rssi`).

---

## 10. LED controllers (webhooks)

Controller management, per-controller names and event masks, and network device
discovery were added in `v1.9.1`. Up to **10** external LED controllers can be
registered by IP address. Automatic race triggers fire when the "Light gates on
race events" switch (`/webhooks/enable`) is on; manual triggers work regardless.

| Method | Path | Parameters / Body | Response |
| --- | --- | --- | --- |
| `GET` | `/webhooks` | None | `enabled`, `webhooks[]`, `devices[]`, `network` |
| `POST` | `/webhooks/add` | Form `ip`, optional `name`, `events` (bitmask, default `15`) | `{"status":"OK","message":"Controller added"}`; `400` or `409` |
| `POST` | `/webhooks/update` | Form `ip`, optional `name`, `events` | `{"status":"OK","message":"Controller updated"}`; `404` |
| `POST` | `/webhooks/remove` | Form `ip` | `{"status":"OK","message":"Controller removed"}`; `404` |
| `POST` | `/webhooks/clear` | None | `{"status":"OK","message":"All controllers removed"}` |
| `POST` | `/webhooks/enable` | Form `enabled=1\|0` | `{"status":"OK","message":"Race events on"}` or `"Race events off"` |
| `POST` | `/webhooks/send` | JSON `{"ip":"...","effect":"...","color":[r,g,b],"brightness":N,"speed":N}` | `202 {"status":"OK","queued":N}`; `404` no matching controller, `409` network not ready |
| `POST` | `/webhooks/trigger/flash` | Optional form/query `ip` (defaults to `all`) | `200 {"status":"OK","message":"Sent","queued":N}` |
| `POST` | `/webhooks/trigger/off` | Optional form/query `ip` (defaults to `all`) | `200 {"status":"OK","message":"Sent","queued":N}` |

### Event bitmask values

Combine event flags by bitwise OR (or summing their decimal values):

| Bit | Hex | Decimal | Trigger |
| --- | --- | --- | --- |
| 0 | `0x01` | `1` | Race start |
| 1 | `0x02` | `2` | Race stop |
| 2 | `0x04` | `4` | Lap crossing |
| 3 | `0x08` | `8` | Leader / race colour |
| All | `0x0F` | `15` | All four events (default) |

For example, `events=5` (`0x01 | 0x04`) fires on Race Start and Lap only.

### Colour format difference and `ip=all` scope

Notice the three colour formats across FPVGate:

- `/led/color`: form string `RRGGBB` (no `#`), e.g. `color=0080FF`.
- `/api/v1/slots` and WebSocket `lap_fx`: JSON string `#RRGGBB`, e.g. `"#0080FF"`.
- `/webhooks/send`: JSON RGB array `[r, g, b]` (`0` to `255` per channel), e.g. `[0, 128, 255]`.

> **Check `ip` before testing:** passing `"ip": "all"` (or omitting `ip` on
> `/webhooks/trigger/flash` and `/webhooks/trigger/off`) broadcasts the effect
> to **every registered controller**. Target a single controller's IP during
> testing.

Tested JSON request targeting one controller:

```bash
curl -X POST http://192.168.4.1/webhooks/send \
  -H "Content-Type: application/json" \
  -d '{"ip":"192.168.4.12","effect":"solid","color":[0,128,255],"brightness":180,"speed":5}'
```

`202 {"status":"OK","queued":1}` means the gate queued the HTTP POST to that
controller's `/webhook` route for dispatch from the main loop. Check
`GET /webhooks` (`network` and controller status) to confirm network readiness.

### Network device discovery

| Method | Path | Response |
| --- | --- | --- |
| `POST` | `/api/network/devices/scan` | `202 {"status":"OK","message":"Searching"}`; `409` during a race, `503` if unable to start |
| `GET` | `/api/network/devices` | `state` (`idle`, `scanning` or `done`), `ageMs`, `devices[]`, `network` |

Each found device entry may include `ip`, `mac`, `name`, `service`, `hotspot`,
`mdns`, `web` and `added`.

---

## 11. Legacy pass and RSSI bridge

These routes support RotorHazard plugins and legacy clients expecting the older
`/api/rh/*` protocol. They remain active in `v1.9.1`, with sequence-numbered
pass recovery added in `v1.9.1`.

| Method | Path | Parameters / Body | Response |
| --- | --- | --- | --- |
| `GET` | `/api/rh/info` | None | `api` (`2`), `passSeq` (`true` in v1.9.1), `version`, `board`, `radio`, `rssiMax`, `rawMax` (C5), `filter` (C5), `minMhz`, `maxMhz`, `nodes[]`, `us` |
| `GET` | `/api/rh/clock` | None | `{"us":N}`; renews the legacy bridge lease |
| `GET` | `/api/rh/passes` | `since` (unsigned integer cursor, default `0`) | Buffered RH passes since cursor; `400 {"error":"invalid since parameter"}`, `503 {"error":"pass replay unavailable"}` or `{"error":"pass replay response too large"}` (v1.9.1) |
| `POST` | `/api/rh/testPass` | Form `node` (`0` to `7`) | `{"status":"OK"}`; `400` bad node, `409` bridge not linked, `503` queue full |
| `POST` | `/api/rh/node` | JSON `{"node":0,"frequency":5658,"enter":72,"exit":68}` | Stored slot as `{"node":...,"frequency":...,"enter":...,"exit":...}`; `400` bad node |
| `GET` | `/api/rh/events` | None | SSE stream emitting `rhPass` and `rhRssi` while the lease is active |

### Legacy SSE events (`/api/rh/events`)

| Event | Payload |
| --- | --- |
| `rhPass` | `seq` (v1.9.1), `node`, `us`, `peak`, optional `rawPeak`, optional `levelUs` |
| `rhRssi` | `rssi[]`, `raw[]` (C5), `us`, `peakAge[]` (up to 16 elements in C5 mode), `levelPeakAge[]` (up to 16 elements in C5 mode), `in` (bitmask) |

### Independent sequence ring and recovery (`GET /api/rh/passes`, v1.9.1)

The legacy bridge maintains its own **64-entry pass ring (`rhRing`)** and
sequence counter, completely separate from the Timing API v1 `seq` counter. Do
not mix Timing API v1 cursors with `/api/rh/passes` cursors.

1. Call `GET /api/rh/info` and check `"passSeq": true` to confirm the gate
   supports sequence-numbered recovery.
2. Renew the bridge lease periodically with `GET /api/rh/clock` while streaming
   `/api/rh/events`. Record the highest `seq` seen on `rhPass` events.
3. After a disconnect, call `GET /api/rh/passes?since=<lastRhSeq>`:

```json
{
  "bootId": "0b9716c0",
  "latestSeq": 5,
  "truncated": false,
  "passes": [
    {
      "seq": 4,
      "node": 0,
      "us": 998421310,
      "peak": 142,
      "rawPeak": 568,
      "levelUs": 998421100
    },
    {
      "seq": 5,
      "node": 1,
      "us": 999110420,
      "peak": 136,
      "rawPeak": 544,
      "levelUs": 999110200
    }
  ]
}
```

`rawPeak` and `levelUs` are omitted on single-pilot receivers. If `bootId`
changes, reset `since` to `0`.

### Migrating legacy clients to Timing API v1

| Legacy family | v1.9.1 replacement |
| --- | --- |
| `GET /api/rh/info`, `/api/rh/clock` | `GET /api/v1/info`, `GET /api/v1/clock` |
| `GET /api/rh/events`, `GET /api/rh/passes` | `ws://<gate>/api/v1/ws` (or `GET /api/v1/events`) + `replay` / `GET /api/v1/passes` |
| `POST /api/rh/node`, `POST /api/rh/testPass` | `POST /api/v1/slots` (or `set_nodes` over WS), `POST /api/v1/passes/test` |
| `POST /timer/start`, `/stop`, `/clearLaps` | `POST /api/v1/race/start`, `/stop`, `/clear` |
| `GET /events` (built-in UI SSE) | `ws://<gate>/api/v1/ws` or `GET /api/v1/events` |

---

## 12. Legacy SSE stream `/events`

`GET /events` is the EventSource stream used by the built-in web interface.

| Event | Payload |
| --- | --- |
| default (`message`) | Initial `start` payload with an event ID and a 1 s reconnect hint |
| `lap` | Single-pilot lap time in milliseconds as a number |
| `rssi` | Single-pilot RSSI as a number |
| `raceState` | `starting`, `started`, `stopped` or `cleared` |
| `slaveLap` | `lapTimeMs`, `pilotName`, `pilotPhonetic`, `pilotColor`, `slaveHostname` |
| `c5Rssi` | `rssi[]`, `freq[]`, `in[]`, link counters, `on`, `hears`, `st` (receiver state string), `gain` and related monitor fields |
| `c5Timing` | `tuneToTuningUs`, `tuningToReadyUs`, `readyToFirstSampleUs`, `tuneToFirstSampleUs` |
| `c5Lap` | `pilot`, `lap`, `lapTimeMs`, `racer`, `countedLap`, `countedMs` |
| `c5RssiFast` | `v[]` (0 to 1023 peaks) and `in` (bitmask) |
| `configUpdated` | `updated` |
| `c5RaceSync` | `sync` |
| `keepalive` | `"ping"` sent every 15 s with the gate's `millis()` value in the SSE `id:` field |

---

## 13. Static files, audio and updater

| Method | Path | Response |
| --- | --- | --- |
| `GET` | `/`, `/generate_204`, `/gen_204`, `/library/test/success.html`, `/hotspot-detect.html`, `/connectivity-check.html`, `/check_network_status.txt`, `/ncsi.txt`, `/fwlink`, `/connecttest.txt`, `/connecttest.txt.gz`, `/connecttest.txt/index.htm`, `/connecttest.txt/index.htm.gz` | Captive-portal and web UI entry page |
| `GET` | `/vert-OSD` | `vert-osd.html` |
| `GET` | `/handcamOverlay` | `handcamOverlay.html` |
| `GET` | `/voice_default_en/*`, `/voice_rachel_en/*`, `/voice_adam_en/*`, `/voice_antoni_en/*`, `/voice_matilda_en/*`, `/voice_german_de/*`, `/voice_spanish_es/*`, `/voice_french_fr/*`, `/voice_en/*`, `/voice_de/*`, `/voice_es/*`, `/voice_fr/*`, `/sounds_default/*`, `/sounds_rachel/*`, `/sounds_adam/*`, `/sounds_antoni/*`, `/sounds_matilda/*`, `/sounds/*` | `audio/mpeg` served from SD card or LittleFS |
| `GET` | Everything else | Static file from LittleFS, or `404` |
| `*` | `/update` | Built-in web firmware and filesystem updater UI |

The web updater disables auto-reboot so both images can land cleanly: upload
the filesystem (`littlefs.bin`), upload the application (`firmware.bin`), verify
both succeed, then call `/api/system/reboot` or `/reboot`. See
[14. Firmware releases and OTA updates](#14-firmware-releases-and-ota-updates)
for programmatic downloads and OTA.

---

## 14. Firmware releases and OTA updates

This section covers three distinct surfaces with different network and
authentication boundaries:

1. **Public release metadata (`https://api.fpvgate.xyz`):** unauthenticated
   JSON indexes listing versions, board layouts, offsets and SHA-256 digests.
2. **Authenticated third-party binary downloads (`https://api.fpvgate.xyz/dl/...`):**
   requires a registered `src` tool identifier and free developer API key.
3. **Local on-device OTA (`http://<gate>/ota/...` and `/api/c5/...`):** runs on
   the gate's local LAN with no API key.

### 14.1 Public release metadata (`https://api.fpvgate.xyz`)

Both the index and binary endpoints send `Access-Control-Allow-Origin: *`, so
browser-based flashers can fetch directly cross-origin.

| Method | URL | Auth / Parameters | Response |
| --- | --- | --- | --- |
| `GET` | `https://api.fpvgate.xyz/firmware` | Public (alias: `/v1/releases`) | ESP32-S3 stable release index (`schema: 1`) |
| `GET` | `https://api.fpvgate.xyz/firmware/c5mk` | Public (alias: `/v1/c5mk/releases`) | ESP32-C5 C5MK stable release index (`schema: 1`) |
| `GET` | `https://api.fpvgate.xyz/dl/{version}/{board}/{file}` | `src` + `X-API-Key` header (or `key` query), optional `cv` | Raw S3 `.bin` image with `X-Firmware-SHA256` header |
| `GET` | `https://api.fpvgate.xyz/dl/c5mk/{version}/{board}/{file}` | `src` + `X-API-Key` header (or `key` query), optional `cv` | Raw C5MK `.bin` image with `X-Firmware-SHA256` header |
| `POST` | `https://api.fpvgate.xyz/firmware/keys/request` | JSON `{"src":...,"project_name":...,"email":...,"project_url":...,"notes":...}` | Requests a free developer API key (pending admin approval) |
| `POST` | `https://api.fpvgate.xyz/track` | Optional JSON flash telemetry | Optional best-effort flash-outcome reporting |

#### Complete example manifest fixture (8 MB S3 board)

Map a gate's mixed-case `board` string from `GET /api/v1/info` or
`GET /api/system/info` to the manifest key with `board.toLowerCase()` (for
example, `"FPVGateC5MKAIO"` maps to `"fpvgatec5mkaio"`, and `"FPVGateAIO"` maps
to `"fpvgateaio"`).

The following is a complete 5-part fixture illustrating the manifest structure
(SHA-256 values below are example placeholders; always verify downloaded files
against the live manifest's `sha256` and the `X-Firmware-SHA256` response
header):

```json
{
  "schema": 1,
  "latest": "v1.9.1",
  "download": "https://api.fpvgate.xyz/dl/<version>/<board>/<file>?src=<your-tool>",
  "versions": {
    "v1.9.1": {
      "release_notes": "https://fpvgate.xyz/firmware/v1.9.1/Release_Notes.txt",
      "boards": {
        "fpvgatec5mkaio": {
          "name": "FPVGate C5MK AIO",
          "chip": "esp32s3",
          "parts": [
            {
              "file": "bootloader.bin",
              "offset": 0,
              "offset_hex": "0x0",
              "size": 15104,
              "sha256": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
              "url": "https://api.fpvgate.xyz/dl/v1.9.1/fpvgatec5mkaio/bootloader.bin"
            },
            {
              "file": "partitions.bin",
              "offset": 32768,
              "offset_hex": "0x8000",
              "size": 3072,
              "sha256": "1123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
              "url": "https://api.fpvgate.xyz/dl/v1.9.1/fpvgatec5mkaio/partitions.bin"
            },
            {
              "file": "boot_app0.bin",
              "offset": 57344,
              "offset_hex": "0xe000",
              "size": 8192,
              "sha256": "2123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
              "url": "https://api.fpvgate.xyz/dl/v1.9.1/fpvgatec5mkaio/boot_app0.bin"
            },
            {
              "file": "firmware.bin",
              "offset": 65536,
              "offset_hex": "0x10000",
              "size": 1610288,
              "sha256": "3123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
              "url": "https://api.fpvgate.xyz/dl/v1.9.1/fpvgatec5mkaio/firmware.bin"
            },
            {
              "file": "littlefs.bin",
              "offset": 4259840,
              "offset_hex": "0x410000",
              "size": 4063232,
              "sha256": "4123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
              "url": "https://api.fpvgate.xyz/dl/v1.9.1/fpvgatec5mkaio/littlefs.bin"
            }
          ]
        }
      }
    }
  }
}
```

- `schema` increments only on breaking changes; ignore unrecognised fields.
- Pre-release builds are indexed separately at
  `https://fpvgate.xyz/preRelease/index.json` with binaries under
  `https://fpvgate.xyz/preRelease/{tag}/{board}/`.

### 14.2 Authenticated binary downloads

Third-party tools need a free developer API key bound to their `src` ID.
Request one at
[fpvgate.xyz/firmware-api-key.html](https://fpvgate.xyz/firmware-api-key.html)
(or via `POST https://api.fpvgate.xyz/firmware/keys/request`). Prefer sending
the key in the `X-API-Key` request header rather than a URL query parameter:

```bash
curl -fL \
  -H "X-API-Key: YOUR_API_KEY" \
  "https://api.fpvgate.xyz/dl/v1.9.1/fpvgatec5mkaio/firmware.bin?src=your-tool&cv=1.0.0" \
  -o firmware.bin
```

| Parameter / Header | Required | Meaning |
| --- | --- | --- |
| `src` (query) | Yes | Registered tool identifier: lowercase letters, digits, `-` and `_`, up to 32 characters |
| `X-API-Key` (header) or `key` (query) | Yes* | Issued developer API key. *The built-in `gate-ota` client is exempt. |
| `cv` (query) | No | Client tool version string |

Error codes: `400` missing or invalid `src`, `401` missing key, `403` invalid,
revoked or mismatched key, `404` file not in index, `502` / `503` transient
upstream error. Always verify the downloaded bytes against both the manifest's
`sha256` and the `X-Firmware-SHA256` response header before flashing, and cache
binaries locally for offline race-day use.

### 14.3 Canonical wired flash layouts (`esptool` / WebSerial)

Always generate your flash offsets from the selected board's `parts[]` array in
the release manifest. FPVGate is not a single merged binary; flashing the wrong
filesystem offset or omitting `boot_app0.bin` causes a boot failure or leaves a
gate stuck on its previous OTA slot.

| Board family | `bootloader` | `partitions` | `boot_app0` / `ota_data` | `firmware` | `littlefs` |
| --- | --- | --- | --- | --- | --- |
| 8 MB ESP32-S3 (`ESP32S3`, `FPVGateAIO`, `FPVGateC5MKAIO`, `SeeedXIAOESP32S3`) | `0x0` | `0x8000` | `0xe000` (`boot_app0.bin`) | `0x10000` | `0x410000` |
| 16 MB ESP32-S3 (`WaveshareS3ETH`, `XIAOS3Plus`) | `0x0` | `0x8000` | `0xe000` (`boot_app0.bin`) | `0x10000` | `0x610000` |
| 4 MB ESP32-C5 C5MK (`c5mkaio`, `c5zero`, `xiaoc5`, requires `esptool` 5.1.0+) | `0x2000` | `0x8000` | `0xf000` (`ota_data_initial.bin`) | `0x20000` | None |

**8 MB ESP32-S3 example only** (replace `0x410000` with `0x610000` on 16 MB
boards such as `WaveshareS3ETH`):

```bash
esptool --chip esp32s3 write_flash -z \
  0x0 bootloader.bin \
  0x8000 partitions.bin \
  0xe000 boot_app0.bin \
  0x10000 firmware.bin \
  0x410000 littlefs.bin
```

**4 MB ESP32-C5 (C5MK) example** (requires `esptool` 5.1.0+):

```bash
esptool --chip esp32c5 write_flash --flash-mode dio --flash-freq 80m --flash-size 4MB \
  0x2000 bootloader.bin \
  0x8000 partitions.bin \
  0xf000 ota_data_initial.bin \
  0x20000 firmware.bin
```

#### Optional flash reporting (`POST https://api.fpvgate.xyz/track`)

Flash reporting is completely optional and best-effort. Only the four fields
shown below leave the client (`event`, `board`, `version`, and `event_data`
with `source` and an optional short `error_message` excluding local paths or
serial port names). Never block or retry a flash if reporting fails.

HTTP request line and header:

```http
POST https://api.fpvgate.xyz/track
Content-Type: application/json
```

JSON body:

```json
{
  "event": "api_flash_complete",
  "board": "fpvgatec5mkaio",
  "version": "v1.9.1",
  "event_data": {
    "source": "your-tool"
  }
}
```

Valid `event` values: `api_flash_started`, `api_flash_complete`,
`api_flash_failed`.

### 14.4 Local on-device OTA updates (ESP32-S3)

To update a running gate over HTTP without USB, read `board` from
`GET /api/v1/info` (or `GET /api/system/info`), fetch matching `littlefs.bin`
and `firmware.bin` images for `board.toLowerCase()`, and upload them via the
built-in ElegantOTA routes:

| Method | Path | Parameters / Body | Meaning |
| --- | --- | --- | --- |
| `GET` | `/ota/start` | `mode=fs` or `mode=firmware`, optional `hash` (MD5) | Prepares the target OTA partition |
| `POST` | `/ota/upload` | `multipart/form-data` binary file | Streams the image to flash |
| `POST` | `/api/system/reboot` | None | Reboots into the updated slot |

Upload order matters because auto-reboot is disabled:

1. `GET /ota/start?mode=fs` followed by `POST /ota/upload` with `littlefs.bin`.
2. Verify the filesystem upload returned HTTP `200`.
3. `GET /ota/start?mode=firmware` followed by `POST /ota/upload` with
   `firmware.bin`.
4. Verify the firmware upload returned HTTP `200`, **then** call
   `POST /api/system/reboot`.

**Recovery if filesystem succeeds but firmware upload fails:** do not reboot
into a mismatched web UI and firmware pair. Keep the gate powered and retry
step 3 (`mode=firmware`) with the verified `firmware.bin`, or re-upload the
previous known-good `littlefs.bin` matching the currently running firmware. If
the gate was rebooted with a mismatched filesystem and the browser UI fails to
load, recover by flashing a complete matching 5-part release over USB (see
[14.3 Canonical wired flash layouts](#143-canonical-wired-flash-layouts-esptool--webserial)).

OTA cannot change the partition table (upgrades across partition-layout changes
require a wired USB flash). For ESP32-C5 receiver firmware updates over the S3
link, see [3.5 C5 firmware and link health](#35-c5-firmware-and-link-health).

---

## Appendix A. Error responses

Error shapes depend on the route family. Always check the **HTTP status code**
first, then inspect payload-level status fields (such as `saveFailed: true` or
`ok: false` inside a `200` JSON body).

| Route family | Success body | Error body |
| --- | --- | --- |
| Timing API v1 (`/api/v1/*`) | `{"ok":true}` or resource JSON | Structured JSON `{"error":"..."}` on `400`, `404` and `503` |
| Timing API v1 race control (`/api/v1/race/countdown`, `/start`, `/stop`, `/clear`) | `200 {"ok":true}` or `202 {"ok":true,"queued":true,"gateManaged":true}` (C5) | `409 {"ok":false,"error":"..."}` |
| Legacy routes (`/timer/*`, `/races/*`, `/led/*`, `/webhooks/*`) | `{"status":"OK",...}` | `{"status":"ERROR","message":"..."}` or `{"error":"..."}` |
| Legacy pass replay (`/api/rh/passes`) | JSON pass page | `{"error":"..."}` on `400` (bad cursor) and `503` (buffer unavailable or response too large) |

Real `400` example (missing required parameter on `/led/color`):

```json
{"status": "ERROR", "message": "Missing color"}
```

Real retryable `503` example (history store busy while saving a race on
`GET /api/v1/race-results`):

```http
HTTP/1.1 503 Service Unavailable
Retry-After: 1
Content-Type: application/json
```

```json
{"error": "History busy"}
```

Common HTTP status codes:

| Code | Meaning |
| --- | --- |
| `202` | Accepted and queued asynchronously (C5 race start/stop/clear/discard/save, SD retry, webhook send, network device scan) |
| `400` | Missing or invalid parameter, header or JSON body |
| `404` | Resource not found, or optional build-flagged route not compiled into this firmware |
| `409` | Busy, race running, SD mount in progress, stale `gateRevision`, unsaved race, wrong receiver mode or update in progress |
| `413` | Event document exceeds 512 KB total or 48 KB metadata limit |
| `500` | Internal flash, SD or LittleFS write/read failure |
| `501` | Feature not supported on this board (for example `/api/storage/sd-retry` without SD support) |
| `503` | Temporarily unavailable (history store busy with `Retry-After: 1`, snapshot unavailable, C5 offline) |

## Appendix B. Build-flag routes

Routes gated behind compile-time flags return `404` when absent (except
`/api/storage/sd-retry`, which returns `501`). A `404` from the gate confirms
the gate is reachable and the optional debug or hardware feature is not built
into that target, whereas a connection refusal or timeout means the gate is
unreachable.

| Flag | Affected routes and fields |
| --- | --- |
| `HAS_RGB_LED` | All `/led/*` routes (`POST /led/color`, `/mode`, `/brightness`, `/preset`, `/override`, `/error`, `/speed`, `/count`, `/fadecolor`, `/strobecolor`, `/racecolor`, `GET /led/debug`) |
| `HAS_SD_CARD_SUPPORT` | `/storage/initsd`, `/storage/sdtest`; `/api/storage/sd-retry` returns `501 {"state":"unsupported"}` when disabled |
| `FPVGATE_USB_NET` | `/api/usbnet/status`, `/api/usbnet/regs` (enabled on all six shipping v1.9.1 boards; disabled on community `XIAOS3Plus` and `LilyGOTEnergyS3`) |
| `FPVGATE_ETH_W5500` | `ethernet` object in `/api/system/info`, `/api/wifi` and `/status` (enabled on `WaveshareS3ETH`) |
| `C5_TIMING_TRACE` | `/api/c5/trace`, `/api/c5/trace.bin` (diagnostic builds only) |
| `C5_UART_TRACE` | `/api/c5/diagState`, `/api/c5/diagPriority` (diagnostic builds only) |
