# Event mode node editor

Visual multi-stage event builder: 12-pilot A/B-Main walkthrough, all 15 node types, drafts and seeding.

## How the editor works

In this example, 12 pilots race six qualifying heats before advancing into A-Main and B-Main finals. The **Node Editor** lets you design multi-stage events visually by wiring nodes left to right on a canvas.

### Workspace anatomy
 ![Live Node Editor canvas on C5MK AIO](../../images/docs/firmware/node-editor-canvas.webp)

*Live Node Editor canvas on C5MK AIO: 12-pilot Pilot Roster -> Seeder -> Group A & B -> 3-round Qualifier -> Top 6 Cutline -> A-Main & B-Main -> Heat Schedule.*

1. **Toolbar (top):** toggle the **Library** (left) and **Inspector** (right), click the event title to rename it, zoom (`−` / `+`), **Fit** the view, or **Tidy** card positions. Shows the **Draft** status badge, **Undo / Redo** (up to 60 steps, `Ctrl+Z` / `Ctrl+Y`), **Reload**, and **Apply**.
2. **Library (left):** add individual nodes (`+ Format`, `+ Seeder`, `+ Group`, `+ Cutline / Advance`, and all 8 stage blocks) or load one of the 5 one-click starter templates before any race is recorded (*Qualifying → Finals*, *Qual → Double Elim*, *Ladder Mains (C→B→A)*, *Single Elimination*, *Open Qual (ZippyQ)*).
3. **Canvas (centre):** nodes flow left to right. Right-side dots are **output ports**; left-side dots are **input ports**. Drag an output port onto a compatible input port to wire them, or drop a wire onto empty canvas to spawn and connect a new node.
4. **Inspector (right):** shows every editable property, live standings preview, and progression button for the selected node. Every wire can also be created or changed using the Inspector dropdowns (`Connect group`, `Connect Advance group`) for keyboard or touch use without dragging.
5. **Schedule Preview Bar (bottom):** lists every generated heat in run order with live state badges (`Racing live`, `Prepared`, `Results recorded`, `Skipped`, `Next`, `Scheduled`). Click any heat to inspect seats and press **Prepare heat**.

### Worked graph: 12 pilots, 6 qualifying heats, Top 6 A-Main & B-Main
 ![Inspector for the Cutline / Advance node showing Best 3 consecutive ranking, Top N advance set to Pilot count 6, and Advance / Lower targets](../../images/docs/firmware/node-editor-inspector.webp)

*Inspector for the Cutline / Advance node showing Best 3 consecutive ranking, Top N advance set to Pilot count 6, and Advance / Lower targets.*

1. **Populate the roster:** click the **Pilot Roster** node, paste the 12 pilots (`Alex, Sam, Maya, Owen, Chloe, Ben, Priya, Liam, Hannah, Dan, Toby, Zoe`), and set **Pilots per group** to `6`.
2. **Create Group A and Group B with a Seeder:** add a **Seeder** node (or drag from Roster's output onto empty canvas → *Seeder*). In the Inspector, choose **Snake balanced**, set **Target pilots per group** to `6`, tick **Auto-assign clean VTX channels**, and click **Seed groups now**. That single click creates Group A and Group B (6 pilots each on clean channels) and wires them to the Seeder.
3. **Configure Qualifying (3 rounds = 6 heats):** wire both Group A and Group B into a **Qualifier** stage block. Attach a **Race Format** node set to `Qualifier 2m` (`0` laps, `120 s`, `3.0 s` min lap, `Fastest 3 consecutive`) to both groups' Format inputs. In the Qualifier Inspector, set **Rounds = 3** and **Run groups = Rotation**.

  - **Rotation (interleaved):** produces `A1, B1, A2, B2, A3, B3` (6 heats, giving each group cooldown time between rounds).
  - **Repeat (consecutive):** produces `A1, A2, A3, B1, B2, B3` (all three rounds of Group A before Group B starts).

4. **Split Top 6 into A-Main and ranks 7–12 into B-Main:** wire the Qualifier output into a **Cutline / Advance** node. In the Inspector, choose **Ranking metric = Best 3 consecutive**, keep **Slice mode = Top N advance**, and type **`6`** directly into **Pilot count** (the quick buttons `Top 4 / 8 / 12 / 16` are shortcuts only; **Pilot count** accepts any integer from `1` to `64`).
5. **Wire the mains and finals format:** create two groups named **A-Main** and **B-Main**, attach a **Race Format** node set to `Finals 5L` (`5` laps, `0 s` time limit, `Heads-up countdown`, `First to the lap limit`) to both, wire Cutline's **Advance** port to **A-Main** and its **Lower / Drop** port to **B-Main**, then wire both mains into a **Rotation** or **Repeat** Finals block (`1` round, or `3` rounds for triple mains) and connect the Qualifier and Finals blocks to **Heat schedule**.
6. **Verify and Apply:** check the bottom Schedule Preview Bar shows 8 heats (`A1, B1, A2, B2, A3, B3, B-Main, A-Main` or your chosen finals order) with zero validation errors, then click **Apply**.
7. **Seed finals after qualifying:** once Heat 6 (`B3`) is confirmed, select the Cutline node, inspect the live cut preview showing the Top 6 and Lower 6, and click **Seed from results**. Both mains populate automatically with clean channels.

### Draft, Apply, Reload, Undo, and Seed behaviour
 ![Bottom Schedule Preview Bar verifying six qualifying heats (A1..B3) followed by B-Main and A-Main before clicking Apply](../../images/docs/firmware/node-editor-schedule.webp)

*Bottom Schedule Preview Bar verifying six qualifying heats (A1..B3) followed by B-Main and A-Main before clicking Apply.*

- **Build the draft:** structural edits (adding/deleting nodes, rewiring, changing rounds) stay in a local browser draft marked **Draft**. You can undo or redo up to 60 steps. Dragging cards or pressing **Tidy** with no structural edits auto-saves node coordinates directly to the gate without requiring Apply.
- **Apply to the gate:** writes the validated draft to `/api/event` and clears the Draft badge (Undo history is kept). Apply blocks any change that would alter an already-recorded, skipped, or currently prepared heat step, protecting completed results.
- **Reload:** discards unapplied local draft changes, reloads `/event.json` from the gate, and clears Undo/Redo history.
- **Seed from finished results:** before races are recorded, progression buttons (`Seed groups now`, `Seed from results`) edit the draft and need **Apply**. Once races are recorded and the gate is idle with no pending review, progression actions (`Seed from results`, `Bump winners up`, `+ Add Ace heat`, `+ Queue heat`) commit directly to future unraced groups on the gate without shifting completed heats.

### Tournament terminology

- **Cutline:** a ranking split node that orders pilots from a completed stage and routes the top slice to **Advance** and everyone else to **Lower / Drop**.
- **Ace:** one heat win in a *Chase the Ace* final. The first pilot to collect the required number of Aces (`1–5`) wins the stage.
- **Bump-up:** promoting the top `1–4` finishers from a lower final (for example C-Main) into the next higher final (B-Main, then A-Main) in *Ladder Mains*.
- **Pack:** one flight/heat flown by a pilot in an *Open Qualifier (ZippyQ)*, tracked against `Max packs per pilot`.
- **Redemption:** the lower (losers) bracket in *Double Elimination*, fed by a Cutline's **Lower / Drop** branch.

### Complete node catalogue (all 15 node types)

 | Node | Inputs → Outputs | Inspector options & ranges | Practical use |
| --- | --- | --- | --- |
| Pilot roster (singleton) | None → roster | Bulk paste/Import pilots (max 20 chars), Pilots per group (1–8), Form / Re-form groups, per-pilot channel (5180–5917 MHz), remove pilot (blocked once raced) | Single source of truth for every pilot in the event. |
| Format | None → format | Presets (Qualifier 2m, Race 3L, Finals 5L, Practice 2m), Name, Win condition, Start mode (Heads-up / Staggered), Lap limit (0–63), Time limit (0–1800 s, step 30), Min lap (0.5–20 s) | Reusable ruleset attached to one or more Groups' Format input. |
| Seeder | In 0: Roster or Cutline → Out: seeded pilots to Groups | Method (Snake balanced, Roster, Random, Best 3, Fastest lap, Elo), Target pilots/group (1–8), Auto-assign clean VTX channels, Seed groups now | Splits a roster or cutline slice into balanced heats and creates Groups automatically if none are wired. |
| Group | In 0: Pilots (Roster/Seeder/Cutline); In 1: Format (required) → Out: group to Stage Block | Group name (max 40), Race format selector, up to 8 pilot seats with channel overrides, Add/Remove pilot | Defines the exact pilots, channels, and race format for a heat. |
| Cutline / Advance | In 0: Stage Block, Group, or Roster → Out 1: Advance; Out 2: Lower / Drop | Metric (best3, best2, best, most_laps, points 10-8-6, elo), Slice mode (Top N, Seed range, Bottom N), Pilot count / rank range (1–64), Distribution (straight/snake), Live cut preview, Seed from results | Splits qualifying or bracket results into upper and lower mains. |
| Heat schedule (singleton) | In 0..N: Stage Blocks → Out: schedule to Heat | Event name (max 40), heat count summary (max 240 heats), reorder blocks (↑) | Collects every stage in chronological order into the live run sheet. |
| Heat (singleton) | In 0: Schedule → None | Focused heat status, seats & channels, Prepare heat, Follow group, recorded results | Inspect and load any individual heat directly from the canvas. |
 | Stage block | Default run order & rounds | Stage-specific options & progression actions | When to use |
| --- | --- | --- | --- |
| Rotation | Rotate (A→B→A→B), 3 rounds (1–50) | Stage title, group input order, rounds | Standard interleaved rounds giving pilots rest between heats. |
| Repeat | Each (A→A→B→B), 3 rounds (1–50) | Stage title, group input order, rounds | Running all rounds of one group back-to-back (e.g., B-Main triple then A-Main triple). |
| Qualifier | Rotate, 3 rounds (1–50) | Qualifying metric (best3, best2, best, most_laps, points, elo) + live top-8 standings table | Timed qualifying feeding a Cutline node. |
| Open Qualifier (ZippyQ) | Each, 3 rounds (1–50) | Max packs per pilot (1–20, default 3), Sticky VTX channels (on), live Packs flown table, + Queue heat (adds heats up to 50) | Continuous drop-in qualifying where pilots keep their VTX channel across packs. |
| Single Elim | Rotate, 1 round (1–50) | Advance per heat (1–4, default 2) | Knockout rounds where top finishers progress to the next Cutline/round. |
| Double Elim | Rotate, 1 round (1–50) | Advance to Winners (1–4, default 2), Drop to Redemption (1–4, default 2) | Two-life bracket routing dropped pilots into a Redemption bracket. |
| Ladder Mains | Each, 1 round (1–50) | Wire lowest to highest (C → B → A), Bump-ups per main (1–4, default 1), Bump winners up (copies top finishers into the next higher main up to 8 seats) | Alphabet mains where the winner of C-Main bumps into B-Main, and B-Main winner bumps into A-Main. |
| Chase the Ace | Each, 3 rounds (1–50) | Aces required to win (1–5, default 2), optional Winners bracket advantage (+1 starting Ace to #1 seed), live star standings, + Add Ace heat (until clinched) | Finals where pilots race until one pilot reaches the target number of heat wins. |

### Fixing invalid connections and working without drag-and-drop

- **Why Apply is disabled:** check the Inspector or validation banner for an unwired Group, a Group missing a Race Format, duplicate channels within a Group, or a self-loop (the editor rejects wiring a node into itself).
- **Keyboard and touch workflow:** every connection can be made from the Inspector using the **Connect group**, **Connect Advance group**, **Connect Lower group**, and **Race format** dropdowns without dragging wires. For simpler club nights on a phone, switch Event Director experience to **Guided** or **Club** at any time; both read the exact same event.
