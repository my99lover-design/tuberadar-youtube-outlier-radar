/* TubeRadar — lib/views.js
 * Parsing of YouTube view-count / subscriber / upload-age text in every locale
 * YouTube shows to us (English, Korean, Japanese, Chinese + compact K/M/B).
 * Classic script (no imports). Attaches to globalThis.TubeRadar.views.
 * Also loadable from Node tests with require().
 */
(function (root) {
  'use strict';
  var TubeRadar = (root.TubeRadar = root.TubeRadar || {});

  var DAY_MS = 86400000;

  // Longest Korean/Japanese/Chinese units first so "천만" wins over "천" and "만".
  var UNITS = [
    ['천만', 1e7], ['백만', 1e6],
    ['trillion', 1e12], ['billion', 1e9], ['million', 1e6], ['thousand', 1e3],
    ['만', 1e4], ['万', 1e4], ['억', 1e8], ['億', 1e8], ['亿', 1e8],
    ['천', 1e3], ['千', 1e3],
    ['k', 1e3], ['m', 1e6], ['b', 1e9], ['t', 1e12]
  ];

  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  function formatDate(date) {
    if (!(date instanceof Date) || isNaN(date.getTime())) return null;
    return date.getUTCFullYear() + '-' + pad2(date.getUTCMonth() + 1) + '-' + pad2(date.getUTCDate());
  }

  function toNumber(token) {
    if (token === null || token === undefined) return null;
    var s = String(token).replace(/\u00a0/g, ' ').replace(/,/g, '').replace(/\s+/g, '');
    // Korean/Japanese/Chinese may use "1.2万" or "1万2천" (rare) — handle the simple form.
    var n = parseFloat(s);
    return isFinite(n) ? n : null;
  }

  var AGO_ONLY_RE = /^\s*(?:streamed\s+|premiered\s+)?(?:\d+|a|an|one)\s*(?:s|m|h|d|w|y|mo|sec|min|hr|second|minute|hour|day|week|month|year)s?\s*ago\s*$/i;
  var AGO_ONLY_KO_RE = /^\s*(?:\d+|방금|어제)\s*(?:초|분|시간|일|주|개월|달|년)?\s*전\s*$/;
  var DURATION_RE = /^\s*\d{1,2}:\d{2}(?::\d{2})?\s*$/;

  /**
   * Parse a view-count string into an integer.
   *   "1.2K views"        → 1200        "3.4M views"     → 3400000
   *   "51 million views"  → 51000000    "1,234 views"    → 1234
   *   "조회수 1.2만회"     → 12000       "1.2만"          → 12000
   *   "51M"               → 51000000    "No views"       → 0
   * Returns null when the text is not a view count (ages, durations, gibberish).
   */
  function parseViews(input) {
    if (typeof input === 'number') return isFinite(input) ? Math.max(0, Math.round(input)) : null;
    if (input === null || input === undefined) return null;

    var raw = String(input).replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
    if (!raw) return null;

    // A subscriber count is not a view count — reject it explicitly.
    if (/(?:subscribers?|구독자|チャンネル登録者数|位订阅者|訂閱者)/i.test(raw)) return null;
    // Never mistake "2d ago" / "3일 전" / "23:06" for a view count.
    if (AGO_ONLY_RE.test(raw) || AGO_ONLY_KO_RE.test(raw) || DURATION_RE.test(raw)) return null;
    if (/^(?:no views?|조회수 없음|0 views?|0회|0 回視聴)$/i.test(raw)) return 0;

    // Strip leading view labels and trailing view words.
    var cleaned = raw
      .replace(/^(?:조회수|視聴回数|再生回数|回視聴|次观看|观看次数)\s*[:：]?\s*/i, '')
      .replace(/\s*(?:views?|view|회|회\s*조회|回視聴|次观看)\s*$/i, '')
      .replace(/^[~≈]\s*/, '')
      .trim();
    if (!cleaned) return null;

    // Spelled-out multipliers: "51 million", "1.2 billion".
    var spelled = cleaned.match(/^([\d.,]+)\s*(trillion|billion|million|thousand)\b/i);
    if (spelled) {
      var base = toNumber(spelled[1]);
      if (base === null) return null;
      var mult = 1;
      var w = spelled[2].toLowerCase();
      if (w === 'thousand') mult = 1e3;
      else if (w === 'million') mult = 1e6;
      else if (w === 'billion') mult = 1e9;
      else if (w === 'trillion') mult = 1e12;
      return Math.round(base * mult);
    }

    // Compact suffix: "1.2K", "3.4M", "1.2만", "1.2천만", "51万".
    // Korean/Japanese/Chinese units.
    var cjk = cleaned.match(/^([\d.,]+)\s*(천만|백만|억|億|亿|만|万|천|千)/);
    if (cjk) {
      var cb = toNumber(cjk[1]);
      if (cb === null) return null;
      var cu = 1;
      for (var i = 0; i < UNITS.length; i++) {
        if (UNITS[i][0] === cjk[2]) { cu = UNITS[i][1]; break; }
      }
      return Math.round(cb * cu);
    }

    // Latin single-letter suffix only when it stands alone at the end (not "months").
    var lat = cleaned.match(/^([\d.,]+)\s*([KMBT])(?:\s|$)/i);
    if (lat) {
      var lb = toNumber(lat[1]);
      if (lb === null) return null;
      var lw = lat[2].toUpperCase();
      var lm = lw === 'K' ? 1e3 : lw === 'M' ? 1e6 : lw === 'B' ? 1e9 : 1e12;
      return Math.round(lb * lm);
    }

    // Plain integer: "1,234" / "1848083336".
    var plain = cleaned.match(/^([\d,]+)$/);
    if (plain) {
      var n = toNumber(plain[1]);
      return n === null ? null : Math.round(n);
    }
    return null;
  }

  /**
   * Scan a blob of card text (lines or "views • 2d ago" segments) and return
   * the first plausible view count. Returns null when none is present.
   */
  function extractViewsFromText(text) {
    var src = String(text || '');
    if (!src) return null;

    // Split on newlines and the "•" / "·" / "|" separators YouTube uses.
    var segments = src.split(/[\n\r]+|\s*[•·|]\s*/);
    var kw = /(?:views?|view|조회|回視聴|次观看|觀看|观看|회\b)/i;

    // Pass 1: segments that carry a view keyword and are not ages/durations.
    for (var i = 0; i < segments.length; i++) {
      var seg = segments[i].replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
      if (!seg) continue;
      if (AGO_ONLY_RE.test(seg) || AGO_ONLY_KO_RE.test(seg) || DURATION_RE.test(seg)) continue;
      if (!kw.test(seg)) continue;
      // A segment like "1.2M views • 2 days ago" may still carry the age; trim it.
      var withoutAge = seg.replace(/(?:streamed\s+|premiered\s+)?[^•·|]*ago\b.*$/i, '').trim();
      var v = parseViews(withoutAge);
      if (v !== null) return v;
      v = parseViews(seg);
      if (v !== null) return v;
    }

    // Pass 2: compact suffixed numbers ("51M", "1.2만") without a keyword.
    for (var j = 0; j < segments.length; j++) {
      var s2 = segments[j].replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
      if (!s2) continue;
      if (AGO_ONLY_RE.test(s2) || AGO_ONLY_KO_RE.test(s2) || DURATION_RE.test(s2)) continue;
      if (/ago\s*$/i.test(s2) || /전\s*$/.test(s2)) continue;
      if (!/^[\d.,]+\s*(?:천만|백만|억|億|亿|만|万|천|千|[KMBT])(?:\s*[회명]?)?$/i.test(s2)) continue;
      var v2 = parseViews(s2);
      if (v2 !== null) return v2;
    }
    return null;
  }

  /** Parse "531M subscribers" / "구독자 53.1만명" / "1.2万位订阅者". */
  function parseSubscribers(input) {
    if (typeof input === 'number') return isFinite(input) ? Math.max(0, Math.round(input)) : null;
    var raw = String(input === null || input === undefined ? '' : input).replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
    if (!raw) return null;
    var cleaned = raw
      .replace(/[\d.,]+\s*(?:K|M|B|천|만|억|천만|백만|万|億|亿)?\s*(?:subscribers?|구독자|チャンネル登録者数|登録者|位订阅者|訂閱者|人)\s*/gi, function (m) {
        // Keep the number part, drop the word.
        return m.replace(/(?:subscribers?|구독자|チャンネル登録者数|登録者|位订阅者|訂閱者|人)\s*/gi, ' ');
      })
      .replace(/(?:subscribers?|구독자|チャンネル登録者数|登録者|位订阅者|訂閱者)/gi, ' ')
      .trim();
    // "531 million subscribers" → "531 million"
    cleaned = cleaned.replace(/\s+/g, ' ').replace(/^[^0-9]*/, '').trim();
    return parseViews(cleaned);
  }

  var UNIT_DAYS = {
    s: 0, sec: 0, second: 0, seconds: 0, m: 0, min: 0, minute: 0, minutes: 0, h: 0, hr: 0, hour: 0, hours: 0,
    d: 1, day: 1, days: 1, w: 7, week: 7, weeks: 7, mo: 30, month: 30, months: 30, y: 365, year: 365, years: 365,
    '초': 0, '분': 0, '시간': 0, '일': 1, '주': 7, '개월': 30, '달': 30, '년': 365,
    '秒': 0, '分鐘': 0, '分钟': 0, '小時': 0, '小时': 0, '天': 1, '日': 1, '週': 7, '周': 7, '週間': 7, 'か月': 30, 'ヶ月': 30, 'カ月': 30, '个月': 30, '年': 365
  };

  /**
   * Parse an upload-age string or an ISO date into { ok, days, date, iso, raw }.
   *   "2d ago" → 2   "3 days ago" → 3   "3일 전" → 3   "1 month ago" → 30
   *   ISO "2026-12-17T17:00:02+00:00" → whole days since then (clamped at 0).
   */
  function parseAgo(input, now) {
    var ref = now instanceof Date ? now : (now ? new Date(now) : new Date());
    var raw = String(input === null || input === undefined ? '' : input).replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
    if (!raw) return { ok: false, days: null, date: null, iso: null, raw: raw, reason: 'empty' };

    if (/^(?:just now|now|today|방금(?:\s*전)?|지금|剛剛|刚刚|たった今)$/i.test(raw)) {
      return { ok: true, days: 0, date: ref, iso: formatDate(ref), raw: raw, reason: null };
    }
    if (/^(?:yesterday|어제|昨日|昨天)$/i.test(raw)) {
      var y = new Date(ref.getTime() - DAY_MS);
      return { ok: true, days: 1, date: y, iso: formatDate(y), raw: raw, reason: null };
    }

    // ISO-ish absolute date: 2026-12-17T17:00:02+00:00 or 2026-12-17.
    var iso = raw.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T\s](\d{2}):(\d{2})(?::(\d{2}))?(?:Z|[+-]\d{2}:?\d{2})?)?/);
    if (iso) {
      var dt = new Date(raw);
      if (!isNaN(dt.getTime())) {
        var dIso = Math.max(0, Math.floor((ref.getTime() - dt.getTime()) / DAY_MS));
        return { ok: true, days: dIso, date: dt, iso: formatDate(dt), raw: raw, reason: null };
      }
    }
    // 2026년 12월 17일
    var koDate = raw.match(/(\d{4})\s*년\s*(\d{1,2})\s*월\s*(\d{1,2})\s*일/);
    if (koDate) {
      var kd = new Date(Date.UTC(+koDate[1], +koDate[2] - 1, +koDate[3]));
      var kdDays = Math.max(0, Math.floor((Date.UTC(ref.getUTCFullYear(), ref.getUTCMonth(), ref.getUTCDate()) - Date.UTC(+koDate[1], +koDate[2] - 1, +koDate[3])) / DAY_MS));
      return { ok: true, days: kdDays, date: kd, iso: formatDate(kd), raw: raw, reason: null };
    }

    var m;

    // English relative: "2 days ago", "Streamed 3 hours ago", "a day ago".
    m = raw.match(/(?:streamed\s+|premiered\s+|started\s+streaming\s+)?(\d+|a|an|one)\s+([a-z]+)\s+ago\b/i);
    if (m) {
      var enUnit = m[2].toLowerCase();
      var enNum = /^(a|an|one)$/i.test(m[1]) ? 1 : parseInt(m[1], 10);
      if (Object.prototype.hasOwnProperty.call(UNIT_DAYS, enUnit)) {
        var enDays = enNum * UNIT_DAYS[enUnit];
        return { ok: true, days: enDays, date: new Date(ref.getTime() - enDays * DAY_MS), iso: formatDate(new Date(ref.getTime() - enDays * DAY_MS)), raw: raw, reason: null };
      }
    }
    // Compact English: "2d ago", "3h ago", "1mo ago".
    m = raw.match(/^(\d+)\s*(mo|s|m|h|d|w|y)\s+ago$/i);
    if (m) {
      var cUnit = m[2].toLowerCase();
      var cDays = parseInt(m[1], 10) * (UNIT_DAYS[cUnit] || 0);
      return { ok: true, days: cDays, date: new Date(ref.getTime() - cDays * DAY_MS), iso: formatDate(new Date(ref.getTime() - cDays * DAY_MS)), raw: raw, reason: null };
    }

    // Korean: "3일 전", "2주 전", "1개월 전", "3시간 전".
    m = raw.match(/(\d+)\s*(초|분|시간|일|주|개월|달|년)\s*전/);
    if (m) {
      var koUnit = m[2];
      var koDays = parseInt(m[1], 10) * (UNIT_DAYS[koUnit] || 0);
      return { ok: true, days: koDays, date: new Date(ref.getTime() - koDays * DAY_MS), iso: formatDate(new Date(ref.getTime() - koDays * DAY_MS)), raw: raw, reason: null };
    }

    // Japanese: "3日前", "2週間前", "1か月前", "2年前".
    m = raw.match(/(\d+)\s*(秒|分|時間|日|週間|週|か月|ヶ月|カ月|年)\s*前/);
    if (m) {
      var jaUnit = m[2];
      var jaDays = parseInt(m[1], 10) * (UNIT_DAYS[jaUnit] || 0);
      return { ok: true, days: jaDays, date: new Date(ref.getTime() - jaDays * DAY_MS), iso: formatDate(new Date(ref.getTime() - jaDays * DAY_MS)), raw: raw, reason: null };
    }

    // Chinese: "3天前", "2个月前", "1年前".
    m = raw.match(/(\d+)\s*(秒|分钟|分鐘|小时|小時|天|周|週|个月|個月|年)\s*前/);
    if (m) {
      var zhUnit = m[2];
      var zhDays = parseInt(m[1], 10) * (UNIT_DAYS[zhUnit] || 0);
      return { ok: true, days: zhDays, date: new Date(ref.getTime() - zhDays * DAY_MS), iso: formatDate(new Date(ref.getTime() - zhDays * DAY_MS)), raw: raw, reason: null };
    }

    return { ok: false, days: null, date: null, iso: null, raw: raw, reason: 'unrecognized' };
  }

  /** "3d ago" (en) / "3일 전" (ko). */
  function formatAge(days, lang) {
    if (days === null || days === undefined || isNaN(days)) return '';
    var d = Math.max(0, Math.round(days));
    var ko = String(lang || '').toLowerCase().indexOf('ko') === 0;
    if (d === 0) return ko ? '오늘' : 'today';
    if (ko) return d + '일 전';
    if (d < 30) return d + 'd ago';
    if (d < 365) return Math.round(d / 30) + 'mo ago';
    return (Math.round((d / 365) * 10) / 10) + 'y ago';
  }

  /** 1234 → "1.2K", 3400000 → "3.4M". */
  function formatCompact(n) {
    var v = Number(n);
    if (!isFinite(v)) return '';
    var abs = Math.abs(v);
    if (abs >= 1e12) return trimNum(v / 1e12) + 'T';
    if (abs >= 1e9) return trimNum(v / 1e9) + 'B';
    if (abs >= 1e6) return trimNum(v / 1e6) + 'M';
    if (abs >= 1e3) return trimNum(v / 1e3) + 'K';
    return String(Math.round(v));
  }
  function trimNum(v) {
    var r = Math.round(v * 10) / 10;
    return (r % 1 === 0) ? String(r) : r.toFixed(1);
  }

  TubeRadar.views = {
    DAY_MS: DAY_MS,
    parseViews: parseViews,
    extractViewsFromText: extractViewsFromText,
    parseSubscribers: parseSubscribers,
    parseAgo: parseAgo,
    formatAge: formatAge,
    formatCompact: formatCompact,
    formatDate: formatDate
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
