# API overview

Base URLs, route map, error response shapes and build-flag behaviour.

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
| [Timing API v1](api-timing.md#1-timing-api-v1-v191) | `/api/v1/info`, `/api/v1/clock`, `/api/v1/passes`, `/api/v1/passes/test`, `/api/v1/slots`, `/api/v1/slots/{n}`, `/api/v1/race`, `/api/v1/race/countdown`, `/api/v1/race/start`, `/api/v1/race/stop`, `/api/v1/race/clear`, `/api/v1/event`, `/api/v1/diagnostics`, `/api/v1/traces`, `/api/v1/traces/{timestamp}`, `/api/v1/race-results` |
| [WebSocket and SSE streams](api-streams.md#2-websocket-and-sse-streams-v191) | `/api/v1/ws` (WebSocket), `/api/v1/events` (SSE), `/events` (legacy SSE) |
| [Live race and C5](api-race.md#3-live-race-and-c5-endpoints) | `/api/c5/race`, `/api/c5/race/discard`, `/api/c5/race/save`, `/api/c5/race/recalculate`, `/api/c5/race/setLaps`, `/api/c5/addLap`, `/api/c5/discardLap`, `/api/c5/deleteLap`, `/api/c5/trace`, `/api/c5/trace.bin`, `/api/c5/firmware`, `/api/c5/update`, `/api/c5/monitor`, `/api/c5/diagState`, `/api/c5/diagPriority` |
| [Legacy timer](api-legacy.md#4-legacy-timer-and-synchronisation-endpoints) | `/timer/start`, `/timer/countdown`, `/timer/stop`, `/timer/lap`, `/timer/addLap`, `/timer/playbackStart`, `/timer/playbackLap`, `/timer/playbackStop`, `/timer/clearLaps`, `/timer/syncStatus`, `/timer/ping`, `/timer/testSlaveToMaster`, `/timer/remoteLap`, `/timer/rssiStart`, `/timer/rssiStop`, `/timer/distance` |
| [Race history and Event Director](api-history.md#5-race-history-and-event-director) | `/races`, `/races/download`, `/races/downloadOne`, `/races/save`, `/races/upload`, `/races/delete`, `/races/clear`, `/races/update`, `/races/updateLaps`, `/api/event`, `/api/marshal/rssi` |
| [Tracks](api-config.md#6-tracks) | `/tracks`, `/tracks/create`, `/tracks/update`, `/tracks/delete`, `/tracks/select`, `/tracks/clear` |
| [Configuration, system and ELRS](api-config.md#7-configuration-system-and-networking) | `/config`, `/api/elrs`, `/status`, `/version`, `/api/system/info`, `/api/system/reboot`, `/reboot`, `/api/wifi` |
| [Logs, storage and diagnostics](api-config.md#8-logs-storage-and-diagnostics) | `/api/debuglog`, `/api/log/recent`, `/api/log/status`, `/api/log/sd`, `/api/log/file`, `/storage/initsd`, `/storage/sdtest`, `/api/storage/sd-retry`, `/api/selftest`, `/api/spitest`, `/api/coredump`, `/api/coredump/summary`, `/api/coredump/erase`, `/api/usbnet/status`, `/api/usbnet/regs` |
| [LEDs, buzzer and calibration](api-devices.md#9-leds-buzzer-and-calibration) | `/led/color`, `/led/mode`, `/led/brightness`, `/led/preset`, `/led/override`, `/led/error`, `/led/speed`, `/led/count`, `/led/fadecolor`, `/led/strobecolor`, `/led/racecolor`, `/led/debug`, `/api/buzzer/test`, `/buzzer/volume`, `/calibration/start`, `/calibration/stop`, `/calibration/data` |
| [LED controllers (webhooks)](api-devices.md#10-led-controllers-webhooks) | `/webhooks`, `/webhooks/add`, `/webhooks/update`, `/webhooks/remove`, `/webhooks/clear`, `/webhooks/enable`, `/webhooks/send`, `/webhooks/trigger/flash`, `/webhooks/trigger/off`, `/api/network/devices`, `/api/network/devices/scan` |
| [Legacy pass and RSSI bridge](api-legacy.md#11-legacy-pass-and-rssi-bridge) | `/api/rh/info`, `/api/rh/clock`, `/api/rh/passes`, `/api/rh/testPass`, `/api/rh/node`, `/api/rh/events` |
| [Static files and updater](#13-static-files-audio-and-updater) | `/`, `/vert-OSD`, `/handcamOverlay`, `/voice_*/*`, `/sounds_*/*`, `/update` |
| [Firmware releases and OTA](api-firmware.md#14-firmware-releases-and-ota-updates) | `/ota/start`, `/ota/upload`, `/update`, `/api/c5/firmware`, `/api/c5/update`, `https://api.fpvgate.xyz/firmware`, `https://api.fpvgate.xyz/firmware/c5mk`, `https://api.fpvgate.xyz/dl/{version}/{board}/{file}`, `https://api.fpvgate.xyz/dl/c5mk/{version}/{board}/{file}`, `https://api.fpvgate.xyz/firmware/keys/request`, `https://api.fpvgate.xyz/track` |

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
[14. Firmware releases and OTA updates](api-firmware.md#14-firmware-releases-and-ota-updates)
for programmatic downloads and OTA.

---



## Appendix A. Error responses

Error shapes depend on the route family. Always check the **HTTP status code**
first, then inspect payload-level status fields (such as `saveFailed: true` or
`ok: false` inside a `200` JSON body).

| Route family | Success body | Error body |
| --- | --- | --- |
| Timing API v1 (`/api/v1/*`) | `{"ok":true}` or resource JSON | `{"error":"..."}` or empty body (e.g. `404`/`503` on `/api/v1/event`, `400` on `/api/v1/passes`) |
| Rewritten v1 race control (`/api/v1/race/countdown`, `/start`, `/stop`, `/clear`) | Legacy `{"status":"OK"}` or `202 {"status":"OK","gateManaged":true}` | `{"status":"ERROR","message":"..."}` or `{"error":"..."}` |
| Legacy routes (`/timer/*`, `/races/*`, `/led/*`, `/webhooks/*`) | `{"status":"OK",...}` | `{"status":"ERROR","message":"..."}` or `{"error":"..."}` |
| Legacy pass replay (`/api/rh/passes`) | JSON pass page | Empty body on `400` (bad cursor) and `503` (buffer unavailable) |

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
