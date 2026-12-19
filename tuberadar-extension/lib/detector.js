/* TubeRadar — lib/detector.js
 * Robust detection of YouTube video cards and extraction of their fields:
 * videoId, title, view count, upload age, duration, channel, Shorts flag.
 *
 * Works on both the classic renderers (ytd-rich-item-renderer,
 * ytd-video-renderer, ytd-grid-video-renderer, ytd-reel-item-renderer) and
 * the 2025+ lockup UI (yt-lockup-view-model), plus search, home, Shorts feed
 * and channel video tabs. Text parsing is locale-tolerant (en/ko/ja/zh).
 */
(function (root) {
  'use strict';
  var TubeRadar = (root.TubeRadar = root.TubeRadar || {});
  var viewsLib = TubeRadar.views || (typeof require === 'function' ? require('./views.js') && root.TubeRadar.views : null);

  var ID_RE = /^[A-Za-z0-9_-]{11}$/;
  var DURATION_RE = /^\s*\d{1,2}:\d{2}(?::\d{2})?\s*$/;
  var CHANNEL_ID_RE = /^UC[A-Za-z0-9_-]{22}$/;

  var META_WORDS = /^(?:new|live|shorts|short|cc|4k|8k|hd|hdr|sponsored|ad|광고|재생|재생목록|playlist|mix|shorts\s*피드|new\s*동영상|라이브|live\s*now|now playing|지금 재생 중|함께 시청된 동영상|추천 동영상|추천|subscribed|구독중|구독|verified|공식 아티스트|official artist channel|멤버 전용|members only|예약됨|upcoming|premiere|프리미어 공개 예정|조회수)$/i;

  function isValidId(id) {
    return typeof id === 'string' && ID_RE.test(id);
  }

  /** Extract an 11-character YouTube video ID from any YouTube URL / href. */
  function videoIdFromHref(href) {
    var s = String(href === null || href === undefined ? '' : href).trim();
    if (!s) return null;
    var m;
    try {
      var base = 'https://www.youtube.com';
      var u = new URL(s, base);
      var host = u.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');
      if (host === 'youtu.be') {
        m = u.pathname.match(/^\/([A-Za-z0-9_-]{11})(?:$|\/)/);
        return m && isValidId(m[1]) ? m[1] : null;
      }
      if (!/(^|\.)youtube\.com$/.test(host) && host !== 'youtube-nocookie.com') {
        // Bare paths like "/watch?v=..." passed from the page are resolved by the base above.
        if (s.charAt(0) !== '/') return null;
      }
      if (u.pathname === '/watch' || u.pathname === '/watch/') {
        var v = u.searchParams.get('v');
        return isValidId(v) ? v : null;
      }
      m = u.pathname.match(/^\/(?:shorts|embed|live|v)\/([A-Za-z0-9_-]{11})(?:$|\/|\?)/);
      if (m && isValidId(m[1])) return m[1];
    } catch (e) {
      m = s.match(/(?:[?&]v=|\/shorts\/|\/embed\/|\/live\/|youtu\.be\/)([A-Za-z0-9_-]{11})/);
      return m && isValidId(m[1]) ? m[1] : null;
    }
    return null;
  }

  function isShortHref(href) {
    return /\/shorts\/[A-Za-z0-9_-]{11}/.test(String(href || ''));
  }

  /**
   * Identify what kind of YouTube page a URL is.
   * Returns { pageType, handle, channelId, isChannelPage, isShorts, path }.
   */
  function parsePageContext(url) {
    var u;
    try { u = new URL(String(url || ''), 'https://www.youtube.com'); }
    catch (e) { return { pageType: 'other', handle: '', channelId: '', isChannelPage: false, isShorts: false, path: '' }; }
    var path = u.pathname || '/';
    var handle = '';
    var channelId = '';
    var pageType = 'other';

    var m = path.match(/^\/@([^/]+)/);
    if (m) { handle = '@' + decodeURIComponent(m[1]); pageType = 'channel'; }
    m = path.match(/^\/channel\/(UC[A-Za-z0-9_-]{22})/);
    if (m) { channelId = m[1]; pageType = 'channel'; }
    m = path.match(/^\/(?:c|user)\/([^/]+)/);
    if (m && pageType !== 'channel') { handle = decodeURIComponent(m[1]); pageType = 'channel'; }

    if (path === '/watch' || /^\/live\/[A-Za-z0-9_-]{11}/.test(path) || /^\/shorts\/[A-Za-z0-9_-]{11}/.test(path)) {
      pageType = 'watch';
    } else if (/^\/shorts\/?$/.test(path)) {
      pageType = 'shorts';
    } else if (path === '/results' || path === '/results/') {
      pageType = 'search';
    } else if (path === '/' || path === '') {
      pageType = 'home';
    }

    return {
      pageType: pageType,
      handle: handle,
      channelId: channelId,
      isChannelPage: pageType === 'channel',
      isShorts: pageType === 'shorts' || /^\/shorts\//.test(path),
      path: path
    };
  }

  function textOf(el) {
    if (!el) return '';
    var t = '';
    try {
      t = (el.innerText !== undefined && el.innerText !== null) ? el.innerText : (el.textContent !== undefined ? el.textContent : '');
    } catch (e) { t = ''; }
    return String(t || '').replace(/\u00a0/g, ' ').trim();
  }

  function attrOf(el, name) {
    if (!el) return '';
    try {
      if (typeof el.getAttribute === 'function') {
        var v = el.getAttribute(name);
        if (v !== null && v !== undefined) return String(v);
      }
    } catch (e) { /* ignore */ }
    if (name === 'href' && typeof el.href === 'string') return el.href;
    return '';
  }

  function all(rootEl, selector) {
    if (!rootEl || typeof rootEl.querySelectorAll !== 'function') return [];
    try { return Array.prototype.slice.call(rootEl.querySelectorAll(selector) || []); } catch (e) { return []; }
  }

  function one(rootEl, selector) {
    if (!rootEl || typeof rootEl.querySelector !== 'function') return null;
    try { return rootEl.querySelector(selector) || null; } catch (e) { return null; }
  }

  function isMetaLine(line, ctx) {
    var s = String(line || '').trim();
    if (!s) return true;
    if (META_WORDS.test(s)) return true;
    if (DURATION_RE.test(s)) return true;
    if (/^[\d.,]+$/.test(s)) return true;
    if (/(?:views?|view|조회수|回視聴|次观看|觀看)/i.test(s) && s.length <= 40) return true;
    if (viewsLib) {
      var cleaned = s.replace(/^(?:streamed\s+|premiered\s+)/i, '');
      if ((/(?:\d+|a|an|one)\s+[a-z]+\s+ago\b/i.test(s) || /\d+\s*(?:초|분|시간|일|주|개월|달|년)\s*전/.test(s) || /\d+\s*(?:秒|分|時間|日|週間|か月|ヶ月|年)\s*前/.test(s) || /\d+\s*(?:天|周|个月|年)\s*前/.test(s)) && cleaned.length <= 32) {
        var p = viewsLib.parseAgo(s);
        if (p.ok) return true;
      }
    }
    if (ctx) {
      if (ctx.channelName && s === String(ctx.channelName).trim()) return true;
      if (ctx.handle && (s === ctx.handle || ('@' + s) === ctx.handle)) return true;
    }
    return false;
  }

  function pickTitle(lines, ctx) {
    var list = Array.isArray(lines) ? lines : [];
    for (var i = 0; i < list.length; i++) {
      var s = String(list[i] || '').replace(/\s+/g, ' ').trim();
      if (s.length < 2 || s.length > 200) continue;
      if (isMetaLine(s, ctx)) continue;
      if (/^https?:\/\//i.test(s)) continue;
      return s.replace(/\s*(?:\.\.\.|…)\s*more$/i, '').trim();
    }
    return '';
  }

  function findViewsText(lines, ariaLabels) {
    var allSegs = [];
    var i;
    if (Array.isArray(lines)) for (i = 0; i < lines.length; i++) allSegs.push(lines[i]);
    if (Array.isArray(ariaLabels)) for (i = 0; i < ariaLabels.length; i++) allSegs.push(ariaLabels[i]);
    var kw = /(?:views?|view|조회|回視聴|次观看|觀看|观看|회\b)/i;
    // Prefer a segment with an explicit view keyword.
    for (i = 0; i < allSegs.length; i++) {
      var s = String(allSegs[i] || '').replace(/\s+/g, ' ').trim();
      if (!s || DURATION_RE.test(s)) continue;
      if (!kw.test(s)) continue;
      if (viewsLib) {
        var cleaned = s.replace(/(?:streamed\s+|premiered\s+)?[^•·|]*ago\b.*$/i, '').trim();
        var v = viewsLib.parseViews(cleaned);
        if (v !== null) return s;
      }
    }
    for (i = 0; i < allSegs.length; i++) {
      var s2 = String(allSegs[i] || '').replace(/\s+/g, ' ').trim();
      if (!s2 || DURATION_RE.test(s2)) continue;
      if (/ago\s*$/i.test(s2) || /전\s*$/.test(s2)) continue;
      if (viewsLib && /^[\d.,]+\s*(?:천만|백만|억|億|亿|만|万|천|千|[KMBT])$/i.test(s2) && viewsLib.parseViews(s2) !== null) return s2;
    }
    return '';
  }

  function findAgeText(lines, ariaLabels) {
    var allSegs = [];
    if (Array.isArray(lines)) allSegs = allSegs.concat(lines);
    if (Array.isArray(ariaLabels)) allSegs = allSegs.concat(ariaLabels);
    for (var i = 0; i < allSegs.length; i++) {
      var s = String(allSegs[i] || '').replace(/\s+/g, ' ').trim();
      if (!s || s.length > 48) continue;
      if (!/(?:ago\b|전\s*$|전$|前$|yesterday|어제|today|방금|just now)/i.test(s)) continue;
      if (viewsLib) {
        var p = viewsLib.parseAgo(s);
        if (p.ok) return { text: s, days: p.days, iso: p.iso };
      }
    }
    return null;
  }

  /**
   * Extract a normalized video record from a card element (real DOM or a
   * lightweight fake node in unit tests).
   */
  function extractCardFromElement(card, ctx) {
    var context = ctx || {};
    if (!card) return null;

    var anchors = all(card, 'a[href]');
    var videoId = null;
    var hrefShort = false;
    var anchorTitleCandidates = [];
    var channelCandidates = [];
    var i;

    for (i = 0; i < anchors.length; i++) {
      var a = anchors[i];
      var href = attrOf(a, 'href') || (typeof a.href === 'string' ? a.href : '');
      var id = videoIdFromHref(href);
      if (id) {
        if (!videoId) videoId = id;
        if (isShortHref(href)) hrefShort = true;
        var at = textOf(a);
        if (at && at.length >= 2 && at.length <= 200) anchorTitleCandidates.push(at);
        var aria = attrOf(a, 'aria-label');
        if (aria) anchorTitleCandidates.push(aria);
      } else if (/^\/(?:@|channel\/|c\/|user\/)/.test(String(href || '').replace(/^https?:\/\/[^/]+/, ''))) {
        var ct = textOf(a);
        var handleMatch = String(href).match(/\/@([^/?#]+)/);
        var cidMatch = String(href).match(/\/channel\/(UC[A-Za-z0-9_-]{22})/);
        channelCandidates.push({ name: ct, handle: handleMatch ? '@' + handleMatch[1] : '', channelId: cidMatch ? cidMatch[1] : '' });
      }
    }

    if (!videoId) {
      // Fallback: a data attribute or inline href on the card itself.
      var rawHref = attrOf(card, 'href') || attrOf(card, 'data-href') || '';
      videoId = videoIdFromHref(rawHref);
      if (videoId && isShortHref(rawHref)) hrefShort = true;
    }
    if (!videoId) return null;

    var tag = String(card.tagName || '').toLowerCase();
    var isShort = hrefShort || /reel|shorts/.test(tag) || context.pageType === 'shorts';

    var rawText = textOf(card);
    var lines = rawText.split(/\n+/).map(function (l) { return l.replace(/\s+/g, ' ').trim(); }).filter(Boolean);

    // Aria labels often carry the cleanest numbers ("51 million views", "2 days ago").
    var ariaLabels = [];
    var ariaEls = all(card, '[aria-label]');
    for (i = 0; i < ariaEls.length && ariaLabels.length < 12; i++) {
      var al = attrOf(ariaEls[i], 'aria-label');
      if (al) ariaLabels.push(al);
    }

    // Title: dedicated title element first, then anchor text, then first non-meta line.
    var title = '';
    var titleEl = one(card, 'a#video-title-link, a#video-title, #video-title, h3 a, a.yt-lockup-metadata-view-model__title, a[title]');
    if (titleEl) {
      title = attrOf(titleEl, 'title') || textOf(titleEl);
    }
    if (!title) {
      for (i = 0; i < anchorTitleCandidates.length; i++) {
        var cand = anchorTitleCandidates[i].replace(/\s+/g, ' ').trim();
        if (cand.length < 2) continue;
        // Skip thumbnail aria-labels that are mostly metadata.
        if (/^\d+:\d+/.test(cand)) continue;
        title = cand.replace(/\s+\d+\s*(?:minutes?|mins?|seconds?|secs?|hours?|hrs?)(?:,\s*\d+\s*(?:seconds?|secs?))?\s*$/i, '').trim();
        break;
      }
    }
    if (!title) title = pickTitle(lines, context);
    title = String(title || '').replace(/\s+/g, ' ').trim().slice(0, 200);

    if (!title) title = '(untitled)';

    var viewsText = findViewsText(lines, ariaLabels);
    var views = viewsText && viewsLib ? viewsLib.parseViews(viewsText.replace(/(?:streamed\s+|premiered\s+)?[^•·|]*ago\b.*$/i, '').trim()) : null;
    if (views === null && viewsLib) {
      // "1.2M views • 2 days ago" in one aria label
      for (i = 0; i < ariaLabels.length; i++) {
        var v = viewsLib.extractViewsFromText(ariaLabels[i]);
        if (v !== null) { views = v; break; }
      }
    }
    if (views === null && viewsLib) {
      for (i = 0; i < lines.length && views === null; i++) {
        if (DURATION_RE.test(lines[i])) continue;
        if (/(?:views?|view|조회|回視聴|次观看|觀看)/i.test(lines[i])) {
          var pv = viewsLib.parseViews(lines[i]);
          if (pv !== null) { views = pv; viewsText = lines[i]; }
        }
      }
    }

    var age = findAgeText(lines, ariaLabels);
    if (!age && viewsLib) {
      // "1.2M views • 2 days ago" — look at the tail after the bullet inside any line.
      for (i = 0; i < lines.length; i++) {
        var parts = lines[i].split(/\s*[•·|]\s*/);
        for (var p = 0; p < parts.length; p++) {
          var pr = viewsLib.parseAgo(parts[p]);
          if (pr.ok && /ago|전|前/i.test(parts[p])) { age = { text: parts[p].trim(), days: pr.days, iso: pr.iso }; break; }
        }
        if (age) break;
      }
    }

    var durationText = '';
    for (i = 0; i < lines.length; i++) {
      if (DURATION_RE.test(lines[i])) { durationText = lines[i]; break; }
    }
    if (!durationText) {
      for (i = 0; i < ariaLabels.length; i++) {
        var dm = ariaLabels[i].match(/\b(\d{1,2}:\d{2}(?::\d{2})?)\b/);
        if (dm) { durationText = dm[1]; break; }
      }
    }

    var channelName = '';
    var channelHandle = '';
    var channelId = '';
    for (i = 0; i < channelCandidates.length; i++) {
      var cc = channelCandidates[i];
      if (!channelName && cc.name && cc.name.length >= 2 && cc.name.length <= 80) channelName = cc.name;
      if (!channelHandle && cc.handle) channelHandle = cc.handle;
      if (!channelId && cc.channelId) channelId = cc.channelId;
    }
    if (!channelName && context.isChannelPage) {
      channelName = context.channelName || '';
      channelHandle = channelHandle || context.handle || '';
      channelId = channelId || context.channelId || '';
    }
    if (!channelHandle && context.handle) channelHandle = context.handle;
    if (!channelId && context.channelId) channelId = context.channelId;

    var thumbnailUrl = '';
    var ytImg = one(card, 'yt-image img, img.yt-core-image');
    if (ytImg) thumbnailUrl = attrOf(ytImg, 'src') || (typeof ytImg.src === 'string' ? ytImg.src : '');
    if (!thumbnailUrl) {
      var img = one(card, 'img');
      if (img) thumbnailUrl = attrOf(img, 'src') || (typeof img.src === 'string' ? img.src : '');
    }

    var url = isShort ? 'https://www.youtube.com/shorts/' + videoId : 'https://www.youtube.com/watch?v=' + videoId;

    return {
      videoId: videoId,
      title: title,
      channelName: channelName,
      channelHandle: channelHandle,
      channelId: channelId,
      isShort: !!isShort,
      viewsText: viewsText || '',
      views: views,
      publishedText: age ? age.text : '',
      ageDays: age ? age.days : null,
      uploadDate: age ? age.iso : null,
      durationText: durationText,
      thumbnailUrl: thumbnailUrl,
      url: url,
      sourceUrl: context.sourceUrl || ''
    };
  }

  function uniqueVideoIdsIn(node) {
    var set = {};
    var anchors = all(node, 'a[href]');
    for (var i = 0; i < anchors.length; i++) {
      var href = attrOf(anchors[i], 'href') || (typeof anchors[i].href === 'string' ? anchors[i].href : '');
      var id = videoIdFromHref(href);
      if (id) set[id] = true;
    }
    return Object.keys(set);
  }

  function hasThumb(node) {
    if (!node) return false;
    var tag = String(node.tagName || '').toLowerCase();
    if (/ytd-rich-item-renderer|ytd-video-renderer|ytd-grid-video-renderer|ytd-compact-video-renderer|ytd-reel-item-renderer|yt-lockup-view-model|ytd-rich-grid-media|ytd-playlist-video-renderer/.test(tag)) return true;
    return !!one(node, 'img, yt-image, yt-thumbnail-view-model, video, ytd-thumbnail');
  }

  /**
   * Climb from an anchor to the smallest ancestor that holds exactly this one
   * video (one unique video ID in its subtree) and a thumbnail. Stops before
   * climbing into the grid/list container that holds several videos.
   */
  function findCardRoot(anchor, options) {
    var opts = options || {};
    var maxSteps = opts.maxSteps || 24;
    var node = anchor;
    var lastSingle = null;
    var steps = 0;
    while (node && steps < maxSteps) {
      var ids = uniqueVideoIdsIn(node);
      if (ids.length > 1) break;
      if (ids.length === 1) {
        lastSingle = node;
        if (hasThumb(node)) return node;
      }
      node = node.parentElement || null;
      steps++;
    }
    return lastSingle || anchor;
  }

  function dedupeByVideoId(cards) {
    var list = Array.isArray(cards) ? cards : [];
    var seen = {};
    var out = [];
    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      if (!c || !c.videoId) continue;
      if (seen[c.videoId]) continue;
      seen[c.videoId] = true;
      out.push(c);
    }
    return out;
  }

  function extractCardsFromElements(elements, ctx) {
    var list = Array.isArray(elements) ? elements : [];
    var out = [];
    for (var i = 0; i < list.length; i++) {
      var rec = extractCardFromElement(list[i], ctx);
      if (rec) out.push(rec);
    }
    return dedupeByVideoId(out);
  }

  /** Extract channel handle / id from a channel URL or "@handle" / "UC…" input. */
  function parseChannelInput(input) {
    var s = String(input === null || input === undefined ? '' : input).trim();
    if (!s) return null;
    if (CHANNEL_ID_RE.test(s)) return { type: 'id', channelId: s };
    if (/^@[^\s/]+$/.test(s)) return { type: 'handle', handle: s };
    try {
      var u = new URL(/^https?:\/\//i.test(s) ? s : 'https://' + s);
      var host = u.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');
      if (!/(^|\.)youtube\.com$/.test(host)) return null;
      var h = u.pathname.match(/^\/@([^/]+)/);
      if (h) return { type: 'handle', handle: '@' + decodeURIComponent(h[1]) };
      var c = u.pathname.match(/^\/channel\/(UC[A-Za-z0-9_-]{22})/);
      if (c) return { type: 'id', channelId: c[1] };
      var cu = u.pathname.match(/^\/(?:c|user)\/([^/]+)/);
      if (cu) return { type: 'path', path: u.pathname.replace(/\/+$/, '') };
    } catch (e) { /* ignore */ }
    return null;
  }

  TubeRadar.detector = {
    ID_RE: ID_RE,
    CHANNEL_ID_RE: CHANNEL_ID_RE,
    isValidId: isValidId,
    videoIdFromHref: videoIdFromHref,
    isShortHref: isShortHref,
    parsePageContext: parsePageContext,
    parseChannelInput: parseChannelInput,
    isMetaLine: isMetaLine,
    pickTitle: pickTitle,
    extractCardFromElement: extractCardFromElement,
    extractCardsFromElements: extractCardsFromElements,
    findCardRoot: findCardRoot,
    dedupeByVideoId: dedupeByVideoId
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
