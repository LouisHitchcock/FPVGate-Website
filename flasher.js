// FPVGate Web Flasher
// Version: 2026-02-03 - New standardized firmware structure
const GITHUB_API = 'https://api.github.com/repos/LouisHitchcock/FPVGate/releases';
const BOARDS_CONFIG_URL = 'https://raw.githubusercontent.com/LouisHitchcock/FPVGate/main/boards.json';

// Board configurations with standardized structure
// Maps board ID -> firmware directory, file prefix, chip family, and flash offsets
const BOARD_CONFIGS = {
    esp32s3: {
        name: 'ESP32-S3 DevKitC-1 (8MB)',
        chipFamily: 'ESP32-S3',
        firmwareDir: 'ESP32S3-Devkit-C1',
        modernFirmwareDir: 'ESP32S3',
        filePrefix: 'S3_Devkit',
        parts: [
            { path: 'bootloader.bin', offset: 0x0 },
            { path: 'partitions.bin', offset: 0x8000 },
            { path: 'firmware.bin', offset: 0x10000 },
            { path: 'filesystem.bin', offset: 0x410000 }
        ]
    },
    esp32s3supermini: {
        name: 'ESP32-S3 Super Mini (4MB)',
        chipFamily: 'ESP32-S3',
        firmwareDir: 'ESP32S3-SuperMini',
        modernFirmwareDir: 'ESP32S3SuperMini',
        filePrefix: 'S3_SuperMini',
        parts: [
            { path: 'bootloader.bin', offset: 0x0 },
            { path: 'partitions.bin', offset: 0x8000 },
            { path: 'firmware.bin', offset: 0x10000 },
            { path: 'filesystem.bin', offset: 0x290000 }
        ]
    },
    seeedxiaos3: {
        name: 'Seeed Studio XIAO ESP32S3 (8MB)',
        chipFamily: 'ESP32-S3',
        firmwareDir: 'XIAO-S3',
        modernFirmwareDir: 'SeeedXIAOESP32S3',
        filePrefix: 'XIAO_S3',
        parts: [
            { path: 'bootloader.bin', offset: 0x0 },
            { path: 'partitions.bin', offset: 0x8000 },
            { path: 'firmware.bin', offset: 0x10000 },
            { path: 'filesystem.bin', offset: 0x410000 }
        ]
    },
    esp32c3: {
        name: 'ESP32-C3',
        chipFamily: 'ESP32-C3',
        firmwareDir: 'ESP32C3',
        filePrefix: 'ESP32C3',
        parts: [
            { path: 'bootloader.bin', offset: 0x0 },
            { path: 'partitions.bin', offset: 0x8000 },
            { path: 'firmware.bin', offset: 0x10000 }
        ]
    },
    lilygo: {
        name: 'LilyGO T-Energy S3',
        chipFamily: 'ESP32-S3',
        firmwareDir: 'LilyGo-T-Energy-S3',
        modernFirmwareDir: 'LilyGOTEnergyS3',
        filePrefix: 'LilyGo_T_Energy_S3',
        parts: [
            { path: 'bootloader.bin', offset: 0x0 },
            { path: 'partitions.bin', offset: 0x8000 },
            { path: 'firmware.bin', offset: 0x10000 },
            { path: 'filesystem.bin', offset: 0x410000 }
        ]
    },
    xiaos3plus: {
        name: 'XIAO ESP32S3 Plus (16MB Flash)',
        chipFamily: 'ESP32-S3',
        firmwareDir: 'XIAO-S3-Plus',
        modernFirmwareDir: 'XIAOS3Plus',
        filePrefix: 'XIAO_S3_Plus',
        parts: [
            { path: 'bootloader.bin', offset: 0x0 },
            { path: 'partitions.bin', offset: 0x8000 },
            { path: 'firmware.bin', offset: 0x10000 },
            { path: 'filesystem.bin', offset: 0x610000 }
        ]
    },
    fpvgateaio: {
        name: 'FPVGate AIO',
        chipFamily: 'ESP32-S3',
        firmwareDir: 'FPVGate-AIO-V3',
        modernFirmwareDir: 'FPVGateAIO',
        filePrefix: 'FPVGate_AIO_V3',
        parts: [
            { path: 'bootloader.bin', offset: 0x0 },
            { path: 'partitions.bin', offset: 0x8000 },
            { path: 'firmware.bin', offset: 0x10000 },
            { path: 'filesystem.bin', offset: 0x410000 }
        ]
    },
    fpvgatec5mkaio: {
        name: 'FPVGate C5MK AIO (ESP32-S3 + ESP32-C5)',
        chipFamily: 'ESP32-S3',
        firmwareDir: 'FPVGateC5MKAIO',
        modernFirmwareDir: 'FPVGateC5MKAIO',
        filePrefix: 'FPVGate_C5MK_AIO',
        parts: [
            { path: 'bootloader.bin', offset: 0x0 },
            { path: 'partitions.bin', offset: 0x8000 },
            { path: 'firmware.bin', offset: 0x10000 },
            { path: 'filesystem.bin', offset: 0x410000 }
        ]
    },
    // boards.json offers this in the dropdown, so it needs an entry here or
    // selecting it leaves BOARD_CONFIGS[selectedBoard] undefined and no
    // manifest can be built. Same XIAO ESP32S3 module and 8MB partition layout
    // as the AIO, so the offsets match it exactly.
    fpvgatesolo: {
        name: 'FPVGate Solo',
        chipFamily: 'ESP32-S3',
        firmwareDir: 'FPVGate-Solo',
        modernFirmwareDir: 'FPVGateSolo',
        filePrefix: 'FPVGate_Solo',
        parts: [
            { path: 'bootloader.bin', offset: 0x0 },
            { path: 'partitions.bin', offset: 0x8000 },
            { path: 'firmware.bin', offset: 0x10000 },
            { path: 'filesystem.bin', offset: 0x410000 }
        ]
    },
    wavesharelcd2: {
        name: 'Waveshare ESP32-S3-LCD-2 (16MB Flash)',
        chipFamily: 'ESP32-S3',
        firmwareDir: 'Waveshare-ESP32-S3-LCD-2',
        filePrefix: 'Waveshare_LCD2',
        parts: [
            { path: 'bootloader.bin', offset: 0x0 },
            { path: 'partitions.bin', offset: 0x8000 },
            { path: 'firmware.bin', offset: 0x10000 },
            { path: 'filesystem.bin', offset: 0x410000 }
        ]
    },
    // Firmware v1.9.0-Multi-Alpha-2 and later, tested on hardware from
    // Alpha-3. Same 16MB partition layout as the XIAO ESP32S3 Plus, so the
    // filesystem sits at 0x610000.
    waveshares3eth: {
        name: 'Waveshare ESP32-S3-ETH (16MB, Ethernet)',
        chipFamily: 'ESP32-S3',
        firmwareDir: 'Waveshare-ESP32-S3-ETH',
        modernFirmwareDir: 'WaveshareS3ETH',
        filePrefix: 'Waveshare_S3_ETH',
        parts: [
            { path: 'bootloader.bin', offset: 0x0 },
            { path: 'partitions.bin', offset: 0x8000 },
            { path: 'firmware.bin', offset: 0x10000 },
            { path: 'filesystem.bin', offset: 0x610000 }
        ]
    },
    novablade: {
        name: 'NovaBlade (16MB Flash)',
        chipFamily: 'ESP32-S3',
        firmwareDir: 'NovaBlade',
        filePrefix: 'NovaBlade',
        parts: [
            { path: 'bootloader.bin', offset: 0x0 },
            { path: 'partitions.bin', offset: 0x8000 },
            { path: 'firmware.bin', offset: 0x10000 },
            { path: 'filesystem.bin', offset: 0x410000 }
        ]
    }
};

let releases = [];
let selectedBoard = null;
let selectedVersion = null;
let betaMode = false;
let preReleaseMode = false;
let preReleaseVersions = [];
let flashOptions = {
    eraseFlash: false,
    verifyFlash: true
};
let customFirmware = {
    firmware: null,
    filesystem: null
};
let currentFileType = null;

const MODERN_FIRMWARE_LAYOUT_VERSION = 'v1.7.3';
const RELEASE_BOARDS = {
    'v1.8.3': ['esp32s3', 'fpvgateaio', 'fpvgatesolo', 'seeedxiaos3', 'xiaos3plus'],
    'v1.8.4': ['esp32s3', 'fpvgateaio', 'fpvgatesolo', 'seeedxiaos3', 'xiaos3plus'],
    'v1.9.0-Multi-Alpha-1': ['esp32s3', 'fpvgateaio', 'fpvgatesolo', 'seeedxiaos3', 'xiaos3plus'],
    'v1.9.0-Multi-Alpha-2': ['fpvgateaio', 'fpvgatesolo', 'seeedxiaos3', 'waveshares3eth'],
    'v1.9.0-Multi-Alpha-3': ['seeedxiaos3', 'waveshares3eth'],
    'v1.9.0-Alpha-4': ['seeedxiaos3', 'waveshares3eth'],
    'v1.9.0-alpha-5': ['seeedxiaos3', 'waveshares3eth', 'esp32s3', 'fpvgateaio', 'fpvgatesolo', 'fpvgatec5mkaio'],
    'v1.9.0-alpha-6': ['seeedxiaos3', 'waveshares3eth', 'esp32s3', 'fpvgateaio', 'fpvgatesolo', 'fpvgatec5mkaio'],
    'v1.9.0': ['seeedxiaos3', 'waveshares3eth', 'esp32s3', 'fpvgateaio', 'fpvgatec5mkaio']
};

// Releases that ship boot_app0.bin (the OTA selector) next to app0.
const BOOT_APP0_RELEASES = ['v1.9.0-alpha-6', 'v1.9.0'];
const SHIPPING_BOARDS_V191_PLUS = ['seeedxiaos3', 'waveshares3eth', 'esp32s3', 'fpvgateaio', 'fpvgatesolo', 'fpvgatec5mkaio'];

function supportedBoardsForRelease(tag) {
    if (RELEASE_BOARDS[tag]) return RELEASE_BOARDS[tag];
    if (isVersionAtLeast(tag, 'v1.9.1')) return SHIPPING_BOARDS_V191_PLUS;
    return null;
}

// Fetch something that changes when a release is published, bypassing the
// browser's HTTP cache.
//
// These lists are small, read once per page load, and stale copies are actively
// misleading: publishing a release and then being told by your own flasher that
// it does not exist is indistinguishable from the publish having failed. That
// happened with v1.8.0-rc-2, which was live and serving correctly while the
// dropdown kept showing only the betas until a hard reload.
//
// 'no-store' rather than a cache-busting query string: the problem is the
// browser's copy, not the CDN's, and appending noise to the URL would defeat
// edge caching for everyone to fix one stale client.
function fetchFresh(url) {
    return fetch(url, { cache: 'no-store' });
}

// Board configurations - will be loaded from GitHub
let ALL_BOARDS = [];

// Initialize on page load
document.addEventListener('DOMContentLoaded', async () => {
    console.log('FPVGate Flasher v2026-02-03 - Standardized firmware structure');
    await loadBoardConfigurations();
    await loadReleases();
    setupEventListeners();
    setupBetaMode();
    setupPreReleaseMode();
    setupCustomFirmwareUpload();
    setupEraseFlashButton();
    setupPostFlashActions();
});

// Load board configurations from GitHub
async function loadBoardConfigurations() {
    try {
        const response = await fetchFresh(BOARDS_CONFIG_URL);
        if (!response.ok) {
            console.warn('Failed to fetch board config, using defaults');
            useFallbackBoards();
            return;
        }
        
        const config = await response.json();
        
        // Load all boards
        if (config.boards) {
            ALL_BOARDS = config.boards;
        }
        // boards.json comes from FPVGate's main branch, which lags boards that
        // only pre-releases build so far. Offer those from the local list too.
        for (const board of EXTRA_BOARDS) {
            if (!ALL_BOARDS.some(b => b.value === board.value)) ALL_BOARDS.push(board);
        }
        
        // Populate standard boards (expert_mode: 0) in dropdown
        populateBoards();
        
    } catch (error) {
        console.error('Error loading board configurations:', error);
        useFallbackBoards();
    }
}

// Boards not yet in FPVGate main's boards.json (pre-release builds only).
const EXTRA_BOARDS = [
    { value: 'fpvgatec5mkaio', label: 'FPVGate C5MK AIO (ESP32-S3 + ESP32-C5)', expert_mode: 0 },
    { value: 'waveshares3eth', label: 'Waveshare ESP32-S3-ETH (16MB, Ethernet)', expert_mode: 0 }
];

// Fallback board configurations if GitHub fetch fails
function useFallbackBoards() {
    ALL_BOARDS = [
        { value: 'fpvgatec5mkaio', label: 'FPVGate C5MK AIO (ESP32-S3 + ESP32-C5)', expert_mode: 0 },
        { value: 'fpvgateaio', label: 'FPVGate AIO - Recommended', expert_mode: 0 },
        { value: 'fpvgatesolo', label: 'FPVGate Solo', expert_mode: 0 },
        { value: 'seeedxiaos3', label: 'Seeed Studio XIAO ESP32S3 (8MB)', expert_mode: 0 },
        { value: 'esp32s3', label: 'ESP32-S3 DevKitC-1 (8MB Flash)', expert_mode: 0 },
        { value: 'esp32s3supermini', label: 'ESP32-S3 Super Mini (4MB Flash)', expert_mode: 1 },
        { value: 'esp32c3', label: 'ESP32-C3', expert_mode: 1 },
        { value: 'lilygo', label: 'LilyGO T-Energy S3', expert_mode: 1 },
        { value: 'xiaos3plus', label: 'XIAO ESP32S3 Plus (16MB Flash)', expert_mode: 1 },
        { value: 'waveshares3eth', label: 'Waveshare ESP32-S3-ETH (16MB, Ethernet)', expert_mode: 0 },
        { value: 'wavesharelcd2', label: 'Waveshare ESP32-S3-LCD-2 (16MB Flash)', expert_mode: 1 },
        { value: 'novablade', label: 'NovaBlade (16MB Flash)', expert_mode: 1 }
    ];
    
    populateBoards();
}

// Populate boards in the dropdown based on expert mode
function populateBoards() {
    const boardSelect = document.getElementById('board-select');
    
    // Clear existing options except the first one
    while (boardSelect.options.length > 1) {
        boardSelect.remove(1);
    }
    
    // Add standard boards (expert_mode: 0)
    ALL_BOARDS.filter(b => b.expert_mode === 0).forEach(board => {
        const option = document.createElement('option');
        option.value = board.value;
        option.textContent = board.label;
        boardSelect.appendChild(option);
    });
}

// Load releases from GitHub API
// The GitHub releases list, or the site's own copy (firmware/releases.json,
// built from the hosted firmware/ folders) when GitHub can't be reached. The
// firmware files always come from this site, so either list flashes the same.
async function fetchReleaseList() {
    try {
        const response = await fetchFresh(GITHUB_API);
        if (response.ok) {
            const data = await response.json();
            if (Array.isArray(data) && data.length > 0) return data;
        }
        console.warn('GitHub releases unavailable, using the site release list');
    } catch (error) {
        console.warn('GitHub releases unavailable, using the site release list', error);
    }
    const response = await fetchFresh('firmware/releases.json');
    if (!response.ok) throw new Error('Failed to fetch releases');
    return response.json();
}

async function loadReleases() {
    const versionSelect = document.getElementById('version-select');
    
    try {
        const data = await fetchReleaseList();
        releases = data.filter(release => !release.draft && !release.prerelease && release.assets.length > 0);
        
        // Populate version dropdown
        versionSelect.innerHTML = '<option value="">Choose firmware version...</option>';
        releases.forEach(release => {
            const option = document.createElement('option');
            option.value = release.tag_name;
            option.textContent = `${release.tag_name}${release.prerelease ? ' (Pre-release)' : ''}${release.tag_name === releases[0].tag_name ? ' (Latest)' : ''}`;
            versionSelect.appendChild(option);
        });
        
        // Auto-select latest stable release
        if (releases.length > 0) {
            const latestStable = releases.find(r => !r.prerelease) || releases[0];
            versionSelect.value = latestStable.tag_name;
            selectedVersion = latestStable;
            updateVersionInfo();
        }
        
    } catch (error) {
        console.error('Error loading releases:', error);
        showError('Failed to load firmware versions. Please try again later.');
        versionSelect.innerHTML = '<option value="">Failed to load versions</option>';
    }
}

// Setup event listeners
function setupEventListeners() {
    const boardSelect = document.getElementById('board-select');
    const versionSelect = document.getElementById('version-select');
    
    boardSelect.addEventListener('change', (e) => {
        selectedBoard = e.target.value;
        updateFlashSection();
        
        // Track board selection
        if (window.fpvgateAnalytics && selectedBoard) {
            window.fpvgateAnalytics.track('board_selected', {
                board: selectedBoard
            });
        }
    });
    
    versionSelect.addEventListener('change', (e) => {
        const version = e.target.value;
        // Check if this is a pre-release version
        const preRelease = preReleaseVersions.find(v => v.tag === version);
        if (preRelease) {
            selectedVersion = {
                tag_name: preRelease.tag,
                published_at: preRelease.date,
                prerelease: true,
                isLocalPreRelease: true
            };
        } else {
            selectedVersion = releases.find(r => r.tag_name === version);
        }
        updateVersionInfo();
        updateFlashSection();
        
        // Track version selection
        if (window.fpvgateAnalytics && selectedVersion) {
            window.fpvgateAnalytics.track('version_selected', {
                version: selectedVersion.tag_name
            });
        }
    });
}

// Update version info display
function updateVersionInfo() {
    const versionInfo = document.getElementById('version-info');
    
    if (selectedVersion) {
        const date = new Date(selectedVersion.published_at).toLocaleDateString();
        versionInfo.textContent = `Released: ${date}${selectedVersion.prerelease ? ' (Pre-release)' : ''}`;
    } else {
        versionInfo.textContent = '';
    }
}

// Update flash section visibility and content
function updateFlashSection() {
    const flashSection = document.getElementById('flash-section');
    const errorSection = document.getElementById('error-section');
    
    errorSection.style.display = 'none';
    
    if (selectedBoard && selectedVersion) {
        flashSection.style.display = 'block';
        if (updateFlashInfo()) {
            prepareFlashButton();
        }
    } else {
        flashSection.style.display = 'none';
    }
}

// Update flash information display
function updateFlashInfo() {
    const boardConfig = BOARD_CONFIGS[selectedBoard];

    if (!boardConfig) {
        console.error(`No BOARD_CONFIGS entry for selected board "${selectedBoard}"`);
        showError(`Unsupported board "${selectedBoard}". Please pick a different board or refresh the page.`);
        document.getElementById('flash-section').style.display = 'none';
        return false;
    }

    // This dedicated C5-only target first ships in Alpha 5. Unknown/older
    // releases must not fall back to another AIO's images.
    const supportedBoards = supportedBoardsForRelease(selectedVersion.tag_name);
    if (selectedBoard === 'fpvgatec5mkaio' && !supportedBoards?.includes(selectedBoard)) {
        showError(`${selectedVersion.tag_name} has no build for ${boardConfig.name}. Choose v1.9.0 or later.`);
        document.getElementById('flash-section').style.display = 'none';
        return false;
    }
    if (supportedBoards && !supportedBoards.includes(selectedBoard)) {
        showError(`${selectedVersion.tag_name} has no build for ${boardConfig.name}. Choose an earlier release or a supported board.`);
        document.getElementById('flash-section').style.display = 'none';
        return false;
    }

    document.getElementById('selected-board').textContent = boardConfig.name;
    document.getElementById('selected-version').textContent = selectedVersion.tag_name;
    document.getElementById('wired-upgrade-notice').style.display =
        isVersionAtLeast(selectedVersion.tag_name, 'v1.8.0') ? 'block' : 'none';
    return true;
}

// Prepare the custom flash button
let flashButtonReady = false;

async function prepareFlashButton() {
    const connectButton = document.getElementById('connect-button');
    const loadingSection = document.getElementById('loading-section');
    const flashSection = document.getElementById('flash-section');
    
    loadingSection.style.display = 'none';
    flashSection.style.display = 'block';
    
    // Only add listener once
    if (!flashButtonReady) {
        connectButton.addEventListener('click', async () => {
            await startFlashing();
        });
        flashButtonReady = true;
    }
}

// Generate ESP Web Tools manifest
function parseVersionNumbers(tag) {
    const cleaned = (tag || '').replace(/^[^0-9]*/, '').split('-')[0];
    if (!cleaned) return [];
    return cleaned.split('.').map(part => {
        const parsed = parseInt(part, 10);
        return Number.isFinite(parsed) ? parsed : 0;
    });
}

function isVersionAtLeast(versionTag, minimumVersionTag) {
    const a = parseVersionNumbers(versionTag);
    const b = parseVersionNumbers(minimumVersionTag);
    const maxLen = Math.max(a.length, b.length);

    for (let i = 0; i < maxLen; i++) {
        const av = a[i] || 0;
        const bv = b[i] || 0;
        if (av > bv) return true;
        if (av < bv) return false;
    }

    return true;
}

function shouldUseModernFirmwareLayout(versionTag, firmwareFolder) {
    // Layout is decided by version, not by which folder the build came from.
    //
    // Pre-releases used to be forced onto the legacy layout regardless of
    // version, which meant a pre-release of 1.7.3 or later had to be packaged
    // differently from the release it was previewing. The existing pre-releases
    // are all older than 1.7.3, so they still resolve to the legacy layout and
    // keep working unchanged.
    return isVersionAtLeast(versionTag, MODERN_FIRMWARE_LAYOUT_VERSION);
}
function generateManifest() {
    const boardConfig = BOARD_CONFIGS[selectedBoard];
    const version = selectedVersion.tag_name;
    
    // Use new standardized firmware structure
    // firmware/v1.5.7/ESP32S3-Devkit-C1/S3_Devkit_bootloader.bin
    // Pre-release firmware uses preRelease/ folder instead of firmware/
    const baseUrl = new URL(window.location.href);
    const firmwareFolder = (selectedVersion.isLocalPreRelease || version === 'v1.9.0-alpha-6') ? 'preRelease' : 'firmware';
    const useModernLayout = shouldUseModernFirmwareLayout(version, firmwareFolder);
    const firmwareDir = useModernLayout
        ? (boardConfig.modernFirmwareDir || boardConfig.firmwareDir)
        : boardConfig.firmwareDir;
    const firmwareBaseUrl = new URL(`${firmwareFolder}/${version}/${firmwareDir}/`, baseUrl).href;
    
    // Map parts to local firmware URLs with standardized naming
    const parts = boardConfig.parts.map(part => {
        const fileName = useModernLayout
            ? (part.path === 'filesystem.bin' ? 'littlefs.bin' : part.path)
            : `${boardConfig.filePrefix}_${part.path}`;
        return {
            path: `${firmwareBaseUrl}${fileName}`,
            offset: part.offset
        };
    });
    
    // Alpha-6 and later ship an OTA selector as well as app0. Without it, keeping
    // NVS on a board previously updated over the air can leave app1 selected.
    if (BOOT_APP0_RELEASES.includes(version) || isVersionAtLeast(version, 'v1.9.1')) {
        const bootApp0Path = isVersionAtLeast(version, 'v1.9.1')
            ? `${firmwareBaseUrl}boot_app0.bin`
            : new URL(`${firmwareFolder}/${version}/boot_app0.bin`, baseUrl).href;
        parts.splice(2, 0, {
            path: bootApp0Path,
            offset: 0xe000
        });
    }

    // Build the manifest object
    const manifest = {
        name: `FPVGate ${version}`,
        version: version,
        home_assistant_domain: 'esphome',
        new_install_prompt_erase: true,
        builds: [
            {
                chipFamily: boardConfig.chipFamily,
                parts: parts
            }
        ]
    };
    
    console.log('Generated manifest:', manifest);
    return manifest;
}

// Show error message
function showError(message) {
    const errorSection = document.getElementById('error-section');
    const errorMessage = document.getElementById('error-message');
    
    errorMessage.textContent = message;
    errorSection.style.display = 'block';
}

// Expert Mode Setup
function setupBetaMode() {
    const betaModeToggle = document.getElementById('beta-mode');
    const betaOnlySections = document.querySelectorAll('.beta-only');
    const boardSelect = document.getElementById('board-select');
    
    betaModeToggle.addEventListener('change', (e) => {
        betaMode = e.target.checked;
        
        // Track expert mode toggle
        if (window.fpvgateAnalytics) {
            window.fpvgateAnalytics.track('expert_mode_toggled', {
                enabled: betaMode
            });
        }
        
        // Show/hide expert-only sections
        betaOnlySections.forEach(section => {
            section.style.display = betaMode ? 'block' : 'none';
        });
        
        // Add/remove expert board options (expert_mode: 1)
        if (betaMode) {
            ALL_BOARDS.filter(b => b.expert_mode === 1).forEach(board => {
                const option = document.createElement('option');
                option.value = board.value;
                option.textContent = board.label;
                option.className = 'expert-board-option';
                boardSelect.appendChild(option);
            });
        } else {
            // Remove expert board options
            const expertOptions = boardSelect.querySelectorAll('.expert-board-option');
            expertOptions.forEach(opt => opt.remove());
            
            // Reset selection if expert board was selected
            const currentValue = boardSelect.value;
            const selectedBoardObj = ALL_BOARDS.find(b => b.value === currentValue);
            if (selectedBoardObj && selectedBoardObj.expert_mode === 1) {
                boardSelect.value = '';
                selectedBoard = null;
                updateFlashSection();
            }
        }
    });
}

// Pre-Release Mode Setup
function setupPreReleaseMode() {
    const preReleaseModeToggle = document.getElementById('prerelease-mode');
    const versionSelect = document.getElementById('version-select');

    preReleaseModeToggle.addEventListener('change', async (e) => {
        preReleaseMode = e.target.checked;

        // Track pre-release mode toggle
        if (window.fpvgateAnalytics) {
            window.fpvgateAnalytics.track('prerelease_mode_toggled', {
                enabled: preReleaseMode
            });
        }

        if (preReleaseMode) {
            await loadPreReleaseVersions();
        } else {
            removePreReleaseVersions();
        }
    });
}

// Store original release options so we can restore them
let savedReleaseOptions = null;

// Load pre-release versions from local index.json
async function loadPreReleaseVersions() {
    const versionSelect = document.getElementById('version-select');

    try {
        const response = await fetchFresh('preRelease/index.json');
        if (!response.ok) throw new Error('Failed to fetch pre-release index');

        const data = await response.json();
        preReleaseVersions = data.versions || [];

        // Save the current release options before replacing
        savedReleaseOptions = versionSelect.innerHTML;

        // Clear dropdown and populate with pre-release versions only
        versionSelect.innerHTML = '<option value="">Choose pre-release version...</option>';

        if (preReleaseVersions.length === 0) {
            versionSelect.innerHTML = '<option value="">No pre-release versions available</option>';
            selectedVersion = null;
            updateVersionInfo();
            updateFlashSection();
            return;
        }

        preReleaseVersions.forEach(version => {
            const option = document.createElement('option');
            option.value = version.tag;
            option.textContent = `${version.tag} (Pre-Release)`;
            option.dataset.date = version.date || '';
            option.dataset.notes = version.notes || '';
            versionSelect.appendChild(option);
        });

        // Reset current selection
        selectedVersion = null;
        updateVersionInfo();
        updateFlashSection();

    } catch (error) {
        console.error('Error loading pre-release versions:', error);
    }
}

// Restore original release versions in dropdown
function removePreReleaseVersions() {
    const versionSelect = document.getElementById('version-select');

    // Restore the saved release options
    if (savedReleaseOptions) {
        versionSelect.innerHTML = savedReleaseOptions;
        savedReleaseOptions = null;
    }

    // Re-select latest stable
    if (releases.length > 0) {
        const latestStable = releases.find(r => !r.prerelease) || releases[0];
        versionSelect.value = latestStable.tag_name;
        selectedVersion = latestStable;
    } else {
        selectedVersion = null;
    }

    preReleaseVersions = [];
    updateVersionInfo();
    updateFlashSection();
}

// Setup flash option toggles
function setupEraseFlashButton() {
    const eraseToggle = document.getElementById('erase-flash-toggle');
    const verifyToggle = document.getElementById('verify-flash-toggle');
    
    if (eraseToggle) {
        eraseToggle.addEventListener('change', (e) => {
            flashOptions.eraseFlash = e.target.checked;
        });
    }
    
    if (verifyToggle) {
        verifyToggle.addEventListener('change', (e) => {
            flashOptions.verifyFlash = e.target.checked;
        });
    }
}

// Custom Firmware Upload
function setupCustomFirmwareUpload() {
    const fileInput = document.getElementById('file-input');
    const uploadFirmwareBtn = document.getElementById('upload-firmware');
    const uploadFilesystemBtn = document.getElementById('upload-filesystem');
    
    if (!uploadFirmwareBtn || !uploadFilesystemBtn) return;
    
    // Setup upload button click handlers
    uploadFirmwareBtn.addEventListener('click', () => {
        currentFileType = 'firmware';
        fileInput.click();
    });
    
    uploadFilesystemBtn.addEventListener('click', () => {
        currentFileType = 'filesystem';
        fileInput.click();
    });
    
    // Handle file selection
    fileInput.addEventListener('change', (e) => {
        const file = e.target.files[0];
        if (file && currentFileType) {
            const reader = new FileReader();
            reader.onload = (event) => {
                customFirmware[currentFileType] = {
                    name: file.name,
                    data: event.target.result
                };
                updateUploadedFilesList();
            };
            reader.readAsArrayBuffer(file);
        }
        fileInput.value = ''; // Reset input
    });
}

function updateUploadedFilesList() {
    const listDiv = document.getElementById('uploaded-files');
    listDiv.innerHTML = '';
    
    Object.keys(customFirmware).forEach(type => {
        if (customFirmware[type]) {
            const item = document.createElement('div');
            item.className = 'uploaded-file-item';
            item.innerHTML = `
                <span><strong>${type}:</strong> ${customFirmware[type].name}</span>
                <button class="btn-remove" onclick="removeCustomFile('${type}')">×</button>
            `;
            listDiv.appendChild(item);
        }
    });
}

function removeCustomFile(type) {
    customFirmware[type] = null;
    updateUploadedFilesList();
}

// Start the flashing process
async function startFlashing() {
    const connectButton = document.getElementById('connect-button');
    const flashProgress = document.getElementById('flash-progress');
    const progressTitle = document.getElementById('progress-title');
    const progressBar = document.getElementById('progress-bar');
    const progressStatus = document.getElementById('progress-status');
    const progressLog = document.getElementById('progress-log');
    const postFlashActions = document.getElementById('post-flash-actions');
    const errorSection = document.getElementById('error-section');
    
    // Hide button, show progress
    connectButton.style.display = 'none';
    flashProgress.style.display = 'block';
    postFlashActions.style.display = 'none';
    errorSection.style.display = 'none';
    
    // Reset progress
    progressBar.style.width = '0%';
    progressBar.textContent = '';
    progressLog.innerHTML = '';
    
    let flasher;
    try {
        const manifest = generateManifest();
        
        // Import and create flasher
        const { CustomESPFlasher } = await import('./esp-flasher.js?v=1.9.0-alpha-5-integrated');
        flasher = new CustomESPFlasher();
        
        // Setup event handlers
        flasher.setHandlers({
            // A board running USB networking changes its USB identity when it
            // enters the bootloader, so the browser sees a new device and asks
            // for permission again. Explain that before the dialog appears,
            // otherwise a second unexplained prompt looks like a fault.
            onNeedsPort: () => {
                progressStatus.textContent = 'Select the board again to continue';
                const notice = document.createElement('div');
                notice.className = 'flasher-reconnect-notice';
                notice.innerHTML =
                    '<strong>One more step.</strong> The board restarted into flashing mode ' +
                    'and now appears as a new device, so your browser needs permission for it. ' +
                    'Pick the FPVGate board in the dialog. This is only needed the first time ' +
                    'you flash this board on this computer.';
                progressLog.appendChild(notice);
                progressLog.scrollTop = progressLog.scrollHeight;
            },
            onProgress: (percent, status) => {
                progressBar.style.width = `${percent}%`;
                progressBar.textContent = `${percent}%`;
                progressStatus.textContent = status;
            },
            onLog: (message) => {
                const logEntry = document.createElement('div');
                logEntry.textContent = `[${new Date().toLocaleTimeString()}] ${message}`;
                progressLog.appendChild(logEntry);
                progressLog.scrollTop = progressLog.scrollHeight;
            },
            onComplete: () => {
                progressTitle.textContent = 'Flash Complete!';
                progressTitle.style.color = 'var(--success-color)';
                postFlashActions.style.display = 'block';
                
                // Track flash success
                if (window.fpvgateAnalytics) {
                    window.fpvgateAnalytics.track('flash_complete', {
                        board: selectedBoard,
                        version: selectedVersion.tag_name,
                        expert_mode: betaMode
                    });
                }
            }
        });
        
        // Track flash start
        if (window.fpvgateAnalytics) {
            window.fpvgateAnalytics.track('flash_started', {
                board: selectedBoard,
                version: selectedVersion.tag_name,
                expert_mode: betaMode,
                erase_flash: flashOptions.eraseFlash,
                verify_flash: flashOptions.verifyFlash
            });
        }
        
        // Connect to device
        progressTitle.textContent = 'Connecting to Device...';
        await flasher.connect();
        
        // Flash firmware
        progressTitle.textContent = 'Flashing Firmware...';
        await flasher.flash(manifest, flashOptions.eraseFlash);
        
    } catch (error) {
        console.error('Flash error:', error);
        progressTitle.textContent = 'Flash Failed';
        progressTitle.style.color = 'var(--error-color)';
        showError(error.message || 'An error occurred during flashing');
        connectButton.style.display = 'block';
        
        // Track flash failure (catch-all)
        if (window.fpvgateAnalytics) {
            window.fpvgateAnalytics.track('flash_failed', {
                board: selectedBoard,
                version: selectedVersion?.tag_name,
                expert_mode: betaMode,
                error_message: error.message || 'Unknown error'
            });
        }
    } finally {
        if (flasher) await flasher.disconnect();
    }
}

// Post-Flash Actions
function setupPostFlashActions() {
    const openDeviceBtn = document.getElementById('open-device');
    
    openDeviceBtn.addEventListener('click', () => {
        window.open('http://fpvgate.local', '_blank');
        // Reveal the alternatives rather than firing a confirm() a couple of
        // seconds later. The old prompt interrupted whatever the user was
        // doing, offered only one fallback, and knew nothing about USB
        // networking - which from 1.8.0 is the address most likely to work
        // right after flashing over a cable.
        const alternatives = document.getElementById('device-addresses');
        if (alternatives) alternatives.style.display = 'block';
    });
}

// Check if browser supports Web Serial
if (!navigator.serial) {
    document.addEventListener('DOMContentLoaded', () => {
        const warningDiv = document.getElementById('browser-warning');
        warningDiv.style.display = 'block';
        warningDiv.className = 'alert alert-error';
    });
}

// Make removeCustomFile available globally
window.removeCustomFile = removeCustomFile;
