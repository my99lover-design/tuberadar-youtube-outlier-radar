// TubeRadar — dependency-free unit tests (extension libraries).
// Run: node tests/run-tests.js   (or bash scripts/test.sh)
'use strict';

require('../lib/views.js');
require('../lib/outlier.js');
require('../lib/csv.js');
require('../lib/prompt.js');
require('../lib/snapshot.js');
require('../lib/detector.js');
require('../lib/ai.js');
require('../lib/license.js');
require('../lib/youtube.js');
require('../lib/cloud.js');

var TubeRadar = globalThis.TubeRadar;
var views = TubeRadar.views;
var outlier = TubeRadar.outlier;
var csv = TubeRadar.csv;
var promptLib = TubeRadar.prompt;
var snapshot = TubeRadar.snapshot;
var detector = TubeRadar.detector;
var ai = TubeRadar.ai;
var license = TubeRadar.license;
var youtube = TubeRadar.youtube;
var cloud = TubeRadar.cloud;

var passed = 0;
var failed = [];
function test(name, fn) {
  try { fn(); passed++; }
  catch (e) { failed.push({ name: name, error: String((e && e.stack) || e) }); }
}
function assert(cond, msg) { if (!cond) throw new Error(msg || 'assertion failed'); }
function eq(actual, expected, msg) {
  if (actual !== expected) throw new Error((msg ? msg + ': ' : '') + 'expected ' + JSON.stringify(expected) + ' but got ' + JSON.stringify(actual));
}
function deepEq(a, b, msg) {
  var x = JSON.stringify(a), y = JSON.stringify(b);
  if (x !== y) throw new Error((msg ? msg + ': ' : '') + 'expected ' + y + ' but got ' + x);
}
function approx(actual, expected, eps, msg) {
  if (Math.abs(actual - expected) > (eps || 0.011)) throw new Error((msg ? msg + ': ' : '') + 'expected ~' + expected + ' but got ' + actual);
}

var NOW = new Date('2026-12-20T00:00:00Z');

// ================================================================ views ====
test('views.parseViews: K/M/B compact', function () {
  eq(views.parseViews('1.2K views'), 1200);
  eq(views.parseViews('3.4M views'), 3400000);
  eq(views.parseViews('1.2B views'), 1200000000);
  eq(views.parseViews('51M'), 51000000);
});
test('views.parseViews: spelled out', function () {
  eq(views.parseViews('51 million views'), 51000000);
  eq(views.parseViews('531 million subscribers, 1K videos'), null); // subscriber text is not parsed as-is
});
test('views.parseViews: comma separated and plain', function () {
  eq(views.parseViews('1,234 views'), 1234);
  eq(views.parseViews('1848083336'), 1848083336);
  eq(views.parseViews(4200), 4200);
});
test('views.parseViews: Korean units', function () {
  eq(views.parseViews('조회수 1.2만회'), 12000);
  eq(views.parseViews('조회수 51만회'), 510000);
  eq(views.parseViews('1.2천만'), 12000000);
  eq(views.parseViews('1.2억'), 120000000);
  eq(views.parseViews('2.5천'), 2500);
});
test('views.parseViews: Japanese / Chinese units', function () {
  eq(views.parseViews('51万 回視聴'), 510000);
  eq(views.parseViews('1.2億'), 120000000);
  eq(views.parseViews('1.2万'), 12000);
});
test('views.parseViews: zero and no views', function () {
  eq(views.parseViews('No views'), 0);
  eq(views.parseViews('조회수 없음'), 0);
});
test('views.parseViews: rejects ages, durations and gibberish', function () {
  eq(views.parseViews('2d ago'), null);
  eq(views.parseViews('3일 전'), null);
  eq(views.parseViews('23:06'), null);
  eq(views.parseViews(''), null);
  eq(views.parseViews('abc'), null);
  eq(views.parseViews(null), null);
});
test('views.extractViewsFromText: "views • age" line', function () {
  eq(views.extractViewsFromText('1.2M views • 2 days ago'), 1200000);
});
test('views.extractViewsFromText: Korean card lines', function () {
  eq(views.extractViewsFromText('조회수 1.2만회\n3일 전'), 12000);
});
test('views.extractViewsFromText: bare compact number line', function () {
  eq(views.extractViewsFromText('51M\n2d ago'), 51000000);
});
test('views.extractViewsFromText: null when nothing', function () {
  eq(views.extractViewsFromText('23:06\n2d ago'), null);
});
test('views.parseSubscribers: English / Korean / Chinese', function () {
  eq(views.parseSubscribers('531 million subscribers, 1K videos'), 531000000);
  eq(views.parseSubscribers('1.2M subscribers'), 1200000);
  eq(views.parseSubscribers('구독자 53.1만명'), 531000);
  eq(views.parseSubscribers('구독자 1.2천명'), 1200);
  eq(views.parseSubscribers('1.2万位订阅者'), 12000);
  eq(views.parseSubscribers(''), null);
});
test('views.parseAgo: English relative', function () {
  eq(views.parseAgo('2d ago', NOW).days, 2);
  eq(views.parseAgo('3 days ago', NOW).days, 3);
  eq(views.parseAgo('Streamed 5 hours ago', NOW).days, 0);
  eq(views.parseAgo('2 weeks ago', NOW).days, 14);
  eq(views.parseAgo('1 month ago', NOW).days, 30);
  eq(views.parseAgo('2 years ago', NOW).days, 730);
  eq(views.parseAgo('just now', NOW).days, 0);
});
test('views.parseAgo: Korean / Japanese / Chinese', function () {
  eq(views.parseAgo('3일 전', NOW).days, 3);
  eq(views.parseAgo('2주 전', NOW).days, 14);
  eq(views.parseAgo('1개월 전', NOW).days, 30);
  eq(views.parseAgo('3시간 전', NOW).days, 0);
  eq(views.parseAgo('3日前', NOW).days, 3);
  eq(views.parseAgo('2か月前', NOW).days, 60);
  eq(views.parseAgo('3天前', NOW).days, 3);
});
test('views.parseAgo: ISO date and Korean date', function () {
  var iso = views.parseAgo('2026-12-17T17:00:02+00:00', NOW);
  assert(iso.ok); eq(iso.days, 2); eq(iso.iso, '2026-12-17');
  eq(views.parseAgo('2026년 12월 10일', NOW).days, 10);
  var old = views.parseAgo('2027-01-01T00:00:00Z', NOW);
  eq(old.days, 0, 'future dates clamp at 0');
});
test('views.parseAgo: invalid', function () {
  assert(!views.parseAgo('', NOW).ok);
  assert(!views.parseAgo('yesterday-ish', NOW).ok);
});
test('views.formatAge', function () {
  eq(views.formatAge(0), 'today');
  eq(views.formatAge(3), '3d ago');
  eq(views.formatAge(0, 'ko'), '오늘');
  eq(views.formatAge(3, 'ko-KR'), '3일 전');
  eq(views.formatAge(45), '2mo ago');
  eq(views.formatAge(400), '1.1y ago');
});
test('views.formatCompact', function () {
  eq(views.formatCompact(999), '999');
  eq(views.formatCompact(1200), '1.2K');
  eq(views.formatCompact(3400000), '3.4M');
  eq(views.formatCompact(531000000), '531M');
  eq(views.formatCompact(1200000000), '1.2B');
});

// ============================================================== outlier ====
test('outlier.median / mean', function () {
  eq(outlier.median([5, 1, 3]), 3);
  eq(outlier.median([5, 1, 3, 9]), 4);
  eq(outlier.median([]), null);
  approx(outlier.mean([100, 200, 300]), 200);
  eq(outlier.mean([]), null);
});
test('outlier.computeBaseline', function () {
  var b = outlier.computeBaseline([{ views: 100 }, { views: 200 }, { views: 300 }, { views: 400 }, { views: 500 }]);
  eq(b.count, 5); eq(b.median, 300); eq(b.mean, 300); eq(b.reliable, true);
});
test('outlier.computeBaseline: unreliable with <3 videos, skips null/0', function () {
  var b = outlier.computeBaseline([{ views: 100 }, { views: null }, { views: 0 }, { views: 1000 }]);
  eq(b.count, 2); eq(b.reliable, false);
});
test('outlier.multiplierFor', function () {
  var b = { median: 1000, reliable: true };
  eq(outlier.multiplierFor(4200, b), 4.2);
  eq(outlier.multiplierFor(1200, { median: 1000, reliable: false }), null);
  eq(outlier.multiplierFor(null, b), null);
});
test('outlier.classify tiers', function () {
  var v = outlier.classify(12);
  eq(v.tier, 'viral'); eq(v.badgeText, '👑 10x+ Viral'); eq(v.isOutlier, true);
  var o = outlier.classify(4.2);
  eq(o.tier, 'outlier'); eq(o.badgeText, '🔥 4.2x Avg'); eq(o.isOutlier, true);
  var s = outlier.classify(5);
  eq(s.badgeText, '🔥 5.0x Avg');
  var n = outlier.classify(0.8);
  eq(n.tier, 'normal'); eq(n.badgeText, '0.8x Avg'); eq(n.isOutlier, false);
  eq(outlier.classify(null).tier, 'unknown');
});
test('outlier.formatMultiplier', function () {
  eq(outlier.formatMultiplier(4.24), '4.2');
  eq(outlier.formatMultiplier(12.36), '12.4');
  eq(outlier.formatMultiplier(123.4), '123');
  eq(outlier.formatMultiplier(null), '');
});
test('outlier.scoreFor: recency boost', function () {
  approx(outlier.scoreFor(4.2, 0), 6.3);
  approx(outlier.scoreFor(4.2, 14), 4.2 * (1 + 0.5 * Math.exp(-1)));
  approx(outlier.scoreFor(4.2, null), 4.2);
  eq(outlier.scoreFor(null, 1), null);
});
test('outlier.viewsPerSub / ratioText', function () {
  eq(outlier.viewsPerSub(1200000, 100000), 12);
  eq(outlier.ratioText(7.9), '7.9x subs');
  eq(outlier.ratioText(12), '12x subs');
  eq(outlier.ratioText(null), '');
});
test('outlier.analyzeChannel: stats + per-video fields', function () {
  var videos = [
    { videoId: 'v1', views: 120, ageDays: 10 },
    { videoId: 'v2', views: 250, ageDays: 8 },
    { videoId: 'v3', views: 300, ageDays: 5 },
    { videoId: 'v4', views: 350, ageDays: 4 },
    { videoId: 'v5', views: 1500, ageDays: 2 }
  ];
  var res = outlier.analyzeChannel(videos, { subscribers: 100000 });
  eq(res.stats.count, 5);
  eq(res.stats.medianViews, 300);
  eq(res.stats.outliers3x, 1);
  eq(res.stats.outliers5x, 1);
  eq(res.stats.outliers10x, 0);
  eq(res.stats.topVideoId, 'v5');
  eq(res.stats.topMultiplier, 5);
  var v5 = res.videos[4];
  eq(v5.multiplier, 5); eq(v5.tier, 'outlier'); eq(v5.badgeText, '🔥 5.0x Avg');
  eq(v5.viewsPerSub, 0.02);
  assert(v5.score > v5.multiplier, 'recent outlier gets a recency boost');
  eq(res.videos[0].tier, 'normal');
});
test('outlier.analyzeChannel: no reliable baseline → unknown tiers', function () {
  var res = outlier.analyzeChannel([{ videoId: 'a', views: 500 }, { videoId: 'b', views: 100 }]);
  eq(res.stats.reliable, false);
  eq(res.videos[0].tier, 'unknown');
  eq(res.videos[0].multiplier, null);
});
test('outlier.filterVideos: minMultiplier, format, sort, search', function () {
  var vids = [
    { videoId: 'a', title: 'Alpha', views: 100, multiplier: 1, tier: 'normal', score: 1, ageDays: 20, isShort: false },
    { videoId: 'b', title: 'Beta', views: 500, multiplier: 5, tier: 'outlier', score: 4, ageDays: 5, isShort: true },
    { videoId: 'c', title: 'Gamma', views: 1200, multiplier: 12, tier: 'viral', score: 9, ageDays: 1, isShort: false },
    { videoId: 'd', title: 'Delta', views: 300, multiplier: null, tier: 'unknown', score: null, ageDays: null, isShort: false }
  ];
  deepEq(outlier.filterVideos(vids, { minMultiplier: 3 }).map(function (v) { return v.videoId; }), ['c', 'b']);
  deepEq(outlier.filterVideos(vids, { minMultiplier: 5 }).map(function (v) { return v.videoId; }), ['c', 'b']);
  deepEq(outlier.filterVideos(vids, { minMultiplier: 10 }).map(function (v) { return v.videoId; }), ['c']);
  deepEq(outlier.filterVideos(vids, { format: 'shorts' }).map(function (v) { return v.videoId; }), ['b']);
  deepEq(outlier.filterVideos(vids, { format: 'long', sort: 'views' }).map(function (v) { return v.videoId; }), ['c', 'd', 'a']);
  deepEq(outlier.filterVideos(vids, { sort: 'newest' }).map(function (v) { return v.videoId; }), ['c', 'b', 'a', 'd']);
  deepEq(outlier.filterVideos(vids, { search: 'gam' }).map(function (v) { return v.videoId; }), ['c']);
});

// ================================================================== csv ====
test('csv.sanitizeFormula: guards = + - @ TAB CR', function () {
  eq(csv.sanitizeFormula('=SUM(A1:A9)'), "'=SUM(A1:A9)");
  eq(csv.sanitizeFormula('+1+1'), "'+1+1");
  eq(csv.sanitizeFormula('-2'), "'-2");
  eq(csv.sanitizeFormula('@cmd'), "'@cmd");
  eq(csv.sanitizeFormula('normal title'), 'normal title');
  eq(csv.sanitizeFormula(''), '');
});
test('csv.escapeCell: quotes, commas, newlines', function () {
  eq(csv.escapeCell('a,b'), '"a,b"');
  eq(csv.escapeCell('say "hi"'), '"say ""hi"""');
  eq(csv.escapeCell('line1\nline2'), '"line1\nline2"');
  eq(csv.escapeCell('=1,2'), '"\'=1,2"');
});
test('csv.toCSV: RFC4180 header, CRLF, row values', function () {
  var out = csv.toCSV([{ videoId: 'abc', title: 'Hello, "world"', views: 1200, multiplier: 4.2, tier: 'outlier', isShort: true, ageDays: 3 }]);
  var lines = out.split('\r\n');
  eq(lines[0].split(',')[0], 'videoId');
  eq(lines[0].indexOf('uploadAgeDays') > 0, true);
  assert(lines[1].indexOf('"Hello, ""world"""') !== -1);
  assert(lines[1].indexOf('"true"') !== -1 || lines[1].indexOf(',true,') !== -1);
  eq(lines[lines.length - 1], '');
});
test('csv.toCSV: formula injection guard in a title cell', function () {
  var out = csv.toCSV([{ videoId: 'x', title: '=IMPORTXML("http://evil")' }]);
  assert(out.indexOf('"\'=IMPORTXML(""http://evil"")"') !== -1, out);
});
test('csv.toJSON roundtrip', function () {
  var json = csv.toJSON([{ videoId: 'v1', title: 'T' }], { exportedAt: '2026-12-20T00:00:00Z', provider: 'openai' });
  var data = JSON.parse(json);
  eq(data.app, 'TubeRadar'); eq(data.schema, 'tuberadar.swipe.v1'); eq(data.count, 1); eq(data.aiProvider, 'openai');
  deepEq(csv.parseSwipeJSON(json), [{ videoId: 'v1', title: 'T' }]);
  eq(csv.parseSwipeJSON('not json'), null);
  deepEq(csv.parseSwipeJSON('[{"videoId":"a"}]'), [{ videoId: 'a' }]);
});

// =============================================================== prompt ====
test('prompt.SYSTEM_PROMPT: asks for the 3 required outputs', function () {
  assert(promptLib.SYSTEM_PROMPT.indexOf('hook_15s') !== -1);
  assert(promptLib.SYSTEM_PROMPT.indexOf('title_formulas') !== -1);
  assert(promptLib.SYSTEM_PROMPT.indexOf('scripts') !== -1);
  assert(promptLib.SYSTEM_PROMPT.indexOf('exactly 5') !== -1);
  assert(promptLib.SYSTEM_PROMPT.indexOf('exactly 3') !== -1);
});
test('prompt.buildAnalyzerPrompt: includes video fields, transcript, myChannel, language', function () {
  var built = promptLib.buildAnalyzerPrompt({
    videoId: 'abc12345678', title: 'I Tested 7 Hooks', description: 'Desc here', transcript: 'Hello transcript', channelName: 'CreatorLab',
    views: 4200000, multiplier: 10.4, ageDays: 2, isShort: false
  }, { myChannel: 'Finance channel', language: 'Korean' });
  assert(built.system.length > 200);
  assert(built.user.indexOf('I Tested 7 Hooks') !== -1);
  assert(built.user.indexOf('Hello transcript') !== -1);
  assert(built.user.indexOf('CreatorLab') !== -1);
  assert(built.user.indexOf('10.4x') !== -1);
  assert(built.user.indexOf('Finance channel') !== -1);
  assert(built.user.indexOf('OUTPUT LANGUAGE: Korean') !== -1);
});
test('prompt.buildAnalyzerPrompt: clips very long transcripts and handles empty fields', function () {
  var long = new Array(20000).join('a');
  var built = promptLib.buildAnalyzerPrompt({ title: 'T', transcript: long }, {});
  assert(built.user.indexOf('…') !== -1);
  assert(built.user.indexOf('(no description captured)') !== -1);
  assert(built.user.indexOf('(unknown)') !== -1);
});
test('prompt.parseResponse: valid JSON', function () {
  var reply = JSON.stringify({
    hook_15s: 'Most hooks die in three seconds.',
    hook_pattern: 'Confession + open loop',
    title_formulas: [
      { formula: 'F1', example: 'E1' }, { formula: 'F2', example: 'E2' }, { formula: 'F3', example: 'E3' },
      { formula: 'F4', example: 'E4' }, { formula: 'F5', example: 'E5' }
    ],
    scripts: [
      { format: 'longform', title: 'L1', hook: 'H1', script: 'S1' },
      { format: 'shorts', title: 'S', hook: 'H2', script: 'S2' },
      { format: 'longform', title: 'L2', hook: 'H3', script: 'S3' }
    ],
    why_it_worked: 'Because...',
    retention_beats: [{ time: '0:00-0:15', beat: 'hook' }, { time: '0:15-0:45', beat: 'loop' }]
  });
  var p = promptLib.parseResponse(reply);
  assert(p.ok);
  eq(p.hook15s, 'Most hooks die in three seconds.');
  eq(p.hookPattern, 'Confession + open loop');
  eq(p.titleFormulas.length, 5);
  eq(p.titleFormulas[0].formula, 'F1');
  eq(p.scripts.length, 3);
  eq(p.scripts[1].format, 'shorts');
  eq(p.whyItWorked, 'Because...');
  eq(p.retentionBeats.length, 2);
});
test('prompt.parseResponse: code fences + trailing commas', function () {
  var reply = '```json\n{"hook":"H","title_formulas":["A","B"],"scripts":[{"format":"shorts","script":"S"}],}\n```';
  var p = promptLib.parseResponse(reply);
  assert(p.ok);
  eq(p.hook15s, 'H');
  eq(p.titleFormulas.length, 2);
  eq(p.titleFormulas[0].formula, 'A');
  eq(p.scripts[0].format, 'shorts');
});
test('prompt.parseResponse: alternate keys + caps at 5 formulas / 3 scripts', function () {
  var reply = JSON.stringify({
    hook15s: 'H', hookPattern: 'P',
    titles: ['1', '2', '3', '4', '5', '6', '7'],
    variations: ['s1', 's2', 's3', 's4']
  });
  var p = promptLib.parseResponse(reply);
  assert(p.ok);
  eq(p.titleFormulas.length, 5);
  eq(p.scripts.length, 3);
  eq(p.scripts[0].format, 'longform');
  eq(p.scripts[1].format, 'shorts');
  eq(p.scripts[2].format, 'longform');
});
test('prompt.parseResponse: malformed reply → ok:false', function () {
  var p = promptLib.parseResponse('Sorry, I cannot help with that.');
  assert(!p.ok);
  eq(p.titleFormulas.length, 0);
  assert(p.error.length > 0);
});

// ============================================================= snapshot ====
test('snapshot.channelKey: channelId > handle > name', function () {
  eq(snapshot.channelKey({ channelId: 'UC123', handle: '@a', channelName: 'A' }), 'channel:UC123');
  eq(snapshot.channelKey({ handle: '@CreatorLab', channelName: 'CreatorLab' }), 'handle:creatorlab');
  eq(snapshot.channelKey({ channelName: 'Creator Lab' }), 'name:creator lab');
  eq(snapshot.channelKey({}), '');
});
test('snapshot.makeSnapshot: dedupe + outlier ids', function () {
  var snap = snapshot.makeSnapshot([
    { videoId: 'a', title: 'A', views: 100, multiplier: 0.5, tier: 'normal' },
    { videoId: 'b', title: 'B', views: 900, multiplier: 4.5, tier: 'outlier' },
    { videoId: 'b', title: 'B dup', views: 900, multiplier: 4.5, tier: 'outlier' },
    { videoId: 'c', title: 'C', views: 3000, multiplier: 15, tier: 'viral' }
  ], { key: 'handle:@x', channelName: 'X', now: '2026-12-19T00:00:00Z' });
  eq(snap.count, 3);
  eq(snap.outlierCount, 2);
  deepEq(snap.outlierIds, ['b', 'c']);
  eq(snap.takenAt, '2026-12-19T00:00:00.000Z');
  eq(snap.videos[0].title, 'A');
});
test('snapshot.diff: new outliers vs new normal videos vs removed', function () {
  var prev = { videoIds: ['v1', 'v2'], videos: [] };
  var current = [
    { videoId: 'v2', multiplier: 1, tier: 'normal' },                 // unchanged (was not outlier before → not new)
    { videoId: 'v3', multiplier: 4, tier: 'outlier' },                // new outlier
    { videoId: 'v4', multiplier: 1.1, tier: 'normal' },               // new normal
    { videoId: 'v5', multiplier: 12, tier: 'viral' }                  // new outlier
  ];
  var d = snapshot.diff(prev, current);
  eq(d.counts.added, 3);
  eq(d.counts.newOutliers, 2);
  eq(d.counts.removed, 1);
  eq(d.counts.unchanged, 1);
  eq(d.counts.previous, 2);
  eq(d.counts.current, 4);
  deepEq(d.newOutliers.map(function (v) { return v.videoId; }), ['v3', 'v5']);
  deepEq(d.removed, ['v1']);
  eq(snapshot.hasChanges(d), true);
  var ids = snapshot.newOutlierIds(d);
  eq(ids.v3, true); eq(ids.v4, undefined);
});
test('snapshot.diff: no snapshot → everything is added, only outliers are newOutliers', function () {
  var d = snapshot.diff(null, [{ videoId: 'a', multiplier: 5, tier: 'outlier' }, { videoId: 'b', multiplier: 1, tier: 'normal' }]);
  eq(d.counts.added, 2);
  eq(d.counts.newOutliers, 1);
  eq(d.counts.removed, 0);
  eq(snapshot.hasChanges(d), true);
});
test('snapshot.isOutlierVideo', function () {
  eq(snapshot.isOutlierVideo({ multiplier: 3 }), true);
  eq(snapshot.isOutlierVideo({ tier: 'viral' }), true);
  eq(snapshot.isOutlierVideo({ multiplier: 2.9 }), false);
  eq(snapshot.isOutlierVideo(null), false);
});

// ============================================================= detector ====
var ID_A = 'dQw4w9WgXcQ';   // 11 chars
var ID_B = 'hUYP14z7zOQ';
var ID_C = '6C-xmYnZ_Rc';

test('detector.videoIdFromHref: all YouTube URL forms', function () {
  eq(detector.videoIdFromHref('https://www.youtube.com/watch?v=' + ID_A), ID_A);
  eq(detector.videoIdFromHref('/watch?v=' + ID_A + '&list=PL123'), ID_A);
  eq(detector.videoIdFromHref('https://youtu.be/' + ID_A + '?t=42'), ID_A);
  eq(detector.videoIdFromHref('https://www.youtube.com/shorts/' + ID_A), ID_A);
  eq(detector.videoIdFromHref('https://www.youtube.com/live/' + ID_A + '?feature=share'), ID_A);
  eq(detector.videoIdFromHref('https://www.youtube.com/embed/' + ID_A), ID_A);
  eq(detector.videoIdFromHref('https://example.com/watch?v=' + ID_A), null);
  eq(detector.videoIdFromHref('https://www.youtube.com/watch?v=short'), null);
  eq(detector.videoIdFromHref(''), null);
});
test('detector.isShortHref', function () {
  eq(detector.isShortHref('https://www.youtube.com/shorts/' + ID_A), true);
  eq(detector.isShortHref('https://www.youtube.com/watch?v=' + ID_A), false);
});
test('detector.parsePageContext: channel / search / home / shorts / watch', function () {
  var ch = detector.parsePageContext('https://www.youtube.com/@MrBeast/videos');
  eq(ch.pageType, 'channel'); eq(ch.handle, '@MrBeast'); eq(ch.isChannelPage, true);
  var ch2 = detector.parsePageContext('https://www.youtube.com/channel/UCX6OQ3DkcsbYNE6H8uQQuVA/videos');
  eq(ch2.pageType, 'channel'); eq(ch2.channelId, 'UCX6OQ3DkcsbYNE6H8uQQuVA');
  var sr = detector.parsePageContext('https://www.youtube.com/results?search_query=ai');
  eq(sr.pageType, 'search');
  eq(detector.parsePageContext('https://www.youtube.com/').pageType, 'home');
  var sh = detector.parsePageContext('https://www.youtube.com/shorts');
  eq(sh.pageType, 'shorts'); eq(sh.isShorts, true);
  eq(detector.parsePageContext('https://www.youtube.com/watch?v=' + ID_A).pageType, 'watch');
  eq(detector.parsePageContext('https://www.youtube.com/shorts/' + ID_A).pageType, 'watch');
  eq(detector.parsePageContext('https://www.youtube.com/shorts/' + ID_A).isShorts, true);
  eq(detector.parsePageContext('https://www.youtube.com/feed/subscriptions').pageType, 'other');
});
test('detector.parseChannelInput', function () {
  deepEq(detector.parseChannelInput('@MrBeast'), { type: 'handle', handle: '@MrBeast' });
  deepEq(detector.parseChannelInput('https://www.youtube.com/@MrBeast/videos'), { type: 'handle', handle: '@MrBeast' });
  deepEq(detector.parseChannelInput('https://www.youtube.com/channel/UCX6OQ3DkcsbYNE6H8uQQuVA'), { type: 'id', channelId: 'UCX6OQ3DkcsbYNE6H8uQQuVA' });
  deepEq(detector.parseChannelInput('UCX6OQ3DkcsbYNE6H8uQQuVA'), { type: 'id', channelId: 'UCX6OQ3DkcsbYNE6H8uQQuVA' });
  eq(detector.parseChannelInput('https://vimeo.com/@x'), null);
  eq(detector.parseChannelInput(''), null);
  var c = detector.parseChannelInput('youtube.com/c/SomeName');
  eq(c.type, 'path');
});
test('detector.isMetaLine / pickTitle', function () {
  eq(detector.isMetaLine('1.2M views'), true);
  eq(detector.isMetaLine('2 days ago'), true);
  eq(detector.isMetaLine('3일 전'), true);
  eq(detector.isMetaLine('15:20'), true);
  eq(detector.isMetaLine('New'), true);
  eq(detector.isMetaLine('I Tested 7 Viral Hooks'), false);
  eq(detector.pickTitle(['1.2M views', 'I Tested 7 Viral Hooks', '2 days ago']), 'I Tested 7 Viral Hooks');
});

// Lightweight fake nodes for detector.extractCardFromElement / findCardRoot.
function FakeEl(tag, opts) {
  var o = opts || {};
  this.tagName = String(tag || 'DIV').toUpperCase();
  this.attrs = o.attrs || {};
  this.textContent = o.text || '';
  this.parentElement = o.parent || null;
  this._query = o.query || {};
  this._queryAll = o.queryAll || {};
  this.href = o.href || (this.attrs.href || undefined);
  this.dataset = o.dataset || {};
}
FakeEl.prototype.getAttribute = function (name) {
  return Object.prototype.hasOwnProperty.call(this.attrs, name) ? this.attrs[name] : null;
};
FakeEl.prototype.querySelector = function (sel) {
  return this._query[sel] !== undefined ? this._query[sel] : null;
};
FakeEl.prototype.querySelectorAll = function (sel) {
  if (this._queryAll[sel]) return this._queryAll[sel];
  if (sel === 'a[href]') return this._anchorList || [];
  if (sel === '[aria-label]') return this._ariaList || [];
  if (sel === 'img') return this._img ? [this._img] : [];
  return [];
};
FakeEl.prototype.closest = function () { return null; };

function makeAnchor(href, text, aria) {
  return new FakeEl('A', { attrs: { href: href, 'aria-label': aria || '' }, text: text || '' });
}

test('detector.extractCardFromElement: classic search-result card', function () {
  var titleEl = new FakeEl('A', { attrs: { id: 'video-title', title: 'I Tested 7 Viral Hooks (One Got 10x Views)' }, text: 'I Tested 7 Viral Hooks (One Got 10x Views)' });
  var watch = makeAnchor('/watch?v=' + ID_A, 'I Tested 7 Viral Hooks (One Got 10x Views)');
  var channel = makeAnchor('/@CreatorLab', 'CreatorLab');
  var img = new FakeEl('IMG', { attrs: { src: 'https://i.ytimg.com/vi/' + ID_A + '/hqdefault.jpg' } });
  var card = new FakeEl('YTD-VIDEO-RENDERER', {
    text: 'I Tested 7 Viral Hooks (One Got 10x Views)\n1.2M views\n2 days ago\n15:20\nCreatorLab',
    query: { 'a#video-title-link, a#video-title, #video-title, h3 a, a.yt-lockup-metadata-view-model__title, a[title]': titleEl, 'img': img, 'yt-image img, img.yt-core-image': img },
    queryAll: { 'a[href]': [watch, channel], '[aria-label]': [] }
  });
  card._img = img;
  var rec = detector.extractCardFromElement(card, { pageType: 'search', sourceUrl: 'https://www.youtube.com/results?search_query=hooks' });
  eq(rec.videoId, ID_A);
  eq(rec.title, 'I Tested 7 Viral Hooks (One Got 10x Views)');
  eq(rec.views, 1200000);
  eq(rec.ageDays, 2);
  eq(rec.publishedText, '2 days ago');
  eq(rec.durationText, '15:20');
  eq(rec.channelName, 'CreatorLab');
  eq(rec.channelHandle, '@CreatorLab');
  eq(rec.isShort, false);
  eq(rec.url, 'https://www.youtube.com/watch?v=' + ID_A);
  eq(rec.thumbnailUrl, 'https://i.ytimg.com/vi/' + ID_A + '/hqdefault.jpg');
});
test('detector.extractCardFromElement: Korean channel-page lockup (title from anchor text)', function () {
  var watch = makeAnchor('/watch?v=' + ID_B, '내가 7개의 바이럴 훅을 테스트했다 (하나가 10배 터짐)');
  var card = new FakeEl('YT-LOCKUP-VIEW-MODEL', {
    text: '내가 7개의 바이럴 훅을 테스트했다 (하나가 10배 터짐)\n조회수 4.2만회\n3일 전\n18:42',
    query: {},
    queryAll: { 'a[href]': [watch], '[aria-label]': [] }
  });
  var rec = detector.extractCardFromElement(card, { pageType: 'channel', isChannelPage: true, handle: '@CreatorLab', channelName: 'CreatorLab', channelId: 'UCX6OQ3DkcsbYNE6H8uQQuVA' });
  eq(rec.videoId, ID_B);
  eq(rec.title, '내가 7개의 바이럴 훅을 테스트했다 (하나가 10배 터짐)');
  eq(rec.views, 42000);
  eq(rec.ageDays, 3);
  eq(rec.durationText, '18:42');
  eq(rec.channelName, 'CreatorLab');
  eq(rec.channelHandle, '@CreatorLab');
  eq(rec.channelId, 'UCX6OQ3DkcsbYNE6H8uQQuVA');
  eq(rec.isShort, false);
});
test('detector.extractCardFromElement: Shorts card', function () {
  var shortA = makeAnchor('/shorts/' + ID_C, '3 Editing Tricks Nobody Talks About');
  var channel = makeAnchor('/@CreatorLab', 'CreatorLab');
  var card = new FakeEl('YTD-REEL-ITEM-RENDERER', {
    text: '3 Editing Tricks Nobody Talks About\n310K views\n1 day ago',
    query: {},
    queryAll: { 'a[href]': [shortA, channel], '[aria-label]': [] }
  });
  var rec = detector.extractCardFromElement(card, { pageType: 'shorts' });
  eq(rec.videoId, ID_C);
  eq(rec.isShort, true);
  eq(rec.views, 310000);
  eq(rec.ageDays, 1);
  eq(rec.durationText, '');
  eq(rec.url, 'https://www.youtube.com/shorts/' + ID_C);
});
test('detector.extractCardFromElement: age from aria-label, mixed bullet line', function () {
  var watch = makeAnchor('/watch?v=' + ID_A, 'Video Title Here');
  var ariaEl = new FakeEl('SPAN', { attrs: { 'aria-label': '1.2M views, 2 days ago' } });
  var card = new FakeEl('DIV', {
    text: 'Video Title Here\n1.2M views • 2 days ago',
    query: {},
    queryAll: { 'a[href]': [watch], '[aria-label]': [ariaEl] }
  });
  var rec = detector.extractCardFromElement(card, { pageType: 'search' });
  eq(rec.views, 1200000);
  eq(rec.ageDays, 2);
});
test('detector.extractCardFromElement: no video id → null', function () {
  var channel = makeAnchor('/@CreatorLab', 'CreatorLab');
  var card = new FakeEl('DIV', { text: 'nothing', query: {}, queryAll: { 'a[href]': [channel], '[aria-label]': [] } });
  eq(detector.extractCardFromElement(card, {}), null);
});
test('detector.findCardRoot: climbs until a subtree has 2 video IDs', function () {
  var a1 = makeAnchor('/watch?v=' + ID_A, 'One');
  var a2 = makeAnchor('/watch?v=' + ID_B, 'Two');
  var img = new FakeEl('IMG', {});
  var singleCard = new FakeEl('YTD-RICH-GRID-MEDIA', { queryAll: { 'a[href]': [a1] }, query: { 'img, yt-image, yt-thumbnail-view-model, video, ytd-thumbnail': img } });
  singleCard._anchorList = [a1];
  var grid = new FakeEl('DIV', { queryAll: { 'a[href]': [a1, a2] } });
  grid._anchorList = [a1, a2];
  singleCard.parentElement = grid;
  a1.parentElement = singleCard;
  eq(detector.findCardRoot(a1), singleCard);
});
test('detector.dedupeByVideoId / extractCardsFromElements', function () {
  var list = detector.dedupeByVideoId([{ videoId: 'a' }, { videoId: 'a' }, { videoId: 'b' }, null]);
  eq(list.length, 2);
  eq(list[0].videoId, 'a');
  var cards = detector.extractCardsFromElements([], {});
  eq(cards.length, 0);
});

// ============================================================== youtube ====
test('youtube.extractJsonAfter: balanced braces inside strings', function () {
  var html = '<script>var ytInitialData = {"a":{"b":"} not the end {"},"c":1};</script>';
  var obj = youtube.extractJsonAfter(html, 'ytInitialData = ');
  deepEq(obj, { a: { b: '} not the end {' }, c: 1 });
  eq(youtube.extractJsonAfter('nothing', 'ytInitialData = '), null);
});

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

var FIXTURE_YT_INITIAL = {
  metadata: {
    channelMetadataRenderer: {
      title: 'CreatorLab', externalId: 'UCX6OQ3DkcsbYNE6H8uQQuVA', description: 'Channel description',
      channelUrl: 'https://www.youtube.com/channel/UCX6OQ3DkcsbYNE6H8uQQuVA'
    }
  },
  microformat: { microformatDataRenderer: { title: 'CreatorLab', urlCanonical: 'https://www.youtube.com/channel/UCX6OQ3DkcsbYNE6H8uQQuVA', thumbnail: { thumbnails: [{ url: 'https://yt3.googleusercontent.com/avatar.jpg' }] } } },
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
          { richItemRenderer: { content: makeLockup('hUYP14z7zOQ', 'I Tested 7 Viral Hooks', '4.2M', '4.2 million views', '2d ago', '2 days ago', '18:42') } },
          { richItemRenderer: { content: makeLockup('6C-xmYnZ_Rc', 'Why 90% of Creators Quit', '890K', '890 thousand views', '6d ago', '6 days ago', '12:08') } },
          { richItemRenderer: { content: makeLockup('6C-xmYnZ_Rc', 'Why 90% of Creators Quit', '890K', '890 thousand views', '6d ago', '6 days ago', '12:08') } }, // duplicate
          { richItemRenderer: { content: { videoRenderer: { videoId: 'dQw4w9WgXcQ', title: { runs: [{ text: 'Legacy Renderer Video' }] }, viewCountText: { simpleText: '1.2M views' }, publishedTimeText: { simpleText: '3 days ago' }, lengthText: { simpleText: '15:20' }, thumbnail: { thumbnails: [{ url: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg' }] } } } } }
        ] } } } }
      ]
    }
  }
};
var FIXTURE_CHANNEL_HTML = '<html><head><title>CreatorLab - YouTube</title></head><body><script>var ytInitialData = ' + JSON.stringify(FIXTURE_YT_INITIAL) + ';</script></body></html>';

test('youtube.parseChannelHtml: channel meta + videos + ages', function () {
  var parsed = youtube.parseChannelHtml(FIXTURE_CHANNEL_HTML, NOW);
  assert(parsed, 'parsed');
  eq(parsed.channelId, 'UCX6OQ3DkcsbYNE6H8uQQuVA');
  eq(parsed.title, 'CreatorLab');
  eq(parsed.handle, '@CreatorLab');
  eq(parsed.subscriberCount, 531000);
  eq(parsed.videoCountText, '1.2K videos');
  eq(parsed.avatar, 'https://yt3.googleusercontent.com/avatar.jpg');
  eq(parsed.videos.length, 3, 'duplicate videoId deduped');
  eq(parsed.videos[0].videoId, 'hUYP14z7zOQ');
  eq(parsed.videos[0].title, 'I Tested 7 Viral Hooks');
  eq(parsed.videos[0].views, 4200000);
  eq(parsed.videos[0].ageDays, 2);
  eq(parsed.videos[0].durationText, '18:42');
  eq(parsed.videos[1].views, 890000);
  eq(parsed.videos[2].videoId, 'dQw4w9WgXcQ');
  eq(parsed.videos[2].views, 1200000);
  eq(parsed.videos[2].ageDays, 3);
});
test('youtube.parseChannelHtml: returns null without ytInitialData', function () {
  eq(youtube.parseChannelHtml('<html>consent</html>', NOW), null);
});

var FIXTURE_RSS = '<?xml version="1.0" encoding="UTF-8"?><feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns:media="http://search.yahoo.com/mrss/" xmlns="http://www.w3.org/2005/Atom">' +
  '<yt:channelId>UCX6OQ3DkcsbYNE6H8uQQuVA</yt:channelId><title>CreatorLab</title>' +
  '<entry><id>yt:video:hUYP14z7zOQ</id><yt:videoId>hUYP14z7zOQ</yt:videoId><title>I Tested 7 Viral Hooks</title><link rel="alternate" href="https://www.youtube.com/watch?v=hUYP14z7zOQ"/><published>2026-12-18T00:00:00+00:00</published><media:group><media:title>I Tested 7 Viral Hooks</media:title><media:statistics views="4200123"/><media:thumbnail url="https://i.ytimg.com/vi/hUYP14z7zOQ/hqdefault.jpg"/></media:group></entry>' +
  '<entry><id>yt:video:eWpr7qU8hJs</id><yt:videoId>eWpr7qU8hJs</yt:videoId><title>Shorts Clip &amp; More</title><link rel="alternate" href="https://www.youtube.com/shorts/eWpr7qU8hJs"/><published>2026-12-17T17:00:02+00:00</published><media:group><media:statistics views="51000"/></media:group></entry>' +
  '</feed>';

test('youtube.parseRss: exact views, ISO age, Shorts link', function () {
  var feed = youtube.parseRss(FIXTURE_RSS, NOW);
  eq(feed.channelId, 'UCX6OQ3DkcsbYNE6H8uQQuVA');
  eq(feed.title, 'CreatorLab');
  eq(feed.videos.length, 2);
  eq(feed.videos[0].videoId, 'hUYP14z7zOQ');
  eq(feed.videos[0].views, 4200123);
  eq(feed.videos[0].ageDays, 2);
  eq(feed.videos[1].title, 'Shorts Clip & More');
  eq(feed.videos[1].isShort, true);
  eq(feed.videos[1].views, 51000);
});
test('youtube.mergeVideos: RSS exact views override page views and add missing videos', function () {
  var pageVideos = [
    { videoId: 'hUYP14z7zOQ', title: 'I Tested 7 Viral Hooks', views: 4200000, viewsText: '4.2M', ageDays: 2 },
    { videoId: '6C-xmYnZ_Rc', title: 'Why 90% Quit', views: 890000, viewsText: '890K', ageDays: 6 }
  ];
  var rssVideos = youtube.parseRss(FIXTURE_RSS, NOW).videos;
  var merged = youtube.mergeVideos(pageVideos, rssVideos);
  eq(merged.length, 3);
  eq(merged[0].views, 4200123, 'exact RSS views win');
  eq(merged[1].videoId, '6C-xmYnZ_Rc');
  eq(merged[2].videoId, 'eWpr7qU8hJs');
  eq(merged[2].isShort, true);
});
test('youtube.buildChannelUrl', function () {
  eq(youtube.buildChannelUrl('@MrBeast', 'videos'), 'https://www.youtube.com/@MrBeast/videos');
  eq(youtube.buildChannelUrl('UCX6OQ3DkcsbYNE6H8uQQuVA', 'videos'), 'https://www.youtube.com/channel/UCX6OQ3DkcsbYNE6H8uQQuVA/videos');
  eq(youtube.buildChannelUrl('https://www.youtube.com/@MrBeast', 'videos'), 'https://www.youtube.com/@MrBeast/videos');
  eq(youtube.buildChannelUrl('https://www.youtube.com/channel/UCX6OQ3DkcsbYNE6H8uQQuVA/videos', ''), 'https://www.youtube.com/channel/UCX6OQ3DkcsbYNE6H8uQQuVA');
  eq(youtube.buildChannelUrl('not a channel', 'videos'), '');
});

// ================================================================== ai =====
test('ai.normalizeProvider / normalizeModel', function () {
  eq(ai.normalizeProvider('Claude'), 'anthropic');
  eq(ai.normalizeProvider('google'), 'gemini');
  eq(ai.normalizeProvider('something'), 'openai');
  eq(ai.normalizeModel('openai', ''), 'gpt-4o-mini');
  eq(ai.normalizeModel('anthropic', 'claude-x'), 'claude-x');
});
test('ai.buildRequest: OpenAI / Anthropic / Gemini shapes', function () {
  var o = ai.buildRequest({ provider: 'openai', apiKey: 'sk-test', system: 'S', user: 'U' });
  eq(o.url, 'https://api.openai.com/v1/chat/completions');
  eq(o.headers.authorization, 'Bearer sk-test');
  eq(o.body.messages[0].role, 'system');
  var a = ai.buildRequest({ provider: 'anthropic', apiKey: 'ak', system: 'S', user: 'U' });
  eq(a.url, 'https://api.anthropic.com/v1/messages');
  eq(a.headers['x-api-key'], 'ak');
  eq(a.body.max_tokens, 2400);
  var g = ai.buildRequest({ provider: 'gemini', apiKey: 'gk', system: 'S', user: 'U', model: 'gemini-2.0-flash' });
  assert(g.url.indexOf('models/gemini-2.0-flash:generateContent') !== -1);
  eq(g.headers['x-goog-api-key'], 'gk');
  eq(g.body.generationConfig.responseMimeType, 'application/json');
});
test('ai.extractText / extractError', function () {
  eq(ai.extractText('openai', { choices: [{ message: { content: ' hi ' } }] }), 'hi');
  eq(ai.extractText('anthropic', { content: [{ text: 'a' }, { text: 'b' }] }), 'a\nb');
  eq(ai.extractText('gemini', { candidates: [{ content: { parts: [{ text: 'g1' }, { text: 'g2' }] } }] }), 'g1\ng2');
  eq(ai.extractError({ error: { message: 'bad key' } }, 401), 'bad key');
  eq(ai.extractError({}, 500), 'Request failed (HTTP 500)');
});

// ============================================================== license ====
test('license.normalizeKey / buildVerifyRequest', function () {
  eq(license.normalizeKey('  KEY-123  '), 'KEY-123');
  var req = license.buildVerifyRequest('KEY-123');
  eq(req.url, 'https://api.gumroad.com/v2/licenses/verify');
  eq(req.method, 'POST');
  assert(req.body.indexOf('product_permalink=tuberadar-pro') !== -1);
  assert(req.body.indexOf('license_key=KEY-123') !== -1);
  assert(req.body.indexOf('increment_uses_count=false') !== -1);
});
test('license.interpretVerifyResponse', function () {
  var ok = license.interpretVerifyResponse({ success: true, purchase: { email: 'a@b.c' } });
  eq(ok.valid, true); eq(ok.email, 'a@b.c'); eq(ok.error, null);
  var bad = license.interpretVerifyResponse({ success: false, message: 'License key not found' });
  eq(bad.valid, false); eq(bad.error, 'License key not found');
  var refunded = license.interpretVerifyResponse({ success: true, purchase: { email: 'a@b.c', refunded: true } });
  eq(refunded.valid, false); assert(refunded.error.indexOf('refunded') !== -1);
  eq(license.interpretVerifyResponse({ success: true, purchase: { chargebacked: true } }).valid, false);
  eq(license.interpretVerifyResponse({ success: true, purchase: { disputed: true } }).valid, false);
  eq(license.interpretVerifyResponse({}).valid, false);
});
test('license.isCacheFresh', function () {
  var now = new Date('2026-12-20T00:00:00Z');
  eq(license.isCacheFresh({ key: 'k', checkedAt: '2026-12-19T00:00:00Z' }, now), true);
  eq(license.isCacheFresh({ key: 'k', checkedAt: '2026-12-01T00:00:00Z' }, now), false);
  eq(license.isCacheFresh({ key: '', checkedAt: '2026-12-19T00:00:00Z' }, now), false);
  eq(license.isCacheFresh(null, now), false);
  eq(license.isCacheFresh({ key: 'k', checkedAt: '2026-12-20T00:30:00Z' }, now), true);
  eq(license.isCacheFresh({ key: 'k', checkedAt: '2026-12-20T02:00:00Z' }, now), false);
});

// ---------------------------------------------- cloud (Creative Archive) --
test('cloud.normalizeConfig defaults + https guard', function () {
  var c = cloud.normalizeConfig(null);
  eq(c.baseUrl, 'https://creative-archive.my99lover.workers.dev');
  eq(c.boardToken, ''); eq(cloud.isConnected(c), false);
  var c2 = cloud.normalizeConfig({ baseUrl: 'http://evil.example', boardToken: '  ca_abc123  ', licenseKey: ' LIC-1 ' });
  eq(c2.baseUrl, 'https://creative-archive.my99lover.workers.dev');
  eq(c2.boardToken, 'ca_abc123'); eq(c2.licenseKey, 'LIC-1'); eq(cloud.isConnected(c2), true);
  eq(cloud.normalizeConfig({ baseUrl: 'https://creative-archive.my99lover.workers.dev///' }).baseUrl, 'https://creative-archive.my99lover.workers.dev');
});
test('cloud.mapVideoToItem maps TubeRadar video to canonical YouTube item', function () {
  var v = {
    videoId: 'zFcsXAEfKTE', title: 'AI Agent Audit Process', channelName: 'Kallaway', channelId: 'UC123',
    url: 'https://www.youtube.com/shorts/zFcsXAEfKTE', isShort: true, views: 929447, multiplier: 92.94, tier: 'viral',
    ageDays: 515, durationText: '', baselineMedian: 10000, viewsPerSub: 22.95, publishedText: '2025-07-22', viewsText: '929.4K views', badgeText: '👑 10x+ Viral'
  };
  var it = cloud.mapVideoToItem(v);
  eq(it.platform, 'youtube'); eq(it.externalId, 'zFcsXAEfKTE'); eq(it.title, 'AI Agent Audit Process'); eq(it.advertiser, 'Kallaway');
  eq(it.url, v.url); eq(it.thumbnailUrl, 'https://i.ytimg.com/vi/zFcsXAEfKTE/hqdefault.jpg');
  eq(it.views, 929447); eq(it.multiplier, 92.94); eq(it.daysRunning, null);
  assert(it.tags.indexOf('youtube') !== -1); assert(it.tags.indexOf('shorts') !== -1); assert(it.tags.indexOf('10x-outlier') !== -1); assert(it.tags.indexOf('ch-kallaway') !== -1);
  eq(it.metrics.ageDays, 515); eq(it.metrics.isShort, true); eq(it.metrics.channelId, 'UC123'); eq(it.metrics.baselineMedian, 10000);
});
test('cloud.mapVideoToItem handles long-form tier fallback, missing id, chunking', function () {
  var it = cloud.mapVideoToItem({ videoId: 'abc', title: 'T', channelName: 'C', multiplier: 4.5, tier: 'outlier', isShort: false });
  assert(it.tags.indexOf('longform') !== -1); assert(it.tags.indexOf('3x-outlier') !== -1);
  eq(it.url, 'https://www.youtube.com/watch?v=abc');
  var t2 = cloud.mapVideoToItem({ videoId: 'v2', tier: 'viral' });
  assert(t2.tags.indexOf('10x-outlier') !== -1); eq(t2.multiplier, null);
  eq(cloud.mapVideosToItems([{ videoId: '1' }, { title: 'skip' }, null]).length, 1);
  eq(cloud.chunkItems([1,2,3,4,5], 2).length, 3);
  eq(cloud.chunkItems([], 50).length, 0);
});
test('cloud.buildSaveRequest adds board token + optional license header', function () {
  var req = cloud.buildSaveRequest({ boardToken: 'ca_tok', licenseKey: 'LIC-9' }, [{ platform: 'youtube', externalId: 'zFcsXAEfKTE' }]);
  eq(req.method, 'POST'); eq(req.url, 'https://creative-archive.my99lover.workers.dev/api/archive/items');
  eq(req.headers['x-board-token'], 'ca_tok'); eq(req.headers['x-license-key'], 'LIC-9');
  var body = JSON.parse(req.body);
  eq(body.item.platform, 'youtube'); eq(body.item.externalId, 'zFcsXAEfKTE');
  var req2 = cloud.buildSaveRequest({ boardToken: 'ca_tok' }, [{ id: 1 }, { id: 2 }]);
  eq(req2.headers['x-license-key'], undefined);
  eq(JSON.parse(req2.body).items.length, 2);
});
test('cloud.buildCreateBoardRequest', function () {
  var req = cloud.buildCreateBoardRequest({ licenseKey: 'K' }, 'Tube Board', 'client_1');
  eq(req.method, 'POST'); eq(req.url, 'https://creative-archive.my99lover.workers.dev/api/boards');
  var b = JSON.parse(req.body);
  eq(b.name, 'Tube Board'); eq(b.clientId, 'client_1'); eq(b.licenseKey, 'K');
});
test('cloud.interpretSaveResponse ok / FREE_ITEM_LIMIT / invalid token', function () {
  var ok = cloud.interpretSaveResponse(200, { ok: true, saved: [{ id: 'bi_1' }], board: { slug: 'abc', shareUrl: 'https://x/board/abc' } });
  eq(ok.ok, true); eq(ok.savedCount, 1); eq(ok.shareUrl, 'https://x/board/abc');
  var lim = cloud.interpretSaveResponse(402, { ok: false, code: 'FREE_ITEM_LIMIT', error: 'full', upgradeUrl: 'https://g' });
  eq(lim.ok, false); eq(lim.code, 'FREE_ITEM_LIMIT'); eq(lim.upgradeUrl, 'https://g');
  var bad = cloud.interpretSaveResponse(401, { ok: false, code: 'INVALID_TOKEN', error: 'bad token' });
  eq(bad.ok, false); eq(bad.error, 'bad token');
  var net = cloud.interpretSaveResponse(0, { ok: false, error: 'Network error: x' });
  eq(net.ok, false); eq(net.error, 'Network error: x');
});
test('cloud.buildBoardStatusRequest requires slug', function () {
  eq(cloud.buildBoardStatusRequest({ boardToken: 't' }), null);
  var req = cloud.buildBoardStatusRequest({ boardSlug: 'abc123' });
  eq(req.method, 'GET'); eq(req.url, 'https://creative-archive.my99lover.workers.dev/api/boards/abc123');
});
test('cloud.makeClientId format', function () {
  var id = cloud.makeClientId();
  assert(id.indexOf('client_') === 0);
  assert(id.length > 20);
});

// --------------------------------------------------------------- summary ---
console.log('\nExtension unit tests: ' + passed + ' passed, ' + failed.length + ' failed');
if (failed.length) {
  for (var i = 0; i < failed.length; i++) {
    console.error('\n✗ ' + failed[i].name + '\n' + failed[i].error);
  }
  process.exit(1);
}
