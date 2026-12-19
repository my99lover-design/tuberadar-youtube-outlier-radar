#!/usr/bin/env python3
"""TubeRadar icon generator (Pillow only, no external assets).

Draws a dark navy rounded square with a radar scope (concentric rings + red/orange
sweep + blips) and a white play triangle in the center. Rendered at 4x and
downsampled to 16/32/48/128/300 (plus a 512 master).

  python3 scripts/make_icons.py
  -> icons/icon16.png, icon32.png, icon48.png, icon128.png, icon300.png, icon512.png
"""
from __future__ import annotations

import math
import os

from PIL import Image, ImageChops, ImageDraw, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "icons")
S = 512


def lerp(a, b, t):
    return int(round(a + (b - a) * t))


def mix(c1, c2, t):
    return (lerp(c1[0], c2[0], t), lerp(c1[1], c2[1], t), lerp(c1[2], c2[2], t))


def rounded_mask(size, radius):
    mask = Image.new("L", (size, size), 0)
    d = ImageDraw.Draw(mask)
    d.rounded_rectangle([0, 0, size - 1, size - 1], radius=radius, fill=255)
    return mask


def build_master():
    top = (124, 24, 34)      # deep red-900
    bottom = (9, 14, 26)     # #090e1a
    bg = Image.new("RGBA", (S, S), (0, 0, 0, 255))
    px = bg.load()
    for y in range(S):
        t = y / (S - 1)
        c = mix(top, bottom, t)
        for x in range(S):
            px[x, y] = (c[0], c[1], c[2], 255)

    overlay = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(overlay)
    cx, cy = S * 0.5, S * 0.5

    # Soft radial glow behind the radar
    glow = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    for r, alpha, col in [(250, 30, (239, 68, 68)), (185, 34, (249, 115, 22)), (120, 40, (251, 146, 60))]:
        gd.ellipse([cx - r, cy - r, cx + r, cy + r], fill=col + (alpha,))
    glow = glow.filter(ImageFilter.GaussianBlur(28))
    bg.alpha_composite(glow)

    # Radar rings
    for r, w, a in [(200, 16, 125), (140, 14, 155), (80, 12, 185)]:
        d.ellipse([cx - r, cy - r, cx + r, cy + r], outline=(254, 215, 170, a), width=w)

    # Crosshair ticks
    d.line([(cx - 212, cy), (cx - 160, cy)], fill=(254, 215, 170, 150), width=12)
    d.line([(cx + 160, cy), (cx + 212, cy)], fill=(254, 215, 170, 150), width=12)
    d.line([(cx, cy - 212), (cx, cy - 160)], fill=(254, 215, 170, 150), width=12)
    d.line([(cx, cy + 160), (cx, cy + 212)], fill=(254, 215, 170, 150), width=12)

    # Sweep wedge
    wedge = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    wd = ImageDraw.Draw(wedge)
    wd.pieslice([cx - 196, cy - 196, cx + 196, cy + 196], start=-70, end=-8, fill=(249, 115, 22, 130))
    wedge = wedge.filter(ImageFilter.GaussianBlur(3))
    mask = Image.new("L", (S, S), 0)
    md = ImageDraw.Draw(mask)
    for rr in range(196, 0, -4):
        a = int(255 * (1 - rr / 196) ** 1.15)
        md.ellipse([cx - rr, cy - rr, cx + rr, cy + rr], fill=a)
    r_, g_, b_, a_ = wedge.split()
    wedge.putalpha(ImageChops.multiply(a_, mask.point(lambda v: int(v * 0.78))))
    overlay.alpha_composite(wedge)

    # Sweep line
    ang = math.radians(-8)
    d.line([(cx, cy), (cx + 196 * math.cos(ang), cy + 196 * math.sin(ang))], fill=(251, 146, 60, 235), width=14)

    # Blips
    for bx, by, br, col in [(cx + 92, cy - 92, 26, (249, 115, 22, 255)), (cx - 104, cy + 66, 16, (251, 146, 60, 235))]:
        d.ellipse([bx - br * 1.9, by - br * 1.9, bx + br * 1.9, by + br * 1.9], fill=(249, 115, 22, 60))
        d.ellipse([bx - br, by - br, bx + br, by + br], fill=col)
        d.ellipse([bx - br * 0.45, by - br * 0.45, bx + br * 0.45, by + br * 0.45], fill=(255, 255, 255, 245))

    bg.alpha_composite(overlay)

    # Center disc + play triangle (YouTube "outlier video" feel without the logo)
    d2 = ImageDraw.Draw(bg)
    d2.ellipse([cx - 86, cy - 86, cx + 86, cy + 86], fill=(15, 23, 42, 255), outline=(248, 250, 252, 255), width=10)
    tri = [(cx - 26, cy - 40), (cx - 26, cy + 40), (cx + 44, cy)]
    d2.polygon(tri, fill=(248, 250, 252, 255))
    # small red recording dot on the play button
    d2.ellipse([cx - 14, cy - 9, cx + 4, cy + 9], fill=(239, 68, 68, 255))

    mask = rounded_mask(S, int(S * 0.235))
    bg.putalpha(mask)
    return bg


def main():
    os.makedirs(OUT, exist_ok=True)
    master = build_master()
    master.save(os.path.join(OUT, "icon512.png"))
    for size in (16, 32, 48, 128, 300):
        img = master.resize((size, size), Image.LANCZOS)
        img.save(os.path.join(OUT, "icon%d.png" % size))
        print("icons/icon%d.png" % size, img.size, img.mode)


if __name__ == "__main__":
    main()
