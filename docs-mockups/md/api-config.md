# Configuration, system & storage

Tracks, configuration fields, ELRS, system info, logs, storage and self-test.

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
