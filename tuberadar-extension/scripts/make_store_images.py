#!/usr/bin/env python3
"""TubeRadar promo screenshots for Edge Add-ons / Chrome store listings.

  python3 scripts/make_store_images.py

Outputs (store/):
  screenshot-1-outlier-badges.png    1280x800  channel grid with Outlier badges
  screenshot-2-filter-swipe.png      1280x800  filter panel + Swipe File export
  screenshot-3-ai-deconstructor.png  1280x800  BYOK AI Viral Script & Title Deconstructor
  small-tile-440x280.png             440x280   small promo tile
  store-logo-300x300.png             300x300   store logo
  thumbnail-600x600.png              600x600   Gumroad / social thumbnail

Everything is drawn with Pillow (our own UI mock — no YouTube logos or trademarks).
"""
from __future__ import annotations

import os

from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "store")
ICON = os.path.join(ROOT, "icons", "icon128.png")

LAT_BOLD = "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf"
LAT_REG = "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf"
KR_REG = "/usr/share/fonts/pickle-hwp/NotoSansCJKkr-Regular.ttf"
KR_BOLD = "/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc"

BG = (11, 18, 32)
PANEL = (15, 23, 42)
PANEL2 = (17, 28, 51)
LINE = (30, 41, 59)
LINE2 = (51, 65, 85)
TEXT = (226, 232, 240)
BRIGHT = (248, 250, 252)
MUTED = (148, 163, 184)
ORANGE = (249, 115, 22)
RED = (239, 68, 68)
GOLD = (245, 158, 11)
VIOLET = (124, 58, 237)
INDIGO = (79, 70, 229)
GREEN = (16, 185, 129)
CYAN = (34, 211, 238)
WHITE = (255, 255, 255)
DARKTEXT = (15, 23, 42)


def font(size: int, bold: bool = False, latin: bool = True):
    path = (LAT_BOLD if bold else LAT_REG) if latin else (KR_BOLD if bold else KR_REG)
    try:
        return ImageFont.truetype(path, size)
    except Exception:
        return ImageFont.truetype(KR_REG, size)


class Canvas:
    def __init__(self, w=1280, h=800, scale=2):
        self.w, self.h = w, h
        self.s = scale
        self.img = Image.new("RGBA", (w * scale, h * scale), BG + (255,))
        self.draw = ImageDraw.Draw(self.img)

    def _b(self, box):
        return [int(v * self.s) for v in box]

    def rect(self, box, radius=0, fill=None, outline=None, width=1):
        self.draw.rounded_rectangle(self._b(box), radius=radius * self.s, fill=fill, outline=outline, width=max(1, int(width * self.s)))

    def line(self, pts, fill, width=1):
        self.draw.line([(int(x * self.s), int(y * self.s)) for x, y in pts], fill=fill, width=max(1, int(width * self.s)))

    def ellipse(self, box, fill=None, outline=None, width=1):
        self.draw.ellipse(self._b(box), fill=fill, outline=outline, width=max(1, int(width * self.s)))

    def polygon(self, pts, fill):
        self.draw.polygon([(int(x * self.s), int(y * self.s)) for x, y in pts], fill=fill)

    def text(self, xy, value, size, fill, bold=False, latin=True, anchor="la"):
        f = font(size * self.s, bold, latin)
        self.draw.text((int(xy[0] * self.s), int(xy[1] * self.s)), value, font=f, fill=fill, anchor=anchor)

    def width(self, value, size, bold=False, latin=True):
        f = font(size * self.s, bold, latin)
        box = self.draw.textbbox((0, 0), value, font=f)
        return (box[2] - box[0]) / self.s

    def wrap(self, value, size, max_width, bold=False, latin=True):
        words = value.split()
        lines, cur = [], ""
        for word in words:
            trial = (cur + " " + word).strip()
            if self.width(trial, size, bold, latin) <= max_width or not cur:
                cur = trial
            else:
                lines.append(cur)
                cur = word
        if cur:
            lines.append(cur)
        return lines

    def paragraph(self, xy, value, size, fill, max_width, line_height=None, bold=False, latin=True):
        lh = line_height or int(size * 1.4)
        y = xy[1]
        for ln in self.wrap(value, size, max_width, bold, latin):
            self.text((xy[0], y), ln, size, fill, bold, latin)
            y += lh
        return y

    def pill(self, box, fill, text, text_fill=WHITE, size=13, bold=True, outline=None):
        self.rect(box, radius=(box[3] - box[1]) / 2, fill=fill, outline=outline, width=1)
        cx = (box[0] + box[2]) / 2
        cy = (box[1] + box[3]) / 2
        self.text((cx, cy), text, size, text_fill, bold, True, anchor="mm")

    def button(self, box, fill, text, text_fill=WHITE, size=14, bold=True, outline=None, radius=9):
        self.rect(box, radius=radius, fill=fill, outline=outline, width=1)
        cx = (box[0] + box[2]) / 2
        cy = (box[1] + box[3]) / 2
        self.text((cx, cy), text, size, text_fill, bold, True, anchor="mm")

    def image(self, path, xy, size):
        try:
            im = Image.open(path).convert("RGBA").resize((int(size * self.s), int(size * self.s)), Image.LANCZOS)
            self.img.alpha_composite(im, (int(xy[0] * self.s), int(xy[1] * self.s)))
        except Exception:
            pass

    def save(self, path):
        out = self.img.resize((self.w, self.h), Image.LANCZOS).convert("RGB")
        out.save(path)
        print("wrote", os.path.relpath(path, ROOT), out.size)


def gradient_pill(c, box, c1, c2, text, size=12):
    """Two-tone pill drawn as two clipped rounded rects."""
    x0, y0, x1, y1 = box
    mid = (x0 + x1) / 2
    c.rect(box, radius=(y1 - y0) / 2, fill=c1)
    c.draw.rounded_rectangle(c._b([mid - (y1 - y0) / 2, y0, x1, y1]), radius=((y1 - y0) / 2) * c.s, fill=c2)
    c.text(((x0 + x1) / 2, (y0 + y1) / 2), text, size, WHITE, True, True, anchor="mm")


def draw_topbar(c, active="YouTube"):
    c.rect([0, 0, 1280, 58], fill=BG)
    c.line([(0, 58), (1280, 58)], LINE, 1)
    c.image(ICON, (22, 14), 30)
    c.text((60, 14), "TubeRadar", 18, BRIGHT, True)
    c.pill([164, 19, 222, 39], PANEL2, "PRO", MUTED, 10, True, LINE2)
    c.text((880, 20), "Channel  ·  Search  ·  Home  ·  Shorts", 12, MUTED, False)


def draw_video_card(c, x, y, w, h, title, thumb_c1, thumb_c2, dur, views, ratio, age, badge, badge_kind, is_short=False, new_badge=False):
    c.rect([x, y, x + w, y + h], radius=14, fill=PANEL, outline=LINE, width=1)
    # thumbnail
    th = 150
    c.rect([x + 1, y + 1, x + w - 1, y + th], radius=13, fill=thumb_c1)
    c.draw.rounded_rectangle(c._b([x + w * 0.55, y + 1, x + w - 1, y + th]), radius=13 * c.s, fill=thumb_c2)
    # play mark
    cx, cy = x + w / 2, y + th / 2
    c.ellipse([cx - 20, cy - 20, cx + 20, cy + 20], fill=(0, 0, 0, 130))
    c.polygon([(cx - 6, cy - 10), (cx - 6, cy + 10), (cx + 11, cy)], fill=WHITE)
    c.rect([x + w - 52, y + th - 24, x + w - 8, y + th - 6], radius=4, fill=(0, 0, 0))
    c.text((x + w - 30, y + th - 15), dur, 10, WHITE, True, anchor="mm")
    if is_short:
        c.rect([x + 8, y + 8, x + 58, y + 26], radius=5, fill=RED)
        c.text((x + 33, y + 17), "SHORTS", 9, WHITE, True, anchor="mm")

    yy = y + th + 8
    # Outlier badge row (TubeRadar injected)
    bw = c.width(badge, 12, True) + 18
    if badge_kind == "viral":
        gradient_pill(c, [x + 10, yy, x + 10 + bw, yy + 24], GOLD, RED, badge, 12)
    elif badge_kind == "outlier":
        gradient_pill(c, [x + 10, yy, x + 10 + bw, yy + 24], RED, ORANGE, badge, 12)
    else:
        c.pill([x + 10, yy, x + 10 + bw, yy + 24], PANEL2, badge, MUTED, 12, True, LINE2)
    bx = x + 10 + bw + 5
    for chip in ["%s views" % views, "%s subs" % ratio, age]:
        cw = c.width(chip, 10, True) + 12
        if bx + cw <= x + w - 8:
            c.pill([bx, yy + 1, bx + cw, yy + 23], (15, 23, 42), chip, TEXT, 10, True, LINE2)
            bx += cw + 4
    if new_badge:
        nw = c.width("NEW OUTLIER", 10, True) + 26
        c.pill([x + 10, yy + 28, x + 10 + nw, yy + 48], GREEN, "NEW OUTLIER", (5, 46, 22), 10, True)
        yy2 = yy + 54
    else:
        yy2 = yy + 30

    # title
    lines = c.wrap(title, 13, w - 20, True)[:2]
    for i, ln in enumerate(lines):
        c.text((x + 10, yy2 + i * 17), ln, 13, BRIGHT, True)
    ty = yy2 + len(lines) * 17 + 2
    c.text((x + 10, ty), "Chilled  ·  %s  ·  %s" % (views, age), 10.5, MUTED)
    # action bar (TubeRadar)
    c.button([x + 10, y + h - 32, x + 82, y + h - 9], BG, "Save", TEXT, 11, True, LINE2, 7)
    c.button([x + 88, y + h - 32, x + 196, y + h - 9], (30, 27, 75), "Deconstruct PRO", (199, 210, 254), 10, True, INDIGO, 7)


def screenshot_1():
    c = Canvas()
    # YouTube-ish channel header
    c.rect([0, 0, 1280, 58], fill=BG)
    c.line([(0, 58), (1280, 58)], LINE, 1)
    c.image(ICON, (22, 14), 30)
    c.text((60, 14), "TubeRadar", 18, BRIGHT, True)
    c.pill([164, 19, 270, 39], PANEL2, "PRO ACTIVE", GREEN, 10, True, GREEN)
    c.text((1020, 19), "youtube.com/@CreatorLab/videos", 12, MUTED)

    # channel header band
    c.rect([0, 58, 1280, 170], fill=(18, 22, 36))
    c.ellipse([40, 82, 132, 174], fill=(239, 68, 68))
    c.text((86, 128), "CL", 28, WHITE, True, anchor="mm")
    c.text((152, 82), "CreatorLab", 28, BRIGHT, True)
    c.text((154, 122), "@creatorlab  ·  531K subscribers  ·  1.2K videos", 13, MUTED)
    c.button([1060, 96, 1220, 128], BRIGHT, "Subscribe", DARKTEXT, 12, True, None, 18)
    c.text((154, 148), "Videos      Shorts      Live      Playlists      Community", 12, MUTED)
    c.line([(154, 170), (210, 170)], RED, 3)

    # label pill
    c.pill([28, 188, 470, 216], PANEL2, "Auto-injected on every card: Outlier multiplier vs channel median", TEXT, 11, True, LINE2)

    cards = [
        ("I Tested 7 Viral Hooks (One Got 10x Views)", (124, 24, 34), (249, 115, 22), "18:42", "4.2M", "7.9x", "2d ago", "10x+ Viral", "viral", False, True),
        ("Why 90% of Creators Quit in Month 3", (30, 27, 75), (79, 70, 229), "12:08", "890K", "1.7x", "6d ago", "5.2x Avg", "outlier", False, False),
        ("This 1 Change Doubled My Retention", (6, 78, 59), (16, 185, 129), "09:55", "1.9M", "3.6x", "9d ago", "3.1x Avg", "outlier", False, False),
        ("3 Editing Tricks Nobody Talks About", (40, 30, 80), (124, 58, 237), "0:48", "310K", "0.6x", "1d ago", "10x+ Viral", "viral", True, False),
        ("The Truth About YouTube Shorts", (17, 28, 51), (51, 65, 85), "15:20", "120K", "0.2x", "3d ago", "0.2x Avg", "normal", False, False),
        ("How I Got 100K Subs in 30 Days", (80, 30, 20), (239, 68, 68), "21:04", "2.7M", "5.1x", "12d ago", "6.4x Avg", "outlier", False, False),
    ]
    x0, y0 = 28, 230
    cw, ch = 232, 258
    for i, (title, c1, c2, dur, views, ratio, age, badge, kind, short, new_b) in enumerate(cards):
        row, col = divmod(i, 3)
        draw_video_card(c, x0 + col * (cw + 14), y0 + row * (ch + 14), cw, ch, title, c1, c2, dur, views, ratio, age, badge, kind, short, new_b)

    # floating panel (condensed)
    px, py = 850, 230
    c.rect([px, py, 1252, 720], radius=14, fill=BG, outline=LINE2, width=1)
    c.text((px + 16, py + 14), "TubeRadar", 16, BRIGHT, True)
    c.pill([px + 380, py + 14, px + 430, py + 32], (30, 27, 75), "PRO", (199, 210, 254), 10, True, INDIGO)
    c.text((px + 16, py + 46), "24 videos · median baseline 1.2M", 12, TEXT)
    c.text((px + 16, py + 66), "Outliers: 6 >=3x · 3 >=5x · 2 >=10x", 12, TEXT)
    c.pill([px + 16, py + 92, px + 62, py + 116], RED, "All", WHITE, 11, True)
    c.pill([px + 68, py + 92, px + 126, py + 116], PANEL2, "3x+", TEXT, 11, True, LINE2)
    c.pill([px + 132, py + 92, px + 190, py + 116], PANEL2, "5x+", TEXT, 11, True, LINE2)
    c.pill([px + 196, py + 92, px + 258, py + 116], PANEL2, "10x+", TEXT, 11, True, LINE2)
    c.pill([px + 16, py + 122, px + 80, py + 146], PANEL2, "Shorts", TEXT, 11, True, LINE2)
    c.pill([px + 86, py + 122, px + 164, py + 146], PANEL2, "Long-form", TEXT, 11, True, LINE2)
    c.text((px + 16, py + 160), "Sort: Outlier score (recency-weighted)", 12, MUTED)
    c.button([px + 16, py + 188, px + 386, py + 220], PANEL2, "Save channel snapshot", TEXT, 12, True, LINE2, 8)
    c.button([px + 16, py + 230, px + 196, py + 266], PANEL2, "Swipe File", TEXT, 12, True, LINE2, 8)
    c.button([px + 206, py + 230, px + 386, py + 266], PANEL2, "Export CSV", TEXT, 12, True, LINE2, 8)
    c.button([px + 16, py + 276, px + 386, py + 314], (30, 27, 75), "AI Viral Script & Title Deconstructor — PRO", (199, 210, 254), 12, True, INDIGO, 8)
    c.text((px + 16, py + 338), "Badges compare each video with the channel median.", 11, MUTED)
    c.save(os.path.join(OUT, "screenshot-1-outlier-badges.png"))


def screenshot_2():
    c = Canvas()
    draw_topbar(c)
    # left: channel grid with filter applied (3 cards)
    c.text((28, 76), "Channel outliers (filter: 3x+)", 20, BRIGHT, True)
    cards = [
        ("I Tested 7 Viral Hooks (One Got 10x Views)", (124, 24, 34), (249, 115, 22), "18:42", "4.2M", "7.9x", "2d ago", "10x+ Viral", "viral", False, True),
        ("How I Got 100K Subs in 30 Days", (80, 30, 20), (239, 68, 68), "21:04", "2.7M", "5.1x", "12d ago", "6.4x Avg", "outlier", False, False),
        ("This 1 Change Doubled My Retention", (6, 78, 59), (16, 185, 129), "09:55", "1.9M", "3.6x", "9d ago", "3.1x Avg", "outlier", False, False),
    ]
    for i, (title, c1, c2, dur, views, ratio, age, badge, kind, short, new_b) in enumerate(cards):
        draw_video_card(c, 28 + i * 268, 116, 252, 276, title, c1, c2, dur, views, ratio, age, badge, kind, short, new_b)

    # filter panel (right)
    px, py = 850, 76
    c.rect([px, py, 1252, 770], radius=14, fill=BG, outline=LINE2, width=1)
    c.text((px + 16, py + 14), "TubeRadar", 16, BRIGHT, True)
    c.pill([px + 326, py + 14, px + 376, py + 32], (30, 27, 75), "PRO", (199, 210, 254), 10, True, INDIGO)
    c.text((px + 16, py + 46), "24 videos · median baseline 1.2M", 12, TEXT)
    c.text((px + 16, py + 66), "Outliers: 6 >=3x · 3 >=5x · 2 >=10x", 12, TEXT)
    c.text((px + 16, py + 92), "Outlier filter", 11, MUTED)
    for i, (t, on) in enumerate([("All", False), ("3x+", True), ("5x+", False), ("10x+", False)]):
        c.pill([px + 16 + i * 92, py + 110, px + 100 + i * 92, py + 136], RED if on else PANEL2, t, WHITE if on else TEXT, 12, True, None if on else LINE2)
    c.text((px + 16, py + 150), "Format", 11, MUTED)
    for i, (t, on) in enumerate([("All formats", False), ("Shorts", True), ("Long-form", False)]):
        c.pill([px + 16 + i * 118, py + 168, px + 126 + i * 118, py + 194], RED if on else PANEL2, t, WHITE if on else TEXT, 11, True, None if on else LINE2)
    c.text((px + 16, py + 210), "Sort: Outlier score (recency-weighted)", 12, MUTED)
    c.rect([px + 16, py + 234, px + 386, py + 312], radius=10, fill=PANEL, outline=LINE2, width=1)
    c.text((px + 28, py + 244), "NEW OUTLIER since yesterday's snapshot", 11, GREEN, True)
    c.text((px + 28, py + 264), "1 new outlier · 2 new videos · 24 total", 11, TEXT)
    c.text((px + 28, py + 284), "Snapshot 2026-12-19 · 23 videos", 10, MUTED)
    c.button([px + 16, py + 326, px + 386, py + 358], PANEL2, "Update channel snapshot", TEXT, 12, True, LINE2)
    c.button([px + 16, py + 368, px + 196, py + 404], PANEL2, "Swipe File", TEXT, 12, True, LINE2)
    c.button([px + 206, py + 368, px + 386, py + 404], PANEL2, "Export CSV", TEXT, 12, True, LINE2)
    c.button([px + 16, py + 414, px + 386, py + 450], (30, 27, 75), "AI Viral Script & Title Deconstructor — PRO", (199, 210, 254), 12, True, INDIGO)
    c.text((px + 16, py + 468), "Local Swipe File (CSV / JSON)", 13, BRIGHT, True)
    rows = [
        ("10x+ Viral", "I Tested 7 Viral Hooks…", "4.2M views · 7.9x subs · 2d"),
        ("6.4x Avg", "How I Got 100K Subs in 30 Days", "2.7M views · 5.1x subs · 12d"),
        ("3.1x Avg", "This 1 Change Doubled Retention", "1.9M views · 3.6x subs · 9d"),
    ]
    for i, (badge, title, meta) in enumerate(rows):
        ry = py + 496 + i * 58
        c.rect([px + 16, ry, px + 386, ry + 50], radius=9, fill=PANEL, outline=LINE, width=1)
        col = GOLD if "10x" in badge else ORANGE
        c.pill([px + 24, ry + 6, px + 24 + c.width(badge, 10, True) + 16, ry + 24], col, badge, WHITE, 10, True)
        c.text((px + 24, ry + 27), title, 11, BRIGHT, True)
        c.text((px + 24, ry + 40), meta, 9.5, MUTED)
    c.button([px + 16, py + 676, px + 190, py + 704], PANEL2, "Export CSV", TEXT, 11, True, LINE2, 8)
    c.button([px + 200, py + 676, px + 386, py + 704], PANEL2, "Export JSON", TEXT, 11, True, LINE2, 8)

    # caption
    c.pill([28, 700, 470, 732], PANEL2, "Local Swipe File + one-click CSV / JSON export · no login", TEXT, 12, True, LINE2)
    c.save(os.path.join(OUT, "screenshot-2-filter-swipe.png"))


def screenshot_3():
    c = Canvas()
    draw_topbar(c)
    c.text((28, 78), "TubeRadar Studio", 20, BRIGHT, True)
    c.pill([212, 80, 290, 104], (30, 27, 75), "PRO", (199, 210, 254), 11, True, INDIGO)
    c.text((28, 108), "AI Viral Script & Title Deconstructor — your own OpenAI / Claude / Gemini key (BYOK)", 12, MUTED)

    # Left form
    lx, ly, lw, lh = 28, 140, 480, 630
    c.rect([lx, ly, lx + lw, ly + lh], radius=14, fill=PANEL, outline=LINE, width=1)
    c.text((lx + 16, ly + 14), "Saved video", 11, MUTED, True)
    c.rect([lx + 16, ly + 32, lx + lw - 16, ly + 62], radius=8, fill=PANEL2, outline=LINE2, width=1)
    c.text((lx + 26, ly + 47), "I Tested 7 Viral Hooks (One Got 10x Views)   [10x+ Viral]", 11, BRIGHT, True, anchor="lm")
    c.text((lx + 16, ly + 74), "Video title", 11, MUTED, True)
    c.rect([lx + 16, ly + 92, lx + lw - 16, ly + 122], radius=8, fill=PANEL2, outline=LINE2, width=1)
    c.text((lx + 26, ly + 107), "I Tested 7 Viral Hooks (One Got 10x Views)", 11, BRIGHT, anchor="lm")
    c.text((lx + 16, ly + 134), "Transcript / script", 11, MUTED, True)
    c.rect([lx + 16, ly + 152, lx + lw - 16, ly + 290], radius=8, fill=PANEL2, outline=LINE2, width=1)
    sample = ("0:00 Most hooks die in three seconds. Mine almost did too. 0:04 So I tested seven viral hooks on the same video... "
              "0:12 The first one? A total failure. 0:20 The seventh got 10x the channel's normal views...")
    yy = c.paragraph((lx + 26, ly + 162), sample, 11, TEXT, lw - 52, 17)
    c.text((lx + 16, ly + 302), "My channel / niche", 11, MUTED, True)
    c.rect([lx + 16, ly + 320, lx + lw - 16, ly + 366], radius=8, fill=PANEL2, outline=LINE2, width=1)
    c.text((lx + 26, ly + 334), "Korean personal-finance channel, 20-30s, 2 videos/week", 11, TEXT)
    c.text((lx + 16, ly + 382), "AI provider", 11, MUTED, True)
    c.rect([lx + 16, ly + 400, lx + 230, ly + 432], radius=8, fill=PANEL2, outline=LINE2, width=1)
    c.text((lx + 26, ly + 416), "OpenAI  (gpt-4o-mini)", 11, BRIGHT, anchor="lm")
    c.text((lx + 250, ly + 382), "Output language", 11, MUTED, True)
    c.rect([lx + 250, ly + 400, lx + lw - 16, ly + 432], radius=8, fill=PANEL2, outline=LINE2, width=1)
    c.text((lx + 260, ly + 416), "English / Korean", 11, BRIGHT, anchor="lm")
    c.text((lx + 16, ly + 448), "Your API key (stored on this device only)", 11, MUTED, True)
    c.rect([lx + 16, ly + 466, lx + lw - 16, ly + 498], radius=8, fill=PANEL2, outline=LINE2, width=1)
    c.text((lx + 26, ly + 482), "sk-••••••••••••••••••••••••••", 11, TEXT, anchor="lm")
    c.button([lx + 16, ly + 520, lx + lw - 16, ly + 562], ORANGE, "Deconstruct this outlier (BYOK)", WHITE, 14, True, None, 10)
    c.text((lx + 16, ly + 580), "Sent straight from your browser to the AI provider. No TubeRadar server.", 10, MUTED)

    # Right result
    rx, ry, rw, rh = 524, 140, 728, 630
    c.rect([rx, ry, rx + rw, ry + rh], radius=14, fill=PANEL, outline=LINE, width=1)
    c.text((rx + 18, ry + 14), "First 15-second hook", 13, GOLD, True)
    c.rect([rx + 18, ry + 38, rx + rw - 18, ry + 104], radius=9, fill=BG, outline=LINE2, width=1)
    c.rect([rx + 18, ry + 38, rx + 24, ry + 104], radius=3, fill=ORANGE)
    c.text((rx + 34, ry + 50), "\"Most hooks die in three seconds. Mine almost did too.\"", 14, BRIGHT, True)
    c.text((rx + 34, ry + 74), "Pattern: confession + open loop — the speaker admits failure before the payoff.", 11, MUTED)

    c.text((rx + 18, ry + 118), "5 click-worthy title formulas", 13, GOLD, True)
    formulas = [
        ("I Tested [N] [Category] (One Got [Extreme Result])", "I Tested 7 Viral Hooks (One Got 10x Views)"),
        ("Why [X]% of [Audience] [Fail] in [Timeframe]", "Why 90% of Creators Quit in Month 3"),
        ("The [Number] [Thing] That Doubled My [Metric]", "The 1 Change That Doubled My Retention"),
        ("Nobody Talks About [Insider Secret] — Until Now", "The Editing Trick Nobody Talks About"),
        ("[Time] to [Result]: The Exact System I Used", "30 Days to 100K Subs: My Exact System"),
    ]
    fy = ry + 142
    for i, (f, ex) in enumerate(formulas):
        c.rect([rx + 18, fy, rx + rw - 18, fy + 40], radius=8, fill=BG, outline=LINE, width=1)
        c.pill([rx + 26, fy + 8, rx + 46, fy + 26], PANEL2, str(i + 1), TEXT, 10, True, LINE2)
        c.text((rx + 54, fy + 5), f, 11.5, BRIGHT, True)
        c.text((rx + 54, fy + 21), "e.g. " + ex, 10, MUTED)
        fy += 45

    c.text((rx + 18, fy + 4), "3 scripts for your channel", 13, GOLD, True)
    sy = fy + 28
    scripts = [
        ("LONG-FORM", "I Tested 7 Hooks — One Blew Up", "0:00 Confession hook · 0:15 open loop · 0:45-5:30 seven tests with scoreboard · 6:10 the 10x formula · CTA"),
        ("SHORTS", "The 7th Hook Got 10x Views", "0:00 \"6 of these 7 hooks flopped.\" · 0:03 fast cuts of each test · 0:25 reveal #7 · 0:40 loop back to the hook"),
    ]
    for tag, title, body in scripts:
        c.rect([rx + 18, sy, rx + rw - 18, sy + 62], radius=9, fill=BG, outline=LINE, width=1)
        c.pill([rx + 26, sy + 7, rx + 26 + c.width(tag, 9, True) + 14, sy + 23], RED if tag == "SHORTS" else PANEL2, tag, WHITE if tag == "SHORTS" else TEXT, 9, True)
        c.text((rx + 108, sy + 7), title, 12, BRIGHT, True)
        c.text((rx + 26, sy + 27), body[:88], 10, TEXT)
        c.text((rx + 26, sy + 42), body[88:176], 10, TEXT)
        sy += 68
    c.save(os.path.join(OUT, "screenshot-3-ai-deconstructor.png"))


def small_tile():
    c = Canvas(440, 280)
    c.rect([0, 0, 440, 280], fill=BG)
    c.rect([0, 0, 440, 6], fill=RED)
    c.image(ICON, (26, 26), 64)
    c.text((104, 32), "TubeRadar", 34, BRIGHT, True)
    c.text((106, 74), "YouTube Outlier Radar", 15, ORANGE, True)
    c.text((26, 118), "Spot 3x / 5x / 10x+ videos vs the channel median.", 14, TEXT)
    c.text((26, 142), "Filter Shorts vs long-form · local swipe file.", 14, TEXT)
    c.pill([26, 182, 148, 210], RED, "3x+ outlier", WHITE, 12, True)
    c.pill([156, 182, 286, 210], ORANGE, "10x+ viral", WHITE, 12, True)
    c.pill([294, 182, 414, 210], PANEL2, "AI deconstructor", TEXT, 12, True, LINE2)
    c.text((26, 236), "One-time $29 · no subscription · BYOK AI", 13, MUTED)
    c.save(os.path.join(OUT, "small-tile-440x280.png"))


def store_logo():
    try:
        im = Image.open(os.path.join(ROOT, "icons", "icon300.png")).convert("RGBA")
    except Exception:
        im = Image.open(ICON).convert("RGBA").resize((300, 300), Image.LANCZOS)
    im.save(os.path.join(OUT, "store-logo-300x300.png"))
    print("wrote store/store-logo-300x300.png", im.size)


def thumbnail():
    c = Canvas(600, 600)
    c.rect([0, 0, 600, 600], fill=BG)
    for i in range(10):
        c.ellipse([300 - 30 - i * 26, 210 - 30 - i * 26, 300 + 30 + i * 26, 210 + 30 + i * 26], outline=(40, 52, 74), width=2)
    c.image(ICON, (222, 132), 156)
    c.text((300, 330), "TubeRadar", 64, BRIGHT, True, anchor="mm")
    c.text((300, 392), "YouTube Outlier Radar", 28, ORANGE, True, anchor="mm")
    c.text((300, 442), "3x / 5x / 10x+ outlier badges on every video", 18, TEXT, anchor="mm")
    c.text((300, 470), "Local swipe file · CSV / JSON · BYOK AI deconstructor", 16, MUTED, anchor="mm")
    c.pill([110, 506, 290, 542], RED, "$29 one-time", WHITE, 18, True)
    c.pill([310, 506, 490, 542], PANEL2, "No subscription", TEXT, 18, True, LINE2)
    c.save(os.path.join(OUT, "thumbnail-600x600.png"))


def main():
    os.makedirs(OUT, exist_ok=True)
    screenshot_1()
    screenshot_2()
    screenshot_3()
    small_tile()
    store_logo()
    thumbnail()


if __name__ == "__main__":
    main()
