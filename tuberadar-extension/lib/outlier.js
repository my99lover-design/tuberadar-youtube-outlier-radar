/* TubeRadar — lib/outlier.js
 * Outlier math for YouTube videos: channel baseline (median / mean views),
 * multiplier, tier badges, recency-weighted Outlier score, filters and sorts.
 *
 *   baseline  = median of the channel's recent videos' view counts
 *   multiplier = video.views / baseline
 *   tier       = viral  (>= 10x)  →  "👑 10x+ Viral"
 *                outlier (>= 3x)  →  "🔥 4.2x Avg"
 *                normal  (< 3x)   →  "0.8x Avg"
 *   score      = multiplier × recencyBoost,  boost = 1 + 0.5·e^(−ageDays/14)
 */
(function (root) {
  'use strict';
  var TubeRadar = (root.TubeRadar = root.TubeRadar || {});
  var viewsLib = TubeRadar.views || (typeof require === 'function' ? require('./views.js') && root.TubeRadar.views : null);

  var THRESHOLDS = { outlier: 3, strong: 5, viral: 10 };
  var MIN_BASELINE_VIDEOS = 3;

  function validViews(v) {
    return typeof v === 'number' && isFinite(v) && v >= 0;
  }

  function median(nums) {
    var list = (Array.isArray(nums) ? nums : []).filter(function (n) { return typeof n === 'number' && isFinite(n); }).slice().sort(function (a, b) { return a - b; });
    if (!list.length) return null;
    var mid = Math.floor(list.length / 2);
    if (list.length % 2 === 1) return list[mid];
    return (list[mid - 1] + list[mid]) / 2;
  }

  function mean(nums) {
    var list = (Array.isArray(nums) ? nums : []).filter(function (n) { return typeof n === 'number' && isFinite(n); });
    if (!list.length) return null;
    var sum = 0;
    for (var i = 0; i < list.length; i++) sum += list[i];
    return sum / list.length;
  }

  /**
   * Baseline from a channel's recent videos. Uses only videos with a known,
   * positive view count. reliable = enough videos to trust the median (>=3).
   */
  function computeBaseline(videos) {
    var list = Array.isArray(videos) ? videos : [];
    var nums = [];
    for (var i = 0; i < list.length; i++) {
      var v = list[i];
      if (v && validViews(v.views) && v.views > 0) nums.push(v.views);
    }
    return {
      count: nums.length,
      median: median(nums),
      mean: mean(nums),
      reliable: nums.length >= MIN_BASELINE_VIDEOS
    };
  }

  function multiplierFor(views, baseline) {
    if (!validViews(views) || !baseline || !baseline.median || baseline.median <= 0) return null;
    if (!baseline.reliable) return null;
    return views / baseline.median;
  }

  function formatMultiplier(m) {
    if (m === null || m === undefined || !isFinite(m)) return '';
    if (m >= 100) return String(Math.round(m));
    if (m >= 10) return String(Math.round(m * 10) / 10);
    return m.toFixed(1);
  }

  function classify(multiplier) {
    if (multiplier === null || multiplier === undefined || !isFinite(multiplier)) {
      return { tier: 'unknown', emoji: '', label: 'No baseline', badgeText: '—', isOutlier: false, multiplier: null };
    }
    var m = multiplier;
    var x = formatMultiplier(m);
    if (m >= THRESHOLDS.viral) {
      return { tier: 'viral', emoji: '👑', label: 'Viral', badgeText: '👑 10x+ Viral', isOutlier: true, multiplier: m };
    }
    if (m >= THRESHOLDS.outlier) {
      return { tier: 'outlier', emoji: '🔥', label: 'Outlier', badgeText: '🔥 ' + x + 'x Avg', isOutlier: true, multiplier: m };
    }
    return { tier: 'normal', emoji: '', label: 'Normal', badgeText: x + 'x Avg', isOutlier: false, multiplier: m };
  }

  /** Recency-weighted score used for "sort by Outlier score". */
  function scoreFor(multiplier, ageDays) {
    if (multiplier === null || multiplier === undefined || !isFinite(multiplier)) return null;
    var boost = 1;
    if (typeof ageDays === 'number' && isFinite(ageDays) && ageDays >= 0) {
      boost = 1 + 0.5 * Math.exp(-ageDays / 14);
    }
    return multiplier * boost;
  }

  /** Views ÷ subscribers (e.g. 2.1 means the video beat the sub count 2.1×). */
  function viewsPerSub(views, subscribers) {
    if (!validViews(views) || typeof subscribers !== 'number' || !isFinite(subscribers) || subscribers <= 0) return null;
    return views / subscribers;
  }

  function ratioText(ratio) {
    if (ratio === null || ratio === undefined || !isFinite(ratio)) return '';
    if (ratio >= 10) return Math.round(ratio) + 'x subs';
    return (Math.round(ratio * 10) / 10).toFixed(1) + 'x subs';
  }

  /**
   * Enrich a list of videos with baseline, multiplier, tier, score and
   * views-per-subscriber. Mutates nothing; returns new objects.
   */
  function analyzeChannel(videos, options) {
    var opts = options || {};
    var list = Array.isArray(videos) ? videos : [];
    var baseline = opts.baseline || computeBaseline(list);
    var subscribers = typeof opts.subscribers === 'number' ? opts.subscribers : null;
    var out = [];
    var stats = {
      count: list.length,
      baselineCount: baseline.count,
      medianViews: baseline.median,
      meanViews: baseline.mean,
      reliable: baseline.reliable,
      outliers3x: 0, outliers5x: 0, outliers10x: 0,
      topVideoId: null, topMultiplier: null
    };
    for (var i = 0; i < list.length; i++) {
      var src = list[i] || {};
      var views = validViews(src.views) ? src.views : null;
      var mult = multiplierFor(views, baseline);
      var c = classify(mult);
      var ratio = viewsPerSub(views, subscribers);
      var age = typeof src.ageDays === 'number' && isFinite(src.ageDays) ? src.ageDays : null;
      var score = scoreFor(mult, age);
      var item = {};
      for (var k in src) { if (Object.prototype.hasOwnProperty.call(src, k)) item[k] = src[k]; }
      item.views = views;
      item.multiplier = mult === null ? null : Math.round(mult * 100) / 100;
      item.tier = c.tier;
      item.tierLabel = c.label;
      item.badgeText = c.badgeText;
      item.isOutlier = c.isOutlier;
      item.score = score === null ? null : Math.round(score * 100) / 100;
      item.viewsPerSub = ratio === null ? null : Math.round(ratio * 100) / 100;
      item.ratioText = ratioText(ratio);
      item.baselineMedian = baseline.median;
      if (mult !== null) {
        if (mult >= THRESHOLDS.outlier) stats.outliers3x++;
        if (mult >= THRESHOLDS.strong) stats.outliers5x++;
        if (mult >= THRESHOLDS.viral) stats.outliers10x++;
        if (stats.topMultiplier === null || mult > stats.topMultiplier) {
          stats.topMultiplier = Math.round(mult * 100) / 100;
          stats.topVideoId = item.videoId || null;
        }
      }
      out.push(item);
    }
    return { stats: stats, baseline: baseline, videos: out };
  }

  function matchesMin(video, minMultiplier) {
    if (!minMultiplier || minMultiplier <= 0) return true;
    if (video.multiplier === null || video.multiplier === undefined) return false;
    return video.multiplier >= minMultiplier;
  }

  function matchesFormat(video, format) {
    if (!format || format === 'all') return true;
    if (format === 'shorts') return !!video.isShort;
    if (format === 'long') return !video.isShort;
    return true;
  }

  /**
   * filterVideos(videos, { minMultiplier: 0|3|5|10, format: 'all'|'shorts'|'long',
   *                        sort: 'score'|'views'|'newest', search: '' })
   */
  function filterVideos(videos, options) {
    var opts = options || {};
    var list = Array.isArray(videos) ? videos : [];
    var indexed = [];
    for (var i = 0; i < list.length; i++) {
      var v = list[i] || {};
      if (!matchesMin(v, opts.minMultiplier)) continue;
      if (!matchesFormat(v, opts.format)) continue;
      if (opts.search) {
        var q = String(opts.search).toLowerCase();
        var hay = String(v.title || '') + ' ' + String(v.channelName || v.channel || '');
        if (hay.toLowerCase().indexOf(q) === -1) continue;
      }
      indexed.push({ v: v, i: i });
    }
    var sort = opts.sort || 'score';
    indexed.sort(function (a, b) {
      if (sort === 'views') {
        var va = typeof a.v.views === 'number' ? a.v.views : -1;
        var vb = typeof b.v.views === 'number' ? b.v.views : -1;
        if (vb !== va) return vb - va;
      } else if (sort === 'newest') {
        var na = typeof a.v.ageDays === 'number' ? a.v.ageDays : 1e9;
        var nb = typeof b.v.ageDays === 'number' ? b.v.ageDays : 1e9;
        if (na !== nb) return na - nb;
      } else {
        var sa = typeof a.v.score === 'number' ? a.v.score : -1;
        var sb = typeof b.v.score === 'number' ? b.v.score : -1;
        if (sb !== sa) return sb - sa;
      }
      return a.i - b.i;
    });
    return indexed.map(function (x) { return x.v; });
  }

  TubeRadar.outlier = {
    THRESHOLDS: THRESHOLDS,
    MIN_BASELINE_VIDEOS: MIN_BASELINE_VIDEOS,
    median: median,
    mean: mean,
    computeBaseline: computeBaseline,
    multiplierFor: multiplierFor,
    formatMultiplier: formatMultiplier,
    classify: classify,
    scoreFor: scoreFor,
    viewsPerSub: viewsPerSub,
    ratioText: ratioText,
    analyzeChannel: analyzeChannel,
    filterVideos: filterVideos
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
