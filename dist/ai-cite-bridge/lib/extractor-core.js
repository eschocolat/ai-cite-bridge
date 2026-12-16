/*
 * AI Cite Bridge – extractor-core.js
 * Pure, DOM-free helpers shared by the content-script extractor, the popup and
 * the Node unit tests (UMD: attaches to globalThis.AiCiteBridge.core in a
 * browser / content script, module.exports in Node).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.AiCiteBridge = root.AiCiteBridge || {};
    root.AiCiteBridge.core = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var DOI_BODY = '10\\.\\d{4,9}\\/[-._;()/:A-Za-z0-9]+';
  var DOI_RE = new RegExp('\\b' + DOI_BODY, 'i');
  var ARXIV_RE = /arxiv\.org\/(?:abs|pdf|html)\/(\d{4}\.\d{4,5}|[a-z\-]+(?:\.[A-Z]{2})?\/\d{7})(?:v\d+)?/i;
  var ARXIV_DOI_RE = /10\.48550\/arxiv\.(\d{4}\.\d{4,5})(?:v\d+)?/i;

  var TRACKING_PARAMS = [
    'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'utm_id',
    'fbclid', 'gclid', 'gbraid', 'wbraid', 'msclkid', 'mc_cid', 'mc_eid',
    'igshid', 'ref', 'ref_src', 'ref_url', 'si', 'spm', 'scid', 'oc', 'trk',
    'source', 'src'
  ];

  var STATIC_EXT_RE = /\.(?:css|js|mjs|map|png|jpe?g|gif|svg|webp|avif|ico|bmp|woff2?|ttf|eot|otf|mp4|webm|mov|mp3|wav|ogg|zip|rar|7z|exe|dmg)$/i;

  var EXCLUDED_HOSTS = [
    'google.com', 'gstatic.com', 'googleusercontent.com', 'googleadservices.com',
    'doubleclick.net', 'googletagmanager.com', 'google-analytics.com', 'youtube.com/redirect'
  ];

  var ALLOWED_GOOGLE_HOSTS = ['scholar.google.com'];

  var SHARE_HOSTS = ['twitter.com', 'x.com', 'facebook.com', 'linkedin.com', 'reddit.com', 'pinterest.com', 't.me', 'wa.me', 'api.whatsapp.com', 'telegram.me'];

  var MULTI_PART_TLDS = [
    'co.uk', 'org.uk', 'ac.uk', 'gov.uk', 'co.kr', 'or.kr', 'ac.kr', 'go.kr', 'ne.kr',
    'com.au', 'net.au', 'org.au', 'co.jp', 'or.jp', 'ac.jp', 'go.jp', 'ne.jp',
    'com.br', 'com.cn', 'com.tw', 'com.hk', 'com.sg', 'com.mx', 'co.in', 'co.nz', 'co.za', 'co.il'
  ];

  var ACADEMIC_HOST_FRAGMENTS = [
    'arxiv.org', 'doi.org', 'pubmed', 'ncbi.nlm.nih.gov', 'nature.com', 'science.org',
    'sciencedirect', 'springer', 'wiley', 'ieeexplore', 'dl.acm.org', 'mdpi.com',
    'frontiersin', 'plos.org', 'jstor', 'cambridge.org', 'academic.oup.com', 'cell.com',
    'biorxiv', 'medrxiv', 'semanticscholar', 'aclanthology', 'openreview.net',
    'neurips', 'jmlr.org', 'tandfonline', 'sagepub', 'researchgate', 'ssrn.com',
    'nature.com', 'elifesciences', 'pnas.org', 'sciencemag', 'lancet.com', 'nejm.org',
    'bmj.com', 'jamanetwork', 'ahajournals', 'pubs.acs.org', 'rsc.org', 'iop.org',
    'aps.org', 'royalsocietypublishing', 'helsinki.fi', 'zenodo.org', 'osf.io'
  ];

  function hashString(str) {
    var h = 0x811c9dc5;
    var s = String(str == null ? '' : str);
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return ('0000000' + (h >>> 0).toString(16)).slice(-8);
  }

  function sourceId(url) {
    return 's_' + hashString(url);
  }

  function normalizeDoi(raw) {
    if (!raw || typeof raw !== 'string') return '';
    var s = raw.trim();
    try { s = decodeURIComponent(s); } catch (e) { /* keep as is */ }
    s = s.replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '')
      .replace(/^doi:\s*/i, '')
      .replace(/^https?:\/\/(?:www\.)?doi\.org\//i, '');
    var m = s.match(DOI_RE);
    if (!m) return '';
    var doi = m[0].replace(/[.,;:!?'"<>\]}]+$/g, '');
    // Trim unbalanced trailing parentheses (DOIs may contain parentheses, e.g. 10.1002/(SICI)1097-0258)
    while (doi.slice(-1) === ')' && (doi.match(/\)/g) || []).length > (doi.match(/\(/g) || []).length) {
      doi = doi.slice(0, -1);
    }
    return doi.toLowerCase();
  }

  function extractDoi(text) {
    return normalizeDoi(text);
  }

  function extractArxivId(text) {
    if (!text || typeof text !== 'string') return '';
    var m = text.match(ARXIV_RE);
    if (m) return m[1];
    var d = normalizeDoi(text);
    var dm = d && d.match(ARXIV_DOI_RE);
    if (dm) return dm[1].toLowerCase();
    var m3 = text.match(/arxiv:\s*(\d{4}\.\d{4,5})/i);
    if (m3) return m3[1];
    return '';
  }

  function registrableDomain(host) {
    if (!host) return '';
    var h = String(host).toLowerCase().replace(/^www\./, '').replace(/\.$/, '');
    var parts = h.split('.');
    if (parts.length <= 2) return h;
    var lastTwo = parts.slice(-2).join('.');
    if (MULTI_PART_TLDS.indexOf(lastTwo) !== -1 && parts.length >= 3) {
      return parts.slice(-3).join('.');
    }
    return lastTwo;
  }

  function domainOf(url) {
    if (!url) return '';
    try {
      var u = new URL(url);
      return u.hostname.toLowerCase().replace(/^www\./, '');
    } catch (e) {
      return '';
    }
  }

  function normalizeUrl(raw, base) {
    if (!raw || typeof raw !== 'string') return '';
    var s = raw.trim();
    if (!s || /^(?:javascript|mailto|tel|data|blob|about|chrome|chrome-extension|file):/i.test(s)) return '';
    var u;
    try {
      u = base ? new URL(s, base) : new URL(s);
    } catch (e) {
      return '';
    }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
    u.hash = '';
    for (var i = 0; i < TRACKING_PARAMS.length; i++) {
      u.searchParams.delete(TRACKING_PARAMS[i]);
    }
    u.hostname = u.hostname.toLowerCase().replace(/^www\./, '');
    if (u.pathname.length > 1) {
      u.pathname = u.pathname.replace(/\/+$/, '');
    }
    // Drop an empty query string left behind by deleted tracking params
    var href = u.href;
    href = href.replace(/\?(?:&|$)/, '').replace(/#$/, '');
    return href;
  }

  function safeAtob(b64) {
    try {
      if (typeof atob === 'function') return atob(b64);
      if (typeof Buffer !== 'undefined') return Buffer.from(b64, 'base64').toString('binary');
    } catch (e) { /* ignore */ }
    return '';
  }

  function unwrapRedirectUrl(raw) {
    var normalized = normalizeUrl(raw);
    if (!normalized) return '';
    var u;
    try { u = new URL(normalized); } catch (e) { return ''; }
    var host = u.hostname;
    // Google redirect: google.com/url?q=https://...
    if ((host === 'google.com' || /\.google\.[a-z.]+$/.test(host)) && u.pathname === '/url') {
      var q = u.searchParams.get('q') || u.searchParams.get('url');
      if (q && /^https?:\/\//i.test(q)) return normalizeUrl(q);
    }
    // Bing redirect: bing.com/ck/a?...&u=a1<base64>
    if (host === 'bing.com' && u.pathname.indexOf('/ck/a') === 0) {
      var enc = u.searchParams.get('u') || '';
      if (enc.indexOf('a1') === 0) {
        var decoded = safeAtob(enc.slice(2).replace(/-/g, '+').replace(/_/g, '/'));
        if (decoded && /^https?:\/\//i.test(decoded)) return normalizeUrl(decoded);
      }
    }
    // DuckDuckGo redirect
    if (host === 'duckduckgo.com' && /^\/l\/?$/.test(u.pathname)) {
      var uddg = u.searchParams.get('uddg');
      if (uddg && /^https?:\/\//i.test(uddg)) return normalizeUrl(uddg);
    }
    // Facebook link shim
    if (host === 'l.facebook.com' && u.pathname === '/l.php') {
      var fu = u.searchParams.get('u');
      if (fu && /^https?:\/\//i.test(fu)) return normalizeUrl(fu);
    }
    // Yahoo redirect: r.search.yahoo.com/.../RU=<encoded>/RK=
    if (/search\.yahoo\.com$/i.test(host)) {
      var m = u.pathname.match(/\/RU=([^/]+)\//);
      if (m) {
        var yu = '';
        try { yu = decodeURIComponent(m[1]); } catch (e) { yu = m[1]; }
        if (/^https?:\/\//i.test(yu)) return normalizeUrl(yu);
      }
    }
    return normalized;
  }

  function isExcludedUrl(rawUrl, opts) {
    opts = opts || {};
    var url = unwrapRedirectUrl(rawUrl);
    if (!url) return true;
    if (url.length > 2000) return true;
    var host = domainOf(url);
    if (!host || host.indexOf('.') === -1) return true;

    // Same-site links are navigation, not sources
    var pageHost = opts.pageHost ? String(opts.pageHost).toLowerCase().replace(/^www\./, '') : '';
    if (pageHost) {
      if (host === pageHost) return true;
      if (registrableDomain(host) === registrableDomain(pageHost)) return true;
    }

    // Own hosts of the AI product itself
    var own = opts.ownHosts || [];
    for (var i = 0; i < own.length; i++) {
      var o = String(own[i]).toLowerCase();
      if (host === o || host.slice(-(o.length + 1)) === '.' + o) return true;
    }

    // Global excluded hosts (Google account/search infrastructure etc.)
    if (ALLOWED_GOOGLE_HOSTS.indexOf(host) === -1) {
      for (var g = 0; g < EXCLUDED_HOSTS.length; g++) {
        var eh = EXCLUDED_HOSTS[g];
        if (eh.indexOf('/') !== -1) continue;
        if (host === eh || host.slice(-(eh.length + 1)) === '.' + eh) return true;
      }
    }

    // Share / intent links
    for (var s = 0; s < SHARE_HOSTS.length; s++) {
      var sh = SHARE_HOSTS[s];
      if (host === sh || host.slice(-(sh.length + 1)) === '.' + sh) {
        var path = '';
        try { path = new URL(url).pathname.toLowerCase(); } catch (e) { /* ignore */ }
        if (/\/(?:intent|share|sharer|sharearticle|submit|share\/?)/.test(path)) return true;
      }
    }

    // Static assets
    var pathname = '';
    try { pathname = new URL(url).pathname; } catch (e) { /* ignore */ }
    if (STATIC_EXT_RE.test(pathname)) return true;

    // Common login / legal pages
    if (/^\/(?:login|signin|sign-in|signup|sign-up|logout|settings|account|pricing|upgrade)(?:\/|$)/i.test(pathname)) return true;

    return false;
  }

  function cleanTitle(text, domain) {
    if (!text || typeof text !== 'string') return '';
    var t = text.replace(/[\u00a0\u200b\u200c\u200d\ufeff]/g, ' ').replace(/\s+/g, ' ').trim();
    // Remove accessibility suffixes
    t = t.replace(/\s*[([\-–—]?\s*opens in a new (?:tab|window)\s*[)\]]?\s*$/i, '').trim();
    // Remove leading citation markers: "[1] ", "1. ", "(3) ", bullets
    t = t.replace(/^(?:\[\d{1,3}\]|\(\d{1,3}\)|\d{1,3}[.)])\s*/, '').trim();
    t = t.replace(/^[•·▪◦\-–—]+\s*/, '').trim();
    // Remove trailing domain suffix (" - arxiv.org", "| Nature.com", "· www.nature.com")
    if (domain) {
      var esc = String(domain).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/^www\./, '');
      var re = new RegExp('\\s*(?:[|\\-–—:·•]\\s*)?(?:www\\.)?' + esc + '\\s*$', 'i');
      t = t.replace(re, '').trim();
    }
    // Generic trailing " | something.tld"
    t = t.replace(/\s*[|·]\s*[a-z0-9-]+(?:\.[a-z]{2,})+\s*$/i, '').trim();
    // Trailing ellipsis cleanup
    t = t.replace(/\s*(?:\.{3}|…)\s*$/, '').trim();
    return t;
  }

  function looksLikeDomainOnly(text) {
    if (!text) return true;
    var t = String(text).trim().replace(/^https?:\/\//i, '').replace(/^www\./i, '').replace(/\/$/, '');
    return /^[a-z0-9-]+(?:\.[a-z0-9-]+)+(?::\d+)?(?:\/\S*)?$/i.test(t) && t.length < 120;
  }

  /** Titles generated from the URL when the anchor had no real text. */
  function looksLikeFallbackTitle(text) {
    var t = String(text || '').trim();
    if (!t) return true;
    if (/^DOI\s+10\./i.test(t)) return true;
    if (/^arXiv:/i.test(t)) return true;
    if (/^https?:\/\//i.test(t)) return true;
    return looksLikeDomainOnly(t);
  }

  function slugToTitle(url) {
    if (!url) return '';
    try {
      var u = new URL(url);
      var segs = u.pathname.split('/').filter(Boolean);
      if (!segs.length) return u.hostname.replace(/^www\./, '');
      var last = segs[segs.length - 1];
      last = last.replace(/\.[a-z0-9]{1,5}$/i, '');
      try { last = decodeURIComponent(last); } catch (e) { /* ignore */ }
      last = last.replace(/[-_+]+/g, ' ').replace(/\s+/g, ' ').trim();
      if (!last) return u.hostname.replace(/^www\./, '');
      if (last === last.toLowerCase()) {
        last = last.replace(/\b[a-z]/g, function (c) { return c.toUpperCase(); });
      }
      return last.length > 140 ? last.slice(0, 137).trim() + '…' : last;
    } catch (e) {
      return '';
    }
  }

  function looksLikeAcademic(url) {
    if (!url) return false;
    if (extractDoi(url)) return true;
    var host = domainOf(url);
    if (!host) return false;
    for (var i = 0; i < ACADEMIC_HOST_FRAGMENTS.length; i++) {
      if (host.indexOf(ACADEMIC_HOST_FRAGMENTS[i]) !== -1) return true;
    }
    return false;
  }

  function stripJats(html) {
    if (!html || typeof html !== 'string') return '';
    var s = html.replace(/<[^>]+>/g, ' ');
    s = s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
      .replace(/&#39;|&apos;/g, "'").replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
    s = s.replace(/&#x([0-9a-f]+);/gi, function (_, h) { try { return String.fromCodePoint(parseInt(h, 16)); } catch (e) { return ''; } });
    s = s.replace(/&#(\d+);/g, function (_, d) { try { return String.fromCodePoint(parseInt(d, 10)); } catch (e) { return ''; } });
    return s.replace(/\s+/g, ' ').trim();
  }

  /**
   * Deduplicate candidates by URL (and by DOI when present), keeping the first
   * occurrence order and the strongest title/priority.
   */
  function dedupeSources(candidates) {
    var out = [];
    var byKey = Object.create(null);
    for (var i = 0; i < (candidates || []).length; i++) {
      var c = candidates[i] || {};
      var url = unwrapRedirectUrl(c.url) || normalizeUrl(c.url);
      if (!url) continue;
      var doi = c.doi ? normalizeDoi(c.doi) : extractDoi(url);
      var urlKey = 'u:' + url;
      var doiKey = doi ? 'd:' + doi : '';
      var existingIdx = byKey[urlKey];
      if (existingIdx === undefined && doiKey) existingIdx = byKey[doiKey];
      if (existingIdx !== undefined) {
        var ex = out[existingIdx];
        ex.priority = Math.max(ex.priority || 0, c.priority || 0);
        var newTitle = (c.title || '').trim();
        if (newTitle && !looksLikeFallbackTitle(newTitle) && looksLikeFallbackTitle(ex.title)) {
          ex.title = newTitle;
        } else if (newTitle && !ex.title) {
          ex.title = newTitle;
        }
        if (!ex.doi && doi) ex.doi = doi;
        if (c.citationIndex != null && ex.citationIndex == null) ex.citationIndex = c.citationIndex;
        if (c.sourceHint && !ex.sourceHint) ex.sourceHint = c.sourceHint;
        if (c.isRedirect) ex.isRedirect = true;
        if (c.domain && (!ex.domain || ex.domain === domainOf(url))) ex.domain = c.domain;
        byKey[urlKey] = existingIdx;
        if (doiKey) byKey[doiKey] = existingIdx;
        continue;
      }
      var item = {
        id: sourceId(url),
        url: url,
        title: (c.title || '').trim(),
        domain: c.domain || domainOf(url),
        doi: doi || '',
        priority: c.priority || 0,
        citationIndex: c.citationIndex != null ? c.citationIndex : null,
        sourceHint: c.sourceHint || '',
        isRedirect: !!c.isRedirect,
        academic: looksLikeAcademic(url)
      };
      var idx = out.length;
      out.push(item);
      byKey[urlKey] = idx;
      if (doiKey) byKey[doiKey] = idx;
    }
    return out;
  }

  return {
    DOI_RE: DOI_RE,
    hashString: hashString,
    sourceId: sourceId,
    normalizeDoi: normalizeDoi,
    extractDoi: extractDoi,
    extractArxivId: extractArxivId,
    normalizeUrl: normalizeUrl,
    unwrapRedirectUrl: unwrapRedirectUrl,
    domainOf: domainOf,
    registrableDomain: registrableDomain,
    isExcludedUrl: isExcludedUrl,
    cleanTitle: cleanTitle,
    looksLikeDomainOnly: looksLikeDomainOnly,
    looksLikeFallbackTitle: looksLikeFallbackTitle,
    slugToTitle: slugToTitle,
    looksLikeAcademic: looksLikeAcademic,
    stripJats: stripJats,
    dedupeSources: dedupeSources
  };
});
