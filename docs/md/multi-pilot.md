# Multi-pilot & multi-timer

Choose between one 8-pilot C5MK gate and linked RX5808/Novacore timers on a shared LAN.

## Multi-pilot & multi-timer

FPVGate supports multi-pilot racing in two distinct architectures. Choose the one that matches your hardware:
 ![Comparison between one C5MK gate timing up to 8 pilots simultaneously versus linked single-pilot RX5808 or Novacore gates over a shared Wi-Fi network](../wiring/diagrams/multi-pilot-decision.svg)

*Left: one C5MK gate times up to 8 pilots on a single board. Right: multiple single-pilot gates coordinate over LAN using Master/Slave linked timers.*

### Option 1: One C5MK multi-pilot gate (up to 8 pilots)
 ![One C5MK AIO timing multiple pilots simultaneously on spaced channels, with individual lap tables and standings](../../images/docs/firmware/race-finished.webp)

*One C5MK AIO timing multiple pilots simultaneously on spaced channels, with individual lap tables and standings.*

An ESP32-C5 running C5MK scans every active pilot channel continuously and streams timestamped RSSI over UART to the ESP32-S3 timer. Keep the three sample rates distinct when troubleshooting or integrating: the C5 scans RF internally over UART, the web UI displays telemetry at **10 Hz** (and SSE `/api/v1/events` at 30 Hz), and the Timing API v1 WebSocket streams sampled RSSI at `0`, `50`, or `100 Hz`.

If you are building a DIY C5 receiver, use the [wiring configurator](wiring.md) for your exact S3 and C5 board pins rather than copying generic pin tables.

1. **Assign pilots and distinct channels:** open **Configuration → Pilot & channel**. Pick a clean preset such as **4P Spaced** (`R1, R3, R6, R8`) or **IMD6** (6 pilots), enter pilot names (for example `Alex, Sam, Maya, Owen`), and switch **Race** on for each participating slot.
2. **Test for cross-talk:** open **Configuration → Receiver Tuning** and power one quad at a time. Confirm only that pilot's bar climbs strongly while empty channels stay near the noise floor.
3. **Verify C5 link health:** open **Configuration → Diagnostics → Run C5 Checks** and confirm the receiver is online, reports `hearsS3: true`, and runs paired version `1.3.1`.
4. **Calibrate each pilot:** run **Calibration → Auto-calibrate** with three passes per pilot.

[C5 Radio Overview](../../c5.html) [Flash C5 Radio](../../c5.html#flasher)

## Option 2: Linked timers (RX5808 and Novacore gates)

Up to six single-pilot gates (one **Master** plus up to five **Slaves**) can race together on the same Wi-Fi network. C5MK gates already time up to 8 pilots on one board and do not use Master/Slave sync.

1. **Put every gate on the same Wi-Fi network:** configure your router SSID and password under **Configuration → Connections → Wi-Fi network** on each gate, and note each gate's assigned IP address (for example, Master on `192.168.0.110`, Slave 1 on `192.168.0.111`, Slave 2 on `192.168.0.112`).
2. **Set roles:** on the controlling gate, open **Configuration → Connections → Linked timers**, set its role to **Master**, and add each peer gate's IP address. On each peer gate, set its role to **Slave** (which disables local Start/Stop/Add Lap buttons so only the Master controls the heat). Use **Personal** to return a gate to solo use.
3. **Verify before racing:** click **Test All Connections** on the Master. Every Slave should respond healthy before you start a heat.
4. **Run the heat:** press **Start** on the Master. Start and Stop commands fan out to every Slave, and Slaves return their pilots' laps to the Master's Race screen and Race History.
5. **If a Slave drops off Wi-Fi mid-heat:** the Master continues timing all connected gates, while the dropped Slave's laps stop arriving on the Master. Check Wi-Fi signal strength or power on the dropped Slave and re-run **Test All Connections** before the next heat.
