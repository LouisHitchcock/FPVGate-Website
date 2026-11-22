# Remote maintenance handoff, 22 November 2026

This branch starts from the latest published website source, including the interactive 1.9.0 C5MK quick start and distributor stock-order support.

- The C5MK AIO's standard C5 image uses TX GPIO11 and RX GPIO12. Keep that profile distinct from the legacy XIAO firmware when maintaining flasher entries and wiring documentation.
- The UART bench branches include temporary diagnostic images and an observed single-wire board repair. Keep public flasher manifests and release links pointing at the published images while the repair is being qualified.
- The single-wire AIO repair has a continuously observed clean segment of 6 h 16 min. The eight-hour window included a USB outage and a timer counter reset. See the firmware handoff for the measured result and the PCB follow-up.

[FPVGate bench handoff](https://github.com/LouisHitchcock/FPVGate/blob/work/remote-handoff-20261122/docs/C5_UART_BENCH_HANDOFF.md) · [C5MK bench handoff](https://github.com/LouisHitchcock/FPVGateC5MK/blob/work/remote-handoff-20261122/docs/C5_UART_BENCH_HANDOFF.md)
