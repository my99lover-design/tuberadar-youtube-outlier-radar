# Privacy Policy — TubeRadar

Last updated: 2026-12-20 · TubeRadar by SebitLab
Canonical URL: https://tuberadar.my99lover.workers.dev/privacy

## Short version

TubeRadar has **no accounts, no analytics, no cookies and by default no TubeRadar server that stores your data**. The browser extension keeps everything in your browser's local storage. The free web tools read public YouTube pages through our Cloudflare Worker and do not store them. Your AI request goes directly from your browser to the AI provider whose API key you entered. An optional **Creative Archive Cloud** save is uploaded only when you connect a board token in Settings and press the ☁️ button.

## 1. The browser extension

- **Data it reads:** only the YouTube pages you open with the extension (`https://www.youtube.com/*`) — video cards' public titles, view counts, upload ages, channel names and links, plus a channel's public Videos page / RSS feed when it needs a baseline for search, home or Shorts results — so it can show Outlier badges, the filter panel, the Swipe File and channel snapshot diffs.
- **Where it is stored:** your saved Swipe File, channel snapshots, baseline cache, settings and (if you enter one) your AI API key and Gumroad license cache live in `chrome.storage.local` inside your own browser profile. Nothing is uploaded to us.
- **AI Deconstructor (Pro):** when you run an analysis, the video title/description/transcript you selected and your prompt are sent from your browser directly to the AI provider you chose (OpenAI, Anthropic or Google) using your own API key. Their handling of that request is covered by their policies.
- **License check:** a license key you enter is sent to Gumroad's license verification API (`api.gumroad.com`) to confirm your purchase.
- **Creative Archive Cloud (optional):** if you paste a board token in **Studio → Settings & Pro → Creative Archive Cloud** (and optionally a Creative Archive Cloud license key) and press **☁️ Cloud** / **☁️ Save to Cloud Archive**, the selected saved videos (title, channel, views, outlier multiplier, age, thumbnail/link) are sent to the Creative Archive Worker (`https://creative-archive.my99lover.workers.dev`) and stored on your board, which has a read-only public page at `/board/{slug}`. The token and license key stay in `chrome.storage.local`; they are sent only to that Worker. If you never connect a board, nothing is uploaded.
- **Permissions:** `storage` (save your local swipe file/settings) and host access to youtube.com (read public channel pages for baselines), the three AI API endpoints, Gumroad's license API, and `creative-archive.my99lover.workers.dev` for the optional Cloud Archive save. No permission is used for anything else.

## 2. This website (free web radar & AI deconstructor)

- No cookies, no analytics scripts, no login.
- Your AI API key is kept in this browser's `localStorage` only if you leave the "Remember key" box checked; otherwise it is discarded when you close the page. It is sent only to the provider you picked.
- "Scan channel outliers" and "Get video meta & captions" send the channel or video URL you typed to our Cloudflare Worker (`/api/analyze-channel`, `/api/video-meta`). The Worker fetches the public YouTube page/RSS feed for that URL (YouTube domains only) and returns the parsed video metadata. The Worker does not log or store your requests or the results.
- Like any website, Cloudflare may process basic request metadata (IP address, user agent) to deliver the page and protect against abuse.

## 3. Purchases

TubeRadar Pro is sold through Gumroad. Payment details are handled by Gumroad under its own privacy policy; we receive only the email address attached to your purchase for license verification.

## 4. Removing your data

Delete saved data with **Studio → Settings & Pro → Clear all data**, or remove the extension to erase all of its local storage. On the web page, press **Forget saved keys** or clear site data in your browser.

## 5. Contact

Questions or data requests: email my99lover@gmail.com.
