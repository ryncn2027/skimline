'use strict';
/* global TRSentiment, TRInsights, TRAnalyze, TRCharts, chrome */
// The panel: Portfolio and Market live here, "Any site" lives in sites.js. Both files share one scope.

const DEFAULTS = {
  window: 'all',
  autoScan: 0,
  vault: '',
  folder: 'News Skimmer',
  maxArticles: 50,
  perTicker: 6,
  concurrency: 6,
  readBodies: true,
  includePage: true,
  tickerNews: true,
  tickerTemplate: 'https://www.tipranks.com/stocks/{ticker}/stock-news',
  marketSources: ['https://www.tipranks.com/news'],
  siteMax: 15,
  autoArticle: true,
  readBehind: {},   // site -> true/false, when you changed the default for it
};
const VIEWS = ['portfolio', 'market', 'site'];
const WINDOWS = { '24h': 24 * 3600e3, '3d': 72 * 3600e3, '7d': 168 * 3600e3, all: 0 };
const WINDOW_NAMES = { '24h': 'the last 24 hours', '3d': 'the last 3 days', '7d': 'the last 7 days', all: '' };
const RESULTS_V = 2;            // bump when saved results change shape
const CACHE_TTL_MS = 12 * 3600 * 1000;
const CACHE_MAX = 400;
const SEEN_MAX = 3000;
const SEEN_TTL_MS = 45 * 24 * 3600 * 1000;
const HISTORY_MAX = 40;
const HISTORY_GAP_MS = 10 * 60000;
// TipRanks pauses accounts that open one kind of page more than 80 times in 24 hours
// (tipranks.com/legal/block). Stop well before that, so your own clicks fit in as well.
const DAILY = 60;
const DAY_MS = 24 * 3600e3;
const TR_HOME = 'https://www.tipranks.com/';
const TR_NEWS = 'https://www.tipranks.com/news';
const ME = Math.random().toString(36).slice(2); // tells our own storage writes from another open panel's
const isTR = u => /^https:\/\/www\.tipranks\.com\//.test(u || '');

const $ = (s, el = document) => el.querySelector(s);
const { esc, ico } = TRCharts;
const uniq = a => [...new Set(a.filter(Boolean))];
const { signed, pct } = TRAnalyze;
const { ago, shortTitle } = TRInsights;
const plural = (n, one, many) => `${n} ${n === 1 ? one : many || one + 's'}`;

const S = {
  view: 'portfolio',
  settings: { ...DEFAULTS },
  holdings: [],
  results: { portfolio: null, market: null },
  cache: {},
  seen: {},       // url -> when we first saw it, for the "new" tags
  history: [],    // one compact snapshot per finished scan, for "what changed"
  filter: '',
  topic: '',
  newOnly: false,
  searching: false,
  sites: {},      // site -> its last skim
  reads: { article: [], list: [] }, // when each TipRanks page was read, for the daily stop
  expanded: new Set(),
  open: { neutral: false, table: false },
  editing: false,
  scanning: false,
  run: null,
  port: null,
  finishRead: null,
  renderTimer: 0,
  analysis: null,
  lastAuto: Date.now(),
  writer: ME,
};

// ---------------------------------------------------------------- storage

async function load() {
  const st = await chrome.storage.local.get(['settings', 'holdings', 'results', 'view', 'artCache', 'seen', 'history', 'sites', 'reads', 'memory']);
  S.settings = { ...DEFAULTS, ...(st.settings || {}) };
  delete S.settings.theme; // versions before 3.0 had themes
  if (!st.memory) { // first start of 3.1 or later: brand new, or an update that keeps its notes folder
    if ((st.holdings || st.results) && !(st.settings && st.settings.folder != null)) S.settings.folder = 'Projects/TipRanks News Skimmer/Briefings';
    store({ memory: 1, settings: S.settings });
  }
  if (!(S.settings.window in WINDOWS)) S.settings.window = 'all';
  S.holdings = st.holdings || [];
  S.results = { portfolio: null, market: null };
  for (const k of ['portfolio', 'market']) {
    const r = (st.results || {})[k];
    if (r && r.v === RESULTS_V) S.results[k] = { ...r, partial: false }; // partial: panel closed mid-scan
  }
  S.view = VIEWS.includes(st.view) ? st.view : 'portfolio';
  S.sites = st.sites || {};
  S.cache = pruneCache(st.artCache || {});
  S.seen = st.seen || {};
  S.reads = st.reads || { article: Object.values(S.cache).map(v => v.t), list: [] };
  S.history = st.history || [];
}
const store = o => chrome.storage.local.set({ ...o, writer: ME });
const saveSettings = () => store({ settings: S.settings });
const saveHoldings = () => store({ holdings: S.holdings });
const saveResults = () => store({ results: S.results });
const saveCache = () => { S.cache = pruneCache(S.cache); return store({ artCache: S.cache }); };
function saveMemory() {
  const now = Date.now();
  S.seen = Object.fromEntries(Object.entries(S.seen).filter(([, t]) => now - t < SEEN_TTL_MS).sort((a, b) => b[1] - a[1]).slice(0, SEEN_MAX));
  S.history = S.history.slice(-HISTORY_MAX);
  return store({ seen: S.seen, history: S.history });
}

function readsLeft(kind) {
  S.reads[kind] = S.reads[kind].filter(t => Date.now() - t < DAY_MS);
  return Math.max(0, DAILY - S.reads[kind].length);
}
const countReads = (kind, n) => { for (let i = 0; i < n; i++) S.reads[kind].push(Date.now()); return store({ reads: S.reads }); };

function pruneCache(c) {
  const now = Date.now();
  const entries = Object.entries(c).filter(([, v]) => v && now - v.t < CACHE_TTL_MS).sort((a, b) => b[1].t - a[1].t).slice(0, CACHE_MAX);
  return Object.fromEntries(entries);
}
function cacheGet(url) {
  const v = S.cache[url];
  return v && Date.now() - v.t < CACHE_TTL_MS ? v.d : null;
}

// ---------------------------------------------------------------- TipRanks tab

async function findTipRanksTab() {
  const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (active && isTR(active.url)) return active;
  const tabs = await chrome.tabs.query({ url: 'https://www.tipranks.com/*' });
  if (!tabs.length) return null;
  const win = active ? active.windowId : null;
  tabs.sort((a, b) => (b.windowId === win) - (a.windowId === win) || (b.lastAccessed || 0) - (a.lastAccessed || 0));
  return tabs[0];
}

async function ensureContent(tabId) {
  try {
    const r = await chrome.tabs.sendMessage(tabId, { type: 'ping' });
    if (r && r.ok) return;
  } catch { /* not injected yet */ }
  await chrome.scripting.executeScript({ target: { tabId }, files: ['lib/site.js', 'content.js'] });
}

const openArticle = (url, background) => (S.view === 'site' ? openOnSite(url, background) : openInTipRanks(url, background));

async function openInTipRanks(url, background) {
  if (background) return chrome.tabs.create({ url, active: false });
  const tab = await findTipRanksTab();
  if (tab) return chrome.tabs.update(tab.id, { url, active: true });
  const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
  return active ? chrome.tabs.update(active.id, { url }) : chrome.tabs.create({ url });
}

function friendlyError(e) {
  const m = String(e && e.message || e);
  if (/Receiving end does not exist|Could not establish connection|message port closed/i.test(m)) return 'Could not reach the TipRanks tab. Reload it and scan again.';
  if (/Cannot access|permission/i.test(m)) return 'Chrome blocked access to that tab. Make sure it is on www.tipranks.com.';
  return m;
}

// ---------------------------------------------------------------- scanning

function buildArticle(stub, read, error) {
  let title = (stub.title && stub.title.length >= 15 ? stub.title : (read && read.title) || stub.title) || '(untitled)';
  if (read && read.title && read.title.length >= 15 && title.endsWith(read.title)) title = read.title; // "Market NewsNvidia Jumps"
  const teaser = stub.teaser || (read && read.description) || '';
  const sc = TRSentiment.scoreArticle({ title, teaser, body: read ? read.body : '' });
  const via = stub.via || [];
  let focus = uniq([...via, ...(stub.tickers || []), ...(read ? read.titleTickers || [] : [])]);
  const all = uniq([...focus, ...(read ? read.tickers || [] : [])]);
  if (!focus.length && all.length) focus = [all[0]];
  const art = {
    url: stub.url, title, teaser,
    ts: bestTime(stub.date, read && read.date),
    topic: '', isNew: false,
    src: stub.src, via, focus, mentions: all.filter(t => !focus.includes(t)),
    score: sc.score, label: sc.label, pos: sc.pos, neg: sc.neg, signals: sc.signals,
    move: sc.move, upside: sc.upside, gist: sc.gist, keyPoints: sc.keyPoints,
    read: !!read, readError: error || null,
  };
  art.topic = TRInsights.topicOf(art);
  return art;
}

// The article's own full timestamp beats the listing's rounded "3h ago".
function bestTime(listed, own) {
  const exact = /T\d{2}:\d{2}/.test(own || '') ? TRInsights.parseWhen(own) : null;
  return exact || TRInsights.parseWhen(listed) || TRInsights.parseWhen(own);
}

// Puts the most useful stubs first, then caps the list.
function pickStubs(stubs, max, view) {
  const hset = new Set(S.holdings);
  const portfolio = view === 'portfolio' && hset.size > 0;
  const page = [], unknown = [], groups = new Map();
  for (const s of stubs) {
    if (s.via && s.via.length) {
      const k = s.via[0];
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(s);
    } else if (!portfolio) page.push(s);
    else if (s.tickers.some(t => hset.has(t))) page.push(s);
    else if (!s.tickers.length) unknown.push(s); // may still mention a holding in the body
  }
  const out = [...page];
  const queues = [...groups.values()];
  while (out.length < max && queues.some(q => q.length)) for (const q of queues) if (q.length) out.push(q.shift());
  out.push(...unknown);
  return out.slice(0, max);
}

async function collect(tabId, opts) {
  const st = S.settings;
  const left = readsLeft('list'), want = opts.tickers.length + opts.sources.length;
  opts = { ...opts, sources: opts.sources.slice(0, left) };
  opts.tickers = opts.tickers.slice(0, left - opts.sources.length);
  const asked = opts.tickers.length + opts.sources.length;
  if (S.run) S.run.skippedLists = want - asked;
  if (asked) countReads('list', asked);
  const res = await chrome.tabs.sendMessage(tabId, {
    type: 'collect', template: st.tickerTemplate, perTickerLimit: st.perTicker, concurrency: st.concurrency, ...opts,
  });
  if (!res) throw new Error('No answer from the TipRanks tab. Reload it and scan again.');
  if (res.error) throw new Error(res.error);
  return res;
}

async function scan(auto) {
  if (S.scanning) return auto === true ? undefined : stopScan();
  setNotice('');
  if (S.view === 'site') return skimSite();
  const view = S.view;
  const st = S.settings;
  const tab = await findTipRanksTab();
  if (!tab) {
    if (auto !== true) setNotice('Open www.tipranks.com in this window first. For your portfolio you need to be signed in.');
    return;
  }

  S.scanning = true; S.lastAuto = Date.now(); updateScanBtn(); setProgress(0.05); setStatus('Collecting headlines\u2026');
  const t0 = performance.now();
  const run = { view, stubs: new Map(), articles: new Map(), errors: [], page: null, startedAt: Date.now(), base: null };
  S.run = run;
  try {
    await ensureContent(tab.id);
    const isPf = view === 'portfolio';
    const res = await collect(tab.id, {
      includePage: st.includePage,
      sources: isPf ? [] : st.marketSources,
      tickers: isPf && st.tickerNews ? S.holdings : [],
    });
    if (S.run !== run) return; // stopped while collecting

    if (isPf && !S.holdings.length && res.pageHoldings.length && /portfolio/i.test(res.page.url)) {
      setHoldings(res.pageHoldings);
      if (st.tickerNews) {
        setStatus(`Found ${plural(S.holdings.length, 'holding')}. Collecting their news\u2026`);
        const more = await collect(tab.id, { includePage: false, sources: [], tickers: S.holdings });
        if (S.run !== run) return;
        const have = new Set(res.stubs.map(s => s.url));
        res.stubs.push(...more.stubs.filter(s => !have.has(s.url)));
        res.errors.push(...more.errors);
      }
    }

    const stubs = pickStubs(res.stubs, st.maxArticles, view);
    run.errors = res.errors; run.page = res.page;
    run.base = TRInsights.baseline(S.history, view, run.startedAt);
    for (const s of stubs) {
      if (!S.seen[s.url]) S.seen[s.url] = run.startedAt;
      run.stubs.set(s.url, s);
      put(run, s, cacheGet(s.url));
    }
    commit(run, true);
    setProgress(0.15);

    const unreadYet = st.readBodies ? stubs.filter(s => !cacheGet(s.url)).map(s => s.url) : [];
    const need = unreadYet.slice(0, readsLeft('article')), skipped = unreadYet.length - need.length;
    if (need.length) {
      setStatus(`${plural(stubs.length, 'headline')}. Reading ${plural(need.length, 'article')}\u2026`);
      await readBodies(tab.id, need, run);
    }
    if (S.run !== run) return; // stopped while reading

    const secs = ((performance.now() - t0) / 1000).toFixed(1);
    const r = S.results[view];
    r.partial = false; r.ms = Math.round(performance.now() - t0);
    remember(view, r);
    const A = analyzed(r, 'all', view);
    const unread = r.articles.filter(a => a.readError).length;
    const blocked = r.articles.filter(a => /bot check|rate limited/.test(a.readError || '')).length +
      (r.errors || []).filter(e => /bot check|rate limited/.test(e)).length;
    setStatus(updated(r));
    if (blocked) setNotice(`TipRanks' bot check blocked ${plural(blocked, 'background read')}. Reload the TipRanks tab, lower "Articles read at once" in Settings, and scan again.`);
    else if (!stubs.length) setNotice(isPf
      ? 'No articles found. Open your TipRanks portfolio news (or add holdings) and scan again.'
      : 'No articles found on this page or the news sources. Try the TipRanks news page.');
    else if (skipped || run.skippedLists) setNotice(`Daily stop: TipRanks can pause accounts that open too many pages, so News Skimmer reads at most ${DAILY} articles and ${DAILY} news pages in 24 hours. ${skipped ? `${plural(skipped, 'story', 'stories')} here ${skipped === 1 ? 'shows' : 'show'} the headline and preview only.` : 'Some holdings were not checked for new stories.'}`);
    if (stubs.length && !blocked) setStatus(`${plural(A.kpis.articles, 'article')} in ${secs}s` +
      (need.length ? ` \u00b7 ${need.length - unread} read now, ${stubs.length - unreadYet.length} from cache` : st.readBodies ? ' \u00b7 all from cache' : '') +
      (unread ? ` \u00b7 ${unread} could not be read` : '') +
      (!st.readBodies ? ' \u00b7 headlines only' : ''));
    if (view === S.view) { S.animate = true; render(); }
    saveResults(); saveCache(); saveMemory();
  } catch (e) {
    if (S.run === run) { setStatus(''); setNotice(friendlyError(e)); }
  } finally {
    if (S.run === run || !S.run) { S.run = null; S.scanning = false; S.port = null; S.finishRead = null; updateScanBtn(); setProgress(0); }
  }
}

function put(run, stub, data, error) {
  const a = buildArticle(stub, data || null, error);
  a.isNew = !!(run.base && S.seen[stub.url] > run.base.t);
  run.articles.set(stub.url, a);
}

const holdingsKey = () => S.holdings.slice().sort().join(',');
const analyzed = (r, win, view) => TRAnalyze.analyze(r.articles, {
  mode: view || S.view, holdings: S.holdings, since: WINDOWS[win] ? Date.now() - WINDOWS[win] : 0,
});

// Keeps a small snapshot of each finished scan so the next one can say what moved.
function remember(view, r) {
  if (!r.articles.length) return;
  const last = S.history.filter(h => h.key === view).pop();
  const hk = view === 'portfolio' ? holdingsKey() : '';
  if (last && last.hk === hk && Date.now() - last.t < HISTORY_GAP_MS) return;
  const snap = { key: view, hk, t: Date.now(), win: {} };
  for (const w of Object.keys(WINDOWS)) {
    const A = analyzed(r, w, view);
    snap.win[w] = { net: A.kpis.total ? A.kpis.net : null, tk: Object.fromEntries(A.withNews.slice(0, 40).map(x => [x.ticker, x.net])) };
  }
  S.history.push(snap);
}

function readBodies(tabId, urls, run) {
  return new Promise(resolve => {
    let got = 0, done = false;
    const port = chrome.tabs.connect(tabId, { name: 'tr-read' });
    S.port = port;
    const finish = () => {
      if (done) return;
      done = true;
      try { port.disconnect(); } catch { /* already closed */ }
      resolve();
    };
    S.finishRead = finish;
    port.onMessage.addListener(msg => {
      if (S.run !== run) return finish();
      if (msg.type === 'article') {
        got++;
        countReads('article', 1);
        if (msg.data) S.cache[msg.url] = { t: Date.now(), d: msg.data };
        const stub = run.stubs.get(msg.url);
        if (stub) put(run, stub, msg.data, msg.error);
        setProgress(0.15 + 0.85 * (got / urls.length));
        setStatus(`Reading articles ${got}/${urls.length}\u2026`);
        commit(run);
      } else if (msg.type === 'done') finish();
    });
    port.onDisconnect.addListener(() => {
      if (!done && got < urls.length) run.errors.push('The TipRanks tab closed or navigated before every article was read.');
      finish();
    });
    port.postMessage({ type: 'read', urls, concurrency: S.settings.concurrency });
  });
}

function stopScan() {
  const run = S.run;
  S.run = null;
  if (S.finishRead) S.finishRead();
  S.scanning = false; updateScanBtn(); setProgress(0);
  setStatus('Stopped. Results so far are kept.');
  if (run && run.stop) { run.stop(); return; }
  const r = run && S.results[run.view];
  if (r) { r.partial = false; saveResults(); if (run.view === S.view) render(); }
}

function commit(run, now) {
  S.results[run.view] = {
    v: RESULTS_V, articles: [...run.articles.values()], scannedAt: Date.now(), errors: run.errors, page: run.page, base: run.base, partial: true,
  };
  if (run.view !== S.view) return;
  if (now) { render(); return; }
  if (!S.renderTimer) S.renderTimer = setTimeout(() => { S.renderTimer = 0; render(); }, 120);
}

// Optional: rescan on a timer, but only while the panel is visible and TipRanks is open.
function autoTick() {
  const every = S.settings.autoScan * 60000;
  if (!every || S.scanning || S.view === 'site' || document.visibilityState !== 'visible') return;
  const r = S.results[S.view];
  if (Date.now() - Math.max(S.lastAuto, r ? r.scannedAt : 0) >= every) scan(true);
}

// ---------------------------------------------------------------- holdings

function parseTickers(text) {
  return uniq((String(text).toUpperCase().match(/[A-Z][A-Z0-9]{0,5}(?:[.:\-][A-Z0-9]{1,6})?/g) || []));
}
function setHoldings(list) {
  S.holdings = uniq(list.map(t => t.toUpperCase()));
  saveHoldings();
  renderHoldings();
  render();
}
async function detectHoldings() {
  const tab = await findTipRanksTab();
  setNotice('');
  if (!tab) { setNotice('Open your TipRanks portfolio page first.'); return; }
  try {
    await ensureContent(tab.id);
    const r = await chrome.tabs.sendMessage(tab.id, { type: 'holdings' });
    const found = (r && r.holdings) || [];
    if (!found.length) { setNotice('No holdings found on this page. Open your TipRanks portfolio holdings page, or type tickers.'); return; }
    const before = S.holdings.length;
    setHoldings([...S.holdings, ...found]);
    setStatus(`Found ${found.length} ticker${found.length === 1 ? '' : 's'} on the page (${S.holdings.length - before} new). Remove any that are not holdings.`);
  } catch (e) { setNotice(friendlyError(e)); }
}

// ---------------------------------------------------------------- rendering helpers

function setStatus(t) { $('#status').textContent = t || ''; }
function setNotice(t) { const n = $('#notice'); n.textContent = t || ''; n.hidden = !t; }
function setProgress(f) { $('#progressBar').style.width = f ? `calc((100% - 28px) * ${f.toFixed(3)})` : '0'; }
function updateScanBtn() {
  const b = $('#scanBtn');
  b.classList.toggle('busy', S.scanning);
  b.title = S.scanning ? 'Stop (S)' : S.view === 'site' ? 'Skim this site (S)' : 'Scan (S)';
  b.setAttribute('aria-label', S.scanning ? 'Stop' : 'Scan');
}
const updated = r => (r && r.scannedAt ? `Updated ${ago(r.scannedAt)}` : '');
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

// The earlier scan we compare with, for the time window on screen. Null when not comparable.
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
    ${TRCharts.toneGauge(r.net, { size: 136, caption: plural(r.n, 'story', 'stories') })}</button>`;
}

function moodHtml(A) {
  const k = A.kpis;
  return `<section class="card pad mood">${title('News mood', capFirst(k.tone))}
    <div data-tip="Average tone of every story\n\u2212100 all negative, +100 all positive">${TRCharts.toneGauge(k.net, { caption: 'net tone' })}</div>
    <div class="mix"><span><b class="up">${k.pos}</b>Positive</span><span><b>${k.neu}</b>Neutral</span><span><b class="down">${k.neg}</b>Negative</span></div></section>`;
}

function briefHtml(A, r) {
  const k = A.kpis;
  const tickers = new Set([...A.withNews.map(x => x.ticker), ...S.holdings]);
  const cmp = compareWith(r);
  let since = '';
  if (cmp) {
    const bits = [`${plural(k.fresh, 'new story', 'new stories')}`];
    if (cmp.net != null && cmp.net !== k.net) bits.push(`tone ${delta(k.net - cmp.net)}`);
    for (const c of TRInsights.changes(A.byTicker, cmp).slice(0, 3)) bits.push(`${tkBtn(c.ticker)} ${delta(c.d)}`);
    since = `<div class="since"><span class="muted">Since ${ago(cmp.t)}</span>${bits.map(b => `<span>${b}</span>`).join('')}</div>`;
  } else if (!r.partial && !S.history.some(h => h.key === S.view && r.scannedAt - h.t > HISTORY_GAP_MS)) {
    since = '<div class="since muted">First scan. Later ones will show what is new and which way the tone moved.</div>';
  }
  const meta = [
    k.articles > k.total ? `${plural(k.articles - k.total, 'repeat')} merged` : '',
    A.undatedHidden ? `${A.undatedHidden} without a date hidden` : '',
  ].filter(Boolean).join(' \u00b7 ');
  return `<section class="card pad brief">${title('In short', meta)}<p>${linkTickers(A.summary.replace(/ \(net [^)]*\)/, ''), tickers)}</p>${since}${exportBtns}</section>`;
}

function readFirstHtml(A) {
  if (!A.readFirst.length) return '';
  return `<section class="card pad first">${title('Read first', 'The strongest recent stories')}<ol class="rows">${A.readFirst.map((a, i) => `<li data-jump="${esc(a.url)}" tabindex="0" role="button">
    <span class="tile-ico">${i + 1}</span><div class="who"><div class="meta">${toneBadge(a.label)}${a.relFocus.slice(0, 2).map(tkBtn).join('')}${a.isNew ? '<span class="badge new">New</span>' : ''}${a.ts ? `<span class="when">${ago(a.ts)}</span>` : ''}</div>
    <div class="t">${esc(shortTitle(a.title))}</div></div></li>`).join('')}</ol></section>`;
}

const meter = (l, v) => `<span class="meter ${l}"><i style="width:${Math.max(3, Math.min(100, Math.round(v)))}%"></i></span>`;

function listCard(cls, name, sub, items, empty) {
  return `<section class="card pad ${cls}">${title(name, sub)}${items.length ? `<ul class="rank-list">${items.join('')}</ul>` : `<div class="none">${empty}</div>`}</section>`;
}

function forAgainstHtml(A) {
  const item = sign => r => {
    const terms = (sign > 0 ? r.posTerms : r.negTerms).slice(0, 3);
    return `<li>${tkBtn(r.ticker)}<span class="num ${sign > 0 ? 'up' : 'down'}">${signed(r.net)}</span>${meter(sign > 0 ? 'pos' : 'neg', Math.abs(r.net))}
      <span class="why-line">${terms.length ? esc(capFirst(terms.join(', '))) : `${sign > 0 ? r.pos : r.neg} of ${plural(r.n, 'story', 'stories')}`}</span></li>`;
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
    ${listCard('mv', 'Rising', 'Up in the news', M.rising.slice(0, 5).map(item('up', r => (r.move > 0 ? pct(r.move) : signed(r.net)), r => r.riseA || r.best)), 'No rising stocks in this scan.')}
    ${listCard('mv', 'Falling', 'Down in the news', M.falling.slice(0, 5).map(item('down', r => (r.move < 0 ? pct(r.move) : signed(r.net)), r => r.fallA || r.worst)), 'No falling stocks in this scan.')}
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
  if (box && S.analysis) box.innerHTML = TRCharts.flow(S.analysis.flow, box.clientWidth, 180);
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
      <td>${r.n ? TRCharts.scorebar(r.net) : '<span class="dim">No news</span>'}</td>
      <td class="r" data-tip="${r.pos} positive\n${r.neg} negative\n${r.neu} neutral">${r.n || ''}</td>
      <td class="p2"${r.n ? ` data-tip="Oldest to newest\n${r.strip.slice(-6).map(x => esc(`${signed(x.s)}  ${shortTitle(x.t).slice(0, 58)}${shortTitle(x.t).length > 58 ? '\u2026' : ''}`)).join('\n')}"` : ''}>${r.n ? TRCharts.strip(r.strip, { slots, h: 26 }) : ''}</td>
      <td class="sig" data-tip="Stories with\n\u2191 rising-price language\n\u2193 falling-price language\n\u2605 potential: upgrades, beats, upside\n% is the biggest move quoted">${r.n ? moves(r) : ''}</td>
      <td class="drv p2">${esc([...r.posTerms.slice(0, 2).map(t => '+ ' + t), ...r.negTerms.slice(0, 2).map(t => '\u2212 ' + t)].join('   '))}</td></tr>`;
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
      : `<div class="kp-empty">${a.read ? 'No strong statements in the article.' : a.readError ? 'Could not read the article: ' + esc(a.readError) : 'Not read yet (headlines only).'}</div>`;
    if (a.dupes.length) more += `<div class="dupes">Same story: ${a.dupes.map(d => `<button class="link" data-open="${esc(d.url)}">${esc(shortTitle(d.title))}</button>`).join('')}</div>`;
  }
  const pend = a.read ? '' : `<span class="badge pending" data-tip="${a.readError ? 'Could not read the article: ' + esc(a.readError) : 'Scored from the headline and preview only'}">${a.readError ? 'unread' : 'headline'}</span>`;
  const why = a.pos.length || a.neg.length
    ? `<div class="why">${a.pos.slice(0, 3).map(t => `<span>+ ${esc(t)}</span>`).join('')}${a.neg.slice(0, 3).map(t => `<span>\u2212 ${esc(t)}</span>`).join('')}</div>` : '';
  return `<article class="art ${a.label}${open ? ' open-kp' : ''}" data-url="${esc(a.url)}" tabindex="0" aria-expanded="${open}">
    <div class="meta"><span class="badge ${a.label}" data-tip="Tone, \u2212100 to +100">${signed(Math.round(a.score * 100))}</span>${a.focus.slice(0, 3).map(tkBtn).join('')}${a.isNew ? '<span class="badge new">New</span>' : ''}${pend}<span class="when">${[a.dupes.length ? `${a.dupes.length + 1} versions` : '', a.ts ? ago(a.ts) : ''].filter(Boolean).join(' \u00b7 ')}</span>${openBtn(a.url)}</div>
    <h3 class="art-title">${esc(shortTitle(a.title))}</h3>
    ${a.gist && !open ? `<p class="gist">${esc(a.gist)}</p>` : ''}${why}${more}
  </article>`;
}
const openBtn = url => `<button class="open" data-open="${esc(url)}" title="Open the article (O). Ctrl or \u2318 click for a background tab" aria-label="Open article">${ico('out')}</button>`;

function articlesHtml(A) {
  const arts = A.articles.filter(articleMatches);
  const pos = arts.filter(a => a.label === 'pos').sort((a, b) => b.score - a.score);
  const neg = arts.filter(a => a.label === 'neg').sort((a, b) => a.score - b.score);
  const neu = arts.filter(a => a.label === 'neu');
  const on = [S.filter.trim() && `\u201c${esc(S.filter.trim())}\u201d`, S.topic && esc(S.topic), S.newOnly && 'new only'].filter(Boolean).join(' + ');
  const note = on ? `<div class="filter-note"><span>${arts.length} of ${A.articles.length} stories: ${on}</span><button class="link" data-act="clear-filter">Show all</button></div>` : '';
  const col = (l, name, list) => `<div class="col ${l}"><h2 class="sec">${name}<span>${list.length}</span></h2>${list.map(card).join('') || `<div class="none">No ${l === 'pos' ? 'positive' : 'negative'} stories${on ? ' match' : ''}.</div>`}</div>`;
  return `<section class="stories" id="stories">${note}<div class="cols">${col('pos', 'Positive stories', pos)}${col('neg', 'Negative stories', neg)}</div>
    ${neu.length ? `<details class="fold" data-fold="neutral"${S.open.neutral || on ? ' open' : ''}><summary>Neutral stories (${neu.length})</summary><div class="neutral-list">${neu.map(card).join('')}</div></details>` : ''}</section>`;
}

function errorsHtml(r) {
  if (!r.errors || !r.errors.length) return '';
  return `<details class="section-note"><summary>${plural(r.errors.length, 'source')} could not be read</summary><ul>${r.errors.slice(0, 30).map(e => `<li>${esc(e)}</li>`).join('')}</ul>
    <p>If every source fails, TipRanks may have changed its page addresses. You can edit them in Settings.</p></details>`;
}

const emptyCard = (icon, head, body, btns) => `<section class="card empty-state"><span class="tile-ico on">${ico(icon)}</span><h2>${head}</h2>${body}${btns ? `<div class="btns">${btns}</div>` : ''}</section>`;

// The first thing a new person sees. The extension comes without a portfolio: everyone adds their own.
const welcomeHtml = () => emptyCard('case', 'What do you own?', `<p>Add your tickers once and News Skimmer remembers them, in this Chrome only. There is no account and no shared list.</p>
    <div class="hold-add"><input id="firstTk" class="search" type="text" placeholder="AAPL, MSFT, KO" aria-label="Your tickers" spellcheck="false" autocomplete="off"><button class="btn primary" data-act="first-tickers">Remember</button></div>`,
`<button class="btn" data-act="detect">Find them on my TipRanks page</button><button class="btn" data-act="to-site">Just skim news sites</button>`)
  .replace('</section>', '<p class="fine">Scanning reads TipRanks pages with your own login. TipRanks may pause accounts that use automated tools, so it stops at a daily limit.</p></section>');

function emptyHtml() {
  const pf = S.view === 'portfolio';
  if (pf && !S.holdings.length) return welcomeHtml();
  const steps = pf
    ? ['Open TipRanks in this window and sign in.', 'Press <b>Scan now</b>. Articles are read in the background, with no extra tabs.']
    : ['Press <b>Scan now</b>. It reads the TipRanks news page and the page you are on, with no extra tabs.', 'You get rising, falling and potential stocks, then positive and negative stories side by side.'];
  return emptyCard(pf ? 'case' : 'up', pf ? 'Skim your portfolio news' : 'Skim the market news', `<ol>${steps.map(x => `<li>${x}</li>`).join('')}</ol>`,
    `<button class="btn primary" data-act="scan">Scan now</button><button class="btn" data-act="open-tr" data-url="${pf ? TR_HOME : TR_NEWS}">${pf ? 'Open TipRanks' : 'Open TipRanks news'}</button>`);
}

function render() {
  const main = $('#main'), site = S.view === 'site';
  $('#holdingsBar').hidden = S.view !== 'portfolio' || (!S.holdings.length && !S.results.portfolio);
  $('#windows').hidden = $('#newBtn').hidden = site;
  $('#recent').hidden = !site;
  for (const b of document.querySelectorAll('[data-view]')) b.setAttribute('aria-selected', String(b.dataset.view === S.view));
  for (const b of document.querySelectorAll('[data-win]')) b.setAttribute('aria-pressed', String(b.dataset.win === S.settings.window));
  const focused = document.activeElement && document.activeElement.closest && document.activeElement.closest('.art');
  if (site) renderSite(main);
  else {
    $('#tools').hidden = false;
    renderDashboard(main);
  }
  if (S.animate) { S.animate = false; main.classList.remove('enter'); void main.offsetWidth; main.classList.add('enter'); setTimeout(() => main.classList.remove('enter'), 1200); }
  if (focused) { const again = findArt(focused.dataset.url); if (again) again.focus({ preventScroll: true }); }
}

function renderDashboard(main) {
  const r = S.results[S.view];
  if (!r) { S.analysis = null; main.innerHTML = emptyHtml(); updateNewBtn(0); return; }
  const A = analyzed(r, S.settings.window);
  S.analysis = A;
  updateNewBtn(A.kpis.fresh);
  if (!A.kpis.total && r.articles.length && S.settings.window !== 'all') {
    main.innerHTML = emptyCard('clock', `Nothing from ${WINDOW_NAMES[S.settings.window]}`,
      `<p>${A.undatedHidden ? `${plural(A.undatedHidden, 'story', 'stories')} had no date and ${A.undatedHidden === 1 ? 'is' : 'are'} hidden.` : 'The last scan only found older stories.'}</p>`, '<button class="btn primary" data-act="all-time">Show all stories</button>') + errorsHtml(r);
    return;
  }
  main.innerHTML = `${statsHtml(A)}${errorsHtml(r)}<div class="bento">${[heroHtml(A), moodHtml(A), briefHtml(A, r), readFirstHtml(A), S.view === 'portfolio' ? forAgainstHtml(A) : moversHtml(A),
    barsHtml(A), topicsHtml(A.topics), flowHtml(A)].join('')}</div>${articlesHtml(A)}${tableHtml(A)}`;
  drawFlow();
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
  const n = S.holdings.length;
  $('#holdingsSum').innerHTML = n ? `<b>${plural(n, 'holding')}</b> ${esc(S.holdings.slice(0, 8).join('  '))}${n > 8 ? ` +${n - 8}` : ''}` : '<b>No holdings yet</b> Scan your portfolio page or add tickers';
  $('#holdingsEdit').hidden = !S.editing;
  $('#holdingsBtn').setAttribute('aria-expanded', String(S.editing));
  $('#holdingsBtn .edit').textContent = S.editing ? 'Done' : 'Edit';
  $('#chips').innerHTML = n
    ? S.holdings.map(t => `<span class="chip">${esc(t)}<button data-rm="${esc(t)}" aria-label="Remove ${esc(t)}">\u00d7</button></span>`).join('') + '<button class="link" data-act="clear-holdings">Remove all</button>'
    : '<span class="muted">Without holdings, Scan reads every article on the page you are viewing.</span>';
}

function renderSettings() {
  const st = S.settings;
  $('#setMax').value = st.maxArticles;
  $('#setPerTicker').value = st.perTicker;
  $('#setConc').value = st.concurrency;
  $('#setAuto').value = String(st.autoScan);
  $('#setIncludePage').checked = st.includePage;
  $('#setTickerNews').checked = st.tickerNews;
  $('#fastToggle').checked = !st.readBodies;
  $('#setVault').value = st.vault;
  $('#setFolder').value = st.folder;
  $('#setTemplate').value = st.tickerTemplate;
  $('#setSources').value = st.marketSources.join('\n');
  $('#setSiteMax').value = st.siteMax;
  $('#setAutoArticle').checked = st.autoArticle;
  renderSiteSettings();
  $('#cacheInfo').textContent = `${plural(Object.keys(S.cache).length, 'article')} kept for 12 h. ${DAILY - readsLeft('article')} of ${DAILY} read from TipRanks in the last 24 h.`;
  $('#memInfo').textContent = `Remembers ${plural(S.holdings.length, 'holding')}, ${plural(Object.keys(S.seen).length, 'story', 'stories')} seen, ${plural(S.history.length, 'earlier scan')} and ${plural(Object.keys(S.sites).length, 'news site')}.`;
  $('#copyTk').disabled = !S.holdings.length;
}

function setView(v) {
  if (v === S.view) return;
  S.view = v; S.topic = ''; S.newOnly = false; S.animate = true;
  store({ view: v });
  setNotice('');
  if (!S.scanning) setStatus(v === 'site' ? '' : updated(S.results[v]));
  updateScanBtn();
  render();
  $('main').scrollTop = 0;
  if (v === 'site') lookAtTab();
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
  const note = S.view === 'site' ? siteNote(what) : S.analysis && S.analysis.kpis.total ? TRInsights.briefing(S.analysis, {}) : null;
  if (!note) { setStatus('Scan first, then save the briefing.'); return; }
  try { await navigator.clipboard.writeText(note.markdown); } catch { setNotice('Chrome would not let the panel copy. Click inside the panel and try again.'); return; }
  if (!toObsidian) { setStatus('Briefing copied as Markdown.'); return; }
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const url = TRInsights.obsidianUrl(note.file, S.settings);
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
  num('#setMax', 'maxArticles', 5, DAILY);
  num('#setPerTicker', 'perTicker', 1, 20);
  num('#setConc', 'concurrency', 1, 10);
  num('#setSiteMax', 'siteMax', 3, 40);
  bindSite();
  $('#fastToggle').addEventListener('change', e => { S.settings.readBodies = !e.target.checked; saveSettings(); });
  $('#setAuto').addEventListener('change', e => { S.settings.autoScan = Number(e.target.value) || 0; S.lastAuto = Date.now(); saveSettings(); });
  $('#setIncludePage').addEventListener('change', e => { S.settings.includePage = e.target.checked; saveSettings(); });
  $('#setTickerNews').addEventListener('change', e => { S.settings.tickerNews = e.target.checked; saveSettings(); });
  $('#setVault').addEventListener('change', e => { S.settings.vault = e.target.value.trim(); saveSettings(); });
  $('#setFolder').addEventListener('change', e => { S.settings.folder = e.target.value.trim(); saveSettings(); });
  $('#setTemplate').addEventListener('change', e => {
    const v = e.target.value.trim();
    if (isTR(v) && v.includes('{ticker}')) { S.settings.tickerTemplate = v; saveSettings(); setStatus('Saved.'); }
    else { e.target.value = S.settings.tickerTemplate; setStatus('The holding news address must be on www.tipranks.com and contain {ticker}.'); }
  });
  $('#setSources').addEventListener('change', e => {
    const list = e.target.value.split(/\s+/).map(s => s.trim()).filter(isTR);
    S.settings.marketSources = list.length ? list : DEFAULTS.marketSources;
    e.target.value = S.settings.marketSources.join('\n');
    saveSettings();
  });
  $('#clearCacheBtn').addEventListener('click', () => { S.cache = {}; saveCache(); renderSettings(); setStatus('Article cache cleared.'); });
  $('#resetBtn').addEventListener('click', () => {
    S.settings = { ...DEFAULTS, readBehind: S.settings.readBehind, vault: S.settings.vault, folder: S.settings.folder };
    saveSettings(); renderSettings(); render(); setStatus('Settings reset. Obsidian details kept.');
  });

  $('#copyTk').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(S.holdings.join(', ')); setStatus('Tickers copied. Paste them into Edit to add them again.'); } catch { setNotice('Chrome would not let the panel copy. Click inside the panel and try again.'); }
  });
  $('#forgetBtn').addEventListener('click', async e => {
    const b = e.currentTarget;
    if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'Press again to forget everything'; setTimeout(() => { delete b.dataset.sure; b.textContent = 'Forget everything'; }, 5000); return; }
    if (S.scanning) stopScan();
    const { origins = [] } = await chrome.permissions.getAll();
    const extra = origins.filter(o => !isTR(o));
    if (extra.length) await chrome.permissions.remove({ origins: extra }).catch(() => {});
    await chrome.storage.local.clear();
    location.reload();
  });

  $('#holdingsBtn').addEventListener('click', () => { S.editing = !S.editing; renderHoldings(); if (S.editing) $('#addTk').focus(); });
  const addFrom = el => {
    const add = parseTickers(el.value);
    if (add.length) setHoldings([...S.holdings, ...add]); else el.focus();
    el.value = '';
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
      else if (a === 'open-tr') openInTipRanks(act.dataset.url, false);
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
    else if (k === '1') setView('portfolio');
    else if (k === '2') setView('market');
    else if (k === '3') setView('site');
    else if (k === '/') { e.preventDefault(); showSearch(true, true); }
    else if (k === 'n') { if (!$('#newBtn').disabled) $('#newBtn').click(); }
    else if (k === 'j' || k === 'k') { e.preventDefault(); moveFocus(k === 'j' ? 1 : -1); }
    else if (k === 'o') { const a = document.activeElement.closest('.art'); if (a) openArticle(a.dataset.url, e.shiftKey); }
  });

  let w = document.body.clientWidth;
  new ResizeObserver(() => { if (document.body.clientWidth !== w) { w = document.body.clientWidth; drawFlow(); } }).observe(document.body);

  // The side panel and the full-size tab share storage: pick up what the other one saved.
  chrome.storage.onChanged.addListener(async ch => {
    if (ch.writer) S.writer = ch.writer.newValue;
    if (ch.reads && S.writer !== ME) S.reads = ch.reads.newValue || { article: [], list: [] };
    if (S.writer === ME || S.scanning || Object.keys(ch).every(k => k === 'reads' || k === 'writer')) return;
    const keep = S.view;
    await load();
    S.view = keep;
    renderHoldings(); render();
  });

  // keeps "scanned 5m ago" honest and runs the optional timer
  setInterval(() => { if (!S.scanning && S.view !== 'site' && S.results[S.view] && !document.querySelector('#main button:focus, .slot:focus')) { setStatus(updated(S.results[S.view])); render(); } autoTick(); checkForUpdate(); }, 60000);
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
  if (S.view !== 'site') setStatus(updated(S.results[S.view]));
  render();
  if (S.view === 'site') lookAtTab();
  checkForUpdate();
}
document.addEventListener('DOMContentLoaded', init); // after sites.js has loaded too
