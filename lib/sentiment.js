/*
 * Skimline: local finance sentiment scorer.
 * No network and no AI call. One regex pass per text, well under a millisecond per article.
 *
 * Every lexicon entry is [term, weight, signal]:
 *   weight  -3 (very bad news) .. +3 (very good news)
 *   signal  'rise' = price is moving up, 'fall' = price is moving down,
 *           'pot'  = potential (upgrades, beats, upside, approvals)
 * Multi-word phrases win over single words at the same position because the
 * alternation is sorted longest first.
 */
(function (root) {
  'use strict';

  const LEXICON = [
    // Earnings and guidance
    ['beats estimates', 2.5, 'pot'], ['beat estimates', 2.5, 'pot'], ['tops estimates', 2.5, 'pot'], ['top estimates', 2.5, 'pot'], ['topped estimates', 2.5, 'pot'],
    ['beats expectations', 2.5, 'pot'], ['beat expectations', 2.5, 'pot'], ['exceeds expectations', 2.5, 'pot'], ['exceeded expectations', 2.5, 'pot'],
    ['better-than-expected', 2], ['better than expected', 2], ['earnings beat', 2.5, 'pot'], ['revenue beat', 2, 'pot'],
    ['raises guidance', 3, 'pot'], ['raised guidance', 3, 'pot'], ['boosts guidance', 3, 'pot'], ['lifts guidance', 3, 'pot'], ['hikes guidance', 3, 'pot'],
    ['raises outlook', 2.5, 'pot'], ['raised outlook', 2.5, 'pot'], ['raises forecast', 2.5, 'pot'], ['raised forecast', 2.5, 'pot'],
    ['record revenue', 2], ['record quarter', 2], ['record profit', 2], ['narrower loss', 1], ['narrows loss', 1],
    ['misses estimates', -2.5], ['missed estimates', -2.5], ['miss estimates', -2.5], ['miss expectations', -2.5], ['misses expectations', -2.5], ['missed expectations', -2.5],
    ['falls short', -2], ['fell short', -2], ['worse-than-expected', -2], ['worse than expected', -2], ['earnings miss', -2.5], ['revenue miss', -2],
    ['cuts guidance', -3], ['cut guidance', -3], ['lowers guidance', -3], ['lowered guidance', -3], ['slashes guidance', -3], ['withdraws guidance', -2.5],
    ['cuts outlook', -2.5], ['lowers outlook', -2.5], ['weak guidance', -2.5], ['soft guidance', -2], ['weak outlook', -2.5], ['profit warning', -2.5],
    ['wider loss', -1.5], ['widens loss', -1.5], ['net loss', -1],

    // Analyst actions
    ['price target raised', 2.5, 'pot'], ['raises price target', 2.5, 'pot'], ['raised price target', 2.5, 'pot'], ['lifts price target', 2.5, 'pot'],
    ['boosts price target', 2.5, 'pot'], ['hikes price target', 2.5, 'pot'], ['ups price target', 2.5, 'pot'], ['pt raised', 2.5, 'pot'], ['raises pt', 2.5, 'pot'],
    ['price target cut', -2.5], ['price target lowered', -2.5], ['cuts price target', -2.5], ['lowers price target', -2.5], ['lowered price target', -2.5],
    ['slashes price target', -2.5], ['trims price target', -1.5], ['pt cut', -2.5], ['pt lowered', -2.5],
    ['upgraded to buy', 3, 'pot'], ['upgrades to buy', 3, 'pot'], ['upgraded to outperform', 3, 'pot'], ['upgraded to overweight', 3, 'pot'], ['upgraded to strong buy', 3, 'pot'],
    ['downgraded to sell', -3], ['downgrades to sell', -3], ['downgraded to hold', -2], ['downgraded to neutral', -2], ['downgraded to underperform', -3],
    ['downgraded to underweight', -3], ['downgraded to market perform', -2], ['downgraded to equal weight', -2],
    ['initiates with buy', 2, 'pot'], ['initiated with buy', 2, 'pot'], ['initiated at buy', 2, 'pot'], ['initiates coverage with buy', 2, 'pot'], ['initiates at outperform', 2, 'pot'],
    ['strong buy', 2, 'pot'], ['moderate buy', 1, 'pot'], ['buy rating', 1.5, 'pot'], ['reiterates buy', 1.5, 'pot'], ['reiterated buy', 1.5, 'pot'],
    ['maintains buy', 1, 'pot'], ['top pick', 2, 'pot'],
    ['strong sell', -2.5], ['moderate sell', -1.5], ['sell rating', -1.5], ['reiterates sell', -1.5],

    // Capital return, deals, approvals
    ['share buyback', 1.5], ['stock buyback', 1.5], ['buyback program', 1.5], ['share repurchase', 1.5], ['raises dividend', 2], ['dividend increase', 2],
    ['dividend hike', 2], ['special dividend', 1.5],
    ['dividend cut', -2.5], ['cuts dividend', -2.5], ['suspends dividend', -2.5], ['secondary offering', -1.5], ['stock offering', -1.5], ['share dilution', -1.5],
    ['fda approval', 2.5, 'pot'], ['wins approval', 2, 'pot'], ['receives approval', 2, 'pot'], ['contract win', 2, 'pot'], ['wins contract', 2, 'pot'],
    ['awarded contract', 2, 'pot'], ['strategic partnership', 1.5, 'pot'], ['buyout offer', 1.5, 'pot'], ['takeover bid', 1.5, 'pot'],
    ['fda rejection', -3], ['complete response letter', -2.5], ['trial failure', -3], ['failed trial', -3], ['clinical hold', -2.5],

    // Legal and risk
    ['class action', -2], ['securities fraud', -2.5], ['sec investigation', -2.5], ['sec probe', -2.5], ['doj probe', -2.5], ['antitrust probe', -2],
    ['antitrust lawsuit', -2], ['data breach', -2], ['product recall', -2], ['safety recall', -2], ['going concern', -3], ['chapter 11', -3],
    ['files for bankruptcy', -3], ['credit downgrade', -2], ['short report', -2], ['short seller', -1.5], ['ceo resigns', -1.5], ['ceo steps down', -1.2],

    // Fundamentals
    ['strong demand', 1.5], ['robust demand', 1.5], ['margin expansion', 1.5], ['accelerating growth', 2], ['double-digit growth', 1.5], ['market share gains', 1.5],
    ['weak demand', -1.5], ['soft demand', -1.5], ['margin pressure', -1.5], ['margin compression', -1.5], ['slowing growth', -1.5], ['demand slowdown', -1.5],
    ['inventory glut', -1.5],

    // Price action and setups
    ['all-time high', 2, 'rise'], ['record high', 2, 'rise'], ['52-week high', 1.5, 'rise'], ['new high', 1.5, 'rise'], ['short squeeze', 1, 'rise'],
    ['all-time low', -2, 'fall'], ['52-week low', -1.5, 'fall'], ['new low', -1.5, 'fall'], ['sell-off', -2, 'fall'], ['selloff', -2, 'fall'],
    ['room to run', 1.5, 'pot'], ['buy the dip', 1.2, 'pot'], ['attractive valuation', 1.5, 'pot'], ['upside potential', 1.5, 'pot'],
    ['bull case', 1], ['bear case', -1],

    // Single words: price moves
    ['surge', 2, 'rise'], ['surges', 2, 'rise'], ['surged', 2, 'rise'], ['surging', 2, 'rise'],
    ['soar', 2, 'rise'], ['soars', 2, 'rise'], ['soared', 2, 'rise'], ['soaring', 2, 'rise'],
    ['skyrocket', 2.2, 'rise'], ['skyrockets', 2.2, 'rise'], ['skyrocketed', 2.2, 'rise'], ['rockets', 2, 'rise'], ['rocketed', 2, 'rise'],
    ['jump', 1.5, 'rise'], ['jumps', 1.5, 'rise'], ['jumped', 1.5, 'rise'],
    ['rally', 1.5, 'rise'], ['rallies', 1.5, 'rise'], ['rallied', 1.5, 'rise'], ['rallying', 1.5, 'rise'],
    ['climb', 1, 'rise'], ['climbs', 1, 'rise'], ['climbed', 1, 'rise'],
    ['rise', 1, 'rise'], ['rises', 1, 'rise'], ['rose', 1, 'rise'], ['rising', 1, 'rise'],
    ['gain', 1, 'rise'], ['gains', 1, 'rise'], ['gained', 1, 'rise'],
    ['pop', 1.2, 'rise'], ['pops', 1.2, 'rise'], ['popped', 1.2, 'rise'], ['spikes', 1.2, 'rise'], ['spiked', 1.2, 'rise'],
    ['rebound', 1.2, 'rise'], ['rebounds', 1.2, 'rise'], ['rebounded', 1.2, 'rise'], ['advances', 1, 'rise'],
    ['plunge', -2.5, 'fall'], ['plunges', -2.5, 'fall'], ['plunged', -2.5, 'fall'], ['plunging', -2.5, 'fall'],
    ['plummet', -2.5, 'fall'], ['plummets', -2.5, 'fall'], ['plummeted', -2.5, 'fall'],
    ['tumble', -2, 'fall'], ['tumbles', -2, 'fall'], ['tumbled', -2, 'fall'],
    ['sink', -2, 'fall'], ['sinks', -2, 'fall'], ['sank', -2, 'fall'],
    ['slide', -1.5, 'fall'], ['slides', -1.5, 'fall'], ['slid', -1.5, 'fall'],
    ['drop', -1.5, 'fall'], ['drops', -1.5, 'fall'], ['dropped', -1.5, 'fall'],
    ['fall', -1.2, 'fall'], ['falls', -1.2, 'fall'], ['fell', -1.2, 'fall'], ['falling', -1.2, 'fall'],
    ['decline', -1.2, 'fall'], ['declines', -1.2, 'fall'], ['declined', -1.2, 'fall'],
    ['slump', -2, 'fall'], ['slumps', -2, 'fall'], ['slumped', -2, 'fall'],
    ['crash', -2.5, 'fall'], ['crashes', -2.5, 'fall'], ['crashed', -2.5, 'fall'],
    ['tank', -2.5, 'fall'], ['tanks', -2.5, 'fall'], ['tanked', -2.5, 'fall'],
    ['slips', -1, 'fall'], ['slipped', -1, 'fall'], ['retreats', -1, 'fall'], ['retreated', -1, 'fall'],
    ['higher', 0.5], ['lower', -0.5],

    // Single words: ratings and setups
    ['upgrade', 2, 'pot'], ['upgrades', 2, 'pot'], ['upgraded', 2, 'pot'], ['downgrade', -2], ['downgrades', -2], ['downgraded', -2],
    ['outperform', 1.5, 'pot'], ['outperforms', 1.5, 'pot'], ['outperformed', 1.2], ['overweight', 1, 'pot'],
    ['underperform', -1.5], ['underperforms', -1.5], ['underperformed', -1.2], ['underweight', -1],
    ['bullish', 2, 'pot'], ['bearish', -2], ['upside', 1.5, 'pot'], ['downside', -1.5], ['undervalued', 1.5, 'pot'], ['overvalued', -1.5],
    ['breakout', 1.5, 'pot'], ['catalyst', 1, 'pot'], ['catalysts', 1, 'pot'],
    ['beat', 1.5, 'pot'], ['beats', 1.5, 'pot'], ['miss', -1.5], ['misses', -1.5], ['missed', -1.5],
    ['exceeds', 1.5], ['exceeded', 1.5], ['tops', 1], ['topped', 1],

    // Single words: tone
    ['strong', 0.8], ['stronger', 0.8], ['robust', 1], ['solid', 0.8], ['impressive', 1.5], ['stellar', 2], ['blowout', 2],
    ['weak', -1.2], ['weaker', -1.2], ['weakness', -1.2], ['disappointing', -2], ['disappoints', -2], ['disappointed', -1.5], ['dismal', -2],
    ['record', 1], ['growth', 0.4], ['profit', 0.5], ['profitable', 1], ['profitability', 0.6], ['loss', -1], ['losses', -1.2], ['unprofitable', -1],
    ['optimistic', 1.2], ['optimism', 1.2], ['confident', 1], ['tailwind', 1.5], ['tailwinds', 1.5], ['momentum', 0.8], ['opportunity', 0.8],
    ['opportunities', 0.8], ['attractive', 1], ['recovery', 1], ['resilient', 1], ['resilience', 1],
    ['pessimistic', -1.2], ['headwind', -1.5], ['headwinds', -1.5], ['concern', -1], ['concerns', -1], ['worries', -1], ['worried', -1],
    ['fears', -1.2], ['uncertainty', -1], ['volatile', -0.5], ['volatility', -0.5], ['risk', -0.5], ['risks', -0.5], ['risky', -1],
    ['pressure', -0.8], ['pressured', -1],
    ['approval', 1.5, 'pot'], ['approved', 1.5, 'pot'], ['approves', 1.5, 'pot'], ['rejected', -1.8], ['rejects', -1.8], ['rejection', -2],
    ['partnership', 1, 'pot'], ['expands', 0.8], ['expansion', 0.8], ['launches', 0.6], ['wins', 1], ['buyback', 1.5], ['buybacks', 1.5],
    ['lawsuit', -2], ['lawsuits', -2], ['sued', -2], ['sues', -1.5], ['probe', -1.5], ['investigation', -1.5], ['fraud', -2.5],
    ['recall', -1.5], ['recalls', -1.5], ['scandal', -2], ['subpoena', -2], ['layoffs', -1], ['warning', -1.5], ['warns', -1.5], ['warned', -1.5],
    ['delay', -1.2], ['delays', -1.2], ['delayed', -1.2], ['halts', -1.5], ['halted', -1.5], ['bankruptcy', -3], ['bankrupt', -3], ['insolvency', -3],
    ['dilution', -1.5], ['dilutive', -1.5], ['shortfall', -1.5], ['slowdown', -1.2], ['slowing', -1], ['slows', -1], ['slowed', -1],
    ['decelerates', -1.2], ['decelerated', -1.2], ['deceleration', -1.2], ['decelerating', -1.2], ['downturn', -1.5], ['recession', -1.2],
    ['tariff', -0.8], ['tariffs', -0.8], ['sanctions', -1], ['banned', -1.5], ['fined', -1.5], ['penalty', -1.5], ['resigns', -1], ['ousted', -1.5],
  ];

  const NEGATORS = new Set(['not', 'no', 'never', 'without', "didn't", "doesn't", "don't", "isn't", "wasn't", "aren't", "won't", "can't",
    'cannot', 'fails', 'failed', 'fail', 'lack', 'lacks', 'neither', 'nor', 'barely', 'hardly']);
  const INTENS = { sharply: 1.4, significantly: 1.3, strongly: 1.3, massively: 1.5, dramatically: 1.4, sharp: 1.3, huge: 1.3,
    slightly: 0.6, modestly: 0.7, marginally: 0.6, mildly: 0.7 };

  const MAP = new Map();
  for (const [term, w, sig] of LEXICON) MAP.set(term, { w, sig });
  const escapeRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const TERMS_RE = new RegExp('\\b(?:' + [...MAP.keys()].sort((a, b) => b.length - a.length).map(escapeRe).join('|') + ')\\b', 'g');

  // "shares rose 5.2%", "fell nearly 8%", "up 3%"
  const UP_V = 'surge[sd]?|surging|soar(?:s|ed|ing)?|jump(?:s|ed)?|rall(?:y|ies|ied)|climb(?:s|ed)?|rise[sn]?|rose|gain(?:s|ed)?|pop(?:s|ped)?|spike[sd]?|up|higher|advance[sd]?|add(?:s|ed)?|rocket(?:s|ed)?|skyrocket(?:s|ed)?';
  const DN_V = 'plunge[sd]?|plummet(?:s|ed)?|tumble[sd]?|sink(?:s)?|sank|slide[s]?|slid|drop(?:s|ped)?|fall(?:s|en)?|fell|decline[sd]?|slump(?:s|ed)?|crash(?:es|ed)?|tank(?:s|ed)?|down|lower|lose[s]?|lost|shed(?:s)?|slip(?:s|ped)?';
  const QUAL = '(?:\\s+(?:as much as|nearly|almost|about|over|more than|roughly|around|by|some|another|an additional))*';
  const MOVE_RE = new RegExp('\\b(' + UP_V + '|' + DN_V + ')' + QUAL + '\\s+(\\d{1,3}(?:\\.\\d+)?)\\s?%', 'gi');
  const UP_ONLY = new RegExp('^(?:' + UP_V + ')$', 'i');
  const SIGNED_RE = /(?:^|[\s(])([+\-\u2212])(\d{1,3}(?:\.\d+)?)%/g;
  const UPSIDE_RE = /(\d{1,3}(?:\.\d+)?)\s?%\s+(?:potential\s+)?upside|upside\s+(?:potential\s+)?of\s+(?:about\s+|nearly\s+|roughly\s+|around\s+)?(\d{1,3}(?:\.\d+)?)\s?%/gi;

  const LABEL_AT = 0.2; // |score| at or above this is positive / negative
  const SCALE = 64;     // squashes raw sums into (-1, 1): raw 2 = 0.24, raw 5 = 0.53, raw 9 = 0.75, raw 16 = 0.89

  function norm(s) {
    return String(s || '').replace(/[\u2018\u2019]/g, "'").replace(/[\u2013\u2014]/g, ' - ').replace(/\s+/g, ' ').trim();
  }

  // "Sales rise 6%" is about sales, not about the share price.
  const METRIC = /\b(?:sales|revenues?|profits?|earnings|income|costs?|prices?|expenses|volumes?|deliveries|orders|demand|output|production|spending|dividends?|exports|imports|rents?|wages?|inflation|unemployment|rates?|yields?)(?:\s+\w+ly)?\s+$/;
  const ofMetric = (text, at) => { const b = text.slice(Math.max(0, at - 40), at).toLowerCase(); return METRIC.test(b) && !/\b(?:share|stock) prices?\s+$/.test(b); };

  function newAcc() { return { raw: 0, hits: [], sig: { rise: 0, fall: 0, pot: 0 } }; }

  // Adds every lexicon hit in `text` to `acc`. Signals only count before `sigLimit` chars.
  function scan(text, mult, acc, sigLimit = Infinity, sigMult = mult) {
    if (!text) return acc;
    const lower = text.toLowerCase();
    TERMS_RE.lastIndex = 0;
    let m;
    while ((m = TERMS_RE.exec(lower))) {
      const term = m[0];
      const e = MAP.get(term);
      if (!e) continue;
      const before = lower.slice(Math.max(0, m.index - 30), m.index).split(/[^a-z']+/).filter(Boolean).slice(-3);
      const after = lower.slice(m.index + term.length, m.index + term.length + 16).split(/[^a-z']+/).filter(Boolean)[0];
      const negated = before.some(x => NEGATORS.has(x));
      let w = e.w;
      const prev = before[before.length - 1];
      if (INTENS[prev]) w *= INTENS[prev];
      else if (after && INTENS[after]) w *= INTENS[after];
      if (negated) w = -w * 0.7;
      acc.raw += w * mult;
      acc.hits.push({ term: negated ? 'not ' + term : term, w: w * mult });
      if (e.sig && !negated && m.index < sigLimit && (e.sig === 'pot' || !ofMetric(lower, m.index))) acc.sig[e.sig] += sigMult;
    }
    return acc;
  }

  // Biggest signed price move mentioned, e.g. +5.2 or -8
  function priceMove(text) {
    if (!text) return null;
    let best = null;
    const consider = v => { if (v !== 0 && v <= 300 && v >= -100 && (best === null || Math.abs(v) > Math.abs(best))) best = v; };
    MOVE_RE.lastIndex = 0;
    let m;
    while ((m = MOVE_RE.exec(text))) if (!ofMetric(text, m.index)) consider((UP_ONLY.test(m[1]) ? 1 : -1) * parseFloat(m[2]));
    SIGNED_RE.lastIndex = 0;
    while ((m = SIGNED_RE.exec(text))) consider((m[1] === '+' ? 1 : -1) * parseFloat(m[2]));
    return best;
  }

  function upside(text) {
    if (!text) return null;
    let best = null, m;
    UPSIDE_RE.lastIndex = 0;
    while ((m = UPSIDE_RE.exec(text))) {
      const v = parseFloat(m[1] || m[2]);
      if (v > 0 && v < 1000 && (best === null || v > best)) best = v;
    }
    return best;
  }

  function sentences(text) {
    return norm(text).split(/(?<=[.!?])\s+(?=["\u201C(]?[A-Z0-9$])/).map(s => s.trim()).filter(s => s.length >= 40);
  }

  function clip(s, n) { return s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, '') + '\u2026' : s; }

  // "plunges" / "plunged" and "miss estimates" / "missed estimates" are one reason, not two.
  function termKey(t) { return t.split(' ').map(w => w.slice(0, 4)).join(' '); }

  function dedupeTerms(sortedTerms, n) {
    const seen = new Set(), out = [];
    for (const t of sortedTerms) {
      const k = termKey(t);
      if (seen.has(k)) continue;
      seen.add(k); out.push(t);
      if (out.length >= n) break;
    }
    return out;
  }

  function topTerms(hits, sign, n) {
    const agg = new Map();
    for (const h of hits) if (Math.sign(h.w) === sign) agg.set(h.term, (agg.get(h.term) || 0) + h.w);
    return dedupeTerms([...agg.entries()].sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).map(([t]) => t), n);
  }

  // Previews on a listing page are often cut off mid-word ("three technology exc..."). Finish the
  // sentence from the article, or else drop the broken part when a full sentence is left.
  function whole(teaser, sents) {
    if (!/(?:\.\.\.|\u2026)$/.test(teaser)) return teaser;
    const parts = teaser.split(/(?<=[.!?])\s+(?=["\u201C(]?[A-Z0-9$])/), cut = parts.pop().replace(/\s*(?:\.\.\.|\u2026)$/, '');
    const full = cut.length >= 20 && sents.find(s => s.startsWith(cut.slice(0, 60)));
    if (full && (parts.join(' ') + full).length <= 240) return [...parts, full].join(' ');
    return parts.join(' ').length >= 40 ? parts.join(' ') : full || teaser;
  }

  /**
   * Scores one article.
   * @param {{title?: string, teaser?: string, body?: string}} a
   * @returns {{score:number,label:'pos'|'neg'|'neu',raw:number,pos:string[],neg:string[],
   *            signals:{rise:number,fall:number,pot:number}, move:number|null, upside:number|null,
   *            gist:string, keyPoints:string[]}}
   */
  function scoreArticle(a) {
    const title = norm(a.title), teaser = norm(a.teaser), body = norm(a.body);
    const acc = newAcc();
    scan(title, 2.0, acc);
    // "Shares were up 3.5%" carries tone even without a lexicon word.
    const titleMove = priceMove(title);
    if (titleMove != null && acc.sig.rise === 0 && acc.sig.fall === 0) {
      const w = Math.max(-2, Math.min(2, titleMove / 3)) * 2;
      acc.raw += w;
      acc.hits.push({ term: (titleMove > 0 ? 'up ' : 'down ') + Math.abs(titleMove) + '%', w });
      acc.sig[titleMove > 0 ? 'rise' : 'fall'] += 2;
    }
    scan(teaser, 1.2, acc);

    let sents = [];
    if (body) {
      const words = body.split(' ').length;
      const damp = 1 / Math.sqrt(Math.max(1, words / 150)); // long bodies should not drown the headline
      const bodyAcc = scan(body.slice(0, 5000), damp, newAcc(), 1200, 0.5);
      acc.raw += bodyAcc.raw;
      acc.hits.push(...bodyAcc.hits);
      for (const k in bodyAcc.sig) acc.sig[k] += bodyAcc.sig[k];
      sents = sentences(body.slice(0, 5000)).slice(0, 40);
    }

    const score = acc.raw / Math.sqrt(acc.raw * acc.raw + SCALE);
    const label = score >= LABEL_AT ? 'pos' : score <= -LABEL_AT ? 'neg' : 'neu';

    // Key points: the three most opinionated sentences, kept in reading order.
    const ranked = sents.map((s, i) => ({ s, i, v: Math.abs(scan(s, 1, newAcc()).raw) }));
    const keyPoints = ranked.filter(x => x.v > 0).sort((x, y) => y.v - x.v || x.i - y.i).slice(0, 3)
      .sort((x, y) => x.i - y.i).map(x => clip(x.s, 260));

    let gist = '';
    if (teaser && teaser.length >= 40 && teaser.toLowerCase() !== title.toLowerCase()) gist = whole(teaser, sents);
    else if (sents.length) {
      const lead = ranked.slice(0, 6).sort((x, y) => y.v - x.v || x.i - y.i)[0];
      gist = lead ? lead.s : sents[0];
    }

    const lead = [title, teaser, body.slice(0, 1200)].join(' ');
    return {
      score, label, raw: acc.raw,
      pos: topTerms(acc.hits, 1, 4), neg: topTerms(acc.hits, -1, 4),
      signals: acc.sig,
      move: titleMove ?? priceMove(teaser) ?? priceMove(body.slice(0, 1200)),
      upside: upside(lead),
      gist: clip(gist, 240),
      keyPoints,
    };
  }

  const api = { scoreArticle, scan, priceMove, upside, sentences, dedupeTerms, LABEL_AT, LEXICON_SIZE: MAP.size };
  root.SKSentiment = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
