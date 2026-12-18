# Voice playback & audio

Firmware-accurate beep samples, spoken callouts, Muted behaviour and offline voice packs.

All audio controls live under **Configuration → Audio & announcer**. FPVGate uses four separate audio paths, so knowing which one you are adjusting avoids confusion at the field:

 | Audio path | Where it plays | Controlled by |
| --- | --- | --- |
| Gate hardware buzzer | Onboard piezo buzzer on the gate PCB | Firmware cues (start/lap/stop); unaffected by browser Muted or Beep Volume |
| Browser beeps | Your phone, tablet, or laptop speaker (Web Audio) | Browser Beep style, Beep Volume, Beep Every Lap, Beep for Gate 1 (all saved per browser) |
| Offline voice packs | Recorded MP3 clips cached from the gate's microSD card into your browser | Voice selector + Download voice pack (IndexedDB) + Announcer Rate + Beep Volume |
| Browser speech (Web Speech) | Your device's built-in text-to-speech engine | Used when Voice is set to Web Speech (Browser TTS), or as fallback when a clip/pack is missing |

## Try the built-in browser sounds

These five beep samples use the exact oscillator waveforms, frequencies, and timings from FPVGate v1.9.1 (`data/script.js`). The callout button uses your browser's built-in speech synthesis so you can preview phrasing; recorded offline voice packs sound like natural studio voices once cached from the gate.
 
**Soft beep**660 Hz sine wave, 120 ms
**High beep**1100 Hz sine wave, 90 ms
**Low beep**220 Hz triangle wave, 140 ms
**Double beep**660 Hz then 880 Hz sine, 65 ms each (110 ms onset)
**Your browser's voice (Web Speech)**Sample phrase: “R1, Lap 5, 12.34”

## Announcements, prefixes, and beeps
 ![Configuration -> Audio & announcer](../../images/docs/firmware/config-audio.webp)

*Configuration -> Audio & announcer: check Sample Callout and press Test Callout to confirm voice output.*

- **Announcer Type** (Gate EEPROM): `None`, `Beep`, `Lap Time` (default), `2 Consecutive Laps Time`, or `3 Consecutive Laps Time`.
- **Prefix Before Time** (Gate EEPROM): `None`, `Pilot Name` (“Alex”), `Channel` (“R1”), or `Pilot Number` (“Pilot 1”).
- **Lap Announcement Format** (Gate EEPROM): `Lap + Time` (“Lap 5, 12.34”) or `Time Only` (“12.34”). Check the live **Sample Callout** text and press **Test Callout** to hear it immediately.
- **Browser Beep & Muted** (Browser `localStorage`): choose `Classic`, `Soft`, `High`, `Low`, `Double`, or **Muted (no beeps)**. Selecting **Muted** silences *all* browser Web Audio tones (crossing beeps, preview beeps, and countdown/start tones) while leaving spoken callouts and the gate hardware buzzer unaffected.
- **Beep Every Lap**, **Beep for Gate 1**, and **Say Lap Time Too** (Browser `localStorage`): combine crossing beeps with speech or speak the individual lap time ahead of a 2-/3-lap rolling total.
- **Announcer Rate** (`0.1–2.0`, default `1.0`, Gate EEPROM) and **Beep Volume** (`0–100%`, synced to Gate EEPROM via `/config` and cached in browser `localStorage`, scales both browser beeps and spoken audio).

## Offline voice packs

Eight recorded packs are supported from the microSD card: English (**Sarah** `/voice_default_en/`, **Rachel**, **Adam**, **Antoni**, **Matilda**), **German** (`/voice_german_de/`), **Spanish** (`/voice_spanish_es/`), and **French** (`/voice_french_fr/`). Each pack contains 151 number/lap clips plus 5 race control phrases.

1. Select a voice under **Voice & playback** and click **Download voice pack** while the gate is idle. The browser downloads clips one by one and caches decoded audio in local IndexedDB storage.
2. **Verify offline playback before leaving home:** turn off mobile data or disconnect internet access on your phone/laptop while connected to the gate hotspot, then press **Test Callout**. You should hear the recorded voice with zero delay.

## Mobile browser audio checklist

Mobile browsers block web audio until you tap a control inside the page. After opening the gate UI, tap **Voice playback** or **Test Callout** once. If you still hear nothing, check media volume (not ringer volume), confirm any silent mode or mute switch on the device is off, and check whether Bluetooth audio is routed to an unused headset or speaker.
