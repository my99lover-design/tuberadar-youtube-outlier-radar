/* TubeRadar — content.js
 * Runs on https://www.youtube.com/*.
 *  - finds video cards on channel video tabs, search results, home and Shorts
 *    feeds (MutationObserver + SPA navigation hooks + multi-selector fallback)
 *  - computes each video's Outlier multiplier vs the channel's recent median
 *    and injects a badge: "👑 10x+ Viral" / "🔥 4.2x Avg" + views/sub ratio + age
 *  - floating filter panel: All / 3x+ / 5x+ / 10x+ · Shorts vs Long-form ·
 *    sort by Outlier score / views / newest
 *  - local Swipe File (chrome.storage.local) with quick CSV export
 *  - Pro: competitor channel snapshot diff (🆕 NEW OUTLIER) and AI deconstructor
 */
(function () {
  'use strict';
  if (window.__tuberadarContentLoaded) return;
  window.__tuberadarContentLoaded = true;

  var TubeRadar = globalThis.TubeRadar;
  if (!TubeRadar || !TubeRadar.detector) return;
  var viewsLib = TubeRadar.views;
  var outlier = TubeRadar.outlier;
  var snapLib = TubeRadar.snapshot;
  var detector = TubeRadar.detector;

  var KEYS = {
    swipe: 'tuberadar.swipe',
    snapshots: 'tuberadar.snapshots',
    license: 'tuberadar.license',
    baselines: 'tuberadar.baselines'
  };
  var BASELINE_TTL_MS = 24 * 3600 * 1000;

  var state = {
    swipe: [],
    snapshots: {},
    license: null,
    baselines: {},
    records: [],
    ctx: null,
    meta: { channelName: '', subscriberCount: null, subscriberText: '', avatar: '' },
    filter: 'all',
    format: 'all',
    sort: 'score',
    diff: null,
    newOutlierIds: {},
    primaryBaseline: null,
    requested: {},
    lastHref: location.href,
    lastScanAt: 0,
    scanTimer: null,
    channelIdCache: { url: '', id: '' },
    collapsed: false,
    scanning: false,
    seq: 0
  };

  // ------------------------------------------------------------ storage ----
  function storageGet(keys) {
    return new Promise(function (resolve) {
      try { chrome.storage.local.get(keys, function (data) { resolve(data || {}); }); }
      catch (e) { resolve({}); }
    });
  }
  function storageSet(obj) {
    return new Promise(function (resolve) {
      try { chrome.storage.local.set(obj, function () { resolve(); }); } catch (e) { resolve(); }
    });
  }
  function sendMessage(msg) {
    return new Promise(function (resolve) {
      try {
        chrome.runtime.sendMessage(msg, function (response) {
          if (chrome.runtime.lastError) { resolve({ ok: false, error: chrome.runtime.lastError.message }); return; }
          resolve(response || { ok: false, error: 'no response' });
        });
      } catch (e) { resolve({ ok: false, error: String((e && e.message) || e) }); }
    });
  }

  // ------------------------------------------------------------- helpers ---
  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    if (attrs) {
      for (var k in attrs) {
        if (!Object.prototype.hasOwnProperty.call(attrs, k)) continue;
        if (k === 'text') node.textContent = attrs[k];
        else if (k === 'class') node.className = attrs[k];
        else if (k.indexOf('on') === 0 && typeof attrs[k] === 'function') node.addEventListener(k.slice(2), attrs[k]);
        else node.setAttribute(k, attrs[k]);
      }
    }
    if (children) {
      for (var i = 0; i < children.length; i++) if (children[i]) node.appendChild(children[i]);
    }
    return node;
  }

  function toast(message) {
    var existing = document.getElementById('tuberadar-toast');
    if (existing) existing.remove();
    var node = el('div', { id: 'tuberadar-toast', text: message });
    node.style.cssText = 'position:fixed!important;left:50%!important;bottom:28px!important;transform:translateX(-50%)!important;z-index:2147483647!important;background:#0f172a!important;color:#f8fafc!important;padding:10px 16px!important;border-radius:10px!important;font:600 13px/1.3 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Malgun Gothic",sans-serif!important;box-shadow:0 8px 24px rgba(0,0,0,.35)!important;';
    node.setAttribute('data-tuberadar-ui', 'toast');
    document.documentElement.appendChild(node);
    setTimeout(function () { if (node.isConnected) node.remove(); }, 2400);
  }

  function isProActive() {
    var cache = state.license;
    if (!cache || !cache.valid || !cache.key) return false;
    var checked = cache.checkedAt ? new Date(cache.checkedAt).getTime() : 0;
    return checked > 0 && (Date.now() - checked) < TubeRadar.license.CACHE_DAYS * 86400000;
  }

  function isFresh(entry) {
    return !!(entry && entry.fetchedAt && (Date.now() - entry.fetchedAt) < BASELINE_TTL_MS);
  }

  function downloadText(filename, content, mime) {
    try {
      var blob = new Blob([content], { type: mime || 'text/plain;charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.style.display = 'none';
      document.documentElement.appendChild(a);
      a.click();
      setTimeout(function () { URL.revokeObjectURL(url); if (a.parentNode) a.parentNode.removeChild(a); }, 1200);
    } catch (e) { toast('Export failed'); }
  }

  // ------------------------------------------------------ page metadata -----
  function findChannelIdFromPage() {
    if (state.channelIdCache.url === location.href) return state.channelIdCache.id;
    var id = '';
    try {
      var html = document.documentElement ? document.documentElement.innerHTML : '';
      var m = html.match(/"externalId":"(UC[A-Za-z0-9_-]{22})"/) || html.match(/"channelId":"(UC[A-Za-z0-9_-]{22})"/);
      if (m) id = m[1];
    } catch (e) { /* ignore */ }
    state.channelIdCache = { url: location.href, id: id };
    return id;
  }

  function readChannelMeta(ctx) {
    var meta = { channelName: '', subscriberCount: null, subscriberText: '', avatar: '' };
    if (!ctx || !ctx.isChannelPage) {
      return meta;
    }
    try {
      var nameEl = document.querySelector('yt-page-header-view-model #text, ytd-channel-name #text, #channel-name #text, ytd-channel-name a, ytc-handles-header-view-model');
      if (nameEl && nameEl.textContent && nameEl.textContent.trim()) meta.channelName = nameEl.textContent.trim().split('\n')[0].trim();
    } catch (e) { /* ignore */ }
    if (!meta.channelName) {
      var og = document.querySelector('meta[property="og:title"]');
      if (og && og.getAttribute('content')) meta.channelName = og.getAttribute('content');
    }
    if (!meta.channelName && document.title) meta.channelName = document.title.replace(/\s*-\s*YouTube\s*$/, '').trim();

    // Subscriber text: header aria-labels / subscriber count element.
    try {
      var candidate = '';
      var subEl = document.querySelector('#subscriber-count, yt-subscriber-count-view-model, .yt-subscriber-count');
      if (subEl && subEl.textContent) candidate = subEl.textContent.trim();
      if (!candidate) {
        var ariaEls = document.querySelectorAll('yt-page-header-view-model [aria-label], #page-header [aria-label], ytd-c4-tabbed-header-renderer [aria-label]');
        for (var i = 0; i < ariaEls.length && i < 40; i++) {
          var al = ariaEls[i].getAttribute('aria-label') || '';
          if (/(?:subscribers?|구독자|チャンネル登録者数|位订阅者)/i.test(al)) { candidate = al; break; }
        }
      }
      if (candidate) {
        meta.subscriberText = candidate;
        meta.subscriberCount = viewsLib.parseSubscribers(candidate);
      }
      var avatarEl = document.querySelector('yt-page-header-view-model img, #page-header img, ytd-c4-tabbed-header-renderer img');
      if (avatarEl) meta.avatar = avatarEl.src || '';
    } catch (e2) { /* ignore */ }
    return meta;
  }

  // ------------------------------------------------------- card detection --
  var CARD_SEL = 'ytd-rich-item-renderer, ytd-video-renderer, ytd-grid-video-renderer, ytd-compact-video-renderer, ytd-reel-item-renderer, yt-lockup-view-model, ytd-rich-grid-media, ytd-playlist-video-renderer';
  var EXCLUDE_SEL = 'ytd-comments, #comments, ytd-masthead, ytd-guide-renderer, ytd-mini-guide-renderer, ytmusic-guide-renderer, tp-yt-paper-dialog, #tuberadar-panel-host, [data-tuberadar-ui]';

  function countDistinctIds(node) {
    var set = {};
    try {
      var anchors = node.querySelectorAll('a[href*="/watch?v="], a[href*="/shorts/"]');
      for (var i = 0; i < anchors.length; i++) {
        var id = detector.videoIdFromHref(anchors[i].getAttribute('href') || anchors[i].href || '');
        if (id) set[id] = true;
      }
    } catch (e) { /* ignore */ }
    return Object.keys(set).length;
  }

  function outerCard(node) {
    var cur = node;
    for (var i = 0; i < 3; i++) {
      var p = cur.parentElement;
      if (!p || !p.matches) break;
      try {
        if (p.matches(CARD_SEL) && countDistinctIds(p) <= 1) cur = p;
        else break;
      } catch (e) { break; }
    }
    return cur;
  }

  function collectCards() {
    var ctx = detector.parsePageContext(location.href);
    if (!ctx || !ctx.pageType) return { ctx: ctx, items: [] };
    if (ctx.pageType === 'watch' || ctx.pageType === 'other') return { ctx: ctx, items: [] };
    var meta = readChannelMeta(ctx);
    var channelId = ctx.channelId || (ctx.isChannelPage ? findChannelIdFromPage() : '');
    var fullCtx = {
      pageType: ctx.pageType,
      handle: ctx.handle,
      channelId: channelId,
      isChannelPage: ctx.isChannelPage,
      isShorts: ctx.isShorts,
      channelName: meta.channelName,
      sourceUrl: location.href
    };

    var anchors;
    try {
      anchors = document.querySelectorAll('a[href*="/watch?v="], a[href*="/shorts/"], a[href^="/watch?v="], a[href^="/shorts/"]');
    } catch (e) { anchors = []; }

    var roots = [];
    for (var i = 0; i < anchors.length; i++) {
      var a = anchors[i];
      try {
        if (a.closest && a.closest(EXCLUDE_SEL)) continue;
      } catch (e2) { /* ignore */ }
      var root = detector.findCardRoot(a);
      if (!root || !root.dataset) continue;
      root = outerCard(root);
      if (roots.indexOf(root) !== -1) continue;
      try { if (root.closest && root.closest('[data-tuberadar-ui]')) continue; } catch (e3) { /* ignore */ }
      roots.push(root);
    }

    var items = [];
    for (var r = 0; r < roots.length; r++) {
      var card = detector.extractCardFromElement(roots[r], fullCtx);
      if (!card) continue;
      if (ctx.isChannelPage && !card.channelName && meta.channelName) card.channelName = meta.channelName;
      items.push({ root: roots[r], card: card });
    }
    return { ctx: fullCtx, meta: meta, items: items };
  }

  // ----------------------------------------------------- group baselines ----
  function groupKeyOf(card) {
    if (card.channelId) return 'channel:' + card.channelId;
    if (card.channelHandle) return 'handle:' + String(card.channelHandle).toLowerCase();
    if (card.channelName) return 'name:' + String(card.channelName).toLowerCase();
    return '';
  }

  function pageKey(ctx) {
    return snapLib.channelKey({ channelId: ctx.channelId, handle: ctx.handle, channelName: ctx.channelName });
  }

  function requestBaselineIfNeeded(key, sample, ctx) {
    if (!key || state.requested[key]) return;
    var cached = state.baselines[key];
    if (isFresh(cached) && cached.baseline && cached.baseline.reliable) return;
    var handle = (sample && sample.channelHandle) || (ctx && ctx.handle) || '';
    var channelId = (sample && sample.channelId) || (ctx && ctx.channelId) || '';
    if (!handle && !channelId) return;
    state.requested[key] = true;
    sendMessage({ type: 'FETCH_CHANNEL_BASELINE', handle: handle, channelId: channelId }).then(function (res) {
      if (!res || !res.ok || !res.baseline) return;
      var entry = {
        fetchedAt: Date.now(),
        baseline: res.baseline,
        subscriberCount: res.subscriberCount,
        subscriberText: res.subscriberText || '',
        title: res.title || '',
        handle: res.handle || handle,
        channelId: res.channelId || channelId
      };
      state.baselines[key] = entry;
      if (res.handle) state.baselines['handle:' + String(res.handle).toLowerCase()] = entry;
      if (res.channelId) state.baselines['channel:' + res.channelId] = entry;
      var o = {}; o[KEYS.baselines] = state.baselines;
      storageSet(o);
      computeAndRender(false);
    });
  }

  // ------------------------------------------------------- enrich & UI -----
  function stripRecordUI() {
    for (var i = 0; i < state.records.length; i++) {
      var rec = state.records[i];
      if (!rec.refs) continue;
      ['top', 'bar'].forEach(function (k) {
        var n = rec.refs[k];
        if (n && n.parentNode) n.parentNode.removeChild(n);
      });
      rec.refs = null;
    }
  }

  function computeAndRender(rescan) {
    var ctx = state.ctx || detector.parsePageContext(location.href);
    var meta = state.meta || {};

    if (rescan) {
      // Remove our previously injected UI so card text extraction stays clean
      // (injected chips/badges must never be mistaken for a title or view count).
      stripRecordUI();
      var collected = collectCards();
      state.ctx = collected.ctx;
      state.meta = collected.meta || { channelName: '', subscriberCount: null, subscriberText: '', avatar: '' };
      ctx = state.ctx;
      meta = state.meta;

      // Rebuild records, preserving nothing from the previous DOM pass.
      var oldByRoot = {};
      state.records = [];
      for (var i = 0; i < collected.items.length; i++) {
        var it = collected.items[i];
        it.record = { root: it.root, card: it.card, info: null, refs: null, order: ++state.seq };
        state.records.push(it.record);
      }
      // Deduplicate by video ID (keep the record that has views).
      var seen = {};
      var deduped = [];
      for (var d = 0; d < state.records.length; d++) {
        var rec = state.records[d];
        var id = rec.card.videoId;
        if (seen[id]) {
          var prev = seen[id];
          if ((prev.card.views === null || prev.card.views === undefined) && rec.card.views !== null && rec.card.views !== undefined) {
            seen[id] = rec;
            deduped[deduped.indexOf(prev)] = rec;
          }
          continue;
        }
        seen[id] = rec;
        deduped.push(rec);
      }
      state.records = deduped;
    }

    var records = state.records;
    if (!records.length) {
      state.primaryBaseline = null;
      state.diff = null;
      state.newOutlierIds = {};
      renderPanel();
      return;
    }

    // Group records: on a channel page everything shares one baseline. On
    // search/home/Shorts, group by channel; groups with <3 videos fall back
    // to the cached / background-fetched channel baseline.
    var groups = [];
    var groupMap = {};
    var isChannelPage = !!(ctx && ctx.isChannelPage);
    for (var g = 0; g < records.length; g++) {
      var recG = records[g];
      var key = isChannelPage ? (pageKey(ctx) || '__page') : (groupKeyOf(recG.card) || '__unknown');
      if (!groupMap[key]) { groupMap[key] = []; groups.push({ key: key, list: groupMap[key] }); }
      groupMap[key].push(recG);
    }

    var primaryBaseline = null;
    var outliers3x = 0, outliers5x = 0, outliers10x = 0;
    var topMultiplier = null, topVideoId = null;
    var maxViews = -1;

    for (var gi = 0; gi < groups.length; gi++) {
      var group = groups[gi];
      var cards = group.list.map(function (r) { return r.card; });
      var localBaseline = outlier.computeBaseline(cards);
      var cached = state.baselines[group.key];
      var baseline = localBaseline;
      var subscribers = isChannelPage ? meta.subscriberCount : null;

      if (!baseline.reliable && cached && cached.baseline && cached.baseline.reliable && isFresh(cached)) {
        baseline = cached.baseline;
      }
      if (!isChannelPage && cached && isFresh(cached) && typeof cached.subscriberCount === 'number') {
        subscribers = cached.subscriberCount;
      }
      if (!baseline.reliable) {
        requestBaselineIfNeeded(group.key, group.list[0].card, ctx);
      }
      for (var c = 0; c < group.list.length; c++) {
        group.list[c].groupKey = group.key;
      }
      var analyzed = outlier.analyzeChannel(cards, { baseline: baseline, subscribers: subscribers });
      for (var a = 0; a < group.list.length; a++) {
        var info = analyzed.videos[a];
        group.list[a].info = info;
      }

      // Track aggregate stats (avoid double-counting the same channel baseline).
      if (baseline.reliable && baseline.count > 0) {
        if (!primaryBaseline || (isChannelPage && group.key !== '__page') || baseline.count > primaryBaseline.count) {
          if (!primaryBaseline || isChannelPage) primaryBaseline = baseline;
          else if (baseline.count > primaryBaseline.count) primaryBaseline = baseline;
        }
      }
      for (var s = 0; s < analyzed.videos.length; s++) {
        var v = analyzed.videos[s];
        if (v.multiplier !== null && v.multiplier !== undefined) {
          if (v.multiplier >= 3) outliers3x++;
          if (v.multiplier >= 5) outliers5x++;
          if (v.multiplier >= 10) outliers10x++;
          if (topMultiplier === null || v.multiplier > topMultiplier) { topMultiplier = v.multiplier; topVideoId = v.videoId; }
        }
        if (typeof v.views === 'number' && v.views > maxViews) maxViews = v.views;
      }
    }
    state.primaryBaseline = primaryBaseline;
    state.aggStats = {
      count: records.length,
      outliers3x: outliers3x,
      outliers5x: outliers5x,
      outliers10x: outliers10x,
      topMultiplier: topMultiplier,
      topVideoId: topVideoId
    };

    // Pro: channel snapshot diff → 🆕 NEW OUTLIER.
    state.diff = null;
    state.newOutlierIds = {};
    if (isChannelPage && isProActive()) {
      var keySnapshot = pageKey(ctx);
      var snap = keySnapshot ? state.snapshots[keySnapshot] : null;
      if (snap) {
        var currentVideos = records.map(function (r) { return r.info; });
        state.diff = snapLib.diff(snap, currentVideos);
        state.newOutlierIds = snapLib.newOutlierIds(state.diff);
      }
    }

    for (var u = 0; u < records.length; u++) updateCardUI(records[u]);
    renderPanel();
    applyFilter();
  }

  function badgeClassFor(tier) {
    if (tier === 'viral') return 'tuberadar-badge tuberadar-badge-viral';
    if (tier === 'outlier') return 'tuberadar-badge tuberadar-badge-outlier';
    if (tier === 'normal') return 'tuberadar-badge tuberadar-badge-normal';
    return 'tuberadar-badge tuberadar-badge-unknown';
  }

  function updateCardUI(rec) {
    var info = rec.info || {};
    var card = rec.card;
    if (!rec.refs) {
      var badge = el('span', { class: 'tuberadar-badge' });
      var viewsChip = el('span', { class: 'tuberadar-chip' });
      var ratioChip = el('span', { class: 'tuberadar-chip' });
      var ageChip = el('span', { class: 'tuberadar-chip' });
      var newChip = el('span', { class: 'tuberadar-new', text: '🆕 NEW OUTLIER' });
      newChip.style.display = 'none';
      var top = el('div', { class: 'tuberadar-top' }, [badge, viewsChip, ratioChip, ageChip, newChip]);
      top.setAttribute('data-tuberadar-ui', 'top');

      var saveBtn = el('button', { class: 'tuberadar-btn', type: 'button' });
      saveBtn.addEventListener('click', function (ev) { ev.preventDefault(); ev.stopPropagation(); toggleSave(rec); });
      var analyzeLabel = document.createDocumentFragment();
      analyzeLabel.appendChild(document.createTextNode('✨ Deconstruct'));
      analyzeLabel.appendChild(el('span', { class: 'tuberadar-pro-tag', text: 'PRO' }));
      var analyzeBtn = el('button', { class: 'tuberadar-btn tuberadar-btn-pro', type: 'button' });
      analyzeBtn.appendChild(analyzeLabel);
      analyzeBtn.addEventListener('click', function (ev) { ev.preventDefault(); ev.stopPropagation(); analyzeRecord(rec); });

      var bar = el('div', { class: 'tuberadar-bar' }, [saveBtn, analyzeBtn]);
      bar.setAttribute('data-tuberadar-ui', 'bar');

      try {
        rec.root.insertBefore(top, rec.root.firstChild);
        rec.root.appendChild(bar);
      } catch (e) { /* ignore */ }
      rec.refs = { top: top, badge: badge, viewsChip: viewsChip, ratioChip: ratioChip, ageChip: ageChip, newChip: newChip, bar: bar, saveBtn: saveBtn, analyzeBtn: analyzeBtn };
    }

    var refs = rec.refs;
    var tier = info.tier || 'unknown';
    refs.badge.className = badgeClassFor(tier);
    refs.badge.textContent = info.badgeText || '—';
    refs.badge.title = info.multiplier !== null && info.multiplier !== undefined
      ? (info.multiplier + 'x the channel median (' + viewsLib.formatCompact(info.baselineMedian || 0) + ' views)')
      : 'Not enough channel data for a baseline yet';

    refs.top.classList.toggle('tuberadar-top-viral', tier === 'viral');
    refs.top.classList.toggle('tuberadar-top-outlier', tier === 'outlier');

    refs.viewsChip.textContent = info.views !== null && info.views !== undefined ? '👁 ' + viewsLib.formatCompact(info.views) : '';
    refs.viewsChip.style.display = info.views !== null && info.views !== undefined ? '' : 'none';

    refs.ratioChip.textContent = info.ratioText ? '📊 ' + info.ratioText : '';
    refs.ratioChip.style.display = info.ratioText ? '' : 'none';

    var ageText = info.ageDays !== null && info.ageDays !== undefined ? viewsLib.formatAge(info.ageDays) : (card.publishedText || '');
    refs.ageChip.textContent = ageText ? '🕒 ' + ageText : '';
    refs.ageChip.style.display = ageText ? '' : 'none';

    var isNew = !!state.newOutlierIds[String(card.videoId)];
    refs.newChip.style.display = isNew ? '' : 'none';

    var saved = state.swipe.some(function (v) { return String(v.videoId) === String(card.videoId); });
    refs.saveBtn.textContent = saved ? '✓ Saved' : '🔖 Save';
    refs.saveBtn.className = saved ? 'tuberadar-btn tuberadar-btn-saved' : 'tuberadar-btn';
  }

  function refreshNewChips() {
    for (var i = 0; i < state.records.length; i++) {
      var rec = state.records[i];
      if (!rec.refs || !rec.refs.newChip) continue;
      rec.refs.newChip.style.display = state.newOutlierIds[String(rec.card.videoId)] ? '' : 'none';
    }
  }

  // ------------------------------------------------------ card actions -----
  function savedVideoFromRecord(rec) {
    var info = rec.info || {};
    var card = rec.card;
    return {
      videoId: card.videoId,
      title: card.title,
      channelName: card.channelName || (state.meta && state.meta.channelName) || '',
      channelHandle: card.channelHandle || (state.ctx && state.ctx.handle) || '',
      channelId: card.channelId || (state.ctx && state.ctx.channelId) || '',
      isShort: !!card.isShort,
      views: info.views !== undefined ? info.views : card.views,
      viewsText: card.viewsText || '',
      ageDays: info.ageDays !== undefined ? info.ageDays : card.ageDays,
      publishedText: card.publishedText || '',
      durationText: card.durationText || '',
      thumbnailUrl: card.thumbnailUrl || '',
      url: card.url,
      multiplier: info.multiplier !== undefined ? info.multiplier : null,
      tier: info.tier || 'unknown',
      score: info.score !== undefined ? info.score : null,
      baselineMedian: info.baselineMedian !== undefined ? info.baselineMedian : null,
      viewsPerSub: info.viewsPerSub !== undefined ? info.viewsPerSub : null,
      savedAt: new Date().toISOString(),
      sourceUrl: location.href
    };
  }

  function syncSaveButtons() {
    var byId = {};
    for (var i = 0; i < state.swipe.length; i++) byId[String(state.swipe[i].videoId)] = true;
    for (var j = 0; j < state.records.length; j++) {
      var rec = state.records[j];
      if (!rec.refs || !rec.refs.saveBtn) continue;
      var saved = !!byId[String(rec.card.videoId)];
      rec.refs.saveBtn.textContent = saved ? '✓ Saved' : '🔖 Save';
      rec.refs.saveBtn.className = saved ? 'tuberadar-btn tuberadar-btn-saved' : 'tuberadar-btn';
    }
  }

  function toggleSave(rec) {
    var id = String(rec.card.videoId);
    var idx = -1;
    for (var i = 0; i < state.swipe.length; i++) {
      if (String(state.swipe[i].videoId) === id) { idx = i; break; }
    }
    if (idx >= 0) {
      state.swipe.splice(idx, 1);
      toast('Removed from Swipe File');
    } else {
      state.swipe.unshift(savedVideoFromRecord(rec));
      toast('Saved to Swipe File');
    }
    syncSaveButtons();
    renderPanel();
    var o = {}; o[KEYS.swipe] = state.swipe;
    storageSet(o);
  }

  function analyzeRecord(rec) {
    var id = String(rec.card.videoId);
    var exists = state.swipe.some(function (v) { return String(v.videoId) === id; });
    if (!exists) {
      state.swipe.unshift(savedVideoFromRecord(rec));
      syncSaveButtons();
      renderPanel();
      var o = {}; o[KEYS.swipe] = state.swipe;
      storageSet(o);
    }
    sendMessage({ type: 'OPEN_STUDIO', hash: '#analyze=' + encodeURIComponent(id) });
  }

  // ----------------------------------------------------- filter & sort -----
  function matchesFilter(rec) {
    var info = rec.info || {};
    var m = info.multiplier;
    if (state.filter !== 'all') {
      var min = Number(state.filter);
      if (m === null || m === undefined || m < min) return false;
    }
    if (state.format === 'shorts' && !rec.card.isShort) return false;
    if (state.format === 'long' && rec.card.isShort) return false;
    return true;
  }

  function applyFilter() {
    var records = state.records;
    var i;
    for (i = 0; i < records.length; i++) {
      var rec = records[i];
      if (rec.root && rec.root.classList) rec.root.classList.toggle('tuberadar-hidden', !matchesFilter(rec));
    }
    // Reorder visible cards inside each shared parent.
    var parentMap = typeof Map !== 'undefined' ? new Map() : null;
    if (!parentMap) return;
    var groups = [];
    for (i = 0; i < records.length; i++) {
      var r = records[i];
      if (!r.root || !r.root.parentElement) continue;
      var p = r.root.parentElement;
      var g = parentMap.get(p);
      if (!g) { g = []; parentMap.set(p, g); groups.push(g); }
      g.push(r);
    }
    for (var gi = 0; gi < groups.length; gi++) {
      var group = groups[gi];
      if (group.length < 2) continue;
      var sorted = group.slice().sort(function (a, b) {
        var ia = a.info || {}, ib = b.info || {};
        if (state.sort === 'views') {
          var va = typeof ia.views === 'number' ? ia.views : -1;
          var vb = typeof ib.views === 'number' ? ib.views : -1;
          if (vb !== va) return vb - va;
        } else if (state.sort === 'newest') {
          var na = typeof ia.ageDays === 'number' ? ia.ageDays : 1e9;
          var nb = typeof ib.ageDays === 'number' ? ib.ageDays : 1e9;
          if (na !== nb) return na - nb;
        } else {
          var sa = typeof ia.score === 'number' ? ia.score : -1;
          var sb = typeof ib.score === 'number' ? ib.score : -1;
          if (sb !== sa) return sb - sa;
        }
        return a.order - b.order;
      });
      // Skip the DOM move when the cards are already in the wanted order — this
      // avoids re-triggering our own MutationObserver on every render.
      var inOrder = true;
      for (var oi = 1; oi < sorted.length; oi++) {
        var prevEl = sorted[oi - 1].root, curEl = sorted[oi].root;
        if (prevEl.compareDocumentPosition && !(prevEl.compareDocumentPosition(curEl) & 4)) { inOrder = false; break; }
      }
      if (inOrder) continue;
      var parent = group[0].root.parentElement;
      for (var k = 0; k < sorted.length; k++) {
        if (sorted[k].root.parentElement === parent) parent.appendChild(sorted[k].root);
      }
    }
  }

  // --------------------------------------------------------- snapshots -----
  function saveCurrentSnapshot() {
    if (!isProActive()) {
      toast('Channel snapshots are a TubeRadar Pro feature');
      sendMessage({ type: 'OPEN_STUDIO', hash: '#settings' });
      return;
    }
    var ctx = state.ctx;
    if (!ctx || !ctx.isChannelPage) { toast('Open a channel page to save a snapshot'); return; }
    var key = pageKey(ctx);
    if (!key) { toast('Could not identify this channel'); return; }
    var videos = state.records.map(function (r) { return r.info; });
    if (!videos.length) { toast('No videos detected yet'); return; }
    var snap = snapLib.makeSnapshot(videos, {
      key: key,
      channelId: ctx.channelId || '',
      handle: ctx.handle || '',
      channelName: (state.meta && state.meta.channelName) || '',
      now: new Date()
    });
    state.snapshots[key] = snap;
    var o = {}; o[KEYS.snapshots] = state.snapshots;
    storageSet(o);
    computeAndRender(false);
    toast('Snapshot saved · ' + snap.count + ' videos · ' + snap.outlierCount + ' outliers');
  }

  // ------------------------------------------------------------- panel -----
  var panel = { host: null, root: null, els: {} };

  function buildPanel() {
    if (panel.host) return;
    var host = document.createElement('div');
    host.id = 'tuberadar-panel-host';
    host.setAttribute('data-tuberadar-ui', 'panel');
    host.style.cssText = 'position:fixed!important;right:16px!important;bottom:16px!important;z-index:2147483640!important;';
    var root = host.attachShadow({ mode: 'open' });
    root.innerHTML = [
      '<style>',
      '*{box-sizing:border-box;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Malgun Gothic",sans-serif;}',
      '.panel{width:292px;background:#0b1220;color:#e2e8f0;border-radius:14px;box-shadow:0 12px 32px rgba(0,0,0,.5);border:1px solid #1e293b;overflow:hidden;}',
      '.head{display:flex;align-items:center;gap:8px;padding:10px 12px;background:linear-gradient(135deg,#1e293b,#0b1220);border-bottom:1px solid #1e293b;}',
      '.logo{font-weight:800;font-size:13px;letter-spacing:.2px;color:#f8fafc;}',
      '.pro{font-size:9px;font-weight:800;padding:2px 6px;border-radius:5px;background:#334155;color:#cbd5e1;margin-left:auto;}',
      '.pro.on{background:linear-gradient(135deg,#ef4444,#f97316);color:#fff;}',
      '.collapse{appearance:none;border:0;background:#1e293b;color:#cbd5e1;border-radius:6px;width:22px;height:22px;cursor:pointer;font-size:14px;line-height:1;}',
      '.body{padding:10px 12px 12px;max-height:70vh;overflow:auto;}',
      '.stats{font-size:12px;color:#cbd5e1;margin-bottom:8px;line-height:1.5;}',
      '.stats b{color:#f8fafc;}',
      '.sub{font-size:11px;color:#94a3b8;margin-bottom:8px;line-height:1.45;}',
      '.chips{display:flex;flex-wrap:wrap;gap:5px;margin-bottom:8px;}',
      '.chip{appearance:none;border:1px solid #334155;background:#111c33;color:#cbd5e1;font-size:11px;font-weight:600;padding:5px 8px;border-radius:7px;cursor:pointer;white-space:nowrap;}',
      '.chip:hover{border-color:#64748b;}',
      '.chip.on{background:#ef4444;border-color:#ef4444;color:#fff;}',
      '.row{display:flex;align-items:center;gap:6px;margin-bottom:8px;}',
      '.row label{font-size:11px;color:#94a3b8;flex:0 0 auto;}',
      'select{flex:1;appearance:none;background:#111c33;border:1px solid #334155;color:#e2e8f0;border-radius:7px;padding:5px 8px;font-size:11px;font-weight:600;}',
      '.btn{appearance:none;border:1px solid #334155;background:#111c33;color:#e2e8f0;font-size:11px;font-weight:700;padding:7px 8px;border-radius:8px;cursor:pointer;}',
      '.btn:hover{border-color:#64748b;}',
      '.btn-primary{background:linear-gradient(135deg,#ef4444,#f97316);border-color:#f97316;color:#fff;}',
      '.btn-pro{background:#1e1b4b;border-color:#4f46e5;color:#c7d2fe;}',
      '.snap{display:flex;flex-direction:column;gap:4px;padding:8px;border:1px dashed #334155;border-radius:9px;margin-bottom:8px;}',
      '.snap .btn{width:100%;text-align:center;}',
      '.snap-note{font-size:11px;color:#94a3b8;line-height:1.4;}',
      '.snap-note.new{color:#34d399;font-weight:700;}',
      '.actions{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-top:8px;}',
      '.actions .wide{grid-column:1 / -1;}',
      '.foot{font-size:10px;color:#64748b;margin-top:8px;line-height:1.4;}',
      '</style>',
      '<div class="panel">',
      '  <div class="head"><span class="logo">📡 TubeRadar</span><span class="pro" id="proTag">FREE</span><button class="collapse" id="collapseBtn" title="Collapse">–</button></div>',
      '  <div class="body" id="panelBody">',
      '    <div class="stats" id="stats">Scanning videos…</div>',
      '    <div class="sub" id="subStats"></div>',
      '    <div class="chips" id="filterChips">',
      '      <button class="chip on" data-filter="all">All</button>',
      '      <button class="chip" data-filter="3">🔥 3x+</button>',
      '      <button class="chip" data-filter="5">🔥 5x+</button>',
      '      <button class="chip" data-filter="10">👑 10x+</button>',
      '    </div>',
      '    <div class="chips" id="formatChips">',
      '      <button class="chip on" data-format="all">All formats</button>',
      '      <button class="chip" data-format="shorts">Shorts</button>',
      '      <button class="chip" data-format="long">Long-form</button>',
      '    </div>',
      '    <div class="row"><label for="sortSel">Sort</label>',
      '      <select id="sortSel">',
      '        <option value="score">Outlier score (recency-weighted)</option>',
      '        <option value="views">Views (highest first)</option>',
      '        <option value="newest">Newest first</option>',
      '      </select>',
      '    </div>',
      '    <div class="snap">',
      '      <button class="btn" id="snapBtn">📸 Save channel snapshot</button>',
      '      <div class="snap-note" id="snapNote"></div>',
      '    </div>',
      '    <div class="actions">',
      '      <button class="btn" id="studioBtn">🔖 Swipe File</button>',
      '      <button class="btn" id="csvBtn">⬇ Export CSV</button>',
      '      <button class="btn btn-pro wide" id="aiBtn">✨ AI Viral Script &amp; Title Deconstructor — PRO</button>',
      '    </div>',
      '    <div class="foot">Badges compare each video with the channel\'s recent median views. 100% local — no login, no TubeRadar server.</div>',
      '  </div>',
      '</div>'
    ].join('');

    panel.host = host;
    panel.root = root;
    var q = function (sel) { return root.querySelector(sel); };
    panel.els = {
      body: q('#panelBody'), stats: q('#stats'), subStats: q('#subStats'), proTag: q('#proTag'),
      collapseBtn: q('#collapseBtn'), filterChips: q('#filterChips'), formatChips: q('#formatChips'),
      sortSel: q('#sortSel'), snapBtn: q('#snapBtn'), snapNote: q('#snapNote'),
      studioBtn: q('#studioBtn'), csvBtn: q('#csvBtn'), aiBtn: q('#aiBtn')
    };

    panel.els.collapseBtn.addEventListener('click', function () {
      state.collapsed = !state.collapsed;
      panel.els.body.style.display = state.collapsed ? 'none' : '';
      panel.els.collapseBtn.textContent = state.collapsed ? '+' : '–';
    });
    panel.els.filterChips.addEventListener('click', function (ev) {
      var btn = ev.target.closest ? ev.target.closest('[data-filter]') : null;
      if (!btn) return;
      state.filter = btn.getAttribute('data-filter');
      renderPanel();
      applyFilter();
    });
    panel.els.formatChips.addEventListener('click', function (ev) {
      var btn = ev.target.closest ? ev.target.closest('[data-format]') : null;
      if (!btn) return;
      state.format = btn.getAttribute('data-format');
      renderPanel();
      applyFilter();
    });
    panel.els.sortSel.addEventListener('change', function () {
      state.sort = panel.els.sortSel.value;
      applyFilter();
    });
    panel.els.snapBtn.addEventListener('click', saveCurrentSnapshot);
    panel.els.studioBtn.addEventListener('click', function () { sendMessage({ type: 'OPEN_STUDIO', hash: '#swipe' }); });
    panel.els.aiBtn.addEventListener('click', function () { sendMessage({ type: 'OPEN_STUDIO', hash: '#analyze' }); });
    panel.els.csvBtn.addEventListener('click', function () {
      if (!state.swipe.length) { toast('No saved videos yet — press 🔖 Save on a video first'); return; }
      var stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
      downloadText('tuberadar-swipe-' + stamp + '.csv', TubeRadar.csv.toCSV(state.swipe), 'text/csv;charset=utf-8');
      toast('CSV exported · ' + state.swipe.length + ' videos');
    });

    document.documentElement.appendChild(host);
  }

  function setChips(container, attr, value) {
    if (!container) return;
    var btns = container.querySelectorAll('[data-' + attr + ']');
    for (var i = 0; i < btns.length; i++) {
      var on = btns[i].getAttribute('data-' + attr) === String(value);
      btns[i].className = on ? 'chip on' : 'chip';
    }
  }

  function renderPanel() {
    if (!panel.host) return;
    var ctx = state.ctx || {};
    var show = ctx.pageType === 'channel' || ctx.pageType === 'search' || ctx.pageType === 'home' || ctx.pageType === 'shorts';
    panel.host.style.display = show ? '' : 'none';
    if (!show) return;

    var els = panel.els;
    var pro = isProActive();
    els.proTag.textContent = pro ? 'PRO' : 'FREE';
    els.proTag.className = pro ? 'pro on' : 'pro';
    els.aiBtn.textContent = '✨ AI Viral Script & Title Deconstructor' + (pro ? '' : ' — PRO');

    var recs = state.records;
    var stats = state.aggStats || { count: recs.length, outliers3x: 0, outliers5x: 0, outliers10x: 0 };
    var base = state.primaryBaseline;
    if (!recs.length) {
      els.stats.innerHTML = 'No video cards found yet — open a channel\'s <b>Videos</b> tab, search results, home or Shorts feed.';
      els.subStats.textContent = '';
    } else {
      var baseText = base && base.median ? (' · median baseline <b>' + viewsLib.formatCompact(base.median) + '</b>') : ' · collecting channel baseline…';
      els.stats.innerHTML = '<b>' + recs.length + '</b> videos' + baseText + '<br>Outliers: <b>' + stats.outliers3x + '</b> ≥3x · <b>' + stats.outliers5x + '</b> ≥5x · <b>' + stats.outliers10x + '</b> ≥10x';
      var subParts = [];
      if (ctx.isChannelPage && state.meta) {
        if (state.meta.channelName) subParts.push(state.meta.channelName);
        if (state.meta.subscriberCount !== null && state.meta.subscriberCount !== undefined) subParts.push(viewsLib.formatCompact(state.meta.subscriberCount) + ' subscribers');
      } else {
        subParts.push('Multi-channel page — per-channel baselines are fetched automatically.');
      }
      els.subStats.textContent = subParts.join(' · ');
    }

    setChips(els.filterChips, 'filter', state.filter);
    setChips(els.formatChips, 'format', state.format);
    els.sortSel.value = state.sort;

    // Snapshot section
    if (!pro) {
      els.snapBtn.textContent = '📸 Channel snapshot diff 🔒 PRO';
      els.snapNote.className = 'snap-note';
      els.snapNote.textContent = 'Highlights 🆕 NEW OUTLIER videos vs your last visit. Unlock with TubeRadar Pro.';
    } else if (!ctx.isChannelPage) {
      els.snapBtn.textContent = '📸 Save channel snapshot';
      els.snapNote.className = 'snap-note';
      els.snapNote.textContent = 'Open a channel page to snapshot its outliers.';
    } else {
      var key = pageKey(ctx);
      var snap = key ? state.snapshots[key] : null;
      els.snapBtn.textContent = snap ? '📸 Update channel snapshot' : '📸 Save channel snapshot';
      if (snap && state.diff) {
        if (state.diff.counts.newOutliers > 0) {
          els.snapNote.className = 'snap-note new';
          els.snapNote.textContent = '🆕 ' + state.diff.counts.newOutliers + ' new outlier' + (state.diff.counts.newOutliers > 1 ? 's' : '') + ' since ' + String(snap.takenAt || '').slice(0, 10) + ' (' + state.diff.counts.added + ' new videos)';
        } else {
          els.snapNote.className = 'snap-note';
          els.snapNote.textContent = 'No new outliers since ' + String(snap.takenAt || '').slice(0, 10) + ' · ' + snap.count + ' videos in snapshot' + (state.diff.counts.removed ? ' · ' + state.diff.counts.removed + ' gone' : '');
        }
      } else if (snap) {
        els.snapNote.className = 'snap-note';
        els.snapNote.textContent = 'Snapshot ' + String(snap.takenAt || '').slice(0, 10) + ' · ' + snap.count + ' videos · ' + snap.outlierCount + ' outliers';
      } else {
        els.snapNote.className = 'snap-note';
        els.snapNote.textContent = 'Save this channel\'s current videos; on your next visit new outliers get a 🆕 NEW OUTLIER chip.';
      }
    }
  }

  // ---------------------------------------------------- navigation / scan --
  function scheduleScan(delay) {
    clearTimeout(state.scanTimer);
    state.scanTimer = setTimeout(function () { runScan(); }, typeof delay === 'number' ? delay : 450);
  }

  function runScan() {
    if (state.scanning) return;
    state.scanning = true;
    try {
      state.lastScanAt = Date.now();
      computeAndRender(true);
    } catch (e) {
      // Never break YouTube's page because of us.
      try { console.warn('[TubeRadar] scan error', e); } catch (e2) { /* ignore */ }
    } finally {
      state.scanning = false;
    }
  }

  function onNavigate() {
    if (location.href === state.lastHref) return;
    state.lastHref = location.href;
    state.records = [];
    state.diff = null;
    state.newOutlierIds = {};
    state.aggStats = null;
    state.ctx = detector.parsePageContext(location.href);
    state.meta = { channelName: '', subscriberCount: null, subscriberText: '', avatar: '' };
    renderPanel();
    scheduleScan(350);
  }

  function startObservers() {
    window.addEventListener('yt-navigate-finish', onNavigate);
    window.addEventListener('popstate', onNavigate);
    document.addEventListener('yt-page-data-updated', function () { scheduleScan(500); });

    setInterval(onNavigate, 800);

    var mo = new MutationObserver(function (mutations) {
      var relevant = false;
      for (var i = 0; i < mutations.length && !relevant; i++) {
        var m = mutations[i];
        if (!m.addedNodes.length && !m.removedNodes.length) continue;
        if (m.target && m.target.closest && m.target.closest('[data-tuberadar-ui]')) continue;
        // Ignore mutations that only add/remove our own injected UI nodes.
        var anyExternal = false;
        var nodes = [];
        var a;
        for (a = 0; a < m.addedNodes.length; a++) nodes.push(m.addedNodes[a]);
        for (a = 0; a < m.removedNodes.length; a++) nodes.push(m.removedNodes[a]);
        for (a = 0; a < nodes.length; a++) {
          var n = nodes[a];
          if (n.nodeType === 1) {
            if (!(n.hasAttribute && n.hasAttribute('data-tuberadar-ui'))) anyExternal = true;
          } else if (n.nodeType === 3) {
            anyExternal = true;
          }
        }
        if (anyExternal) relevant = true;
      }
      if (!relevant) return;
      if (Date.now() - state.lastScanAt < 1200) return;
      scheduleScan(600);
    });
    try { mo.observe(document.body, { childList: true, subtree: true }); } catch (e) { /* ignore */ }

    // Storage changes from Studio (swipe delete / license activation).
    try {
      chrome.storage.onChanged.addListener(function (changes, area) {
        if (area !== 'local') return;
        var dirty = false;
        if (changes[KEYS.swipe]) { state.swipe = changes[KEYS.swipe].newValue || []; dirty = true; }
        if (changes[KEYS.license]) { state.license = changes[KEYS.license].newValue || null; dirty = true; }
        if (changes[KEYS.snapshots]) { state.snapshots = changes[KEYS.snapshots].newValue || {}; dirty = true; }
        if (dirty) {
          if (changes[KEYS.license] || changes[KEYS.snapshots]) computeAndRender(false);
          else { syncSaveButtons(); renderPanel(); }
        }
      });
    } catch (e2) { /* ignore */ }
  }

  // ------------------------------------------------------------- init ------
  function init() {
    storageGet([KEYS.swipe, KEYS.snapshots, KEYS.license, KEYS.baselines]).then(function (data) {
      state.swipe = Array.isArray(data[KEYS.swipe]) ? data[KEYS.swipe] : [];
      state.snapshots = data[KEYS.snapshots] || {};
      state.license = data[KEYS.license] || null;
      state.baselines = data[KEYS.baselines] || {};
      buildPanel();
      startObservers();
      state.ctx = detector.parsePageContext(location.href);
      renderPanel();
      scheduleScan(200);
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
