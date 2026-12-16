/*
 * AI Cite Bridge – license.js
 * Free plan gating (5 sources per thread) and an offline Pro licence-key
 * scaffold.
 *
 * Key format:  ACB1-XXXX-XXXX-XXXX-CCCC
 *   ACB1    product/version tag
 *   XXXX..  12-char payload (Crockford-style alphabet, no I/L/O/0/1)
 *   CCCC    4-char checksum over the payload
 *
 * NOTE (production): an offline checksum blocks typos and casual sharing but
 * is not a payment check. Before selling Pro, plug the payment provider
 * (Paddle / Lemon Squeezy / ExtensionPay / your licence server) into
 * `validateKey` (or its async wrapper `validateKeyAsync`); the storage and UI
 * wiring (`acb.license.v1` in chrome.storage.local) stays the same.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.AiCiteBridge = root.AiCiteBridge || {};
    root.AiCiteBridge.license = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var FREE_LIMIT = 5;
  var PREFIX = 'ACB1';
  var ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // 31 chars, no I L O 0 1
  var KEY_LENGTH = 20;
  var STORAGE_KEY = 'acb.license.v1';

  function fnv1a(str) {
    var h = 0x811c9dc5;
    var s = String(str);
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return h >>> 0;
  }

  function checksumFor(payload) {
    var h = fnv1a('ai-cite-bridge|v1|' + payload);
    var h2 = fnv1a(payload + '|salt|' + (h >>> 0).toString(36));
    var out = '';
    for (var i = 0; i < 4; i++) {
      var chunk = i < 2 ? (h >>> (i * 10)) : (h2 >>> ((i - 2) * 10));
      out += ALPHABET[(chunk & 31) % ALPHABET.length];
    }
    return out;
  }

  function normalizeKey(raw) {
    if (raw == null) return '';
    var s = String(raw).toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (s.length !== KEY_LENGTH || s.slice(0, 4) !== PREFIX) return '';
    return s.slice(0, 4) + '-' + s.slice(4, 8) + '-' + s.slice(8, 12) + '-' + s.slice(12, 16) + '-' + s.slice(16, 20);
  }

  function validateKey(raw) {
    var key = normalizeKey(raw);
    if (!key) {
      var compact = String(raw == null ? '' : raw).trim();
      return { valid: false, key: '', plan: null, reason: compact ? 'format' : 'empty' };
    }
    var flat = key.replace(/-/g, '');
    var payload = flat.slice(4, 16);
    var check = flat.slice(16, 20);
    if (payload.length !== 12 || check.length !== 4) {
      return { valid: false, key: key, plan: null, reason: 'format' };
    }
    for (var i = 0; i < payload.length; i++) {
      if (ALPHABET.indexOf(payload.charAt(i)) === -1) {
        return { valid: false, key: key, plan: null, reason: 'format' };
      }
    }
    if (checksumFor(payload) !== check) {
      return { valid: false, key: key, plan: null, reason: 'checksum' };
    }
    return { valid: true, key: key, plan: 'pro', reason: 'ok' };
  }

  function buildKey(payload) {
    return PREFIX + '-' + payload.slice(0, 4) + '-' + payload.slice(4, 8) + '-' + payload.slice(8, 12) + '-' + checksumFor(payload);
  }

  function randomChars(n) {
    var out = '';
    if (typeof crypto !== 'undefined' && crypto && typeof crypto.getRandomValues === 'function') {
      var buf = new Uint8Array(n);
      crypto.getRandomValues(buf);
      for (var i = 0; i < n; i++) out += ALPHABET[buf[i] % ALPHABET.length];
    } else {
      for (var j = 0; j < n; j++) out += ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
    }
    return out;
  }

  /** Deterministic key from a seed string (vendor tooling / tests). */
  function generateKeyFromSeed(seed) {
    var payload = '';
    for (var i = 0; i < 4; i++) {
      var h = fnv1a('payload|' + String(seed) + '|' + i);
      payload += ALPHABET[((h >>> 0) & 31) % ALPHABET.length];
      payload += ALPHABET[((h >>> 10) & 31) % ALPHABET.length];
      payload += ALPHABET[((h >>> 20) & 31) % ALPHABET.length];
    }
    return buildKey(payload);
  }

  /** Random key (uses crypto.getRandomValues when available). */
  function generateKey() {
    return buildKey(randomChars(12));
  }

  /**
   * Optional async seam for a real payment/licence service.
   * `options.validator(key)` may return `{valid, plan}` or a boolean.
   */
  function validateKeyAsync(raw, options) {
    options = options || {};
    var local = validateKey(raw);
    if (typeof options.validator === 'function') {
      return Promise.resolve().then(function () { return options.validator(local.key || raw); }).then(function (res) {
        if (res && typeof res === 'object') {
          return { valid: !!res.valid, key: local.key || String(raw || '').trim(), plan: res.valid ? (res.plan || 'pro') : null, reason: res.valid ? 'ok' : (res.reason || 'server') };
        }
        return { valid: !!res, key: local.key || String(raw || '').trim(), plan: res ? 'pro' : null, reason: res ? 'ok' : 'server' };
      });
    }
    return Promise.resolve(local);
  }

  /**
   * Mark every source past `limit` as locked for free users.
   * Pure: returns new objects, input untouched.
   */
  function applyFreeLimit(sources, isPro, limit) {
    var lim = limit == null ? FREE_LIMIT : limit;
    var list = Array.isArray(sources) ? sources : [];
    var items = list.map(function (s, i) {
      return Object.assign({}, s, { locked: !isPro && i >= lim });
    });
    var lockedCount = 0;
    for (var j = 0; j < items.length; j++) if (items[j].locked) lockedCount++;
    return {
      items: items,
      total: items.length,
      lockedCount: lockedCount,
      freeLimit: lim,
      isPro: !!isPro
    };
  }

  function isProLicense(stored) {
    if (!stored) return false;
    if (typeof stored === 'string') return validateKey(stored).valid;
    if (stored.plan === 'pro' && stored.key && validateKey(stored.key).valid) return true;
    return false;
  }

  return {
    FREE_LIMIT: FREE_LIMIT,
    PREFIX: PREFIX,
    ALPHABET: ALPHABET,
    STORAGE_KEY: STORAGE_KEY,
    normalizeKey: normalizeKey,
    checksumFor: checksumFor,
    validateKey: validateKey,
    validateKeyAsync: validateKeyAsync,
    generateKey: generateKey,
    generateKeyFromSeed: generateKeyFromSeed,
    applyFreeLimit: applyFreeLimit,
    isProLicense: isProLicense
  };
});
