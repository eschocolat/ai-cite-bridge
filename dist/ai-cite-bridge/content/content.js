/*
 * AI Cite Bridge – content/content.js
 * Injected on demand with chrome.scripting.executeScript (activeTab) after
 * lib/extractor-core.js and lib/site-adapters.js. Defines
 * globalThis.__AiCiteBridgeExtract and returns the extraction result so the
 * popup can use it straight from the injection result.
 */
(function () {
  'use strict';
  var g = typeof globalThis !== 'undefined' ? globalThis : window;
  var bridge = g.AiCiteBridge;

  function extract() {
    var base = {
      supported: false,
      site: 'unknown',
      siteLabel: '',
      pageUrl: (typeof location !== 'undefined' ? location.href : ''),
      pageHost: '',
      pageTitle: (typeof document !== 'undefined' ? document.title || '' : ''),
      sources: [],
      extractedAt: Date.now()
    };
    try {
      if (!bridge || !bridge.adapters || !bridge.core) {
        base.error = 'Extractor modules failed to load';
        return base;
      }
      var res = bridge.adapters.extractSources(document, location.href);
      base.supported = !!res.supported;
      base.site = res.site || 'unknown';
      base.siteLabel = res.siteLabel || '';
      base.pageUrl = res.pageUrl || base.pageUrl;
      base.pageHost = res.pageHost || '';
      base.sources = Array.isArray(res.sources) ? res.sources : [];
      base.extractedAt = Date.now();
      return base;
    } catch (err) {
      base.error = String((err && err.message) || err);
      return base;
    }
  }

  g.__AiCiteBridgeExtract = extract;
  try {
    return extract();
  } catch (e) {
    return null;
  }
})();
