# Wiring & 3D printed parts

Interactive board wiring configurator with verified pin maps, battery divider sizing and printable enclosures.

## Board wiring configurator

Choose your build type, S3 host board, and receiver below to view only the pins, firmware target, and safety notes for that combination. The URL updates automatically so you can bookmark or share your exact selection.

### Supported S3 host boards (v1.9.1)

Prebuilt release targets ship in the Web Flasher with USB networking (`http://192.168.7.1` on Windows and Linux). Two additional community targets are maintained in source and must be built with PlatformIO.

 | Board (PlatformIO env) | Tier & USB net | C5 UART (S3 TX / RX) | RX5808 (RSSI / DATA / SEL / CLK) | microSD (CS / SCK / MOSI / MISO) | Buzzer / WS2812 / VBAT |
| --- | --- | --- | --- | --- | --- |
| Seeed XIAO ESP32S3 (SeeedXIAOESP32S3) | Shipping · USB net | D3 (4) / D4 (5) | D2 (3) / D4 (5) / D5 (6) / D3 (4) | D1 (2) / D8 (7) / D9 (8) / D10 (9) | D6 (43) / D7 (44) / D0 (1, divider req.) |
| ESP32-S3 DevKitC-1 N8 (ESP32S3) | Shipping · USB net · N8 no-PSRAM only | GPIO43 / GPIO44 | 4 / 10 / 11 / 12 | 39 / 36 / 35 / 37 | 6 / 5 / 1 (divider req.) |
| Waveshare ESP32-S3-ETH (WaveshareS3ETH) | Shipping · 16 MB · W5500 ETH + USB net | GPIO43 (Hdr 21) / GPIO44 (Hdr 22) | 1 (25) / 15 (29) / 16 (32) / 17 (34) | Onboard: 4 / 7 / 6 / 5 | 18 (31) / 21 (35) / 2 (custom build only) |
| FPVGate C5MK AIO (FPVGateC5MKAIO) | Official prebuilt · USB net | Onboard D3 (4) / D4 (5) | Not fitted (C5-only) | Onboard: 2 / 7 / 8 / 9 | Onboard 43 / 44 (3 LEDs) / No VBAT UI |
| FPVGate Novacore AIO (FPVGateAIO) | Official prebuilt · USB net | Onboard D3 (4) / D4 (5) | Onboard Novacore | Onboard: 2 / 7 / 8 / 9 | Onboard 43 / 44 (3 LEDs) / No VBAT UI |
| XIAO ESP32S3 Plus (XIAOS3Plus) | Community (build from source) · No USB net | D3 (4) / D4 (5) | D2 (3) / D4 (5) / D5 (6) / D3 (4) | D1 (2) / D8 (7) / D9 (8) / D10 (9) | D6 (43) / D7 (44) / D0 (1, divider req.) |
| LilyGO T-Energy S3 (LilyGOTEnergyS3) | Community (build from source) · No USB net | GPIO43 / GPIO44 | 4 / 10 / 11 / 12 | 39 / 36 / 35 / 37 (PSRAM pin caveat) | 5 / 48 / 3 (onboard 1S 18650 divider) |

### ESP32-C5 receiver variants (C5MK v1.3.1)

Always cross TX to RX and RX to TX (3.3 V logic, 921600 baud 8N1). Power the C5 board from **5 V / VUSB** and share **GND** with the S3. Never power an ESP32-C5 from the S3's 3V3 pin.

 | C5 receiver board | Image / env | C5 RX (← S3 TX) | C5 TX (→ S3 RX) | v1.3.1 hardware status |
| --- | --- | --- | --- | --- |
| FPVGate C5MK AIO | c5mkaio | D7 (GPIO12) | D6 (GPIO11) | Hardware-qualified |
| Waveshare ESP32-C5-Zero (default) | c5zero | GPIO4 | GPIO5 | Hardware-qualified (with Waveshare S3-ETH) |
| Seeed XIAO ESP32-C5 (DIY) | xiaoc5 | D4 (GPIO23) | D5 (GPIO24) | Built and verified; not bench-tested in v1.3.1 acceptance |
| Waveshare ESP32-C5-Zero (UART1 alt) | c5zero1112 (c5zero_gpio11_12) | GPIO12 | GPIO11 | Explicitly unqualified on hardware |

### Battery voltage divider safety

Bare DIY boards do not include a voltage divider. The firmware default divider ratio (`2.0`) corresponds to a 2:1 divider, which is safe for **1S (4.2 V) only**. Putting a 2:1 divider on a 2S–6S LiPo applies more than 3.3 V to the ESP32-S3 ADC input and can permanently damage the board.

Wire `Battery+ → R1 → [ADC pin] → R2 → GND` and set **Voltage Divider Ratio** to `(R1 + R2) / R2`. Changing the ratio in software scales the displayed reading only; it does not limit pin voltage. Always verify the divided voltage with a multimeter before connecting the wire to the S3.

 | Pack | Full charge | R1 (to Bat+) | R2 (to GND) | Firmware ratio | Max ADC pin voltage |
| --- | --- | --- | --- | --- | --- |
| 1S LiPo / 18650 | 4.2 V | 10 kΩ | 10 kΩ | 2.0 (default) | 2.10 V |
| 2S LiPo | 8.4 V | 22 kΩ | 10 kΩ | 3.2 | 2.63 V |
| 3S LiPo | 12.6 V | 33 kΩ | 10 kΩ | 4.3 | 2.93 V |
| 4S LiPo | 16.8 V | 47 kΩ | 10 kΩ | 5.7 | 2.95 V |
| 6S LiPo | 25.2 V | 100 kΩ | 10 kΩ | 11.0 | 2.29 V |

**Logic levels and buzzer type:** All GPIO signals are 3.3 V. Stock v1.9.1 firmware drives the buzzer pin with a 2.7 kHz PWM tone (`BUZZER_PASSIVE=1`) for passive piezo buzzers; if you fit a DC active buzzer, compile from source with `-DBUZZER_PASSIVE=0`.

## 3D printed enclosures

**Printable STL cases with an in-browser 3D viewer.** Print in PETG for outdoor heat resistance (0.2 mm layer height, 20–30% infill, 3 perimeters). Check that the USB-C socket, microSD slot, and SMA antenna bulkhead clearances match your board revision before final assembly.
 [Browse 3D Print Files](../../print-files.html)
