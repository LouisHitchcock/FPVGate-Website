# Testing

Verified Jest, Python, native C++, Playwright and live Timing API test matrix.

### Automated test matrix

FPVGate ships host-side tests across Jest, Node, Python and native C++17, plus
optional live-gate and browser checks. Run all commands from the repository
root:

| Suite | Command | Dependencies | Hardware needed? | What it covers |
| --- | --- | --- | --- | --- |
| **Jest frontend & C++ config/storage** | `npm test --prefix tests -- --runInBand` | Node 24+, `npm install --prefix tests`, `g++` | No | Browser beeps, locales, Event Director, lap discard, C5 calibration preview, OTA size guard, `config-c5mk-aio.test.js` (compiles `Config` for all 6 shipping boards), `storage-replacement.test.js` |
| **FPVScores offline export** | `node --test tests/event-fpvscores.test.mjs` | Node 24+ | No | Event JSON to FPVScores export payload |
| **Python uploader & release contracts** | `python -m unittest discover -s tests -p "test_*release.py" -v` and `python -m unittest discover -s tests -p test_fpvscores_uploader.py -v` | Python 3.11+ | No | `package_release.py` manifest/offsets, R2 delivery checks, FPVScores uploader |
| **Native C++ eight-slot C5 test** | `bash tests/native/build_c5_slot_test.sh` | `g++` (C++17), Bash | No | Eight clock-mapped C5 slots with legacy EMA and 95 ms shared-median filters |
| **Native C++ lap discard** | `./tests/native/build_lap_discard.ps1` | `g++`, PowerShell | No | Production `C5RaceControl` lap discard/restore folding |
| **Native C++ race control & Event Director** | `./tests/native/build_race_control.ps1` and `./tests/native/build_event_director.ps1` | `g++`, PowerShell, ArduinoJson headers | No | Gate completion, RH pass continuation, Event schedule progression and journal recovery |
| **Native RH timing simulator** | `bash tests/native/build_rh_timing_sim.sh` | `g++`, Bash | No | Runs production `lib/C5LINK/c5multipilot.*` on PC for RotorHazard timing parity |
| **Post-soak Python diagnostics** | `python -m unittest discover -s tests/native -p test_post_soak_diagnostics.py -v` | Python 3.11+ | No | Post-soak trace diagnostics (cross-repo cases skip unless `RH_SOURCE`/`C5_SOURCE` are set) |
| **Live Timing API v1 smoke test** | `node tests/api-v1-live.mjs http://192.168.7.1` | Node 24+ | **Yes (live v1.9.1 gate)** | End-to-end `/api/v1/info`, WebSocket `hello`/`ping`/`replay`, slots and pass checks |
| **Browser UI checks** | `node tests/browser/history-ui.cjs` and `node tests/browser/mobile-ui.cjs` | Node 24+, Playwright | Optional / mock or live gate | History filters and responsive mobile layouts |

### Quick first test: browser beep parity

Running a single isolated Jest file takes under two seconds and is a good check
that your local test environment works:

```bash
npx --prefix tests jest browser-beep.test.js
```

Expected passing output:

```text-nocopy
PASS tests/browser-beep.test.js
  ✓ default and unknown style null preserve the classic crossing beep
  ✓ soft preset is scheduled and does not change the race start tone
  ✓ preview and crossing tones wait for suspended browser audio to resume
  ✓ muted style silences crossing beeps and the race start tone
```

If someone accidentally changed the `classic` crossing frequency in
`data/script.js` from `330` Hz to `880` Hz, Jest fails immediately with
`Expected: 330 / Received: 880` on the classic crossing beep assertion.

### Hardware bench verification cases

Before merging firmware changes that affect hardware, timing or storage, verify
each case on a connected board and confirm its explicit pass proof:

1. **Connectivity:** open `http://192.168.4.1` (hotspot) and `http://192.168.7.1`
   (Windows/Linux USB). Pass proof: `GET /api/system/info` returns HTTP `200`
   with the expected `version` and `board`.
2. **Self-test and C5 link:** run `Run all tests` and `Run C5 Checks` in
   **Configuration -> Diagnostics**. Pass proof: zero `fail` statuses, C5
   reports `online: true`, `hearsS3: true` and `0` UART errors.
3. **Lap detection (real VTX):** fly three passes at race power after
   calibration. Pass proof: crossing 1 records Gate 1, crossings 2 and 3 record
   Lap 1 and Lap 2 with zero double counts.
4. **Configuration persistence:** change `minLap`, save and reboot the gate.
   Pass proof: `GET /config` returns the saved value after reboot.
5. **History and traces:** stop a timed race and open **Race History**. Pass
   proof: the race appears with accurate lap times, exports cleanly to JSON,
   and opens in Visual Marshal when a trace was recorded.
6. **Offline voice pack:** download a voice pack, disconnect from the internet
   and press `Test Callout`. Pass proof: spoken audio plays from IndexedDB
   without network errors.

### Detector simulation vs synthetic API tests

Separate the three levels of timing verification:

- **Host C++ detector tests (`tests/native/`):** feed deterministic RSSI curves
  directly into the production detector. Always start and end each simulated
  pass cleanly **below `exit`** and include dwell time below `exit` (at least
  300 ms on C5) so the crossing closes cleanly before the next pass begins:

```cpp-nocopy
// Example RSSI sweep for enter = 72, exit = 68 (0-255 display scale).
// Starts at noise floor 45 (below exit), peaks at 155, returns to 45 and
// dwells below exit for 400 ms before the next pass.
const uint8_t kFloor = 45;
const uint8_t kPeak = 155;
uint64_t tUs = 1000000;

for (int pass = 0; pass < 5; pass++) {
    for (int r = kFloor; r <= kPeak; r += 10) {
        feedSample(slot, tUs, r);
        tUs += 20000; // 20 ms step
    }
    for (int r = kPeak; r >= kFloor; r -= 10) {
        feedSample(slot, tUs, r);
        tUs += 20000;
    }
    for (int dwell = 0; dwell < 20; dwell++) {
        feedSample(slot, tUs, kFloor); // 400 ms dwell below exit (68)
        tUs += 20000;
    }
}
// Assert: 5 finalised crossings (Gate 1 + 4 timed laps).
```

- **Synthetic Timing API events (`POST /api/v1/passes/test`):** tests your
  external client's WebSocket, SSE and replay handling without touching the RF
  receiver or the gate's internal race table.
- **Physical RF testing:** required to qualify antenna placement, adjacent-slot
  cross-talk, real VTX power levels and microSD write latency.

---
