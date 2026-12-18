# Networking

Connect over Wi-Fi hotspot (192.168.4.1), USB (192.168.7.1), router Wi-Fi or Waveshare Ethernet (192.168.8.1).

FPVGate serves its web interface locally with no cloud account or internet connection required at the track. Choose the connection method that suits your device.
 ![Four ways to connect to FPVGate: Wi-Fi hotspot at 192.168.4.1, USB-C RNDIS at 192.168.7.1, router Wi-Fi DHCP, and Waveshare Ethernet with 192.168.8.1 fallback](../wiring/diagrams/networking-topology.svg)

*Four supported connection paths, their local addresses, and what proves each link is ready.*

## Connection methods at a glance

 | Method | Network / credentials | Gate URL | Supported boards |
| --- | --- | --- | --- |
| Wi-Fi hotspot | SSID: FPVGate_XXXXPassword: fpvgate1 | http://192.168.4.1 | All boards |
| USB-C networking | Windows or Linux (native S3 USB port) | http://192.168.7.1 | Six shipping boards (not macOS; not XIAOS3Plus or LilyGO) |
| Your Wi-Fi router | Configured under Connections → Wi-Fi | Assigned router IP or http://fpvgate.local | All boards |
| Wired Ethernet | DHCP, Static IP, or direct cable (192.168.8.2/24) | Assigned IP or http://192.168.8.1 fallback | Waveshare ESP32-S3-ETH |

## Wi-Fi hotspot (phones, tablets, and macOS)

1. Power the gate and wait about 5 seconds for the `FPVGate_XXXX` network to appear.
2. Connect with password `fpvgate1`.
3. **Stay connected without internet:** when iOS or Android warns that the Wi-Fi network has no internet access, tap **Keep Wi-Fi Connection** / **Stay connected**. If the phone switches back to mobile data, the gate address will not load.
4. Open `http://192.168.4.1` in your browser.

## Over USB (Windows and Linux)

Plug a USB data cable into the ESP32-S3's native USB-C port and open `http://192.168.7.1`. Wi-Fi continues to work at the same time.

- **What to look for on Windows:** a new *Remote NDIS based Internet Sharing Device* network adapter appears alongside the USB Serial COM port, receiving host address `192.168.7.2`.
- **If only a COM port appears:** confirm you used the S3 native USB socket (not the C5 socket or a UART bridge), unplug and replug USB power if you just finished flashing, or confirm your board is one of the six shipping targets that enable USB networking.
- **macOS note:** Apple removed RNDIS driver support from macOS; connect over Wi-Fi hotspot or router Wi-Fi on a Mac.
- **Waveshare S3-ETH exclusion:** USB networking pauses while an Ethernet cable has active link. Disconnect the Ethernet cable before connecting over USB if you need `192.168.7.1`.

## Joining your Wi-Fi router
 ![Configuration -> Connections](../../images/docs/firmware/config-wifi.webp)

*Configuration -> Connections: Wi-Fi credentials, Gate Name, linked timers and LED controllers on one screen.*

Open **Configuration → Connections → Wi-Fi network**, enter your SSID and password, and click **Apply WiFi Settings**. The gate reboots to join your router.

Once joined, open `http://fpvgate.local` or **the IP address your router assigned to the gate** (find the gate in your router's connected devices list; do not enter your router's own admin IP). If the credentials are wrong or the router is out of range at a field, the gate falls back to its own `FPVGate_XXXX` hotspot automatically so you can reconnect at `http://192.168.4.1`.

## Wired Ethernet (Waveshare ESP32-S3-ETH)

Configure Ethernet under **Configuration → Connections → Ethernet (Wired LAN)**:

- **DHCP (default):** the gate requests an IP from your router. If no DHCP server responds within **DHCP Fallback Timeout** (default `45 s`, range `5–120 s`), the gate assigns itself `192.168.8.1` / `255.255.255.0`.
- **Use Static IP:** applies your Static/Fallback IP, subnet mask, optional gateway, and DNS immediately on link-up without waiting for DHCP.
- **Direct Ethernet cable to a laptop:** assign your laptop's Ethernet adapter manually to IP `192.168.8.2`, subnet mask `255.255.255.0`, gateway blank, then open `http://192.168.8.1`.

  - **Windows:** Settings → Network & Internet → Ethernet → IP assignment → Edit → Manual (IPv4). Remember to switch back to **Automatic (DHCP)** after racing so normal wired networks work again.
  - **macOS:** System Settings → Network → Ethernet → Details → TCP/IP → Configure IPv4 Manually. Switch back to **Using DHCP** afterwards.
  - **Linux:** replace `<iface>` (for example `eth0` or `enp3s0`) with your actual adapter from `ip link`: `sudo ip addr add 192.168.8.2/24 dev <iface>` (remove later with `sudo ip addr del 192.168.8.2/24 dev <iface>`).

- **Locked out by a wrong Static IP?** Disconnect the Ethernet cable, then connect the S3 USB cable (`http://192.168.7.1`) or join the Wi-Fi hotspot (`http://192.168.4.1`) to correct it.

When running several gates on one network, set a distinct **Gate Name** (up to 23 characters) under **Configuration → Connections → Gate identity**.
