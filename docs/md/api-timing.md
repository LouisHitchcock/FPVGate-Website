# Timing API v1

Discovery, gate identity, pass replay, slot tuning, race state and results.

Use these routes for new external timing, scoring and overlay clients. Timing
API v1 was introduced in **v1.9.1**: a gate running v1.9.0 returns `404` on
`/api/v1/*`. Probe `GET /api/v1/info` and fall back to `GET /api/system/info`
on `404` to inspect the installed firmware version.

The event objects (`enter`, `exit`, `pass`, `race`, `slot`, `effect`) have
identical fields across WebSocket, SSE and HTTP pass replay.

### 1.1 Reading gate info (`GET /api/v1/info`)

Network discovery finds gate IP addresses on the LAN via UDP port `39491` (see
[Conventions](api-overview.md#conventions)). Once you know a gate's address, call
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
[5.2 Event Director](api-history.md#52-event-director)).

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
