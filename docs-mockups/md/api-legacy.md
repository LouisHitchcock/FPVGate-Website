# Legacy endpoints

Legacy timer control, RotorHazard bridge and GET /api/rh/passes replay.

## 4. Legacy timer and synchronisation endpoints

These routes drive the built-in UI and multi-gate LAN synchronisation
(`v1.9.0`, retained in `v1.9.1`). For new external timing clients, use
[1.6 Race state and control](api-timing.md#16-race-state-and-control).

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
