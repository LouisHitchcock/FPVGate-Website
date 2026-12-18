# Troubleshooting & FAQ

Symptom decision table for connection, SD card, C5 link, lap counting, audio and update problems.

Find your symptom below, run the first check before changing settings, and follow the verification step to confirm the fix.

## Quick symptom decision table

 | Symptom | Check before changing anything | Next action and proof |
| --- | --- | --- |
| Only Gate 1 appears | Count actual crossings through the gate | Make a second crossing after Minimum Lap Time. Expect Lap 1. |
| Weak or missed passes | Confirm VTX channel and compare weakest pass peak against Enter | Re-run calibration at race VTX power. Confirm the weakest pass climbs above Enter and returns below Exit. |
| Two laps per pass | Inspect noise near Exit and gap between triggers | Widen the Enter/Exit gap or raise Minimum Lap Time one step at a time, then repeat the same pass. |
| Another pilot triggers my slot | Check for overlapping channels or cross-talk in Receiver Tuning | Power one quad at a time; switch to spaced channels (IMD6 / 4P Spaced) and confirm only the intended row peaks. |
| C5 visible over USB, absent in Self-Test | Compare receiver image, UART pins, hearsS3, and sample count | Verify wiring profile and C5 image (c5mkaio vs xiaoc5 vs c5zero). Expect Run C5 Checks green. |
| Beeps work but no speech | Check Browser Beep vs Voice playback, volume, and cached pack | Tap Test Callout online, then repeat after disconnecting internet to confirm offline cache. |
| Stop cannot save to SD | Leave the live session untouched in RAM and check Diagnostics SD status | Reseat card → Retry SD mount → Retry Save. Use Discard & Reset only as a last resort. |

## Can't connect to the gate

- **No device appears on USB at all:** you are likely using a charge-only USB cable. Swap to a verified USB data cable.
- **COM port appears, but `http://192.168.7.1` does not open:** check four things in order: (1) confirm you plugged into the **S3 native USB port**, not the C5 receiver port or a UART bridge; (2) unplug and replug USB power if you just flashed firmware (the chip can remain in bootloader mode until power-cycled); (3) on Windows, check Device Manager / Network Adapters for a *Remote NDIS based Internet Sharing Device* (macOS does not support RNDIS; community targets `XIAOS3Plus` and `LilyGOTEnergyS3` do not compile USB networking); (4) on Waveshare S3-ETH, disconnect the Ethernet cable so USB networking resumes.
- **Wi-Fi hotspot connects but `http://192.168.4.1` fails:** verify password `fpvgate1`, ensure your phone chose **Stay connected without internet** (disable cellular fallback), and type `http://` (not `https://`).
- **Waveshare Ethernet:** wait for the configured DHCP fallback timeout (default 45 s), set your laptop's Ethernet adapter to `192.168.8.2/24` with no gateway, and open `http://192.168.8.1`.

## Missed, double, or false laps

- **Only Gate 1 logs:** Gate 1 is the start crossing. A second crossing after Minimum Lap Time records Lap 1.
- **Missed passes:** confirm the quad's VTX is on the exact frequency configured on the gate and recalibrate at race power so the weakest real pass clears **Enter**. On RX5808 builds, run **Configuration → Diagnostics → Run SPI Mod Test** to verify the receiver is actually changing channels.
- **Double or false laps:** widen the Enter-to-Exit gap, raise **Minimum Lap Time** (start around 70% of your fastest lap), or discard the false pass live with **✕** and inspect the trace in Visual Marshal.

## C5 offline or not hearing the gate
 ![Healthy C5MK AIO Diagnostics](../../images/docs/firmware/config-diagnostics-c5.webp)

*Healthy C5MK AIO Diagnostics: S3 and C5 monitors online, receiver reporting c5mkaio 1.3.1, hearsS3 true and zero UART errors.*

- Open **Configuration → Diagnostics** and click **Run C5 Checks**.
- If **hearsS3** fails while RSSI still arrives, check the S3 TX → C5 RX wire and verify the installed C5 receiver image matches your hardware (`c5mkaio` for C5MK AIO; `xiaoc5` for DIY XIAO C5; `c5zero` for Waveshare C5-Zero).
- If a version mismatch warning appears, update the C5 receiver under **Configuration → Firmware & backup → C5 receiver firmware**. FPVGate v1.9.1 is paired with C5MK 1.3.1.

## SD card problems or a race won't save

- Use a 4–32 GB microSDHC card formatted FAT32, with `voice_*` folders directly at the root (not inside `/SD_Card/`).
- If a race stalls on Stop: reseat the card, click **Configuration → Diagnostics → Retry SD mount**, then return to Race and press **Retry Save**. Use **Discard & Reset** only if you accept dropping that unsaved race.

## No audio or speech

- Open **Configuration → Audio & announcer**, tap **Voice playback** or **Test Callout** to satisfy mobile browser audio unlock, check media volume, and verify **Browser Beep** is not set to **Muted** (if you expect beeps).
- Check **Prefix Before Time** and the **Sample Callout** preview if unexpected words are spoken.

## Update failed or gate won't boot

- If the web UI still loads, re-run **Configuration → Firmware & backup → Install Update** so matching app and LittleFS images install together.
- If the gate will not boot, hold **BOOT** while plugging in USB and run a full flash in the [Web Flasher](../../flasher.html). Remember that upgrading from v1.7.x requires one full USB flash because the 8 MB LittleFS partition expanded in v1.8.0.

## Before asking for help (support packet template)

When posting on [Discord](https://discord.gg/XwammuWCCj) or opening a [GitHub issue](https://github.com/LouisHitchcock/FPVGate/issues), include the details below (remove Wi-Fi passwords, API keys, and personal pilot names from screenshots and logs first):
 ```
Board model / DIY host + receiver:
Installed S3 version & C5 version (from Diagnostics):
Connection method (USB / Hotspot / Router Wi-Fi / Ethernet):
Exact error message or symptom:
Action attempted and expected result:
Diagnostics output (paste from Copy results or attach redacted log.txt):
```
