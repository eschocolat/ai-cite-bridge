'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const adapters = require('../src/lib/site-adapters.js');
const license = require('../src/lib/license.js');
const { loadPopupDom, loadHtmlFixture, makeFetch, readJson, waitFor, sleep } = require('./helpers.js');

const SRC = path.join(__dirname, '..', 'src');
const SCRIPTS = [
  'lib/extractor-core.js',
  'lib/verify.js',
  'lib/exporters.js',
  'lib/config.js',
  'lib/license.js',
  'popup/popup.js'
];

function extractionFromPerplexityFixture(extraCount) {
  const { window } = loadHtmlFixture('perplexity.html', 'https://www.perplexity.ai/search/how-do-transformers-work');
  const res = adapters.extractSources(window.document, window.location.href);
  const base = res.sources.slice(0, 2).map((s, i) => Object.assign({}, s, { order: i, citationIndex: i + 1 }));
  const extras = [];
  for (let i = 0; i < extraCount; i++) {
    extras.push({
      id: 's_extra' + (i + 1),
      url: 'https://example.org/extra-' + (i + 1),
      title: 'Extra source ' + (i + 1),
      domain: 'example.org',
      doi: '',
      order: base.length + i,
      citationIndex: base.length + i + 1,
      sourceHint: 'test',
      academic: false,
      isRedirect: false
    });
  }
  return {
    supported: true,
    site: 'perplexity',
    siteLabel: 'Perplexity',
    pageUrl: res.pageUrl,
    pageHost: 'perplexity.ai',
    pageTitle: 'How do transformers work? | Perplexity',
    sources: base.concat(extras),
    extractedAt: Date.now()
  };
}

function makeChromeMock(extractionResult, initialStorage) {
  const store = Object.assign({}, initialStorage || {});
  const state = { executeScriptCalls: 0, failWith: null };

  function getStorage(keys) {
    if (keys == null) return Promise.resolve(Object.assign({}, store));
    if (typeof keys === 'string') {
      const o = {};
      if (Object.prototype.hasOwnProperty.call(store, keys)) o[keys] = store[keys];
      return Promise.resolve(o);
    }
    if (Array.isArray(keys)) {
      const o = {};
      for (const k of keys) if (Object.prototype.hasOwnProperty.call(store, k)) o[k] = store[k];
      return Promise.resolve(o);
    }
    const o = {};
    for (const k of Object.keys(keys || {})) o[k] = Object.prototype.hasOwnProperty.call(store, k) ? store[k] : keys[k];
    return Promise.resolve(o);
  }

  const api = {
    storage: {
      local: {
        get: getStorage,
        set(obj) { Object.assign(store, obj); return Promise.resolve(); },
        remove(key) { delete store[key]; return Promise.resolve(); }
      }
    },
    tabs: {
      query() { return Promise.resolve([{ id: 42, url: 'https://www.perplexity.ai/search/how-do-transformers-work' }]); }
    },
    scripting: {
      executeScript(opts) {
        state.executeScriptCalls++;
        if (state.failWith) return Promise.reject(state.failWith);
        return Promise.resolve([{ result: extractionResult }]);
      }
    }
  };
  return { api, store, state };
}

function defaultRoutes() {
  return [
    { match: /api\.crossref\.org\/works\/10\.1038%2Fnature14539/, json: readJson('crossref-doi.json') },
    { match: /api\.openalex\.org\/works\?search=/, json: (url) => {
        const q = decodeURIComponent(url);
        if (q.includes('Attention Is All You Need')) return readJson('openalex-search.json');
        if (q.includes('search=Deep learning')) {
          return { results: [{
            id: 'https://openalex.org/W1', doi: 'https://doi.org/10.1038/nature14539',
            title: 'Deep learning', display_name: 'Deep learning', publication_year: 2015, type: 'article',
            authorships: [
              { author: { display_name: 'Yann LeCun' } },
              { author: { display_name: 'Yoshua Bengio' } },
              { author: { display_name: 'Geoffrey Hinton' } }
            ],
            primary_location: { source: { display_name: 'Nature', host_organization_name: 'Springer Science and Business Media LLC' } },
            biblio: { volume: '521', issue: '7553', first_page: '436', last_page: '444' }
          }] };
        }
        return { results: [] };
      } },
    { match: /api\.crossref\.org\/works\?query\.bibliographic=/, json: (url) => {
        if (decodeURIComponent(url).includes('Attention')) return readJson('crossref-search.json');
        return { message: { items: [] } };
      } },
    { match: /api\.openalex\.org\/works\/https:\/\/doi\.org\//, status: 404, json: {} }
  ];
}

async function setupPopup(extractionResult, options = {}) {
  const dom = loadPopupDom();
  const { window } = dom;
  const chromeMock = makeChromeMock(extractionResult, options.storage);
  window.chrome = chromeMock.api;
  const fetchMock = makeFetch(options.routes || defaultRoutes());
  window.fetch = typeof options.wrapFetch === 'function' ? options.wrapFetch(fetchMock.fetch) : fetchMock.fetch;
  window.HTMLAnchorElement.prototype.click = function () {
    window.__anchorClicks.push({ download: this.download, href: this.href });
  };
  window.__anchorClicks = [];

  const copied = [];
  Object.defineProperty(window.navigator, 'clipboard', {
    value: { writeText: async (text) => { copied.push(text); } },
    configurable: true
  });
  window.URL.createObjectURL = (blob) => { window.__blobs = window.__blobs || []; window.__blobs.push(blob); return 'blob:mock-url'; };
  window.URL.revokeObjectURL = () => {};

  for (const rel of SCRIPTS) {
    window.eval(fs.readFileSync(path.join(SRC, rel), 'utf8'));
  }
  return { dom, window, document: window.document, chromeMock, copied, fetchMock };
}

function rows(document) {
  return Array.from(document.querySelectorAll('#source-list .source-row'));
}

function rowById(document, id) {
  return document.querySelector(`#source-list .source-row[data-id="${id}"]`);
}

function badgeOf(document, id) {
  const row = rowById(document, id);
  return row ? row.querySelector('.badge') : null;
}

async function waitUntilVerified(window, expectedRows) {
  const ok = await waitFor(() => {
    const list = rows(window.document);
    if (list.length !== expectedRows) return false;
    return list.every((r) => {
      const b = r.querySelector('.badge');
      return b && !b.classList.contains('badge-pending');
    });
  }, { timeout: 4000 });
  assert.ok(ok, 'rows did not finish verifying in time');
}

test('popup: extracts sources, verifies with Crossref/OpenAlex, enforces free 5-source limit', async () => {
  const extraction = extractionFromPerplexityFixture(5); // 2 fixture sources + 5 extras = 7
  const { window, document, dom } = await setupPopup(extraction);
  try {
    assert.ok(await waitFor(() => window.__AI_CITE_BRIDGE_POPUP__.state.phase === 'ready'), 'phase never became ready');
    await waitUntilVerified(window, 7);

    assert.equal(rows(document).length, 7);
    assert.equal(document.querySelectorAll('#source-list .source-row.is-locked').length, 2);
    assert.equal(document.querySelectorAll('#source-list .badge-locked').length, 2);
    assert.equal(document.getElementById('limit-banner').hidden, false);
    assert.equal(document.getElementById('limit-title').textContent, '5 of 7 sources included free');
    assert.equal(document.getElementById('selected-count').textContent, '5 selected');
    assert.equal(document.getElementById('toolbar').hidden, false);
    assert.equal(document.getElementById('export-bar').hidden, false);
    assert.equal(document.getElementById('site-sub').textContent, 'Perplexity · 7 sources');

    // verification badges & metadata from real API payloads
    const arxivRow = rows(document).find((r) => r.querySelector('.row-title').textContent === 'Attention Is All You Need');
    const natureRow = rows(document).find((r) => r.querySelector('.row-title').textContent === 'Deep learning');
    assert.ok(arxivRow && natureRow);
    assert.equal(arxivRow.querySelector('.badge').textContent, '✓ Verified');
    assert.equal(arxivRow.querySelector('.badge').className, 'badge badge-verified');
    assert.equal(natureRow.querySelector('.badge').textContent, '✓ Verified');
    assert.match(natureRow.querySelector('.row-meta').textContent, /nature\.com · LeCun et al\. \(2015\) · Nature/);
    assert.match(arxivRow.querySelector('.row-meta').textContent, /arxiv\.org · Vaswani et al\. \(2017\)/);

    const extraRow = rows(document).find((r) => r.querySelector('.row-title').textContent === 'Extra source 1');
    assert.equal(extraRow.querySelector('.badge').textContent, 'Web page');

    // locked rows: checkbox disabled
    const locked = document.querySelector('#source-list .source-row.is-locked');
    assert.equal(locked.querySelector('input[type="checkbox"]').disabled, true);
    assert.equal(locked.querySelector('.badge').textContent, 'Pro');
  } finally {
    dom.window.close();
  }
});

test('popup: copy/download exports only selected unlocked sources in the chosen format', async () => {
  const extraction = extractionFromPerplexityFixture(5);
  const { window, document, dom, copied } = await setupPopup(extraction);
  try {
    assert.ok(await waitFor(() => window.__AI_CITE_BRIDGE_POPUP__.state.phase === 'ready'));
    await waitUntilVerified(window, 7);

    // BibTeX (default)
    document.getElementById('copy-btn').click();
    await sleep(0);
    assert.equal(copied.length, 1);
    assert.ok(copied[0].includes('@inproceedings{vaswani2017attention,'));
    assert.ok(copied[0].includes('@article{lecun2015deep,'));
    assert.equal((copied[0].match(/^@/gm) || []).length, 5, 'only the 5 unlocked sources are exported');
    assert.ok(!copied[0].includes('Extra source 4'));
    assert.ok(copied[0].includes('Extra source 3'));
    assert.match(document.getElementById('toast').textContent, /Copied 5 entries as BibTeX/);

    // RIS
    document.querySelector('.format-tab[data-format="ris"]').click();
    assert.equal(document.getElementById('download-btn').textContent, 'Download .ris');
    document.getElementById('copy-btn').click();
    assert.equal(copied.length, 2);
    assert.ok(copied[1].startsWith('TY  - CONF\r\n'));
    assert.equal((copied[1].match(/ER  - \r\n/g) || []).length, 5);
    assert.ok(copied[1].includes('DO  - 10.1038/nature14539'));
    assert.ok(!copied[1].includes('Extra source 4'));

    // CSL-JSON
    document.querySelector('.format-tab[data-format="csljson"]').click();
    assert.equal(document.getElementById('download-btn').textContent, 'Download .json');
    document.getElementById('copy-btn').click();
    const parsed = JSON.parse(copied[2]);
    assert.equal(parsed.length, 5);
    assert.equal(parsed.find((x) => x.title === 'Deep learning').DOI, '10.1038/nature14539');

    // Download
    document.getElementById('download-btn').click();
    assert.equal(window.__anchorClicks.length, 1);
    assert.match(window.__anchorClicks[0].download, /^ai-cite-bridge-\d{8}\.json$/);
    assert.equal(window.__blobs.length, 1);

    // Unselect the first row → count and export shrink
    const firstRow = rows(document)[0];
    firstRow.querySelector('.row-check input').click();
    assert.equal(document.getElementById('selected-count').textContent, '4 selected');
    assert.equal(document.getElementById('select-all').indeterminate, true);

    document.querySelector('.format-tab[data-format="bibtex"]').click();
    document.getElementById('copy-btn').click();
    const bibAfter = copied[copied.length - 1];
    assert.equal((bibAfter.match(/^@/gm) || []).length, 4);
    assert.ok(!bibAfter.includes('Attention Is All You Need'));

    // Select all toggles every unlocked row
    const selectAll = document.getElementById('select-all');
    selectAll.click();
    assert.equal(document.getElementById('selected-count').textContent, '5 selected');
  } finally {
    dom.window.close();
  }
});

test('popup: Pro license key entry unlocks all sources and deactivation re-locks them', async () => {
  const extraction = extractionFromPerplexityFixture(5);
  const { window, document, dom, chromeMock } = await setupPopup(extraction);
  try {
    assert.ok(await waitFor(() => window.__AI_CITE_BRIDGE_POPUP__.state.phase === 'ready'));
    await waitUntilVerified(window, 7);

    assert.equal(document.getElementById('plan-badge').textContent, 'Free');
    assert.equal(document.querySelectorAll('#source-list .source-row.is-locked').length, 2);

    // open the panel via the plan badge
    document.getElementById('plan-badge').click();
    assert.equal(document.getElementById('pro-panel').hidden, false);

    const input = document.getElementById('license-input');
    const activate = document.getElementById('activate-btn');
    const msg = document.getElementById('license-msg');

    // empty key
    activate.click();
    assert.match(msg.textContent, /Enter your Pro license key/);
    assert.equal(msg.className, 'pro-msg is-error');

    // invalid format
    input.value = 'hello';
    activate.click();
    assert.match(msg.textContent, /Keys look like ACB1-XXXX-XXXX-XXXX-XXXX/);
    assert.equal(window.__AI_CITE_BRIDGE_POPUP__.state.isPro, false);

    // bad checksum
    input.value = 'ACB1-AAAA-AAAA-AAAA-AAAA';
    activate.click();
    assert.match(msg.textContent, /not valid/);
    assert.equal(window.__AI_CITE_BRIDGE_POPUP__.state.isPro, false);

    // valid key (lowercase, no dashes — normalization applies)
    const key = license.generateKeyFromSeed('smoke-test-customer');
    input.value = key.replace(/-/g, '').toLowerCase();
    activate.click();
    assert.ok(await waitFor(() => window.__AI_CITE_BRIDGE_POPUP__.state.isPro === true), 'isPro never became true');

    assert.equal(document.getElementById('plan-badge').textContent, 'Pro ✓');
    assert.equal(document.getElementById('plan-badge').classList.contains('is-pro'), true);
    assert.equal(document.querySelectorAll('#source-list .source-row.is-locked').length, 0);
    assert.equal(document.getElementById('limit-banner').hidden, true);
    assert.equal(document.getElementById('selected-count').textContent, '7 selected');
    assert.equal(chromeMock.store[license.STORAGE_KEY].plan, 'pro');
    assert.equal(chromeMock.store[license.STORAGE_KEY].key, key);
    await sleep(10);

    // export now contains all 7 entries
    document.getElementById('copy-btn').click();
    await sleep(0);
    const lastCopy = document.querySelector('#toast').textContent;
    assert.match(lastCopy, /Copied 7 entries as BibTeX/);

    // deactivate
    document.getElementById('deactivate-btn').click();
    assert.ok(await waitFor(() => window.__AI_CITE_BRIDGE_POPUP__.state.isPro === false));
    assert.equal(document.getElementById('plan-badge').textContent, 'Free');
    assert.equal(document.querySelectorAll('#source-list .source-row.is-locked').length, 2);
    assert.equal(document.getElementById('limit-banner').hidden, false);
    assert.equal(document.getElementById('selected-count').textContent, '5 selected');
    assert.equal(chromeMock.store[license.STORAGE_KEY], undefined);
  } finally {
    dom.window.close();
  }
});

test('popup: a stored Pro license is honoured on the next open', async () => {
  const extraction = extractionFromPerplexityFixture(5);
  const key = license.generateKeyFromSeed('stored-license');
  const storage = {};
  storage[license.STORAGE_KEY] = { key, plan: 'pro', activatedAt: '2026-12-17T00:00:00.000Z' };
  const { window, document, dom } = await setupPopup(extraction, { storage });
  try {
    assert.ok(await waitFor(() => window.__AI_CITE_BRIDGE_POPUP__.state.phase === 'ready'));
    assert.equal(document.getElementById('plan-badge').textContent, 'Pro ✓');
    assert.equal(document.querySelectorAll('#source-list .source-row.is-locked').length, 0);
    assert.equal(document.getElementById('selected-count').textContent, '7 selected');
  } finally {
    dom.window.close();
  }
});

/* ------------------------------------------------------------------ *
 * Lemon Squeezy licence flow in the popup
 * ------------------------------------------------------------------ */

const LEMON_KEY = '38b1460a-5104-4067-a91d-77b872934d51';
const LEMON_INSTANCE = '47596ad9-a811-4ebf-ac8a-03fc7b6d2a17';

function lemonRoute(calls, handler) {
  return async (url, init) => {
    const body = init && init.body ? new URLSearchParams(init.body) : new URLSearchParams();
    calls.push({ url: String(url), body, method: init && init.method, headers: init && init.headers });
    return handler(String(url), body);
  };
}

function installLemonFetch(window, baseFetch, calls, handler) {
  window.fetch = async (url, init) => {
    if (String(url).startsWith('https://api.lemonsqueezy.com/v1/licenses/')) {
      return lemonRoute(calls, handler)(url, init);
    }
    return baseFetch(url, init);
  };
}

function lemonAwareFetch(baseFetch, calls, handler) {
  return async (url, init) => {
    if (String(url).startsWith('https://api.lemonsqueezy.com/v1/licenses/')) {
      return lemonRoute(calls, handler)(url, init);
    }
    return baseFetch(url, init);
  };
}

test('popup: Lemon Squeezy key activates via API with instance_id, then deactivate calls /deactivate', async () => {
  const extraction = extractionFromPerplexityFixture(5);
  const ctx = await setupPopup(extraction);
  const { window, document, dom, chromeMock, fetchMock } = ctx;
  const calls = [];
  installLemonFetch(window, fetchMock.fetch, calls, (url) => {
    if (url.endsWith('/activate')) {
      return { ok: true, status: 200, json: async () => ({
        activated: true, error: null,
        license_key: { status: 'active', key: LEMON_KEY, activation_limit: 1, activation_usage: 1 },
        instance: { id: LEMON_INSTANCE, name: 'AI Cite Bridge Chrome' },
        meta: {}
      }) };
    }
    if (url.endsWith('/deactivate')) {
      return { ok: true, status: 200, json: async () => ({ deactivated: true, error: null, license_key: { status: 'active' } }) };
    }
    return { ok: false, status: 404, json: async () => ({ valid: false, error: 'license_key not found.' }) };
  });
  try {
    assert.ok(await waitFor(() => window.__AI_CITE_BRIDGE_POPUP__.state.phase === 'ready'));
    await waitUntilVerified(window, 7);

    document.getElementById('plan-badge').click();
    const input = document.getElementById('license-input');
    const msg = document.getElementById('license-msg');

    // Pro purchase link comes from config.js
    const buyHref = document.getElementById('buy-pro-link').getAttribute('href');
    assert.match(buyHref, /lemonsqueezy\.com\/checkout\/buy\//);
    assert.equal(document.getElementById('banner-buy-link').getAttribute('href'), buyHref);
    assert.equal(document.getElementById('buy-pro-link').textContent, 'Get Pro License ($19)');
    assert.equal(document.getElementById('banner-buy-link').textContent, 'Get Pro License ($19)');

    input.value = LEMON_KEY;
    document.getElementById('activate-btn').click();
    assert.ok(await waitFor(() => window.__AI_CITE_BRIDGE_POPUP__.state.isPro === true), 'isPro never became true');

    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'https://api.lemonsqueezy.com/v1/licenses/activate');
    assert.equal(calls[0].method, 'POST');
    assert.equal(calls[0].body.get('license_key'), LEMON_KEY);
    assert.equal(calls[0].body.get('instance_name'), 'AI Cite Bridge Chrome');
    const stored = chromeMock.store[license.STORAGE_KEY];
    assert.equal(stored.key, LEMON_KEY);
    assert.equal(stored.plan, 'pro');
    assert.equal(stored.provider, 'lemonsqueezy');
    assert.equal(stored.instanceId, LEMON_INSTANCE);
    assert.equal(stored.licenseStatus, 'active');
    assert.equal(stored.activationLimit, 1);
    assert.equal(stored.activationUsage, 1);
    assert.match(stored.activatedAt, /^\d{4}-\d{2}-\d{2}T/);
    assert.equal(document.getElementById('plan-badge').textContent, 'Pro ✓');
    assert.equal(document.querySelectorAll('#source-list .source-row.is-locked').length, 0);
    assert.match(msg.textContent, /Pro is active/);

    document.getElementById('deactivate-btn').click();
    assert.ok(await waitFor(() => window.__AI_CITE_BRIDGE_POPUP__.state.isPro === false), 'isPro never became false');
    assert.equal(calls.length, 2);
    assert.equal(calls[1].url, 'https://api.lemonsqueezy.com/v1/licenses/deactivate');
    assert.equal(calls[1].body.get('license_key'), LEMON_KEY);
    assert.equal(calls[1].body.get('instance_id'), LEMON_INSTANCE);
    assert.equal(chromeMock.store[license.STORAGE_KEY], undefined);
    assert.equal(document.getElementById('plan-badge').textContent, 'Free');
    assert.equal(document.querySelectorAll('#source-list .source-row.is-locked').length, 2);
  } finally {
    dom.window.close();
  }
});

test('popup: Lemon Squeezy activation errors keep the free plan and show why', async () => {
  const extraction = extractionFromPerplexityFixture(0);
  const ctx = await setupPopup(extraction);
  const { window, document, dom, chromeMock, fetchMock } = ctx;
  installLemonFetch(window, fetchMock.fetch, [], () => ({ ok: false, status: 400, json: async () => ({
    activated: false, error: 'This license key has reached the activation limit.'
  }) }));
  try {
    assert.ok(await waitFor(() => window.__AI_CITE_BRIDGE_POPUP__.state.phase === 'ready'));
    document.getElementById('plan-badge').click();
    document.getElementById('license-input').value = LEMON_KEY;
    document.getElementById('activate-btn').click();
    assert.ok(await waitFor(() => /activation limit/.test(document.getElementById('license-msg').textContent)));
    assert.equal(document.getElementById('license-msg').className, 'pro-msg is-error');
    assert.equal(window.__AI_CITE_BRIDGE_POPUP__.state.isPro, false);
    assert.equal(chromeMock.store[license.STORAGE_KEY], undefined);
  } finally {
    dom.window.close();
  }
});

test('popup: stored Lemon Squeezy license is re-validated on open and kept when offline', async () => {
  const extraction = extractionFromPerplexityFixture(0);
  const record = { key: LEMON_KEY, plan: 'pro', provider: 'lemonsqueezy', instanceId: LEMON_INSTANCE, activatedAt: '2026-12-17T00:00:00.000Z' };

  // Valid on the server → stays Pro
  const validCalls = [];
  let ctx = await setupPopup(extraction, {
    storage: { [license.STORAGE_KEY]: Object.assign({}, record) },
    wrapFetch: (base) => lemonAwareFetch(base, validCalls, () => ({ ok: true, status: 200, json: async () => ({
      valid: true, error: null, license_key: { status: 'active', activation_limit: 2, activation_usage: 1 },
      instance: { id: LEMON_INSTANCE, name: 'AI Cite Bridge Chrome' }, meta: {}
    }) }))
  });
  try {
    assert.ok(await waitFor(() => validCalls.length === 1), '/validate was not called on open');
    assert.equal(validCalls[0].url, 'https://api.lemonsqueezy.com/v1/licenses/validate');
    assert.equal(validCalls[0].body.get('license_key'), LEMON_KEY);
    assert.equal(validCalls[0].body.get('instance_id'), LEMON_INSTANCE);
    assert.equal(ctx.window.__AI_CITE_BRIDGE_POPUP__.state.isPro, true);
    assert.equal(ctx.document.getElementById('plan-badge').textContent, 'Pro ✓');
    assert.ok(ctx.chromeMock.store[license.STORAGE_KEY]);
  } finally {
    ctx.dom.window.close();
  }

  // Rejected by the server (refunded / disabled / deactivated) → Free again
  const rejectCalls = [];
  ctx = await setupPopup(extraction, {
    storage: { [license.STORAGE_KEY]: Object.assign({}, record) },
    wrapFetch: (base) => lemonAwareFetch(base, rejectCalls, () => ({ ok: false, status: 404, json: async () => ({ valid: false, error: 'license_key not found.' }) }))
  });
  try {
    assert.ok(await waitFor(() => rejectCalls.length === 1 && ctx.window.__AI_CITE_BRIDGE_POPUP__.state.isPro === false), 'rejected license stayed Pro');
    assert.equal(rejectCalls.length, 1);
    assert.equal(ctx.document.getElementById('plan-badge').textContent, 'Free');
    assert.equal(ctx.chromeMock.store[license.STORAGE_KEY], undefined);
    assert.match(ctx.document.getElementById('license-msg').textContent, /no longer active/);
  } finally {
    ctx.dom.window.close();
  }

  // Network down → do not lock the paying user out
  const offlineCalls = [];
  ctx = await setupPopup(extraction, {
    storage: { [license.STORAGE_KEY]: Object.assign({}, record) },
    wrapFetch: (base) => lemonAwareFetch(base, offlineCalls, () => { throw new Error('offline'); })
  });
  try {
    await sleep(50);
    assert.equal(offlineCalls.length, 1);
    assert.equal(ctx.window.__AI_CITE_BRIDGE_POPUP__.state.isPro, true);
    assert.equal(ctx.document.getElementById('plan-badge').textContent, 'Pro ✓');
    assert.ok(ctx.chromeMock.store[license.STORAGE_KEY]);
  } finally {
    ctx.dom.window.close();
  }
});

test('popup: unsupported site, empty results and injection errors show helpful states', async () => {
  // unsupported
  const unsupported = { supported: false, site: 'unknown', siteLabel: '', pageUrl: 'https://example.com/', pageHost: 'example.com', sources: [] };
  let ctx = await setupPopup(unsupported);
  try {
    assert.ok(await waitFor(() => ctx.window.__AI_CITE_BRIDGE_POPUP__.state.phase === 'unsupported'));
    assert.equal(ctx.document.getElementById('app').dataset.phase, 'unsupported');
    assert.match(ctx.document.getElementById('status-title').textContent, /Open Perplexity, ChatGPT or Gemini/);
    assert.match(ctx.document.getElementById('status-desc').textContent, /This tab is example\.com/);
    assert.equal(ctx.document.getElementById('site-sub').textContent, 'Unsupported site · example.com');
    assert.equal(ctx.document.getElementById('toolbar').hidden, true);
    assert.equal(ctx.document.getElementById('retry-btn').hidden, false);
    assert.equal(rows(ctx.document).length, 0);
  } finally {
    ctx.dom.window.close();
  }

  // empty (supported site without sources)
  const empty = { supported: true, site: 'chatgpt', siteLabel: 'ChatGPT', pageUrl: 'https://chatgpt.com/c/1', pageHost: 'chatgpt.com', sources: [] };
  ctx = await setupPopup(empty);
  try {
    assert.ok(await waitFor(() => ctx.window.__AI_CITE_BRIDGE_POPUP__.state.phase === 'empty'));
    assert.match(ctx.document.getElementById('status-title').textContent, /No sources found/);
    assert.equal(ctx.document.getElementById('site-sub').textContent, 'ChatGPT · no sources found');
  } finally {
    ctx.dom.window.close();
  }

  // restricted page → executeScript rejects
  ctx = await setupPopup(extractionFromPerplexityFixture(0));
  try {
    ctx.chromeMock.state.failWith = new Error("Cannot access a chrome:// URL");
    ctx.window.__AI_CITE_BRIDGE_POPUP__.startExtraction();
    assert.ok(await waitFor(() => ctx.window.__AI_CITE_BRIDGE_POPUP__.state.phase === 'error'));
    assert.match(ctx.document.getElementById('status-desc').textContent, /Chrome doesn't allow extensions to read this page/);
    assert.equal(ctx.document.getElementById('retry-btn').hidden, false);
  } finally {
    ctx.dom.window.close();
  }
});

test('popup: a failing verification can be retried from the badge', async () => {
  const extraction = extractionFromPerplexityFixture(0);
  // first, fail all requests
  const dom = loadPopupDom();
  const { window } = dom;
  const chromeMock = makeChromeMock(extraction);
  window.chrome = chromeMock.api;
  let failMode = true;
  window.fetch = async (url) => {
    if (failMode) throw new Error('offline');
    return makeFetch(defaultRoutes()).fetch(url);
  };
  for (const rel of SCRIPTS) window.eval(fs.readFileSync(path.join(SRC, rel), 'utf8'));
  try {
    assert.ok(await waitFor(() => window.__AI_CITE_BRIDGE_POPUP__.state.phase === 'ready'));
    assert.ok(await waitFor(() => {
      const list = rows(window.document);
      return list.length === 2 && list.every((r) => r.querySelector('.badge').classList.contains('badge-error'));
    }, { timeout: 3000 }), 'expected error badges');

    failMode = false;
    const errorBadge = window.document.querySelector('#source-list .badge-error');
    errorBadge.click();
    assert.ok(await waitFor(() => {
      const b = window.document.querySelector('#source-list .badge-verified');
      return !!b;
    }, { timeout: 3000 }), 'retry did not verify the source');
    assert.equal(window.document.querySelectorAll('#source-list .badge-error').length, 1, 'only the clicked source is re-checked');
  } finally {
    dom.window.close();
  }
});
