'use strict';
/* global S, $, esc, plural, uniq, store, saveSettings, setStatus, updated, render, savePool, snapshot, toneBadge, LanguageModel, SKTone, SKTickers, chrome */
// When the on-device model judges what. The word list scores every story at once; this file then
// hands the stories about your holdings to the model, one at a time, while the panel is open.
//
// What is kept where:
//   S.tones  address -> verdicts. Saved with your other data, two weeks like the stories.
//   S.wait   address -> text still to be judged. Only in memory (chrome.storage.session): Chrome
//            never writes it to disk, and it is gone when Chrome closes.

const TONES_MAX = 800;
const TONES_TTL_MS = 14 * 24 * 3600e3;
const WAIT = 'w:';            // in front of each address in the session storage
const GIVE_UP = 3;            // failures in a row before the model gets a rest
const UNLOAD_MS = 60000;      // the model leaves the computer's memory after a minute without work

const J = {
  can: '',        // what Chrome says: missing, unavailable, downloadable, downloading or available
  base: null,     // the running model
  ctl: null,      // stops everything when you turn it off
  opening: false,
  progress: 0,
  busy: false,
  done: 0,
  snap: false,    // a "what changed" snapshot is due once everything is judged
  problem: '',
};

// ---------------------------------------------------------------- which stories, which verdicts

const heldIn = s => ({ focus: s.focus.filter(t => S.holdings.includes(t)), mentions: s.mentions.filter(t => S.holdings.includes(t)) });
const companiesOf = s => { const h = heldIn(s); return uniq([...h.focus, ...h.mentions]).slice(0, SKTone.MAX_COMPANIES); };
// Only when it was given for the text the story has now, and while the model is turned on.
const toneOf = s => { const t = S.settings.model && S.tones[s.url]; return t && t.of === s.of ? t : null; };
const modelOn = () => S.settings.model && (!J.can || J.can === 'available') && !J.problem;

function unjudged(s) {
  const t = toneOf(s), want = companiesOf(s);
  return want.length > 0 && !(t && (t.error || want.every(c => SKTone.verdictOf({ tone: t }, c))));
}

// Called for each story that comes in. `text` is empty when only the headline and preview are known.
function holdForModel(s, text) {
  s.of = SKTone.mark(s.title, s.teaser, text);
  if (!S.settings.model || J.can === 'missing' || J.can === 'unavailable' || !unjudged(s)) return;
  S.wait.set(s.url, { text, tries: 0 });
  chrome.storage.session.set({ [WAIT + s.url]: text }).catch(() => {}); // full: then it only waits in this panel
  judgeSoon();
}
function dropWaiting(url) { S.wait.delete(url); chrome.storage.session.remove(WAIT + url).catch(() => {}); }

// Stories that are only a headline need no text, so they can always still be judged.
function holdHeadlines() {
  if (!S.settings.model) return;
  const todo = Object.values(S.pool).filter(s => !s.read && !S.wait.has(s.url) && unjudged(s));
  todo.forEach(s => holdForModel(s, ''));
  if (todo.length) savePool(); // their fingerprint may be new
}

// What another open panel saved comes on top of what this one has: per story the newest verdict
// stays, so a slow reload never undoes one. An empty list means that you cleared everything.
function mergeTones(saved) {
  if (!saved || !Object.keys(saved).length) { S.tones = {}; return; }
  for (const [url, t] of Object.entries(saved)) if (!S.tones[url] || S.tones[url].at < t.at) S.tones[url] = t;
}

function saveTones() {
  const list = Object.entries(S.tones).filter(([, t]) => Date.now() - t.at < TONES_TTL_MS).sort((a, b) => b[1].at - a[1].at).slice(0, TONES_MAX);
  S.tones = Object.fromEntries(list);
  return store({ tones: S.tones });
}

async function loadWaiting() {
  const all = await chrome.storage.session.get(null).catch(() => ({}));
  for (const [k, text] of Object.entries(all)) if (k.startsWith(WAIT) && !S.wait.has(k.slice(WAIT.length))) S.wait.set(k.slice(WAIT.length), { text, tries: 0 });
}
// The side panel and the full-size tab share the list.
function waitingChanged(ch) {
  for (const [k, { newValue }] of Object.entries(ch)) {
    if (!k.startsWith(WAIT)) continue;
    const url = k.slice(WAIT.length), here = S.wait.get(url);
    if (newValue === undefined) S.wait.delete(url);
    else if (!here || here.text !== newValue) S.wait.set(url, { text: newValue, tries: 0 });
  }
  judgeSoon();
}

// ---------------------------------------------------------------- the queue

// Stories we do not know are left alone: the other open panel may still be skimming them.
const waiting = () => [...S.wait.keys()].map(url => S.pool[url]).filter(s => s && unjudged(s));

function nextStory() {
  for (const url of [...S.wait.keys()]) if (S.pool[url] && !unjudged(S.pool[url])) dropWaiting(url);
  const list = waiting();
  const about = s => heldIn(s).focus.length > 0;
  return list.sort((a, b) => about(b) - about(a) || (b.ts || 0) - (a.ts || 0))[0] || null;
}

let judgeTimer = 0, unloadTimer = 0, judgeDraw = 0;
function judgeSoon() { if (!judgeTimer) judgeTimer = setTimeout(() => { judgeTimer = 0; judgeAll(); }, 300); }
function drawVerdicts() {
  if (judgeDraw) return;
  judgeDraw = setTimeout(() => { judgeDraw = 0; renderModel(); if (!S.scanning && !document.querySelector('#main input:focus')) render(); }, 400);
}

async function judgeAll() {
  if (J.busy || J.opening || !S.settings.model || J.can !== 'available' || J.problem) return;
  J.busy = true; J.done = 0;
  try {
    // Only one open panel works at a time, or two would fight over the same model.
    await navigator.locks.request('skimline-model', { ifAvailable: true }, async lock => {
      if (!lock) return;
      let failed = 0;
      for (let s; S.settings.model && !J.problem && (s = nextStory());) {
        const ok = await judgeStory(s);
        if (ok === null) break; // turned off, or the model is gone
        failed = ok ? 0 : failed + 1;
        if (failed >= GIVE_UP) J.problem = 'The model failed several times in a row, so it is paused.';
      }
      settle();
    });
  } finally {
    J.busy = false;
    if (!S.scanning && J.done) setStatus(updated());
    clearTimeout(unloadTimer);
    unloadTimer = setTimeout(() => { if (!J.busy && J.base) { J.base.destroy(); J.base = null; } }, UNLOAD_MS);
    renderModel();
  }
}

// The "what changed" snapshot waits until the scores are final.
function settle() { if (J.snap && !S.scanning) { J.snap = false; snapshot('portfolio'); snapshot('market'); savePool(); } }

// true: judged. false: this story keeps the word list's score. null: stop.
async function judgeStory(s) {
  const item = S.wait.get(s.url), of = s.of, companies = companiesOf(s).map(t => ({ ticker: t, name: S.names[t] || SKTickers.fullName(t) || t }));
  const say = more => { if (!S.scanning) setStatus(`Model: ${s.title.slice(0, 60)}${more || ''} (${plural(waiting().length, 'story', 'stories')} left)`); };
  say();
  J.ctl = J.ctl || new AbortController();
  const signal = J.ctl.signal;
  try {
    if (!J.base) J.base = await SKTone.open(LanguageModel, { signal });
    const r = await SKTone.judge(J.base, { title: s.title, teaser: s.teaser, text: item.text }, companies, { signal, onPart: (i, n) => say(`, part ${i} of ${n}`) });
    const scope = !s.read ? 'headline' : item.text.length >= SKTone.MAX_TEXT ? 'cut' : 'full';
    S.tones[s.url] = { of, at: Date.now(), scope, parts: r.parts, by: r.by };
    J.done++;
    if (S.wait.get(s.url) === item && !unjudged(s)) dropWaiting(s.url); // unless a newer text or a new holding came in meanwhile
    saveTones(); drawVerdicts();
    return true;
  } catch (e) {
    if (signal.aborted) return null;
    // Chrome may remove or replace the model at any moment, also in the middle of a story.
    if (J.base) { try { J.base.destroy(); } catch { /* already gone */ } J.base = null; }
    await askChrome();
    if (J.can !== 'available') { drawVerdicts(); return null; }
    if (++item.tries < 2 && S.wait.get(s.url) === item) return false; // once more, with a fresh session
    S.tones[s.url] = { of, at: Date.now(), error: SKTone.clean(e && e.message || e).slice(0, 160) || 'unknown error' };
    dropWaiting(s.url); saveTones(); drawVerdicts();
    return false;
  }
}

// ---------------------------------------------------------------- on, off and the download

async function askChrome() {
  if (!('LanguageModel' in self)) J.can = 'missing';
  else J.can = await LanguageModel.availability(SKTone.OPTIONS).catch(() => 'unavailable');
  return J.can;
}

// Must run straight from a click: Chrome only starts the download when a person asked for it.
async function modelStart() {
  S.settings.model = true; saveSettings();
  for (const [url, t] of Object.entries(S.tones)) if (t.error) delete S.tones[url]; // another chance
  J.problem = ''; J.progress = 0; J.opening = true;
  const ctl = J.ctl = new AbortController();
  renderModel();
  try {
    J.base = await SKTone.open(LanguageModel, { signal: ctl.signal, onProgress: f => { J.progress = f; renderModel(); } });
    J.can = 'available';
  } catch (e) {
    if (ctl.signal.aborted) return;
    await askChrome();
    J.problem = `Chrome could not start the model: ${SKTone.clean(e && e.message || e).slice(0, 160)}`;
  } finally { if (J.ctl === ctl) { J.opening = false; renderModel(); } }
  if (J.can === 'available' && !J.problem) { holdHeadlines(); render(); judgeSoon(); }
}

function modelStop() {
  S.settings.model = false; saveSettings();
  if (J.ctl) J.ctl.abort();
  if (J.base) J.base.destroy();
  J.ctl = J.base = null; J.opening = false; J.problem = '';
  for (const url of [...S.wait.keys()]) dropWaiting(url);
  if (!S.scanning) setStatus(updated());
  renderModel(); render();
}

// When the panel opens, and now and then while Chrome is downloading.
async function modelCheck() {
  const was = J.can;
  if (J.opening || J.busy) return;
  await askChrome();
  if (J.can === 'downloading' && S.settings.model) setTimeout(modelCheck, 10000);
  if (J.can !== was) { renderModel(); if (S.settings.model || S.analysis) render(); }
  if (S.settings.model && J.can === 'available') { await loadWaiting(); if (was !== 'available') holdHeadlines(); judgeSoon(); } else settle();
}

function renderModel() {
  const on = S.settings.model, b = $('#modelBtn'), left = waiting().length;
  const words = 'Until then the word list scores every story.';
  let text, button = '';
  if (J.opening) {
    text = J.can === 'available' || J.progress >= 1 ? `Getting the model ready\u2026 ${words}` : `Chrome is downloading the model${J.progress ? `: ${Math.floor(J.progress * 100)}%` : ''}. This can take a while. ${words}`;
    button = 'Stop';
  } else if (J.can === 'missing') text = 'This version of Chrome has no built-in model, so a word list scores every story.';
  else if (J.can === 'unavailable') text = 'Chrome says it cannot run its model on this computer, so a word list scores every story. It needs more than 4 GB of graphics memory (or 16 GB of memory), and 22 GB of free disk space.';
  else if (!J.can) text = 'Checking\u2026';
  else if (J.problem) { text = `${J.problem} The word list scores the rest.`; button = 'Try again'; }
  else if (on && J.can === 'available') { text = `On. The model reads the stories about your holdings, one at a time, while this panel is open.${left ? ` ${plural(left, 'story', 'stories')} left.` : ''} The word list scores all others.`; button = 'Turn off'; }
  else if (on && J.can === 'downloading') { text = `Chrome is downloading the model. ${words}`; button = 'Turn off'; }
  else if (on) { text = 'Chrome has removed the model, because it was not used for a while or the disk was getting full. The word list scores every story.'; button = 'Download it again'; }
  else {
    text = `A word list scores every story now. Chrome can also use a small AI model that understands the article, on this computer, for the stories about your holdings. ${J.can === 'available' ? 'Chrome already has it.' : 'Chrome downloads it from Google once, several GB. The articles stay on this computer.'}`;
    button = J.can === 'available' ? 'Turn on' : 'Download and turn on';
  }
  $('#modelInfo').textContent = text;
  b.hidden = !button; b.textContent = button;
  b.dataset.do = /off|Stop/.test(button) ? 'stop' : 'start';
  b.classList.toggle('primary', b.dataset.do === 'start');
}

function bindModel() {
  $('#modelBtn').addEventListener('click', e => (e.currentTarget.dataset.do === 'stop' ? modelStop() : modelStart()));
  $('#compareBtn').addEventListener('click', () => chrome.tabs.create({ url: chrome.runtime.getURL('compare.html') }));
}

// ---------------------------------------------------------------- showing who said what

const WORDS = { good: 'Good', bad: 'Bad', mixed: 'Mixed', unclear: 'Unclear' };

// "Model" or "Word list", with the details when you point at it.
function methodBadge(a) {
  const t = a.tone;
  let tip;
  if (a.by === 'model') {
    tip = t.scope === 'headline' ? 'Judged by Chrome\u2019s on-device model, from the headline and preview only'
      : `Judged by Chrome\u2019s on-device model, from ${t.scope === 'cut' ? 'the first 60,000 characters. The article is longer, and Skimline does not read the rest' : 'the full article'}${t.parts > 1 ? `, read in ${t.parts} parts` : ''}`;
  } else {
    tip = 'Scored by counting good and bad words';
    if (t && t.error) tip += `.\nThe model could not judge it: ${t.error}`;
    else if (S.wait.has(a.url) && modelOn()) tip += '.\nThe model has not got to it yet';
  }
  return `<span class="badge by" data-tip="${esc(tip)}">${a.by === 'model' ? 'Model' : 'Word list'}</span>${a.by === 'model' && t.scope === 'cut' ? '<span class="badge pending">Long: first part only</span>' : ''}`;
}

// The model's verdict and reason per company. Its text is escaped like anything from outside.
function verdictsHtml(a) {
  const list = uniq([...a.relFocus, ...a.relMentions]).map(t => [t, SKTone.verdictOf(a, t)]).filter(x => x[1]);
  return list.length ? `<div class="verdicts"><span class="verdicts-by">In the model\u2019s words</span>${list.map(([t, x]) => `<div><b class="v ${SKTone.LABELS[x.v]}">${esc(t)}: ${WORDS[x.v].toLowerCase()}</b> ${x.why ? esc(x.why) : 'No reason given.'}</div>`).join('')}</div>` : '';
}

// News shows the same verdicts, so a story never reads "Positive" in one tab and "Bad" in another.
function newsTone(a) {
  const s = S.pool[a.url], tone = s && toneOf(s);
  if (tone && tone.by) {
    const h = heldIn(s), x = { ...s, tone, relFocus: h.focus, relMentions: h.mentions }, list = uniq([...h.focus, ...h.mentions]).map(t => [t, SKTone.verdictOf(x, t)]).filter(v => v[1]);
    if (list.length) {
      return { badges: list.slice(0, 2).map(([t, v]) => `<span class="badge ${SKTone.LABELS[v.v]}">${WORDS[v.v]} for ${esc(t)}</span>`).join('') + methodBadge({ ...x, by: 'model' }), more: verdictsHtml(x) };
    }
  }
  return { badges: a.label && a.label !== 'neu' ? toneBadge(a.label) + methodBadge({ url: a.url, by: 'words', tone }) : '', more: '' };
}
