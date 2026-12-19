#!/usr/bin/env python3
"""Copy shared extension logic (lib/prompt.js, lib/ai.js, lib/views.js) and art
into web/public so the Cloudflare Worker web app uses exactly the same prompt
builder, provider adapters and number formatting.

  python3 scripts/sync_web.py
"""
from __future__ import annotations

import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PAIRS = [
    ("lib/prompt.js", "web/public/lib/prompt.js"),
    ("lib/ai.js", "web/public/lib/ai.js"),
    ("lib/views.js", "web/public/lib/views.js"),
    ("lib/csv.js", "web/public/lib/csv.js"),
    ("icons/icon16.png", "web/public/img/icon16.png"),
    ("icons/icon32.png", "web/public/img/icon32.png"),
    ("icons/icon48.png", "web/public/img/icon48.png"),
    ("icons/icon128.png", "web/public/img/icon128.png"),
    ("icons/icon300.png", "web/public/img/icon300.png"),
    ("store/screenshot-1-outlier-badges.png", "web/public/img/screenshot-1-outlier-badges.png"),
    ("store/screenshot-2-filter-swipe.png", "web/public/img/screenshot-2-filter-swipe.png"),
    ("store/screenshot-3-ai-deconstructor.png", "web/public/img/screenshot-3-ai-deconstructor.png"),
]


def main() -> None:
    for src, dst in PAIRS:
        s = ROOT / src
        d = ROOT / dst
        d.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(s, d)
        print(f"synced {src} -> {dst}")


if __name__ == "__main__":
    main()
