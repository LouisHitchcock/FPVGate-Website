#!/usr/bin/env python3
"""Build firmware/api-source.json, the data behind the firmware API for tools.

The web flasher is the source of truth for which boards each release ships and
where their parts go, so the board layouts are read from flasher.js rather than
copied here. Each board is then checked against the release's own
<Board>-FLASH_INSTRUCTIONS.txt, and every part is hashed. A board whose files are
missing or whose offsets disagree with its instructions is left out with a
warning instead of failing the whole site deploy.

Tools don't read this file. The analytics Worker serves the public index at
/firmware from it, replacing each part's site path with a counted /dl URL, and
streams the files itself. See firmware/API.md.

Usage: python3 scripts/build_firmware_index.py [--out firmware/api-source.json]
"""

import argparse
import hashlib
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SITE = 'https://fpvgate.xyz'
SCHEMA = 1


def warn(message):
    # GitHub Actions shows ::warning:: lines as annotations on the run.
    prefix = '::warning::' if os.environ.get('GITHUB_ACTIONS') else 'warning: '
    print(prefix + message, file=sys.stderr)


def parse_flasher(source):
    """Board layouts, per-release board lists and boot_app0 releases."""
    start = source.index('const BOARD_CONFIGS = {')
    end = source.index('\n};', start)
    boards = {}
    block_re = re.compile(r"\n    (\w+): \{(.*?)\n    \}", re.S)
    for match in block_re.finditer(source[start:end]):
        board_id, body = match.groups()
        field = lambda name: (re.search(r"%s: '([^']+)'" % name, body) or [None, None])[1]
        parts = [(path, int(offset, 16)) for path, offset in
                 re.findall(r"\{ path: '([\w.]+)', offset: (0x[0-9a-fA-F]+) \}", body)]
        boards[board_id] = {
            'name': field('name'),
            'chip_family': field('chipFamily'),
            'dir': field('modernFirmwareDir') or field('firmwareDir'),
            'parts': parts,
        }

    rb = re.search(r"const RELEASE_BOARDS = \{(.*?)\n\};", source, re.S).group(1)
    release_boards = {tag: re.findall(r"'(\w+)'", ids)
                      for tag, ids in re.findall(r"'([^']+)': \[([^\]]*)\]", rb)}
    boot_app0 = re.findall(r"'([^']+)'",
                           re.search(r"const BOOT_APP0_RELEASES = \[([^\]]*)\]", source).group(1))
    if not boards or not release_boards:
        raise SystemExit('Could not read board layouts from flasher.js')
    return boards, release_boards, set(boot_app0)


def version_key(tag):
    numbers = re.findall(r'\d+', tag.split('-')[0])
    return tuple(int(n) for n in numbers)


def sha256(path):
    digest = hashlib.sha256()
    with open(path, 'rb') as handle:
        for chunk in iter(lambda: handle.read(1 << 16), b''):
            digest.update(chunk)
    return digest.hexdigest()


def instruction_offsets(path):
    """{file kind: offset} from an esptool write_flash command in the instructions."""
    offsets = {}
    with open(path, encoding='utf-8', errors='replace') as handle:
        for offset, name in re.findall(r'^\s+(0x[0-9a-fA-F]+)\s+(\S+\.bin)', handle.read(), re.M):
            kind = name.split('-')[-1]   # FPVGateAIO-littlefs.bin -> littlefs.bin
            offsets[kind] = int(offset, 16)
    return offsets


def build_board(version, board_id, board, version_dir, with_boot_app0, sums):
    board_dir = os.path.join(version_dir, board['dir'])
    parts = []
    for path, offset in board['parts']:
        name = 'littlefs.bin' if path == 'filesystem.bin' else path
        parts.append({'file': name, 'offset': offset, 'path': '%s/%s' % (board['dir'], name)})
    if with_boot_app0:
        parts.insert(2, {'file': 'boot_app0.bin', 'offset': 0xe000, 'path': 'boot_app0.bin'})

    instructions = os.path.join(version_dir, '%s-FLASH_INSTRUCTIONS.txt' % board['dir'])
    if os.path.isfile(instructions):
        written = instruction_offsets(instructions)
        ours = {part['file']: part['offset'] for part in parts}
        if written != ours:
            warn('%s %s: flasher.js offsets %s disagree with %s %s; board left out'
                 % (version, board_id, fmt(ours), os.path.basename(instructions), fmt(written)))
            return None
    else:
        warn('%s %s: no %s to check offsets against'
             % (version, board_id, os.path.basename(instructions)))

    for part in parts:
        local = os.path.join(version_dir, part['path'])
        if not os.path.isfile(local):
            warn('%s %s: missing %s; board left out' % (version, board_id, part['path']))
            return None
        part['size'] = os.path.getsize(local)
        part['sha256'] = sha256(local)
        expected = sums.get(part['path'])
        if expected and expected != part['sha256']:
            warn('%s %s: %s does not match SHA256SUMS; board left out'
                 % (version, board_id, part['path']))
            return None
        part['offset_hex'] = '0x%x' % part['offset']
        # Where the Worker reads the file from. Not in the public index.
        part['path'] = '/firmware/%s/%s' % (version, part['path'])

    return {
        'name': board['name'],
        'chip': board['chip_family'].lower().replace('-', ''),
        'parts': parts,
    }


def fmt(offsets):
    return '{%s}' % ', '.join('%s@0x%x' % item for item in sorted(offsets.items()))


def read_sums(version_dir):
    sums = {}
    path = os.path.join(version_dir, 'SHA256SUMS')
    if os.path.isfile(path):
        with open(path, encoding='utf-8') as handle:
            for line in handle:
                bits = line.split()
                if len(bits) == 2:
                    sums[bits[1].lstrip('*')] = bits[0].lower()
    return sums


def build(root=ROOT):
    with open(os.path.join(root, 'flasher.js'), encoding='utf-8') as handle:
        boards, release_boards, boot_app0 = parse_flasher(handle.read())

    versions = {}
    # Only stable releases hosted under firmware/. Pre-releases live in preRelease/
    # and are not offered to tools.
    for version in sorted(release_boards, key=version_key, reverse=True):
        version_dir = os.path.join(root, 'firmware', version)
        if not os.path.isdir(version_dir):
            continue
        sums = read_sums(version_dir)
        entry = {}
        for board_id in release_boards[version]:
            if board_id not in boards:
                warn('%s: board %s has no layout in flasher.js' % (version, board_id))
                continue
            built = build_board(version, board_id, boards[board_id], version_dir,
                                version in boot_app0, sums)
            if built:
                entry[board_id] = built
        if not entry:
            continue
        notes = next((name for name in ('RELEASE_NOTES.md', 'Release_Notes.txt')
                      if os.path.isfile(os.path.join(version_dir, name))), None)
        versions[version] = {
            'release_notes': '%s/firmware/%s/%s' % (SITE, version, notes) if notes else None,
            'boards': entry,
        }

    if not versions:
        raise SystemExit('No firmware versions could be indexed')
    return {
        'schema': SCHEMA,
        'latest': max(versions, key=version_key),
        'docs': '%s/firmware/API.md' % SITE,
        'versions': versions,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument('--out', default=os.path.join(ROOT, 'firmware', 'api-source.json'))
    args = parser.parse_args()
    index = build()
    with open(args.out, 'w', encoding='utf-8', newline='\n') as handle:
        json.dump(index, handle, indent=2)
        handle.write('\n')
    boards = sum(len(v['boards']) for v in index['versions'].values())
    print('Wrote %s: %d versions, %d boards, latest %s'
          % (os.path.relpath(args.out, ROOT), len(index['versions']), boards, index['latest']))


if __name__ == '__main__':
    main()
