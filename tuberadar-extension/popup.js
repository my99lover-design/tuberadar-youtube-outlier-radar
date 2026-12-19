/* TubeRadar — popup.js */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };

  function isPro(license) {
    if (!license || !license.valid || !license.key) return false;
    var checked = license.checkedAt ? new Date(license.checkedAt).getTime() : 0;
    return checked > 0 && (Date.now() - checked) < 7 * 86400000;
  }

  function refresh() {
    chrome.storage.local.get(['tuberadar.swipe', 'tuberadar.snapshots', 'tuberadar.license'], function (data) {
      var swipe = Array.isArray(data['tuberadar.swipe']) ? data['tuberadar.swipe'] : [];
      var snapshots = data['tuberadar.snapshots'] || {};
      var license = data['tuberadar.license'] || null;
      $('savedCount').textContent = String(swipe.length);
      $('snapCount').textContent = String(Object.keys(snapshots).length);
      var outliers = swipe.filter(function (v) { return v && (v.tier === 'outlier' || v.tier === 'viral' || (typeof v.multiplier === 'number' && v.multiplier >= 3)); }).length;
      $('outlierCount').textContent = String(outliers);
      var pro = isPro(license);
      $('proBadge').textContent = pro ? 'PRO' : 'FREE';
      $('proBadge').className = pro ? 'badge on' : 'badge';
    });
  }

  $('openStudio').addEventListener('click', function () {
    var url = chrome.runtime.getURL('studio.html') + '#swipe';
    chrome.tabs.query({ url: chrome.runtime.getURL('studio.html') + '*' }, function (tabs) {
      if (tabs && tabs.length) {
        chrome.tabs.update(tabs[0].id, { url: url, active: true });
        if (tabs[0].windowId && chrome.windows) chrome.windows.update(tabs[0].windowId, { focused: true });
      } else {
        chrome.tabs.create({ url: url });
      }
      window.close();
    });
  });

  $('openYouTube').addEventListener('click', function () {
    chrome.tabs.create({ url: 'https://www.youtube.com/' });
    window.close();
  });

  refresh();
})();
