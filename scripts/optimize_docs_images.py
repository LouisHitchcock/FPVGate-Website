#!/usr/bin/env python3
"""Make web copies of the firmware screenshots in images/docs/firmware/.

The capture script writes 2x PNGs (the archival originals). This writes a
1600 px wide WebP next to each one, which the docs use; the PNG stays as the
full-size click-through. Only PNGs newer than their WebP are converted.

Needs Pillow (pip install pillow). The docs generator itself stays stdlib-only
and falls back to the PNG when a WebP is missing.

Usage:
    python scripts/optimize_docs_images.py [--force]
"""
from pathlib import Path
import sys

from PIL import Image

DIR = Path(__file__).resolve().parents[1] / 'images' / 'docs' / 'firmware'
MAX_W = 1600


def main(force=False):
    n = 0
    for png in sorted(DIR.glob('*.png')):
        webp = png.with_suffix('.webp')
        if not force and webp.exists() and webp.stat().st_mtime >= png.stat().st_mtime:
            continue
        im = Image.open(png).convert('RGB')
        if im.width > MAX_W:
            im = im.resize((MAX_W, round(im.height * MAX_W / im.width)), Image.LANCZOS)
        im.save(webp, 'WEBP', quality=82, method=6)
        n += 1
        print(f'{webp.name}: {png.stat().st_size // 1024} KB -> {webp.stat().st_size // 1024} KB')
    print(f'{n} image(s) converted')


if __name__ == '__main__':
    main('--force' in sys.argv)
