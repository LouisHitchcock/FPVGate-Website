# Race history & Event Director

Saved races, uploads, Event Director document revisions and binary RSSI traces.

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
