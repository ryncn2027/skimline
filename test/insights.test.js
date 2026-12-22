// Unit tests for lib/insights.js, lib/analyze.js and lib/charts.js. Usage: node test/insights.test.js
const assert = require('assert');
require('../lib/sentiment.js');
const I = require('../lib/insights.js');
const { analyze } = require('../lib/analyze.js');
const C = require('../lib/charts.js');

const NOW = Date.parse('2026-12-22T18:00:00Z'), H = I.HOUR, D = I.DAY;
let n = 0;
const test = (name, fn) => { fn(); n++; console.log('PASS ', name); };
const art = (o) => ({ url: 'https://www.tipranks.com/news/' + (o.title || 'x').toLowerCase().replace(/\W+/g, '-'), title: 'x', gist: '', teaser: '', focus: ['NVDA'], mentions: [],
  score: 0.5, label: 'pos', pos: [], neg: [], signals: { rise: 0, fall: 0, pot: 0 }, move: null, upside: null, keyPoints: [], read: true, topic: 'Other', ts: NOW - H, ...o });

test('dates: relative, ISO, named and missing', () => {
  assert.equal(I.parseWhen('3h ago', NOW), NOW - 3 * H);
  assert.equal(I.parseWhen('30 mins ago', NOW), NOW - 30 * 60e3);
  assert.equal(I.parseWhen('2 days ago', NOW), NOW - 2 * D);
  assert.equal(I.parseWhen('2026-12-21T10:00:00Z', NOW), Date.parse('2026-12-21T10:00:00Z'));
  assert.equal(new Date(I.parseWhen('Dec 20, 2026', NOW)).getDate(), 20);
  assert.equal(new Date(I.parseWhen('Dec 28', NOW)).getFullYear(), 2025, 'a date still to come belongs to last year');
  assert.equal(I.parseWhen('', NOW), null);
  assert.equal(I.parseWhen('soon', NOW), null);
});

test('repeats merge; different, opposite or old stories do not', () => {
  const a = art({ title: 'Nvidia Stock Jumps 4.8% After Earnings Beat and Raised Guidance' });
  const b = art({ title: 'Nvidia Stock Climbs 4.8% After Earnings Beat, Raised Guidance' });
  assert.equal(I.mergeStories([a, b]).length, 1);
  assert.equal(I.mergeStories([a, b])[0].dupes.length, 1);
  assert.equal(I.mergeStories([a, { ...b, focus: ['AMD'] }]).length, 2, 'other ticker');
  assert.equal(I.mergeStories([a, { ...b, label: 'neg', score: -0.5 }]).length, 2, 'opposite tone');
  assert.equal(I.mergeStories([a, { ...b, ts: NOW - 9 * D }]).length, 2, 'a week apart');
  assert.equal(I.mergeStories([a, art({ title: 'Nvidia Wins Cloud Contract with Defense Department' })]).length, 2);
});

test('topics', () => {
  assert.equal(I.topicOf({ title: 'Tesla Hit with Class Action Lawsuit' }), 'Legal');
  assert.equal(I.topicOf({ title: 'Apple Raises Dividend and Expands Share Buyback' }), 'Dividends');
  assert.equal(I.topicOf({ title: 'Analyst Raises Price Target on Nvidia' }), 'Analysts');
  assert.equal(I.topicOf({ title: 'Fed Holds Rates Steady as Markets Await Inflation Data' }), 'Macro');
  assert.equal(I.topicOf({ title: 'Something else entirely' }), 'Other');
});

test('time window keeps recent stories and counts the undated ones it hides', () => {
  const list = [art({ title: 'one' }), art({ title: 'two', ts: NOW - 5 * D }), art({ title: 'three', ts: null })];
  const A = analyze(list, { mode: 'portfolio', holdings: ['NVDA'], since: NOW - D, now: NOW });
  assert.equal(A.kpis.total, 1); assert.equal(A.undatedHidden, 1);
  assert.equal(analyze(list, { mode: 'portfolio', holdings: ['NVDA'], now: NOW }).kpis.total, 3);
});

test('news flow accounts for every story', () => {
  const list = [1, 3, 20, 30, 50, 400].map((h, i) => art({ title: 't' + i, ts: NOW - h * H, label: ['pos', 'neg', 'neu'][i % 3] })).concat(art({ title: 'nodate', ts: null }));
  const F = I.flow(list, NOW);
  const inChart = F.buckets.reduce((s, b) => s + b.pos + b.neg + b.neu, 0);
  assert.equal(inChart + F.older + F.undated, list.length);
  F.buckets.forEach(b => assert.equal(b.net, b.pos - b.neg));
  assert.deepEqual(I.flow([art({ ts: null })], NOW).buckets, []);
});

test('comparison ignores scans from the last half hour', () => {
  const h = [{ key: 'portfolio', t: NOW - 5 * H }, { key: 'market', t: NOW - 2 * H }, { key: 'portfolio', t: NOW - 60e3 }];
  assert.equal(I.baseline(h, 'portfolio', NOW).t, NOW - 5 * H);
  assert.equal(I.baseline(h.slice(2), 'portfolio', NOW), null);
  assert.deepEqual(I.changes([{ ticker: 'A', n: 1, net: 40 }, { ticker: 'B', n: 1, net: 10 }, { ticker: 'C', n: 1, net: 9 }], { tk: { A: 0, B: 5 } }).map(c => [c.ticker, c.d]), [['A', 40]]);
});

test('read first spreads across tickers', () => {
  const list = [0.9, 0.85, 0.8].map((s, i) => art({ title: 'n' + i, score: s })).concat(art({ title: 'k', focus: ['KO'], score: 0.3 }));
  assert.deepEqual(I.readFirst(list, 2, NOW).map(a => a.focus[0]), ['NVDA', 'KO']);
});

test('Obsidian note: valid front matter, escaped headlines, encoded address', () => {
  const A = analyze([art({ title: 'Nvidia [NASDAQ] beats | *big* #1', posTerms: [] })], { mode: 'portfolio', holdings: ['NVDA', 'KO'], now: NOW });
  const b = I.briefing(A, { now: NOW });
  assert.match(b.markdown, /^---\ntitle: Portfolio briefing 2026-12-22\ndate: 2026-12-22\n/);
  assert.match(b.markdown, /\[Nvidia \\\[NASDAQ\\\] beats \\\| \\\*big\\\* \\#1\]\(https:\/\/www\.tipranks\.com/);
  assert.match(b.markdown, /\| KO \| - \| 0 \|/);
  assert.doesNotMatch(b.file, /[\\/:*?"<>|#^[\]]/, 'file name is legal in every vault');
  const u = new URL(I.obsidianUrl(b.file, { vault: 'My Vault & Co', folder: '/Stocks/News/' }));
  assert.equal(u.protocol, 'obsidian:'); assert.equal(u.searchParams.get('vault'), 'My Vault & Co');
  assert.equal(u.searchParams.get('file'), 'Stocks/News/' + b.file); assert.ok(u.searchParams.has('clipboard'));
});

test('headlines lose the exchange tag only', () => {
  assert.equal(I.shortTitle('Nvidia (NASDAQ:NVDA) Stock Jumps (Again)'), 'Nvidia Stock Jumps (Again)');
  assert.equal(I.shortTitle('Coca-Cola (NYSE: KO) Rises'), 'Coca-Cola Rises');
});

test('gauge: the arc shows strength, the sign sets the colour; score bars grow from the middle', () => {
  const fill = h => Number(/stroke-dasharray="([\d.]+) /.exec(h)[1]);
  assert.equal(fill(C.toneGauge(100)), 100); assert.equal(fill(C.toneGauge(-50)), 50); assert.doesNotMatch(C.toneGauge(0), /class="fill"/);
  assert.match(C.toneGauge(40), /gauge pos/); assert.match(C.toneGauge(-40), /gauge neg/); assert.match(C.gauge({ value: '<b>', share: 0 }), /&lt;b&gt;/);
  assert.doesNotMatch(C.gauge({ value: '0', share: 0 }), /class="fill"/);
  assert.match(C.scorebar(50), /class="fp" x="28"/); assert.match(C.scorebar(-100), /class="fn" x="1"/);
});

test('curve stays inside the data', () => {
  const ys = (C.curve([[0, 5], [10, 0], [20, 0], [30, 9]]).match(/,(-?[\d.]+)/g) || []).map(s => Number(s.slice(1)));
  assert.ok(Math.min(...ys) >= 0 && Math.max(...ys) <= 9);
});
console.log(`all ${n} insight checks passed`);
