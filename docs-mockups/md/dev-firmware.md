# Firmware development

Task layout, verified route example, debugging macros and target monitor baud rates.

### Task layout and runtime boundaries

- The Arduino `loopTask` runs on core 1 with a 16 KB stack
  (`SET_LOOP_TASK_STACK_SIZE(16384)` in `src/main.cpp`).
- `AsyncTCP` runs on core 0 (`-DCONFIG_ASYNC_TCP_RUNNING_CORE=0`, queue size
  `256`).
- All audio callouts and browser crossing beeps are rendered in the **browser**
  (`data/script.js` and `data/audio-announcer.js`), not on the ESP32-S3. The
  gate itself only drives its onboard passive piezo buzzer (`lib/BUZZER`,
  2700 Hz PWM when `BUZZER_PASSIVE=1`) and serves recorded MP3 voice clips from
  the microSD card.

### Worked example: expose a field in `GET /api/system/info`

This walkthrough traces a real route in the `v1.9.1-rc.1` tree so you can see
how firmware data flows from C++ to the web UI without inventing APIs:

1. **Inspect the owning module:** system health and flash slot metadata are
   assembled in `lib/WEBSERVER/webserver.cpp` inside the `/api/system/info`
   handler using ArduinoJson 7 (`JsonDocument`).
2. **Add a read-only field in `lib/WEBSERVER/webserver.cpp`** (partial excerpt,
   not standalone):

```cpp-nocopy
server.on("/api/system/info", HTTP_GET, [this](AsyncWebServerRequest *request) {
    JsonDocument doc;
    doc["version"] = FPVGATE_VERSION_STRING();
    doc["board"] = BOARD_NAME;
    doc["heapFree"] = ESP.getFreeHeap();
    doc["heapLargest"] = ESP.getMaxAllocHeap();
    // Add your new read-only diagnostic field here:
    doc["buildStage"] = FPVGATE_VERSION_STAGE;

    String out;
    serializeJson(doc, out);
    request->send(200, "application/json", out);
});
```

3. **Consume it in Diagnostics (`data/script.js`):** the Diagnostics tab polls
   `/api/system/info` every 1.5 seconds and renders the response inside
   `#diagS3Body`. Display the new field defensively with a fallback
   (`info.buildStage || 'release'`) so older firmware builds do not break the
   UI.
4. **Build, upload and verify before/after output:**

```bash
pio run -e FPVGateC5MKAIO -t upload
curl -s http://192.168.7.1/api/system/info
```

Before your change, the JSON object begins with `"version":"1.9.1-rc.1"`. After
uploading, the same request includes `"buildStage":"rc.1"`, and the Diagnostics
card shows the new value on the next 1.5-second poll.

### Serial monitor and baud rates

Shipping ESP32-S3 targets configure `SERIAL_BAUD 460800` in
`lib/DEBUG/debug.h` and `monitor_speed = 460800` in `targets/*.ini`. Always
pass `-e <ENV>` so PlatformIO selects the target's configured speed instead of
defaulting to `9600` or `115200`:

```bash
# Application logs on S3 targets (460800 baud)
pio device monitor -e FPVGateC5MKAIO --port COM18

# ESP32-S3 ROM bootloader or ESP32-C5 receiver console (115200 baud)
pio device monitor -b 115200 --port COM18
```

Boot ROM messages (`ESP-ROM:esp32s3-...`) always print at `115200` baud before
`setup()` switches the serial port to `460800` baud, so brief garbled bytes at
reset are normal when monitoring at `460800`.

### Logging and memory checks

- Use the `DEBUG(...)` macro defined in `lib/DEBUG/debug.h` (backed by
  `debuglogger.h`) rather than raw `Serial.println()` calls. Messages go to
  both serial and the in-memory ring buffer read by `GET /api/log` and the
  Diagnostics Live Event Monitor.
- Watch internal heap and fragmentation directly via `GET /api/system/info`
  (`heapFree`, `heapLow`, `heapLargest`, `psramFree`, `busyRefusals`). For
  example, if `heapLargest` drops below `24576` bytes, `/api/v1/ws` refuses new
  WebSocket clients with close code `1013`, telling you to reduce stack or
  temporary buffer allocations before chasing a networking bug.
- Prefer fixed buffers and `JsonDocument` (ArduinoJson 7) scoped inside request
  handlers rather than growing global `String` objects.

---
