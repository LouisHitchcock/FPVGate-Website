# Device settings

Receiver selection, Novacore filtering, battery monitoring safety, connections, ELRS and LEDs.

## Receiver & battery
 ![Receiver & battery on a Novacore AIO showing receiver selection and signal filtering controls](../../images/docs/firmware/novacore-config-device.webp)

*Receiver & battery on a Novacore AIO showing receiver selection and signal filtering controls.*

### Receiver and signal filtering

- **Receiver Module** (Gate EEPROM): choose **RX5808**, **Novacore**, or **ESP32-C5 Multi-Pilot**. On a **FPVGate C5MK AIO**, firmware locks receiver mode to ESP32-C5 Multi-Pilot.
- **Novacore signal filtering** (visible only when Receiver Module is **Novacore**):

  - **Kalman Filter** (on, Strength `2.0`, range `1.0–15.0`, step `0.5`)
  - **Median Filter** (off, 3-sample median)
  - **Moving Average** (off, 7-sample window)
  - **EMA Low-Pass** (off, Alpha `0.15`, range `0.05–0.80`, step `0.05`)
  - **Step Limiter** (on, Max Step `20`, range `5–50`)
 Stacking multiple smoothing filters adds detection lag and flattens brief pass peaks. Click **Restore Defaults** before retuning if passes begin to feel delayed.

### Battery monitoring

Stock firmware compiles battery telemetry for `SeeedXIAOESP32S3`, `ESP32S3`, `XIAOS3Plus`, and `LilyGOTEnergyS3`. Stock `FPVGateC5MKAIO`, `FPVGateAIO`, and `WaveshareS3ETH` builds do not compile the battery monitor UI.

**Hardware voltage-divider warning:** Changing **Voltage Divider Ratio** in software only scales the displayed reading; it cannot protect the ESP32-S3 ADC pin from overvoltage. The default `2.0` ratio is for a 1S (4.2 V) 2:1 divider only. For 2S–6S packs on DIY boards, fit a resistor pair from the [wiring divider table](wiring.md) and measure the ADC pin with a multimeter before connecting.

- **Battery Monitoring** (Gate EEPROM, default off): enables the header voltage indicator and low-voltage alarm modal.
- **Battery Type:** LiPo (`3.0–4.2 V`, default), LiPoHV (`3.0–4.35 V`), or Li-Ion/18650 (`2.5–4.2 V`).
- **Cell Count:** `1S–6S` (default `4S`), **Voltage Divider Ratio** (`1.0–20.0`, step `0.1`, default `2.0`), and **Low Battery Alarm (per cell)** (default `3.50 V`, `0.1 V` hysteresis, 30 s dismiss cooldown).

## Connections
 ![Connections](../../images/docs/firmware/config-wifi.webp)

*Connections: Wi-Fi station settings, custom Gate Name, linked timers and LED controller list.*

- **Wi-Fi network:** SSID and password (max 32 chars each). Clicking **Apply WiFi Settings** saves to EEPROM and reboots the gate to join your network.
- **Gate identity:** custom **Gate Name** (up to 23 chars), advertised in UDP discovery, Timing API v1, RotorHazard, and scoring apps.
- **Ethernet (Wired LAN)** (visible on Ethernet boards such as Waveshare S3-ETH only): **Use Static IP** (default off), **Static / Fallback IP** (`192.168.8.1`), **Subnet Mask** (`255.255.255.0`), optional Gateway/DNS, and **DHCP Fallback Timeout** (default `45 s`, range `5–120 s`).
- **LED controllers:** add up to 10 network IPv4 HTTP controllers (other FPVGate units, WLED/custom gate boxes). Click **Find devices** to scan hotspot clients and mDNS, enter an IP manually if discovery finds nothing, then press **Flash** to verify reachability. Controllers that fail 3 consecutive deliveries back off automatically for 30 s.
- **Linked timers** (RX5808 and Novacore only; hidden in C5 multi-pilot mode): assign **Personal**, **Master**, or **Slave** roles across up to 6 gates on one LAN. See [Multi-pilot & multi-timer](multi-pilot.md) for full setup and drop-out recovery.

## Radio control (ELRS)
 ![Radio control (ELRS)](../../images/docs/firmware/config-elrs.webp)

*Radio control (ELRS): bind a dedicated DVR Rec switch on hotspot Wi-Fi channel 1.*

Start and stop races from an ExpressLRS transmitter switch via ESP-NOW backpack packets. Stored in ESP32 NVS (not included in Config Backup).

**Prerequisites:** requires an **ESP32-C5** receiver and the gate running in **Wi-Fi hotspot mode** (moves the AP to Wi-Fi channel 1).

**Never map the ELRS race trigger to your arm switch.** Map ExpressLRS **DVR Rec** to a dedicated spare toggle or momentary switch so arming a quad never starts or stops a heat accidentally.

1. Switch on **Enable ELRS backpack**, enter your ExpressLRS **Binding phrase** (1–63 chars; hashed on the gate into your UID and never stored in plaintext), and leave **Start and stop races from the radio** ticked.
2. Click **Save and restart** (the gate reboots in 2 seconds).
3. Test safely with no live heat: flip your mapped **DVR Rec** switch and confirm incoming switch frames increment under Radio control (ELRS) status. Use **Swap the Start and Stop positions** if the switch direction is inverted, or disable the backpack and tick **Forget pairing** to clear the UID.

## LEDs & gate control
 ![LEDs & gate control](../../images/docs/firmware/config-led.webp)

*LEDs & gate control: configure onboard strip length, preset animation and remote controller triggers.*

**Strip length vs network controllers:** **Number of LEDs** (`1–64`) sets the physical WS2812 LED count wired to this gate's data pin. Separate network gate LED controllers (up to 10) are registered under **Connections → LED controllers**.

- **Device LEDs (Gate EEPROM, instant apply):** 10 presets (`Off`, `Solid Colour`, `Rainbow Wave`, `Color Fade` default, `Fire`, `Ocean`, `Police`, `Strobe`, `Comet`, `Pilot Colour`), preset colours, **Animation Speed** (`1–20`, default `5`), **LED Brightness** (`0–255`, default `120`), **Number of LEDs** (`1–64`), and **Manual LED Control** (blocks race events from overriding the strip).

 | Setting | Gate onboard/strip LEDs | Browser (localStorage) | Remote HTTP LED controllers |
| --- | --- | --- | --- |
| Manual LED Control | Locks strip to selected preset | Not affected | Not affected |
| Light gates on race events | Always follows gate events unless Manual override is on | Not affected | Master switch enabling Start, Stop, Lap, and Leader Colour webhooks |
| Per-controller event chips | Not affected | Not affected | Selects which events (Race start, Race stop, Every lap, Leader colour) fire for each IP |
| Leader colour rule | Updates when Leader colour fires | Stored per browser (Off, Most laps, Fastest lap, Fastest 3, Most recent, Fastest average) | Sends POST /RaceColor?color=RRGGBB when enabled |
