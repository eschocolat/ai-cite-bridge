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
