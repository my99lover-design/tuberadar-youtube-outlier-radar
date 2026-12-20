/* TubeRadar Studio — Swipe File, Channel Snapshots, AI Viral Script &
 * Title Deconstructor and Settings & Pro. Runs as an extension page. */
(function () {
  'use strict';
  var TubeRadar = globalThis.TubeRadar || {};
  var viewsLib = TubeRadar.views;
  var promptLib = TubeRadar.prompt;
  var ai = TubeRadar.ai;
  var licenseLib = TubeRadar.license;
  var csvLib = TubeRadar.csv;
  var cloud = TubeRadar.cloud;

  var KEYS = {
    swipe: 'tuberadar.swipe',
    snapshots: 'tuberadar.snapshots',
    settings: 'tuberadar.settings',
    license: 'tuberadar.license',
    baselines: 'tuberadar.baselines'
  };
  var GUMROAD_URL = 'https://lovelife465.gumroad.com/l/tuberadar-pro';
  var WEB_URL = 'https://tuberadar.my99lover.workers.dev';

  var DEFAULT_SETTINGS = {
    provider: 'openai',
    model: 'gpt-4o-mini',
    keys: { openai: '', anthropic: '', gemini: '' },
    myChannel: '',
    language: '',
    cloud: { baseUrl: cloud.BASE_URL, boardToken: '', licenseKey: '', boardSlug: '', clientId: '' }
  };
  var cloudStatus = { text: '', kind: '' };

  var state = {
    swipe: [],
    snapshots: {},
    settings: JSON.parse(JSON.stringify(DEFAULT_SETTINGS)),
    license: null,
    activeTab: 'swipe',
    selectedVideoId: '',
    lastResult: null,
    busy: false
  };
  var toastTimer = null;

  function $(id) { return document.getElementById(id); }
  function esc(v) {
    return String(v === null || v === undefined ? '' : v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function getStorage(keys) {
    return new Promise(function (resolve) { chrome.storage.local.get(keys, function (d) { resolve(d || {}); }); });
  }
  function setStorage(obj) {
    return new Promise(function (resolve) { chrome.storage.local.set(obj, function () { resolve(); }); });
  }
  function send(msg) {
    return new Promise(function (resolve) {
      try {
        chrome.runtime.sendMessage(msg, function (res) {
          if (chrome.runtime.lastError) { resolve({ ok: false, error: chrome.runtime.lastError.message }); return; }
          resolve(res || { ok: false, error: 'no response' });
        });
      } catch (e) { resolve({ ok: false, error: String((e && e.message) || e) }); }
    });
  }
  function toast(msg) {
    var t = $('studioToast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, 2300);
  }
  function fmtDate(iso) {
    if (!iso) return '';
    try { return new Date(iso).toLocaleDateString(); } catch (e) { return String(iso).slice(0, 10); }
  }
  function isPro() {
    var c = state.license;
    if (!c || !c.valid || !c.key) return false;
    return licenseLib.isCacheFresh(c);
  }
  function mergeSettings(raw) {
    var s = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
    if (raw && typeof raw === 'object') {
      if (raw.provider) s.provider = ai.normalizeProvider(raw.provider);
      if (raw.model) s.model = String(raw.model);
      if (raw.keys && typeof raw.keys === 'object') {
        s.keys.openai = raw.keys.openai || '';
        s.keys.anthropic = raw.keys.anthropic || '';
        s.keys.gemini = raw.keys.gemini || '';
      }
      if (raw.myChannel) s.myChannel = String(raw.myChannel);
      if (raw.language) s.language = String(raw.language);
      if (raw.cloud && typeof raw.cloud === 'object') {
        s.cloud = cloud.normalizeConfig({
          baseUrl: raw.cloud.baseUrl || cloud.BASE_URL,
          boardToken: raw.cloud.boardToken || '',
          licenseKey: raw.cloud.licenseKey || '',
          boardSlug: raw.cloud.boardSlug || '',
          clientId: raw.cloud.clientId || ''
        });
      }
    }
    return s;
  }
  function saveSettings(mutator) {
    mutator(state.settings);
    var o = {}; o[KEYS.settings] = state.settings;
    return setStorage(o);
  }

  // ------------------------------------------------------------- loading ---
  function loadState() {
    return getStorage([KEYS.swipe, KEYS.snapshots, KEYS.settings, KEYS.license]).then(function (data) {
      state.swipe = Array.isArray(data[KEYS.swipe]) ? data[KEYS.swipe] : [];
      state.snapshots = data[KEYS.snapshots] || {};
      state.settings = mergeSettings(data[KEYS.settings]);
      state.license = data[KEYS.license] || null;
      return refreshLicenseIfStale();
    });
  }

  function refreshLicenseIfStale() {
    var c = state.license;
    if (!c || !c.key) return Promise.resolve();
    if (licenseLib.isCacheFresh(c)) return Promise.resolve();
    return send({ type: 'VERIFY_LICENSE', key: c.key }).then(function (res) {
      if (res && res.ok) {
        state.license = { key: c.key, valid: !!res.valid, email: res.email || '', checkedAt: new Date().toISOString(), error: res.error || null };
        renderBadge();
      }
    });
  }

  // --------------------------------------------------------------- tabs ----
  function applyHash() {
    var hash = String(location.hash || '#swipe');
    if (hash.indexOf('#analyze=') === 0) {
      state.selectedVideoId = decodeURIComponent(hash.slice('#analyze='.length));
      switchTab('analyze');
      return;
    }
    var name = hash.replace(/^#/, '').split('?')[0] || 'swipe';
    if (['swipe', 'snapshots', 'analyze', 'settings'].indexOf(name) === -1) name = 'swipe';
    switchTab(name);
  }

  function switchTab(tab) {
    state.activeTab = tab;
    var views = document.querySelectorAll('.view');
    for (var i = 0; i < views.length; i++) views[i].hidden = views[i].id !== 'view-' + tab;
    var tabs = document.querySelectorAll('.tab');
    for (var j = 0; j < tabs.length; j++) tabs[j].className = tabs[j].getAttribute('data-tab') === tab ? 'tab on' : 'tab';
    renderActive();
  }

  function renderActive() {
    if (state.activeTab === 'swipe') renderSwipe();
    else if (state.activeTab === 'snapshots') renderSnapshots();
    else if (state.activeTab === 'analyze') renderAnalyzer();
    else if (state.activeTab === 'settings') renderSettings();
  }

  function renderBadge() {
    var b = $('proBadge');
    b.textContent = isPro() ? 'PRO' : 'FREE';
    b.className = isPro() ? 'badge on' : 'badge';
  }

  // ------------------------------------------------------------- swipe -----
  function tierClass(tier) {
    if (tier === 'viral') return 'badge-pill viral';
    if (tier === 'outlier') return 'badge-pill outlier';
    if (tier === 'normal') return 'badge-pill normal';
    return 'badge-pill unknown';
  }
  function badgeTextFor(v) {
    if (v.badgeText) return v.badgeText;
    if (typeof v.multiplier === 'number') {
      if (v.multiplier >= 10) return '👑 10x+ Viral';
      if (v.multiplier >= 3) return '🔥 ' + (Math.round(v.multiplier * 10) / 10) + 'x Avg';
      return (Math.round(v.multiplier * 10) / 10) + 'x Avg';
    }
    return '—';
  }
  function filteredSwipe() {
    var q = String($('swipeSearch').value || '').trim().toLowerCase();
    var filter = $('swipeFilter').value;
    return state.swipe.filter(function (v) {
      if (!v || !v.videoId) return false;
      if (q) {
        var hay = (String(v.title || '') + ' ' + String(v.channelName || '')).toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      var m = typeof v.multiplier === 'number' ? v.multiplier : null;
      if (filter === '3' && !(m !== null && m >= 3)) return false;
      if (filter === '5' && !(m !== null && m >= 5)) return false;
      if (filter === '10' && !(m !== null && m >= 10)) return false;
      if (filter === 'shorts' && !v.isShort) return false;
      if (filter === 'long' && v.isShort) return false;
      return true;
    }).sort(function (a, b) {
      return new Date(b.savedAt || 0).getTime() - new Date(a.savedAt || 0).getTime();
    });
  }

  function renderSwipe() {
    var list = filteredSwipe();
    $('swipeTotal').textContent = String(state.swipe.length);
    var grid = $('swipeGrid');
    var empty = $('swipeEmpty');
    if (!state.swipe.length) {
      grid.innerHTML = '';
      empty.hidden = false;
      return;
    }
    empty.hidden = true;
    var html = '';
    for (var i = 0; i < list.length; i++) {
      var v = list[i];
      var thumb = v.thumbnailUrl || ('https://i.ytimg.com/vi/' + v.videoId + '/hqdefault.jpg');
      var url = v.url || (v.isShort ? 'https://www.youtube.com/shorts/' + v.videoId : 'https://www.youtube.com/watch?v=' + v.videoId);
      var metaParts = [];
      if (v.channelName) metaParts.push(v.channelName);
      if (typeof v.views === 'number') metaParts.push(viewsLib.formatCompact(v.views) + ' views');
      if (typeof v.viewsPerSub === 'number' && v.viewsPerSub > 0) metaParts.push((Math.round(v.viewsPerSub * 10) / 10) + 'x subs');
      if (typeof v.ageDays === 'number') metaParts.push(viewsLib.formatAge(v.ageDays));
      html += '<article class="card" data-id="' + esc(v.videoId) + '">';
      html += '<div class="card-thumb"><img loading="lazy" src="' + esc(thumb) + '" alt="">';
      if (v.isShort) html += '<span class="short-tag">SHORTS</span>';
      if (v.durationText) html += '<span class="dur">' + esc(v.durationText) + '</span>';
      html += '</div><div class="card-body">';
      html += '<a class="card-title" href="' + esc(url) + '" target="_blank" rel="noopener">' + esc(v.title || '(untitled)') + '</a>';
      html += '<div class="card-meta">' + esc(metaParts.join(' · ')) + '</div>';
      html += '<div class="badges"><span class="' + tierClass(v.tier) + '">' + esc(badgeTextFor(v)) + '</span>';
      if (typeof v.score === 'number') html += '<span class="badge-pill chip">score ' + esc(v.score) + '</span>';
      if (v.savedAt) html += '<span class="saved-date">saved ' + esc(fmtDate(v.savedAt)) + '</span>';
      html += '</div>';
      html += '<div class="card-actions">';
      html += '<button class="btn primary" data-action="analyze" data-id="' + esc(v.videoId) + '" type="button">✨ Deconstruct</button>';
      html += '<button class="btn" data-action="copy" data-id="' + esc(v.videoId) + '" type="button">📋 Copy title</button>';
      html += '<a class="btn" href="' + esc(url) + '" target="_blank" rel="noopener">▶ Open</a>';
      html += '<button class="btn" data-action="cloud" data-id="' + esc(v.videoId) + '" type="button">☁️ Cloud</button>';
      html += '<button class="btn danger" data-action="remove" data-id="' + esc(v.videoId) + '" type="button">Remove</button>';
      html += '</div></div></article>';
    }
    grid.innerHTML = html;
  }

  function findVideo(id) {
    for (var i = 0; i < state.swipe.length; i++) if (String(state.swipe[i].videoId) === String(id)) return state.swipe[i];
    var keys = Object.keys(state.snapshots);
    for (var k = 0; k < keys.length; k++) {
      var snap = state.snapshots[keys[k]];
      var vs = (snap && snap.videos) || [];
      for (var j = 0; j < vs.length; j++) if (String(vs[j].videoId) === String(id)) return Object.assign({ channelName: snap.channelName || '' }, vs[j]);
    }
    return null;
  }

  function removeSwipe(id) {
    state.swipe = state.swipe.filter(function (v) { return String(v.videoId) !== String(id); });
    var o = {}; o[KEYS.swipe] = state.swipe;
    return setStorage(o).then(function () { renderSwipe(); toast('Removed from Swipe File'); });
  }

  function copyText(text, label) {
    if (!text) { toast('Nothing to copy'); return; }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { toast(label || 'Copied'); }).catch(function () { toast('Copy failed'); });
    } else { toast('Copy failed'); }
  }

  // --------------------------------------------------------- snapshots -----
  function renderSnapshots() {
    var keys = Object.keys(state.snapshots);
    var listEl = $('snapshotList');
    var emptyEl = $('snapshotEmpty');
    if (!keys.length) {
      listEl.innerHTML = '';
      emptyEl.hidden = false;
      return;
    }
    emptyEl.hidden = true;
    keys.sort(function (a, b) { return new Date((state.snapshots[b] || {}).takenAt || 0).getTime() - new Date((state.snapshots[a] || {}).takenAt || 0).getTime(); });
    var html = '';
    for (var i = 0; i < keys.length; i++) {
      var snap = state.snapshots[keys[i]] || {};
      var vids = (snap.videos || []).filter(function (v) { return v && (v.tier === 'outlier' || v.tier === 'viral' || (typeof v.multiplier === 'number' && v.multiplier >= 3)); });
      vids.sort(function (a, b) { return (b.multiplier || 0) - (a.multiplier || 0); });
      html += '<article class="snapshot-card" data-key="' + esc(keys[i]) + '">';
      html += '<div class="snapshot-head"><span class="snapshot-name">' + esc(snap.channelName || snap.handle || snap.key || keys[i]) + '</span>';
      html += '<span class="snapshot-meta">' + esc((snap.handle || '') + ' · snapshot ' + fmtDate(snap.takenAt) + ' · ' + (snap.count || 0) + ' videos · ' + (snap.outlierCount || 0) + ' outliers') + '</span>';
      html += '<button class="btn danger" style="margin-left:auto" data-action="delete-snapshot" data-key="' + esc(keys[i]) + '" type="button">Delete</button></div>';
      if (vids.length) {
        html += '<div class="snapshot-top">';
        for (var j = 0; j < vids.length && j < 5; j++) {
          var v = vids[j];
          var url = v.isShort ? 'https://www.youtube.com/shorts/' + v.videoId : 'https://www.youtube.com/watch?v=' + v.videoId;
          html += '<div class="row-item"><span class="' + tierClass(v.tier) + '">' + esc(badgeTextFor(v)) + '</span><a href="' + esc(url) + '" target="_blank" rel="noopener">' + esc(v.title || v.videoId) + '</a></div>';
        }
        html += '</div>';
      } else {
        html += '<div class="snapshot-meta">No outlier videos in this snapshot.</div>';
      }
      html += '</article>';
    }
    listEl.innerHTML = html;
  }

  // ---------------------------------------------------------- analyzer -----
  function renderAnalyzer() {
    var pro = isPro();
    $('proGate').hidden = pro;
    $('analyzerForm').hidden = !pro;
    if (!pro) return;

    var sel = $('videoSelect');
    var options = ['<option value="">— Paste manually below —</option>'];
    for (var i = 0; i < state.swipe.length; i++) {
      var v = state.swipe[i];
      var label = (v.title || v.videoId) + (typeof v.multiplier === 'number' ? '  [' + badgeTextFor(v) + ']' : '');
      options.push('<option value="' + esc(v.videoId) + '">' + esc(label.slice(0, 110)) + '</option>');
    }
    sel.innerHTML = options.join('');
    var selected = state.selectedVideoId;
    if (selected && !state.swipe.some(function (v) { return String(v.videoId) === String(selected); })) {
      var extra = findVideo(selected);
      if (extra) {
        sel.innerHTML += '<option value="' + esc(selected) + '">' + esc(((extra.title || selected) + '  [' + badgeTextFor(extra) + ']').slice(0, 110)) + '</option>';
      }
    }
    if (selected) sel.value = selected;

    var provider = ai.normalizeProvider(state.settings.provider);
    $('providerSelect').value = provider;
    $('modelInput').value = state.settings.model || ai.PROVIDERS[provider].defaultModel;
    $('keyInput').value = state.settings.keys[provider] || '';
    if (!$('myChannelInput').value) $('myChannelInput').value = state.settings.myChannel || '';
    if (!$('languageSelect').dataset.touched) $('languageSelect').value = state.settings.language || '';

    if (selected) fillAnalyzerFromVideo(selected);
  }

  function fillAnalyzerFromVideo(id) {
    var v = findVideo(id);
    if (!v) return;
    state.selectedVideoId = String(id);
    $('titleInput').value = v.title || '';
    $('descInput').value = v.description || '';
    if (!$('transcriptInput').dataset.touched) $('transcriptInput').value = v.transcript || '';
    $('channelInput').value = v.channelName || '';
    $('viewsInput').value = typeof v.views === 'number' ? v.views : '';
    $('multInput').value = typeof v.multiplier === 'number' ? v.multiplier : '';
    $('ageInput').value = typeof v.ageDays === 'number' ? v.ageDays : '';
    $('formatSelect').value = v.isShort ? 'shorts' : 'longform';
  }

  function setAnalyzeError(msg) {
    var el = $('analyzeError');
    if (!msg) { el.hidden = true; el.textContent = ''; return; }
    el.hidden = false;
    el.textContent = msg;
  }

  function renderResult(parsed) {
    var box = $('analyzerResult');
    if (!parsed) {
      box.innerHTML = '<div class="result-empty"><div class="emoji">🎬</div><p>Your <b>first-15-second hook pattern</b>, <b>5 title formulas</b> and <b>3 scripts</b> will appear here.</p></div>';
      return;
    }
    if (!parsed.ok) {
      box.innerHTML = '<div class="result-block"><h3>Raw AI reply</h3><p class="muted small">' + esc(parsed.error || '') + '</p><pre class="raw-reply">' + esc(parsed.raw || '') + '</pre></div>';
      return;
    }
    var html = '';
    html += '<div class="result-block"><h3>🎣 First 15-second hook</h3><div class="hook-text">' + esc(parsed.hook15s || '—') + '</div>';
    if (parsed.hookPattern) html += '<p class="muted" style="margin:8px 0 0;font-size:13px">' + esc(parsed.hookPattern) + '</p>';
    html += '</div>';

    if (parsed.whyItWorked) {
      html += '<div class="result-block"><h3>💡 Why it worked</h3><p style="margin:0;font-size:13px;color:#cbd5e1">' + esc(parsed.whyItWorked) + '</p></div>';
    }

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

    box.innerHTML = html;
  }

  function runAnalyze() {
    if (state.busy) return;
    if (!isPro()) { setAnalyzeError('TubeRadar Pro is required for the AI Deconstructor.'); return; }
    var provider = ai.normalizeProvider($('providerSelect').value);
    var model = ($('modelInput').value || '').trim() || ai.PROVIDERS[provider].defaultModel;
    var key = ($('keyInput').value || '').trim();
    var title = ($('titleInput').value || '').trim();
    var transcript = ($('transcriptInput').value || '').trim();
    if (!key) { setAnalyzeError('Paste your ' + ai.PROVIDERS[provider].label + ' API key first (BYOK).'); return; }
    if (!title && !transcript) { setAnalyzeError('Pick a saved video or paste at least a title / transcript.'); return; }
    setAnalyzeError('');

    saveSettings(function (s) {
      s.provider = provider;
      s.model = model;
      s.keys[provider] = key;
    });

    var num = function (id) {
      var val = $(id).value;
      if (val === '' || val === null || val === undefined) return null;
      var n = Number(val);
      return isFinite(n) ? n : null;
    };
    var video = {
      videoId: state.selectedVideoId || '',
      title: title,
      description: ($('descInput').value || '').trim(),
      transcript: transcript,
      channelName: ($('channelInput').value || '').trim(),
      views: num('viewsInput'),
      multiplier: num('multInput'),
      ageDays: num('ageInput'),
      isShort: $('formatSelect').value === 'shorts'
    };
    var built = promptLib.buildAnalyzerPrompt(video, {
      myChannel: ($('myChannelInput').value || '').trim(),
      language: $('languageSelect').value
    });
    if (($('myChannelInput').value || '').trim()) {
      saveSettings(function (s) { s.myChannel = $('myChannelInput').value.trim(); });
    }

    state.busy = true;
    var btn = $('analyzeBtn');
    btn.disabled = true;
    btn.textContent = '✨ Deconstructing with ' + ai.PROVIDERS[provider].label + '…';
    send({ type: 'FETCH_AI', provider: provider, model: model, apiKey: key, system: built.system, user: built.user, maxTokens: 3200 }).then(function (res) {
      state.busy = false;
      btn.disabled = false;
      btn.textContent = '✨ Deconstruct this outlier (BYOK)';
      if (!res || !res.ok) {
        setAnalyzeError('AI provider error: ' + ((res && res.error) || 'unknown error'));
        return;
      }
      var parsed = promptLib.parseResponse(res.text || '');
      state.lastResult = parsed;
      renderResult(parsed);
      var box = $('analyzerResult');
      if (box && box.scrollIntoView) box.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  // ---------------------------------------------- Creative Archive Cloud ---
  function paintCloudStatus(text, kind) {
    var el = $('cloudSettingsStatus');
    if (!el) return;
    el.textContent = text || '';
    el.className = 'status' + (kind === 'ok' ? ' ok' : kind === 'err' ? ' err' : '');
    el.style.color = kind === 'warn' ? '#fcd34d' : '';
  }
  function setCloudStatus(text, kind) {
    cloudStatus = { text: text || '', kind: kind || '' };
    paintCloudStatus(cloudStatus.text, cloudStatus.kind);
  }
  function renderCloudSettings() {
    var cfg = cloud.normalizeConfig(state.settings.cloud);
    if ($('cloudTokenInput')) $('cloudTokenInput').value = cfg.boardToken;
    if ($('cloudLicenseInput')) $('cloudLicenseInput').value = cfg.licenseKey;
    var shareRow = $('cloudShareRow');
    if (shareRow) {
      if (cfg.boardSlug) {
        shareRow.hidden = false;
        shareRow.innerHTML = 'Share link: <a href="https://creative-archive.my99lover.workers.dev/board/' + esc(cfg.boardSlug) + '" target="_blank" rel="noopener">/board/' + esc(cfg.boardSlug) + '</a>';
      } else {
        shareRow.hidden = true;
        shareRow.textContent = '';
      }
    }
    if (cloudStatus.text) paintCloudStatus(cloudStatus.text, cloudStatus.kind);
    else if (cfg.boardToken) paintCloudStatus('✓ Cloud Archive connected' + (cfg.boardSlug ? ' · board /' + cfg.boardSlug : ''), 'ok');
    else paintCloudStatus('Not connected — paste a board token or create a free board.', '');
  }
  function saveCloudSettingsFromInputs() {
    var token = ($('cloudTokenInput').value || '').trim();
    var licenseKey = ($('cloudLicenseInput').value || '').trim();
    return saveSettings(function (s) {
      s.cloud = cloud.normalizeConfig({
        baseUrl: cloud.BASE_URL,
        boardToken: token,
        licenseKey: licenseKey,
        boardSlug: (s.cloud && s.cloud.boardSlug) || '',
        clientId: (s.cloud && s.cloud.clientId) || cloud.makeClientId()
      });
    }).then(function () {
      if (token) setCloudStatus('✓ Cloud settings saved — token connected.', 'ok');
      else setCloudStatus('Token cleared — Cloud save is off.', '');
      renderCloudSettings();
      toast(token ? 'Cloud Archive connected' : 'Cloud settings saved');
    });
  }
  function createCloudBoard() {
    var name = ($('cloudBoardNameInput').value || '').trim() || 'TubeRadar Cloud Board';
    var btn = $('cloudCreateBoardBtn');
    btn.disabled = true; btn.textContent = 'Creating…';
    var cfg = cloud.normalizeConfig(state.settings.cloud);
    var clientId = cfg.clientId || cloud.makeClientId();
    send({ type: 'CLOUD_CREATE_BOARD', config: cfg, name: name, clientId: clientId }).then(function (res) {
      btn.disabled = false; btn.textContent = '＋ Create free board';
      if (res && res.ok && res.board && res.token) {
        saveSettings(function (s) {
          s.cloud = cloud.normalizeConfig({ baseUrl: cloud.BASE_URL, boardToken: res.token, licenseKey: cfg.licenseKey, boardSlug: res.board.slug, clientId: clientId });
        }).then(function () {
          $('cloudBoardNameInput').value = '';
          setCloudStatus('✓ Free board created — share link /board/' + res.board.slug + ' · token saved.', 'ok');
          renderCloudSettings();
          toast('Creative Archive board connected ✓');
        });
      } else if (res && res.code === 'FREE_BOARD_LIMIT') {
        setCloudStatus('✗ ' + (res.error || 'Your free board is already in use.'), 'err');
        toast('Free board already used — open Creative Archive to upgrade');
      } else {
        setCloudStatus('✗ ' + ((res && res.error) || 'Could not create board'), 'err');
      }
    });
  }
  function testCloudConnection() {
    var cfg = cloud.normalizeConfig(state.settings.cloud);
    if (!cfg.boardToken) { setCloudStatus('Paste a board token first.', 'err'); return; }
    if (!cfg.boardSlug) { setCloudStatus('Token saved. Press “☁️ Save to Cloud Archive” on a video to verify it (share link appears after the first save).', ''); return; }
    send({ type: 'CLOUD_BOARD_STATUS', config: cfg }).then(function (res) {
      if (res && res.ok && res.board) {
        var b = res.board;
        setCloudStatus('✓ Connected · ' + b.name + ' · ' + b.itemCount + (b.isCloud ? ' items (Cloud unlimited)' : '/' + b.limit + ' items (free)'), 'ok');
      } else setCloudStatus('✗ ' + ((res && res.error) || 'Board not found'), 'err');
    });
  }
  function disconnectCloud() {
    saveSettings(function (s) {
      s.cloud = cloud.normalizeConfig({ baseUrl: cloud.BASE_URL, boardToken: '', licenseKey: (s.cloud && s.cloud.licenseKey) || '', boardSlug: '', clientId: (s.cloud && s.cloud.clientId) || cloud.makeClientId() });
    }).then(function () {
      setCloudStatus('Disconnected from Cloud Archive (token removed from this device).', '');
      renderCloudSettings();
      toast('Cloud Archive disconnected');
    });
  }
  function cloudSaveItems(videos) {
    var cfg = cloud.normalizeConfig(state.settings.cloud);
    if (!cfg.boardToken) {
      toast('Set your Creative Archive board token in Settings first');
      if (state.activeTab !== 'settings') { location.hash = '#settings'; }
      setTimeout(function () { if ($('cloudTokenInput')) $('cloudTokenInput').focus(); }, 60);
      return Promise.resolve({ ok: false, error: 'Board token not set' });
    }
    var items = cloud.mapVideosToItems(videos);
    if (!items.length) { toast('No videos to save to Cloud Archive'); return Promise.resolve({ ok: false, error: 'No videos' }); }
    var chunks = cloud.chunkItems(items, cloud.MAX_BATCH);
    var totalSaved = 0, last = null, limitReached = false, errors = [], lastBoard = null;
    return chunks.reduce(function (p, chunk) {
      return p.then(function () {
        return send({ type: 'CLOUD_SAVE_ITEMS', config: cfg, items: chunk }).then(function (res) {
          last = res;
          if (res && res.board) lastBoard = res.board;
          if (res && res.ok) {
            totalSaved += res.savedCount || 0;
            if (res.limitReached) limitReached = true;
          } else {
            errors.push((res && res.error) || 'Cloud save failed');
            if (res && res.code === 'FREE_ITEM_LIMIT') limitReached = true;
          }
        });
      });
    }, Promise.resolve()).then(function () {
      if (lastBoard && lastBoard.slug && lastBoard.slug !== ((state.settings.cloud || {}).boardSlug || '')) {
        saveSettings(function (s) { s.cloud = cloud.normalizeConfig(Object.assign({}, s.cloud || {}, { boardSlug: lastBoard.slug })); });
      }
      if (totalSaved > 0) {
        toast('☁️ Saved ' + totalSaved + ' to Creative Archive' + (last && last.shareUrl ? ' · share link ready' : ''));
        setCloudStatus('✓ Saved ' + totalSaved + ' video(s) to Cloud Archive' + (last && last.shareUrl ? ' · ' + last.shareUrl : ''), 'ok');
      }
      if (limitReached) {
        toast('Free board full (10 items) — unlock Cloud for unlimited saves');
        setCloudStatus('Free board limit reached (10 items). Paste a Cloud license key above to unlock unlimited saves.', 'warn');
      } else if (errors.length && totalSaved === 0) {
        toast('Cloud save failed: ' + errors[0]);
        setCloudStatus('✗ ' + errors[0], 'err');
      }
      if (state.activeTab === 'settings') renderCloudSettings();
      return { ok: totalSaved > 0, savedCount: totalSaved, limitReached: limitReached, error: errors[0] || null, shareUrl: last && last.shareUrl || null };
    });
  }

  // ---------------------------------------------------------- settings -----
  function renderSettings() {
    var provider = ai.normalizeProvider(state.settings.provider);
    $('settingsProvider').value = provider;
    $('settingsModel').value = state.settings.model || ai.PROVIDERS[provider].defaultModel;
    $('settingsKey').value = state.settings.keys[provider] || '';
    $('settingsMyChannel').value = state.settings.myChannel || '';
    $('licenseInput').value = (state.license && state.license.key) || '';
    var st = $('licenseStatus');
    if (state.license && state.license.key) {
      if (state.license.valid) {
        st.className = 'status ok';
        st.textContent = '✓ TubeRadar Pro active' + (state.license.email ? ' · ' + state.license.email : '') + ' · checked ' + fmtDate(state.license.checkedAt);
      } else {
        st.className = 'status err';
        st.textContent = '✗ ' + (state.license.error || 'Invalid license key');
      }
    } else {
      st.className = 'status';
      st.textContent = 'Free plan — AI Deconstructor and channel snapshot diff are Pro features.';
    }
    renderCloudSettings();
  }

  function activateLicense() {
    var key = ($('licenseInput').value || '').trim();
    if (!key) { toast('Paste your Gumroad license key'); return; }
    var st = $('licenseStatus');
    st.className = 'status';
    st.textContent = 'Verifying with Gumroad…';
    send({ type: 'VERIFY_LICENSE', key: key }).then(function (res) {
      state.license = { key: key, valid: !!(res && res.valid), email: (res && res.email) || '', checkedAt: new Date().toISOString(), error: (res && res.error) || null };
      renderBadge();
      renderSettings();
      if (res && res.valid) toast('TubeRadar Pro activated 🎉');
      else toast('License check failed: ' + ((res && res.error) || 'unknown error'));
    });
  }

  function clearAllData() {
    if (!confirm('Clear the Swipe File, channel snapshots, settings and license cache from this browser?')) return;
    chrome.storage.local.remove([KEYS.swipe, KEYS.snapshots, KEYS.settings, KEYS.license, KEYS.baselines], function () {
      state.swipe = [];
      state.snapshots = {};
      state.settings = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
      state.license = null;
      renderBadge();
      renderActive();
      toast('All TubeRadar data cleared');
    });
  }

  function downloadBlob(filename, content, mime) {
    var blob = new Blob([content], { type: mime });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
  }
  function stamp() { return new Date().toISOString().slice(0, 10).replace(/-/g, ''); }
  function exportCSV() {
    if (!state.swipe.length) { toast('No saved videos to export'); return; }
    downloadBlob('tuberadar-swipe-' + stamp() + '.csv', csvLib.toCSV(state.swipe), 'text/csv;charset=utf-8');
    toast('CSV exported');
  }
  function exportJSON() {
    if (!state.swipe.length) { toast('No saved videos to export'); return; }
    downloadBlob('tuberadar-swipe-' + stamp() + '.json', csvLib.toJSON(state.swipe), 'application/json');
    toast('JSON exported');
  }
  function importJSONFile(file) {
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      var videos = csvLib.parseSwipeJSON(reader.result);
      if (!videos) { toast('Not a valid TubeRadar JSON export'); return; }
      var byId = {};
      state.swipe.forEach(function (v) { byId[String(v.videoId)] = true; });
      var added = 0;
      for (var i = 0; i < videos.length; i++) {
        var v = videos[i];
        if (!v || !v.videoId || byId[String(v.videoId)]) continue;
        byId[String(v.videoId)] = true;
        state.swipe.unshift(v);
        added++;
      }
      var o = {}; o[KEYS.swipe] = state.swipe;
      setStorage(o).then(function () { renderSwipe(); toast('Imported ' + added + ' new videos'); });
    };
    reader.readAsText(file);
  }

  // --------------------------------------------------------------- bind ----
  function bind() {
    var tabs = document.querySelectorAll('.tab');
    for (var i = 0; i < tabs.length; i++) {
      tabs[i].addEventListener('click', function (ev) {
        var tab = ev.currentTarget.getAttribute('data-tab');
        history.replaceState(null, '', '#' + tab);
        switchTab(tab);
      });
    }
    window.addEventListener('hashchange', applyHash);

    $('swipeSearch').addEventListener('input', renderSwipe);
    $('swipeFilter').addEventListener('change', renderSwipe);
    $('swipeGrid').addEventListener('click', function (ev) {
      var btn = ev.target.closest ? ev.target.closest('[data-action]') : null;
      if (!btn) return;
      var action = btn.getAttribute('data-action');
      var id = btn.getAttribute('data-id');
      if (action === 'analyze') { location.hash = '#analyze=' + encodeURIComponent(id); }
      else if (action === 'remove') { removeSwipe(id); }
      else if (action === 'cloud') {
        var cv = findVideo(id);
        if (btn) { btn.disabled = true; btn.textContent = 'Saving…'; }
        cloudSaveItems(cv ? [cv] : []).then(function () { if (btn) { btn.disabled = false; btn.textContent = '☁️ Cloud'; } });
      }
      else if (action === 'copy') {
        var v = findVideo(id);
        copyText(v ? v.title : '', 'Title copied');
      }
    });

    $('snapshotList').addEventListener('click', function (ev) {
      var btn = ev.target.closest ? ev.target.closest('[data-action="delete-snapshot"]') : null;
      if (!btn) return;
      var key = btn.getAttribute('data-key');
      delete state.snapshots[key];
      var o = {}; o[KEYS.snapshots] = state.snapshots;
      setStorage(o).then(function () { renderSnapshots(); toast('Snapshot removed'); });
    });

    $('videoSelect').addEventListener('change', function () {
      var id = $('videoSelect').value;
      if (id) { delete $('transcriptInput').dataset.touched; fillAnalyzerFromVideo(id); }
      else { state.selectedVideoId = ''; }
    });
    $('transcriptInput').addEventListener('input', function () { $('transcriptInput').dataset.touched = '1'; });
    $('languageSelect').addEventListener('change', function () { $('languageSelect').dataset.touched = '1'; });
    $('providerSelect').addEventListener('change', function () {
      var p = ai.normalizeProvider($('providerSelect').value);
      $('modelInput').value = ai.PROVIDERS[p].defaultModel;
      $('keyInput').value = state.settings.keys[p] || '';
    });
    $('analyzeBtn').addEventListener('click', runAnalyze);
    $('analyzerResult').addEventListener('click', function (ev) {
      var btn = ev.target.closest ? ev.target.closest('[data-copy-script]') : null;
      if (!btn || !state.lastResult || !state.lastResult.scripts) return;
      var idx = Number(btn.getAttribute('data-copy-script'));
      var sc = state.lastResult.scripts[idx];
      if (sc) copyText((sc.title ? sc.title + '\n\n' : '') + (sc.hook ? 'Hook: ' + sc.hook + '\n\n' : '') + sc.script, 'Script copied');
    });
    $('gateEnterKey').addEventListener('click', function () { location.hash = '#settings'; });

    $('cloudSaveAllBtn').addEventListener('click', function () {
      if (!state.swipe.length) { toast('No saved videos to send'); return; }
      var btn = $('cloudSaveAllBtn');
      btn.disabled = true; btn.textContent = 'Saving ' + state.swipe.length + '…';
      cloudSaveItems(state.swipe).then(function () { btn.disabled = false; btn.textContent = '☁️ Save to Cloud Archive'; });
    });
    $('cloudSaveSettingsBtn').addEventListener('click', saveCloudSettingsFromInputs);
    $('cloudCreateBoardBtn').addEventListener('click', createCloudBoard);
    $('cloudTestBtn').addEventListener('click', testCloudConnection);
    $('cloudDisconnectBtn').addEventListener('click', disconnectCloud);

    $('exportCsv').addEventListener('click', exportCSV);
    $('exportJson').addEventListener('click', exportJSON);
    $('importJson').addEventListener('change', function (ev) {
      importJSONFile(ev.target.files && ev.target.files[0]);
      ev.target.value = '';
    });

    $('settingsProvider').addEventListener('change', function () {
      var p = ai.normalizeProvider($('settingsProvider').value);
      $('settingsModel').value = ai.PROVIDERS[p].defaultModel;
      $('settingsKey').value = state.settings.keys[p] || '';
    });
    $('saveSettingsBtn').addEventListener('click', function () {
      var p = ai.normalizeProvider($('settingsProvider').value);
      var key = ($('settingsKey').value || '').trim();
      var model = ($('settingsModel').value || '').trim() || ai.PROVIDERS[p].defaultModel;
      var myChannel = ($('settingsMyChannel').value || '').trim();
      saveSettings(function (s) {
        s.provider = p; s.model = model; s.keys[p] = key; s.myChannel = myChannel;
      }).then(function () {
        var st = $('settingsStatus');
        st.className = 'status ok';
        st.textContent = '✓ Settings saved on this device';
        toast('Settings saved');
      });
    });
    $('activateBtn').addEventListener('click', activateLicense);
    $('clearDataBtn').addEventListener('click', clearAllData);
  }

  function init() {
    bind();
    loadState().then(function () {
      renderBadge();
      applyHash();
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
