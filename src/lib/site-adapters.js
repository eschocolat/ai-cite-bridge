/*
 * AI Cite Bridge – site-adapters.js
 * DOM extraction for Perplexity, ChatGPT and Gemini.
 *
 * Strategy (resilient to markup churn – no single selector is trusted):
 *   1. Heading-based discovery: find a "Sources / Citations / References" heading
 *      and collect the external links in its surrounding block.
 *   2. Source/citation containers: class/data-testid fragments like
 *      "source", "citation", "source-card".
 *   3. Answer containers ("prose", assistant message, model-response).
 *   4. Fallback: every external link on the page (only if 1–3 found nothing).
 * Every candidate passes through URL filtering (own hosts, same-site, share
 * links, static assets, login pages) and URL/DOI deduplication.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./extractor-core.js'));
  } else {
    root.AiCiteBridge = root.AiCiteBridge || {};
    root.AiCiteBridge.adapters = factory(root.AiCiteBridge.core);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (core) {
  'use strict';

  var MAX_SOURCES = 100;
  var MAX_ANCHORS_PER_SELECTOR = 500;

  var HEADING_EN_RE = /^(?:sources?|citations?|references?|bibliography|works\s+cited|cited\s+by|links?)\b[\s:：·•()\[\]0-9./-]*$/i;
  var HEADING_KO_RE = /^(?:출처|참고\s?문헌|참고\s?자료|인용)[\s:：·•()\[\]0-9]*$/;

  var JUNK_LABELS = {
    'sources': 1, 'source': 1, 'citations': 1, 'citation': 1, 'references': 1,
    'open': 1, 'open link': 1, 'visit': 1, 'share': 1, 'copy': 1, 'copy link': 1,
    'save': 1, 'save to zotero': 1, 'pdf': 1, '(pdf)': 1, 'open in new tab': 1,
    'link': 1, 'read more': 1, 'more': 1, 'show more': 1, 'see more': 1,
    'view source': 1, 'click': 1, 'here': 1, 'this link': 1, 'website': 1,
    'learn more': 1, 'external link': 1, 'opens in a new tab': 1
  };

  var SITE_RULES = [
    {
      id: 'perplexity',
      label: 'Perplexity',
      hostPattern: /(^|\.)perplexity\.ai$/i,
      ownHosts: ['perplexity.ai', 'pplx.ai', 'perplexity.com'],
      sourceSelectors: [
        '[data-testid*="source" i]',
        '[data-testid*="citation" i]',
        '[class*="source" i]',
        '[class*="citation" i]',
        'cite'
      ],
      answerSelectors: [
        '[class*="prose" i]',
        '[id*="markdown" i]',
        '[class*="answer" i]',
        'article',
        'main'
      ]
    },
    {
      id: 'chatgpt',
      label: 'ChatGPT',
      hostPattern: /(^|\.)(chatgpt\.com|chat\.openai\.com)$/i,
      ownHosts: ['chatgpt.com', 'openai.com', 'oaistatic.com', 'oaiusercontent.com', 'chat.openai.com'],
      sourceSelectors: [
        '[data-testid*="source" i]',
        '[data-testid*="citation" i]',
        '[class*="citation" i]',
        '[class*="source" i]'
      ],
      answerSelectors: [
        '[data-message-author-role="assistant"]',
        'article[data-testid^="conversation-turn"]',
        '[class*="markdown" i]',
        'main'
      ]
    },
    {
      id: 'gemini',
      label: 'Gemini',
      hostPattern: /(^|\.)gemini\.google\.com$/i,
      ownHosts: ['gemini.google.com', 'google.com', 'googleusercontent.com', 'gstatic.com', 'googleapis.com', 'withgoogle.com'],
      sourceSelectors: [
        'source-card',
        'source-footnote',
        '[data-testid*="source" i]',
        '[data-testid*="citation" i]',
        '[class*="citation" i]',
        '[class*="source-card" i]',
        '[class*="sources-list" i]',
        '[class*="source" i]'
      ],
      answerSelectors: [
        'model-response',
        'message-content',
        'response-container',
        '[class*="model-response" i]',
        '[class*="response-content" i]',
        '[class*="markdown" i]',
        'main'
      ]
    }
  ];

  function detectSite(hostOrUrl) {
    var host = hostOrUrl || '';
    if (/^https?:\/\//i.test(host)) host = core.domainOf(host);
    for (var i = 0; i < SITE_RULES.length; i++) {
      if (SITE_RULES[i].hostPattern.test(host)) return SITE_RULES[i];
    }
    return null;
  }

  function safeQueryAll(scope, selector) {
    try {
      return scope.querySelectorAll(selector);
    } catch (e) {
      return [];
    }
  }

  function visibleText(el) {
    if (!el) return '';
    var t = '';
    if (typeof el.innerText === 'string' && el.innerText.trim()) t = el.innerText;
    else t = el.textContent || '';
    return String(t).replace(/\r/g, '');
  }

  function isHeadingText(text) {
    if (!text) return false;
    var t = String(text).replace(/\s+/g, ' ').trim();
    if (!t || t.length > 40) return false;
    return HEADING_EN_RE.test(t) || HEADING_KO_RE.test(t);
  }

  function findCitationNumber(a) {
    try {
      var aria = a.getAttribute('aria-label') || '';
      var m = aria.match(/(?:citation|source|reference)\s*#?\s*(\d{1,3})/i);
      if (m) return parseInt(m[1], 10);
      var text = (a.textContent || '').trim();
      var m2 = text.match(/^(?:\[(\d{1,3})\]|\((\d{1,3})\)|(\d{1,3})[.)])(?:\s|$)/);
      if (m2) return parseInt(m2[1] || m2[2] || m2[3], 10);
      var prev = a.previousElementSibling;
      if (prev) {
        var pt = (prev.textContent || '').trim();
        var m3 = pt.match(/^\[?(\d{1,3})[\].:)]?$/);
        if (m3 && pt.length <= 5) return parseInt(m3[1], 10);
      }
    } catch (e) { /* ignore */ }
    return null;
  }

  function detectDomainFromText(text) {
    if (!text) return '';
    var m = String(text).match(/\b((?:[a-z0-9-]+\.)+(?:com|org|net|edu|gov|io|ai|co|dev|app|info|biz|me|tv|kr|uk|de|fr|jp|cn|ca|au|nl|ch|se|no|es|it|ru|br|in))\b\/?/i);
    if (!m) return '';
    var d = m[1].toLowerCase();
    if (/^(?:www\.)?(?:perplexity|chatgpt|gemini|google)\.[a-z]+$/i.test(d)) return '';
    return d;
  }

  function pickTitleFromLines(lines, domain) {
    var list = [];
    for (var i = 0; i < lines.length; i++) {
      var cleaned = core.cleanTitle(lines[i], domain);
      if (!cleaned) continue;
      if (core.looksLikeDomainOnly(cleaned)) continue;
      if (JUNK_LABELS[cleaned.toLowerCase()]) continue;
      // Drop a leading "domain.tld" token if the card puts the domain first
      if (domain) {
        var first = cleaned.split(' ')[0].toLowerCase().replace(/^www\./, '').replace(/[|·:/-]+$/, '');
        if (first === domain.toLowerCase() && cleaned.length > domain.length + 4) {
          cleaned = cleaned.slice(cleaned.indexOf(' ') + 1).replace(/^[·|:\-–—]+\s*/, '').trim();
        }
      }
      list.push(cleaned);
    }
    if (!list.length) return '';
    var best = list[0];
    for (var j = 1; j < Math.min(list.length, 3); j++) {
      if (list[j].length > best.length && list[j].length <= 220) best = list[j];
    }
    if (best.length > 300) best = best.slice(0, 297).trim() + '…';
    return best;
  }

  function fallbackTitleForUrl(url) {
    var doi = core.extractDoi(url);
    if (doi) return 'DOI ' + doi;
    var ax = core.extractArxivId(url);
    if (ax) return 'arXiv:' + ax;
    return core.slugToTitle(url);
  }

  function extractLinkTitle(a, url, domain) {
    // 1. A dedicated title element inside the anchor (card layouts)
    var titleEl = null;
    try {
      titleEl = a.querySelector('h1,h2,h3,h4,h5,h6,[class*="title" i],[data-testid*="title" i],strong,b');
    } catch (e) { titleEl = null; }
    if (titleEl) {
      var tt = visibleText(titleEl).split(/\n+/);
      var picked = pickTitleFromLines(tt, domain);
      if (picked && picked.length >= 3) return picked;
    }
    // 2. Anchor visible text, line by line (innerText gives lines in Chrome)
    var raw = visibleText(a);
    var lines = raw.split(/\n+/).map(function (l) { return l.trim(); }).filter(Boolean);
    if (lines.length) {
      var fromLines = pickTitleFromLines(lines, domain);
      if (fromLines) return fromLines;
      // One-line "Title domain.tld" or "domain.tld Title"
      var joined = lines.join(' ');
      if (domain) {
        var reLead = new RegExp('^(?:www\\.)?' + domain.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*[·|:\\-–—]?\\s*', 'i');
        if (reLead.test(joined)) joined = joined.replace(reLead, '');
        var t2 = core.cleanTitle(joined, domain);
        if (t2 && t2.length >= 3 && !core.looksLikeDomainOnly(t2)) return t2.slice(0, 300);
      }
    }
    // 3. Accessibility attributes / image alt
    var attrTitle = a.getAttribute('title') || a.getAttribute('aria-label') || '';
    var fromAttr = core.cleanTitle(attrTitle, domain);
    if (fromAttr && !core.looksLikeDomainOnly(fromAttr) && !JUNK_LABELS[fromAttr.toLowerCase()]) {
      return fromAttr.slice(0, 300);
    }
    try {
      var img = a.querySelector('img[alt]');
      if (img) {
        var alt = core.cleanTitle(img.getAttribute('alt'), domain);
        if (alt && !core.looksLikeDomainOnly(alt) && !JUNK_LABELS[alt.toLowerCase()]) return alt.slice(0, 300);
      }
    } catch (e2) { /* ignore */ }
    // 4. Fallback: DOI / arXiv identifier, else humanized URL slug
    return fallbackTitleForUrl(url);
  }

  function makeCandidate(a, priority, hint, baseUrl, pageHost) {
    // User-authored prompts and site navigation are never sources
    try {
      if (a.closest && (a.closest('[data-message-author-role="user"]') || a.closest('nav') || a.closest('[role="navigation"]'))) return null;
    } catch (e) { /* ignore */ }
    var href = a.getAttribute('href');
    if (!href) {
      try { href = a.href; } catch (e) { href = ''; }
    }
    if (!href || /^(?:#|javascript:|mailto:|tel:)/i.test(href.trim())) return null;
    var resolved = core.normalizeUrl(href, baseUrl);
    if (!resolved) return null;
    var url = core.unwrapRedirectUrl(resolved);
    if (!url) return null;
    var isVertexRedirect = /^https?:\/\/vertexaisearch\.cloud\.google\.com\/grounding-api-redirect\//i.test(url);
    if (!isVertexRedirect && core.isExcludedUrl(url, { pageHost: pageHost, ownHosts: null })) return null;
    var domain = core.domainOf(url);
    var title = extractLinkTitle(a, url, isVertexRedirect ? '' : domain);
    if (isVertexRedirect && title) {
      var guessed = detectDomainFromText(title);
      if (guessed) {
        title = core.cleanTitle(title, guessed);
        domain = guessed;
      }
    }
    return {
      url: url,
      title: title || '',
      priority: priority,
      sourceHint: hint,
      domain: domain,
      citationIndex: findCitationNumber(a),
      isRedirect: isVertexRedirect
    };
  }

  function collectHeadingLinks(doc, out, baseUrl, pageHost) {
    var els;
    try {
      els = doc.querySelectorAll('h1,h2,h3,h4,h5,h6,[role="heading"],[class*="heading" i],[class*="title" i],[class*="label" i],button,summary,legend,dt');
    } catch (e) {
      els = [];
    }
    var seen = typeof WeakSet !== 'undefined' ? new WeakSet() : null;
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      if (seen && seen.has(el)) continue;
      if (seen) seen.add(el);
      if (!isHeadingText(visibleText(el))) continue;
      // Find an ancestor block that holds the link list (climb at most 3 levels)
      var container = el.parentElement;
      var depth = 0;
      while (container && depth < 3) {
        var anchors = safeQueryAll(container, 'a[href]');
        if (anchors.length > 0 && anchors.length <= 80) break;
        container = container.parentElement;
        depth++;
      }
      if (!container) continue;
      var found = safeQueryAll(container, 'a[href]');
      for (var j = 0; j < found.length && j < 80; j++) {
        var c = makeCandidate(found[j], 3, 'heading', baseUrl, pageHost);
        if (c) out.push(c);
      }
      // Also look at following siblings when the heading is outside the list
      var sib = el.nextElementSibling;
      var hops = 0;
      while (sib && hops < 2) {
        var sa = safeQueryAll(sib, 'a[href]');
        for (var k = 0; k < sa.length && k < 80; k++) {
          var c2 = makeCandidate(sa[k], 3, 'heading', baseUrl, pageHost);
          if (c2) out.push(c2);
        }
        sib = sib.nextElementSibling;
        hops++;
      }
    }
  }

  function collectFromScopes(doc, selectors, out, priority, hint, baseUrl, pageHost, seenAnchors, seenPriority) {
    for (var s = 0; s < selectors.length; s++) {
      var scopes = safeQueryAll(doc, selectors[s]);
      var count = 0;
      for (var i = 0; i < scopes.length; i++) {
        var sc = scopes[i];
        if (!sc || sc === doc) continue;
        var anchors = safeQueryAll(sc, 'a[href]');
        for (var j = 0; j < anchors.length; j++) {
          var a = anchors[j];
          if (seenAnchors && seenAnchors.has(a)) {
            if (seenPriority && seenPriority.get(a) >= priority) continue;
          }
          if (seenAnchors) seenAnchors.add(a);
          if (seenPriority) seenPriority.set(a, Math.max(seenPriority.get(a) || 0, priority));
          var c = makeCandidate(a, priority, hint, baseUrl, pageHost);
          if (c) out.push(c);
          count++;
          if (count > MAX_ANCHORS_PER_SELECTOR) break;
        }
        if (count > MAX_ANCHORS_PER_SELECTOR) break;
      }
    }
  }

  function normalizeCandidate(c) {
    if (!c) return null;
    var url = core.unwrapRedirectUrl(c.url) || core.normalizeUrl(c.url);
    if (!url) return null;
    return {
      url: url,
      title: (c.title || '').trim(),
      priority: c.priority || 0,
      sourceHint: c.sourceHint || '',
      citationIndex: c.citationIndex != null ? c.citationIndex : null,
      isRedirect: !!c.isRedirect,
      domain: c.domain || core.domainOf(url),
      doi: core.extractDoi(url) || core.extractDoi(c.title || '')
    };
  }

  function filterCandidates(raw, ctx) {
    var out = [];
    var own = ctx.ownHosts || [];
    for (var i = 0; i < raw.length; i++) {
      var c = normalizeCandidate(raw[i]);
      if (!c) continue;
      if (!c.isRedirect && core.isExcludedUrl(c.url, { pageHost: ctx.pageHost, ownHosts: own })) continue;
      if (c.isRedirect && (c.title || '').length < 4) continue;
      out.push(c);
    }
    return out;
  }

  function sortByCitationOrder(sources) {
    var numbered = 0;
    for (var i = 0; i < sources.length; i++) if (sources[i].citationIndex != null) numbered++;
    if (numbered >= 2 && numbered >= Math.ceil(sources.length / 2)) {
      sources.sort(function (a, b) {
        var ai = a.citationIndex != null ? a.citationIndex : 1e9;
        var bi = b.citationIndex != null ? b.citationIndex : 1e9;
        return ai - bi;
      });
    }
    return sources;
  }

  function extractSources(doc, pageUrl) {
    var normPage = core.normalizeUrl(pageUrl) || pageUrl || '';
    var pageHost = core.domainOf(normPage);
    var rule = detectSite(pageHost);
    if (!rule) {
      return { supported: false, site: 'unknown', siteLabel: '', pageUrl: normPage, pageHost: pageHost, sources: [] };
    }
    var ctx = { pageHost: pageHost, ownHosts: rule.ownHosts };
    var seenAnchors = typeof WeakSet !== 'undefined' ? new WeakSet() : null;
    var seenPriority = typeof WeakMap !== 'undefined' ? new WeakMap() : null;
    var raw = [];

    // 1) heading blocks
    try { collectHeadingLinks(doc, raw, normPage, pageHost); } catch (e) { /* keep going */ }

    // 2) source / citation containers (explicitly configured per site)
    // makeCandidate() calls isExcludedUrl with ownHosts=null, so own-host
    // filtering happens in filterCandidates(ctx) below.
    collectFromScopes(doc, rule.sourceSelectors, raw, 3, 'source-scope', normPage, pageHost, seenAnchors, seenPriority);

    // 3) answer containers
    collectFromScopes(doc, rule.answerSelectors, raw, 2, 'answer-scope', normPage, pageHost, seenAnchors, seenPriority);

    var filtered = filterCandidates(raw, ctx);
    var deduped = core.dedupeSources(filtered);

    // 4) last-resort fallback: every external link on the page
    if (deduped.length === 0) {
      var raw2 = [];
      var seen2 = typeof WeakSet !== 'undefined' ? new WeakSet() : null;
      var seenP2 = typeof WeakMap !== 'undefined' ? new WeakMap() : null;
      collectFromScopes(doc, ['body'], raw2, 1, 'body-fallback', normPage, pageHost, seen2, seenP2);
      var filtered2 = filterCandidates(raw2, ctx).filter(function (c) {
        // Drop obvious navigation noise: empty/short titles only allowed for academic hosts
        return c.academic || core.looksLikeAcademic(c.url) || (c.title && c.title.length >= 8);
      });
      deduped = core.dedupeSources(filtered2);
    }

    sortByCitationOrder(deduped);
    var sources = deduped.slice(0, MAX_SOURCES).map(function (s, i) {
      return {
        id: s.id,
        url: s.url,
        title: s.title || fallbackTitleForUrl(s.url) || s.domain,
        domain: s.domain,
        doi: s.doi || core.extractDoi(s.url) || '',
        order: i,
        citationIndex: s.citationIndex != null ? s.citationIndex : i + 1,
        sourceHint: s.sourceHint || '',
        academic: !!s.academic,
        isRedirect: !!s.isRedirect
      };
    });

    return {
      supported: true,
      site: rule.id,
      siteLabel: rule.label,
      pageUrl: normPage,
      pageHost: pageHost,
      sources: sources
    };
  }

  return {
    SITE_RULES: SITE_RULES,
    detectSite: detectSite,
    extractSources: extractSources,
    _internals: {
      isHeadingText: isHeadingText,
      pickTitleFromLines: pickTitleFromLines,
      extractLinkTitle: extractLinkTitle,
      findCitationNumber: findCitationNumber,
      detectDomainFromText: detectDomainFromText
    }
  };
});
