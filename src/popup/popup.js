/*
 * AI Cite Bridge – popup.js
 * Orchestrates: active-tab extraction (activeTab + scripting), Crossref/OpenAlex
 * verification, free-plan gating, Pro licence key entry and export.
 */
(function () {
  'use strict';

  var B = (typeof globalThis !== 'undefined' ? globalThis : window).AiCiteBridge || {};
  var core = B.core;
  var verify = B.verify;
  var exporters = B.exporters;
  var config = B.config || {};
  var license = B.license;
  var CHECKOUT_URL = config.CHECKOUT_URL || '';

  var CACHE_PREFIX = 'acb.cache.';
  var INJECT_FILES = ['lib/extractor-core.js', 'lib/site-adapters.js', 'content/content.js'];
  var FORMAT_LABELS = { bibtex: 'BibTeX', ris: 'RIS', csljson: 'CSL-JSON' };
  var FORMAT_EXT = { bibtex: '.bib', ris: '.ris', csljson: '.json' };
  var VERIFY_CONCURRENCY = 2;

  var state = {
    phase: 'extracting', // extracting | ready | empty | unsupported | error
    message: '',
    site: '',
    siteLabel: '',
    pageUrl: '',
    pageHost: '',
    sources: [],
    byId: {},
    selected: {},
    format: 'bibtex',
    isPro: false,
    licenseKey: '',
    licenseProvider: '',
    instanceId: null,
    activating: false,
    deactivating: false,
    verifyRunId: 0,
    tabId: null
  };

  var els = {};
  var rowRefs = {};
  var toastTimer = null;

  function chromeApi() {
    return (typeof chrome !== 'undefined' && chrome) ? chrome : null;
  }

  function $(id) {
    return document.getElementById(id);
  }

  function cacheEls() {
    els.app = $('app');
    els.siteSub = $('site-sub');
    els.planBadge = $('plan-badge');
    els.proPanel = $('pro-panel');
    els.buyProLink = $('buy-pro-link');
    els.bannerBuyLink = $('banner-buy-link');
    els.licenseInput = $('license-input');
    els.activateBtn = $('activate-btn');
    els.licenseMsg = $('license-msg');
    els.deactivateBtn = $('deactivate-btn');
    els.status = $('status');
    els.statusSpinner = $('status-spinner');
    els.statusTitle = $('status-title');
    els.statusDesc = $('status-desc');
    els.retryBtn = $('retry-btn');
    els.toolbar = $('toolbar');
    els.selectAll = $('select-all');
    els.selectedCount = $('selected-count');
    els.refreshBtn = $('refresh-btn');
    els.sourceList = $('source-list');
    els.limitBanner = $('limit-banner');
    els.limitTitle = $('limit-title');
    els.limitSub = $('limit-sub');
    els.unlockBtn = $('unlock-btn');
    els.exportBar = $('export-bar');
    els.copyBtn = $('copy-btn');
    els.downloadBtn = $('download-btn');
    els.toast = $('toast');
  }

  /* ------------------------------------------------------------------ *
   * Storage helpers (Promise-based chrome.storage.local)
   * ------------------------------------------------------------------ */

  function storageGet(key) {
    return new Promise(function (resolve) {
      var c = chromeApi();
      if (!c || !c.storage || !c.storage.local) { resolve({}); return; }
      try {
        var r = c.storage.local.get(key);
        if (r && typeof r.then === 'function') r.then(function (o) { resolve(o || {}); }, function () { resolve({}); });
        else resolve({});
      } catch (e) { resolve({}); }
    });
  }

  function storageSet(obj) {
    return new Promise(function (resolve) {
      var c = chromeApi();
      if (!c || !c.storage || !c.storage.local) { resolve(); return; }
      try {
        var r = c.storage.local.set(obj);
        if (r && typeof r.then === 'function') r.then(resolve, resolve);
        else resolve();
      } catch (e) { resolve(); }
    });
  }

  function storageRemove(key) {
    return new Promise(function (resolve) {
      var c = chromeApi();
      if (!c || !c.storage || !c.storage.local) { resolve(); return; }
      try {
        if (typeof c.storage.local.remove === 'function') {
          var r = c.storage.local.remove(key);
          if (r && typeof r.then === 'function') r.then(resolve, resolve);
          else resolve();
        } else {
          resolve();
        }
      } catch (e) { resolve(); }
    });
  }

  var cacheAdapter = {
    get: function (key) {
      var k = CACHE_PREFIX + key;
      return storageGet(k).then(function (o) { return o ? (o[k] || null) : null; });
    },
    set: function (key, value) {
      var obj = {};
      obj[CACHE_PREFIX + key] = value;
      return storageSet(obj);
    }
  };

  /* ------------------------------------------------------------------ *
   * Formatting helpers
   * ------------------------------------------------------------------ */

  function providerName(p) {
    if (p === 'crossref') return 'Crossref';
    if (p === 'openalex') return 'OpenAlex';
    return 'metadata';
  }

  function shortAuthorName(a) {
    if (!a) return '';
    return a.family || a.literal || a.given || '';
  }

  function shortAuthors(authors) {
    var list = (authors || []).map(shortAuthorName).filter(Boolean);
    if (!list.length) return '';
    if (list.length === 1) return list[0];
    if (list.length === 2) return list[0] + ' & ' + list[1];
    return list[0] + ' et al.';
  }

  function displayTitle(s) {
    if (s.metadata && s.metadata.title) return s.metadata.title;
    return s.title || s.domain || s.url || 'Untitled source';
  }

  function metaText(s) {
    var parts = [];
    if (s.domain) parts.push(s.domain);
    var m = s.metadata;
    if (m) {
      var a = m.authors && m.authors.length ? shortAuthors(m.authors) : '';
      var y = m.year ? '(' + m.year + ')' : '';
      var ay = (a + ' ' + y).trim();
      if (ay) parts.push(ay);
      if (m.journal && !/^preprint$/i.test(m.journal)) parts.push(m.journal);
      if (!s.domain && m.doi) parts.push('DOI ' + m.doi);
    } else if (s.doi) {
      parts.push('DOI ' + s.doi);
    }
    if (!parts.length && s.url) parts.push(s.url);
    return parts.join(' · ');
  }

  function badgeInfo(s) {
    if (s.locked) {
      return { cls: 'badge-locked', text: 'Pro', title: 'Locked on the free plan — activate Pro to export' };
    }
    var v = s.verification || { status: 'pending' };
    if (v.status === 'verified') {
      var how = v.matchedBy === 'doi' ? 'DOI matched via ' : 'Title matched (' + Math.round((v.score || 0) * 100) + '%) via ';
      return { cls: 'badge-verified', text: '✓ Verified', title: how + providerName(v.provider) };
    }
    if (v.status === 'probable') {
      return { cls: 'badge-probable', text: '≈ ' + Math.round((v.score || 0) * 100) + '% match', title: 'Similar title found via ' + providerName(v.provider) + ' — check before citing' };
    }
    if (v.status === 'unverified') {
      return { cls: 'badge-web', text: 'Web page', title: 'No DOI or matching paper found — exported as a web page' };
    }
    if (v.status === 'error') {
      return { cls: 'badge-error', text: 'Retry', title: v.error || 'Metadata lookup failed — click to retry' };
    }
    return { cls: 'badge-pending', text: 'Checking…', title: 'Looking up DOI and metadata' };
  }

  /* ------------------------------------------------------------------ *
   * Rendering
   * ------------------------------------------------------------------ */

  function renderSiteSub() {
    var sub;
    if (state.phase === 'extracting') sub = 'Reading this page…';
    else if (state.phase === 'ready') sub = (state.siteLabel || 'Page') + ' · ' + state.sources.length + (state.sources.length === 1 ? ' source' : ' sources');
    else if (state.phase === 'empty') sub = (state.siteLabel || 'Page') + ' · no sources found';
    else if (state.phase === 'unsupported') sub = state.pageHost ? 'Unsupported site · ' + state.pageHost : 'Unsupported site';
    else sub = state.siteLabel ? state.siteLabel + ' · scan failed' : 'Scan failed';
    els.siteSub.textContent = sub;
  }

  function applyPhase() {
    els.app.dataset.phase = state.phase;
    els.statusSpinner.style.display = state.phase === 'extracting' ? '' : 'none';
    var showRetry = state.phase === 'empty' || state.phase === 'unsupported' || state.phase === 'error';
    els.retryBtn.hidden = !showRetry;
    els.retryBtn.textContent = state.phase === 'unsupported' ? 'Scan again' : 'Scan again';

    var title = '';
    var desc = '';
    if (state.phase === 'extracting') {
      title = 'Scanning for sources…';
      desc = 'Looking for citations on this Perplexity, ChatGPT or Gemini page.';
    } else if (state.phase === 'empty') {
      title = 'No sources found on this page';
      desc = 'Run a search or open a Deep Research report on ' + (state.siteLabel || 'Perplexity, ChatGPT or Gemini') + ', then press Scan again.';
    } else if (state.phase === 'unsupported') {
      title = 'Open Perplexity, ChatGPT or Gemini';
      desc = 'AI Cite Bridge reads source lists on perplexity.ai, chatgpt.com and gemini.google.com.' + (state.pageHost ? ' This tab is ' + state.pageHost + '.' : '');
    } else if (state.phase === 'error') {
      title = "Couldn't scan this page";
      desc = state.message || 'Reload the page and try again.';
    }
    els.statusTitle.textContent = title;
    els.statusDesc.textContent = desc;
    els.toolbar.hidden = state.phase !== 'ready';
    els.sourceList.hidden = state.phase !== 'ready';
    els.exportBar.hidden = state.phase !== 'ready';
    renderSiteSub();
  }

  function renderPlan() {
    els.planBadge.textContent = state.isPro ? 'Pro ✓' : 'Free';
    els.planBadge.classList.toggle('is-pro', state.isPro);
    els.planBadge.setAttribute('aria-expanded', els.proPanel.hidden ? 'false' : 'true');
    els.deactivateBtn.hidden = !state.isPro;
  }

  function applyConfigLinks() {
    var links = [els.buyProLink, els.bannerBuyLink];
    for (var i = 0; i < links.length; i++) {
      var link = links[i];
      if (!link) continue;
      if (CHECKOUT_URL) link.setAttribute('href', CHECKOUT_URL);
      else link.hidden = true;
    }
  }

  function setLicenseMsg(text, kind) {
    els.licenseMsg.textContent = text || '';
    els.licenseMsg.className = 'pro-msg' + (kind === 'error' ? ' is-error' : kind === 'ok' ? ' is-ok' : '');
  }

  function openProPanel(focus) {
    els.proPanel.hidden = false;
    els.planBadge.setAttribute('aria-expanded', 'true');
    if (focus !== false) {
      try { els.licenseInput.focus(); } catch (e) { /* ignore */ }
    }
  }

  function renderLimitBanner() {
    var lockedCount = 0;
    var total = state.sources.length;
    for (var i = 0; i < total; i++) if (state.sources[i].locked) lockedCount++;
    var show = state.phase === 'ready' && lockedCount > 0;
    els.limitBanner.hidden = !show;
    if (show) {
      els.limitTitle.textContent = (total - lockedCount) + ' of ' + total + ' sources included free';
      els.limitSub.textContent = 'Unlock the remaining ' + lockedCount + ' and unlimited exports with Pro.';
    }
  }

  function renderToolbar() {
    var unlocked = [];
    var selected = [];
    for (var i = 0; i < state.sources.length; i++) {
      var s = state.sources[i];
      if (!s.locked) {
        unlocked.push(s);
        if (state.selected[s.id]) selected.push(s);
      }
    }
    els.selectedCount.textContent = selected.length + ' selected';
    els.selectAll.disabled = unlocked.length === 0;
    els.selectAll.checked = unlocked.length > 0 && selected.length === unlocked.length;
    els.selectAll.indeterminate = selected.length > 0 && selected.length < unlocked.length;
  }

  function renderExportBar() {
    var n = 0;
    for (var i = 0; i < state.sources.length; i++) {
      var s = state.sources[i];
      if (state.selected[s.id] && !s.locked) n++;
    }
    els.copyBtn.disabled = n === 0;
    els.downloadBtn.disabled = n === 0;
    els.downloadBtn.textContent = 'Download ' + FORMAT_EXT[state.format];
    var tabs = document.querySelectorAll('.format-tab');
    for (var t = 0; t < tabs.length; t++) {
      var active = tabs[t].dataset.format === state.format;
      tabs[t].classList.toggle('active', active);
      tabs[t].setAttribute('aria-selected', active ? 'true' : 'false');
    }
  }

  function applyRowState(id) {
    var s = state.byId[id];
    var ref = rowRefs[id];
    if (!s || !ref) return;
    var isSelected = !!state.selected[id] && !s.locked;
    ref.li.classList.toggle('is-selected', isSelected);
    ref.li.classList.toggle('is-locked', !!s.locked);
    ref.cb.checked = isSelected;
    ref.cb.disabled = !!s.locked;
    var title = displayTitle(s);
    ref.title.textContent = title;
    ref.title.title = s.url || title;
    ref.meta.textContent = metaText(s);
    var info = badgeInfo(s);
    ref.badge.className = 'badge ' + info.cls;
    ref.badge.textContent = info.text;
    ref.badge.title = info.title;
    ref.badge.setAttribute('aria-label', info.title);
  }

  function createRow(source) {
    var id = source.id;
    var li = document.createElement('li');
    li.className = 'source-row';
    li.dataset.id = id;

    var checkWrap = document.createElement('label');
    checkWrap.className = 'row-check';
    var cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.setAttribute('aria-label', 'Select ' + displayTitle(source));
    cb.addEventListener('change', function () { toggleSelected(id, cb.checked); });
    checkWrap.appendChild(cb);

    var main = document.createElement('div');
    main.className = 'row-main';
    var titleEl = document.createElement('div');
    titleEl.className = 'row-title';
    var metaEl = document.createElement('div');
    metaEl.className = 'row-meta';
    main.appendChild(titleEl);
    main.appendChild(metaEl);

    var badge = document.createElement('button');
    badge.type = 'button';
    badge.className = 'badge';
    badge.addEventListener('click', function (ev) {
      ev.preventDefault();
      ev.stopPropagation();
      onBadgeClick(id);
    });

    li.addEventListener('click', function (ev) {
      var target = ev.target;
      if (target && target.closest && (target.closest('.row-check') || target.closest('.badge'))) return;
      var cur = state.byId[id];
      if (!cur) return;
      if (cur.locked) {
        openProPanel();
        showToast('Free plan includes the first ' + license.FREE_LIMIT + ' sources — unlock Pro for all');
        return;
      }
      toggleSelected(id, !state.selected[id]);
    });

    li.appendChild(checkWrap);
    li.appendChild(main);
    li.appendChild(badge);
    rowRefs[id] = { li: li, cb: cb, title: titleEl, meta: metaEl, badge: badge };
    applyRowState(id);
    return li;
  }

  function renderList() {
    rowRefs = {};
    while (els.sourceList.firstChild) els.sourceList.removeChild(els.sourceList.firstChild);
    var frag = document.createDocumentFragment();
    for (var i = 0; i < state.sources.length; i++) {
      frag.appendChild(createRow(state.sources[i]));
    }
    els.sourceList.appendChild(frag);
  }

  function renderAll() {
    applyPhase();
    renderPlan();
    renderList();
    renderToolbar();
    renderLimitBanner();
    renderExportBar();
  }

  function showToast(msg) {
    els.toast.textContent = msg;
    els.toast.classList.add('show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { els.toast.classList.remove('show'); }, 2400);
  }

  /* ------------------------------------------------------------------ *
   * Selection & license
   * ------------------------------------------------------------------ */

  function indexSources() {
    state.byId = {};
    for (var i = 0; i < state.sources.length; i++) state.byId[state.sources[i].id] = state.sources[i];
  }

  function toggleSelected(id, value) {
    var s = state.byId[id];
    if (!s) return;
    if (s.locked) {
      openProPanel();
      showToast('Free plan includes the first ' + license.FREE_LIMIT + ' sources — unlock Pro for all');
      applyRowState(id);
      return;
    }
    state.selected[id] = !!value;
    applyRowState(id);
    renderToolbar();
    renderExportBar();
  }

  function loadLicense() {
    return storageGet(license.STORAGE_KEY).then(function (o) {
      var stored = o ? o[license.STORAGE_KEY] : null;
      if (license.isProLicense(stored)) {
        state.isPro = true;
        state.licenseKey = typeof stored === 'string' ? license.normalizeKey(stored) : stored.key;
        state.licenseProvider = typeof stored === 'string'
          ? 'offline-checksum'
          : (stored.provider || (license.looksLikeOfflineKey(stored.key) ? 'offline-checksum' : ''));
        state.instanceId = (typeof stored === 'object' && stored.instanceId) || null;
      } else {
        state.isPro = false;
        state.licenseKey = '';
        state.licenseProvider = '';
        state.instanceId = null;
      }
    });
  }

  /**
   * Re-check a stored Lemon Squeezy license on popup open. A key that the
   * server explicitly rejects (refunded, disabled, expired, deactivated) is
   * removed; a network failure keeps the stored Pro state so paying users are
   * never locked out offline.
   */
  function revalidateStoredLicense() {
    if (!state.isPro || state.licenseProvider !== 'lemonsqueezy' || !state.licenseKey) return Promise.resolve();
    var key = state.licenseKey;
    return license.validateKeyAsync(key, { instanceId: state.instanceId || undefined, fetchImpl: fetchImpl() }).then(function (res) {
      if (res.valid) return;
      if (!res.provider) return; // network / server trouble: keep local Pro state
      if (res.reason === 'network' || res.reason === 'unavailable' || res.reason === 'rate_limited' || res.reason === 'server') return;
      if (state.licenseKey !== key) return; // license changed while the request was in flight
      state.isPro = false;
      state.licenseKey = '';
      state.licenseProvider = '';
      state.instanceId = null;
      return saveLicense(null).then(function () {
        renderPlan();
        applyLicenseChange();
        setLicenseMsg('Pro license is no longer active: ' + license.failureMessage(res.reason), 'error');
      });
    });
  }

  function saveLicense(stored) {
    if (stored == null) return storageRemove(license.STORAGE_KEY);
    var obj = {};
    obj[license.STORAGE_KEY] = stored;
    return storageSet(obj);
  }

  function applyLicenseChange() {
    var wasLocked = {};
    for (var i = 0; i < state.sources.length; i++) wasLocked[state.sources[i].id] = !!state.sources[i].locked;
    var limited = license.applyFreeLimit(state.sources, state.isPro);
    for (var j = 0; j < limited.items.length; j++) {
      var s = limited.items[j];
      var prev = wasLocked[s.id];
      if (s.locked) state.selected[s.id] = false;
      else if (prev || state.selected[s.id] === undefined) state.selected[s.id] = true;
      state.sources[j] = s;
      state.byId[s.id] = s;
    }
    renderAll();
  }

  function finishActivation(res) {
    var stored = {
      key: res.key,
      plan: 'pro',
      activatedAt: new Date().toISOString(),
      provider: res.provider
    };
    if (res.provider === 'lemonsqueezy') {
      stored.instanceId = res.instanceId || null;
      stored.licenseStatus = res.licenseStatus || 'active';
      if (res.activationLimit != null) stored.activationLimit = res.activationLimit;
      if (res.activationUsage != null) stored.activationUsage = res.activationUsage;
    }
    return saveLicense(stored).then(function () {
      state.isPro = true;
      state.licenseKey = res.key;
      state.licenseProvider = res.provider;
      state.instanceId = stored.instanceId || null;
      renderPlan();
      setLicenseMsg('Pro is active on this browser — all sources unlocked.', 'ok');
      applyLicenseChange();
      showToast('Pro activated — all sources unlocked');
    });
  }

  function activateLicense() {
    var raw = els.licenseInput.value;
    var input = String(raw == null ? '' : raw).trim();
    if (!input) {
      setLicenseMsg(license.failureMessage('empty'), 'error');
      return;
    }
    // Offline demo keys stay local and synchronous.
    if (license.looksLikeOfflineKey(input)) {
      var res = license.validateKey(input);
      if (!res.valid) {
        setLicenseMsg(license.failureMessage(res.reason), 'error');
        return;
      }
      finishActivation({ valid: true, key: res.key, plan: 'pro', provider: 'offline-checksum' });
      return;
    }
    if (!license.looksLikeLemonKey(input)) {
      setLicenseMsg(license.failureMessage('format'), 'error');
      return;
    }
    if (state.activating) return;
    state.activating = true;
    els.activateBtn.disabled = true;
    setLicenseMsg('Checking your license key with Lemon Squeezy…', null);
    license.activateKey(input, { fetchImpl: fetchImpl() }).then(function (result) {
      state.activating = false;
      els.activateBtn.disabled = false;
      if (!result.valid) {
        setLicenseMsg(license.failureMessage(result.reason), 'error');
        return;
      }
      return finishActivation(result);
    }).catch(function () {
      state.activating = false;
      els.activateBtn.disabled = false;
      setLicenseMsg(license.failureMessage('server'), 'error');
    });
  }

  function deactivateLicense() {
    if (state.deactivating) return;
    var key = state.licenseKey;
    var instanceId = state.instanceId;
    var provider = state.licenseProvider;

    function clearLocal() {
      return saveLicense(null).then(function () {
        state.isPro = false;
        state.licenseKey = '';
        state.licenseProvider = '';
        state.instanceId = null;
        els.licenseInput.value = '';
        renderPlan();
        setLicenseMsg('Pro deactivated on this browser.', null);
        applyLicenseChange();
        showToast('Pro deactivated — free limit of ' + license.FREE_LIMIT + ' sources applies');
      });
    }

    if (provider === 'lemonsqueezy' && key) {
      state.deactivating = true;
      els.deactivateBtn.disabled = true;
      setLicenseMsg('Releasing this browser activation…', null);
      license.deactivateKey(key, instanceId, { fetchImpl: fetchImpl() }).then(function (res) {
        state.deactivating = false;
        els.deactivateBtn.disabled = false;
        if (!res.ok) {
          setLicenseMsg(license.failureMessage(res.reason), 'error');
          return;
        }
        return clearLocal();
      }, function () {
        state.deactivating = false;
        els.deactivateBtn.disabled = false;
        setLicenseMsg(license.failureMessage('server'), 'error');
      });
      return;
    }
    clearLocal();
  }

  /* ------------------------------------------------------------------ *
   * Extraction
   * ------------------------------------------------------------------ */

  function handleInjectError(err) {
    var msg = String((err && err.message) || err || '');
    var friendly;
    if (/chrome:\/\/|chrome-extension:\/\/|extensions gallery|chrome web store|cannot be scripted|cannot access|not allowed|missing host permission|must request/i.test(msg)) {
      friendly = "Chrome doesn't allow extensions to read this page (browser pages, the Web Store and built-in viewers are restricted). Open a Perplexity, ChatGPT or Gemini thread and try again.";
    } else if (/no active tab/i.test(msg)) {
      friendly = 'No active tab was found. Open a supported page and try again.';
    } else {
      friendly = 'The page could not be read (' + msg + '). Reload it and press Scan again.';
    }
    state.phase = 'error';
    state.message = friendly;
    applyPhase();
  }

  function handleExtraction(res) {
    if (!res) {
      state.phase = 'error';
      state.message = 'The page returned no data. Reload it and press Scan again.';
      applyPhase();
      return;
    }
    state.pageHost = res.pageHost || '';
    state.site = res.site || '';
    state.siteLabel = res.siteLabel || '';
    state.pageUrl = res.pageUrl || '';
    if (res.error && !res.supported) {
      state.phase = 'error';
      state.message = 'Extraction failed: ' + res.error;
      applyPhase();
      return;
    }
    if (!res.supported) {
      state.phase = 'unsupported';
      state.message = '';
      applyPhase();
      return;
    }
    if (!res.sources || !res.sources.length) {
      state.phase = 'empty';
      state.message = '';
      applyPhase();
      return;
    }
    var runId = state.verifyRunId;
    var pending = res.sources.map(function (s) {
      return Object.assign({}, s, {
        metadata: null,
        verification: { status: 'pending', provider: null, matchedBy: null, score: 0 }
      });
    });
    var limited = license.applyFreeLimit(pending, state.isPro);
    state.sources = limited.items;
    indexSources();
    state.selected = {};
    for (var i = 0; i < state.sources.length; i++) state.selected[state.sources[i].id] = !state.sources[i].locked;
    state.phase = 'ready';
    state.message = '';
    renderAll();
    startVerification(runId);
  }

  function startExtraction() {
    state.verifyRunId++;
    var run = state.verifyRunId;
    state.phase = 'extracting';
    state.message = '';
    state.sources = [];
    state.byId = {};
    state.selected = {};
    rowRefs = {};
    renderAll();

    var c = chromeApi();
    if (!c || !c.tabs || !c.scripting) {
      state.phase = 'error';
      state.message = 'Chrome extension APIs are unavailable in this window.';
      applyPhase();
      return;
    }
    c.tabs.query({ active: true, currentWindow: true }).then(function (tabs) {
      var tab = tabs && tabs[0];
      if (!tab || tab.id == null) throw new Error('No active tab');
      state.tabId = tab.id;
      return c.scripting.executeScript({ target: { tabId: tab.id }, files: INJECT_FILES }).then(function (results) {
        var direct = results && results.length ? results[results.length - 1].result : null;
        if (direct && typeof direct === 'object' && Array.isArray(direct.sources)) return direct;
        return c.scripting.executeScript({
          target: { tabId: tab.id },
          func: function () {
            return (typeof globalThis !== 'undefined' && typeof globalThis.__AiCiteBridgeExtract === 'function')
              ? globalThis.__AiCiteBridgeExtract() : null;
          }
        }).then(function (r2) { return r2 && r2[0] ? r2[0].result : null; });
      });
    }).then(function (res) {
      if (state.verifyRunId !== run) return;
      handleExtraction(res);
    }).catch(function (err) {
      if (state.verifyRunId !== run) return;
      handleInjectError(err);
    });
  }

  function fetchImpl() {
    return (typeof fetch === 'function') ? fetch.bind(globalThis) : undefined;
  }

  function startVerification(runId) {
    var snapshot = state.sources.slice();
    verify.verifyAll(snapshot, {
      concurrency: VERIFY_CONCURRENCY,
      cache: cacheAdapter,
      fetchImpl: fetchImpl(),
      isCancelled: function () { return state.verifyRunId !== runId; },
      onResult: function (res, index) {
        if (state.verifyRunId !== runId) return;
        var base = snapshot[index] || {};
        var id = res.id || base.id;
        if (!id) return;
        var current = state.byId[id] || base;
        res.id = id;
        res.locked = !!current.locked;
        res.order = current.order != null ? current.order : res.order;
        res.isRedirect = current.isRedirect != null ? current.isRedirect : res.isRedirect;
        if (!res.domain && current.domain) res.domain = current.domain;
        var idx = -1;
        for (var i = 0; i < state.sources.length; i++) {
          if (state.sources[i].id === id) { idx = i; break; }
        }
        if (idx !== -1) state.sources[idx] = res;
        state.byId[id] = res;
        applyRowState(id);
        renderToolbar();
        renderExportBar();
      }
    }).then(function () {
      if (state.verifyRunId !== runId) return;
      // Fold together sources that resolved to the same DOI (publisher URL + doi.org)
      var merged = verify.mergeVerifiedDuplicates(state.sources);
      if (merged.merged > 0) {
        var oldSelected = state.selected;
        var limited = license.applyFreeLimit(merged.items, state.isPro);
        state.sources = limited.items;
        indexSources();
        var newSelected = {};
        for (var i = 0; i < state.sources.length; i++) {
          var s = state.sources[i];
          newSelected[s.id] = s.locked ? false : (oldSelected[s.id] !== undefined ? !!oldSelected[s.id] : true);
        }
        state.selected = newSelected;
        renderAll();
        showToast('Merged ' + merged.merged + ' duplicate ' + (merged.merged === 1 ? 'source' : 'sources') + ' by DOI');
      }
      renderLimitBanner();
    });
  }

  function reverifyOne(id) {
    var s = state.byId[id];
    if (!s || s.locked) return;
    var runId = state.verifyRunId;
    s.verification = { status: 'pending', provider: null, matchedBy: null, score: 0 };
    applyRowState(id);
    verify.verifySource(s, { cache: cacheAdapter, fetchImpl: fetchImpl() }).then(function (res) {
      if (state.verifyRunId !== runId) return;
      var current = state.byId[id];
      res.id = id;
      res.locked = !!(current && current.locked);
      for (var i = 0; i < state.sources.length; i++) {
        if (state.sources[i].id === id) { state.sources[i] = res; break; }
      }
      state.byId[id] = res;
      applyRowState(id);
      renderToolbar();
      renderExportBar();
    });
  }

  function onBadgeClick(id) {
    var s = state.byId[id];
    if (!s) return;
    if (s.locked) {
      openProPanel();
      showToast('Free plan includes the first ' + license.FREE_LIMIT + ' sources — activate Pro to unlock');
      return;
    }
    var v = s.verification || {};
    if (v.status === 'error') {
      reverifyOne(id);
      return;
    }
    if (s.metadata) {
      var bits = [providerName(v.provider)];
      if (v.matchedBy === 'title') bits.push(Math.round((v.score || 0) * 100) + '% title match');
      if (s.metadata.doi) bits.push('DOI ' + s.metadata.doi);
      showToast(bits.join(' · '));
    } else if (v.status === 'pending') {
      showToast('Still checking DOI & metadata…');
    } else {
      showToast('No DOI or matching paper found — exported as a web page');
    }
  }

  /* ------------------------------------------------------------------ *
   * Export
   * ------------------------------------------------------------------ */

  function buildExportPayload() {
    var items = [];
    for (var i = 0; i < state.sources.length; i++) {
      var s = state.sources[i];
      if (state.selected[s.id] && !s.locked) items.push(s);
    }
    var out = exporters.formatExport(items, state.format, { accessedDate: new Date() });
    return { items: items, text: out.text, filename: out.filename, mime: out.mime, format: out.format };
  }

  function fallbackCopy(text) {
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '-1000px';
      document.body.appendChild(ta);
      ta.select();
      var ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return !!ok;
    } catch (e) {
      return false;
    }
  }

  function copySelected() {
    var payload = buildExportPayload();
    if (!payload.items.length) {
      showToast('Select at least one source to copy');
      return;
    }
    var n = payload.items.length;
    var label = FORMAT_LABELS[payload.format] || payload.format;
    var done = function () { showToast('Copied ' + n + ' ' + (n === 1 ? 'entry' : 'entries') + ' as ' + label); };
    var fail = function () { showToast('Clipboard is blocked here — use Download instead'); };
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        navigator.clipboard.writeText(payload.text).then(done, function () {
          if (fallbackCopy(payload.text)) done(); else fail();
        });
      } else if (fallbackCopy(payload.text)) {
        done();
      } else {
        fail();
      }
    } catch (e) {
      fail();
    }
  }

  function downloadSelected() {
    var payload = buildExportPayload();
    if (!payload.items.length) {
      showToast('Select at least one source to download');
      return;
    }
    try {
      var blob = new Blob([payload.text], { type: payload.mime + ';charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = payload.filename;
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(function () { try { URL.revokeObjectURL(url); } catch (e) { /* ignore */ } }, 5000);
      showToast('Downloaded ' + payload.filename);
    } catch (e) {
      showToast("Couldn't start the download — try Copy instead");
    }
  }

  /* ------------------------------------------------------------------ *
   * Events & init
   * ------------------------------------------------------------------ */

  function bindEvents() {
    els.planBadge.addEventListener('click', function () {
      if (els.proPanel.hidden) openProPanel();
      else {
        els.proPanel.hidden = true;
        els.planBadge.setAttribute('aria-expanded', 'false');
      }
    });
    els.unlockBtn.addEventListener('click', function () { openProPanel(); });
    els.activateBtn.addEventListener('click', activateLicense);
    els.licenseInput.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        activateLicense();
      }
    });
    els.deactivateBtn.addEventListener('click', deactivateLicense);
    els.refreshBtn.addEventListener('click', startExtraction);
    els.retryBtn.addEventListener('click', startExtraction);

    els.selectAll.addEventListener('change', function () {
      var checked = !!els.selectAll.checked;
      for (var i = 0; i < state.sources.length; i++) {
        var s = state.sources[i];
        if (s.locked) continue;
        state.selected[s.id] = checked;
        applyRowState(s.id);
      }
      renderToolbar();
      renderExportBar();
    });

    var tabs = document.querySelectorAll('.format-tab');
    for (var t = 0; t < tabs.length; t++) {
      tabs[t].addEventListener('click', function (ev) {
        var fmt = ev.currentTarget.dataset.format;
        if (!FORMAT_LABELS[fmt]) return;
        state.format = fmt;
        renderExportBar();
      });
    }

    els.copyBtn.addEventListener('click', copySelected);
    els.downloadBtn.addEventListener('click', downloadSelected);
  }

  function init() {
    cacheEls();
    applyConfigLinks();
    bindEvents();
    loadLicense().then(function () {
      renderPlan();
      startExtraction();
      revalidateStoredLicense();
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  // Debug/testing handle (harmless: popup is a private extension page)
  try {
    globalThis.__AI_CITE_BRIDGE_POPUP__ = {
      state: state,
      handleExtraction: handleExtraction,
      startExtraction: startExtraction,
      activateLicense: activateLicense,
      deactivateLicense: deactivateLicense,
      revalidateStoredLicense: revalidateStoredLicense,
      buildExportPayload: buildExportPayload,
      cacheAdapter: cacheAdapter
    };
  } catch (e) { /* ignore */ }
})();
