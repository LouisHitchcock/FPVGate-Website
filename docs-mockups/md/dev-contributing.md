# Contributing & releases

Patch workflow, lib/VERSION/version.h, package_release.py and CI release gates.

## Contributing

### Contributor pull request workflow

1. **Fork and clone** the repository, then enter the directory before creating
   your branch:

```bash
git clone https://github.com/YOUR_USERNAME/FPVGate.git
cd FPVGate
git checkout -b fix/your-short-topic
```

2. **Make a focused change** and run the matching checks before committing. For
   example, for a web UI or locale fix:
   - Edit the specific file(s) in `data/` (for example `data/index.html` and
     `data/locales/*.json`).
   - Run `npm test --prefix tests -- --runInBand`.
   - Build both `ESP32S3` and `FPVGateC5MKAIO` (app + `buildfs`) if you touched
     firmware or shared headers.
3. **Commit and push** to your fork:

```bash
git add <changed-files>
git commit -m "Fix: concise description of the change"
git push origin fix/your-short-topic
```

4. **Open a pull request against `main`.** The `Contributor validation` GitHub
   Actions workflow (`.github/workflows/contributor-validation.yml`)
   automatically runs:
   - Jest (`npm test --prefix tests -- --runInBand`),
   - native C++ checks (`build_c5_slot_test.sh`, `build_lap_discard.ps1`),
   - Node and Python contract tests (`event-fpvscores.test.mjs`,
     `test_fpvscores_uploader.py`, `test_*release.py`), and
   - full application + LittleFS builds for `ESP32S3` and `FPVGateC5MKAIO`.

Include in your PR description which board(s) you tested on (if hardware was
involved), the commands you ran and before/after behaviour.

### Code style

- **C++ (`src/`, `lib/`):** `PascalCase` for classes and structs, `camelCase`
  for functions and variables, `UPPER_SNAKE_CASE` for macros and compile-time
  constants. Keep interrupt and high-rate receiver paths free of heap
  allocations.
- **JavaScript (`data/`):** `camelCase` for functions and variables, plain ES
  syntax without an external bundler step so `data/` stays directly readable
  and gzippable by `scripts/gzip_assets.py`.
- **Documentation:** British English, sentence-case headings, exact on-screen
  labels and API field names, and verified commands only.

---



## Release Process

### Version numbering and source of truth

FPVGate follows semantic versioning (`MAJOR.MINOR.PATCH`, with optional stage
tags such as `rc.1`). The single source of truth for the firmware version is
`lib/VERSION/version.h` (not `platformio.ini`):

```cpp-nocopy
#define FPVGATE_VERSION "1.9.1"
#define FPVGATE_VERSION_STAGE "rc.1"
```

When `FPVGATE_VERSION_STAGE` is empty (`""`), `FPVGATE_VERSION_STRING()`
resolves to `"1.9.1"`. When set to `"rc.1"`, it resolves to `"1.9.1-rc.1"`.
ESP32-C5 receiver firmware (`FPVGateC5MK`, e.g. `v1.3.1`) is versioned and
released in its own repository independently of the S3 firmware number.

### Packaging a release locally or in CI

Maintainers build and assemble all six shipping boards with
`tools/package_release.py` (which stays in step with
`.github/workflows/manual-release-build.yml` and
`.github/workflows/publish-firmware-r2.yml`):

```bash
# Build all 6 shipping boards (app + littlefs) and generate manifests/checksums
python tools/package_release.py --version v1.9.1

# Re-package already-built .pio/build/<ENV> outputs without recompiling
python tools/package_release.py --version v1.9.1 --skip-build
```

The packaging script builds the shipping release targets (including `ESP32S3`,
`FPVGateAIO`, `FPVGateC5MKAIO`, `SeeedXIAOESP32S3`, `WaveshareS3ETH`) and
writes:

- Matched `bootloader`, `partitions`, `firmware` and `littlefs` binaries plus
  `boot_app0.bin`.
- Board-specific flash instructions generated directly from each target's
  partition CSV (preventing hardcoded offset drift between 8 MB and 16 MB
  boards).
- `SHA256SUMS` digests checked against the staged binaries before upload.

Release acceptance requires exact commit SHA provenance, passing host and CI
builds, matched `firmware.bin` + `littlefs.bin` pairs, SHA-256 verification and
live hardware checks before maintainers publish to Cloudflare R2 and GitHub
Releases. Contributors do not need to run publication workflows.

---
