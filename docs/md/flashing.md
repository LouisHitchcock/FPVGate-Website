# Flash firmware

Update a working gate, install on a blank board, or recover a gate that will not boot.

Choose the route below that matches your gate's current state. Back up your saved races (**Race History → Download All Races**) and Event Mode file (**Event → Export event**) before updating.

**Upgrading from v1.7.x or v1.8.x:** On 8 MB boards, the LittleFS partition grew from 1 MB to 3.875 MB in v1.8.0. Do one full USB flash (bootloader, partition table, `boot_app0.bin`, firmware, and LittleFS) rather than over-the-air update. From v1.9.0 onwards, the built-in updater installs matching firmware and filesystem images together.

## Firmware version pairing

 | Channel | S3 timer firmware | C5MK receiver firmware | Where to install |
| --- | --- | --- | --- |
| Release candidate (this portal) | v1.9.1-rc.2 | v1.3.1 | Gate UI with Pre-release toggled on, or staged release binaries |
| Public stable | v1.9.0 | v1.3.0 | Web Flasher and gate UI default channel |

**S3 timer and C5 receiver are separate chips.** Updating the S3 timer changes the web UI and race logic. Updating the C5 receiver changes RF scanning. On an existing C5MK AIO, update the S3 first, then update the onboard C5 through **Configuration → Firmware & backup → C5 receiver firmware** using the `c5mkaio` image (never `xiaoc5`). Only use the C5's own USB port for a blank DIY C5 board or recovery.

## Update a working gate (v1.9.0+)
 ![Configuration -> Firmware & backup](../../images/docs/firmware/config-maintenance.webp)

*Configuration -> Firmware & backup: install matching S3 firmware and filesystem updates, plus onboard C5 receiver updates.*

1. Connect your gate to Wi-Fi or open it from a laptop that has internet access (your browser downloads the release bundle from `api.fpvgate.xyz` and uploads it to the gate).
2. Open **Configuration → Firmware & backup**. Toggle **Pre-release** only if you want a release candidate such as `v1.9.1-rc.2`.
3. Select the target release and click **Install Update**. Wait for both the firmware image and filesystem image to upload and for the gate to reboot.
4. Reload the page, open **Configuration → Diagnostics**, and confirm the reported S3 version matches the release you selected.
5. If you have a C5MK gate, return to **Firmware & backup → C5 receiver firmware** and update to the paired C5MK release (`1.3.1` for `v1.9.1-rc.2`).

## Install on a blank board (Web Flasher)

Use desktop Chrome or Edge (Web Serial is not supported in Safari or Firefox).
 

### Connect the S3 native USB port

Plug a USB data cable into the ESP32-S3's native USB-C port (on DevKitC-1, use the port labelled **USB**, not **UART**; on C5MK AIO, use the S3 timer socket).

2

### Select your exact board and release

Open the [Web Flasher](../../flasher.html) and pick the board that matches your hardware (for example `FPVGate C5MK AIO`, `FPVGate AIO V3`, `Seeed Studio XIAO ESP32S3`, `ESP32-S3 DevKitC-1 (8MB)`, or `Waveshare ESP32-S3-ETH (16MB)`).

3

### Connect, flash, and power-cycle

Click **Connect & Flash Device**, pick the ESP32-S3 serial port in the browser prompt, and wait for the verification confirmation. Unplug and replug USB power so the board exits download mode cleanly.

4

### Verify the running version

Open the gate UI, go to **Configuration → Diagnostics**, and verify the S3 version and board ID. For a DIY ESP32-C5, flash the matching C5MK image (`c5zero` or `xiaoc5`) from the [C5 Radio flasher](../../c5.html#flasher) over the C5's USB port.

[Open Web Flasher](../../flasher.html) [Open C5 Radio Flasher](../../c5.html#flasher)

## Recover a gate that will not start

1. Hold the **BOOT** button on the ESP32-S3 board.
2. While holding BOOT, plug in USB (or tap **RESET**), then release BOOT. The board stays in ROM download mode and appears as a USB Serial/JTAG COM port.
3. Run a full install in the [Web Flasher](../../flasher.html) (which writes bootloader, partitions, `boot_app0.bin` at `0xe000`, firmware, and LittleFS).
4. Unplug and replug USB power, then confirm the web interface loads and reports the expected version.

If flashing manually from the command line with `esptool`, always use the full five-file offset layout documented in the [Firmware & OTA API](api-firmware.md). Never erase flash and write `firmware.bin` to `0x0`.

## What did the flasher say?

 | Observed message or symptom | What it means | Next step |
| --- | --- | --- |
| No connection or write timeout before chip identification | No image was written or verified. | Swap to a known data cable, verify you are on the S3 native USB socket, enter BOOT mode manually, and retry. |
| COM port disappears during reset | Normal on native USB ESP32-S3 when switching between ROM bootloader and running firmware. | Wait 2 seconds, check the new enumerated port or RNDIS network adapter, and do not reflash blindly. |
| "Hash of data verified", then no web UI response | The image verified in flash, but the board is still waiting in download mode or booted an older OTA slot. | Unplug and replug USB power, check the running version in Diagnostics, and confirm boot_app0.bin was included if using esptool. |
| USB opens, but the gate still reports 1.9.0 after updating | The C5 receiver updated, or the S3 flash wrote to an unselected slot / did not finish. | Check the S3 version in Diagnostics separately from the C5 version. A C5 update changes only the receiver; re-run the S3 update if the S3 version did not change. |
