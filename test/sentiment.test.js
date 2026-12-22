// Unit checks for the local sentiment scorer. Usage: node test/sentiment.test.js
require('../lib/sentiment.js');
require('../lib/analyze.js');
const { scoreArticle } = globalThis.TRSentiment;
let fail = 0;
const expect = (title, label, extra = {}) => {
  const r = scoreArticle({ title, teaser: extra.teaser || '', body: extra.body || '' });
  let ok = r.label === label;
  if (extra.move !== undefined) ok = ok && r.move === extra.move;
  if (extra.upside !== undefined) ok = ok && r.upside === extra.upside;
  if (extra.sig) ok = ok && r.signals[extra.sig] > 0;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${r.label} ${r.score.toFixed(2)}  move=${r.move} upside=${r.upside}  ${title}`);
  if (!ok) fail++;
};
expect('Nvidia (NASDAQ:NVDA) Stock Surges 6% After Earnings Beat and Raised Guidance', 'pos', { move: 6, sig: 'rise' });
expect('Tesla (NASDAQ:TSLA) Slides as Deliveries Miss Estimates; Analyst Cuts Price Target', 'neg', { sig: 'fall' });
expect('Apple (NASDAQ:AAPL) Announces Date for Q1 Earnings Call', 'neu');
expect('Intel stock did not beat estimates, shares fell nearly 8%', 'neg', { move: -8 });
expect('Analyst Sees 35% Upside in AMD Stock, Reiterates Buy Rating', 'pos', { upside: 35, sig: 'pot' });
expect('Coca-Cola (NYSE:KO) Faces Class Action Lawsuit over Labeling', 'neg');
expect('Microsoft (NASDAQ:MSFT) Stock: Is Azure Growth Slowing Down?', 'neu'); // a question, only mildly negative
expect('Boeing (NYSE:BA) Halts Deliveries After Safety Recall', 'neg');
expect('Shares of XYZ were up 3.5% in afternoon trading', 'pos', { move: 3.5, sig: 'rise' });
expect('ABC Stock Is Down 12% This Week', 'neg', { move: -12, sig: 'fall' });
expect('Fed Holds Rates Steady as Markets Await Inflation Data', 'neu');
const r = scoreArticle({ title: 'Stock plunges and plunged again; misses estimates and missed estimates' });
const dup = r.neg.length === new Set(r.neg.map(t => t.split(' ').map(w => w.slice(0, 4)).join(' '))).size;
console.log(`${dup ? 'PASS' : 'FAIL'}  word variants are merged in reasons: ${r.neg}`); if (!dup) fail++;
console.log(fail ? `${fail} failed` : 'all sentiment checks passed');
process.exit(fail ? 1 : 0);
