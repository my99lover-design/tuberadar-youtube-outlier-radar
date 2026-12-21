# TubeRadar — YouTube Outlier Radar & AI Viral Script Deconstructor (v1.1.0)

Local-first Manifest V3 extension for `youtube.com` + free Cloudflare Workers web app.

- **Install free on Microsoft Edge**: **[TubeRadar on Microsoft Edge Add-ons →](https://microsoftedge.microsoft.com/addons/detail/lpomfnkbgkbiopbgjdcimhkbgjjfgfop)**
- **Live web app / landing**: https://tuberadar.my99lover.workers.dev
- **Gumroad Pro ($29 one-time → $20.30 with `EDGE30`, 30% off until Dec 22, 2026 15:45 KST, auto-applied at checkout · 30-day money-back guarantee)**: https://lovelife465.gumroad.com/l/tuberadar-pro?wanted=true (product permalink `tuberadar-pro`)
- **Extension package**: `dist/tuberadar-extension-1.1.0.zip`
- **Creative Archive Cloud (optional unified board, $19/mo → $13.30/mo with `EDGE30` until Dec 22, 2026 15:45 KST)**: https://creative-archive.my99lover.workers.dev · https://lovelife465.gumroad.com/l/creative-archive-cloud?wanted=true

## What it does

| Free (extension) | Pro (Gumroad license `tuberadar-pro`, BYOK, $0 server cost) |
| --- | --- |
| Outlier badge on every YouTube video card: `👑 10x+ Viral` / `🔥 4.2x Avg` vs the channel's recent **median** views, plus views, views÷subscribers ratio and upload age | **BYOK AI Viral Script & Title Deconstructor** — OpenAI / Anthropic / Gemini with the user's own key (stored locally, called directly): ① first-15-second hook pattern ② 5 click-worthy title formulas ③ 3 scripts (long-form + Shorts + variation) |
| Floating filter panel: All / 3x+ / 5x+ / 10x+, Shorts vs long-form, sort by recency-weighted Outlier score / views / newest | **Competitor channel snapshot diff** — save a channel's videos, then `🆕 NEW OUTLIER` chips on newly viral videos next visit |
| Local Swipe File (`chrome.storage.local`) + CSV (RFC 4180 + formula-injection guard) / JSON export & import | |
| Works on channel Videos tabs, search results, home and Shorts feeds (MutationObserver + SPA hooks + per-channel baselines fetched in the background) | |
| **☁️ Creative Archive Cloud save** — connect a board token in **Studio → Settings & Pro → Creative Archive Cloud** (or create a free board there), then press **☁️ Save to Cloud Archive** on the Swipe File toolbar or **☁️ Cloud** on any video card. Saves to the unified Creative Archive board (`https://creative-archive.my99lover.workers.dev`) with a read-only share link `/board/{slug}`. Free: 1 board · up to 10 items; Cloud $19/mo: unlimited (paste your license key in settings) | |

## Install

- **Microsoft Edge Add-ons (free extension)**: **[Install TubeRadar on Microsoft Edge →](https://microsoftedge.microsoft.com/addons/detail/lpomfnkbgkbiopbgjdcimhkbgjjfgfop)**
- **Free web radar (no install, BYOK)**: https://tuberadar.my99lover.workers.dev
- **Pro license ($29 one-time, Gumroad)**: https://lovelife465.gumroad.com/l/tuberadar-pro?wanted=true

## Layout

```
manifest.json            MV3 (permissions: storage; hosts: youtube.com, AI APIs, gumroad.com, creative-archive.my99lover.workers.dev)
content.js/.css          YouTube content script: badges, filter panel, swipe save, snapshot chips
background.js            FETCH_AI · VERIFY_LICENSE · FETCH_CHANNEL_BASELINE · OPEN_STUDIO
studio.html/.css/.js     Swipe File · Channel Snapshots · AI Deconstructor · Settings & Pro
popup.html/.css/.js      Toolbar popup
lib/views.js             view / subscriber / upload-age parsers (en·ko·ja·zh + K/M/B·천·만·억)
lib/outlier.js           median baseline, multiplier, tiers, score, filters & sorts
lib/detector.js          YouTube card detection + field extraction (classic + lockup UI)
lib/snapshot.js          channel snapshot make / diff / new outlier ids
lib/prompt.js            AI deconstructor prompt builder + JSON parser (shared with web)
lib/ai.js                BYOK provider adapters (shared with web)
lib/csv.js               CSV / JSON swipe export
lib/license.js           Gumroad license verification
lib/cloud.js             Creative Archive Cloud mapping + save/create-board request helpers
lib/youtube.js           channel page (ytInitialData) + RSS parsing for baselines
tests/run-tests.js       78 extension unit tests (dependency-free)
tests/worker-tests.mjs   13 Worker tests incl. mocked-fetch handler pipelines
web/                     Cloudflare Worker + static assets (landing, free radar, privacy)
store/                   1280×800 screenshots ×3, 440×280 tile, 300×300 logo, 600×600 thumbnail
```

## Commands

```bash
bash scripts/test.sh            # syntax checks + 78 extension tests + 13 Worker tests (91 total)
python3 scripts/make_icons.py   # icons/icon{16,32,48,128,300,512}.png
python3 scripts/make_store_images.py
python3 scripts/sync_web.py     # copy shared libs + art into web/public
python3 scripts/package.py      # dist/tuberadar-extension-1.1.0.zip

# Deploy the web app (use Node >= 22.19 for wrangler 4; CLOUDFLARE_API_TOKEN is read from env)
cd web && wrangler deploy       # → https://tuberadar.my99lover.workers.dev
```

## Worker API

- `GET /api/health` → `{ ok, service: "tuberadar-web", version, time }`
- `POST /api/analyze-channel` `{ "url": "@handle" | "https://www.youtube.com/@handle" | "/channel/UC…" }`
  → channel meta + up to ~40 recent videos merged from the public `/videos` page and RSS
  (exact views/dates), each with `multiplier`, `tier` (`viral` ≥10x / `outlier` ≥3x / `normal`),
  `badgeText`, `score`, `viewsPerSub`, `ratioText`; plus `stats` and `baseline` (median/mean).
- `POST /api/video-meta` `{ "url": "watch / shorts / youtu.be URL | video ID" }`
  → video title, views, publish date, age, duration, description, keywords, thumbnail,
  caption tracks, best-effort transcript, channel info and the video's Outlier multiplier vs
  its channel median. Reads the public watch page first; when YouTube rate-limits the watch
  page from Cloudflare's egress (HTTP 429 "sorry" page) it falls back to YouTube's public
  WEB player endpoint (`youtubei/v1/player`, key/client version read from the fetched channel
  page) and oEmbed. Captions are token-locked for some requests — the UI then tells the user
  to paste the transcript manually.
- `/privacy` → privacy.html (also `/privacy.html` via assets).
- SSRF guard: only `https://` URLs on `youtube.com`, `www.youtube.com`, `m.youtube.com`,
  `youtu.be`; no credentials, no non-443 ports, no IP literals; all upstream fetches are
  built from parsed handles/channel IDs/video IDs, never from raw user URLs.

## Gumroad

Product permalink expected by `lib/license.js` and the landing page: **`tuberadar-pro`**
(`https://lovelife465.gumroad.com/l/tuberadar-pro?wanted=true`). Create/publish the Gumroad product
with this permalink and the $29 price; license verification works immediately because
Gumroad's `/v2/licenses/verify` only needs the permalink and key.
