# LEDs, buzzer & calibration

WS2812 LED control, buzzer volume, calibration samples and LED controller webhooks.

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
