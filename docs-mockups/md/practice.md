# Practice mode & race history

Gate 1 timing, Practice Mode 63-lap window, live false-lap discard and Race History exports.

This page covers normal lap timing (Gate 1 vs counted laps), Practice Mode for open flying, live lap editing during C5 heats, and reviewing or correcting saved races.

## How laps are counted (Gate 1 convention)

When you press **Start**, the quad's first gate crossing starts the pilot's clock and is recorded as **Gate 1** (holeshot). Counted laps are measured from crossing to crossing after Gate 1. For example, if a pilot crosses at `2.0 s`, `12.2 s`, and `22.0 s`: Gate 1 is `2.0 s`, Lap 1 is `10.2 s`, and Lap 2 is `9.8 s`.
 ![Timeline showing crossings at 2.0 s (Gate 1), 12.2 s (Lap 1: 10.2 s), and 22.0 s (Lap 2: 9.8 s), plus a false crossing at 3.0 s folded back into a 10.0 s lap when discarded](../wiring/diagrams/gate1-timeline.svg)

*Top: Gate 1 starts timing; laps count pass to pass. Bottom: discarding a false crossing folds its time into the next lap while keeping total elapsed time intact.*

Gate 1 is excluded from completed lap count, Fastest Lap, Fastest 3 Consecutive, and track distance, and is included in total race time and "First to N laps" finish time.

## Running a standard race

1. Confirm your receiver is online, pilot channels are configured, and [Voice playback](audio.md) is unlocked if you want spoken callouts.
2. Press **Start** on the **Race** tab.
3. The race ends automatically when the configured lap count or heat time limit is reached, or when you press **Stop**. On C5 gates, the firmware owns race completion and saves history to the SD card even if no browser stays open.

## Practice Mode

Enable **Practice Mode** under **Configuration → User Interface → Race workflow** when you want open-session flying with no start countdown, no lap cap, and no heat timer.

- **63-lap live display window:** after 63 timed laps for a pilot, the oldest timed row rolls out of view while **Gate 1 stays visible**. Session totals (total laps flown, all-session best lap, and best 3 consecutive) continue counting without stopping.
- **Saving a practice session:** pressing **Stop** does not automatically save to Race History. A banner appears beside Stop with **Save Practice Session** and **Clear**. Press **Save Practice Session** to keep it in Race History (retaining Gate 1, up to the latest 63 rolling counted laps, the all-session fastest lap, and the RSSI trace). Starting a new session or pressing **Clear** drops an unsaved practice session.

## Live editing and discarding false laps (C5)
 ![Mid-race C5 table showing per-lap times, inline discard controls and manual + Lap buttons](../../images/docs/firmware/race-live.webp)

*Mid-race C5 table showing per-lap times, inline discard controls and manual + Lap buttons.*

**Live threshold edits:** while a C5 race is running, you can adjust a pilot's **Enter/Exit** thresholds, **Name**, and **Min Lap** from the Calibration tab. Changes take effect immediately on the gate and save to flash at Stop. Clicking **Recalculate Laps** re-runs detection across the live SD RSSI trace and refreshes every open browser.

**Discard and restore a false lap:** suppose a stray reflection splits a genuine `10.0 s` lap into a `3.0 s` crossing and a `7.0 s` crossing. Press **✕** next to the `3.0 s` entry in the live race table. It stops counting, drops out of the lap numbering, and its `3.0 s` folds into the next lap so the lap reads `10.0 s` again. The discarded pass remains visible struck-through with a **Restore** button if you change your mind. Discarded passes are saved with the race and remain restorable in Race History and saved-race Visual Marshal.

**Opening Visual Marshal live vs after the race:** on a desktop browser, double-clicking a pilot row or lap cell on the Race tab (or the C5 Calibration graph) opens Live Visual Marshal on the race so far. On a phone or tablet, use the inline **✕** / **Restore** buttons during the race, or press **Stop** and tap **Marshal** in Race History (which has full touch controls). Note that pressing **Apply to Live Race** inside Live Visual Marshal permanently folds discarded passes into counted laps rather than keeping them restorable.

## Race History and exports
 ![Saved race in Race History](../../images/docs/firmware/history-race.webp)

*Saved race in Race History: winner, fastest lap, best three consecutive laps and Visual Marshal entry.*

Open **Race History** to inspect per-pilot lap tables, fastest lap, best 3 consecutive laps, race notes, and **Visual Marshal**. You can export a single race, a full day, or all saved races as JSON or CSV. Exported race JSON contains lap times and metadata only; raw binary `.rssi` trace files remain on the microSD card and must be copied directly from the card if you want to archive them.
