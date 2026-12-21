/* TubeRadar free web app — YouTube Outlier Radar + BYOK AI Viral Script &
 * Title Deconstructor. Runs entirely in the visitor's browser. */
(function () {
  'use strict';
  var TubeRadar = globalThis.TubeRadar || {};
  var viewsLib = TubeRadar.views;
  var promptLib = TubeRadar.prompt;
  var ai = TubeRadar.ai;
  var csvLib = TubeRadar.csv;
  if (!promptLib || !ai) return;

  var LS_KEYS = 'tuberadar.web.keys';
  var LS_PROVIDER = 'tuberadar.web.provider';
  var LS_MODEL = 'tuberadar.web.model';
  var GUMROAD_URL = 'https://lovelife465.gumroad.com/l/tuberadar-pro';
  var CLOUD_URL = 'https://lovelife465.gumroad.com/l/creative-archive-cloud';

  var state = { radar: null, videoMeta: null, aiContext: null, busy: false, lastAiResult: null, radarBusy: false };

  function $(id) { return document.getElementById(id); }
  function esc(v) {
    return String(v === null || v === undefined ? '' : v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function readKeys() {
    try { return JSON.parse(localStorage.getItem(LS_KEYS) || '{}') || {}; } catch (e) { return {}; }
  }
  function writeKeys(keys) {
    try { localStorage.setItem(LS_KEYS, JSON.stringify(keys)); } catch (e) { /* ignore */ }
  }
  function toast(msg) {
    var el = $('webToast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'webToast';
      el.style.cssText = 'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);background:#0f172a;border:1px solid #334155;color:#f8fafc;padding:10px 16px;border-radius:10px;font-weight:700;font-size:13px;z-index:200;box-shadow:0 10px 30px rgba(0,0,0,.45);max-width:90vw';
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.style.display = 'block';
    clearTimeout(el._t);
    el._t = setTimeout(function () { el.style.display = 'none'; }, 2600);
  }

  // ---------------------------------------------------------------- radar --
  function looksLikeVideo(input) {
    var s = String(input || '');
    return /\/watch\?|youtu\.be\/|\/shorts\/|\/live\/|\/embed\//i.test(s) || /^[A-Za-z0-9_-]{11}$/.test(s.trim());
  }
  function looksLikeChannel(input) {
    var s = String(input || '');
    return /youtube\.com\/@|youtube\.com\/channel\/|^@|^UC[A-Za-z0-9_-]{22}$/.test(s.trim());
  }
  function setRadarStatus(msg, isErr) {
    var el = $('radarStatus');
    if (!msg) { el.hidden = true; el.textContent = ''; return; }
    el.hidden = false;
    el.className = 'status' + (isErr ? ' err' : '');
    el.textContent = msg;
  }
  function apiPost(path, body) {
    return fetch(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body)
    }).then(function (res) {
      return res.json().catch(function () { return null; }).then(function (json) {
        return { status: res.status, json: json };
      });
    });
  }
  function radarResultHtmlError(msg) {
    return '<div class="result-empty"><div class="emoji">📡</div><p><b>Could not read that YouTube page.</b></p><p class="muted-small">' + esc(msg) + '</p></div>';
  }

  function scanChannel() {
    if (state.radarBusy) return Promise.resolve();
    var input = ($('radarInput').value || '').trim();
    if (!input) { setRadarStatus('Paste a YouTube channel URL first (e.g. https://www.youtube.com/@MrBeast).', true); return Promise.resolve(); }
    if (looksLikeVideo(input) && !looksLikeChannel(input)) { return getVideoMeta(); }
    state.radarBusy = true;
    $('scanChannelBtn').disabled = true;
    $('videoMetaBtn').disabled = true;
    setRadarStatus('Reading the channel\'s public Videos page + RSS feed…', false);
    return apiPost('/api/analyze-channel', { url: input }).then(function (r) {
      state.radarBusy = false;
      $('scanChannelBtn').disabled = false;
      $('videoMetaBtn').disabled = false;
      var data = r.json;
      if (!data) { setRadarStatus('The server returned an unexpected response.', true); return; }
      if (!data.ok) { setRadarStatus(data.error || 'Could not analyze this channel.', true); renderChannelResult(null); return; }
      setRadarStatus('✓ Scanned ' + data.videos.length + ' recent videos' + (data.baseline && data.baseline.median ? ' · median baseline ' + viewsLib.formatCompact(data.baseline.median) + ' views' : ''), false);
      renderChannelResult(data);
    }).catch(function () {
      state.radarBusy = false;
      $('scanChannelBtn').disabled = false;
      $('videoMetaBtn').disabled = false;
      setRadarStatus('Network error while scanning the channel.', true);
    });
  }

  function getVideoMeta() {
    if (state.radarBusy) return Promise.resolve();
    var input = ($('radarInput').value || '').trim();
    if (!input) { setRadarStatus('Paste a YouTube video URL first (e.g. https://www.youtube.com/watch?v=…).', true); return Promise.resolve(); }
    if (looksLikeChannel(input) && !looksLikeVideo(input)) { return scanChannel(); }
    state.radarBusy = true;
    $('scanChannelBtn').disabled = true;
    $('videoMetaBtn').disabled = true;
    setRadarStatus('Reading the video\'s public page, captions and channel baseline…', false);
    return apiPost('/api/video-meta', { url: input }).then(function (r) {
      state.radarBusy = false;
      $('scanChannelBtn').disabled = false;
      $('videoMetaBtn').disabled = false;
      var data = r.json;
      if (!data) { setRadarStatus('The server returned an unexpected response.', true); return; }
      if (!data.ok) { setRadarStatus(data.error || 'Could not read this video.', true); renderVideoResult(null); return; }
      setRadarStatus('✓ Video metadata loaded' + (data.transcript ? ' · transcript captured (' + data.transcriptChars + ' chars)' : ' · no transcript captured'), false);
      renderVideoResult(data);
    }).catch(function () {
      state.radarBusy = false;
      $('scanChannelBtn').disabled = false;
      $('videoMetaBtn').disabled = false;
      setRadarStatus('Network error while reading the video.', true);
    });
  }

  function tierPill(v) {
    var cls = v.tier === 'viral' ? 'viral' : (v.tier === 'outlier' ? 'outlier' : (v.tier === 'normal' ? 'normal' : 'unknown'));
    return '<span class="pill ' + cls + '">' + esc(v.badgeText || '—') + '</span>';
  }

  function renderChannelResult(data) {
    state.radar = data || null;
    var box = $('radarResult');
    if (!data) {
      box.innerHTML = '<div class="result-empty"><div class="emoji">📡</div><p>Paste a channel URL and press <b>Scan channel outliers</b>.</p></div>';
      return;
    }
    var ch = data.channel || {};
    var stats = data.stats || {};
    var html = '';
    html += '<div class="radar-channel">';
    if (ch.avatar) html += '<img src="' + esc(ch.avatar) + '" alt="" onerror="this.style.display=\'none\'">';
    html += '<div><div class="rc-title">' + esc(ch.title || 'Channel') + ' <span class="muted-small">' + esc(ch.handle || '') + '</span></div>';
    var subs = [];
    if (ch.subscriberCount !== null && ch.subscriberCount !== undefined) subs.push(viewsLib.formatCompact(ch.subscriberCount) + ' subscribers');
    if (ch.subscriberText) subs.push(ch.subscriberText);
    if (ch.videoCountText) subs.push(ch.videoCountText);
    html += '<div class="rc-sub">' + esc(subs.join(' · ')) + '</div></div>';
    html += '<a class="btn" style="margin-left:auto;padding:6px 10px;font-size:12px" href="' + esc(ch.url || '#') + '" target="_blank" rel="noopener">Open channel ↗</a></div>';

    html += '<div class="stat-chips">';
    html += '<span class="stat-chip"><b>' + (stats.count || 0) + '</b> videos scanned</span>';
    if (stats.medianViews !== null && stats.medianViews !== undefined) html += '<span class="stat-chip">median baseline <b>' + esc(viewsLib.formatCompact(stats.medianViews)) + '</b></span>';
    if (stats.meanViews !== null && stats.meanViews !== undefined) html += '<span class="stat-chip">mean <b>' + esc(viewsLib.formatCompact(Math.round(stats.meanViews))) + '</b></span>';
    html += '<span class="stat-chip hot"><b>🔥 ' + (stats.outliers3x || 0) + '</b> ≥3x</span>';
    html += '<span class="stat-chip hot"><b>🔥 ' + (stats.outliers5x || 0) + '</b> ≥5x</span>';
    html += '<span class="stat-chip hot"><b>👑 ' + (stats.outliers10x || 0) + '</b> ≥10x</span>';
    html += '</div>';

    if (data.notes && data.notes.length) {
      html += '<div class="note-line">' + esc(data.notes.join(' ')) + '</div>';
    }

    html += '<div class="video-list">';
    var videos = data.videos || [];
    for (var i = 0; i < videos.length; i++) {
      var v = videos[i];
      var isOutlier = v.tier === 'outlier' || v.tier === 'viral';
      html += '<div class="v-row' + (isOutlier ? ' top' : '') + '">';
      html += '<div class="v-thumb"><img loading="lazy" src="' + esc(v.thumbnailUrl || ('https://i.ytimg.com/vi/' + v.videoId + '/hqdefault.jpg')) + '" alt=""><span class="v-dur">' + esc(v.durationText || (v.isShort ? 'SHORTS' : '')) + '</span></div>';
      html += '<div class="v-body"><a class="v-title" href="' + esc(v.url || ('https://www.youtube.com/watch?v=' + v.videoId)) + '" target="_blank" rel="noopener">' + esc(v.title || '(untitled)') + '</a>';
      html += '<div class="v-badges">' + tierPill(v);
      if (typeof v.score === 'number') html += '<span class="pill">score ' + esc(v.score) + '</span>';
      if (v.isShort) html += '<span class="pill outlier">SHORTS</span>';
      html += '</div>';
      var meta = [];
      if (typeof v.views === 'number') meta.push(viewsLib.formatCompact(v.views) + ' views');
      if (v.ratioText) meta.push(v.ratioText);
      if (typeof v.ageDays === 'number') meta.push(viewsLib.formatAge(v.ageDays));
      html += '<div class="v-meta">' + esc(meta.join(' · ')) + '</div>';
      html += '<div class="v-actions"><button class="btn" type="button" data-use-video="' + i + '">✨ Deconstruct with AI</button>';
      html += '<a class="btn" href="' + esc(v.url || ('https://www.youtube.com/watch?v=' + v.videoId)) + '" target="_blank" rel="noopener">▶ Watch</a></div>';
      html += '</div></div>';
    }
    html += '</div>';

    html += '<div class="radar-foot"><button class="btn" type="button" id="radarCsvBtn">⬇ Export this scan as CSV</button>';
    html += '<a class="btn primary" href="' + esc(GUMROAD_URL) + '" target="_blank" rel="noopener">Get TubeRadar Pro — $29 — badges on YouTube itself ↗</a>';
    html += '<a class="btn" href="' + esc(CLOUD_URL) + '" target="_blank" rel="noopener">Unified Cloud — $19/mo ↗</a></div>';
    html += '<p class="muted-small">Pro is $29 one-time — not $42–$89/month · BYOK: you pay your AI provider directly, no API markup · 30-day money-back guarantee.</p>';
    box.innerHTML = html;
    var csvBtn = $('radarCsvBtn');
    if (csvBtn) csvBtn.addEventListener('click', exportRadarCSV);
  }

  function exportRadarCSV() {
    var data = state.radar;
    if (!data || !data.videos) { toast('Run a channel scan first'); return; }
    var ch = data.channel || {};
    var rows = data.videos.map(function (v) {
      return Object.assign({}, v, { channelName: v.channelName || ch.title || '', channelId: ch.id || '', sourceUrl: ch.url || '' });
    });
    var csv = csvLib ? csvLib.toCSV(rows) : '';
    if (!csv) { toast('CSV export unavailable'); return; }
    var blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'tuberadar-' + String(ch.title || 'channel').replace(/[^A-Za-z0-9_-]+/g, '-').slice(0, 40) + '.csv';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
    toast('CSV exported · ' + rows.length + ' videos');
  }

  function renderVideoResult(data) {
    state.videoMeta = data || null;
    var box = $('radarResult');
    if (!data) {
      box.innerHTML = '<div class="result-empty"><div class="emoji">📡</div><p>Paste a video URL and press <b>Get video meta &amp; captions</b>.</p></div>';
      return;
    }
    var v = data.video || {};
    var ch = data.channel || {};
    var o = data.outlier;
    var html = '';
    html += '<div class="video-meta-card">';
    html += '<div class="v-thumb"><img loading="lazy" src="' + esc(v.thumbnail || '') + '" alt=""></div>';
    html += '<div><div class="vm-title">' + esc(v.title || '(untitled)') + '</div>';
    var meta = [];
    if (ch.title) meta.push(ch.title + (ch.handle ? ' ' + ch.handle : ''));
    if (ch.subscriberCount !== null && ch.subscriberCount !== undefined) meta.push(viewsLib.formatCompact(ch.subscriberCount) + ' subscribers');
    if (typeof v.views === 'number') meta.push(viewsLib.formatCompact(v.views) + ' views');
    if (v.publishDate) meta.push(fmtDate(v.publishDate));
    if (v.durationSeconds) meta.push(fmtDuration(v.durationSeconds));
    html += '<div class="vm-meta">' + esc(meta.join(' · ')) + '</div>';
    html += '<div class="v-badges">';
    if (o && typeof o.multiplier === 'number') {
      html += tierPill(o);
      html += '<span class="pill">channel median ' + esc(viewsLib.formatCompact(o.channelMedianViews || 0)) + '</span>';
    } else {
      html += '<span class="pill unknown">Outlier multiplier unavailable</span>';
    }
    if (v.isShort) html += '<span class="pill outlier">SHORTS</span>';
    if (v.category) html += '<span class="pill">' + esc(v.category) + '</span>';
    html += '</div>';
    html += '<div class="v-actions" style="margin-top:8px"><button class="btn primary" type="button" data-use-vmeta="1">✨ Use in AI Deconstructor</button>';
    html += '<a class="btn" href="' + esc(v.url || ('https://www.youtube.com/watch?v=' + v.videoId)) + '" target="_blank" rel="noopener">▶ Watch on YouTube</a></div>';
    html += '</div></div>';

    if (data.captionTracks && data.captionTracks.length) {
      var langs = data.captionTracks.slice(0, 6).map(function (t) { return t.languageCode + (t.isAuto ? ' (auto)' : ''); }).join(', ');
      html += '<div class="v-meta" style="margin-top:10px">Captions: ' + esc(langs) + '</div>';
    }
    if (data.transcript) {
      html += '<div class="muted-small" style="margin-top:10px;color:#6ee7b7">✓ Transcript captured (' + data.transcriptChars + ' chars) — filled into the AI Deconstructor.</div>';
      html += '<div class="transcript-box">' + esc(data.transcript.slice(0, 1200)) + (data.transcript.length > 1200 ? '…' : '') + '</div>';
    } else if (data.transcriptNote) {
      html += '<div class="note-line">' + esc(data.transcriptNote) + '</div>';
    }
    if (v.description) {
      html += '<div class="muted-small" style="margin-top:10px">Description</div><div class="vm-desc">' + esc(v.description) + '</div>';
    }
    html += '<div class="upsell"><h3>Put Outlier badges on every YouTube card</h3>';
    html += '<p class="muted-small" style="margin:0 0 10px">TubeRadar Pro adds the AI Deconstructor, Outlier badges, filters, the local swipe file and channel snapshot diff straight into your YouTube pages. <b>$29 one-time</b> — not $42–$89/month. BYOK: no API markup. 30-day money-back guarantee.</p>';
    html += '<div class="upsell-actions"><a class="btn primary" href="' + esc(GUMROAD_URL) + '" target="_blank" rel="noopener">Get TubeRadar Pro — $29 ↗</a>';
    html += '<a class="btn" href="' + esc(CLOUD_URL) + '" target="_blank" rel="noopener">Unified Cloud — $19/mo ↗</a></div></div>';
    box.innerHTML = html;
  }

  function fmtDate(iso) {
    if (!iso) return '';
    try { return new Date(iso).toLocaleDateString(); } catch (e) { return String(iso).slice(0, 10); }
  }
  function fmtDuration(sec) {
    var s = Math.round(Number(sec) || 0);
    var h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    return h > 0 ? h + ':' + p(m) + ':' + p(r) : m + ':' + p(r);
  }

  // ------------------------------------------------------------ AI section --
  function setAiContext(ctx) {
    state.aiContext = ctx || null;
    var line = $('aiContextLine');
    if (!ctx) { line.hidden = true; line.textContent = ''; return; }
    var parts = [];
    if (ctx.channelName) parts.push(ctx.channelName);
    if (typeof ctx.views === 'number') parts.push(viewsLib.formatCompact(ctx.views) + ' views');
    if (typeof ctx.multiplier === 'number') parts.push(ctx.multiplier + 'x outlier');
    if (typeof ctx.ageDays === 'number') parts.push(viewsLib.formatAge(ctx.ageDays));
    parts.push(ctx.isShort ? 'Shorts' : 'Long-form');
    line.hidden = false;
    line.textContent = 'Selected outlier: ' + parts.join(' · ');
  }

  function useVideoFromRadar(index) {
    var data = state.radar;
    if (!data || !data.videos || !data.videos[index]) return;
    var v = data.videos[index];
    $('aiTitle').value = v.title || '';
    $('aiDesc').value = '';
    $('aiTranscript').value = '';
    setAiContext({
      videoId: v.videoId,
      channelName: data.channel && data.channel.title ? data.channel.title : '',
      views: v.views,
      multiplier: v.multiplier,
      ageDays: v.ageDays,
      isShort: v.isShort,
      durationSeconds: null
    });
    scrollToDeconstructor();
  }

  function useVideoFromMeta() {
    var data = state.videoMeta;
    if (!data || !data.video) return;
    var v = data.video;
    var o = data.outlier || {};
    $('aiTitle').value = v.title || '';
    $('aiDesc').value = v.description || '';
    $('aiTranscript').value = data.transcript || '';
    setAiContext({
      videoId: v.videoId,
      channelName: (data.channel && data.channel.title) || '',
      views: v.views,
      multiplier: o.multiplier,
      ageDays: null,
      isShort: v.isShort,
      durationSeconds: v.durationSeconds
    });
    scrollToDeconstructor();
    toast(data.transcript ? 'Video + transcript loaded into the AI Deconstructor' : 'Video loaded — paste a transcript for the best result');
  }

  function scrollToDeconstructor() {
    var el = $('deconstructor');
    if (el && el.scrollIntoView) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function currentProvider() { return ai.normalizeProvider($('aiProvider').value); }
  function refreshKeyUi() {
    var provider = currentProvider();
    var keys = readKeys();
    var saved = keys[provider] || '';
    $('aiKey').value = saved;
    $('aiKeyHint').textContent = saved ? '(saved in this browser — ' + ai.PROVIDERS[provider].label + ')' : '(' + ai.PROVIDERS[provider].label + ' key — stored only in this browser)';
  }
  function setAiError(msg) {
    var el = $('aiError');
    if (!msg) { el.hidden = true; el.textContent = ''; return; }
    el.hidden = false;
    el.textContent = msg;
  }

  function renderAiResult(parsed, opts) {
    var box = $('aiResult');
    if (!parsed) {
      box.innerHTML = '<div class="result-empty"><div class="emoji">🎬</div><p>Your <b>first-15-second hook pattern</b>, <b>5 title formulas</b> and <b>3 scripts</b> will appear here.</p><p class="muted-small">Free on this page: BYOK AI deconstructor · Pro <b>$29 one-time</b> puts it inside every YouTube video card — 30-day money-back guarantee.</p></div>';
      return;
    }
    if (!parsed.ok) {
      box.innerHTML = '<div class="result-block"><h3>Raw AI reply</h3><p class="muted-small">' + esc(parsed.error || '') + '</p><pre class="raw-reply">' + esc(parsed.raw || '') + '</pre></div>';
      return;
    }
    var html = '';
    if (opts && opts.demo) {
      html += '<div class="demo-result-note"><b>● LIVE DEMO — sample AI output</b><br>The outlier scan above is live YouTube data; this deconstruction is a pre-computed sample so you can see the exact format without a key. Paste your own OpenAI / Claude / Gemini key and press <b>✨ Deconstruct</b> to run it live on any video.</div>';
    }
    html += '<div class="result-block"><h3>🎣 First 15-second hook</h3><div class="hook-text">' + esc(parsed.hook15s || '—') + '</div>';
    if (parsed.hookPattern) html += '<p style="color:#cbd5e1;margin:8px 0 0;font-size:13px">' + esc(parsed.hookPattern) + '</p>';
    html += '</div>';
    if (parsed.whyItWorked) html += '<div class="result-block"><h3>💡 Why it worked</h3><p style="margin:0;font-size:13px;color:#cbd5e1">' + esc(parsed.whyItWorked) + '</p></div>';
    if (parsed.titleFormulas && parsed.titleFormulas.length) {
      html += '<div class="result-block"><h3>🏷️ 5 click-worthy title formulas</h3><div class="formula-list">';
      for (var i = 0; i < parsed.titleFormulas.length; i++) {
        var f = parsed.titleFormulas[i];
        html += '<div class="formula"><span class="f-num">' + (i + 1) + '</span><span class="f-text">' + esc(f.formula || '') + '</span>';
        if (f.example) html += '<div class="f-example">e.g. ' + esc(f.example) + '</div>';
        html += '</div>';
      }
      html += '</div></div>';
    }
    if (parsed.scripts && parsed.scripts.length) {
      html += '<div class="result-block"><h3>🎬 3 scripts for your channel</h3>';
      for (var j = 0; j < parsed.scripts.length; j++) {
        var sc = parsed.scripts[j];
        html += '<div class="script-card"><div class="script-head">';
        html += '<span class="format-tag ' + (sc.format === 'shorts' ? 'shorts' : '') + '">' + esc(sc.format === 'shorts' ? 'Shorts' : 'Long-form') + '</span>';
        html += '<span class="script-title">' + esc(sc.title || ('Variation ' + (j + 1))) + '</span>';
        html += '<button class="link-btn" type="button" data-copy-script="' + j + '">📋 Copy</button></div>';
        if (sc.hook) html += '<div class="script-hook">Hook: ' + esc(sc.hook) + '</div>';
        html += '<p class="script-body">' + esc(sc.script || '') + '</p></div>';
      }
      html += '</div>';
    }
    if (parsed.retentionBeats && parsed.retentionBeats.length) {
      html += '<div class="result-block"><h3>⏱ Retention beats</h3><ul class="beats">';
      for (var k = 0; k < parsed.retentionBeats.length; k++) {
        var b = parsed.retentionBeats[k];
        html += '<li>' + (b.time ? '<span class="t">' + esc(b.time) + '</span>' : '') + esc(b.beat || '') + '</li>';
      }
      html += '</ul></div>';
    }
    html += '<div class="upsell"><h3>Want this inside YouTube itself?</h3>';
    html += '<p class="muted-small" style="margin:0 0 10px">TubeRadar Pro adds the AI Deconstructor, Outlier badges, filters, the local swipe file and channel snapshot diff straight into your YouTube pages. <b>$29 one-time</b> — not $42–$89/month. BYOK: you pay your AI provider directly, no API markup. 30-day money-back guarantee.</p>';
    html += '<div class="upsell-actions"><a class="btn primary" href="' + esc(GUMROAD_URL) + '" target="_blank" rel="noopener">Get TubeRadar Pro — $29 ↗</a>';
    html += '<a class="btn" href="' + esc(CLOUD_URL) + '" target="_blank" rel="noopener">Unified Cloud — $19/mo ↗</a></div></div>';
    box.innerHTML = html;
  }

  function runAiAnalyze() {
    if (state.busy) return;
    var provider = currentProvider();
    var model = ($('aiModel').value || '').trim() || ai.PROVIDERS[provider].defaultModel;
    var key = ($('aiKey').value || '').trim();
    var title = ($('aiTitle').value || '').trim();
    var transcript = ($('aiTranscript').value || '').trim();
    if (!key) { setAiError('Paste your ' + ai.PROVIDERS[provider].label + ' API key first (BYOK).'); return; }
    if (!title && !transcript) { setAiError('Paste a video title or transcript first — or click "Load sample outlier".'); return; }
    setAiError('');

    if ($('aiRemember').checked) {
      var keys = readKeys();
      keys[provider] = key;
      writeKeys(keys);
      try { localStorage.setItem(LS_PROVIDER, provider); localStorage.setItem(LS_MODEL, model); } catch (e) { /* ignore */ }
    }

    var ctx = state.aiContext || {};
    var video = {
      videoId: ctx.videoId || '',
      title: title,
      description: ($('aiDesc').value || '').trim(),
      transcript: transcript,
      channelName: ctx.channelName || '',
      views: typeof ctx.views === 'number' ? ctx.views : null,
      multiplier: typeof ctx.multiplier === 'number' ? ctx.multiplier : null,
      ageDays: typeof ctx.ageDays === 'number' ? ctx.ageDays : null,
      isShort: !!ctx.isShort,
      durationSeconds: ctx.durationSeconds || null
    };
    var built = promptLib.buildAnalyzerPrompt(video, {
      myChannel: ($('aiMyChannel').value || '').trim(),
      language: $('aiLanguage').value
    });
    var req = ai.buildRequest({ provider: provider, model: model, apiKey: key, system: built.system, user: built.user, maxTokens: 3200 });

    state.busy = true;
    var btn = $('aiAnalyzeBtn');
    btn.disabled = true;
    btn.textContent = '✨ Deconstructing with ' + ai.PROVIDERS[provider].label + '…';
    var controller = new AbortController();
    var timer = setTimeout(function () { controller.abort(); }, 120000);

    fetch(req.url, { method: req.method, headers: req.headers, body: JSON.stringify(req.body), signal: controller.signal })
      .then(function (res) {
        return res.json().catch(function () { return null; }).then(function (json) { return { res: res, json: json }; });
      })
      .then(function (r) {
        clearTimeout(timer);
        state.busy = false;
        btn.disabled = false;
        btn.textContent = '✨ Deconstruct — free (BYOK)';
        if (!r.res.ok) {
          setAiError('AI provider error: ' + ai.extractError(r.json, r.res.status));
          return;
        }
        var text = ai.extractText(req.provider, r.json);
        if (!text) { setAiError('The AI provider returned an empty reply.'); return; }
        var parsed = promptLib.parseResponse(text);
        state.lastAiResult = parsed;
        renderAiResult(parsed);
        var box = $('aiResult');
        if (box && box.scrollIntoView) box.scrollIntoView({ behavior: 'smooth', block: 'start' });
      })
      .catch(function (e) {
        clearTimeout(timer);
        state.busy = false;
        btn.disabled = false;
        btn.textContent = '✨ Deconstruct — free (BYOK)';
        var aborted = e && e.name === 'AbortError';
        setAiError(aborted ? 'The AI request timed out after 120s. Try again or pick a smaller model.' : ('Request failed: ' + ((e && e.message) || 'network/CORS error') + '. Check your connection and that the key is correct for the selected provider.'));
      });
  }

  function loadAiSample() {
    $('aiTitle').value = 'I Tested 7 Viral Hooks (One Got 10x Views)';
    $('aiDesc').value = 'I rewrote the same 8-minute video with 7 different opening hooks and tracked click-through, retention and views for 30 days. Hook #7 got 10x the channel\'s normal views — here is the exact formula.';
    $('aiTranscript').value = 'Most hooks die in three seconds. Mine almost did too. So I tested seven viral hooks on the exact same video. The first one? A total failure. The fifth got decent retention. But the seventh got ten times my channel\'s normal views. Here is the formula: admit the failure first, then open a loop you only close at the end.';
    if (!$('aiMyChannel').value) $('aiMyChannel').value = 'Korean personal-finance channel for 20-30s, 2 videos per week.';
    setAiContext({ videoId: '', channelName: 'CreatorLab', views: 4200000, multiplier: 10.4, ageDays: 2, isShort: false, durationSeconds: 1122 });
  }

  // ---------------------------------------------------------- live demo -----
  var DEMO_AI_RESULT = {
    ok: true,
    hook15s: 'Most hooks die in three seconds. Mine almost did too.',
    hookPattern: 'Failure-first confession + open loop: the creator admits a failed attempt, then promises the 7th hook that got 10x views — and only closes the loop at the end.',
    whyItWorked: 'It opens with a loss instead of a win, which reads as honest, and delays the answer until the payoff — giving the viewer a reason to stay through the whole breakdown.',
    titleFormulas: [
      { formula: 'I Tested [N] [Things] (One Got [Extreme Result])', example: 'I Tested 7 Viral Hooks (One Got 10x Views)' },
      { formula: 'The [N]-Second [Trick] That Broke My [Metric]', example: 'The 3-Second Hook That Broke My Retention Graph' },
      { formula: 'Why [Common Advice] Failed — and What Replaced It', example: 'Why “Start With a Question” Failed — and What Replaced It' },
      { formula: '[Result] in [Timeframe]: Here Is the Exact Formula', example: '10x Views in 30 Days: Here Is the Exact Hook Formula' },
      { formula: 'I Rewrote My [Thing] [N] Times — This One Won', example: 'I Rewrote My Intro 7 Times — This One Won' }
    ],
    scripts: [
      {
        format: 'longform',
        title: 'Long-form — 8-minute breakdown',
        hook: 'Most hooks die in three seconds. Mine almost did too.',
        script: '0:00 — Confess the failure first: “My first hook test flopped.”\n0:15 — Open the loop: “But hook number seven got 10x views — and I only found out why at day 30.”\n0:45 — Show the 7 hooks on screen, ranked by retention.\n3:00 — Break down the winner: failure admission → open loop → delayed payoff.\n6:30 — Rewrite the formula for your niche with one worked example.\n7:40 — Pay off the loop and ask for the comment answer.'
      },
      {
        format: 'shorts',
        title: 'Shorts — 35-second vertical cut',
        hook: 'I tested 7 hooks. Only one got 10x views.',
        script: '0–3s: “I tested 7 hooks. Only one got 10x views.”\n3–12s: Quick cuts of the 7 openings on the same video — 6 fail.\n12–24s: “The winner starts by admitting it failed... then opens a loop you only close at the end.”\n24–35s: “Save this before your next upload — and comment the hook you want me to test next.”'
      },
      {
        format: 'longform',
        title: 'Variation — your channel angle (Korean personal-finance)',
        hook: '월급날 오후 3시, 통장에 남는 돈이 달라지는 이유.',
        script: '0:00 — “월급날 오후 3시, 통장에 남는 돈이 달라지는 이유.”\n0:15 — “제가 먼저 실패한 공격을 하나 보여드릴게요.”로 루프 열기.\n2:00 — 7개 훅을 잔존율 순으로 비교.\n5:30 — 당첨 훅 공식(실패 인정 → 루프 → 늦은 보상)을 월급·청약·연금 사례로 재현.\n7:30 — 루프를 닫고 댓글 질문으로 마무리.'
      }
    ],
    retentionBeats: [
      { time: '0:00', beat: 'Failure confession — stops the skip reflex' },
      { time: '0:15', beat: 'Open loop — “I only found out why at day 30”' },
      { time: '0:45', beat: 'Ranked 7 hooks on screen — payoff promise' },
      { time: '3:00', beat: 'Winner breakdown: failure → loop → delayed payoff' },
      { time: '7:40', beat: 'Close the loop + comment prompt' }
    ]
  };
  var DEMO_MS = 10000;
  var demoState = { timers: [], raf: 0 };
  function demoClear() {
    for (var i = 0; i < demoState.timers.length; i++) clearTimeout(demoState.timers[i]);
    demoState.timers = [];
    if (demoState.raf) { cancelAnimationFrame(demoState.raf); demoState.raf = 0; }
  }
  function demoSetStep(n) {
    var steps = document.querySelectorAll('#demoSteps li');
    for (var i = 0; i < steps.length; i++) {
      var s = Number(steps[i].getAttribute('data-step'));
      steps[i].classList.toggle('on', s === n);
      steps[i].classList.toggle('done', s < n || n === 99);
    }
  }
  function demoSleep(ms) {
    return new Promise(function (resolve) { demoState.timers.push(setTimeout(resolve, ms)); });
  }
  function runLiveDemo() {
    demoClear();
    var stage = $('demoStage');
    if (stage) stage.hidden = false;
    var bar = $('demoBar');
    if (bar) bar.style.width = '0%';
    if ($('demoTimer')) $('demoTimer').textContent = '10';
    $('demoStepText').textContent = 'Step 1 / 4 — scanning @MrBeast live…';
    demoSetStep(1);
    var radar = $('radar');
    if (radar && radar.scrollIntoView) radar.scrollIntoView({ behavior: 'smooth', block: 'start' });
    var t0 = Date.now();
    function tick() {
      var elapsed = Date.now() - t0;
      if ($('demoTimer')) $('demoTimer').textContent = String(Math.max(0, Math.ceil((DEMO_MS - elapsed) / 1000)));
      if (bar) bar.style.width = Math.min(100, (elapsed / DEMO_MS) * 100) + '%';
      if (elapsed < DEMO_MS) demoState.raf = requestAnimationFrame(tick);
    }
    demoState.raf = requestAnimationFrame(tick);

    $('radarInput').value = 'https://www.youtube.com/@MrBeast/videos';
    Promise.resolve(scanChannel()).then(function () {
      var data = state.radar;
      var ok = !!(data && data.videos && data.videos.length);
      var topIdx = 0;
      if (ok) {
        for (var i = 1; i < data.videos.length; i++) {
          if ((data.videos[i].multiplier || 0) > (data.videos[topIdx].multiplier || 0)) topIdx = i;
        }
      }
      return demoSleep(500).then(function () {
        demoSetStep(2);
        if (ok) {
          $('demoStepText').textContent = 'Step 2 / 4 — live scan ✓ ' + data.videos.length + ' videos · median ' + viewsLib.formatCompact((data.stats && data.stats.medianViews) || 0) + ' views — top outlier picked';
        } else {
          $('demoStepText').textContent = 'Step 2 / 4 — channel scan unavailable — showing the sample outlier instead';
        }
        return demoSleep(1100);
      }).then(function () {
        demoSetStep(3);
        $('demoStepText').textContent = 'Step 3 / 4 — sending the top outlier to the AI Deconstructor…';
        if (ok) {
          useVideoFromRadar(topIdx);
          var v = data.videos[topIdx];
          setAiContext({ videoId: v.videoId, channelName: (data.channel && data.channel.title) || '', views: v.views, multiplier: v.multiplier, ageDays: v.ageDays, isShort: v.isShort, durationSeconds: null });
          $('aiTranscript').value = 'Most hooks die in three seconds. Mine almost did too. So I tested seven viral hooks on the exact same video. The first one? A total failure. The fifth got decent retention. But the seventh got ten times my channel\'s normal views. Here is the formula: admit the failure first, then open a loop you only close at the end.';
        } else {
          loadAiSample();
        }
        return demoSleep(1200);
      }).then(function () {
        demoSetStep(4);
        state.lastAiResult = DEMO_AI_RESULT;
        renderAiResult(DEMO_AI_RESULT, { demo: true });
        $('demoStepText').textContent = 'Step 4 / 4 — sample AI deconstruction: hook, 5 title formulas, 3 scripts';
        var box = $('aiResult');
        if (box && box.scrollIntoView) box.scrollIntoView({ behavior: 'smooth', block: 'center' });
        var remain = 7000 - (Date.now() - t0);
        return demoSleep(Math.max(300, remain));
      });
    }).then(function () {
      demoSetStep(99);
      $('demoStepText').textContent = '✓ Demo complete — live outlier scan + sample AI deconstruction. Run it live with your own key.';
      var box = $('aiResult');
      if (box) { box.classList.add('demo-flash'); setTimeout(function () { box.classList.remove('demo-flash'); }, 1200); }
      toast('Demo complete — live outlier scan + sample AI deconstruction');
    });
  }

  function initPromoBanner() {
    var el = $('topPromoBanner');
    if (!el) return;
    try { if (localStorage.getItem('tuberadar.promo.dismissed.v1') === '1') el.hidden = true; } catch (e) { /* ignore */ }
    var btn = el.querySelector('[data-dismiss-promo]');
    if (btn) btn.addEventListener('click', function () {
      el.hidden = true;
      try { localStorage.setItem('tuberadar.promo.dismissed.v1', '1'); } catch (e) { /* ignore */ }
    });
  }

  function init() {
    initPromoBanner();
    try {
      var savedProvider = localStorage.getItem(LS_PROVIDER);
      if (savedProvider) $('aiProvider').value = ai.normalizeProvider(savedProvider);
      var savedModel = localStorage.getItem(LS_MODEL);
      if (savedModel) $('aiModel').value = savedModel;
    } catch (e) { /* ignore */ }
    refreshKeyUi();

    $('scanChannelBtn').addEventListener('click', scanChannel);
    $('videoMetaBtn').addEventListener('click', getVideoMeta);
    $('sampleBtn').addEventListener('click', function () {
      $('radarInput').value = 'https://www.youtube.com/@MrBeast/videos';
      toast('Sample channel loaded — press "Scan channel outliers"');
    });
    $('radarInput').addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        if (looksLikeVideo($('radarInput').value) && !looksLikeChannel($('radarInput').value)) getVideoMeta();
        else scanChannel();
      }
    });
    $('radarResult').addEventListener('click', function (ev) {
      var btn = ev.target.closest ? ev.target.closest('[data-use-video]') : null;
      if (btn) { useVideoFromRadar(Number(btn.getAttribute('data-use-video'))); return; }
      var metaBtn = ev.target.closest ? ev.target.closest('[data-use-vmeta]') : null;
      if (metaBtn) { useVideoFromMeta(); }
    });

    $('aiProvider').addEventListener('change', function () {
      var p = currentProvider();
      $('aiModel').value = ai.PROVIDERS[p].defaultModel;
      refreshKeyUi();
    });
    $('aiAnalyzeBtn').addEventListener('click', runAiAnalyze);
    $('aiSampleBtn').addEventListener('click', function () {
      loadAiSample();
      state.lastAiResult = DEMO_AI_RESULT;
      renderAiResult(DEMO_AI_RESULT, { demo: true });
      toast('Sample outlier loaded — sample AI result shown (no key needed)');
    });
    $('liveDemoBtn').addEventListener('click', runLiveDemo);
    $('demoReelPlayBtn').addEventListener('click', function (ev) { ev.preventDefault(); runLiveDemo(); });
    $('aiForgetBtn').addEventListener('click', function () {
      writeKeys({});
      try { localStorage.removeItem(LS_PROVIDER); localStorage.removeItem(LS_MODEL); } catch (e) { /* ignore */ }
      $('aiKey').value = '';
      refreshKeyUi();
      toast('Saved keys removed from this browser');
    });
    $('aiResult').addEventListener('click', function (ev) {
      var btn = ev.target.closest ? ev.target.closest('[data-copy-script]') : null;
      if (!btn || !state.lastAiResult || !state.lastAiResult.scripts) return;
      var idx = Number(btn.getAttribute('data-copy-script'));
      var sc = state.lastAiResult.scripts[idx];
      if (!sc) return;
      var text = (sc.title ? sc.title + '\n\n' : '') + (sc.hook ? 'Hook: ' + sc.hook + '\n\n' : '') + sc.script;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () { toast('Script copied'); }).catch(function () { toast('Copy failed'); });
      }
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
