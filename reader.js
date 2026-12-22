/*
 * Skimline page reader, for any news site you have allowed. It is put into a tab only when
 * you skim it. The page you have open is read as it stands; other articles are fetched from the
 * same site at a gentle pace, with your own login, and parsed as inert documents (nothing renders).
 * It uses what the site shows you and nothing else: text a site hides behind a paywall is skipped.
 *
 *   {type:'ns-ping'}                 -> {ok}
 *   {type:'ns-collect', fresh}       -> {article|null, stubs, page}; fresh: get new headlines if the page is old
 *   {type:'ns-holdings'}             -> {rows}: links and short texts of the table rows on the page
 *   port 'ns-read': {urls, limit}    -> streams {type:'article', url, data|error}, then {type:'done', stopped}
 */
(() => {
  if (typeof window.__newsSkimAlive === 'function' && window.__newsSkimAlive()) return;
  window.__newsSkimAlive = () => { try { return !!chrome.runtime.id; } catch { return false; } };
  const { clean, isArticleUrl, hostOf } = SKSite;

  const MAX_TEXT = 60000;
  const TIMEOUT_MS = 12000;
  const PAUSE_MS = 250; // between two reads by the same worker
  const BLOCK = /<title>[^<]{0,40}(?:just a moment|attention required|access denied|are you a robot|pardon our interruption|security check)|captcha-delivery\.com|px-captcha|unusual activity from your/i;
  const REL_TIME = /\b(\d{1,2}\s?(?:m|min|mins|minutes?|h|hr|hrs|hours?|d|days?)\s+ago|yesterday|just now|(?:jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*\.?\s\d{1,2}(?:,\s?\d{4})?)\b/i;

  // "Fed cuts rates - WSJ" loses the site's name, "Fed cuts rates - again" keeps its ending.
  function unbranded(title, site) {
    const m = /^(.{12,})\s+[|\u2013\u2014-]\s+([^|]{2,40})$/.exec(title), key = s => s.toLowerCase().replace(/^the |[^a-z0-9]/g, '');
    if (!m) return title;
    const tail = key(m[2]), names = [site, SKSite.siteName(location.href), hostOf(location.href).split('.')[0]].map(key).filter(Boolean);
    return tail && names.some(n => n.includes(tail) || tail.includes(n)) ? m[1].trim() : title;
  }

  // Some sites escape twice, so "&quot;" would show up in the summary.
  const plain = s => { if (!/&(?:\w+|#\d+);/.test(s)) return clean(s); const t = document.createElement('textarea'); t.innerHTML = s; return clean(t.value); };

  function normUrl(href) {
    if (!href || /^(?:javascript|mailto|tel|#)/i.test(href)) return null;
    try { const u = new URL(href, location.href); u.hash = ''; u.search = ''; return u.href.replace(/\/$/, ''); } catch { return null; }
  }
  const mine = u => { try { return new URL(u).origin === location.origin; } catch { return false; } };

  // ---------------------------------------------------------------- one article

  function ldArticle(doc) {
    for (const s of doc.querySelectorAll('script[type="application/ld+json"]')) {
      let data;
      try { data = JSON.parse(s.textContent); } catch { continue; }
      const stack = [data];
      while (stack.length) {
        const n = stack.pop();
        if (!n || typeof n !== 'object') continue;
        if (Array.isArray(n)) { stack.push(...n); continue; }
        if (/Article|BlogPosting|Report/i.test([].concat(n['@type'] || []).join(' ')) && (n.headline || n.datePublished)) return n;
        if (n['@graph']) stack.push(n['@graph']);
        if (n.mainEntity) stack.push(n.mainEntity);
      }
    }
    return null;
  }

  /*
   * `doc` is used up: Readability takes it apart. `open` means it is the page on your screen, so
   * everything visible in it is yours to read. A paid article fetched behind the scenes gives no
   * such proof, so only its free preview is used: the opening, minus the part marked as paid.
   */
  function extract(doc, url, open) {
    const meta = (...names) => { for (const n of names) { const el = doc.querySelector(`meta[property="${n}"],meta[name="${n}"],meta[itemprop="${n}"]`); const v = el && plain(el.getAttribute('content')); if (v) return v; } return ''; };
    const ld = ldArticle(doc) || {};
    const brand = meta('og:site_name');
    const h1 = clean((doc.querySelector('h1') || {}).textContent);
    let title = meta('og:title', 'twitter:title') || plain(clean(ld.headline)) || h1 || clean(doc.title);
    if (title.split(' ').length < 4) title = [plain(clean(ld.headline)), h1, clean(doc.title)].find(t => t.split(' ').length >= 4) || title; // og:title can be just the site's name
    const head = {
      title,
      description: meta('og:description', 'description', 'twitter:description') || plain(clean(ld.description)),
      date: meta('article:published_time', 'datePublished', 'parsely-pub-date', 'date') || ld.datePublished || (doc.querySelector('time[datetime]') || { getAttribute: () => '' }).getAttribute('datetime') || '',
      section: meta('article:section', 'parsely-section') || clean([].concat(ld.articleSection || [])[0]),
      paid: /^(false|no)$/i.test(String(ld.isAccessibleForFree)) || /locked|metered/i.test(meta('article:content_tier')),
    };
    const preview = head.paid && !open;
    const paidParts = [];
    for (const part of head.paid ? [].concat(ld.hasPart || []) : []) {
      if (!part || !part.cssSelector || !/^(false|no)$/i.test(String(part.isAccessibleForFree))) continue;
      try { paidParts.push(...doc.querySelectorAll(part.cssSelector)); } catch { /* not a selector we understand */ }
    }
    // text of the paid part that is still here once hidden paragraphs are gone: you can see it, so you have access
    const unlocked = open && paidParts.map(el => clean(el.textContent)).join(' ').length > 100;
    if (preview) paidParts.forEach(el => el.remove());
    let text = '';
    try {
      const r = new Readability(doc, { charThreshold: 200, serializer: el => el }).parse();
      if (r && r.content) {
        const blocks = [...r.content.querySelectorAll('p,li,blockquote')].filter(el => !el.querySelector('p,li') && !el.closest('figure,figcaption,table'));
        const lines = blocks.filter(el => { // a list of links is navigation, not the story
          const n = clean(el.textContent).length;
          const linked = [...el.querySelectorAll('a')].reduce((s, a) => s + clean(a.textContent).length, 0);
          return n >= 20 && (linked / n < 0.75);
        }).map(el => clean(el.textContent));
        text = lines.join('\n');
        if (text.length < 300) text = clean(r.textContent).length > 600 ? r.textContent.split(/\n\s*\n/).map(clean).filter(Boolean).join('\n') : text;
      }
    } catch { /* fall through with no text */ }
    if (preview) text = text.split('\n').slice(0, 3).join('\n');
    const count = (text.match(/\S+/g) || []).length;
    return { ...head, title: unbranded(head.title, brand), site: brand, url, text: text.slice(0, MAX_TEXT), words: count, locked: preview || (head.paid && !unlocked && count < 250) };
  }

  // A copy of the page on screen, without paragraphs the page is hiding from you.
  function readOpenPage() {
    const copy = document.cloneNode(true);
    const sel = 'p,li,blockquote';
    const live = document.querySelectorAll(sel), twin = copy.querySelectorAll(sel);
    live.forEach((el, i) => { if (twin[i] && !el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) twin[i].remove(); });
    return extract(copy, normUrl(location.href), true);
  }

  const brandOf = doc => clean((doc.querySelector('meta[property="og:site_name"],meta[name="application-name"]') || { content: '' }).content);
  function openArticle() {
    const byType = /article/i.test((document.querySelector('meta[property="og:type"]') || { content: '' }).content || '');
    if (!isArticleUrl(location.href) && !(byType && location.pathname.length > 12)) return null;
    const a = readOpenPage();
    return a.words >= 60 || (a.description && isArticleUrl(location.href)) ? a : null;
  }

  // ---------------------------------------------------------------- headlines on the open page

  const LABEL = /^(?:live(?: updates?)?|breaking(?: news)?|exclusive|watch|video|analysis|opinion|podcast|listen|\d+ min(?:ute)?s? (?:read|listen|watch)|\d+)\s*[:|\u2022\u00b7-]?\s+(?=[A-Z\u201c"'])/i;
  function headline(a, url) {
    const h = SKSite.headlineIn(a, url) || a.querySelector('h1,h2,h3,h4,h5,[class*="headline" i],[class*="title" i],[data-testid*="headline" i]') || a.closest('h1,h2,h3,h4,h5') || a;
    let el = h.contains(a) || a.contains(h) ? h : a;
    let t = clean(el.textContent);
    if (t.length > 220) { const inner = el.querySelector('p,span,div'); if (inner) { el = inner; t = clean(inner.textContent); } }
    return { el, text: t.replace(LABEL, '').replace(/\s*\d+ min(?:ute)?s? read$/i, '').trim() };
  }

  function cardOf(a, count) {
    let el = a, best = a;
    for (let i = 0; i < 7 && el.parentElement; i++) {
      el = el.parentElement;
      if (/^(?:BODY|HTML|MAIN)$/.test(el.tagName) || (el.textContent || '').length > 1200 || count(el) > 1) break;
      best = el;
    }
    return best;
  }

  function teaserOf(card, title) {
    const tl = title.toLowerCase();
    for (const el of card.querySelectorAll('p,[class*="summary" i],[class*="desc" i],[class*="dek" i],li,span,div')) {
      if (el.tagName !== 'P' && el.children.length) continue;
      const t = clean(el.textContent), lt = t.toLowerCase();
      if (t.length < 45 || t.length > 500 || lt === tl || tl.includes(lt) || lt.includes(tl) || /^(?:photo|image|credit|by )/i.test(t)) continue;
      return t;
    }
    return '';
  }

  const SIZE = { H1: 34, H2: 27, H3: 21, H4: 17 }; // stands in for the font size in a page that is not on screen
  function stubs(doc = document) {
    const live = doc === document;
    const found = new Map(), cache = new WeakMap(), here = normUrl(location.href);
    const count = el => {
      if (!cache.has(el)) cache.set(el, new Set([...el.querySelectorAll('a[href]')].map(x => normUrl(x.getAttribute('href'))).filter(u => u && isArticleUrl(u))).size);
      return cache.get(el);
    };
    let order = 0;
    for (const a of doc.querySelectorAll('a[href]')) {
      const url = normUrl(a.getAttribute('href'));
      if (!url || url === here || hostOf(url) !== hostOf(here) || !isArticleUrl(url)) continue;
      if (a.closest('nav,footer,[role="navigation"],[role="contentinfo"],[aria-hidden="true"]')) continue;
      const { el, text } = headline(a, url);
      const good = text.length >= 18 && text.length <= 220 && text.split(' ').length >= 4;
      const s = found.get(url) || { url, title: '', teaser: '', date: '', size: 0, order: order++, cards: [] };
      if (good && (!live || el.checkVisibility())) {
        const size = live ? parseFloat(getComputedStyle(el).fontSize) || 0 : SIZE[(el.closest('h1,h2,h3,h4') || el).tagName] || 16;
        if (!s.title || size > s.size + 1) { s.title = text; s.size = size; }
      }
      s.cards.push(cardOf(a, count));
      s.far = !mine(url); // edition.cnn.com linking to www.cnn.com: shown, but not fetched
      found.set(url, s);
    }
    const out = [], titles = new Set();
    for (const { cards, ...s } of found.values()) {
      if (!s.title || titles.has(s.title.toLowerCase())) continue;
      titles.add(s.title.toLowerCase());
      for (const c of cards) {
        s.teaser = s.teaser || teaserOf(c, s.title);
        const time = c.querySelector('time');
        s.date = s.date || (time && (time.getAttribute('datetime') || clean(time.textContent))) || (REL_TIME.exec(c.textContent || '') || [])[1] || '';
      }
      const d = /\/(20\d{2})[/-](\d{1,2})[/-](\d{1,2})(?:\/|-|$)/.exec(s.url);
      if (!s.date && d) s.date = `${d[1]}-${d[2].padStart(2, '0')}-${d[3].padStart(2, '0')}`;
      s.rank = s.order - Math.max(0, s.size - 16) * 1.5; // big headlines near the top come first
      out.push(s);
    }
    return out.sort((x, y) => x.rank - y.rank).slice(0, 80);
  }

  // A front page that has been open for a while shows old headlines. Ask the site for the page once
  // more and use that, unless it holds far fewer stories (some sites fill the page in later).
  const STALE_MS = 10 * 60000;
  async function newestStubs(fresh) {
    const now = stubs();
    if (!fresh || Date.now() - performance.timeOrigin < STALE_MS || isArticleUrl(location.href)) return now;
    try {
      const r = await fetch(location.href, { credentials: 'include', signal: AbortSignal.timeout(TIMEOUT_MS), headers: { Accept: 'text/html,application/xhtml+xml' } });
      if (!r.ok) return now;
      const again = stubs(new DOMParser().parseFromString(await r.text(), 'text/html'));
      return again.length >= now.length * 0.6 ? again : now;
    } catch { return now; }
  }

  // ---------------------------------------------------------------- a table of holdings

  function tableRows() {
    const out = [];
    for (const row of document.querySelectorAll('tr,[role="row"],main li,[role="main"] li')) {
      if (out.length >= 300 || row.closest('nav,header,footer,aside') || !row.checkVisibility()) continue;
      const links = [...row.querySelectorAll('a[href]')].slice(0, 8).map(a => a.getAttribute('href'));
      const texts = [...row.querySelectorAll('*')].filter(el => !el.children.length).map(el => clean(el.textContent)).filter(t => t && t.length <= 40).slice(0, 12);
      if (links.length || texts.length) out.push({ links, texts });
    }
    return out;
  }

  // ---------------------------------------------------------------- more articles, in the background

  class Blocked extends Error {}
  async function fetchArticle(url) {
    if (!mine(url)) throw new Error('on another site');
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
    try {
      const r = await fetch(url, { credentials: 'include', signal: ctl.signal, headers: { Accept: 'text/html,application/xhtml+xml' } });
      const html = await r.text();
      if ([401, 403, 429, 503].includes(r.status) || (html.length < 60000 && BLOCK.test(html))) throw new Blocked('the site refused');
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const doc = new DOMParser().parseFromString(html, 'text/html');
      const base = doc.createElement('base'); base.href = url; doc.head.prepend(base);
      return extract(doc, url);
    } catch (e) {
      if (e instanceof Blocked) throw e;
      throw new Error(e.name === 'AbortError' ? 'timed out' : /fetch/i.test(e.message) ? 'could not be reached' : e.message);
    } finally { clearTimeout(timer); }
  }

  chrome.runtime.onMessage.addListener((msg, _s, reply) => {
    if (!msg) return undefined;
    if (msg.type === 'ns-ping') reply({ ok: true });
    else if (msg.type === 'ns-collect') {
      newestStubs(msg.fresh).then(list => reply({ article: openArticle(), stubs: list, page: { url: location.href, title: clean(document.title), host: hostOf(location.href), site: brandOf(document) } })).catch(e => reply({ error: e.message }));
      return true; // the answer comes later
    } else if (msg.type === 'ns-holdings') {
      try { reply({ rows: tableRows() }); } catch (e) { reply({ error: e.message }); }
    }
    return undefined;
  });

  chrome.runtime.onConnect.addListener(port => {
    if (port.name !== 'ns-read') return;
    let off = false, blocked = 0;
    port.onDisconnect.addListener(() => { off = true; });
    const post = m => { if (!off) { try { port.postMessage(m); } catch { off = true; } } };
    port.onMessage.addListener(async msg => {
      const urls = [...(msg.urls || [])];
      await Promise.all(Array.from({ length: Math.min(msg.limit || 3, urls.length) }, async () => {
        while (urls.length && !off && blocked < 2) { // two refusals in total: take the hint and stop
          const url = urls.shift();
          try { post({ type: 'article', url, data: await fetchArticle(url) }); }
          catch (e) { if (e instanceof Blocked) blocked++; post({ type: 'article', url, error: e.message }); }
          await new Promise(r => setTimeout(r, PAUSE_MS + Math.random() * PAUSE_MS));
        }
      }));
      post({ type: 'done', stopped: blocked >= 2 });
    });
  });

  window.__newsSkimTest = { extract, stubs, openArticle, readOpenPage };
})();
