#!/usr/bin/env python3
"""Normalise existing store product images to a common aspect ratio.

Product photos were uploaded at whatever size the camera or supplier produced,
so the shop grid showed uneven letterboxing and some images were multi-megapixel
files being served into a few hundred pixels of layout. New uploads are
normalised in the browser by ``normaliseProductImage`` in ``admin/script.js``;
this script does the same job for images already stored in R2.

Each photo is redrawn onto a white 4:3 canvas. The whole image is preserved --
it is contained, never cropped -- and the padding is white to match both the
product photography and the ``--product-stage`` colour the shop renders it on,
so the join is not visible.

Keep RATIO / MAX_WIDTH / QUALITY in sync with ``admin/script.js`` and
``--product-ratio`` in ``styles.css``.

Replacement strategy
--------------------
The API caps a product at 8 images and appends on upload, so images are
replaced one at a time::

    upload normalised copy (appends to the end) -> delete index 0

Repeating that once per image walks the originals off the front and leaves the
normalised copies in their original order, without the product ever dropping
below its full set of images or exceeding the cap.

Usage
-----
    export FPVGATE_ADMIN_TOKEN="<bearer token>"
    python scripts/normalize_store_images.py --dry-run
    python scripts/normalize_store_images.py

Get the token from the admin panel: sign in, then in the browser console run
``localStorage.getItem('fpvgate_admin_token')`` (or ``sessionStorage`` if you
did not tick "remember me"). Never commit it.

Originals are always downloaded to ``--backup-dir`` before anything is changed.
"""

import argparse
import io
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request
import uuid
from pathlib import Path

try:
    from PIL import Image
except ImportError:
    sys.exit("Pillow is required: pip install Pillow")

API = os.environ.get("FPVGATE_STORE_API", "https://fpvgate-store.fpvgate-analytics.workers.dev")

# Must match admin/script.js and --product-ratio in styles.css
RATIO = 4 / 3
MAX_WIDTH = 1600
QUALITY = 90

# The worker rejects an upload once a product already holds this many images.
IMAGE_CAP = 8


def request_json(path, token, method="GET", body=None, headers=None):
    url = API + path
    req = urllib.request.Request(url, method=method, data=body)
    req.add_header("Authorization", "Bearer " + token)
    for k, v in (headers or {}).items():
        req.add_header(k, v)
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            raw = r.read()
    except urllib.error.HTTPError as e:
        raise SystemExit(f"{method} {path} failed: HTTP {e.code} {e.read()[:400]!r}")
    return json.loads(raw) if raw else {}


def download(url):
    req = urllib.request.Request(url)
    req.add_header("User-Agent", "fpvgate-image-normaliser")
    with urllib.request.urlopen(req, timeout=120) as r:
        return r.read()


def image_url(key):
    return API + "/images/" + urllib.parse.quote(key)


def normalise(raw):
    """Return (jpeg_bytes, before_size, after_size) for one image."""
    src = Image.open(io.BytesIO(raw))
    src = src.convert("RGBA") if src.mode in ("RGBA", "LA", "P") else src.convert("RGB")
    sw, sh = src.size

    # Contain the source without ever upscaling, then cap the long edge.
    width = sw if (sw / sh) >= RATIO else round(sh * RATIO)
    width = min(width, MAX_WIDTH)
    height = round(width / RATIO)

    scale = min(width / sw, height / sh)
    dw, dh = max(1, round(sw * scale)), max(1, round(sh * scale))
    resized = src.resize((dw, dh), Image.LANCZOS)

    canvas = Image.new("RGB", (width, height), (255, 255, 255))
    box = ((width - dw) // 2, (height - dh) // 2)
    canvas.paste(resized, box, resized if resized.mode == "RGBA" else None)

    out = io.BytesIO()
    canvas.save(out, "JPEG", quality=QUALITY, optimize=True, progressive=True)
    return out.getvalue(), (sw, sh), (width, height)


def multipart(field, filename, content, content_type="image/jpeg"):
    boundary = "----fpvgate" + uuid.uuid4().hex
    pre = (
        f"--{boundary}\r\n"
        f'Content-Disposition: form-data; name="{field}"; filename="{filename}"\r\n'
        f"Content-Type: {content_type}\r\n\r\n"
    ).encode()
    post = f"\r\n--{boundary}--\r\n".encode()
    return pre + content + post, "multipart/form-data; boundary=" + boundary


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--dry-run", action="store_true", help="report what would change, upload nothing")
    ap.add_argument("--product", help="limit to a single product_id")
    ap.add_argument("--backup-dir", default="image-backup", help="where originals are saved (default: image-backup)")
    args = ap.parse_args()

    token = os.environ.get("FPVGATE_ADMIN_TOKEN", "").strip()
    if not token:
        sys.exit("Set FPVGATE_ADMIN_TOKEN (see this file's docstring for how to get it).")

    inventory = request_json("/api/inventory", token)
    products = inventory if isinstance(inventory, list) else inventory.get("products", [])
    if args.product:
        products = [p for p in products if p.get("product_id") == args.product]
        if not products:
            sys.exit(f"No product with product_id {args.product!r}")

    backup_root = Path(args.backup_dir)
    total_before = total_after = 0
    changed = skipped = 0

    for product in products:
        pid = product.get("product_id")
        keys = json.loads(product.get("images") or "[]")
        if not keys:
            continue

        print(f"\n{product.get('product_name', pid)}  ({len(keys)} image(s))")

        if len(keys) >= IMAGE_CAP:
            print(f"  ! skipped: {len(keys)} images is at the {IMAGE_CAP} cap, so a replacement")
            print("    cannot be uploaded before deleting. Remove one image first.")
            skipped += 1
            continue

        prepared = []
        product_backup = backup_root / str(pid)
        for key in keys:
            raw = download(image_url(key))
            if not args.dry_run:
                product_backup.mkdir(parents=True, exist_ok=True)
                (product_backup / Path(key).name).write_bytes(raw)
            jpeg, before_wh, after_wh = normalise(raw)
            prepared.append(jpeg)
            total_before += len(raw)
            total_after += len(jpeg)
            print(
                f"  {Path(key).name}: {before_wh[0]}x{before_wh[1]} -> {after_wh[0]}x{after_wh[1]}"
                f"  ({len(raw)/1024:.0f} KB -> {len(jpeg)/1024:.0f} KB)"
            )

        if args.dry_run:
            continue

        # Replace one at a time so the product always keeps a full set of images.
        for index, jpeg in enumerate(prepared):
            body, content_type = multipart("image", f"{index}.jpg", jpeg)
            request_json(
                f"/api/inventory/{urllib.parse.quote(str(pid))}/images",
                token, method="POST", body=body,
                headers={"Content-Type": content_type},
            )
            request_json(
                f"/api/inventory/{urllib.parse.quote(str(pid))}/images/0",
                token, method="DELETE",
            )
        changed += 1
        print(f"  replaced {len(prepared)} image(s), originals saved to {product_backup}")

    print("\n" + "-" * 52)
    verb = "would save" if args.dry_run else "saved"
    if total_before:
        print(f"{total_before/1024/1024:.1f} MB -> {total_after/1024/1024:.1f} MB "
              f"({verb} {(1 - total_after/total_before)*100:.0f}%)")
    print(f"{changed} product(s) updated, {skipped} skipped")
    if args.dry_run:
        print("Dry run: nothing was uploaded. Re-run without --dry-run to apply.")


if __name__ == "__main__":
    main()
