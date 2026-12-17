# FPVGate Integration Quickstart

Connect timing, scoring, overlay and race-control software to an FPVGate over
its local network. This tutorial uses **Timing API v1** on **FPVGate v1.9.1**.
If a gate reports v1.9.0, `/api/v1/info` returns `404`: update the gate to
v1.9.1 first, or use the
[Legacy pass and RSSI bridge](api-reference.md#11-legacy-pass-and-rssi-bridge).
Every route, field and status code is documented in the
[API Reference](api-reference.md).

- **Applies to:** FPVGate v1.9.1 (`1.9.1-rc.2` and later).
- **Transport:** HTTP + JSON, WebSocket (`ws://`) or Server-Sent Events on the
  gate's local network. There is no cloud service in between.
- **Authentication:** None. Anything that can reach the gate can control it, so
  keep the gate on a trusted local network.

---

## 1. Connect and inspect the gate (60-second read-only path)

Start with a known gate address so you can verify connectivity before writing
discovery or state-changing code:

| Connection | Gate address | Notes |
| --- | --- | --- |
| Wi-Fi hotspot | `http://192.168.4.1` | Default access point when no router is configured |
| USB networking | `http://192.168.7.1` | Windows and Linux USB network adapter on shipping v1.9.1 boards |
| Ethernet fallback | `http://192.168.8.1` | Waveshare ESP32-S3-ETH static fallback when no DHCP server replies |
| Router LAN | `http://fpvgate.local` or DHCP IP | Station Wi-Fi or DHCP Ethernet |

First check the installed firmware version with `GET /api/system/info` (present
in both v1.9.0 and v1.9.1), then read the Timing API v1 descriptor from
`GET /api/v1/info`:

```bash
curl http://192.168.4.1/api/system/info
curl http://192.168.4.1/api/v1/info
```

If `/api/v1/info` returns `404`, inspect `version` from `/api/system/info`:
gates on v1.9.0 do not expose `/api/v1/*`.

From `/api/v1/info`, read:

- `uid`, `gateId` and `bootId` to identify the gate and detect reboots.
- `radio.nodesMax` for the slot count (`8` on a C5 receiver, `1` on a
  single-pilot RX5808 or Novacore receiver).
- `radio.rawMax` for the full-resolution RSSI scale (`1023` on C5, `255` on
  single-pilot). The normalised `rssi` and `peak` fields always use `0` to `255`.
- `capabilities` before relying on optional features such as `raceControl` or
  `traces`.

---

## 2. Open the WebSocket stream and read a pass

Connect to `ws://<gate>/api/v1/ws`. The gate sends a `hello` frame immediately.
Here is a real `hello` frame from a C5MK AIO gate (identity values used
consistently across examples):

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

Opening `/api/v1/ws` starts a 15-second timing lease. Send `{"op":"ping"}` at
least every 10 seconds while you are timing so the gate keeps delivering passes
and high-rate RSSI. At most four WebSocket clients are served at once.

When a quad crosses the gate and stays below `exit` for 300 ms, the gate emits
a finalised `pass` frame:

```json
{
  "type": "pass",
  "bootId": "0b9716c0",
  "seq": 18,
  "slot": 0,
  "frequencyMhz": 5658,
  "us": 998421310,
  "levelUs": 998421100,
  "enterUs": 998120500,
  "exitUs": 998722120,
  "peak": 142,
  "rawPeak": 568,
  "node": 0,
  "freqMhz": 5658,
  "peakUs": 998421310,
  "floorRaw": 112
}
```

To reduce traffic, send a `subscribe` command after `hello`. Note that
`subscribe` sends **no acknowledgement on success**; the gate only replies with
`{"type":"error",...}` if a field fails validation:

```json
{"op":"subscribe","events":["pass","race"],"rssiHz":0}
```

### JavaScript example (Node 24+ or local HTTP page)

Run this script under Node.js 24+ (which provides a built-in global `WebSocket`)
or from a local HTTP origin such as `http://localhost` or a page hosted on the
gate itself. Browsers enforce mixed-content rules, so a public `https://` web
page cannot open an unencrypted `ws://` connection to a local gate IP directly.

```javascript
const gate = "192.168.4.1";
let lastSeq = 0;
let bootId = null;

function connect() {
  const ws = new WebSocket(`ws://${gate}/api/v1/ws`);
  let pingTimer = null;

  const stopPing = () => {
    if (pingTimer !== null) {
      clearInterval(pingTimer);
      pingTimer = null;
    }
  };

  ws.onopen = () => {
    // Keep the 15-second timing lease alive.
    pingTimer = setInterval(() => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ op: "ping", t: Date.now() }));
      }
    }, 5000);
  };

  ws.onmessage = ({ data }) => {
    const msg = JSON.parse(data);
    switch (msg.type) {
      case "hello":
        // A new bootId means the gate rebooted and seq reset to 0.
        if (bootId !== null && msg.bootId !== bootId) {
          lastSeq = 0;
        }
        bootId = msg.bootId;
        // subscribe sends no acknowledgement on success.
        ws.send(JSON.stringify({ op: "subscribe", events: ["pass", "race"], rssiHz: 0 }));
        ws.send(JSON.stringify({ op: "replay", since: lastSeq }));
        break;
      case "pass":
        if (msg.seq <= lastSeq) break;
        if (lastSeq > 0 && msg.seq > lastSeq + 1) {
          console.warn(`Pass gap detected: expected ${lastSeq + 1}, got ${msg.seq}`);
        }
        lastSeq = msg.seq;
        console.log(`slot ${msg.slot} pass seq=${msg.seq} at ${msg.us} us (peak ${msg.peak})`);
        break;
      case "replayEnd":
        if (msg.truncated) {
          console.warn(`Replay truncated; latestSeq is ${msg.latestSeq}`);
        }
        break;
      case "race":
        console.log("race", msg.state, msg.elapsedMs);
        break;
      case "error":
        console.error("gate error:", msg);
        break;
    }
  };

  ws.onclose = () => {
    stopPing();
    setTimeout(connect, 1500);
  };

  ws.onerror = () => {
    stopPing();
    ws.close();
  };
}

connect();
```

### Python example

Install the required client libraries once:

```bash
pip install websockets requests
```

This client cancels its keepalive task cleanly on disconnect, reconnects
automatically, resets its cursor if `bootId` changes and replays buffered
passes on every reconnect:

```python
import asyncio
import json
import websockets


async def stream_passes(gate="192.168.4.1"):
    last_seq = 0
    boot_id = None

    while True:
        keepalive_task = None
        try:
            async with websockets.connect(f"ws://{gate}/api/v1/ws") as ws:
                async def keepalive():
                    while True:
                        await ws.send(json.dumps({"op": "ping"}))
                        await asyncio.sleep(5)

                keepalive_task = asyncio.create_task(keepalive())

                async for raw in ws:
                    msg = json.loads(raw)
                    msg_type = msg.get("type")

                    if msg_type == "hello":
                        new_boot = msg["bootId"]
                        if boot_id is not None and new_boot != boot_id:
                            last_seq = 0
                        boot_id = new_boot
                        # subscribe sends no acknowledgement on success.
                        await ws.send(json.dumps({
                            "op": "subscribe",
                            "events": ["pass", "race"],
                            "rssiHz": 0,
                        }))
                        await ws.send(json.dumps({"op": "replay", "since": last_seq}))
                    elif msg_type == "pass":
                        seq = msg["seq"]
                        if seq <= last_seq:
                            continue
                        if last_seq > 0 and seq > last_seq + 1:
                            print(f"Warning: pass gap ({last_seq} -> {seq})")
                        last_seq = seq
                        print(f"slot {msg['slot']} pass seq={seq} at {msg['us']} us (peak {msg['peak']})")
                    elif msg_type == "replayEnd" and msg.get("truncated"):
                        print(f"Warning: replay truncated; latestSeq={msg['latestSeq']}")
                    elif msg_type == "error":
                        print("Gate error:", msg)
        except (OSError, websockets.WebSocketException) as exc:
            print(f"Disconnected ({exc}); reconnecting in 1.5 s...")
        finally:
            if keepalive_task is not None:
                keepalive_task.cancel()
                try:
                    await keepalive_task
                except asyncio.CancelledError:
                    pass
        await asyncio.sleep(1.5)


asyncio.run(stream_passes())
```

Prefer HTTP streaming? `GET /api/v1/events` is a Server-Sent Events stream that
starts a 15-second lease on connect and delivers the same named events (`hello`,
`rssi`, `enter`, `exit`, `pass`, `race`, `slot`, `effect`). HTTP-only clients
can also renew the lease with `GET /api/v1/clock`.

---

## 3. Recover buffered passes after a disconnect

The gate holds the latest **64 finalised passes** in a ring buffer, numbered by
`seq`. If a client drops for a few seconds and reconnects before more than 64
passes occur, it can recover the missed passes without double-counting:

1. Persist your cursor as `(uid, bootId, lastSeq)` for each gate.
2. On reconnect, check `bootId` in `hello`. If `bootId` changed, the gate
   rebooted and `seq` restarted from `0`, so reset `lastSeq` to `0`.
3. Send `{"op":"replay","since":<lastSeq>}` over WebSocket, or call
   `GET /api/v1/passes?since=<lastSeq>` over HTTP.
4. Deduplicate overlapping frames (`seq <= lastSeq`), check for gaps
   (`seq > lastSeq + 1`) before advancing your checkpoint, and surface a
   warning to the operator if `replayEnd.truncated` is `true` (meaning passes
   older than the 64-entry ring were overwritten).
5. Keep synthetic test passes (`POST /api/v1/passes/test`) out of live scoring
   sessions. A synthetic pass consumes a real `seq` number and is stored in the
   replay ring.

Pass timestamps (`us`) come from the gate's monotonic microsecond clock. Use
`ping`/`pong` (`clientTs` and `gateUs`) to map gate timestamps onto your host
clock.

---

## 4. Discover gates on the local network

Once your client can read a known gate, you can add automatic LAN discovery.
Broadcast the UDP payload `FPVGATE_DISCOVER_V1` to port `39491`. Each v1.9.1
gate replies to the sender with a JSON object containing `uid`, `gateId`,
`gateName`, `bootId`, `version`, `board`, `nodesMax`, `rawMax`, `httpPort` and
`wsPath`.

Gates rate-limit discovery replies to once every 20 ms per gate. If a router or
host firewall drops global broadcasts (`255.255.255.255`), send to the subnet's
directed broadcast address (for example `192.168.4.255` or `192.168.1.255`) or
let the user enter the gate IP manually. Always record `uid` (not `gateName`,
which the operator can rename) when more than one gate replies.

```python
import json
import socket


def discover_gates(broadcast_addr="255.255.255.255", timeout_s=1.5):
    found = {}
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
        sock.settimeout(timeout_s)
        sock.sendto(b"FPVGATE_DISCOVER_V1", (broadcast_addr, 39491))

        while True:
            try:
                data, (ip, _) = sock.recvfrom(2048)
            except socket.timeout:
                break
            try:
                gate = json.loads(data.decode("utf-8"))
            except (UnicodeDecodeError, json.JSONDecodeError):
                continue
            uid = gate.get("uid")
            if not uid:
                continue
            found[uid] = {
                "ip": ip,
                "uid": uid,
                "gateId": gate.get("gateId", f"fpvgate-{uid}"),
                "gateName": gate.get("gateName", ""),
                "version": gate.get("version", ""),
                "wsPath": gate.get("wsPath", "/api/v1/ws"),
            }
    return list(found.values())


gates = discover_gates()
if not gates:
    print("No gates replied. Check the subnet or enter the gate IP manually.")
for g in gates:
    print(g["ip"], g["uid"], g["gateName"], g["version"], g["wsPath"])
```

---

## 5. Tune slots

Set frequencies, thresholds and pilot names for one or more slots with
`POST /api/v1/slots`. Changes stay in a RAM overlay until reboot unless you set
`"persist": true`.

```bash
curl -X POST http://192.168.4.1/api/v1/slots \
  -H "Content-Type: application/json" \
  -d '{"slots":[{"slot":0,"frequencyMhz":5658,"enter":72,"exit":68,"name":"Viper"}],"persist":false}'
```

- `enter` must be strictly greater than `exit` (both `0` to `255`).
- `frequencyMhz: 0` parks a slot.
- Batch validation is atomic: if any slot entry is invalid, the gate returns
  `400` and applies nothing.

---

## 6. Control a race and send a test pass

Starting and stopping a race records laps on the gate and saves the finished
race into the gate's race history (unless Practice Mode is enabled, in which
case you save explicitly via `POST /api/c5/race/save`).

```bash
curl -X POST http://192.168.4.1/api/v1/race/start
curl      http://192.168.4.1/api/v1/race
curl -X POST http://192.168.4.1/api/v1/race/stop
```

Important behaviour on C5 gates:

- `POST /api/v1/race/start`, `POST /api/v1/race/stop` and
  `POST /api/v1/race/clear` return `202` (queued) on C5 with
  `{"ok":true,"queued":true,"gateManaged":true}` (or `200 {"ok":true}` on
  single-pilot gates).
- A `409` response returns `{"ok":false,"error":"..."}` when the gate is busy,
  an SD card mount is in progress, or the race is in the wrong state for that
  command.
- Because `202` means queued, poll `GET /api/c5/race` (check `busy`, `running`,
  `savedTimestamp`, `saveFailed`, `error`) or `GET /api/v1/race` (`state`) to
  confirm the action completed.

To verify your pass pipeline without flying a quad, publish a synthetic pass
outside a live scoring session:

```bash
curl -X POST http://192.168.4.1/api/v1/passes/test \
  -H "Content-Type: application/json" \
  -d '{"slot":0,"peak":120}'
```

This emits `enter`, `pass` and `exit` events and advances `seq`, without adding
a lap to the gate's internal race table or modifying saved history.

---

## 7. Fetch saved results

`GET /api/v1/race-results` returns up to four saved races per page, newest
first. Follow `nextBefore` as the exclusive `before` query parameter while
`hasMore` is `true`.

A `503` response with `Retry-After: 1` means the history store is temporarily
busy (for example while saving a race). Check the HTTP status before decoding
JSON, cap retries and guard against a repeated cursor:

```python
import time
import requests


def fetch_all_results(gate="http://192.168.4.1", max_retries=5):
    before = None
    seen_cursors = set()
    races = []

    while True:
        params = {"before": before} if before is not None else {}
        page = None

        for attempt in range(max_retries):
            resp = requests.get(f"{gate}/api/v1/race-results", params=params, timeout=5)
            if resp.status_code == 503:
                wait_s = int(resp.headers.get("Retry-After", "1"))
                time.sleep(max(1, wait_s))
                continue
            resp.raise_for_status()
            page = resp.json()
            break

        if page is None:
            raise RuntimeError("Gate history store remained busy after retries")

        races.extend(page.get("races", []))
        if not page.get("hasMore"):
            break

        next_before = page.get("nextBefore")
        if not next_before or next_before in seen_cursors:
            break
        seen_cursors.add(next_before)
        before = next_before

    return races


for race in fetch_all_results():
    for run in race.get("runs", []):
        print(race["name"], run["name"], run["lapTimesMs"])
```

---

## Integration checklist

1. Probe `/api/v1/info` (or fall back to `/api/system/info` on `404` to detect
   v1.9.0 gates) before tuning or subscribing.
2. Offer manual IP entry alongside UDP discovery, and key stored state by `uid`
   rather than `gateName`.
3. Respect `radio.nodesMax`, `radio.rawMax` and `capabilities`.
4. Renew the 15-second timing lease with `ping` (WebSocket) or `/api/v1/clock`
   (HTTP), and clean up timers or tasks on disconnect.
5. Persist `(uid, bootId, lastSeq)`, replay after every reconnect, handle
   overlap/gaps/truncation and reset `lastSeq` when `bootId` changes.
6. Handle `202` queued race control responses by polling status, `409` on busy
   or race-running conflicts, and `503` with `Retry-After` on history reads.
7. Browser apps: CORS is open on every gate response in v1.9.1 (including
   `Access-Control-Allow-Private-Network: true`), but public HTTPS pages remain
   subject to browser mixed-content rules for local `ws://` sockets.

## Next steps

- [API Reference](api-reference.md): every HTTP, SSE and WebSocket route.
- [Firmware Releases and OTA Updates](api-reference.md#14-firmware-releases-and-ota-updates):
  fetch official binaries from `api.fpvgate.xyz` and flash over USB or OTA
  ([request a free developer API key](https://fpvgate.xyz/firmware-api-key.html)).
- [Development Guide](development-guide.md): build the firmware and web UI from
  source and run the host test suites.
- Questions and integration showcases:
  [FPVGate Discord](https://discord.gg/XwammuWCCj) and
  [GitHub Discussions](https://github.com/LouisHitchcock/FPVGate/discussions).
