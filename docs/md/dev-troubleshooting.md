# Build troubleshooting

Diagnose PlatformIO package, compiler, linker, LittleFS, USB and boot errors.

## Troubleshooting Build Issues

Diagnose build and upload failures by stage rather than changing board memory
modes or partition tables blindly. Always start by noting your exact `-e <ENV>`
name, current `git rev-parse --short HEAD` and the **first** error line printed
by PlatformIO.

### Package resolution errors

- **Symptom:** `Error: Could not find the package with 'espressif32' requirements`
  or library version mismatch.
- **Cause:** stale PlatformIO cache or running under MSYS/Git Bash on Windows.
- **Fix:** run from PowerShell (Windows) or a standard shell (Linux/macOS),
  keep the exact pinned versions declared in `targets/*.ini`
  (`espressif32@6.9.0`, `FastLED@3.10.3`, `AsyncTCP@3.5.0`,
  `ESPAsyncWebServer@3.12.1`, `ArduinoJson@7.2.0`, `ElegantOTA@3.1.7`), and
  refresh the environment dependencies:

```bash
pio pkg install -e FPVGateC5MKAIO
```

- **Success signal:** `pio run -e FPVGateC5MKAIO` proceeds directly to
  compiling `.pio/build/FPVGateC5MKAIO/src/main.cpp.o`.

### Compiler errors

- **Symptom:** `fatal error: ArduinoJson.h: No such file or directory` or
  missing header under `lib/`.
- **Cause:** building without `-e <ENV>` (or editing `platformio.ini` instead
  of selecting a checked-in target).
- **Fix:** pass an explicit target (`pio run -e ESP32S3`), and confirm the
  missing file exists in the repository before modifying build flags.
- **Success signal:** zero compiler errors and a clean `Linking .pio/build/<ENV>/firmware.elf` line.

### Linker and memory overflow errors

- **Symptom:** `region 'iram0_0_seg' overflowed` or `section '.flash.text' will not fit`.
- **Do not** add `board_build.arduino.memory_type = qio_opi` or swap partition
  tables as a blanket fix. `ESP32S3` (DevKitC-1 N8) has **no PSRAM**; forcing
  `qio_opi` on an N8 module stops it from booting, and flash partition size is
  a separate constraint from instruction RAM (`iram0_0_seg`).
- **Fix:** inspect what changed since the last clean commit, remove unnecessary
  `IRAM_ATTR` placements from non-ISR functions, and inspect the memory summary
  printed by PlatformIO (`RAM:` and `Flash:` percentages) or the `.map` file.
- **Success signal:** `Checking size .pio/build/<ENV>/firmware.elf` completes
  with `SUCCESS` and `firmware.bin` stays within the 2 MB (`2097152` byte) app
  slot verified by `tests/ota-size-guard.test.js`.

### LittleFS filesystem build or upload errors

- **Symptom:** `Error: File system image not found` or `gzip_assets` fails
  under Git Bash on Windows.
- **Fix:** run from PowerShell and build the filesystem explicitly for the same
  environment before uploading:

```bash
pio run -e FPVGateC5MKAIO -t buildfs
pio run -e FPVGateC5MKAIO -t uploadfs
```

- **Success signal:** `gzip_assets:` prints the compressed KB savings and
  PlatformIO outputs `Building .pio/build/<ENV>/littlefs.bin`.

### USB enumeration and upload errors

- **Symptom:** `A fatal error occurred: Failed to connect to ESP32-S3: No serial data received`
  or `could not open port 'COM18'`.
- **Cause:** charge-only USB cable, plugging into the C5 socket instead of the
  S3 socket on a C5MK AIO, another terminal holding the COM port open, or the
  board not entering download mode.
- **Fix:** close any open serial monitor, confirm you are connected to the S3
  USB-C port with a data cable, pass `--upload-port <PORT>` explicitly, and if
  the port still refuses sync, hold **BOOT**, tap **RESET**, release **BOOT**
  and retry.
- **Success signal:** `Hash of data verified.` followed by `Hard resetting via RTS pin...`.

### Board fails to boot after flashing

- **Symptom:** `Upload` reported `Hash of data verified.`, but no hotspot or
  `192.168.7.1` adapter appears.
- **Cause:** flashing a PSRAM environment (`FPVGateC5MKAIO` / `WaveshareS3ETH`)
  onto a non-PSRAM DevKitC-1 N8, or missing `boot_app0.bin` / `partitions.bin`
  after a chip erase.
- **Fix:** open `pio device monitor -b 115200` and press **RESET** to read the
  ROM boot message, confirm your target matches the physical board, and perform
  a full five-part recovery flash from
  [Firmware releases and OTA updates](api-firmware.md#14-firmware-releases-and-ota-updates).

### What to include in a build issue report

When opening a GitHub issue for a build problem, include:

1. Your operating system, shell (for example PowerShell 5.1 on Windows 11) and
   `pio --version`.
2. The commit hash (`git rev-parse --short HEAD`) and exact `-e <ENV>` target.
3. The full command you ran and the **first** error block (not only the final
   `[FAILED]` summary line).
