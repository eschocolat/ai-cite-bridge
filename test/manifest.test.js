'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'src');
const manifest = JSON.parse(fs.readFileSync(path.join(SRC, 'manifest.json'), 'utf8'));

test('manifest is MV3 with least-privilege permissions only', () => {
  assert.equal(manifest.manifest_version, 3);
  assert.deepEqual([...manifest.permissions].sort(), ['activeTab', 'scripting', 'storage']);
  assert.equal(manifest.host_permissions, undefined);
  assert.equal(manifest.optional_host_permissions, undefined);
  assert.equal(manifest.content_scripts, undefined);
  assert.equal(manifest.background, undefined);
  assert.equal(manifest.web_accessible_resources, undefined);
  assert.ok(!JSON.stringify(manifest).includes('<all_urls>'));
  assert.ok(!JSON.stringify(manifest).includes('http://*/*'));
  assert.ok(!JSON.stringify(manifest).includes('https://*/*'));
  assert.equal(manifest.minimum_chrome_version, '102');
});

test('manifest listing fields respect Chrome Web Store limits', () => {
  assert.ok(manifest.name.length <= 45, `name is ${manifest.name.length} chars (limit 45)`);
  assert.ok(manifest.description.length <= 132, `description is ${manifest.description.length} chars (limit 132)`);
  assert.match(manifest.version, /^\d+\.\d+\.\d+$/);
  assert.equal(manifest.short_name.length <= 12, true, 'short_name should fit the 12-char toolbar limit');
});

test('every file referenced by manifest exists with the right size', () => {
  const popup = path.join(SRC, manifest.action.default_popup);
  assert.ok(fs.existsSync(popup), 'popup html missing');
  for (const [size, rel] of Object.entries(manifest.icons)) {
    const file = path.join(SRC, rel);
    assert.ok(fs.existsSync(file), 'icon missing: ' + rel);
    const buf = fs.readFileSync(file);
    // PNG magic + IHDR width/height
    assert.equal(buf.slice(1, 4).toString('ascii'), 'PNG');
    const width = buf.readUInt32BE(16);
    const height = buf.readUInt32BE(20);
    assert.equal(width, Number(size));
    assert.equal(height, Number(size));
  }
  assert.equal(manifest.icons['128'], 'icons/icon128.png');
});

test('popup.html loads every runtime module and no inline scripts', () => {
  const html = fs.readFileSync(path.join(SRC, 'popup', 'popup.html'), 'utf8');
  const scripts = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map((m) => m[1]);
  assert.deepEqual(scripts, [
    '../lib/extractor-core.js',
    '../lib/verify.js',
    '../lib/exporters.js',
    '../lib/config.js',
    '../lib/license.js',
    'popup.js'
  ]);
  for (const rel of scripts) {
    assert.ok(fs.existsSync(path.join(SRC, 'popup', rel)), 'missing script ' + rel);
  }
  assert.ok(!/<script>[\s\S]*?<\/script>/.test(html), 'inline script would violate MV3 CSP');
  assert.ok(!/\son\w+=/i.test(html), 'inline event handlers would violate MV3 CSP');
  assert.ok(fs.existsSync(path.join(SRC, 'popup', 'popup.css')));
});

test('files injected with activeTab all exist', () => {
  for (const rel of ['lib/extractor-core.js', 'lib/site-adapters.js', 'content/content.js']) {
    assert.ok(fs.existsSync(path.join(SRC, rel)), 'missing injected file ' + rel);
  }
});
