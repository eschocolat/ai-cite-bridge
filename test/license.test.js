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
 * Polar customer-portal License API
 * ------------------------------------------------------------------ */

const POLAR_KEY = 'ACBPRO-1C285B2D-6CE6-4BC7-B8BE-ADB6A7E304DA';
const ACTIVATION_ID = '47596ad9-a811-4ebf-ac8a-03fc7b6d2a17';
const ORGANIZATION_ID = '32ba2366-a5cc-41c8-8cba-e68fc25368ff';
const LICENSE_API = 'https://api.polar.sh/v1/customer-portal/license-keys';

function jsonResponse(status, data) {
  return { ok: status >= 200 && status < 300, status, json: async () => data };
}

function captureFetch(handler) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    const record = { url, init, body: init && init.body ? JSON.parse(init.body) : {} };
    calls.push(record);
    return handler(url, init, record.body);
  };
  return { fetchImpl, calls };
}

function grantedKey(overrides) {
  return Object.assign({
    id: 'lk_1',
    created_at: '2026-12-17T00:00:00.000000Z',
    modified_at: null,
    organization_id: ORGANIZATION_ID,
    customer_id: 'cus_1',
    member_id: null,
    benefit_id: '06cd3e5b-40a4-4cf7-b2a1-a68222e5f3b0',
    key: POLAR_KEY,
    display_key: 'ACBPRO-…04DA',
    status: 'granted',
    limit_activations: 3,
    usage: 1,
    limit_usage: null,
    validations: 0,
    last_validated_at: null,
    expires_at: null
  }, overrides || {});
}

test('Polar: activateKey activates a key labelled "AI Cite Bridge Chrome"', async () => {
  const { fetchImpl, calls } = captureFetch((url) => {
    assert.equal(url, LICENSE_API + '/activate');
    return jsonResponse(200, {
      id: ACTIVATION_ID,
      license_key_id: 'lk_1',
      label: 'AI Cite Bridge Chrome',
      meta: {},
      created_at: '2026-12-17T00:00:00.000000Z',
      modified_at: null,
      license_key: grantedKey()
    });
  });

  const res = await license.activateKey('  ' + POLAR_KEY + '  ', { fetchImpl });
  assert.equal(res.valid, true);
  assert.equal(res.provider, 'polar');
  assert.equal(res.key, POLAR_KEY);
  assert.equal(res.instanceId, ACTIVATION_ID);
  assert.equal(res.licenseStatus, 'granted');
  assert.equal(res.activationLimit, 3);
  assert.equal(res.activationUsage, 1);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.headers['Accept'], 'application/json');
  assert.equal(calls[0].init.headers['Content-Type'], 'application/json');
  assert.equal(calls[0].body.key, POLAR_KEY);
  assert.equal(calls[0].body.label, 'AI Cite Bridge Chrome');
  assert.equal(calls[0].body.organization_id, ORGANIZATION_ID);
});

test('Polar: activation errors are mapped to friendly reasons', async () => {
  const cases = [
    [403, { error: 'NotPermitted', detail: 'The activation limit has been reached.' }, 'activation_limit_reached'],
    [404, { error: 'ResourceNotFound', detail: 'License key not found.' }, 'license_key_not_found'],
    [403, { error: 'NotPermitted', detail: 'The license key has been disabled.' }, 'license_key_disabled'],
    [403, { error: 'NotPermitted', detail: 'The license key has been revoked.' }, 'license_key_disabled'],
    [403, { error: 'NotPermitted', detail: 'The license key has expired.' }, 'license_key_expired'],
    [429, {}, 'rate_limited'],
    [500, {}, 'server']
  ];
  for (const [status, body, expected] of cases) {
    const { fetchImpl } = captureFetch(() => jsonResponse(status, body));
    const res = await license.activateKey(POLAR_KEY, { fetchImpl });
    assert.equal(res.valid, false, `status ${status}`);
    assert.equal(res.provider, 'polar');
    assert.equal(res.reason, expected, `status ${status} → ${JSON.stringify(body)}`);
    assert.equal(res.plan, null);
  }
});

test('Polar: network failure, missing fetch and bad JSON never throw', async () => {
  const offline = await license.activateKey(POLAR_KEY, { fetchImpl: async () => { throw new Error('offline'); } });
  assert.equal(offline.valid, false);
  assert.equal(offline.reason, 'network');
  assert.match(license.failureMessage(offline.reason), /Couldn't reach Polar/);

  const unavailable = await license.activateKey(POLAR_KEY, { fetchImpl: null });
  assert.equal(unavailable.valid, false);
  assert.equal(unavailable.reason, 'unavailable');

  const badJson = await license.activateKey(POLAR_KEY, {
    fetchImpl: async () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError('bad json'); } })
  });
  assert.equal(badJson.valid, false);
  assert.equal(badJson.reason, 'server');
});

test('Polar: validateKeyAsync sends key, activation id, benefit and organization', async () => {
  const { fetchImpl, calls } = captureFetch((url, init, body) => {
    assert.equal(url, LICENSE_API + '/validate');
    assert.equal(body.key, POLAR_KEY);
    assert.equal(body.activation_id, ACTIVATION_ID);
    assert.equal(body.organization_id, ORGANIZATION_ID);
    assert.equal(body.benefit_id, '06cd3e5b-40a4-4cf7-b2a1-a68222e5f3b0');
    return jsonResponse(200, grantedKey({ limit_activations: 1, usage: 1 }));
  });

  const res = await license.validateKeyAsync(POLAR_KEY, { instanceId: ACTIVATION_ID, fetchImpl });
  assert.equal(res.valid, true);
  assert.equal(res.provider, 'polar');
  assert.equal(res.key, POLAR_KEY);
  assert.equal(res.licenseStatus, 'granted');
  assert.equal(res.activationLimit, 1);
  assert.equal(calls.length, 1);

  // Without an activation id (key-only validation) the field is omitted
  const keyOnly = captureFetch(() => jsonResponse(200, grantedKey()));
  const res2 = await license.validateKeyAsync(POLAR_KEY, { fetchImpl: keyOnly.fetchImpl });
  assert.equal(res2.valid, true);
  assert.equal(keyOnly.calls[0].body.activation_id, undefined);
});

test('Polar: validation rejects unknown keys, spent activations, disabled and expired keys', async () => {
  const notFound = await license.validateKeyAsync(POLAR_KEY, {
    fetchImpl: async () => jsonResponse(404, { error: 'ResourceNotFound', detail: 'License key not found.' })
  });
  assert.equal(notFound.valid, false);
  assert.equal(notFound.reason, 'license_key_not_found');
  assert.equal(notFound.plan, null);

  const activationGone = await license.validateKeyAsync(POLAR_KEY, {
    instanceId: ACTIVATION_ID,
    fetchImpl: async () => jsonResponse(404, { error: 'ResourceNotFound', detail: 'Activation not found.' })
  });
  assert.equal(activationGone.valid, false);
  assert.equal(activationGone.reason, 'instance_not_found');

  const disabled = await license.validateKeyAsync(POLAR_KEY, {
    fetchImpl: async () => jsonResponse(200, grantedKey({ status: 'disabled' }))
  });
  assert.equal(disabled.valid, false);
  assert.equal(disabled.reason, 'license_key_disabled');

  const revoked = await license.validateKeyAsync(POLAR_KEY, {
    fetchImpl: async () => jsonResponse(200, grantedKey({ status: 'revoked' }))
  });
  assert.equal(revoked.valid, false);
  assert.equal(revoked.reason, 'license_key_disabled');

  const expired = await license.validateKeyAsync(POLAR_KEY, {
    fetchImpl: async () => jsonResponse(200, grantedKey({ status: 'granted', expires_at: '2020-01-01T00:00:00Z' }))
  });
  assert.equal(expired.valid, false);
  assert.equal(expired.reason, 'license_key_expired');
  assert.equal(expired.licenseStatus, 'expired');
});

test('Polar: deactivateKey releases this browser activation with a 204 response', async () => {
  const { fetchImpl, calls } = captureFetch((url, init, body) => {
    assert.equal(url, LICENSE_API + '/deactivate');
    assert.equal(body.key, POLAR_KEY);
    assert.equal(body.activation_id, ACTIVATION_ID);
    assert.equal(body.organization_id, ORGANIZATION_ID);
    return { ok: true, status: 204, json: async () => { throw new SyntaxError('no body'); } };
  });

  const res = await license.deactivateKey(POLAR_KEY, ACTIVATION_ID, { fetchImpl });
  assert.deepEqual(res, { ok: true, provider: 'polar' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].init.method, 'POST');

  // Already removed on the Polar side → treat as deactivated
  const gone = await license.deactivateKey(POLAR_KEY, ACTIVATION_ID, {
    fetchImpl: async () => jsonResponse(404, { error: 'ResourceNotFound', detail: 'Activation not found.' })
  });
  assert.equal(gone.ok, true);
  assert.equal(gone.alreadyDeactivated, true);

  // Network failure keeps the local activation (slot not released)
  const offline = await license.deactivateKey(POLAR_KEY, ACTIVATION_ID, {
    fetchImpl: async () => { throw new Error('offline'); }
  });
  assert.equal(offline.ok, false);
  assert.equal(offline.reason, 'network');

  // Missing activation id → cannot release; no request is sent
  let called = false;
  const noActivation = await license.deactivateKey(POLAR_KEY, null, { fetchImpl: async () => { called = true; throw new Error('nope'); } });
  assert.equal(noActivation.ok, false);
  assert.equal(noActivation.reason, 'instance_not_found');
  assert.equal(called, false);
});

test('offline ACB1 demo keys keep working locally without calling Polar', async () => {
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

test('key classification and stored Polar records', () => {
  const offline = license.generateKeyFromSeed('classify');
  assert.equal(license.looksLikeOfflineKey(offline), true);
  assert.equal(license.looksLikeOfflineKey(offline.toLowerCase().replace(/-/g, ' ')), true);
  assert.equal(license.looksLikeOfflineKey('ACB1-1234'), true);
  assert.equal(license.looksLikeOfflineKey(POLAR_KEY), false);
  assert.equal(license.looksLikePolarKey(POLAR_KEY), true);
  assert.equal(license.looksLikePolarKey(POLAR_KEY.toLowerCase()), true);
  assert.equal(license.looksLikePolarKey('1c285b2d-6ce6-4bc7-b8be-adb6a7e304da'), true);
  assert.equal(license.looksLikePolarKey('not-a-key'), false);

  const record = { key: POLAR_KEY, plan: 'pro', provider: 'polar', instanceId: ACTIVATION_ID };
  assert.equal(license.isProLicense(record), true);
  assert.equal(license.isProLicense({ key: POLAR_KEY, plan: 'pro' }), false, 'needs provider polar');
  assert.equal(license.isProLicense({ key: POLAR_KEY, plan: 'free', provider: 'polar' }), false);
  assert.equal(license.isProLicense({ key: POLAR_KEY, plan: 'pro', provider: 'offline-checksum' }), false);
  assert.equal(license.isProLicense(POLAR_KEY), false, 'bare Polar keys are only trusted after activation');

  // Distinct user-facing messages for each failure reason
  const reasons = ['empty', 'format', 'checksum', 'network', 'rate_limited', 'license_key_not_found',
    'license_key_disabled', 'license_key_expired', 'subscription_inactive', 'activation_limit_reached', 'server'];
  const messages = new Set(reasons.map((r) => license.failureMessage(r)));
  assert.equal(messages.size, reasons.length);
  for (const m of messages) assert.ok(m.length > 10);
});
