'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const verify = require('../src/lib/verify.js');
const exporters = require('../src/lib/exporters.js');
const { readJson } = require('./helpers.js');

const NATURE_META = verify.crossrefWorkToItem(readJson('crossref-doi.json').message);
const VASWANI_META = verify.openAlexWorkToItem(readJson('openalex-doi.json').work);

function verifiedSource(meta, extra) {
  return Object.assign({
    id: 's_' + (meta.doi || 'x').replace(/[^a-z0-9]/gi, '').slice(-8),
    url: meta.url,
    title: meta.title,
    domain: 'example.org',
    doi: meta.doi,
    order: 0,
    citationIndex: 1,
    isRedirect: false,
    metadata: meta,
    verification: { status: 'verified', provider: 'crossref', matchedBy: 'doi', score: 1, checkedAt: '2026-12-17T00:00:00Z' }
  }, extra || {});
}

const LECUN = verifiedSource(NATURE_META, { id: 's_lecun', order: 0, citationIndex: 1 });
const VASWANI = verifiedSource(VASWANI_META, {
  id: 's_vaswani', order: 1, citationIndex: 2, url: 'https://arxiv.org/abs/1706.03762',
  verification: { status: 'verified', provider: 'openalex', matchedBy: 'title', score: 1, checkedAt: '2026-12-17T00:00:00Z' }
});
const WEBPAGE = {
  id: 's_web', url: 'https://blog.example.com/post', title: 'A blog post about transformers',
  domain: 'blog.example.com', doi: '', order: 2, citationIndex: 3, isRedirect: false,
  metadata: null, verification: { status: 'unverified', provider: null, matchedBy: null, score: 0 }
};
const OPTIONS = { accessedDate: '2026-12-17' };

test('fixtures parsed into complete metadata items', () => {
  assert.equal(NATURE_META.title, 'Deep learning');
  assert.equal(NATURE_META.year, 2015);
  assert.equal(NATURE_META.journal, 'Nature');
  assert.deepEqual(NATURE_META.authors[0], { family: 'LeCun', given: 'Yann' });
  assert.equal(NATURE_META.pages, '436-444');
  assert.equal(VASWANI_META.title, 'Attention Is All You Need');
  assert.equal(VASWANI_META.year, 2017);
  assert.equal(VASWANI_META.doi, '10.48550/arxiv.1706.03762');
  assert.equal(VASWANI_META.type, 'paper-conference');
});

test('CSL-JSON: types, authors, dates, container titles and accessed date', () => {
  const csl = exporters.toCSLJSON([LECUN, VASWANI, WEBPAGE], OPTIONS);
  assert.equal(csl.length, 3);

  assert.equal(csl[0].type, 'article-journal');
  assert.equal(csl[0].title, 'Deep learning');
  assert.deepEqual(csl[0].author[0], { family: 'LeCun', given: 'Yann' });
  assert.equal(csl[0].author.length, 3);
  assert.deepEqual(csl[0].issued, { 'date-parts': [[2015, 5, 27]] });
  assert.equal(csl[0]['container-title'], 'Nature');
  assert.equal(csl[0].volume, '521');
  assert.equal(csl[0].issue, '7553');
  assert.equal(csl[0].page, '436-444');
  assert.equal(csl[0].DOI, '10.1038/nature14539');
  assert.equal(csl[0].URL, 'https://doi.org/10.1038/nature14539');
  assert.equal(csl[0].accessed, undefined);

  assert.equal(csl[1].type, 'paper-conference');
  assert.equal(csl[1]['container-title'], 'neural information processing systems');
  assert.equal(csl[1].page, '5998-6008');

  assert.equal(csl[2].type, 'webpage');
  assert.equal(csl[2].URL, 'https://blog.example.com/post');
  assert.deepEqual(csl[2].accessed, { 'date-parts': [[2026, 12, 17]] });
  assert.equal(csl[2].author, undefined);

  // round-trips as valid JSON
  const parsed = JSON.parse(JSON.stringify(csl));
  assert.equal(parsed[0].DOI, '10.1038/nature14539');
});

test('BibTeX: article entry has canonical fields, key and page range', () => {
  const bib = exporters.toBibTeX([LECUN], OPTIONS);
  assert.match(bib, /^@article\{lecun2015deep,\n/);
  assert.ok(bib.includes('  author    = {LeCun, Yann and Bengio, Yoshua and Hinton, Geoffrey}'));
  assert.ok(bib.includes('  title     = {Deep learning}'));
  assert.ok(bib.includes('  journal   = {Nature}'));
  assert.ok(bib.includes('  year      = {2015}'));
  assert.ok(bib.includes('  volume    = {521}'));
  assert.ok(bib.includes('  number    = {7553}'));
  assert.ok(bib.includes('  pages     = {436--444}'));
  assert.ok(bib.includes('  doi       = {10.1038/nature14539}'));
  assert.ok(bib.includes('  url       = {https://doi.org/10.1038/nature14539}'));
  assert.ok(bib.trimEnd().endsWith('}'));
  assert.equal((bib.match(/^@/gm) || []).length, 1);
});

test('BibTeX: conference paper maps to @inproceedings with booktitle', () => {
  const bib = exporters.toBibTeX([VASWANI], OPTIONS);
  assert.match(bib, /^@inproceedings\{vaswani2017attention,/);
  assert.ok(bib.includes('  booktitle = {neural information processing systems}'));
  assert.ok(bib.includes('  pages     = {5998--6008}'));
  assert.ok(bib.includes('  doi       = {10.48550/arxiv.1706.03762}'));
  assert.ok(!bib.includes('\n  journal'));
});

test('BibTeX: unverified web page becomes @misc with url and urldate', () => {
  const bib = exporters.toBibTeX([WEBPAGE], OPTIONS);
  assert.match(bib, /^@misc\{anonndblog,/);
  assert.ok(bib.includes('  title     = {A blog post about transformers}'));
  assert.ok(bib.includes('  year      = {2026}'));
  assert.ok(bib.includes('  url       = {https://blog.example.com/post}'));
  assert.ok(bib.includes('  urldate   = {2026-12-17}'));
  assert.ok(!bib.includes('\n  author'));
});

test('BibTeX: duplicate cite keys get a/b suffixes and multiple entries are separated', () => {
  const duplicate = Object.assign({}, LECUN, { id: 's_dup2' });
  const third = Object.assign({}, LECUN, { id: 's_dup3', metadata: Object.assign({}, NATURE_META, { title: 'Deep learning revisited' }) });
  const bib = exporters.toBibTeX([LECUN, duplicate, third, VASWANI], OPTIONS);
  const keys = [...bib.matchAll(/^@\w+\{([^,]+),/gm)].map((m) => m[1]);
  assert.deepEqual(keys, ['lecun2015deep', 'lecun2015deepa', 'lecun2015deepb', 'vaswani2017attention']);
  assert.equal((bib.match(/^@/gm) || []).length, 4);
  assert.ok(bib.includes('}\n\n@inproceedings{vaswani2017attention,'));
});

test('BibTeX: escapes LaTeX special characters and keeps URL/DOI verbatim', () => {
  assert.equal(exporters.escapeBibTeX('A & B 100% $x_1$ #tag {a} ~ ^ \\ end'), 'A \\& B 100\\% \\$x\\_1\\$ \\#tag \\{a\\} \\textasciitilde{} \\textasciicircum{} \\textbackslash{} end');
  const weird = Object.assign({}, LECUN, {
    id: 's_weird',
    metadata: Object.assign({}, NATURE_META, {
      title: 'Attention & Memory: 100% of x_1 #2 {A} ~ ^ \\',
      url: 'https://example.org/a_b?x=1&y=2#frag'
    })
  });
  const bib = exporters.toBibTeX([weird], OPTIONS);
  assert.ok(bib.includes('title     = {Attention \\& Memory: 100\\% of x\\_1 \\#2 \\{A\\} \\textasciitilde{} \\textasciicircum{} \\textbackslash{}}'));
  assert.ok(bib.includes('url       = {https://example.org/a_b?x=1&y=2#frag}'));

  // braces must stay balanced in every entry
  for (const block of bib.split(/\n\n/)) {
    let depth = 0;
    for (let i = 0; i < block.length; i++) {
      const ch = block[i];
      const prev = block[i - 1];
      if (prev === '\\') continue;
      if (ch === '{') depth++;
      if (ch === '}') depth--;
      assert.ok(depth >= 0, 'unbalanced closing brace');
    }
    assert.equal(depth, 0, 'unbalanced braces in entry');
  }
});

test('RIS: standard tag layout, CRLF endings, pages split, ER terminator', () => {
  const ris = exporters.toRIS([LECUN], OPTIONS);
  const lines = ris.split('\r\n');
  assert.equal(lines[0], 'TY  - JOUR');
  assert.ok(lines.includes('TI  - Deep learning'));
  assert.ok(lines.includes('AU  - LeCun, Yann'));
  assert.ok(lines.includes('AU  - Bengio, Yoshua'));
  assert.ok(lines.includes('AU  - Hinton, Geoffrey'));
  assert.ok(lines.includes('PY  - 2015'));
  assert.ok(lines.includes('DA  - 2015/05/27/'));
  assert.ok(lines.includes('JO  - Nature'));
  assert.ok(lines.includes('VL  - 521'));
  assert.ok(lines.includes('IS  - 7553'));
  assert.ok(lines.includes('SP  - 436'));
  assert.ok(lines.includes('EP  - 444'));
  assert.ok(lines.includes('DO  - 10.1038/nature14539'));
  assert.ok(lines.includes('UR  - https://doi.org/10.1038/nature14539'));
  assert.equal(lines[lines.length - 1], '');
  assert.equal(lines[lines.length - 2], 'ER  - ');
  assert.ok(!ris.includes('\n\n') || ris.includes('\r\n\r\n') === false);
  // no bare LF without CR
  assert.equal(ris.replace(/\r\n/g, '').includes('\n'), false);
});

test('RIS: webpage type is ELEC, conference uses CONF/T2, multiple records separated by blank line', () => {
  const ris = exporters.toRIS([VASWANI, WEBPAGE], OPTIONS);
  assert.ok(ris.startsWith('TY  - CONF\r\n'));
  assert.ok(ris.includes('T2  - neural information processing systems'));
  assert.ok(ris.includes('\r\n\r\nTY  - ELEC\r\n'));
  assert.ok(ris.includes('TI  - A blog post about transformers'));
  assert.ok(ris.includes('UR  - https://blog.example.com/post'));
  assert.ok(ris.includes('Y2  - 2026/12/17/'));
  assert.equal((ris.match(/ER  - /g) || []).length, 2);
  assert.ok(ris.endsWith('ER  - \r\n'));
});

test('formatExport returns correct filename, mime and text per format', () => {
  const bib = exporters.formatExport([LECUN], 'bibtex', OPTIONS);
  assert.equal(bib.filename, 'ai-cite-bridge-20261217.bib');
  assert.equal(bib.mime, 'application/x-bibtex');
  assert.match(bib.text, /^@article\{lecun2015deep,/);

  const ris = exporters.formatExport([LECUN], 'ris', OPTIONS);
  assert.equal(ris.filename, 'ai-cite-bridge-20261217.ris');
  assert.equal(ris.mime, 'application/x-research-info-systems');
  assert.match(ris.text, /^TY  - JOUR/);

  const json = exporters.formatExport([LECUN], 'csljson', OPTIONS);
  assert.equal(json.filename, 'ai-cite-bridge-20261217.json');
  assert.equal(json.mime, 'application/json');
  const parsed = JSON.parse(json.text);
  assert.equal(parsed[0].id, 's_lecun');
  assert.equal(parsed[0].type, 'article-journal');
});

test('empty input produces empty export text', () => {
  assert.equal(exporters.toBibTeX([]), '');
  assert.equal(exporters.toRIS([]), '');
  assert.deepEqual(exporters.toCSLJSON([]), []);
  assert.equal(exporters.formatExport([], 'bibtex', OPTIONS).text, '');
  assert.equal(exporters.formatExport([], 'ris', OPTIONS).text, '');
});
