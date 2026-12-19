/* TubeRadar web app — Cloudflare Worker
 *   GET  /api/health            → { ok, service, version, time }
 *   POST /api/analyze-channel   → { url: channel URL | @handle | UC… }
 *        Reads the channel's public /videos page + RSS feed and returns the
 *        recent videos with view counts, upload age, Outlier multiplier vs the
 *        channel median, tier badges and stats. SSRF-guarded + YouTube-only.
 *   POST /api/video-meta        → { url: watch / shorts / youtu.be URL | video ID }
 *        Reads the video's public metadata (watch page, or YouTube's public
 *        WEB player endpoint when the watch page is rate-limited), caption
 *        tracks, best-effort transcript, and the video's outlier multiplier
 *        vs its channel's recent median.
 *   /privacy                    → privacy.html
 *   everything else             → ./public via the ASSETS binding.
 */
import {
  classifyYouTubeInput,
  parseChannelPage,
  parseRssFeed,
  mergeVideos,
  parseVideoPage,
  parsePlayerResponse,
  parseCaptionJson,
  computeOutlierAnalysis,
  classifyMultiplier,
  scoreFor,
  channelMissing
} from './core.js';

export {
  classifyYouTubeInput, parseChannelPage, parseRssFeed, mergeVideos, parseVideoPage, parsePlayerResponse,
  parseCaptionJson, computeOutlierAnalysis, isAllowedYouTubeUrl, parseViews, parseAgo,
  parseSubscribers, median, mean
} from './core.js';
import { parseAgo, formatCompact, parseSubscribers } from './core.js';

const VERSION = '1.0.0';
const SERVICE = 'tuberadar-web';

// YouTube's public web INNERTUBE key / client version (present in every YouTube
// page); the Worker prefers the values it reads from the fetched channel page
// and only falls back to these.
const FALLBACK_INNERTUBE_KEY = 'AIzaSyAO_FJ2SlqU8Q4STEHLGCilw_Y9_11qcW8';
const FALLBACK_INNERTUBE_VERSION = '2.20261217.11.00';

const CORS_HEADERS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-allow-headers': 'content-type'
};

const YT_HEADERS = {
  'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'accept-language': 'en-US,en;q=0.9'
};

function json(status, body, extraHeaders) {
  return new Response(JSON.stringify(body), {
    status,
    headers: Object.assign({
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store'
    }, CORS_HEADERS, extraHeaders || {})
  });
}

function isYouTubeUrl(url) {
  return /^https:\/\/(?:www\.|m\.)?youtube\.com\//.test(url) || /^https:\/\/youtu\.be\//.test(url);
}

async function fetchYt(url, fetchImpl, opts, timeoutMs) {
  if (!isYouTubeUrl(url)) {
    return { ok: false, status: 0, text: '', error: 'Blocked non-YouTube URL' };
  }
  const o = opts || {};
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs || 15000);
  try {
    const res = await fetchImpl(url, {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: Object.assign({}, YT_HEADERS, o.headers || {})
    });
    let text = '';
    try { text = await res.text(); } catch { text = ''; }
    return { ok: res.ok, status: res.status, text, finalUrl: res.url || url };
  } catch (e) {
    return { ok: false, status: 0, text: '', error: e && e.name === 'AbortError' ? 'YouTube took too long to respond' : String((e && e.message) || e) };
  } finally {
    clearTimeout(timer);
  }
}

async function readBody(request) {
  if (request.method === 'OPTIONS') return { options: true };
  if (request.method !== 'POST') return { error: json(405, { ok: false, error: 'POST only' }), options: false };
  try {
    const body = await request.json();
    return { body: body || {} };
  } catch {
    return { error: json(400, { ok: false, error: 'Invalid JSON body' }) };
  }
}

function innertubeConfigFromHtml(html) {
  const src = String(html || '');
  const km = src.match(/"INNERTUBE_API_KEY":"([^"]+)"/);
  const vm = src.match(/"INNERTUBE_CLIENT_VERSION":"([^"]+)"/);
  return { key: km ? km[1] : '', version: vm ? vm[1] : '' };
}

function parseDurationText(text) {
  const m = String(text || '').trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (!m) return null;
  if (m[3] !== undefined) return parseInt(m[1], 10) * 3600 + parseInt(m[2], 10) * 60 + parseInt(m[3], 10);
  return parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
}

async function fetchInnertubePlayer(videoId, config, fetchImpl) {
  const key = (config && config.key) || FALLBACK_INNERTUBE_KEY;
  const version = (config && config.version) || FALLBACK_INNERTUBE_VERSION;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetchImpl('https://www.youtube.com/youtubei/v1/player?key=' + encodeURIComponent(key) + '&prettyPrint=false', {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'content-type': 'application/json',
        'user-agent': YT_HEADERS['user-agent']
      },
      body: JSON.stringify({
        context: { client: { clientName: 'WEB', clientVersion: version, hl: 'en', gl: 'US' } },
        videoId
      })
    });
    const data = await res.json().catch(() => null);
    return { ok: res.ok, status: res.status, json: data };
  } catch (e) {
    return { ok: false, status: 0, json: null, error: String((e && e.message) || e) };
  } finally {
    clearTimeout(timer);
  }
}

// ------------------------------------------------------ /api/analyze-channel
export async function handleAnalyzeChannel(request, env, fetchImpl) {
  const f = fetchImpl || fetch;
  const parsedBody = await readBody(request);
  if (parsedBody.options) return new Response(null, { status: 204, headers: CORS_HEADERS });
  if (parsedBody.error) return parsedBody.error;
  const body = parsedBody.body || {};
  const input = body.url || body.channel || body.input || body.handle || '';

  const cls = classifyYouTubeInput(input);
  if (!cls || cls.type !== 'channel') {
    return json(400, { ok: false, error: 'Enter a YouTube channel URL (https://www.youtube.com/@handle or https://www.youtube.com/channel/UC…) or just @handle.' });
  }
  const now = new Date();
  const page = await fetchYt(cls.url, f);
  if (!page.ok) {
    return json(200, { ok: false, error: page.error || ('YouTube answered HTTP ' + page.status + ' — the channel may be unavailable.') });
  }
  if (channelMissing(page.text)) {
    return json(200, { ok: false, error: 'YouTube says this channel does not exist.' });
  }
  let parsed = parseChannelPage(page.text, now);
  let channel = parsed ? parsed.channel : { channelId: cls.channelId || '', title: '', handle: cls.handle || '', subscriberCount: null, subscriberText: '', videoCountText: '', description: '', avatar: '', url: cls.url };
  let videos = parsed ? parsed.videos : [];
  if (!parsed && !channel.channelId) {
    return json(200, { ok: false, error: 'Could not read the channel page (YouTube layout changed or returned a consent/login wall). Try again in a moment.' });
  }

  // Enrich with the RSS feed: exact view counts + exact publish dates (15 latest).
  let rssOk = false;
  if (channel.channelId) {
    const rss = await fetchYt('https://www.youtube.com/feeds/videos.xml?channel_id=' + encodeURIComponent(channel.channelId), f);
    if (rss.ok && rss.text) {
      const feed = parseRssFeed(rss.text, now);
      if (feed.videos.length) {
        videos = mergeVideos(videos, feed.videos);
        rssOk = true;
        if (!channel.title && feed.title) channel.title = feed.title;
      }
    }
  }

  if (!videos.length) {
    return json(200, { ok: false, error: 'No videos found on this channel\'s Videos tab yet.' });
  }
  if (cls.handle && !channel.handle) channel.handle = cls.handle;
  channel.url = channel.url || cls.url;

  const analysis = computeOutlierAnalysis(videos, channel.subscriberCount);
  const notes = [];
  if (!analysis.baseline.reliable) {
    notes.push('Not enough videos with public view counts to build a reliable median baseline (need 3+). The multiplier may be empty — the extension computes it live from the full Videos tab.');
  }
  return json(200, {
    ok: true,
    channel: {
      id: channel.channelId || '',
      title: channel.title || '',
      handle: channel.handle || '',
      subscriberCount: channel.subscriberCount,
      subscriberText: channel.subscriberText || '',
      videoCountText: channel.videoCountText || '',
      description: channel.description || '',
      avatar: channel.avatar || '',
      url: cls.url
    },
    stats: analysis.stats,
    baseline: analysis.baseline,
    videos: analysis.videos,
    notes,
    sources: { channelPage: true, rss: rssOk },
    fetchedAt: now.toISOString(),
    endpoint: '/api/analyze-channel'
  });
}

// ----------------------------------------------------------- /api/video-meta
export async function handleVideoMeta(request, env, fetchImpl) {
  const f = fetchImpl || fetch;
  const parsedBody = await readBody(request);
  if (parsedBody.options) return new Response(null, { status: 204, headers: CORS_HEADERS });
  if (parsedBody.error) return parsedBody.error;
  const body = parsedBody.body || {};
  const input = body.url || body.video || body.input || '';

  const cls = classifyYouTubeInput(input);
  if (!cls || cls.type !== 'video') {
    if (cls && cls.type === 'channel') {
      return json(400, { ok: false, error: 'That is a channel URL. Use /api/analyze-channel to scan a channel\'s recent videos.' });
    }
    return json(400, { ok: false, error: 'Enter a YouTube video URL (https://www.youtube.com/watch?v=…, /shorts/… or youtu.be/…) or a video ID.' });
  }
  const now = new Date();
  const videoId = cls.videoId;

  // 1) Watch page + oEmbed in parallel.
  const [watch, oembedRes] = await Promise.all([
    fetchYt('https://www.youtube.com/watch?v=' + encodeURIComponent(videoId) + '&hl=en&persist_hl=1', f),
    fetchYt('https://www.youtube.com/oembed?url=' + encodeURIComponent('https://www.youtube.com/watch?v=' + videoId) + '&format=json', f)
  ]);
  let oe = null;
  if (oembedRes.ok && oembedRes.text) { try { oe = JSON.parse(oembedRes.text); } catch { oe = null; } }

  let parsed = watch.ok ? parseVideoPage(watch.text, now) : null;
  let source = parsed ? 'watch-page' : '';
  let innertubeUsed = false;
  let channelId = parsed ? (parsed.channelId || '') : '';
  let channelHandle = '';
  if (oe && oe.author_url) {
    const hm = String(oe.author_url).match(/youtube\.com\/@([^/?#]+)/);
    if (hm) channelHandle = '@' + hm[1];
  }

  // 2) Channel page (gives the outlier baseline and INNERTUBE config).
  let chPageText = '';
  async function loadChannelPage(id, handle) {
    const url = id
      ? 'https://www.youtube.com/channel/' + encodeURIComponent(id) + '/videos'
      : (handle ? 'https://www.youtube.com/' + handle + '/videos' : '');
    if (!url) return null;
    const res = await fetchYt(url, f);
    if (!res.ok || !res.text) return null;
    chPageText = res.text;
    return parseChannelPage(res.text, now);
  }
  let chParsed = await loadChannelPage(channelId, channelHandle);
  if (chParsed && chParsed.channel.channelId && !channelId) channelId = chParsed.channel.channelId;

  // 3) Watch page rate-limited (429) or unreadable → use YouTube's public WEB player endpoint.
  if (!parsed) {
    let config = innertubeConfigFromHtml(chPageText);
    if (!config.key || !config.version) {
      const home = await fetchYt('https://www.youtube.com/', f);
      const hc = innertubeConfigFromHtml(home.text);
      config = { key: config.key || hc.key, version: config.version || hc.version };
    }
    const it = await fetchInnertubePlayer(videoId, config, f);
    if (it.ok && it.json && it.json.videoDetails) {
      const fromIt = parsePlayerResponse(it.json, now);
      if (fromIt) {
        parsed = fromIt;
        innertubeUsed = true;
        source = 'innertube-player';
        channelId = parsed.channelId || channelId;
      }
    }
  }

  // 4) Still nothing → enrich with the channel's public videos / RSS for this
  //    video, then fall back to oEmbed-only metadata, or an error.
  if (!parsed) {
    let recentMatch = null;
    let enrichedOutlier = null;
    if (!chParsed && !channelId && channelHandle) {
      chParsed = await loadChannelPage('', channelHandle);
      if (chParsed && chParsed.channel.channelId) channelId = chParsed.channel.channelId;
    }
    if (channelId) {
      let chVideos = chParsed ? chParsed.videos : [];
      const rss = await fetchYt('https://www.youtube.com/feeds/videos.xml?channel_id=' + encodeURIComponent(channelId), f);
      if (rss.ok && rss.text) {
        const feed = parseRssFeed(rss.text, now);
        if (feed.videos.length) chVideos = mergeVideos(chVideos, feed.videos);
      }
      if (chVideos.length) {
        const analysis = computeOutlierAnalysis(chVideos, chParsed ? chParsed.channel.subscriberCount : null);
        recentMatch = analysis.videos.find((v) => v.videoId === videoId) || null;
        if (recentMatch) {
          enrichedOutlier = {
            multiplier: recentMatch.multiplier,
            tier: recentMatch.tier,
            tierLabel: recentMatch.tierLabel,
            badgeText: recentMatch.badgeText,
            score: recentMatch.score,
            baselineMedian: analysis.baseline.median,
            reliable: analysis.baseline.reliable,
            channelMedianViews: analysis.baseline.median,
            channelVideoCount: analysis.baseline.count,
            foundInRecentVideos: true
          };
        }
      }
    }
    if (oe && oe.title) {
      const thumb = (recentMatch && recentMatch.thumbnailUrl) || oe.thumbnail_url || ('https://i.ytimg.com/vi/' + videoId + '/hqdefault.jpg');
      return json(200, {
        ok: true,
        partial: true,
        video: {
          videoId,
          title: oe.title || (recentMatch && recentMatch.title) || '',
          views: recentMatch ? recentMatch.views : null,
          viewsText: recentMatch ? (recentMatch.viewsText || formatCompact(recentMatch.views) + ' views') : '',
          publishDate: recentMatch ? (recentMatch.publishedText || '') : '',
          ageDays: recentMatch ? recentMatch.ageDays : null,
          durationSeconds: parseDurationText(recentMatch && recentMatch.durationText),
          isShort: !!(cls.isShortPath || (recentMatch && recentMatch.isShort)),
          description: '',
          keywords: [],
          thumbnail: thumb,
          url: cls.url
        },
        channel: {
          id: channelId || '',
          title: (chParsed && chParsed.channel.title) || oe.author_name || '',
          handle: (chParsed && chParsed.channel.handle) || channelHandle || '',
          subscriberCount: chParsed ? chParsed.channel.subscriberCount : null,
          avatar: chParsed ? (chParsed.channel.avatar || '') : ''
        },
        captionTracks: [],
        transcript: null,
        transcriptNote: 'YouTube rate-limited the public watch page from this server, so views and the outlier multiplier come from the channel\'s public video list / RSS feed. Paste the transcript manually (video → ⋯ → Show transcript) to use it in the AI Deconstructor.',
        outlier: enrichedOutlier,
        source: recentMatch ? 'oembed+channel-list' : 'oembed',
        fetchedAt: now.toISOString(),
        endpoint: '/api/video-meta'
      });
    }
    return json(200, { ok: false, error: watch.error || 'Could not read this video\'s page. It may be private, age-restricted or unavailable.' });
  }

  // 5) If the channel page was not loaded yet (channelId came from the player data), load it now.
  if (!chParsed && channelId) chParsed = await loadChannelPage(channelId, '');

  // 6) Caption tracks + best-effort transcript.
  const tracks = (parsed.captionTracks || []).map((t) => ({ languageCode: t.languageCode, kind: t.kind, name: t.name, isAuto: t.isAuto }));
  let transcript = null;
  let transcriptNote = '';
  if (parsed.defaultCaptionUrl) {
    const capUrl = parsed.defaultCaptionUrl + (parsed.defaultCaptionUrl.includes('fmt=') ? '' : '&fmt=json3');
    const capRes = await fetchYt(capUrl, f, { headers: { referer: 'https://www.youtube.com/', origin: 'https://www.youtube.com' } }, 12000);
    if (capRes.ok && capRes.text) {
      const text = parseCaptionJson(capRes.text);
      if (text) transcript = text.slice(0, 12000);
    }
    if (!transcript) {
      transcriptNote = 'YouTube returned no caption text for the public request (captions can be token-locked in some regions). Paste the transcript manually (video → ⋯ → Show transcript) to use it in the AI Deconstructor.';
    }
  } else if (innertubeUsed) {
    transcriptNote = 'YouTube rate-limited the public watch page from this server, so metadata was read from its player endpoint (captions not exposed there). Paste the transcript manually (video → ⋯ → Show transcript) to use it in the AI Deconstructor.';
  } else {
    transcriptNote = 'This video has no public caption tracks. Paste the transcript or script manually for the AI Deconstructor.';
  }

  // 7) Channel context + outlier multiplier for this video.
  const channel = {
    id: channelId || '',
    title: parsed.channelTitle || (oe && oe.author_name) || '',
    handle: (chParsed && chParsed.channel.handle) || channelHandle || '',
    subscriberCount: null,
    avatar: (chParsed && chParsed.channel.avatar) || ''
  };
  let outlier = null;
  if (channelId) {
    let chVideos = chParsed ? chParsed.videos : [];
    if (chParsed) {
      channel.title = channel.title || chParsed.channel.title;
      channel.subscriberCount = chParsed.channel.subscriberCount;
      channel.handle = channel.handle || chParsed.channel.handle || '';
    }
    const rss = await fetchYt('https://www.youtube.com/feeds/videos.xml?channel_id=' + encodeURIComponent(channelId), f);
    if (rss.ok && rss.text) {
      const feed = parseRssFeed(rss.text, now);
      if (feed.videos.length) chVideos = mergeVideos(chVideos, feed.videos);
      if (!channel.title && feed.title) channel.title = feed.title;
    }
    if (chVideos.length) {
      const analysis = computeOutlierAnalysis(chVideos, channel.subscriberCount);
      const mine = analysis.videos.find((v) => v.videoId === videoId);
      if (mine) {
        outlier = {
          multiplier: mine.multiplier,
          tier: mine.tier,
          tierLabel: mine.tierLabel,
          badgeText: mine.badgeText,
          score: mine.score,
          baselineMedian: analysis.baseline.median,
          reliable: analysis.baseline.reliable,
          channelMedianViews: analysis.baseline.median,
          channelVideoCount: analysis.baseline.count,
          foundInRecentVideos: true
        };
      } else if (analysis.baseline.reliable && parsed.views !== null) {
        // Older video outside the recent list: still compare its views with the channel median.
        const mult = parsed.views / analysis.baseline.median;
        const c = classifyMultiplier(mult);
        const sc = scoreFor(mult, null);
        outlier = {
          multiplier: Math.round(mult * 100) / 100,
          tier: c.tier,
          tierLabel: c.label,
          badgeText: c.badgeText,
          score: sc === null ? null : Math.round(sc * 100) / 100,
          baselineMedian: analysis.baseline.median,
          reliable: true,
          channelMedianViews: analysis.baseline.median,
          channelVideoCount: analysis.baseline.count,
          foundInRecentVideos: false
        };
      }
    }
  }

  const age = parsed.publishDate ? parseAgo(parsed.publishDate, now) : { ok: false, days: null };
  const resultVideo = {
    videoId: parsed.videoId,
    title: parsed.title,
    views: parsed.views,
    viewsText: parsed.viewsText,
    publishDate: parsed.publishDate,
    uploadDate: parsed.uploadDate,
    ageDays: age.ok ? age.days : null,
    durationSeconds: parsed.durationSeconds,
    isShort: !!(cls.isShortPath || (parsed.durationSeconds && parsed.durationSeconds <= 60)),
    category: parsed.category,
    description: parsed.description,
    keywords: parsed.keywords,
    thumbnail: parsed.thumbnail,
    url: cls.url
  };

  return json(200, {
    ok: true,
    partial: false,
    video: resultVideo,
    channel,
    outlier,
    captionTracks: tracks,
    transcript,
    transcriptChars: transcript ? transcript.length : 0,
    transcriptTruncated: !!(transcript && transcript.length >= 12000),
    transcriptNote,
    source,
    fetchedAt: now.toISOString(),
    endpoint: '/api/video-meta'
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api/health') {
      return json(200, { ok: true, service: SERVICE, version: VERSION, time: new Date().toISOString() });
    }
    if (url.pathname === '/api/analyze-channel') return handleAnalyzeChannel(request, env);
    if (url.pathname === '/api/video-meta') return handleVideoMeta(request, env);
    if (url.pathname === '/api' || url.pathname === '/api/') {
      return json(200, {
        ok: true,
        service: SERVICE,
        version: VERSION,
        endpoints: ['/api/health', '/api/analyze-channel', '/api/video-meta']
      });
    }
    if (url.pathname === '/privacy') {
      try {
        const res = await env.ASSETS.fetch(new Request(new URL('/privacy.html', url).toString(), { method: 'GET' }));
        if (res && res.ok) return res;
      } catch { /* fall through */ }
      return env.ASSETS.fetch(request);
    }
    if (url.pathname.startsWith('/api/')) return json(404, { ok: false, error: 'Not found' });
    return env.ASSETS.fetch(request);
  }
};
