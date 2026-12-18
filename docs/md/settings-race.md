# Race setup

Lap and heat limits, pilots and channels, IMD6 presets, audio summary and saved tracks.

## Race & timing
 ![Race & timing](../../images/docs/firmware/config-general.webp)

*Race & timing: set lap count, heat time limit, minimum lap time and start countdown.*

Controls race duration limits, minimum lap protection, and start countdown behaviour. All four settings save to gate EEPROM.

 | On-screen label | Range / options | Default | Behaviour and notes |
| --- | --- | --- | --- |
| Number of Laps | 0–50 (step 1) | 0 (Infinite) | Target counted laps before automatic stop. Gate 1 does not count towards this target. Ignored in Practice Mode. (Event Mode Race Format nodes allow 0–63.) |
| Maximum Heat Time | 0–1800 s (30 s steps) | 0 (Unlimited) | Hard time cap for timed heats. When both Number of Laps and Maximum Heat Time are non-zero, whichever limit is reached first stops the race. Ignored in Practice Mode. |
| Minimum Lap Time | 1.0–20.0 s (step 0.5 s) | 2.0 s | Rejects re-triggers right after a crossing. Start near 70% of your fastest lap. (Live C5 Calibration and Visual Marshal allow 0.1 s steps; firmware clamps to 0.1–20.0 s.) |
| Race Countdown | 10 Second Countdown, Less than 5 | 10 Second Countdown | 10 Second Countdown shows a 10–1–GO countdown (~10.6 s on C5); Less than 5 adds a random 1–5 s launch delay after arming callout. Skipped in Practice Mode. |

**Zero limits vs Practice Mode:** Setting both Number of Laps and Maximum Heat Time to `0` runs a normal manual-stop race with a countdown and auto-saves to Race History on Stop. Enabling **Practice Mode** skips the countdown, uses a rolling 63-lap display window, and asks before saving.

## Pilot & channel
 ![Pilot & channel](../../images/docs/firmware/config-pilot.webp)

*Pilot & channel: assign pilot names, phonetic pronunciations, clean channels and Race toggles.*

Controls depend on the receiver selected under **Device → Receiver & battery**.

### RX5808 and Novacore (single-pilot)

- **System, Band, and Channel:** pick Analogue, HDZero, Walksnail, or DJI band tables and channels (default **RaceBand R1, 5658 MHz**). Syncs with the Calibration tab and tunes the receiver on save.
- **Pilot Name** (max 20 chars), **Pilot Callsign** (max 10 chars, shown on OSD and history), **Phonetic Name** (max 30 chars, used by speech synthesis so names like "Louis" can be pronounced "Louie"), and **Pilot Color** (15 presets, used for charts, race table, and LED preset 9).

### ESP32-C5 Multi-Pilot (8-slot Pilot Board)

- **Quick channel presets:** **Raceband 8P** (`5658–5917 MHz`), **IMD6 (6P)** (`5658, 5695, 5760, 5800, 5880, 5917 MHz` – six channels spaced to minimise intermodulation distortion between adjacent transmitters), and **4P Spaced** (`5658, 5732, 5843, 5917 MHz`). Clicking a preset rewrites all 8 slots' frequencies and enables **Race** on every non-zero slot.
- **Band + Fill 1–8:** overwrites slots 1–8 with the selected band's channels inside `5180–5917 MHz` and clears those slots' live RSSI buffers.
- **Per-slot row (slots 1–8):** Colour picker, Pilot Name (max 20 chars), Phonetic name (for TTS), Channel dropdown (`Off (0)`, band presets, or custom `5180–5917 MHz`), Enter/Exit pill (click to jump straight to that slot in Calibration), and **Race** switch.
- **Tuned vs racing:** a slot with a non-zero frequency is tuned and scanned by the C5 (visible in Receiver Tuning and Calibration); only slots with **Race** switched on participate in the race table and lap recording. Channel edits and presets lock while a race is running.

## Audio & announcer

Controls spoken lap callouts, prefixes, announcer rate, browser beep styles, and offline voice pack caching. See the dedicated [Voice playback & audio guide](audio.md) for playable firmware-accurate sound samples, exact Muted behaviour, and offline field setup.

## Tracks
 ![Tracks](../../images/docs/firmware/config-tracks.webp)

*Tracks: define lap distance in metres so Race History calculates total distance flown.*

- **Enable Track Feature** (default on, Gate EEPROM): toggles track selection and management.
- **Manage Tracks** (stored in gate `/tracks.json`): create up to 50 tracks with a Name (max 50 chars), Lap Distance in metres (for example `185.0 m`), Tags, and Notes.
- **Active Track:** attaches the chosen track to every newly recorded race. Race History multiplies lap distance by completed laps (excluding Gate 1) to display total distance flown.
