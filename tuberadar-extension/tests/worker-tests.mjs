// TubeRadar — Cloudflare Worker tests (pure parsing + full handler pipeline
// with a mocked upstream fetch). Run: node tests/worker-tests.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import worker, { handleAnalyzeChannel, handleVideoMeta } from '../web/src/index.js';
import {
  parseViews, parseAgo, parseSubscribers, formatCompact, formatAge, median, mean,
  isAllowedYouTubeUrl, classifyYouTubeInput, parseChannelPage, parseRssFeed, mergeVideos,
  parseVideoPage, parseCaptionJson, computeOutlierAnalysis, channelMissing
} from '../web/src/core.js';

let passed = 0;
const failed = [];
async function test(name, fn) {
  try { await fn(); passed++; }
  catch (e) { failed.push({ name, error: String((e && e.stack) || e) }); }
}
const NOW = new Date('2026-12-20T00:00:00Z');
const ID_A = 'hUYP14z7zOQ';
const ID_B = '6C-xmYnZ_Rc';
const ID_C = 'dQw4w9WgXcQ';
const CH = 'UCX6OQ3DkcsbYNE6H8uQQuVA';

// ------------------------------------------------------------- fixtures ----
function makeLockup(id, title, viewsContent, viewsAria, ageContent, ageAria, dur) {
  return {
    lockupViewModel: {
      contentId: id,
      contentType: 'LOCKUP_CONTENT_TYPE_VIDEO',
      metadata: {
        lockupMetadataViewModel: {
          title: { content: title },
          metadata: {
            contentMetadataViewModel: {
              metadataRows: [{
                metadataParts: [
                  { text: { content: viewsContent }, accessibilityLabel: viewsAria, leadingIcon: { name: 'PLAY_ARROW_OUTLINED' } },
                  { text: { content: ageContent }, accessibilityLabel: ageAria }
                ]
              }]
            }
          }
        }
      },
      contentImage: {
        thumbnailViewModel: {
          image: { sources: [{ url: 'https://i.ytimg.com/vi/' + id + '/hq720.jpg', width: 720, height: 404 }] },
          overlays: [{ thumbnailBottomOverlayViewModel: { badges: [{ thumbnailBadgeViewModel: { text: dur } }] } }]
        }
      }
    }
  };
}

const YT_INITIAL = {
  metadata: {
    channelMetadataRenderer: {
      title: 'CreatorLab', externalId: CH, description: 'Channel description',
      channelUrl: 'https://www.youtube.com/channel/' + CH
    }
  },
  microformat: { microformatDataRenderer: { title: 'CreatorLab', urlCanonical: 'https://www.youtube.com/channel/' + CH, thumbnail: { thumbnails: [{ url: 'https://yt3.googleusercontent.com/avatar.jpg' }] } } },
  header: {
    pageHeaderRenderer: {
      content: {
        pageHeaderViewModel: {
          metadata: {
            contentMetadataViewModel: {
              metadataRows: [{ metadataParts: [
                { text: { content: '@CreatorLab' } },
                { text: { content: '531K subscribers' }, accessibilityLabel: '531 thousand subscribers, 1.2K videos' }
              ] }]
            }
          }
        }
      }
    }
  },
  contents: {
    twoColumnBrowseResultsRenderer: {
      tabs: [
        { tabRenderer: { title: 'Home' } },
        { tabRenderer: { title: 'Videos', content: { richGridRenderer: { contents: [
          { richItemRenderer: { content: makeLockup(ID_A, 'I Tested 7 Viral Hooks', '4.2M', '4.2 million views', '2d ago', '2 days ago', '18:42') } },
          { richItemRenderer: { content: makeLockup(ID_B, 'Why 90% of Creators Quit', '890K', '890 thousand views', '6d ago', '6 days ago', '12:08') } },
          { richItemRenderer: { content: makeLockup(ID_A, 'I Tested 7 Viral Hooks', '4.2M', '4.2 million views', '2d ago', '2 days ago', '18:42') } },
          { richItemRenderer: { content: { videoRenderer: { videoId: ID_C, title: { runs: [{ text: 'Legacy Renderer Video' }] }, viewCountText: { simpleText: '1.2M views' }, publishedTimeText: { simpleText: '3 days ago' }, lengthText: { simpleText: '15:20' }, thumbnail: { thumbnails: [{ url: 'https://i.ytimg.com/vi/' + ID_C + '/hqdefault.jpg' }] } } } } }
        ] } } } }
      ]
    }
  }
};
const CHANNEL_HTML = '<html><head><title>CreatorLab - YouTube</title></head><body><script>var ytInitialData = ' + JSON.stringify(YT_INITIAL) + ';</script></body></html>';

const RSS_XML = '<?xml version="1.0" encoding="UTF-8"?><feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns:media="http://search.yahoo.com/mrss/" xmlns="http://www.w3.org/2005/Atom">' +
  '<yt:channelId>' + CH + '</yt:channelId><title>CreatorLab</title>' +
  '<entry><id>yt:video:' + ID_A + '</id><yt:videoId>' + ID_A + '</yt:videoId><title>I Tested 7 Viral Hooks</title><link rel="alternate" href="https://www.youtube.com/watch?v=' + ID_A + '"/><published>2026-12-18T00:00:00+00:00</published><media:group><media:title>I Tested 7 Viral Hooks</media:title><media:statistics views="4200123"/><media:thumbnail url="https://i.ytimg.com/vi/' + ID_A + '/hqdefault.jpg"/></media:group></entry>' +
  '<entry><id>yt:video:eWpr7qU8hJs</id><yt:videoId>eWpr7qU8hJs</yt:videoId><title>Shorts Clip &amp; More</title><link rel="alternate" href="https://www.youtube.com/shorts/eWpr7qU8hJs"/><published>2026-12-17T17:00:02+00:00</published><media:group><media:statistics views="51000"/></media:group></entry>' +
  '</feed>';

const PLAYER_RESPONSE = {
  videoDetails: {
    videoId: ID_A,
    title: 'I Tested 7 Viral Hooks',
    viewCount: '4200123',
    lengthSeconds: '1122',
    author: 'CreatorLab',
    channelId: CH,
    shortDescription: 'I rewrote the same video with 7 hooks…',
    keywords: ['hooks', 'youtube'],
    thumbnail: { thumbnails: [{ url: 'https://i.ytimg.com/vi/' + ID_A + '/maxresdefault.jpg', width: 1280, height: 720 }] }
  },
  microformat: { playerMicroformatRenderer: { publishDate: '2026-12-18T00:00:00+00:00', category: 'Education' } },
  captions: {
    playerCaptionsTracklistRenderer: {
      captionTracks: [
        { baseUrl: 'https://www.youtube.com/api/timedtext?v=' + ID_A + '&lang=en', languageCode: 'en', name: { simpleText: 'English' } },
        { baseUrl: 'https://www.youtube.com/api/timedtext?v=' + ID_A + '&kind=asr&lang=en', languageCode: 'en', kind: 'asr', name: { simpleText: 'English (auto-generated)' } }
      ]
    }
  }
};
const WATCH_HTML = '<html><body><script>var ytInitialPlayerResponse = ' + JSON.stringify(PLAYER_RESPONSE) + ';</script></body></html>';
const CAPTION_JSON3 = JSON.stringify({ events: [{ segs: [{ utf8: 'Most hooks die' }] }, { segs: [{ utf8: ' in three seconds.' }] }, { segs: [{ utf8: ' So I tested seven.' }] }] });

function mockFetch(routes) {
  return async function (url, opts) {
    const u = String(url);
    for (const key of Object.keys(routes)) {
      if (u.indexOf(key) !== -1) {
        const val = routes[key];
        if (typeof val === 'function') return val(u, opts);
        if (val && val.status) return new Response(val.body, { status: val.status, headers: { 'content-type': val.type || 'text/html' } });
        return new Response(val, { status: 200, headers: { 'content-type': String(val).trim().startsWith('{') ? 'application/json' : 'text/html' } });
      }
    }
    return new Response('not mocked: ' + u, { status: 404 });
  };
}
const ASSETS_MOCK = { ASSETS: { fetch: async () => new Response('<html><h1>Privacy Policy</h1></html>', { status: 200, headers: { 'content-type': 'text/html' } }) } };

function post(path, body) {
  return new Request('https://tuberadar.my99lover.workers.dev' + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
}

// ================================================================ core =====
await test('core parseViews / parseAgo / parseSubscribers / formatCompact', () => {
  assert.equal(parseViews('1.2M views'), 1200000);
  assert.equal(parseViews('조회수 1.2만회'), 12000);
  assert.equal(parseViews('51 million views'), 51000000);
  assert.equal(parseViews('2d ago'), null);
  assert.equal(parseAgo('3일 전', NOW).days, 3);
  assert.equal(parseAgo('2 weeks ago', NOW).days, 14);
  assert.equal(parseAgo('2026-12-17T17:00:02+00:00', NOW).days, 2);
  assert.equal(parseSubscribers('531 thousand subscribers, 1.2K videos'), 531000);
  assert.equal(parseSubscribers('구독자 53.1만명'), 531000);
  assert.equal(formatCompact(4200123), '4.2M');
  assert.equal(formatAge(2), '2d ago');
  assert.equal(formatAge(2, 'ko'), '2일 전');
  assert.equal(median([1, 5, 3]), 3);
  assert.equal(mean([10, 20, 30]), 20);
});

await test('core.isAllowedYouTubeUrl: whitelist + SSRF guard', () => {
  assert.equal(isAllowedYouTubeUrl('https://www.youtube.com/@MrBeast/videos'), true);
  assert.equal(isAllowedYouTubeUrl('https://youtube.com/watch?v=' + ID_A), true);
  assert.equal(isAllowedYouTubeUrl('https://youtu.be/' + ID_A), true);
  assert.equal(isAllowedYouTubeUrl('https://m.youtube.com/watch?v=' + ID_A), true);
  assert.equal(isAllowedYouTubeUrl('https://evil.com/@MrBeast'), false);
  assert.equal(isAllowedYouTubeUrl('https://www.youtube.com.evil.com/@x'), false);
  assert.equal(isAllowedYouTubeUrl('http://www.youtube.com/@MrBeast'), false);
  assert.equal(isAllowedYouTubeUrl('https://user:pass@www.youtube.com/@x'), false);
  assert.equal(isAllowedYouTubeUrl('https://www.youtube.com:8443/@x'), false);
  assert.equal(isAllowedYouTubeUrl('https://127.0.0.1/@x'), false);
  assert.equal(isAllowedYouTubeUrl('file:///etc/passwd'), false);
});

await test('core.classifyYouTubeInput', () => {
  const h = classifyYouTubeInput('@MrBeast');
  assert.equal(h.type, 'channel'); assert.equal(h.handle, '@MrBeast'); assert.equal(h.url, 'https://www.youtube.com/@MrBeast/videos');
  const h2 = classifyYouTubeInput('https://www.youtube.com/@MrBeast/videos');
  assert.equal(h2.type, 'channel'); assert.equal(h2.handle, '@MrBeast');
  const c = classifyYouTubeInput('https://www.youtube.com/channel/' + CH + '/videos');
  assert.equal(c.type, 'channel'); assert.equal(c.channelId, CH);
  const c2 = classifyYouTubeInput(CH);
  assert.equal(c2.type, 'channel'); assert.equal(c2.channelId, CH);
  const v = classifyYouTubeInput('https://www.youtube.com/watch?v=' + ID_A + '&t=10');
  assert.equal(v.type, 'video'); assert.equal(v.videoId, ID_A);
  const s = classifyYouTubeInput('https://www.youtube.com/shorts/' + ID_A);
  assert.equal(s.type, 'video'); assert.equal(s.isShortPath, true);
  const y = classifyYouTubeInput('https://youtu.be/' + ID_A);
  assert.equal(y.type, 'video'); assert.equal(y.videoId, ID_A);
  const bare = classifyYouTubeInput(ID_C);
  assert.equal(bare.type, 'video'); assert.equal(bare.videoId, ID_C);
  assert.equal(classifyYouTubeInput('https://evil.com/@MrBeast'), null);
  assert.equal(classifyYouTubeInput(''), null);
  assert.equal(classifyYouTubeInput('not a youtube url'), null);
});

await test('core.parseChannelPage: channel meta + deduped videos + ages', () => {
  const parsed = parseChannelPage(CHANNEL_HTML, NOW);
  assert.ok(parsed);
  assert.equal(parsed.channel.channelId, CH);
  assert.equal(parsed.channel.title, 'CreatorLab');
  assert.equal(parsed.channel.handle, '@CreatorLab');
  assert.equal(parsed.channel.subscriberCount, 531000);
  assert.equal(parsed.channel.avatar, 'https://yt3.googleusercontent.com/avatar.jpg');
  assert.equal(parsed.videos.length, 3);
  assert.equal(parsed.videos[0].videoId, ID_A);
  assert.equal(parsed.videos[0].views, 4200000);
  assert.equal(parsed.videos[0].ageDays, 2);
  assert.equal(parsed.videos[0].durationText, '18:42');
  assert.equal(parsed.videos[2].videoId, ID_C);
  assert.equal(parsed.videos[2].views, 1200000);
  assert.equal(parseChannelPage('<html>consent</html>', NOW), null);
});

await test('core.parseRssFeed + mergeVideos', () => {
  const feed = parseRssFeed(RSS_XML, NOW);
  assert.equal(feed.channelId, CH);
  assert.equal(feed.videos.length, 2);
  assert.equal(feed.videos[0].views, 4200123);
  assert.equal(feed.videos[0].ageDays, 2);
  assert.equal(feed.videos[1].isShort, true);
  assert.equal(feed.videos[1].title, 'Shorts Clip & More');
  const page = parseChannelPage(CHANNEL_HTML, NOW).videos;
  const merged = mergeVideos(page, feed.videos);
  assert.equal(merged.length, 4);
  assert.equal(merged[0].views, 4200123);
  assert.equal(merged[3].videoId, 'eWpr7qU8hJs');
});

await test('core.computeOutlierAnalysis: median multiplier, tiers, stats, score sort', () => {
  const videos = [
    { videoId: 'v1', views: 120, ageDays: 10 },
    { videoId: 'v2', views: 250, ageDays: 8 },
    { videoId: 'v3', views: 300, ageDays: 5 },
    { videoId: 'v4', views: 350, ageDays: 4 },
    { videoId: 'v5', views: 1500, ageDays: 2 }
  ];
  const res = computeOutlierAnalysis(videos, 100000);
  assert.equal(res.stats.medianViews, 300);
  assert.equal(res.stats.outliers3x, 1);
  assert.equal(res.stats.outliers5x, 1);
  assert.equal(res.stats.outliers10x, 0);
  assert.equal(res.stats.topVideoId, 'v5');
  assert.equal(res.stats.topMultiplier, 5);
  assert.equal(res.videos[0].videoId, 'v5'); // sorted by score, outlier first
  assert.equal(res.videos[0].multiplier, 5);
  assert.equal(res.videos[0].tier, 'outlier');
  assert.equal(res.videos[0].badgeText, '🔥 5.0x Avg');
  assert.equal(res.videos[0].viewsPerSub, 0.02);
  assert.equal(res.videos[0].ratioText, '0.0x subs');
  const small = computeOutlierAnalysis([{ videoId: 'a', views: 10 }, { vidoeId: 'b', views: 20 }]);
  assert.equal(small.baseline.reliable, false);
  assert.equal(small.videos[0].multiplier, null);
});

await test('core.parseVideoPage + parseCaptionJson + channelMissing', () => {
  const v = parseVideoPage(WATCH_HTML, NOW);
  assert.ok(v);
  assert.equal(v.videoId, ID_A);
  assert.equal(v.title, 'I Tested 7 Viral Hooks');
  assert.equal(v.views, 4200123);
  assert.equal(v.durationSeconds, 1122);
  assert.equal(v.channelId, CH);
  assert.equal(v.channelTitle, 'CreatorLab');
  assert.equal(v.publishDate, '2026-12-18T00:00:00+00:00');
  assert.equal(v.captionTracks.length, 2);
  assert.ok(v.defaultCaptionUrl.indexOf('lang=en') !== -1);
  assert.equal(parseVideoPage('<html>no player</html>', NOW), null);
  assert.equal(parseCaptionJson(CAPTION_JSON3), 'Most hooks die in three seconds. So I tested seven.');
  assert.equal(parseCaptionJson('<transcript><text start="1">Hello &amp; welcome</text><text start="2">line two</text></transcript>'), 'Hello & welcome line two');
  assert.equal(parseCaptionJson(''), '');
  assert.equal(channelMissing('<html>This channel does not exist.</html>'), true);
  assert.equal(channelMissing('<html>ok</html>'), false);
});

// ============================================================= handlers ====
await test('GET /api/health', async () => {
  const res = await worker.fetch(new Request('https://tuberadar.my99lover.workers.dev/api/health'), ASSETS_MOCK);
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.ok, true);
  assert.equal(data.service, 'tuberadar-web');
  assert.equal(data.version, '1.0.0');
});

await test('POST /api/analyze-channel: full pipeline with mocked YouTube', async () => {
  const f = mockFetch({
    'youtube.com/@CreatorLab/videos': CHANNEL_HTML,
    'youtube.com/feeds/videos.xml': RSS_XML,
    ['youtube.com/channel/' + CH + '/videos']: CHANNEL_HTML
  });
  const res = await handleAnalyzeChannel(post('/api/analyze-channel', { url: 'https://www.youtube.com/@CreatorLab/videos' }), {}, f);
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.ok, true, JSON.stringify(data));
  assert.equal(data.channel.title, 'CreatorLab');
  assert.equal(data.channel.handle, '@CreatorLab');
  assert.equal(data.channel.subscriberCount, 531000);
  assert.equal(data.videos.length, 4);
  const top = data.videos[0];
  assert.equal(top.videoId, ID_A);
  assert.equal(top.views, 4200123, 'RSS exact views override');
  assert.equal(data.baseline.median, 1045000); // views: 51000, 890000, 1200000, 4200123 → median (890000+1200000)/2
  assert.equal(data.stats.outliers3x, 1);
  assert.equal(data.stats.topVideoId, ID_A);
  assert.equal(data.sources.rss, true);
  assert.equal(data.endpoint, '/api/analyze-channel');
});

await test('POST /api/analyze-channel: invalid input → 400, GET → 405, bad channel page → ok:false', async () => {
  const f = mockFetch({ 'youtube.com': '<html>nope</html>' });
  const bad = await handleAnalyzeChannel(post('/api/analyze-channel', { url: 'https://evil.com/@MrBeast' }), {}, f);
  assert.equal(bad.status, 400);
  const vid = await handleAnalyzeChannel(post('/api/analyze-channel', { url: 'https://www.youtube.com/watch?v=' + ID_A }), {}, f);
  assert.equal(vid.status, 400);
  const getRes = await handleAnalyzeChannel(new Request('https://x/api/analyze-channel', { method: 'GET' }), {}, f);
  assert.equal(getRes.status, 405);
  const broken = await handleAnalyzeChannel(post('/api/analyze-channel', { url: '@CreatorLab' }), {}, f);
  const brokenData = await broken.json();
  assert.equal(broken.status, 200);
  assert.equal(brokenData.ok, false);
  const missing = await handleAnalyzeChannel(post('/api/analyze-channel', { url: '@CreatorLab' }), {}, mockFetch({ 'youtube.com': '<html>This channel does not exist</html>' }));
  assert.equal((await missing.json()).ok, false);
});

await test('POST /api/video-meta: full pipeline (watch + captions + channel outlier)', async () => {
  const f = mockFetch({
    ['youtube.com/watch?v=' + ID_A]: WATCH_HTML,
    ['youtube.com/channel/' + CH + '/videos']: CHANNEL_HTML,
    'youtube.com/feeds/videos.xml': RSS_XML,
    'youtube.com/api/timedtext': CAPTION_JSON3
  });
  const res = await handleVideoMeta(post('/api/video-meta', { url: 'https://www.youtube.com/watch?v=' + ID_A }), {}, f);
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.ok, true, JSON.stringify(data));
  assert.equal(data.video.videoId, ID_A);
  assert.equal(data.video.title, 'I Tested 7 Viral Hooks');
  assert.equal(data.video.views, 4200123);
  assert.equal(data.video.durationSeconds, 1122);
  assert.equal(data.video.isShort, false);
  assert.equal(data.channel.title, 'CreatorLab');
  assert.equal(data.channel.handle, '@CreatorLab');
  assert.equal(data.channel.subscriberCount, 531000);
  assert.equal(data.outlier.multiplier, 4.02); // 4200123 / median 1045000
  assert.equal(data.outlier.tier, 'outlier');
  assert.equal(data.transcript, 'Most hooks die in three seconds. So I tested seven.');
  assert.equal(data.captionTracks.length, 2);
  assert.equal(data.captionTracks[0].baseUrl, undefined, 'signed caption URLs are not leaked to the client');
});

await test('POST /api/video-meta: empty captions → transcript null + note; oEmbed fallback; channel URL → 400', async () => {
  const f = mockFetch({
    ['youtube.com/watch?v=' + ID_A]: WATCH_HTML,
    ['youtube.com/channel/' + CH + '/videos']: CHANNEL_HTML,
    'youtube.com/feeds/videos.xml': RSS_XML,
    'youtube.com/api/timedtext': ''
  });
  const data = await (await handleVideoMeta(post('/api/video-meta', { url: 'https://www.youtube.com/watch?v=' + ID_A }), {}, f)).json();
  assert.equal(data.ok, true);
  assert.equal(data.transcript, null);
  assert.ok(data.transcriptNote.length > 10);

  const partialFetch = mockFetch({
    ['youtube.com/watch?v=' + ID_A]: '<html>login required</html>',
    'youtube.com/oembed': JSON.stringify({ title: 'OEmbed Title', author_name: 'Author', thumbnail_url: 'https://i.ytimg.com/vi/x/hq.jpg' })
  });
  const partial = await (await handleVideoMeta(post('/api/video-meta', { url: 'https://youtu.be/' + ID_A }), {}, partialFetch)).json();
  assert.equal(partial.ok, true);
  assert.equal(partial.partial, true);
  assert.equal(partial.video.title, 'OEmbed Title');
  assert.equal(partial.channel.title, 'Author');

  const chan = await handleVideoMeta(post('/api/video-meta', { url: 'https://www.youtube.com/@CreatorLab' }), {}, f);
  assert.equal(chan.status, 400);
  const shorts = await (await handleVideoMeta(post('/api/video-meta', { url: 'https://www.youtube.com/shorts/' + ID_A }), {}, f)).json();
  assert.equal(shorts.ok, true);
  assert.equal(shorts.video.isShort, true);
});

await test('routing: /privacy, unknown /api → 404, OPTIONS → 204', async () => {
  const p = await worker.fetch(new Request('https://tuberadar.my99lover.workers.dev/privacy'), ASSETS_MOCK);
  assert.equal(p.status, 200);
  assert.ok((await p.text()).indexOf('Privacy Policy') !== -1);
  const nf = await worker.fetch(new Request('https://tuberadar.my99lover.workers.dev/api/nope'), ASSETS_MOCK);
  assert.equal(nf.status, 404);
  const opt = await handleAnalyzeChannel(new Request('https://x/api/analyze-channel', { method: 'OPTIONS' }), {}, mockFetch({}));
  assert.equal(opt.status, 204);
  const idx = await worker.fetch(new Request('https://tuberadar.my99lover.workers.dev/'), ASSETS_MOCK);
  assert.equal(idx.status, 200);
});

// ------------------------------------------------------ landing page CTA ---
await test('web landing: conversion banner + CTAs', () => {
  const html = readFileSync(new URL('../web/public/index.html', import.meta.url), 'utf8');
  const app = readFileSync(new URL('../web/public/app.js', import.meta.url), 'utf8');
  assert.ok(html.indexOf('id="topPromoBanner"') > -1);
  assert.ok(html.indexOf('30-day money-back guarantee') > -1);
  assert.ok(html.indexOf('No API/server markup') > -1);
  assert.ok(html.indexOf('https://lovelife465.gumroad.com/l/tuberadar-pro') > -1);
  assert.ok(html.indexOf('https://lovelife465.gumroad.com/l/creative-archive-cloud') > -1);
  assert.ok(html.indexOf('https://microsoftedge.microsoft.com/addons/detail/lpomfnkbgkbiopbgjdcimhkbgjjfgfop') > -1);
  assert.ok(html.indexOf('https://creative-archive.my99lover.workers.dev/') > -1);
  assert.ok(html.indexOf('https://adradar.my99lover.workers.dev/') > -1);
  assert.ok(html.indexOf('data-dismiss-promo') > -1);
  assert.ok(app.indexOf('Unified Cloud') > -1);
  assert.ok(app.indexOf('no API markup') > -1);
  assert.ok(app.indexOf('creative-archive-cloud') > -1);
});
await test('web landing: 1-click live demo + 10s reel', () => {
  const html = readFileSync(new URL('../web/public/index.html', import.meta.url), 'utf8');
  const app = readFileSync(new URL('../web/public/app.js', import.meta.url), 'utf8');
  assert.ok(html.indexOf('id="liveDemoBtn"') > -1);
  assert.ok(html.indexOf('id="demoStage"') > -1);
  assert.ok(html.indexOf('id="demoReel"') > -1);
  assert.ok(html.indexOf('/img/demo-10s.webp') > -1);
  assert.ok(html.indexOf('data-step="4"') > -1);
  assert.ok(app.indexOf('function runLiveDemo()') > -1);
  assert.ok(app.indexOf('DEMO_AI_RESULT') > -1);
  assert.ok(app.indexOf('LIVE DEMO — sample AI output') > -1);
  assert.ok(html.indexOf('aiSampleBtn') > -1);
});

// --------------------------------------------------------------- summary ---
console.log('\nWorker tests: ' + passed + ' passed, ' + failed.length + ' failed');
if (failed.length) {
  for (const f of failed) console.error('\n✗ ' + f.name + '\n' + f.error);
  process.exit(1);
}
