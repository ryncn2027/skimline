// Unit tests for lib/tickers.js: which companies a headline is about. Usage: node test/tickers.test.js
const assert = require('assert');
const T = require('../lib/tickers.js');
let n = 0;
const test = (name, fn) => { fn(); n++; console.log('PASS ', name); };
const is = (text, want, mine) => assert.equal(T.find(text, mine).join(), want, text);

test('names become tickers, in the order they appear', () => {
  is('Nvidia and Palantir lead tech stocks higher', 'NVDA,PLTR');
  is('NVIDIA\u2019s profit doubles as Coca-Cola raises its dividend', 'NVDA,KO');
  is('McDonald\u2019s sues beef suppliers', 'MCD'); is('AT&T and Verizon face questions in the Senate', 'T,VZ');
  is('Bristol Myers Squibb to buy a cancer drug maker', 'BMY'); is('Freeport-McMoRan restarts its mine', 'FCX');
});
test('tickers, exchange labels and cashtags', () => {
  is('Company X (NASDAQ: ABCD) falls 5%', 'ABCD'); is('Berkshire (NYSE:BRK.B) sells a stake', 'BRK.B');
  is('NBIS, CRWV: broker downgrades one, likes the other', 'NBIS,CRWV'); is('Traders pile into $PLTR and $GME', 'PLTR,GME');
  is('Aid of US$50 million and $USD strength', ''); is('CEO says AI and GDP matter to the SEC', '');
});
test('everyday words are not companies', () => {
  for (const t of ['Fed keeps its inflation target at 2%', 'Target rates stay high', 'Wage Gap Falls to Record Low', 'An apple a day', 'How to Grow Apple Trees at Home', 'Ford theatre reopens in spring',
    'The progressive wing said no', 'Visa rules tighten for students', 'Amazon rainforest fires spread', 'Is now the best buy for families?', 'Shell found on beach', 'Oracle bones on display',
    'Rates: Fed on holding pattern', 'Snap election called in France', 'ICE raids spread to new cities', 'ALL HOSPITALS OPEN NOW', 'Police seek Harrison Ford lookalike', 'Unity rally draws thousands', 'Facebook post leads to arrest', 'They met the new team']) is(t, '');
});
test('the same words count when a company is clearly meant', () => {
  is('Apple shares slip after weak iPhone demand', 'AAPL'); is('Target raises pay for warehouse staff', 'TGT'); is('Retailer Gap beats forecasts', 'GAP'); is('Shares of Ford fell 4%', 'F');
  is('Meta to cut 2,000 jobs', 'META'); is('Apple Raises Dividend and Expands Share Buyback', 'AAPL'); is('Analysts Say Visa Beats Estimates', 'V'); is('Oil giant Shell posts record profit', 'SHEL'); is('Visa earnings top estimates', 'V'); is('Best Buy\u2019s CEO steps down', 'BBY');
});
test('legal news counts as a clue too', () => {
  is('Apple avoids recall after probe closes with no penalty', 'AAPL'); is('Shell Hit by Lawsuit', 'SHEL'); is('Meta Wins Appeal', 'META'); is('Amazon sues spammers', 'AMZN');
  for (const t of ['Student Visa Lost Case Files', 'Orange apple hit by frost', 'Wage Gap Faces New Scrutiny', 'Visa Denied to Visiting Singer', 'Delta Wins State Title']) is(t, '');
});
test('your own names and unlisted tickers', () => {
  is('Zebulon Mining strikes gold', ''); is('Zebulon Mining strikes gold', 'ZBMX', { names: { ZBMX: 'Zebulon Mining' } });
  is('ZBMX rises 3% in early trade', ''); is('ZBMX rises 3% in early trade', 'ZBMX', { holdings: ['ZBMX'] });
});
test('what people type', () => {
  assert.deepEqual(T.parse('nvda, brk.b'), { tickers: ['NVDA', 'BRK.B'], names: {} });
  assert.deepEqual(T.parse('AAPL MSFT $KO').tickers, ['AAPL', 'MSFT', 'KO']);
  assert.deepEqual(T.parse('Nvidia, Ford, bank of america, Target Corp').tickers, ['NVDA', 'F', 'BAC', 'TGT']);
  assert.deepEqual(T.parse('zbmx = Zebulon Mining, KO'), { tickers: ['ZBMX', 'KO'], names: { ZBMX: 'Zebulon Mining' } });
});
test('quote links of many sites', () => {
  for (const [h, t] of [['/stocks/nvda/forecast', 'NVDA'], ['https://finance.example/quote/BRK-B/', 'BRK.B'], ['/quotes/AAPL?mod=x', 'AAPL'], ['/market-data/quotes/KO', 'KO'], ['/symbols/NASDAQ-TSLA/', 'TSLA'], ['/quote/MSFT:US', 'MSFT'],
    ['/stocks/news', ''], ['/quotes/', ''], ['/business/nvda', ''], ['/stocks/most-active', '']]) assert.equal(T.fromHref(h), t, h);
});
test('hostile text stays quick', () => {
  const t0 = Date.now();
  T.find(('Shares of ' + 'a'.repeat(50) + ' $$$ ((( Apple Apple Gap ').repeat(800)); T.find('A'.repeat(60000)); T.find('- '.repeat(30000));
  assert.ok(Date.now() - t0 < 1500, `${Date.now() - t0} ms`);
});
console.log(`all ${n} ticker checks passed (${T.SIZE} companies)`);
