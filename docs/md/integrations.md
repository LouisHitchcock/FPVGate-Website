# Integrations & APIs

Connect RotorHazard, OBS overlays, ELRS radios and custom timing software to FPVGate.

FPVGate connects to race management software, streaming overlays, and radio controllers over your local network with no cloud relay.

## Use an existing integration

### RotorHazard

You can connect FPVGate to RotorHazard in two ways:

- **Full gate over IP (recommended for C5MK AIO and Novacore AIO):** install the [FPVGate RotorHazard plugin](https://github.com/LouisHitchcock/fpvgate-rh-plugin) (v2), enter your gate's IP address under **RotorHazard Settings → FPVGate**, and restart RotorHazard. Each gate slot appears as a RotorHazard node (8 nodes on C5MK, 1 node on Novacore/RX5808). Confirm live RSSI moves on the RotorHazard Marshal/Calibration page and verify a test pass arrives before racing. Using the full S3 gate keeps the FPVGate web UI, Race History, Event Director, SD logging, and LEDs available.
- **Direct USB to the ESP32-C5 receiver:** plug the C5 receiver's USB port straight into the RotorHazard host computer ([C5 USB RotorHazard guide](../../c5.html#rotorhazard)). This turns the C5 into a direct USB RotorHazard node without the S3 timer's web UI, SD storage, or Event Mode.

### OBS Studio overlays & ExpressLRS radio control

- **OBS Browser Sources:** Horizontal OSD (`/osd.html`, `1920×1080`), Vertical OSD (`/vert-osd.html`, `1080×1440`), and Handcam Overlay (`/handcamOverlay`). Full URLs and troubleshooting live under [Interface settings → Streaming & overlays](settings-interface.md).
- **ExpressLRS backpack start/stop:** trigger heats from a dedicated radio switch (C5 + hotspot mode). Setup and switch safety live under [Device settings → Radio control (ELRS)](settings-device.md).
- **Network LED controllers:** trigger external gate LED boxes over Wi-Fi, hotspot, or Ethernet. Setup lives under [Device settings → Connections & LEDs](settings-device.md).

## Write a timing or scoring client

FPVGate v1.9.1 exposes **Timing API v1** over local HTTP/JSON, WebSocket (`/api/v1/ws`), Server-Sent Events (`/api/v1/events`), and UDP discovery (`FPVGATE_DISCOVER_V1` on port `39491`), with open CORS on every HTTP route and a 64-pass replay buffer.

- **Third-party scoring apps:** check each scoring application's current release notes before relying on native Timing API v1 support. The `fpvgate-rh-plugin` v2 bridge is verified against v1.9.1; native Timing API v1 clients for tools such as SlapRF or LapStream depend on their respective upstream releases.
- **S3-side spectrum scan (v1.9.1):** WebSocket command `{"op":"scan","mode":"once|live|stop"}` sweeps `5180–5917 MHz` (up to 160 bins). Minimum compatible receiver firmware for scan is C5MK `1.3.0`; the recommended matched pair is FPVGate `v1.9.1` with C5MK `1.3.1`.

[Integration Quickstart](../../quickstart.html) [Full API Reference](api-overview.md)
