'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const verify = require('../src/lib/verify.js');
const core = require('../src/lib/extractor-core.js');
const { readJson, makeFetch, makeMemoryCache } = require('./helpers.js');

const CROSSREF_DOI = readJson('crossref-doi.json');
const CROSSREF_SEARCH = readJson('crossref-search.json');
const OPENALEX_DOI = readJson('openalex-doi.json').work;
const OPENALEX_SEARCH = readJson('openalex-search.json');

function baseRoutes() {
  return [
    { match: /api\.crossref\.org\/works\/10\.1038%2Fnature14539/, json: CROSSREF_DOI },
    { match: /api\.crossref\.org\/works\/10\.48550%2Farxiv\.1706\.03762/, status: 404, json: { status: 'failed' } },
    { match: /api\.openalex\.org\/works\/https:\/\/doi\.org\/10\.48550\/arxiv\.1706\.03762/, json: OPENALEX_DOI },
    { match: /api\.openalex\.org\/works\?search=/, json: (url) => {
        if (decodeURIComponent(url).includes('Attention Is All You Need')) return OPENALEX_SEARCH;
        return { meta: { count: 0 }, results: [] };
      } },
    { match: /api\.crossref\.org\/works\?query\.bibliographic=/, json: CROSSREF_SEARCH }
  ];
}

test('titleSimilarity: exact, subtitle-only, partial and unrelated', () => {
  assert.equal(verify.titleSimilarity('Attention Is All You Need', 'Attention is all you need!'), 1);
  assert.equal(verify.titleSimilarity('Deep learning', 'Deep learning'), 1);
  const partial = verify.titleSimilarity('Deep learning', 'Deep learning in neural networks');
  assert.ok(partial >= 0.6 && partial < 0.85, 'expected probable range, got ' + partial);
  assert.ok(verify.titleSimilarity('Attention Is All You Need', 'Attention Is All You Need In Speech Separation') < 0.85);
  assert.equal(verify.titleSimilarity('Deep learning', 'The best pizza in Naples'), 0);
  assert.equal(verify.titleSimilarity('', 'Deep learning'), 0);
  assert.equal(verify.titleSimilarity('a an the', 'of and in'), 0);
});

test('splitDisplayName handles western, particles, single names and CJK', () => {
  assert.deepEqual(verify.splitDisplayName('Ashish Vaswani'), { family: 'Vaswani', given: 'Ashish' });
  assert.deepEqual(verify.splitDisplayName('Ludwig van Beethoven'), { family: 'van Beethoven', given: 'Ludwig' });
  assert.deepEqual(verify.splitDisplayName('Plato'), { literal: 'Plato' });
  assert.deepEqual(verify.splitDisplayName('홍길동'), { literal: '홍길동' });
});

test('crossrefWorkToItem / openAlexWorkToItem normalise real API payloads', () => {
  const cr = verify.crossrefWorkToItem(CROSSREF_DOI.message);
  assert.equal(cr.title, 'Deep learning');
  assert.equal(cr.authors.length, 3);
  assert.deepEqual(cr.authors[0], { family: 'LeCun', given: 'Yann' });
  assert.equal(cr.year, 2015);
  assert.equal(cr.month, 5);
  assert.equal(cr.day, 27);
  assert.equal(cr.journal, 'Nature');
  assert.equal(cr.volume, '521');
  assert.equal(cr.issue, '7553');
  assert.equal(cr.pages, '436-444');
  assert.equal(cr.doi, '10.1038/nature14539');
  assert.equal(cr.type, 'article-journal');

  const oa = verify.openAlexWorkToItem(OPENALEX_DOI);
  assert.equal(oa.title, 'Attention Is All You Need');
  assert.equal(oa.year, 2017);
  assert.equal(oa.month, 6);
  assert.equal(oa.doi, '10.48550/arxiv.1706.03762');
  assert.equal(oa.type, 'paper-conference');
  assert.equal(oa.journal, 'neural information processing systems');
  assert.equal(oa.pages, '5998-6008');
  assert.equal(oa.authors[0].family, 'Vaswani');
  assert.equal(oa.authors[0].given, 'Ashish');

  assert.equal(verify.crossrefWorkToItem({ title: [] }), null);
  assert.equal(verify.openAlexWorkToItem(null), null);
});

test('type mappings cover journals, conferences, preprints, books, web', () => {
  assert.equal(verify.mapCrossrefType('journal-article'), 'article-journal');
  assert.equal(verify.mapCrossrefType('proceedings-article'), 'paper-conference');
  assert.equal(verify.mapCrossrefType('book-chapter'), 'chapter');
  assert.equal(verify.mapCrossrefType('posted-content'), 'article');
  assert.equal(verify.mapOpenAlexType('article'), 'article-journal');
  assert.equal(verify.mapOpenAlexType('preprint'), 'article');
  assert.equal(verify.mapOpenAlexType('conference-paper'), 'paper-conference');
  assert.equal(verify.mapOpenAlexType('book-chapter'), 'chapter');
  assert.equal(verify.mapOpenAlexType('dissertation'), 'thesis');
});

test('pickBestWork selects the highest title similarity', () => {
  const best = verify.pickBestWork('Attention Is All You Need', OPENALEX_SEARCH.results, 'openalex');
  assert.equal(best.score, 1);
  assert.equal(best.item.title, 'Attention Is All You Need');
  assert.equal(best.item.type, 'paper-conference');
});

test('verifySource: DOI hit on Crossref is Verified', async () => {
  const { fetch, calls } = makeFetch(baseRoutes());
  const res = await verify.verifySource(
    { id: 's1', url: 'https://doi.org/10.1038/nature14539', title: 'Deep learning', domain: 'doi.org', doi: '10.1038/nature14539' },
    { fetchImpl: fetch }
  );
  assert.equal(res.verification.status, 'verified');
  assert.equal(res.verification.provider, 'crossref');
  assert.equal(res.verification.matchedBy, 'doi');
  assert.equal(res.verification.score, 1);
  assert.equal(res.metadata.title, 'Deep learning');
  assert.equal(res.doi, '10.1038/nature14539');
  assert.equal(res.id, 's1');
  assert.ok(calls[0].startsWith('https://api.crossref.org/works/'));
  assert.equal(calls.length, 1);
});

test('verifySource: arXiv link with no DOI resolves via OpenAlex title search', async () => {
  const { fetch, calls } = makeFetch(baseRoutes());
  const res = await verify.verifySource(
    { id: 's2', url: 'https://arxiv.org/abs/1706.03762', title: 'Attention Is All You Need', domain: 'arxiv.org' },
    { fetchImpl: fetch }
  );
  assert.equal(res.verification.status, 'verified');
  assert.equal(res.verification.provider, 'openalex');
  assert.equal(res.verification.matchedBy, 'title');
  assert.equal(res.doi, '10.48550/arxiv.1706.03762');
  assert.equal(res.metadata.title, 'Attention Is All You Need');
  assert.equal(calls.length, 1);
  assert.match(calls[0], /api\.openalex\.org\/works\?search=Attention/);
});

test('verifySource: Crossref DOI 404 falls back to OpenAlex DOI lookup', async () => {
  const { fetch, calls } = makeFetch(baseRoutes());
  const res = await verify.verifySource(
    { id: 's3', url: 'https://doi.org/10.48550/arXiv.1706.03762', title: 'Attention Is All You Need', doi: '10.48550/arXiv.1706.03762' },
    { fetchImpl: fetch }
  );
  assert.equal(res.verification.status, 'verified');
  assert.equal(res.verification.provider, 'openalex');
  assert.equal(res.verification.matchedBy, 'doi');
  assert.equal(res.metadata.title, 'Attention Is All You Need');
  assert.equal(calls.length, 2);
  assert.match(calls[0], /api\.crossref\.org\/works\//);
  assert.match(calls[1], /api\.openalex\.org\/works\/https:\/\/doi\.org\//);
});

test('verifySource: weak title similarity becomes probable, unrelated stays unverified', async () => {
  const routes = [
    { match: /api\.openalex\.org\/works\?search=Deep\+learning\+in\+neural|api\.openalex\.org\/works\?search=Deep%20learning%20in%20neural/, json: {
      results: [{
        id: 'https://openalex.org/W1', title: 'Deep learning', display_name: 'Deep learning', publication_year: 2015,
        type: 'article', authorships: [{ author: { display_name: 'Yann LeCun' } }],
        primary_location: { source: { display_name: 'Nature' } }, biblio: { volume: '521', issue: '7553', first_page: '436', last_page: '444' }
      }]
    } },
    { match: /api\.crossref\.org\/works\?query\.bibliographic=/, json: { message: { items: [] } } }
  ];
  const { fetch } = makeFetch(routes);
  const probable = await verify.verifySource(
    { id: 'p1', url: 'https://example.org/preview', title: 'Deep learning in neural networks' },
    { fetchImpl: fetch }
  );
  assert.equal(probable.verification.status, 'probable');
  assert.equal(probable.verification.matchedBy, 'title');
  assert.ok(probable.verification.score >= 0.62 && probable.verification.score < 0.85);

  const { fetch: fetch2 } = makeFetch(routes);
  const unverified = await verify.verifySource(
    { id: 'p2', url: 'https://blog.example.com/pizza', title: 'The best pizza in Naples' },
    { fetchImpl: fetch2 }
  );
  assert.equal(unverified.verification.status, 'unverified');
  assert.equal(unverified.metadata, null);
  assert.deepEqual(unverified.verification.tried, ['openalex:title', 'crossref:title']);
});

test('verifySource: network failure yields an error status that can be retried', async () => {
  const failing = async () => { throw new Error('offline'); };
  const res = await verify.verifySource(
    { id: 'e1', url: 'https://doi.org/10.1038/nature14539', title: 'Deep learning' },
    { fetchImpl: failing }
  );
  assert.equal(res.verification.status, 'error');
  assert.match(res.verification.error, /offline|Network|reach/i);
});

test('verifySource: cache is reused within TTL and refetched after expiry', async () => {
  const cache = makeMemoryCache();
  const { fetch, calls } = makeFetch(baseRoutes());
  const src = { id: 'c1', url: 'https://doi.org/10.1038/nature14539', title: 'Deep learning', doi: '10.1038/nature14539' };

  const first = await verify.verifySource(src, { fetchImpl: fetch, cache });
  assert.equal(first.verification.status, 'verified');
  assert.equal(calls.length, 1);
  const stored = cache.store.get(verify.cacheKeyFor(src));
  assert.ok(stored && stored.metadata && stored.verification.status === 'verified');

  const second = await verify.verifySource(src, { fetchImpl: fetch, cache });
  assert.equal(second.verification.cached, true);
  assert.equal(second.verification.status, 'verified');
  assert.equal(second.metadata.title, 'Deep learning');
  assert.equal(calls.length, 1, 'cache hit must not call the network');

  const third = await verify.verifySource(src, { fetchImpl: fetch, cache, ttlMs: -1 });
  assert.equal(third.verification.cached, undefined);
  assert.equal(calls.length, 2, 'expired cache entry is refetched');
});

test('cacheKeyFor prefers DOI, then normalised title', () => {
  assert.equal(verify.cacheKeyFor({ url: 'https://doi.org/10.1038/NATURE14539' }), 'doi:10.1038/nature14539');
  assert.equal(verify.cacheKeyFor({ url: 'https://arxiv.org/abs/1706.03762', title: 'Attention Is All You Need' }),
    verify.cacheKeyFor({ url: 'https://other.example/x', title: 'Attention is all you need!' }));
  assert.match(verify.cacheKeyFor({ title: 'Deep learning' }), /^title:[0-9a-f]{8}$/);
  // grounding redirect tokens must not be used as a DOI/cache key
  assert.match(verify.cacheKeyFor({ url: 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/abc', title: 'Deep learning', isRedirect: true }), /^title:/);
});

test('verifyAll runs with bounded concurrency and reports every result in order', async () => {
  let inFlight = 0;
  let maxInFlight = 0;
  const routes = baseRoutes();
  const slowFetch = async (url) => {
    inFlight++;
    maxInFlight = Math.max(maxInFlight, inFlight);
    await new Promise((r) => setTimeout(r, 5));
    inFlight--;
    return makeFetch(routes).fetch(url);
  };
  const sources = Array.from({ length: 5 }, (_, i) => ({
    id: 'm' + i, url: 'https://doi.org/10.1038/nature14539', title: 'Deep learning', order: i, citationIndex: i + 1
  }));
  const seen = [];
  const results = await verify.verifyAll(sources, {
    fetchImpl: slowFetch,
    concurrency: 2,
    onResult: (res) => seen.push(res.id)
  });
  assert.equal(results.length, 5);
  assert.deepEqual(results.map((r) => r.id), ['m0', 'm1', 'm2', 'm3', 'm4']);
  assert.ok(results.every((r) => r.verification.status === 'verified'));
  assert.equal(seen.length, 5);
  assert.ok(maxInFlight <= 2, 'max in-flight ' + maxInFlight + ' exceeded concurrency 2');
});

test('mergeVerifiedDuplicates folds sources that resolved to the same DOI', () => {
  const kept = { id: 'a', verification: { status: 'verified' }, metadata: { doi: '10.1038/nature14539', title: 'Deep learning' } };
  const dup = { id: 'b', verification: { status: 'verified' }, metadata: { doi: '10.1038/nature14539', title: 'Deep learning' } };
  const other = { id: 'c', verification: { status: 'verified' }, metadata: { doi: '10.1000/xyz', title: 'Other' } };
  const web1 = { id: 'd', verification: { status: 'unverified' }, metadata: null };
  const web2 = { id: 'e', verification: { status: 'unverified' }, metadata: null };
  const merged = verify.mergeVerifiedDuplicates([kept, dup, other, web1, web2]);
  assert.equal(merged.merged, 1);
  assert.deepEqual(merged.items.map((s) => s.id), ['a', 'c', 'd', 'e']);

  const sameTitle = { id: 'f', verification: { status: 'verified' }, metadata: { title: 'Same Paper Title' } };
  const sameTitle2 = { id: 'g', verification: { status: 'verified' }, metadata: { title: 'same paper title!' } };
  assert.equal(verify.mergeVerifiedDuplicates([sameTitle, sameTitle2]).merged, 1);
});
