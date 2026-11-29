#!/usr/bin/env python3
"""Build firmware/releases.json, the flasher's fallback version list.

The flasher lists stable versions from the GitHub releases API. When that is
unreachable (rate limits, or the account being hidden as on 2026-11-28) it reads
this file instead. Every stable firmware/vX.Y.Z/ folder the site hosts becomes
an entry in the same shape as the API, newest first, dated by when the folder
was added to this repo.

Usage: python3 scripts/build_releases_list.py
"""

import argparse
import json
import os
import re
import subprocess

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FIRMWARE = os.path.join(ROOT, 'firmware')
STABLE = re.compile(r'^v(\d+)\.(\d+)\.(\d+)$')


def added_date(path):
    out = subprocess.run(
        ['git', 'log', '--diff-filter=A', '--format=%aI', '--', path],
        cwd=ROOT, capture_output=True, text=True).stdout.split()
    return out[-1] if out else None


def known_dates(path):
    """Dates already in releases.json. The deploy workflow's checkout is
    shallow, so git can only date folders added in the latest commit; keeping
    the recorded dates stops every version collapsing onto that one."""
    try:
        with open(path, encoding='utf-8') as f:
            return {r['tag_name']: r['published_at'] for r in json.load(f) if r.get('published_at')}
    except (OSError, ValueError, KeyError, TypeError):
        return {}


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    source = os.path.join(FIRMWARE, 'releases.json')
    parser.add_argument('--out', default=source)
    args = parser.parse_args()
    dates = known_dates(source)
    releases = []
    for name in os.listdir(FIRMWARE):
        match = STABLE.match(name)
        folder = os.path.join(FIRMWARE, name)
        if not match or not os.path.isdir(folder):
            continue
        assets = sorted(f for f in os.listdir(folder))
        if not assets:
            continue
        releases.append({
            'tag_name': name,
            'name': name,
            'published_at': dates.get(name) or added_date('firmware/' + name),
            'prerelease': False,
            'draft': False,
            'assets': [{'name': a} for a in assets],
            '_sort': tuple(int(n) for n in match.groups()),
        })
    releases.sort(key=lambda r: r['_sort'], reverse=True)
    for r in releases:
        del r['_sort']
    with open(args.out, 'w', encoding='utf-8', newline='\n') as f:
        json.dump(releases, f, indent=1)
        f.write('\n')
    print('Wrote firmware/releases.json:', len(releases), 'versions, latest', releases[0]['tag_name'])


if __name__ == '__main__':
    main()
