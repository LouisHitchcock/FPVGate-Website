# Maintenance settings

Receiver Tuning waterfall, firmware updates, backup coverage and Diagnostics.

## Receiver Tuning
 ![Receiver Tuning](../../images/docs/firmware/config-tuning-waterfall.webp)

*Receiver Tuning: live 10 Hz per-pilot RSSI bars and 125-second scrolling waterfall to check for cross-talk.*

**Check the signal:** read-only live RSSI bars and scrolling waterfall across your configured pilot channels (newest samples at the top). The browser samples live telemetry at **10 Hz** and keeps a rolling **125-second** history, viewable in `10 s` (default), `30 s`, `60 s`, or `120 s` windows.

- Switch **View** between raw **RSSI** and **dB above floor** (relative to the 15th-percentile 10-second noise floor), toggle **Peak hold** or **Thresholds**, and use **Pause** to inspect a spike.
- Use this screen to spot cross-talk (two adjacent pilot rows spiking together when only one quad is powered) or a quad transmitting on the wrong channel.
- Note: Receiver Tuning shows historical activity on your configured pilot slots only. For a full 5180–5917 MHz frequency sweep across all bands, use the Timing API v1 WebSocket `scan` command.

## Firmware & backup
 ![Firmware & backup](../../images/docs/firmware/config-maintenance.webp)

*Firmware & backup: online S3 and C5 updates plus JSON config backup/import.*

**Update or back up:** install matched S3 app + LittleFS releases via **Install Update** (toggle **Pre-release** for release candidates), upload custom `.bin` files via **Use my own files**, or update an online C5 receiver under **C5 receiver firmware** (which verifies board identity such as `c5mkaio` before writing).

 | Backup / export | What it includes | What import replaces or omits |
| --- | --- | --- |
| Download / Import Config (Firmware & backup) | Full GET /config snapshot (Wi-Fi, receiver, C5 pilots, Ethernet, filters, battery, LEDs, webhooks, sync, audio/theme) plus browser custom theme colours | Restores all v1.9.x EEPROM settings (including c5Pilots, receiverRadio, eventMode, practiceMode, eth*, gateName, novaFilter*, battery*, beepVolume, and pilot/LED colours, normalising legacy #RRGGBB strings) and syncs browser localStorage caches. Does not include ELRS NVS settings. |
| Download / Import Races (Race History) | Saved race summaries, lap times, discarded passes, and notes (races.json). Excludes binary .rssi traces. | Merges by race timestamp; existing timestamps are kept untouched. |
| Export / Import Event (Event tab) | Complete /event.json (pilots, groups, formats, schedule, recorded results, Node Editor layout) | Replaces the current event on the gate (clears active heat until loaded). |
| Raw RSSI traces & voice packs (microSD) | Binary .rssi sidecars and /voice_* folders on the microSD card | Back up by copying files directly from the microSD card on a computer. |
| ELRS backpack & browser preferences | ELRS UID lives in gate NVS; browser beeps, language, Event UI layout, and cached voice packs live in browser storage | Not exported by Config Backup; reconfigure after a full erase or on a new browser. |

## Diagnostics
 ![Diagnostics](../../images/docs/firmware/config-diagnostics-c5.webp)

*Diagnostics: verify mounted SD card, self-test checks, C5 identity (c5mkaio 1.3.1) and zero link errors.*

**Diagnose the gate:**

- **SD card:** **Retry SD mount** (re-mounts a reseated card without rebooting), **Save Log to SD Card** (persists diagnostic logs to SD when mounted), and **Download log.txt** (bundles system info, coredump summary, RAM/SD logs, and test results).
- **Self-test (Run all tests):** runs **18 baseline checks** on every board, plus a conditional 19th **C5 identity** check on C5 builds. On a C5MK AIO, seeing `RX5808 Module: skip` is expected because no RX5808 is fitted; a failing or missing `C5 identity` check on a C5 build means the S3 cannot read the receiver.
- **ESP32-C5 receiver (C5 builds only):** displays C5 firmware/board/serial with **Copy serial**, **Run C5 Checks** (verifies online status, `hearsS3`, paired version `1.3.1`, tuning, slots, incoming samples, and UART error counters), and **Test buzzer**.
- **RX5808 SPI Mod Test (RX5808/Novacore only):** sweeps RaceBand frequencies to verify the SPI modification responds.
- **S3 & C5 System Monitors:** live 1.5 s telemetry (free heap, PSRAM, temperature, UART link stats, 8-slot RSSI bars). A receiver showing *online* with `acceptedSamples` stalled at 0 means UART communication exists but RF scanning has not started; *offline* means no UART heartbeat has arrived within 5 s.
- **Debug Mode & Copy results:** toggles the draggable live RSSI overlay on the Race tab (and links to `/rssi-debug.html`). Click **Copy results** on Self-Test or C5 Checks when preparing a support report, and redact your Wi-Fi SSID and unit serial before posting publicly.
