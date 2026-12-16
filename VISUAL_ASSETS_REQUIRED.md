# Physical Photographs Required for FPVGate v1.9.1 Documentation

The embedded UI screenshots and technical SVG diagrams are already captured and
wired into the documentation portal. The items below require a physical camera
because they show hardware boards, sockets, revision markings and 3D-printed
enclosures.

Save final images in `images/docs/hardware/` (provide both `.png` or high-quality
`.jpg` source plus `.webp` where noted). Shoot on a plain neutral mat under
diffuse daylight or softbox lighting with zero harsh specular glare on PCB silk
screen.

---

## 1. Official Hardware Comparison (Top-Down, Same Scale)

Used on `official-hardware.html` and the Hub hardware chooser. Shoot both boards
from directly overhead at the exact same camera distance (or include a metric
scale bar off-frame to crop consistently) so their relative size is clear.

| Filename | Subject | Required details visible | Orientation & framing |
| --- | --- | --- | --- |
| `c5mk-aio-top.jpg` | **FPVGate C5MK AIO** (top face) | Both USB-C ports clearly separated (**ESP32-S3 host** vs **ESP32-C5 receiver**), microSD slot, SMA/antenna connector, status LEDs, board revision silkscreen | Square-on top-down, landscape `16:10` or `4:3`, minimum `1600 px` wide |
| `c5mk-aio-ports.jpg` | **FPVGate C5MK AIO** (edge / port close-up) | Side angle showing which USB-C port is S3 and which is C5, plus microSD card orientation (contacts side clearly visible) | `3:2` landscape, minimum `1600 px` wide |
| `novacore-aio-top.jpg` | **FPVGate Novacore AIO** (top face) | Single ESP32-S3 USB-C port, microSD slot, SMA connector, onboard LEDs, revision markings | Same camera distance as `c5mk-aio-top.jpg`, minimum `1600 px` wide |

---

## 2. Square-On DIY Board Reference Photos (for Wiring Overlays)

Used on `wiring.html` so pinout callouts and wire overlays can be aligned cleanly
to real board silkscreen labels without parallax distortion. Use a telephoto
lens (50 mm+ equivalent) directly perpendicular to each board.

| Filename | Board | Required silkscreen / pads legible |
| --- | --- | --- |
| `diy-xiao-esp32s3.jpg` | Seeed Studio XIAO ESP32S3 | `D0` through `D10`, `5V`, `GND`, `3V3`, `BOOT` and `RESET` buttons, USB-C socket |
| `diy-devkitc1-n8.jpg` | ESP32-S3 DevKitC-1 N8 (no-PSRAM) | Left and right GPIO header markings (`GPIO1`, `4`, `5`, `6`, `10`, `11`, `12`, `35`–`39`, `43`, `44`), **USB** vs **UART** port labels |
| `diy-waveshare-s3-eth.jpg` | Waveshare ESP32-S3-ETH | RJ45 Ethernet socket, USB-C socket, onboard microSD slot, header pin numbers (`Hdr 21, 22, 25, 26, 29, 31, 32, 34`) |
| `diy-rx5808-spi-mod.jpg` | RX5808 receiver module (shield removed or close-up) | The SPI modification resistor pad clearly visible so builders can verify removal before soldering |
| `diy-c5-receivers.jpg` | ESP32-C5 receivers (`c5mkaio`, `c5zero`, `xiaoc5`) | Side-by-side or individual top-down shots with UART TX/RX pin labels (`GPIO4/5`, `GPIO11/12`, `GPIO23/24`) legible |

---

## 3. Exploded 3D-Printed Enclosure Photo

Used on `wiring.html#print-files`.

| Filename | Subject | Required details visible |
| --- | --- | --- |
| `enclosure-exploded.jpg` | Current supported 3D-printed case (exploded layout) | Base shell, lid, PCB positioned between them, M2/M3 fasteners beside the bosses, plus clear view of the faces that expose the USB-C port(s), microSD slot and antenna bulkhead |

Include a short caption note with the board revision, required screw sizes
(for example M2.5 x 6 mm) and recommended filament / clearance notes so the
wiring page can print them beside the STL download link.

---

## 4. Optional Windows Device Manager Crop

Used on `networking.html` and `troubleshooting.html` to show Windows users the
difference between the USB network adapter and the USB serial COM port:

- `windows-rndis-and-com.png` (`1200 px` wide): Windows Device Manager with
  **Network adapters -> Remote NDIS Compatible Device** (or USB Ethernet/RNDIS
  Gadget) AND **Ports (COM & LPT) -> USB Serial Device (COMx)** expanded
  simultaneously for a connected `v1.9.1` board.
