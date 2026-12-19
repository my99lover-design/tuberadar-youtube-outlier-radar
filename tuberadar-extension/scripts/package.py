#!/usr/bin/env python3
"""Package the TubeRadar extension into a Manifest V3 zip for stores / Gumroad.

  python3 scripts/package.py
  -> dist/tuberadar-extension-<version>.zip

Only runtime files are included (tests, scripts, docs, store art and web/ are left out).
"""
from __future__ import annotations

import json
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

INCLUDE_FILES = [
    "manifest.json",
    "background.js",
    "content.js",
    "content.css",
    "popup.html",
    "popup.css",
    "popup.js",
    "studio.html",
    "studio.css",
    "studio.js",
]
INCLUDE_DIRS = ["lib", "_locales"]
RUNTIME_ICONS = {"icon16.png", "icon32.png", "icon48.png", "icon128.png"}


def main() -> int:
    manifest = json.loads((ROOT / "manifest.json").read_text(encoding="utf-8"))
    version = manifest["version"]
    dist = ROOT / "dist"
    dist.mkdir(exist_ok=True)
    target = dist / f"tuberadar-extension-{version}.zip"

    files: list[Path] = []
    for name in INCLUDE_FILES:
        path = ROOT / name
        if not path.exists():
            print(f"❌ missing: {name!r}", file=sys.stderr)
            return 1
        files.append(path)
    for name in INCLUDE_DIRS:
        path = ROOT / name
        if not path.is_dir():
            print(f"❌ missing dir: {name!r}", file=sys.stderr)
            return 1
        files.extend(sorted(p for p in path.rglob("*") if p.is_file()))
    icons_dir = ROOT / "icons"
    for icon in sorted(icons_dir.iterdir()):
        if icon.is_file() and icon.name in RUNTIME_ICONS:
            files.append(icon)

    for required in ("icons/icon16.png", "icons/icon48.png", "icons/icon128.png", "popup.html", "studio.html", "background.js"):
        if not (ROOT / required).exists():
            print(f"❌ manifest references missing file: {required}", file=sys.stderr)
            return 1

    with zipfile.ZipFile(target, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
        for path in files:
            archive.write(path, path.relative_to(ROOT).as_posix())

    print(f"{target.relative_to(ROOT)} · {target.stat().st_size:,} bytes · {len(files)} files")
    with zipfile.ZipFile(target) as archive:
        bad = archive.testzip()
        if bad:
            print(f"❌ CRC error: {bad}", file=sys.stderr)
            return 1
        names = archive.namelist()
        if "manifest.json" not in names:
            print("❌ manifest.json is not at the zip root", file=sys.stderr)
            return 1
        for name in names:
            print("  ", name)
    return 0


if __name__ == "__main__":
    sys.exit(main())
