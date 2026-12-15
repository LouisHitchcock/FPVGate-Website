# FPVGate API Reference

Unified reference for every HTTP, SSE and WebSocket route exposed by FPVGate.
This covers the **v1.9.1** firmware and the routes it inherited from **v1.9.0**.

- **Applies to:** FPVGate v1.9.1 (`1.9.1-rc.1` and later) and v1.9.0.
- **Source of truth:** the `v1.9.1` branch at `55d1afd` (11 December 2026).
  Endpoints, parameters and response fields are taken from that source.
- **Legacy status:** routes marked `v1.9.0` are present in both releases;
  routes marked `v1.9.1` were added or changed in v1.9.1.
- Build-flag routes are noted inline and are only present on builds that
  enable them.

---

## Conventions

| Item | Value |
| --- | --- |
| Base URL | `http://<gate>/` — hotspot `192.168.4.1`, fallback `192.168.8.1`, or the configured Ethernet/station address |
| Authentication | None. The API is open to anything that can reach the gate. Do not expose it to an untrusted network. |
| Request bodies | JSON (`application/json`) unless a route says otherwise. Form endpoints accept `application/x-www-form-urlencoded`. |
| Response bodies | JSON unless stated. Errors vary between `{"status":"ERROR","message":"..."}` and `{"error":"..."}`. |
| Slots | Zero-based. A C5 receiver exposes 8 slots; a single-pilot receiver exposes slot 0. |
| Clock | Pass and edge timestamps ending in `Us`, and `us`, are the gate's monotonic microsecond clock. `bootId` changes on every boot. |
| CORS (v1.9.1) | Every `/api` response and `OPTIONS` preflight carries `Access-Control-Allow-Origin: *`, `Access-Control-Allow-Methods: GET,POST,PUT,PATCH,DELETE,OPTIONS`, `Access-Control-Allow-Headers: *` and `Access-Control-Allow-Private-Network: true`. |
| Version tags | `v1.9.0` = present in v1.9.0 and v1.9.1. `v1.9.1` = new or changed in v1.9.1. |

> **Discovery not covered by a route:** send the UDP payload
> `FPVGATE_DISCOVER_V1` to port `39491` on the local subnet. The gate replies
> with `uid`, `gateId`, `gateName`, `bootId`, `version`, `board`, `nodesMax`,
> `rawMax`, `httpPort` and `wsPath`.

---

## Route map

| Area | Routes |
| --- | --- |
| Timing API v1 | `/api/v1/info`, `/clock`, `/events`, `/passes`, `/passes/test`, `/slots`, `/slots/{n}`, `/race`, `/race/countdown`, `/race/start`, `/race/stop`, `/race/clear`, `/event`, `/diagnostics`, `/traces`, `/traces/{timestamp}`, `/race-results`, `/ws` |
| Live race / C5 | `/api/c5/race`, `/race/discard`, `/race/save`, `/race/recalculate`, `/race/setLaps`, `/api/c5/addLap`, `/discardLap`, `/deleteLap`, `/api/c5/trace`, `/trace.bin`, `/api/c5/firmware`, `/update`, `/monitor`, `/diagState`, `/diagPriority` |
| Legacy timer | `/timer/start`, `/countdown`, `/stop`, `/lap`, `/addLap`, `/playbackStart`, `/playbackLap`, `/playbackStop`, `/clearLaps`, `/syncStatus`, `/ping`, `/testSlaveToMaster`, `/remoteLap`, `/rssiStart`, `/rssiStop`, `/distance` |
| History / events | `/races`, `/races/download`, `/races/downloadOne`, `/races/save`, `/races/upload`, `/races/delete`, `/races/clear`, `/races/update`, `/races/updateLaps`, `/api/event`, `/api/marshal/rssi` |
| Tracks | `/tracks`, `/tracks/create`, `/tracks/update`, `/tracks/delete`, `/tracks/select`, `/tracks/clear` |
| Configuration / system | `/config`, `/status`, `/version`, `/api/system/info`, `/api/system/reboot`, `/reboot`, `/api/wifi` |
| Logs / storage / diagnostics | `/api/debuglog`, `/api/log/recent`, `/api/log/status`, `/api/log/sd`, `/api/log/file`, `/storage/initsd`, `/storage/sdtest`, `/api/storage/sd-retry`, `/api/selftest`, `/api/spitest`, `/api/coredump`, `/api/coredump/summary`, `/api/coredump/erase`, `/api/usbnet/status`, `/api/usbnet/regs` |
| LEDs / buzzer / calibration | `/led/*`, `/api/buzzer/test`, `/buzzer/volume`, `/calibration/start`, `/calibration/stop`, `/calibration/data` |
| LED controllers (webhooks) | `/webhooks`, `/webhooks/add`, `/webhooks/update`, `/webhooks/remove`, `/webhooks/clear`, `/webhooks/enable`, `/webhooks/send`, `/webhooks/trigger/flash`, `/webhooks/trigger/off`, `/api/network/devices`, `/api/network/devices/scan` |
| Legacy pass/RSSI bridge | `/api/rh/info`, `/api/rh/clock`, `/api/rh/testPass`, `/api/rh/node`, `/api/rh/events` |
| Streams / static | `/events` (SSE), `/api/rh/events` (SSE), `/api/v1/ws` (WebSocket), `/api/v1/events` (SSE), `/`, `/status` aliases, `/vert-OSD`, `/handcamOverlay`, `/voice_*/*`, `/sounds_*/*`, `/update` |
| Firmware & OTA | `/ota/start`, `/ota/upload`, `/update`, `/api/c5/firmware`, `/api/c5/update`, `https://api.fpvgate.xyz/firmware`, `/firmware/c5mk`, `/dl/{version}/{board}/{file}`, `/dl/c5mk/{version}/{board}/{file}`, `/track` |

---

## 1. Timing API v1 (v1.9.1)

The v1 API is the supported surface for external timing and scoring tools. It
is consistent across transports: the same event objects are sent on the
WebSocket, on SSE and in HTTP replay.

### 1.1 Discovery

`GET /api/v1/info` returns the receiver, slot count, thresholds, frequencies,
race state and capabilities. Use it before tuning or subscribing.

```json
{
  "us": 123456789,
  "bootId": 42,
  "latestPassSeq": 17,
  "schemaVersion": 1,
  "gateId": "A1B2C3",
  "uid": "a1b2c3d4e5f6",
  "gateName": "FPVGate 1",
  "hostname": "fpvgate.local",
  "version": "1.9.1",
  "board": "FPVGateC5MKAIO",
  "capabilities": ["ws", "sse", "passes", "edges", "rssi", "replay",
                   "volatileSlots", "raceResults", "raceControl",
                   "eventDirector", "diagnostics", "traces"],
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
    "gain": { "value": 42, "min": 0, "max": 89 },
    "filter": { "kind": "shared-median", "medianMs": 0 },
    "maxSampleHz": 100
  },
  "slots": [
    {
      "slot": 0,
      "frequencyMhz": 5658,
      "enabled": true,
      "enter": 72,
      "exit": 68,
      "name": "Viper",
      "phonetic": "Viper",
      "color": "#0080FF",
      "racing": true,
      "inside": false
    }
  ],
  "race": { "state": "idle", "eventMode": false, "groupName": "", "activeStep": null }
}
```

`radio.rawMax` selects the RSSI scale: `255` for a single-pilot receiver,
`1023` for C5. `radio.filter.kind` is `shared-median`, `legacy-ema`,
`novacore` or `rx5808`.

### 1.2 Clock and keepalive

`GET /api/v1/clock` returns `us`, `bootId` and `latestPassSeq`, and renews the
15-second timing lease. Repeated `GET /api/v1/clock` calls are a valid
keepalive for HTTP-only clients.

### 1.3 Passes and replay

| Method | Path | Parameters | Response |
| --- | --- | --- | --- |
| `GET` | `/api/v1/passes` | `since` (sequence number) | `latestSeq`, `bootId`, `truncated`, `passes[]` |

The gate retains the latest 64 finalized passes. `truncated: true` means the
requested sequence is older than the buffer. Only passes are replayable. A
malformed `since` returns `400`.

### 1.4 Slot tuning

| Method | Path | Body | Response |
| --- | --- | --- | --- |
| `POST` | `/api/v1/slots` | `{"slots":[...],"gain":42,"persist":false}` | `200 {"ok":true}`, `400` invalid, `503` write failed |
| `POST` | `/api/v1/slots/{n}` | Partial object for slot `n` | Same |

A batch accepts 1–8 distinct slots on C5 or slot 0 on a single-pilot receiver.
Supported fields per slot are `slot`, `frequencyMhz`, `enter`, `exit`, `name`,
`phonetic`, `color` (`#RRGGBB`) and `racing`. Frequency `0` parks a slot.
Thresholds are `0–255` and `enter` must be strictly greater than `exit`. Names
are limited to 20 UTF-8 bytes. `gain` is C5-only, `0–89`.

Writes default to a RAM overlay; reboot restores the saved profile. Set
`persist: true` to save the effective settings. Invalid batches apply nothing.

### 1.5 Synthetic passes

`POST /api/v1/passes/test` with `{"slot":0,"peak":120}` publishes `enter`,
`pass` and `exit` in that order. It takes a sequence number and appears in
replay, but does not create a lap or modify saved results. Returns
`200 {"ok":true}`, or `400` for an invalid slot or peak.

### 1.6 Race state and control

| Method | Path | Response |
| --- | --- | --- |
| `GET` | `/api/v1/race` | `state`, `elapsedMs`, `maxLaps`, `timeLimitS`, `groupName`, `activeStep`, `heatStep`, `slots[]` |
| `POST` | `/api/v1/race/countdown` | Requests the countdown cue |
| `POST` | `/api/v1/race/start` | Starts the race; `202` on C5 (queued), `409` if busy |
| `POST` | `/api/v1/race/stop` | Stops and saves through the normal path |
| `POST` | `/api/v1/race/clear` | Clears the live lap table; a C5 race must be stopped and saved first |

Each `slots[]` entry contains `slot`, `laps[]`, `bestLapMs` and `lastLapMs`.
`state` is `idle`, `countdown`, `running` or `finished`.

> These four POST routes are rewritten to the legacy `/timer/*` handlers, so
their success bodies use the legacy shape (`{"status":"OK"}`), not
`{"ok":true}`.

### 1.7 Event Director document

`GET /api/v1/event` returns:

```json
{ "schemaVersion": 1, "gateId": "A1B2C3", "event": { ... } }
```

`404` means no event is stored; `503` means event storage is busy.

### 1.8 Diagnostics

`GET /api/v1/diagnostics` returns:

- `c5Online`, `c5Connected`, `c5Version`
- `scanRateHz`, `scanRecords`, `sweepHz` (`null` when no scan is running)
- `uartErrors.frame`, `uartErrors.parity`
- `passCounts.latestSeq`, `passCounts.c5QueueFull`
- `batteryV`, `vbatMv`, `heapFree`, `uptimeS`
- `wifiRssi`, `ethLink`
- `linkedClients.ws`, `linkedClients.sse`, `linkedClients.lease`

### 1.9 Saved traces

| Method | Path | Response |
| --- | --- | --- |
| `GET` | `/api/v1/traces` | `{schemaVersion, gateId, traces[]}` |
| `GET` | `/api/v1/traces/{timestamp}` | Trace for the saved race |

Trace responses are `application/octet-stream` for v2 recordings and
`application/json` for legacy recordings. Check `Content-Type` before
decoding. The JSON form is:

```json
{ "timestamp": 1796169600, "intervalMs": 20, "sampleCount": 4500,
  "truncated": false, "samples": [12, 14, 13] }
```

The live WebSocket remains the source for full-resolution C5 peaks and
threshold edges.

### 1.10 Saved race results

`GET /api/v1/race-results` returns up to four saved races per page, newest
first.

```json
{
  "schemaVersion": 1,
  "races": [{
    "timestamp": 1796169600,
    "name": "Heat 1",
    "trackName": "Club track",
    "runs": [{
      "name": "Pilot A",
      "callsign": "PilotA",
      "slot": 0,
      "frequencyMhz": 5658,
      "gate1Ms": 1400,
      "lapTimesMs": [8100, 7900]
    }]
  }],
  "hasMore": false,
  "nextBefore": 0,
  "total": 1
}
```

Follow `nextBefore` as an exclusive `before` query parameter while `hasMore`
is true. A malformed cursor returns `400`; a busy history store returns `503`
with `Retry-After: 1`.

- `timestamp` is the saved race's Unix timestamp in seconds and its local
  history key.
- `slot` is zero-based when known. `slot` and `frequencyMhz` are `null` when
  unknown.
- `gate1Ms` is the first crossing's elapsed time, or `null` when there were no
  crossings. `lapTimesMs` holds subsequent lap durations.
- Pagination re-reads saved history on each request. Start a fresh walk to
  pick up new or edited races.

---

## 2. WebSocket API (v1.9.1)

Connect to `ws://<gate>/api/v1/ws`. The first text frame is `hello`:

```json
{
  "type": "hello",
  "us": 123456789,
  "bootId": 42,
  "latestPassSeq": 17,
  "schemaVersion": 1,
  "gateId": "A1B2C3",
  "uid": "a1b2c3d4e5f6",
  "gateName": "FPVGate 1",
  "sampleHzMax": 100,
  "capabilities": ["rssiBatch", "rssiReplay", "set_nodes", "identify", "health", "scan"],
  "discoveryPort": 39491,
  "nodesMax": 8,
  "rawMax": 1023,
  "rssiHz": 30,
  "maxRssiHz": 50
}
```

Commands use `op` or `cmd` interchangeably. An optional `id` is echoed on the
acknowledgement or reply.

### 2.1 Commands

| Command | Fields | Reply |
| --- | --- | --- |
| `ping` | `t` (or `clientTs`) | `{"type":"pong","t":...,"clientTs":...,"us":...,"gateUs":...,"bootId":...,"latestPassSeq":...}` |
| `subscribe` | `events[]`, `rssiHz` (0–50), `sampleHz` (0–100), `batchSize` | Acknowledgement; omitted fields keep their current value |
| `replay` | `since` | Buffered `pass` events, then `{"type":"replayEnd","latestSeq":N,"truncated":bool}` |
| `rssi_replay` | `since` | Buffered `rssiBatch` frames, then `{"type":"rssiReplayEnd","latestSeq":N,"truncated":bool}` |
| `set_nodes` | `nodes[]`, optional `gain`, `persist` | `{"type":"set_nodes","ok":bool,"status":N}` |
| `health` | — | `{"type":"health",...}` with C5 status, scan rate, link state, battery, heap, uptime |
| `identify` | `on` (bool) | Acknowledgement; pulses LEDs and chirps the buzzer for 15 s |
| `race_state` | `state` = `countdown` / `running` / `finished` / `idle` | Acknowledgement; cues local hardware |
| `lap_fx` | optional `lapMs`, `slot`, `color` (`#RRGGBB`) | Acknowledgement; flashes lap LEDs (using `color`, else the `slot`'s pilot colour, else white) |
| `scan` | `mode`, `startMhz`, `stopMhz`, `stepMhz` | Scan acknowledgement; see §2.5 |

The default subscription includes `rssi`, `enter`, `exit`, `pass`, `race`
and `slot`, with RSSI at 30 Hz. Add `effect` to the `events` array to opt in
to accepted cue requests. At most four WebSocket clients are served at once.
Send a `ping` at least every 10 s while using the gate for external timing;
opening the stream starts a 15-second lease.

`set_nodes` accepts one entry per slot (`nodesMax` entries). Each entry may set
`slot` (defaults to the array index), `frequencyMhz` (or `freqMhz`), `enabled`,
`enter`, `exit`, `name`, `phonetic`, `color` (`#RRGGBB`) and `racing` — the
same slot fields as `POST /api/v1/slots`. `enabled: false` or frequency `0`
parks a slot. Settings are volatile unless `persist: true`. Antenna and dBm
fields are not available.

### 2.2 Event objects

| Event | Fields |
| --- | --- |
| `rssi` | `us`, `rssi[]`, `raw[]`, `peakAge[]`, `inMask` |
| `enter` | `bootId`, `slot`, `frequencyMhz`, `us`, `rssi`, `raw`, `threshold` |
| `exit` | Same as `enter`, plus `peak` and `rawPeak` |
| `pass` | `bootId`, `seq`, `slot`, `frequencyMhz`, `us`, `levelUs`, `enterUs`, `exitUs`, `peak`, `rawPeak`, `node`, `freqMhz`, `peakUs`, `floorRaw` |
| `race` | `state`, `us`, `elapsedMs`, `groupName`, `activeStep` |
| `slot` | `slot`, `frequencyMhz`, `enabled`, `enter`, `exit`, `name`, `phonetic`, `color`, `racing`, `inside`, `gain`, `persisted` |
| `effect` | Accepted `identify`, `race_state` and `lap_fx` cue requests |

For C5, `raw` is the highest admitted 10-bit sample and `rssi` is
`raw / 4` rounded down. A pass commits after 300 ms below exit; re-entry in
that interval can produce more edges for the same pass. `us` is the midpoint
of the full-resolution peak and `levelUs` the midpoint at the 0–255 scale.

### 2.3 Sampled RSSI stream

`subscribe` with `sampleHz: 50` or `sampleHz: 100` enables `rssiBatch`
frames. At 100 Hz, `batchSize` may be 2–4 rows; at 50 Hz, two rows. Each
frame contains `seq`, `seqStep`, `bootId`, `gateUs`, `dtUs`, `offsetUs[]`,
`enabledMask[]`, `samples[][]`, `truncated` and `replay`.

Add each row's `offsetUs` to `gateUs` for its timestamp. A row is a snapshot
of the latest filtered receiver values; disabled slots report zero. Use
`rawMax` to select the scale.

`rssi_replay` returns up to 256 rows (about 2.6 s at 100 Hz). Resume from the
last row's sequence computed from `seq` and `seqStep`.

### 2.4 Spectrum scan (v1.9.1)

Sweeps the band by retuning the C5's eight slots in batches, then restores the
normal pilot slots. Requires the C5 receiver online and refuses to run while a
race is active.

```json
{"cmd":"scan","mode":"once","startMhz":5180,"stopMhz":5917,"stepMhz":5,"id":7}
```

| Field | Default | Meaning |
| --- | --- | --- |
| `mode` | `once` | `once`, `live` or `stop` |
| `startMhz` | 5180 | Clamped to 5180 minimum |
| `stopMhz` | 5917 | Clamped to 5917 maximum |
| `stepMhz` | 5 | 1–50 MHz |

Bins = `(stopMhz - startMhz) / stepMhz + 1`, maximum 160. Acknowledgement:
`{"type":"scan","ok":true,"status":200,"mode":"once","startMhz":5180,"stopMhz":5917,"stepMhz":5,"bins":148}`.
`503` = C5 not online, `409` = race running, `400` = invalid range or mode.

Each completed sweep goes only to the requesting client:

```json
{"type":"scan","startMhz":5180,"stopMhz":5917,"stepMhz":5,"passMs":1430,"values":[12,14,13]}
```

`values[i]` is the RSSI at `startMhz + i * stepMhz`. A live scan stops if a
race starts, the client disconnects or the receiver goes away.

### 2.5 SSE equivalent (v1.9.1)

`GET /api/v1/events` is an EventSource stream carrying the same named events
(`hello`, `rssi`, `enter`, `exit`, `pass`, `race`, `slot`, `effect`). Parse
each event's JSON data with the same decoder as the WebSocket. The SSE RSSI
rate is 30 Hz.

---

## 3. Live race and C5 endpoints

### 3.1 C5 race snapshot

`GET /api/c5/race` (v1.9.0) returns the current or last C5 race:

```json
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
  "pilots": [{
    "slot": 0,
    "frequency": 5658,
    "name": "Pilot A",
    "phonetic": "Pilot A",
    "color": "#0080FF",
    "totalLaps": 3,
    "bestLapMs": 7900,
    "best3Ms": 24100,
    "laps": [8100, 7900, 8000],
    "rawLaps": [8100, 7900, 8000],
    "discarded": [1]
  }]
}
```

`rawLaps` and `discarded` are only present once a lap has been discarded;
`discarded` lists indices into `rawLaps`.

### 3.2 Race control

| Method | Path | Parameters | Response |
| --- | --- | --- | --- |
| `POST` | `/api/c5/race/discard` | — | `202` accepted, `409` busy/running, `404` no C5 race control (v1.9.1) |
| `POST` | `/api/c5/race/save` | — | `202` accepted, `409` no unsaved practice session (v1.9.1) |
| `POST` | `/api/c5/race/recalculate` | optional `pilot` | Rebuilds active laps from the live RSSI capture (v1.9.1) |
| `POST` | `/api/c5/race/setLaps` | JSON `{minLapMs, pilots:[{slot,lapTimes[]}]}` | Replaces laps for active slots (v1.9.1) |

`recalculate` returns `409` when no race is running or no live capture exists.
`setLaps` is used by mid-race marshalling and returns `409` when no race is
running or no active pilot was updated. `/api/c5/race/discard` discards a
failed or unsaved race (the save escape hatch), while `/api/c5/discardLap`
marks one lap. `/api/c5/race/save` saves the current practice session.

### 3.3 Live lap editing

| Method | Path | Parameters | Response |
| --- | --- | --- | --- |
| `POST` | `/api/c5/addLap` | `pilot` = 0–7 | `{"status":"OK"}`; `400` missing pilot, `409` no running race (v1.9.0) |
| `POST` | `/api/c5/discardLap` | `pilot`, `index`, optional `discard` (`0` restores) | `{"status":"OK"}`; `400`/`409` on error (v1.9.1) |
| `POST` | `/api/c5/deleteLap` | `pilot`, `index`, optional `merge` | `{"status":"OK"}`; `400`/`409` on error (v1.9.0) |

`discardLap` keeps the pass in the recording and marks it as discarded.
`deleteLap` removes it; `merge=1` folds its time into the next lap.

### 3.4 C5 timing trace

These routes exist only on builds with `C5_TIMING_TRACE`.

| Method | Path | Parameters | Response |
| --- | --- | --- | --- |
| `POST` | `/api/c5/trace` | `node` (0–7), `ms` (1–180000) | `200 "Armed"`, `409` if busy/invalid/no PSRAM |
| `DELETE` | `/api/c5/trace` | — | `200 "Stopped"` |
| `GET` | `/api/c5/trace` | — | `active`, `full`, `count`, `firstUs`, `pilot`, `recordBytes` |
| `GET` | `/api/c5/trace.bin` | — | `application/octet-stream` sample dump; `409` if the trace is still running |

### 3.5 C5 firmware and link health

| Method | Path | Parameters | Response |
| --- | --- | --- | --- |
| `POST` | `/api/c5/firmware` | Raw application image body | `200 {board,version,size}`, `400` invalid image, `409` busy/race |
| `POST` | `/api/c5/update` | — | `200 {"status":"OK"}`; `409` with `error` if offline, too old, wrong board, race running or update busy |
| `GET` | `/api/c5/update` | optional `releaseRx` (bench) | `c5`, `image`, `link`, `releasedRx`, `sent`, `size`, `state`, `error` |
| `GET` | `/api/c5/monitor` | — | Identity, link counters and on-demand health (v1.9.1) |
| `GET` | `/api/c5/diagState` | — | `eventActive`, `eventError`, `eventLocked` (build flag `C5_UART_TRACE`) |
| `POST` | `/api/c5/diagPriority` | `priority` | Sets UART diagnostic priority; `400`/`409` on error (build flag `C5_UART_TRACE`) |

`/api/c5/update` `state` is one of `idle`, `starting`, `sending`,
`finishing`, `restarting`, `done`, `failed`.

`/api/c5/monitor` includes:

- Identity/status: `enabled`, `present`, `online`, `hearsS3`,
  `hearingKnown`, `state`, `scanMode`, `firmware`, `version`, `board`,
  `serial`, `gain`, `enabledPilots`, `heartbeatAgeMs`
- `link`: `rxBytes`, `txBytes`, `acceptedSamples`, `scanRecords`,
  `sampleSequenceGaps`, `sampleQueueDrops`, `badRecords`, `badCrcs`,
  `badLengths`, `badShapes`, `uartFifoOverflows`, `uartBufferFull`,
  `uartFrameErrors`, `maxPollGapUs`, `deafEvents`, `echoLines`
- `rssi[]`: per-slot RSSI
- `health`: `supported`, `uptimeSec`, `freeHeap`, `minFreeHeap`,
  `largestBlock`, `tempC`, `resetReason`, `cycles`, `abortedCycles`,
  `radioTimeouts`, `radioIncomplete`, `uartBadLines`, `uartDriverErrors`,
  `ageMs`

---

## 4. Legacy timer and synchronization endpoints

These power the built-in UI and synchronization between linked gates. They
remain available in v1.9.1.

| Method | Path | Parameters | Response |
| --- | --- | --- | --- |
| `OPTIONS` | `/timer/start`, `/countdown`, `/stop`, `/clearLaps`, `/remoteLap` | — | `204` with CORS headers |
| `POST` | `/timer/start` | optional `timestamp` | `{"status":"OK"}`; on C5 `202 {"status":"OK","gateManaged":true}` or `409` |
| `POST` | `/timer/countdown` | — | `{"status":"OK"}` |
| `POST` | `/timer/stop` | — | `{"status":"OK"}`; on C5 `202 {"status":"OK","gateManaged":true}` |
| `POST` | `/timer/lap` | — | Flashes the lap LED and returns `{"status":"OK"}` |
| `POST` | `/timer/addLap` | JSON `{lapTime}` | Broadcasts a lap; `{"status":"OK"}` |
| `POST` | `/timer/playbackStart` | — | Broadcasts `started`; `{"status":"OK"}` |
| `POST` | `/timer/playbackLap` | JSON `{lapTime}` | Broadcasts a lap; `{"status":"OK"}` |
| `POST` | `/timer/playbackStop` | — | Broadcasts `stopped`; `{"status":"OK"}` |
| `POST` | `/timer/clearLaps` | — | Clears laps; on C5 `202`/`409` |
| `GET` | `/timer/syncStatus` | — | `timerNumber`, `raceSyncMode`, `hostname` |
| `GET` | `/timer/ping` | — | `status`, `hostname`, `raceSyncMode` |
| `POST` | `/timer/testSlaveToMaster` | — | `status`, `raceSyncMode`, `masterHostname`, `testLapTime` |
| `POST` | `/timer/remoteLap` | JSON `{lapTimeMs,pilotName,pilotPhonetic,pilotColor,slaveHostname}` | `{"status":"OK"}`; `409` on C5 |
| `POST` | `/timer/rssiStart` | — | Starts the RSSI stream; `{"status":"OK"}` |
| `POST` | `/timer/rssiStop` | — | Stops the RSSI stream; `{"status":"OK"}` |
| `GET` | `/timer/distance` | — | `totalDistance`, `distanceRemaining`, `trackId`, `trackName`, `trackDistance` |

---

## 5. Race history and Event Director

### 5.1 History

| Method | Path | Parameters | Response |
| --- | --- | --- | --- |
| `GET` | `/races` | optional `page`, `before` | History snapshot; paginated when `page` or `before` is present |
| `GET` | `/races/download` | — | `application/octet-stream` attachment `races.json` |
| `GET` | `/races/downloadOne` | `timestamp` | One saved race; `400` missing, `404` not found |
| `POST` | `/races/save` | JSON race object | `{"status":"OK"}` or `{"status":"ERROR"}`; on C5 managed by the gate (`200`/`409`) |
| `POST` | `/races/upload` | JSON full history | `{"status":"OK"}` or `{"status":"ERROR"}` |
| `POST` | `/races/delete` | `timestamp` | `{"status":"OK"}`; `400` missing |
| `POST` | `/races/clear` | — | `{"status":"OK"}` or `{"status":"ERROR"}` |
| `POST` | `/races/update` | `timestamp`, `name`, `tag`, optional `totalDistance`, `notes` | `{"status":"OK"}`; `400` missing |
| `POST` | `/races/updateLaps` | JSON `{timestamp,lapTimes[]}` or `{timestamp,pilots[]}` | `{"status":"OK"}`; `400` invalid |

The `/races/save` race object accepts `timestamp`, `fastestLap`, `medianLap`,
`best3LapsTotal`, `pilotName`, `pilotCallsign`, `frequency`, `band`,
`channel`, `notes`, `name`, `tag`, `trackId`, `trackName`, `totalDistance`,
`syncMode`, `lapTimes[]` and `pilots[]`. Each pilot may include `name`,
`callsign`, `color`, `fastestLap`, `isLocal`, `slot`, `frequency`, `enter`,
`exit`, `lapTimes[]` and `discardedPasses[]`.

### 5.2 Event Director

| Method | Path | Body | Response |
| --- | --- | --- | --- |
| `GET` | `/api/event` | — | Raw event document; `404` no event, `503` storage busy |
| `POST` | `/api/event` | Raw event JSON | `{"status":"OK","revision":N}`; `413` too large, `409` busy, `500` incomplete |

`POST /api/event` is a streaming upload. Do not set a JSON content type and
expect form parsing; send the document as the request body.

### 5.3 Saved RSSI traces

`GET /api/marshal/rssi`:

- `?timestamp=<unix>` returns a saved trace (v2 binary octet-stream or legacy
  JSON).
- `?live` returns the live 8-channel recording as octet-stream; `409` when no
  live capture exists, `404` when no samples are available yet.

---

## 6. Tracks

| Method | Path | Parameters / Body | Response |
| --- | --- | --- | --- |
| `GET` | `/tracks` | — | Track list JSON |
| `POST` | `/tracks/create` | JSON `{trackId,name,tags,distance,notes}` | `{"status":"OK"}` or `{"status":"ERROR"}` |
| `POST` | `/tracks/update` | JSON `{trackId,name,tags,distance,notes}` | `{"status":"OK"}`; `400` missing `trackId` |
| `POST` | `/tracks/delete` | `trackId` | `{"status":"OK"}` or `{"status":"ERROR"}`; `400` missing |
| `POST` | `/tracks/select` | `trackId` (`0` deselects) | `{"status":"OK"}`; `404` not found, `400` missing |
| `POST` | `/tracks/clear` | — | `{"status":"OK"}` or `{"status":"ERROR"}` |

Track objects use `trackId`, `name`, `notes`, `tags` and `distance`.

---

## 7. Configuration, system and networking

| Method | Path | Parameters | Response |
| --- | --- | --- | --- |
| `GET` | `/config` | — | Full configuration JSON; `503` if a snapshot is unavailable |
| `POST` | `/config` | Configuration JSON | `200 {"status":"OK"}`; `409` when switching receiver type mid-race |
| `GET` | `/status` | — | `text/plain` heap, storage, chip, network and config dump |
| `GET` | `/version` | — | `text/plain` firmware version string |
| `GET` | `/api/system/info` | optional `resetHeapLow` | Build, memory, temperature, partitions and network details |
| `POST` | `/api/system/reboot` | — | `{"status":"OK","message":"Rebooting"}`; reboot is deferred |
| `POST` | `/reboot` | — | `{"status":"OK","message":"Rebooting..."}` |
| `GET` | `/api/wifi` | — | `mode`, `ssid`, `ip`, `clients`, `rssi`, `connected`, optional `ethernet` |

`POST /config` accepts the same object returned by `GET /config`. During a C5
race, threshold, lap-limit, gain, channel and roster changes are accepted and
persisted when the race stops; switching receiver hardware is refused with
`409`.

`/api/system/info` key groups:

- App: `version`, `board`, `chip`, `chipRevision`, `flashSize`,
  `sdkVersion`, `uptimeSec`, `tempC`
- Memory: `heapFree`, `heapLow`, `heapLargest`, `psramSize`, `psramFree`,
  `lowHeap`
- Work: `busyRefusals`, `requestsNow`, `rhPasses`
- Network: `ethSupported`, `ethernet`
- Partitions: `app`, `filesystem`, `hasCoredumpPartition`

---

## 8. Logs, storage and diagnostics

### 8.1 Logs

| Method | Path | Parameters | Response |
| --- | --- | --- | --- |
| `GET` | `/api/debuglog` | — | `{logs:[{seq,timestamp,message}]}`; `503` busy |
| `GET` | `/api/log/recent` | — | `text/plain` ring buffer; `503` busy |
| `GET` | `/api/log/status` | — | `sdAvailable`, `sdEnabled`, `boot`, `recoveredPrevious`, `unsaved`, `lost`, `savedBytes`, `writeFailures`, `lastWriteAgoMs`, `fileBytes`, `oldFileBytes` |
| `POST` | `/api/log/sd` | `enabled=0|1` | `{sdEnabled:bool}`; `400` missing, `409` no SD, `500` write failed |
| `GET` | `/api/log/file` | `part=0|1` | `text/plain` log download; `404` no log |

### 8.2 Storage

| Method | Path | Response |
| --- | --- | --- |
| `POST` | `/storage/initsd` | `{"status":"OK","message":"SD card initialized"}` or `500` |
| `GET` | `/storage/sdtest` | `text/plain` directory and file listing |
| `POST` | `/api/storage/sd-retry` | `{"state":"pending"}` (`202`), `mounted` (`200`), `busy` (`409`), `unsupported` (`501`) — v1.9.1 |
| `GET` | `/api/storage/sd-retry` | `{"state":"idle|pending|mounted|failed|busy"}` — v1.9.1 |

### 8.3 Self-test and hardware

| Method | Path | Parameters | Response |
| --- | --- | --- | --- |
| `GET` | `/api/selftest` | — | `{tests:[{name,status,passed,details,duration}], c5:{serial,firmware,board}}` |
| `GET` | `/api/spitest` | — | `{passed,spread,min,max,channels:[{label,freq,rssi}]}`; `409` in C5 mode, `500` no RX5808 |
| `GET` | `/api/coredump/summary` | — | `present`, `size`, `cause`, `pc`, `task`, `backtrace`, `btCorrupted`, `resetReason`, `elfSha256`, `summary`, `vaddr` |
| `GET` | `/api/coredump` | — | Raw core dump download; `404` none, `500` read error |
| `POST` | `/api/coredump/erase` | — | Erases the stored core dump |
| `GET` | `/api/usbnet/status` | optional `repair` | USB networking counters and heap state |
| `GET` | `/api/usbnet/regs` | — | USB register and transfer counters |

`/api/selftest` status values are `PASS`, `FAIL` and `SKIP`. Tests are
runtime-gated, so a board without a feature reports `SKIP` rather than
disappearing.

---

## 9. LEDs, buzzer and calibration

All LED endpoints accept form parameters and return `{"status":"OK"}` on
success or `400` on an invalid value.

| Method | Path | Parameter | Meaning |
| --- | --- | --- | --- |
| `POST` | `/led/color` | `color` (`RRGGBB`) | Base colour |
| `POST` | `/led/mode` | `mode` | LED effect mode |
| `POST` | `/led/brightness` | `brightness` | Brightness |
| `POST` | `/led/preset` | `preset` | Apply a preset |
| `POST` | `/led/override` | `enable` (`0`/`1`) | Manual override |
| `POST` | `/led/error` | `code` | Error indication |
| `POST` | `/led/speed` | `speed` | Effect speed |
| `POST` | `/led/count` | `count` | RGB LED count (v1.9.1) |
| `POST` | `/led/fadecolor` | `color` | Fade colour |
| `POST` | `/led/strobecolor` | `color` | Strobe colour |
| `POST` | `/led/racecolor` | `color` | Race colour |
| `GET` | `/led/debug` | — | LED debug state |

Buzzer and calibration:

| Method | Path | Parameter | Response |
| --- | --- | --- | --- |
| `POST` | `/api/buzzer/test` | — | `200`, `409` while a race runs, `503` unavailable |
| `POST` | `/buzzer/volume` | `volume` | `{"status":"OK"}` or `400` |
| `POST` | `/calibration/start` | — | Starts calibration; `409` if unavailable |
| `POST` | `/calibration/stop` | — | Stops calibration |
| `GET` | `/calibration/data` | — | Current calibration samples |

---

## 10. LED controllers (webhooks)

Controller management, per-controller names and event masks, and device
discovery are v1.9.1 features. Each route addresses a remote LED controller
by IP. Race events are sent when the "Light gates on race events" switch is
on; manual effects work either way.

| Method | Path | Parameters | Response |
| --- | --- | --- | --- |
| `GET` | `/webhooks` | — | `enabled`, `webhooks[]`, `devices[]`, `network` |
| `POST` | `/webhooks/add` | `ip`, optional `name`, `events` | `{"status":"OK","message":"Controller added"}`; `400`/`409` |
| `POST` | `/webhooks/update` | `ip`, optional `name`, `events` | `{"status":"OK","message":"Controller updated"}`; `404` |
| `POST` | `/webhooks/remove` | `ip` | `{"status":"OK","message":"Controller removed"}`; `404` |
| `POST` | `/webhooks/clear` | — | `{"status":"OK","message":"All controllers removed"}` |
| `POST` | `/webhooks/enable` | `enabled=1|0` | `{"status":"OK","message":"Race events on/off"}` |
| `POST` | `/webhooks/send` | JSON `{ip,effect,color[r,g,b],brightness,speed}` | `202 {"status":"OK","queued":N}`; `404`/`409` |
| `POST` | `/webhooks/trigger/flash` | optional `ip` | `{"status":"OK","message":"Sent","queued":N}` |
| `POST` | `/webhooks/trigger/off` | optional `ip` | Same as flash |

`events` is a bit mask. `ip` may be `all` for `/webhooks/send` and the manual
triggers.

Device discovery:

| Method | Path | Response |
| --- | --- | --- |
| `POST` | `/api/network/devices/scan` | `202 {"status":"OK","message":"Searching"}`; `409` during a race, `503` if it cannot start |
| `GET` | `/api/network/devices` | `state` (`idle`/`scanning`/`done`), `ageMs`, `devices[]`, `network` |

Each found device may include `ip`, `mac`, `name`, `service`, `hotspot`,
`mdns`, `web` and `added`.

---

## 11. Legacy pass/RSSI bridge

These routes are a compatibility bridge for clients that expect the older
pass/RSSI shape. They are independent of the v1 API and remain available in
v1.9.1.

| Method | Path | Parameters | Response |
| --- | --- | --- | --- |
| `GET` | `/api/rh/info` | — | `api` (`2`), `version`, `board`, `radio`, `rssiMax`, `rawMax`, `filter`, `minMhz`, `maxMhz`, `nodes[]`, `us` |
| `GET` | `/api/rh/clock` | — | `{"us":N}`; also renews the bridge lease |
| `POST` | `/api/rh/testPass` | `node` | `{"status":"OK"}`; `400` bad node, `409` bridge not linked, `503` queue full |
| `POST` | `/api/rh/node` | JSON `{node,frequency,enter,exit}` | Stored slot as `{node,frequency,enter,exit}`; `400` bad node |

`/api/rh/events` is an SSE stream:

| Event | Payload |
| --- | --- |
| `rhPass` | `node`, `us`, `peak`, optional `rawPeak`, optional `levelUs` |
| `rhRssi` | `rssi[]`, `raw[]` (C5), `us`, `peakAge[]`, `levelPeakAge[]` (C5), `in` |

The bridge sends passes and RSSI only while a client has renewed the lease via
`/api/rh/clock`.

---

## 12. Legacy SSE stream `/events`

`GET /events` is an EventSource stream used by the built-in UI.

| Event | Payload |
| --- | --- |
| default (`message`) | Initial `start` payload with an event ID and a 1 s reconnect hint |
| `lap` | Lap time in milliseconds as a number |
| `rssi` | Single-pilot RSSI as a number |
| `raceState` | `started`, `stopped`, `cleared` |
| `slaveLap` | `lapTimeMs`, `pilotName`, `pilotPhonetic`, `pilotColor`, `slaveHostname` |
| `c5Rssi` | `rssi[]`, `freq[]`, `in[]`, link counters, `on`, `hears`, `state`, `gain`, etc. |
| `c5Timing` | `tuneToTuningUs`, `tuningToReadyUs`, `readyToFirstSampleUs`, `tuneToFirstSampleUs` |
| `c5Lap` | `pilot`, `lap`, `lapTimeMs`, `racer`, `countedLap`, `countedMs` |
| `c5RssiFast` | `v[]` (0–1023 peaks) and `in` (bit mask) |
| `configUpdated` | `updated` |
| `c5RaceSync` | `sync` |
| `keepalive` | Periodic ping with a timestamp |

---

## 13. Static files, audio and updater

| Method | Path | Response |
| --- | --- | --- |
| `GET` | `/`, `/generate_204`, `/gen_204`, `/library/test/success.html`, `/hotspot-detect.html`, `/connectivity-check.html`, `/check_network_status.txt`, `/ncsi.txt`, `/fwlink`, `/connecttest.txt`, `/connecttest.txt.gz`, `/connecttest.txt/index.htm`, `/connecttest.txt/index.htm.gz` | Captive-portal page |
| `GET` | `/vert-OSD` | `vert-osd.html` |
| `GET` | `/handcamOverlay` | `handcamOverlay.html` |
| `GET` | `/voice_default_en/*`, `/voice_rachel_en/*`, `/voice_adam_en/*`, `/voice_antoni_en/*`, `/voice_matilda_en/*`, `/voice_german_de/*`, `/voice_spanish_es/*`, `/voice_french_fr/*`, `/voice_en/*`, `/voice_de/*`, `/voice_es/*`, `/voice_fr/*`, `/sounds_default/*`, `/sounds_rachel/*`, `/sounds_adam/*`, `/sounds_antoni/*`, `/sounds_matilda/*`, `/sounds/*` | `audio/mpeg` from SD or LittleFS |
| `GET` | everything else | Static file from LittleFS, or `404` |
| `*` | `/update` | Built-in web firmware/filesystem updater |

The web updater is configured **not** to reboot automatically: a full update
is a filesystem upload followed by a firmware upload, and the client calls
`/api/system/reboot` or `/reboot` once both have landed. See §14 for the
programmatic OTA and firmware release endpoints.

---

## 14. Firmware releases and OTA updates

Third-party flashers, timer plugins and scripts can fetch official firmware
binaries directly from `https://api.fpvgate.xyz` (without using the GitHub API)
and flash them either over USB (`esptool` / WebSerial) or over the air to a
running gate.

### 14.1 Firmware Releases API (`https://api.fpvgate.xyz`)

Base URL: `https://api.fpvgate.xyz`. Both the index and binary downloads send
`Access-Control-Allow-Origin: *`, so browser-based web flashers can fetch
directly cross-origin.

| Method | URL | Parameters | Response |
| --- | --- | --- | --- |
| `GET` | `https://api.fpvgate.xyz/firmware` | — | FPVGate (ESP32-S3) stable release index (`schema: 1`); also at `/v1/releases` |
| `GET` | `https://api.fpvgate.xyz/firmware/c5mk` | — | FPVGate C5MK (ESP32-C5) stable release index (`schema: 1`); also at `/v1/c5mk/releases` |
| `GET` | `https://api.fpvgate.xyz/dl/{version}/{board}/{file}` | `src`, `key` (or `X-API-Key`), optional `cv` | Raw S3 `.bin` image with `X-Firmware-SHA256` header |
| `GET` | `https://api.fpvgate.xyz/dl/c5mk/{version}/{board}/{file}` | `src`, `key` (or `X-API-Key`), optional `cv` | Raw C5MK `.bin` image with `X-Firmware-SHA256` header |
| `POST` | `https://api.fpvgate.xyz/firmware/keys/request` | JSON `{src,project_name,email,project_url,notes}` | Requests a free developer API key (pending admin approval) |
| `POST` | `https://api.fpvgate.xyz/track` | JSON flash telemetry | Optional flash-outcome reporting |

#### Release index

`GET https://api.fpvgate.xyz/firmware` (or `/v1/releases`) lists stable
releases using the same board layouts and verified flash offsets as the
official web flasher:

```json
{
  "schema": 1,
  "latest": "v1.9.0",
  "download": "https://api.fpvgate.xyz/dl/<version>/<board>/<file>?src=<your tool>",
  "versions": {
    "v1.9.0": {
      "release_notes": "https://fpvgate.xyz/firmware/v1.9.0/Release_Notes.txt",
      "boards": {
        "fpvgateaio": {
          "name": "FPVGate AIO",
          "chip": "esp32s3",
          "parts": [
            {
              "file": "bootloader.bin",
              "offset": 0,
              "offset_hex": "0x0",
              "size": 15104,
              "sha256": "1776e4dd...f343",
              "url": "https://api.fpvgate.xyz/dl/v1.9.0/fpvgateaio/bootloader.bin"
            }
          ]
        }
      }
    }
  }
}
```

- Board keys match the lowercase IDs used by the web flasher (`fpvgateaio`,
  `esp32s3`, `seeedxiaos3`, `fpvgatesolo`, `xiaos3plus`, etc. for S3;
  `c5mkaio`, `c5zero`, `xiaoc5` for C5MK) and match `board.toLowerCase()` from
  `GET /api/v1/info` or `GET /api/system/info`.
- C5MK entries use `chip: "esp32c5"` with offsets `0x2000` (`bootloader.bin`),
  `0x8000` (`partitions.bin`), `0xf000` (`ota_data_initial.bin`), and `0x20000`
  (`firmware.bin`), plus optional `app_version` and `uart` metadata.
- `schema` only increments on breaking changes; ignore unrecognised fields.
- Pre-release builds are indexed separately at
  `https://fpvgate.xyz/preRelease/index.json` with binaries under
  `https://fpvgate.xyz/preRelease/{tag}/{board}/`.

#### Downloading binaries

Third-party tools need a free developer API key tied to their `src` ID.
Request one at [fpvgate.xyz/firmware-api-key.html](https://fpvgate.xyz/firmware-api-key.html)
(or via `POST https://api.fpvgate.xyz/firmware/keys/request`). Append `src`
and `key` (or send an `X-API-Key` header) to each part's `url`:

```text
https://api.fpvgate.xyz/dl/v1.9.0/fpvgateaio/firmware.bin?src=rotorhazard&key=fgk_...&cv=1.2.0
```

| Parameter | Required | Meaning |
| --- | --- | --- |
| `src` | Yes | Registered tool identifier: lowercase letters, digits, `-` and `_`, up to 32 characters |
| `key` | Yes* | Issued developer API key (or `X-API-Key` header). \*Built-in `gate-ota` is exempt. |
| `cv` | No | Client tool version |

Requests without a valid `src` return `400`; missing `key` returns `401`;
invalid, revoked or mismatched keys return `403`. `404` means the file is not
in the index; `502` / `503` are transient. Responses include an
`X-Firmware-SHA256` header — verify each file against its `sha256` from the
index before flashing, and cache downloaded binaries for offline race-day use.

#### Wired flashing (`esptool` / WebSerial)

Write **every** part in `parts[]` at its listed `offset` in a single flash
command. FPVGate is not a single merged binary: the `littlefs.bin` offset
depends on flash size (`0x410000` on 8 MB boards, `0x610000` on 16 MB boards),
and v1.9.0+ includes `boot_app0.bin` at `0xe000`.

```bash
esptool --chip esp32s3 write_flash -z \
  0x0 bootloader.bin \
  0x8000 partitions.bin \
  0xe000 boot_app0.bin \
  0x10000 firmware.bin \
  0x410000 littlefs.bin
```

#### Optional flash reporting

```json
POST https://api.fpvgate.xyz/track
Content-Type: application/json

{
  "event": "api_flash_complete",
  "board": "fpvgateaio",
  "version": "v1.9.0",
  "event_data": { "source": "rotorhazard" }
}
```

`event` is `api_flash_started`, `api_flash_complete` or `api_flash_failed`
(with a short `error_message` excluding local paths/ports). Treat reporting as
best-effort: never block or retry a flash if it fails.

### 14.2 On-device OTA updates (ESP32-S3)

To update a running gate over HTTP without USB, read its `board` from
`GET /api/v1/info` (or `GET /api/system/info`), download `littlefs.bin` and
`firmware.bin` for that board, and upload them via the built-in ElegantOTA
routes:

| Method | Path | Parameters / Body | Meaning |
| --- | --- | --- | --- |
| `GET` | `/ota/start` | `mode=fs` or `mode=firmware`, optional `hash` (MD5) | Prepares the target OTA partition |
| `POST` | `/ota/upload` | `multipart/form-data` binary file | Streams the image to flash |
| `POST` | `/api/system/reboot` | — | Reboots into the updated firmware |

Upload order matters because auto-reboot is disabled:

1. `GET /ota/start?mode=fs` → `POST /ota/upload` with `littlefs.bin`
2. `GET /ota/start?mode=firmware` → `POST /ota/upload` with `firmware.bin`
3. `POST /api/system/reboot`

OTA cannot change the partition table (upgrades across partition-layout changes
require a wired flash). For ESP32-C5 receiver firmware updates, use
`POST /api/c5/firmware` and `POST /api/c5/update` (see §3.5).

---

## Appendix A. Error responses

Most legacy routes use one of:

```json
{"status":"ERROR","message":"..."}
```

```json
{"error":"..."}
```

v1 routes use HTTP status codes and either `{"ok":true}` or
`{"error":"..."}`. Common codes:

| Code | Meaning |
| --- | --- |
| `400` | Missing or invalid parameter/body |
| `404` | No such race, trace, event, track or endpoint |
| `409` | Busy, race running, unsaved race, wrong receiver mode, or update in progress |
| `413` | Event document too large |
| `500` | Internal write or read failure |
| `501` | Feature not built on this board |
| `503` | Temporary unavailability (history busy, snapshot unavailable, C5 offline) |

## Appendix B. Build-flag routes

| Flag | Routes |
| --- | --- |
| `C5_TIMING_TRACE` | `/api/c5/trace`, `/api/c5/trace.bin` |
| `C5_UART_TRACE` | `/api/c5/diagState`, `/api/c5/diagPriority` |
| `FPVGATE_USB_NET` | `/api/usbnet/status`, `/api/usbnet/regs` |
| `HAS_SD_CARD_SUPPORT` | `/storage/initsd`, `/storage/sdtest`, `/api/storage/sd-retry` |
| `FPVGATE_ETH_W5500` | `ethernet` object in `/api/system/info`, `/api/wifi` and `/status` |
