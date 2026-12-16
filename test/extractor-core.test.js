'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const core = require('../src/lib/extractor-core.js');

test('normalizeDoi handles publisher/DOI URLs, prefixes and punctuation', () => {
  assert.equal(core.normalizeDoi('https://doi.org/10.1038/NATURE14539'), '10.1038/nature14539');
  assert.equal(core.normalizeDoi('http://dx.doi.org/10.1038/nature14539.'), '10.1038/nature14539');
  assert.equal(core.normalizeDoi('doi: 10.48550/arXiv.1706.03762'), '10.48550/arxiv.1706.03762');
  assert.equal(core.normalizeDoi('See 10.1016/S0140-6736(20)30183-5).'), '10.1016/s0140-6736(20)30183-5');
  assert.equal(core.normalizeDoi('not a doi'), '');
  assert.equal(core.normalizeDoi(null), '');
});

test('extractArxivId recognises abs/pdf/html/DOI forms', () => {
  assert.equal(core.extractArxivId('https://arxiv.org/abs/1706.03762v5'), '1706.03762');
  assert.equal(core.extractArxivId('https://arxiv.org/pdf/1706.03762.pdf'), '1706.03762');
  assert.equal(core.extractArxivId('https://doi.org/10.48550/arXiv.1706.03762'), '1706.03762');
  assert.equal(core.extractArxivId('arXiv:2301.00001'), '2301.00001');
  assert.equal(core.extractArxivId('https://example.com/paper'), '');
});

test('normalizeUrl strips tracking params, www, hash and trailing slash', () => {
  assert.equal(
    core.normalizeUrl('https://www.nature.com/articles/nature14539/?utm_source=perplexity&utm_medium=ai&ref=abc#sec1'),
    'https://nature.com/articles/nature14539'
  );
  assert.equal(core.normalizeUrl('HTTPS://Example.COM/Path/'), 'https://example.com/Path');
  assert.equal(core.normalizeUrl('/relative/page', 'https://www.perplexity.ai/search/1'), 'https://perplexity.ai/relative/page');
  assert.equal(core.normalizeUrl('javascript:void(0)'), '');
  assert.equal(core.normalizeUrl('mailto:a@b.com'), '');
  assert.equal(core.normalizeUrl('ftp://example.com/file'), '');
  // legit query params survive
  assert.equal(core.normalizeUrl('https://example.com/search?q=transformers&page=2'), 'https://example.com/search?q=transformers&page=2');
});

test('unwrapRedirectUrl resolves common redirect shims', () => {
  assert.equal(
    core.unwrapRedirectUrl('https://www.google.com/url?q=https://www.nature.com/articles/nature14539&sa=U'),
    'https://nature.com/articles/nature14539'
  );
  assert.equal(
    core.unwrapRedirectUrl('https://duckduckgo.com/l/?uddg=https%3A%2F%2Farxiv.org%2Fabs%2F1706.03762&rut=x'),
    'https://arxiv.org/abs/1706.03762'
  );
  const target = 'https://example.org/paper.pdf';
  const b64 = Buffer.from(target).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  assert.equal(core.unwrapRedirectUrl('https://www.bing.com/ck/a?u=a1' + b64 + '&ntb=1'), 'https://example.org/paper.pdf');
  assert.equal(
    core.unwrapRedirectUrl('https://l.facebook.com/l.php?u=https%3A%2F%2Fexample.org%2Fblog&h=x'),
    'https://example.org/blog'
  );
  assert.equal(core.unwrapRedirectUrl('https://nature.com/articles/nature14539'), 'https://nature.com/articles/nature14539');
});

test('isExcludedUrl filters same-site, AI-host, share, asset and login links', () => {
  const opts = { pageHost: 'perplexity.ai', ownHosts: ['perplexity.ai', 'pplx.ai'] };
  assert.equal(core.isExcludedUrl('https://www.perplexity.ai/hub/blog/x', opts), true);
  assert.equal(core.isExcludedUrl('https://pplx.ai/foo', opts), true);
  assert.equal(core.isExcludedUrl('https://www.google.com/search?q=x', opts), true);
  assert.equal(core.isExcludedUrl('https://accounts.google.com/o/oauth2', opts), true);
  assert.equal(core.isExcludedUrl('https://twitter.com/intent/tweet?text=x', opts), true);
  assert.equal(core.isExcludedUrl('https://www.linkedin.com/shareArticle?mini=true&url=x', opts), true);
  assert.equal(core.isExcludedUrl('https://cdn.example.com/app.js', opts), true);
  assert.equal(core.isExcludedUrl('https://example.com/login', opts), true);
  assert.equal(core.isExcludedUrl('https://www.nature.com/articles/nature14539', opts), false);
  assert.equal(core.isExcludedUrl('https://scholar.google.com/scholar?cluster=1', opts), false);
  assert.equal(core.isExcludedUrl('javascript:void(0)', opts), true);
  assert.equal(core.isExcludedUrl('mailto:x@y.com', opts), true);
});

test('cleanTitle strips citation markers, domain suffixes and a11y text', () => {
  assert.equal(core.cleanTitle('[1] Deep learning', 'nature.com'), 'Deep learning');
  assert.equal(core.cleanTitle('3. Attention Is All You Need', 'arxiv.org'), 'Attention Is All You Need');
  assert.equal(core.cleanTitle('Deep learning - nature.com', 'nature.com'), 'Deep learning');
  assert.equal(core.cleanTitle('Deep learning | www.nature.com', 'nature.com'), 'Deep learning');
  assert.equal(core.cleanTitle('Attention Is All You Need (opens in a new tab)', 'arxiv.org'), 'Attention Is All You Need');
  assert.equal(core.cleanTitle('  ·  ', ''), '');
  assert.equal(core.cleanTitle('Deep learning | Nature', ''), 'Deep learning | Nature'); // journal name is not a domain
});

test('looksLikeDomainOnly / looksLikeFallbackTitle / slugToTitle', () => {
  assert.equal(core.looksLikeDomainOnly('nature.com'), true);
  assert.equal(core.looksLikeDomainOnly('https://doi.org/10.1038/nature14539'), true);
  assert.equal(core.looksLikeDomainOnly('Deep learning'), false);
  assert.equal(core.looksLikeFallbackTitle('DOI 10.1038/nature14539'), true);
  assert.equal(core.looksLikeFallbackTitle('arXiv:1706.03762'), true);
  assert.equal(core.looksLikeFallbackTitle('Deep learning'), false);
  assert.equal(core.slugToTitle('https://example.com/blog/how-to-cite-sources'), 'How To Cite Sources');
  assert.equal(core.slugToTitle('https://example.com/'), 'example.com');
});

test('looksLikeAcademic flags scholarly hosts and DOI URLs', () => {
  assert.equal(core.looksLikeAcademic('https://arxiv.org/abs/1706.03762'), true);
  assert.equal(core.looksLikeAcademic('https://doi.org/10.1038/nature14539'), true);
  assert.equal(core.looksLikeAcademic('https://www.nature.com/articles/nature14539'), true);
  assert.equal(core.looksLikeAcademic('https://pubmed.ncbi.nlm.nih.gov/26017442/'), true);
  assert.equal(core.looksLikeAcademic('https://en.wikipedia.org/wiki/Transformer'), false);
});

test('stripJats removes tags and decodes entities', () => {
  assert.equal(core.stripJats('<jats:p>Deep &amp; <jats:italic>wide</jats:italic> nets&#8217; ok</jats:p>'), 'Deep & wide nets’ ok');
});

test('dedupeSources merges by URL and DOI, keeps best title and first order', () => {
  const out = core.dedupeSources([
    { url: 'https://arxiv.org/abs/1706.03762', title: 'Attention Is All You Need', priority: 3 },
    { url: 'https://www.nature.com/articles/nature14539?utm_source=x', title: 'Deep learning', priority: 3 },
    { url: 'https://arxiv.org/abs/1706.03762/?utm_campaign=y#top', title: 'arXiv:1706.03762', priority: 2 },
    { url: 'https://www.nature.com/articles/nature14539', title: 'Nature', priority: 2 },
    { url: 'https://doi.org/10.1038/nature14539', title: 'Deep learning', priority: 2 },
    { url: 'https://other.example/10.1038/nature14539', title: 'Copy of the same paper', priority: 1 },
    { url: 'javascript:void(0)', title: 'nope', priority: 3 }
  ]);
  assert.equal(out.length, 3);
  assert.equal(out[0].url, 'https://arxiv.org/abs/1706.03762');
  assert.equal(out[0].title, 'Attention Is All You Need');
  assert.equal(out[1].url, 'https://nature.com/articles/nature14539');
  assert.equal(out[1].title, 'Deep learning');
  assert.equal(out[2].url, 'https://doi.org/10.1038/nature14539');
  // stable ids derived from the URL
  assert.equal(out[0].id, core.sourceId('https://arxiv.org/abs/1706.03762'));
  assert.match(out[0].id, /^s_[0-9a-f]{8}$/);
});

test('hashString is deterministic FNV-1a', () => {
  assert.equal(core.hashString('abc'), core.hashString('abc'));
  assert.notEqual(core.hashString('abc'), core.hashString('abd'));
  assert.match(core.hashString('abc'), /^[0-9a-f]{8}$/);
});
