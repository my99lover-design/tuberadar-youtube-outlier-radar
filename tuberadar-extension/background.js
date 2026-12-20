/* TubeRadar — background.js (MV3 module service worker)
 * Cross-origin work for the content script and Studio:
 *   FETCH_AI                → BYOK call to OpenAI / Anthropic / Gemini
 *   VERIFY_LICENSE          → Gumroad license verification for TubeRadar Pro
 *   FETCH_CHANNEL_BASELINE  → read a channel's public /videos page + RSS feed
 *                             and compute the recent-videos median baseline
 *   OPEN_STUDIO             → open the Swipe File / AI Deconstructor tab
 */
import './lib/views.js';
import './lib/outlier.js';
import './lib/ai.js';
import './lib/license.js';
import './lib/youtube.js';
import './lib/cloud.js';

const TubeRadar = globalThis.TubeRadar;
const ai = TubeRadar.ai;
const license = TubeRadar.license;
const outlier = TubeRadar.outlier;
const youtube = TubeRadar.youtube;
const cloud = TubeRadar.cloud;

const DEFAULT_SETTINGS = {
  provider: 'openai',
  model: 'gpt-4o-mini',
  keys: { openai: '', anthropic: '', gemini: '' },
  myChannel: '',
  language: ''
};

chrome.runtime.onInstalled.addListener(async () => {
  try {
    const cur = await chrome.storage.local.get(['tuberadar.settings']);
    if (!cur['tuberadar.settings']) {
      await chrome.storage.local.set({ 'tuberadar.settings': DEFAULT_SETTINGS });
    }
  } catch (e) { /* ignore */ }
});

// ------------------------------------------------------------- AI fetch -----
async function handleFetchAI(msg) {
  const req = ai.buildRequest({
    provider: msg.provider,
    model: msg.model,
    apiKey: msg.apiKey,
    system: msg.system,
    user: msg.user,
    maxTokens: msg.maxTokens || 2400
  });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 120000);
  try {
    const res = await fetch(req.url, {
      method: req.method,
      headers: req.headers,
      body: JSON.stringify(req.body),
      signal: controller.signal
    });
    let json = null;
    try { json = await res.json(); } catch (e) { json = null; }
    if (!res.ok) {
      return { ok: false, status: res.status, error: ai.extractError(json, res.status) };
    }
    const text = ai.extractText(req.provider, json);
    if (!text) return { ok: false, status: res.status, error: 'Empty reply from the AI provider' };
    return { ok: true, status: res.status, text };
  } catch (e) {
    const aborted = e && e.name === 'AbortError';
    return { ok: false, error: aborted ? 'AI request timed out after 120s' : String((e && e.message) || e) };
  } finally {
    clearTimeout(timer);
  }
}

// --------------------------------------------------------- license verify ---
async function handleVerifyLicense(msg) {
  const key = license.normalizeKey(msg.key);
  if (!key) return { ok: false, valid: false, error: 'Enter a license key' };
  const req = license.buildVerifyRequest(key, msg.productPermalink || license.PRODUCT_PERMALINK);
  let json = null;
  let status = 0;
  try {
    const res = await fetch(req.url, {
      method: req.method,
      headers: req.headers,
      body: req.body
    });
    status = res.status;
    try { json = await res.json(); } catch (e) { json = null; }
  } catch (e) {
    return { ok: false, valid: false, error: 'Network error: ' + String((e && e.message) || e) };
  }
  const result = license.interpretVerifyResponse(json || {});
  const cache = {
    key,
    valid: !!result.valid,
    email: result.email || '',
    checkedAt: new Date().toISOString(),
    error: result.error || null
  };
  await chrome.storage.local.set({ 'tuberadar.license': cache });
  return { ok: true, valid: !!result.valid, email: result.email || '', error: result.error || null, status };
}

// ------------------------------------------------- channel baseline fetch ---
async function fetchText(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(url, {
      method: 'GET',
      credentials: 'omit',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.5',
        'accept-language': 'en-US,en;q=0.9'
      }
    });
    if (!res.ok) return { ok: false, status: res.status, text: '' };
    return { ok: true, status: res.status, text: await res.text() };
  } catch (e) {
    return {
      ok: false,
      status: 0,
      error: e && e.name === 'AbortError' ? 'YouTube took longer than 15s' : String((e && e.message) || e),
      text: ''
    };
  } finally {
    clearTimeout(timer);
  }
}

async function handleFetchChannelBaseline(msg) {
  const target = msg.channelUrl || youtube.buildChannelUrl(msg.handle || msg.channelId || msg.url || '', 'videos');
  if (!target || !/^https:\/\/www\.youtube\.com\//.test(target)) {
    return { ok: false, error: 'Not a YouTube channel URL' };
  }
  const page = await fetchText(target);
  if (!page.ok) return { ok: false, error: page.error || ('YouTube answered HTTP ' + page.status) };
  const parsed = youtube.parseChannelHtml(page.text);
  if (!parsed) return { ok: false, error: 'Could not read the channel page (YouTube layout changed or consent wall)' };

  let videos = parsed.videos || [];
  let channelId = parsed.channelId || msg.channelId || '';
  if (channelId) {
    const rss = await fetchText('https://www.youtube.com/feeds/videos.xml?channel_id=' + encodeURIComponent(channelId));
    if (rss.ok && rss.text) {
      const feed = youtube.parseRss(rss.text);
      videos = youtube.mergeVideos(videos, feed.videos || []);
      if (!parsed.title && feed.title) parsed.title = feed.title;
    }
  }
  const baseline = outlier.computeBaseline(videos);
  return {
    ok: true,
    channelId: channelId,
    title: parsed.title || '',
    handle: parsed.handle || msg.handle || '',
    subscriberCount: parsed.subscriberCount,
    subscriberText: parsed.subscriberText || '',
    videoCountText: parsed.videoCountText || '',
    avatar: parsed.avatar || '',
    baseline: baseline,
    videos: videos.slice(0, 30)
  };
}

// --------------------------------------------------- Creative Archive Cloud -
async function cloudFetch(req) {
  try {
    const res = await fetch(req.url, {
      method: req.method,
      headers: req.headers || {},
      body: req.method === 'GET' || req.method === 'HEAD' ? undefined : req.body
    });
    let json = null;
    try { json = await res.json(); } catch (e) { json = null; }
    return { status: res.status, json: json };
  } catch (e) {
    return { status: 0, json: { ok: false, error: 'Network error: ' + String((e && e.message) || e) } };
  }
}

async function handleCloudSave(msg) {
  const config = cloud.normalizeConfig(msg.config);
  if (!config.boardToken) return { ok: false, error: 'Connect a Creative Archive board first (Settings → Creative Archive Cloud).' };
  const items = Array.isArray(msg.items) ? msg.items : (msg.item ? [msg.item] : []);
  if (!items.length) return { ok: false, error: 'No items to save' };
  const req = cloud.buildSaveRequest(config, items);
  const r = await cloudFetch(req);
  return cloud.interpretSaveResponse(r.status, r.json);
}

async function handleCloudCreateBoard(msg) {
  const config = cloud.normalizeConfig(msg.config);
  const clientId = String(msg.clientId || config.clientId || cloud.makeClientId());
  const req = cloud.buildCreateBoardRequest(config, msg.name || 'TubeRadar Cloud Board', clientId);
  const r = await cloudFetch(req);
  const out = cloud.interpretBoardResponse(r.status, r.json);
  out.clientId = clientId;
  return out;
}

async function handleCloudBoardStatus(msg) {
  const config = cloud.normalizeConfig(msg.config);
  const req = cloud.buildBoardStatusRequest(config);
  if (!req) return { ok: false, error: 'No board connected' };
  const r = await cloudFetch(req);
  return cloud.interpretBoardResponse(r.status, r.json);
}

// ------------------------------------------------------------- messaging ----
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    try {
      switch (msg && msg.type) {
        case 'FETCH_AI':
          sendResponse(await handleFetchAI(msg));
          break;
        case 'VERIFY_LICENSE':
          sendResponse(await handleVerifyLicense(msg));
          break;
        case 'CLOUD_SAVE_ITEMS':
          sendResponse(await handleCloudSave(msg));
          break;
        case 'CLOUD_CREATE_BOARD':
          sendResponse(await handleCloudCreateBoard(msg));
          break;
        case 'CLOUD_BOARD_STATUS':
          sendResponse(await handleCloudBoardStatus(msg));
          break;
        case 'FETCH_CHANNEL_BASELINE':
          sendResponse(await handleFetchChannelBaseline(msg));
          break;
        case 'OPEN_STUDIO': {
          const hash = typeof msg.hash === 'string' && msg.hash.startsWith('#') ? msg.hash : '#swipe';
          const url = chrome.runtime.getURL('studio.html') + hash;
          const tabs = await chrome.tabs.query({ url: chrome.runtime.getURL('studio.html') + '*' });
          if (tabs && tabs.length) {
            await chrome.tabs.update(tabs[0].id, { url, active: true });
            if (tabs[0].windowId) await chrome.windows.update(tabs[0].windowId, { focused: true });
          } else {
            await chrome.tabs.create({ url });
          }
          sendResponse({ ok: true });
          break;
        }
        case 'PING':
          sendResponse({ ok: true, version: chrome.runtime.getManifest().version });
          break;
        default:
          sendResponse({ ok: false, error: 'unknown message type' });
      }
    } catch (e) {
      sendResponse({ ok: false, error: String((e && e.message) || e) });
    }
  })();
  return true; // keep the message channel open for the async response
});
