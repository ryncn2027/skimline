/*
 * News Skimmer content script for TipRanks. Runs inside your TipRanks tab, so every request it makes is
 * same-origin and carries your TipRanks login. It never opens tabs: articles are
 * downloaded with fetch() and parsed with DOMParser, which builds an inert document
 * (no scripts run, nothing renders).
 *
 * Messages from the side panel:
 *   {type:'ping'}                      -> {ok:true, url}
 *   {type:'collect', ...}              -> {stubs, errors, page, pageHoldings}
 *   {type:'holdings'}                  -> {holdings}
 *   port 'tr-read': {type:'read', urls} -> streams {type:'article', url, data|error} then {type:'done'}
 */
(() => {
  // After the extension updates, the old copy of this script is still on the page but cut off
  // from Chrome (runtime.id is gone). Only a copy that still works may block a new one.
  if (typeof window.__newsSkimTipRanks === 'function' && window.__newsSkimTipRanks()) return;
  window.__newsSkimTipRanks = () => { try { return !!chrome.runtime.id; } catch { return false; } };

  const FETCH_TIMEOUT_MS = 10000;
  const MAX_BODY = 6000;
  const NON_ARTICLE = new Set(['author', 'authors', 'tag', 'tags', 'category', 'categories', 'topic', 'topics', 'page', 'search',
    'newsletter', 'newsletters', 'experts', 'video', 'videos', 'podcast', 'podcasts', 'calendar', 'rss']);
  const TICKER_STOP = new Set(['CEO', 'CFO', 'COO', 'CTO', 'AI', 'EPS', 'FDA', 'SEC', 'IPO', 'ETF', 'ETFS', 'GDP', 'CPI', 'PPI', 'PCE', 'FOMC', 'FED',
    'USD', 'EUR', 'GBP', 'JPY', 'CNY', 'EU', 'UK', 'US', 'USA', 'EV', 'EVS', 'PT', 'Q1', 'Q2', 'Q3', 'Q4', 'YOY', 'YTD', 'QOQ', 'ARR', 'EBITDA', 'FCF', 'AGM',
    'ESG', 'DOJ', 'FTC', 'NHTSA', 'IRS', 'NATO', 'OPEC', 'WTI', 'API', 'GPU', 'GPUS', 'CPU', 'AR', 'VR', 'LLM', 'SAAS', 'TAM', 'ROI', 'ROE', 'NAV',
    'NYSE', 'NASDAQ', 'AMEX', 'OTC', 'TSX', 'LSE', 'ASX', 'NEW', 'TOP', 'BUY', 'SELL', 'HOLD', 'THE', 'AND', 'FOR', 'II', 'III', 'IV', 'A', 'I']);
  const PATH_STOP = new Set(['news', 'top', 'trending', 'compare', 'screener', 'sectors', 'sector', 'insiders', 'list', 'all', 'new', 'popular', 'most']);

  const EXCH_RE = /\b(?:NASDAQ|NYSE(?:\s?AMERICAN|\s?ARCA|\s?MKT)?|AMEX|OTC(?:MKTS)?|TSXV?|TSE|LSE|ASX|BATS|CBOE)\s*:\s*([A-Z][A-Z0-9]{0,5}(?:\.[A-Z]{1,2})?)\b/g;
  const PAREN_RE = /\(\$?([A-Z]{1,5}(?:\.[A-Z])?)\)/g;
  const CASHTAG_RE = /(?:^|\s)\$([A-Z]{1,5})\b/g;
  const STOCK_PATH_RE = /\/(?:stocks|etf|etfs)\/([a-z0-9][a-z0-9.:\-]{0,11})(?=\/|$|\?|#)/i;
  const REL_TIME_RE = /\b(\d{1,2}\s?(?:m|min|mins|minutes?|h|hr|hrs|hours?|d|days?)\s+ago|yesterday|today|just now|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s\d{1,2}(?:,\s?\d{4})?)\b/i;

  const clean = s => String(s || '').replace(/\s+/g, ' ').trim();

  function normUrl(href, base) {
    if (!href || /^(javascript|mailto|tel):/i.test(href)) return null;
    try {
      const u = new URL(href, base || location.href);
      u.hash = ''; u.search = '';
      return u.href.replace(/\/$/, '');
    } catch { return null; }
  }

  function isTipRanks(u) {
    try { return /(^|\.)tipranks\.com$/i.test(new URL(u).hostname); } catch { return false; }
  }

  function isArticleUrl(u) {
    if (!u || !isTipRanks(u)) return false;
    const parts = new URL(u).pathname.split('/').filter(Boolean);
    if (parts[0] !== 'news' || parts.length < 2) return false;
    if (parts.slice(1).some(p => NON_ARTICLE.has(p.toLowerCase()))) return false;
    const slug = parts[parts.length - 1];
    return slug.length >= 20 && (slug.match(/-/g) || []).length >= 3; // category pages have short slugs
  }

  function validTicker(t) {
    return !!t && /^[A-Z][A-Z0-9]{0,5}(?:[.\-][A-Z]{1,2})?$|^[A-Z]{2,4}:[A-Z0-9]{1,6}(?:\.[A-Z]{1,2})?$/.test(t) && !TICKER_STOP.has(t);
  }

  function tickerFromHref(href) {
    const m = STOCK_PATH_RE.exec(href || '');
    if (!m || PATH_STOP.has(m[1].toLowerCase())) return null;
    const t = m[1].toUpperCase();
    return validTicker(t) ? t : null;
  }

  function tickersFromText(text) {
    const out = [];
    if (!text) return out;
    for (const re of [EXCH_RE, PAREN_RE, CASHTAG_RE]) {
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(text))) if (validTicker(m[1])) out.push(m[1]);
    }
    return [...new Set(out)];
  }

  // ---------- Headlines on a listing page ----------

  function headlineFor(a, url) {
    const h = TRSite.headlineIn(a, url) || a.querySelector('h1,h2,h3,h4,h5,h6,[class*="title" i],[class*="headline" i]');
    let t = clean(h ? h.textContent : a.textContent);
    if (t.length > 260) t = clean((a.querySelector('h1,h2,h3,h4,h5,h6') || {}).textContent) || t.slice(0, 200);
    if (!t) t = clean(a.getAttribute('title') || a.getAttribute('aria-label') || (a.querySelector('img[alt]') || {}).alt);
    return t.replace(/\s*(read more|continue reading)\s*$/i, '');
  }

  function cardFor(a, linkCount) {
    let el = a, best = a;
    for (let i = 0; i < 6 && el.parentElement; i++) {
      el = el.parentElement;
      if (/^(BODY|HTML|MAIN)$/.test(el.tagName)) break;
      if ((el.textContent || '').length > 900) break;
      if (linkCount(el) > 1) break;
      best = el;
    }
    return best;
  }

  function teaserFor(card, title) {
    const tl = title.toLowerCase();
    const cands = card.querySelectorAll('p,[class*="desc" i],[class*="summary" i],[class*="excerpt" i],[class*="teaser" i],[class*="snippet" i],div,span');
    for (const el of cands) {
      if (el.tagName !== 'P' && el.children.length > 0) continue;
      const t = clean(el.textContent);
      if (t.length < 50 || t.length > 500) continue;
      const lt = t.toLowerCase();
      if (lt === tl || tl.includes(lt) || lt.includes(tl)) continue;
      return t;
    }
    return '';
  }

  function dateFor(card) {
    const time = card.querySelector('time');
    if (time) return time.getAttribute('datetime') || clean(time.textContent);
    const m = REL_TIME_RE.exec(card.textContent || '');
    return m ? m[1] : '';
  }

  function inSiteChrome(a) {
    if (a.closest('nav,footer,[role="navigation"],[role="contentinfo"]')) return true;
    const h = a.closest('header');
    return !!(h && !h.closest('article,main,section,li'));
  }

  function stubsFromDoc(doc, baseUrl) {
    const found = new Map();
    const countCache = new WeakMap();
    const linkCount = el => {
      if (countCache.has(el)) return countCache.get(el);
      const urls = new Set();
      for (const x of el.querySelectorAll('a[href]')) {
        const u = normUrl(x.getAttribute('href'), baseUrl);
        if (isArticleUrl(u)) urls.add(u);
      }
      countCache.set(el, urls.size);
      return urls.size;
    };
    let order = 0;
    for (const a of doc.querySelectorAll('a[href]')) {
      const url = normUrl(a.getAttribute('href'), baseUrl);
      if (!isArticleUrl(url) || inSiteChrome(a)) continue;
      const title = headlineFor(a, url);
      const card = cardFor(a, linkCount);
      const tickers = new Set(tickersFromText(title));
      for (const x of card.querySelectorAll('a[href]')) { const t = tickerFromHref(x.getAttribute('href')); if (t) tickers.add(t); }
      const prev = found.get(url);
      if (prev) {
        if (title.length > prev.title.length && title.length < 260) prev.title = title;
        for (const t of tickers) if (!prev.tickers.includes(t)) prev.tickers.push(t);
        if (!prev.teaser) prev.teaser = teaserFor(card, prev.title);
        if (!prev.date) prev.date = dateFor(card);
        continue;
      }
      found.set(url, { url, title, teaser: '', date: dateFor(card), tickers: [...tickers], order: order++, _card: card });
    }
    const out = [];
    for (const s of found.values()) {
      if (!s.teaser) s.teaser = teaserFor(s._card, s.title);
      delete s._card;
      if (s.title.length >= 12) out.push(s);
    }
    return out;
  }

  // Next.js pages ship their data as JSON in #__NEXT_DATA__; JSON-LD ItemLists are common too.
  function stubsFromJsonDoc(doc, baseUrl) {
    const out = [];
    const next = doc.getElementById('__NEXT_DATA__');
    if (next) { try { out.push(...stubsFromJson(JSON.parse(next.textContent), baseUrl)); } catch { /* not JSON */ } }
    for (const s of doc.querySelectorAll('script[type="application/ld+json"]')) {
      try { out.push(...stubsFromJson(JSON.parse(s.textContent), baseUrl)); } catch { /* skip */ }
    }
    return out;
  }

  const pickStr = (o, keys) => {
    for (const k of keys) {
      const v = o[k];
      if (typeof v === 'string' && v.trim()) return v.trim();
      if (typeof v === 'number' && v > 1e9) return new Date(v > 1e12 ? v : v * 1000).toISOString();
    }
    return '';
  };

  function tickersFromJson(o) {
    const out = [];
    for (const k of ['ticker', 'tickers', 'symbol', 'symbols', 'stocks', 'relatedTickers', 'relatedStocks', 'assets']) {
      const v = o[k];
      const add = x => {
        const t = typeof x === 'string' ? x : x && (x.ticker || x.symbol || x.Ticker);
        if (typeof t === 'string' && validTicker(t.toUpperCase())) out.push(t.toUpperCase());
      };
      if (Array.isArray(v)) v.slice(0, 20).forEach(add); else if (v) add(v);
    }
    return out;
  }

  function stubsFromJson(root, baseUrl) {
    const out = [];
    const stack = [root];
    let visited = 0;
    while (stack.length && visited < 60000) {
      const node = stack.pop();
      visited++;
      if (!node || typeof node !== 'object') continue;
      if (Array.isArray(node)) { for (let i = node.length - 1; i >= 0; i--) stack.push(node[i]); continue; }
      const title = pickStr(node, ['title', 'headline', 'name']);
      const link = pickStr(node, ['url', 'link', 'href', 'permalink', 'canonicalUrl', 'articleUrl', 'path']);
      if (title && link && title.length >= 15 && title.length <= 300) {
        const url = normUrl(link, baseUrl);
        if (isArticleUrl(url)) {
          out.push({
            url, title: htmlToText(title).slice(0, 260),
            teaser: htmlToText(pickStr(node, ['description', 'excerpt', 'summary', 'subtitle', 'subTitle', 'teaser'])).slice(0, 500),
            date: pickStr(node, ['datePublished', 'publishedAt', 'publishDate', 'date', 'createdAt', 'published', 'time']),
            tickers: tickersFromJson(node), order: 100000 + out.length,
          });
        }
      }
      const keys = Object.keys(node);
      for (let i = keys.length - 1; i >= 0; i--) { const v = node[keys[i]]; if (v && typeof v === 'object') stack.push(v); }
    }
    return out;
  }

  // ---------- Reading one article ----------

  function htmlToText(s) {
    if (!s) return '';
    if (!/[<&]/.test(s)) return clean(s);
    const d = new DOMParser().parseFromString(s, 'text/html');
    const ps = [...d.querySelectorAll('p,li,h2,h3')].map(p => clean(p.textContent)).filter(Boolean);
    return ps.length ? ps.join('\n') : clean(d.body ? d.body.textContent : '');
  }

  function findLdArticle(doc) {
    for (const s of doc.querySelectorAll('script[type="application/ld+json"]')) {
      let data;
      try { data = JSON.parse(s.textContent); } catch { continue; }
      const nodes = [];
      const walk = n => {
        if (!n || typeof n !== 'object') return;
        if (Array.isArray(n)) return n.forEach(walk);
        nodes.push(n);
        if (n['@graph']) walk(n['@graph']);
        if (n.mainEntity) walk(n.mainEntity);
      };
      walk(data);
      for (const n of nodes) {
        const type = [].concat(n['@type'] || []).join(' ');
        if (/Article|BlogPosting|Report/i.test(type)) return n;
      }
    }
    return null;
  }

  function bodyFromDom(doc) {
    doc.querySelectorAll('script,style,noscript,nav,footer,aside,form,svg,iframe,button').forEach(n => n.remove());
    const cands = [...doc.querySelectorAll('[itemprop="articleBody"],article,[class*="article" i],[class*="post-content" i],[class*="story" i],[class*="content" i],main')];
    const scored = cands.map(c => {
      const text = [...c.querySelectorAll('p')].map(p => clean(p.textContent)).filter(t => t.length >= 40).join('\n');
      return { text, size: (c.textContent || '').length };
    }).filter(x => x.text.length > 0);
    if (scored.length) {
      const max = Math.max(...scored.map(x => x.text.length));
      // the tightest container that still holds most of the article text
      const pick = scored.filter(x => x.text.length >= max * 0.8).sort((a, b) => a.size - b.size)[0];
      return pick.text;
    }
    return [...doc.querySelectorAll('p')].map(p => clean(p.textContent)).filter(t => t.length >= 60).join('\n');
  }

  function bodyFromNextData(json) {
    if (!json) return '';
    let data;
    try { data = JSON.parse(json); } catch { return ''; }
    let best = '';
    const stack = [data];
    let visited = 0;
    while (stack.length && visited < 80000) {
      const n = stack.pop();
      visited++;
      if (typeof n === 'string') { if (n.length > best.length && n.length > 400 && /<p[\s>]|\.\s+[A-Z]/.test(n)) best = n; continue; }
      if (n && typeof n === 'object') for (const k in n) stack.push(n[k]);
    }
    return best ? htmlToText(best) : '';
  }

  function extractArticle(html, url) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const nextJson = (doc.getElementById('__NEXT_DATA__') || {}).textContent || ''; // read before bodyFromDom strips scripts
    const meta = n => clean((doc.querySelector(`meta[property="${n}"],meta[name="${n}"]`) || { getAttribute: () => '' }).getAttribute('content'));
    let title = meta('og:title') || clean((doc.querySelector('h1') || {}).textContent) || clean(doc.title);
    let description = meta('og:description') || meta('description');
    let date = meta('article:published_time') || ((doc.querySelector('time[datetime]') || { getAttribute: () => '' }).getAttribute('datetime')) || '';
    let body = '', method = '';

    const ld = findLdArticle(doc);
    if (ld) {
      if (typeof ld.articleBody === 'string') { body = htmlToText(ld.articleBody); method = 'json-ld'; }
      title = title || clean(ld.headline);
      description = description || clean(ld.description);
      date = date || ld.datePublished || '';
    }
    const linkTickers = new Set();
    const scope = doc.querySelector('[itemprop="articleBody"],article,main'); // no scope: skip links rather than read the site header
    if (scope) {
      for (const a of scope.querySelectorAll('a[href]')) {
        if (a.closest('nav,header,footer,aside,[class*="related" i],[class*="trending" i]')) continue;
        const t = tickerFromHref(a.getAttribute('href'));
        if (t) linkTickers.add(t);
      }
    }

    if (body.length < 200) { const t = bodyFromDom(doc); if (t.length > body.length) { body = t; method = 'dom'; } }
    if (body.length < 200) { const t = bodyFromNextData(nextJson); if (t.length > body.length) { body = t; method = 'next-data'; } }
    if (!body && description) { body = description; method = 'meta'; }

    title = title.replace(/\s*[|\-\u2013]\s*TipRanks(\.com)?\s*$/i, '');
    const textTickers = tickersFromText(title + ' ' + body.slice(0, 4000));
    return {
      title, description, date: String(date || ''),
      body: body.slice(0, MAX_BODY),
      words: body ? body.split(/\s+/).length : 0,
      titleTickers: tickersFromText(title),
      tickers: [...new Set([...textTickers, ...linkTickers])].slice(0, 15),
      method,
    };
  }

  // ---------- Network helpers ----------

  async function fetchText(url) {
    if (!isTipRanks(url)) throw new Error('only tipranks.com pages are read');
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), FETCH_TIMEOUT_MS);
    try {
      const r = await fetch(url, { credentials: 'include', signal: ctl.signal, headers: { Accept: 'text/html,application/xhtml+xml' } });
      if (r.status === 429) throw new Error('rate limited by TipRanks (lower parallel reads)');
      const text = await r.text();
      // Cloudflare's bot check answers with a "Just a moment..." page instead of the article.
      if (r.headers.get('cf-mitigated') === 'challenge' || /<title>\s*(Just a moment|Attention Required)/i.test(text.slice(0, 3000))) {
        throw new Error('blocked by TipRanks bot check (reload the TipRanks tab)');
      }
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return text;
    } catch (e) {
      throw new Error(e.name === 'AbortError' ? 'timed out' : e.message);
    } finally { clearTimeout(timer); }
  }

  async function pool(items, limit, fn) {
    let i = 0;
    const workers = Array.from({ length: Math.min(Math.max(1, limit), items.length) }, async () => {
      while (i < items.length) { const item = items[i++]; await fn(item); }
    });
    await Promise.all(workers);
  }

  const shortPath = u => { try { return new URL(u).pathname; } catch { return u; } };

  // ---------- Holdings on a portfolio page ----------

  function detectHoldings(doc = document) {
    let links = [...doc.querySelectorAll('tr a[href],[role="row"] a[href]')];
    if (!links.length) links = [...doc.querySelectorAll('main a[href],[role="main"] a[href]')];
    const out = [];
    for (const a of links) {
      if (a.closest('nav,header,footer,aside')) continue;
      const t = tickerFromHref(a.getAttribute('href'));
      if (t && !out.includes(t)) out.push(t);
    }
    return out.slice(0, 150);
  }

  // ---------- Collect ----------

  async function collect(req) {
    const errors = [];
    const out = new Map();
    const add = (stubs, via) => {
      for (const s of stubs) {
        const ex = out.get(s.url);
        if (ex) {
          for (const t of s.tickers) if (!ex.tickers.includes(t)) ex.tickers.push(t);
          if (via && !ex.via.includes(via)) ex.via.push(via);
          if (!ex.teaser && s.teaser) ex.teaser = s.teaser;
          if (!ex.date && s.date) ex.date = s.date;
          if ((!ex.title || ex.title.length < 15) && s.title) ex.title = s.title;
        } else {
          out.set(s.url, { ...s, via: via ? [via] : [], src: via ? 'ticker' : s.src || 'page' });
        }
      }
    };
    const fromDoc = (doc, base) => {
      const seen = new Set();
      return [...stubsFromDoc(doc, base), ...stubsFromJsonDoc(doc, base)].filter(s => !seen.has(s.url) && seen.add(s.url));
    };

    if (req.includePage) add(fromDoc(document, location.href), null);

    const jobs = [];
    for (const src of req.sources || []) if (isTipRanks(src) && normUrl(src) !== normUrl(location.href)) jobs.push({ url: src });
    for (const t of req.tickers || []) jobs.push({ url: String(req.template).replace('{ticker}', encodeURIComponent(t.toLowerCase())), via: t });

    await pool(jobs, req.concurrency || 6, async job => {
      try {
        const doc = new DOMParser().parseFromString(await fetchText(job.url), 'text/html');
        let stubs = fromDoc(doc, job.url).map(s => ({ ...s, src: job.via ? 'ticker' : 'source' }));
        if (job.via) {
          // keep stories about this ticker; drop sidebar stories clearly about something else
          stubs = stubs.filter(s => !s.tickers.length || s.tickers.includes(job.via)).slice(0, req.perTickerLimit || 6);
        }
        add(stubs, job.via || null);
      } catch (e) {
        errors.push(`${shortPath(job.url)}: ${e.message}`);
      }
    });

    return {
      stubs: [...out.values()],
      errors,
      page: { url: location.href, title: document.title },
      pageHoldings: detectHoldings(),
    };
  }

  // ---------- Wiring ----------

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || !msg.type) return;
    if (msg.type === 'ping') { sendResponse({ ok: true, url: location.href }); return; }
    if (msg.type === 'holdings') { sendResponse({ holdings: detectHoldings(), url: location.href }); return; }
    if (msg.type === 'collect') {
      collect(msg).then(sendResponse, e => sendResponse({ error: e.message }));
      return true; // async response
    }
  });

  chrome.runtime.onConnect.addListener(port => {
    if (port.name !== 'tr-read') return;
    let cancelled = false;
    port.onDisconnect.addListener(() => { cancelled = true; });
    port.onMessage.addListener(async msg => {
      if (!msg || msg.type !== 'read') return;
      const post = m => { if (!cancelled) { try { port.postMessage(m); } catch { cancelled = true; } } };
      await pool(msg.urls || [], msg.concurrency || 6, async url => {
        if (cancelled) return;
        try { post({ type: 'article', url, data: extractArticle(await fetchText(url), url) }); }
        catch (e) { post({ type: 'article', url, error: e.message }); }
      });
      post({ type: 'done' });
    });
  });

})();
