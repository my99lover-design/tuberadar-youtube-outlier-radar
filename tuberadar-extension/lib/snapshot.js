/* TubeRadar — lib/snapshot.js
 * Competitor channel snapshots: remember a channel's outlier videos, then on
 * the next visit highlight videos that became NEW outliers ("🆕 NEW OUTLIER").
 */
(function (root) {
  'use strict';
  var TubeRadar = (root.TubeRadar = root.TubeRadar || {});

  function channelKey(ctx) {
    var c = ctx || {};
    if (c.channelId) return 'channel:' + String(c.channelId).trim();
    var handle = String(c.handle || '').trim().toLowerCase().replace(/^@/, '');
    if (handle) return 'handle:' + handle;
    var name = String(c.channelName || '').trim().toLowerCase().replace(/\s+/g, ' ');
    return name ? 'name:' + name : '';
  }

  function isOutlierVideo(v) {
    if (!v) return false;
    if (v.isOutlier === true) return true;
    if (v.tier === 'outlier' || v.tier === 'viral') return true;
    return typeof v.multiplier === 'number' && v.multiplier >= 3;
  }

  function slimVideo(v) {
    var a = v || {};
    return {
      videoId: String(a.videoId || ''),
      title: String(a.title || '').slice(0, 200),
      views: typeof a.views === 'number' ? a.views : null,
      multiplier: typeof a.multiplier === 'number' ? a.multiplier : null,
      tier: a.tier || '',
      isOutlier: isOutlierVideo(a),
      ageDays: typeof a.ageDays === 'number' ? a.ageDays : null,
      isShort: !!a.isShort
    };
  }

  function makeSnapshot(videos, info) {
    var i = info || {};
    var list = (Array.isArray(videos) ? videos : []).filter(function (v) { return v && v.videoId; });
    var ids = [];
    var slim = [];
    var seen = {};
    var outlierIds = [];
    for (var k = 0; k < list.length; k++) {
      var id = String(list[k].videoId);
      if (seen[id]) continue;
      seen[id] = true;
      ids.push(id);
      var s = slimVideo(list[k]);
      slim.push(s);
      if (s.isOutlier) outlierIds.push(id);
    }
    var key = i.key || channelKey(i);
    return {
      key: key,
      channelId: i.channelId || '',
      handle: i.handle || '',
      channelName: i.channelName || '',
      takenAt: new Date(i.now || Date.now()).toISOString(),
      count: ids.length,
      videoIds: ids,
      outlierIds: outlierIds,
      outlierCount: outlierIds.length,
      videos: slim
    };
  }

  /**
   * diff(prevSnapshot, currentVideos)
   *   added       — video IDs seen now that were not in the snapshot
   *   newOutliers — added videos whose multiplier is an outlier (>=3x)
   *   removed     — snapshot video IDs no longer on the page
   */
  function diff(prevSnapshot, currentVideos) {
    var prevIds = prevSnapshot && Array.isArray(prevSnapshot.videoIds) ? prevSnapshot.videoIds.map(String) : [];
    var prevSet = {};
    for (var p = 0; p < prevIds.length; p++) prevSet[prevIds[p]] = true;

    var list = (Array.isArray(currentVideos) ? currentVideos : []).filter(function (v) { return v && v.videoId; });
    var currentSet = {};
    var added = [];
    var newOutliers = [];
    var unchanged = [];
    for (var c = 0; c < list.length; c++) {
      var id = String(list[c].videoId);
      if (currentSet[id]) continue;
      currentSet[id] = true;
      if (prevSet[id]) {
        unchanged.push(id);
      } else {
        added.push(list[c]);
        if (isOutlierVideo(list[c])) newOutliers.push(list[c]);
      }
    }
    var removed = [];
    for (var q = 0; q < prevIds.length; q++) {
      if (!currentSet[prevIds[q]]) removed.push(prevIds[q]);
    }
    return {
      added: added,
      newOutliers: newOutliers,
      removed: removed,
      unchanged: unchanged,
      counts: {
        added: added.length,
        newOutliers: newOutliers.length,
        removed: removed.length,
        unchanged: unchanged.length,
        previous: prevIds.length,
        current: Object.keys(currentSet).length
      }
    };
  }

  function hasChanges(d) {
    return !!(d && d.counts && (d.counts.added > 0 || d.counts.removed > 0));
  }

  function newOutlierIds(d) {
    var out = {};
    if (!d || !Array.isArray(d.newOutliers)) return out;
    for (var i = 0; i < d.newOutliers.length; i++) {
      if (d.newOutliers[i] && d.newOutliers[i].videoId) out[String(d.newOutliers[i].videoId)] = true;
    }
    return out;
  }

  TubeRadar.snapshot = {
    channelKey: channelKey,
    isOutlierVideo: isOutlierVideo,
    slimVideo: slimVideo,
    makeSnapshot: makeSnapshot,
    diff: diff,
    hasChanges: hasChanges,
    newOutlierIds: newOutlierIds
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
