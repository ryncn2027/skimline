// The comparison page: reading the label file and counting who agrees with you, with a stand-in
// for the model. The labels here are made up for the test. Usage: node test/compare.test.js [screenshotDir]
const fs = require('fs'), path = require('path');
const { start } = require('./lib');
const SHOTS = process.argv[2];
let failures = 0;
const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`); if (!ok) failures++; };
const csv = (rows, o = {}) => (o.bom ? '\ufeff' : '') + (o.title ? 'Table 1\r\n' : '') + [['id', 'company', 'headline', 'excerpt', 'my_label'], ...rows].map(r => r.map(c => (/[",;\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(o.sep || ',')).join('\r\n') + '\r\n';
const ROWS = [
  ['1', 'Acme', 'Acme profit soars, beats estimates', 'Record sales, "the best year ever";\nshares jumped.', 'Good'], // both right
  ['2', 'Acme', 'Acme lawsuit thrown out', 'The lawsuit is over.', ' good '],                                         // only the model
  ['3', 'Acme', 'Acme fraud probe closed, no charges', 'The fraud investigation ended.', 'GOOD'],                       // only the model
  ['4', 'Acme', 'Acme shares plunge after weak guidance', 'It warned of losses.', 'bad'],                             // both
  ['5', 'Acme', 'Acme opens an office <img src=x onerror="window.__pwned=1">', 'It has ten rooms.', 'unclear'],      // both neutral; the model says mixed
  ['6', 'Acme', 'Acme fined for fraud', 'It pays a fine.', 'bad'],                                                    // only the word list
  ['7', 'Acme', 'Acme has no label', 'x', ''], ['8', 'Acme', 'Acme has an odd label', 'x', 'so-so'],
];
const MODEL = `${fs.readFileSync(path.join(__dirname, 'fake-model.js'), 'utf8')}
  window.__M = makeModel({ rules: [{ re: /soars|thrown out|closed|dismissal|narrow|dropped|avoids/, v: 'good', why: 'It ended well.' }, { re: /plunge/, v: 'bad', why: 'Weak outlook.' }, { re: /office/, v: 'mixed', why: '<b>Hm</b>' }, { re: /fined/, v: 'unclear', why: 'No idea.' }] });
  Object.defineProperty(window, 'LanguageModel', { value: window.__M.LanguageModel, configurable: true });`;

(async () => {
  const { ctx, sw, url, stop } = await start({ scale: SHOTS ? 2 : 1 });
  const errors = [], open = async script => {
    const p = await ctx.newPage(); p.on('console', m => m.type() === 'error' && errors.push(m.text())); p.on('pageerror', e => errors.push(String(e)));
    await p.setViewportSize({ width: 960, height: 1100 }); if (script) await p.addInitScript(script); await p.goto(url.replace(/panel\.html.*/, 'compare.html')); await p.waitForFunction(() => document.querySelector('#ready').textContent); return p;
  };
  const load = async (p, text) => { await p.setInputFiles('#file', { name: 'my-labels.csv', mimeType: 'text/csv', buffer: Buffer.from(text) }); await p.waitForFunction(() => !busy && document.querySelector('#note').textContent); return p.textContent('#note'); };

  let p = await open();
  check(/only the word list is shown/.test(await p.textContent('#ready')), 'without the model the page says that only the word list is shown');
  check(/6 items labelled/.test(await load(p, csv(ROWS))) && /4 of 6/.test(await p.textContent('#wordsScore')) && await p.textContent('#modelScore') === 'Not run', 'and still counts the word list'); await p.close();

  p = await open(MODEL);
  check(!/Word list agrees|soars/.test(await p.textContent('main')), 'neither method shows an answer before your labels are in, so they cannot steer you');
  const note = await load(p, csv(ROWS, { bom: true }));
  check(/6 items labelled by you\. 1 item without a label left out\. Not one of the four labels, so left out: row 9: \u201cso-so\u201d/.test(note), note);
  check(/^4 of 6 \(67%\)/.test(await p.textContent('#wordsScore')) && /^5 of 6 \(83%\)/.test(await p.textContent('#modelScore')), 'each method is compared with your labels');
  check(/The model is ahead by 1 item\. With this few items, that can still be chance/.test(await p.textContent('.verdict-line')), 'a small lead is not called a win');
  check(/all four labels kept apart, the model agrees on 4 of 6/.test(await p.textContent('#results')), '"mixed" and "unclear" are also counted apart');
  check(await p.$$eval('#misses tbody tr', x => x.length) === 3, 'the disagreements are listed, with the reason of the model');
  const words = await p.evaluate(() => __M.asked.slice(0, 6).map(a => a.text)); check(words.every(t => /^Companies to judge:\n- CO: Acme\n/.test(t)) && words[0].includes('Record sales') && !words.join().match(/good" |GOOD|my_label/), 'the model gets the headline and excerpt, never your label');
  if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'compare.png'), fullPage: true });
  for (const [o, name] of [[{ sep: ';' }, 'semicolons'], [{ title: true }, 'a title above the table']]) check(/6 items/.test(await load(p, csv(ROWS, o))), `a file with ${name} works too`);
  check(/no column called my_label/.test(await load(p, 'a,b\n1,2')) && /No labels found yet/.test(await load(p, csv(ROWS.map(r => [...r.slice(0, 4), ''])))), 'a wrong or empty file gets a clear message');
  await p.evaluate(() => { __M.error = t => (/plunge/.test(t) ? 'It broke.' : null); });
  await load(p, csv(ROWS)); check(/^4 of 6/.test(await p.textContent('#modelScore')) && /1 item without an answer, counted as wrong/.test(await p.textContent('#results')), 'an item the model cannot answer counts against it, and says so');
  await p.evaluate(() => { __M.error = null; });
  await p.click('#runFour'); await p.waitForSelector('#four table'); const four = await p.$$eval('#four tbody tr', x => x.map(r => [...r.children].slice(1).map(c => c.textContent)));
  check(four.length === 4 && four.every(r => /^bad \(-\d+\)$/.test(r[0]) && /^good/.test(r[1])), `your four headlines have their own check: word list ${four.map(r => r[0].replace(/\D+/g, '')).join(', ')} below zero`);
  if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'compare-four.png') });
  check(!await p.evaluate(() => window.__pwned) && !await p.$('#results img, #results b b'), 'text from the file and the model is shown as plain text');
  check(!JSON.stringify(await sw.evaluate(() => chrome.storage.local.get(null))).includes('Acme'), 'the file is not kept');

  const real = path.join(__dirname, '..', 'compare', 'my-labels.csv');
  if (fs.existsSync(real)) { const r = await p.evaluate(t => { const x = readLabels(t); return [x.items.length + x.empty + x.odd.length, x.items.length]; }, fs.readFileSync(real, 'utf8')); check(r[0] === 50, `your own file has 50 rows (${r[1]} labelled so far)`); }
  check(!errors.length, 'no errors on the page' + (errors.length ? ': ' + errors.join(' | ').slice(0, 300) : ''));
  await stop();
  console.log(failures ? `${failures} failed` : 'all comparison checks passed'); process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
