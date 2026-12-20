/* TubeRadar — lib/cloud.js
 * Creative Archive Cloud integration (unified archive API):
 *   - map a saved YouTube outlier video to a canonical Creative Archive item
 *   - build one-click save / create-board requests
 *   - interpret API responses (free board limit, invalid token, etc.)
 * Requests are performed by the background service worker (host permission).
 */
(function (root) {
  'use strict';
  var TubeRadar = (root.TubeRadar = root.TubeRadar || {});

  var BASE_URL = 'https://creative-archive.my99lover.workers.dev';
  var ARCHIVE_PATH = '/api/archive/items';
  var BOARDS_PATH = '/api/boards';
  var MAX_BATCH = 50;

  function normalizeBase(url) {
    var s = String(url || BASE_URL).trim().replace(/\/+$/, '');
    if (!/^https:\/\//i.test(s)) return BASE_URL;
    return s || BASE_URL;
  }

  function normalizeConfig(raw) {
    var r = raw && typeof raw === 'object' ? raw : {};
    return {
      baseUrl: normalizeBase(r.baseUrl),
      boardToken: String(r.boardToken || '').trim(),
      licenseKey: String(r.licenseKey || '').trim(),
      boardSlug: String(r.boardSlug || '').trim(),
      clientId: String(r.clientId || '').trim()
    };
  }

  function isConnected(config) {
    return !!normalizeConfig(config).boardToken;
  }

  function makeClientId() {
    var bytes = new Uint8Array(16);
    if (root.crypto && root.crypto.getRandomValues) root.crypto.getRandomValues(bytes);
    else for (var i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
    var hex = '';
    for (var j = 0; j < bytes.length; j++) hex += ('0' + bytes[j].toString(16)).slice(-2);
    return 'client_' + hex;
  }

  function tagSlug(v) {
    return String(v || '').trim().toLowerCase().replace(/[^a-z0-9\uac00-\ud7a3]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24);
  }

  function mapVideoToItem(video) {
    var v = video && typeof video === 'object' ? video : {};
    var id = String(v.videoId || '').trim();
    var isShort = !!v.isShort;
    var url = String(v.url || (id ? (isShort ? 'https://www.youtube.com/shorts/' + id : 'https://www.youtube.com/watch?v=' + id) : '')).trim();
    var thumb = String(v.thumbnailUrl || (id ? 'https://i.ytimg.com/vi/' + id + '/hqdefault.jpg' : '')).trim();
    var mult = (typeof v.multiplier === 'number' && isFinite(v.multiplier)) ? v.multiplier : null;
    var tier = String(v.tier || '').toLowerCase();
    var tags = ['youtube'];
    tags.push(isShort ? 'shorts' : 'longform');
    if (mult !== null) {
      if (mult >= 10) tags.push('10x-outlier');
      else if (mult >= 5) tags.push('5x-outlier');
      else if (mult >= 3) tags.push('3x-outlier');
      else tags.push('avg');
    } else if (tier === 'viral') tags.push('10x-outlier');
    else if (tier === 'outlier') tags.push('3x-outlier');
    if (v.channelName) tags.push('ch-' + tagSlug(v.channelName));
    if (Array.isArray(v.tags)) for (var i = 0; i < v.tags.length; i++) tags.push(v.tags[i]);
    var metrics = {};
    if (typeof v.ageDays === 'number') metrics.ageDays = v.ageDays;
    metrics.isShort = isShort;
    if (v.durationText) metrics.durationText = String(v.durationText);
    if (typeof v.baselineMedian === 'number') metrics.baselineMedian = v.baselineMedian;
    if (typeof v.viewsPerSub === 'number') metrics.viewsPerSub = v.viewsPerSub;
    if (v.channelId) metrics.channelId = String(v.channelId);
    if (v.publishedText) metrics.publishedText = String(v.publishedText);
    if (v.viewsText) metrics.viewsText = String(v.viewsText);
    if (v.badgeText) metrics.badgeText = String(v.badgeText);
    return {
      platform: 'youtube',
      externalId: id,
      title: String(v.title || '').trim(),
      advertiser: String(v.channelName || v.channel || '').trim(),
      body: String(v.description || '').trim(),
      hook: '',
      url: url,
      thumbnailUrl: thumb,
      tags: tags.filter(Boolean).slice(0, 10),
      daysRunning: null,
      views: typeof v.views === 'number' && isFinite(v.views) ? v.views : null,
      multiplier: mult,
      metrics: metrics
    };
  }

  function mapVideosToItems(videos) {
    var list = Array.isArray(videos) ? videos : [];
    var out = [];
    for (var i = 0; i < list.length; i++) {
      var it = mapVideoToItem(list[i]);
      if (it.externalId) out.push(it);
    }
    return out;
  }

  function chunkItems(items, size) {
    var list = Array.isArray(items) ? items : [];
    var n = size || MAX_BATCH;
    var out = [];
    for (var i = 0; i < list.length; i += n) out.push(list.slice(i, i + n));
    return out;
  }

  function buildSaveRequest(config, items) {
    var c = normalizeConfig(config);
    var list = Array.isArray(items) ? items : [items];
    var headers = { 'content-type': 'application/json' };
    if (c.boardToken) headers['x-board-token'] = c.boardToken;
    if (c.licenseKey) headers['x-license-key'] = c.licenseKey;
    var body = list.length === 1 ? { item: list[0] } : { items: list };
    return {
      url: c.baseUrl + ARCHIVE_PATH,
      method: 'POST',
      headers: headers,
      body: JSON.stringify(body)
    };
  }

  function buildCreateBoardRequest(config, name, clientId) {
    var c = normalizeConfig(config);
    var headers = { 'content-type': 'application/json' };
    var body = { name: String(name || 'TubeRadar Cloud Board').trim().slice(0, 80), clientId: String(clientId || c.clientId || '').trim() };
    if (c.licenseKey) body.licenseKey = c.licenseKey;
    return {
      url: c.baseUrl + BOARDS_PATH,
      method: 'POST',
      headers: headers,
      body: JSON.stringify(body)
    };
  }

  function buildBoardStatusRequest(config) {
    var c = normalizeConfig(config);
    if (!c.boardSlug) return null;
    return { url: c.baseUrl + BOARDS_PATH + '/' + encodeURIComponent(c.boardSlug), method: 'GET', headers: {}, body: null };
  }

  function interpretSaveResponse(status, json) {
    var d = json && typeof json === 'object' ? json : {};
    var ok = status >= 200 && status < 300 && d.ok === true;
    return {
      ok: ok,
      status: status,
      code: d.code || '',
      error: d.error || (ok ? null : ('Request failed (HTTP ' + status + ')')),
      saved: Array.isArray(d.saved) ? d.saved : [],
      savedCount: Array.isArray(d.saved) ? d.saved.length : 0,
      skipped: Array.isArray(d.skipped) ? d.skipped : [],
      itemCount: typeof d.itemCount === 'number' ? d.itemCount : null,
      limitReached: !!d.limitReached,
      upgraded: !!d.upgraded,
      board: d.board || null,
      shareUrl: d.shareUrl || (d.board && d.board.shareUrl) || null,
      upgradeUrl: d.upgradeUrl || null
    };
  }

  function interpretBoardResponse(status, json) {
    var d = json && typeof json === 'object' ? json : {};
    var ok = status >= 200 && status < 300 && d.ok === true;
    return { ok: ok, status: status, error: d.error || (ok ? null : ('Request failed (HTTP ' + status + ')')), board: d.board || null, token: d.token || null, code: d.code || '', upgradeUrl: d.upgradeUrl || null };
  }

  TubeRadar.cloud = {
    BASE_URL: BASE_URL,
    ARCHIVE_PATH: ARCHIVE_PATH,
    BOARDS_PATH: BOARDS_PATH,
    MAX_BATCH: MAX_BATCH,
    normalizeBase: normalizeBase,
    normalizeConfig: normalizeConfig,
    isConnected: isConnected,
    makeClientId: makeClientId,
    mapVideoToItem: mapVideoToItem,
    mapVideosToItems: mapVideosToItems,
    chunkItems: chunkItems,
    buildSaveRequest: buildSaveRequest,
    buildCreateBoardRequest: buildCreateBoardRequest,
    buildBoardStatusRequest: buildBoardStatusRequest,
    interpretSaveResponse: interpretSaveResponse,
    interpretBoardResponse: interpretBoardResponse
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
