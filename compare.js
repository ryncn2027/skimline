'use strict';
/* global SKSentiment, SKTone, SKCharts, LanguageModel */
// The comparison page: how often do the word list and the on-device model agree with you?
// Both get exactly the same headline and excerpt.

const $ = s => document.querySelector(s), { esc } = SKCharts;
const FOUR = [
  ['BA', 'Boeing', 'Boeing wins dismissal of lawsuit'],
  ['NFLX', 'Netflix', 'Netflix losses narrow sharply'],
  ['AAPL', 'Apple', 'Apple avoids recall after probe closes with no penalty'],
  ['CO', 'the company', 'Company denies fraud allegations; investigation dropped'],
].map(([ticker, company, headline]) => ({ ticker, company, headline, excerpt: '' }));
const NEUTRAL = v => (v === 'mixed' || v === 'unclear' ? 'neither' : v); // the word list cannot tell these two apart
const plural = n => `${n} item${n === 1 ? '' : 's'}`;
let base = null, busy = false;

// ---------------------------------------------------------------- the file

// Spreadsheets save commas or semicolons, quotes around some cells, and line breaks inside them.
function parseCsv(text) {
  const s = text.replace(/^\ufeff/, ''), first = s.slice(0, s.search(/\r?\n|$/)), sep = first.split(';').length > first.split(',').length ? ';' : ',';
  const rows = [[]];
  let cell = '', quoted = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) { if (c !== '"') cell += c; else if (s[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
    else if (c === '"') quoted = true;
    else if (c === sep) { rows.at(-1).push(cell); cell = ''; }
    else if (c === '\n') { rows.at(-1).push(cell); cell = ''; rows.push([]); }
    else if (c !== '\r') cell += c;
  }
  rows.at(-1).push(cell);
  return rows.filter(r => r.some(x => x.trim()));
}

function readLabels(text) {
  const rows = parseCsv(text), at = rows.findIndex(r => r.some(c => c.trim().toLowerCase() === 'my_label')); // Numbers may put a title above the table
  if (at < 0) throw new Error('This file has no column called my_label. Choose the my-labels.csv that you filled in.');
  const head = rows[at].map(c => c.trim().toLowerCase()), col = n => head.indexOf(n);
  for (const n of ['company', 'headline', 'excerpt']) if (col(n) < 0) throw new Error(`This file has no column called ${n}.`);
  const items = [], odd = [];
  let empty = 0;
  for (const [i, r] of rows.slice(at + 1).entries()) {
    const get = n => (r[col(n)] || '').trim(), label = get('my_label').toLowerCase();
    if (!get('headline')) continue;
    if (!label) empty++;
    else if (SKTone.VERDICTS.includes(label)) items.push({ ticker: 'CO', company: get('company'), headline: get('headline'), excerpt: get('excerpt'), mine: label });
    else odd.push(`row ${at + i + 2}: \u201c${label.slice(0, 20)}\u201d`);
  }
  return { items, empty, odd };
}

// ---------------------------------------------------------------- the two methods

function byWords(x) {
  const r = SKSentiment.scoreArticle({ title: x.headline, teaser: x.excerpt, body: '' });
  return { v: { pos: 'good', neg: 'bad', neu: 'neither' }[r.label], score: Math.round(r.score * 100) };
}

// Waits its turn when the panel is judging stories: two at once would fight over the same model.
const byModel = (list, onStep) => navigator.locks.request('skimline-model', () => askModel(list, onStep));
async function askModel(list, onStep) {
  if (!base) base = await SKTone.open(LanguageModel);
  const out = [];
  for (const [i, x] of list.entries()) {
    onStep(i);
    try { out.push((await SKTone.judge(base, { title: x.headline, teaser: '', text: x.excerpt }, [{ ticker: x.ticker, name: x.company }])).by[x.ticker]); }
    catch (e) { out.push({ error: SKTone.clean(e && e.message || e).slice(0, 160) }); base.destroy(); base = await SKTone.open(LanguageModel); }
  }
  return out;
}

const can = async () => ('LanguageModel' in self ? LanguageModel.availability(SKTone.OPTIONS).catch(() => 'unavailable') : 'missing');
async function showReady() {
  const c = await can();
  $('#ready').textContent = c === 'available' ? 'The model is ready on this computer.'
    : /^down/.test(c) ? 'The model is not on this computer yet, so only the word list is shown. Open the Skimline panel, go to Settings, Tone, and turn it on first.'
      : 'Chrome cannot run its model here, so only the word list is shown.';
  $('#ready').className = c === 'available' ? 'fine' : 'section-note';
  return c === 'available';
}

// ---------------------------------------------------------------- what comes out

const said = m => (m.error ? `No answer<small>${esc(m.error)}</small>` : `${esc(m.v)}<small>${esc(m.why)}</small>`);

/** Counts for one method. `strict` also wants "mixed" and "unclear" told apart. */
function agreement(items, verdicts, strict) {
  const f = strict ? v => v : NEUTRAL;
  return items.filter((x, i) => verdicts[i] && f(verdicts[i]) === f(x.mine)).length;
}

// Only the items where one method is right and the other wrong tell them apart (McNemar's test).
function whoWins(a, b) {
  const gap = Math.abs(a - b);
  if (!gap) return 'Both agree with you equally often on the items where they differ.';
  return `${a > b ? 'The word list' : 'The model'} is ahead by ${plural(gap)}. ${gap > 1.96 * Math.sqrt(a + b) ? 'That is more than chance would normally give.' : 'With this few items, that can still be chance.'}`;
}

function resultsHtml(items, words, model) {
  const n = items.length, wv = words.map(x => x.v), mv = model && model.map(x => x.v || null);
  const pc = k => `${Math.round(k / n * 100)}%`, w = agreement(items, wv), m = mv && agreement(items, mv);
  const right = (list, i) => list[i] != null && NEUTRAL(list[i]) === NEUTRAL(items[i].mine);
  const onlyW = mv ? items.filter((_, i) => right(wv, i) && !right(mv, i)).length : 0, onlyM = mv ? items.filter((_, i) => right(mv, i) && !right(wv, i)).length : 0;
  const failed = model ? model.filter(x => x.error).length : 0;
  const kinds = ['good', 'bad', 'neither'].map(k => { const at = items.map((x, i) => i).filter(i => NEUTRAL(items[i].mine) === k); return at.length ? `<tr><td>${k === 'neither' ? 'mixed or unclear' : k}</td><td>${at.length}</td><td>${at.filter(i => right(wv, i)).length}</td><td>${mv ? at.filter(i => right(mv, i)).length : '\u2013'}</td></tr>` : ''; }).join('');
  const miss = items.map((x, i) => ({ x, i })).filter(({ i }) => !right(wv, i) || (mv && !right(mv, i)));
  return `<div class="two"><div>Word list agrees with you<b id="wordsScore">${w} of ${n} (${pc(w)})</b></div><div>Model agrees with you<b id="modelScore">${mv ? `${m} of ${n} (${pc(m)})` : 'Not run'}</b>${failed ? `${plural(failed)} without an answer, counted as wrong` : ''}</div></div>
    ${mv ? `<p class="verdict-line">${whoWins(onlyW, onlyM)}</p>` : ''}
    <p class="fine">Mixed and unclear count as one here, because the word list cannot tell them apart.${mv ? ` With all four labels kept apart, the model agrees on ${agreement(items, mv, true)} of ${n}.` : ''} In Portfolio, a story the model gives no answer for keeps the word list\u2019s score.</p>
    <table><thead><tr><th>Your label</th><th>Items</th><th>Word list right</th><th>Model right</th></tr></thead><tbody>${kinds}</tbody></table>
    ${miss.length ? `<h3>Where one of them disagrees with you (${miss.length})</h3><table id="misses"><thead><tr><th>Story</th><th>You</th><th>Word list</th><th>Model</th></tr></thead><tbody>${miss.map(({ x, i }) => `<tr><td>${esc(x.headline)}<small>${esc(x.company)}. ${esc(x.excerpt)}</small></td><td>${esc(x.mine)}</td><td>${esc(wv[i])}</td><td>${model ? said(model[i]) : '\u2013'}</td></tr>`).join('')}</tbody></table>` : '<p class="verdict-line">No disagreements at all.</p>'}`;
}

async function work(fn) {
  if (busy) return;
  busy = true; $('#runFour').disabled = $('#file').disabled = true;
  try { await fn(); } catch (e) { $('#note').textContent = e && e.message || String(e); } finally { if (base) { base.destroy(); base = null; } busy = false; $('#runFour').disabled = $('#file').disabled = false; $('#file').value = ''; }
}

$('#runFour').addEventListener('click', () => work(async () => {
  const words = FOUR.map(byWords), ready = await showReady(), b = $('#runFour');
  const model = ready ? await byModel(FOUR, i => { b.textContent = `Model: ${i + 1} of 4\u2026`; }) : null;
  b.textContent = 'Try them';
  $('#four').innerHTML = `<table><thead><tr><th>Headline</th><th>Word list</th><th>Model</th></tr></thead><tbody>${FOUR.map((x, i) => `<tr><td>${esc(x.headline)}</td><td>${words[i].v} (${words[i].score})</td><td>${model ? said(model[i]) : '\u2013'}</td></tr>`).join('')}</tbody></table>`;
}));

$('#file').addEventListener('change', e => work(async () => {
  const f = e.target.files[0], note = $('#note');
  if (!f) return;
  $('#results').innerHTML = '';
  const { items, empty, odd } = readLabels(await f.text());
  const left = [empty ? `${plural(empty)} without a label left out.` : '', odd.length ? `Not one of the four labels, so left out: ${odd.slice(0, 5).join(', ')}${odd.length > 5 ? ` and ${odd.length - 5} more` : ''}.` : ''].filter(Boolean).join(' ');
  if (!items.length) { note.textContent = `No labels found yet. Fill in the my_label column first. ${left}`; return; }
  const ready = await showReady(), words = items.map(byWords);
  const model = ready ? await byModel(items, i => { note.textContent = `The model is reading ${i + 1} of ${items.length}\u2026`; }) : null;
  note.textContent = `${plural(items.length)} labelled by you. ${left}`;
  $('#results').innerHTML = resultsHtml(items, words, model);
}));

showReady();
