/*
 * Skimline: turns scored articles into the dashboard: KPIs, per-ticker rows,
 * what is going for / against the portfolio, movers, and a plain-English summary.
 * A company's tone in a story is the on-device model's verdict if there is one (lib/tone.js),
 * else the word list's score. Price moves and "potential" always come from the word list.
 */
(function (root) {
  'use strict';

  const MENTION_WEIGHT = 0.35; // a ticker only named in the body counts for a third of a headline ticker

  function uniq(arr) { return [...new Set(arr.filter(Boolean))]; }

  function toneWord(net) {
    if (net >= 35) return 'strongly positive';
    if (net >= 10) return 'leaning positive';
    if (net > -10) return 'mixed';
    if (net > -35) return 'leaning negative';
    return 'strongly negative';
  }

  function signed(n) { return (n > 0 ? '+' : n < 0 ? '\u2212' : '') + Math.abs(n); }
  function pct(n) { return n == null ? '' : (n > 0 ? '+' : '\u2212') + Math.abs(n).toFixed(Math.abs(n) < 10 ? 1 : 0) + '%'; }

  function countTerms(map, terms, w) { for (const t of terms) map.set(t, (map.get(t) || 0) + w); }
  function top(map, n) {
    const sorted = [...map.entries()].sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).map(([t]) => t);
    return root.SKSentiment ? root.SKSentiment.dedupeTerms(sorted, n) : sorted.slice(0, n);
  }

  /**
   * @param {Array} articles  scored stories from memory.js
   * @param {{mode:'portfolio'|'market', holdings:string[], since?:number, now?:number}} opts
   *   since: only stories published after this time (undated ones are counted, not shown)
   */
  function analyze(articles, opts) {
    const mode = opts.mode;
    const holdings = uniq((opts.holdings || []).map(t => String(t).toUpperCase()));
    const hset = new Set(holdings);
    const filterToHoldings = mode === 'portfolio' && hset.size > 0;

    const I = root.SKInsights, T = root.SKTone;
    const now = opts.now || Date.now();
    const matched = [];
    let undatedHidden = 0;
    for (const a of articles) {
      let focus = a.focus || [];
      let mentions = a.mentions || [];
      if (filterToHoldings) {
        focus = focus.filter(t => hset.has(t));
        mentions = mentions.filter(t => hset.has(t) && !focus.includes(t));
        if (!focus.length && !mentions.length) continue;
      }
      if (opts.since) {
        if (!a.ts) { undatedHidden++; continue; }
        if (a.ts < opts.since) continue;
      }
      matched.push({ ...a, relFocus: focus, relMentions: mentions, words: { score: a.score, label: a.label }, ...T.overall(a, focus, mentions) });
    }
    // One story told by three outlets should count once.
    const list = I.mergeStories(matched);

    const kpis = { total: list.length, articles: matched.length, fresh: list.filter(a => a.isNew).length, pos: 0, neg: 0, neu: 0, net: 0, read: 0, model: 0 };
    let sum = 0, counted = 0; // "unclear" is no opinion, so it stays out of the average
    for (const a of list) { kpis[a.label]++; if (a.counted) { sum += a.score; counted++; } if (a.read) kpis.read++; if (a.by === 'model') kpis.model++; }
    kpis.net = counted ? Math.round((sum / counted) * 100) : 0;
    kpis.tone = toneWord(kpis.net);

    // Per-ticker rows
    const rows = new Map();
    const row = t => {
      if (!rows.has(t)) rows.set(t, { ticker: t, n: 0, pos: 0, neg: 0, neu: 0, model: 0, wsum: 0, ssum: 0, rise: 0, fall: 0, pot: 0,
        riseN: 0, fallN: 0, potN: 0, riseA: null, fallA: null, potA: null,
        move: null, upside: null, posT: new Map(), negT: new Map(), articles: [] });
      return rows.get(t);
    };
    for (const a of list) {
      const entries = [...a.relFocus.map(t => [t, 1]), ...a.relMentions.map(t => [t, MENTION_WEIGHT])];
      for (const [t, w] of entries) {
        const r = row(t), v = T.scoreFor(a, t); // one story can be good for one company and bad for another
        r.n++; r[v.label]++;
        if (v.counted) { r.wsum += w; r.ssum += w * v.score; }
        if (v.by === 'model') r.model++; // its words would argue with the verdict: "lawsuit" in a story about one that was dropped
        else { countTerms(r.posT, a.pos, w); countTerms(r.negT, a.neg, w); }
        r.articles.push({ a, v });
        if (w === 1) { // price action and setups only from articles that are about this ticker
          r.rise += a.signals.rise; r.fall += a.signals.fall; r.pot += a.signals.pot;
          for (const k of ['rise', 'fall', 'pot']) {
            if (a.signals[k] > 0) {
              r[k + 'N']++;
              const cur = r[k + 'A'];
              if (!cur || a.signals[k] > cur.signals[k] || (k === 'pot' && a.upside != null && cur.upside == null)) r[k + 'A'] = a;
            }
          }
          if (a.move != null && (r.move == null || Math.abs(a.move) > Math.abs(r.move))) r.move = a.move;
          if (a.upside != null && (r.upside == null || a.upside > r.upside)) r.upside = a.upside;
        }
      }
    }
    if (mode === 'portfolio') for (const t of holdings) row(t); // show quiet holdings too

    const byTicker = [...rows.values()].map(r => ({
      ticker: r.ticker, n: r.n, pos: r.pos, neg: r.neg, neu: r.neu, model: r.model,
      net: r.wsum ? Math.round((r.ssum / r.wsum) * 100) : 0,
      rise: round1(r.rise), fall: round1(r.fall), pot: round1(r.pot), move: r.move, upside: r.upside,
      riseN: r.riseN, fallN: r.fallN, potN: r.potN, riseA: r.riseA, fallA: r.fallA, potA: r.potA,
      posTerms: top(r.posT, 3), negTerms: top(r.negT, 3),
      best: pick(r.articles, 1), worst: pick(r.articles, -1),
      posWhy: reason(r.articles, 'pos'), negWhy: reason(r.articles, 'neg'), // the model's sentence about the newest such story
      // oldest to newest, for the per-ticker strip
      strip: r.articles.slice().sort((x, y) => (x.a.ts || 0) - (y.a.ts || 0)).slice(-12).map(({ a, v }) => ({ s: Math.round(v.score * 100), l: v.label, t: a.title })),
    }));
    byTicker.sort((a, b) => b.n - a.n || b.net - a.net || a.ticker.localeCompare(b.ticker));

    const withNews = byTicker.filter(r => r.n > 0);
    const quiet = mode === 'portfolio' ? byTicker.filter(r => r.n === 0).map(r => r.ticker) : [];

    const forIt = withNews.filter(r => r.net >= 15 && r.pos > 0)
      .sort((a, b) => b.net * Math.log2(1 + b.n) - a.net * Math.log2(1 + a.n)).slice(0, 6);
    const againstIt = withNews.filter(r => r.net <= -15 && r.neg > 0)
      .sort((a, b) => a.net * Math.log2(1 + a.n) - b.net * Math.log2(1 + b.n)).slice(0, 6);

    // Movers: a ticker is rising or falling by its dominant price-action signal.
    const moveScore = r => (r.move != null ? r.move / 2 : 0);
    const rising = withNews.filter(r => r.rise > r.fall || (r.move != null && r.move > 0 && r.rise >= r.fall))
      .sort((a, b) => (b.rise + Math.max(0, moveScore(b))) - (a.rise + Math.max(0, moveScore(a)))).slice(0, 8);
    const falling = withNews.filter(r => r.fall > r.rise || (r.move != null && r.move < 0 && r.fall >= r.rise))
      .sort((a, b) => (b.fall + Math.max(0, -moveScore(b))) - (a.fall + Math.max(0, -moveScore(a)))).slice(0, 8);
    const potential = withNews.filter(r => r.pot >= 1 && r.net > -15)
      .sort((a, b) => (b.pot + Math.max(0, b.net) / 40) - (a.pot + Math.max(0, a.net) / 40)).slice(0, 8);

    const topics = new Map();
    for (const a of list) {
      const t = topics.get(a.topic) || { name: a.topic, n: 0, pos: 0, neg: 0, neu: 0 };
      t.n++; t[a.label]++;
      topics.set(a.topic, t);
    }

    return {
      undatedHidden,
      topics: [...topics.values()].sort((a, b) => (a.name === 'Other') - (b.name === 'Other') || b.n - a.n || a.name.localeCompare(b.name)),
      flow: I.flow(list, now),
      readFirst: I.readFirst(list, 3, now),
      mode, kpis, byTicker, withNews, quiet, forIt, againstIt,
      movers: { rising, falling, potential },
      articles: list,
      coverage: { holdings: holdings.length, covered: holdings.filter(t => rows.get(t) && rows.get(t).n > 0).length },
      summary: summarize(mode, kpis, withNews, forIt, againstIt, { rising, falling, potential }, quiet),
    };
  }

  const pick = (list, sign) => list.reduce((b, x) => (!b || sign * x.v.score > sign * b.v.score ? x : b), null)?.a || null;
  const reason = (list, label) => list.filter(x => x.v.by === 'model' && x.v.label === label && x.v.why).sort((x, y) => (y.a.ts || 0) - (x.a.ts || 0))[0]?.v.why || '';

  function round1(x) { return Math.round(x * 10) / 10; }

  function driver(r, sign) {
    const terms = sign > 0 ? r.posTerms : r.negTerms;
    return r.ticker + (terms.length ? ' (' + terms.slice(0, 2).join(', ') + ')' : '');
  }

  function summarize(mode, k, withNews, forIt, againstIt, movers, quiet) {
    if (!k.total) {
      return mode === 'portfolio'
        ? 'No news about your holdings yet.'
        : 'No market news yet.';
    }
    const subject = mode === 'portfolio' ? 'Your portfolio news' : 'Market news';
    const parts = [];
    parts.push(`${subject} is ${k.tone} (net ${signed(k.net)} across ${k.total} ${k.total === 1 ? 'story' : 'stories'}: ${k.pos} positive, ${k.neg} negative, ${k.neu} neutral).`);
    if (mode === 'portfolio') {
      parts.push(forIt.length ? `Going for it: ${forIt.slice(0, 3).map(r => driver(r, 1)).join('; ')}.` : 'No holding has clearly positive news right now.');
      parts.push(againstIt.length ? `Going against it: ${againstIt.slice(0, 3).map(r => driver(r, -1)).join('; ')}.` : 'No holding has clearly negative news right now.');
    } else {
      const mv = rs => rs.slice(0, 3).map(r => r.ticker + (r.move != null ? ` ${pct(r.move)}` : '')).join(', ');
      if (movers.rising.length) parts.push(`Rising: ${mv(movers.rising)}.`);
      if (movers.falling.length) parts.push(`Falling: ${mv(movers.falling)}.`);
      if (movers.potential.length) parts.push(`Potential: ${movers.potential.slice(0, 3).map(r => driver(r, 1)).join('; ')}.`);
    }
    const most = withNews.slice().sort((a, b) => b.n - a.n)[0];
    if (most && most.n > 1) parts.push(`Most covered: ${most.ticker} (${most.n} stories).`);
    if (quiet.length) parts.push(`No recent news: ${quiet.slice(0, 8).join(', ')}${quiet.length > 8 ? '\u2026' : ''}.`);
    return parts.join(' ');
  }

  const api = { analyze, toneWord, signed, pct };
  root.SKAnalyze = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
