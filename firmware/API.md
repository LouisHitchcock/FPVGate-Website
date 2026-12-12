# FPVGate firmware API

For flashers, timer plugins and scripts that install FPVGate firmware without
the [web flasher](https://fpvgate.xyz/flasher.html).

```
API = https://api.fpvgate.xyz
```

## The index

```
GET $API/firmware        # FPVGate (ESP32-S3) stable releases
GET $API/firmware/c5mk   # FPVGate C5MK (ESP32-C5) stable releases
```

Aliases `/v1/releases` and `/v1/c5mk/releases` return the same JSON.

It's rebuilt on every site deploy from the same board layouts the web flasher
uses, and every offset is checked against the release's flash instructions
(or `firmware/c5/manifest.json` for C5MK). Only stable releases are listed.

```json
{
  "schema": 1,
  "latest": "v1.9.0",
  "download": "$API/dl/<version>/<board>/<file>?src=<your tool>",
  "versions": {
    "v1.9.0": {
      "release_notes": "https://fpvgate.xyz/firmware/v1.9.0/Release_Notes.txt",
      "boards": {
        "fpvgateaio": {
          "name": "FPVGate AIO",
          "chip": "esp32s3",
          "parts": [
            { "file": "bootloader.bin", "offset": 0, "offset_hex": "0x0",
              "size": 15104, "sha256": "1776e4dd…f343",
              "url": "$API/dl/v1.9.0/fpvgateaio/bootloader.bin" }
          ]
        }
      }
    }
  }
}
```

- Board keys match the IDs the web flasher uses (`fpvgateaio`, `esp32s3`,
  `seeedxiaos3`, … for S3; `c5mkaio`, `c5zero`, `xiaoc5` for C5MK).
- C5MK parts use `chip: "esp32c5"` and download URLs under
  `$API/dl/c5mk/<version>/<board>/<file>?src=<your tool>`.
- `schema` changes only when a change would break existing readers. Ignore
  fields you don't recognise.

## Downloading

Third-party tools need a free API key tied to their `src` ID. Request one at
[fpvgate.xyz/firmware-api-key.html](https://fpvgate.xyz/firmware-api-key.html)
(approved keys are emailed to you).

Fetch each part's `url` with your `src` and `key` (or pass `X-API-Key` header):

```
<url>?src=rotorhazard&key=fgk_...&cv=1.2.0
```

| Parameter | Required | Meaning |
| --- | --- | --- |
| `src` | Yes | Your registered tool ID: lowercase letters, digits, `-` and `_`, up to 32 characters |
| `key` | Yes* | Your issued API key (or send `X-API-Key: <key>` header). \*Built-in `gate-ota` is exempt. |
| `cv` | No | Your tool's version |

Without a valid `src`, the request gets `400`. Missing `key` gets `401`; an
invalid, revoked or mismatched key gets `403`. Responses are the file itself,
with an `X-Firmware-SHA256` header. Other responses:

| Status | Meaning |
| --- | --- |
| `404` | Not a file in the index |
| `502`, `503` | Temporary: try again shortly |

**Every download is counted**, once per flash, when `firmware.bin` is fetched.
The count stores the board, the version, your `src` and `cv`, the country and a
hashed IP, the same as the web flasher. The counts are how we decide which
boards and releases to keep supporting.

Cache files once you've downloaded them. Race-day machines are often offline,
and re-flashing from the cache doesn't need the API at all.

## Flashing

**Write every part at its offset in one esptool command.** FPVGate is not a
single merged image. The filesystem (`littlefs.bin`) offset differs between
boards (0x410000 on 8MB boards, 0x610000 on 16MB), and from v1.9.0 there's also
`boot_app0.bin` at 0xe000. If you write only `firmware.bin`, the gate ends up
without its web interface or keeps starting the old firmware.

```
esptool --chip esp32s3 write_flash -z 0x0 bootloader.bin 0x8000 partitions.bin \
  0xe000 boot_app0.bin 0x10000 firmware.bin 0x410000 littlefs.bin
```

Check each file against `sha256` before writing it.

## Reporting the result (optional)

```
POST $API/track
Content-Type: application/json

{ "event": "api_flash_complete", "board": "fpvgateaio", "version": "v1.9.0",
  "event_data": { "source": "rotorhazard" } }
```

`event` is `api_flash_started`, `api_flash_complete` or `api_flash_failed`. For
`api_flash_failed`, add a short `error_message`, and leave out ports, paths and
anything else that identifies the user's machine. If the post fails, drop it:
never hold up or retry a flash for it.
