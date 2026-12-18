# Event mode

Complete 12-pilot club night walkthrough covering Guided, Club, Node Editor and Custom layouts.

Event Mode turns an ESP32-C5 gate into a standalone club race director stored directly on the gate (`/event.json`). Enter your pilot roster once, split pilots into heats of up to eight, run qualifying rounds, confirm results, advance top pilots into finals, and export standings.

Switch Event Mode on under **Configuration → User Interface → Race workflow → Event Mode**. A new **Event** tab appears in the top bar.

## Core terms used in this guide

- **Roster:** the master list of all pilots entered in the event (for example, 12 pilots).
- **Group:** one set of up to 8 pilots assigned to fly together on distinct channels (for example, Group A with 6 pilots and Group B with 6 pilots).
- **Heat:** one scheduled race run for a group (for example, Heat 1 is Group A Round 1, labelled `A1`).
- **Round:** one complete pass through every group in a stage (3 qualifying rounds across 2 groups produce 6 heats: `A1, B1, A2, B2, A3, B3`).
- **Stage:** a phase of the event with its own format and progression (for example, Qualifying, followed by A-Main and B-Main Finals).

## Choosing an Event Director experience

Switch between four display modes at any time under **Configuration → User Interface → Event Director**. This setting is stored in browser `localStorage` only; changing the layout keeps the gate's current event and recorded heats intact.

 | Mode | Best for | What it shows |
| --- | --- | --- |
| Guided (default) | First-time race directors and straightforward club nights | 4-step setup wizard (1. Pilots → 2. Race rules → 3. Groups → 4. Review), per-pilot pre-race timing checklist, active heat card, upcoming heat preview, and leaderboard. |
| Club | Regular club nights when you already know the workflow | Compact schedule dashboard hiding wizard prompts and checklists while keeping Run event, Pilots & setup, Results, upcoming preview, and standings. |
| Node Editor | Multi-stage formats (Qualifying into A/B Mains, Double Elimination, Ladder Mains, ZippyQ, Chase the Ace) | Visual left-to-right canvas wiring Roster, Seeder, Groups, Formats, Stages, and Cutlines. Uses local drafts with Apply and 60-step Undo/Redo. See the Node Editor guide. |
| Custom | Tailoring the workspace to a specific tablet or screen | Activates automatically whenever you choose a specific Layout (Auto, Schedule dashboard, One race at a time, or Full page (classic)) or toggle any of the 8 panel checkboxes (wizard, checklist, prompts, upcoming, schedule, standings, statistics, advanced grouping tools). |

## Complete worked example: 12-pilot club night
 ![Guided setup with our 12-pilot roster split into Group A and Group B on six clean IMD6 channels](../../images/docs/firmware/event-guided-setup.webp)

*Guided setup with our 12-pilot roster split into Group A and Group B on six clean IMD6 channels.*

This walkthrough runs a full club night for 12 pilots across 6 clean IMD6 channels (`R1 5658`, `R2 5695`, `F2 5760`, `F4 5800`, `R7 5880`, `R8 5917`): 2 groups of 6, 3 qualifying rounds (6 heats), then A-Main (Top 6) and B-Main (ranks 7–12) finals.

1.  **Back up any previous event first:** if an older event is loaded on the gate, scroll to the Event footer and click **Export event** to save a JSON backup before clicking **New event**.
2.  **Enter the 12-pilot roster and build two groups of six (Guided setup):** in **Event → Pilots & setup**, paste the 12 pilot names one per line (`Alex, Sam, Maya, Owen, Chloe, Ben, Priya, Liam, Hannah, Dan, Toby, Zoe`), choose **Pilots flying together = 6**, **Rounds per group = 3**, select the **IMD6** channel band, leave **Assign channels automatically** ticked, and click **Create groups and schedule**.

Confirm **Group A** holds `Alex (R1), Sam (R2), Maya (F2), Owen (F4), Chloe (R7), Ben (R8)` and **Group B** holds `Priya (R1), Liam (R2), Hannah (F2), Dan (F4), Toby (R7), Zoe (R8)`. Check that no two pilots inside the same group share a channel (the gate refuses to start a heat with duplicate channels).

3.  **Choose the ranking rule and verify edge cases:** set the qualifying format to `2 minutes` (`120 s`, lap limit `0`) ranked by **Fastest 3 consecutive laps**, and leave **Require result confirmation before another race** and **Load the next heat automatically** switched on.

How **Best 3 consecutive** handles edge cases in v1.9.1:

  - **Pilot completes fewer than 3 timed laps:** they have no 3-lap score and rank *below* every pilot who completed 3 or more timed laps. In per-heat standings, pilots with fewer than 3 laps sort by completed lap count then lower total time; in the Event Leaderboard they sort by fastest single lap; in Node Editor Cutlines they fall back to Best 2 consecutive, then Fastest single lap, then total laps.
  - **Exact ties:** broken by completed lap count, then lower total elapsed time (including Gate 1).
  - **Unraced pilots (0 heats flown):** appear after all raced pilots in roster order.

4.  **Preview the six qualifying heats and prepare Heat 1:** open **Run event** and confirm the schedule lists six qualifying heats in interleaved rotation: `Heat 1 (A1)`, `Heat 2 (B1)`, `Heat 3 (A2)`, `Heat 4 (B2)`, `Heat 5 (A3)`, `Heat 6 (B3)`.

Click **Prepare this race** on Heat 1 (Group A). The gate writes Group A's six pilots, channels, and format into the active C5 slots. Switch to the **Race** tab and confirm `Alex, Sam, Maya, Owen, Chloe, Ben` appear on their six IMD6 channels.

What each control changes:

  - **Prepare this race:** loads that heat's pilots, channels, and race limits into the gate and marks the heat *Prepared*.
  - **Start (on Race tab):** locks the active heat, writes a recovery journal on the gate, and begins the countdown. **The gate never starts a race automatically.**
  - **Stop:** saves the race to Race History, attaches the result to the event, and pauses progression for review when confirmation is enabled.
  - **Confirm results:** verifies no pending Marshal edits changed the laps, clears the review lock, and (when auto-load is on) automatically prepares Heat 2 (Group B).

5.  **Correct a bad lap before confirming:** suppose Chloe clipped a gate and a spurious pass split one of her laps during Heat 1. While the **Review results** card is shown, click **Open Race History / Marshal**, discard the false pass, and click **Save Changes**. Return to the Event tab, click **Refresh corrected results** so the review table updates, then click **Confirm results**. Heat 2 (`B1`) prepares automatically; switch to the Race tab and start when pilots are ready.
6.  **Advance Top 6 to A-Main and B-Main, run finals, and export:** after Heat 6 (`B3`) is confirmed, review the qualifying standings. To seed A-Main (ranks 1–6) and B-Main (ranks 7–12) automatically from those results, switch to the [Node Editor](node-editor.md) (or build two finals groups manually in Club mode), run the mains, confirm the final results, and export from the Event footer: **Results CSV**, printable **Results report** (HTML), **FPVScores preview**, and **Export event** (full JSON backup).

## Win conditions reference
 ![Run event view](../../images/docs/firmware/event-guided-run.webp)

*Run event view: Heat 1 (Group A) prepared with pilot channels, timing checklist and upcoming schedule.*
 | Win condition | Primary sort | Tie-breaker / incomplete heat |
| --- | --- | --- |
| Most laps, fastest time | More completed laps (excluding Gate 1) | Lower total elapsed time (including Gate 1) |
| First to the lap limit | Fastest cumulative time to reach target lap N | Non-finishers sort after finishers by most laps, then lower total time |
| Fastest lap | Lowest single completed lap | Most completed laps, then lower total time |
| Fastest 3 consecutive laps | Lowest rolling 3-lap sum | Pilots with <3 laps rank below 3+ lap pilots (see step 3 above) |

## Editing during heats and recovering from problems
 ![After a heat finishes, review recorded lap times and confirm results before advancing to the next heat](../../images/docs/firmware/event.webp)

*After a heat finishes, review recorded lap times and confirm results before advancing to the next heat.*

- **Editing while a heat is running:** you can edit upcoming pilots, groups, and schedules while a race is live. The gate avoids flash writes mid-race, so your edits stay queued in the browser until Stop. Keep this tab open until the heat stops and the save finishes, then check the next heat before starting it.
- **Second operator edited the event:** Event saves use an optimistic `gateRevision` counter. If another laptop modified the event, the gate rejects a stale save with a conflict warning; click **Reload from gate** to pull the latest version before re-applying your change.
- **Browser closed with a draft pending:** Guided/Club edits save immediately when idle, while Node Editor changes stay in browser memory until you click **Apply**. Closing the tab before clicking Apply discards the unapplied draft; recorded heats on the gate are unaffected.
- **Race save failed on SD:** the Event tab keeps the heat locked until you reseat the card and click **Retry Save** (or **Discard & Reset** on the Race tab if the session cannot be recovered).
