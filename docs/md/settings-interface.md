# Interface settings

Event and Practice workflow toggles, all four Event Director layouts, themes and OBS overlays.

## User Interface
 ![User Interface](../../images/docs/firmware/config-ui.webp)

*User Interface: Event and Practice workflow switches, Event Director experience picker and themes.*

- **Race workflow (Gate EEPROM):** toggle **Event Mode** (shows the top-level **Event** tab for club heats on ESP32-C5) and **Practice Mode** (instant start, no countdown or limits, rolling 63-lap buffer, optional save). Switching modes while a heat is active does not abort the running heat; wait until Stop before changing workflow modes for the next session.
- **Event Director experience (Browser `localStorage`):** choose **Guided** (4-step setup wizard and checklist), **Club** (compact dashboard without wizard prompts), **Node Editor** (visual multi-stage canvas), or **Custom** (activates automatically if you change *Layout* between `Auto`, `Schedule dashboard`, `One race at a time`, and `Full page (classic)`, or toggle any of the 8 feature checkboxes). Changing the layout keeps the gate's stored event intact.
- **Appearance & language:** **Language** (`en`, `fr`, `es`, `de`, `zh-CN` – browser `localStorage`; also sets Web Speech language), **Theme** (23 built-in themes + `custom`; theme name saves to gate EEPROM while custom colour hex values stay in browser `localStorage`).
- **Display toggles (Browser `localStorage`):** **Race Notes Button** (default on), **Open Race Notes on Race End** (default off), Race History **Advanced Filters** (default off), and Race Analysis **Consistency** / **Lap Times** charts (both default on).

## Streaming & overlays
 ![Streaming & overlays](../../images/docs/firmware/config-osd.webp)

*Streaming & overlays: copy local OBS Browser Source URLs for Horizontal, Vertical and Handcam overlays.*

Add any URL below as an **OBS Studio Browser Source** on the same network as the gate. Replace `<gate-ip>` with your gate address (for example `192.168.7.1` or `192.168.0.225`).

 | Overlay | Preferred URL | Canvas size | Notes & query parameters |
| --- | --- | --- | --- |
| Horizontal OSD | http://<gate-ip>/osd.html | 1920 × 1080 | 16:9 transparent corner telemetry overlay |
| Vertical OSD | http://<gate-ip>/vert-osd.html (alias /vert-OSD) | 1080 × 1440 | Portrait transparent overlay (HTML/CSS canvas is fixed 1080 × 1440; prefer /vert-osd.html) |
| Handcam Overlay | http://<gate-ip>/handcamOverlay | 800 × 800 default (or preset) | Add ?layout=1920x1080, 1080x1920, or 960x1080; optional &rssi=1, &sim=1 (demo loop), &fps=30, &goal=8 |

**Blank OBS source check:** open the exact overlay URL in a normal web browser on the OBS computer first. If it fails to load there, fix network reachability to `<gate-ip>` before adjusting OBS source settings.
