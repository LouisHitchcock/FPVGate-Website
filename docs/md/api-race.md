# Race control

C5 race snapshot, start/stop, live lap editing, recalculation and C5 link monitor.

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
