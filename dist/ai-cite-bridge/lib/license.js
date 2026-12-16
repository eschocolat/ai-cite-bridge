/*
 * AI Cite Bridge – license.js
 * Free plan gating (5 sources per thread) and Pro licence handling.
 *
 * Two kinds of keys are accepted:
 *
 *   1. Polar license keys (production)
 *      Purchased from the Polar checkout (Polar is the merchant of record).
 *      Validated with the public customer-portal License API, which needs no
 *      access token and is safe to call from an extension:
 *        POST https://api.polar.sh/v1/customer-portal/license-keys/activate
 *        POST https://api.polar.sh/v1/customer-portal/license-keys/validate
 *        POST https://api.polar.sh/v1/customer-portal/license-keys/deactivate
 *      Every request carries the store's public organization id (and the
 *      product's benefit id on validate) so a key from another store cannot
 *      unlock this extension. Each activation is labelled
 *      "AI Cite Bridge Chrome"; the returned activation id is stored next to
 *      the key so the browser can re-validate and release its slot on
 *      deactivate.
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

  var POLAR_API_BASE = 'https://api.polar.sh/v1/customer-portal/license-keys';
  var POLAR_INSTANCE_LABEL = 'AI Cite Bridge Chrome';
  // Polar keys look like "ACBPRO-1C285B2D-6CE6-4BC7-B8BE-ADB6A7E304DA"; a bare
  // UUID is also accepted (older keys, manual tests).
  var POLAR_KEY_RE = /^(?:[A-Z0-9]{2,12}-)?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

  /** True when the input has the shape Polar uses for license keys (PREFIX-UUID or UUID). */
  function looksLikePolarKey(raw) {
    return POLAR_KEY_RE.test(String(raw == null ? '' : raw).trim());
  }

  /* ------------------------------------------------------------------ *
   * Polar customer-portal License API
   * ------------------------------------------------------------------ */

  function defaultFetch() {
    return (typeof fetch === 'function') ? fetch.bind(globalThis) : null;
  }

  /**
   * Public store identifiers live in config.js: the browser exposes them on
   * globalThis.AiCiteBridge.config (loaded before this file), the tests load
   * the module directly.
   */
  function configValue(name) {
    var cfg = null;
    if (typeof globalThis !== 'undefined' && globalThis.AiCiteBridge && globalThis.AiCiteBridge.config) {
      cfg = globalThis.AiCiteBridge.config;
    }
    if ((!cfg || !cfg[name]) && typeof module === 'object' && module && module.exports) {
      try { cfg = require('./config.js'); } catch (e) { cfg = null; }
    }
    return cfg && cfg[name] ? String(cfg[name]) : '';
  }

  /**
   * POST a JSON request to the Polar customer-portal License API.
   * Never rejects: resolves to { ok, status, data, error } where `error` is
   * 'network' | 'unavailable' | 'unconfigured' | null.
   */
  function polarRequest(path, payload, options) {
    options = options || {};
    var fetchImpl = options.fetchImpl !== undefined ? options.fetchImpl : defaultFetch();
    if (typeof fetchImpl !== 'function') {
      return Promise.resolve({ ok: false, status: 0, data: null, error: 'unavailable' });
    }
    var organizationId = options.organizationId || configValue('POLAR_ORGANIZATION_ID');
    if (!organizationId) {
      return Promise.resolve({ ok: false, status: 0, data: null, error: 'unconfigured' });
    }
    var body = {};
    for (var k in payload) {
      if (!Object.prototype.hasOwnProperty.call(payload, k)) continue;
      if (payload[k] == null) continue;
      body[k] = payload[k];
    }
    body.organization_id = organizationId;
    var init = {
      method: 'POST',
      headers: {
        'Accept': 'application/json',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(body)
    };
    return Promise.resolve()
      .then(function () { return fetchImpl(POLAR_API_BASE + path, init); })
      .then(function (res) {
        var status = res && typeof res.status === 'number' ? res.status : 0;
        var ok = status >= 200 && status < 300;
        return Promise.resolve()
          .then(function () { return (res && typeof res.json === 'function') ? res.json() : null; })
          .then(function (data) {
            return { ok: ok, status: status, data: data || null, error: null };
          }, function () {
            // 204 (deactivate) and non-JSON errors carry no body.
            return { ok: ok, status: status, data: null, error: null };
          });
      }, function () {
        return { ok: false, status: 0, data: null, error: 'network' };
      });
  }

  /**
   * Polar answers failures with { error, detail }. `detail` says which check
   * failed, and a 404 means different things for a bare key and for a stored
   * activation, so the caller passes which one it asked about.
   */
  function mapPolarError(detail, status, context) {
    var m = String(detail || '').toLowerCase();
    if (status === 429) return 'rate_limited';
    if (status === 0) return 'network';
    if (m.indexOf('limit') !== -1 && (m.indexOf('activation') !== -1 || m.indexOf('activations') !== -1)) return 'activation_limit_reached';
    if (m.indexOf('expired') !== -1) return 'license_key_expired';
    if (m.indexOf('revoked') !== -1 || m.indexOf('disabled') !== -1) return 'license_key_disabled';
    if (status === 403) return 'license_key_disabled';
    if (status === 404) return (context && context.activationId) ? 'instance_not_found' : 'license_key_not_found';
    return 'server';
  }

  function polarFailureReason(res, fallback, context) {
    if (!res) return fallback || 'server';
    if (res.error === 'network' || res.error === 'unavailable' || res.error === 'unconfigured') return res.error;
    var data = res.data || {};
    var detail = typeof data.detail === 'string' ? data.detail : (typeof data.error === 'string' ? data.error : '');
    if (detail) return mapPolarError(detail, res.status, context);
    if (res.status === 429 || res.status === 403 || res.status === 404) return mapPolarError('', res.status, context);
    return fallback || 'server';
  }

  /**
   * POST /license-keys/activate with label "AI Cite Bridge Chrome".
   * Resolves to { activated, activationId, instanceId, status, activationLimit, activationUsage, error }.
   */
  function polarActivate(licenseKey, options) {
    options = options || {};
    var label = options.instanceName || POLAR_INSTANCE_LABEL;
    var payload = { key: licenseKey, label: label };
    return polarRequest('/activate', payload, options).then(function (res) {
      var data = res.data || {};
      if (res.ok && data.id) {
        var lk = data.license_key || {};
        return {
          activated: true,
          activationId: data.id,
          instanceId: data.id,
          status: lk.status || 'granted',
          activationLimit: lk.limit_activations != null ? lk.limit_activations : null,
          activationUsage: lk.usage != null ? lk.usage : null,
          error: null
        };
      }
      return { activated: false, activationId: null, instanceId: null, status: null, error: polarFailureReason(res, 'server', {}) };
    });
  }

  /**
   * POST /license-keys/validate (optionally for a stored activation id).
   * Resolves to { valid, status, activationLimit, activationUsage, error }.
   */
  function polarValidate(licenseKey, activationId, options) {
    options = options || {};
    var payload = { key: licenseKey };
    if (activationId) payload.activation_id = activationId;
    var benefitId = options.benefitId || configValue('POLAR_BENEFIT_ID');
    if (benefitId) payload.benefit_id = benefitId;
    return polarRequest('/validate', payload, options).then(function (res) {
      var data = res.data || {};
      if (res.ok && data.status) {
        var status = data.status;
        if (status !== 'granted') {
          return { valid: false, status: status, error: status === 'expired' ? 'license_key_expired' : 'license_key_disabled' };
        }
        if (data.expires_at && Date.parse(data.expires_at) < Date.now()) {
          return { valid: false, status: 'expired', error: 'license_key_expired' };
        }
        return {
          valid: true,
          status: status,
          activationLimit: data.limit_activations != null ? data.limit_activations : null,
          activationUsage: data.usage != null ? data.usage : null,
          error: null
        };
      }
      var known = data.status || null;
      return { valid: false, status: known, error: polarFailureReason(res, 'license_key_not_found', { activationId: activationId }) };
    });
  }

  /**
   * POST /license-keys/deactivate for one activation (204 on success).
   * Resolves to { deactivated, error }.
   */
  function polarDeactivate(licenseKey, activationId, options) {
    return polarRequest('/deactivate', { key: licenseKey, activation_id: activationId }, options || {}).then(function (res) {
      if (res.ok) return { deactivated: true, error: null };
      return { deactivated: false, error: polarFailureReason(res, 'server', { activationId: activationId }) };
    });
  }

  /* ------------------------------------------------------------------ *
   * High-level license operations
   * ------------------------------------------------------------------ */

  /**
   * Activate a key entered by the user.
   * ACB1 keys are checked locally; Polar keys are activated through the
   * customer-portal License API. Resolves to a validation-shaped result with
   * `provider`.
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
    if (!looksLikePolarKey(input)) {
      return Promise.resolve({ valid: false, key: '', plan: null, reason: 'format', provider: 'polar' });
    }
    return polarActivate(input, options).then(function (res) {
      if (res.activated) {
        return {
          valid: true,
          key: input,
          plan: 'pro',
          reason: 'ok',
          provider: 'polar',
          instanceId: res.instanceId,
          licenseStatus: res.status || 'active',
          activationLimit: res.activationLimit,
          activationUsage: res.activationUsage
        };
      }
      return { valid: false, key: input, plan: null, reason: res.error || 'server', provider: 'polar' };
    });
  }

  /**
   * Validate a key or a stored activation.
   * - `options.validator` (optional) overrides everything (legacy seam).
   * - ACB1 keys: local checksum.
   * - Polar keys: POST /license-keys/validate (with the activation id when given).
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
    if (!looksLikePolarKey(input)) return Promise.resolve({ valid: false, key: '', plan: null, reason: 'format' });
    return polarValidate(input, options.instanceId, options).then(function (res) {
      if (res.valid) {
        return {
          valid: true,
          key: input,
          plan: 'pro',
          reason: 'ok',
          provider: 'polar',
          licenseStatus: res.status,
          activationLimit: res.activationLimit,
          activationUsage: res.activationUsage
        };
      }
      return { valid: false, key: input, plan: null, reason: res.error || 'server', provider: 'polar', licenseStatus: res.status };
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
    if (!looksLikePolarKey(input)) return Promise.resolve({ ok: true, provider: null });
    if (!instanceId) return Promise.resolve({ ok: false, provider: 'polar', reason: 'instance_not_found' });
    return polarDeactivate(input, instanceId, options || {}).then(function (res) {
      if (res.deactivated) return { ok: true, provider: 'polar' };
      if (res.error === 'instance_not_found') return { ok: true, provider: 'polar', alreadyDeactivated: true };
      return { ok: false, provider: 'polar', reason: res.error || 'server' };
    });
  }

  /** User-facing explanation for a failed activation / validation reason. */
  function failureMessage(reason) {
    switch (reason) {
      case 'empty': return 'Enter your Pro license key first.';
      case 'format': return 'Keys look like ACB1-XXXX-XXXX-XXXX-XXXX or a Polar license key (ACBPRO-XXXXXXXX-XXXX-XXXX-XXXX-XXXXXXXXXXXX).';
      case 'checksum': return 'That key is not valid. Check for typos or copy the full key from your receipt.';
      case 'network':
      case 'unavailable':
      case 'unconfigured': return "Couldn't reach Polar to verify the key. Check your connection and try again.";
      case 'rate_limited': return 'Too many attempts — wait a moment and try again.';
      case 'license_key_not_found': return 'That license key was not found. Check for typos or copy the key from your Polar receipt.';
      case 'license_key_disabled': return 'This license key is disabled.';
      case 'license_key_expired': return 'This license key has expired.';
      case 'subscription_inactive': return "This license key's subscription is not active.";
      case 'activation_limit_reached': return 'This license key has reached its activation limit. Deactivate it on another browser first.';
      case 'instance_not_found': return 'This browser activation is no longer linked to the license key.';
      default: return 'Polar could not verify that key. Try again or copy the key from your receipt.';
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
   * valid ACB1 offline key or a Polar key that was activated on this browser
   * (provider === 'polar', re-checked with /validate on open).
   */
  function isProLicense(stored) {
    if (!stored) return false;
    if (typeof stored === 'string') return validateKey(stored).valid;
    if (stored.plan !== 'pro' || !stored.key) return false;
    var key = String(stored.key).trim();
    if (looksLikeOfflineKey(key)) return validateKey(key).valid;
    return stored.provider === 'polar' && looksLikePolarKey(key);
  }

  return {
    FREE_LIMIT: FREE_LIMIT,
    PREFIX: PREFIX,
    ALPHABET: ALPHABET,
    STORAGE_KEY: STORAGE_KEY,
    POLAR_API_BASE: POLAR_API_BASE,
    POLAR_INSTANCE_LABEL: POLAR_INSTANCE_LABEL,
    normalizeKey: normalizeKey,
    checksumFor: checksumFor,
    validateKey: validateKey,
    validateKeyAsync: validateKeyAsync,
    looksLikeOfflineKey: looksLikeOfflineKey,
    looksLikePolarKey: looksLikePolarKey,
    polarActivate: polarActivate,
    polarValidate: polarValidate,
    polarDeactivate: polarDeactivate,
    activateKey: activateKey,
    deactivateKey: deactivateKey,
    failureMessage: failureMessage,
    generateKey: generateKey,
    generateKeyFromSeed: generateKeyFromSeed,
    applyFreeLimit: applyFreeLimit,
    isProLicense: isProLicense
  };
});
