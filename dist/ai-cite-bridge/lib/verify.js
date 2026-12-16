/*
 * AI Cite Bridge – verify.js
 * DOI / bibliographic metadata verification against Crossref and OpenAlex.
 * Pure HTTP + parsing (no chrome.* APIs) so it runs in the popup and in Node
 * unit tests with an injected fetch implementation.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./extractor-core.js'));
  } else {
    root.AiCiteBridge = root.AiCiteBridge || {};
    root.AiCiteBridge.verify = factory(root.AiCiteBridge.core);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (core) {
  'use strict';

  var STATUS = {
    VERIFIED: 'verified',
    PROBABLE: 'probable',
    UNVERIFIED: 'unverified',
    ERROR: 'error'
  };

  var TITLE_VERIFIED_THRESHOLD = 0.85;
  var TITLE_PROBABLE_THRESHOLD = 0.62;
  var CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
  var DEFAULT_TIMEOUT_MS = 9000;

  var STOPWORDS = {
    a: 1, an: 1, the: 1, of: 1, and: 1, or: 1, in: 1, on: 1, for: 1, to: 1,
    with: 1, by: 1, from: 1, at: 1, as: 1, is: 1, are: 1, be: 1, via: 1,
    using: 1, into: 1, their: 1, its: 1, toward: 1, towards: 1
  };

  var NAME_PARTICLES = {
    van: 1, von: 1, der: 1, den: 1, de: 1, del: 1, della: 1, da: 1, di: 1, du: 1,
    la: 1, le: 1, bin: 1, ibn: 1, al: 1, ter: 1, ten: 1, op: 1, der: 1
  };

  /* ------------------------------------------------------------------ *
   * URL builders
   * ------------------------------------------------------------------ */

  function crossrefDoiUrl(doi) {
    var d = core.normalizeDoi(doi);
    return 'https://api.crossref.org/works/' + encodeURIComponent(d);
  }

  function crossrefSearchUrl(title, rows) {
    return 'https://api.crossref.org/works?query.bibliographic=' + encodeURIComponent(title) +
      '&rows=' + (rows || 5) + '&select=DOI,title,author,issued,container-title,publisher,volume,issue,page,type,URL,abstract';
  }

  function openAlexDoiUrl(doi) {
    var d = core.normalizeDoi(doi);
    return 'https://api.openalex.org/works/https://doi.org/' + d;
  }

  function openAlexSearchUrl(title, perPage) {
    return 'https://api.openalex.org/works?search=' + encodeURIComponent(title) +
      '&per-page=' + (perPage || 5);
  }

  /* ------------------------------------------------------------------ *
   * Title similarity
   * ------------------------------------------------------------------ */

  function normalizeTitleForMatch(text) {
    if (!text) return '';
    var s = String(text);
    if (typeof s.normalize === 'function') {
      s = s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
    }
    return s.toLowerCase()
      .replace(/&amp;/g, 'and')
      .replace(/[^a-z0-9\u00c0-\u024f\uac00-\ud7af\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function tokenSet(text) {
    var words = normalizeTitleForMatch(text).split(' ').filter(function (w) {
      return w.length > 1 && !STOPWORDS[w];
    });
    var set = Object.create(null);
    for (var i = 0; i < words.length; i++) set[words[i]] = 1;
    return Object.keys(set);
  }

  /**
   * Blended token similarity in [0, 1]: half Jaccard, half containment.
   * Exact normalized titles score 1.0; a subtitle-only difference ("Deep
   * learning" vs "Deep learning in neural networks") scores ~0.75 and is
   * treated as a probable match rather than a verified one.
   */
  function titleSimilarity(a, b) {
    var A = tokenSet(a);
    var B = tokenSet(b);
    if (!A.length || !B.length) return 0;
    var bSet = Object.create(null);
    for (var i = 0; i < B.length; i++) bSet[B[i]] = 1;
    var inter = 0;
    for (var j = 0; j < A.length; j++) if (bSet[A[j]]) inter++;
    if (!inter) return 0;
    var jaccard = inter / (A.length + B.length - inter);
    var containment = inter / Math.min(A.length, B.length);
    return Math.round((0.5 * jaccard + 0.5 * containment) * 1000) / 1000;
  }

  function sanitizeQueryTitle(title) {
    if (!title) return '';
    var t = core.cleanTitle(String(title), '');
    t = t.replace(/^\s*\[(?:pdf|html|book|article|paper|slide|video)\]\s*/i, '');
    t = t.replace(/\s*[\(\[-]\s*(?:pdf|html)\s*[\)\]]?\s*$/i, '');
    return t.trim().slice(0, 300);
  }

  /* ------------------------------------------------------------------ *
   * Metadata normalisation
   * ------------------------------------------------------------------ */

  function splitDisplayName(name) {
    var raw = String(name || '').trim().replace(/\s+/g, ' ');
    if (!raw) return null;
    var parts = raw.split(' ');
    if (parts.length === 1) return { literal: raw };
    // Non-latin scripts without spaces in the family name cannot be split reliably
    if (/[^\u0000-\u024F\s.'-]/.test(raw)) return { literal: raw };
    var familyStart = parts.length - 1;
    while (familyStart > 1 && NAME_PARTICLES[parts[familyStart - 1].toLowerCase()]) familyStart--;
    var family = parts.slice(familyStart).join(' ');
    var given = parts.slice(0, familyStart).join(' ');
    if (!given) return { literal: raw };
    return { family: family, given: given };
  }

  function cleanAuthorList(list) {
    var out = [];
    for (var i = 0; i < (list || []).length; i++) {
      var a = list[i];
      if (!a) continue;
      if (a.family) out.push({ family: String(a.family).trim(), given: String(a.given || '').trim() });
      else if (a.literal) out.push({ literal: String(a.literal).trim() });
    }
    return out;
  }

  function mapCrossrefType(type) {
    var t = String(type || '').toLowerCase();
    if (t === 'journal-article' || t === 'journal-issue' || t === 'journal') return 'article-journal';
    if (t === 'proceedings-article' || t === 'proceedings') return 'paper-conference';
    if (t === 'book-chapter' || t === 'book-section' || t === 'book-part') return 'chapter';
    if (t === 'book' || t === 'monograph' || t === 'edited-book' || t === 'reference-book') return 'book';
    if (t === 'posted-content') return 'article';
    if (t === 'report' || t === 'report-series') return 'report';
    if (t === 'dissertation' || t === 'thesis') return 'thesis';
    if (t === 'dataset') return 'dataset';
    if (t === 'standard') return 'standard';
    if (t === 'peer-review') return 'review';
    return 'article-journal';
  }

  function mapOpenAlexType(type) {
    var t = String(type || '').toLowerCase();
    if (t === 'article' || t === 'review') return 'article-journal';
    if (t === 'preprint' || t === 'paratext' || t === 'editorial' || t === 'letter' || t === 'erratum') return 'article';
    if (t === 'conference-paper' || t === 'proceedings-article' || t === 'proceedings') return 'paper-conference';
    if (t === 'book-chapter' || t === 'book-section') return 'chapter';
    if (t === 'book' || t === 'monograph' || t === 'reference-book') return 'book';
    if (t === 'dissertation' || t === 'thesis') return 'thesis';
    if (t === 'report') return 'report';
    if (t === 'dataset') return 'dataset';
    return 'article-journal';
  }

  function firstDateParts(obj) {
    if (!obj) return null;
    var dp = obj['date-parts'];
    if (!Array.isArray(dp) || !Array.isArray(dp[0]) || !dp[0].length) return null;
    return dp[0];
  }

  function crossrefWorkToItem(work) {
    if (!work || typeof work !== 'object') return null;
    var titleRaw = '';
    if (Array.isArray(work.title) && work.title.length) titleRaw = work.title[0];
    else if (typeof work.title === 'string') titleRaw = work.title;
    else if (Array.isArray(work['short-title']) && work['short-title'].length) titleRaw = work['short-title'][0];
    var title = core.stripJats(titleRaw || '');
    var authors = [];
    var list = Array.isArray(work.author) ? work.author : [];
    for (var i = 0; i < list.length; i++) {
      var a = list[i] || {};
      if (a.family) authors.push({ family: String(a.family).trim(), given: String(a.given || '').trim() });
      else if (a.name) authors.push({ literal: String(a.name).trim() });
      else if (a.given) authors.push({ literal: String(a.given).trim() });
    }
    var dp = firstDateParts(work.issued) || firstDateParts(work['published-print']) ||
      firstDateParts(work['published-online']) || firstDateParts(work.published) ||
      firstDateParts(work.created);
    var year = dp && dp[0] ? parseInt(dp[0], 10) : null;
    var month = dp && dp[1] ? parseInt(dp[1], 10) : null;
    var day = dp && dp[2] ? parseInt(dp[2], 10) : null;
    var doi = core.normalizeDoi(work.DOI || '');
    var container = Array.isArray(work['container-title']) ? work['container-title'][0] : (work['container-title'] || '');
    var item = {
      title: title,
      authors: cleanAuthorList(authors),
      year: isNaN(year) ? null : year,
      journal: core.stripJats(String(container || '')),
      publisher: core.stripJats(String(work.publisher || '')),
      volume: work.volume != null ? String(work.volume) : '',
      issue: work.issue != null ? String(work.issue) : '',
      pages: work.page != null ? String(work.page) : '',
      doi: doi,
      url: work.URL || (doi ? 'https://doi.org/' + doi : ''),
      type: mapCrossrefType(work.type),
      abstract: core.stripJats(work.abstract || '').slice(0, 1500)
    };
    if (month) item.month = month;
    if (day) item.day = day;
    if (!item.title) return null;
    return item;
  }

  function openAlexWorkToItem(work) {
    if (!work || typeof work !== 'object') return null;
    var title = core.stripJats(work.title || work.display_name || '');
    var authors = [];
    var auths = Array.isArray(work.authorships) ? work.authorships : [];
    for (var i = 0; i < auths.length; i++) {
      var au = (auths[i] && auths[i].author) || {};
      var name = au.display_name || (auths[i] && auths[i].raw_author_name) || '';
      var parsed = splitDisplayName(name);
      if (parsed) authors.push(parsed);
    }
    var year = work.publication_year != null ? parseInt(work.publication_year, 10) : null;
    var month = null;
    var day = null;
    if (typeof work.publication_date === 'string') {
      var m = work.publication_date.match(/^(\d{4})-(\d{2})-(\d{2})/);
      if (m) {
        if (!year) year = parseInt(m[1], 10);
        month = parseInt(m[2], 10) || null;
        day = parseInt(m[3], 10) || null;
      }
    }
    var doi = core.normalizeDoi(work.doi || '');
    var source = (work.primary_location && work.primary_location.source) || {};
    var biblio = work.biblio || {};
    var first = biblio.first_page || '';
    var last = biblio.last_page || '';
    var pages = first && last && String(first) !== String(last) ? String(first) + '-' + String(last) : String(first || '');
    var landing = (work.primary_location && work.primary_location.landing_page_url) || '';
    var item = {
      title: title,
      authors: cleanAuthorList(authors),
      year: isNaN(year) ? null : year,
      journal: core.stripJats(String(source.display_name || '')),
      publisher: core.stripJats(String(source.host_organization_name || '')),
      volume: biblio.volume != null ? String(biblio.volume) : '',
      issue: biblio.issue != null ? String(biblio.issue) : '',
      pages: pages,
      doi: doi,
      url: doi ? 'https://doi.org/' + doi : (landing || work.id || ''),
      type: mapOpenAlexType(work.type),
      abstract: '',
      source: 'openalex'
    };
    if (month) item.month = month;
    if (day) item.day = day;
    if (work.type === 'preprint' && !item.journal) item.journal = 'Preprint';
    if (!item.title) return null;
    return item;
  }

  function pickBestWork(queryTitle, works, provider) {
    var best = null;
    for (var i = 0; i < (works || []).length; i++) {
      var item = provider === 'openalex' ? openAlexWorkToItem(works[i]) : crossrefWorkToItem(works[i]);
      if (!item) continue;
      var score = titleSimilarity(queryTitle, item.title);
      if (!best || score > best.score) best = { item: item, score: score, provider: provider };
    }
    return best;
  }

  /* ------------------------------------------------------------------ *
   * HTTP
   * ------------------------------------------------------------------ */

  function requestJson(fetchImpl, url, timeoutMs) {
    var controller = null;
    var timer = null;
    try {
      if (typeof AbortController !== 'undefined') {
        controller = new AbortController();
        timer = setTimeout(function () { controller.abort(); }, timeoutMs || DEFAULT_TIMEOUT_MS);
      }
      var init = { headers: { Accept: 'application/json' } };
      if (controller) init.signal = controller.signal;
      return Promise.resolve(fetchImpl(url, init)).then(function (res) {
        if (res.status === 404) return { ok: false, status: 404, notFound: true, network: false, data: null };
        if (!res.ok) return { ok: false, status: res.status, network: false, data: null, error: 'HTTP ' + res.status };
        var parse = typeof res.json === 'function' ? res.json() : Promise.resolve(null);
        return Promise.resolve(parse).then(function (data) {
          return { ok: true, status: res.status, network: false, data: data };
        }, function (err) {
          return { ok: false, status: res.status, network: true, data: null, error: 'Invalid JSON response' };
        });
      }, function (err) {
        return { ok: false, status: 0, network: true, data: null, error: (err && err.message) || String(err) };
      }).then(function (r) {
        if (timer) clearTimeout(timer);
        return r;
      });
    } catch (e) {
      if (timer) clearTimeout(timer);
      return Promise.resolve({ ok: false, status: 0, network: true, data: null, error: (e && e.message) || String(e) });
    }
  }

  /* ------------------------------------------------------------------ *
   * Verification
   * ------------------------------------------------------------------ */

  function cacheKeyFor(source) {
    var doi = core.normalizeDoi((source && source.doi) || '');
    if (!doi && source && source.url && !source.isRedirect) doi = core.extractDoi(source.url);
    if (doi) return 'doi:' + doi;
    var t = normalizeTitleForMatch(source && source.title);
    if (t) return 'title:' + core.hashString(t);
    return 'url:' + core.hashString((source && source.url) || '');
  }

  function errorResult(source, doi, message, checkedAt) {
    return Object.assign({}, source, {
      doi: doi || source.doi || '',
      metadata: null,
      verification: {
        status: STATUS.ERROR,
        provider: null,
        matchedBy: null,
        score: 0,
        checkedAt: checkedAt,
        error: message || 'Network error'
      }
    });
  }

  function buildResult(source, doi, result, tried, checkedAt) {
    return Object.assign({}, source, {
      doi: result.item.doi || doi || source.doi || '',
      metadata: result.item,
      verification: {
        status: result.status,
        provider: result.provider,
        matchedBy: result.matchedBy,
        score: result.score,
        checkedAt: checkedAt,
        tried: tried
      }
    });
  }

  function verifySource(source, options) {
    options = options || {};
    var fetchImpl = options.fetchImpl || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
    var cache = options.cache || null;
    var ttlMs = options.ttlMs != null ? options.ttlMs : CACHE_TTL_MS;
    var timeoutMs = options.timeoutMs != null ? options.timeoutMs : DEFAULT_TIMEOUT_MS;
    var checkedAt = new Date().toISOString();

    var doi = core.normalizeDoi(source.doi || core.extractDoi(source.url || '') || core.extractDoi(source.title || ''));
    var cacheKey = cacheKeyFor({ doi: doi, title: source.title, url: source.url, isRedirect: source.isRedirect });

    var pre = Promise.resolve(null);
    if (cache && typeof cache.get === 'function') {
      pre = Promise.resolve().then(function () { return cache.get(cacheKey); }).then(function (cached) {
        if (cached && cached.metadata && cached.verification &&
            cached.verification.status && cached.verification.status !== STATUS.ERROR &&
            (Date.now() - Date.parse(cached.verification.checkedAt || 0)) < ttlMs) {
          return Object.assign({}, source, {
            doi: cached.doi || doi || source.doi || '',
            metadata: cached.metadata,
            verification: Object.assign({}, cached.verification, { cached: true })
          });
        }
        return null;
      }).then(function (r) { return r; }, function () { return null; });
    }

    return pre.then(function (cachedResult) {
      if (cachedResult) return cachedResult;
      if (!fetchImpl) return errorResult(source, doi, 'fetch is unavailable', checkedAt);

      var tried = [];
      var networkFailures = 0;
      var anyOk = false;

      function step(url, label) {
        tried.push(label);
        return requestJson(fetchImpl, url, timeoutMs).then(function (r) {
          if (r.ok) anyOk = true;
          else if (r.network) networkFailures++;
          else anyOk = true; // HTTP error / 404: the service answered
          return r;
        });
      }

      var chain = Promise.resolve(null);

      // A. DOI lookup: Crossref → OpenAlex
      if (doi) {
        chain = chain.then(function (result) {
          if (result) return result;
          return step(crossrefDoiUrl(doi), 'crossref:doi').then(function (r) {
            if (r.ok && r.data && r.data.message) {
              var item = crossrefWorkToItem(r.data.message);
              if (item) return { item: item, provider: 'crossref', matchedBy: 'doi', score: 1, status: STATUS.VERIFIED };
            }
            return null;
          });
        }).then(function (result) {
          if (result) return result;
          return step(openAlexDoiUrl(doi), 'openalex:doi').then(function (r) {
            if (r.ok && r.data && (r.data.id || r.data.title || r.data.display_name)) {
              var item = openAlexWorkToItem(r.data);
              if (item) {
                return {
                  item: item, provider: 'openalex', matchedBy: 'doi', score: 1,
                  // A DOI that resolves in OpenAlex but not Crossref: still authoritative
                  status: STATUS.VERIFIED
                };
              }
            }
            return null;
          });
        });
      }

      // B. Title search: OpenAlex → Crossref
      var queryTitle = sanitizeQueryTitle(source.title || '');
      chain = chain.then(function (result) {
        if (result || queryTitle.length < 6) return result;
        return step(openAlexSearchUrl(queryTitle, 5), 'openalex:title').then(function (r) {
          if (r.ok && r.data && Array.isArray(r.data.results)) {
            var best = pickBestWork(queryTitle, r.data.results, 'openalex');
            if (best && best.score >= TITLE_PROBABLE_THRESHOLD) {
              return {
                item: best.item, provider: 'openalex', matchedBy: 'title', score: best.score,
                status: best.score >= TITLE_VERIFIED_THRESHOLD ? STATUS.VERIFIED : STATUS.PROBABLE
              };
            }
          }
          return null;
        });
      }).then(function (result) {
        if (result || queryTitle.length < 6) return result;
        return step(crossrefSearchUrl(queryTitle, 5), 'crossref:title').then(function (r) {
          if (r.ok && r.data && r.data.message && Array.isArray(r.data.message.items)) {
            var best = pickBestWork(queryTitle, r.data.message.items, 'crossref');
            if (best && best.score >= TITLE_PROBABLE_THRESHOLD) {
              return {
                item: best.item, provider: 'crossref', matchedBy: 'title', score: best.score,
                status: best.score >= TITLE_VERIFIED_THRESHOLD ? STATUS.VERIFIED : STATUS.PROBABLE
              };
            }
          }
          return result;
        });
      });

      return chain.then(function (result) {
        var out;
        if (result) {
          out = buildResult(source, doi, result, tried, checkedAt);
        } else if (networkFailures > 0 && !anyOk) {
          out = errorResult(source, doi, 'Network error – could not reach Crossref or OpenAlex', checkedAt);
        } else {
          out = Object.assign({}, source, {
            doi: doi || source.doi || '',
            metadata: null,
            verification: { status: STATUS.UNVERIFIED, provider: null, matchedBy: null, score: 0, checkedAt: checkedAt, tried: tried }
          });
        }
        if (cache && typeof cache.set === 'function' && out.verification.status !== STATUS.ERROR) {
          try {
            Promise.resolve(cache.set(cacheKey, {
              doi: out.doi || '',
              metadata: out.metadata || null,
              verification: out.verification
            })).catch(function () { /* ignore cache write errors */ });
          } catch (e) { /* ignore */ }
        }
        return out;
      });
    });
  }

  /**
   * After verification, fold together sources whose metadata resolved to the
   * same DOI (e.g. the publisher URL and https://doi.org/... of one paper).
   * Keeps the first occurrence (highest extraction priority).
   */
  function mergeVerifiedDuplicates(sources) {
    var list = Array.isArray(sources) ? sources : [];
    var seen = Object.create(null);
    var items = [];
    var merged = 0;
    for (var i = 0; i < list.length; i++) {
      var s = list[i];
      if (!s) continue;
      var meta = s.metadata || null;
      var v = s.verification || {};
      var key = null;
      if (meta && (v.status === STATUS.VERIFIED || v.status === STATUS.PROBABLE)) {
        if (meta.doi) key = 'doi:' + meta.doi;
        else if (meta.title) key = 'title:' + normalizeTitleForMatch(meta.title);
        if (key === 'title:') key = null;
      }
      if (key && seen[key] !== undefined) {
        merged++;
        continue;
      }
      if (key) seen[key] = items.length;
      items.push(s);
    }
    return { items: items, merged: merged };
  }

  function verifyAll(sources, options) {
    options = options || {};
    var list = Array.isArray(sources) ? sources : [];
    var concurrency = Math.max(1, Math.min(options.concurrency || 2, 6));
    var results = new Array(list.length);
    var nextIndex = 0;

    function worker() {
      var i = nextIndex++;
      if (i >= list.length) return Promise.resolve();
      if (options.isCancelled && options.isCancelled()) {
        results[i] = list[i];
        return worker();
      }
      return verifySource(list[i], options).then(function (res) {
        results[i] = res;
        if (typeof options.onResult === 'function') {
          try { options.onResult(res, i); } catch (e) { /* ignore listener errors */ }
        }
      }, function (err) {
        results[i] = errorResult(list[i], list[i].doi || '', (err && err.message) || String(err), new Date().toISOString());
        if (typeof options.onResult === 'function') {
          try { options.onResult(results[i], i); } catch (e2) { /* ignore */ }
        }
      }).then(worker);
    }

    var workers = [];
    for (var w = 0; w < Math.min(concurrency, list.length); w++) workers.push(worker());
    return Promise.all(workers).then(function () {
      return results.map(function (r, i) { return r || list[i]; });
    });
  }

  return {
    STATUS: STATUS,
    TITLE_VERIFIED_THRESHOLD: TITLE_VERIFIED_THRESHOLD,
    TITLE_PROBABLE_THRESHOLD: TITLE_PROBABLE_THRESHOLD,
    CACHE_TTL_MS: CACHE_TTL_MS,
    crossrefDoiUrl: crossrefDoiUrl,
    crossrefSearchUrl: crossrefSearchUrl,
    openAlexDoiUrl: openAlexDoiUrl,
    openAlexSearchUrl: openAlexSearchUrl,
    normalizeTitleForMatch: normalizeTitleForMatch,
    titleSimilarity: titleSimilarity,
    sanitizeQueryTitle: sanitizeQueryTitle,
    splitDisplayName: splitDisplayName,
    mapCrossrefType: mapCrossrefType,
    mapOpenAlexType: mapOpenAlexType,
    crossrefWorkToItem: crossrefWorkToItem,
    openAlexWorkToItem: openAlexWorkToItem,
    pickBestWork: pickBestWork,
    cacheKeyFor: cacheKeyFor,
    mergeVerifiedDuplicates: mergeVerifiedDuplicates,
    verifySource: verifySource,
    verifyAll: verifyAll
  };
});
