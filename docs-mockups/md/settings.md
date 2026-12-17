# Settings reference

Navigate the four Configuration groups and understand where each setting is stored.

## Where settings live

Open **Configuration** from the top navigation bar. Settings are organised into four sidebar groups: **Race setup**, **Device**, **Interface**, and **Maintenance**. Some inner panels appear only when relevant to your board or receiver (for example, Ethernet appears only on the Waveshare S3-ETH, Novacore Signal Filtering appears only in Novacore mode, and C5 panels appear only in ESP32-C5 mode).

 | Scope | How it saves | How to verify |
| --- | --- | --- |
| Gate device (EEPROM) | Auto-saves after ~1 s or on Save Configuration; persists across reboots for every connected device | Reboot the gate and confirm the value stays set |
| Gate ELRS (NVS) | Saved separately on Save and restart inside Radio control (ELRS); not included in Config Backup | Reconnect after reboot and check status under Radio control (ELRS) |
| Browser only (localStorage) | Stored locally in the current browser (language, browser beep style, Race Notes toggle, History filters, Event Director layout, custom theme colours in themeCustomColors) | Change a browser preference on a laptop and open the same gate on a phone: the phone keeps its own setting |
| Event draft / live race | Event Mode Node Editor edits stay in a local draft until you click Apply; live C5 edits during a race apply immediately in RAM and save to flash at Stop | Confirm the Draft badge clears after Apply, or verify thresholds after Stop |

## Configuration groups
 ![The Configuration sidebar groups every gate and browser setting into Race setup, Device, Interface and Maintenance](../../images/docs/firmware/config-sidebar.webp)

*The Configuration sidebar groups every gate and browser setting into Race setup, Device, Interface and Maintenance.*

### [Race setup](settings-race.md)

Lap and heat limits, pilots and channels, IMD6 presets, audio summary and saved tracks.

- Race & timing
- Pilot & channel
- Audio & announcer
- Tracks

### [Device settings](settings-device.md)

Receiver selection, Novacore filtering, battery monitoring safety, connections, ELRS and LEDs.

- Receiver & battery
- Connections
- Radio control (ELRS)
- LEDs & gate control

### [Interface settings](settings-interface.md)

Event and Practice workflow toggles, all four Event Director layouts, themes and OBS overlays.

- User Interface
- Streaming & overlays

### [Maintenance settings](settings-maintenance.md)

Receiver Tuning waterfall, firmware updates, backup coverage and Diagnostics.

- Receiver Tuning
- Firmware & backup
- Diagnostics
