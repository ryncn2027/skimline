'use strict';
/* global S, store, uniq, bestTime, holdingsKey, analyzed, WINDOWS, holdForModel, holdHeadlines, toneOf, modelOn, SKTickers, SKSentiment, SKInsights, SKSite */
// One memory for every site: each story you skim or open is scored once and kept for two weeks.
// Portfolio and Market are two ways of looking at it, so they work with whichever sites you use.

const POOL_MAX = 800;
const POOL_TTL_MS = 14 * 24 * 3600e3;
const HISTORY_MAX = 40;
const HISTORY_GAP_MS = 10 * 60000;

const mine = () => ({ holdings: S.holdings, names: S.names });

// Which companies a story is about (focus) and which it only brings up (mentions).
function companiesIn(a, body) {
  const head = SKTickers.find(a.title, mine()), intro = SKTickers.find(a.teaser, mine());
  const inBody = [...SKTickers.tally(body, mine())].filter(([, n]) => n >= 2).sort((x, y) => y[1] - x[1]);
  const focus = head.length ? head : intro.length ? intro.slice(0, 2) : inBody.filter(([, n]) => n >= 3).slice(0, 1).map(([t]) => t);
  return { focus, mentions: uniq([...intro, ...inBody.map(([t]) => t)]).filter(t => !focus.includes(t)).slice(0, 8) };
}

/**
 * Puts a story in the memory, or brings the one that is there up to date.
 * @param {object} a     a story made by storyFrom() in sites.js
 * @param {string} body  its text, if it could be read. Only used for scoring, never saved. If the
 *                       on-device model is on, the text waits in memory until it was judged.
 */
function keepStory(a, host, name, body) {
  const old = S.pool[a.url];
  if (old && old.read && !a.read) return; // a headline never replaces a story that was read in full
  const teaser = a.teaser || a.tldr;
  const sc = SKSentiment.scoreArticle({ title: a.title, teaser, body: body || '' });
  const s = { url: a.url, title: a.title, teaser, ts: a.ts, host, name, area: a.topic, read: a.read, locked: a.locked, readError: a.error || '',
    score: sc.score, label: sc.label, pos: sc.pos, neg: sc.neg, signals: sc.signals, move: sc.move, upside: sc.upside, gist: sc.gist, keyPoints: sc.keyPoints,
    ...companiesIn({ title: a.title, teaser }, body), first: old ? old.first : Date.now() };
  s.topic = SKInsights.topicOf(s);
  S.pool[a.url] = s;
  holdForModel(s, body || '');
}

// After you add a holding or a company name: look at the stories already here again.
function rematch() {
  for (const s of Object.values(S.pool)) {
    const was = [...s.focus, ...s.mentions], now = companiesIn(s, [s.gist, ...s.keyPoints].join(' '));
    s.focus = now.focus.length ? now.focus : s.focus;
    s.mentions = uniq([...now.mentions, ...was]).filter(t => !s.focus.includes(t)).slice(0, 8);
  }
  holdHeadlines();
}

function savePool() {
  const now = Date.now(), list = Object.values(S.pool).filter(s => now - s.first < POOL_TTL_MS).sort((a, b) => b.first - a.first || (b.ts || 0) - (a.ts || 0));
  S.pool = Object.fromEntries(list.slice(0, POOL_MAX).map(s => [s.url, s]));
  S.history = S.history.slice(-HISTORY_MAX);
  return store({ pool: S.pool, history: S.history, reads: S.reads });
}

const skims = () => Object.values(S.sites);
const lastSkim = () => Math.max(0, ...skims().map(d => d.at));
const isMarket = s => s.focus.length > 0 || /^(?:Markets|Business)$/.test(s.area);

// What a view shows: its stories, when they were skimmed, and the earlier skim to compare with.
function newsFor(view) {
  // Numbers from the two methods do not compare, so each is only compared with its own kind.
  const at = lastSkim(), base = SKInsights.baseline(S.history.filter(h => !!h.m === !!modelOn()), view, at);
  const articles = Object.values(S.pool).filter(s => view === 'portfolio' || isMarket(s)).map(s => ({ ...s, tone: toneOf(s), isNew: !!base && s.first > base.t }));
  return { articles, at, base, partial: S.scanning };
}

// Keeps a small snapshot after each skim, so a later one can say what moved.
function snapshot(view) {
  if (view === 'portfolio' && !S.holdings.length) return;
  const m = modelOn() ? 1 : 0, last = S.history.filter(h => h.key === view && (h.m || 0) === m).pop(), hk = view === 'portfolio' ? holdingsKey() : '';
  if (last && last.hk === hk && Date.now() - last.t < HISTORY_GAP_MS) return;
  const r = newsFor(view), snap = { key: view, hk, m, t: Date.now(), win: {} };
  if (!r.articles.length) return;
  for (const w of Object.keys(WINDOWS)) {
    const A = analyzed(r, w, view);
    snap.win[w] = { net: A.kpis.total ? A.kpis.net : null, tk: Object.fromEntries(A.withNews.slice(0, 40).map(x => [x.ticker, x.net])) };
  }
  S.history.push(snap);
}

// Versions before 4.0 kept site skims apart. Their stories still have headline and key points.
function poolFromSites() {
  for (const d of skims()) for (const a of d.stories || []) keepStory(a, d.host, d.name, a.points.join(' '));
}
