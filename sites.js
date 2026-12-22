'use strict';
/* global S, $, esc, ico, plural, ago, bestTime, title, stat, toneBadge, meter, topicsHtml, openBtn, emptyCard, exportBtns, render, uniq, store, saveSettings,
   setStatus, setNotice, setProgress, updateScanBtn, TRSite, TRSummary, TRSentiment, TRInsights, TRCharts, chrome */
// "Any site": skims the news site in the tab next to the panel. Chrome asks you once per site.

const SITE_V = 1;
const SITES_KEPT = 8;
const HEADLINES_KEPT = 60;
const STORY_TTL_MS = 12 * 3600e3;
const ALL_SITES = 'https://*/*';
const WPM = 230;

const SITE = {
  page: null,      // the tab next to the panel: {tabId, url, host, name, allowed, story, loading}
  shown: '',       // which site's skim is on screen
  article: null,   // summary of the article that is open in the tab
  reading: '',     // address being summarised right now
  openAll: false,
  skimNext: '',    // skim this site once its front page has loaded
  ticket: 0,
};

const originsFor = host => [`https://*.${host}/*`];
const readsBehind = host => (host in S.settings.readBehind ? S.settings.readBehind[host] : !TRSite.careful('https://' + host));
const digestOf = host => { const d = S.sites[host]; return d && d.v === SITE_V ? d : null; };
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
  if (S.view !== 'site' || document.visibilityState === 'hidden') return;
  const ticket = ++SITE.ticket;
  const tab = await tabBeside();
  const url = tab && /^https:/.test(tab.url || '') ? tab.url : '';
  const allowed = !!url && await chrome.permissions.contains({ origins: [new URL(url).origin + '/*'] });
  if (ticket !== SITE.ticket || S.view !== 'site') return; // something newer is on its way
  const host = TRSite.hostOf(url), before = SITE.page;
  SITE.page = url ? { tabId: tab.id, url, host, name: TRSite.siteName(url), allowed, story: TRSite.isArticleUrl(url), loading: tab.status !== 'complete' } : null;
  if (host && (!before || before.host !== host || !sameUrl(before.url, url))) SITE.shown = host;
  if (!SITE.shown) SITE.shown = (recentSites()[0] || {}).host || '';
  renderSiteSettings();
  render();
  const p = SITE.page;
  if (!p || !p.allowed || p.loading) return;
  if (p.story && S.settings.autoArticle && !(SITE.article && sameUrl(SITE.article.url, p.url))) readOpenArticle(p);
  else if (!p.story && SITE.skimNext === host && !S.scanning) skimSite();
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
  if (/Cannot access|permission|cannot be scripted/i.test(m)) return 'Chrome does not let extensions read this page.';
  return m;
}

// ---------------------------------------------------------------- one story

function storyFrom(stub, data, error) {
  const full = data && !data.locked && data.words >= 60;
  const name = stub.title || (data && data.title) || '(untitled)';
  const sum = data ? TRSummary.summarize(data.text, { title: name, description: data.description || stub.teaser }) : null;
  const a = {
    url: stub.url, title: name, teaser: stub.teaser || '', ts: bestTime(stub.date, data && data.date),
    section: (data && data.section) || '', tldr: (sum && sum.tldr) || stub.teaser || '',
    points: full ? sum.points : [], next: full ? sum.next : '',
    words: full ? data.words : 0, read: !!full, locked: !!(data && data.locked), error: error || '', at: data ? Date.now() : 0, label: '',
  };
  a.topic = TRSite.topicOf(a);
  if (/^(Markets|Business)$/.test(a.topic)) a.label = TRSentiment.scoreArticle({ title: a.title, teaser: a.tldr, body: full ? data.text : '' }).label;
  return a;
}

const wordCount = s => (String(s || '').match(/\S+/g) || []).length;
const skimWords = a => wordCount([a.title, a.tldr, ...a.points, a.next].join(' '));
const clock = words => { const s = words / WPM * 60; return s < 55 ? `${Math.max(5, Math.round(s / 5) * 5)} sec` : `${Math.round(s / 60)} min`; };

async function readOpenArticle(page, wanted) {
  if (SITE.reading === page.url) return;
  SITE.reading = page.url;
  render();
  try {
    let got = (await askReader(page.tabId, { type: 'ns-collect' })).article;
    if (!got || got.words < 120) { // many sites fill the page in after it has loaded
      await new Promise(r => setTimeout(r, 1500));
      got = (await askReader(page.tabId, { type: 'ns-collect' })).article || got;
    }
    if (SITE.reading !== page.url) return; // moved on to another page
    if (got) {
      SITE.article = { ...storyFrom({ url: got.url, title: got.title, date: got.date }, got), host: page.host, name: page.name };
      const d = digestOf(page.host), i = d ? d.stories.findIndex(x => sameUrl(x.url, got.url)) : -1;
      if (i >= 0 && SITE.article.read) { d.stories[i] = { ...SITE.article, title: d.stories[i].title }; saveSites(); }
      setNotice('');
    } else if (wanted) setNotice('No article text found on this page.');
  } catch (e) { if (wanted) setNotice(siteError(e)); }
  finally { if (SITE.reading === page.url) SITE.reading = ''; if (S.view === 'site') { S.animate = true; render(); } }
}

// ---------------------------------------------------------------- a whole front page

async function allowSite(page) {
  if (page.allowed) return true;
  const ok = await chrome.permissions.request({ origins: originsFor(page.host) }).catch(() => false);
  page.allowed = ok;
  if (!ok) setNotice(`News Skimmer cannot read ${page.host} until you allow it.`);
  return ok;
}

async function skimSite() {
  let page = SITE.page;
  if (!page) { setNotice('Open a news site in this window first.'); return; }
  if (!await allowSite(page)) return;
  SITE.skimNext = '';
  if (page.story) { await readOpenArticle(page, true); if (SITE.article && sameUrl(SITE.article.url, page.url)) return; }

  const t0 = performance.now(), host = page.host, behind = readsBehind(host);
  const run = { view: 'site', port: null };
  const old = digestOf(host);
  let d = null;
  const finish = stopped => {
    if (S.run !== run) return;
    S.run = null; S.scanning = false; updateScanBtn(); setProgress(0);
    if (run.port) { try { run.port.disconnect(); } catch { /* closed */ } }
    if (run.done) run.done();
    if (d) {
      d.partial = false; d.at = Date.now();
      const secs = Math.max(0.1, (performance.now() - t0) / 1000).toFixed(1);
      setStatus(stopped ? 'Stopped. Results so far are kept.' : `${plural(d.stories.length, 'story', 'stories')} from ${page.name} in ${secs}s`);
      saveSites();
    }
    S.animate = true;
    if (S.view === 'site') render();
  };
  run.stop = () => finish(true);
  S.run = run; S.scanning = true; SITE.shown = host; updateScanBtn(); setProgress(0.06); setStatus(`Skimming ${page.name}\u2026`);
  try {
    const res = await askReader(page.tabId, { type: 'ns-collect' });
    if (S.run !== run) return;
    if (!res.stubs.length) { finish(); setStatus(''); setNotice(`No stories found on this page. Try the front page of ${host}, or open an article.`); return; }
    const keep = new Map((old ? old.stories : []).filter(x => x.read && Date.now() - x.at < STORY_TTL_MS).map(x => [x.url, x]));
    const stubs = res.stubs.slice(0, HEADLINES_KEPT);
    d = { v: SITE_V, host, name: page.name, url: res.page.url, at: Date.now(), partial: true, behind, stopped: false, failed: 0,
      stories: stubs.map(s => (keep.has(s.url) ? { ...keep.get(s.url), title: s.title } : storyFrom(s, null))) };
    const lead = stubs.filter(s => !s.far).slice(0, S.settings.siteMax);
    d.lead = Math.max(1, Math.min(stubs.length, S.settings.siteMax));
    S.sites[host] = d;
    render();
    const need = behind ? lead.filter(s => !keep.has(s.url)) : [];
    if (need.length) await readStories(page.tabId, need, d, run);
    finish();
  } catch (e) {
    if (S.run !== run) return;
    finish(); setStatus(''); setNotice(siteError(e));
  }
}

function readStories(tabId, stubs, d, run) {
  const byUrl = new Map(stubs.map(s => [s.url, s]));
  let got = 0, timer = 0;
  return new Promise(resolve => {
    run.done = resolve;
    const port = run.port = chrome.tabs.connect(tabId, { name: 'ns-read' });
    port.onMessage.addListener(msg => {
      if (S.run !== run) return;
      if (msg.type === 'done') { d.stopped = msg.stopped; resolve(); return; }
      const stub = byUrl.get(msg.url), i = d.stories.findIndex(x => x.url === msg.url);
      got++;
      if (msg.error) d.failed++;
      if (stub && i >= 0) d.stories[i] = storyFrom(stub, msg.data, msg.error);
      setProgress(0.1 + 0.9 * got / stubs.length);
      setStatus(`Reading ${got} of ${stubs.length}\u2026`);
      if (!timer) timer = setTimeout(() => { timer = 0; if (S.run === run && S.view === 'site') render(); }, 150);
    });
    port.onDisconnect.addListener(() => { if (got < stubs.length) d.failed += stubs.length - got; resolve(); });
    port.postMessage({ urls: stubs.map(s => s.url), limit: 3 });
  });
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
  const text = [a.words ? `${a.words.toLocaleString()} words, about ${clock(a.words)} to read. This takes ${clock(skimWords(a))}.` : '', 'Sentences are picked from the article, not rewritten.'].filter(Boolean).join(' ');
  return `<section class="card pad summary" style="margin-bottom:var(--gap)"><div class="meta"><span class="badge new">Open now</span><span class="badge">${esc(a.topic)}</span>${a.label && a.label !== 'neu' ? toneBadge(a.label) : ''}${a.locked ? lockBadge : ''}<span class="when">${a.ts ? ago(a.ts) : esc(a.name)}</span></div>
    <h2>${esc(a.title)}</h2>${a.tldr ? `<p class="one">${bold(a.tldr)}</p>` : ''}${a.points.length ? pointsHtml(a) : `<p class="kp-empty">${a.locked ? 'The site only shows you a preview of this article. Sign in there to get the full summary.' : 'There was not enough text here for key points.'}</p>`}
    ${exportBtns.replaceAll('data-act', 'data-what="article" data-act')}<p class="fine">${text}</p></section>`;
}

function siteCard(a) {
  const open = SITE.openAll !== S.expanded.has(a.url); // "show all" flips what a click means
  const state = a.locked ? lockBadge : a.read ? '' : `<span class="badge" data-tip="${a.error ? 'Could not read it: ' + esc(a.error) : 'From the headline and preview on the page'}">Headline</span>`;
  return `<article class="art${open ? ' open-kp' : ''}" data-url="${esc(a.url)}" tabindex="0" aria-expanded="${open}">
    <div class="meta"><span class="badge">${esc(a.topic)}</span>${a.label && a.label !== 'neu' ? toneBadge(a.label) : ''}${state}<span class="when">${[a.words ? clock(a.words) : '', a.ts ? ago(a.ts) : ''].filter(Boolean).join(' \u00b7 ')}</span>${openBtn(a.url)}</div>
    <h3 class="art-title">${esc(a.title)}</h3>${a.tldr ? `<p class="gist"${open ? ' style="display:block"' : ''}>${bold(a.tldr)}</p>` : ''}
    ${open ? (a.points.length ? pointsHtml(a) : `<div class="kp-empty">Only the headline and preview were read. Open the article and its summary appears here.</div>`) : ''}</article>`;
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
  const note = d.partial ? '' : d.stopped ? `${esc(d.host)} stopped answering after ${plural(read.length, 'article')}, so the rest are headlines only. Try again later.`
    : !d.behind ? `Headlines and previews only on ${esc(d.host)}: subscription sites often forbid automatic reading, and it could use up your free articles. Open a story and it is summarised here. <button class="link" data-act="read-behind">Read them in the background anyway</button>`
      : locked >= 3 ? `${locked} of these are subscriber articles, so only their previews were used. Open one while signed in to get the full summary.` : '';
  return `<div class="stats">${stat('Stories', d.stories.length, `${read.length} read in full`, 'news', '#stories')}${stat('Time saved', saved > 0 ? clock(saved) : '\u2013', words ? `${clock(words)} of reading` : 'none read in full', 'clock', '#stories')}
      ${stat('Topics', list.length, `Most: ${esc(list[0].name)}`, 'layers', '.topics')}${stat('Previews', d.stories.length - read.length, 'open one to read it', 'book', '#stories')}</div>
    ${note ? `<div class="section-note">${note}</div>` : ''}
    <div class="bento"><button class="card hero${list.length < 2 ? ' whole' : ''}" data-jump="${esc(top.url)}" aria-label="Show the top story"><span class="hero-text">Top story on ${esc(d.name)}<span class="hero-tk name">${esc(top.title)}</span>${top.tldr ? `<span class="hero-co">${esc(top.tldr)}</span>` : ''}</span>
        ${TRCharts.gauge({ size: 124, value: String(read.length), share: read.length / d.stories.length * 100, caption: 'read in full' })}</button>
      ${topicsHtml(list).replace('topics"', 'topics half"')}
      <section class="card pad first whole">${title('The rest in short', `Skimmed ${ago(d.at)}`)}<ol class="rows">${d.stories.slice(1, 6).map((a, i) => `<li data-jump="${esc(a.url)}" tabindex="0" role="button"><span class="tile-ico">${i + 2}</span><div class="who"><div class="t" style="margin:0">${esc(a.title)}</div>${a.tldr ? `<div class="s">${bold(a.tldr)}</div>` : ''}</div></li>`).join('')}</ol>${exportBtns.replace('class="btns"', 'class="btns" style="margin-top:14px"')}</section></div>
    ${siteStoriesHtml()}`;
}

function renderSite(main) {
  S.analysis = null;
  const p = SITE.page, d = digestOf(SITE.shown), here = p && p.host === SITE.shown;
  const recent = recentSites();
  $('#tools').hidden = !recent.length || (recent.length === 1 && recent[0].host === SITE.shown);
  $('#recent').innerHTML = uniq([here ? p.host : '', ...recent.map(x => x.host)]).map(h => `<button class="chip" data-site="${esc(h)}" aria-pressed="${h === SITE.shown}">${esc(TRSite.siteName('https://' + h))}</button>`).join('');

  const out = [];
  const art = here && p.story && SITE.article && sameUrl(SITE.article.url, p.url) ? SITE.article : null;
  if (art) out.push(articleHtml(art));
  if (here && !art) {
    const n = esc(p.name);
    if (!p.allowed) {
      out.push(emptyCard('globe', `Skim ${n}`, `<p>Chrome will ask once if News Skimmer may read ${esc(p.host)}. Everything is read and summarised on this computer. Nothing is sent anywhere.</p>`,
        `<button class="btn primary" data-act="scan">${p.story ? 'Allow and summarise' : 'Allow and skim'}</button>`));
    } else if (SITE.reading === p.url) out.push(emptyCard('book', 'Summarising this article\u2026', '', ''));
    else if (p.story && !d) out.push(emptyCard('book', 'You have an article open', '<p>Get its main points in a few lines.</p>', '<button class="btn primary" data-act="scan">Summarise it</button><button class="btn" data-act="front">Skim the front page</button>'));
    else if (!d) out.push(emptyCard('globe', `Skim ${n}`, `<p>${readsBehind(p.host) ? 'It reads the top stories on this page in the background and gives you the main points of each, with no extra tabs.' : 'It pulls the headlines and previews from this page. Open any story and its summary appears here.'}</p>`, '<button class="btn primary" data-act="scan">Skim now</button>'));
  }
  if (d) out.push(digestHtml(d));
  else if (art) out.push(emptyCard('globe', `Want the rest of ${esc(p.name)}?`, '<p>Skim the front page to see every story in short.</p>', '<button class="btn primary" data-act="front">Skim the front page</button>'));
  else if (!here) {
    out.push(emptyCard('globe', 'Skim any news site', '<ol><li>Open a news site in this window, such as WSJ, the Times or Barron\u2019s.</li><li>Press <b>Skim</b> here. Chrome asks once per site.</li><li>Open any article and its main points show up here.</li></ol>', ''));
  }
  main.innerHTML = out.join('');
}

// ---------------------------------------------------------------- actions and settings

async function openOnSite(url, background) {
  const p = SITE.page;
  if (background || !p) return chrome.tabs.create({ url, active: !background });
  return chrome.tabs.update(p.tabId, { url });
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

const siteNote = what => (what === 'article' ? SITE.article && TRInsights.articleNote(SITE.article) : digestOf(SITE.shown) && TRInsights.siteBriefing(digestOf(SITE.shown)));

async function renderSiteSettings() {
  const host = SITE.shown || (SITE.page && SITE.page.host);
  $('#bgRow').hidden = !host;
  if (host) {
    $('#bgName').textContent = `Read articles in the background on ${host}`;
    $('#bgHelp').textContent = TRSite.careful('https://' + host) ? 'Off to start with: subscription sites often forbid it' : 'Up to the number below, a few at a time';
    $('#setBg').checked = readsBehind(host);
  }
  const { origins = [] } = await chrome.permissions.getAll();
  const mine = origins.filter(o => !/^https:\/\/www\.tipranks\.com\//.test(o));
  const name = o => (o === ALL_SITES ? 'Every site' : o.replace(/^https:\/\/(\*\.)?|\/\*$/g, ''));
  $('#allowed').innerHTML = mine.map(o => `<span class="chip">${esc(name(o))}<button data-origin="${esc(o)}" aria-label="Stop reading ${esc(name(o))}">\u00d7</button></span>`).join('') +
    (mine.includes(ALL_SITES) ? '' : '<button class="link" data-origin-all>Allow every site</button>');
}

function bindSite() {
  chrome.tabs.onActivated.addListener(lookSoon);
  chrome.tabs.onUpdated.addListener((id, ch) => { if (ch.url || ch.status) lookSoon(); });
  chrome.permissions.onAdded.addListener(lookSoon);
  chrome.permissions.onRemoved.addListener(lookSoon);
  document.addEventListener('visibilitychange', lookSoon);
  $('#recent').addEventListener('click', e => { const b = e.target.closest('[data-site]'); if (b) { SITE.shown = b.dataset.site; S.topic = ''; S.animate = true; renderSiteSettings(); render(); } });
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
