'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const license = require('../src/lib/license.js');

test('generated keys have the ACB1-XXXX-XXXX-XXXX-CCCC shape and validate', () => {
  const key = license.generateKeyFromSeed('demo-customer-001');
  assert.match(key, /^ACB1-(?:[A-HJ-KM-NP-Z2-9]{4}-){3}[A-HJ-KM-NP-Z2-9]{4}$/);
  assert.equal(key.length, 24);
  const res = license.validateKey(key);
  assert.deepEqual(res, { valid: true, key, plan: 'pro', reason: 'ok' });

  // deterministic from seed
  assert.equal(license.generateKeyFromSeed('demo-customer-001'), key);
  assert.notEqual(license.generateKeyFromSeed('demo-customer-002'), key);
});

test('random keys are valid and unique', () => {
  const seen = new Set();
  for (let i = 0; i < 25; i++) {
    const key = license.generateKey();
    assert.equal(license.validateKey(key).valid, true, 'invalid generated key: ' + key);
    seen.add(key);
  }
  assert.equal(seen.size, 25);
});

test('normalizeKey accepts lowercase, spaces and missing dashes', () => {
  const key = license.generateKeyFromSeed('normalise-me');
  const compact = key.replace(/-/g, '').toLowerCase();
  assert.equal(license.normalizeKey(compact), key);
  assert.equal(license.normalizeKey('  ' + key.toLowerCase().replace(/-/g, ' ') + ' '), key);
  assert.equal(license.normalizeKey('ACB1-1234'), '');
  assert.equal(license.normalizeKey('XXXX-AAAA-BBBB-CCCC'), '');
  assert.equal(license.normalizeKey(null), '');
});

test('tampered or malformed keys are rejected with a reason', () => {
  const key = license.generateKeyFromSeed('tamper-test');
  // flip the last payload character, keep checksum → checksum mismatch
  const flat = key.replace(/-/g, '');
  const flippedChar = flat[15] === 'A' ? 'B' : 'A';
  const tampered = flat.slice(0, 15) + flippedChar + flat.slice(16);
  const res = license.validateKey(tampered);
  assert.equal(res.valid, false);
  assert.equal(res.reason, 'checksum');

  assert.equal(license.validateKey('not-a-key').reason, 'format');
  assert.equal(license.validateKey('ACB1-0000-0000-0000-AAAA').reason, 'format'); // 0/1 not in alphabet
  assert.equal(license.validateKey('').reason, 'empty');
  assert.equal(license.validateKey(null).reason, 'empty');
});

test('validateKeyAsync supports plugging in a payment-provider validator', async () => {
  const key = license.generateKeyFromSeed('async-test');
  const local = await license.validateKeyAsync(key);
  assert.equal(local.valid, true);

  const rejected = await license.validateKeyAsync(key, { validator: async () => ({ valid: false, reason: 'subscription_required' }) });
  assert.equal(rejected.valid, false);
  assert.equal(rejected.reason, 'subscription_required');

  const accepted = await license.validateKeyAsync(key, { validator: async () => ({ valid: true, plan: 'pro' }) });
  assert.equal(accepted.valid, true);
  assert.equal(accepted.plan, 'pro');
});

test('applyFreeLimit locks everything past the 5th source for free users only', () => {
  const sources = Array.from({ length: 12 }, (_, i) => ({ id: 's' + i, title: 'Source ' + i }));
  const snapshot = JSON.stringify(sources);

  const free = license.applyFreeLimit(sources, false);
  assert.equal(free.total, 12);
  assert.equal(free.lockedCount, 7);
  assert.equal(free.freeLimit, 5);
  assert.equal(free.isPro, false);
  assert.deepEqual(free.items.map((s) => s.locked), [false, false, false, false, false, true, true, true, true, true, true, true]);
  assert.equal(JSON.stringify(sources), snapshot, 'input must not be mutated');

  const pro = license.applyFreeLimit(sources, true);
  assert.equal(pro.lockedCount, 0);
  assert.ok(pro.items.every((s) => s.locked === false));

  const custom = license.applyFreeLimit(sources, false, 3);
  assert.equal(custom.lockedCount, 9);
  assert.equal(custom.freeLimit, 3);

  const empty = license.applyFreeLimit([], false);
  assert.equal(empty.total, 0);
  assert.equal(empty.lockedCount, 0);
});

test('isProLicense accepts only stored records with a valid key', () => {
  const key = license.generateKeyFromSeed('stored-record');
  assert.equal(license.isProLicense({ key, plan: 'pro' }), true);
  assert.equal(license.isProLicense(key), true);
  assert.equal(license.isProLicense({ key: 'ACB1-AAAA-AAAA-AAAA-AAAA', plan: 'pro' }), false);
  assert.equal(license.isProLicense({ key, plan: 'free' }), false);
  assert.equal(license.isProLicense(null), false);
  assert.equal(license.isProLicense({}), false);
});

/* ------------------------------------------------------------------ *
 * Lemon Squeezy License API
 * ------------------------------------------------------------------ */

const LEMON_KEY = '38b1460a-5104-4067-a91d-77b872934d51';
const INSTANCE_ID = '47596ad9-a811-4ebf-ac8a-03fc7b6d2a17';

function jsonResponse(status, data) {
  return { ok: status >= 200 && status < 300, status, json: async () => data };
}

function captureFetch(handler) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    const record = { url, init, body: new URLSearchParams(init.body) };
    calls.push(record);
    return handler(url, init, record.body);
  };
  return { fetchImpl, calls };
}

test('Lemon Squeezy: activateKey activates a key with instance_name "AI Cite Bridge Chrome"', async () => {
  const { fetchImpl, calls } = captureFetch((url) => {
    assert.equal(url, 'https://api.lemonsqueezy.com/v1/licenses/activate');
    return jsonResponse(200, {
      activated: true,
      error: null,
      license_key: { id: 1, status: 'active', key: LEMON_KEY, activation_limit: 2, activation_usage: 1, expires_at: null },
      instance: { id: INSTANCE_ID, name: 'AI Cite Bridge Chrome', created_at: '2026-12-17T00:00:00.000000Z' },
      meta: { product_name: 'AI Cite Bridge Pro' }
    });
  });

  const res = await license.activateKey('  ' + LEMON_KEY + '  ', { fetchImpl });
  assert.equal(res.valid, true);
  assert.equal(res.provider, 'lemonsqueezy');
  assert.equal(res.key, LEMON_KEY);
  assert.equal(res.instanceId, INSTANCE_ID);
  assert.equal(res.licenseStatus, 'active');
  assert.equal(res.activationLimit, 2);
  assert.equal(res.activationUsage, 1);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.headers['Accept'], 'application/json');
  assert.equal(calls[0].init.headers['Content-Type'], 'application/x-www-form-urlencoded');
  assert.equal(calls[0].body.get('license_key'), LEMON_KEY);
  assert.equal(calls[0].body.get('instance_name'), 'AI Cite Bridge Chrome');
});

test('Lemon Squeezy: activation errors are mapped to friendly reasons', async () => {
  const cases = [
    [400, { activated: false, error: 'This license key has reached the activation limit.' }, 'activation_limit_reached'],
    [404, { activated: false, error: 'license_key not found.' }, 'license_key_not_found'],
    [400, { activated: false, error: 'This license key is disabled.' }, 'license_key_disabled'],
    [400, { activated: false, error: 'This license key is expired.' }, 'license_key_expired'],
    [400, { activated: false, error: "This license key's subscription is not active." }, 'subscription_inactive'],
    [429, {}, 'rate_limited'],
    [500, {}, 'server']
  ];
  for (const [status, body, expected] of cases) {
    const { fetchImpl } = captureFetch(() => jsonResponse(status, body));
    const res = await license.activateKey(LEMON_KEY, { fetchImpl });
    assert.equal(res.valid, false, `status ${status}`);
    assert.equal(res.provider, 'lemonsqueezy');
    assert.equal(res.reason, expected, `status ${status} → ${JSON.stringify(body)}`);
    assert.equal(res.plan, null);
  }
});

test('Lemon Squeezy: network failure, missing fetch and bad JSON never throw', async () => {
  const offline = await license.activateKey(LEMON_KEY, { fetchImpl: async () => { throw new Error('offline'); } });
  assert.equal(offline.valid, false);
  assert.equal(offline.reason, 'network');
  assert.match(license.failureMessage(offline.reason), /Couldn't reach Lemon Squeezy/);

  const unavailable = await license.activateKey(LEMON_KEY, { fetchImpl: null });
  assert.equal(unavailable.valid, false);
  assert.equal(unavailable.reason, 'unavailable');

  const badJson = await license.activateKey(LEMON_KEY, {
    fetchImpl: async () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError('bad json'); } })
  });
  assert.equal(badJson.valid, false);
  assert.equal(badJson.reason, 'server');
});

test('Lemon Squeezy: validateKeyAsync validates a key + instance_id via /v1/licenses/validate', async () => {
  const { fetchImpl, calls } = captureFetch((url, init, body) => {
    assert.equal(url, 'https://api.lemonsqueezy.com/v1/licenses/validate');
    assert.equal(body.get('license_key'), LEMON_KEY);
    assert.equal(body.get('instance_id'), INSTANCE_ID);
    return jsonResponse(200, {
      valid: true,
      error: null,
      license_key: { id: 1, status: 'active', key: LEMON_KEY, activation_limit: 1, activation_usage: 1, expires_at: null },
      instance: { id: INSTANCE_ID, name: 'AI Cite Bridge Chrome' },
      meta: {}
    });
  });

  const res = await license.validateKeyAsync(LEMON_KEY, { instanceId: INSTANCE_ID, fetchImpl });
  assert.equal(res.valid, true);
  assert.equal(res.provider, 'lemonsqueezy');
  assert.equal(res.key, LEMON_KEY);
  assert.equal(res.licenseStatus, 'active');
  assert.equal(res.activationLimit, 1);
  assert.equal(calls.length, 1);

  // Without instance_id (key-only validation) the parameter is omitted
  const keyOnly = captureFetch(() => jsonResponse(200, {
    valid: true, error: null, license_key: { status: 'active', key: LEMON_KEY }, instance: null, meta: {}
  }));
  const res2 = await license.validateKeyAsync(LEMON_KEY, { fetchImpl: keyOnly.fetchImpl });
  assert.equal(res2.valid, true);
  assert.equal(keyOnly.calls[0].body.get('instance_id'), null);
});

test('Lemon Squeezy: validation rejects unknown, disabled, expired and mismatched instances', async () => {
  const notFound = await license.validateKeyAsync(LEMON_KEY, {
    fetchImpl: async () => jsonResponse(404, { valid: false, error: 'license_key not found.' })
  });
  assert.equal(notFound.valid, false);
  assert.equal(notFound.reason, 'license_key_not_found');
  assert.equal(notFound.plan, null);

  const instanceGone = await license.validateKeyAsync(LEMON_KEY, {
    instanceId: INSTANCE_ID,
    fetchImpl: async () => jsonResponse(404, { valid: false, error: 'instance_id not found.' })
  });
  assert.equal(instanceGone.valid, false);
  assert.equal(instanceGone.reason, 'instance_not_found');

  const disabled = await license.validateKeyAsync(LEMON_KEY, {
    fetchImpl: async () => jsonResponse(200, {
      valid: false, error: 'This license key is disabled.', license_key: { status: 'disabled' }
    })
  });
  assert.equal(disabled.valid, false);
  assert.equal(disabled.reason, 'license_key_disabled');

  const expired = await license.validateKeyAsync(LEMON_KEY, {
    fetchImpl: async () => jsonResponse(200, {
      valid: true, error: null, license_key: { status: 'expired' }, instance: { id: INSTANCE_ID }
    })
  });
  assert.equal(expired.valid, false);
  assert.equal(expired.reason, 'license_key_expired');
  assert.equal(expired.licenseStatus, 'expired');
});

test('Lemon Squeezy: deactivateKey releases this browser instance via /v1/licenses/deactivate', async () => {
  const { fetchImpl, calls } = captureFetch((url, init, body) => {
    assert.equal(url, 'https://api.lemonsqueezy.com/v1/licenses/deactivate');
    assert.equal(body.get('license_key'), LEMON_KEY);
    assert.equal(body.get('instance_id'), INSTANCE_ID);
    return jsonResponse(200, {
      deactivated: true, error: null, license_key: { status: 'active', activation_usage: 0 }, meta: {}
    });
  });

  const res = await license.deactivateKey(LEMON_KEY, INSTANCE_ID, { fetchImpl });
  assert.deepEqual(res, { ok: true, provider: 'lemonsqueezy' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].init.method, 'POST');

  // Already removed on the Lemon Squeezy side → treat as deactivated
  const gone = await license.deactivateKey(LEMON_KEY, INSTANCE_ID, {
    fetchImpl: async () => jsonResponse(404, { deactivated: false, error: 'instance_id not found.' })
  });
  assert.equal(gone.ok, true);
  assert.equal(gone.alreadyDeactivated, true);

  // Network failure keeps the local activation (slot not released)
  const offline = await license.deactivateKey(LEMON_KEY, INSTANCE_ID, {
    fetchImpl: async () => { throw new Error('offline'); }
  });
  assert.equal(offline.ok, false);
  assert.equal(offline.reason, 'network');

  // Missing instance id → cannot release; no request is sent
  let called = false;
  const noInstance = await license.deactivateKey(LEMON_KEY, null, { fetchImpl: async () => { called = true; throw new Error('nope'); } });
  assert.equal(noInstance.ok, false);
  assert.equal(noInstance.reason, 'instance_not_found');
  assert.equal(called, false);
});

test('offline ACB1 demo keys keep working locally without calling Lemon Squeezy', async () => {
  let called = false;
  const fetchImpl = async () => { called = true; throw new Error('should not be called'); };
  const key = license.generateKeyFromSeed('offline-demo-customer');

  const ok = await license.activateKey(key.toLowerCase(), { fetchImpl });
  assert.equal(ok.valid, true);
  assert.equal(ok.provider, 'offline-checksum');
  assert.equal(ok.key, key);
  assert.equal(ok.instanceId, null);

  const local = await license.validateKeyAsync(key, { fetchImpl });
  assert.equal(local.valid, true);

  const badChecksum = await license.activateKey('ACB1-AAAA-AAAA-AAAA-AAAA', { fetchImpl });
  assert.equal(badChecksum.valid, false);
  assert.equal(badChecksum.reason, 'checksum');

  const notAKey = await license.activateKey('hello', { fetchImpl });
  assert.equal(notAKey.valid, false);
  assert.equal(notAKey.reason, 'format');

  const empty = await license.activateKey('   ', { fetchImpl });
  assert.equal(empty.reason, 'empty');

  const deact = await license.deactivateKey(key, null, { fetchImpl });
  assert.equal(deact.ok, true);
  assert.equal(called, false, 'offline keys must never hit the network');
});

test('key classification and stored Lemon Squeezy records', () => {
  const offline = license.generateKeyFromSeed('classify');
  assert.equal(license.looksLikeOfflineKey(offline), true);
  assert.equal(license.looksLikeOfflineKey(offline.toLowerCase().replace(/-/g, ' ')), true);
  assert.equal(license.looksLikeOfflineKey('ACB1-1234'), true);
  assert.equal(license.looksLikeOfflineKey(LEMON_KEY), false);
  assert.equal(license.looksLikeLemonKey(LEMON_KEY), true);
  assert.equal(license.looksLikeLemonKey(LEMON_KEY.toUpperCase()), true);
  assert.equal(license.looksLikeLemonKey('not-a-key'), false);

  const record = { key: LEMON_KEY, plan: 'pro', provider: 'lemonsqueezy', instanceId: INSTANCE_ID };
  assert.equal(license.isProLicense(record), true);
  assert.equal(license.isProLicense({ key: LEMON_KEY, plan: 'pro' }), false, 'needs provider lemonsqueezy');
  assert.equal(license.isProLicense({ key: LEMON_KEY, plan: 'free', provider: 'lemonsqueezy' }), false);
  assert.equal(license.isProLicense({ key: LEMON_KEY, plan: 'pro', provider: 'offline-checksum' }), false);
  assert.equal(license.isProLicense(LEMON_KEY), false, 'bare Lemon keys are only trusted after activation');

  // Distinct user-facing messages for each failure reason
  const reasons = ['empty', 'format', 'checksum', 'network', 'rate_limited', 'license_key_not_found',
    'license_key_disabled', 'license_key_expired', 'subscription_inactive', 'activation_limit_reached', 'server'];
  const messages = new Set(reasons.map((r) => license.failureMessage(r)));
  assert.equal(messages.size, reasons.length);
  for (const m of messages) assert.ok(m.length > 10);
});
