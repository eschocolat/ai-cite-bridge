/*
 * AI Cite Bridge – license.js
 * Free plan gating (5 sources per thread) and Pro licence handling.
 *
 * Two kinds of keys are accepted:
 *
 *   1. Lemon Squeezy license keys (production)
 *      Purchased from the Lemon Squeezy checkout. Validated with the public
 *      License API (no API key needed, CORS enabled):
 *        POST https://api.lemonsqueezy.com/v1/licenses/activate
 *        POST https://api.lemonsqueezy.com/v1/licenses/validate
 *        POST https://api.lemonsqueezy.com/v1/licenses/deactivate
 *      Each activation creates an instance named "AI Cite Bridge Chrome";
 *      the returned instance id is stored next to the key so the browser can
 *      re-validate and release its activation slot on deactivate.
 *
 *   2. Offline demo keys (development / demos only)
 *      Format: ACB1-XXXX-XXXX-XXXX-CCCC
 *        ACB1    product/version tag
 *        XXXX..  12-char payload (Crockford-style alphabet, no I/L/O/0/1)
 *        CCCC    4-char checksum over the payload
 *      An offline checksum blocks typos but is NOT a payment check, so only
 *      keys with the ACB1 prefix take this path.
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

  var LEMON_API_BASE = 'https://api.lemonsqueezy.com/v1/licenses';
  var LEMON_INSTANCE_NAME = 'AI Cite Bridge Chrome';
  var LEMON_KEY_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

  /* ------------------------------------------------------------------ *
   * Key classification
   * ------------------------------------------------------------------ */

  /** True when the input is meant to be an offline ACB1 demo key. */
  function looksLikeOfflineKey(raw) {
    var compact = String(raw == null ? '' : raw).toUpperCase().replace(/[^A-Z0-9]/g, '');
    return compact.slice(0, PREFIX.length) === PREFIX;
  }

  /** True when the input has the UUID shape Lemon Squeezy uses for license keys. */
  function looksLikeLemonKey(raw) {
    return LEMON_KEY_RE.test(String(raw == null ? '' : raw).trim());
  }

  /* ------------------------------------------------------------------ *
   * Lemon Squeezy License API
   * ------------------------------------------------------------------ */

  function defaultFetch() {
    return (typeof fetch === 'function') ? fetch.bind(globalThis) : null;
  }

  /**
   * POST a form-encoded request to the Lemon Squeezy License API.
   * Never rejects: resolves to { ok, status, data, error } where `error` is
   * 'network' | 'unavailable' | null.
   */
  function lemonRequest(path, params, options) {
    options = options || {};
    var fetchImpl = options.fetchImpl !== undefined ? options.fetchImpl : defaultFetch();
    if (typeof fetchImpl !== 'function') {
      return Promise.resolve({ ok: false, status: 0, data: null, error: 'unavailable' });
    }
    var body = '';
    var first = true;
    for (var k in params) {
      if (!Object.prototype.hasOwnProperty.call(params, k)) continue;
      var v = params[k];
      if (v == null || v === '') continue;
      body += (first ? '' : '&') + encodeURIComponent(k) + '=' + encodeURIComponent(String(v));
      first = false;
    }
    var init = {
      method: 'POST',
      headers: {
        'Accept': 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: body
    };
    return Promise.resolve()
      .then(function () { return fetchImpl(LEMON_API_BASE + path, init); })
      .then(function (res) {
        var status = res && typeof res.status === 'number' ? res.status : 0;
        return Promise.resolve()
          .then(function () { return (res && typeof res.json === 'function') ? res.json() : null; })
          .then(function (data) {
            return { ok: status >= 200 && status < 300, status: status, data: data || null, error: null };
          }, function () {
            return { ok: status >= 200 && status < 300, status: status, data: null, error: null };
          });
      }, function () {
        return { ok: false, status: 0, data: null, error: 'network' };
      });
  }

  function mapLemonError(message, status) {
    var m = String(message || '').toLowerCase();
    if (!m) {
      if (status === 429) return 'rate_limited';
      if (status === 0) return 'network';
      return 'server';
    }
    if (m.indexOf('license_key not found') !== -1 || m.indexOf('license key not found') !== -1) return 'license_key_not_found';
    if (m.indexOf('instance_id not found') !== -1 || m.indexOf('instance not found') !== -1) return 'instance_not_found';
    if (m.indexOf('disabled') !== -1) return 'license_key_disabled';
    if (m.indexOf('expired') !== -1) return 'license_key_expired';
    if (m.indexOf('subscription') !== -1 && m.indexOf('active') !== -1) return 'subscription_inactive';
    if (m.indexOf('activation limit') !== -1) return 'activation_limit_reached';
    return 'server';
  }

  function lemonFailureReason(res, fallback) {
    if (!res) return fallback || 'server';
    if (res.error === 'network') return 'network';
    if (res.error === 'unavailable') return 'unavailable';
    if (res.status === 429) return 'rate_limited';
    var msg = res.data && typeof res.data.error === 'string' ? res.data.error : '';
    if (msg) return mapLemonError(msg, res.status);
    return fallback || 'server';
  }

  /**
   * POST /v1/licenses/activate with instance_name "AI Cite Bridge Chrome".
   * Resolves to { activated, instanceId, status, activationLimit, activationUsage, error }.
   */
  function lemonActivate(licenseKey, options) {
    options = options || {};
    var instanceName = options.instanceName || LEMON_INSTANCE_NAME;
    return lemonRequest('/activate', { license_key: licenseKey, instance_name: instanceName }, options).then(function (res) {
      var data = res.data || {};
      if (res.ok && data.activated === true) {
        var lk = data.license_key || {};
        var inst = data.instance || {};
        return {
          activated: true,
          instanceId: inst.id || null,
          status: lk.status || 'active',
          activationLimit: lk.activation_limit != null ? lk.activation_limit : null,
          activationUsage: lk.activation_usage != null ? lk.activation_usage : null,
          error: null
        };
      }
      return { activated: false, instanceId: null, status: null, error: lemonFailureReason(res, 'server') };
    });
  }

  /**
   * POST /v1/licenses/validate (optionally for a specific instance_id).
   * Resolves to { valid, status, activationLimit, activationUsage, error }.
   */
  function lemonValidate(licenseKey, instanceId, options) {
    var params = { license_key: licenseKey };
    if (instanceId) params.instance_id = instanceId;
    return lemonRequest('/validate', params, options || {}).then(function (res) {
      var data = res.data || {};
      var lk = data.license_key || null;
      var status = lk && lk.status ? lk.status : null;
      if (res.ok && data.valid === true) {
        if (status === 'expired') return { valid: false, status: status, error: 'license_key_expired' };
        if (status === 'disabled') return { valid: false, status: status, error: 'license_key_disabled' };
        return {
          valid: true,
          status: status || 'active',
          activationLimit: lk && lk.activation_limit != null ? lk.activation_limit : null,
          activationUsage: lk && lk.activation_usage != null ? lk.activation_usage : null,
          error: null
        };
      }
      return { valid: false, status: status, error: lemonFailureReason(res, 'license_key_not_found') };
    });
  }

  /**
   * POST /v1/licenses/deactivate for a license key instance.
   * Resolves to { deactivated, error }.
   */
  function lemonDeactivate(licenseKey, instanceId, options) {
    return lemonRequest('/deactivate', { license_key: licenseKey, instance_id: instanceId }, options || {}).then(function (res) {
      var data = res.data || {};
      if (res.ok && data.deactivated === true) return { deactivated: true, error: null };
      return { deactivated: false, error: lemonFailureReason(res, 'server') };
    });
  }

  /* ------------------------------------------------------------------ *
   * High-level license operations
   * ------------------------------------------------------------------ */

  /**
   * Activate a key entered by the user.
   * ACB1 keys are checked locally; Lemon Squeezy UUID keys are activated via
   * the License API. Resolves to a validation-shaped result with `provider`.
   */
  function activateKey(raw, options) {
    options = options || {};
    var input = String(raw == null ? '' : raw).trim();
    if (!input) return Promise.resolve({ valid: false, key: '', plan: null, reason: 'empty', provider: null });
    if (looksLikeOfflineKey(input)) {
      var local = validateKey(input);
      if (local.valid) {
        return Promise.resolve({ valid: true, key: local.key, plan: 'pro', reason: 'ok', provider: 'offline-checksum', instanceId: null });
      }
      return Promise.resolve({ valid: false, key: local.key || '', plan: null, reason: local.reason, provider: 'offline-checksum' });
    }
    if (!looksLikeLemonKey(input)) {
      return Promise.resolve({ valid: false, key: '', plan: null, reason: 'format', provider: 'lemonsqueezy' });
    }
    return lemonActivate(input, options).then(function (res) {
      if (res.activated) {
        return {
          valid: true,
          key: input,
          plan: 'pro',
          reason: 'ok',
          provider: 'lemonsqueezy',
          instanceId: res.instanceId,
          licenseStatus: res.status || 'active',
          activationLimit: res.activationLimit,
          activationUsage: res.activationUsage
        };
      }
      return { valid: false, key: input, plan: null, reason: res.error || 'server', provider: 'lemonsqueezy' };
    });
  }

  /**
   * Validate a key or a stored activation.
   * - `options.validator` (optional) overrides everything (legacy seam).
   * - ACB1 keys: local checksum.
   * - Lemon Squeezy keys: POST /v1/licenses/validate (with instance_id when given).
   */
  function validateKeyAsync(raw, options) {
    options = options || {};
    var input = String(raw == null ? '' : raw).trim();
    var local = validateKey(raw);
    if (typeof options.validator === 'function') {
      return Promise.resolve().then(function () { return options.validator(local.key || raw); }).then(function (res) {
        if (res && typeof res === 'object') {
          return { valid: !!res.valid, key: local.key || String(raw || '').trim(), plan: res.valid ? (res.plan || 'pro') : null, reason: res.valid ? 'ok' : (res.reason || 'server') };
        }
        return { valid: !!res, key: local.key || String(raw || '').trim(), plan: res ? 'pro' : null, reason: res ? 'ok' : 'server' };
      });
    }
    if (!input) return Promise.resolve({ valid: false, key: '', plan: null, reason: 'empty' });
    if (looksLikeOfflineKey(input)) return Promise.resolve(local);
    if (!looksLikeLemonKey(input)) return Promise.resolve({ valid: false, key: '', plan: null, reason: 'format' });
    return lemonValidate(input, options.instanceId, options).then(function (res) {
      if (res.valid) {
        return {
          valid: true,
          key: input,
          plan: 'pro',
          reason: 'ok',
          provider: 'lemonsqueezy',
          licenseStatus: res.status,
          activationLimit: res.activationLimit,
          activationUsage: res.activationUsage
        };
      }
      return { valid: false, key: input, plan: null, reason: res.error || 'server', provider: 'lemonsqueezy', licenseStatus: res.status };
    });
  }

  /**
   * Release this browser's activation (POST /v1/licenses/deactivate) and then
   * let the caller clear local storage. Offline ACB1 keys need no API call.
   * Resolves to { ok, provider, reason?, alreadyDeactivated? }.
   */
  function deactivateKey(raw, instanceId, options) {
    var input = String(raw == null ? '' : raw).trim();
    if (!input) return Promise.resolve({ ok: true, provider: null });
    if (looksLikeOfflineKey(input)) return Promise.resolve({ ok: true, provider: 'offline-checksum' });
    if (!looksLikeLemonKey(input)) return Promise.resolve({ ok: true, provider: null });
    if (!instanceId) return Promise.resolve({ ok: false, provider: 'lemonsqueezy', reason: 'instance_not_found' });
    return lemonDeactivate(input, instanceId, options || {}).then(function (res) {
      if (res.deactivated) return { ok: true, provider: 'lemonsqueezy' };
      if (res.error === 'instance_not_found') return { ok: true, provider: 'lemonsqueezy', alreadyDeactivated: true };
      return { ok: false, provider: 'lemonsqueezy', reason: res.error || 'server' };
    });
  }

  /** User-facing explanation for a failed activation / validation reason. */
  function failureMessage(reason) {
    switch (reason) {
      case 'empty': return 'Enter your Pro license key first.';
      case 'format': return 'Keys look like ACB1-XXXX-XXXX-XXXX-XXXX or a Lemon Squeezy key (XXXXXXXX-XXXX-XXXX-XXXX-XXXXXXXXXXXX).';
      case 'checksum': return 'That key is not valid. Check for typos or copy the full key from your receipt.';
      case 'network':
      case 'unavailable': return "Couldn't reach Lemon Squeezy to verify the key. Check your connection and try again.";
      case 'rate_limited': return 'Too many attempts — wait a moment and try again.';
      case 'license_key_not_found': return 'That license key was not found. Check for typos or copy the key from your Lemon Squeezy receipt.';
      case 'license_key_disabled': return 'This license key is disabled.';
      case 'license_key_expired': return 'This license key has expired.';
      case 'subscription_inactive': return "This license key's subscription is not active.";
      case 'activation_limit_reached': return 'This license key has reached its activation limit. Deactivate it on another browser first.';
      case 'instance_not_found': return 'This browser activation is no longer linked to the license key.';
      default: return 'Lemon Squeezy could not verify that key. Try again or copy the key from your receipt.';
    }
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

  /**
   * A stored record is Pro when its plan is 'pro' and the key is either a
   * valid ACB1 offline key or a Lemon Squeezy key that was activated on this
   * browser (provider === 'lemonsqueezy', re-checked with /validate on open).
   */
  function isProLicense(stored) {
    if (!stored) return false;
    if (typeof stored === 'string') return validateKey(stored).valid;
    if (stored.plan !== 'pro' || !stored.key) return false;
    var key = String(stored.key).trim();
    if (looksLikeOfflineKey(key)) return validateKey(key).valid;
    return stored.provider === 'lemonsqueezy' && looksLikeLemonKey(key);
  }

  return {
    FREE_LIMIT: FREE_LIMIT,
    PREFIX: PREFIX,
    ALPHABET: ALPHABET,
    STORAGE_KEY: STORAGE_KEY,
    LEMON_API_BASE: LEMON_API_BASE,
    LEMON_INSTANCE_NAME: LEMON_INSTANCE_NAME,
    normalizeKey: normalizeKey,
    checksumFor: checksumFor,
    validateKey: validateKey,
    validateKeyAsync: validateKeyAsync,
    looksLikeOfflineKey: looksLikeOfflineKey,
    looksLikeLemonKey: looksLikeLemonKey,
    lemonActivate: lemonActivate,
    lemonValidate: lemonValidate,
    lemonDeactivate: lemonDeactivate,
    activateKey: activateKey,
    deactivateKey: deactivateKey,
    failureMessage: failureMessage,
    generateKey: generateKey,
    generateKeyFromSeed: generateKeyFromSeed,
    applyFreeLimit: applyFreeLimit,
    isProLicense: isProLicense
  };
});
