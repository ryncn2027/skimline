/*
 * News Skimmer: short summaries, made on this computer. It picks the sentences that carry the
 * story and trims them; it never writes new ones, so it cannot make a fact up.
 */
(function (root) {
  'use strict';

  const clean = s => String(s || '').replace(/\s+/g, ' ').trim();

  // ---------------------------------------------------------------- sentences

  const ABBR = /(?:^|[\s("“‘])(?:Mr|Mrs|Ms|Dr|Prof|Sens?|Reps?|Govs?|Gen|Lt|Col|Capt|Sgt|St|Mt|Jr|Sr|Inc|Corp|Cos?|Ltd|Bros|vs|etc|Nos?|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept?|Oct|Nov|Dec|Ave|Rev|Hon|Pvt|Fig|approx|est|(?:[A-Z]\.)*[A-Z]|a\.m|p\.m|e\.g|i\.e)\.$/;

  function sentences(text) {
    const out = [];
    for (const para of String(text || '').split(/\n+/)) {
      const p = clean(para);
      let start = 0;
      const re = /[.!?…]+["”’)\]]*\s+(?=["“‘'(\[]?[A-Z0-9$€£])/g;
      let m;
      while ((m = re.exec(p))) {
        const s = p.slice(start, m.index + m[0].length).trim();
        if (/\.$/.test(s) && ABBR.test(s)) continue;
        out.push({ text: s, first: start === 0 });
        start = m.index + m[0].length;
      }
      const rest = p.slice(start).trim();
      if (rest) out.push({ text: rest, first: start === 0 });
    }
    return out;
  }

  // ---------------------------------------------------------------- junk that is not the story

  const JUNK = new RegExp([
    '^(?:advertisement|supported by|read more|see also|related|watch|listen|photos?|images?|videos?|credits?|share|follow|updated?|published|by [A-Z][a-z]+ [A-Z]|more from|recommended|sponsored|correction|editor[’\']s note|note:|source:|disclosure|write to|email |contact |copyright|©|click|tap |sign ?(?:up|in)|log ?in|subscribe|download|what to know|key takeaways|most read|editors[’\'] picks|continue reading|skip )',
    '(?:sign up (?:for|to)|subscribe (?:to|now|today)|newsletter|all rights reserved|contributed to this|contributed reporting|reporting by|editing by|follow (?:him|her|them|us) on|this article (?:was|originally|is part)|appeared in (?:the )?[a-z0-9, ]*print|enable javascript|your browser|cookies?\\b.*(?:accept|use)|privacy policy|terms of (?:use|service)|find him on|find her on|can be reached at|get (?:it|the app)|free trial|adblock|gift article|send any friend|has (?:no|a) position in|getty images|afp via|via getty|ap photo|file photo|photo(?:graph)? by|illustration by|^in this (?:photo|image|picture|combination)|pictured (?:above|here|left|right))',
  ].join('|'), 'i');

  const isJunk = s => s.length < 25 || JUNK.test(s) || /@[\w.]+\.\w{2,}/.test(s) || !/[a-z]/.test(s) || !/[.!?…"”’)]$/.test(s) && s.split(' ').length < 9;

  // ---------------------------------------------------------------- words

  const STOP = new Set(('a about above after again against all also although am an and any are as at be became because been before being below between both but by came can cannot could did do does doing down during each even few for from further get got had has have having he her here hers him his how however i if in into is it its itself just last like made make many may me might more most mr mrs ms much must my new no nor not now of off on once one only or other our out over own per said same say says she should since so some such than that the their them then there these they this those through to told too two under until up upon us very was way we well were what when where which while who whom why will with would year years yet you your week month day time according').split(' '));
  const stem = w => (w.length > 4 ? w.replace(/(?:'s|’s)$/, '').replace(/(?:ing|edly|ed|ies|es|s|ly)$/, '') : w.replace(/['’]s$/, '')) || w;
  const words = s => (String(s).toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}'’.&-]*/gu) || []).map(w => w.replace(/[.'’-]+$/, '')).filter(w => w.length > 1 && !STOP.has(w)).map(stem);

  function overlap(a, b) { // share of the smaller set found in the other
    if (!a.size || !b.size) return 0;
    let n = 0;
    for (const w of a) if (b.has(w)) n++;
    return n / Math.min(a.size, b.size);
  }

  // ---------------------------------------------------------------- scoring

  const FIGURE = /(?:[$€£¥]\s?\d|\d(?:[\d,.]*\d)?\s?(?:%|percent|per cent|million|billion|trillion|basis points|people|jobs|workers)|\b\d{2,}\b)/i;
  const OUTCOME = /\b(?:because|as a result|after|led to|means that|raises?|raised|cuts?|announced|agreed|approved|ruled|voted|found|killed|won|lost|rose|fell|jumped|dropped|plans? to|will|expected|warned|sued|charged|banned|signed|resigned|reached|launched|reported|according to)\b/i;
  const NEXT = /\b(?:will (?!not\b|be remembered)|is expected|are expected|expects?|plans? to|scheduled|next (?:week|month|year|quarter|spring|summer|fall|autumn|winter|step)|later this|by the end of|upcoming|set to|is due|are due|deadline|in the coming|hearing|could (?:soon|face)|forecast to|aims? to|by 20[2-9]\d)\b/i;
  const DANGLING = /^(?:he|she|they|it|its|his|her|their|that|this|these|those|but|and|so|such|yet|or|then|there|here|instead|still|also|both|neither|another|others|one|what|why|how|asked|we|i|you|if|as such|not )\b/i;

  const CUT_OFF = /(?:…|\.\.\.|\b(?:a|an|the|of|in|on|at|to|for|from|by|with|and|or|but|as|that|which|who|its|their|his|her|is|are|was|were|has|have))$/i; // ends mid-sentence

  // Only words that carry no facts are dropped: openers and exchange tickers in brackets.
  function tidy(s) {
    let t = clean(s)
      .replace(/\s*\((?:NASDAQ|NYSE[^:)]*|AMEX|OTC[^:)]*|LSE|TSXV?|ASX)\s*:\s*[^)]{1,14}\)/gi, '')
      .replace(/^(?:However|Meanwhile|Moreover|Furthermore|In addition|Additionally|Still|Indeed|In fact|Of course|For example|For instance|On the other hand|Nevertheless|Nonetheless|Separately|To be sure|Overall|And|But|So|Yet),?\s+(?=[A-Za-z“"$])/, '')
      .replace(/^[A-Z][A-Z .,'’()-]{3,40}\s(?:\([A-Za-z ]+\)\s)?[—–-]{1,2}\s/, ''); // "WASHINGTON (Reuters) - "
    t = t.charAt(0).toUpperCase() + t.slice(1);
    if (t.length > 280) {
      const cut = Math.max(t.lastIndexOf('; ', 260), t.lastIndexOf(', ', 260), t.lastIndexOf(' — ', 260));
      t = (cut > 140 ? t.slice(0, cut) : t.slice(0, t.lastIndexOf(' ', 260))) + '…';
    }
    return t;
  }

  /**
   * @param {string} text  article text, one paragraph per line
   * @param {{title?:string, description?:string, max?:number}} opts
   * @returns {{tldr:string, points:string[], next:string, words:number, minutes:number}}
   */
  function summarize(text, opts) {
    opts = opts || {};
    const count = (String(text || '').match(/\S+/g) || []).length;
    const seen = new Set();
    const sents = sentences(text).filter(s => {
      const k = s.text.toLowerCase();
      if (isJunk(s.text) || seen.has(k)) return false;
      seen.add(k);
      return true;
    }).slice(0, 160).map((s, i) => ({ ...s, i, w: words(s.text), n: s.text.split(' ').length }));
    const title = clean(opts.title);
    let deck = clean(opts.description);
    if (deck.length > 200) deck = sentences(deck).reduce((d, x) => (!d || (d + ' ' + x.text).length <= 200 ? clean(d + ' ' + x.text) : d), '');
    const out = { tldr: '', points: [], next: '', words: count, minutes: Math.max(1, Math.round(count / 230)) };
    const deckOk = deck.length >= 50 && deck.length <= 340 && !CUT_OFF.test(deck) && !JUNK.test(deck) && overlap(new Set(words(deck)), new Set(words(title))) < 0.9;
    if (!sents.length) { out.tldr = deck && deck !== title ? tidy(deck) : ''; return out; }

    const tf = new Map();
    for (const s of sents) for (const w of new Set(s.w)) tf.set(w, (tf.get(w) || 0) + 1);
    const peak = Math.max(...tf.values());
    const weight = w => Math.sqrt((tf.get(w) || 0) / peak);
    const tset = new Set(words(title + ' ' + deck));
    for (const s of sents) {
      s.set = new Set(s.w);
      const top = [...s.set].map(weight).sort((a, b) => b - a).slice(0, 9);
      const core = top.reduce((a, b) => a + b, 0) / 9;
      let v = 1.6 * core + 0.8 * (tset.size ? overlap(s.set, tset) : 0) + 0.7 * Math.exp(-s.i / 5) + (s.first ? 0.12 : 0);
      if (FIGURE.test(s.text)) v += 0.28;
      if (OUTCOME.test(s.text)) v += 0.15;
      if (DANGLING.test(s.text)) v -= 0.4;
      if (/^["“‘(]/.test(s.text)) v -= 0.55; else if (/["“]/.test(s.text)) v -= 0.08;
      if (/\?["”]?$/.test(s.text)) v -= 0.5;
      if (/\b(?:I|me|my|we|our|you|your)\b/.test(s.text.replace(/["“][^"”]*["”]/g, ''))) v -= 0.3;
      if (s.n < 9) v -= 0.4; else if (s.n > 26) v -= 0.022 * (s.n - 26); // short beats complete
      s.v = v;
    }

    // The editor's own standfirst is the best one-liner; otherwise the strongest early sentence.
    const early = sents.slice(0, 4).sort((a, b) => b.v + (b.i ? 0 : 0.3) - a.v - (a.i ? 0 : 0.3))[0];
    out.tldr = deckOk ? tidy(deck) : tidy(early.text);
    const chosen = [new Set(words(out.tldr))];

    const max = opts.max || (count < 180 ? 2 : count < 450 ? 3 : count < 900 ? 4 : 5);
    const pool = sents.filter(s => deckOk || s !== early);
    const picked = [];
    while (picked.length < max && pool.length) {
      let best = -1, bv = -Infinity;
      pool.forEach((s, i) => {
        const same = Math.max(...chosen.map(c => overlap(s.set, c)));
        const near = picked.some(p => Math.abs(p.i - s.i) === 1) ? 0.12 : 0; // spread over the article
        const v = same > 0.62 ? -Infinity : s.v - 1.1 * same - near;
        if (v > bv) { bv = v; best = i; }
      });
      if (best < 0 || bv < 0.15) break;
      const s = pool.splice(best, 1)[0];
      picked.push(s); chosen.push(s.set);
    }
    picked.sort((a, b) => a.i - b.i);
    out.points = picked.map(s => tidy(s.text));

    if (count >= 80 && sents.length > max) {
      const ahead = pool.filter(s => s.i > sents.length * 0.25 && NEXT.test(s.text) && s.n >= 8 && s.n <= 36 && !/^\(|["“]/.test(s.text) && !/\b(?:19\d\d|20[01]\d)\b/.test(s.text) && !DANGLING.test(s.text) && Math.max(...chosen.map(c => overlap(s.set, c))) < 0.6)
        .sort((a, b) => b.v - a.v)[0];
      if (ahead && ahead.v > 0.55) out.next = tidy(ahead.text);
    }
    return out;
  }

  const api = { summarize, sentences, tidy, FIGURE };
  root.TRSummary = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
