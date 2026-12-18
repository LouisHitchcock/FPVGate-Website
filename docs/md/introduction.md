# What is FPVGate?

How FPVGate times laps from your 5.8 GHz VTX signal, and whether to take the prebuilt or DIY path.

FPVGate times laps from the 5.8 GHz video signal your quad already sends. The first crossing starts your lap. The next crossing gives you a time.

Each pass creates a peak in received signal strength (RSSI) from your quad's video transmitter (VTX). FPVGate watches that signal, marks each peak cleanly, and serves the live timing interface in any web browser over Wi-Fi, USB, or Ethernet.

## Choose your path

### Already have a prebuilt gate?

**FPVGate C5MK AIO** (up to 8 pilots) and **FPVGate Novacore AIO** (1 pilot) ship assembled with firmware and a microSD card installed.

1. Plug a USB-C data cable into the S3 timer port and [connect to the gate](networking.md) (`http://192.168.7.1` over USB on Windows/Linux, or join `FPVGate_XXXX` and open `http://192.168.4.1`).
2. Check receiver health in [Configuration → Diagnostics](settings.md).
3. Set your pilot name and VTX channel (for example, **Alex** on **R1 5658 MHz**), then [calibrate](calibration.md).
4. Fly two passes through the gate: the first records Gate 1, and the second records Lap 1.

[Identify your official hardware →](official-hardware.md)

### Building your own gate (DIY)?

Wire a supported ESP32-S3 host board to an SPI-modded RX5808 (1 pilot) or an ESP32-C5 running C5MK (up to 8 pilots).

1. Choose a board and receiver in the [wiring configurator](wiring.md).
2. Wire the receiver, optional microSD card (4–32 GB, FAT32), buzzer, and WS2812 LEDs.
3. [Prepare the microSD card](sdcard.md) with voice packs.
4. [Install matching S3 firmware](flashing.md) (and C5MK firmware if using an ESP32-C5).
5. [Connect to the gate](networking.md), set your channel, and [calibrate](calibration.md).

[Open the wiring configurator →](wiring.md)

## What you need before starting

- **A 5.8 GHz video signal:** an analogue or compatible 5.8 GHz digital VTX on a fixed channel (single-pilot RX5808/Novacore covers 5645–5945 MHz; ESP32-C5 covers 5180–5917 MHz).
- **A phone, tablet, or laptop with a modern browser:** Chrome, Edge, Safari, or Firefox to view the gate interface. Desktop Chrome or Edge is required only for the USB web flasher.
- **5 V power and a USB-C data cable:** power the gate from a USB power bank, laptop, or regulated 5 V supply. Use a data-capable cable when connecting over USB or flashing firmware.

## What a working first lap looks like
 ![Live Race screen on a C5MK AIO](../../images/docs/firmware/race-live.webp)

*Live Race screen on a C5MK AIO: each pilot row updates with Gate 1, completed laps and per-lap deltas.*

To confirm your setup end to end, set pilot **Alex** to channel **R1 (5658 MHz)** in **Configuration → Pilot & channel**, verify the RSSI bar rises when the powered quad approaches the gate, run calibration, and press **Start** on the **Race** tab. Passing the gate at `2.0 s` logs **Gate 1**; passing again at `12.2 s` logs **Lap 1 (10.2 s)**.
