/*
 * Skimline: everything that turns a pile of scored articles into something skimmable:
 * real timestamps, topics, merged duplicate stories, "read first" picks, the news-flow
 * buckets, what changed since an earlier skim, and the Obsidian briefing.
 */
(function (root) {
  'use strict';
  const SKTone = root.SKTone || (typeof require === 'function' ? require('./tone.js') : null);

  const HOUR = 3600e3, DAY = 24 * HOUR;

  // ---------------------------------------------------------------- time

  // "2h ago", "yesterday", "Dec 21, 2026" or ISO -> epoch ms. Returns null when unknown.
  function parseWhen(s, now) {
    if (!s) return null;
    now = now || Date.now();
    const str = String(s).trim();
    let t = null;
    if (/^\d{4}-\d{2}-\d{2}/.test(str)) t = Date.parse(str);
    else {
      const m = /(\d{1,3})\s?(m|min|mins|minutes?|h|hr|hrs|hours?|d|days?|w|weeks?)\s+ago/i.exec(str);
      if (m) {
        const u = m[2][0].toLowerCase();
        t = now - Number(m[1]) * (u === 'm' ? 60e3 : u === 'h' ? HOUR : u === 'd' ? DAY : 7 * DAY);
      } else if (/just now/i.test(str)) t = now;
      else if (/^today/i.test(str)) t = now - HOUR;
      else if (/^yesterday/i.test(str)) t = now - DAY;
      else {
        const d = /([A-Za-z]{3,9})\.?\s(\d{1,2})(?:,?\s(\d{4}))?/.exec(str);
        if (d) {
          const year = d[3] ? Number(d[3]) : new Date(now).getFullYear();
          t = Date.parse(`${d[1].slice(0, 3)} ${d[2]}, ${year} 12:00`);
          if (!d[3] && t > now + DAY) t = Date.parse(`${d[1].slice(0, 3)} ${d[2]}, ${year - 1} 12:00`);
        }
      }
    }
    return t == null || isNaN(t) ? null : Math.min(t, now);
  }

  function ago(ts, now) {
    const m = Math.round(((now || Date.now()) - ts) / 60000);
    if (m < 1) return 'just now';
    if (m < 60) return `${m}m ago`;
    if (m < 1440) return `${Math.round(m / 60)}h ago`;
    if (m < 14400) return `${Math.round(m / 1440)}d ago`;
    return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }

  // ---------------------------------------------------------------- topics

  // Specific topics come first: on a tie the earlier one wins.
  const TOPICS = [
    ['Legal', /\b(?:lawsuits?|class action|sued|sues|probes?|investigations?|fraud|settle(?:s|d|ment)?|antitrust|court|subpoenas?|fined|verdict)\b/gi],
    ['Dividends', /\b(?:dividends?|buybacks?|repurchases?|payouts?)\b/gi],
    ['Analysts', /\b(?:analysts?|price targets?|upgrade[sd]?|downgrade[sd]?|buy rating|sell rating|hold rating|outperform|overweight|underweight|reiterate[sd]?|strong buy|upside|top pick|initiate[sd]?)\b/gi],
    ['Regulation', /\b(?:fda|regulators?|regulatory|approval|approves?|export|tariffs?|bans?|banned|sanctions?|recalls?|curbs?)\b/gi],
    ['Deals', /\b(?:acqui(?:re|res|red|sition|sitions)|merger|buyout|takeover|stake|partnership|partners|contracts?|deals?|awarded)\b/gi],
    ['Leadership', /\b(?:ceo|cfo|chairman|insiders?|resigns?|appoints?|steps down|ousted|layoffs?)\b/gi],
    ['Macro', /\b(?:fed|federal reserve|inflation|interest rates?|rates|cpi|gdp|jobs report|treasury|recession|economy)\b/gi],
    ['Earnings', /\b(?:earnings|revenue|eps|guidance|quarter(?:ly)?|q[1-4]|results|profits?|outlook|forecasts?|deliveries|sales|filing)\b/gi],
    ['Products', /\b(?:launch(?:es|ed)?|unveils?|products?|chips?|roadmap|software|platform|models?|ai|autopilot|cloud)\b/gi],
  ];

  function topicOf(a) {
    let best = 'Other', bestScore = 0;
    for (const [name, re] of TOPICS) {
      const s = 3 * ((a.title || '').match(re) || []).length + ((a.teaser || a.gist || '').match(re) || []).length;
      if (s > bestScore) { best = name; bestScore = s; }
    }
    return best;
  }

  // ---------------------------------------------------------------- duplicate stories

  const STOP = new Set(('the and for with from into over after amid its his her their this that these those will are was were has have had not but ' +
    'you your why how what when who inc corp ltd stock stocks share shares nasdaq nyse says said here new now more than about').split(' '));

  function tokens(title) {
    return new Set(String(title).toLowerCase().replace(/\([^)]*\)/g, ' ').split(/[^a-z0-9.%]+/)
      .filter(w => w.length > 2 && !STOP.has(w)).map(w => w.slice(0, 6)));
  }

  // Same ticker, within three days, not opposite in tone, and most of the headline words shared.
  const heads = new Map(); // headline -> its words; the same ones come back at every redraw
  const wordsOf = t => { if (!heads.has(t)) { if (heads.size > 3000) heads.clear(); heads.set(t, tokens(t)); } return heads.get(t); };
  function sameStory(a, b) {
    if (a.by === b.by && a.label !== b.label && a.label !== 'neu' && b.label !== 'neu') return false; // two methods may disagree about one story
    if (a.ts && b.ts && Math.abs(a.ts - b.ts) > 3 * DAY) return false;
    if (!(a.focus || []).some(t => (b.focus || []).includes(t))) return false;
    const A = wordsOf(a.title), B = wordsOf(b.title);
    let shared = 0;
    for (const w of A) if (B.has(w)) shared++;
    return shared >= 4 && shared / (A.size + B.size - shared) >= 0.5;
  }

  // Returns lead articles, each with `dupes`. The lead is the one we could actually read.
  function mergeStories(articles) {
    const out = [];
    for (const a of articles) {
      const i = out.findIndex(b => sameStory(a, b));
      if (i < 0) { out.push({ ...a, dupes: [] }); continue; }
      const lead = out[i];
      const better = a.read === lead.read ? a.by === 'model' && lead.by !== 'model' : a.read;
      const top = better ? a : lead, other = better ? lead : a;
      out[i] = { ...top, isNew: !!(lead.isNew && a.isNew), ts: Math.max(lead.ts || 0, a.ts || 0) || null,
        dupes: [...lead.dupes, { url: other.url, title: other.title, ts: other.ts, name: other.name }] };
    }
    return out;
  }

  // ---------------------------------------------------------------- read first

  function importance(a, now) {
    const age = a.ts ? (now - a.ts) / HOUR : 72;
    const recency = Math.max(0.3, Math.exp(-age / 72));
    const move = 1 + Math.min(15, Math.abs(a.move || 0)) / 30;
    const strong = a.by === 'model' ? 0.8 : Math.abs(a.score); // a verdict has no degrees, so newest and biggest move decide
    return strong * recency * move * (a.isNew ? 1.35 : 1) * (1 + 0.15 * (a.dupes || []).length) * ((a.relFocus || a.focus || []).length ? 1 : 0.6);
  }

  function readFirst(stories, n, now) {
    now = now || Date.now();
    const ranked = stories.filter(a => a.label !== 'neu').map(a => ({ a, v: importance(a, now) })).sort((x, y) => y.v - x.v).map(x => x.a);
    const key = a => (a.relFocus || a.focus || [])[0] || a.url;
    const out = [], used = new Set();
    for (const a of ranked) if (out.length < n && !used.has(key(a))) { out.push(a); used.add(key(a)); }
    for (const a of ranked) if (out.length < n && !out.includes(a)) out.push(a);
    return out;
  }

  // ---------------------------------------------------------------- news flow

  function flow(stories, now) {
    now = now || Date.now();
    const dated = stories.filter(a => a.ts).sort((a, b) => b.ts - a.ts);
    const undated = stories.length - dated.length;
    if (dated.length < 2) return { buckets: [], undated, older: 0 };
    // one very old article must not squash the rest of the chart
    const cut = dated[Math.min(dated.length - 1, Math.floor(dated.length * 0.92))].ts;
    const steps = [3 * HOUR, 6 * HOUR, DAY, 2 * DAY, 7 * DAY, 14 * DAY, 30 * DAY];
    const step = steps.find(s => (now - cut) / s <= 9) || steps[steps.length - 1];
    const off = new Date(now).getTimezoneOffset() * 60000;
    const floor = t => Math.floor((t - off) / step) * step + off;
    const buckets = [];
    for (let t = Math.max(floor(cut), floor(now) - 11 * step); t <= now; t += step) buckets.push({ t, end: t + step, pos: 0, neg: 0, neu: 0 });
    let older = 0;
    for (const a of dated) {
      const b = buckets.find(x => a.ts >= x.t && a.ts < x.end);
      if (b) b[a.label]++; else older++;
    }
    for (const b of buckets) {
      b.net = b.pos - b.neg;
      const d = new Date(b.t);
      const day = d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
      const hr = d.toLocaleTimeString(undefined, { hour: 'numeric' });
      b.label = step < DAY ? hr : day;
      b.long = step < DAY ? `${day}, ${hr}` : step > DAY ? `From ${day}` : day;
    }
    return { buckets, undated, older, step };
  }

  // ---------------------------------------------------------------- change since an earlier skim

  const COMPARE_AFTER = 30 * 60000; // skimming again a minute later should not wipe out "new"

  function baseline(history, key, now) {
    const old = (history || []).filter(s => s.key === key && now - s.t >= COMPARE_AFTER);
    return old.length ? old[old.length - 1] : null;
  }

  function changes(byTicker, base) {
    if (!base || !base.tk) return [];
    return byTicker.filter(r => r.n && base.tk[r.ticker] != null)
      .map(r => ({ ticker: r.ticker, from: base.tk[r.ticker], to: r.net, d: r.net - base.tk[r.ticker] }))
      .filter(c => Math.abs(c.d) >= 15).sort((a, b) => Math.abs(b.d) - Math.abs(a.d));
  }

  // ---------------------------------------------------------------- Obsidian

  // Text and addresses come from web pages, so nothing in them may act as Markdown in your vault.
  const mdUrl = u => String(u || '').replace(/[()[\]<>\s]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0'));
  // Properties are read raw by plugins such as Templater and Dataview: no brackets, no backticks.
  const yamlText = s => JSON.stringify(String(s || '').replace(/[<>`[\]]/g, '').replace(/\s+/g, ' ').trim());
  const mdText = s => String(s || '').replace(/\s+/g, ' ').replace(/([\\[\]|<>*_`#])/g, '\\$1').trim();
  const pad = n => String(n).padStart(2, '0');

  function stamp(now) {
    const d = new Date(now);
    return { date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, time: `${pad(d.getHours())}${pad(d.getMinutes())}` };
  }

  // A = result of SKAnalyze.analyze()
  function briefing(A, opts) {
    const now = opts.now || Date.now();
    const { date, time } = stamp(now);
    const name = A.mode === 'portfolio' ? 'Portfolio briefing' : 'Market briefing';
    const sg = n => (n > 0 ? '+' : '') + n;
    const byName = a => (a.by === 'model' ? 'model' : 'word list');
    const told = a => [...(a.relFocus || []), ...(a.relMentions || [])].map(t => [t, SKTone.verdictOf(a, t)]).filter(x => x[1]);
    const line = a => `- **${a.verdict === 'unclear' ? 'unclear' : sg(Math.round(a.score * 100))}** (${byName(a)}) ${(a.relFocus || a.focus || []).join(', ')} [${mdText(shortTitle(a.title))}](${mdUrl(a.url)})${a.name ? `, ${mdText(a.name)}` : ''}${a.gist ? `\n  ${mdText(a.gist)}` : ''}` +
      told(a).map(([t, x]) => `\n  - ${t} ${x.v}${x.why ? `, in the model's words: ${mdText(x.why)}` : ''}`).join('');
    const row = r => `| ${r.ticker} | ${r.n ? sg(r.net) : '-'} | ${r.n} | ${mdText([...r.posTerms.map(t => '+ ' + t), ...r.negTerms.map(t => '- ' + t)].slice(0, 4).join(', ') || (r.negWhy || r.posWhy ? `model: ${r.negWhy || r.posWhy}` : ''))} |`;
    const out = ['---', `title: ${name} ${date}`, `date: ${date}`, 'tags:', '  - news/briefing', `net_tone: ${A.kpis.net}`,
      `positive: ${A.kpis.pos}`, `negative: ${A.kpis.neg}`, `neutral: ${A.kpis.neu}`, `judged_by_model: ${A.kpis.model}`, `judged_by_word_list: ${A.kpis.total - A.kpis.model}`, '---', '', `# ${name} ${date}`, '', mdText(A.summary), ''];
    if (A.readFirst.length) out.push('## Read first', '', ...A.readFirst.map(line), '');
    const rows = (A.mode === 'portfolio' ? A.byTicker : A.withNews).slice(0, 25);
    if (rows.length) out.push(A.mode === 'portfolio' ? '## Holdings' : '## Tickers in the news', '', '| Ticker | Tone | Stories | Driving it |', '|---|---|---|---|', ...rows.map(row), '');
    const pos = A.articles.filter(a => a.label === 'pos').sort((a, b) => b.score - a.score);
    const neg = A.articles.filter(a => a.label === 'neg').sort((a, b) => a.score - b.score);
    if (pos.length) out.push('## Positive', '', ...pos.slice(0, 15).map(line), '');
    if (neg.length) out.push('## Negative', '', ...neg.slice(0, 15).map(line), '');
    return { file: `${date} ${time} ${name}`, markdown: out.join('\n') };
  }

  // d = one site's skim from sites.js
  function siteBriefing(d, now) {
    const { date, time } = stamp(now || Date.now());
    const item = a => [`### [${mdText(a.title)}](${mdUrl(a.url)})`, '', ...(a.tldr ? [mdText(a.tldr), ''] : []), ...a.points.map(p => `- ${mdText(p)}`), ...(a.next ? [`- **Looking ahead:** ${mdText(a.next)}`] : []), ...(a.points.length || a.next ? [''] : [])];
    const full = d.stories.filter(a => a.read), rest = d.stories.filter(a => !a.read).slice(0, 40);
    const out = ['---', `title: ${yamlText(`${d.name} briefing ${date}`)}`, `date: ${date}`, 'tags:', '  - news/briefing', `source: ${d.host}`, `stories: ${d.stories.length}`, '---', '', `# ${mdText(d.name)} briefing ${date}`, ''];
    if (full.length) out.push('## Summaries', '', ...full.flatMap(item));
    if (rest.length) out.push('## Headlines', '', ...rest.map(a => `- [${mdText(a.title)}](${mdUrl(a.url)})${a.tldr ? `: ${mdText(a.tldr)}` : ''}`), '');
    return { file: `${date} ${time} ${fileName(d.name)} briefing`, markdown: out.join('\n') };
  }

  function articleNote(a, now) {
    const { date } = stamp(now || Date.now());
    const out = ['---', `title: ${yamlText(a.title)}`, `date: ${date}`, 'tags:', '  - news/article', `source: ${a.host}`, `url: ${yamlText(mdUrl(a.url))}`, '---', '', `# ${mdText(a.title)}`, '', ...(a.tldr ? [`**${mdText(a.tldr)}**`, ''] : []),
      ...a.points.map(p => `- ${mdText(p)}`), ...(a.next ? ['', `**Looking ahead:** ${mdText(a.next)}`] : []), '', `[Read it on ${mdText(a.name)}](${mdUrl(a.url)})`, ''];
    return { file: `${date} ${fileName(a.title)}`, markdown: out.join('\n') };
  }
  const fileName = s => String(s).replace(/[\\/:*?"<>|#^[\]]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80).trim();

  // Same hand-off Obsidian's own Web Clipper uses: the note travels on the clipboard,
  // `content` is only shown if Obsidian cannot read it.
  function obsidianUrl(file, opts) {
    const folder = String(opts.folder || '').replace(/^\/+|\/+$/g, '');
    const path = (folder ? folder + '/' : '') + file;
    return `obsidian://new?file=${encodeURIComponent(path)}` + (opts.vault ? `&vault=${encodeURIComponent(opts.vault)}` : '') +
      `&clipboard&content=${encodeURIComponent('Obsidian could not read the clipboard. Paste here: the briefing is already copied.')}`;
  }

  // The ticker is always shown next to a headline, so "(NASDAQ:NVDA)" only slows the eye down.
  const shortTitle = t => String(t || '').replace(/\s*\((?:NASDAQ|NYSE[^:)]*|AMEX|OTC[^:)]*|TSXV?|TSE|LSE|ASX|CBOE|BATS)\s*:\s*[^)]{1,14}\)/gi, '').trim() || String(t || '');

  const api = { shortTitle, parseWhen, ago, topicOf, mergeStories, sameStory, readFirst, flow, baseline, changes, briefing, siteBriefing, articleNote, obsidianUrl,
    TOPIC_NAMES: TOPICS.map(t => t[0]).concat('Other'), HOUR, DAY };
  root.SKInsights = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
