'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const FIXTURES = path.join(__dirname, 'fixtures');

function readFixture(name) {
  return fs.readFileSync(path.join(FIXTURES, name), 'utf8');
}

function readJson(name) {
  return JSON.parse(readFixture(name));
}

/** Load an HTML fixture into jsdom and return { dom, window, document }. */
function loadHtmlFixture(name, url) {
  const html = readFixture(name);
  const dom = new JSDOM(html, { url, runScripts: 'outside-only' });
  return { dom, window: dom.window, document: dom.window.document };
}

/** Load popup.html into jsdom (scripts not auto-run). */
function loadPopupDom() {
  const html = fs.readFileSync(path.join(__dirname, '..', 'src', 'popup', 'popup.html'), 'utf8');
  const dom = new JSDOM(html, { url: 'chrome-extension://testextensionid/popup/popup.html', runScripts: 'outside-only' });
  return dom;
}

/**
 * Tiny fetch mock.
 * routes: array of { match: string | RegExp | (url) => boolean, status?, json?, reject? }
 * Returns { fetch, calls }.
 */
function makeFetch(routes) {
  const calls = [];
  function matches(route, url) {
    if (typeof route.match === 'function') return route.match(url);
    if (route.match instanceof RegExp) return route.match.test(url);
    return url.includes(route.match);
  }
  async function fetchMock(url) {
    calls.push(String(url));
    for (const route of routes) {
      if (matches(route, url)) {
        if (route.reject) throw new Error(route.reject === true ? 'network down' : route.reject);
        const status = route.status || 200;
        const data = typeof route.json === 'function' ? route.json(url) : route.json;
        return {
          ok: status >= 200 && status < 300,
          status,
          json: async () => data
        };
      }
    }
    throw new Error('No mock route for ' + url);
  }
  return { fetch: fetchMock, calls };
}

/** In-memory cache adapter matching verify.js expectations. */
function makeMemoryCache() {
  const store = new Map();
  return {
    store,
    async get(key) { return store.has(key) ? store.get(key) : null; },
    async set(key, value) { store.set(key, value); }
  };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Poll until predicate() is truthy or timeout. */
async function waitFor(predicate, { timeout = 3000, interval = 10 } = {}) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (await predicate()) return true;
    await sleep(interval);
  }
  return false;
}

module.exports = {
  FIXTURES,
  readFixture,
  readJson,
  loadHtmlFixture,
  loadPopupDom,
  makeFetch,
  makeMemoryCache,
  sleep,
  waitFor
};
