"""Preflight or publish the staged FPVGate 1.9.0 / C5MK 1.3.0 launch."""

import argparse
from datetime import date
import hashlib
import json
from pathlib import Path
import subprocess
import time
from urllib.request import urlopen
from zipfile import ZIP_DEFLATED, ZipFile


ROOT = Path(__file__).resolve().parents[1]
STAGING = ROOT / ".release-staging"
WEBSITE = ROOT.parent / "fpvgate-website-v190"
WEBSITE_REPO = "LouisHitchcock/FPVGate-Website"
WEBSITE_COMMIT = "00a5bd6395b6fb64c16b80b9c16dd4c518a627b6"
GATE_REPO = "LouisHitchcock/FPVGate"
GATE_PR = "27"
GATE_MERGE_WORKTREE = STAGING / "gate-merge"
GATE_PR_HEAD = "352a292d1a05f6c1cf87496d5b2614a892e52909"
GATE_MAIN = "27eaf464c0b781c93ba108ac421b9ffd2b428b6c"
BOARDS = ("ESP32S3", "FPVGateAIO", "FPVGateC5MKAIO", "SeeedXIAOESP32S3", "WaveshareS3ETH")
RELEASES = (
    ("LouisHitchcock/FPVGate", "v1.9.0", ROOT.parent / "FPVGate-rc-1",
     "63a5bb550f63ec544755bc6eaa8bcc8b74e34a4c"),
    ("LouisHitchcock/FPVGateC5MK", "v1.3.0", ROOT.parent / "FPVGateC5MK-release-1.3.0",
     "8495de261cd3043eca690eed1c8131904e7240e9"),
)


def run(*args, cwd=None):
    return subprocess.check_output(args, cwd=cwd, text=True, encoding="utf-8").strip()


def digest(data):
    return hashlib.sha256(data).hexdigest()


def verify(path, expected):
    if digest(path.read_bytes()) != expected:
        raise ValueError(f"Checksum mismatch: {path}")


def checksums(folder):
    return dict(
        (path.lstrip("*"), sha)
        for sha, path in (line.split(maxsplit=1) for line in
                          (folder / "SHA256SUMS").read_text().splitlines())
    )


def write_zip(folder, name, files):
    folder.mkdir(parents=True, exist_ok=True)
    output = folder / name
    with ZipFile(output, "w", ZIP_DEFLATED) as archive:
        for name, source in files.items():
            archive.write(source, name)
    return output


def collect():
    gate = WEBSITE / "firmware/v1.9.0"
    files = checksums(gate)
    for relative, sha in files.items():
        verify(gate / relative, sha)
    manifest = json.loads((gate / "SOURCE_MANIFEST.json").read_text(encoding="utf-8-sig"))
    if manifest["sourceCommit"] != RELEASES[0][3] or set(manifest["boards"]) != set(BOARDS):
        raise ValueError("Unexpected gate source or board set")
    for board, parts in manifest["boards"].items():
        for name, sha in parts.items():
            verify(gate / board / name, sha)
    site_files = {f"firmware/v1.9.0/{name}": sha for name, sha in files.items()}
    site_files["firmware/v1.9.0/SHA256SUMS"] = digest((gate / "SHA256SUMS").read_bytes())
    c5_manifest = WEBSITE / "firmware/c5/manifest.json"
    site_files["firmware/c5/manifest.json"] = digest(c5_manifest.read_bytes())
    builds = json.loads(c5_manifest.read_text(encoding="utf-8-sig"))["builds"]
    c5_assets = {}
    for key, board in (("mk-xiao", "c5mkaio"), ("mklegacy-xiao", "xiaoc5"), ("mk-zero", "c5zero")):
        build = builds[key]
        if (build["commit"], build["tag"], build["environment"]) != (RELEASES[1][3], "v1.3.0", board):
            raise ValueError(f"Unexpected receiver source for {key}")
        for part in build["parts"]:
            path = part["path"]
            verify(WEBSITE / path, part["sha256"])
            site_files[path] = part["sha256"]
        c5_assets[board] = {Path(part["path"]).name: WEBSITE / part["path"] for part in build["parts"]}
    return gate, files, c5_assets, site_files


def package(gate, files, c5_assets):
    gate_zip = write_zip(STAGING, "FPVGate-v1.9.0-all-boards.zip", {
        **{name: gate / name for name in files},
        "SHA256SUMS": gate / "SHA256SUMS",
    })
    gate_assets = {gate_zip.name: gate_zip}
    for name in ("SD_Card.zip", "boot_app0.bin", "Supported_Boards.txt", "Release_Notes.txt",
                 "SOURCE_MANIFEST.json", "SHA256SUMS"):
        gate_assets[name] = gate / name
    for board in BOARDS:
        instruction = f"{board}-FLASH_INSTRUCTIONS.txt"
        gate_assets[instruction] = gate / instruction
        for part in ("bootloader", "partitions", "firmware", "littlefs"):
            gate_assets[f"{board}-{part}.bin"] = gate / board / f"{part}.bin"
    c5_packages = {}
    for board, parts in c5_assets.items():
        sums = STAGING / f"{board}-SHA256SUMS"
        sums.write_text("".join(f"{digest(path.read_bytes())}  {name}\n"
                                for name, path in sorted(parts.items())), encoding="ascii")
        output = write_zip(STAGING, f"C5MK-v1.3.0-{board}.zip", {
            **parts, "SHA256SUMS": sums, "INSTALL.md": STAGING / "C5MK-install.md",
            "RELEASE_NOTES.md": STAGING / "C5MK-v1.3.0.md",
        })
        c5_packages[output.name] = output
    return gate_assets, c5_packages


def release(repo, tag):
    output = run("gh", "release", "view", tag, "-R", repo,
                 "--json", "isDraft,isPrerelease,tagName,assets,url")
    return json.loads(output)


def verify_draft(repo, tag, assets, allow_published=False):
    draft = release(repo, tag)
    if draft["tagName"] != tag or draft["isPrerelease"] or not (draft["isDraft"] or allow_published):
        raise ValueError(f"Unexpected release state for {repo} {tag}")
    remote = {asset["name"]: asset.get("digest") for asset in draft["assets"]}
    expected = {name: f"sha256:{digest(path.read_bytes())}" for name, path in assets.items()}
    if remote != expected:
        raise ValueError(f"Draft asset names or checksums do not match: {repo} {tag}")
    return draft


def stage_assets(assets_by_release):
    for (repo, tag, _, _), assets in zip(RELEASES, assets_by_release):
        draft = release(repo, tag)
        if not draft["isDraft"]:
            raise ValueError(f"{repo} {tag} must be a draft")
        remote = {asset["name"]: asset.get("digest") for asset in draft["assets"]}
        # gh's # suffix sets a label, so upload physical files with exact asset names.
        upload_dir = STAGING / tag
        upload_dir.mkdir(exist_ok=True)
        files = []
        for name, source in assets.items():
            destination = upload_dir / name
            data = source.read_bytes()
            destination.write_bytes(data)
            if remote.get(name) != f"sha256:{digest(data)}":
                files.append(str(destination))
        if files:
            run("gh", "release", "upload", tag, "-R", repo, "--clobber", *files)
        verify_draft(repo, tag, assets)
        print(f"Verified {len(assets)} assets on the {repo} {tag} draft.")


def ref(repo, name):
    output = run("git", "ls-remote", f"https://github.com/{repo}.git", name)
    return output.split()[0] if output else ""


def gate_pr():
    pr = json.loads(run("gh", "pr", "view", GATE_PR, "-R", GATE_REPO, "--json",
                        "baseRefName,headRefName,state"))
    if (pr["baseRefName"], pr["headRefName"], pr["state"]) != ("main", "V1.9.0", "MERGED"):
        raise ValueError("Unexpected FPVGate release PR state")
    if (ref(GATE_REPO, "refs/heads/main") != GATE_MAIN
            or ref(GATE_REPO, "refs/heads/V1.9.0") != GATE_PR_HEAD):
        raise ValueError("Unexpected FPVGate main or V1.9.0 revision")


def verify_live(files):
    deadline = time.monotonic() + 600
    for name, sha in files.items():
        while True:
            try:
                with urlopen(f"https://fpvgate.xyz/{name}?release={sha}", timeout=20) as response:
                    if digest(response.read()) == sha:
                        break
            except OSError:
                pass
            if time.monotonic() >= deadline:
                raise RuntimeError(f"GitHub Pages did not serve the expected bytes for {name}")
            time.sleep(8)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--stage-assets", action="store_true")
    mode.add_argument("--publish", action="store_true")
    args = parser.parse_args()
    if args.publish and date.today() < date(2026, 11, 19):
        parser.error("Publication is scheduled for 19 November 2026 or later")
    gate, files, c5_assets, site_files = collect()
    if args.stage_assets:
        stage_assets(package(gate, files, c5_assets))
        return
    # Use the exact previously staged ZIP bytes when verifying a draft.
    gate_assets = dict((p.name, p) for p in (STAGING / "v1.9.0").iterdir())
    receiver_assets = dict((p.name, p) for p in (STAGING / "v1.3.0").iterdir())
    if len(gate_assets) != 32 or len(receiver_assets) != 3:
        raise ValueError("Unexpected asset count")
    drafts = []
    for (repo, tag, worktree, sha), assets in zip(RELEASES, (gate_assets, receiver_assets)):
        run("git", "cat-file", "-e", f"{sha}^{{commit}}", cwd=worktree)
        public_tag = ref(repo, f"refs/tags/{tag}")
        if public_tag and public_tag != sha:
            raise ValueError(f"Existing tag points at a different commit: {repo} {tag}")
        drafts.append(verify_draft(repo, tag, assets, allow_published=(public_tag == sha)))
    if run("git", "status", "--porcelain", cwd=WEBSITE):
        raise ValueError("Website release worktree must be clean")
    website_commit = run("git", "rev-parse", "HEAD", cwd=WEBSITE)
    if website_commit != WEBSITE_COMMIT:
        raise ValueError("Website HEAD differs from the staged release commit")
    website_main = ref(WEBSITE_REPO, "refs/heads/main")
    run("git", "merge-base", "--is-ancestor", website_main, website_commit, cwd=WEBSITE)
    for name in ("c5.html", "c5-radio.js", "flasher.html", "flasher.js", "sdcard-flasher.js",
                 "firmware/c5/c5mk-v1.3.0/INSTALL.md", "firmware/c5/c5mk-v1.3.0/Release_Notes.md"):
        site_files[name] = None
    for name, expected in site_files.items():
        committed = digest(subprocess.check_output(
            ("git", "show", f"{website_commit}:{name}"), cwd=WEBSITE))
        if expected and committed != expected:
            raise ValueError(f"Website commit differs from verified release files: {name}")
        site_files[name] = committed
    if run("git", "rev-parse", "HEAD", cwd=GATE_MERGE_WORKTREE) != GATE_PR_HEAD:
        raise ValueError("Local FPVGate PR merge commit changed")
    if set(run("git", "diff", "--name-only", RELEASES[0][3], GATE_PR_HEAD,
               cwd=GATE_MERGE_WORKTREE).splitlines()) != {"README.md", "CHANGELOG.md"}:
        raise ValueError("FPVGate merge changes more than the staged documentation")
    gate_pr()
    if not args.publish:
        print("Preflight passed. Both release packages and the local website commit are verified.")
        return
    print("Publishing with the AIO cold-start fault and incomplete hardware qualification documented.", flush=True)
    run("git", "push", f"https://github.com/{WEBSITE_REPO}.git", f"{website_commit}:refs/heads/main", cwd=WEBSITE)
    verify_live(site_files)
    for (repo, tag, worktree, sha), draft in reversed(list(zip(RELEASES, drafts))):
        if draft["isDraft"]:
            run("git", "push", f"https://github.com/{repo}.git", f"{sha}:refs/tags/{tag}", cwd=worktree)
            run("gh", "release", "edit", tag, "-R", repo, "--draft=false", "--latest")
        published = release(repo, tag)
        if published["isDraft"] or ref(repo, f"refs/tags/{tag}") != sha:
            raise RuntimeError(f"Publication verification failed: {repo} {tag}")
        print(published["url"])


if __name__ == "__main__":
    main()
