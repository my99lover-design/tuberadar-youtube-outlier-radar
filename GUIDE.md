# TubeRadar Pro — Quick Start Guide

Thank you for buying **TubeRadar Pro**! This guide gets you from download to your first viral-script breakdown in about 3 minutes.

**Your files**
- `tuberadar-extension-1.0.0.zip` — the extension (Manifest V3, Chrome & Microsoft Edge)
- `README.md` / `GUIDE.md` — this documentation

**Your links**
- Install free on Microsoft Edge Add-ons: https://microsoftedge.microsoft.com/addons/detail/lpomfnkbgkbiopbgjdcimhkbgjjfgfop
- Free web outlier radar & BYOK AI deconstructor (no license needed): https://tuberadar.my99lover.workers.dev
- Privacy policy: https://tuberadar.my99lover.workers.dev/privacy
- Source & issue board: https://github.com/my99lover-design/tuberadar-youtube-outlier-radar
- Gumroad product page: https://lovelife465.gumroad.com/l/tuberadar-pro

---

## 1. Install the extension

### Option A — Microsoft Edge Add-ons
1. Open the Edge Add-ons listing for **TubeRadar**: https://microsoftedge.microsoft.com/addons/detail/lpomfnkbgkbiopbgjdcimhkbgjjfgfop
2. Click **Get → Add extension**.

### Option B — Load unpacked (Chrome, Edge, Brave, any Chromium 116+ browser)
1. Unzip `tuberadar-extension-1.0.0.zip` into a folder you will keep (e.g. `Documents/tuberadar-extension`). Do not delete the folder afterwards — the browser loads the extension from it.
2. Open `chrome://extensions` or `edge://extensions`.
3. Turn on **Developer mode** (top-right toggle).
4. Click **Load unpacked** and select the unzipped folder that contains `manifest.json`.
5. Pin **TubeRadar** to the toolbar (puzzle-piece icon → pin).

> Chrome Web Store note: the Chrome listing is not available yet; Edge Add-ons and the manual install above work today.

---

## 2. Activate your Pro license

1. Click the **TubeRadar** icon in the toolbar → **Open Studio — Swipe File & AI Deconstructor**.
2. Go to **⚙ Settings & Pro**.
3. Paste the license key from your Gumroad receipt into **License key** → **Activate license**.
4. The badge in the top bar changes from **FREE** to **PRO**.

The key is tied to your purchase and verified with Gumroad (`api.gumroad.com`, product `tuberadar-pro`). The result is cached for 7 days; you can deactivate at any time. One license unlocks the AI Viral Script & Title Deconstructor and the competitor channel snapshot diff in your browser profile.

---

## 3. Add your own AI key (BYOK — Bring Your Own Key)

The AI deconstructor uses **your** OpenAI, Anthropic Claude or Google Gemini key. TubeRadar has no AI server: the request goes from your browser directly to the provider, and the key is stored only in your browser's local storage.

1. In Studio → **⚙ Settings & Pro → 🤖 BYOK AI provider**, pick a provider.
2. Paste your API key and press **Save settings**.
   - OpenAI: https://platform.openai.com/api-keys (default model `gpt-4o-mini`)
   - Anthropic Claude: https://console.anthropic.com/settings/keys (default `claude-3-5-haiku-latest`)
   - Google Gemini: https://aistudio.google.com/app/apikey (default `gemini-2.0-flash`)
3. Optional: fill **My channel / niche default** so the scripts are adapted to what you make. Press **Save settings**.

A typical analysis costs a fraction of a cent on the provider's cheapest models. You can also use the **same analyzer for free on the web** at https://tuberadar.my99lover.workers.dev.

---

## 4. Your daily workflow on YouTube

1. Open any channel's **Videos** tab, a **search result** page, the **home feed** or the **Shorts** feed on `youtube.com`.
2. TubeRadar reads the channel's recent videos, computes the **median** view count and stamps each card with:
   - **👑 10x+ Viral** / **🔥 4.2x Avg** — the video's views ÷ the channel's median views
   - views, **views ÷ subscribers** ratio and **upload age**
3. The floating **TubeRadar panel** (top-right) shows the outlier counts for the page and lets you:
   - filter: **All / 🔥 3x+ / 🔥 5x+ / 👑 10x+**
   - filter format: **Shorts** vs **Long-form**
   - sort: **recency-weighted Outlier score / views / newest**
   - open **Swipe** (Studio) and **✨ Studio**
4. Press **🔖 Save** on a card to keep it in your local Swipe File.
5. Open **✨ AI Deconstructor** in Studio, pick the saved video (or paste a title + transcript) and press **✨ Deconstruct this outlier (BYOK)**. You get:
   - ① **first-15-second hook pattern**
   - ② **5 click-worthy title formulas**
   - ③ **3 ready-to-record scripts** (long-form + Shorts + variation), adapted to your channel if you set it
6. **Channel snapshots (Pro)** — open a competitor's **Videos** tab. In the TubeRadar panel press **📸 Save channel snapshot**. On your next visit, videos that became newly viral get a **🆕 NEW OUTLIER** chip and the panel shows the diff (new videos / new outliers since your last snapshot). Press **📸 Update channel snapshot** to reset the baseline. All snapshots are listed in Studio → **📡 Channel Snapshots**.

> On search, home and Shorts feeds TubeRadar groups cards by channel and fetches that channel's public Videos page / RSS feed in the background for the baseline, so badges appear a moment after the cards.

---

## 5. Swipe File & export

- Studio → **🔖 Swipe File**: search, filter by outlier tier or format (Shorts / Long-form), see views, views÷subs ratio, multiplier and upload age.
- **⬇ Export CSV** — spreadsheet-ready. Cells that look like formulas are neutralized (formula-injection guard), and quoting follows RFC 4180.
- **⬇ Export JSON** — full data for backups or other tools.
- **⬆ Import JSON** — merge a previous export into this browser.

Everything is stored in `chrome.storage.local`. **Settings & Pro → Clear all TubeRadar data** wipes saved videos, snapshots, settings and license cache; export a backup first.

---

## 6. Notes & troubleshooting

- **A card has no badge?** TubeRadar uses several fallbacks for YouTube's card layouts (classic + lockup UI) and re-scans automatically. Wait a second for the channel baseline to load; if a card is still missed, report it on GitHub with a screenshot.
- **Views in a language like "1.2만" / "1.2万"?** TubeRadar parses en · ko · ja · zh view counts (K/M/B · 천/만/억).
- **AI request failed?** Check that the key is correct and has credit; try the provider's default model. Gemini/OpenAI/Anthropic must be reachable from your network.
- **Transcript is empty?** YouTube token-locks captions for some requests. Open the video → ⋯ → **Show transcript** → copy and paste it into the Transcript box.
- **Where is my data?** Only on this device, inside your browser profile. Uninstalling the extension removes it.
- **License moved to another computer?** Install the extension there and activate the same key.
- **Free web radar** — paste a channel URL (`@handle` or `/channel/UC…`) or a video / Shorts URL at https://tuberadar.my99lover.workers.dev to scan the channel's recent outliers or get a video's metadata, captions and multiplier without installing anything.

---

## 7. Refunds & support

TubeRadar Pro includes a **30-day money-back guarantee** through Gumroad — reply to your receipt or use the refund link in it. For bugs and feature requests, open an issue at https://github.com/my99lover-design/tuberadar-youtube-outlier-radar/issues.

TubeRadar is not affiliated with YouTube. It only reads the public YouTube pages shown in your browser. © 2026 SebitLab.
