'use strict';
/* global S, $, esc, ico, plural, listed, ago, bestTime, title, stat, toneBadge, meter, topicsHtml, openBtn, emptyCard, exportBtns, render, renderHoldings, uniq, store,
   saveSettings, setStatus, setNotice, setProgress, updateScanBtn, updated, keepStory, savePool, snapshot, companiesIn,
   J, modelOn, newsTone, SKSite, SKSummary, SKSentiment, SKInsights, SKCharts, chrome */
// Skimming: the news site in the tab next to the panel (News), or all of your sites in one go
// (Portfolio and Market). Chrome asks you once per site. No site is built in.

const SITE_V = 1;
const SITES_KEPT = 12;
const HEADLINES_KEPT = 60;
const STORY_TTL_MS = 12 * 3600e3;
const ALL_SITES = 'https://*/*';
const WPM = 230;
// At most this many articles are read behind the scenes per site in 24 hours. Sites notice
// readers who open far more pages than a person would, and some pause such accounts.
const DAILY = 60;
const DAY_MS = 24 * 3600e3;

const SITE = {
  page: null,      // the tab next to the panel: {tabId, url, host, name, allowed, story, loading}
  shown: '',       // which site's skim is on screen
  pinned: '',      // a site you picked by hand, shown until the tab moves on
  article: null,   // summary of the article that is open in the tab
  reading: '',     // address being summarised right now
  openAll: false,
  skimNext: '',    // skim this site once its front page has loaded
  ticket: 0,
};

const originsFor = host => [`https://*.${host}/*`];
const readsBehind = host => (host in S.settings.readBehind ? S.settings.readBehind[host] : !SKSite.careful('https://' + host));
const digestOf = host => { const d = S.sites[host]; return d && d.v === SITE_V ? d : null; };
function readsLeft(host) {
  S.reads[host] = (S.reads[host] || []).filter(t => Date.now() - t < DAY_MS);
  return Math.max(0, DAILY - S.reads[host].length);
}
const nameOf = (host, own) => (digestOf(host) ? digestOf(host).name : SKSite.siteName('https://' + host, own));
const sameUrl = (a, b) => { const k = u => String(u || '').replace(/[?#].*$/, '').replace(/\/$/, ''); return k(a) === k(b); };

// ---------------------------------------------------------------- the tab next to the panel

async function tabBeside() {
  const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (active && !(active.url || '').startsWith(chrome.runtime.getURL(''))) return active;
  // in the full-size dashboard, the news page is the tab you used last
  const tabs = (await chrome.tabs.query({ currentWindow: true })).filter(t => /^https:/.test(t.url || ''));
  return tabs.sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0))[0] || null;
}

async function lookAtTab() {
  if (document.visibilityState === 'hidden') return;
  const ticket = ++SITE.ticket;
  const tab = await tabBeside();
  const url = tab && /^https:/.test(tab.url || '') ? tab.url : '';
  const allowed = !!url && await chrome.permissions.contains({ origins: [new URL(url).origin + '/*'] });
  if (ticket !== SITE.ticket) return; // something newer is on its way
  const host = SKSite.hostOf(url), before = SITE.page, news = S.view === 'site';
  SITE.page = url ? { tabId: tab.id, url, host, name: nameOf(host), allowed, story: SKSite.isArticleUrl(url), loading: tab.status !== 'complete' } : null;
  if (host && (!before || before.host !== host || !sameUrl(before.url, url))) SITE.shown = host;
  if (SITE.pinned && news) { SITE.shown = SITE.pinned; SITE.pinned = ''; }
  if (!SITE.shown) SITE.shown = (recentSites()[0] || {}).host || '';
  if (news) { renderSiteSettings(); render(); }
  const p = SITE.page;
  if (!p || !p.allowed || p.loading) return;
  if (p.story && S.settings.autoArticle && !(SITE.article && sameUrl(SITE.article.url, p.url))) readOpenArticle(p);
  else if (news && !p.story && SITE.skimNext === host && !S.scanning) skimSite();
}

let lookTimer = 0;
const lookSoon = () => { clearTimeout(lookTimer); lookTimer = setTimeout(lookAtTab, 250); };

async function askReader(tabId, message) {
  try { const r = await chrome.tabs.sendMessage(tabId, { type: 'ns-ping' }); if (!r || !r.ok) throw new Error('no reader'); }
  catch { await chrome.scripting.executeScript({ target: { tabId }, files: ['lib/site.js', 'lib/Readability.js', 'reader.js'] }); }
  const res = await chrome.tabs.sendMessage(tabId, message);
  if (!res || res.error) throw new Error((res && res.error) || 'The page did not answer. Reload it and try again.');
  return res;
}

function siteError(e) {
  const m = String(e && e.message || e);
  if (/Receiving end|Could not establish|message port closed|No tab with id|Frame with ID/i.test(m)) return 'Could not reach the page. Reload it and try again.';
  if (/showing error page/i.test(m)) return 'the page did not load';
  if (/Cannot access|permission|cannot be scripted/i.test(m)) return 'Chrome does not let extensions read this page.';
  return m;
}

// ---------------------------------------------------------------- one story

function storyFrom(stub, data, error) {
  const full = data && !data.locked && data.words >= 60;
  const name = stub.title || (data && data.title) || '(untitled)';
  const sum = data ? SKSummary.summarize(data.text, { title: name, description: data.description || stub.teaser }) : null;
  const a = {
    url: stub.url, title: name, teaser: stub.teaser || '', ts: bestTime(stub.date, data && data.date),
    section: (data && data.section) || '', tldr: (sum && sum.tldr) || stub.teaser || '',
    points: full ? sum.points : [], next: full ? sum.next : '',
    words: full ? data.words : 0, read: !!full, locked: !!(data && data.locked), error: error || '', at: data ? Date.now() : 0, label: '',
  };
  a.topic = SKSite.topicOf(a);
  if (/^(Markets|Business)$/.test(a.topic)) a.label = SKSentiment.scoreArticle({ title: a.title, teaser: a.tldr, body: full ? data.text : '' }).label;
  return a;
}

const wordCount = s => (String(s || '').match(/\S+/g) || []).length;
const skimWords = a => wordCount([a.title, a.tldr, ...a.points, a.next].join(' '));
const clock = words => { const s = words / WPM * 60; return s < 55 ? `${Math.max(5, Math.round(s / 5) * 5)} sec` : `${Math.round(s / 60)} min`; };

async function readOpenArticle(page, wanted) {
  if (SITE.reading === page.url) return;
  SITE.reading = page.url;
  if (S.view === 'site') render();
  try {
    let got = (await askReader(page.tabId, { type: 'ns-collect' })).article;
    if (!got || got.words < 120) { // many sites fill the page in after it has loaded
      await new Promise(r => setTimeout(r, 1500));
      got = (await askReader(page.tabId, { type: 'ns-collect' })).article || got;
    }
    if (SITE.reading !== page.url) return; // moved on to another page
    if (got) {
      SITE.article = { ...storyFrom({ url: got.url, title: got.title, date: got.date }, got), host: page.host, name: nameOf(page.host, got.site) };
      const d = digestOf(page.host), i = d ? d.stories.findIndex(x => sameUrl(x.url, got.url)) : -1;
      if (i >= 0 && SITE.article.read) { d.stories[i] = { ...SITE.article, title: d.stories[i].title }; saveSites(); }
      keepStory(SITE.article, page.host, SITE.article.name, got.text);
      savePool();
      if (wanted) setNotice('');
    } else if (wanted) setNotice('No article text found on this page.');
  } catch (e) { if (wanted) setNotice(siteError(e)); }
  finally { if (SITE.reading === page.url) SITE.reading = ''; if (S.view === 'site') S.animate = true; if (!S.scanning) render(); }
}

// ---------------------------------------------------------------- a whole front page

async function allowSite(page) {
  if (page.allowed) return true;
  const ok = await chrome.permissions.request({ origins: originsFor(page.host) }).catch(() => false);
  page.allowed = ok;
  if (!ok) setNotice(`Skimline cannot read ${page.host} until you allow it.`);
  return ok;
}

function startRun(text) {
  const run = { port: null, done: null, skim: null, from: 0, to: 1, t0: performance.now() };
  run.stop = () => endRun(run, 'Stopped. Results so far are kept.');
  S.run = run; S.scanning = true;
  updateScanBtn(); setProgress(0.06); setStatus(text);
  return run;
}

function endRun(run, text) {
  if (S.run !== run) return;
  S.run = null; S.scanning = false; updateScanBtn(); setProgress(0); setStatus(text || '');
  if (run.port) { try { run.port.disconnect(); } catch { /* closed */ } }
  if (run.done) run.done();
  if (run.skim) { run.skim.partial = false; run.skim.at = Date.now(); }
  if (run.skim || run.any) {
    saveSites();
    if (modelOn() && S.wait.size) J.snap = true; // after the model is done, see judgeAll()
    else { snapshot('portfolio'); snapshot('market'); }
    savePool();
  }
  S.animate = true;
  render();
}
const took = run => `${Math.max(0.1, (performance.now() - run.t0) / 1000).toFixed(1)}s`;

let drawTimer = 0;
const drawSoon = run => { if (!drawTimer) drawTimer = setTimeout(() => { drawTimer = 0; if (S.run === run) render(); }, 150); };

// News: the page in the tab next to the panel.
async function skimSite() {
  const page = SITE.page;
  if (!page) { setNotice('Open a news site in this window first.'); return; }
  if (!await allowSite(page)) return;
  SITE.skimNext = '';
  if (page.story) { await readOpenArticle(page, true); if (SITE.article && sameUrl(SITE.article.url, page.url)) return; }
  const run = startRun(`Skimming ${page.name}\u2026`);
  SITE.shown = page.host;
  try {
    const d = await skimPage(page, run);
    if (!d && S.run === run) setNotice(`No stories found on this page. Try the front page of ${page.host}, or open an article.`);
    endRun(run, d ? `${plural(d.stories.length, 'story', 'stories')} from ${d.name} in ${took(run)}` : '');
  } catch (e) { if (S.run === run) { endRun(run); setNotice(siteError(e)); } }
}

// One page of headlines, then the stories worth reading. A page without stories changes nothing.
async function skimPage(page, run) {
  const { host, tabId } = page, behind = readsBehind(host), old = digestOf(host);
  const res = await askReader(tabId, { type: 'ns-collect', fresh: behind });
  if (S.run !== run || !res.stubs.length) return null;
  const name = SKSite.siteName('https://' + host, res.page.site);
  const keep = new Map((old ? old.stories : []).filter(x => x.at && !x.error && Date.now() - x.at < STORY_TTL_MS).map(x => [x.url, x]));
  const stubs = res.stubs.slice(0, HEADLINES_KEPT);
  const d = run.skim = { v: SITE_V, host, name, url: res.page.url, at: Date.now(), partial: true, behind, stopped: false, failed: 0, capped: 0,
    stories: stubs.map(s => (keep.has(s.url) ? { ...keep.get(s.url), title: s.title } : storyFrom(s, null))) };
  d.stories.forEach(a => { if (!keep.has(a.url)) keepStory(a, host, name); });
  d.lead = Math.max(1, Math.min(stubs.length, S.settings.siteMax));
  S.sites[host] = d;
  render();
  // Stories about your holdings are read first, wherever they are on the page. Then from the top.
  const own = s => { const c = companiesIn(s); return [...c.focus, ...c.mentions].some(t => S.holdings.includes(t)); };
  const near = stubs.filter(s => !s.far), first = near.filter(own);
  const pick = uniq([...first, ...near]).slice(0, S.settings.siteMax);
  let need = behind ? pick.filter(s => !keep.has(s.url)) : [];
  const left = readsLeft(host);
  d.capped = Math.max(0, need.length - left);
  need = need.slice(0, left);
  if (need.length) await readStories(page, need, d, run);
  if (S.run !== run) return null;
  d.partial = false; d.at = Date.now();
  run.skim = null; run.any = true;
  return d;
}

function readStories(page, stubs, d, run) {
  const byUrl = new Map(stubs.map(s => [s.url, s]));
  let got = 0;
  return new Promise(resolve => {
    run.done = resolve;
    const port = run.port = chrome.tabs.connect(page.tabId, { name: 'ns-read' });
    port.onMessage.addListener(msg => {
      if (S.run !== run) return;
      if (msg.type === 'done') { d.stopped = msg.stopped; port.disconnect(); resolve(); return; }
      const stub = byUrl.get(msg.url), i = d.stories.findIndex(x => x.url === msg.url);
      got++;
      S.reads[d.host].push(Date.now());
      if (msg.error) d.failed++;
      if (stub && i >= 0) {
        const a = d.stories[i] = storyFrom(stub, msg.data, msg.error);
        keepStory(a, d.host, d.name, a.read ? msg.data.text : '');
      }
      setProgress(run.from + (run.to - run.from) * (0.1 + 0.9 * got / stubs.length));
      setStatus(`${d.name}: reading ${got} of ${stubs.length}\u2026`);
      drawSoon(run);
    });
    port.onDisconnect.addListener(() => { if (got < stubs.length) d.failed += stubs.length - got; resolve(); });
    port.postMessage({ urls: stubs.map(s => s.url), limit: 3 });
  });
}

// ---------------------------------------------------------------- all of your sites

// Every site you have skimmed and still allow, with a tab that shows one of its list pages, if any.
async function mySites() {
  const tabs = (await chrome.tabs.query({})).filter(t => /^https:/.test(t.url || '') && t.status === 'complete').sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0));
  const out = [];
  for (const d of recentSites()) {
    if (!await chrome.permissions.contains({ origins: [new URL(d.url).origin + '/*'] })) continue;
    out.push({ d, tab: tabs.find(t => SKSite.hostOf(t.url) === d.host && !SKSite.isArticleUrl(t.url)) || null });
  }
  return out;
}

async function loaded(tabId, host) {
  for (let i = 0; i < 80; i++) {
    await new Promise(r => setTimeout(r, 250));
    const t = await chrome.tabs.get(tabId);
    if (t.status === 'complete' && SKSite.hostOf(t.url) === host) { await new Promise(r => setTimeout(r, 700)); return t; } // many sites add stories right after loading
  }
  throw new Error('the page took too long to load');
}

/**
 * Portfolio and Market: skim your sites again, one after another.
 * @param {boolean} all    also the ones that are not open: they share one background tab, closed at the end
 * @param {boolean} quiet  started by the timer, so no messages about sites that are not open
 */
async function scanSites(all, quiet) {
  const sites = await mySites(), todo = all ? sites : sites.filter(x => x.tab);
  if (S.scanning) return;
  if (!todo.length) {
    if (!quiet) setNotice(!sites.length ? 'Skim a news site first: open one in this window and press the skim button under News.' : 'None of your news sites is open in a tab right now. Open one, or press \u201cRefresh all\u201d.');
    return;
  }
  const run = startRun('Skimming your news sites\u2026'), failed = [];
  let spare = null, n = 0, ok = 0;
  try {
    for (const [i, { d, tab }] of todo.entries()) {
      run.from = i / todo.length; run.to = (i + 1) / todo.length; run.done = run.port = null;
      setProgress(run.from + 0.04); setStatus(`Skimming ${d.name}\u2026`);
      try {
        let t = tab;
        if (!t) {
          spare = spare ? await chrome.tabs.update(spare.id, { url: d.url }) : await chrome.tabs.create({ url: d.url, active: false });
          t = await loaded(spare.id, d.host);
        }
        if (S.run !== run) return;
        const got = await skimPage({ tabId: t.id, host: d.host, name: d.name }, run);
        if (S.run !== run) return;
        if (got) { ok++; n += got.stories.length; } else failed.push(`${d.name} (no stories on the page)`);
      } catch (e) {
        if (S.run !== run) return;
        if (run.skim) { run.skim.partial = false; run.skim = null; run.any = true; }
        failed.push(`${d.name} (${siteError(e)})`);
      }
    }
  } finally {
    if (spare) chrome.tabs.remove(spare.id).catch(() => {});
    endRun(run, ok ? `${plural(n, 'story', 'stories')} from ${plural(ok, 'site')} in ${took(run)}` : '');
  }
  if (failed.length) setNotice(`Could not skim ${listed(failed)}. ${failed.length === 1 ? 'Its' : 'Their'} earlier stories are kept.`);
}

const recentSites = () => Object.values(S.sites).filter(d => d.v === SITE_V).sort((a, b) => b.at - a.at);
function saveSites() {
  S.sites = Object.fromEntries(recentSites().slice(0, SITES_KEPT).map(d => [d.host, d]));
  return store({ sites: S.sites });
}

// ---------------------------------------------------------------- drawing

// Figures in bold, so the eye lands on them. Works on text that is already escaped.
const FIGURES = /(?:[$\u20ac\u00a3\u00a5]\s?\d+(?:,\d{3})*(?:\.\d+)?(?:\s?(?:million|billion|trillion|bn|[mbk])\b)?|\b\d+(?:,\d{3})*(?:\.\d+)?\s?(?:%|(?:percent|per cent|million|billion|trillion|basis points)\b))/gi;
const bold = s => esc(s).replace(FIGURES, m => `<b>${m}</b>`);
const pointsHtml = a => `<ul class="kp">${a.points.map(p => `<li>${bold(p)}</li>`).join('')}</ul>${a.next ? `<div class="next"><b>Looking ahead</b>${bold(a.next)}</div>` : ''}`;
const lockBadge = '<span class="badge lock" data-tip="The site only shows part of this article">Preview only</span>';

function articleHtml(a) {
  const tone = newsTone(a);
  const text = [a.words ? `${a.words.toLocaleString()} words, about ${clock(a.words)} to read. This takes ${clock(skimWords(a))}.` : '', 'Sentences are picked from the article, not rewritten.'].filter(Boolean).join(' ');
  return `<section class="card pad summary" style="margin-bottom:var(--gap)"><div class="meta"><span class="badge new">Open now</span><span class="badge">${esc(a.topic)}</span>${tone.badges}${a.locked ? lockBadge : ''}<span class="when">${a.ts ? ago(a.ts) : esc(a.name)}</span></div>
    <h2>${esc(a.title)}</h2>${a.tldr ? `<p class="one">${bold(a.tldr)}</p>` : ''}${a.points.length ? pointsHtml(a) : `<p class="kp-empty">${a.locked ? 'The site only shows you a preview of this article. Sign in there to get the full summary.' : 'There was not enough text here for key points.'}</p>`}
    ${tone.more}${exportBtns.replaceAll('data-act', 'data-what="article" data-act')}<p class="fine">${text}</p></section>`;
}

function siteCard(a) {
  const open = SITE.openAll !== S.expanded.has(a.url); // "show all" flips what a click means
  const tone = newsTone(a), state = a.locked ? lockBadge : a.read ? '' : `<span class="badge" data-tip="${a.error ? 'Could not read it: ' + esc(a.error) : 'From the headline and preview on the page'}">Headline</span>`;
  return `<article class="art${open ? ' open-kp' : ''}" data-url="${esc(a.url)}" tabindex="0" aria-expanded="${open}">
    <div class="meta"><span class="badge">${esc(a.topic)}</span>${tone.badges}${state}<span class="when">${[a.words ? clock(a.words) : '', a.ts ? ago(a.ts) : ''].filter(Boolean).join(' \u00b7 ')}</span>${openBtn(a.url)}</div>
    <h3 class="art-title">${esc(a.title)}</h3>${a.tldr ? `<p class="gist"${open ? ' style="display:block"' : ''}>${bold(a.tldr)}</p>` : ''}
    ${open ? (a.points.length ? pointsHtml(a) : `<div class="kp-empty">Only the headline and preview were read. Open the article and its summary appears here.</div>`) + tone.more : ''}</article>`;
}

const siteStory = url => { const d = digestOf(SITE.shown); return d && d.stories.find(x => x.url === url); };

function siteStoriesHtml() {
  const d = digestOf(SITE.shown), f = S.filter.trim().toLowerCase();
  const hit = a => (!S.topic || a.topic === S.topic) && (!f || [a.title, a.tldr, ...a.points].join(' ').toLowerCase().includes(f));
  const main = d.stories.filter((a, i) => (i < d.lead || a.read) && hit(a)), more = d.stories.filter((a, i) => !(i < d.lead || a.read) && hit(a));
  const on = [f && `\u201c${esc(S.filter.trim())}\u201d`, S.topic && esc(S.topic)].filter(Boolean).join(' + ');
  return `<section class="stories" id="stories"><div class="filter-note" style="margin:16px 0 0"><h2 class="sec">Stories<span>${on ? `${main.length + more.length} of ${d.stories.length}: ${on}` : main.length}</span></h2>
      ${on ? '<button class="link" data-act="clear-filter">Show all</button>' : `<button class="link" data-act="open-all">${SITE.openAll ? 'Hide key points' : 'Show all key points'}</button>`}</div>
    <div class="list">${main.map(siteCard).join('') || '<div class="none">No stories match.</div>'}</div>
    ${more.length ? `<details class="fold" data-fold="more"${S.open.more || on ? ' open' : ''}><summary>More headlines (${more.length})</summary><div class="neutral-list">${more.map(siteCard).join('')}</div></details>` : ''}</section>`;
}

function digestHtml(d) {
  const read = d.stories.filter(a => a.read), top = d.stories[0];
  const words = read.reduce((n, a) => n + a.words, 0), saved = words - read.reduce((n, a) => n + skimWords(a), 0);
  const topics = new Map();
  for (const a of d.stories) topics.set(a.topic, (topics.get(a.topic) || 0) + 1);
  const list = [...topics].map(([name, n]) => ({ name, n })).sort((a, b) => (a.name === 'Other') - (b.name === 'Other') || b.n - a.n);
  const locked = d.stories.filter(a => a.locked).length;
  const note = d.partial ? '' : d.capped ? `Daily stop: Skimline reads at most ${DAILY} articles a day per site in the background, so your account there is not mistaken for a robot. ${plural(d.capped, 'story', 'stories')} here ${d.capped === 1 ? 'is' : 'are'} headline only.` : d.stopped ? `${esc(d.host)} stopped answering after ${plural(read.length, 'article')}, so the rest are headlines only. Try again later.`
    : !d.behind ? `Headlines and previews only on ${esc(d.host)}: subscription sites often forbid automatic reading, and it could use up your free articles. Open a story and it is summarised here. <button class="link" data-act="read-behind">Read them in the background anyway</button>`
      : locked >= 3 ? `${locked} of these are subscriber articles, so only their previews were used. Open one while signed in to get the full summary.` : '';
  return `<div class="stats">${stat('Stories', d.stories.length, `${read.length} read in full`, 'news', '#stories')}${stat('Time saved', saved > 0 ? clock(saved) : '\u2013', words ? `${clock(words)} of reading` : 'none read in full', 'clock', '#stories')}
      ${stat('Topics', list.length, `Most: ${esc(list[0].name)}`, 'layers', '.topics')}${stat('Previews', d.stories.length - read.length, 'open one to read it', 'book', '#stories')}</div>
    ${note ? `<div class="section-note">${note}</div>` : ''}
    <div class="bento"><button class="card hero${list.length < 2 ? ' whole' : ''}" data-jump="${esc(top.url)}" aria-label="Show the top story"><span class="hero-text">Top story on ${esc(d.name)}<span class="hero-tk name">${esc(top.title)}</span>${top.tldr ? `<span class="hero-co">${esc(top.tldr)}</span>` : ''}</span>
        ${SKCharts.gauge({ size: 124, value: String(read.length), share: read.length / d.stories.length * 100, caption: 'read in full' })}</button>
      ${topicsHtml(list).replace('topics"', 'topics half"')}
      <section class="card pad first whole">${title('The rest in short', `Skimmed ${ago(d.at)}`)}<ol class="rows">${d.stories.slice(1, 6).map((a, i) => `<li data-jump="${esc(a.url)}" tabindex="0" role="button"><span class="tile-ico">${i + 2}</span><div class="who"><div class="t" style="margin:0">${esc(a.title)}</div>${a.tldr ? `<div class="s">${bold(a.tldr)}</div>` : ''}</div></li>`).join('')}</ol>${exportBtns.replace('class="btns"', 'class="btns" style="margin-top:14px"')}</section></div>
    ${siteStoriesHtml()}`;
}

function renderSite(main) {
  S.analysis = null;
  const p = SITE.page, d = digestOf(SITE.shown), here = p && p.host === SITE.shown;
  const recent = recentSites();
  $('#tools').hidden = !recent.length || (recent.length === 1 && recent[0].host === SITE.shown);
  $('#recent').innerHTML = uniq([here ? p.host : '', ...recent.map(x => x.host)]).map(h => `<button class="chip" data-site="${esc(h)}" aria-pressed="${h === SITE.shown}">${esc(nameOf(h))}</button>`).join('');

  const out = [];
  const art = here && p.story && SITE.article && sameUrl(SITE.article.url, p.url) ? SITE.article : null;
  if (art) out.push(articleHtml(art));
  if (here && !art) {
    const n = esc(p.name);
    if (!p.allowed) {
      out.push(emptyCard('globe', `Skim ${n}`, `<p>Chrome will ask once if Skimline may read ${esc(p.host)}. Everything is read and summarised on this computer. Nothing is sent anywhere.</p>`,
        `<button class="btn primary" data-act="scan">${p.story ? 'Allow and summarise' : 'Allow and skim'}</button>`));
    } else if (SITE.reading === p.url) out.push(emptyCard('book', 'Summarising this article\u2026', '', ''));
    else if (p.story && !d) out.push(emptyCard('book', 'You have an article open', '<p>Get its main points in a few lines.</p>', '<button class="btn primary" data-act="scan">Summarise it</button><button class="btn" data-act="front">Skim the front page</button>'));
    else if (!d) out.push(emptyCard('globe', `Skim ${n}`, `<p>${readsBehind(p.host) ? 'It reads the top stories on this page in the background and gives you the main points of each, with no extra tabs.' : 'It pulls the headlines and previews from this page. Open any story and its summary appears here.'}</p>`, '<button class="btn primary" data-act="scan">Skim now</button>'));
  }
  if (d) out.push(digestHtml(d));
  else if (art) out.push(emptyCard('globe', `Want the rest of ${esc(p.name)}?`, '<p>Skim the front page to see every story in short.</p>', '<button class="btn primary" data-act="front">Skim the front page</button>'));
  else if (!here) {
    out.push(emptyCard('globe', 'Skim any news site', '<ol><li>Open a news site you like in this window.</li><li>Press <b>Skim</b> here. Chrome asks once per site.</li><li>Open any article and its main points show up here.</li></ol>', ''));
  }
  main.innerHTML = out.join('');
}

// ---------------------------------------------------------------- actions and settings

// A story opens in the tab next to the panel, so reading never piles up tabs.
async function openArticle(url, background) {
  const tab = background ? null : await tabBeside();
  return tab ? chrome.tabs.update(tab.id, { url, active: true }) : chrome.tabs.create({ url, active: !background });
}

function siteAction(a) {
  const p = SITE.page;
  if (a === 'open-all') { SITE.openAll = !SITE.openAll; S.expanded.clear(); render(); }
  else if (a === 'front' && p) { SITE.skimNext = p.host; chrome.tabs.update(p.tabId, { url: new URL(p.url).origin + '/' }); }
  else if (a === 'read-behind') {
    S.settings.readBehind = { ...S.settings.readBehind, [SITE.shown]: true };
    saveSettings(); renderSiteSettings();
    if (p && p.host === SITE.shown && !p.story) skimSite(); else setNotice(`Saved. Open the front page of ${SITE.shown} and skim again.`);
  }
}

const siteNote = what => (what === 'article' ? SITE.article && SKInsights.articleNote(SITE.article) : digestOf(SITE.shown) && SKInsights.siteBriefing(digestOf(SITE.shown)));

async function renderSiteSettings() {
  const host = SITE.shown || (SITE.page && SITE.page.host);
  $('#bgRow').hidden = !host;
  if (host) {
    $('#bgName').textContent = `Read articles in the background on ${host}`;
    const used = DAILY - readsLeft(host);
    $('#bgHelp').textContent = `${SKSite.careful('https://' + host) ? 'Off to start with: this site may not want it' : 'Up to the number below, a few at a time'}. ${used} of ${DAILY} read in the last 24 hours.`;
    $('#setBg').checked = readsBehind(host);
  }
  const { origins = [] } = await chrome.permissions.getAll();
  const name = o => (o === ALL_SITES ? 'Every site' : o.replace(/^https:\/\/(\*\.)?|\/\*$/g, ''));
  $('#allowed').innerHTML = origins.map(o => `<span class="chip">${esc(name(o))}<button data-origin="${esc(o)}" aria-label="Stop reading ${esc(name(o))}">\u00d7</button></span>`).join('') +
    (origins.includes(ALL_SITES) ? '' : '<button class="link" data-origin-all>Allow every site</button>');
}

function bindSite() {
  chrome.tabs.onActivated.addListener(lookSoon);
  chrome.tabs.onUpdated.addListener((id, ch) => { if (ch.url || ch.status) lookSoon(); });
  chrome.permissions.onAdded.addListener(lookSoon);
  chrome.permissions.onRemoved.addListener(lookSoon);
  document.addEventListener('visibilitychange', lookSoon);
  $('#recent').addEventListener('click', e => { const b = e.target.closest('[data-site]'); if (b) { SITE.shown = b.dataset.site; SITE.pinned = ''; S.topic = ''; S.animate = true; renderSiteSettings(); render(); } });
  $('#setAutoArticle').addEventListener('change', e => { S.settings.autoArticle = e.target.checked; saveSettings(); lookSoon(); });
  $('#setBg').addEventListener('change', e => { S.settings.readBehind = { ...S.settings.readBehind, [SITE.shown || SITE.page.host]: e.target.checked }; saveSettings(); });
  $('#allowed').addEventListener('click', async e => {
    const rm = e.target.closest('[data-origin]');
    if (rm) await chrome.permissions.remove({ origins: [rm.dataset.origin] });
    else if (e.target.closest('[data-origin-all]')) await chrome.permissions.request({ origins: [ALL_SITES] });
    else return;
    renderSiteSettings();
  });
}
