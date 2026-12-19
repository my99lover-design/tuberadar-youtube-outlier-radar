/* futureradar / TubeRadar web Worker — core.js (pure functions, no Cloudflare APIs)
 * YouTube public page / RSS parsing, view + age parsing, outlier math and
 * input classification. Kept dependency-free so Node unit tests can import it.
 */

const DAY_MS = 86400000;
const ID_RE = /^[A-Za-z0-9_-]{11}$/;
const CHANNEL_ID_RE = /^UC[A-Za-z0-9_-]{22}$/;

// ---------------------------------------------------------------- helpers ---
export function decodeEntities(s) {
  return String(s || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => { try { return String.fromCodePoint(parseInt(hex, 16)); } catch { return ''; } })
    .replace(/&#(\d+);/g, (_, num) => { try { return String.fromCodePoint(parseInt(num, 10)); } catch { return ''; } });
}

export function extractJsonAfter(html, marker) {
  const src = String(html || '');
  const i = src.indexOf(marker);
  if (i === -1) return null;
  const start = src.indexOf('{', i + marker.length);
  if (start === -1) return null;
  let depth = 0, inStr = false, esc = false;
  for (let p = start; p < src.length; p++) {
    const c = src.charAt(p);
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
        try { return JSON.parse(src.slice(start, p + 1)); } catch { return null; }
      }
    }
  }
  return null;
}

// ------------------------------------------------------------ view counts ---
function toNumber(token) {
  if (token === null || token === undefined) return null;
  const s = String(token).replace(/\u00a0/g, ' ').replace(/,/g, '').replace(/\s+/g, '');
  const n = parseFloat(s);
  return isFinite(n) ? n : null;
}

const AGO_ONLY_RE = /^\s*(?:streamed\s+|premiered\s+)?(?:\d+|a|an|one)\s*(?:s|m|h|d|w|y|mo|sec|min|hr|second|minute|hour|day|week|month|year)s?\s*ago\s*$/i;
const AGO_ONLY_KO_RE = /^\s*(?:\d+|방금|어제)\s*(?:초|분|시간|일|주|개월|달|년)?\s*전\s*$/;
const DURATION_RE = /^\s*\d{1,2}:\d{2}(?::\d{2})?\s*$/;

export function parseViews(input) {
  if (typeof input === 'number') return isFinite(input) ? Math.max(0, Math.round(input)) : null;
  if (input === null || input === undefined) return null;
  let raw = String(input).replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
  if (!raw) return null;
  if (/(?:subscribers?|구독자|チャンネル登録者数|位订阅者|訂閱者)/i.test(raw)) return null;
  if (AGO_ONLY_RE.test(raw) || AGO_ONLY_KO_RE.test(raw) || DURATION_RE.test(raw)) return null;
  if (/^(?:no views?|조회수 없음|0 views?|0회|0 回視聴)$/i.test(raw)) return 0;

  const cleaned = raw
    .replace(/^(?:조회수|視聴回数|再生回数|回視聴|次观看|观看次数)\s*[:：]?\s*/i, '')
    .replace(/\s*(?:views?|view|회|회\s*조회|回視聴|次观看)\s*$/i, '')
    .replace(/^[~≈]\s*/, '')
    .trim();
  if (!cleaned) return null;

  const spelled = cleaned.match(/^([\d.,]+)\s*(trillion|billion|million|thousand)\b/i);
  if (spelled) {
    const base = toNumber(spelled[1]);
    if (base === null) return null;
    const w = spelled[2].toLowerCase();
    const mult = w === 'thousand' ? 1e3 : w === 'million' ? 1e6 : w === 'billion' ? 1e9 : 1e12;
    return Math.round(base * mult);
  }
  const cjk = cleaned.match(/^([\d.,]+)\s*(천만|백만|억|億|亿|만|万|천|千)/);
  if (cjk) {
    const cb = toNumber(cjk[1]);
    if (cb === null) return null;
    const units = { '천만': 1e7, '백만': 1e6, '억': 1e8, '億': 1e8, '亿': 1e8, '만': 1e4, '万': 1e4, '천': 1e3, '千': 1e3 };
    return Math.round(cb * units[cjk[2]]);
  }
  const lat = cleaned.match(/^([\d.,]+)\s*([KMBT])(?:\s|$)/i);
  if (lat) {
    const lb = toNumber(lat[1]);
    if (lb === null) return null;
    const lw = lat[2].toUpperCase();
    const lm = lw === 'K' ? 1e3 : lw === 'M' ? 1e6 : lw === 'B' ? 1e9 : 1e12;
    return Math.round(lb * lm);
  }
  const plain = cleaned.match(/^([\d,]+)$/);
  if (plain) {
    const n = toNumber(plain[1]);
    return n === null ? null : Math.round(n);
  }
  return null;
}

export function parseSubscribers(input) {
  if (typeof input === 'number') return isFinite(input) ? Math.max(0, Math.round(input)) : null;
  let raw = String(input === null || input === undefined ? '' : input).replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
  if (!raw) return null;
  let cleaned = raw
    .replace(/[\d.,]+\s*(?:K|M|B|천|만|억|천만|백만|万|億|亿)?\s*(?:subscribers?|구독자|チャンネル登録者数|登録者|位订阅者|訂閱者|人)\s*/gi, (m) => m.replace(/(?:subscribers?|구독자|チャンネル登録者数|登録者|位订阅者|訂閱者|人)\s*/gi, ' '))
    .replace(/(?:subscribers?|구독자|チャンネル登録者数|登録者|位订阅者|訂閱者)/gi, ' ')
    .trim();
  cleaned = cleaned.replace(/\s+/g, ' ').replace(/^[^0-9]*/, '').trim();
  return parseViews(cleaned);
}

const UNIT_DAYS = {
  s: 0, sec: 0, second: 0, seconds: 0, m: 0, min: 0, minute: 0, minutes: 0, h: 0, hr: 0, hour: 0, hours: 0,
  d: 1, day: 1, days: 1, w: 7, week: 7, weeks: 7, mo: 30, month: 30, months: 30, y: 365, year: 365, years: 365,
  '초': 0, '분': 0, '시간': 0, '일': 1, '주': 7, '개월': 30, '달': 30, '년': 365,
  '秒': 0, '分鐘': 0, '分钟': 0, '小時': 0, '小时': 0, '天': 1, '日': 1, '週': 7, '周': 7, '週間': 7, 'か月': 30, 'ヶ月': 30, 'カ月': 30, '个月': 30, '年': 365
};

export function formatDate(date) {
  if (!(date instanceof Date) || isNaN(date.getTime())) return null;
  const p = (n) => (n < 10 ? '0' : '') + n;
  return date.getUTCFullYear() + '-' + p(date.getUTCMonth() + 1) + '-' + p(date.getUTCDate());
}

export function parseAgo(input, now) {
  const ref = now instanceof Date ? now : (now ? new Date(now) : new Date());
  let raw = String(input === null || input === undefined ? '' : input).replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
  if (!raw) return { ok: false, days: null, date: null, iso: null, raw, reason: 'empty' };
  if (/^(?:just now|now|today|방금(?:\s*전)?|지금|剛剛|刚刚|たった今)$/i.test(raw)) return { ok: true, days: 0, date: ref, iso: formatDate(ref), raw, reason: null };
  if (/^(?:yesterday|어제|昨日|昨天)$/i.test(raw)) { const y = new Date(ref.getTime() - DAY_MS); return { ok: true, days: 1, date: y, iso: formatDate(y), raw, reason: null }; }

  const iso = raw.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T\s](\d{2}):(\d{2})(?::(\d{2}))?(?:Z|[+-]\d{2}:?\d{2})?)?/);
  if (iso) {
    const dt = new Date(raw);
    if (!isNaN(dt.getTime())) {
      const days = Math.max(0, Math.floor((ref.getTime() - dt.getTime()) / DAY_MS));
      return { ok: true, days, date: dt, iso: formatDate(dt), raw, reason: null };
    }
  }
  const koDate = raw.match(/(\d{4})\s*년\s*(\d{1,2})\s*월\s*(\d{1,2})\s*일/);
  if (koDate) {
    const kd = new Date(Date.UTC(+koDate[1], +koDate[2] - 1, +koDate[3]));
    const days = Math.max(0, Math.floor((Date.UTC(ref.getUTCFullYear(), ref.getUTCMonth(), ref.getUTCDate()) - Date.UTC(+koDate[1], +koDate[2] - 1, +koDate[3])) / DAY_MS));
    return { ok: true, days, date: kd, iso: formatDate(kd), raw, reason: null };
  }

  let m = raw.match(/(?:streamed\s+|premiered\s+|started\s+streaming\s+)?(\d+|a|an|one)\s+([a-z]+)\s+ago\b/i);
  if (m) {
    const unit = m[2].toLowerCase();
    const num = /^(a|an|one)$/i.test(m[1]) ? 1 : parseInt(m[1], 10);
    if (Object.prototype.hasOwnProperty.call(UNIT_DAYS, unit)) {
      const days = num * UNIT_DAYS[unit];
      const d = new Date(ref.getTime() - days * DAY_MS);
      return { ok: true, days, date: d, iso: formatDate(d), raw, reason: null };
    }
  }
  m = raw.match(/^(\d+)\s*(mo|s|m|h|d|w|y)\s+ago$/i);
  if (m) {
    const days = parseInt(m[1], 10) * (UNIT_DAYS[m[2].toLowerCase()] || 0);
    const d = new Date(ref.getTime() - days * DAY_MS);
    return { ok: true, days, date: d, iso: formatDate(d), raw, reason: null };
  }
  m = raw.match(/(\d+)\s*(초|분|시간|일|주|개월|달|년)\s*전/);
  if (m) {
    const days = parseInt(m[1], 10) * (UNIT_DAYS[m[2]] || 0);
    const d = new Date(ref.getTime() - days * DAY_MS);
    return { ok: true, days, date: d, iso: formatDate(d), raw, reason: null };
  }
  m = raw.match(/(\d+)\s*(秒|分|時間|日|週間|週|か月|ヶ月|カ月|年)\s*前/);
  if (m) {
    const days = parseInt(m[1], 10) * (UNIT_DAYS[m[2]] || 0);
    const d = new Date(ref.getTime() - days * DAY_MS);
    return { ok: true, days, date: d, iso: formatDate(d), raw, reason: null };
  }
  m = raw.match(/(\d+)\s*(秒|分钟|分鐘|小时|小時|天|周|週|个月|個月|年)\s*前/);
  if (m) {
    const days = parseInt(m[1], 10) * (UNIT_DAYS[m[2]] || 0);
    const d = new Date(ref.getTime() - days * DAY_MS);
    return { ok: true, days, date: d, iso: formatDate(d), raw, reason: null };
  }
  return { ok: false, days: null, date: null, iso: null, raw, reason: 'unrecognized' };
}

export function formatCompact(n) {
  const v = Number(n);
  if (!isFinite(v)) return '';
  const abs = Math.abs(v);
  const trim = (x) => { const r = Math.round(x * 10) / 10; return (r % 1 === 0) ? String(r) : r.toFixed(1); };
  if (abs >= 1e12) return trim(v / 1e12) + 'T';
  if (abs >= 1e9) return trim(v / 1e9) + 'B';
  if (abs >= 1e6) return trim(v / 1e6) + 'M';
  if (abs >= 1e3) return trim(v / 1e3) + 'K';
  return String(Math.round(v));
}

export function formatAge(days, lang) {
  if (days === null || days === undefined || isNaN(days)) return '';
  const d = Math.max(0, Math.round(days));
  const ko = String(lang || '').toLowerCase().indexOf('ko') === 0;
  if (d === 0) return ko ? '오늘' : 'today';
  if (ko) return d + '일 전';
  if (d < 30) return d + 'd ago';
  if (d < 365) return Math.round(d / 30) + 'mo ago';
  return (Math.round((d / 365) * 10) / 10) + 'y ago';
}

// --------------------------------------------------------- outlier math -----
export function median(nums) {
  const list = (Array.isArray(nums) ? nums : []).filter((n) => typeof n === 'number' && isFinite(n)).slice().sort((a, b) => a - b);
  if (!list.length) return null;
  const mid = Math.floor(list.length / 2);
  return list.length % 2 === 1 ? list[mid] : (list[mid - 1] + list[mid]) / 2;
}

export function mean(nums) {
  const list = (Array.isArray(nums) ? nums : []).filter((n) => typeof n === 'number' && isFinite(n));
  if (!list.length) return null;
  return list.reduce((a, b) => a + b, 0) / list.length;
}

export function formatMultiplier(m) {
  if (m === null || m === undefined || !isFinite(m)) return '';
  if (m >= 100) return String(Math.round(m));
  if (m >= 10) return String(Math.round(m * 10) / 10);
  return m.toFixed(1);
}

export function classifyMultiplier(multiplier) {
  if (multiplier === null || multiplier === undefined || !isFinite(multiplier)) {
    return { tier: 'unknown', emoji: '', label: 'No baseline', badgeText: '—', isOutlier: false };
  }
  const x = formatMultiplier(multiplier);
  if (multiplier >= 10) return { tier: 'viral', emoji: '👑', label: 'Viral', badgeText: '👑 10x+ Viral', isOutlier: true };
  if (multiplier >= 3) return { tier: 'outlier', emoji: '🔥', label: 'Outlier', badgeText: '🔥 ' + x + 'x Avg', isOutlier: true };
  return { tier: 'normal', emoji: '', label: 'Normal', badgeText: x + 'x Avg', isOutlier: false };
}

export function scoreFor(multiplier, ageDays) {
  if (multiplier === null || multiplier === undefined || !isFinite(multiplier)) return null;
  let boost = 1;
  if (typeof ageDays === 'number' && isFinite(ageDays) && ageDays >= 0) boost = 1 + 0.5 * Math.exp(-ageDays / 14);
  return multiplier * boost;
}

export function computeOutlierAnalysis(videos, subscribers) {
  const list = Array.isArray(videos) ? videos : [];
  const nums = [];
  for (const v of list) {
    if (v && typeof v.views === 'number' && isFinite(v.views) && v.views > 0) nums.push(v.views);
  }
  const baseline = {
    count: nums.length,
    median: median(nums),
    mean: mean(nums),
    reliable: nums.length >= 3
  };
  const stats = {
    count: list.length,
    baselineCount: baseline.count,
    medianViews: baseline.median,
    meanViews: baseline.mean,
    reliable: baseline.reliable,
    outliers3x: 0, outliers5x: 0, outliers10x: 0,
    topVideoId: null, topMultiplier: null
  };
  const out = list.map((src) => {
    const v = Object.assign({}, src);
    const views = typeof v.views === 'number' && isFinite(v.views) ? v.views : null;
    let mult = null;
    if (baseline.reliable && baseline.median && baseline.median > 0 && views !== null) mult = views / baseline.median;
    const c = classifyMultiplier(mult);
    const ratio = (views !== null && typeof subscribers === 'number' && isFinite(subscribers) && subscribers > 0) ? views / subscribers : null;
    const age = typeof v.ageDays === 'number' && isFinite(v.ageDays) ? v.ageDays : null;
    const score = scoreFor(mult, age);
    v.views = views;
    v.multiplier = mult === null ? null : Math.round(mult * 100) / 100;
    v.tier = c.tier;
    v.tierLabel = c.label;
    v.badgeText = c.badgeText;
    v.isOutlier = c.isOutlier;
    v.score = score === null ? null : Math.round(score * 100) / 100;
    v.viewsPerSub = ratio === null ? null : Math.round(ratio * 100) / 100;
    v.ratioText = ratio === null ? '' : (ratio >= 10 ? Math.round(ratio) + 'x subs' : (Math.round(ratio * 10) / 10).toFixed(1) + 'x subs');
    v.baselineMedian = baseline.median;
    if (mult !== null) {
      if (mult >= 3) stats.outliers3x++;
      if (mult >= 5) stats.outliers5x++;
      if (mult >= 10) stats.outliers10x++;
      if (stats.topMultiplier === null || mult > stats.topMultiplier) {
        stats.topMultiplier = Math.round(mult * 100) / 100;
        stats.topVideoId = v.videoId || null;
      }
    }
    return v;
  });
  out.sort((a, b) => {
    const sa = typeof a.score === 'number' ? a.score : -1;
    const sb = typeof b.score === 'number' ? b.score : -1;
    if (sb !== sa) return sb - sa;
    return (b.views || -1) - (a.views || -1);
  });
  return { baseline, stats, videos: out };
}

// ------------------------------------------------- input classification -----
export function isAllowedYouTubeUrl(raw) {
  let u;
  try { u = new URL(String(raw || '').trim()); } catch { return false; }
  if (u.protocol !== 'https:') return false;
  if (u.username || u.password) return false;
  if (u.port && u.port !== '443') return false;
  const host = u.hostname.toLowerCase();
  if (host !== 'youtube.com' && host !== 'www.youtube.com' && host !== 'm.youtube.com' && host !== 'youtu.be') return false;
  // Never allow IP literals or localhost (defence in depth on top of the host allowlist).
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(':') || host === 'localhost') return false;
  return true;
}

export function classifyYouTubeInput(input) {
  const s = String(input === null || input === undefined ? '' : input).trim();
  if (!s) return null;

  if (/^@[A-Za-z0-9._-]+$/.test(s)) {
    return { type: 'channel', handle: s, url: 'https://www.youtube.com/' + s + '/videos' };
  }
  if (CHANNEL_ID_RE.test(s)) {
    return { type: 'channel', channelId: s, url: 'https://www.youtube.com/channel/' + s + '/videos' };
  }
  if (ID_RE.test(s) && !/^UC/.test(s) && /[-_0-9]/.test(s)) {
    return { type: 'video', videoId: s, url: 'https://www.youtube.com/watch?v=' + s };
  }

  let candidate = s;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(candidate)) {
    if (/^(?:www\.|m\.)?youtube\.com\//i.test(candidate) || /^youtu\.be\//i.test(candidate)) candidate = 'https://' + candidate;
    else return null;
  }
  if (!isAllowedYouTubeUrl(candidate)) return null;
  let u;
  try { u = new URL(candidate); } catch { return null; }
  const host = u.hostname.toLowerCase();
  const path = u.pathname || '/';

  if (host === 'youtu.be') {
    const m = path.match(/^\/([A-Za-z0-9_-]{11})(?:$|\/|\?)/);
    if (m) return { type: 'video', videoId: m[1], url: 'https://www.youtube.com/watch?v=' + m[1] };
    return null;
  }
  if (path === '/watch' || path === '/watch/') {
    const v = u.searchParams.get('v');
    if (v && ID_RE.test(v)) return { type: 'video', videoId: v, url: 'https://www.youtube.com/watch?v=' + v };
    return null;
  }
  let m = path.match(/^\/(?:shorts|live|embed|v)\/([A-Za-z0-9_-]{11})(?:$|\/|\?)/);
  if (m) return { type: 'video', videoId: m[1], isShortPath: path.startsWith('/shorts/'), url: 'https://www.youtube.com/watch?v=' + m[1] };

  m = path.match(/^\/@([^/]+)/);
  if (m) {
    const handle = '@' + decodeURIComponent(m[1]);
    return { type: 'channel', handle, url: 'https://www.youtube.com/' + handle + '/videos' };
  }
  m = path.match(/^\/channel\/(UC[A-Za-z0-9_-]{22})/);
  if (m) return { type: 'channel', channelId: m[1], url: 'https://www.youtube.com/channel/' + m[1] + '/videos' };
  m = path.match(/^\/(?:c|user)\/([^/]+)/);
  if (m) {
    const clean = '/' + path.split('/').slice(1, 3).join('/');
    return { type: 'channel', path: clean, url: 'https://www.youtube.com' + clean + '/videos' };
  }
  return null;
}

// ----------------------------------------------------- channel page parse ---
function runsText(obj) {
  if (!obj) return '';
  if (typeof obj === 'string') return obj;
  if (typeof obj.simpleText === 'string') return obj.simpleText;
  if (Array.isArray(obj.runs)) return obj.runs.map((r) => r.text || '').join('');
  if (typeof obj.content === 'string') return obj.content;
  return '';
}

function walkLockups(node, out, depth) {
  if (!node || typeof node !== 'object' || (depth || 0) > 40) return;
  if (Array.isArray(node)) {
    for (const item of node) walkLockups(item, out, (depth || 0) + 1);
    return;
  }
  if (node.lockupViewModel && typeof node.lockupViewModel === 'object') { out.push({ type: 'lockup', data: node.lockupViewModel }); return; }
  if (node.videoRenderer && typeof node.videoRenderer === 'object') { out.push({ type: 'video', data: node.videoRenderer }); return; }
  if (node.gridVideoRenderer && typeof node.gridVideoRenderer === 'object') { out.push({ type: 'grid', data: node.gridVideoRenderer }); return; }
  if (node.reelItemRenderer && typeof node.reelItemRenderer === 'object') { out.push({ type: 'reel', data: node.reelItemRenderer }); return; }
  for (const k of Object.keys(node)) walkLockups(node[k], out, (depth || 0) + 1);
}

function parseLockup(lv, now) {
  if (!lv) return null;
  const videoId = lv.contentId || '';
  if (!ID_RE.test(videoId)) return null;
  const md = lv.metadata && lv.metadata.lockupMetadataViewModel ? lv.metadata.lockupMetadataViewModel : {};
  const title = (md.title && (md.title.content || runsText(md.title))) || '';
  const rows = md.metadata && md.metadata.contentMetadataViewModel ? md.metadata.contentMetadataViewModel.metadataRows || [] : [];
  let viewsText = '', publishedText = '', views = null;
  for (const row of rows) {
    for (const part of (row && row.metadataParts) || []) {
      const content = part.text && part.text.content ? String(part.text.content) : '';
      const aria = part.accessibilityLabel ? String(part.accessibilityLabel) : '';
      const icon = part.leadingIcon && part.leadingIcon.name ? part.leadingIcon.name : '';
      const isViews = /PLAY_ARROW/i.test(icon) || /(?:views?|view|조회|回視聴|次观看|觀看|观看)/i.test(aria) || /(?:views?|view|조회|回視聴|次观看|觀看|观看)/i.test(content);
      if (isViews && !viewsText) {
        viewsText = content || aria;
        const fromAria = aria ? parseViews(aria) : null;
        views = fromAria !== null && fromAria !== undefined ? fromAria : parseViews(content);
      } else if (!publishedText && (/ago\b/i.test(aria) || /ago\b/i.test(content) || /전\s*$/.test(content) || /前\s*$/.test(content))) {
        publishedText = content || aria;
      }
    }
  }
  let durationText = '';
  let thumbUrl = '';
  const ci = lv.contentImage && lv.contentImage.thumbnailViewModel ? lv.contentImage.thumbnailViewModel : {};
  const sources = ci.image && ci.image.sources ? ci.image.sources : [];
  if (sources.length) thumbUrl = sources[sources.length - 1].url || sources[0].url || '';
  for (const ov of ci.overlays || []) {
    if (durationText) break;
    const badges = ov && ov.thumbnailBottomOverlayViewModel ? ov.thumbnailBottomOverlayViewModel.badges || [] : [];
    for (const b of badges) {
      const t = b && b.thumbnailBadgeViewModel ? b.thumbnailBadgeViewModel.text : '';
      if (/^\d{1,2}:\d{2}(?::\d{2})?$/.test(String(t || ''))) { durationText = t; break; }
    }
  }
  const age = publishedText ? parseAgo(publishedText, now) : { ok: false, days: null, iso: null };
  return {
    videoId, title, viewsText, views, publishedText,
    ageDays: age.ok ? age.days : null,
    uploadDate: age.ok ? age.iso : null,
    durationText, thumbnailUrl: thumbUrl,
    isShort: /SHORT/i.test(lv.contentType || '')
  };
}

function parseLegacy(renderer, kind, now) {
  const v = renderer || {};
  const videoId = v.videoId || (v.navigationEndpoint && v.navigationEndpoint.watchEndpoint && v.navigationEndpoint.watchEndpoint.videoId) || '';
  if (!ID_RE.test(videoId)) return null;
  const title = runsText(v.title) || runsText(v.headline) || (v.overlayMetadata && v.overlayMetadata.primaryText ? runsText(v.overlayMetadata.primaryText) : '');
  const viewsText = runsText(v.viewCountText) || runsText(v.shortViewCountText);
  const publishedText = runsText(v.publishedTimeText);
  const durationText = runsText(v.lengthText);
  const views = viewsText ? parseViews(viewsText) : null;
  const thumbs = (v.thumbnail && v.thumbnail.thumbnails) || [];
  const age = publishedText ? parseAgo(publishedText, now) : { ok: false, days: null, iso: null };
  return {
    videoId, title, viewsText, views, publishedText,
    ageDays: age.ok ? age.days : null,
    uploadDate: age.ok ? age.iso : null,
    durationText,
    thumbnailUrl: thumbs.length ? thumbs[thumbs.length - 1].url : ('https://i.ytimg.com/vi/' + videoId + '/hqdefault.jpg'),
    isShort: kind === 'reel'
  };
}

export function parseChannelPage(html, now) {
  const ref = now instanceof Date ? now : new Date();
  const data = extractJsonAfter(html, 'ytInitialData = ') || extractJsonAfter(html, 'window["ytInitialData"] = ');
  if (!data) return null;

  const channel = { channelId: '', title: '', handle: '', subscriberCount: null, subscriberText: '', videoCountText: '', description: '', avatar: '', url: '' };
  const meta = data.metadata || {};
  const cmr = meta.channelMetadataRenderer || {};
  channel.title = cmr.title || '';
  channel.description = String(cmr.description || '').slice(0, 600);
  const mf = data.microformat && data.microformat.microformatDataRenderer ? data.microformat.microformatDataRenderer : {};
  if (!channel.title) channel.title = mf.title || '';
  const canonical = mf.urlCanonical || cmr.channelUrl || cmr.vanityChannelUrl || '';
  const cid = canonical.match(/\/channel\/(UC[A-Za-z0-9_-]{22})/);
  if (cid) channel.channelId = cid[1];
  if (!channel.channelId && cmr.externalId) channel.channelId = cmr.externalId;
  const hm = canonical.match(/\/@([^/?#]+)/);
  if (hm) channel.handle = '@' + hm[1];
  if (canonical) channel.url = canonical;
  const thr = mf.thumbnail && mf.thumbnail.thumbnails ? mf.thumbnail.thumbnails : [];
  if (thr.length) channel.avatar = thr[0].url || '';

  const hdr = data.header && data.header.pageHeaderRenderer && data.header.pageHeaderRenderer.content
    ? data.header.pageHeaderRenderer.content.pageHeaderViewModel : null;
  if (hdr && hdr.title && hdr.title.content && !channel.title) channel.title = hdr.title.content;
  if (hdr && hdr.metadata && hdr.metadata.contentMetadataViewModel) {
    for (const row of hdr.metadata.contentMetadataViewModel.metadataRows || []) {
      for (const part of (row && row.metadataParts) || []) {
        const content = part.text && part.text.content ? String(part.text.content) : '';
        const aria = part.accessibilityLabel ? String(part.accessibilityLabel) : '';
        if (!channel.handle && /^@/.test(content)) channel.handle = content;
        if (aria && /(?:subscribers?|구독자|チャンネル登録者数|位订阅者)/i.test(aria)) {
          channel.subscriberText = aria;
          channel.subscriberCount = parseSubscribers(aria);
          const vm = aria.match(/([\d.,]+\s*(?:K|M|B|천|만|억|천만|백만)?)\s*videos?/i);
          if (vm) channel.videoCountText = vm[0];
        }
      }
    }
  }
  if (!channel.channelId) {
    const cm = String(html).match(/"channelId":"(UC[A-Za-z0-9_-]{22})"/);
    if (cm) channel.channelId = cm[1];
  }

  const lockups = [];
  walkLockups(data, lockups, 0);
  const seen = new Set();
  const videos = [];
  for (const l of lockups) {
    let rec = null;
    if (l.type === 'lockup') rec = parseLockup(l.data, ref);
    else if (l.type === 'video') rec = parseLegacy(l.data, 'video', ref);
    else if (l.type === 'grid') rec = parseLegacy(l.data, 'grid', ref);
    else if (l.type === 'reel') rec = parseLegacy(l.data, 'reel', ref);
    if (!rec || seen.has(rec.videoId)) continue;
    seen.add(rec.videoId);
    videos.push(rec);
  }
  return { channel, videos };
}

export function channelMissing(html) {
  return /(?:This channel does not exist|이 채널은 존재하지 않습니다|このチャンネルは存在しません|该频道不存在|channelNotFound|404 Not Found)/i.test(String(html || ''));
}

// ------------------------------------------------------------- RSS parse ----
export function parseRssFeed(xml, now) {
  const ref = now instanceof Date ? now : new Date();
  const src = String(xml || '');
  const out = { channelId: '', title: '', videos: [] };
  const cid = src.match(/<yt:channelId>([^<]+)<\/yt:channelId>/);
  if (cid) { let id = decodeEntities(cid[1]); if (!/^UC/.test(id)) id = 'UC' + id; out.channelId = id; }
  const tm = src.match(/<title>([^<]*)<\/title>/);
  if (tm) out.title = decodeEntities(tm[1]);
  const entries = src.split(/<entry>/).slice(1);
  for (const raw of entries) {
    const e = raw.split(/<\/entry>/)[0];
    const vid = e.match(/<yt:videoId>([^<]+)<\/yt:videoId>/);
    if (!vid) continue;
    const videoId = decodeEntities(vid[1]).trim();
    if (!ID_RE.test(videoId)) continue;
    const title = (e.match(/<title>([^<]*)<\/title>/) || [])[1] || '';
    const pub = (e.match(/<published>([^<]+)<\/published>/) || [])[1] || '';
    const stat = e.match(/<media:statistics[^>]*views="(\d+)"/);
    const link = (e.match(/<link rel="alternate" href="([^"]+)"/) || [])[1] || '';
    const thumb = e.match(/<media:thumbnail[^>]*url="([^"]+)"/);
    const views = stat ? parseInt(stat[1], 10) : null;
    const age = pub ? parseAgo(pub, ref) : { ok: false, days: null, iso: null };
    out.videos.push({
      videoId,
      title: decodeEntities(title),
      viewsText: views !== null ? formatCompact(views) + ' views' : '',
      views,
      publishedText: pub,
      ageDays: age.ok ? age.days : null,
      uploadDate: age.ok ? age.iso : null,
      durationText: '',
      thumbnailUrl: thumb ? decodeEntities(thumb[1]) : ('https://i.ytimg.com/vi/' + videoId + '/hqdefault.jpg'),
      isShort: /\/shorts\//.test(link)
    });
  }
  return out;
}

export function mergeVideos(primary, rssVideos) {
  const map = new Map();
  const order = [];
  for (const v of Array.isArray(primary) ? primary : []) {
    if (!v || !v.videoId) continue;
    if (!map.has(v.videoId)) order.push(v.videoId);
    map.set(v.videoId, Object.assign({}, v));
  }
  for (const r of Array.isArray(rssVideos) ? rssVideos : []) {
    if (!r || !r.videoId) continue;
    if (map.has(r.videoId)) {
      const m = map.get(r.videoId);
      if (r.views !== null && r.views !== undefined) { m.views = r.views; m.viewsText = r.viewsText || m.viewsText; }
      if (r.uploadDate) { m.uploadDate = r.uploadDate; m.ageDays = r.ageDays; m.publishedText = r.publishedText; }
      if (r.thumbnailUrl) m.thumbnailUrl = m.thumbnailUrl || r.thumbnailUrl;
      if (r.isShort) m.isShort = true;
    } else {
      order.push(r.videoId);
      map.set(r.videoId, Object.assign({}, r));
    }
  }
  return order.map((id) => map.get(id));
}

// ------------------------------------------------------------ video page ----
/** Parse a ytInitialPlayerResponse / innertube player JSON object. */
export function parsePlayerResponse(pr, now) {
  if (!pr || !pr.videoDetails) return null;
  const vd = pr.videoDetails || {};
  const videoId = vd.videoId || '';
  if (!ID_RE.test(videoId)) return null;
  const micro = pr.microformat && pr.microformat.playerMicroformatRenderer ? pr.microformat.playerMicroformatRenderer : {};
  const tracks = [];
  const rawTracks = pr.captions && pr.captions.playerCaptionsTracklistRenderer && pr.captions.playerCaptionsTracklistRenderer.captionTracks
    ? pr.captions.playerCaptionsTracklistRenderer.captionTracks : [];
  for (const t of rawTracks) {
    if (!t || !t.baseUrl) continue;
    tracks.push({
      languageCode: t.languageCode || '',
      kind: t.kind || '',
      name: t.name ? (t.name.simpleText || runsText(t.name)) : '',
      isAuto: t.kind === 'asr',
      baseUrl: t.baseUrl
    });
  }
  const thumbs = vd.thumbnail && Array.isArray(vd.thumbnail.thumbnails) ? vd.thumbnail.thumbnails : [];
  const publishDate = micro.publishDate || micro.uploadDate || '';
  const viewCount = parseInt(vd.viewCount, 10);
  return {
    videoId,
    title: vd.title || '',
    views: isFinite(viewCount) ? viewCount : null,
    viewsText: isFinite(viewCount) ? formatCompact(viewCount) + ' views' : '',
    channelId: vd.channelId || '',
    channelTitle: vd.author || '',
    durationSeconds: parseInt(vd.lengthSeconds, 10) || null,
    publishDate,
    uploadDate: micro.uploadDate || '',
    category: micro.category || '',
    description: String(vd.shortDescription || '').slice(0, 6000),
    keywords: Array.isArray(vd.keywords) ? vd.keywords.slice(0, 15) : [],
    thumbnail: thumbs.length ? thumbs[thumbs.length - 1].url : ('https://i.ytimg.com/vi/' + videoId + '/hqdefault.jpg'),
    captionTracks: tracks,
    defaultCaptionUrl: tracks.length ? (tracks.find((t) => t.languageCode.startsWith('en') && !t.isAuto) || tracks.find((t) => t.languageCode.startsWith('en')) || tracks.find((t) => t.languageCode.startsWith('ko')) || tracks[0]).baseUrl : ''
  };
}

export function parseVideoPage(html, now) {
  const src = String(html || '');
  const pr = extractJsonAfter(src, 'ytInitialPlayerResponse = ');
  return parsePlayerResponse(pr, now);
}

export function parseCaptionJson(text) {
  const src = String(text || '').trim();
  if (!src) return '';
  // YouTube timedtext JSON3
  if (src.startsWith('{')) {
    try {
      const data = JSON.parse(src);
      const events = Array.isArray(data.events) ? data.events : [];
      const parts = [];
      for (const ev of events) {
        if (!ev || !Array.isArray(ev.segs)) continue;
        const line = ev.segs.map((s) => s && typeof s.utf8 === 'string' ? s.utf8 : '').join('').replace(/\n/g, ' ').trim();
        if (line) parts.push(line);
      }
      return parts.join(' ').replace(/\s+/g, ' ').trim();
    } catch { /* fall through to XML */ }
  }
  // XML <text start="1.2">hello</text>
  const out = [];
  const re = /<text[^>]*>([\s\S]*?)<\/text>/gi;
  let m;
  while ((m = re.exec(src))) {
    const line = decodeEntities(m[1].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
    if (line) out.push(line);
  }
  return out.join(' ').replace(/\s+/g, ' ').trim();
}
