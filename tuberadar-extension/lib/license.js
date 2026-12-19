/* TubeRadar — lib/license.js
 * Gumroad license verification for TubeRadar Pro (product permalink: tuberadar-pro).
 * The verification call is made by the background service worker.
 */
(function (root) {
  'use strict';
  var TubeRadar = (root.TubeRadar = root.TubeRadar || {});

  var PRODUCT_PERMALINK = 'tuberadar-pro';
  var VERIFY_URL = 'https://api.gumroad.com/v2/licenses/verify';
  var CACHE_DAYS = 7;

  function normalizeKey(key) {
    return String(key || '').trim();
  }

  function buildVerifyRequest(licenseKey, productPermalink) {
    var permalink = productPermalink || PRODUCT_PERMALINK;
    var key = normalizeKey(licenseKey);
    return {
      url: VERIFY_URL,
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Accept': 'application/json' },
      body: 'product_permalink=' + encodeURIComponent(permalink) + '&license_key=' + encodeURIComponent(key) + '&increment_uses_count=false'
    };
  }

  function interpretVerifyResponse(json) {
    var data = json || {};
    if (!data.success) {
      return { valid: false, email: '', error: typeof data.message === 'string' ? data.message : 'License key not found' };
    }
    var purchase = data.purchase || {};
    var revoked = !!(purchase.refunded || purchase.chargebacked || purchase.disputed);
    if (revoked) {
      return { valid: false, email: purchase.email || '', error: 'This purchase was refunded or charged back' };
    }
    return { valid: true, email: purchase.email || '', error: null };
  }

  function isCacheFresh(cache, now, maxAgeDays) {
    if (!cache || !cache.key) return false;
    var checked = cache.checkedAt ? new Date(cache.checkedAt).getTime() : 0;
    if (!checked) return false;
    var maxMs = (maxAgeDays || CACHE_DAYS) * 86400000;
    var ref = now instanceof Date ? now.getTime() : (now || Date.now());
    return ref - checked < maxMs && ref - checked >= -3600000;
  }

  TubeRadar.license = {
    PRODUCT_PERMALINK: PRODUCT_PERMALINK,
    VERIFY_URL: VERIFY_URL,
    CACHE_DAYS: CACHE_DAYS,
    normalizeKey: normalizeKey,
    buildVerifyRequest: buildVerifyRequest,
    interpretVerifyResponse: interpretVerifyResponse,
    isCacheFresh: isCacheFresh
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
