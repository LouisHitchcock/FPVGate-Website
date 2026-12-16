# XIAO ESP32S3 host + ESP32-C5 receiver (C5MK 1.3.0)

![XIAO ESP32S3 host + ESP32-C5 receiver wiring (c5mkaio vs xiaoc5)](diagrams/xiao-s3-c5mk.svg)

| | |
| --- | --- |
For **DIY XIAO ESP32S3 + ESP32-C5** builds only. Prebuilt **FPVGate C5MK AIO** gates are factory-wired internally and require no soldering.

## S3 host pins (XIAO S3 family)

| Signal | XIAO label | GPIO |
| --- | --- | --- |
| S3 TX → C5 RX | D3 | GPIO4 |
| S3 RX ← C5 TX | D4 | GPIO5 |

DevKitC-1 and Waveshare S3-ETH hosts use GPIO43 (TX) and GPIO44 (RX) instead.

## C5 receiver pins by C5MK image

| C5 board | C5MK image | C5 RX ← S3 TX | C5 TX → S3 RX |
| --- | --- | --- | --- |
| FPVGate C5MK AIO (production) | **c5mkaio** | D7 / GPIO12 | D6 / GPIO11 |
| Seeed XIAO ESP32-C5 (DIY, early C5MK AIOs) | **xiaoc5** (legacy) | D4 / GPIO23 | D5 / GPIO24 |
| Waveshare ESP32-C5-Zero | c5zero | GPIO4 | GPIO5 |

## Notes

- **c5mkaio** routes the link to the XIAO C5's D6/D7 on UART1, so that C5 has no UART0 console; its native USB still works.
- D-labels are board-local: XIAO S3 D4 is GPIO5, XIAO C5 D4 is GPIO23. Always cross TX to RX.
- Power the C5 from 5 V / VUSB, never the S3's 3V3 pin, and share ground.
- On a XIAO S3 the C5 link reuses the RX5808 CLOCK/DATA pins: wire one receiver or the other.
- The gate refuses a C5 update built for a different board; **Diagnostics > Run C5 Checks** shows the version and board the receiver reports, e.g. `1.3.0 (c5mkaio)`.
- microSD: up to 32 GB, formatted FAT32.

Full guide: [C5 multi-pilot](https://github.com/LouisHitchcock/FPVGate/blob/main/docs/C5_MULTI_PILOT.md) · [C5 radio page](https://fpvgate.xyz/c5.html)
