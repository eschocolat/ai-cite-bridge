#!/usr/bin/env node
/*
 * Vendor tool: generate AI Cite Bridge Pro licence keys (offline checksum
 * format ACB1-XXXX-XXXX-XXXX-XXXX).
 *
 * Usage:
 *   node scripts/generate-license-key.cjs                 # random key
 *   node scripts/generate-license-key.cjs "order-1042"    # deterministic key for an order/customer id
 *   node scripts/generate-license-key.cjs --verify KEY
 *   node scripts/generate-license-key.cjs --batch 5       # 5 random keys (one per line)
 *
 * REMINDER: for paid sales, replace the offline checksum with a real payment /
 * licence provider check (Paddle, Lemon Squeezy, ExtensionPay or your own API)
 * via license.validateKeyAsync(raw, { validator }) — see src/lib/license.js.
 */
'use strict';
const license = require('../src/lib/license.js');

const args = process.argv.slice(2);

if (args[0] === '--verify') {
  const res = license.validateKey(args[1]);
  console.log(JSON.stringify(res, null, 2));
  process.exit(res.valid ? 0 : 1);
}

if (args[0] === '--batch') {
  const n = Math.max(1, Math.min(1000, parseInt(args[1] || '1', 10) || 1));
  for (let i = 0; i < n; i++) console.log(license.generateKey());
  process.exit(0);
}

if (args.length) {
  const key = license.generateKeyFromSeed(args.join(' '));
  console.log(key);
  console.log('verify →', JSON.stringify(license.validateKey(key)));
} else {
  const key = license.generateKey();
  console.log(key);
  console.log('verify →', JSON.stringify(license.validateKey(key)));
}
