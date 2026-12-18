"""Stage and publish the FPVGate site from a CI checkout."""

import argparse
import hashlib
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import time
import tomllib
from urllib.error import URLError
from urllib.request import Request, urlopen


ROOT = Path(__file__).resolve().parents[1]
PUBLIC_DIRS = {"admin", "developers", "docs", "firmware", "images", "partials", "preRelease",
               "print-files", "vendor", "wiring"}
PUBLIC_EXTENSIONS = {".css", ".html", ".js", ".json", ".png", ".txt", ".xml"}
MAX_ASSET_SIZE = 25 * 1024 * 1024


def public_path(path):
    if any(part.startswith(".") for part in path.parts):
        return False
    if len(path.parts) > 1:
        return path.parts[0] in PUBLIC_DIRS
    return path.name in {"_headers", "_redirects"} or path.suffix in PUBLIC_EXTENSIONS


def pages_branch(ref, production):
    prefix = "refs/heads/"
    if not ref.startswith(prefix) or ref == prefix:
        raise ValueError("Pages deploys require a branch ref")
    branch = ref.removeprefix(prefix)
    if branch == production:
        return production
    # Pages truncates long preview aliases. Keep the digest inside the alias.
    slug = re.sub(r"[^a-z0-9]+", "-", branch.lower()).strip("-")[:6].rstrip("-")
    digest = hashlib.sha256(branch.encode()).hexdigest()[:12]
    return f"preview-{slug or 'branch'}-{digest}"


def stage(output):
    redirects = {
        line.split()[0].lstrip("/")
        for line in (ROOT / "_redirects").read_text(encoding="utf-8").splitlines()
        if line.startswith("/")
    }
    tracked = subprocess.check_output(["git", "ls-files", "-z"], cwd=ROOT)
    for name in tracked.decode("utf-8").split("\0"):
        path = Path(name)
        if not name or not public_path(path):
            continue
        source = ROOT / path
        if source.is_symlink():
            raise ValueError(f"Unexpected symlink in Pages assets: {name}")
        if name in redirects:
            continue
        if source.stat().st_size > MAX_ASSET_SIZE:
            raise ValueError(f"Pages asset exceeds 25 MiB: {name}")
        target = output / path
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(source, target)

    scripts = ROOT / "scripts"
    subprocess.run([
        sys.executable, str(scripts / "build_firmware_index.py"),
        "--out", str(output / "firmware" / "api-source.json"),
        "--c5mk-out", str(output / "firmware" / "c5mk-api-source.json"),
    ], cwd=ROOT, check=True)
    subprocess.run([
        sys.executable, str(scripts / "build_releases_list.py"),
        "--out", str(output / "firmware" / "releases.json"),
    ], cwd=ROOT, check=True)
    subprocess.run([
        sys.executable, str(scripts / "generate_product_previews.py"),
        "--output", str(output),
    ], cwd=ROOT, check=True)


def check_site(domain):
    url = f"https://{domain}/flasher.html"
    for attempt in range(3):
        try:
            request = Request(url, headers={"User-Agent": "FPVGate-Pages-Health/1.0"})
            with urlopen(request, timeout=15) as response:
                if response.status == 200:
                    return
        except URLError:
            if attempt == 2:
                raise
        if attempt < 2:
            time.sleep(5)
    raise RuntimeError(f"Pages health check failed: {url}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--stage-only", type=Path, metavar="DIRECTORY")
    args = parser.parse_args()
    if args.stage_only is not None:
        output = args.stage_only.resolve()
        output.mkdir(parents=True, exist_ok=True)
        if any(output.iterdir()):
            parser.error("--stage-only requires an empty directory")
        stage(output)
        print(f"Staged {sum(path.is_file() for path in output.rglob('*'))} public assets")
        return

    with (ROOT / "deploy.toml").open("rb") as config:
        pages = tomllib.load(config)["pages"]
    branch = pages_branch(os.environ["GITHUB_REF"], pages["production_branch"])
    for name in ("CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ACCOUNT_ID"):
        if not os.environ.get(name):
            raise SystemExit(f"Missing {name}")

    with tempfile.TemporaryDirectory(prefix="fpvgate-pages-") as directory:
        output = Path(directory)
        stage(output)
        subprocess.run([
            "npx", "--yes", f"wrangler@{pages['wrangler_version']}",
            "pages", "deploy", str(output),
            "--project-name", pages["project"],
            "--branch", branch,
            "--commit-hash", os.environ["GITHUB_SHA"],
        ], cwd=output, check=True)
    domain = pages["domain"] if branch == pages["production_branch"] else f"{branch}.{pages['project']}.pages.dev"
    check_site(domain)


if __name__ == "__main__":
    main()
