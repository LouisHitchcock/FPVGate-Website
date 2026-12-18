# Set up & build

Install PlatformIO, build firmware and LittleFS images, and upload safely.

## Development Setup

### Prerequisites

Install the tools required for the part of the codebase you are changing:

| Tool | Verified version | Used for |
| --- | --- | --- |
| **PlatformIO Core** | `6.1.18` (CLI or VS Code extension) | Building S3 firmware and LittleFS images |
| **Git** | `2.30+` | Cloning and branching the repository |
| **Python** | `3.11+` | Packaging scripts, Python unit tests and optional audio tools |
| **Node.js** | `24+` (includes `npm`) | Jest frontend tests, native `node --test` checks and live API smoke tests |
| **C++17 compiler (`g++`)** | GCC `11+` (MinGW-w64 / MSYS2 on Windows, `g++` on Linux/macOS) | Host-side C++ timing, Event Director and config tests |

### Clone the repository first

Clone the repository and move into the working directory before installing any
dependencies or running build commands:

```bash
git clone https://github.com/LouisHitchcock/FPVGate.git
cd FPVGate
```

### Install PlatformIO Core

Use either the VS Code extension or the standalone CLI:

- **VS Code:** install the **PlatformIO IDE** extension, open the `FPVGate`
  folder, and wait for PlatformIO to finish initialising.
- **CLI (matches CI):**

```bash
python -m pip install platformio==6.1.18
```

On Windows, run PlatformIO commands from **PowerShell** (or Command Prompt),
not Git Bash. PlatformIO's `esptool` package installation and `buildfs` steps
fail under MSYS/Git Bash.

### Install test and optional tool dependencies

Firmware compilation needs only PlatformIO. Install additional dependencies
only for the workflows you run:

```bash
# Frontend and config test suite (Jest + jsdom)
npm install --prefix tests

# Optional: voice-pack generation and serial flashing scripts
python -m pip install esptool pyserial elevenlabs
```

---



## Building from Source

### Choose the right PlatformIO environment

PlatformIO environments live in `targets/*.ini` and are included automatically
by `platformio.ini`. Do not replace the checked-in target definitions with a
generic `[env:...]` block: each target pins tested framework, library and USB
driver settings (`espressif32@6.9.0`, `AsyncTCP@3.5.0`,
`ESPAsyncWebServer@3.12.1`, `ArduinoJson@7.2.0`, `ElegantOTA@3.1.7`,
`FastLED@3.10.3`).

Note that an environment name (such as `ESP32S3`) is distinct from the
PlatformIO board identifier inside it (`esp32-s3-devkitc-1`).

| PlatformIO environment (`-e`) | Board identifier | Flash | Scope |
| --- | --- | --- | --- |
| `FPVGateC5MKAIO` | `seeed_xiao_esp32s3` | 8 MB | Shipping prebuilt (C5MK multi-pilot AIO) |
| `FPVGateAIO` | `seeed_xiao_esp32s3` | 8 MB | Shipping prebuilt (Novacore AIO) |
| `SeeedXIAOESP32S3` | `seeed_xiao_esp32s3` | 8 MB | Shipping DIY target |
| `ESP32S3` | `esp32-s3-devkitc-1` | 8 MB (N8, no PSRAM) | Shipping DIY target (DevKitC-1 N8) |
| `WaveshareS3ETH` | `esp32-s3-devkitc-1` | 16 MB (8 MB OPI PSRAM) | Shipping DIY target (W5500 Ethernet) |
| `XIAOS3Plus` | `seeed_xiao_esp32s3` | 16 MB | Community target (build from source, no USB net) |
| `LilyGOTEnergyS3` | `esp32-s3-devkitc-1` | 8 MB | Community target (build from source, no USB net) |

If you already have a working gate connected, query `GET /api/system/info` and
read the `board` field to confirm which environment to build:

```bash
curl http://192.168.7.1/api/system/info
```

### Build application and filesystem images

Compiling locally does not touch any connected hardware. From the repository
root, build both the application binary and the matching compressed LittleFS
filesystem image:

```bash
# Example: 8 MB ESP32-S3 DevKitC-1 N8
pio run -e ESP32S3
pio run -e ESP32S3 -t buildfs

# Example: FPVGate C5MK AIO
pio run -e FPVGateC5MKAIO
pio run -e FPVGateC5MKAIO -t buildfs
```

A successful build writes both artefacts under `.pio/build/<ENV>/`:

- `.pio/build/<ENV>/firmware.bin` (application image)
- `.pio/build/<ENV>/littlefs.bin` (pre-gzipped web interface from `data/`)
- `.pio/build/<ENV>/bootloader.bin` and `.pio/build/<ENV>/partitions.bin`

### Upload to a connected board

> **Back up before running `uploadfs`:** uploading a LittleFS image replaces
> the internal flash filesystem (which holds LittleFS-stored web assets and
> any fallback config or history stored in internal flash when no microSD card
> is fitted). Download a configuration backup from **Configuration -> Firmware
> & backup** and export any saved races or events before flashing.

```bash
# Upload application firmware only (keeps existing LittleFS image)
pio run -e FPVGateC5MKAIO -t upload

# Upload matching LittleFS web interface
pio run -e FPVGateC5MKAIO -t uploadfs

# Specify a serial port explicitly when more than one board is attached
pio run -e FPVGateC5MKAIO -t upload --upload-port COM18
pio run -e FPVGateC5MKAIO -t uploadfs --upload-port COM18
```

When you change files in `data/`, run `-t uploadfs` for the same `-e <ENV>` so
the web UI stays matched to the application binary.

### Full wired recovery with `esptool`

Do **not** run `erase_flash` followed by writing `firmware.bin` to `0x0`. On
ESP32-S3, `0x0` holds the second-stage bootloader (`bootloader.bin`), while the
application starts at `0x10000`. Writing `firmware.bin` to `0x0` leaves the
board unable to boot.

If you need a clean recovery flash (or an upgrade from `v1.7.x`), back up your
config first, keep a known-good official release bundle on hand, and flash all
five matching images (`bootloader`, `partitions`, `boot_app0.bin`, `firmware`,
and `littlefs`) at the exact board offsets listed in
[Firmware releases and OTA updates](api-firmware.md#14-firmware-releases-and-ota-updates).

---
