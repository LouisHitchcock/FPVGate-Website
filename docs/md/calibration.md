# Calibration & timing

Calibrate RX5808, Novacore and C5MK gates, understand crossing detection and fix laps with Visual Marshal.

**Goal:** fly three passes at race VTX power. Each pass should climb cleanly above **Enter**, fall below **Exit**, and count as one crossing.

Start with the section for your receiver: [RX5808 and Novacore gates](#rx5808-and-novacore-gates) or [ESP32-C5 (C5MK) gates](#esp32-c5-c5mk-gates).

## RX5808 and Novacore gates
 ![Real Novacore AIO single-channel Calibration screen](../../images/docs/firmware/novacore-calibration.webp)

*Real Novacore AIO single-channel Calibration screen: live RSSI trace, manual Enter/Exit sliders and Calibration Wizard.*

1. **Set your channel:** confirm your quad's VTX channel is selected in **Configuration → Pilot & channel** (or at the top of the Calibration tab) and powered at your normal race output power.
2. **Measure empty gate (5 s):** place the quad well away from the gate (or powered off), start the **Calibration Wizard**, and let it sample the empty-gate noise floor for 5 seconds.
3. **Fly 3 or more passes:** fly at least three representative laps through the gate at race speed and typical line height (include one wide or high pass so your weakest legitimate crossing is recorded).
4. **Exclude spurious peaks (optional):** if you walked past the gate with the quad in hand, drag across that interval on the graph to add an **ignore region**. To remove an ignore region, right-click it (requires a mouse or trackpad; on a phone, re-run the recording cleanly instead).
5. **Inspect and apply:** verify the suggested **Enter** line sits clearly above the noise floor and below the lowest real pass peak, and **Exit** sits lower than Enter. Edit values manually if needed, then click **Apply All**.
6. **Verify on track:** open the Race tab, start a quick test, and confirm three real passes produce Gate 1, Lap 1, and Lap 2 with no extra or missed crossings.

Manual **Enter** and **Exit** sliders are always available below the graph for small field adjustments.

## ESP32-C5 (C5MK) gates
 ![C5MK Calibration tab](../../images/docs/firmware/calibration.webp)

*C5MK Calibration tab: live per-pilot RSSI traces with draggable Enter and Exit threshold lines.*

1. **Verify every pilot's channel first:** open **Configuration → Receiver Tuning** and power one quad at a time. Confirm only that pilot's row rises strongly. If an adjacent channel spikes almost as high as a weaker pilot's pass (cross-talk), switch to cleaner spaced channels such as the **IMD6** preset or lower excessive VTX pit power before calibrating.
2. **Run Auto-calibrate:** open the **Calibration** tab, click **Auto-calibrate**, wait 5 seconds with the gate empty, then have each pilot fly at least 3 passes at race power.
3. **Review the preview:** click **Calculate thresholds**. Confirm each pilot's Enter line sits cleanly between their noise floor and weakest real peak, with a clear gap down to Exit. If there is no clean gap between noise and the weakest pass, separate the channels or reposition the gate antenna and measure again.
4. **Apply and verify:** click **Apply suggestions**, then run a short test heat to confirm every pilot records one crossing per pass.

**Setting Minimum Lap Time:** start around 70% of your fastest lap. For example, if the quickest pilot laps in `10.0 s`, set Minimum Lap Time to `7.0 s`, then verify the fastest clean pass still counts.

## Fix laps afterwards with Visual Marshal

Visual Marshal lets you inspect the recorded RSSI trace after a race and fix missed or false crossings without guessing.

1. Open **Race History**, expand a race with an RSSI trace, and click **Marshal**.
2. Select a pilot, adjust **Enter**, **Exit**, or **Min Lap**, and click **Recalculate Laps** to preview new crossings on the trace (nothing is saved yet).
3. Fine-tune individual passes by tapping near a peak to add a pass, dragging a marker to adjust timing, or selecting a false crossing and pressing **Discard Selected** / **Restore Selected**.
4. Click **Save Changes** to update that saved race in Race History.
5. **Optional – copy thresholds to live setup:** if the gate is idle and the pilot/channel still matches a current C5 slot, click **Apply to Current Pilot** to copy those improved Enter/Exit thresholds into the active C5 configuration for future heats.

## How a pass is detected
 ![Measured-style RSSI pass trace with a flat plateau and brief dip below Exit, comparing RX5808 first-maximum timing against ESP32-C5 plateau midpoint and 300 ms closure delay on the 0 to 255 display scale](../wiring/diagrams/rssi-hysteresis-diagram.svg)

*A realistic pass with a flat peak plateau and brief signal dip: Enter arms the crossing, Exit ends it, and C5 waits 300 ms below Exit before finalising the pass at the plateau midpoint.*

- **Hysteresis (Enter vs Exit):** a pass begins when RSSI rises above **Enter** and ends only after it drops below the lower **Exit** threshold. That gap prevents signal ripple near the top of a pass from counting twice.
- **RX5808 / Novacore timing point:** records the lap timestamp at the **first highest sample** and closes immediately once RSSI falls below Exit.
- **ESP32-C5 timing point:** records the lap timestamp at the **midpoint of the peak plateau** (matching RotorHazard) and waits **300 ms** continuously below Exit before closing the pass. If RSSI dips briefly below Exit and rises back above Exit within 300 ms, it stays part of the same pass. The lap timestamp still points to the plateau midpoint, even though the event is delivered 300 ms later once closed.
- **Display scale (0–255) vs C5 raw readings (0–1023):** all UI sliders and graphs use the **0–255** scale. Internally, the C5 receiver produces 10-bit raw readings (0–1023) which appear as `rawPeak` in the Timing API. Never paste 10-bit API values directly into UI Enter/Exit sliders.
