# Prepare the SD card

Format a FAT32 microSD card, lay out voice packs cleanly and recover from stalled saves.

If you bought a prebuilt gate and **Configuration → Diagnostics** already shows the microSD card mounted with voices working, skip this page.

The microSD card stores offline voice packs, saved race history, and binary `.rssi` traces used by Visual Marshal and live lap recalculation.

**Formatting erases every file on the card.** Copy any existing data off the microSD card before formatting. Use a 4–32 GB microSDHC card (Class 10 / U1 or better) formatted as **FAT32**. Avoid 64 GB+ SDXC cards: they ship formatted exFAT (unsupported) and even when reformatted to FAT32 often stall under the ESP32 SPI FatFs driver during race saves.

## Format the card as FAT32

- **Windows:** insert the card, right-click the drive in File Explorer → **Format** → File system **FAT32** → Allocation unit size **Default** → **Start**.
- **macOS:** open **Disk Utility** → select the card → **Erase** → Format **MS-DOS (FAT)** → Scheme **Master Boot Record**.
- **Linux:** identify the partition (for example `/dev/sdX1`) and run `sudo mkfs.vfat -F 32 /dev/sdX1`.

## Install the voice packs

### Automatic setup (recommended)

1. Insert the FAT32 microSD card into your computer.
2. Open the [Web Flasher](../../flasher.html) in desktop Chrome or Edge and scroll to **SD Card Setup**.
3. Select your firmware release, click **Select SD Card & Setup**, pick the root of the SD card, and wait for copy verification to finish.

### Manual setup

Download `SD_Card.zip` from the matching [FPVGate release](https://github.com/LouisHitchcock/FPVGate/releases), extract it, and copy the `voice_*` folders directly to the **root** of the card (do not leave them nested inside an extra `SD_Card/` directory).
 ```
Correct layout on card root:
/voice_default_en/num_0.mp3
/voice_default_en/gate_1.mp3
/voice_rachel_en/...

Wrong (nested one level too deep - gate will see zero voices):
/SD_Card/voice_default_en/num_0.mp3
```

## Verify the card on the gate

1. Safely eject the card, insert it into the gate, and power on.
2. Open **Configuration → Diagnostics** and confirm the **SD card** check reports mounted free space.
3. Open **Configuration → Audio & announcer** and press **Test Callout**.

- **Card mounted, zero voices found:** your folders are nested inside `/SD_Card/` or missing required clips. Move the `voice_*` folders to the card root and re-test.
- **Card not detected:** power off, reseat the card, power on, and click **Diagnostics → Retry SD mount**.

## If a race save stalls

If the microSD card stalls while saving a C5 race, the Race tab displays *Race history could not be saved* with **Retry Save** and **Discard & Reset**. The completed laps stay safe in RAM while Start and Clear remain locked.

1. Reseat the microSD card if loose, then run **Configuration → Diagnostics → Retry SD mount**.
2. Return to the Race tab and click **Retry Save**.
3. Only use **Discard & Reset** if the card has failed and you accept losing that unsaved session so the gate can return to idle.

Note that downloading a race JSON from Race History saves lap times and metadata only; raw binary `.rssi` traces live separately on the microSD card and cannot be recreated from an exported race JSON alone.
