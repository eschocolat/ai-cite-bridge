'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const adapters = require('../src/lib/site-adapters.js');
const { loadHtmlFixture, readFixture } = require('./helpers.js');

test('detectSite maps hostnames to the three supported AI sites', () => {
  assert.equal(adapters.detectSite('perplexity.ai').id, 'perplexity');
  assert.equal(adapters.detectSite('www.perplexity.ai').id, 'perplexity');
  assert.equal(adapters.detectSite('chatgpt.com').id, 'chatgpt');
  assert.equal(adapters.detectSite('chat.openai.com').id, 'chatgpt');
  assert.equal(adapters.detectSite('gemini.google.com').id, 'gemini');
  assert.equal(adapters.detectSite('https://www.perplexity.ai/search/x').id, 'perplexity');
  assert.equal(adapters.detectSite('example.com'), null);
  assert.equal(adapters.detectSite('notperplexity.ai'), null);
});

test('Perplexity fixture: extracts source cards, strips tracking params, skips noise', () => {
  const { window } = loadHtmlFixture('perplexity.html', 'https://www.perplexity.ai/search/how-do-transformers-work');
  const res = adapters.extractSources(window.document, window.location.href);

  assert.equal(res.supported, true);
  assert.equal(res.site, 'perplexity');
  assert.equal(res.siteLabel, 'Perplexity');
  assert.equal(res.pageHost, 'perplexity.ai');

  const urls = res.sources.map((s) => s.url);
  assert.deepEqual(urls, [
    'https://arxiv.org/abs/1706.03762',
    'https://nature.com/articles/nature14539',
    'https://doi.org/10.1038/nature14539'
  ]);

  const [arxiv, nature, doi] = res.sources;
  assert.equal(arxiv.title, 'Attention Is All You Need');
  assert.equal(arxiv.domain, 'arxiv.org');
  assert.equal(arxiv.academic, true);
  assert.equal(arxiv.citationIndex, 1);

  assert.equal(nature.title, 'Deep learning');
  assert.equal(nature.domain, 'nature.com');
  assert.equal(nature.citationIndex, 2);
  assert.equal(nature.doi, ''); // no DOI in the publisher URL itself

  assert.equal(doi.title, 'DOI 10.1038/nature14539');
  assert.equal(doi.doi, '10.1038/nature14539');
  assert.equal(doi.domain, 'doi.org');

  // noise must never appear
  for (const bad of ['twitter.com', 'facebook.com', 'mailto:', 'javascript:', 'logo.png', 'perplexity.ai', 'wikipedia.org']) {
    assert.ok(!urls.some((u) => u.includes(bad)), 'unexpected source: ' + bad);
  }
  assert.equal(new Set(res.sources.map((s) => s.id)).size, res.sources.length);
  assert.deepEqual(res.sources.map((s) => s.order), [0, 1, 2]);
});

test('ChatGPT fixture: reads assistant answer + Sources list, ignores user prompt and nav', () => {
  const { window } = loadHtmlFixture('chatgpt.html', 'https://chatgpt.com/c/abc-123');
  const res = adapters.extractSources(window.document, window.location.href);

  assert.equal(res.supported, true);
  assert.equal(res.site, 'chatgpt');
  const urls = res.sources.map((s) => s.url);
  assert.deepEqual(urls, [
    'https://nature.com/articles/nature14539',
    'https://arxiv.org/abs/1706.03762',
    'https://pubmed.ncbi.nlm.nih.gov/26017442'
  ]);
  assert.equal(res.sources[0].title, 'Deep learning');
  assert.equal(res.sources[1].title, 'Attention Is All You Need');
  assert.equal(res.sources[2].title, 'a PubMed record');
  assert.deepEqual(res.sources.map((s) => s.citationIndex), [1, 2, 3]);
  assert.ok(!urls.some((u) => u.includes('example.com/user-link')));
  assert.ok(!urls.some((u) => u.includes('chatgpt.com')));
  assert.ok(!urls.some((u) => u.includes('help.openai.com')));
});

test('Gemini fixture: reads source cards and keeps grounding-redirect links with display domain', () => {
  const { window } = loadHtmlFixture('gemini.html', 'https://gemini.google.com/app/xyz');
  const res = adapters.extractSources(window.document, window.location.href);

  assert.equal(res.supported, true);
  assert.equal(res.site, 'gemini');
  assert.equal(res.sources.length, 2);
  const [nature, redirect] = res.sources;

  assert.equal(nature.url, 'https://nature.com/articles/nature14539');
  assert.equal(nature.title, 'Deep learning');

  assert.equal(redirect.isRedirect, true);
  assert.ok(redirect.url.startsWith('https://vertexaisearch.cloud.google.com/grounding-api-redirect/'));
  assert.equal(redirect.title, 'Attention Is All You Need');
  assert.equal(redirect.domain, 'arxiv.org');

  const urls = res.sources.map((s) => s.url);
  assert.ok(!urls.some((u) => u.includes('google.com/search')));
  assert.ok(!urls.some((u) => u === 'https://gemini.google.com/app/xyz'));
});

test('unsupported site returns supported=false and no sources', () => {
  const dom = new JSDOM('<html><body><a href="https://arxiv.org/abs/1706.03762">A paper</a></body></html>', { url: 'https://example.com/page' });
  const res = adapters.extractSources(dom.window.document, dom.window.location.href);
  assert.equal(res.supported, false);
  assert.equal(res.site, 'unknown');
  assert.deepEqual(res.sources, []);
});

test('supported page with no external links yields an empty source list', () => {
  const dom = new JSDOM('<html><body><main><p>No links here.</p></main></body></html>', { url: 'https://chatgpt.com/c/empty' });
  const res = adapters.extractSources(dom.window.document, dom.window.location.href);
  assert.equal(res.supported, true);
  assert.equal(res.site, 'chatgpt');
  assert.deepEqual(res.sources, []);
});

test('DOM-change resilience: works without any known class names (heading + generic body fallback)', () => {
  // Unknown future markup: no class names at all, just a "References" heading and links in <ol>
  const html = `<!doctype html><html><body>
    <section>
      <h2>References</h2>
      <ol>
        <li><a href="https://arxiv.org/abs/1706.03762">Attention Is All You Need</a></li>
        <li><a href="https://www.nature.com/articles/nature14539?utm_source=gemini">Deep learning - nature.com</a></li>
      </ol>
    </section>
  </body></html>`;
  const dom = new JSDOM(html, { url: 'https://gemini.google.com/app/xyz' });
  const res = adapters.extractSources(dom.window.document, dom.window.location.href);
  assert.equal(res.supported, true);
  assert.deepEqual(res.sources.map((s) => s.url), [
    'https://arxiv.org/abs/1706.03762',
    'https://nature.com/articles/nature14539'
  ]);
  assert.equal(res.sources[1].title, 'Deep learning');
});

test('body fallback works when no known container or heading is present', () => {
  const html = `<!doctype html><html><body><div>
    <p>Read the original paper at <a href="https://arxiv.org/abs/1706.03762">Attention Is All You Need</a>.</p>
  </div></body></html>`;
  const dom = new JSDOM(html, { url: 'https://www.perplexity.ai/search/x' });
  const res = adapters.extractSources(dom.window.document, dom.window.location.href);
  assert.equal(res.supported, true);
  assert.equal(res.sources.length, 1);
  assert.equal(res.sources[0].url, 'https://arxiv.org/abs/1706.03762');
  assert.equal(res.sources[0].sourceHint, 'body-fallback');
});

test('Google /url redirect wrappers are unwrapped', () => {
  const html = `<!doctype html><html><body><main>
    <p><a href="https://www.google.com/url?q=https://www.nature.com/articles/nature14539&sa=U">Deep learning</a></p>
  </main></body></html>`;
  const dom = new JSDOM(html, { url: 'https://chatgpt.com/c/x' });
  const res = adapters.extractSources(dom.window.document, dom.window.location.href);
  assert.equal(res.sources.length, 1);
  assert.equal(res.sources[0].url, 'https://nature.com/articles/nature14539');
  assert.equal(res.sources[0].title, 'Deep learning');
});

test('title heuristics: citation markers, domain prefix, junk labels, fallbacks', () => {
  const i = adapters._internals;
  assert.equal(i.pickTitleFromLines(['[3]', 'Deep learning', 'nature.com'], 'nature.com'), 'Deep learning');
  assert.equal(i.pickTitleFromLines(['Sources', 'Open'], 'x.com'), '');
  assert.equal(i.detectDomainFromText('Attention Is All You Need - arxiv.org'), 'arxiv.org');
  assert.equal(i.detectDomainFromText('perplexity.ai'), '');
  assert.equal(i.isHeadingText('Sources'), true);
  assert.equal(i.isHeadingText('Sources (12)'), true);
  assert.equal(i.isHeadingText('참고문헌'), true);
  assert.equal(i.isHeadingText('Source of truth for the project'), false);
});

test('huge pages are capped and duplicate anchors are not repeated', () => {
  const many = Array.from({ length: 140 }, (_, idx) => `<a href="https://example.org/paper-${idx}">Paper number ${idx} title</a>`).join('');
  const html = `<!doctype html><html><body><main><div class="sources">${many}</div></main></body></html>`;
  const dom = new JSDOM(html, { url: 'https://chatgpt.com/c/big' });
  const res = adapters.extractSources(dom.window.document, dom.window.location.href);
  assert.equal(res.sources.length, 100); // MAX_SOURCES
  assert.equal(new Set(res.sources.map((s) => s.id)).size, 100);
});
