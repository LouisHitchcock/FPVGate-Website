# Firmware releases & OTA updates

Hosted S3 & C5MK Firmware Releases API (api.fpvgate.xyz), esptool offsets and on-device OTA.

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
link, see [3.5 C5 firmware and link health](api-race.md#35-c5-firmware-and-link-health).

---
