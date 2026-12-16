# Official hardware

Compare C5MK AIO and Novacore AIO, identify ports, and record your first timed lap.

Official FPVGate boards ship assembled with firmware and a microSD card installed. You do not need to solder or read the DIY pin tables to get your first timed lap.

## Compare official models

 | Model | Pilots per gate | Receiver in Configuration | First connection | Calibration guide |
| --- | --- | --- | --- | --- |
| FPVGate C5MK AIO | Up to 8 simultaneously | ESP32-C5 Multi-Pilot (fixed) | S3 timer USB-C (192.168.7.1) or Wi-Fi hotspot (192.168.4.1) | ESP32-C5 calibration |
| FPVGate Novacore AIO | 1 pilot (linkable on LAN) | Novacore | USB-C (192.168.7.1) or Wi-Fi hotspot (192.168.4.1) | RX5808 & Novacore calibration |

## Ports and board layout

- **FPVGate C5MK AIO:** has two USB-C sockets, one on the ESP32-S3 timer board and one on the ESP32-C5 receiver board. Plug your USB cable into the **S3 timer USB-C port** for normal use, USB networking (`http://192.168.7.1`), and S3 updates. The C5 receiver USB-C port is only needed for standalone USB RotorHazard mode or direct C5 recovery.
- **FPVGate Novacore AIO:** has a single S3 USB-C port for power, USB networking, and updates, plus an onboard microSD slot, passive piezo buzzer, and 3 onboard WS2812 status LEDs.
- **Battery monitoring:** stock `FPVGateC5MKAIO` and `FPVGateAIO` builds do not compile the battery monitor UI.

## From unboxing to your first timed lap
 ![Single-pilot Race view on a Novacore AIO showing pilot Alex on R1 ready for the first crossing](../../images/docs/firmware/novacore-race.webp)

*Single-pilot Race view on a Novacore AIO showing pilot Alex on R1 ready for the first crossing.*

1. **Power and connect:** plug a USB-C data cable into the S3 port on Windows or Linux and open `http://192.168.7.1`, or power the gate from any 5 V USB supply, join the `FPVGate_XXXX` Wi-Fi network (password `fpvgate1`), and open `http://192.168.4.1`.
2. **Check receiver health:** open **Configuration → Diagnostics**. On a C5MK AIO, click **Run C5 Checks** and confirm the receiver reports board `c5mkaio`, version `1.3.1`, and two-way communication passing. On a Novacore AIO, confirm **Configuration → Receiver & battery** shows **Novacore**.
3. **Choose your channel:** open **Configuration → Pilot & channel**, enter your pilot name (for example `Alex`), select your VTX channel (for example `R1 5658 MHz`), and confirm **Race** is switched on (C5MK AIO).
4. **Calibrate thresholds:** open the **Calibration** tab, power your quad on that channel, confirm the live RSSI trace climbs when you move the quad near the gate, and complete the three-pass calibration wizard.
5. **Record your first lap:** open the **Race** tab, press **Start**, and fly through the gate twice. Confirm **Gate 1** appears on the first pass and **Lap 1** appears on the second pass.

## Updating or recovering an official board

When a new release is available, update from **Configuration → Firmware & backup → Install Update**. If you need to reflash over USB using the [web flasher](../../flasher.html), choose the exact target for your hardware:

 | Model | Web flasher board name | PlatformIO env | C5 receiver image |
| --- | --- | --- | --- |
| FPVGate C5MK AIO | FPVGate C5MK AIO (XIAO ESP32S3 + XIAO ESP32C5, 8MB) | FPVGateC5MKAIO | c5mkaio (update via gate UI) |
| FPVGate Novacore AIO | FPVGate AIO V3 (XIAO ESP32S3, 8MB) | FPVGateAIO | Not applicable |

[View official hardware in the shop](../../shop.html) · [Next: Networking](networking.md)
