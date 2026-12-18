const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const boards = {
    esp32s3: 'ESP32S3',
    fpvgateaio: 'FPVGateAIO',
    fpvgatesolo: 'FPVGateSolo',
    seeedxiaos3: 'SeeedXIAOESP32S3',
    xiaos3plus: 'XIAOS3Plus'
};

function flasherContext() {
    const elements = new Map();
    const context = vm.createContext({
        URL, console: { log() {}, error() {} }, navigator: { serial: {} },
        window: { location: { href: 'https://fpvgate.xyz/flasher.html' } },
        document: {
            addEventListener() {},
            getElementById(id) {
                if (!elements.has(id)) elements.set(id, { style: {}, textContent: '' });
                return elements.get(id);
            }
        }
    });
    vm.runInContext(fs.readFileSync(path.join(root, 'flasher.js'), 'utf8'), context);
    return context;
}

for (const tag of ['v1.8.3', 'v1.8.4']) {
    test(`${tag} manifests point to all 20 images with matching partition offsets`, () => {
        const context = flasherContext();
        for (const [id, directory] of Object.entries(boards)) {
            vm.runInContext(`selectedBoard = '${id}'; selectedVersion = { tag_name: '${tag}' };`, context);
            assert.equal(vm.runInContext('updateFlashInfo()', context), true);
            const manifest = vm.runInContext('generateManifest()', context);
            const parts = manifest.builds[0].parts;
            assert.deepEqual(Array.from(parts, p => p.offset), [0, 0x8000, 0x10000, id === 'xiaos3plus' ? 0x610000 : 0x410000]);
            for (const part of parts) {
                const url = new URL(part.path);
                assert.equal(url.origin, 'https://fpvgate.xyz');
                assert.equal(path.posix.dirname(url.pathname), `/firmware/${tag}/${directory}`);
                assert.ok(fs.statSync(path.join(root, url.pathname)).size > 0);
            }
            const partitionData = fs.readFileSync(path.join(root, `firmware/${tag}`, directory, 'partitions.bin'));
            let filesystem;
            for (let offset = 0; offset + 32 <= partitionData.length && partitionData.readUInt16LE(offset) === 0x50aa; offset += 32) {
                if (partitionData[offset + 2] === 1 && partitionData[offset + 3] === 0x82) {
                    filesystem = { offset: partitionData.readUInt32LE(offset + 4), size: partitionData.readUInt32LE(offset + 8) };
                }
            }
            assert.ok(filesystem);
            assert.equal(parts[3].offset, filesystem.offset);
            assert.equal(fs.statSync(path.join(root, `firmware/${tag}`, directory, 'littlefs.bin')).size, filesystem.size);
            const firmware = fs.readFileSync(path.join(root, `firmware/${tag}`, directory, 'firmware.bin'));
            assert.ok(firmware.includes(Buffer.from(`${tag.slice(1)}\0`)));
        }
    });

    test(`unsupported ${tag} boards cannot start flashing`, () => {
        const context = flasherContext();
        for (const id of ['esp32s3supermini', 'lilygo', 'esp32c3', 'wavesharelcd2', 'novablade']) {
            vm.runInContext(`selectedBoard = '${id}'; selectedVersion = { tag_name: '${tag}' }; updateFlashSection();`, context);
            assert.equal(context.document.getElementById('flash-section').style.display, 'none');
            assert.match(context.document.getElementById('error-message').textContent, /has no build/);
        }
    });
}

test('Multi Alpha index and manifests expose only the five packaged boards', () => {
    const tag = 'v1.9.0-Multi-Alpha-1';
    const index = JSON.parse(fs.readFileSync(path.join(root, 'preRelease/index.json'), 'utf8'));
    assert.ok(index.versions.some(version => version.tag === tag));
    const context = flasherContext();
    for (const [id, directory] of Object.entries(boards)) {
        vm.runInContext(`selectedBoard = '${id}'; selectedVersion = { tag_name: '${tag}', isLocalPreRelease: true };`, context);
        assert.equal(vm.runInContext('updateFlashInfo()', context), true);
        const parts = vm.runInContext('generateManifest().builds[0].parts', context);
        assert.deepEqual(Array.from(parts, p => p.offset), [0, 0x8000, 0x10000, id === 'xiaos3plus' ? 0x610000 : 0x410000]);
        for (const part of parts) {
            const url = new URL(part.path);
            assert.equal(path.posix.dirname(url.pathname), `/preRelease/${tag}/${directory}`);
            assert.ok(fs.statSync(path.join(root, url.pathname)).size > 0);
        }
        const firmware = fs.readFileSync(path.join(root, 'preRelease', tag, directory, 'firmware.bin'));
        assert.ok(firmware.includes(Buffer.from('1.9.0\0')));
        assert.ok(firmware.includes(Buffer.from('Multi-Alpha-1\0')));
    }
    for (const id of ['esp32s3supermini', 'lilygo', 'esp32c3', 'wavesharelcd2', 'novablade']) {
        vm.runInContext(`selectedBoard = '${id}'; selectedVersion = { tag_name: '${tag}', isLocalPreRelease: true }; updateFlashSection();`, context);
        assert.equal(context.document.getElementById('flash-section').style.display, 'none');
    }
});

function checkMultiAlphaRelease(tag, stage, packaged, unpackaged) {
    const index = JSON.parse(fs.readFileSync(path.join(root, 'preRelease/index.json'), 'utf8'));
    assert.ok(index.versions.some(v => v.tag === tag));
    const context = flasherContext();
    for (const [id, directory] of Object.entries(packaged)) {
        vm.runInContext(`selectedBoard = '${id}'; selectedVersion = { tag_name: '${tag}', isLocalPreRelease: true };`, context);
        assert.equal(vm.runInContext('updateFlashInfo()', context), true);
        const parts = vm.runInContext('generateManifest().builds[0].parts', context);
        const base = path.join(root, 'preRelease', tag, directory);
        assert.deepEqual(Array.from(parts, p => p.offset), [0, 0x8000, 0x10000, id === 'waveshares3eth' ? 0x610000 : 0x410000]);
        for (const part of parts) {
            const url = new URL(part.path);
            assert.equal(path.posix.dirname(url.pathname), `/preRelease/${tag}/${directory}`);
            assert.ok(fs.statSync(path.join(root, url.pathname)).size > 0);
        }
        const table = fs.readFileSync(path.join(base, 'partitions.bin'));
        let filesystem;
        for (let offset = 0; offset + 32 <= table.length && table.readUInt16LE(offset) === 0x50aa; offset += 32) {
            if (table[offset + 2] === 1 && table[offset + 3] === 0x82) {
                filesystem = { offset: table.readUInt32LE(offset + 4), size: table.readUInt32LE(offset + 8) };
            }
        }
        assert.ok(filesystem);
        assert.equal(parts[3].offset, filesystem.offset);
        assert.equal(fs.statSync(path.join(base, 'littlefs.bin')).size, filesystem.size);
        const firmware = fs.readFileSync(path.join(base, 'firmware.bin'));
        assert.ok(firmware.includes(Buffer.from('1.9.0\0')));
        assert.ok(firmware.includes(Buffer.from(`${stage}\0`)));
        if (tag === 'v1.9.0-alpha-5') {
            assert.ok(firmware.includes(Buffer.from(`${directory}\0`)), 'Firmware must identify the selected board');
            assert.ok(firmware.includes(Buffer.from('gateManaged')), 'Must contain the integrated gate race controller');
        }
    }
    for (const id of unpackaged) {
        vm.runInContext(`selectedBoard = '${id}'; selectedVersion = { tag_name: '${tag}', isLocalPreRelease: true }; updateFlashSection();`, context);
        assert.equal(context.document.getElementById('flash-section').style.display, 'none');
    }
}

test('Alpha-2 offers four boards with complete images and correct partition offsets', () => {
    checkMultiAlphaRelease('v1.9.0-Multi-Alpha-2', 'Multi-Alpha-2',
        { seeedxiaos3: 'SeeedXIAOESP32S3', fpvgatesolo: 'FPVGateSolo', fpvgateaio: 'FPVGateAIO', waveshares3eth: 'WaveshareS3ETH' },
        ['esp32s3', 'xiaos3plus', 'esp32s3supermini', 'esp32c3', 'lilygo', 'wavesharelcd2', 'novablade']);
});

test('Alpha-3 offers the XIAO S3 and S3-ETH only', () => {
    checkMultiAlphaRelease('v1.9.0-Multi-Alpha-3', 'Multi-Alpha-3',
        { seeedxiaos3: 'SeeedXIAOESP32S3', waveshares3eth: 'WaveshareS3ETH' },
        ['fpvgateaio', 'fpvgatesolo', 'esp32s3', 'xiaos3plus', 'esp32s3supermini', 'esp32c3', 'lilygo', 'wavesharelcd2', 'novablade']);
});

test('Alpha-4 offers the XIAO S3 and S3-ETH only', () => {
    const index = JSON.parse(fs.readFileSync(path.join(root, 'preRelease/index.json'), 'utf8'));
    assert.ok(index.versions.some(version => version.tag === 'v1.9.0-Alpha-4'));
    checkMultiAlphaRelease('v1.9.0-Alpha-4', 'Alpha-4',
        { seeedxiaos3: 'SeeedXIAOESP32S3', waveshares3eth: 'WaveshareS3ETH' },
        ['fpvgateaio', 'fpvgatesolo', 'esp32s3', 'xiaos3plus', 'esp32s3supermini', 'esp32c3', 'lilygo', 'wavesharelcd2', 'novablade']);
    assert.ok(fs.existsSync(path.join(root, 'preRelease/v1.9.0-Alpha-4/boot_app0.bin')));
});

test('Alpha-5 images remain available for all six boards', () => {
    const index = JSON.parse(fs.readFileSync(path.join(root, 'preRelease/index.json'), 'utf8'));
    assert.ok(index.versions.some(version => version.tag === 'v1.9.0-alpha-5'));
    checkMultiAlphaRelease('v1.9.0-alpha-5', 'alpha-5',
        { seeedxiaos3: 'SeeedXIAOESP32S3', waveshares3eth: 'WaveshareS3ETH', esp32s3: 'ESP32S3', fpvgateaio: 'FPVGateAIO', fpvgatesolo: 'FPVGateSolo', fpvgatec5mkaio: 'FPVGateC5MKAIO' },
        ['xiaos3plus', 'esp32s3supermini', 'esp32c3', 'lilygo', 'wavesharelcd2', 'novablade']);
    assert.ok(fs.existsSync(path.join(root, 'preRelease/v1.9.0-alpha-5/boot_app0.bin')));
    const build = JSON.parse(fs.readFileSync(path.join(root, 'preRelease/v1.9.0-alpha-5/BUILD_INFO.json'), 'utf8'));
    assert.equal(build.build, 'integrated-six-board-refresh');
    assert.equal(build.boards.length, 6);
    assert.equal(build.hardwareQualified, false);
    assert.match(build.sourceCommit, /^[0-9a-f]{40}$/);
});

test('C5MK AIO has a distinct board identity, is standard, and refuses unbuilt releases', () => {
    const context = flasherContext();
    assert.equal(vm.runInContext("EXTRA_BOARDS.find(b => b.value === 'fpvgatec5mkaio').expert_mode", context), 0);
    assert.equal(vm.runInContext('BOARD_CONFIGS.fpvgatec5mkaio.modernFirmwareDir', context), 'FPVGateC5MKAIO');
    const image = fs.readFileSync(path.join(root, 'preRelease/v1.9.0-alpha-5/FPVGateC5MKAIO/firmware.bin'));
    assert.ok(image.includes(Buffer.from('FPVGateC5MKAIO\0')));
    assert.ok(!image.includes(Buffer.from('/api/c5/pintest')));
    for (const tag of ['v1.7.2', 'v1.8.4', 'v1.9.0-Alpha-4']) {
        vm.runInContext(`selectedBoard = 'fpvgatec5mkaio'; selectedVersion = { tag_name: '${tag}' }; updateFlashSection();`, context);
        assert.equal(context.document.getElementById('flash-section').style.display, 'none');
        assert.match(context.document.getElementById('error-message').textContent, /no build/);
    }
});

test('the S3-ETH is tested and offered without expert mode', () => {
    const context = flasherContext();
    assert.doesNotMatch(vm.runInContext('BOARD_CONFIGS.waveshares3eth.name', context), /UNTESTED/);
    assert.equal(vm.runInContext("EXTRA_BOARDS.find(b => b.value === 'waveshares3eth').expert_mode", context), 0);
});

test('Multi Alpha SD setup reuses the stable SD archive', () => {
    const context = vm.createContext({
        window: { location: { origin: 'https://fpvgate.xyz' } },
        document: { addEventListener() {} }
    });
    vm.runInContext(fs.readFileSync(path.join(root, 'sdcard-flasher.js'), 'utf8'), context);
    assert.equal(vm.runInContext("getSDCardUrl('v1.9.0-Multi-Alpha-1')", context), 'https://fpvgate.xyz/firmware/v1.8.3/SD_Card.zip');
    assert.equal(vm.runInContext("getSDCardUrl('v1.9.0-Multi-Alpha-2')", context), 'https://fpvgate.xyz/firmware/v1.8.3/SD_Card.zip');
    assert.equal(vm.runInContext("getSDCardUrl('v1.9.0-Multi-Alpha-3')", context), 'https://fpvgate.xyz/firmware/v1.8.3/SD_Card.zip');
    assert.equal(vm.runInContext("getSDCardUrl('v1.9.0-Alpha-4')", context), 'https://fpvgate.xyz/firmware/v1.8.3/SD_Card.zip');
    assert.equal(vm.runInContext("getSDCardUrl('v1.9.0-alpha-5')", context), 'https://fpvgate.xyz/firmware/v1.8.3/SD_Card.zip');
    assert.equal(vm.runInContext("getSDCardUrl('v1.9.0-alpha-6')", context), 'https://fpvgate.xyz/firmware/v1.8.3/SD_Card.zip');
    assert.equal(vm.runInContext("getSDCardUrl('v1.9.0')", context), 'https://fpvgate.xyz/firmware/v1.8.3/SD_Card.zip');
    assert.equal(vm.runInContext("getSDCardUrl('v1.9.1-rc.1')", context), 'https://fpvgate.xyz/firmware/v1.8.3/SD_Card.zip');
    assert.equal(vm.runInContext("getSDCardUrl('v1.9.1-rc.2')", context), 'https://fpvgate.xyz/firmware/v1.8.3/SD_Card.zip');
    assert.equal(vm.runInContext("getSDCardUrl('v1.9.1')", context), 'https://fpvgate.xyz/firmware/v1.8.3/SD_Card.zip');
    assert.equal(vm.runInContext("getSDCardUrl('v1.8.3')", context), 'https://fpvgate.xyz/firmware/v1.8.3/SD_Card.zip');
    assert.equal(vm.runInContext("getSDCardUrl('v1.8.4')", context), 'https://fpvgate.xyz/firmware/v1.8.3/SD_Card.zip');
    assert.equal(vm.runInContext("getSDCardUrl('v1.7.2')", context), 'https://fpvgate.xyz/firmware/v1.7.2/SD_Card.zip');
});

test('older firmware and pre-release manifests keep their existing paths', () => {
    const context = flasherContext();
    for (const [tag, prerelease, suffix] of [
        ['v1.7.2', false, 'firmware/v1.7.2/FPVGate-AIO-V3/FPVGate_AIO_V3_filesystem.bin'],
        ['v1.7.3', false, 'firmware/v1.7.3/FPVGateAIO/littlefs.bin'],
        ['v1.8.0-rc-3', true, 'preRelease/v1.8.0-rc-3/FPVGateAIO/littlefs.bin']
    ]) {
        vm.runInContext(`selectedBoard = 'fpvgateaio'; selectedVersion = { tag_name: '${tag}', isLocalPreRelease: ${prerelease} };`, context);
        assert.equal(vm.runInContext('generateManifest().builds[0].parts[3].path', context), `https://fpvgate.xyz/${suffix}`);
        assert.ok(fs.existsSync(path.join(root, suffix)));
    }
});

test('SD ZIP and refreshed flasher script references are present', () => {
    const zip = fs.readFileSync(path.join(root, 'firmware/v1.8.3/SD_Card.zip'));
    assert.equal(zip.readUInt32LE(0), 0x04034b50);
    assert.ok(zip.includes(Buffer.from('voice_default_en')));
    assert.match(fs.readFileSync(path.join(root, 'flasher.html'), 'utf8'), /flasher\.js\?v=1\.9\.1-2"/);
    assert.match(fs.readFileSync(path.join(root, 'flasher.js'), 'utf8'), /import\('\.\/esp-flasher\.js\?v=1\.9\.1-esptool-0\.7\.0'\)/);
    assert.match(fs.readFileSync(path.join(root, 'esp-flasher.js'), 'utf8'), /from '\.\/vendor\/c5\/esptool-js-0\.7\.0\.js'/);
});

for (const mode of ['existing bootloader', 'previously authorised USB replacement', 'first-time USB replacement']) {
    test(`shared flasher connects through ${mode}`, async () => {
        const bootloader = { getInfo: () => ({ usbVendorId: 0x303a }), async close() {} };
        const networkPort = { getInfo: () => ({ usbVendorId: 0x2886 }), async close() {} };
        let picks = 0;
        let notices = 0;
        let nowCalls = 0;
        const context = vm.createContext({
            console: { log() {} }, setTimeout,
            Date: mode === 'first-time USB replacement' ? { now: () => nowCalls++ === 0 ? 0 : 9000 } : Date,
            navigator: { serial: {
                async requestPort(options) {
                    picks++;
                    if (picks === 1) return mode === 'existing bootloader' ? bootloader : networkPort;
                    assert.equal(options.filters[0].usbVendorId, 0x303a);
                    return bootloader;
                },
                async getPorts() { return [bootloader]; }
            } },
            Transport: class {
                constructor(port) { this.port = port; }
                async disconnect() {}
            },
            ESPLoader: class {
                constructor(options) { this.transport = options.transport; }
                async main() {
                    if (this.transport.port === networkPort) throw new Error('USB device disconnected');
                    return 'ESP32-S3';
                }
            }
        });
        const source = fs.readFileSync(path.join(root, 'esp-flasher.js'), 'utf8')
            .replace(/^import .*;\r?\n/m, '').replace('export class CustomESPFlasher', 'class CustomESPFlasher');
        vm.runInContext(source, context);
        const flasher = vm.runInContext('new CustomESPFlasher()', context);
        flasher.setHandlers({ onNeedsPort: () => notices++ });
        assert.equal(await flasher.connect(), 'ESP32-S3');
        assert.equal(flasher.port, bootloader);
        assert.equal(picks, mode === 'first-time USB replacement' ? 2 : 1);
        assert.equal(notices, mode === 'first-time USB replacement' ? 1 : 0);
    });
}

function resetTestFlasher(fetchFile = async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(4) })) {
    const context = vm.createContext({
        console: { log() {} }, Uint8Array,
        fetch: fetchFile
    });
    const source = fs.readFileSync(path.join(root, 'esp-flasher.js'), 'utf8')
        .replace(/^import .*;\r?\n/m, '').replace('export class CustomESPFlasher', 'class CustomESPFlasher');
    vm.runInContext(source, context);
    return vm.runInContext('new CustomESPFlasher()', context);
}

test('same-version refreshes never reuse browser-cached firmware or filesystem', async () => {
    const calls = [];
    const flasher = resetTestFlasher(async (url, options) => {
        calls.push({ url, cache: options.cache });
        return { ok: true, arrayBuffer: async () => new ArrayBuffer(4) };
    });
    flasher.setHandlers({});
    flasher.esploader = { async writeFlash() {}, async hardReset() {} };
    await flasher.flash({ builds: [{ parts: [
        { path: 'firmware.bin', offset: 0x10000 },
        { path: 'littlefs.bin', offset: 0x410000 }
    ] }] });
    assert.deepEqual(calls, [
        { url: 'firmware.bin', cache: 'no-store' },
        { url: 'littlefs.bin', cache: 'no-store' }
    ]);
});

test('successful writes followed by a USB reset error still complete', async () => {
    const flasher = resetTestFlasher();
    const logs = [];
    let completed = 0;
    let failed = 0;
    let progress;
    flasher.setHandlers({
        onComplete: () => completed++, onError: () => failed++, onLog: message => logs.push(message),
        onProgress: (percent, status) => { progress = { percent, status }; }
    });
    flasher.esploader = {
        async writeFlash() {},
        async after() { throw new Error('Failed to set signals: 0x80004005'); }
    };
    await flasher.flash({ builds: [{ parts: [{ path: 'firmware.bin', offset: 0x10000 }] }] });
    assert.equal(completed, 1);
    assert.equal(failed, 0);
    assert.equal(progress.percent, 100);
    assert.match(progress.status, /unplug and reconnect/);
    assert.ok(logs.some(message => message.includes('All files were written')));
});

test('a flash clears otadata so the gate starts app0, not an old app1', async () => {
    const flasher = resetTestFlasher();
    let written;
    flasher.setHandlers({});
    flasher.esploader = { async writeFlash(options) { written = options.fileArray; }, async after() {} };
    await flasher.flash({ builds: [{ parts: [{ path: 'firmware.bin', offset: 0x10000 }] }] });
    for (const file of written) assert.ok(file.data instanceof Uint8Array);
    const otadata = written.find(file => file.address === 0xe000);
    assert.ok(otadata);
    assert.equal(otadata.data.length, 0x2000);
    assert.ok(otadata.data.every(byte => byte === 0xff));
});

test('full chip erase handles split sub-view SLIP responses over USB-Serial-JTAG', async () => {
    const { ESPLoader, Transport } = await import('../vendor/c5/esptool-js-0.7.0.js');
    let enqueue;
    const readable = new ReadableStream({
        start(controller) { enqueue = chunk => controller.enqueue(chunk); }
    });
    const sendByteInLargerBuffer = byte => {
        const backing = new Uint8Array(64);
        backing[0] = byte;
        enqueue(backing.subarray(0, 1));
    };
    const writable = new WritableStream({
        write(chunk) {
            if (chunk.includes(0xd0)) {
                for (const b of [0xc0, 0x01, 0xd0, 0x02, 0x00, 0x00, 0x00, 0x00, 0x00]) {
                    sendByteInLargerBuffer(b);
                }
                setTimeout(() => {
                    for (const b of [0x00, 0x00, 0xc0]) sendByteInLargerBuffer(b);
                }, 50);
            }
        }
    });
    const port = {
        readable, writable,
        getInfo: () => ({ usbVendorId: 0x303a, usbProductId: 0x1001 }),
        async open() {},
        async close() {},
        async setSignals() {}
    };
    const transport = new Transport(port, false);
    await transport.connect(115200);
    transport.readLoop();
    const loader = new ESPLoader({
        transport, baudrate: 115200, romBaudrate: 115200,
        terminal: { clean() {}, write() {}, writeLine() {} }
    });
    loader.IS_STUB = true;
    loader.CHIP_ERASE_TIMEOUT = 1000;
    await loader.eraseFlash();
    await transport.disconnect();
});

test('a full erase leaves otadata to the erase', async () => {
    const flasher = resetTestFlasher();
    let written;
    flasher.setHandlers({});
    flasher.esploader = { async eraseFlash() {}, async writeFlash(options) { written = options.fileArray; }, async hardReset() {} };
    await flasher.flash({ builds: [{ parts: [{ path: 'firmware.bin', offset: 0x10000 }] }] }, true);
    assert.equal(written.some(file => file.address === 0xe000), false);
});

test('write errors still fail without resetting or reporting completion', async () => {
    const flasher = resetTestFlasher();
    let completed = 0;
    let failed = 0;
    let resets = 0;
    flasher.setHandlers({ onComplete: () => completed++, onError: () => failed++ });
    flasher.esploader = {
        async writeFlash() { throw new Error('Write failed'); },
        async hardReset() { resets++; }
    };
    await assert.rejects(flasher.flash({ builds: [{ parts: [{ path: 'firmware.bin', offset: 0x10000 }] }] }), /Write failed/);
    assert.equal(completed, 0);
    assert.equal(failed, 1);
    assert.equal(resets, 0);
});

test('cleanup closes the port even when disconnecting a vanished USB device fails', async () => {
    const flasher = resetTestFlasher();
    let closes = 0;
    flasher.transport = { async disconnect() { throw new Error('Device gone'); } };
    flasher.port = { async close() { closes++; } };
    flasher.esploader = {};
    await flasher.disconnect();
    assert.equal(closes, 1);
    assert.equal(flasher.port, null);
    assert.equal(flasher.transport, null);
    assert.equal(flasher.esploader, null);
});


test('Alpha-6 offers six boards with five verified image URLs in either version selector', () => {
    const tag = 'v1.9.0-alpha-6';
    const index = JSON.parse(fs.readFileSync(path.join(root, 'preRelease/index.json'), 'utf8'));
    assert.equal(index.versions[0].tag, tag);
    const shipping = { esp32s3: 'ESP32S3', fpvgateaio: 'FPVGateAIO', fpvgatec5mkaio: 'FPVGateC5MKAIO',
        fpvgatesolo: 'FPVGateSolo', seeedxiaos3: 'SeeedXIAOESP32S3', waveshares3eth: 'WaveshareS3ETH' };
    const context = flasherContext();
    for (const local of [false, true]) for (const [id, directory] of Object.entries(shipping)) {
        vm.runInContext(`selectedBoard = '${id}'; selectedVersion = { tag_name: '${tag}', prerelease: true, isLocalPreRelease: ${local} };`, context);
        assert.equal(vm.runInContext('updateFlashInfo()', context), true);
        const parts = vm.runInContext('generateManifest()', context).builds[0].parts;
        assert.deepEqual(Array.from(parts, part => part.offset), [0, 0x8000, 0xe000, 0x10000, id === 'waveshares3eth' ? 0x610000 : 0x410000]);
        for (const part of parts) {
            const url = new URL(part.path);
            assert.equal(url.origin, 'https://fpvgate.xyz');
            assert.equal(path.posix.dirname(url.pathname), part.offset === 0xe000 ? `/preRelease/${tag}` : `/preRelease/${tag}/${directory}`);
            assert.ok(fs.statSync(path.join(root, url.pathname)).size > 0);
        }
        const base = path.join(root, 'preRelease', tag, directory);
        const table = fs.readFileSync(path.join(base, 'partitions.bin'));
        let filesystem;
        let appSize;
        for (let offset = 0; offset + 32 <= table.length && table.readUInt16LE(offset) === 0x50aa; offset += 32) {
            if (table[offset + 2] === 1 && table[offset + 3] === 0x82) filesystem = { offset: table.readUInt32LE(offset + 4), size: table.readUInt32LE(offset + 8) };
            if (table[offset + 2] === 0 && table[offset + 3] === 0x10) appSize = table.readUInt32LE(offset + 8);
        }
        assert.ok(filesystem && appSize);
        assert.equal(parts[4].offset, filesystem.offset);
        assert.equal(fs.statSync(path.join(base, 'littlefs.bin')).size, filesystem.size);
        const firmware = fs.readFileSync(path.join(base, 'firmware.bin'));
        assert.ok(firmware.length <= appSize);
        assert.ok(firmware.includes(Buffer.from('1.9.0\0')));
        assert.ok(firmware.includes(Buffer.from('alpha-6\0')));
    }
    for (const id of ['xiaos3plus', 'esp32s3supermini', 'esp32c3', 'lilygo', 'wavesharelcd2', 'novablade']) {
        vm.runInContext(`selectedBoard = '${id}'; selectedVersion = { tag_name: '${tag}', isLocalPreRelease: true }; updateFlashSection();`, context);
        assert.equal(context.document.getElementById('flash-section').style.display, 'none');
    }
});

test('v1.9.0 is a stable release for five boards with boot_app0 and verified images', () => {
    const tag = 'v1.9.0';
    const shipping = { esp32s3: 'ESP32S3', fpvgateaio: 'FPVGateAIO', fpvgatec5mkaio: 'FPVGateC5MKAIO',
        seeedxiaos3: 'SeeedXIAOESP32S3', waveshares3eth: 'WaveshareS3ETH' };
    const context = flasherContext();
    for (const [id, directory] of Object.entries(shipping)) {
        vm.runInContext(`selectedBoard = '${id}'; selectedVersion = { tag_name: '${tag}', prerelease: false };`, context);
        assert.equal(vm.runInContext('updateFlashInfo()', context), true);
        const parts = vm.runInContext('generateManifest()', context).builds[0].parts;
        assert.deepEqual(Array.from(parts, part => part.offset), [0, 0x8000, 0xe000, 0x10000, id === 'waveshares3eth' ? 0x610000 : 0x410000]);
        for (const part of parts) {
            const url = new URL(part.path);
            assert.equal(path.posix.dirname(url.pathname), part.offset === 0xe000 ? `/firmware/${tag}` : `/firmware/${tag}/${directory}`);
            assert.ok(fs.statSync(path.join(root, url.pathname)).size > 0, url.pathname);
        }
        const base = path.join(root, 'firmware', tag, directory);
        const table = fs.readFileSync(path.join(base, 'partitions.bin'));
        let filesystem, appSize;
        for (let offset = 0; offset + 32 <= table.length && table.readUInt16LE(offset) === 0x50aa; offset += 32) {
            if (table[offset + 2] === 1 && table[offset + 3] === 0x82) filesystem = { offset: table.readUInt32LE(offset + 4), size: table.readUInt32LE(offset + 8) };
            if (table[offset + 2] === 0 && table[offset + 3] === 0x10) appSize = table.readUInt32LE(offset + 8);
        }
        assert.equal(parts[4].offset, filesystem.offset);
        assert.equal(fs.statSync(path.join(base, 'littlefs.bin')).size, filesystem.size);
        const firmware = fs.readFileSync(path.join(base, 'firmware.bin'));
        assert.ok(firmware.length <= appSize);
        assert.ok(firmware.includes(Buffer.from('1.9.0\0')));
        assert.ok(!firmware.includes(Buffer.from('alpha-6\0')), 'release build must not carry an alpha stage');
    }
    const sums = fs.readFileSync(path.join(root, 'firmware', tag, 'SHA256SUMS'), 'utf8').trim().split(/\r?\n/);
    for (const line of sums) {
        const [hash, name] = line.split(/\s+\*?/);
        assert.equal(require('node:crypto').createHash('sha256').update(fs.readFileSync(path.join(root, 'firmware', tag, name))).digest('hex'), hash, name);
    }
    for (const id of ['fpvgatesolo', 'xiaos3plus']) {
        vm.runInContext(`selectedBoard = '${id}'; selectedVersion = { tag_name: '${tag}' }; updateFlashSection();`, context);
        assert.equal(context.document.getElementById('flash-section').style.display, 'none');
    }
});
