/*
 * AI Cite Bridge – exporters.js
 * Export engine: BibTeX (.bib), RIS (.ris, Zotero / EndNote), CSL-JSON (.json).
 * Pure functions (UMD) – no chrome.* APIs, fully covered by unit tests.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.AiCiteBridge = root.AiCiteBridge || {};
    root.AiCiteBridge.exporters = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var CSL_TYPES = {
    'article-journal': 1, 'article': 1, 'paper-conference': 1, 'chapter': 1, 'book': 1,
    'report': 1, 'thesis': 1, 'dataset': 1, 'webpage': 1, 'standard': 1, 'review': 1
  };

  var BIBTEX_ENTRY_TYPES = {
    'article-journal': 'article',
    'article': 'misc',
    'paper-conference': 'inproceedings',
    'chapter': 'incollection',
    'book': 'book',
    'report': 'techreport',
    'thesis': 'phdthesis',
    'dataset': 'misc',
    'webpage': 'misc',
    'standard': 'misc',
    'review': 'article'
  };

  var RIS_TYPES = {
    'article-journal': 'JOUR',
    'article': 'GEN',
    'paper-conference': 'CONF',
    'chapter': 'CHAP',
    'book': 'BOOK',
    'report': 'RPRT',
    'thesis': 'THES',
    'dataset': 'DATA',
    'webpage': 'ELEC',
    'standard': 'STAND',
    'review': 'JOUR'
  };

  var TITLE_STOPWORDS = {
    a: 1, an: 1, the: 1, on: 1, of: 1, in: 1, for: 1, to: 1, and: 1, or: 1,
    with: 1, from: 1, by: 1, at: 1, as: 1, is: 1, are: 1, toward: 1, towards: 1
  };

  function pad2(n) {
    return (n < 10 ? '0' : '') + n;
  }

  function todayISO(dateLike) {
    var d = dateLike instanceof Date ? dateLike : (dateLike ? new Date(dateLike) : new Date());
    if (isNaN(d.getTime())) d = new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function stamp(dateLike) {
    return todayISO(dateLike).replace(/-/g, '');
  }

  function cslDateParts(dateLike) {
    var iso = todayISO(dateLike);
    return iso.split('-').map(function (x) { return parseInt(x, 10); });
  }

  function cslTypeFor(source) {
    var meta = source && source.metadata;
    var t = meta && meta.type;
    if (t && CSL_TYPES[t]) return t;
    if (t === 'preprint') return 'article';
    return 'webpage';
  }

  /**
   * Convert an internal source item (extracted + optionally verified) into a
   * CSL-JSON item understood by Zotero, Pandoc, Better BibTeX, etc.
   */
  function cslItemFromSource(source, options) {
    options = options || {};
    var meta = source.metadata || null;
    var type = cslTypeFor(source);
    var item = {
      id: source.id || ('item-' + (source.order != null ? source.order + 1 : 1)),
      type: type,
      title: (meta && meta.title) || source.title || source.domain || source.url || 'Untitled'
    };
    var authors = (meta && Array.isArray(meta.authors) && meta.authors.length) ? meta.authors : null;
    if (authors) {
      item.author = authors.map(function (a) {
        if (a.literal) return { literal: a.literal };
        var o = { family: a.family || '' };
        if (a.given) o.given = a.given;
        return o;
      });
    }
    if (meta && meta.year) {
      var parts = [meta.year];
      if (meta.month) parts.push(meta.month);
      if (meta.month && meta.day) parts.push(meta.day);
      item.issued = { 'date-parts': [parts] };
    }
    if (meta && meta.journal) {
      if (type === 'paper-conference' || type === 'chapter') item['container-title'] = meta.journal;
      else if (type === 'article-journal' || type === 'article' || type === 'review') item['container-title'] = meta.journal;
    }
    if (meta && meta.publisher) item.publisher = meta.publisher;
    if (meta && meta.volume) item.volume = String(meta.volume);
    if (meta && meta.issue) item.issue = String(meta.issue);
    if (meta && meta.pages) item.page = String(meta.pages);
    if (meta && meta.doi) item.DOI = meta.doi;
    if (meta && meta.abstract) item.abstract = meta.abstract;
    var url = (meta && meta.url) || (!source.isRedirect ? source.url : '');
    if (url) item.URL = url;
    if (type === 'webpage' || !meta) {
      var accessed = options.accessed !== false ? cslDateParts(options.accessedDate) : null;
      if (accessed) item.accessed = { 'date-parts': [accessed] };
    }
    return item;
  }

  function toCSLJSON(sources, options) {
    var list = Array.isArray(sources) ? sources : [];
    return list.map(function (s) { return cslItemFromSource(s, options); });
  }

  /* ------------------------------------------------------------------ *
   * BibTeX
   * ------------------------------------------------------------------ */

  function escapeBibTeX(value) {
    var s = String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
    var SENT = '\u0001';
    s = s.replace(/\\/g, SENT);
    s = s.replace(/([&%$#_{}])/g, '\\$1');
    s = s.replace(/~/g, '\\textasciitilde{}');
    s = s.replace(/\^/g, '\\textasciicircum{}');
    s = s.replace(new RegExp(SENT, 'g'), '\\textbackslash{}');
    return s;
  }

  function bibtexPages(pages) {
    return String(pages || '').trim().replace(/\s*[–—]\s*/g, '-').replace(/\s*-\s*/g, '--');
  }

  function asciiFold(str) {
    var s = String(str || '');
    if (typeof s.normalize === 'function') {
      s = s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
    }
    return s.replace(/[^A-Za-z0-9]/g, '');
  }

  function firstTitleWord(title) {
    var words = String(title || '').split(/[^A-Za-z0-9]+/);
    for (var i = 0; i < words.length; i++) {
      var w = words[i].toLowerCase();
      if (w.length >= 3 && !TITLE_STOPWORDS[w]) return w;
    }
    return '';
  }

  function citeKeyFor(csl, used) {
    var author = (csl.author && csl.author[0]) || null;
    var fam = author ? asciiFold(author.family || author.literal || '').toLowerCase() : '';
    if (!fam) fam = 'anon';
    var year = (csl.issued && csl.issued['date-parts'] && csl.issued['date-parts'][0] && csl.issued['date-parts'][0][0]) || 'nd';
    var word = firstTitleWord(csl.title);
    var base = (fam + year + word).replace(/[^a-z0-9]/g, '') || 'item';
    var key = base;
    var suffix = 0;
    while (used[key]) {
      suffix++;
      // a, b, ..., z, aa, ab ...
      var n = suffix;
      var s = '';
      while (n > 0) {
        n--;
        s = String.fromCharCode(97 + (n % 26)) + s;
        n = Math.floor(n / 26);
      }
      key = base + s;
    }
    used[key] = true;
    return key;
  }

  function bibtexAuthorField(authors) {
    if (!authors || !authors.length) return '';
    return authors.map(function (a) {
      if (a.literal) return '{' + escapeBibTeX(a.literal) + '}';
      var fam = escapeBibTeX(a.family || '');
      var given = escapeBibTeX(a.given || '');
      return given ? fam + ', ' + given : fam;
    }).filter(Boolean).join(' and ');
  }

  function formatBibEntry(csl, key) {
    var type = csl.type || 'webpage';
    var entryType = BIBTEX_ENTRY_TYPES[type] || 'misc';
    var fields = [];
    var authorField = bibtexAuthorField(csl.author);
    if (authorField) fields.push(['author', authorField, true]);

    if (csl.title) fields.push(['title', escapeBibTeX(csl.title), true]);

    var container = csl['container-title'] || '';
    if (entryType === 'article') {
      if (container) fields.push(['journal', escapeBibTeX(container), true]);
    } else if (entryType === 'inproceedings' || entryType === 'incollection') {
      if (container) fields.push(['booktitle', escapeBibTeX(container), true]);
    }

    var year = csl.issued && csl.issued['date-parts'] && csl.issued['date-parts'][0] && csl.issued['date-parts'][0][0];
    if (year) fields.push(['year', String(year), true]);
    if (csl.volume) fields.push(['volume', escapeBibTeX(csl.volume), true]);
    if (csl.issue) fields.push(['number', escapeBibTeX(csl.issue), true]);
    if (csl.page) fields.push(['pages', bibtexPages(csl.page), false]);
    if (csl.publisher) fields.push(['publisher', escapeBibTeX(csl.publisher), true]);
    if (csl.DOI) fields.push(['doi', String(csl.DOI).trim(), false]);
    if (csl.URL) fields.push(['url', String(csl.URL).trim(), false]);
    if (csl.accessed && csl.accessed['date-parts'] && csl.accessed['date-parts'][0] && (type === 'webpage' || !year)) {
      var dp = csl.accessed['date-parts'][0];
      if (!year) fields.push(['year', String(dp[0]), true]);
      fields.push(['urldate', dp.map(function (n, i) { return i === 0 ? String(n) : pad2(n); }).join('-'), false]);
    }
    if (csl.abstract) fields.push(['abstract', escapeBibTeX(csl.abstract), true]);

    var lines = fields.map(function (f) {
      var name = f[0];
      var val = f[1];
      var padded = name.length >= 9 ? name : name + new Array(9 - name.length + 1).join(' ');
      return '  ' + padded + ' = {' + val + '}';
    });
    return '@' + entryType + '{' + key + ',\n' + lines.join(',\n') + '\n}';
  }

  function toBibTeX(sources, options) {
    options = options || {};
    var list = Array.isArray(sources) ? sources : [];
    var used = Object.create(null);
    var entries = [];
    for (var i = 0; i < list.length; i++) {
      var csl = cslItemFromSource(list[i], options);
      if (!csl.title) continue;
      var key = citeKeyFor(csl, used);
      entries.push(formatBibEntry(csl, key));
    }
    return entries.length ? entries.join('\n\n') + '\n' : '';
  }

  /* ------------------------------------------------------------------ *
   * RIS (Zotero / EndNote standard)
   * ------------------------------------------------------------------ */

  function risLine(tag, value) {
    var v = String(value == null ? '' : value).replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (!v) return '';
    return tag + '  - ' + v;
  }

  function risPages(pages) {
    var s = String(pages || '').trim().replace(/[–—]/g, '-');
    if (!s) return { sp: '', ep: '' };
    var m = s.match(/^([^\-]+?)\s*-\s*(.+)$/);
    if (m) return { sp: m[1].trim(), ep: m[2].trim() };
    return { sp: s, ep: '' };
  }

  function risRecordFromSource(source, options) {
    options = options || {};
    var csl = cslItemFromSource(source, options);
    var type = csl.type || 'webpage';
    var ty = RIS_TYPES[type] || 'GEN';
    if (type === 'article' && csl['container-title'] && /^arxiv|preprint/i.test(csl['container-title'])) ty = 'JOUR';
    var lines = [];
    lines.push(risLine('TY', ty));
    lines.push(risLine('TI', csl.title));
    (csl.author || []).forEach(function (a) {
      if (a.literal) lines.push(risLine('AU', a.literal));
      else if (a.family) lines.push(risLine('AU', a.given ? a.family + ', ' + a.given : a.family));
    });
    var dp = csl.issued && csl.issued['date-parts'] && csl.issued['date-parts'][0];
    if (dp && dp[0]) {
      lines.push(risLine('PY', String(dp[0])));
      if (dp[1]) {
        var dateStr = String(dp[0]) + '/' + pad2(dp[1]) + '/' + (dp[2] ? pad2(dp[2]) + '/' : '');
        lines.push(risLine('DA', dateStr));
      }
    }
    var container = csl['container-title'] || '';
    if (container) {
      if (ty === 'JOUR') lines.push(risLine('JO', container));
      else lines.push(risLine('T2', container));
    }
    if (csl.volume) lines.push(risLine('VL', csl.volume));
    if (csl.issue) lines.push(risLine('IS', csl.issue));
    if (csl.page) {
      var p = risPages(csl.page);
      if (p.sp) lines.push(risLine('SP', p.sp));
      if (p.ep) lines.push(risLine('EP', p.ep));
    }
    if (csl.publisher) lines.push(risLine('PB', csl.publisher));
    if (csl.DOI) lines.push(risLine('DO', csl.DOI));
    if (csl.URL) lines.push(risLine('UR', csl.URL));
    if (csl.abstract) lines.push(risLine('AB', csl.abstract));
    if (csl.accessed && csl.accessed['date-parts'] && csl.accessed['date-parts'][0] && (type === 'webpage' || !dp)) {
      var adp = csl.accessed['date-parts'][0];
      lines.push(risLine('Y2', String(adp[0]) + '/' + pad2(adp[1]) + '/' + pad2(adp[2]) + '/'));
    }
    lines.push('ER  - ');
    return lines.filter(function (l) { return l !== ''; }).join('\r\n');
  }

  function toRIS(sources, options) {
    options = options || {};
    var list = Array.isArray(sources) ? sources : [];
    var records = [];
    for (var i = 0; i < list.length; i++) {
      var src = list[i];
      if (!src) continue;
      var csl = cslItemFromSource(src, options);
      if (!csl.title) continue;
      // risLine('ER','') returns '' (empty value) so build the trailer explicitly
      var rec = risRecordFromSource(src, options);
      records.push(rec);
    }
    return records.length ? records.join('\r\n\r\n') + '\r\n' : '';
  }

  function formatExport(sources, format, options) {
    options = options || {};
    var fmt = String(format || 'bibtex').toLowerCase();
    var stampStr = stamp(options.date || options.accessedDate);
    if (fmt === 'ris') {
      return {
        format: 'ris',
        text: toRIS(sources, options),
        filename: 'ai-cite-bridge-' + stampStr + '.ris',
        mime: 'application/x-research-info-systems'
      };
    }
    if (fmt === 'csljson' || fmt === 'csl-json' || fmt === 'json') {
      return {
        format: 'csljson',
        text: JSON.stringify(toCSLJSON(sources, options), null, 2) + '\n',
        filename: 'ai-cite-bridge-' + stampStr + '.json',
        mime: 'application/json'
      };
    }
    return {
      format: 'bibtex',
      text: toBibTeX(sources, options),
      filename: 'ai-cite-bridge-' + stampStr + '.bib',
      mime: 'application/x-bibtex'
    };
  }

  return {
    BIBTEX_ENTRY_TYPES: BIBTEX_ENTRY_TYPES,
    RIS_TYPES: RIS_TYPES,
    cslTypeFor: cslTypeFor,
    cslItemFromSource: cslItemFromSource,
    toCSLJSON: toCSLJSON,
    escapeBibTeX: escapeBibTeX,
    citeKeyFor: citeKeyFor,
    toBibTeX: toBibTeX,
    toRIS: toRIS,
    formatExport: formatExport
  };
});
