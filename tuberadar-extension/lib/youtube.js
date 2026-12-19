/* TubeRadar — lib/youtube.js
 * Extension-side YouTube public-data parsing (used by the background service
 * worker to fetch a channel's recent videos for the outlier baseline):
 *   - parseChannelHtml(html)  → channel meta + recent videos from ytInitialData
 *   - parseRss(xml, now)      → 15 latest videos with exact views from the RSS feed
 *   - extractJsonAfter(html, marker)
 *   - mergeVideos(pageVideos, rssVideos)
 */
(function (root) {
  'use strict';
  var TubeRadar = (root.TubeRadar = root.TubeRadar || {});
  var viewsLib = TubeRadar.views || (typeof require === 'function' ? require('./views.js') && root.TubeRadar.views : null);

  function extractJsonAfter(html, marker) {
    var src = String(html || '');
    var i = src.indexOf(marker);
    if (i === -1) return null;
    var start = src.indexOf('{', i + marker.length);
    if (start === -1) return null;
    var depth = 0, inStr = false, esc = false;
    for (var p = start; p < src.length; p++) {
      var c = src.charAt(p);
      if (inStr) {
        if (esc) esc = false;
        else if (c === '\\') esc = true;
        else if (c === '"') inStr = false;
        continue;
      }
      if (c === '"') { inStr = true; continue; }
      if (c === '{') depth++;
      else if (c === '}') {
        depth--;
        if (depth === 0) {
          try { return JSON.parse(src.slice(start, p + 1)); } catch (e) { return null; }
        }
      }
    }
    return null;
  }

  function walkLockups(node, out, depth) {
    if (!node || typeof node !== 'object' || (depth || 0) > 40) return;
    if (Array.isArray(node)) {
      for (var i = 0; i < node.length; i++) walkLockups(node[i], out, (depth || 0) + 1);
      return;
    }
    if (node.lockupViewModel && typeof node.lockupViewModel === 'object') {
      out.push({ type: 'lockup', data: node.lockupViewModel });
      return;
    }
    if (node.videoRenderer && typeof node.videoRenderer === 'object') {
      out.push({ type: 'video', data: node.videoRenderer });
      return;
    }
    if (node.gridVideoRenderer && typeof node.gridVideoRenderer === 'object') {
      out.push({ type: 'grid', data: node.gridVideoRenderer });
      return;
    }
    for (var k in node) {
      if (Object.prototype.hasOwnProperty.call(node, k)) walkLockups(node[k], out, (depth || 0) + 1);
    }
  }

  function runsText(obj) {
    if (!obj) return '';
    if (typeof obj === 'string') return obj;
    if (typeof obj.simpleText === 'string') return obj.simpleText;
    if (Array.isArray(obj.runs)) return obj.runs.map(function (r) { return r.text || ''; }).join('');
    if (typeof obj.content === 'string') return obj.content;
    return '';
  }

  function parseLockup(lv) {
    if (!lv) return null;
    var videoId = lv.contentId || '';
    if (!/^[A-Za-z0-9_-]{11}$/.test(videoId)) return null;
    var md = lv.metadata && lv.metadata.lockupMetadataViewModel ? lv.metadata.lockupMetadataViewModel : {};
    var title = (md.title && (md.title.content || runsText(md.title))) || '';
    var rows = md.metadata && md.metadata.contentMetadataViewModel ? md.metadata.contentMetadataViewModel.metadataRows || [] : [];
    var viewsText = '', publishedText = '', views = null;
    for (var r = 0; r < rows.length; r++) {
      var parts = (rows[r] && rows[r].metadataParts) || [];
      for (var p = 0; p < parts.length; p++) {
        var part = parts[p] || {};
        var content = part.text && part.text.content ? String(part.text.content) : '';
        var aria = part.accessibilityLabel ? String(part.accessibilityLabel) : '';
        var isViews = /PLAY_ARROW/i.test(part.leadingIcon && part.leadingIcon.name ? part.leadingIcon.name : '') || /(?:views?|view|조회|回視聴|次观看|觀看|观看)/i.test(aria) || /(?:views?|view|조회|回視聴|次观看|觀看|观看)/i.test(content);
        if (isViews && !viewsText) {
          viewsText = content || aria;
          var fromAria = viewsLib && aria ? viewsLib.parseViews(aria) : null;
          views = fromAria !== null && fromAria !== undefined ? fromAria : (viewsLib ? viewsLib.parseViews(content) : null);
        } else if (!publishedText && (/ago\b/i.test(aria) || /ago\b/i.test(content) || /전\s*$/.test(content) || /前\s*$/.test(content))) {
          publishedText = content || aria;
        }
      }
    }
    // Duration + thumbnail from the thumbnail overlays.
    var durationText = '';
    var thumbUrl = '';
    var ci = lv.contentImage && lv.contentImage.thumbnailViewModel ? lv.contentImage.thumbnailViewModel : {};
    var sources = ci.image && ci.image.sources ? ci.image.sources : [];
    if (sources.length) thumbUrl = sources[sources.length - 1].url || sources[0].url || '';
    var overlays = ci.overlays || [];
    for (var o = 0; o < overlays.length && !durationText; o++) {
      var badges = overlays[o] && overlays[o].thumbnailBottomOverlayViewModel ? overlays[o].thumbnailBottomOverlayViewModel.badges || [] : [];
      for (var b = 0; b < badges.length; b++) {
        var t = badges[b] && badges[b].thumbnailBadgeViewModel ? badges[b].thumbnailBadgeViewModel.text : '';
        if (/^\d{1,2}:\d{2}(?::\d{2})?$/.test(String(t || ''))) { durationText = t; break; }
      }
    }
    return { videoId: videoId, title: title, viewsText: viewsText, views: views, publishedText: publishedText, durationText: durationText, thumbnailUrl: thumbUrl, isShort: /SHORT/i.test(lv.contentType || '') };
  }

  function parseLegacy(renderer, kind) {
    var v = renderer || {};
    var videoId = v.videoId || (v.navigationEndpoint && v.navigationEndpoint.watchEndpoint && v.navigationEndpoint.watchEndpoint.videoId) || '';
    if (!/^[A-Za-z0-9_-]{11}$/.test(videoId)) return null;
    var title = runsText(v.title) || runsText(v.headline);
    var viewsText = runsText(v.viewCountText) || runsText(v.shortViewCountText);
    var publishedText = runsText(v.publishedTimeText);
    var durationText = runsText(v.lengthText);
    var views = viewsLib && viewsText ? viewsLib.parseViews(viewsText) : null;
    var thumbs = (v.thumbnail && v.thumbnail.thumbnails) || [];
    var thumbUrl = thumbs.length ? thumbs[thumbs.length - 1].url : '';
    return { videoId: videoId, title: title, viewsText: viewsText, views: views, publishedText: publishedText, durationText: durationText, thumbnailUrl: thumbUrl, isShort: kind === 'reel' || /\/shorts\//.test(String(v.navigationEndpoint && v.navigationEndpoint.commandMetadata && v.navigationEndpoint.commandMetadata.webCommandMetadata && v.navigationEndpoint.commandMetadata.webCommandMetadata.url || '')) };
  }

  function enrichAges(videos, now) {
    var ref = now instanceof Date ? now : new Date();
    return videos.map(function (v) {
      var ageDays = null, iso = null;
      if (viewsLib && v.publishedText) {
        var p = viewsLib.parseAgo(v.publishedText, ref);
        if (p.ok) { ageDays = p.days; iso = p.iso; }
      }
      v.ageDays = ageDays;
      v.uploadDate = iso;
      return v;
    });
  }

  /** Parse a YouTube channel page (/@handle/videos or /channel/UC.../videos). */
  function parseChannelHtml(html, now) {
    var src = String(html || '');
    var data = extractJsonAfter(src, 'ytInitialData = ') || extractJsonAfter(src, 'window["ytInitialData"] = ');
    if (!data) return null;

    var out = { channelId: '', title: '', handle: '', subscriberCount: null, subscriberText: '', videoCountText: '', description: '', avatar: '', videos: [] };

    var meta = data.metadata || {};
    var cmr = meta.channelMetadataRenderer || {};
    out.title = cmr.title || '';
    out.description = String(cmr.description || '').slice(0, 600);
    var mf = data.microformat && data.microformat.microformatDataRenderer ? data.microformat.microformatDataRenderer : {};
    if (!out.title) out.title = mf.title || '';
    var canonical = mf.urlCanonical || cmr.channelUrl || cmr.vanityChannelUrl || '';
    var cid = canonical.match(/\/channel\/(UC[A-Za-z0-9_-]{22})/);
    if (cid) out.channelId = cid[1];
    if (!out.channelId && cmr.externalId) out.channelId = cmr.externalId;
    var hm = canonical.match(/\/@([^/?#]+)/);
    if (hm) out.handle = '@' + hm[1];
    var thr = mf.thumbnail && mf.thumbnail.thumbnails ? mf.thumbnail.thumbnails : [];
    if (thr.length) out.avatar = thr[0].url || '';

    // Header: @handle + "531M subscribers · 1K videos"
    var hdr = data.header && data.header.pageHeaderRenderer && data.header.pageHeaderRenderer.content
      ? data.header.pageHeaderRenderer.content.pageHeaderViewModel : null;
    if (hdr && hdr.metadata && hdr.metadata.contentMetadataViewModel) {
      var rows = hdr.metadata.contentMetadataViewModel.metadataRows || [];
      for (var r = 0; r < rows.length; r++) {
        var parts = rows[r].metadataParts || [];
        for (var p = 0; p < parts.length; p++) {
          var part = parts[p] || {};
          var content = part.text && part.text.content ? String(part.text.content) : '';
          var aria = part.accessibilityLabel ? String(part.accessibilityLabel) : '';
          if (!out.handle && /^@/.test(content)) out.handle = content;
          if (aria && /(?:subscribers?|구독자|チャンネル登録者数|位订阅者)/i.test(aria)) {
            out.subscriberText = aria;
            if (viewsLib) out.subscriberCount = viewsLib.parseSubscribers(aria);
            var vm = aria.match(/([\d.,]+\s*(?:K|M|B|천|만|억|천만|백만)?)\s*videos?/i);
            if (vm) out.videoCountText = vm[0];
          }
        }
      }
    }

    var lockups = [];
    walkLockups(data, lockups, 0);
    var seen = {};
    for (var i = 0; i < lockups.length; i++) {
      var rec = null;
      if (lockups[i].type === 'lockup') rec = parseLockup(lockups[i].data);
      else if (lockups[i].type === 'video') rec = parseLegacy(lockups[i].data, 'video');
      else if (lockups[i].type === 'grid') rec = parseLegacy(lockups[i].data, 'grid');
      if (!rec || seen[rec.videoId]) continue;
      seen[rec.videoId] = true;
      out.videos.push(rec);
    }
    enrichAges(out.videos, now);

    if (!out.channelId) {
      var cm = src.match(/"channelId":"(UC[A-Za-z0-9_-]{22})"/);
      if (cm) out.channelId = cm[1];
    }
    return out;
  }

  function decodeXml(s) {
    return String(s || '')
      .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
      .replace(/&#(\d+);/g, function (_, n) { try { return String.fromCodePoint(parseInt(n, 10)); } catch (e) { return ''; } })
      .replace(/&amp;/g, '&');
  }

  /** Parse the public channel RSS feed (15 latest videos, exact views). */
  function parseRss(xml, now) {
    var src = String(xml || '');
    var out = { channelId: '', title: '', videos: [] };
    var cid = src.match(/<yt:channelId>([^<]+)<\/yt:channelId>/);
    if (cid) out.channelId = decodeXml(cid[1]).replace(/^UC/, 'UC');
    if (out.channelId && !/^UC/.test(out.channelId)) out.channelId = 'UC' + out.channelId;
    var tm = src.match(/<title>([^<]*)<\/title>/);
    if (tm) out.title = decodeXml(tm[1]);
    var entries = src.split(/<entry>/).slice(1);
    for (var i = 0; i < entries.length; i++) {
      var e = entries[i].split(/<\/entry>/)[0];
      var vid = e.match(/<yt:videoId>([^<]+)<\/yt:videoId>/);
      if (!vid) continue;
      var videoId = decodeXml(vid[1]).trim();
      if (!/^[A-Za-z0-9_-]{11}$/.test(videoId)) continue;
      var title = (e.match(/<title>([^<]*)<\/title>/) || [])[1] || '';
      var pub = (e.match(/<published>([^<]+)<\/published>/) || [])[1] || '';
      var stat = e.match(/<media:statistics[^>]*views="(\d+)"/);
      var link = (e.match(/<link rel="alternate" href="([^"]+)"/) || [])[1] || '';
      var thumb = e.match(/<media:thumbnail[^>]*url="([^"]+)"/);
      var views = stat ? parseInt(stat[1], 10) : null;
      out.videos.push({
        videoId: videoId,
        title: decodeXml(title),
        viewsText: views !== null ? (viewsLib ? viewsLib.formatCompact(views) + ' views' : String(views)) : '',
        views: views,
        publishedText: pub,
        ageDays: null,
        uploadDate: null,
        durationText: '',
        thumbnailUrl: thumb ? decodeXml(thumb[1]) : ('https://i.ytimg.com/vi/' + videoId + '/hqdefault.jpg'),
        isShort: /\/shorts\//.test(link)
      });
    }
    if (viewsLib) {
      var ref = now instanceof Date ? now : new Date();
      for (var k = 0; k < out.videos.length; k++) {
        var p = viewsLib.parseAgo(out.videos[k].publishedText, ref);
        if (p.ok) { out.videos[k].ageDays = p.days; out.videos[k].uploadDate = p.iso; }
      }
    }
    return out;
  }

  /** Merge channel-page videos (rounded views) with RSS videos (exact views, publish date). */
  function mergeVideos(primary, rss) {
    var map = {};
    var order = [];
    var i;
    var pList = Array.isArray(primary) ? primary : [];
    for (i = 0; i < pList.length; i++) {
      if (!pList[i] || !pList[i].videoId) continue;
      if (!map[pList[i].videoId]) order.push(pList[i].videoId);
      map[pList[i].videoId] = Object.assign({}, pList[i]);
    }
    var rList = Array.isArray(rss) ? rss : [];
    for (i = 0; i < rList.length; i++) {
      var r = rList[i];
      if (!r || !r.videoId) continue;
      if (map[r.videoId]) {
        var m = map[r.videoId];
        if (r.views !== null && r.views !== undefined) { m.views = r.views; m.viewsText = r.viewsText || m.viewsText; }
        if (r.uploadDate) { m.uploadDate = r.uploadDate; m.ageDays = r.ageDays; m.publishedText = r.publishedText; }
        if (r.thumbnailUrl) m.thumbnailUrl = m.thumbnailUrl || r.thumbnailUrl;
        if (r.isShort) m.isShort = true;
      } else {
        order.push(r.videoId);
        map[r.videoId] = Object.assign({}, r);
      }
    }
    return order.map(function (id) { return map[id]; });
  }

  function buildChannelUrl(input, tab) {
    var s = String(input || '').trim();
    var suffix = tab ? '/' + tab : '';
    if (/^UC[A-Za-z0-9_-]{22}$/.test(s)) return 'https://www.youtube.com/channel/' + s + suffix;
    if (/^@[^\s/]+$/.test(s)) return 'https://www.youtube.com/' + s + suffix;
    var m = s.match(/youtube\.com\/@([^/?#]+)/);
    if (m) return 'https://www.youtube.com/@' + m[1] + suffix;
    var c = s.match(/youtube\.com\/channel\/(UC[A-Za-z0-9_-]{22})/);
    if (c) return 'https://www.youtube.com/channel/' + c[1] + suffix;
    var p = s.match(/youtube\.com\/((?:c|user)\/[^/?#]+)/);
    if (p) return 'https://www.youtube.com/' + p[1] + suffix;
    return '';
  }

  TubeRadar.youtube = {
    extractJsonAfter: extractJsonAfter,
    parseChannelHtml: parseChannelHtml,
    parseRss: parseRss,
    mergeVideos: mergeVideos,
    buildChannelUrl: buildChannelUrl
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
