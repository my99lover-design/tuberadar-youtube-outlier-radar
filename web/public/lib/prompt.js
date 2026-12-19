/* TubeRadar — lib/prompt.js
 * Builds the "AI Viral Script & Title Deconstructor" prompt and parses the
 * JSON reply. Shared by the extension (Studio), the background worker and
 * the free web app (same schema).
 *
 * The reply shape:
 * {
 *   "hook_15s": "...",                 // the actual first-15-second hook
 *   "hook_pattern": "...",             // named pattern + why it works
 *   "title_formulas": [                // exactly 5
 *     {"formula": "...", "example": "..."}
 *   ],
 *   "scripts": [                       // exactly 3: longform, shorts, variant
 *     {"format": "longform|shorts", "title": "...", "hook": "...", "script": "..."}
 *   ],
 *   "why_it_worked": "...",
 *   "retention_beats": [{"time": "0:00-0:15", "beat": "..."}]
 * }
 */
(function (root) {
  'use strict';
  var TubeRadar = (root.TubeRadar = root.TubeRadar || {});

  var SYSTEM_PROMPT = [
    'You are a YouTube viral-video strategist who has reverse-engineered thousands of outlier videos (videos that got 3x-10x+ the channel\'s normal views).',
    'You receive one outlier video\'s metadata (title, description, channel context, views, outlier multiplier, upload age) and, when available, its transcript or script.',
    'Respond with ONLY a valid JSON object — no markdown, no commentary — using exactly this shape:',
    '{',
    '  "hook_15s": "the actual first 15 seconds of the video, as spoken lines or on-screen text",',
    '  "hook_pattern": "the name of the hook pattern used (e.g. \'cost-of-inaction\', \'open loop\', \'absurd result first\') plus 1-3 sentences on why it stops the scroll",',
    '  "title_formulas": [',
    '    {"formula": "repeatable title formula 1", "example": "a title using it for MY channel"},',
    '    {"formula": "repeatable title formula 2", "example": "..."},',
    '    {"formula": "repeatable title formula 3", "example": "..."},',
    '    {"formula": "repeatable title formula 4", "example": "..."},',
    '    {"formula": "repeatable title formula 5", "example": "..."}',
    '  ],',
    '  "scripts": [',
    '    {"format": "longform", "title": "working title", "hook": "first 15 seconds", "script": "full 6-12 minute long-form script: hook, open loop, 3-5 beats with time stamps, pay-off, CTA"},',
    '    {"format": "shorts", "title": "working title", "hook": "first 3 seconds", "script": "full 30-60 second Shorts script: hook, 3 fast beats, loop/CTA"},',
    '    {"format": "longform", "title": "third variation", "hook": "first 15 seconds", "script": "a meaningfully different third script (e.g. contrarian angle, listicle, story-first)"}',
    '  ],',
    '  "why_it_worked": "2-4 sentences on the specific reason this video broke out of its channel\'s baseline",',
    '  "retention_beats": [{"time": "0:00-0:15", "beat": "what happens"}, {"time": "0:15-0:45", "beat": "..."}]',
    '}',
    'Rules: title_formulas MUST have exactly 5 items; scripts MUST have exactly 3 items (at least one longform and one shorts).',
    'Write the scripts in the same language as the video title unless the user asks for another language.',
    'Make the three scripts and five title formulas meaningfully different from each other.'
  ].join('\n');

  function clip(value, max) {
    var s = String(value === null || value === undefined ? '' : value);
    s = s.replace(/\r\n/g, '\n').replace(/[ \t]+/g, ' ').trim();
    return s.length > max ? s.slice(0, max) + '…' : s;
  }

  function formatViews(n) {
    if (n === null || n === undefined || !isFinite(Number(n))) return '';
    return Number(n).toLocaleString('en-US');
  }

  /**
   * buildAnalyzerPrompt(video, opts)
   *   video: { title, description, transcript, channelName, views, multiplier,
   *            ageDays, durationSeconds, isShort, videoId }
   *   opts : { myChannel, niche, language }
   */
  function buildAnalyzerPrompt(video, opts) {
    var v = video || {};
    var o = opts || {};
    var lines = [];
    lines.push('Deconstruct this YouTube outlier video and generate new scripts for my channel.');
    lines.push('');
    lines.push('VIDEO TITLE: ' + (clip(v.title, 200) || '(unknown)'));
    lines.push('CHANNEL: ' + (clip(v.channelName, 120) || '(unknown)'));
    lines.push('FORMAT: ' + (v.isShort ? 'Shorts (vertical, <=60s)' : 'Long-form'));
    if (v.views !== null && v.views !== undefined && v.views !== '') lines.push('VIEWS: ' + formatViews(v.views));
    if (v.multiplier !== null && v.multiplier !== undefined && v.multiplier !== '') lines.push('OUTLIER MULTIPLIER: ' + v.multiplier + 'x the channel\'s recent median');
    if (v.ageDays !== null && v.ageDays !== undefined && v.ageDays !== '') lines.push('UPLOADED: ' + v.ageDays + ' days ago');
    if (v.durationSeconds) lines.push('DURATION: ' + Math.round(v.durationSeconds) + ' seconds');
    if (v.videoId) lines.push('VIDEO ID: ' + clip(v.videoId, 32));
    lines.push('');
    lines.push('DESCRIPTION:');
    lines.push('"""');
    lines.push(clip(v.description, 2500) || '(no description captured)');
    lines.push('"""');
    lines.push('');
    lines.push('TRANSCRIPT / SCRIPT (may be empty — use the title/description then):');
    lines.push('"""');
    lines.push(clip(v.transcript, 9000) || '(no transcript captured — analyze from title, description and stats)');
    lines.push('"""');
    if (o.myChannel) {
      lines.push('');
      lines.push('MY CHANNEL / NICHE (adapt the titles and scripts to this):');
      lines.push('"""' + clip(o.myChannel, 1500) + '"""');
    }
    if (o.niche) {
      lines.push('');
      lines.push('MY NICHE / TARGET VIEWER: ' + clip(o.niche, 400));
    }
    if (o.language) {
      lines.push('');
      lines.push('OUTPUT LANGUAGE: ' + clip(o.language, 40));
    }
    return { system: SYSTEM_PROMPT, user: lines.join('\n') };
  }

  function asString(v, fallback) {
    if (typeof v === 'string') return v.trim();
    if (typeof v === 'number') return String(v);
    if (Array.isArray(v)) return v.map(function (x) { return asString(x, ''); }).filter(Boolean).join('\n');
    if (v && typeof v === 'object') {
      try { return JSON.stringify(v); } catch (e) { return fallback || ''; }
    }
    return fallback || '';
  }

  function stripCodeFences(text) {
    var t = String(text || '').trim();
    t = t.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '');
    return t.trim();
  }

  function extractJsonObject(text) {
    var t = stripCodeFences(text);
    var start = t.indexOf('{');
    var end = t.lastIndexOf('}');
    if (start === -1 || end === -1 || end <= start) return null;
    var candidate = t.slice(start, end + 1);
    try { return JSON.parse(candidate); } catch (e) { /* try next */ }
    try { return JSON.parse(candidate.replace(/,\s*([}\]])/g, '$1')); } catch (e2) { return null; }
  }

  function normalizeFormat(value, index) {
    var s = String(value || '').toLowerCase();
    if (s.indexOf('short') !== -1 || s === 'reel' || s === 'reels') return 'shorts';
    if (s.indexOf('long') !== -1) return 'longform';
    if (s === 'variant' || s === 'variation' || s === 'third') return index === 1 ? 'shorts' : 'longform';
    return index === 1 ? 'shorts' : 'longform';
  }

  function parseTitleFormulas(raw) {
    var out = [];
    if (!raw) return out;
    var list = Array.isArray(raw) ? raw : (typeof raw === 'string' ? [raw] : []);
    for (var i = 0; i < list.length && out.length < 5; i++) {
      var item = list[i];
      if (typeof item === 'string') {
        var s = item.trim();
        if (s) out.push({ formula: s, example: '' });
      } else if (item && typeof item === 'object') {
        var formula = asString(item.formula || item.name || item.pattern || item.title || '', '');
        var example = asString(item.example || item.sample || item.title_example || '', '');
        if (formula || example) out.push({ formula: formula || example, example: example });
      }
    }
    return out;
  }

  function parseScripts(raw) {
    var out = [];
    if (!Array.isArray(raw)) return out;
    for (var i = 0; i < raw.length && out.length < 3; i++) {
      var s = raw[i];
      if (typeof s === 'string') {
        var text = s.trim();
        if (text) out.push({ format: i === 1 ? 'shorts' : 'longform', title: 'Variation ' + (out.length + 1), hook: '', script: text });
      } else if (s && typeof s === 'object') {
        var scriptText = asString(s.script || s.body || s.content || s.full_script || '', '');
        if (!scriptText) continue;
        out.push({
          format: normalizeFormat(s.format || s.type || s.style || '', out.length),
          title: asString(s.title || s.name || '', 'Variation ' + (out.length + 1)),
          hook: asString(s.hook || s.opening || s.first_15s || '', ''),
          script: scriptText
        });
      }
    }
    return out;
  }

  function parseResponse(text) {
    var obj = extractJsonObject(text);
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
      return {
        ok: false,
        raw: String(text || ''),
        hook15s: '', hookPattern: '', titleFormulas: [], scripts: [], whyItWorked: '', retentionBeats: [],
        error: 'AI reply was not valid JSON'
      };
    }
    var beats = [];
    if (Array.isArray(obj.retention_beats || obj.retentionBeats)) {
      var list = obj.retention_beats || obj.retentionBeats;
      for (var i = 0; i < list.length && beats.length < 10; i++) {
        var b = list[i];
        if (b && typeof b === 'object') {
          beats.push({ time: asString(b.time || b.at || '', ''), beat: asString(b.beat || b.description || b.text || '', '') });
        } else if (typeof b === 'string' && b.trim()) {
          beats.push({ time: '', beat: b.trim() });
        }
      }
    }
    return {
      ok: true,
      raw: String(text || ''),
      hook15s: asString(obj.hook_15s !== undefined ? obj.hook_15s : (obj.hook15s !== undefined ? obj.hook15s : obj.hook), ''),
      hookPattern: asString(obj.hook_pattern !== undefined ? obj.hook_pattern : (obj.hookPattern !== undefined ? obj.hookPattern : obj.hook_breakdown), ''),
      titleFormulas: parseTitleFormulas(obj.title_formulas !== undefined ? obj.title_formulas : (obj.titleFormulas !== undefined ? obj.titleFormulas : obj.titles)),
      scripts: parseScripts(obj.scripts !== undefined ? obj.scripts : (obj.variations !== undefined ? obj.variations : obj.script_variations)),
      whyItWorked: asString(obj.why_it_worked !== undefined ? obj.why_it_worked : obj.whyItWorked, ''),
      retentionBeats: beats,
      error: null
    };
  }

  TubeRadar.prompt = {
    SYSTEM_PROMPT: SYSTEM_PROMPT,
    buildAnalyzerPrompt: buildAnalyzerPrompt,
    parseResponse: parseResponse,
    parseTitleFormulas: parseTitleFormulas,
    parseScripts: parseScripts,
    extractJsonObject: extractJsonObject
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
