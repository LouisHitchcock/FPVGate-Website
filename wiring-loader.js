// Interactive Hardware Configurator for FPVGate docs (wiring.html / docs.html).
// Every pin mapping, battery monitor gate, buzzer mode, and C5 profile is verified
// against FPVGate v1.9.1-rc.2 (commit b88c114b) lib/CONFIG/config.h, targets/*.ini,
// and FPVGate C5MK v1.3.1 multipilot/platformio.ini & release/QUALIFICATION.json.
// Persists selection in URL query parameters (?mode=&prebuilt=&host=&rx=&c5=) so
// shared links, reloads, and printed sheets preserve the exact hardware choice.
(function () {
    'use strict';

    const PREBUILT = {
        c5mkaio: {
            title: 'FPVGate C5MK AIO (Multi-pilot, up to 8 pilots)',
            summary: 'Prebuilt all-in-one gate with an onboard XIAO ESP32-S3 timer and XIAO ESP32-C5 multi-pilot receiver. No soldering or DIY wiring is required.',
            flasherBoard: 'FPVGate C5MK AIO (XIAO ESP32S3 + XIAO ESP32C5, 8MB)',
            c5Image: 'c5mkaio (onboard UART1: C5 TX D6/GPIO11 -> S3 RX D4/GPIO5, C5 RX D7/GPIO12 <- S3 TX D3/GPIO4)',
            env: 'FPVGateC5MKAIO',
            battery: 'Battery monitor UI is not compiled into stock FPVGateC5MKAIO firmware.',
            leds: '3 onboard WS2812 status LEDs (D7 / GPIO44), passive piezo buzzer (D6 / GPIO43), microSD slot.',
            notes: [
                { title: 'Use the S3 timer USB-C port', text: 'Plug your USB-C data cable into the S3 timer socket (not the C5 receiver socket) for USB networking at http://192.168.7.1, normal operation, and S3 firmware updates.' },
                { title: 'Updating the onboard C5 receiver', text: 'Update the C5 receiver through the running gate under Configuration -> Firmware & backup -> C5 receiver firmware using the c5mkaio image. Never flash the DIY xiaoc5 image to a production C5MK AIO.' },
                { title: 'Inspection and first connection', text: 'Power the gate, connect over Wi-Fi (http://192.168.4.1) or USB on Windows/Linux (http://192.168.7.1), then run Diagnostics -> Run C5 Checks to confirm board c5mkaio, version 1.3.1, and hearsS3: true before calibrating.' }
            ]
        },
        novacore: {
            title: 'FPVGate Novacore AIO (Single-pilot)',
            summary: 'Prebuilt single-pilot gate with an onboard XIAO ESP32-S3 and Novacore 5.8 GHz receiver. No soldering or DIY wiring is required.',
            flasherBoard: 'FPVGate AIO V3 (XIAO ESP32S3, 8MB)',
            c5Image: null,
            env: 'FPVGateAIO',
            battery: 'Battery monitor UI is not compiled into stock FPVGateAIO firmware.',
            leds: '3 onboard WS2812 status LEDs (D7 / GPIO44), passive piezo buzzer (D6 / GPIO43), microSD slot.',
            notes: [
                { title: 'Factory-assembled hardware', text: 'The XIAO ESP32-S3, Novacore 5.8 GHz receiver, passive buzzer, 3 WS2812 LEDs, and microSD slot are all pre-wired on the PCB.' },
                { title: 'First connection', text: 'Connect over USB-C on Windows or Linux to open http://192.168.7.1, or join the FPVGate_XXXX Wi-Fi hotspot (password fpvgate1) and open http://192.168.4.1.' },
                { title: 'Verify before flying', text: 'Check Configuration -> Receiver & battery is set to Novacore, pick your VTX channel under Pilot & channel, confirm RSSI rises when your quad approaches the gate, then run the Calibration wizard.' }
            ]
        }
    };

    const C5_RECEIVERS = {
        xiaoc5: {
            label: 'Seeed XIAO ESP32-C5 (DIY)',
            image: 'xiaoc5',
            rxPin: 'D4 (GPIO23)',
            txPin: 'D5 (GPIO24)',
            qualification: 'Built and verified for C5MK v1.3.1 (not bench-tested in v1.3.1 hardware acceptance; production C5MK AIO uses c5mkaio instead)',
            note: 'D-labels are local to each board: XIAO C5 D4/D5 are GPIO23/GPIO24, not S3 GPIO5/6. Flash the xiaoc5 image over the C5 USB port, then verify two-way communication in Diagnostics -> Run C5 Checks.'
        },
        c5zero: {
            label: 'Waveshare ESP32-C5-Zero (GPIO4 RX / GPIO5 TX)',
            image: 'c5zero',
            rxPin: 'GPIO4',
            txPin: 'GPIO5',
            qualification: 'Hardware-qualified in C5MK v1.3.1 (tested with Waveshare ESP32-S3-ETH over UART and gate-link OTA)',
            note: 'Default C5-Zero UART mapping with onboard RF antenna switch enabled (C5ZERO_ANT=1 on GPIO26). Power the C5-Zero from 5 V / VUSB and share GND with the S3 host.'
        },
        c5zero1112: {
            label: 'Waveshare ESP32-C5-Zero (UART1 GPIO12 RX / GPIO11 TX)',
            image: 'c5zero1112',
            rxPin: 'GPIO12',
            txPin: 'GPIO11',
            qualification: 'Explicitly unqualified on hardware in C5MK v1.3.1 (PlatformIO env: c5zero_gpio11_12)',
            note: 'Alternative UART1 mapping for C5-Zero builds wired to GPIO11/GPIO12. UART0 console is disabled on this build (native USB is unaffected) and C5ZERO_ANT is not enabled. Verify link health thoroughly before racing.'
        }
    };

    // Pin maps verified directly against FPVGate v1.9.1-rc.2 (b88c114b) lib/CONFIG/config.h and targets/*.ini.
    const DIY_HOSTS = {
        xiao_s3: {
            label: 'Seeed XIAO ESP32S3',
            support: 'Shipping target (Web Flasher + USB networking 192.168.7.1)',
            flasherBoard: 'Seeed Studio XIAO ESP32S3 (8MB)',
            env: 'SeeedXIAOESP32S3',
            flashSize: '8 MB (LittleFS offset 0x410000)',
            usbNet: true,
            batteryCompiled: true,
            receivers: ['c5', 'rx5808'],
            c5Tx: 'D3 (GPIO4)',
            c5Rx: 'D4 (GPIO5)',
            rx5808Pins: [
                ['RSSI (analogue)', 'D2 (GPIO3)', 'RX5808 RSSI'],
                ['CH1 / DATA', 'D4 (GPIO5)', 'RX5808 CH1'],
                ['CH2 / SELECT (LE)', 'D5 (GPIO6)', 'RX5808 CH2'],
                ['CH3 / CLOCK', 'D3 (GPIO4)', 'RX5808 CH3'],
                ['Power and ground', '5V and GND', 'RX5808 5V and GND']
            ],
            peripherals: [
                ['microSD (HSPI)', 'CS D1 (GPIO2), SCK D8 (GPIO7), MOSI D9 (GPIO8), MISO D10 (GPIO9)'],
                ['Buzzer (passive 2.7 kHz PWM default)', 'D6 (GPIO43) (for a DC active buzzer, build with -DBUZZER_PASSIVE=0)'],
                ['WS2812 LEDs (2 default, up to 64)', 'D7 (GPIO44) via 330 ohm series resistor'],
                ['Battery sense ADC (compiled in)', 'D0 (GPIO1) - bare board has no divider; external divider sized for your pack is required']
            ],
            notesCommon: [
                { title: 'Battery sense safety (D0 / GPIO1)', text: 'A bare XIAO ESP32S3 has no onboard voltage divider. Even the firmware default 2.0 ratio (2:1 divider) is safe for 1S (4.2 V) only. On 2S to 6S packs a 1:1 divider exceeds the ESP32-S3 3.3 V ADC limit and can damage the pin. Size R1/R2 from the table below and verify pin voltage with a multimeter before connecting.' },
                { title: 'WS2812 protection', text: 'Fit a 330 ohm series resistor on the LED data line and a 470 to 1000 uF capacitor across the LED 5 V power rails.' }
            ],
            notesC5: [
                { title: 'Shared pins with RX5808', text: 'C5 UART uses D3 (GPIO4) and D4 (GPIO5), which are also RX5808 CLOCK and DATA. Disconnect RX5808 control wires when wiring an ESP32-C5.' }
            ],
            notesRx5808: []
        },
        devkitc1: {
            label: 'ESP32-S3 DevKitC-1 (N8, no PSRAM)',
            support: 'Shipping target (Web Flasher + USB networking 192.168.7.1)',
            flasherBoard: 'ESP32-S3 DevKitC-1 (8MB Flash)',
            env: 'ESP32S3',
            flashSize: '8 MB (LittleFS offset 0x410000)',
            usbNet: true,
            batteryCompiled: true,
            receivers: ['c5', 'rx5808'],
            c5Tx: 'GPIO43',
            c5Rx: 'GPIO44',
            rx5808Pins: [
                ['RSSI (analogue)', 'GPIO4', 'RX5808 RSSI'],
                ['CH1 / DATA', 'GPIO10', 'RX5808 CH1'],
                ['CH2 / SELECT (LE)', 'GPIO11', 'RX5808 CH2'],
                ['CH3 / CLOCK', 'GPIO12', 'RX5808 CH3'],
                ['Power and ground', '5V and GND', 'RX5808 5V and GND']
            ],
            peripherals: [
                ['microSD (HSPI)', 'CS GPIO39, SCK GPIO36, MOSI GPIO35, MISO GPIO37'],
                ['Buzzer (passive 2.7 kHz PWM default)', 'GPIO6 (for a DC active buzzer, build with -DBUZZER_PASSIVE=0)'],
                ['WS2812 strip data (2 default, up to 64)', 'GPIO5 (external strip; onboard RGB LED pin varies by DevKitC-1 revision)'],
                ['Battery sense ADC (compiled in)', 'GPIO1 - external voltage divider sized for your pack is required']
            ],
            notesCommon: [
                { title: 'Use an N8 (no PSRAM) module only', text: 'The ESP32S3 target is built for 8 MB quad-flash N8 boards without octal PSRAM. On N8R8 or N16R8 modules, octal PSRAM reserves GPIO35 to GPIO37, which conflicts with the microSD SPI pins (MOSI/SCK/MISO).' },
                { title: 'Use the native USB-OTG port', text: 'DevKitC-1 boards have two USB sockets. Use the native USB port (labelled USB, not UART) for USB networking at http://192.168.7.1 and reliable web flashing.' },
                { title: 'Battery sense safety (GPIO1)', text: 'Do not connect a LiPo directly or use a 2:1 divider above 1S. Verify the scaled voltage at GPIO1 stays below 3.0 V at full pack charge with a multimeter before connecting.' }
            ],
            notesC5: [
                { title: 'C5 UART on GPIO43 / GPIO44', text: 'The ESP32S3 environment assigns C5 UART to GPIO43 (S3 TX) and GPIO44 (S3 RX), leaving the native USB-OTG port free for USB networking and serial diagnostics.' }
            ],
            notesRx5808: []
        },
        waveshare_eth: {
            label: 'Waveshare ESP32-S3-ETH',
            support: 'Shipping target (Web Flasher + Ethernet + USB networking 192.168.7.1)',
            flasherBoard: 'Waveshare ESP32-S3-ETH (16MB, Ethernet)',
            env: 'WaveshareS3ETH',
            flashSize: '16 MB (LittleFS offset 0x610000)',
            usbNet: true,
            batteryCompiled: false,
            receivers: ['c5', 'rx5808'],
            c5Tx: 'GPIO43 (Header pin 21)',
            c5Rx: 'GPIO44 (Header pin 22)',
            rx5808Pins: [
                ['RSSI (analogue)', 'GPIO1 (Header pin 25)', 'RX5808 RSSI'],
                ['CH1 / DATA', 'GPIO15 (Header pin 29)', 'RX5808 CH1'],
                ['CH2 / SELECT (LE)', 'GPIO16 (Header pin 32)', 'RX5808 CH2'],
                ['CH3 / CLOCK', 'GPIO17 (Header pin 34)', 'RX5808 CH3'],
                ['Power and ground', '5V and GND', 'RX5808 5V and GND']
            ],
            peripherals: [
                ['Wired Ethernet (W5500)', 'Onboard SPI2 (GPIO9-14 reserved); DHCP, Static IP, or 192.168.8.1 fallback'],
                ['microSD slot', 'Onboard slot (CS GPIO4, MISO GPIO5, MOSI GPIO6, SCK GPIO7 reserved)'],
                ['Buzzer (passive 2.7 kHz PWM default)', 'GPIO18 (Header pin 31)'],
                ['WS2812 LED (1 default, up to 64)', 'GPIO21 (onboard RGB LED and Header pin 35)'],
                ['Battery sense ADC (custom build only)', 'GPIO2 (Header pin 26) - NOT compiled into stock WaveshareS3ETH; requires custom build with -DENABLE_BATTERY_TEST=1 and an external divider']
            ],
            notesCommon: [
                { title: 'Ethernet and USB networking exclusion', text: 'USB networking on 192.168.7.1 pauses while an Ethernet cable has link. Disconnect the Ethernet cable before plugging into USB if you want 192.168.7.1.' },
                { title: 'Reserved onboard pins', text: 'Do not wire external peripherals to GPIO4-7 (microSD), GPIO9-14 (W5500 Ethernet), GPIO19-20 (USB), or GPIO33-37 (8 MB octal PSRAM).' }
            ],
            notesC5: [
                { title: 'Verified pairing', text: 'Waveshare ESP32-S3-ETH paired with Waveshare ESP32-C5-Zero (c5zero image, GPIO4 RX / GPIO5 TX) is hardware-qualified in C5MK v1.3.1.' }
            ],
            notesRx5808: []
        },
        xiao_plus: {
            label: 'Seeed XIAO ESP32S3 Plus (Community)',
            support: 'Community target (build from source; no USB networking)',
            flasherBoard: 'Build from source with PlatformIO (env: XIAOS3Plus)',
            env: 'XIAOS3Plus',
            flashSize: '16 MB (LittleFS offset 0x610000)',
            usbNet: false,
            batteryCompiled: true,
            receivers: ['c5', 'rx5808'],
            c5Tx: 'D3 (GPIO4)',
            c5Rx: 'D4 (GPIO5)',
            rx5808Pins: [
                ['RSSI (analogue)', 'D2 (GPIO3)', 'RX5808 RSSI'],
                ['CH1 / DATA', 'D4 (GPIO5)', 'RX5808 CH1'],
                ['CH2 / SELECT (LE)', 'D5 (GPIO6)', 'RX5808 CH2'],
                ['CH3 / CLOCK', 'D3 (GPIO4)', 'RX5808 CH3'],
                ['Power and ground', '5V and GND', 'RX5808 5V and GND']
            ],
            peripherals: [
                ['microSD (HSPI)', 'CS D1 (GPIO2), SCK D8 (GPIO7), MOSI D9 (GPIO8), MISO D10 (GPIO9)'],
                ['Buzzer (passive 2.7 kHz PWM default)', 'D6 (GPIO43)'],
                ['WS2812 LEDs (2 default, up to 64)', 'D7 (GPIO44)'],
                ['Battery sense ADC (compiled in)', 'D0 (GPIO1) - requires an external voltage divider sized for your pack']
            ],
            notesCommon: [
                { title: 'Community build target (no USB networking)', text: 'XIAOS3Plus is not part of the six-board v1.9.1 shipping bundle and does not compile USB networking (192.168.7.1). Connect over the FPVGate Wi-Fi hotspot (192.168.4.1) or your Wi-Fi network.' }
            ],
            notesC5: [
                { title: 'Shared pins with RX5808', text: 'Disconnect RX5808 control wires on D3/D4 when using an ESP32-C5 receiver.' }
            ],
            notesRx5808: []
        },
        lilygo: {
            label: 'LilyGO T-Energy S3 (Community)',
            support: 'Community target (build from source; no USB networking)',
            flasherBoard: 'Build from source with PlatformIO (env: LilyGOTEnergyS3)',
            env: 'LilyGOTEnergyS3',
            flashSize: '8 MB layout (LittleFS offset 0x410000)',
            usbNet: false,
            batteryCompiled: true,
            receivers: ['rx5808', 'c5'],
            c5Tx: 'GPIO43',
            c5Rx: 'GPIO44',
            rx5808Pins: [
                ['RSSI (analogue)', 'GPIO4', 'RX5808 RSSI'],
                ['CH1 / DATA', 'GPIO10', 'RX5808 CH1'],
                ['CH2 / SELECT (LE)', 'GPIO11', 'RX5808 CH2'],
                ['CH3 / CLOCK', 'GPIO12', 'RX5808 CH3'],
                ['Power and ground', '5V and GND', 'RX5808 5V and GND']
            ],
            peripherals: [
                ['microSD (HSPI)', 'CS GPIO39, SCK GPIO36, MOSI GPIO35, MISO GPIO37 (see PSRAM caveat below)'],
                ['Buzzer (passive 2.7 kHz PWM default)', 'GPIO5'],
                ['WS2812 LEDs (2 default, up to 64)', 'GPIO48'],
                ['Battery (1S 18650 onboard)', 'GPIO3 (built-in 100k/100k 2:1 divider for 1S 18650 cell only)']
            ],
            notesCommon: [
                { title: 'Community build target (no USB networking)', text: 'LilyGOTEnergyS3 is not part of the six-board v1.9.1 shipping bundle and does not compile USB networking (192.168.7.1). Connect over Wi-Fi.' },
                { title: 'Onboard octal PSRAM vs microSD pins', text: 'The LilyGO T-Energy S3 hardware includes 8 MB octal PSRAM wired to GPIO35 to GPIO37, which overlaps the default SD SPI pins (MOSI 35, SCK 36, MISO 37). The target disables PSRAM in firmware, but check board behaviour if adding an external SD breakout.' }
            ],
            notesC5: [],
            notesRx5808: []
        }
    };

    const DIVIDER_ROWS = [
        ['1S LiPo / 18650', '4.2 V', '10 kΩ', '10 kΩ', '2.0 (default)', '2.10 V'],
        ['2S LiPo', '8.4 V', '22 kΩ', '10 kΩ', '3.2', '2.63 V'],
        ['3S LiPo', '12.6 V', '33 kΩ', '10 kΩ', '4.3', '2.93 V'],
        ['4S LiPo', '16.8 V', '47 kΩ', '10 kΩ', '5.7', '2.95 V'],
        ['6S LiPo', '25.2 V', '100 kΩ', '10 kΩ', '11.0', '2.29 V']
    ];

    function esc(str) {
        return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    }

    function renderNotes(notes) {
        if (!notes || !notes.length) return '';
        return '<div class="hw-notes-grid">' + notes.map(n =>
            `<div class="hw-note-card"><strong>${esc(n.title)}</strong>${esc(n.text)}</div>`
        ).join('') + '</div>';
    }

    function renderTable(headers, rows) {
        const th = headers.map(h => `<th>${esc(h)}</th>`).join('');
        const tr = rows.map(r => '<tr>' + r.map(c => `<td>${esc(c)}</td>`).join('') + '</tr>').join('');
        return `<div class="wiring-table-scroll"><table><thead><tr>${th}</tr></thead><tbody>${tr}</tbody></table></div>`;
    }

    function initConfigurator() {
        const container = document.getElementById('wiring-diagram-container');
        if (!container) return;

        // Hide static no-JS fallback tables once the interactive selector mounts
        const fallback = document.getElementById('wiring-static-fallback');
        if (fallback) fallback.hidden = true;

        const params = new URLSearchParams(window.location.search);
        const state = {
            mode: params.get('mode') === 'prebuilt' ? 'prebuilt' : 'diy',
            prebuilt: PREBUILT[params.get('prebuilt')] ? params.get('prebuilt') : 'c5mkaio',
            host: DIY_HOSTS[params.get('host')] ? params.get('host') : 'xiao_s3',
            receiver: params.get('rx') === 'rx5808' ? 'rx5808' : 'c5',
            c5: C5_RECEIVERS[params.get('c5')] ? params.get('c5') : 'xiaoc5'
        };

        const inSubdir = location.pathname.includes('/docs-mockups/') || location.pathname.includes('/docs/');
        const assetPrefix = inSubdir ? '../' : '';
        const flasherHref = assetPrefix + 'flasher.html';
        const printsHref = assetPrefix + 'print-files.html';
        const c5FlasherHref = assetPrefix + 'c5.html#flasher';
        const connectHref = inSubdir ? 'networking.html' : '#networking';

        function schematicIdFor(hostKey, rxKey) {
            const hostMap = {
                xiao_s3: 'xiao-s3',
                xiao_plus: 'xiao-s3',
                devkitc1: 'devkitc1',
                waveshare_eth: 'waveshare-eth',
                lilygo: 'lilygo'
            };
            const h = hostMap[hostKey];
            return h ? `schematic-${h}-${rxKey}` : null;
        }

        function syncUrl() {
            const p = new URLSearchParams();
            p.set('mode', state.mode);
            if (state.mode === 'prebuilt') {
                p.set('prebuilt', state.prebuilt);
            } else {
                p.set('host', state.host);
                p.set('rx', state.receiver);
                if (state.receiver === 'c5') p.set('c5', state.c5);
            }
            const nextUrl = `${window.location.pathname}?${p.toString()}${window.location.hash}`;
            try { history.replaceState(null, '', nextUrl); } catch (_) {}
        }

        function render() {
            const hostObj = DIY_HOSTS[state.host];
            if (!hostObj.receivers.includes(state.receiver)) {
                state.receiver = hostObj.receivers[0];
            }
            syncUrl();

            const modePills = [
                ['prebuilt', 'Prebuilt gate'],
                ['diy', 'DIY build']
            ].map(([val, lbl]) =>
                `<button type="button" class="hw-pill" data-hw-mode="${val}" aria-pressed="${state.mode === val}">${esc(lbl)}</button>`
            ).join('');

            let extraControls = '';
            if (state.mode === 'prebuilt') {
                const pills = [
                    ['c5mkaio', 'C5MK AIO'],
                    ['novacore', 'Novacore AIO']
                ].map(([val, lbl]) =>
                    `<button type="button" class="hw-pill" data-hw-prebuilt="${val}" aria-pressed="${state.prebuilt === val}">${esc(lbl)}</button>`
                ).join('');
                extraControls = `<div class="hw-config-group"><label>2. Prebuilt model</label><div class="hw-config-pills">${pills}</div></div>`;
            } else {
                const hostOptions = Object.entries(DIY_HOSTS).map(([k, v]) =>
                    `<option value="${k}"${state.host === k ? ' selected' : ''}>${esc(v.label)}</option>`
                ).join('');
                const rxPills = hostObj.receivers.map(rx => {
                    const lbl = rx === 'c5' ? 'ESP32-C5 (Multi-pilot)' : 'RX5808 (Single-pilot)';
                    return `<button type="button" class="hw-pill" data-hw-rx="${rx}" aria-pressed="${state.receiver === rx}">${esc(lbl)}</button>`;
                }).join('');
                let c5Picker = '';
                if (state.receiver === 'c5') {
                    const c5Opts = Object.entries(C5_RECEIVERS).map(([k, v]) =>
                        `<option value="${k}"${state.c5 === k ? ' selected' : ''}>${esc(v.label)}</option>`
                    ).join('');
                    c5Picker = `
                        <div class="hw-config-group">
                            <label for="hwC5Select">4. C5 receiver board</label>
                            <select id="hwC5Select" class="board-dropdown">${c5Opts}</select>
                        </div>`;
                }
                extraControls = `
                    <div class="hw-config-group">
                        <label for="hwHostSelect">2. S3 host board</label>
                        <select id="hwHostSelect" class="board-dropdown">${hostOptions}</select>
                    </div>
                    <div class="hw-config-group">
                        <label>3. Receiver type</label>
                        <div class="hw-config-pills">${rxPills}</div>
                    </div>${c5Picker}`;
            }

            let details = '';
            if (state.mode === 'prebuilt') {
                const g = PREBUILT[state.prebuilt];
                details = `
                    <div class="wiring-content">
                        <div class="hw-result-head">
                            <h3>${esc(g.title)}</h3>
                            <button type="button" class="audio-play-btn" data-hw-copy>Copy link to this setup</button>
                        </div>
                        <p>${esc(g.summary)}</p>
                        <p><strong>Web Flasher target:</strong> <code>${esc(g.flasherBoard)}</code> (PlatformIO env <code>${esc(g.env)}</code>)<br>
                        ${g.c5Image ? `<strong>C5 receiver image:</strong> <code>${esc(g.c5Image)}</code><br>` : ''}
                        <strong>Onboard peripherals:</strong> ${esc(g.leds)}<br>
                        <strong>Battery monitor:</strong> ${esc(g.battery)}</p>
                        ${renderNotes(g.notes)}
                        <p><a href="${connectHref}" class="btn btn-primary">Connect to your gate</a> <a href="${flasherHref}" class="btn btn-secondary">Open Web Flasher</a></p>
                    </div>`;
            } else {
                const isC5 = state.receiver === 'c5';
                const c5Obj = C5_RECEIVERS[state.c5];
                const titleText = isC5
                    ? `${hostObj.label} + ${c5Obj.label}`
                    : `${hostObj.label} + RX5808 (SPI-modded)`;
                const pinRows = isC5 ? [
                    ['S3 TX -> C5 RX (UART1 921600 8N1)', hostObj.c5Tx, `${c5Obj.rxPin} (C5 RX)`],
                    ['S3 RX <- C5 TX (UART1 921600 8N1)', hostObj.c5Rx, `${c5Obj.txPin} (C5 TX)`],
                    ['Power (5 V rail)', '5V / VUSB', 'C5 5V / VUSB (never S3 3V3)'],
                    ['Ground', 'GND', 'C5 GND (shared ground required)']
                ] : hostObj.rx5808Pins;

                const prePinBanner = isC5
                    ? `<div class="info-box"><p><strong>Required C5MK v1.3.1 image:</strong> <code>${esc(c5Obj.image)}</code>. ${esc(c5Obj.qualification)}. <a href="${c5FlasherHref}">Flash C5 Radio</a>.</p></div>`
                    : `<div class="warning-box"><p><strong>SPI modification required before wiring.</strong> Stock RX5808 modules use parallel channel switches; complete the <a href="https://sheaivey.github.io/rx5808-pro-diversity/docs/rx5808-spi-mod.html" target="_blank" rel="noopener">RX5808 SPI mod</a> first, then verify after assembly with <strong>Configuration &rarr; Diagnostics &rarr; Run SPI Mod Test</strong>.</p></div>`;

                const notes = [
                    ...hostObj.notesCommon,
                    ...(isC5 ? [{ title: `C5 receiver (${c5Obj.image})`, text: c5Obj.note }, ...hostObj.notesC5] : hostObj.notesRx5808)
                ];

                const dividerSection = hostObj.batteryCompiled ? `
                        <h4>External battery voltage divider sizing (optional)</h4>
                        <p>Circuit: <code>Battery+ &rarr; R1 &rarr; [ADC pin] &rarr; R2 &rarr; GND</code>. Set <strong>Voltage Divider Ratio</strong> to <code>(R1 + R2) / R2</code> in Configuration &rarr; Receiver &amp; battery. Changing the software ratio scales the displayed voltage only; it does not protect the ADC pin from overvoltage. Measure the divider output with a multimeter before connecting it to the S3.</p>
                        ${renderTable(['Pack', 'Full charge', 'R1 (to Bat+)', 'R2 (to GND)', 'Firmware ratio', 'Max ADC pin V'], DIVIDER_ROWS)}
                ` : '';

                const schemId = schematicIdFor(state.host, state.receiver);
                const schemPng = schemId ? `${assetPrefix}images/docs/wiring/${schemId}.png` : null;
                const schemWebp = schemId ? `${assetPrefix}images/docs/wiring/${schemId}.webp` : null;
                const schemSvg = schemId ? `${assetPrefix}wiring/schematics/${schemId}.svg` : null;
                const schematicBlock = schemId ? `
                        <h4>Wiring schematic</h4>
                        <figure class="hw-schematic-figure">
                            <a href="${schemPng}" target="_blank" rel="noopener" aria-label="Open full-size schematic for ${esc(titleText)}">
                                <picture>
                                    <source srcset="${schemWebp}" type="image/webp">
                                    <img src="${schemPng}" width="2160" height="1320" alt="Wiring schematic for ${esc(titleText)}" loading="lazy" decoding="async">
                                </picture>
                            </a>
                            <figcaption>Verified schematic for <strong>${esc(hostObj.env)}</strong> (FPVGate v1.9.1-rc.2). <a href="${schemPng}" target="_blank" rel="noopener">Open full-size PNG</a> &middot; <a href="${schemSvg}" target="_blank" rel="noopener">Open vector SVG</a></figcaption>
                        </figure>` : '';

                details = `
                    <div class="wiring-content">
                        <div class="hw-result-head">
                            <h3>${esc(titleText)}</h3>
                            <button type="button" class="audio-play-btn" data-hw-copy>Copy link to this wiring</button>
                        </div>
                        <p><strong>Support tier:</strong> ${esc(hostObj.support)}<br>
                        <strong>Firmware target:</strong> <code>${esc(hostObj.flasherBoard)}</code> (PlatformIO env <code>${esc(hostObj.env)}</code>, ${esc(hostObj.flashSize)})</p>
                        ${prePinBanner}
                        ${schematicBlock}
                        <h4>Receiver connections (3.3 V logic)</h4>
                        ${renderTable(['Signal and direction', 'S3 host pin', 'Receiver pin'], pinRows)}
                        <h4>Optional peripherals</h4>
                        ${renderTable(['Peripheral', 'S3 host pins and notes'], hostObj.peripherals)}
                        ${dividerSection}
                        <h4>Key notes for this setup</h4>
                        ${renderNotes(notes)}
                        <h4>Build and upload from source (PlatformIO, repository root)</h4>
                        <pre><code>pio run -e ${esc(hostObj.env)}\npio run -e ${esc(hostObj.env)} -t buildfs\npio run -e ${esc(hostObj.env)} -t upload\npio run -e ${esc(hostObj.env)} -t uploadfs\npio device monitor -e ${esc(hostObj.env)}</code></pre>
                        <p>Back up saved races before running <code>-t uploadfs</code> because uploading LittleFS replaces stored filesystem data. <a href="${printsHref}?board=${esc(state.host)}">Browse 3D print enclosures</a> or <a href="${flasherHref}">open the Web Flasher</a>.</p>
                    </div>`;
            }

            container.innerHTML = `
                <div class="hw-config">
                    <div class="hw-config-row">
                        <div class="hw-config-group">
                            <label>1. Build type</label>
                            <div class="hw-config-pills">${modePills}</div>
                        </div>
                        ${extraControls}
                    </div>
                </div>
                ${details}`;

            container.querySelectorAll('[data-hw-mode]').forEach(btn => {
                btn.addEventListener('click', () => { state.mode = btn.dataset.hwMode; render(); });
            });
            container.querySelectorAll('[data-hw-prebuilt]').forEach(btn => {
                btn.addEventListener('click', () => { state.prebuilt = btn.dataset.hwPrebuilt; render(); });
            });
            container.querySelectorAll('[data-hw-rx]').forEach(btn => {
                btn.addEventListener('click', () => { state.receiver = btn.dataset.hwRx; render(); });
            });
            const sel = container.querySelector('#hwHostSelect');
            if (sel) sel.addEventListener('change', () => { state.host = sel.value; render(); });
            const c5Sel = container.querySelector('#hwC5Select');
            if (c5Sel) c5Sel.addEventListener('change', () => { state.c5 = c5Sel.value; render(); });
            const copyBtn = container.querySelector('[data-hw-copy]');
            if (copyBtn) {
                copyBtn.addEventListener('click', () => {
                    navigator.clipboard?.writeText(window.location.href).then(() => {
                        copyBtn.textContent = 'Link copied';
                        setTimeout(() => { copyBtn.textContent = state.mode === 'prebuilt' ? 'Copy link to this setup' : 'Copy link to this wiring'; }, 1600);
                    }).catch(() => {});
                });
            }
        }

        render();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initConfigurator);
    } else {
        initConfigurator();
    }
})();
