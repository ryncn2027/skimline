'use strict';
/* global SKSentiment, SKInsights, SKAnalyze, SKCharts, SKTickers, SKTone, SKSite, chrome */
// The panel. This file has the frame, Portfolio and Market; sites.js skims the sites and draws
// News; memory.js keeps the stories; judge.js has the on-device model judge their tone. The four
// files share one scope.

const DEFAULTS = {
  window: 'all',
  autoScan: 0,
  vault: '',
  folder: 'Skimline',
  siteMax: 15,
  autoArticle: true,
  model: false,     // let Chrome's on-device model judge the stories about your holdings
  readBehind: {},   // site -> true/false, when you changed the default for it
};
const VIEWS = ['site', 'portfolio', 'market']; // in the order of the menu, and of the keys 1, 2, 3
const WINDOWS = { '24h': 24 * 3600e3, '3d': 72 * 3600e3, '7d': 168 * 3600e3, all: 0 };
const WINDOW_NAMES = { '24h': 'the last 24 hours', '3d': 'the last 3 days', '7d': 'the last 7 days', all: '' };
const MEMORY_V = 2;             // bump when what is stored changes shape
const ME = Math.random().toString(36).slice(2); // tells our own storage writes from another open panel's

const $ = (s, el = document) => el.querySelector(s);
const { esc, ico } = SKCharts;
const uniq = a => [...new Set(a.filter(Boolean))];
const { signed, pct } = SKAnalyze;
const { ago, shortTitle } = SKInsights;
const plural = (n, one, many) => `${n} ${n === 1 ? one : many || one + 's'}`;
const listed = a => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);

const S = {
  view: 'site',
  settings: { ...DEFAULTS },
  holdings: [],
  names: {},      // ticker -> company name you typed, for companies Skimline does not know
  sites: {},      // site -> its last skim
  pool: {},       // address -> scored story, from every site
  tones: {},      // address -> what the on-device model said about it
  wait: new Map(), // address -> text it still has to judge, never saved to disk
  history: [],    // one compact snapshot per skim, for "what changed"
  reads: {},      // site -> when articles were read in the background, for the daily stop
  filter: '',
  topic: '',
  newOnly: false,
  searching: false,
  expanded: new Set(),
  open: { neutral: false, table: false },
  editing: false,
  scanning: false,
  run: null,
  analysis: null,
  lastAuto: Date.now(),
  writer: null, // who saved last: this panel or another one
};

// ---------------------------------------------------------------- storage

async function load() {
  const st = await chrome.storage.local.get(['settings', 'holdings', 'names', 'sites', 'pool', 'tones', 'history', 'reads', 'view', 'memory', 'results', 'writer']);
  if (S.writer == null) S.writer = st.writer || '';
  const saved = st.settings || {};
  S.settings = Object.fromEntries(Object.keys(DEFAULTS).map(k => [k, saved[k] ?? DEFAULTS[k]]));
  if (!(S.settings.window in WINDOWS)) S.settings.window = 'all';
  S.holdings = st.holdings || [];
  S.names = st.names || {};
  S.sites = st.sites || {};
  mergeTones(st.tones);
  S.view = VIEWS.includes(st.view) ? st.view : 'site';
  if (st.memory === MEMORY_V) { S.pool = st.pool || {}; S.history = st.history || []; S.reads = st.reads || {}; return; }
  // First start, or an update. Holdings, settings and skims stay; results of the old kind go.
  if (!st.memory && (st.holdings || st.results) && saved.folder == null) S.settings.folder = 'Projects/TipRanks News Skimmer/Briefings'; // where versions before 3.1 saved notes
  S.pool = {}; S.history = []; S.reads = {};
  poolFromSites();
  await chrome.storage.local.remove(['results', 'artCache', 'seen']);
  // No site is built in any more, so access that came with an older version is handed back.
  const { origins = [] } = await chrome.permissions.getAll();
  const unasked = origins.filter(o => o !== ALL_SITES && !skims().some(d => o.endsWith(`${d.host}/*`)));
  if (unasked.length) await chrome.permissions.remove({ origins: unasked }).catch(() => {});
  await store({ memory: MEMORY_V, settings: S.settings, pool: S.pool, history: [], reads: {} });
}
const store = o => chrome.storage.local.set({ ...o, writer: ME });
const saveSettings = () => store({ settings: S.settings });

// The article's own full timestamp beats the listing's rounded "3h ago".
function bestTime(shown, own) {
  const exact = /T\d{2}:\d{2}/.test(own || '') ? SKInsights.parseWhen(own) : null;
  return exact || SKInsights.parseWhen(shown) || SKInsights.parseWhen(own);
}

const holdingsKey = () => S.holdings.slice().sort().join(',');
const analyzed = (r, win, view) => SKAnalyze.analyze(r.articles, {
  mode: view || S.view, holdings: S.holdings, since: WINDOWS[win] ? Date.now() - WINDOWS[win] : 0,
});

// ---------------------------------------------------------------- scanning

function scan(auto) {
  if (S.scanning) { if (auto !== true) S.run.stop(); return undefined; }
  setNotice('');
  S.lastAuto = Date.now();
  return S.view === 'site' ? skimSite() : scanSites(false, auto === true);
}

// Optional: skim again on a timer, but only while the panel is visible.
function autoTick() {
  const every = S.settings.autoScan * 60000;
  if (every && !S.scanning && S.view !== 'site' && document.visibilityState === 'visible' && Date.now() - Math.max(S.lastAuto, lastSkim()) >= every) scan(true);
}

// ---------------------------------------------------------------- holdings

function setHoldings(list, names) {
  S.holdings = uniq(list.map(t => t.toUpperCase()));
  S.names = Object.fromEntries(Object.entries({ ...S.names, ...names }).filter(([t]) => S.holdings.includes(t)));
  rematch();
  store({ holdings: S.holdings, names: S.names, pool: S.pool });
  renderHoldings();
  render();
}
const nameless = () => S.holdings.filter(t => !SKTickers.nameOf(t) && !S.names[t]);

// Reads the table on the page you have open: your broker, or a portfolio on any finance site.
async function detectHoldings() {
  setNotice('');
  const tab = await tabBeside();
  if (!tab || !/^https:/.test(tab.url || '')) { setNotice('First open the page that lists your holdings, at your broker or on a finance site. Or type your tickers.'); return; }
  const host = SKSite.hostOf(tab.url), origins = originsFor(host);
  const had = await chrome.permissions.contains({ origins: [new URL(tab.url).origin + '/*'] });
  if (!had && !await chrome.permissions.request({ origins }).catch(() => false)) { setNotice(`Skimline cannot read ${host} unless you allow it. You can type your tickers instead.`); return; }
  try {
    const found = SKTickers.fromRows((await askReader(tab.id, { type: 'ns-holdings' })).rows);
    if (!found.length) { setNotice(`No holdings found on this page of ${host}. Open the page that lists them in a table, or type your tickers.`); return; }
    const before = S.holdings.length;
    S.editing = true;
    setHoldings([...S.holdings, ...found]);
    setStatus(`Found ${plural(found.length, 'ticker')} on the page (${S.holdings.length - before} new). Remove any that are not yours.`);
  } catch (e) { setNotice(siteError(e)); }
  finally { if (!had) chrome.permissions.remove({ origins }).catch(() => {}); } // one look, not a standing permission
}

// ---------------------------------------------------------------- rendering helpers

function setStatus(t) { $('#status').textContent = t || ''; }
function setNotice(t) { const n = $('#notice'); n.textContent = t || ''; n.hidden = !t; }
function setProgress(f) { $('#progressBar').style.width = f ? `calc((100% - 28px) * ${f.toFixed(3)})` : '0'; }
function updateScanBtn() {
  const b = $('#scanBtn');
  b.classList.toggle('busy', S.scanning);
  const what = S.scanning ? 'Stop' : S.view === 'site' ? 'Skim this site' : 'Skim my open news sites again';
  b.title = `${what} (S)`;
  b.setAttribute('aria-label', what);
}
const updated = () => (S.view !== 'site' && lastSkim() ? `Updated ${ago(lastSkim())}` : '');
const capFirst = s => s.charAt(0).toUpperCase() + s.slice(1);
const hasHoldings = () => S.view === 'portfolio' && S.holdings.length > 0;

function tkBtn(t) { return `<button class="tk${S.filter === t ? ' on' : ''}" data-tk="${esc(t)}">${esc(t)}</button>`; }

function linkTickers(text, tickers) {
  const html = esc(text);
  const list = [...tickers].sort((a, b) => b.length - a.length);
  if (!list.length) return html;
  const re = new RegExp(`(?<![A-Za-z0-9.])(${list.map(t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?![A-Za-z0-9])`, 'g');
  return html.replace(re, m => tkBtn(m));
}

const title = (h, p, side) => `<div class="card-title"><div><h2>${h}</h2>${p ? `<p>${p}</p>` : ''}</div>${side || ''}</div>`;
const stat = (k, v, s, icon, go) => `<button class="card stat" data-go="${go}"><span><span class="k">${k}</span><span class="v">${v}</span><span class="s">${s}</span></span><span class="tile-ico">${ico(icon)}</span></button>`;
const exportBtns = '<div class="btns"><button class="btn" data-act="obsidian">Save to Obsidian</button><button class="btn" data-act="copy">Copy</button></div>';
const toneBadge = l => (l === 'neu' ? '<span class="badge">Neutral</span>' : `<span class="badge ${l}">${l === 'pos' ? 'Positive' : 'Negative'}</span>`);
const sw = l => `<i class="sw ${l}"></i>`;
const delta = d => `<span class="delta ${d > 0 ? 'up' : 'down'}"><b aria-hidden="true">${d > 0 ? '\u25b2' : '\u25bc'}</b>${signed(d)}</span>`;

// ---------------------------------------------------------------- sections

// The earlier skim we compare with, for the time window on screen. Null when not comparable.
function compareWith(r) {
  const b = r.base;
  if (!b || r.partial) return null;
  const w = b.win[S.settings.window];
  return w ? { t: b.t, tk: w.tk, net: b.hk === (S.view === 'portfolio' ? holdingsKey() : '') ? w.net : null } : null;
}

const share = (n, all) => (all ? `${Math.round(n / all * 100)}% of stories` : 'None yet');

function statsHtml(A) {
  const k = A.kpis, c = A.coverage;
  return `<div class="stats">${stat('Stories', k.total, `${k.read} read in full`, 'news', '#stories')}${stat('Positive', k.pos, share(k.pos, k.total), 'up', '.col.pos')}
    ${stat('Negative', k.neg, share(k.neg, k.total), 'down', '.col.neg')}${hasHoldings() ? stat('In the news', `${c.covered}/${c.holdings}`, 'of your holdings', 'case', '.table-card') : stat('In the news', A.withNews.length, 'tickers', 'case', '.table-card')}</div>`;
}

const strength = r => Math.abs(r.net) * Math.log2(1 + r.n);

function heroHtml(A) {
  const r = A.withNews.slice().sort((a, b) => strength(b) - strength(a))[0];
  if (!r) return '';
  const lead = r.net < 0 ? r.worst : r.best;
  const third = r.upside ? ['Upside', `${Math.round(r.upside)}%`] : r.move != null ? ['Biggest move', pct(r.move)] : r.net < 0 ? ['Negative', r.neg] : ['Positive', r.pos];
  const nums = [['Stories', r.n], third, [r.net < 0 ? 'Hurting it' : 'Helping it', (r.net < 0 ? r.negTerms : r.posTerms)[0]]].filter(x => x[1] != null && x[1] !== '');
  return `<button class="card hero" data-tk="${esc(r.ticker)}" aria-label="Show the stories about ${esc(r.ticker)}"><span class="hero-text">Strongest signal<span class="hero-tk">${esc(r.ticker)}</span>
    <span class="hero-co">${esc(lead ? shortTitle(lead.title) : '')}</span><span class="hero-nums">${nums.map(([k, v]) => `<span><span class="k">${k}</span>${esc(String(v))}</span>`).join('')}</span></span>
    ${SKCharts.toneGauge(r.net, { size: 136, caption: plural(r.n, 'story', 'stories') })}</button>`;
}

function moodHtml(A) {
  const k = A.kpis;
  return `<section class="card pad mood">${title('News mood', capFirst(k.tone))}
    <div data-tip="Average tone of every story that has one\n\u2212100 all negative, +100 all positive">${SKCharts.toneGauge(k.net, { caption: 'net tone' })}</div>
    <div class="mix"><span><b class="up">${k.pos}</b>Positive</span><span><b>${k.neu}</b>Neutral</span><span><b class="down">${k.neg}</b>Negative</span></div><p class="fine">${methodsHtml(k)}</p></section>`;
}

// How many stories each method scored, and a way to the model for those who can use it.
function methodsHtml(k) {
  const words = k.total - k.model;
  if (k.model) return `The model judged ${words ? `${k.model} of ${plural(k.total, 'story', 'stories')}, the word list the other ${words}` : k.total === 1 ? 'the story' : `all ${k.total} stories`}.`;
  const offer = !S.settings.model && S.view === 'portfolio' && /^(?:available|downloadable)$/.test(J.can);
  return `Scored with a word list.${offer ? ' <button class="link" data-act="model">Use Chrome\u2019s on-device model</button>' : ''}`;
}

function briefHtml(A, r) {
  const k = A.kpis;
  const tickers = new Set([...A.withNews.map(x => x.ticker), ...S.holdings]);
  const cmp = compareWith(r);
  let since = '';
  if (cmp) {
    const bits = [`${plural(k.fresh, 'new story', 'new stories')}`];
    if (cmp.net != null && cmp.net !== k.net) bits.push(`tone ${delta(k.net - cmp.net)}`);
    for (const c of SKInsights.changes(A.byTicker, cmp).slice(0, 3)) bits.push(`${tkBtn(c.ticker)} ${delta(c.d)}`);
    since = `<div class="since"><span class="muted">Since ${ago(cmp.t)}</span>${bits.map(b => `<span>${b}</span>`).join('')}</div>`;
  } else if (!r.partial && !r.base) since = '<div class="since muted">Later skims will show what is new and which way the tone moved.</div>';
  const meta = [
    k.articles > k.total ? `${plural(k.articles - k.total, 'repeat')} merged` : '',
    A.undatedHidden ? `${A.undatedHidden} without a date hidden` : '',
  ].filter(Boolean).join(' \u00b7 ');
  return `<section class="card pad brief">${title('In short', meta)}<p>${linkTickers(A.summary.replace(/ \(net [^)]*\)/, ''), tickers)}</p>${since}${exportBtns}</section>`;
}

function readFirstHtml(A) {
  if (!A.readFirst.length) return '';
  return `<section class="card pad first">${title('Read first', 'The strongest recent stories')}<ol class="rows">${A.readFirst.map((a, i) => `<li data-jump="${esc(a.url)}" tabindex="0" role="button">
    <span class="tile-ico">${i + 1}</span><div class="who"><div class="meta">${toneBadge(a.label)}${a.relFocus.slice(0, 2).map(tkBtn).join('')}${methodBadge(a)}${a.isNew ? '<span class="badge new">New</span>' : ''}${a.ts ? `<span class="when">${ago(a.ts)}</span>` : ''}</div>
    <div class="t">${esc(shortTitle(a.title))}</div></div></li>`).join('')}</ol></section>`;
}

const meter = (l, v) => `<span class="meter ${l}"><i style="width:${Math.max(3, Math.min(100, Math.round(v)))}%"></i></span>`;

function listCard(cls, name, sub, items, empty) {
  return `<section class="card pad ${cls}">${title(name, sub)}${items.length ? `<ul class="rank-list">${items.join('')}</ul>` : `<div class="none">${empty}</div>`}</section>`;
}

function forAgainstHtml(A) {
  const item = sign => r => {
    const terms = (sign > 0 ? r.posTerms : r.negTerms).slice(0, 3), why = sign > 0 ? r.posWhy : r.negWhy;
    return `<li>${tkBtn(r.ticker)}<span class="num ${sign > 0 ? 'up' : 'down'}">${signed(r.net)}</span>${meter(sign > 0 ? 'pos' : 'neg', Math.abs(r.net))}
      <span class="why-line">${why ? `Model: ${esc(why)}` : terms.length ? esc(capFirst(terms.join(', '))) : `${sign > 0 ? r.pos : r.neg} of ${plural(r.n, 'story', 'stories')}`}</span></li>`;
  };
  return `<div class="fa">${listCard('for', 'Going for it', 'Holdings with good news', A.forIt.map(item(1)), 'Nothing clearly positive right now.')}
    ${listCard('against', 'Going against it', 'Holdings with bad news', A.againstIt.map(item(-1)), 'Nothing clearly negative right now.')}</div>`;
}

function moversHtml(A) {
  const item = (cls, right, pick) => r => {
    const a = pick(r);
    return `<li${a ? ` data-jump="${esc(a.url)}"` : ''}>${tkBtn(r.ticker)}<span class="num ${cls}">${esc(right(r))}</span>${a ? `<span class="why-line">${esc(shortTitle(a.title))}</span>` : ''}</li>`;
  };
  const M = A.movers;
  return `<div class="movers">
    ${listCard('mv', 'Rising', 'Up in the news', M.rising.slice(0, 5).map(item('up', r => (r.move > 0 ? pct(r.move) : signed(r.net)), r => r.riseA || r.best)), 'No rising stocks right now.')}
    ${listCard('mv', 'Falling', 'Down in the news', M.falling.slice(0, 5).map(item('down', r => (r.move < 0 ? pct(r.move) : signed(r.net)), r => r.fallA || r.worst)), 'No falling stocks right now.')}
    ${listCard('mv', 'Potential', 'Upgrades, beats and upside', M.potential.slice(0, 5).map(item('', r => (r.potA && r.potA.upside ? `${Math.round(r.potA.upside)}% upside` : signed(r.net)), r => r.potA || r.best)), 'No upgrades, beats or upside calls.')}</div>`;
}

function barsHtml(A) {
  const rows = A.withNews.slice().sort((a, b) => strength(b) - strength(a)).slice(0, 8).sort((a, b) => b.net - a.net);
  if (rows.length < 2) return '';
  return `<section class="card pad top">${title('Tone by ticker', 'Strongest signals, best to worst')}<div class="bars">${rows.map(r => `<button data-tk="${esc(r.ticker)}" class="${r.net < 0 ? 'neg' : ''}${S.filter === r.ticker ? ' on' : ''}" aria-label="${esc(r.ticker)}, tone ${signed(r.net)}, ${plural(r.n, 'story', 'stories')}" data-tip="${esc(r.ticker)}: ${r.pos} positive, ${r.neg} negative, ${r.neu} neutral${r.posTerms.length ? '\n+ ' + esc(r.posTerms.join(', ')) : ''}${r.negTerms.length ? '\n\u2212 ' + esc(r.negTerms.join(', ')) : ''}">
    <span>${signed(r.net)}</span><span class="bar"><i style="height:${Math.max(6, Math.abs(r.net))}%"></i></span><span class="bar-tk">${esc(r.ticker)}</span></button>`).join('')}</div></section>`;
}

function flowHtml(A) {
  const F = A.flow;
  const left = [F.older ? `${F.older} older` : '', F.undated ? `${F.undated} undated` : ''].filter(Boolean).join(' and ');
  const body = F.buckets.length < 2
    ? '<div class="none">Not enough dated stories to chart.</div>'
    : `<div class="flow-box" id="flowBox"></div><div class="legend"><span>${sw('pos')}Positive</span><span>${sw('neg')}Negative</span><span><i class="sw-line"></i>Net</span></div>`;
  return `<section class="card pad flow-sec">${title('News flow', `Stories over time${left ? `, ${left} not shown` : ''}`)}${body}</section>`;
}

function drawFlow() {
  const box = $('#flowBox');
  if (box && S.analysis) box.innerHTML = SKCharts.flow(S.analysis.flow, box.clientWidth, 180);
}

function topicsHtml(topics) {
  if (topics.length < 2) return '';
  const shown = topics.slice(0, 6), max = Math.max(...shown.map(t => t.n));
  return `<section class="card pad topics">${title('What it is about', 'Click one to see only its stories')}<div class="rank-list">${shown.map(t => `<button data-topic="${esc(t.name)}" aria-pressed="${S.topic === t.name}"${t.pos == null ? '' : ` data-tip="${t.pos} positive\n${t.neg} negative\n${t.neu} neutral"`}>${esc(t.name)}<span class="num">${t.n}</span>${meter('', t.n / max * 100)}</button>`).join('')}</div></section>`;
}

function tableHtml(A) {
  const rows = hasHoldings() ? A.byTicker : A.withNews.slice(0, 25);
  if (!rows.length) return '';
  const slots = Math.max(6, ...rows.map(r => r.strip.length));
  const moves = r => [r.riseN ? `\u2191${r.riseN}` : '', r.fallN ? `\u2193${r.fallN}` : '', r.potN ? `\u2605${r.potN}` : '', r.move != null ? pct(r.move) : ''].filter(Boolean).join('  ');
  const tr = r => `<tr data-tk="${esc(r.ticker)}">
      <td>${tkBtn(r.ticker)}</td>
      <td>${r.n ? SKCharts.scorebar(r.net) : '<span class="dim">No news</span>'}</td>
      <td class="r" data-tip="${r.pos} positive\n${r.neg} negative\n${r.neu} neutral\n${r.model} judged by the model, ${r.n - r.model} by the word list">${r.n || ''}</td>
      <td class="p2"${r.n ? ` data-tip="Oldest to newest\n${r.strip.slice(-6).map(x => esc(`${signed(x.s)}  ${shortTitle(x.t).slice(0, 58)}${shortTitle(x.t).length > 58 ? '\u2026' : ''}`)).join('\n')}"` : ''}>${r.n ? SKCharts.strip(r.strip, { slots, h: 26 }) : ''}</td>
      <td class="sig" data-tip="Stories with\n\u2191 rising-price language\n\u2193 falling-price language\n\u2605 potential: upgrades, beats, upside\n% is the biggest move quoted">${r.n ? moves(r) : ''}</td>
      <td class="drv p2">${esc([...r.posTerms.slice(0, 2).map(t => '+ ' + t), ...r.negTerms.slice(0, 2).map(t => '\u2212 ' + t)].join('   ') || (r.negWhy || r.posWhy ? `Model: ${r.net < 0 ? r.negWhy || r.posWhy : r.posWhy || r.negWhy}` : ''))}</td></tr>`;
  return `<section class="card table-card" style="margin-top:var(--gap)">${title(hasHoldings() ? 'Every holding' : 'Every ticker', 'Click a row to see its stories')}
    <table class="tbl"><thead><tr><th>Ticker</th><th>Tone</th><th class="r">Stories</th><th class="p2">Story by story</th><th>Moves</th><th class="p2">Driving it</th></tr></thead><tbody>${rows.map(tr).join('')}</tbody></table></section>`;
}

function articleMatches(a) {
  if (S.newOnly && !a.isNew) return false;
  if (S.topic && a.topic !== S.topic) return false;
  const f = S.filter.trim();
  if (!f) return true;
  const up = f.toUpperCase();
  if (a.focus.includes(up) || a.mentions.includes(up)) return true;
  if (/^[A-Z.]{1,5}$/.test(f) && (S.holdings.includes(f) || (S.analysis && S.analysis.byTicker.some(r => r.ticker === f)))) return false; // a ticker, not a word
  const lf = f.toLowerCase();
  return a.title.toLowerCase().includes(lf) || (a.gist || '').toLowerCase().includes(lf);
}

function card(a) {
  if (S.view === 'site') return siteCard(a);
  const open = S.expanded.has(a.url);
  let more = '';
  if (open) {
    more = a.keyPoints.length
      ? `<ol class="kp">${a.keyPoints.map(s => `<li>${esc(s)}</li>`).join('')}</ol>`
      : `<div class="kp-empty">${a.read ? 'No strong statements in the article.' : a.readError ? 'Could not read the article: ' + esc(a.readError) : 'Only the headline and preview were read. Open the article and it is read in full.'}</div>`;
    if (a.dupes.length) more += `<div class="dupes">Same story: ${a.dupes.map(d => `<button class="link" data-open="${esc(d.url)}">${esc(shortTitle(d.title))}${d.name && d.name !== a.name ? ` (${esc(d.name)})` : ''}</button>`).join('')}</div>`;
  }
  const pend = a.locked ? lockBadge : a.read ? '' : `<span class="badge pending" data-tip="${a.readError ? 'Could not read the article: ' + esc(a.readError) : 'Scored from the headline and preview only'}">Headline</span>`;
  const why = a.by === 'words' && (a.pos.length || a.neg.length)
    ? `<div class="why">${a.pos.slice(0, 3).map(t => `<span>+ ${esc(t)}</span>`).join('')}${a.neg.slice(0, 3).map(t => `<span>\u2212 ${esc(t)}</span>`).join('')}</div>` : '';
  return `<article class="art ${a.label}${open ? ' open-kp' : ''}" data-url="${esc(a.url)}" tabindex="0" aria-expanded="${open}">
    <div class="meta"><span class="badge ${a.label}" data-tip="Tone, \u2212100 to +100">${a.verdict === 'unclear' ? 'Unclear' : signed(Math.round(a.score * 100))}</span>${a.focus.slice(0, 3).map(tkBtn).join('')}${methodBadge(a)}${a.isNew ? '<span class="badge new">New</span>' : ''}${pend}<span class="when">${[a.ts ? ago(a.ts) : '', esc(a.name), a.dupes.length ? `${a.dupes.length + 1} versions` : ''].filter(Boolean).join(' \u00b7 ')}</span>${openBtn(a.url)}</div>
    <h3 class="art-title">${esc(shortTitle(a.title))}</h3>
    ${a.gist && !open ? `<p class="gist">${esc(a.gist)}</p>` : ''}${verdictsHtml(a)}${why}${more}
  </article>`;
}
const openBtn = url => `<button class="open" data-open="${esc(url)}" title="Open the article (O). Ctrl or \u2318 click for a background tab" aria-label="Open article">${ico('out')}</button>`;

function articlesHtml(A) {
  const arts = A.articles.filter(articleMatches);
  const pos = arts.filter(a => a.label === 'pos').sort((a, b) => b.score - a.score || (b.ts || 0) - (a.ts || 0));
  const neg = arts.filter(a => a.label === 'neg').sort((a, b) => a.score - b.score || (b.ts || 0) - (a.ts || 0));
  const neu = arts.filter(a => a.label === 'neu');
  const on = [S.filter.trim() && `\u201c${esc(S.filter.trim())}\u201d`, S.topic && esc(S.topic), S.newOnly && 'new only'].filter(Boolean).join(' + ');
  const note = on ? `<div class="filter-note"><span>${arts.length} of ${A.articles.length} stories: ${on}</span><button class="link" data-act="clear-filter">Show all</button></div>` : '';
  const col = (l, name, list) => `<div class="col ${l}"><h2 class="sec">${name}<span>${list.length}</span></h2>${list.map(card).join('') || `<div class="none">No ${l === 'pos' ? 'positive' : 'negative'} stories${on ? ' match' : ''}.</div>`}</div>`;
  return `<section class="stories" id="stories">${note}<div class="cols">${col('pos', 'Positive stories', pos)}${col('neg', 'Negative stories', neg)}</div>
    ${neu.length ? `<details class="fold" data-fold="neutral"${S.open.neutral || on ? ' open' : ''}><summary>${neu.some(a => a.by === 'model') ? 'Neutral, mixed and unclear' : 'Neutral'} stories (${neu.length})</summary><div class="neutral-list">${neu.map(card).join('')}</div></details>` : ''}</section>`;
}

// Where these stories come from. "Refresh all" also covers sites that are not open right now.
function sourcesHtml() {
  const list = recentSites(), shown = list.slice(0, 6);
  if (!list.length) return '';
  return `<div class="sources"><span>From ${shown.map(d => `<button class="link" data-src="${esc(d.host)}">${esc(d.name)}</button> ${ago(d.at)}`).join(', ')}${list.length > shown.length ? ` and ${list.length - shown.length} more` : ''}</span>
    <button class="link" data-act="refresh-all" data-tip="Skims the front page of each of your sites again.\nA site that is not open is opened in one background tab, which closes by itself.">Refresh all</button></div>`;
}

const emptyCard = (icon, head, body, btns) => `<section class="card empty-state"><span class="tile-ico on">${ico(icon)}</span><h2>${head}</h2>${body}${btns ? `<div class="btns">${btns}</div>` : ''}</section>`;

// The extension comes without a portfolio: everyone adds their own.
const welcomeHtml = () => emptyCard('case', 'What do you own?', `<p>Add your tickers once and Skimline remembers them, in this Chrome only. Then it picks out the news about them from every site you skim.</p>
    <div class="hold-add"><input id="firstTk" class="search" type="text" placeholder="AAPL, Coca-Cola, MSFT" aria-label="Your tickers or company names" spellcheck="false" autocomplete="off"><button class="btn primary" data-act="first-tickers">Remember</button></div>`,
`<button class="btn" data-act="detect">Find them on the page I have open</button>`)
  .replace('</section>', '<p class="fine">Works with the page of your broker or any finance site that lists your holdings in a table. Skimline looks at it once, when you press the button.</p></section>');

function emptyHtml() {
  const pf = S.view === 'portfolio', sites = recentSites();
  if (!sites.length) {
    return emptyCard(pf ? 'case' : 'up', pf ? 'Now skim a news site' : 'Skim a news site first',
      `<p>${pf ? `Your ${plural(S.holdings.length, 'holding')} ${S.holdings.length === 1 ? 'is' : 'are'} saved. News about ${S.holdings.length === 1 ? 'it' : 'them'} shows up here` : 'Rising, falling and promising stocks show up here'}, from whichever sites you skim. Open one you like in this window, then skim it under News.</p>`,
      '<button class="btn primary" data-act="to-site">Go to News</button>');
  }
  const n = Object.keys(S.pool).length;
  return emptyCard(pf ? 'case' : 'up', pf ? 'No news about your holdings yet' : 'No company news yet',
    `<p>None of the ${plural(n, 'story', 'stories')} from ${esc(listed(sites.slice(0, 4).map(d => d.name)))} ${pf ? 'names one of your holdings' : 'is about a company or the markets'}. The business or markets page of a site usually has more.</p>`,
    '<button class="btn primary" data-act="to-site">Skim another site</button><button class="btn" data-act="refresh-all">Refresh all</button>');
}

function render() {
  const main = $('#main'), site = S.view === 'site';
  $('#holdingsBar').hidden = S.view !== 'portfolio' || (!S.holdings.length && !S.editing);
  $('#windows').hidden = $('#newBtn').hidden = site;
  $('#recent').hidden = !site;
  for (const b of document.querySelectorAll('[data-view]')) b.setAttribute('aria-selected', String(b.dataset.view === S.view));
  for (const b of document.querySelectorAll('[data-win]')) b.setAttribute('aria-pressed', String(b.dataset.win === S.settings.window));
  const focused = document.activeElement && document.activeElement.closest && document.activeElement.closest('.art');
  if (site) renderSite(main);
  else renderDashboard(main);
  if (S.animate) { S.animate = false; main.classList.remove('enter'); void main.offsetWidth; main.classList.add('enter'); setTimeout(() => main.classList.remove('enter'), 1200); }
  if (focused) { const again = findArt(focused.dataset.url); if (again) again.focus({ preventScroll: true }); }
}

function renderDashboard(main) {
  const pf = S.view === 'portfolio', r = newsFor(S.view), win = S.settings.window;
  const A = pf && !S.holdings.length ? null : analyzed(r, win);
  const empty = !A || !A.kpis.total;
  S.analysis = empty ? null : A;
  updateNewBtn(empty ? 0 : A.kpis.fresh);
  const older = empty && A && win !== 'all' && analyzed(r, 'all').kpis.total;
  $('#tools').hidden = empty && !older;
  if (!A) main.innerHTML = S.editing ? '' : welcomeHtml();
  else if (older) {
    main.innerHTML = emptyCard('clock', `Nothing from ${WINDOW_NAMES[win]}`,
      `<p>${A.undatedHidden ? `${plural(A.undatedHidden, 'story', 'stories')} had no date and ${A.undatedHidden === 1 ? 'is' : 'are'} hidden.` : 'There are only older stories.'}</p>`, '<button class="btn primary" data-act="all-time">Show all stories</button>');
  } else if (empty) main.innerHTML = emptyHtml();
  else {
    main.innerHTML = `${statsHtml(A)}${sourcesHtml()}<div class="bento">${[heroHtml(A), moodHtml(A), briefHtml(A, r), readFirstHtml(A), pf ? forAgainstHtml(A) : A.withNews.length ? moversHtml(A) : '',
      barsHtml(A), topicsHtml(A.topics), flowHtml(A)].join('')}</div>${articlesHtml(A)}${tableHtml(A)}`;
    drawFlow();
  }
}

// Typing in the filter only changes the story list, so only that part is redrawn.
function renderStories() {
  const el = $('#stories');
  if (el && S.view === 'site') el.outerHTML = siteStoriesHtml();
  else if (el && S.analysis) el.outerHTML = articlesHtml(S.analysis);
}

const findArt = url => [...document.querySelectorAll('.art')].find(x => x.dataset.url === url);

function updateNewBtn(n) {
  $('#newCount').textContent = n;
  const b = $('#newBtn');
  b.disabled = !n && !S.newOnly;
  b.setAttribute('aria-pressed', String(S.newOnly));
}

function renderHoldings() {
  const n = S.holdings.length, odd = nameless();
  $('#holdingsSum').innerHTML = n ? `<b>${plural(n, 'holding')}</b> ${esc(S.holdings.slice(0, 8).join('  '))}${n > 8 ? ` +${n - 8}` : ''}` : '<b>No holdings yet</b> Type your tickers below';
  $('#holdingsEdit').hidden = !S.editing;
  $('#holdingsBtn').setAttribute('aria-expanded', String(S.editing));
  $('#holdingsBtn .edit').textContent = S.editing ? 'Done' : 'Edit';
  $('#chips').innerHTML = S.holdings.map(t => `<span class="chip" data-tip="${esc(S.names[t] || SKTickers.nameOf(t) || 'Company name not known')}">${esc(t)}<button data-rm="${esc(t)}" aria-label="Remove ${esc(t)}">\u00d7</button></span>`).join('') + (n ? '<button class="link" data-act="clear-holdings">Remove all</button>' : '');
  $('#nameHelp').hidden = !odd.length;
  $('#nameHelp').textContent = odd.length ? `Many headlines print the company\u2019s name, not its ticker. Skimline does not know the name for ${listed(odd.slice(0, 5))}. Type it like this: ${odd[0]} = Company name` : '';
}

function renderSettings() {
  const st = S.settings;
  $('#setAuto').value = String(st.autoScan);
  $('#setVault').value = st.vault;
  $('#setFolder').value = st.folder;
  $('#setSiteMax').value = st.siteMax;
  $('#setAutoArticle').checked = st.autoArticle;
  renderSiteSettings();
  renderModel();
  $('#memInfo').textContent = `Remembers ${plural(S.holdings.length, 'holding')}, ${plural(Object.keys(S.sites).length, 'news site')} and ${plural(Object.keys(S.pool).length, 'story', 'stories')} from the last two weeks.`;
  $('#copyTk').disabled = !S.holdings.length;
}

function setView(v) {
  if (v === S.view) return;
  S.view = v; S.topic = ''; S.newOnly = false; S.animate = true;
  store({ view: v });
  setNotice('');
  if (!S.scanning) setStatus(updated());
  updateScanBtn();
  render();
  $('main').scrollTop = 0;
  lookAtTab();
}
function setWindow(w) { S.settings.window = w; saveSettings(); render(); }

const smooth = () => (matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth');

// `reveal` scrolls down to the stories when the click came from a chart above them.
function setFilter(f, reveal) {
  S.filter = f;
  $('#filter').value = f;
  showSearch(!!f || S.searching);
  render();
  if (reveal && f) revealStories();
}
function setTopic(t) { S.topic = S.topic === t ? '' : t; render(); if (S.topic) revealStories(); }
function clearFilters() { S.filter = ''; S.topic = ''; S.newOnly = false; $('#filter').value = ''; showSearch(false); render(); }
function showSearch(on, focus) {
  S.searching = on;
  $('#searchBar').hidden = !on;
  $('#searchBtn').setAttribute('aria-expanded', String(on));
  if (focus) $('#filter').focus();
}
function revealStories() {
  const el = $('#stories');
  if (el && el.getBoundingClientRect().top > window.innerHeight * 0.6) el.scrollIntoView({ behavior: smooth(), block: 'start' });
}

function jumpTo(url) {
  if (!findArt(url)) clearFilters();
  const el = findArt(url);
  if (!el) return;
  const fold = el.closest('details');
  if (fold) fold.open = true;
  if (el.getAttribute('aria-expanded') !== 'true') toggleArticle(el);
  const now = findArt(url);
  now.focus({ preventScroll: true });
  now.scrollIntoView({ behavior: smooth(), block: 'center' });
}

function moveFocus(step) {
  const arts = [...document.querySelectorAll('.art')].filter(x => x.offsetParent);
  if (!arts.length) return;
  const i = arts.indexOf(document.activeElement.closest('.art'));
  const next = arts[i < 0 ? 0 : Math.min(arts.length - 1, Math.max(0, i + step))];
  next.focus({ preventScroll: true });
  next.scrollIntoView({ behavior: smooth(), block: 'nearest' });
}

// ---------------------------------------------------------------- Obsidian and copy

async function exportBriefing(toObsidian, what) {
  const note = S.view === 'site' ? siteNote(what) : S.analysis && S.analysis.kpis.total ? SKInsights.briefing(S.analysis, {}) : null;
  if (!note) { setStatus('Skim a site first, then save the briefing.'); return; }
  try { await navigator.clipboard.writeText(note.markdown); } catch { setNotice('Chrome would not let the panel copy. Click inside the panel and try again.'); return; }
  if (!toObsidian) { setStatus('Briefing copied as Markdown.'); return; }
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const url = SKInsights.obsidianUrl(note.file, S.settings);
  try {
    // An obsidian:// address hands over to the app, so the page in the tab stays where it is.
    if (tab) await chrome.tabs.update(tab.id, { url }); else await chrome.tabs.create({ url });
    setStatus('Sent to Obsidian. Allow Chrome to open it if asked.');
  } catch { setNotice('Could not open Obsidian. The briefing is copied, so you can paste it into a note.'); }
}

async function openFullSize() {
  const url = chrome.runtime.getURL('panel.html');
  const open = (await chrome.runtime.getContexts({ contextTypes: ['TAB'] })).find(c => c.documentUrl && c.documentUrl.startsWith(url));
  if (open) await chrome.tabs.update(open.tabId, { active: true }); else await chrome.tabs.create({ url });
}

// New files in the extension's folder: offer them now, or let background.js apply them on close.
async function checkForUpdate() {
  const disk = await fetch(chrome.runtime.getURL('manifest.json'), { cache: 'no-store' }).then(r => r.json()).catch(() => null);
  const fresh = disk && disk.version !== chrome.runtime.getManifest().version;
  $('#updateBar').hidden = !fresh;
  if (fresh) $('#updateBar span').textContent = `Version ${disk.version} is ready. It takes one click and keeps your holdings.`;
}

// ---------------------------------------------------------------- events

function bind() {
  $('#scanBtn').addEventListener('click', scan);
  for (const b of document.querySelectorAll('[data-view]')) b.addEventListener('click', () => setView(b.dataset.view));
  for (const b of document.querySelectorAll('[data-win]')) b.addEventListener('click', () => setWindow(b.dataset.win));
  $('#searchBtn').addEventListener('click', () => { if (S.searching) clearFilters(); else showSearch(true, true); });
  $('#expandBtn').addEventListener('click', openFullSize);
  $('#updateBtn').addEventListener('click', () => chrome.runtime.reload());
  window.addEventListener('pagehide', () => { chrome.runtime.sendMessage({ type: 'panel-closed' }).catch(() => {}); });
  $('#newBtn').addEventListener('click', () => { S.newOnly = !S.newOnly; render(); if (S.newOnly) revealStories(); });
  $('#settingsBtn').addEventListener('click', () => {
    const el = $('#settings');
    el.hidden = !el.hidden;
    $('#settingsBtn').setAttribute('aria-expanded', String(!el.hidden));
    if (!el.hidden) { renderSettings(); $('main').scrollTop = 0; }
  });
  $('#filter').addEventListener('input', e => { S.filter = e.target.value; renderStories(); });

  const num = (id, key, min, max) => $(id).addEventListener('change', e => {
    const v = Math.min(max, Math.max(min, parseInt(e.target.value, 10) || DEFAULTS[key]));
    S.settings[key] = v; e.target.value = v; saveSettings();
  });
  num('#setSiteMax', 'siteMax', 3, 40);
  bindSite();
  bindModel();
  $('#setAuto').addEventListener('change', e => { S.settings.autoScan = Number(e.target.value) || 0; S.lastAuto = Date.now(); saveSettings(); });
  $('#setVault').addEventListener('change', e => { S.settings.vault = e.target.value.trim(); saveSettings(); });
  $('#setFolder').addEventListener('change', e => { S.settings.folder = e.target.value.trim(); saveSettings(); });
  $('#clearBtn').addEventListener('click', () => {
    if (S.scanning) S.run.stop();
    S.pool = {}; S.history = []; S.sites = {}; S.tones = {}; SITE.shown = '';
    for (const url of [...S.wait.keys()]) dropWaiting(url);
    store({ pool: {}, history: [], sites: {}, tones: {} }); renderSettings(); render(); lookAtTab(); setStatus('Stories cleared. Your holdings are kept.');
  });
  $('#resetBtn').addEventListener('click', () => {
    S.settings = { ...DEFAULTS, readBehind: S.settings.readBehind, model: S.settings.model, vault: S.settings.vault, folder: S.settings.folder };
    saveSettings(); renderSettings(); render(); setStatus('Settings reset. The model stays as it was, and Obsidian details are kept.');
  });

  $('#copyTk').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(S.holdings.join(', ')); setStatus('Tickers copied. Paste them into Edit to add them again.'); } catch { setNotice('Chrome would not let the panel copy. Click inside the panel and try again.'); }
  });
  $('#forgetBtn').addEventListener('click', async e => {
    const b = e.currentTarget;
    if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'Press again to forget everything'; setTimeout(() => { delete b.dataset.sure; b.textContent = 'Forget everything'; }, 5000); return; }
    if (S.scanning) S.run.stop();
    const { origins = [] } = await chrome.permissions.getAll();
    if (origins.length) await chrome.permissions.remove({ origins }).catch(() => {});
    if (S.settings.model) modelStop();
    await chrome.storage.session.clear();
    await chrome.storage.local.clear();
    location.reload();
  });

  $('#holdingsBtn').addEventListener('click', () => { S.editing = !S.editing; renderHoldings(); if (S.editing) $('#addTk').focus(); });
  const addFrom = el => {
    const { tickers, names } = SKTickers.parse(el.value);
    el.value = '';
    if (tickers.length) setHoldings([...S.holdings, ...tickers], names); else el.focus();
  };
  $('#addTk').addEventListener('keydown', e => { if (e.key === 'Enter') addFrom(e.target); });
  $('#detectBtn').addEventListener('click', detectHoldings);
  $('#chips').addEventListener('click', e => {
    const rm = e.target.closest('[data-rm]');
    if (rm) setHoldings(S.holdings.filter(t => t !== rm.dataset.rm));
    if (e.target.closest('[data-act="clear-holdings"]')) setHoldings([]);
  });

  const main = $('#main');
  main.addEventListener('click', e => {
    const open = e.target.closest('[data-open]');
    if (open) { openArticle(open.dataset.open, e.ctrlKey || e.metaKey); return; }
    const src = e.target.closest('[data-src]');
    if (src) { SITE.pinned = src.dataset.src; setView('site'); return; }
    const go = e.target.closest('[data-go]');
    if (go) { const el = $(go.dataset.go, main); if (el) el.scrollIntoView({ behavior: smooth(), block: 'start' }); return; }
    const tk = e.target.closest('[data-tk]');
    if (tk) { const t = tk.dataset.tk; setFilter(S.filter === t ? '' : t, !tk.closest('.stories')); return; }
    const topic = e.target.closest('[data-topic]');
    if (topic) { setTopic(topic.dataset.topic); return; }
    const act = e.target.closest('[data-act]');
    if (act) {
      const a = act.dataset.act;
      if (a === 'scan') scan();
      else if (a === 'first-tickers') addFrom($('#firstTk'));
      else if (a === 'detect') detectHoldings();
      else if (a === 'to-site') setView('site');
      else if (a === 'clear-filter') clearFilters();
      else if (a === 'all-time') setWindow('all');
      else if (a === 'obsidian') exportBriefing(true, act.dataset.what);
      else if (a === 'copy') exportBriefing(false, act.dataset.what);
      else if (a === 'model') { if ($('#settings').hidden) $('#settingsBtn').click(); $('#modelBtn').scrollIntoView({ block: 'center' }); $('#modelBtn').focus(); }
      else if (a === 'refresh-all') { setNotice(''); if (!S.scanning) scanSites(true); }
      else siteAction(a, act);
      return;
    }
    if (window.getSelection().toString()) return;
    const jump = e.target.closest('[data-jump]');
    if (jump) { jumpTo(jump.dataset.jump); return; }
    const art = e.target.closest('.art');
    if (art) toggleArticle(art);
  });
  main.addEventListener('keydown', e => {
    if (e.key === 'Enter' && e.target.id === 'firstTk') { addFrom(e.target); return; }
    if (e.key !== 'Enter' && e.key !== ' ') return;
    if (e.target.matches('.art')) { e.preventDefault(); toggleArticle(e.target); }
    else if (e.target.matches('[data-jump]')) { e.preventDefault(); jumpTo(e.target.dataset.jump); }
  });
  main.addEventListener('toggle', e => { if (e.target.dataset.fold && !S.filter && !S.topic && !S.newOnly) S.open[e.target.dataset.fold] = e.target.open; }, true);

  // tooltip: follows the mouse, or sits under the element for keyboard focus
  const tip = $('#tip');
  const place = (x, y) => {
    const w = tip.offsetWidth, h = tip.offsetHeight;
    tip.style.left = Math.max(6, Math.min(window.innerWidth - w - 6, x + 12)) + 'px';
    tip.style.top = (y + 16 + h > window.innerHeight ? y - h - 10 : y + 16) + 'px';
  };
  const show = el => { tip.hidden = !el; if (el) tip.textContent = el.dataset.tip; };
  document.addEventListener('mouseover', e => show(e.target.closest('[data-tip]')));
  document.addEventListener('mousemove', e => { if (!tip.hidden) place(e.clientX, e.clientY); });
  document.addEventListener('mouseleave', () => show(null));
  document.addEventListener('focusin', e => {
    const el = e.target.matches(':focus-visible') && e.target.closest('[data-tip]');
    show(el || null);
    if (el) { const b = el.getBoundingClientRect(); place(b.left, b.bottom - 10); }
  });
  document.addEventListener('scroll', () => show(null), { passive: true, capture: true });

  document.addEventListener('keydown', e => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && e.target.type !== 'checkbox';
    if (e.key === 'Escape') {
      if (S.filter || S.topic || S.newOnly || S.searching) clearFilters();
      if (typing) e.target.blur();
      return;
    }
    if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === 's') { e.preventDefault(); scan(); }
    else if (VIEWS[k - 1]) setView(VIEWS[k - 1]);
    else if (k === '/') { e.preventDefault(); showSearch(true, true); }
    else if (k === 'n') { if (!$('#newBtn').disabled) $('#newBtn').click(); }
    else if (k === 'j' || k === 'k') { e.preventDefault(); moveFocus(k === 'j' ? 1 : -1); }
    else if (k === 'o') { const a = document.activeElement.closest('.art'); if (a) openArticle(a.dataset.url, e.shiftKey); }
  });

  let w = document.body.clientWidth;
  new ResizeObserver(() => { if (document.body.clientWidth !== w) { w = document.body.clientWidth; drawFlow(); } }).observe(document.body);

  // The side panel and the full-size tab share storage: pick up what the other one saved.
  chrome.storage.onChanged.addListener(async (ch, area) => {
    if (area === 'session') { waitingChanged(ch); return; }
    if (area !== 'local') return;
    if (ch.writer) S.writer = ch.writer.newValue;
    if (ch.tones && S.writer !== ME) { mergeTones(ch.tones.newValue); drawVerdicts(); }
    if (S.writer === ME || S.scanning || Object.keys(ch).every(k => /^(?:view|writer|tones)$/.test(k))) return;
    const keep = S.view, on = S.settings.model;
    await load();
    S.view = keep;
    renderHoldings(); render();
    if (S.settings.model !== on) { J.can = ''; modelCheck(); } else judgeSoon();
  });

  // keeps "Updated 5m ago" honest and runs the optional timer
  setInterval(() => { if (!S.scanning && S.analysis && !document.querySelector('#main button:focus, #main input:focus')) { setStatus(updated()); render(); } autoTick(); checkForUpdate(); judgeSoon(); }, 60000);
}

function toggleArticle(el) {
  const url = el.dataset.url;
  if (S.expanded.has(url)) S.expanded.delete(url); else S.expanded.add(url);
  const a = S.view === 'site' ? siteStory(url) : S.analysis && S.analysis.articles.find(x => x.url === url);
  if (!a) return;
  const had = el === document.activeElement;
  el.outerHTML = card(a);
  if (had) findArt(url).focus({ preventScroll: true });
}

async function init() {
  for (const el of document.querySelectorAll('[data-ico]')) el.innerHTML = ico(el.dataset.ico);
  await load();
  bind();
  renderHoldings();
  renderSettings();
  S.animate = true;
  updateScanBtn();
  setStatus(updated());
  render();
  lookAtTab();
  checkForUpdate();
  modelCheck();
}
document.addEventListener('DOMContentLoaded', init); // after sites.js has loaded too
