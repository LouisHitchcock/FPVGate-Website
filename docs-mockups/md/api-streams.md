# Streams & events

WebSocket API, SSE streams, sampled RSSI and S3-side spectrum scan.

## 2. WebSocket and SSE streams (v1.9.1)

Connect to `ws://<gate>/api/v1/ws`. The server accepts up to **4 concurrent
WebSocket clients** when at least `24576` bytes of internal heap are free:

- Close `1013` (Try Again Later): client limit reached or internal heap below
  24 KB.
- Close `1003` (Unsupported Data): non-text frame or frame larger than 4096
  bytes.
- Close `1007` (Invalid Payload): malformed JSON command.

The first text frame after connect is `hello`:

```json
{
  "type": "hello",
  "us": 994665719,
  "bootId": "0b9716c0",
  "latestPassSeq": 17,
  "schemaVersion": 1,
  "gateId": "fpvgate-a1b2c3d4e5f6",
  "uid": "a1b2c3d4e5f6",
  "gateName": "FPVGate 0",
  "sampleHzMax": 100,
  "capabilities": ["rssiBatch", "rssiReplay", "set_nodes", "identify", "health", "scan"],
  "discoveryPort": 39491,
  "nodesMax": 8,
  "rawMax": 1023,
  "rssiHz": 30,
  "maxRssiHz": 50
}
```

### WebSocket lifecycle, 15 s lease and 64-pass ring

![FPVGate WebSocket API v1 lifecycle: connect, hello, subscribe with no ack, 15-second ping lease, disconnect buffering up to 64 passes, reconnect, replay, and replayEnd](../wiring/diagrams/api-ws-sequence.svg)

```text-nocopy
Client                                           FPVGate (/api/v1/ws)
  | --- WebSocket upgrade ---------------------> |  starts 15 s timing lease
  | <--- {"type":"hello","bootId":"0b9716c0",    |
  |       "latestPassSeq":17,...} -------------- |
  | --- {"op":"subscribe","events":["pass"],     |  no ack on success
  |      "rssiHz":0} --------------------------> |  ({"type":"error"} only on failure)
  | --- {"op":"ping","t":1700000000} ----------> |  renews 15 s lease (send <= 10 s)
  | <--- {"type":"pong","gateUs":...} ---------- |
  | <--- {"type":"pass","seq":18,...} ---------- |  also appended to 64-pass ring
  |                                              |
  |   [network drop; passes 19..21 occur and     |  ring holds latest 64 finalised
  |    stay buffered in the 64-pass ring]        |  passes; lease expires at 15 s
  |                                              |
  | --- reconnect /api/v1/ws ------------------> |  restarts 15 s lease
  | <--- {"type":"hello","bootId":"0b9716c0",    |  same bootId -> keep lastSeq = 18
  |       "latestPassSeq":21,...} -------------- |  (new bootId -> reset lastSeq = 0)
  | --- {"op":"replay","since":18} ------------> |
  | <--- {"type":"pass","seq":19,...} ---------- |
  | <--- {"type":"pass","seq":20,...} ---------- |
  | <--- {"type":"pass","seq":21,...} ---------- |
  | <--- {"type":"replayEnd","latestSeq":21,     |  truncated:true if > 64 passes
  |       "truncated":false} ------------------- |  occurred while disconnected
```

The **15-second timing lease** controls whether the gate actively streams
timing telemetry for external clients; it is independent of the **64-pass ring
buffer**, which keeps finalised passes across short disconnects until a reboot
or overwrite.

Commands accept `op` or `cmd` interchangeably. An optional `id` field is echoed
on replies and error frames.

### 2.1 Commands

| Command | Fields | Reply |
| --- | --- | --- |
| `ping` | Optional `t` (or `clientTs`) | `{"type":"pong","t":...,"clientTs":...,"us":...,"gateUs":...,"bootId":"...","latestPassSeq":N}` |
| `subscribe` | Optional `events[]`, `rssiHz` (`0` to `50`), `sampleHz` (`0`, `50` or `100`), `batchSize` (`2` to `4`) | **No acknowledgement on success**; `{"type":"error",...}` on validation failure. Omitted fields keep their current value. |
| `replay` | `since` (integer `>= 0`) | Buffered `pass` frames, then `{"type":"replayEnd","latestSeq":N,"truncated":bool}` |
| `rssi_replay` | `since` (integer `>= 0`) | Buffered `rssiBatch` frames, then `{"type":"rssiReplayEnd","latestSeq":N,"truncated":bool}` |
| `set_nodes` | `nodes[]`, optional `gain` (C5 only), `persist` | `{"type":"set_nodes","ok":bool,"status":N}` |
| `health` | None | `{"type":"health",...}` with C5 status, scan rate, link state, battery, heap and uptime |
| `identify` | `on` (boolean) | Acknowledgement; pulses LEDs and chirps the buzzer for 15 s |
| `race_state` | `state`: `countdown`, `running`, `finished` or `idle` | Acknowledgement; cues local hardware |
| `lap_fx` | Optional `lapMs`, `slot`, `color` (`#RRGGBB`) | Acknowledgement; flashes lap LEDs (uses `color`, else the slot's pilot colour, else white) |
| `scan` | `mode`, optional `startMhz`, `stopMhz`, `stepMhz` | Scan acknowledgement; see [2.4 Spectrum scan](#24-spectrum-scan-v191) |

The default subscription enables `rssi`, `enter`, `exit`, `pass`, `race` and
`slot` with `rssiHz: 30` and `sampleHz: 0`. Add `"effect"` to `events` to opt
in to accepted cue requests (`identify`, `race_state`, `lap_fx`).

`set_nodes` accepts one entry per slot (`nodesMax` entries). Each entry accepts
`slot` (defaults to array index), `frequencyMhz` (or `freqMhz`), `enabled`,
`enter`, `exit`, `name`, `phonetic`, `color` (`#RRGGBB`) and `racing`.
`enabled: false` or `frequencyMhz: 0` parks a slot. Changes are volatile unless
`persist: true`. Antenna and dBm fields are not available.

### 2.2 Event objects

| Event | Fields |
| --- | --- |
| `rssi` | `us`, `rssi[]`, `raw[]`, `peakAge[]`, `inMask` |
| `enter` | `bootId`, `slot`, `frequencyMhz`, `us`, `rssi`, `raw`, `threshold` |
| `exit` | Same as `enter`, plus `peak` and `rawPeak` |
| `pass` | `bootId`, `seq`, `slot`, `frequencyMhz`, `us`, `levelUs`, `enterUs`, `exitUs`, `peak`, `rawPeak`, `node`, `freqMhz`, `peakUs`, `floorRaw` |
| `race` | `state`, `us`, `elapsedMs`, `groupName`, `activeStep` |
| `slot` | `slot`, `frequencyMhz`, `enabled`, `enter`, `exit`, `name`, `phonetic`, `color`, `racing`, `inside`, `gain` (C5 only), `persisted` |
| `effect` | Accepted `identify`, `race_state` and `lap_fx` cue requests |

On C5, `raw` is the highest admitted 10-bit sample (`0` to `1023`) and `rssi`
is `floor(raw / 4)` (`0` to `255`). A pass commits after 300 ms below `exit`;
re-entering within that 300 ms window can emit extra `enter`/`exit` edges for
the same pass before the single `pass` commits. `us` (`peakUs`) is the midpoint
of the full-resolution peak and `levelUs` is the midpoint at the 0 to 255
scale.

### 2.3 Sampled RSSI stream

Send `subscribe` with `sampleHz` set to `50` or `100` to receive `rssiBatch`
frames (the permitted set for `sampleHz` is strictly `{0, 50, 100}`; other
values such as `25` return an error):

- At `sampleHz: 100`, `batchSize` may be `2`, `3` or `4`.
- At `sampleHz: 50`, `batchSize` **must be `2`**.

Each `rssiBatch` frame contains `type`, `seq`, `seqStep`, `bootId`, `gateUs`,
`dtUs`, `rawMax` (`1023` on C5, `255` on single-pilot), `offsetUs[]`,
`enabledMask[]`, `samples[][]`, `truncated` and `replay`.

Sequence and timing arithmetic:

- The underlying sampler increments `sampleSeq` by `1` every `10000 us`
  (`100 Hz`).
- `stride = (sampleHz == 100) ? 1 : 2`, so `seqStep = stride` and
  `dtUs = 10000 * stride`.
- The timestamp of row `i` is `gateUs + offsetUs[i]`.
- The sequence number of the last row in a frame is
  `seq + (samples.length - 1) * seqStep`. For example, a `50 Hz` batch with
  `seq: 100`, `seqStep: 2` and 2 rows covers rows `100` and `102`.

Sampled RSSI replay (`rssi_replay`) is separate from finalised pass replay
(`replay`):

- The sample ring capacity (`sampleCapacity`) is **256 rows** (~2.56 s at
  100 Hz) on PSRAM boards and **64 rows** (~0.64 s at 100 Hz) on boards without
  PSRAM.
- Disabled slots report `0` in `samples`. Resume `rssi_replay` from the last
  row's computed sequence (`seq + (samples.length - 1) * seqStep`).

### 2.4 Spectrum scan (v1.9.1)

Sweeps the 5.8 GHz band by temporarily retuning the C5 receiver's eight slots
in batches, then restoring the normal pilot slots. Requires the C5 receiver to
be online and refuses to run while a race is active.

Request for a 3-bin sweep (`5180` to `5190 MHz` in `5 MHz` steps):

```json
{"cmd": "scan", "mode": "once", "startMhz": 5180, "stopMhz": 5190, "stepMhz": 5, "id": 7}
```

| Field | Default | Meaning |
| --- | --- | --- |
| `mode` | `once` | `once`, `live` or `stop` |
| `startMhz` | `5180` | Clamped to `5180` minimum |
| `stopMhz` | `5917` | Clamped to `5917` maximum |
| `stepMhz` | `5` | `1` to `50 MHz` |

Bin count formula (maximum `160` bins):

```text-nocopy
bins = floor((stopMhz - startMhz) / stepMhz) + 1
```

With the default full-band parameters (`startMhz: 5180`, `stopMhz: 5917`,
`stepMhz: 5`), integer stepping yields **148 bins** with the final bin centred
at **5915 MHz**.

Acknowledgement for the 3-bin request above:

```json
{
  "type": "scan",
  "id": 7,
  "ok": true,
  "status": 200,
  "mode": "once",
  "startMhz": 5180,
  "stopMhz": 5190,
  "stepMhz": 5,
  "bins": 3
}
```

Completed 3-bin sweep (delivered only to the requesting client):

```json
{
  "type": "scan",
  "startMhz": 5180,
  "stopMhz": 5190,
  "stepMhz": 5,
  "passMs": 115,
  "values": [12, 14, 13]
}
```

`values[i]` is the RSSI at `startMhz + i * stepMhz`. Stopping a live scan with
`{"cmd":"scan","mode":"stop"}` replies:

```json
{"type": "scan", "ok": true, "status": 200, "mode": "stop"}
```

Error statuses on the acknowledgement: `503` (C5 offline), `409` (race
running), `400` (invalid range, mode or `> 160` bins).

**Slot restoration:** the gate restores the normal pilot frequencies as soon as
a `once` sweep finishes, when the client sends `mode: "stop"`, if a race
starts, if the requesting WebSocket closes, or if the C5 link drops.

### 2.5 SSE equivalent (v1.9.1)

`GET /api/v1/events` is an EventSource stream carrying the same named events:
`hello`, `rssi` (30 Hz), `enter`, `exit`, `pass`, `race`, `slot` and `effect`
(`effect` is included automatically on SSE). Connecting starts and renews the
15-second timing lease. Because SSE is server-to-client only, use HTTP
endpoints (`POST /api/v1/slots`, `GET /api/v1/passes?since=...`,
`GET /api/v1/clock`) for commands and replay.

Listen for named events explicitly (the default `onmessage` handler does not
fire for named SSE events):

```javascript
const es = new EventSource("http://192.168.4.1/api/v1/events");

es.addEventListener("hello", (ev) => {
  const hello = JSON.parse(ev.data);
  console.log("Connected to", hello.gateId, "bootId", hello.bootId);
});

es.addEventListener("pass", (ev) => {
  const pass = JSON.parse(ev.data);
  console.log(`slot ${pass.slot} seq=${pass.seq} peak=${pass.peak}`);
});

es.addEventListener("race", (ev) => {
  const race = JSON.parse(ev.data);
  console.log("race", race.state, race.elapsedMs);
});
```

---



## 12. Legacy SSE stream `/events`

`GET /events` is the EventSource stream used by the built-in web interface.

| Event | Payload |
| --- | --- |
| default (`message`) | Initial `start` payload with an event ID and a 1 s reconnect hint |
| `lap` | Single-pilot lap time in milliseconds as a number |
| `rssi` | Single-pilot RSSI as a number |
| `raceState` | `starting`, `started`, `stopped` or `cleared` |
| `slaveLap` | `lapTimeMs`, `pilotName`, `pilotPhonetic`, `pilotColor`, `slaveHostname` |
| `c5Rssi` | `rssi[]`, `freq[]`, `in[]`, link counters, `on`, `hears`, `st` (receiver state string), `gain` and related monitor fields |
| `c5Timing` | `tuneToTuningUs`, `tuningToReadyUs`, `readyToFirstSampleUs`, `tuneToFirstSampleUs` |
| `c5Lap` | `pilot`, `lap`, `lapTimeMs`, `racer`, `countedLap`, `countedMs` |
| `c5RssiFast` | `v[]` (0 to 1023 peaks) and `in` (bitmask) |
| `configUpdated` | `updated` |
| `c5RaceSync` | `sync` |
| `keepalive` | `"ping"` sent every 15 s with the gate's `millis()` value in the SSE `id:` field |

---
