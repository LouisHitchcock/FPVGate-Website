# FPVGate Integration Quickstart

Connect timing, scoring, overlay and race-control software to an FPVGate in a
few minutes. This page covers the supported **Timing API v1** path; every
route, field and error code is listed in the [API Reference](api-reference.md).

- **Applies to:** FPVGate v1.9.1 and v1.9.0.
- **Transport:** HTTP + JSON, WebSocket or Server-Sent Events, on the gate's
  local network. There is no cloud service in between.
- **Authentication:** none. Anything that can reach the gate can control it,
  so keep it on a trusted network.

---

## 1. Find the gate

Join the gate's hotspot (the gate is `192.168.4.1`), or put your computer on
the same network as a station or Ethernet gate.

To find gates automatically, broadcast the UDP payload `FPVGATE_DISCOVER_V1`
to port `39491`. Each gate replies to the sender with a JSON object that
includes `uid`, `gateId`, `gateName`, `bootId`, `version`, `board`, `nodesMax`,
`rawMax`, `httpPort` and `wsPath`.

```python
import json, socket

sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
sock.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
sock.settimeout(1.5)
sock.sendto(b"FPVGATE_DISCOVER_V1", ("255.255.255.255", 39491))

try:
    while True:
        data, (ip, _) = sock.recvfrom(2048)
        gate = json.loads(data)
        print(ip, gate["gateName"], gate["gateId"], gate["wsPath"])
except socket.timeout:
    pass
```

## 2. Read the gate's capabilities

`GET /api/v1/info` describes the receiver, slot count, thresholds, frequencies
and race state. Call it before tuning or subscribing.

```bash
curl http://192.168.4.1/api/v1/info
```

Use `radio.rawMax` to pick the RSSI scale (`255` single-pilot, `1023` C5) and
`radio.nodesMax` for the number of slots. Check `capabilities` before relying
on optional features such as `raceControl` or `traces`.

## 3. Stream passes over WebSocket

Connect to `ws://<gate>/api/v1/ws`. The first frame is `hello`. By default the
gate sends `rssi`, `enter`, `exit`, `pass`, `race` and `slot` events.

Opening the stream starts a 15-second timing lease. Send `ping` at least every
10 seconds while you are timing. At most four WebSocket clients are served at
once.

```javascript
const gate = "192.168.4.1";
let lastSeq = 0;
let bootId = null;

const ws = new WebSocket(`ws://${gate}/api/v1/ws`);

ws.onmessage = ({ data }) => {
  const msg = JSON.parse(data);
  switch (msg.type) {
    case "hello":
      // A new bootId means the gate restarted and sequence numbers reset.
      if (bootId !== null && msg.bootId !== bootId) lastSeq = 0;
      bootId = msg.bootId;
      ws.send(JSON.stringify({ op: "replay", since: lastSeq }));
      break;
    case "pass":
      if (msg.seq <= lastSeq) break;       // already handled
      lastSeq = msg.seq;
      console.log(`slot ${msg.slot} passed at ${msg.us} us (peak ${msg.peak})`);
      break;
    case "replayEnd":
      if (msg.truncated) console.warn("Some passes were older than the buffer");
      break;
    case "race":
      console.log("race", msg.state, msg.elapsedMs);
      break;
  }
};

// Keep the timing lease alive.
setInterval(() => {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ op: "ping", t: Date.now() }));
}, 5000);
```

The same in Python, using the [`websockets`](https://pypi.org/project/websockets/)
package:

```python
import asyncio, json, websockets

async def main(gate="192.168.4.1"):
    last_seq = 0
    async with websockets.connect(f"ws://{gate}/api/v1/ws") as ws:
        async def keepalive():
            while True:
                await ws.send(json.dumps({"op": "ping"}))
                await asyncio.sleep(5)
        asyncio.create_task(keepalive())

        async for raw in ws:
            msg = json.loads(raw)
            if msg["type"] == "hello":
                await ws.send(json.dumps({"op": "replay", "since": last_seq}))
            elif msg["type"] == "pass" and msg["seq"] > last_seq:
                last_seq = msg["seq"]
                print(f"slot {msg['slot']} pass at {msg['us']} us")

asyncio.run(main())
```

Reduce traffic with `subscribe`. For example, passes and race state only:

```json
{"op":"subscribe","events":["pass","race"],"rssiHz":0}
```

Prefer HTTP? `GET /api/v1/events` is a Server-Sent Events stream carrying the
same event objects, and `GET /api/v1/clock` renews the lease for HTTP-only
clients.

## 4. Never miss a pass

The gate keeps the latest 64 finalized passes, numbered by `seq`.

1. Store the highest `seq` you have processed.
2. On reconnect, send `{"op":"replay","since":<seq>}` over WebSocket, or call
   `GET /api/v1/passes?since=<seq>` over HTTP.
3. If `truncated` is `true`, the passes you asked for are no longer buffered.
4. If `bootId` changes, the gate rebooted: start again from `since=0`.

Pass timestamps (`us`) come from the gate's monotonic microsecond clock. Use
`ping`/`pong` (`clientTs` and `gateUs`) to map them to your own clock.

## 5. Tune slots

Set frequencies, thresholds and pilot names for one or more slots. Changes
live in RAM until reboot unless you send `"persist": true`.

```bash
curl -X POST http://192.168.4.1/api/v1/slots \
  -H "Content-Type: application/json" \
  -d '{"slots":[{"slot":0,"frequencyMhz":5658,"enter":72,"exit":68,"name":"Viper"}],"persist":false}'
```

`enter` must be greater than `exit`. Frequency `0` parks a slot. An invalid
batch applies nothing.

## 6. Control a race

```bash
curl -X POST http://192.168.4.1/api/v1/race/start
curl      http://192.168.4.1/api/v1/race
curl -X POST http://192.168.4.1/api/v1/race/stop
```

On a C5 gate, `start` returns `202` (queued) and `409` if the gate is busy.
To test your integration without a quad, publish a synthetic pass:

```bash
curl -X POST http://192.168.4.1/api/v1/passes/test \
  -H "Content-Type: application/json" -d '{"slot":0,"peak":120}'
```

## 7. Fetch saved results

`GET /api/v1/race-results` returns up to four saved races per page, newest
first. Follow `nextBefore` while `hasMore` is true.

```python
import requests

gate, before, races = "http://192.168.4.1", None, []
while True:
    params = {"before": before} if before else {}
    page = requests.get(f"{gate}/api/v1/race-results", params=params, timeout=5).json()
    races += page["races"]
    if not page["hasMore"]:
        break
    before = page["nextBefore"]

for race in races:
    for run in race["runs"]:
        print(race["name"], run["name"], run["lapTimesMs"])
```

A `503` with `Retry-After: 1` means the history store is busy: wait and retry.

---

## Integration checklist

- [ ] Discover gates over UDP, or let the user enter an address.
- [ ] Read `/api/v1/info` and respect `nodesMax`, `rawMax` and `capabilities`.
- [ ] Keep the lease alive with `ping` (WebSocket) or `/api/v1/clock` (HTTP).
- [ ] Track `seq` and `bootId`, and replay after every reconnect.
- [ ] Handle `409` (busy or race running) and `503` (temporarily unavailable).
- [ ] Browser apps: CORS is open on every `/api` route in v1.9.1.

## Next steps

- [API Reference](api-reference.md): every HTTP, SSE and WebSocket route.
- [Firmware Releases & OTA API](api-reference.md#14-firmware-releases-and-ota-updates):
  fetch official binaries from `api.fpvgate.xyz` (no GitHub API required) and
  flash over USB or OTA — [request a free API key](firmware-api-key.html).
- [Development Guide](development-guide.md): build the firmware and web UI
  from source.
- Questions and integration showcases: [FPVGate Discord](https://discord.gg/XwammuWCCj)
  and [GitHub Discussions](https://github.com/LouisHitchcock/FPVGate/discussions).
