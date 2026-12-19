/* TubeRadar — lib/csv.js
 * Swipe-file export helpers: CSV (RFC 4180, spreadsheet-formula guard) + JSON.
 */
(function (root) {
  'use strict';
  var TubeRadar = (root.TubeRadar = root.TubeRadar || {});

  var COLUMNS = [
    'videoId',
    'title',
    'channelName',
    'channelId',
    'url',
    'isShort',
    'views',
    'viewsText',
    'uploadAgeDays',
    'publishedText',
    'outlierMultiplier',
    'outlierTier',
    'outlierScore',
    'baselineMedian',
    'viewsPerSub',
    'durationText',
    'savedAt',
    'sourceUrl'
  ];

  function str(v) {
    return v === null || v === undefined ? '' : String(v);
  }

  function normalizeRow(video) {
    var v = video || {};
    return {
      videoId: str(v.videoId),
      title: str(v.title),
      channelName: str(v.channelName || v.channel || ''),
      channelId: str(v.channelId),
      url: str(v.url || (v.videoId ? 'https://www.youtube.com/watch?v=' + v.videoId : '')),
      isShort: v.isShort ? 'true' : 'false',
      views: v.views === null || v.views === undefined ? '' : str(v.views),
      viewsText: str(v.viewsText),
      uploadAgeDays: v.ageDays === null || v.ageDays === undefined ? (v.days === null || v.days === undefined ? '' : str(v.days)) : str(v.ageDays),
      publishedText: str(v.publishedText),
      outlierMultiplier: v.multiplier === null || v.multiplier === undefined ? '' : str(v.multiplier),
      outlierTier: str(v.tier || ''),
      outlierScore: v.score === null || v.score === undefined ? '' : str(v.score),
      baselineMedian: v.baselineMedian === null || v.baselineMedian === undefined ? '' : str(v.baselineMedian),
      viewsPerSub: v.viewsPerSub === null || v.viewsPerSub === undefined ? '' : str(v.viewsPerSub),
      durationText: str(v.durationText),
      savedAt: str(v.savedAt),
      sourceUrl: str(v.sourceUrl)
    };
  }

  // Spreadsheet formula-injection guard: a cell that starts with = + - @ TAB CR
  // is prefixed with a single quote so Excel / Google Sheets treat it as text.
  function sanitizeFormula(value) {
    var s = str(value);
    if (/^[=+\-@\t\r]/.test(s)) return "'" + s;
    return s;
  }

  function escapeCell(value) {
    var s = sanitizeFormula(value);
    if (/[",\r\n]/.test(s)) {
      return '"' + s.replace(/"/g, '""') + '"';
    }
    return s;
  }

  function toCSV(videos) {
    var list = Array.isArray(videos) ? videos : [];
    var lines = [COLUMNS.map(escapeCell).join(',')];
    for (var i = 0; i < list.length; i++) {
      var row = normalizeRow(list[i]);
      var cells = COLUMNS.map(function (col) { return escapeCell(row[col]); });
      lines.push(cells.join(','));
    }
    return lines.join('\r\n') + '\r\n';
  }

  function toJSON(videos, meta) {
    var list = Array.isArray(videos) ? videos : [];
    var payload = {
      app: 'TubeRadar',
      schema: 'tuberadar.swipe.v1',
      exportedAt: (meta && meta.exportedAt) || new Date().toISOString(),
      count: list.length,
      videos: list
    };
    if (meta && meta.provider) payload.aiProvider = meta.provider;
    return JSON.stringify(payload, null, 2);
  }

  function parseSwipeJSON(text) {
    try {
      var data = JSON.parse(String(text));
      if (data && Array.isArray(data.videos)) return data.videos;
      if (Array.isArray(data)) return data;
    } catch (e) { /* fallthrough */ }
    return null;
  }

  TubeRadar.csv = {
    COLUMNS: COLUMNS,
    normalizeRow: normalizeRow,
    sanitizeFormula: sanitizeFormula,
    escapeCell: escapeCell,
    toCSV: toCSV,
    toJSON: toJSON,
    parseSwipeJSON: parseSwipeJSON
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
